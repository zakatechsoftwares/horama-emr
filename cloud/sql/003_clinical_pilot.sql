-- Clinical isolation pilot: separate schema, not a migration of existing EMR tables.
BEGIN;
CREATE SCHEMA cloud_clinical AUTHORIZATION zak_cloud_owner;
SET LOCAL ROLE zak_cloud_owner;
REVOKE ALL ON SCHEMA cloud_clinical FROM PUBLIC;
GRANT USAGE ON SCHEMA cloud_clinical TO zak_cloud_runtime;

-- The clinical control plane has no read/write grants to clinical data.
CREATE FUNCTION cloud_core.live_session() RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER
SET search_path=pg_catalog,cloud_core
AS $$ SELECT EXISTS (SELECT 1 FROM cloud_core.sessions s
 WHERE s.id=cloud_core.context_session() AND s.identity_id=cloud_core.context_identity()
 AND s.revoked_at IS NULL AND s.expires_at>now()) $$;
REVOKE ALL ON FUNCTION cloud_core.live_session() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.live_session() TO zak_cloud_runtime;
CREATE FUNCTION cloud_core.clinical_access(required_role text DEFAULT NULL) RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,cloud_core
AS $$ SELECT cloud_core.live_session() AND cloud_core.has_membership(required_role)
 AND EXISTS(SELECT 1 FROM cloud_core.hospitals h WHERE h.id=cloud_core.context_hospital() AND h.status IN ('ACTIVE','SUSPENDED')) $$;
REVOKE ALL ON FUNCTION cloud_core.clinical_access(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.clinical_access(text) TO zak_cloud_runtime;

CREATE TABLE cloud_clinical.patients (
 hospital_id uuid NOT NULL REFERENCES cloud_core.hospitals(id),
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 hospital_number text NOT NULL CHECK (hospital_number ~ '^[A-Z0-9][A-Z0-9/-]{0,39}$'),
 first_name text NOT NULL CHECK (length(trim(first_name)) BETWEEN 1 AND 100),
 last_name text NOT NULL CHECK (length(trim(last_name)) BETWEEN 1 AND 100),
 registered_by uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (hospital_id,id),
 UNIQUE (hospital_id,hospital_number),
 FOREIGN KEY (hospital_id,registered_by) REFERENCES cloud_core.memberships(hospital_id,identity_id)
);
CREATE TABLE cloud_clinical.encounters (
 hospital_id uuid NOT NULL,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 patient_id uuid NOT NULL,
 clinician_id uuid NOT NULL,
 presenting_complaint text NOT NULL CHECK (length(trim(presenting_complaint)) BETWEEN 1 AND 4000),
 status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','SUBMITTED','LOCKED')),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(hospital_id,id),
 FOREIGN KEY(hospital_id,patient_id) REFERENCES cloud_clinical.patients(hospital_id,id),
 FOREIGN KEY(hospital_id,clinician_id) REFERENCES cloud_core.memberships(hospital_id,identity_id)
);
CREATE INDEX cloud_encounters_patient_idx ON cloud_clinical.encounters(hospital_id,patient_id,created_at DESC);

ALTER TABLE cloud_clinical.patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_clinical.patients FORCE ROW LEVEL SECURITY;
CREATE POLICY patient_read ON cloud_clinical.patients FOR SELECT TO zak_cloud_runtime
 USING(hospital_id=cloud_core.context_hospital() AND cloud_core.clinical_access());
CREATE POLICY patient_insert ON cloud_clinical.patients FOR INSERT TO zak_cloud_runtime
 WITH CHECK(hospital_id=cloud_core.context_hospital() AND registered_by=cloud_core.context_identity()
 AND cloud_core.clinical_access() AND (cloud_core.has_membership('STAFF') OR cloud_core.has_membership('HOSPITAL_ADMIN')));
GRANT SELECT ON cloud_clinical.patients TO zak_cloud_runtime;
GRANT INSERT(hospital_id,hospital_number,first_name,last_name,registered_by) ON cloud_clinical.patients TO zak_cloud_runtime;

ALTER TABLE cloud_clinical.encounters ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_clinical.encounters FORCE ROW LEVEL SECURITY;
CREATE POLICY encounter_read ON cloud_clinical.encounters FOR SELECT TO zak_cloud_runtime
 USING(hospital_id=cloud_core.context_hospital() AND cloud_core.clinical_access('CLINICIAN'));
CREATE POLICY encounter_insert ON cloud_clinical.encounters FOR INSERT TO zak_cloud_runtime
 WITH CHECK(hospital_id=cloud_core.context_hospital() AND clinician_id=cloud_core.context_identity()
 AND cloud_core.clinical_access('CLINICIAN') AND status='DRAFT');
GRANT SELECT ON cloud_clinical.encounters TO zak_cloud_runtime;
GRANT INSERT(hospital_id,patient_id,clinician_id,presenting_complaint) ON cloud_clinical.encounters TO zak_cloud_runtime;
-- No UPDATE or DELETE in this first pilot. No subscription-status care restriction.
COMMIT;
