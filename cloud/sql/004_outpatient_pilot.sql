-- Separate disposable outpatient pilot, not a migration of legacy tables.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
ALTER TABLE cloud_core.memberships DROP CONSTRAINT memberships_role_check;
ALTER TABLE cloud_core.memberships ADD CONSTRAINT memberships_role_check CHECK(role IN ('HOSPITAL_ADMIN','CLINICIAN','STAFF','NURSE'));
CREATE TABLE cloud_clinical.visits (
 hospital_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(), patient_id uuid NOT NULL,
 checked_in_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(hospital_id,id), UNIQUE(hospital_id,id,patient_id),
 FOREIGN KEY(hospital_id,patient_id) REFERENCES cloud_clinical.patients(hospital_id,id),
 FOREIGN KEY(hospital_id,checked_in_by) REFERENCES cloud_core.memberships(hospital_id,identity_id)
);
CREATE TABLE cloud_clinical.vital_signs (
 hospital_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(), visit_id uuid NOT NULL, recorded_by uuid NOT NULL,
 systolic integer NOT NULL CHECK(systolic BETWEEN 1 AND 350),
 diastolic integer NOT NULL CHECK(diastolic BETWEEN 1 AND 250 AND diastolic<=systolic),
 pulse integer NOT NULL CHECK(pulse BETWEEN 1 AND 350),
 temperature_c numeric(4,1) NOT NULL CHECK(temperature_c BETWEEN 20 AND 50),
 recorded_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(hospital_id,id),
 FOREIGN KEY(hospital_id,visit_id) REFERENCES cloud_clinical.visits(hospital_id,id),
 FOREIGN KEY(hospital_id,recorded_by) REFERENCES cloud_core.memberships(hospital_id,identity_id)
);
ALTER TABLE cloud_clinical.encounters ADD COLUMN visit_id uuid;
ALTER TABLE cloud_clinical.encounters ADD FOREIGN KEY(hospital_id,visit_id,patient_id) REFERENCES cloud_clinical.visits(hospital_id,id,patient_id);
CREATE UNIQUE INDEX one_encounter_per_visit ON cloud_clinical.encounters(hospital_id,visit_id) WHERE visit_id IS NOT NULL;
GRANT INSERT(visit_id) ON cloud_clinical.encounters TO zak_cloud_runtime;
CREATE TABLE cloud_clinical.prescriptions (
 hospital_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(), encounter_id uuid NOT NULL, ordered_by uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(hospital_id,id),
 FOREIGN KEY(hospital_id,encounter_id) REFERENCES cloud_clinical.encounters(hospital_id,id),
 FOREIGN KEY(hospital_id,ordered_by) REFERENCES cloud_core.memberships(hospital_id,identity_id)
);
CREATE TABLE cloud_clinical.prescription_lines (
 hospital_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(), prescription_id uuid NOT NULL,
 medication text NOT NULL CHECK(length(trim(medication)) BETWEEN 1 AND 200),
 instructions text NOT NULL CHECK(length(trim(instructions)) BETWEEN 1 AND 1000),
 PRIMARY KEY(hospital_id,id),
 FOREIGN KEY(hospital_id,prescription_id) REFERENCES cloud_clinical.prescriptions(hospital_id,id)
);
CREATE TABLE cloud_clinical.investigations (
 hospital_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(), encounter_id uuid NOT NULL, ordered_by uuid NOT NULL,
 test_name text NOT NULL CHECK(length(trim(test_name)) BETWEEN 1 AND 200),
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(hospital_id,id),
 FOREIGN KEY(hospital_id,encounter_id) REFERENCES cloud_clinical.encounters(hospital_id,id),
 FOREIGN KEY(hospital_id,ordered_by) REFERENCES cloud_core.memberships(hospital_id,identity_id)
);
CREATE INDEX pilot_visits_patient ON cloud_clinical.visits(hospital_id,patient_id,created_at);
CREATE INDEX pilot_vitals_visit ON cloud_clinical.vital_signs(hospital_id,visit_id,recorded_at);
CREATE INDEX pilot_rx_encounter ON cloud_clinical.prescriptions(hospital_id,encounter_id);
CREATE INDEX pilot_rx_lines ON cloud_clinical.prescription_lines(hospital_id,prescription_id);
CREATE INDEX pilot_inv_encounter ON cloud_clinical.investigations(hospital_id,encounter_id);
ALTER TABLE cloud_clinical.visits ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_clinical.visits FORCE ROW LEVEL SECURITY;
CREATE POLICY visits_read ON cloud_clinical.visits FOR SELECT TO zak_cloud_runtime USING(hospital_id=cloud_core.context_hospital() AND cloud_core.clinical_access());
CREATE POLICY visits_insert ON cloud_clinical.visits FOR INSERT TO zak_cloud_runtime WITH CHECK(hospital_id=cloud_core.context_hospital() AND checked_in_by=cloud_core.context_identity() AND (cloud_core.clinical_access('STAFF') OR cloud_core.clinical_access('HOSPITAL_ADMIN')));
GRANT SELECT ON cloud_clinical.visits TO zak_cloud_runtime;
GRANT INSERT(hospital_id,patient_id,checked_in_by) ON cloud_clinical.visits TO zak_cloud_runtime;
ALTER TABLE cloud_clinical.vital_signs ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_clinical.vital_signs FORCE ROW LEVEL SECURITY;
CREATE POLICY vitals_read ON cloud_clinical.vital_signs FOR SELECT TO zak_cloud_runtime USING(hospital_id=cloud_core.context_hospital() AND (cloud_core.clinical_access('NURSE') OR cloud_core.clinical_access('CLINICIAN')));
CREATE POLICY vitals_insert ON cloud_clinical.vital_signs FOR INSERT TO zak_cloud_runtime WITH CHECK(hospital_id=cloud_core.context_hospital() AND recorded_by=cloud_core.context_identity() AND cloud_core.clinical_access('NURSE'));
GRANT SELECT ON cloud_clinical.vital_signs TO zak_cloud_runtime;
GRANT INSERT(hospital_id,visit_id,recorded_by,systolic,diastolic,pulse,temperature_c) ON cloud_clinical.vital_signs TO zak_cloud_runtime;
ALTER TABLE cloud_clinical.prescriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_clinical.prescriptions FORCE ROW LEVEL SECURITY;
CREATE POLICY rx_read ON cloud_clinical.prescriptions FOR SELECT TO zak_cloud_runtime USING(hospital_id=cloud_core.context_hospital() AND cloud_core.clinical_access('CLINICIAN'));
CREATE POLICY rx_insert ON cloud_clinical.prescriptions FOR INSERT TO zak_cloud_runtime WITH CHECK(hospital_id=cloud_core.context_hospital() AND ordered_by=cloud_core.context_identity() AND cloud_core.clinical_access('CLINICIAN') AND EXISTS(SELECT 1 FROM cloud_clinical.encounters e WHERE e.hospital_id=prescriptions.hospital_id AND e.id=prescriptions.encounter_id AND e.clinician_id=cloud_core.context_identity() AND e.status='DRAFT'));
GRANT SELECT ON cloud_clinical.prescriptions TO zak_cloud_runtime;
GRANT INSERT(hospital_id,encounter_id,ordered_by) ON cloud_clinical.prescriptions TO zak_cloud_runtime;
ALTER TABLE cloud_clinical.prescription_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_clinical.prescription_lines FORCE ROW LEVEL SECURITY;
CREATE POLICY rx_line_read ON cloud_clinical.prescription_lines FOR SELECT TO zak_cloud_runtime USING(hospital_id=cloud_core.context_hospital() AND cloud_core.clinical_access('CLINICIAN'));
CREATE POLICY rx_line_insert ON cloud_clinical.prescription_lines FOR INSERT TO zak_cloud_runtime WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_core.clinical_access('CLINICIAN') AND EXISTS(SELECT 1 FROM cloud_clinical.prescriptions p JOIN cloud_clinical.encounters e ON e.hospital_id=p.hospital_id AND e.id=p.encounter_id WHERE p.hospital_id=prescription_lines.hospital_id AND p.id=prescription_lines.prescription_id AND p.ordered_by=cloud_core.context_identity() AND e.clinician_id=cloud_core.context_identity() AND e.status='DRAFT'));
GRANT SELECT ON cloud_clinical.prescription_lines TO zak_cloud_runtime;
GRANT INSERT(hospital_id,prescription_id,medication,instructions) ON cloud_clinical.prescription_lines TO zak_cloud_runtime;
ALTER TABLE cloud_clinical.investigations ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_clinical.investigations FORCE ROW LEVEL SECURITY;
CREATE POLICY inv_read ON cloud_clinical.investigations FOR SELECT TO zak_cloud_runtime USING(hospital_id=cloud_core.context_hospital() AND cloud_core.clinical_access('CLINICIAN'));
CREATE POLICY inv_insert ON cloud_clinical.investigations FOR INSERT TO zak_cloud_runtime WITH CHECK(hospital_id=cloud_core.context_hospital() AND ordered_by=cloud_core.context_identity() AND cloud_core.clinical_access('CLINICIAN') AND EXISTS(SELECT 1 FROM cloud_clinical.encounters e WHERE e.hospital_id=investigations.hospital_id AND e.id=investigations.encounter_id AND e.clinician_id=cloud_core.context_identity() AND e.status='DRAFT'));
GRANT SELECT ON cloud_clinical.investigations TO zak_cloud_runtime;
GRANT INSERT(hospital_id,encounter_id,ordered_by,test_name) ON cloud_clinical.investigations TO zak_cloud_runtime;
COMMIT;
