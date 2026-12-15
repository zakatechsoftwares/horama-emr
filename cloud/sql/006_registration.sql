-- Actual EMR candidate: reviewed registration write path only.
-- Apply only to disposable cloud_emr candidate, after 005.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE TABLE cloud_core.staff_links (
 hospital_id uuid NOT NULL,
 identity_id uuid NOT NULL,
 staff_id text NOT NULL,
 PRIMARY KEY(hospital_id,identity_id),
 UNIQUE(hospital_id,staff_id),
 FOREIGN KEY(hospital_id,identity_id) REFERENCES cloud_core.memberships(hospital_id,identity_id) ON DELETE RESTRICT,
 FOREIGN KEY(hospital_id,staff_id) REFERENCES cloud_emr.users(hospital_id,id) ON DELETE RESTRICT
);
ALTER TABLE cloud_core.staff_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.staff_links FORCE ROW LEVEL SECURITY;
CREATE POLICY own_staff_link ON cloud_core.staff_links FOR SELECT TO zak_cloud_runtime
 USING(hospital_id=cloud_core.context_hospital() AND identity_id=cloud_core.context_identity() AND cloud_core.clinical_access());
GRANT SELECT ON cloud_core.staff_links TO zak_cloud_runtime;
-- No runtime/control-plane write grant; provisioning requires a separately reviewed workflow.
CREATE POLICY own_staff_record ON cloud_emr.users FOR SELECT TO zak_cloud_runtime
 USING(hospital_id=cloud_core.context_hospital() AND EXISTS(
 SELECT 1 FROM cloud_core.staff_links l WHERE l.hospital_id=users.hospital_id AND l.staff_id=users.id AND l.identity_id=cloud_core.context_identity()));
GRANT SELECT(hospital_id,id,role,"isActive") ON cloud_emr.users TO zak_cloud_runtime;

CREATE FUNCTION cloud_core.registration_staff() RETURNS text LANGUAGE sql STABLE SECURITY INVOKER
SET search_path=pg_catalog,cloud_core,cloud_emr
AS $$
 SELECT u.id FROM cloud_core.staff_links l
 JOIN cloud_emr.users u ON u.hospital_id=l.hospital_id AND u.id=l.staff_id
 WHERE l.hospital_id=cloud_core.context_hospital() AND l.identity_id=cloud_core.context_identity()
 AND u."isActive" AND cloud_core.live_session()
 AND ((cloud_core.clinical_access('STAFF') AND u.role='RECEPTIONIST')
 OR (cloud_core.clinical_access('HOSPITAL_ADMIN') AND u.role IN ('ADMIN','PROPRIETOR')))
$$;
REVOKE ALL ON FUNCTION cloud_core.registration_staff() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.registration_staff() TO zak_cloud_runtime;

CREATE POLICY candidate_patient_insert ON cloud_emr.patients FOR INSERT TO zak_cloud_runtime
 WITH CHECK(hospital_id=cloud_core.context_hospital()
 AND "registeredById"=cloud_core.registration_staff()
 AND "hospitalNumber" ~ '^[A-Z0-9][A-Z0-9/-]{0,39}$'
 AND length(trim("firstName")) BETWEEN 1 AND 100
 AND length(trim("lastName")) BETWEEN 1 AND 100);
GRANT INSERT(hospital_id,id,"hospitalNumber","firstName","lastName","registeredById","updatedAt") ON cloud_emr.patients TO zak_cloud_runtime;

-- Audit is database-generated, append-only for runtime, and contains no demographic payload.
-- The table owner is NOLOGIN/NOBYPASSRLS. FORCE RLS requires a narrowly scoped INSERT policy.
CREATE POLICY registration_audit_writer ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner
 WITH CHECK(action='PATIENT_REGISTERED' AND entity='Patient' AND "userId" IS NOT NULL AND "entityId" IS NOT NULL
 AND hospital_id=cloud_core.context_hospital());
CREATE FUNCTION cloud_emr.record_patient_registration() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr
AS $$
BEGIN
 -- Runtime writes always have verified registration staff under the INSERT policy.
 -- Do not synthesize actor IDs for bulk imports; those require separate audited migration.
 IF NEW."registeredById" IS NULL THEN RAISE EXCEPTION 'registration actor required'; END IF;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId")
 VALUES(NEW.hospital_id,gen_random_uuid()::text,NEW."registeredById",'PATIENT_REGISTERED','Patient',NEW.id);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION cloud_emr.record_patient_registration() FROM PUBLIC;
CREATE TRIGGER patient_registration_audit AFTER INSERT ON cloud_emr.patients
 FOR EACH ROW EXECUTE FUNCTION cloud_emr.record_patient_registration();
COMMIT;
