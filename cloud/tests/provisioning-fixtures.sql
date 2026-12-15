\set ON_ERROR_STOP on
CREATE ROLE zak_ci_provision LOGIN IN ROLE zak_cloud_provision NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE PASSWORD 'ci-provision-disposable-only';
INSERT INTO cloud_core.platform_operators(id,email,active) VALUES
 ('60000000-0000-4000-8000-000000000001','operator-a@example.invalid',true),
 ('60000000-0000-4000-8000-000000000002','operator-b@example.invalid',true),
 ('60000000-0000-4000-8000-000000000003','operator-disabled@example.invalid',false);
INSERT INTO cloud_core.platform_operator_sessions(id,operator_id,expires_at,revoked_at) VALUES
 ('61000000-0000-4000-8000-000000000001','60000000-0000-4000-8000-000000000001',now()+interval '1 hour',NULL),
 ('61000000-0000-4000-8000-000000000002','60000000-0000-4000-8000-000000000002',now()+interval '1 hour',NULL),
 ('61000000-0000-4000-8000-000000000003','60000000-0000-4000-8000-000000000003',now()+interval '1 hour',NULL),
 ('61000000-0000-4000-8000-000000000004','60000000-0000-4000-8000-000000000001',now()+interval '1 hour',now());
