-- 100: in-house radiology and ultrasound.
-- * Doctors order RADIOLOGY/ULTRASOUND services through the existing investigation order, so imaging is billed on the
--   consultation invoice and must be paid before work starts (same lab_paid rule as laboratory tests).
-- * Laboratory staff no longer see or process imaging requests.
-- * Radiologists start and report paid imaging requests; the report verifies the investigation, so the doctor's existing
--   "review results" and "complete visit" steps work unchanged.
-- * Image files (DICOM or JPEG/PNG) are stored per hospital, uploaded by radiologists or pushed by a scanner relay that
--   authenticates with a per-hospital device key (only its SHA-256 hash is stored). Files are matched to requests by
--   accession number (the investigation's IMG- number) or by the patient's hospital number when exactly one request is open.
BEGIN;
CREATE FUNCTION pg_temp.patch_function(fn regprocedure,old text,new text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE def text:=pg_get_functiondef(fn);n int;
BEGIN
 n:=(length(def)-length(replace(def,old,'')))/length(old);
 IF n<>1 THEN RAISE EXCEPTION 'Expected one occurrence in %, found %',fn,n;END IF;
 EXECUTE replace(def,old,new);
END $$;
SET LOCAL ROLE zak_cloud_owner;
CREATE FUNCTION cloud_emr.is_imaging_service(p_service text) RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE v boolean;
BEGIN
 PERFORM set_config('zakatech.imaging_probe','on',true);
 v:=EXISTS(SELECT 1 FROM cloud_emr.services WHERE hospital_id=cloud_core.context_hospital() AND id=p_service AND category IN ('RADIOLOGY','ULTRASOUND'));
 PERFORM set_config('zakatech.imaging_probe','',true);
 RETURN v;
END $$;
REVOKE ALL ON FUNCTION cloud_emr.is_imaging_service(text) FROM PUBLIC;
CREATE POLICY imaging_probe_service_read ON cloud_emr.services FOR SELECT TO zak_cloud_owner USING(hospital_id=(SELECT cloud_core.context_hospital()) AND (SELECT current_setting('zakatech.imaging_probe',true))='on' AND category IN ('RADIOLOGY','ULTRASOUND'));

-- Ordering and billing: imaging categories join laboratory/investigation categories.
ALTER POLICY order_service_read ON cloud_emr.services USING(hospital_id=cloud_core.context_hospital() AND "isActive" AND category IN ('LABORATORY','INVESTIGATION','RADIOLOGY','ULTRASOUND') AND cloud_core.clinical_actor('DOCTOR') IS NOT NULL);
SELECT pg_temp.patch_function('cloud_emr.draft_lab_order(text,text,text,text,uuid)',$x$"isActive" AND category IN ('LABORATORY','INVESTIGATION');$x$,$x$"isActive" AND category IN ('LABORATORY','INVESTIGATION','RADIOLOGY','ULTRASOUND');$x$);
SELECT pg_temp.patch_function('cloud_emr.submit_consultation(text,text)',$x$s."isActive" AND s.category IN ('LABORATORY','INVESTIGATION')$x$,$x$s."isActive" AND s.category IN ('LABORATORY','INVESTIGATION','RADIOLOGY','ULTRASOUND')$x$);
SELECT pg_temp.patch_function('cloud_emr.doctor_items()',$x$category IN ('CONSULTATION','LABORATORY','INVESTIGATION')$x$,$x$category IN ('CONSULTATION','LABORATORY','INVESTIGATION','RADIOLOGY','ULTRASOUND')$x$);
-- Laboratory staff: imaging requests are excluded from lab queues and from specimen collection.
SELECT pg_temp.patch_function('cloud_emr.lab_worklist()',$x$AND cloud_emr.lab_paid(id,"encounterId","patientId","serviceId") ORDER BY$x$,$x$AND cloud_emr.lab_paid(id,"encounterId","patientId","serviceId") AND NOT cloud_emr.is_imaging_service("serviceId") ORDER BY$x$);
SELECT pg_temp.patch_function('cloud_emr.staff_worklist()',$x$AND cloud_emr.lab_paid(i.id,i."encounterId",i."patientId",i."serviceId")$x$,$x$AND cloud_emr.lab_paid(i.id,i."encounterId",i."patientId",i."serviceId") AND NOT cloud_emr.is_imaging_service(i."serviceId")$x$);
SELECT pg_temp.patch_function('cloud_emr.collect_lab_specimen(text,text,text)',$x$AND "techId" IS NULL AND cloud_emr.lab_paid(id,"encounterId","patientId","serviceId");$x$,$x$AND "techId" IS NULL AND cloud_emr.lab_paid(id,"encounterId","patientId","serviceId") AND NOT cloud_emr.is_imaging_service("serviceId");$x$);

-- Storage.
CREATE TABLE cloud_core.imaging_devices(
 hospital_id uuid NOT NULL REFERENCES cloud_core.hospitals(id),id uuid NOT NULL,name text NOT NULL CHECK(length(trim(name)) BETWEEN 2 AND 120),
 key_hash text NOT NULL UNIQUE CHECK(key_hash ~ '^[a-f0-9]{64}$'),created_by text NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),revoked_at timestamptz,last_seen_at timestamptz,
 PRIMARY KEY(hospital_id,id));
CREATE TABLE cloud_emr.cloud_imaging_files(
 hospital_id uuid NOT NULL,id uuid NOT NULL,investigation_id text,source text NOT NULL CHECK(source IN ('UPLOAD','RELAY')),device_id uuid,uploaded_by text,
 filename text NOT NULL CHECK(length(filename) BETWEEN 1 AND 255),mime text NOT NULL CHECK(mime IN ('application/dicom','image/jpeg','image/png')),size_bytes int NOT NULL CHECK(size_bytes BETWEEN 1 AND 26214400),
 sha256 text NOT NULL CHECK(sha256 ~ '^[a-f0-9]{64}$'),patient_number text,patient_name text,accession text,study_date text,biometrics jsonb,data bytea NOT NULL,received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(hospital_id,id),UNIQUE(hospital_id,sha256),
 FOREIGN KEY(hospital_id,investigation_id) REFERENCES cloud_emr.investigations(hospital_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(hospital_id,device_id) REFERENCES cloud_core.imaging_devices(hospital_id,id) ON DELETE RESTRICT,
 CHECK(octet_length(data)=size_bytes),CHECK((source='RELAY')=(device_id IS NOT NULL)),CHECK((source='UPLOAD')=(uploaded_by IS NOT NULL)));
CREATE INDEX cloud_imaging_files_investigation ON cloud_emr.cloud_imaging_files(hospital_id,investigation_id);
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['cloud_core.imaging_devices','cloud_emr.cloud_imaging_files'] LOOP
 EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('REVOKE ALL ON %s FROM PUBLIC,zak_cloud_runtime,zak_cloud_control',t);END LOOP;END $$;

-- Scopes. radiology: a radiologist, the ordering doctor (own requests) or an administrator (devices), inside cloud_emr.radiology().
-- imaging_ingest: a relay whose key hash matches an active device of the hospital, inside cloud_emr.imaging_ingest().
CREATE FUNCTION cloud_core.radiologist() RETURNS text LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$ SELECT cloud_core.staff_actor(ARRAY['RADIOLOGIST']) $$;
REVOKE ALL ON FUNCTION cloud_core.radiologist() FROM PUBLIC;
CREATE FUNCTION cloud_core.radiology_scope(h uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
 SELECT h=cloud_core.context_hospital() AND current_setting('zakatech.view',true)='radiology' AND (cloud_core.radiologist() IS NOT NULL OR cloud_core.clinical_actor('DOCTOR') IS NOT NULL OR cloud_core.hmo_admin() IS NOT NULL)
$$;
CREATE FUNCTION cloud_core.ingest_scope(h uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
 SELECT h=cloud_core.context_hospital() AND current_setting('zakatech.view',true)='imaging_ingest'
  AND EXISTS(SELECT 1 FROM cloud_core.imaging_devices x WHERE x.hospital_id=h AND x.key_hash=current_setting('zakatech.device_key_hash',true) AND x.revoked_at IS NULL)
$$;
REVOKE ALL ON FUNCTION cloud_core.radiology_scope(uuid),cloud_core.ingest_scope(uuid) FROM PUBLIC;
CREATE POLICY ingest_device_read ON cloud_core.imaging_devices FOR SELECT TO zak_cloud_owner USING(current_setting('zakatech.view',true)='imaging_ingest' AND key_hash=current_setting('zakatech.device_key_hash',true));
CREATE POLICY ingest_device_seen ON cloud_core.imaging_devices FOR UPDATE TO zak_cloud_owner USING(current_setting('zakatech.view',true)='imaging_ingest' AND key_hash=current_setting('zakatech.device_key_hash',true) AND revoked_at IS NULL) WITH CHECK(revoked_at IS NULL);
CREATE POLICY radiology_device_admin ON cloud_core.imaging_devices FOR ALL TO zak_cloud_owner USING(cloud_core.radiology_scope(hospital_id) AND cloud_core.hmo_admin() IS NOT NULL) WITH CHECK(cloud_core.radiology_scope(hospital_id) AND cloud_core.hmo_admin() IS NOT NULL);
CREATE POLICY radiology_file_read ON cloud_emr.cloud_imaging_files FOR SELECT TO zak_cloud_owner USING(cloud_core.radiology_scope(hospital_id) OR cloud_core.ingest_scope(hospital_id));
CREATE POLICY radiology_file_insert ON cloud_emr.cloud_imaging_files FOR INSERT TO zak_cloud_owner WITH CHECK((cloud_core.radiology_scope(hospital_id) AND uploaded_by=cloud_core.radiologist()) OR (cloud_core.ingest_scope(hospital_id) AND source='RELAY'));
CREATE POLICY radiology_file_attach ON cloud_emr.cloud_imaging_files FOR UPDATE TO zak_cloud_owner USING(cloud_core.radiology_scope(hospital_id) AND cloud_core.radiologist() IS NOT NULL) WITH CHECK(cloud_core.radiology_scope(hospital_id));
-- Read/update access to clinical rows for radiologists and for the relay matcher.
CREATE POLICY radiology_investigation_read ON cloud_emr.investigations FOR SELECT TO zak_cloud_owner USING(hospital_id=(SELECT cloud_core.context_hospital()) AND (SELECT current_setting('zakatech.view',true)) IN ('radiology','imaging_ingest') AND cloud_request_id IS NOT NULL AND ((SELECT cloud_core.radiologist()) IS NOT NULL OR (SELECT cloud_core.ingest_scope(cloud_core.context_hospital()))));
CREATE POLICY radiology_investigation_update ON cloud_emr.investigations FOR UPDATE TO zak_cloud_owner USING(cloud_core.radiology_scope(hospital_id) AND cloud_core.radiologist() IS NOT NULL AND status IN ('PENDING','IN_PROGRESS')) WITH CHECK(cloud_core.radiology_scope(hospital_id) AND "techId"=cloud_core.radiologist());
CREATE POLICY radiology_patient_read ON cloud_emr.patients FOR SELECT TO zak_cloud_owner USING(hospital_id=(SELECT cloud_core.context_hospital()) AND (SELECT current_setting('zakatech.view',true)) IN ('radiology','imaging_ingest') AND ((SELECT cloud_core.radiologist()) IS NOT NULL OR (SELECT cloud_core.ingest_scope(cloud_core.context_hospital()))));
CREATE POLICY radiology_service_read ON cloud_emr.services FOR SELECT TO zak_cloud_owner USING(hospital_id=(SELECT cloud_core.context_hospital()) AND (SELECT current_setting('zakatech.view',true)) IN ('radiology','imaging_ingest') AND category IN ('RADIOLOGY','ULTRASOUND'));
CREATE POLICY radiology_invoice_read ON cloud_emr.invoices FOR SELECT TO zak_cloud_owner USING(hospital_id=(SELECT cloud_core.context_hospital()) AND (SELECT current_setting('zakatech.view',true)) IN ('radiology','imaging_ingest') AND notes='CLOUD_CONSULTATION' AND ((SELECT cloud_core.radiologist()) IS NOT NULL OR (SELECT cloud_core.ingest_scope(cloud_core.context_hospital()))));
CREATE POLICY radiology_invoice_line_read ON cloud_emr.invoice_lines FOR SELECT TO zak_cloud_owner USING(hospital_id=(SELECT cloud_core.context_hospital()) AND (SELECT current_setting('zakatech.view',true)) IN ('radiology','imaging_ingest') AND cloud_investigation_id IS NOT NULL AND ((SELECT cloud_core.radiologist()) IS NOT NULL OR (SELECT cloud_core.ingest_scope(cloud_core.context_hospital()))));
CREATE POLICY radiology_encounter_read ON cloud_emr.encounters FOR SELECT TO zak_cloud_owner USING(hospital_id=(SELECT cloud_core.context_hospital()) AND (SELECT current_setting('zakatech.view',true)) IN ('radiology','imaging_ingest') AND status='SUBMITTED' AND ((SELECT cloud_core.radiologist()) IS NOT NULL OR (SELECT cloud_core.ingest_scope(cloud_core.context_hospital()))));
CREATE POLICY radiology_audit_read ON cloud_emr.audit_logs FOR SELECT TO zak_cloud_owner USING(cloud_core.radiology_scope(hospital_id) AND action LIKE 'CLOUD_IMAGING_%');
CREATE POLICY radiology_audit_insert ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(action LIKE 'CLOUD_IMAGING_%' AND ((cloud_core.radiology_scope(hospital_id) AND "userId"=coalesce(cloud_core.radiologist(),cloud_core.hmo_admin())) OR (cloud_core.ingest_scope(hospital_id) AND "userId" IS NULL)));

CREATE FUNCTION cloud_emr.imaging_match(h uuid,p_accession text,p_number text) RETURNS text LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE found text;n int;
BEGIN
 IF coalesce(p_accession,'') ~ '^IMG-' THEN
  SELECT i.id INTO found FROM cloud_emr.investigations i WHERE i.hospital_id=h AND i."labResultNo"=p_accession AND i.status IN ('PENDING','IN_PROGRESS');
  IF found IS NOT NULL THEN RETURN found;END IF;
 END IF;
 IF coalesce(p_number,'')<>'' THEN
  SELECT count(*),min(i.id) INTO n,found FROM cloud_emr.investigations i JOIN cloud_emr.patients p ON p.hospital_id=i.hospital_id AND p.id=i."patientId"
   WHERE i.hospital_id=h AND p."hospitalNumber"=p_number AND i.cloud_request_id IS NOT NULL AND i.status IN ('PENDING','IN_PROGRESS') AND cloud_emr.is_imaging_service(i."serviceId") AND cloud_emr.lab_paid(i.id,i."encounterId",i."patientId",i."serviceId");
  IF n=1 THEN RETURN found;END IF;
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION cloud_emr.imaging_match(uuid,text,text) FROM PUBLIC;

CREATE FUNCTION cloud_emr.radiology(task text,d jsonb,req uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE h uuid:=cloud_core.context_hospital();rad text:=cloud_core.radiologist();doc text:=cloud_core.clinical_actor('DOCTOR');admin text:=cloud_core.hmo_admin();
 now_utc timestamp:=now() AT TIME ZONE 'UTC';rid text;out jsonb;n int;bytes bytea;dig text;key text;actor text;inv cloud_emr.investigations%ROWTYPE;
BEGIN
 actor:=coalesce(rad,admin,doc);
 IF actor IS NULL THEN RAISE EXCEPTION 'Radiologist, doctor or hospital administrator required' USING ERRCODE='42501';END IF;
 IF d IS NULL OR jsonb_typeof(d)<>'object' THEN d:='{}'::jsonb;END IF;
 PERFORM set_config('zakatech.view','radiology',true);
 IF task IN ('start','report','upload','attach','device.create','device.revoke') THEN
  IF req IS NULL THEN RAISE EXCEPTION 'Request key required' USING ERRCODE='22023';END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('cloud:radiology:'||h::text,0));
  IF EXISTS(SELECT 1 FROM cloud_emr.audit_logs WHERE hospital_id=h AND id='imaging-'||req::text) THEN PERFORM set_config('zakatech.view','',true);RETURN jsonb_build_object('replayed',true);END IF;
 END IF;
 IF task IN ('worklist','start','report','upload','attach','unmatched') AND rad IS NULL THEN RAISE EXCEPTION 'Radiologist required' USING ERRCODE='42501';END IF;
 IF task LIKE 'device.%' AND admin IS NULL THEN RAISE EXCEPTION 'Hospital administrator required' USING ERRCODE='42501';END IF;
 IF task='worklist' THEN
  out:=jsonb_build_object(
   'requests',(SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]') FROM (
    SELECT i.id AS "investigationId",i."patientId",i."encounterId",p."hospitalNumber",p."firstName",p."lastName",p.gender::text AS gender,s.name AS exam,s.category::text AS modality,i.urgency,i.status::text AS status,i."clinicalDetails",
     coalesce(i."labResultNo",'IMG-'||left(i.id,8)) AS accession,(i."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos') AS "orderedAt",(i."resultedAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos') AS "reportedAt",
     (SELECT count(*) FROM cloud_emr.cloud_imaging_files f WHERE f.hospital_id=i.hospital_id AND f.investigation_id=i.id) AS images,
     (SELECT u."firstName"||' '||u."lastName" FROM cloud_emr.users u WHERE u.hospital_id=i.hospital_id AND u.id=i."orderedById") AS "orderedBy"
    FROM cloud_emr.investigations i JOIN cloud_emr.services s ON s.hospital_id=i.hospital_id AND s.id=i."serviceId" AND s.category IN ('RADIOLOGY','ULTRASOUND')
    LEFT JOIN cloud_emr.patients p ON p.hospital_id=i.hospital_id AND p.id=i."patientId"
    WHERE i.hospital_id=h AND i.cloud_request_id IS NOT NULL AND cloud_emr.lab_paid(i.id,i."encounterId",i."patientId",i."serviceId")
     AND (i.status IN ('PENDING','IN_PROGRESS') OR (i.status='COMPLETED' AND i."resultedAt">now_utc-interval '3 days'))
    ORDER BY i.status='COMPLETED',CASE i.urgency WHEN 'STAT' THEN 0 WHEN 'URGENT' THEN 1 ELSE 2 END,i."createdAt" LIMIT 150)q),
   'unmatched',(SELECT count(*) FROM cloud_emr.cloud_imaging_files WHERE hospital_id=h AND investigation_id IS NULL AND received_at>now()-interval '14 days'));
 ELSIF task='mine' THEN
  IF doc IS NULL THEN RAISE EXCEPTION 'Doctor required' USING ERRCODE='42501';END IF;
  out:=(SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]') FROM (
   SELECT i.id AS "investigationId",i."patientId",p."hospitalNumber",p."firstName",p."lastName",s.name AS exam,i.status::text AS status,i."hasCriticalResult" AS critical,
    (i."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos') AS "orderedAt",(i."resultedAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos') AS "reportedAt",
    (SELECT count(*) FROM cloud_emr.cloud_imaging_files f WHERE f.hospital_id=i.hospital_id AND f.investigation_id=i.id) AS images
   FROM cloud_emr.investigations i JOIN cloud_emr.services s ON s.hospital_id=i.hospital_id AND s.id=i."serviceId" AND s.category IN ('RADIOLOGY','ULTRASOUND')
   LEFT JOIN cloud_emr.patients p ON p.hospital_id=i.hospital_id AND p.id=i."patientId"
   WHERE i.hospital_id=h AND i."orderedById"=doc AND i.cloud_request_id IS NOT NULL AND i."createdAt">now_utc-interval '60 days'
   ORDER BY i.status<>'COMPLETED',i."createdAt" DESC LIMIT 150)q);
 ELSIF task='unmatched' THEN
  out:=(SELECT coalesce(jsonb_agg(jsonb_build_object('fileId',id,'filename',filename,'mime',mime,'sizeBytes',size_bytes,'source',source,'patientNumber',patient_number,'patientName',patient_name,'accession',accession,'studyDate',study_date,'biometrics',biometrics,'receivedAt',received_at) ORDER BY received_at DESC),'[]')
   FROM cloud_emr.cloud_imaging_files WHERE hospital_id=h AND investigation_id IS NULL AND received_at>now()-interval '14 days');
 ELSIF task IN ('start','report') THEN
  SELECT * INTO inv FROM cloud_emr.investigations WHERE hospital_id=h AND id=d->>'investigationId' AND cloud_request_id IS NOT NULL AND cloud_emr.is_imaging_service("serviceId") AND cloud_emr.lab_paid(id,"encounterId","patientId","serviceId") FOR UPDATE;
  IF inv.id IS NULL THEN RAISE EXCEPTION 'Paid imaging request not found' USING ERRCODE='P0002';END IF;
  IF task='start' THEN
   IF inv.status<>'PENDING' THEN RAISE EXCEPTION 'Request already started' USING ERRCODE='23505';END IF;
   UPDATE cloud_emr.investigations SET status='IN_PROGRESS',"techId"=rad,"labResultNo"=coalesce("labResultNo",'IMG-'||upper(left(replace(id,'-',''),10))),"updatedAt"=now_utc WHERE hospital_id=h AND id=inv.id;
   out:=jsonb_build_object('investigationId',inv.id,'status','IN_PROGRESS','accession',(SELECT "labResultNo" FROM cloud_emr.investigations WHERE hospital_id=h AND id=inv.id));
  ELSE
   IF inv.status NOT IN ('PENDING','IN_PROGRESS') OR (inv.status='IN_PROGRESS' AND inv."techId"<>rad) THEN RAISE EXCEPTION 'Request is not open for your report' USING ERRCODE='23505';END IF;
   IF length(trim(coalesce(d->>'findings',''))) NOT BETWEEN 5 AND 12000 OR length(trim(coalesce(d->>'impression',''))) NOT BETWEEN 3 AND 4000 OR jsonb_typeof(d->'critical')<>'boolean' THEN RAISE EXCEPTION 'Findings, impression and critical flag required' USING ERRCODE='22023';END IF;
   UPDATE cloud_emr.investigations SET status='COMPLETED',"techId"=rad,result=trim(d->>'impression'),interpretation=trim(d->>'findings'),"hasCriticalResult"=(d->>'critical')::boolean,
    "labResultNo"=coalesce("labResultNo",'IMG-'||upper(left(replace(id,'-',''),10))),"reviewedByScientist"=true,cloud_verified_by=rad,cloud_verified_at=now(),"resultedAt"=now_utc,"updatedAt"=now_utc WHERE hospital_id=h AND id=inv.id;
   out:=jsonb_build_object('investigationId',inv.id,'status','COMPLETED','verified',true);
  END IF;
  rid:=inv.id;
 ELSIF task='report.read' THEN
  SELECT * INTO inv FROM cloud_emr.investigations WHERE hospital_id=h AND id=d->>'investigationId' AND cloud_emr.is_imaging_service("serviceId") AND (rad IS NOT NULL OR "orderedById"=doc);
  IF inv.id IS NULL THEN RAISE EXCEPTION 'Imaging request not found' USING ERRCODE='P0002';END IF;
  out:=jsonb_build_object('investigationId',inv.id,'status',inv.status::text,'accession',inv."labResultNo",'findings',inv.interpretation,'impression',inv.result,'critical',inv."hasCriticalResult",'reportedAt',inv."resultedAt",
   'exam',(SELECT name FROM cloud_emr.services WHERE hospital_id=h AND id=inv."serviceId"),
   'patient',(SELECT jsonb_build_object('hospitalNumber',"hospitalNumber",'firstName',"firstName",'lastName',"lastName") FROM cloud_emr.patients WHERE hospital_id=h AND id=inv."patientId"),
   'radiologist',(SELECT "firstName"||' '||"lastName" FROM cloud_emr.users WHERE hospital_id=h AND id=inv.cloud_verified_by),
   'files',(SELECT coalesce(jsonb_agg(jsonb_build_object('fileId',id,'filename',filename,'mime',mime,'sizeBytes',size_bytes,'source',source,'biometrics',biometrics,'studyDate',study_date,'receivedAt',received_at) ORDER BY received_at),'[]') FROM cloud_emr.cloud_imaging_files WHERE hospital_id=h AND investigation_id=inv.id));
 ELSIF task='file' THEN
  SELECT jsonb_build_object('fileId',f.id,'filename',f.filename,'mime',f.mime,'data',encode(f.data,'base64')) INTO out FROM cloud_emr.cloud_imaging_files f
   WHERE f.hospital_id=h AND f.id::text=d->>'fileId' AND (rad IS NOT NULL OR EXISTS(SELECT 1 FROM cloud_emr.investigations i WHERE i.hospital_id=f.hospital_id AND i.id=f.investigation_id AND i."orderedById"=doc));
  IF out IS NULL THEN RAISE EXCEPTION 'Image not found' USING ERRCODE='P0002';END IF;
 ELSIF task='upload' THEN
  BEGIN bytes:=decode(d->>'data','base64');EXCEPTION WHEN others THEN RAISE EXCEPTION 'Invalid file data' USING ERRCODE='22023';END;
  IF bytes IS NULL OR octet_length(bytes) NOT BETWEEN 1 AND 26214400 OR coalesce(d->>'mime','') NOT IN ('application/dicom','image/jpeg','image/png') OR length(coalesce(d->>'filename','')) NOT BETWEEN 1 AND 255
   OR (d->>'investigationId' IS NOT NULL AND NOT EXISTS(SELECT 1 FROM cloud_emr.investigations WHERE hospital_id=h AND id=d->>'investigationId' AND status IN ('PENDING','IN_PROGRESS','COMPLETED') AND cloud_emr.is_imaging_service("serviceId"))) THEN RAISE EXCEPTION 'Invalid image' USING ERRCODE='22023';END IF;
  dig:=encode(sha256(bytes),'hex');
  IF EXISTS(SELECT 1 FROM cloud_emr.cloud_imaging_files WHERE hospital_id=h AND sha256=dig) THEN RAISE EXCEPTION 'This image was already received' USING ERRCODE='23505';END IF;
  rid:=gen_random_uuid()::text;
  INSERT INTO cloud_emr.cloud_imaging_files(hospital_id,id,investigation_id,source,uploaded_by,filename,mime,size_bytes,sha256,patient_number,patient_name,accession,study_date,biometrics,data)
  VALUES(h,rid::uuid,d->>'investigationId','UPLOAD',rad,d->>'filename',d->>'mime',octet_length(bytes),dig,left(d->>'patientNumber',80),left(d->>'patientName',200),left(d->>'accession',80),left(d->>'studyDate',20),CASE WHEN jsonb_typeof(d->'biometrics')='object' THEN d->'biometrics' END,bytes);
  out:=jsonb_build_object('fileId',rid,'attached',d->>'investigationId' IS NOT NULL);
 ELSIF task='attach' THEN
  IF NOT EXISTS(SELECT 1 FROM cloud_emr.investigations WHERE hospital_id=h AND id=d->>'investigationId' AND status IN ('PENDING','IN_PROGRESS','COMPLETED') AND cloud_emr.is_imaging_service("serviceId")) THEN RAISE EXCEPTION 'Imaging request not found' USING ERRCODE='P0002';END IF;
  UPDATE cloud_emr.cloud_imaging_files SET investigation_id=d->>'investigationId' WHERE hospital_id=h AND id::text=d->>'fileId' AND investigation_id IS NULL RETURNING id::text INTO rid;
  IF rid IS NULL THEN RAISE EXCEPTION 'Unmatched image not found' USING ERRCODE='P0002';END IF;
  out:=jsonb_build_object('fileId',rid,'attached',true);
 ELSIF task='device.list' THEN
  out:=(SELECT coalesce(jsonb_agg(jsonb_build_object('deviceId',id,'name',name,'createdAt',created_at,'lastSeenAt',last_seen_at,'revoked',revoked_at IS NOT NULL) ORDER BY created_at DESC),'[]') FROM cloud_core.imaging_devices WHERE hospital_id=h);
 ELSIF task='device.create' THEN
  IF length(trim(coalesce(d->>'name',''))) NOT BETWEEN 2 AND 120 THEN RAISE EXCEPTION 'Device name required' USING ERRCODE='22023';END IF;
  key:='zkd_'||replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');rid:=gen_random_uuid()::text;
  INSERT INTO cloud_core.imaging_devices(hospital_id,id,name,key_hash,created_by) VALUES(h,rid::uuid,trim(d->>'name'),encode(sha256(convert_to(key,'UTF8')),'hex'),admin);
  out:=jsonb_build_object('deviceId',rid,'deviceKey',key,'shownOnce',true);
 ELSIF task='device.revoke' THEN
  UPDATE cloud_core.imaging_devices SET revoked_at=clock_timestamp() WHERE hospital_id=h AND id::text=d->>'deviceId' AND revoked_at IS NULL RETURNING id::text INTO rid;
  IF rid IS NULL THEN RAISE EXCEPTION 'Device not found' USING ERRCODE='P0002';END IF;
  out:=jsonb_build_object('deviceId',rid,'revoked',true);
 ELSE
  RAISE EXCEPTION 'Unavailable' USING ERRCODE='P0002';
 END IF;
 IF task IN ('start','report','upload','attach','device.create','device.revoke') THEN
  INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(h,'imaging-'||req::text,coalesce(rad,admin),'CLOUD_IMAGING_'||upper(replace(task,'.','_')),'Imaging',rid);
 END IF;
 PERFORM set_config('zakatech.view','',true);
 RETURN out;
END $$;
REVOKE ALL ON FUNCTION cloud_emr.radiology(text,jsonb,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.radiology(text,jsonb,uuid) TO zak_cloud_runtime;

-- Relay ingestion: no user session. The device key authenticates and selects the hospital.
CREATE FUNCTION cloud_emr.imaging_ingest(p_key text,p_meta jsonb,p_data bytea) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE kh text;dev cloud_core.imaging_devices%ROWTYPE;dig text;rid uuid:=gen_random_uuid();match text;
BEGIN
 IF coalesce(p_key,'') !~ '^zkd_[a-f0-9]{64}$' THEN RAISE EXCEPTION 'Device not recognised' USING ERRCODE='28000';END IF;
 kh:=encode(sha256(convert_to(p_key,'UTF8')),'hex');
 PERFORM set_config('zakatech.view','imaging_ingest',true);PERFORM set_config('zakatech.device_key_hash',kh,true);
 SELECT * INTO dev FROM cloud_core.imaging_devices WHERE key_hash=kh AND revoked_at IS NULL;
 IF dev.id IS NULL THEN RAISE EXCEPTION 'Device not recognised' USING ERRCODE='28000';END IF;
 PERFORM set_config('zakatech.hospital_id',dev.hospital_id::text,true);
 IF NOT EXISTS(SELECT 1 FROM cloud_core.hospitals WHERE id=dev.hospital_id AND status IN ('ACTIVE','SUSPENDED')) THEN RAISE EXCEPTION 'Hospital unavailable' USING ERRCODE='28000';END IF;
 IF p_data IS NULL OR octet_length(p_data) NOT BETWEEN 1 AND 26214400 OR coalesce(p_meta->>'mime','') NOT IN ('application/dicom','image/jpeg','image/png') OR length(coalesce(p_meta->>'filename','')) NOT BETWEEN 1 AND 255 THEN RAISE EXCEPTION 'Invalid image' USING ERRCODE='22023';END IF;
 dig:=encode(sha256(p_data),'hex');
 UPDATE cloud_core.imaging_devices SET last_seen_at=clock_timestamp() WHERE hospital_id=dev.hospital_id AND id=dev.id;
 IF EXISTS(SELECT 1 FROM cloud_emr.cloud_imaging_files WHERE hospital_id=dev.hospital_id AND sha256=dig) THEN
  PERFORM set_config('zakatech.view','',true);PERFORM set_config('zakatech.device_key_hash','',true);RETURN jsonb_build_object('duplicate',true);
 END IF;
 match:=cloud_emr.imaging_match(dev.hospital_id,left(p_meta->>'accession',80),left(p_meta->>'patientNumber',80));
 INSERT INTO cloud_emr.cloud_imaging_files(hospital_id,id,investigation_id,source,device_id,filename,mime,size_bytes,sha256,patient_number,patient_name,accession,study_date,biometrics,data)
 VALUES(dev.hospital_id,rid,match,'RELAY',dev.id,p_meta->>'filename',p_meta->>'mime',octet_length(p_data),dig,left(p_meta->>'patientNumber',80),left(p_meta->>'patientName',200),left(p_meta->>'accession',80),left(p_meta->>'studyDate',20),CASE WHEN jsonb_typeof(p_meta->'biometrics')='object' THEN p_meta->'biometrics' END,p_data);
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(dev.hospital_id,'imaging-relay-'||rid::text,NULL,'CLOUD_IMAGING_RELAY_RECEIVED','ImagingFile',rid::text);
 PERFORM set_config('zakatech.view','',true);PERFORM set_config('zakatech.device_key_hash','',true);
 RETURN jsonb_build_object('fileId',rid,'matched',match IS NOT NULL);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.imaging_ingest(text,jsonb,bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.imaging_ingest(text,jsonb,bytea) TO zak_cloud_runtime;
COMMIT;
