-- 079: narrow hospital directory and administrator dashboard projections.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE FUNCTION cloud_core.list_authenticated_hospitals(p_identity uuid,p_session uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE result jsonb;
BEGIN
 IF NOT cloud_core.auth_connection() THEN RAISE EXCEPTION 'Authentication connection required' USING ERRCODE='42501';END IF;
 IF NOT EXISTS(SELECT 1 FROM cloud_core.sessions s JOIN cloud_core.identities i ON i.id=s.identity_id WHERE s.id=p_session AND s.identity_id=p_identity AND s.revoked_at IS NULL AND s.expires_at>now() AND i.active) THEN RAISE EXCEPTION 'Session invalid' USING ERRCODE='28000';END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.name,q.id),'[]'::jsonb) INTO result FROM (
 SELECT h.id,h.slug,h.name,h.status,m.role AS "membershipRole",u.role::text AS "staffRole"
 FROM cloud_core.memberships m JOIN cloud_core.hospitals h ON h.id=m.hospital_id JOIN cloud_core.staff_links l ON l.hospital_id=m.hospital_id AND l.identity_id=m.identity_id JOIN cloud_emr.users u ON u.hospital_id=l.hospital_id AND u.id=l.staff_id
 WHERE m.identity_id=p_identity AND m.active AND h.status IN ('ACTIVE','SUSPENDED') AND u."isActive"
 AND ((m.role='HOSPITAL_ADMIN' AND u.role IN ('ADMIN','PROPRIETOR')) OR (m.role='CLINICIAN' AND u.role='DOCTOR') OR (m.role='NURSE' AND u.role='NURSE') OR (m.role='STAFF' AND u.role IN ('RECEPTIONIST','CASHIER','PHARMACIST','LAB_SCIENTIST','LAB_TECHNICIAN','PHYSIOTHERAPIST')))
 ORDER BY h.name,h.id LIMIT 100
 ) q;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION cloud_core.list_authenticated_hospitals(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.list_authenticated_hospitals(uuid,uuid) TO zak_cloud_auth;
CREATE POLICY tenant_admin_staff_event_read ON cloud_core.platform_staff_events FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_core.export_admin_identity() IS NOT NULL);
CREATE FUNCTION cloud_core.read_hospital_admin_portal() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE actor uuid:=cloud_core.export_admin_identity();h uuid:=cloud_core.context_hospital(); hospital jsonb; profile jsonb; sub jsonb; staff jsonb; invoices jsonb; unpaid numeric; offboard jsonb; staff_total int; invoice_total int;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Active linked hospital administrator required' USING ERRCODE='42501';END IF;
 SELECT jsonb_build_object('id',id,'name',name,'slug',slug,'status',status) INTO hospital FROM cloud_core.hospitals WHERE id=h;
 SELECT jsonb_build_object('revision',revision,'profile',p.profile) INTO profile FROM cloud_core.hospital_profiles p WHERE hospital_id=h;
 SELECT jsonb_build_object('planCode',s.plan_code,'status',cloud_core.commercial_status(s.status,s.period_end,now()),'periodEnd',s.period_end,'graceUntil',s.period_end+interval '168 hours') INTO sub FROM cloud_core.subscriptions s WHERE hospital_id=h;
 SELECT count(*) INTO staff_total FROM (SELECT DISTINCT staff_id FROM cloud_core.platform_staff_events WHERE hospital_id=h) q;
 SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q."staffId"),'[]'::jsonb) INTO staff FROM (
 SELECT DISTINCT ON(staff_id) staff_id AS "staffId",native_role AS role,action='LINKED' AS active FROM cloud_core.platform_staff_events WHERE hospital_id=h ORDER BY staff_id,recorded_at DESC,id DESC LIMIT 100
 ) q;
 SELECT count(*),coalesce(sum(i.amount_kobo) FILTER(WHERE r.id IS NULL),0) INTO invoice_total,unpaid FROM cloud_core.subscription_invoices i LEFT JOIN cloud_core.subscription_receipts r ON r.invoice_id=i.id WHERE i.hospital_id=h;
 SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q."periodStart" DESC,q.id),'[]'::jsonb) INTO invoices FROM (
 SELECT i.id,i.plan_code AS "planCode",i.period_start AS "periodStart",i.period_end AS "periodEnd",i.amount_kobo::text AS "amountKobo",CASE WHEN r.id IS NULL THEN 'UNPAID' ELSE 'PAYMENT_ATTESTED' END AS status,r.recorded_at AS "receiptRecordedAt"
 FROM cloud_core.subscription_invoices i LEFT JOIN cloud_core.subscription_receipts r ON r.invoice_id=i.id WHERE i.hospital_id=h ORDER BY i.period_start DESC,i.id LIMIT 24
 ) q;
 offboard:=cloud_core.read_hospital_offboarding();
 RETURN jsonb_build_object('hospital',hospital,'profile',profile,'subscription',coalesce(sub,jsonb_build_object('status','NOT_STARTED')),'staff',staff,'staffTotal',staff_total,'staffScope','OPERATOR_LINKED_STAFF_EVENTS_ONLY','invoices',invoices,'invoiceTotal',invoice_total,'unpaidKobo',unpaid::text,'offboarding',offboard,'clinicalDataIncluded',false,'bankVerifiedBySystem',false);
END $$;
REVOKE ALL ON FUNCTION cloud_core.read_hospital_admin_portal() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.read_hospital_admin_portal() TO zak_cloud_runtime;
COMMIT;
