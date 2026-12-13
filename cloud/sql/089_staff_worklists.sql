-- 089: named worklists for laboratory, pharmacy, ward nursing and cashier staff.
-- Read-only. Adds narrow owner-side read policies so the worklist can show patient names and test names
-- only for patients with an open order in that department. Runtime grants on clinical tables are unchanged.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE POLICY lab_queue_patient_read ON cloud_emr.patients FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_core.lab_actor('LAB') IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.investigations i WHERE i.hospital_id=patients.hospital_id AND i."patientId"=patients.id AND i.cloud_request_id IS NOT NULL AND i.status IN ('PENDING','IN_PROGRESS','PARTIAL')));
CREATE POLICY lab_queue_service_read ON cloud_emr.services FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND category IN ('LABORATORY','INVESTIGATION') AND cloud_core.lab_actor('LAB') IS NOT NULL);
CREATE POLICY pharmacy_queue_patient_read ON cloud_emr.patients FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_core.pharmacy_actor() IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.prescriptions p WHERE p.hospital_id=patients.hospital_id AND p."patientId"=patients.id AND p.cloud_request_id IS NOT NULL AND p.status IN ('PENDING','PARTIAL')));
CREATE FUNCTION cloud_emr.staff_worklist() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE h uuid:=cloud_core.context_hospital();lab text:=cloud_core.lab_actor('LAB');sci text:=cloud_core.lab_actor('VERIFY');rx text:=cloud_core.pharmacy_actor();nurse text:=cloud_core.clinical_actor('NURSE');cash text:=cloud_core.billing_actor('CASH');
BEGIN
 IF lab IS NOT NULL THEN
  RETURN (SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]') FROM (
   SELECT i.id AS "investigationId",i."patientId",i."encounterId",p."hospitalNumber",p."firstName",p."lastName",s.name AS test,i.urgency,i.status::text AS status,
    CASE i.status::text WHEN 'PENDING' THEN 'Collect specimen' WHEN 'IN_PROGRESS' THEN CASE WHEN i."techId"=lab THEN 'Enter result' ELSE 'In progress (another staff)' END
     ELSE CASE WHEN sci IS NOT NULL AND i."techId"<>sci THEN 'Verify result' ELSE 'Awaiting scientist verification' END END AS "nextStep",
    (i."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos') AS "orderedAt"
   FROM cloud_emr.investigations i
   LEFT JOIN cloud_emr.patients p ON p.hospital_id=i.hospital_id AND p.id=i."patientId"
   LEFT JOIN cloud_emr.services s ON s.hospital_id=i.hospital_id AND s.id=i."serviceId"
   WHERE i.hospital_id=h AND i.cloud_request_id IS NOT NULL AND i.status IN ('PENDING','IN_PROGRESS','PARTIAL') AND cloud_emr.lab_paid(i.id,i."encounterId",i."patientId",i."serviceId")
   ORDER BY CASE i.urgency WHEN 'STAT' THEN 0 WHEN 'URGENT' THEN 1 ELSE 2 END,i."createdAt",i.id LIMIT 100)q);
 ELSIF rx IS NOT NULL THEN
  RETURN (SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]') FROM (
   SELECT l.id AS "lineId",pr."patientId",pr."encounterId",p."hospitalNumber",p."firstName",p."lastName",l."drugName",l.dose,l.frequency,l.duration,l.route,l.quantity,l."dispensedQty",l.status::text AS status,
    (pr."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos') AS "prescribedAt"
   FROM cloud_emr.prescriptions pr JOIN cloud_emr.prescription_lines l ON l.hospital_id=pr.hospital_id AND l."prescriptionId"=pr.id
   LEFT JOIN cloud_emr.patients p ON p.hospital_id=pr.hospital_id AND p.id=pr."patientId"
   WHERE pr.hospital_id=h AND pr.cloud_request_id IS NOT NULL AND pr.status IN ('PENDING','PARTIAL') AND l.status IN ('PENDING','PARTIAL') AND cloud_emr.pharmacy_line_paid(l.id,pr.id,l."drugItemId",l.quantity)
   ORDER BY pr."createdAt",l.id LIMIT 100)q);
 ELSIF nurse IS NOT NULL THEN
  RETURN (SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]') FROM (
   SELECT a.id AS "admissionId",a."patientId",a."wardId",a."bedId",p."hospitalNumber",p."firstName",p."lastName",w.name AS ward,b."bedNo",a.status::text AS status,a."admissionDiagnosis" AS diagnosis,
    (a."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos') AS "admittedAt"
   FROM cloud_emr.admissions a
   LEFT JOIN cloud_emr.patients p ON p.hospital_id=a.hospital_id AND p.id=a."patientId"
   LEFT JOIN cloud_emr.wards w ON w.hospital_id=a.hospital_id AND w.id=a."wardId"
   LEFT JOIN cloud_emr.beds b ON b.hospital_id=a.hospital_id AND b.id=a."bedId"
   WHERE a.hospital_id=h AND cloud_core.assigned_ward(a."wardId") AND a.status IN ('PENDING_BED_ASSIGNMENT','ACTIVE')
   ORDER BY a.status='ACTIVE',w.name,b."bedNo",a."createdAt",a.id LIMIT 100)q);
 ELSIF cash IS NOT NULL THEN
  RETURN (SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]') FROM (
   SELECT i.id AS "invoiceId",i."invoiceNo",i."patientId",i."encounterId",p."hospitalNumber",p."firstName",p."lastName",
    CASE i.notes WHEN 'CLOUD_CONSULTATION' THEN 'Consultation' WHEN 'CLOUD_THEATRE' THEN 'Theatre' ELSE 'Delivery' END AS "billType",
    i."balanceDue"::text AS amount,i.status::text AS status,(i."issuedAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos') AS "issuedAt"
   FROM cloud_emr.invoices i
   LEFT JOIN cloud_emr.patients p ON p.hospital_id=i.hospital_id AND p.id=i."patientId"
   WHERE i.hospital_id=h AND i."paymentType"='OUT_OF_POCKET' AND i.notes IN ('CLOUD_CONSULTATION','CLOUD_THEATRE','CLOUD_DELIVERY') AND i.status IN ('ISSUED','PARTIAL') AND i."balanceDue">0
   ORDER BY i."issuedAt" NULLS LAST,i.id LIMIT 100)q);
 END IF;
 RAISE EXCEPTION 'No staff worklist for this role' USING ERRCODE='42501';
END $$;
REVOKE ALL ON FUNCTION cloud_emr.staff_worklist() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.staff_worklist() TO zak_cloud_runtime;
COMMIT;
