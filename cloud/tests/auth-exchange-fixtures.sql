\set ON_ERROR_STOP on
CREATE ROLE zak_ci_auth LOGIN IN ROLE zak_cloud_auth NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE PASSWORD 'ci-auth-disposable-only';
INSERT INTO cloud_core.auth_issuers(issuer) VALUES('https://identity.example.invalid');
INSERT INTO cloud_core.auth_bindings(issuer,subject,operator_id) VALUES('https://identity.example.invalid','synthetic-operator-1','60000000-0000-4000-8000-000000000001');
INSERT INTO cloud_core.identities(id,email) VALUES('20000000-0000-4000-8000-000000000177','auth-test@example.invalid');
