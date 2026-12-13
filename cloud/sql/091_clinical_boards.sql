-- 091: maternity and theatre boards for the Cloud screens. Read-only; no new policies.
-- Also makes the 089/090 role checks run once per query. Every row comes through the existing owner-side RLS (assigned doctor, assigned ward nurse, theatre team).
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE FUNCTION cloud_emr.clinical_board(kind text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE h uuid:=cloud_core.context_hospital();doc text:=cloud_core.clinical_actor('DOCTOR');nurse text:=cloud_core.clinical_actor('NURSE');now_utc timestamp:=now() AT TIME ZONE 'UTC';
BEGIN
 IF doc IS NULL AND nurse IS NULL THEN RAISE EXCEPTION 'Doctor or nurse required' USING ERRCODE='42501';END IF;
 IF kind='maternity' THEN
  RETURN jsonb_build_object(
   'antenatal',(SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]') FROM (
     SELECT b.id AS "bookingId",b."patientId",p."hospitalNumber",p."firstName",p."lastName",b."ancNumber",b.gravida,b.para,b.edd,
      CASE WHEN b.lmp IS NULL THEN NULL ELSE ((now_utc::date-b.lmp::date)/7)::int END AS "gestationWeeks",b.status
     FROM cloud_emr.anc_bookings b LEFT JOIN cloud_emr.patients p ON p.hospital_id=b.hospital_id AND p.id=b."patientId"
     WHERE b.hospital_id=h AND coalesce(b.status,'') NOT IN ('DELIVERED','CLOSED','CANCELLED') ORDER BY b.edd NULLS LAST,b.id LIMIT 100)q),
   'labour',(SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]') FROM (
     SELECT r.id AS "labourId",r."patientId",r."admissionId",r."ancBookingId" AS "bookingId",p."hospitalNumber",p."firstName",p."lastName",r.parity,r.status,r.cloud_fetus_count AS fetuses,
      (r."activeLabourDiagnosisTime" AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos') AS "activeLabourAt",
      (SELECT o."cervicalDilatationCm" FROM cloud_emr.labour_observations o WHERE o.hospital_id=r.hospital_id AND o."labourRecordId"=r.id AND o."cervicalDilatationCm" IS NOT NULL ORDER BY o."observationTime" DESC LIMIT 1) AS "lastDilatationCm",
      (SELECT max(o."observationTime") AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos' FROM cloud_emr.labour_observations o WHERE o.hospital_id=r.hospital_id AND o."labourRecordId"=r.id) AS "lastObservationAt"
     FROM cloud_emr.labour_records r LEFT JOIN cloud_emr.patients p ON p.hospital_id=r.hospital_id AND p.id=r."patientId"
     WHERE r.hospital_id=h AND r.cloud_fetus_count IS NOT NULL AND (r.status='ACTIVE' OR r."deliveryTime">now_utc-interval '3 days') ORDER BY r.status<>'ACTIVE',r."activeLabourDiagnosisTime" DESC LIMIT 100)q),
   'babies',(SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]') FROM (
     SELECT d.id AS "outcomeId",d."labourRecordId" AS "labourId",r."patientId" AS "motherId",p."firstName" AS "motherFirstName",p."lastName" AS "motherLastName",p."hospitalNumber",d.cloud_baby_number AS "babyNumber",d."babyOutcome",d."babySex",d."babyBirthWeightG"::text AS "birthWeightG",
      (d."deliveryDatetime" AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos') AS "deliveredAt",d."babyPatientId" IS NOT NULL AS registered
     FROM cloud_emr.labour_delivery_outcome d JOIN cloud_emr.labour_records r ON r.hospital_id=d.hospital_id AND r.id=d."labourRecordId"
     LEFT JOIN cloud_emr.patients p ON p.hospital_id=r.hospital_id AND p.id=r."patientId"
     WHERE d.hospital_id=h AND d.cloud_baby_number IS NOT NULL AND d."deliveryDatetime">now_utc-interval '14 days' ORDER BY d."deliveryDatetime" DESC,d.cloud_baby_number LIMIT 100)q));
 ELSIF kind='theatre' THEN
  RETURN (SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]') FROM (
   SELECT c.id AS "caseId",c."patientId",c."encounterId",c."admissionId",p."hospitalNumber",p."firstName",p."lastName",c."procedureName" AS procedure,c.priority,c.status::text AS status,
    (c."scheduledStart" AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos') AS "scheduledStart",
    nullif(trim(coalesce(s."firstName",'')||' '||coalesce(s."lastName",'')),'') AS surgeon,
    CASE WHEN c."surgeonId"=doc THEN 'Surgeon' WHEN c."anaesthetistId"=doc THEN 'Anaesthetist' WHEN c."scrubNurseId"=nurse THEN 'Scrub nurse' WHEN c."circulatingNurseId"=nurse THEN 'Circulating nurse' ELSE 'Ward' END AS "myRole"
   FROM cloud_emr.theater_cases c
   LEFT JOIN cloud_emr.patients p ON p.hospital_id=c.hospital_id AND p.id=c."patientId"
   LEFT JOIN cloud_emr.users s ON s.hospital_id=c.hospital_id AND s.id=c."surgeonId"
   WHERE c.hospital_id=h AND c.cloud_booking_request IS NOT NULL AND c.status<>'CANCELLED'
    AND (c.status<>'COMPLETED' OR c."updatedAt">now_utc-interval '3 days') AND c."scheduledStart">now_utc-interval '14 days'
   ORDER BY c.status='COMPLETED',c."scheduledStart",c.id LIMIT 100)q);
 END IF;
 RAISE EXCEPTION 'Unavailable' USING ERRCODE='P0002';
END $$;
REVOKE ALL ON FUNCTION cloud_emr.clinical_board(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.clinical_board(text) TO zak_cloud_runtime;
-- Evaluate role checks once per query (InitPlan) instead of once per row in the 089/090 policies.
ALTER POLICY lab_queue_patient_read ON cloud_emr.patients USING(hospital_id=(SELECT cloud_core.context_hospital()) AND (SELECT cloud_core.lab_actor('LAB')) IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.investigations i WHERE i.hospital_id=patients.hospital_id AND i."patientId"=patients.id AND i.cloud_request_id IS NOT NULL AND i.status IN ('PENDING','IN_PROGRESS','PARTIAL')));
ALTER POLICY lab_queue_service_read ON cloud_emr.services USING(hospital_id=(SELECT cloud_core.context_hospital()) AND category IN ('LABORATORY','INVESTIGATION') AND (SELECT cloud_core.lab_actor('LAB')) IS NOT NULL);
ALTER POLICY pharmacy_queue_patient_read ON cloud_emr.patients USING(hospital_id=(SELECT cloud_core.context_hospital()) AND (SELECT cloud_core.pharmacy_actor()) IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.prescriptions p WHERE p.hospital_id=patients.hospital_id AND p."patientId"=patients.id AND p.cloud_request_id IS NOT NULL AND p.status IN ('PENDING','PARTIAL')));
ALTER POLICY reception_open_appointments ON cloud_emr.appointments USING(hospital_id=(SELECT cloud_core.context_hospital()) AND status IN ('PENDING','CONFIRMED') AND (SELECT cloud_core.registration_staff()) IS NOT NULL);
ALTER POLICY admin_finance_invoice_read ON cloud_emr.invoices USING(hospital_id=(SELECT cloud_core.context_hospital()) AND (SELECT current_setting('zakatech.view',true))='finance_summary' AND (SELECT cloud_core.hmo_admin()) IS NOT NULL);
ALTER POLICY admin_finance_payment_read ON cloud_emr.payments USING(hospital_id=(SELECT cloud_core.context_hospital()) AND (SELECT current_setting('zakatech.view',true))='finance_summary' AND (SELECT cloud_core.hmo_admin()) IS NOT NULL);
COMMIT;
