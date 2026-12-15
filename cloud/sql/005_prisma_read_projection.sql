-- Dedicated read-only access for the candidate repository. No broad table grants.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
GRANT SELECT(hospital_id) ON cloud_emr.patients, cloud_emr.visits, cloud_emr.encounters TO zak_cloud_runtime;
COMMIT;
