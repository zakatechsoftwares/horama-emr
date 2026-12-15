BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE OR REPLACE FUNCTION cloud_emr.radiology(task text,d jsonb,req uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE h uuid:=cloud_core.context_hospital();rad text:=cloud_core.radiologist();doc text:=cloud_core.clinical_actor('DOCTOR');
 now_utc timestamp:=now() AT TIME ZONE 'UTC';rid text;out jsonb;actor text;inv cloud_emr.investigations%ROWTYPE;
BEGIN
 actor:=coalesce(rad,doc);
 IF actor IS NULL THEN RAISE EXCEPTION 'Radiologist or ordering doctor required' USING ERRCODE='42501';END IF;
 IF d IS NULL OR jsonb_typeof(d)<>'object' THEN d:='{}'::jsonb;END IF;
 PERFORM set_config('zakatech.view','radiology',true);
 IF task IN ('start','report') THEN
  IF req IS NULL THEN RAISE EXCEPTION 'Request key required' USING ERRCODE='22023';END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('cloud:radiology:'||h::text,0));
  IF EXISTS(SELECT 1 FROM cloud_emr.audit_logs WHERE hospital_id=h AND id='imaging-'||req::text) THEN PERFORM set_config('zakatech.view','',true);RETURN jsonb_build_object('replayed',true);END IF;
 END IF;
 IF task IN ('worklist','start','report') AND rad IS NULL THEN RAISE EXCEPTION 'Radiologist required' USING ERRCODE='42501';END IF;
 IF task='worklist' THEN
  out:=jsonb_build_object(
   'requests',(SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]') FROM (
    SELECT i.id AS "investigationId",i."patientId",i."encounterId",p."hospitalNumber",p."firstName",p."lastName",p.gender::text AS gender,s.name AS exam,s.category::text AS modality,i.urgency,i.status::text AS status,i."clinicalDetails",
     coalesce(i."labResultNo",'IMG-'||left(i.id,8)) AS accession,(i."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos') AS "orderedAt",(i."resultedAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos') AS "reportedAt",
     (SELECT u."firstName"||' '||u."lastName" FROM cloud_emr.users u WHERE u.hospital_id=i.hospital_id AND u.id=i."orderedById") AS "orderedBy"
    FROM cloud_emr.investigations i JOIN cloud_emr.services s ON s.hospital_id=i.hospital_id AND s.id=i."serviceId" AND s.category IN ('RADIOLOGY','ULTRASOUND')
    LEFT JOIN cloud_emr.patients p ON p.hospital_id=i.hospital_id AND p.id=i."patientId"
    WHERE i.hospital_id=h AND i.cloud_request_id IS NOT NULL AND cloud_emr.lab_paid(i.id,i."encounterId",i."patientId",i."serviceId")
     AND (i.status IN ('PENDING','IN_PROGRESS') OR (i.status='COMPLETED' AND i."resultedAt">now_utc-interval '3 days'))
    ORDER BY i.status='COMPLETED',CASE i.urgency WHEN 'STAT' THEN 0 WHEN 'URGENT' THEN 1 ELSE 2 END,i."createdAt" LIMIT 150)q));
 ELSIF task='mine' THEN
  IF doc IS NULL THEN RAISE EXCEPTION 'Doctor required' USING ERRCODE='42501';END IF;
  out:=(SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]') FROM (
   SELECT i.id AS "investigationId",i."patientId",p."hospitalNumber",p."firstName",p."lastName",s.name AS exam,i.status::text AS status,i."hasCriticalResult" AS critical,
    (i."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos') AS "orderedAt",(i."resultedAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos') AS "reportedAt"
   FROM cloud_emr.investigations i JOIN cloud_emr.services s ON s.hospital_id=i.hospital_id AND s.id=i."serviceId" AND s.category IN ('RADIOLOGY','ULTRASOUND')
   LEFT JOIN cloud_emr.patients p ON p.hospital_id=i.hospital_id AND p.id=i."patientId"
   WHERE i.hospital_id=h AND i."orderedById"=doc AND i.cloud_request_id IS NOT NULL AND i."createdAt">now_utc-interval '60 days'
   ORDER BY i.status<>'COMPLETED',i."createdAt" DESC LIMIT 150)q);
 ELSIF task IN ('start','report') THEN
  SELECT * INTO inv FROM cloud_emr.investigations WHERE hospital_id=h AND id=d->>'investigationId' AND cloud_request_id IS NOT NULL AND cloud_emr.is_imaging_service("serviceId") AND cloud_emr.lab_paid(id,"encounterId","patientId","serviceId") FOR UPDATE;
  IF inv.id IS NULL THEN RAISE EXCEPTION 'Paid imaging request not found' USING ERRCODE='P0002';END IF;
  IF task='start' THEN
   IF inv.status<>'PENDING' THEN RAISE EXCEPTION 'Request already started' USING ERRCODE='23505';END IF;
   UPDATE cloud_emr.investigations SET status='IN_PROGRESS',"techId"=rad,cloud_imaging_started_at=now_utc,"labResultNo"=coalesce("labResultNo",'IMG-'||upper(left(replace(id,'-',''),10))),"updatedAt"=now_utc WHERE hospital_id=h AND id=inv.id;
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
   'radiologist',(SELECT "firstName"||' '||"lastName" FROM cloud_emr.users WHERE hospital_id=h AND id=inv.cloud_verified_by));
 ELSE
  RAISE EXCEPTION 'Only written radiology tasks are available in Cloud' USING ERRCODE='42501';
 END IF;
 IF task IN ('start','report') THEN
  INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(h,'imaging-'||req::text,rad,'CLOUD_IMAGING_'||upper(replace(task,'.','_')),'Imaging',rid);
 END IF;
 PERFORM set_config('zakatech.view','',true);
 RETURN out;
END $$;

REVOKE EXECUTE ON FUNCTION cloud_emr.imaging_ingest(text,jsonb,bytea) FROM zak_cloud_runtime;
COMMIT;
