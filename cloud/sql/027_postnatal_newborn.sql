-- Candidate newborn linkage and maternal postnatal documentation; not clinical clearance.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
ALTER TABLE cloud_emr.anc_pelvic_assessments ALTER COLUMN "assessmentDate" DROP NOT NULL, ALTER COLUMN "assessmentDate" DROP DEFAULT;
-- Preserve the original pelvic-record timestamp when one is actually made.
ALTER TABLE cloud_emr.anc_pelvic_assessments ALTER COLUMN "assessmentDate" SET DEFAULT now();
ALTER TABLE cloud_emr.anc_pelvic_assessments ADD COLUMN cloud_postnatal_by text;
ALTER TABLE cloud_emr.anc_pelvic_assessments ADD FOREIGN KEY(hospital_id,cloud_postnatal_by) REFERENCES cloud_emr.users(hospital_id,id) ON DELETE RESTRICT;
ALTER TABLE cloud_emr.labour_delivery_outcome ADD COLUMN cloud_newborn_registered_at timestamptz;
CREATE POLICY newborn_patient_insert ON cloud_emr.patients FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "registeredById"=cloud_core.clinical_actor('DOCTOR') AND "guardianPatientId" IS NOT NULL AND "hospitalNumber" LIKE 'BABY-%' AND dob IS NOT NULL);
CREATE POLICY newborn_outcome_update ON cloud_emr.labour_delivery_outcome FOR UPDATE TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_baby_number IS NOT NULL AND "babyPatientId" IS NULL AND EXISTS(SELECT 1 FROM cloud_emr.labour_records r WHERE r.hospital_id=labour_delivery_outcome.hospital_id AND r.id=labour_delivery_outcome."labourRecordId" AND r.status='DELIVERED' AND r."attendingDoctorId"=cloud_core.clinical_actor('DOCTOR'))) WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_baby_number IS NOT NULL AND "babyPatientId" IS NOT NULL AND cloud_newborn_registered_at IS NOT NULL);
CREATE POLICY maternal_postnatal_insert ON cloud_emr.anc_pelvic_assessments FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_postnatal_by=cloud_core.clinical_actor('DOCTOR') AND "assessmentDate" IS NULL AND "postnatalDate" IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.anc_bookings b WHERE b.hospital_id=anc_pelvic_assessments.hospital_id AND b.id=anc_pelvic_assessments."bookingId" AND b.status='DELIVERED' AND b."bookingOfficerId"=cloud_postnatal_by));
CREATE POLICY maternal_postnatal_update ON cloud_emr.anc_pelvic_assessments FOR UPDATE TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND "postnatalDate" IS NULL AND EXISTS(SELECT 1 FROM cloud_emr.anc_bookings b WHERE b.hospital_id=anc_pelvic_assessments.hospital_id AND b.id=anc_pelvic_assessments."bookingId" AND b.status='DELIVERED' AND b."bookingOfficerId"=cloud_core.clinical_actor('DOCTOR'))) WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_postnatal_by=cloud_core.clinical_actor('DOCTOR') AND "postnatalDate" IS NOT NULL);
CREATE POLICY postnatal_audit ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "userId"=cloud_core.clinical_actor('DOCTOR') AND action IN ('NEWBORN_LINKED','MATERNAL_POSTNATAL_RECORDED') AND "entityId" IS NOT NULL);
CREATE FUNCTION cloud_emr.register_delivery_newborn(p_outcome text,p_first text,p_last text,p_live_confirmed boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); doc text:=cloud_core.clinical_actor('DOCTOR'); o cloud_emr.labour_delivery_outcome%ROWTYPE; r cloud_emr.labour_records%ROWTYPE; mother cloud_emr.patients%ROWTYPE; newborn text:=gen_random_uuid()::text; num text; n int; gender_value cloud_emr."Gender";
BEGIN
 IF doc IS NULL THEN RAISE EXCEPTION 'Unauthorized doctor' USING ERRCODE='42501'; END IF;
 IF p_live_confirmed IS DISTINCT FROM true OR length(trim(coalesce(p_first,''))) NOT BETWEEN 1 AND 100 OR length(trim(coalesce(p_last,''))) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Explicit live birth and newborn names required' USING ERRCODE='22023'; END IF;
 SELECT * INTO o FROM cloud_emr.labour_delivery_outcome WHERE hospital_id=tenant AND id=p_outcome AND cloud_baby_number IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Delivery outcome not found' USING ERRCODE='P0002'; END IF;
 SELECT * INTO r FROM cloud_emr.labour_records WHERE hospital_id=tenant AND id=o."labourRecordId" AND status='DELIVERED' AND "attendingDoctorId"=doc;
 IF NOT FOUND THEN RAISE EXCEPTION 'Assigned delivery not found' USING ERRCODE='P0002'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':admission:'||r."admissionId",0));
 SELECT * INTO o FROM cloud_emr.labour_delivery_outcome WHERE hospital_id=tenant AND id=p_outcome;
 IF o."babyPatientId" IS NOT NULL THEN RAISE EXCEPTION 'Newborn already linked' USING ERRCODE='23505'; END IF;
 -- Only the explicit controlled live-birth label is accepted; unknown/free-text outcomes are not inferred.
 IF o."babyOutcome" NOT IN ('LIVE_BIRTH','Live Birth','Live birth','Alive') THEN RAISE EXCEPTION 'Recorded live-birth outcome required' USING ERRCODE='22023'; END IF;
 SELECT * INTO mother FROM cloud_emr.patients WHERE hospital_id=tenant AND id=r."patientId" AND "paymentType"='OUT_OF_POCKET';
 IF NOT FOUND THEN RAISE EXCEPTION 'Eligible maternal record not found' USING ERRCODE='P0002'; END IF;
 num:='BABY-'||replace(newborn,'-','');
 gender_value:=CASE WHEN o."babySex"='Male' THEN 'MALE'::cloud_emr."Gender" WHEN o."babySex"='Female' THEN 'FEMALE'::cloud_emr."Gender" ELSE NULL END;
 INSERT INTO cloud_emr.patients(hospital_id,id,"hospitalNumber","firstName","lastName",dob,gender,"guardianPatientId","nextOfKinFirstName","nextOfKinLastName","nextOfKinPhone","nextOfKinRelationship",phone,"registeredById","updatedAt")
 VALUES(tenant,newborn,num,p_first,p_last,o."deliveryDatetime",gender_value,mother.id,mother."firstName",mother."lastName",mother.phone,'Mother',mother.phone,doc,now() AT TIME ZONE 'UTC');
 UPDATE cloud_emr.labour_delivery_outcome SET "babyPatientId"=newborn,cloud_newborn_registered_at=now() WHERE hospital_id=tenant AND id=p_outcome AND "babyPatientId" IS NULL;
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Newborn linkage conflict' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,doc,'NEWBORN_LINKED','LabourDeliveryOutcome',p_outcome);
 RETURN jsonb_build_object('patientId',newborn,'hospitalNumber',num,'motherPatientId',mother.id,'outcomeId',p_outcome);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.register_delivery_newborn(text,text,text,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.register_delivery_newborn(text,text,text,boolean) TO zak_cloud_runtime;
CREATE FUNCTION cloud_emr.record_maternal_postnatal(p_record text,p_date timestamptz,p_data jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); doc text:=cloud_core.clinical_actor('DOCTOR'); r cloud_emr.labour_records%ROWTYPE; pid text; n int;
BEGIN
 IF doc IS NULL THEN RAISE EXCEPTION 'Unauthorized doctor' USING ERRCODE='42501'; END IF;
 PERFORM cloud_emr.anc_validate_text_fields(p_data,ARRAY['postnatalBp','postnatalComplaints','postnatalAbdomen','postnatalVaginalExam','postnatalPapSmear','postnatalFamilyPlanning','conditionOfMother','postnatalRemarks','postnatalManagementPlan']::text[],ARRAY[]::text[]);
 IF p_date IS NULL OR p_date>now() OR length(trim(coalesce(p_data->>'postnatalManagementPlan',''))) NOT BETWEEN 1 AND 12000 THEN RAISE EXCEPTION 'Documented postnatal plan and date required' USING ERRCODE='22023'; END IF;
 SELECT * INTO r FROM cloud_emr.labour_records WHERE hospital_id=tenant AND id=p_record AND status='DELIVERED' AND "attendingDoctorId"=doc;
 IF NOT FOUND THEN RAISE EXCEPTION 'Assigned delivered record not found' USING ERRCODE='P0002'; END IF;
 IF p_date<r."deliveryTime" AT TIME ZONE 'UTC' THEN RAISE EXCEPTION 'Assessment predates delivery' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':anc-booking:'||r."ancBookingId",0));
 SELECT id INTO pid FROM cloud_emr.anc_pelvic_assessments WHERE hospital_id=tenant AND "bookingId"=r."ancBookingId";
 IF NOT FOUND THEN
  pid:=gen_random_uuid()::text;
  INSERT INTO cloud_emr.anc_pelvic_assessments(hospital_id,id,"bookingId","assessmentDate","postnatalDate",cloud_postnatal_by,"postnatalBp","postnatalComplaints","postnatalAbdomen","postnatalVaginalExam","postnatalPapSmear","postnatalFamilyPlanning","conditionOfMother","postnatalRemarks","postnatalManagementPlan") VALUES(tenant,pid,r."ancBookingId",NULL,p_date AT TIME ZONE 'UTC',doc,p_data->>'postnatalBp',p_data->>'postnatalComplaints',p_data->>'postnatalAbdomen',p_data->>'postnatalVaginalExam',p_data->>'postnatalPapSmear',p_data->>'postnatalFamilyPlanning',p_data->>'conditionOfMother',p_data->>'postnatalRemarks',p_data->>'postnatalManagementPlan');
 ELSE
  UPDATE cloud_emr.anc_pelvic_assessments SET "postnatalDate"=p_date AT TIME ZONE 'UTC',cloud_postnatal_by=doc,"postnatalBp"=p_data->>'postnatalBp',"postnatalComplaints"=p_data->>'postnatalComplaints',"postnatalAbdomen"=p_data->>'postnatalAbdomen',"postnatalVaginalExam"=p_data->>'postnatalVaginalExam',"postnatalPapSmear"=p_data->>'postnatalPapSmear',"postnatalFamilyPlanning"=p_data->>'postnatalFamilyPlanning',"conditionOfMother"=p_data->>'conditionOfMother',"postnatalRemarks"=p_data->>'postnatalRemarks',"postnatalManagementPlan"=p_data->>'postnatalManagementPlan' WHERE hospital_id=tenant AND id=pid AND "postnatalDate" IS NULL;
  GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Postnatal assessment already recorded' USING ERRCODE='23505'; END IF;
 END IF;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,doc,'MATERNAL_POSTNATAL_RECORDED','AncPelvicAssessment',pid);
 RETURN jsonb_build_object('id',pid,'bookingId',r."ancBookingId",'status','RECORDED');
END $$;
REVOKE ALL ON FUNCTION cloud_emr.record_maternal_postnatal(text,timestamptz,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.record_maternal_postnatal(text,timestamptz,jsonb) TO zak_cloud_runtime;
COMMIT;
