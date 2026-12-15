RESET ROLE;
SAVEPOINT horama_queue_smoke;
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

INSERT INTO cloud_core.identities(id,email) VALUES
 ('a1100000-0000-4000-8000-000000000014','qa-dashboard-lab@example.invalid'),
 ('a1100000-0000-4000-8000-000000000015','qa-dashboard-rad@example.invalid');
INSERT INTO cloud_core.memberships(hospital_id,identity_id,role) VALUES
 ('a1100000-0000-4000-8000-000000000001','a1100000-0000-4000-8000-000000000014','STAFF'),
 ('a1100000-0000-4000-8000-000000000001','a1100000-0000-4000-8000-000000000015','STAFF');
INSERT INTO cloud_core.sessions(id,identity_id,expires_at) VALUES
 ('a1100000-0000-4000-8000-000000000024','a1100000-0000-4000-8000-000000000014',now()+interval '5 minutes'),
 ('a1100000-0000-4000-8000-000000000025','a1100000-0000-4000-8000-000000000015',now()+interval '5 minutes');
INSERT INTO cloud_emr.users(hospital_id,id,"staffId",email,"passwordHash","firstName","lastName",role,"updatedAt") VALUES
 ('a1100000-0000-4000-8000-000000000001','qa-dashboard-lab','QA-DASH-LAB','qa-dashboard-lab@example.invalid','NO-LOGIN','QA','Lab','LAB_SCIENTIST',now()),
 ('a1100000-0000-4000-8000-000000000001','qa-dashboard-rad','QA-DASH-RAD','qa-dashboard-rad@example.invalid','NO-LOGIN','QA','Radiology','RADIOLOGIST',now());
INSERT INTO cloud_core.staff_links(hospital_id,identity_id,staff_id) VALUES
 ('a1100000-0000-4000-8000-000000000001','a1100000-0000-4000-8000-000000000014','qa-dashboard-lab'),
 ('a1100000-0000-4000-8000-000000000001','a1100000-0000-4000-8000-000000000015','qa-dashboard-rad');

INSERT INTO cloud_core.identities(id,email) VALUES
 ('a1100000-0000-4000-8000-000000000016','qa-queue-pharmacy@example.invalid'),
 ('a1100000-0000-4000-8000-000000000017','qa-queue-doctor@example.invalid');
INSERT INTO cloud_core.memberships(hospital_id,identity_id,role) VALUES
 ('a1100000-0000-4000-8000-000000000001','a1100000-0000-4000-8000-000000000016','STAFF'),
 ('a1100000-0000-4000-8000-000000000001','a1100000-0000-4000-8000-000000000017','CLINICIAN');
INSERT INTO cloud_core.sessions(id,identity_id,expires_at) VALUES
 ('a1100000-0000-4000-8000-000000000026','a1100000-0000-4000-8000-000000000016',now()+interval '5 minutes'),
 ('a1100000-0000-4000-8000-000000000027','a1100000-0000-4000-8000-000000000017',now()+interval '5 minutes');
INSERT INTO cloud_emr.users(hospital_id,id,"staffId",email,"passwordHash","firstName","lastName",role,"updatedAt") VALUES
 ('a1100000-0000-4000-8000-000000000001','qa-queue-pharm','QA-QUEUE-PHARM','qa-queue-pharmacy@example.invalid','NO-LOGIN','QA','Pharmacy','PHARMACIST',now()),
 ('a1100000-0000-4000-8000-000000000001','qa-queue-doctor','QA-QUEUE-DOC','qa-queue-doctor@example.invalid','NO-LOGIN','QA','Doctor','DOCTOR',now());
INSERT INTO cloud_core.staff_links(hospital_id,identity_id,staff_id) VALUES
 ('a1100000-0000-4000-8000-000000000001','a1100000-0000-4000-8000-000000000016','qa-queue-pharm'),
 ('a1100000-0000-4000-8000-000000000001','a1100000-0000-4000-8000-000000000017','qa-queue-doctor');
SET LOCAL ROLE zak_cloud_runtime;
DO $$
BEGIN
 PERFORM set_config('zakatech.hospital_id','a1100000-0000-4000-8000-000000000001',true);
 PERFORM set_config('zakatech.identity_id','a1100000-0000-4000-8000-000000000014',true);
 PERFORM set_config('zakatech.session_id','a1100000-0000-4000-8000-000000000024',true);
 IF cloud_emr.horama_lab_queue('{"status":"PENDING"}')->'data' IS DISTINCT FROM '[]'::jsonb THEN RAISE EXCEPTION 'Unexpected lab data'; END IF;
 IF cloud_emr.horama_lab_queue('{"status":"COMPLETED","page":"2","limit":"50","q":"test"}')->>'page' IS DISTINCT FROM '2' THEN RAISE EXCEPTION 'Lab paging failed'; END IF;
 BEGIN
  PERFORM cloud_emr.horama_rx_queue('{"status":"PENDING"}');
  RAISE EXCEPTION 'Lab staff could access pharmacy';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 PERFORM set_config('zakatech.identity_id','a1100000-0000-4000-8000-000000000016',true);
 PERFORM set_config('zakatech.session_id','a1100000-0000-4000-8000-000000000026',true);
 IF cloud_emr.horama_rx_queue('{"status":"PENDING"}')->'data' IS DISTINCT FROM '[]'::jsonb THEN RAISE EXCEPTION 'Unexpected prescriptions'; END IF;
 BEGIN
  PERFORM cloud_emr.horama_lab_queue('{"status":"PENDING"}');
  RAISE EXCEPTION 'Pharmacy staff could access lab';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 PERFORM set_config('zakatech.identity_id','a1100000-0000-4000-8000-000000000017',true);
 PERFORM set_config('zakatech.session_id','a1100000-0000-4000-8000-000000000027',true);
 IF cloud_emr.doctor_inpatients() IS DISTINCT FROM '[]'::jsonb THEN RAISE EXCEPTION 'Unexpected admissions'; END IF;
END;
$$;
ROLLBACK TO SAVEPOINT horama_queue_smoke;
