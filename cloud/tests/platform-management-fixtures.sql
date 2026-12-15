\set ON_ERROR_STOP on
UPDATE cloud_core.platform_operators SET billing_enabled=true WHERE id='60000000-0000-4000-8000-000000000001';
INSERT INTO cloud_core.identities(id,email) VALUES('20000000-0000-4000-8000-000000000167','onboard-admin@example.invalid'),('20000000-0000-4000-8000-000000000168','onboard-staff@example.invalid');
INSERT INTO cloud_core.sessions(id,identity_id,expires_at) VALUES('30000000-0000-4000-8000-000000000167','20000000-0000-4000-8000-000000000167',now()+interval '1 hour'),('30000000-0000-4000-8000-000000000168','20000000-0000-4000-8000-000000000168',now()+interval '1 hour');
