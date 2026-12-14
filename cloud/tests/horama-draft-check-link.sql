-- Run as the CI owner: a Cloud-only record (as the old Cloud screens made) that holds one draft.
\set ON_ERROR_STOP 1
INSERT INTO cloud_emr.external_imaging(hospital_id,id,encounter_id,actor,exam,indication)
 VALUES ('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-0000000000dc','ci-dc-held','ci-doctor','Fictional scan','Fictional indication');
