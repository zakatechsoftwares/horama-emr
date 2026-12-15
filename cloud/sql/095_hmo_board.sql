-- 095: HMO desk board (enrolments with latest eligibility, authorizations, claims) for HMO staff, and claims for
-- cashiers. Read-only; no new policies. Rows come through the existing HMO read policies.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE FUNCTION cloud_emr.hmo_board() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE h uuid:=cloud_core.context_hospital();staff text:=cloud_core.hmo_staff();cash text:=cloud_core.billing_actor('CASH');today date:=(now() AT TIME ZONE 'Africa/Lagos')::date;
BEGIN
 IF staff IS NULL AND cash IS NULL THEN RAISE EXCEPTION 'HMO desk or cashier required' USING ERRCODE='42501';END IF;
 RETURN jsonb_build_object(
  'enrolments',CASE WHEN staff IS NULL THEN '[]'::jsonb ELSE (SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]') FROM (
    SELECT e.id AS "enrolmentId",e.patient_id AS "patientId",p."hospitalNumber",p."firstName",p."lastName",c.name AS insurer,pl.name AS plan,pl.id AS "planId",e.membership_no AS "membershipNo",e.valid_from AS "validFrom",e.valid_until AS "validUntil",
     (SELECT v.decision FROM cloud_emr.cloud_hmo_eligibility_events v WHERE v.hospital_id=e.hospital_id AND v.enrolment_id=e.id ORDER BY v.seq DESC LIMIT 1) AS eligibility,
     CASE WHEN e.valid_until<today THEN 'Expired' WHEN e.valid_until<today+30 THEN 'Expires within 30 days' ELSE 'Current' END AS validity
    FROM cloud_emr.cloud_hmo_enrolments e
    LEFT JOIN cloud_emr.patients p ON p.hospital_id=e.hospital_id AND p.id=e.patient_id
    LEFT JOIN cloud_emr.hmo_companies c ON c.hospital_id=e.hospital_id AND c.id=e.company_id
    LEFT JOIN cloud_emr.cloud_hmo_plans pl ON pl.hospital_id=e.hospital_id AND pl.id=e.plan_id
    WHERE e.hospital_id=h ORDER BY e.created_at DESC LIMIT 200)q) END,
  'authorizations',CASE WHEN staff IS NULL THEN '[]'::jsonb ELSE (SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]') FROM (
    SELECT a.id AS "authorizationId",a."patientId",a.cloud_enrolment_id AS "enrolmentId",p."hospitalNumber",p."firstName",p."lastName",s.name AS service,a.status,a."verificationCode" AS code,
     (a."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos') AS "requestedAt",(a."expiresAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos') AS "expiresAt"
    FROM cloud_emr.hmo_authorizations a
    LEFT JOIN cloud_emr.patients p ON p.hospital_id=a.hospital_id AND p.id=a."patientId"
    LEFT JOIN cloud_emr.services s ON s.hospital_id=a.hospital_id AND s.id=a."serviceId"
    WHERE a.hospital_id=h AND a.cloud_enrolment_id IS NOT NULL ORDER BY a.status<>'PENDING',a."createdAt" DESC LIMIT 200)q) END,
  'claims',(SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]') FROM (
    SELECT c.id AS "claimId",c."invoiceId",c."insurerName" AS insurer,c."claimAmount"::text AS "claimAmount",coalesce(c."amountReceived",0)::text AS received,c.status::text AS status,c."authCode",
     (c."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos') AS "createdAt",(c."submittedAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos') AS "submittedAt"
    FROM cloud_emr.insurance_claims c
    WHERE c.hospital_id=h AND c.notes='CLOUD_HMO_CLAIM' ORDER BY c.status IN ('PAID','REJECTED'),c."createdAt" DESC LIMIT 200)q));
END $$;
REVOKE ALL ON FUNCTION cloud_emr.hmo_board() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.hmo_board() TO zak_cloud_runtime;
COMMIT;
