-- Phase 77 NextAuth extension: reviewed offline bindings and staff password verifier.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE TABLE cloud_core.staff_login_credentials(
 hospital_id uuid NOT NULL,login_name text NOT NULL CHECK(login_name ~ '^[a-z0-9][a-z0-9._-]{1,79}$'),
 identity_id uuid NOT NULL UNIQUE,issuer text NOT NULL,subject text NOT NULL,
 password_hash text NOT NULL CHECK(password_hash ~ '^scrypt:[0-9a-f]{64}:[0-9a-f]{64}$'),
 active boolean NOT NULL DEFAULT true,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(hospital_id,login_name),FOREIGN KEY(hospital_id,identity_id) REFERENCES cloud_core.memberships(hospital_id,identity_id),
 FOREIGN KEY(issuer,subject) REFERENCES cloud_core.auth_bindings(issuer,subject)
);
-- A fixed-size limiter: global row and one row per enrolled identity. No rows for arbitrary usernames.
CREATE TABLE cloud_core.staff_login_budget(
 bucket text PRIMARY KEY,window_start timestamptz NOT NULL,attempts int NOT NULL CHECK(attempts>0)
);
ALTER TABLE cloud_core.staff_login_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.staff_login_credentials FORCE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.staff_login_budget ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.staff_login_budget FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_core.staff_login_credentials,cloud_core.staff_login_budget FROM PUBLIC,zak_cloud_runtime,zak_cloud_provision,zak_cloud_control,zak_cloud_auth;
CREATE POLICY staff_credential_read ON cloud_core.staff_login_credentials FOR SELECT TO zak_cloud_owner USING(cloud_core.auth_connection() AND active);
CREATE POLICY staff_budget_access ON cloud_core.staff_login_budget FOR ALL TO zak_cloud_owner USING(cloud_core.auth_connection()) WITH CHECK(cloud_core.auth_connection());
CREATE POLICY auth_staff_link_read ON cloud_core.staff_links FOR SELECT TO zak_cloud_owner USING(cloud_core.auth_connection());
CREATE POLICY auth_native_user_read ON cloud_emr.users FOR SELECT TO zak_cloud_owner USING(cloud_core.auth_connection() AND "isActive");
CREATE FUNCTION cloud_core.staff_password_lookup(p_slug text,p_login text,p_issuer text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE c cloud_core.staff_login_credentials%ROWTYPE; email_value text; n int; t timestamptz:=clock_timestamp();
BEGIN
 IF NOT cloud_core.auth_connection() THEN RAISE EXCEPTION 'Authentication connection required' USING ERRCODE='42501';END IF;
 -- Global capacity is deliberately conservative for the disposable candidate.
 INSERT INTO cloud_core.staff_login_budget(bucket,window_start,attempts) VALUES('global',t,1)
 ON CONFLICT(bucket) DO UPDATE SET window_start=CASE WHEN staff_login_budget.window_start<=t-interval '1 minute' THEN t ELSE staff_login_budget.window_start END,attempts=CASE WHEN staff_login_budget.window_start<=t-interval '1 minute' THEN 1 ELSE least(staff_login_budget.attempts+1,61) END RETURNING attempts INTO n;
 IF n>60 THEN RETURN jsonb_build_object('limited',true);END IF;
 IF coalesce(p_slug,'') !~ '^[a-z0-9][a-z0-9-]{1,62}$' OR coalesce(p_login,'') !~ '^[a-z0-9][a-z0-9._-]{1,79}$' THEN RETURN NULL;END IF;
 SELECT x.* INTO c FROM cloud_core.staff_login_credentials x JOIN cloud_core.hospitals h ON h.id=x.hospital_id JOIN cloud_core.memberships m ON m.hospital_id=x.hospital_id AND m.identity_id=x.identity_id JOIN cloud_core.staff_links l ON l.hospital_id=x.hospital_id AND l.identity_id=x.identity_id JOIN cloud_emr.users u ON u.hospital_id=l.hospital_id AND u.id=l.staff_id AND u."isActive" AND ((m.role='CLINICIAN' AND u.role='DOCTOR') OR (m.role='NURSE' AND u.role='NURSE') OR (m.role='STAFF' AND u.role IN ('RECEPTIONIST','CASHIER','PHARMACIST','LAB_SCIENTIST','LAB_TECHNICIAN','PHYSIOTHERAPIST'))) JOIN cloud_core.auth_bindings b ON b.issuer=x.issuer AND b.subject=x.subject AND b.identity_id=x.identity_id JOIN cloud_core.auth_issuers a ON a.issuer=x.issuer WHERE h.slug=p_slug AND h.status IN ('ACTIVE','SUSPENDED') AND m.active AND m.role<>'HOSPITAL_ADMIN' AND x.login_name=p_login AND x.active AND x.issuer=p_issuer AND a.active AND (SELECT count(*) FROM cloud_core.memberships mm WHERE mm.identity_id=x.identity_id AND mm.active)=1;
 IF NOT FOUND THEN RETURN NULL;END IF;
 INSERT INTO cloud_core.staff_login_budget(bucket,window_start,attempts) VALUES('staff:'||c.identity_id::text,t,1)
 ON CONFLICT(bucket) DO UPDATE SET window_start=CASE WHEN staff_login_budget.window_start<=t-interval '15 minutes' THEN t ELSE staff_login_budget.window_start END,attempts=CASE WHEN staff_login_budget.window_start<=t-interval '15 minutes' THEN 1 ELSE least(staff_login_budget.attempts+1,6) END RETURNING attempts INTO n;
 IF n>5 THEN RETURN jsonb_build_object('limited',true);END IF;
 SELECT email INTO email_value FROM cloud_core.identities WHERE id=c.identity_id AND active;
 IF NOT FOUND THEN RETURN NULL;END IF;
 RETURN jsonb_build_object('subject',c.subject,'email',email_value,'passwordHash',c.password_hash);
END $$;
REVOKE ALL ON FUNCTION cloud_core.staff_password_lookup(text,text,text) FROM PUBLIC,zak_cloud_runtime,zak_cloud_provision,zak_cloud_control;
GRANT EXECUTE ON FUNCTION cloud_core.staff_password_lookup(text,text,text) TO zak_cloud_auth;
COMMIT;
