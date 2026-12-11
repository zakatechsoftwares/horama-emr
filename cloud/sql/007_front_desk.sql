-- Candidate-only registration demographics and explicitly free check-in.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE TABLE cloud_core.registration_counters (
 hospital_id uuid NOT NULL REFERENCES cloud_core.hospitals(id),
 counter_key text NOT NULL CHECK(counter_key='PATIENT' OR counter_key ~ '^VISIT:[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
 last_number integer NOT NULL CHECK(last_number BETWEEN 1 AND 2147483647),
 PRIMARY KEY(hospital_id,counter_key)
);
ALTER TABLE cloud_core.registration_counters ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.registration_counters FORCE ROW LEVEL SECURITY;
CREATE POLICY counter_read ON cloud_core.registration_counters FOR SELECT TO zak_cloud_runtime
 USING(hospital_id=cloud_core.context_hospital() AND cloud_core.registration_staff() IS NOT NULL);
CREATE POLICY counter_insert ON cloud_core.registration_counters FOR INSERT TO zak_cloud_runtime
 WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_core.registration_staff() IS NOT NULL AND last_number=1);
CREATE POLICY counter_update ON cloud_core.registration_counters FOR UPDATE TO zak_cloud_runtime
 USING(hospital_id=cloud_core.context_hospital() AND cloud_core.registration_staff() IS NOT NULL)
 WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_core.registration_staff() IS NOT NULL);
GRANT SELECT,INSERT,UPDATE(last_number) ON cloud_core.registration_counters TO zak_cloud_runtime;
-- Runtime can allocate only the current hospital's counters. This is trusted server code;
-- no direct client SQL credentials. Gaps may occur after legitimate deletions/imports.
GRANT INSERT(dob,"dobEstimated",gender,phone,email,address,city,state,"nextOfKinFirstName","nextOfKinLastName","nextOfKinPhone","nextOfKinRelationship") ON cloud_emr.patients TO zak_cloud_runtime;
ALTER POLICY candidate_patient_insert ON cloud_emr.patients
 WITH CHECK(hospital_id=cloud_core.context_hospital()
 AND "registeredById"=cloud_core.registration_staff()
 AND "hospitalNumber" ~ '^[A-Z0-9][A-Z0-9/-]{0,39}$'
 AND length(trim("firstName")) BETWEEN 1 AND 100 AND length(trim("lastName")) BETWEEN 1 AND 100
 AND (dob IS NULL OR dob <= (now() AT TIME ZONE 'Africa/Lagos')::date)
 AND (NOT "dobEstimated" OR dob IS NOT NULL)
 AND (phone IS NULL OR length(phone)<=40) AND (email IS NULL OR length(email)<=254)
 AND (address IS NULL OR length(address)<=500) AND (city IS NULL OR length(city)<=100) AND (state IS NULL OR length(state)<=100)
 AND ("nextOfKinFirstName" IS NULL OR length("nextOfKinFirstName")<=100)
 AND ("nextOfKinLastName" IS NULL OR length("nextOfKinLastName")<=100)
 AND ("nextOfKinPhone" IS NULL OR length("nextOfKinPhone")<=40)
 AND ("nextOfKinRelationship" IS NULL OR length("nextOfKinRelationship")<=100));
-- New clinical fields are insert-only in this phase; no broad demographics read grants.

CREATE POLICY registration_service_read ON cloud_emr.services FOR SELECT TO zak_cloud_runtime
 USING(hospital_id=cloud_core.context_hospital() AND cloud_core.registration_staff() IS NOT NULL AND "isActive" AND category='REGISTRATION');
GRANT SELECT(hospital_id,id,name,price,category,"isActive") ON cloud_emr.services TO zak_cloud_runtime;
-- Record explicit registration service for the free-only check-in path.
ALTER TABLE cloud_emr.visits ADD COLUMN registration_service_id text;
ALTER TABLE cloud_emr.visits ADD FOREIGN KEY(hospital_id,registration_service_id) REFERENCES cloud_emr.services(hospital_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT;
-- Candidate is a new database. The day calculation assumes UTC timestamp storage and Nigeria time.
CREATE UNIQUE INDEX cloud_visit_daily_queue ON cloud_emr.visits(hospital_id,(("visitDate"+interval '1 hour')::date),"queueNumber");
CREATE UNIQUE INDEX cloud_visit_active_patient_day ON cloud_emr.visits(hospital_id,"patientId",(("visitDate"+interval '1 hour')::date))
 WHERE status NOT IN ('COMPLETED','CANCELLED');
CREATE POLICY free_registration_visit_insert ON cloud_emr.visits FOR INSERT TO zak_cloud_runtime
 WITH CHECK(hospital_id=cloud_core.context_hospital()
 AND "checkedInById"=cloud_core.registration_staff()
 AND status='WAITING_TRIAGE' AND type='OUTPATIENT'
 AND "queueNumber">0
 AND ("visitDate"+interval '1 hour')::date=(now() AT TIME ZONE 'Africa/Lagos')::date
 AND EXISTS(SELECT 1 FROM cloud_emr.services s WHERE s.hospital_id=visits.hospital_id AND s.id=visits.registration_service_id AND s."isActive" AND s.category='REGISTRATION' AND s.price=0));
GRANT INSERT(hospital_id,id,"patientId","checkedInById","queueNumber","visitDate","updatedAt",registration_service_id) ON cloud_emr.visits TO zak_cloud_runtime;
CREATE POLICY checkin_audit_writer ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner
 WITH CHECK(action='PATIENT_CHECKED_IN' AND entity='Visit' AND "userId" IS NOT NULL AND "entityId" IS NOT NULL AND hospital_id=cloud_core.context_hospital());
CREATE FUNCTION cloud_emr.record_free_checkin() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr
AS $$
BEGIN
 IF NEW."checkedInById" IS NULL THEN RAISE EXCEPTION 'check-in actor required'; END IF;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId")
 VALUES(NEW.hospital_id,gen_random_uuid()::text,NEW."checkedInById",'PATIENT_CHECKED_IN','Visit',NEW.id);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION cloud_emr.record_free_checkin() FROM PUBLIC;
CREATE TRIGGER free_checkin_audit AFTER INSERT ON cloud_emr.visits FOR EACH ROW EXECUTE FUNCTION cloud_emr.record_free_checkin();
COMMIT;
