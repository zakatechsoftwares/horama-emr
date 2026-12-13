-- 097: medical reports, birth certificates and death certificates. Doctors issue and void their own documents;
-- reception and hospital administrators can list and print every document of the hospital. Writes are audited.
-- Fees are not billed here (documents are recorded as NOT_BILLED); charge through the price list if required.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE FUNCTION cloud_core.documents_scope(h uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
 SELECT h=cloud_core.context_hospital() AND current_setting('zakatech.view',true)='documents' AND (cloud_core.clinical_actor('DOCTOR') IS NOT NULL OR cloud_core.registration_staff() IS NOT NULL)
$$;
REVOKE ALL ON FUNCTION cloud_core.documents_scope(uuid) FROM PUBLIC;
CREATE POLICY documents_report_read ON cloud_emr.medical_reports FOR SELECT TO zak_cloud_owner USING((SELECT cloud_core.documents_scope(cloud_core.context_hospital())) AND hospital_id=(SELECT cloud_core.context_hospital()));
CREATE POLICY documents_report_insert ON cloud_emr.medical_reports FOR INSERT TO zak_cloud_owner WITH CHECK(cloud_core.documents_scope(hospital_id) AND "doctorId"=cloud_core.clinical_actor('DOCTOR'));
CREATE POLICY documents_report_void ON cloud_emr.medical_reports FOR UPDATE TO zak_cloud_owner USING(cloud_core.documents_scope(hospital_id) AND "doctorId"=cloud_core.clinical_actor('DOCTOR')) WITH CHECK(cloud_core.documents_scope(hospital_id) AND status='VOID');
CREATE POLICY documents_birth_read ON cloud_emr.birth_certificates FOR SELECT TO zak_cloud_owner USING((SELECT cloud_core.documents_scope(cloud_core.context_hospital())) AND hospital_id=(SELECT cloud_core.context_hospital()));
CREATE POLICY documents_birth_insert ON cloud_emr.birth_certificates FOR INSERT TO zak_cloud_owner WITH CHECK(cloud_core.documents_scope(hospital_id) AND "issuedById"=cloud_core.clinical_actor('DOCTOR'));
CREATE POLICY documents_birth_void ON cloud_emr.birth_certificates FOR UPDATE TO zak_cloud_owner USING(cloud_core.documents_scope(hospital_id) AND "issuedById"=cloud_core.clinical_actor('DOCTOR')) WITH CHECK(cloud_core.documents_scope(hospital_id) AND status='VOID');
CREATE POLICY documents_death_read ON cloud_emr.death_certificates FOR SELECT TO zak_cloud_owner USING((SELECT cloud_core.documents_scope(cloud_core.context_hospital())) AND hospital_id=(SELECT cloud_core.context_hospital()));
CREATE POLICY documents_death_insert ON cloud_emr.death_certificates FOR INSERT TO zak_cloud_owner WITH CHECK(cloud_core.documents_scope(hospital_id) AND "certifyingDoctorId"=cloud_core.clinical_actor('DOCTOR') AND "issuedById"="certifyingDoctorId");
CREATE POLICY documents_death_void ON cloud_emr.death_certificates FOR UPDATE TO zak_cloud_owner USING(cloud_core.documents_scope(hospital_id) AND "certifyingDoctorId"=cloud_core.clinical_actor('DOCTOR')) WITH CHECK(cloud_core.documents_scope(hospital_id) AND status='VOID');
CREATE POLICY documents_profile_read ON cloud_core.hospital_profiles FOR SELECT TO zak_cloud_owner USING((SELECT cloud_core.documents_scope(cloud_core.context_hospital())) AND hospital_id=(SELECT cloud_core.context_hospital()));
CREATE POLICY documents_audit_read ON cloud_emr.audit_logs FOR SELECT TO zak_cloud_owner USING(cloud_core.documents_scope(hospital_id) AND action LIKE 'CLOUD_DOCUMENT_%');
CREATE POLICY documents_audit_insert ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(cloud_core.documents_scope(hospital_id) AND "userId"=cloud_core.clinical_actor('DOCTOR') AND action LIKE 'CLOUD_DOCUMENT_%');

CREATE FUNCTION cloud_emr.clinical_documents(task text,d jsonb,req uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE h uuid:=cloud_core.context_hospital();doc text:=cloud_core.clinical_actor('DOCTOR');reg text:=cloud_core.registration_staff();
 now_utc timestamp:=now() AT TIME ZONE 'UTC';yr text:=to_char(now() AT TIME ZONE 'Africa/Lagos','YYYY');rid text;no text;n int;out jsonb;kind text;pat text;
BEGIN
 IF doc IS NULL AND reg IS NULL THEN RAISE EXCEPTION 'Doctor, reception or hospital administrator required' USING ERRCODE='42501';END IF;
 IF d IS NULL OR jsonb_typeof(d)<>'object' THEN d:='{}'::jsonb;END IF;
 PERFORM set_config('zakatech.view','documents',true);
 IF task NOT IN ('list','read') THEN
  IF doc IS NULL THEN RAISE EXCEPTION 'Only doctors issue or void documents' USING ERRCODE='42501';END IF;
  IF req IS NULL THEN RAISE EXCEPTION 'Request key required' USING ERRCODE='22023';END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('cloud:documents:'||h::text,0));
  IF EXISTS(SELECT 1 FROM cloud_emr.audit_logs WHERE hospital_id=h AND id='document-'||req::text) THEN
   SELECT jsonb_build_object('replayed',true,'id',"entityId") INTO out FROM cloud_emr.audit_logs WHERE hospital_id=h AND id='document-'||req::text;
   PERFORM set_config('zakatech.view','',true);RETURN out;
  END IF;
 END IF;
 IF task='list' THEN
  out:=(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x."createdAt" DESC),'[]') FROM (
   SELECT 'REPORT' AS kind,r.id,r."certificateNo",r."reportType" AS title,r."patientId",p."hospitalNumber",p."firstName",p."lastName",r.status,(r."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos') AS "createdAt"
    FROM cloud_emr.medical_reports r LEFT JOIN cloud_emr.patients p ON p.hospital_id=r.hospital_id AND p.id=r."patientId" WHERE r.hospital_id=h AND (reg IS NOT NULL OR r."doctorId"=doc)
   UNION ALL SELECT 'BIRTH',b.id,b."certificateNo",b."childName",b."motherPatientId",p."hospitalNumber",p."firstName",p."lastName",b.status,(b."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos')
    FROM cloud_emr.birth_certificates b LEFT JOIN cloud_emr.patients p ON p.hospital_id=b.hospital_id AND p.id=b."motherPatientId" WHERE b.hospital_id=h AND (reg IS NOT NULL OR b."issuedById"=doc)
   UNION ALL SELECT 'DEATH',c.id,c."certificateNo",c."immediateCause",c."patientId",p."hospitalNumber",p."firstName",p."lastName",c.status,(c."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos')
    FROM cloud_emr.death_certificates c LEFT JOIN cloud_emr.patients p ON p.hospital_id=c.hospital_id AND p.id=c."patientId" WHERE c.hospital_id=h AND (reg IS NOT NULL OR c."certifyingDoctorId"=doc)
   ORDER BY 10 DESC LIMIT 200) x);
 ELSIF task='read' THEN
  kind:=d->>'kind';rid:=d->>'id';
  IF kind='REPORT' THEN SELECT to_jsonb(r)-'hospital_id',r."patientId",r."doctorId" INTO out,pat,no FROM cloud_emr.medical_reports r WHERE hospital_id=h AND id=rid AND (reg IS NOT NULL OR "doctorId"=doc);
  ELSIF kind='BIRTH' THEN SELECT to_jsonb(r)-'hospital_id',r."motherPatientId",coalesce(r."attendingDoctorId",r."issuedById") INTO out,pat,no FROM cloud_emr.birth_certificates r WHERE hospital_id=h AND id=rid AND (reg IS NOT NULL OR "issuedById"=doc);
  ELSIF kind='DEATH' THEN SELECT to_jsonb(r)-'hospital_id',r."patientId",r."certifyingDoctorId" INTO out,pat,no FROM cloud_emr.death_certificates r WHERE hospital_id=h AND id=rid AND (reg IS NOT NULL OR "certifyingDoctorId"=doc);
  ELSE RAISE EXCEPTION 'Unknown document kind' USING ERRCODE='22023';END IF;
  IF out IS NULL THEN RAISE EXCEPTION 'Document not found' USING ERRCODE='P0002';END IF;
  out:=jsonb_build_object('kind',kind,'document',out,
   'patient',(SELECT jsonb_build_object('hospitalNumber',"hospitalNumber",'firstName',"firstName",'lastName',"lastName",'gender',gender::text,'dob',dob) FROM cloud_emr.patients WHERE hospital_id=h AND id=pat),
   'doctor',(SELECT jsonb_build_object('firstName',"firstName",'lastName',"lastName") FROM cloud_emr.users WHERE hospital_id=h AND id=no),
   'hospital',(SELECT profile FROM cloud_core.hospital_profiles WHERE hospital_id=h ORDER BY revision DESC LIMIT 1));
 ELSIF task IN ('report.create','birth.create','death.create') THEN
  rid:=gen_random_uuid()::text;
  IF task='report.create' THEN
   pat:=d->>'patientId';
   IF NOT EXISTS(SELECT 1 FROM cloud_emr.patients WHERE hospital_id=h AND id=pat) OR coalesce(d->>'reportType','') NOT IN ('MEDICAL_REPORT','SICK_LEAVE','FITNESS','REFERRAL','GENERAL')
    OR length(trim(coalesce(d->>'clinicalSummary',''))) NOT BETWEEN 5 AND 12000 OR length(coalesce(d->>'diagnosis',''))>2000 OR length(coalesce(d->>'recommendations',''))>4000
    OR (d->>'sickLeaveDays' IS NOT NULL AND (d->>'sickLeaveDays')::int NOT BETWEEN 1 AND 365) OR ((d->>'startDate') IS NOT NULL AND (d->>'endDate') IS NOT NULL AND (d->>'endDate')::date<(d->>'startDate')::date)
    THEN RAISE EXCEPTION 'Invalid medical report' USING ERRCODE='22023';END IF;
   SELECT count(*)+1 INTO n FROM cloud_emr.medical_reports WHERE hospital_id=h AND "certificateNo" LIKE 'MR-'||yr||'-%';no:='MR-'||yr||'-'||lpad(n::text,5,'0');
   INSERT INTO cloud_emr.medical_reports(hospital_id,id,"certificateNo","patientId","doctorId","reportType","clinicalSummary",diagnosis,recommendations,"sickLeaveDays","startDate","endDate",status,"paymentStatus","updatedAt")
   VALUES(h,rid,no,pat,doc,d->>'reportType',trim(d->>'clinicalSummary'),nullif(trim(coalesce(d->>'diagnosis','')),''),nullif(trim(coalesce(d->>'recommendations','')),''),(d->>'sickLeaveDays')::int,(d->>'startDate')::date,(d->>'endDate')::date,'ISSUED','NOT_BILLED',now_utc);
  ELSIF task='birth.create' THEN
   pat:=nullif(d->>'motherPatientId','');
   IF (pat IS NOT NULL AND NOT EXISTS(SELECT 1 FROM cloud_emr.patients WHERE hospital_id=h AND id=pat)) OR length(trim(coalesce(d->>'childName',''))) NOT BETWEEN 2 AND 200 OR length(trim(coalesce(d->>'motherName',''))) NOT BETWEEN 2 AND 200
    OR coalesce(d->>'sex','') NOT IN ('MALE','FEMALE','INDETERMINATE') OR (d->>'dateOfBirth')::date>(now() AT TIME ZONE 'Africa/Lagos')::date OR (d->>'dateOfBirth')::date<(now() AT TIME ZONE 'Africa/Lagos')::date-36500
    OR (d->>'birthWeightKg' IS NOT NULL AND (d->>'birthWeightKg')::numeric NOT BETWEEN 0.2 AND 8) OR coalesce(d->>'timeOfBirth','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$|^$'
    OR length(coalesce(d->>'fatherName',''))>200 OR length(coalesce(d->>'deliveryMode',''))>100 OR length(trim(coalesce(d->>'placeOfBirth',''))) NOT BETWEEN 2 AND 200
    THEN RAISE EXCEPTION 'Invalid birth certificate' USING ERRCODE='22023';END IF;
   SELECT count(*)+1 INTO n FROM cloud_emr.birth_certificates WHERE hospital_id=h AND "certificateNo" LIKE 'BC-'||yr||'-%';no:='BC-'||yr||'-'||lpad(n::text,5,'0');
   INSERT INTO cloud_emr.birth_certificates(hospital_id,id,"certificateNo","motherPatientId","childName","dateOfBirth","timeOfBirth",sex,"birthWeightKg","fatherName","motherName","deliveryMode","placeOfBirth","attendingDoctorId","issuedById",status,"paymentStatus","updatedAt")
   VALUES(h,rid,no,pat,trim(d->>'childName'),(d->>'dateOfBirth')::date,nullif(d->>'timeOfBirth',''),d->>'sex',(d->>'birthWeightKg')::float8,nullif(trim(coalesce(d->>'fatherName','')),''),trim(d->>'motherName'),nullif(trim(coalesce(d->>'deliveryMode','')),''),trim(d->>'placeOfBirth'),doc,doc,'ISSUED','NOT_BILLED',now_utc);
  ELSE
   pat:=d->>'patientId';
   IF NOT EXISTS(SELECT 1 FROM cloud_emr.patients WHERE hospital_id=h AND id=pat) OR (d->>'dateOfDeath')::date>(now() AT TIME ZONE 'Africa/Lagos')::date OR coalesce(d->>'timeOfDeath','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$|^$'
    OR length(trim(coalesce(d->>'immediateCause',''))) NOT BETWEEN 3 AND 500 OR length(coalesce(d->>'antecedentCauses',''))>1000 OR length(coalesce(d->>'underlyingCauses',''))>1000
    OR coalesce(d->>'mannerOfDeath','') NOT IN ('NATURAL','ACCIDENT','SUICIDE','HOMICIDE','PENDING_INVESTIGATION','UNDETERMINED')
    OR EXISTS(SELECT 1 FROM cloud_emr.death_certificates WHERE hospital_id=h AND "patientId"=pat AND status<>'VOID')
    THEN RAISE EXCEPTION 'Invalid death certificate' USING ERRCODE='22023';END IF;
   SELECT count(*)+1 INTO n FROM cloud_emr.death_certificates WHERE hospital_id=h AND "certificateNo" LIKE 'DC-'||yr||'-%';no:='DC-'||yr||'-'||lpad(n::text,5,'0');
   INSERT INTO cloud_emr.death_certificates(hospital_id,id,"certificateNo","patientId","dateOfDeath","timeOfDeath","immediateCause","antecedentCauses","underlyingCauses","mannerOfDeath","certifyingDoctorId","issuedById",status,"paymentStatus","updatedAt")
   VALUES(h,rid,no,pat,(d->>'dateOfDeath')::date,nullif(d->>'timeOfDeath',''),trim(d->>'immediateCause'),nullif(trim(coalesce(d->>'antecedentCauses','')),''),nullif(trim(coalesce(d->>'underlyingCauses','')),''),d->>'mannerOfDeath',doc,doc,'ISSUED','NOT_BILLED',now_utc);
  END IF;
  out:=jsonb_build_object('id',rid,'certificateNo',no,'kind',CASE task WHEN 'report.create' THEN 'REPORT' WHEN 'birth.create' THEN 'BIRTH' ELSE 'DEATH' END);
 ELSIF task='void' THEN
  kind:=d->>'kind';rid:=d->>'id';
  IF length(trim(coalesce(d->>'reason',''))) NOT BETWEEN 5 AND 1000 THEN RAISE EXCEPTION 'Reason required' USING ERRCODE='22023';END IF;
  IF kind='REPORT' THEN UPDATE cloud_emr.medical_reports SET status='VOID',"updatedAt"=now_utc WHERE hospital_id=h AND id=rid AND "doctorId"=doc AND status<>'VOID';
  ELSIF kind='BIRTH' THEN UPDATE cloud_emr.birth_certificates SET status='VOID',"updatedAt"=now_utc WHERE hospital_id=h AND id=rid AND "issuedById"=doc AND status<>'VOID';
  ELSIF kind='DEATH' THEN UPDATE cloud_emr.death_certificates SET status='VOID',"updatedAt"=now_utc WHERE hospital_id=h AND id=rid AND "certifyingDoctorId"=doc AND status<>'VOID';
  ELSE RAISE EXCEPTION 'Unknown document kind' USING ERRCODE='22023';END IF;
  GET DIAGNOSTICS n=ROW_COUNT;IF n<>1 THEN RAISE EXCEPTION 'Document not found' USING ERRCODE='P0002';END IF;
  out:=jsonb_build_object('id',rid,'voided',true);
 ELSE
  RAISE EXCEPTION 'Unavailable' USING ERRCODE='P0002';
 END IF;
 IF task NOT IN ('list','read') THEN
  INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId","after") VALUES(h,'document-'||req::text,doc,'CLOUD_DOCUMENT_'||upper(replace(task,'.','_')),'ClinicalDocument',rid,CASE WHEN task='void' THEN jsonb_build_object('reason',trim(d->>'reason'),'kind',d->>'kind') ELSE NULL END);
 END IF;
 PERFORM set_config('zakatech.view','',true);
 RETURN out;
END $$;
REVOKE ALL ON FUNCTION cloud_emr.clinical_documents(text,jsonb,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.clinical_documents(text,jsonb,uuid) TO zak_cloud_runtime;
COMMIT;
