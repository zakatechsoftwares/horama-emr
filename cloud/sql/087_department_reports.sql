BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE POLICY clinician_followups ON cloud_emr.appointments FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND "doctorId"=cloud_core.clinical_actor('DOCTOR') AND cloud_source_encounter_id IS NOT NULL);
CREATE POLICY cashier_own_payments ON cloud_emr.payments FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND "processedById"=cloud_core.billing_actor('CASH'));
CREATE TABLE cloud_emr.external_imaging (
 hospital_id uuid NOT NULL,id uuid NOT NULL, encounter_id text NOT NULL, actor text NOT NULL, exam text NOT NULL, indication text NOT NULL,
 ordered_at timestamptz NOT NULL DEFAULT now(),report text,source_ref text,reviewed_at timestamptz,
 PRIMARY KEY(hospital_id,id),FOREIGN KEY(hospital_id,encounter_id) REFERENCES cloud_emr.encounters(hospital_id,id),
 CHECK(length(trim(exam)) BETWEEN 1 AND 200 AND length(trim(indication)) BETWEEN 1 AND 4000),
 CHECK((report IS NULL AND reviewed_at IS NULL AND source_ref IS NULL) OR (report IS NOT NULL AND source_ref IS NOT NULL AND length(trim(report)) BETWEEN 1 AND 12000 AND length(trim(source_ref)) BETWEEN 1 AND 240 AND reviewed_at IS NOT NULL))
);
ALTER TABLE cloud_emr.external_imaging ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_emr.external_imaging FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_emr.external_imaging FROM PUBLIC,zak_cloud_runtime;
CREATE POLICY assigned_imaging ON cloud_emr.external_imaging TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND actor=cloud_core.clinical_actor('DOCTOR')) WITH CHECK(hospital_id=cloud_core.context_hospital() AND actor=cloud_core.clinical_actor('DOCTOR'));
CREATE FUNCTION cloud_emr.department_report(task text,fields jsonb,req uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE h uuid:=cloud_core.context_hospital();doc text;today date:=(now() AT TIME ZONE 'Africa/Lagos')::date;
BEGIN
 IF task='stock' AND cloud_core.pharmacy_actor() IS NOT NULL THEN
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]') FROM (SELECT d.id AS "drugItemId",d."genericName",d.strength,l.batch_number,l.quantity,l.expiry_date,CASE WHEN l.expiry_date<=today THEN 'Expired or due today' WHEN l.expiry_date<=today+90 THEN 'Within 90 days' ELSE 'Later' END AS expiry FROM cloud_emr.cloud_shop_lots l JOIN cloud_emr.drug_items d ON d.hospital_id=h AND d.id=l.drug_id WHERE l.hospital_id=h ORDER BY l.expiry_date,l.id LIMIT 250)q);
 ELSIF task='receipts' AND cloud_core.billing_actor('CASH') IS NOT NULL THEN
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]') FROM (SELECT ("paidAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos')::date AS day,method,count(*) AS receipts,sum(amount)::text AS total FROM cloud_emr.payments WHERE hospital_id=h AND "processedById"=cloud_core.billing_actor('CASH') AND ("paidAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos')::date BETWEEN today-29 AND today GROUP BY 1,2 ORDER BY 1 DESC)q);
 END IF;
 doc:=cloud_core.clinical_actor('DOCTOR');
 IF doc IS NULL THEN RAISE EXCEPTION 'Denied' USING ERRCODE='42501';END IF;
 IF task='followups' THEN
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]') FROM (SELECT "patientId",cloud_source_encounter_id AS "encounterId",date AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos' AS lagos_time,reason,status FROM cloud_emr.appointments WHERE hospital_id=h AND "doctorId"=doc AND cloud_source_encounter_id IS NOT NULL AND status IN ('PENDING','CONFIRMED') ORDER BY date LIMIT 150)q);
 ELSIF task='history' THEN
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]') FROM (SELECT id,"visitId","historyOfPresentingComplaint","managementPlan",cloud_completion_note,"lockedAt" FROM cloud_emr.encounters WHERE hospital_id=h AND "doctorId"=doc AND "patientId"=fields->>0 AND status='LOCKED' ORDER BY "lockedAt" DESC LIMIT 50)q);
 ELSIF task='imaging.request' THEN
 INSERT INTO cloud_emr.external_imaging(hospital_id,id,encounter_id,actor,exam,indication) SELECT h,req,id,doc,fields->>1,fields->>2 FROM cloud_emr.encounters WHERE hospital_id=h AND id=fields->>0 AND "doctorId"=doc AND status IN ('DRAFT','SUBMITTED');
 IF FOUND THEN RETURN jsonb_build_object('requestId',req,'sentExternally',false);END IF;
 ELSIF task='imaging.report' THEN
 UPDATE cloud_emr.external_imaging SET source_ref=fields->>1,report=fields->>2,reviewed_at=now() WHERE hospital_id=h AND actor=doc AND id::text=fields->>0 AND report IS NULL AND encounter_id=fields->>3;
 IF FOUND THEN RETURN jsonb_build_object('reviewed',true);END IF;
 ELSIF task='imaging.list' THEN
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]') FROM (SELECT id,encounter_id,exam,indication,ordered_at,source_ref,report,reviewed_at FROM cloud_emr.external_imaging WHERE hospital_id=h AND actor=doc ORDER BY reviewed_at NULLS FIRST,ordered_at DESC LIMIT 100)q);
 END IF;
 RAISE EXCEPTION 'Unavailable' USING ERRCODE='P0002';
END $$;
REVOKE ALL ON FUNCTION cloud_emr.department_report(text,jsonb,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.department_report(text,jsonb,uuid) TO zak_cloud_runtime;
COMMIT;
