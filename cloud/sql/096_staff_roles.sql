-- 096: add ACCOUNTANT and RADIOLOGIST as invitable hospital staff roles (membership role STAFF).
-- Each existing definition is rewritten in place by an exact, single-occurrence text replacement of its role list,
-- so nothing else in those functions changes. The migration aborts if any expected text is missing or repeated.
BEGIN;
-- Helper is created before switching role (the owner role cannot create temporary objects on staging).
CREATE FUNCTION pg_temp.patch_function(fn regprocedure,old text,new text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE def text:=pg_get_functiondef(fn);n int;
BEGIN
 n:=(length(def)-length(replace(def,old,'')))/length(old);
 IF n<>1 THEN RAISE EXCEPTION 'Expected one occurrence in %, found %',fn,n;END IF;
 EXECUTE replace(def,old,new);
END $$;
SET LOCAL ROLE zak_cloud_owner;
SELECT pg_temp.patch_function('cloud_core.link_onboarded_staff(uuid,uuid,uuid,uuid,jsonb,uuid)',
 $x$WHEN 'PHYSIOTHERAPIST' THEN 'STAFF' END$x$,$x$WHEN 'PHYSIOTHERAPIST' THEN 'STAFF' WHEN 'ACCOUNTANT' THEN 'STAFF' WHEN 'RADIOLOGIST' THEN 'STAFF' END$x$);
SELECT pg_temp.patch_function('cloud_core.staff_password_lookup(text,text,text)',
 $x$u.role IN ('RECEPTIONIST','CASHIER','PHARMACIST','LAB_SCIENTIST','LAB_TECHNICIAN','PHYSIOTHERAPIST')$x$,$x$u.role IN ('RECEPTIONIST','CASHIER','PHARMACIST','LAB_SCIENTIST','LAB_TECHNICIAN','PHYSIOTHERAPIST','ACCOUNTANT','RADIOLOGIST')$x$);
SELECT pg_temp.patch_function('cloud_core.list_authenticated_hospitals(uuid,uuid)',
 $x$u.role IN ('RECEPTIONIST','CASHIER','PHARMACIST','LAB_SCIENTIST','LAB_TECHNICIAN','PHYSIOTHERAPIST')$x$,$x$u.role IN ('RECEPTIONIST','CASHIER','PHARMACIST','LAB_SCIENTIST','LAB_TECHNICIAN','PHYSIOTHERAPIST','ACCOUNTANT','RADIOLOGIST')$x$);
SELECT pg_temp.patch_function('cloud_core.admin_invite(text,text,text,text,text,text,text)',
 $x$NOT IN ('NURSE','DOCTOR','RECEPTIONIST','LAB_TECHNICIAN','LAB_SCIENTIST','CASHIER','PHARMACIST','PHYSIOTHERAPIST')$x$,$x$NOT IN ('NURSE','DOCTOR','RECEPTIONIST','LAB_TECHNICIAN','LAB_SCIENTIST','CASHIER','PHARMACIST','PHYSIOTHERAPIST','ACCOUNTANT','RADIOLOGIST')$x$);
ALTER POLICY self_native_insert ON cloud_emr.users WITH CHECK(hospital_id=cloud_core.context_hospital() AND role IN ('NURSE','DOCTOR','RECEPTIONIST','LAB_TECHNICIAN','LAB_SCIENTIST','CASHIER','PHARMACIST','PHYSIOTHERAPIST','ACCOUNTANT','RADIOLOGIST') AND cloud_core.export_admin_identity() IS NOT NULL);
ALTER TABLE cloud_core.platform_staff_events DROP CONSTRAINT event_actor, ADD CONSTRAINT event_actor CHECK ((invited_by IS NULL AND operator_id IS NOT NULL AND session_id IS NOT NULL) OR (invited_by IS NOT NULL AND operator_id IS NULL AND session_id IS NULL AND action='LINKED' AND native_role IN ('NURSE','DOCTOR','RECEPTIONIST','LAB_TECHNICIAN','LAB_SCIENTIST','CASHIER','PHARMACIST','PHYSIOTHERAPIST','ACCOUNTANT','RADIOLOGIST')));
-- Role helpers for the new modules.
CREATE FUNCTION cloud_core.staff_actor(p_roles text[]) RETURNS text LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
 SELECT u.id FROM cloud_core.staff_links l
 JOIN cloud_core.memberships m ON m.hospital_id=l.hospital_id AND m.identity_id=l.identity_id
 JOIN cloud_core.identities a ON a.id=l.identity_id
 JOIN cloud_core.sessions s ON s.identity_id=a.id AND s.id=cloud_core.context_session()
 JOIN cloud_core.hospitals h ON h.id=l.hospital_id
 JOIN cloud_emr.users u ON u.hospital_id=l.hospital_id AND u.id=l.staff_id
 WHERE l.hospital_id=cloud_core.context_hospital() AND l.identity_id=cloud_core.context_identity()
 AND a.active AND m.active AND s.revoked_at IS NULL AND s.expires_at>now() AND u."isActive" AND h.status IN ('ACTIVE','SUSPENDED')
 AND u.role::text=ANY(p_roles)
 AND ((m.role='HOSPITAL_ADMIN' AND u.role IN ('ADMIN','PROPRIETOR')) OR (m.role='CLINICIAN' AND u.role='DOCTOR') OR (m.role='NURSE' AND u.role='NURSE') OR (m.role='STAFF' AND u.role NOT IN ('ADMIN','PROPRIETOR','DOCTOR','NURSE')))
$$;
REVOKE ALL ON FUNCTION cloud_core.staff_actor(text[]) FROM PUBLIC;
COMMIT;
