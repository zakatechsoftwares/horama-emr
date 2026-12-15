-- Disposable CI synthetic data only. No real hospital or staff identities.
SET ROLE zak_cloud_control;
BEGIN;
INSERT INTO cloud_core.hospitals(id,slug,name,status) VALUES
 ('10000000-0000-4000-8000-000000000001','fictional-a','Fictional Hospital A','ACTIVE'),
 ('10000000-0000-4000-8000-000000000002','fictional-b','Fictional Hospital B','ACTIVE');
INSERT INTO cloud_core.identities(id,email) VALUES
 ('20000000-0000-4000-8000-000000000001','admin-a@example.invalid'),
 ('20000000-0000-4000-8000-000000000002','admin-b@example.invalid'),
 ('20000000-0000-4000-8000-000000000003','staff-a@example.invalid');
INSERT INTO cloud_core.memberships(hospital_id,identity_id,role) VALUES
 ('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','HOSPITAL_ADMIN'),
 ('10000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002','HOSPITAL_ADMIN'),
 ('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000003','STAFF');
-- This value is a synthetic test amount in kobo, NOT a commercial price.
INSERT INTO cloud_core.plans(code,name,monthly_minor_units) VALUES ('CI_PLAN','Synthetic plan',100);
INSERT INTO cloud_core.subscriptions(hospital_id,plan_code,status,period_start,period_end)
SELECT id,'CI_PLAN','TRIAL',now(),now()+interval '30 days' FROM cloud_core.hospitals;
INSERT INTO cloud_core.hospital_settings(hospital_id,setting_key,setting_value)
SELECT id,'HOSPITAL_NAME',name FROM cloud_core.hospitals;
COMMIT;
RESET ROLE;
