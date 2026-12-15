RESET ROLE;
SAVEPOINT invitation_smoke;
INSERT INTO cloud_core.hospitals(id,slug,name,status) VALUES
 ('a1100000-0000-4000-8000-000000000001','qa-operations-one','Operations fixture one','ACTIVE'),
 ('a1100000-0000-4000-8000-000000000002','qa-operations-two','Operations fixture two','ACTIVE');
INSERT INTO cloud_core.identities(id,email) VALUES
 ('a1100000-0000-4000-8000-000000000011','qa-operations-nurse@example.invalid'),
 ('a1100000-0000-4000-8000-000000000012','qa-operations-admin@example.invalid'),
 ('a1100000-0000-4000-8000-000000000013','qa-operations-other@example.invalid');
INSERT INTO cloud_core.memberships(hospital_id,identity_id,role) VALUES
 ('a1100000-0000-4000-8000-000000000001','a1100000-0000-4000-8000-000000000011','NURSE'),
 ('a1100000-0000-4000-8000-000000000001','a1100000-0000-4000-8000-000000000012','HOSPITAL_ADMIN'),
 ('a1100000-0000-4000-8000-000000000002','a1100000-0000-4000-8000-000000000013','HOSPITAL_ADMIN');
INSERT INTO cloud_core.sessions(id,identity_id,expires_at) VALUES
 ('a1100000-0000-4000-8000-000000000021','a1100000-0000-4000-8000-000000000011',now()+interval '5 minutes'),
 ('a1100000-0000-4000-8000-000000000022','a1100000-0000-4000-8000-000000000012',now()+interval '5 minutes'),
 ('a1100000-0000-4000-8000-000000000023','a1100000-0000-4000-8000-000000000013',now()+interval '5 minutes');
INSERT INTO cloud_emr.users(hospital_id,id,"staffId",email,"passwordHash","firstName","lastName",role,"updatedAt") VALUES
 ('a1100000-0000-4000-8000-000000000001','qa-ops-nurse','QA-OPS-NURSE','qa-operations-nurse@example.invalid','NO-LOGIN','QA','Nurse','NURSE',now()),
 ('a1100000-0000-4000-8000-000000000001','qa-ops-admin','QA-OPS-ADMIN','qa-operations-admin@example.invalid','NO-LOGIN','QA','Admin','ADMIN',now()),
 ('a1100000-0000-4000-8000-000000000002','qa-ops-other','QA-OPS-OTHER','qa-operations-other@example.invalid','NO-LOGIN','QA','Other','ADMIN',now());
INSERT INTO cloud_core.staff_links(hospital_id,identity_id,staff_id) VALUES
 ('a1100000-0000-4000-8000-000000000001','a1100000-0000-4000-8000-000000000011','qa-ops-nurse'),
 ('a1100000-0000-4000-8000-000000000001','a1100000-0000-4000-8000-000000000012','qa-ops-admin'),
 ('a1100000-0000-4000-8000-000000000002','a1100000-0000-4000-8000-000000000013','qa-ops-other');
INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES
 ('a1100000-0000-4000-8000-000000000001','qa-ops-audit','qa-ops-nurse','TRIAGE_RECORDED','VitalSigns','fictional');
SET LOCAL ROLE zak_cloud_runtime;
SELECT set_config('zakatech.hospital_id','a1100000-0000-4000-8000-000000000001',true),
 set_config('zakatech.identity_id','a1100000-0000-4000-8000-000000000012',true),
 set_config('zakatech.session_id','a1100000-0000-4000-8000-000000000022',true);
DO $test$
DECLARE out jsonb;
BEGIN
 out:=cloud_core.admin_invite_delivery('Fictional','Invite','qa-operations-invite@example.invalid','NURSE',NULL,repeat('a',64),'https://zakatech-hms.up.railway.app');
 IF out->>'slug' IS DISTINCT FROM 'qa-operations-one' OR out->>'recipient' IS DISTINCT FROM 'qa-operations-invite@example.invalid' THEN
  RAISE EXCEPTION 'Invitation routing failed';
 END IF;
 out:=cloud_core.admin_invite_delivery(NULL,NULL,NULL,NULL,out->>'staffId',repeat('b',64),'https://zakatech-hms.up.railway.app');
 IF out->>'recipient' IS DISTINCT FROM 'qa-operations-invite@example.invalid' THEN RAISE EXCEPTION 'Resend routing failed'; END IF;
END;
$test$;
RESET ROLE;
SET SESSION AUTHORIZATION zak_staging_auth;
DO $test$
DECLARE issuer text:='https://zakatech-hms.up.railway.app'; out jsonb; verifier text:='scrypt:'||repeat('a',64)||':'||repeat('b',64);
BEGIN
 IF cloud_core.staff_activation_invitation(repeat('a',64),'qa-operations-one',issuer) IS NOT NULL
 OR cloud_core.staff_activation_invitation(repeat('b',64),'qa-operations-two',issuer) IS NOT NULL THEN
  RAISE EXCEPTION 'Replacement or hospital isolation failed';
 END IF;
 out:=cloud_core.activate_staff(repeat('b',64),'qa-operations-one',issuer,verifier);
 IF out->>'staffId' NOT LIKE 'zc-%' OR (cloud_core.staff_password_lookup('qa-operations-one',out->>'staffId',issuer)->>'passwordHash') IS DISTINCT FROM verifier THEN
  RAISE EXCEPTION 'Activated credentials could not sign in';
 END IF;
 BEGIN
  PERFORM cloud_core.activate_staff(repeat('b',64),'qa-operations-one',issuer,verifier);
  RAISE EXCEPTION 'Invitation reuse was accepted';
 EXCEPTION WHEN invalid_authorization_specification THEN NULL;
 END;
END;
$test$;
RESET SESSION AUTHORIZATION;
ROLLBACK TO SAVEPOINT invitation_smoke;
