-- Isolated initial ANC assessment using existing Horama tables.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
-- Explicit NULL means unknown, not a negative medical history. Candidate only.
ALTER TABLE cloud_emr.anc_medical_history ALTER COLUMN "hypertension" DROP NOT NULL, ALTER COLUMN "hypertension" DROP DEFAULT, ALTER COLUMN "chestDisease" DROP NOT NULL, ALTER COLUMN "chestDisease" DROP DEFAULT, ALTER COLUMN "kidneyDisease" DROP NOT NULL, ALTER COLUMN "kidneyDisease" DROP DEFAULT, ALTER COLUMN "bloodTransfusion" DROP NOT NULL, ALTER COLUMN "bloodTransfusion" DROP DEFAULT, ALTER COLUMN "diabetesMellitus" DROP NOT NULL, ALTER COLUMN "diabetesMellitus" DROP DEFAULT, ALTER COLUMN "asthma" DROP NOT NULL, ALTER COLUMN "asthma" DROP DEFAULT, ALTER COLUMN "epilepsy" DROP NOT NULL, ALTER COLUMN "epilepsy" DROP DEFAULT, ALTER COLUMN "fhMultiplePregnancy" DROP NOT NULL, ALTER COLUMN "fhMultiplePregnancy" DROP DEFAULT, ALTER COLUMN "fhDiabetes" DROP NOT NULL, ALTER COLUMN "fhDiabetes" DROP DEFAULT, ALTER COLUMN "fhHypertension" DROP NOT NULL, ALTER COLUMN "fhHypertension" DROP DEFAULT, ALTER COLUMN "fhHeartDisease" DROP NOT NULL, ALTER COLUMN "fhHeartDisease" DROP DEFAULT, ALTER COLUMN "fhSickleCell" DROP NOT NULL, ALTER COLUMN "fhSickleCell" DROP DEFAULT, ALTER COLUMN "fhOther" DROP NOT NULL, ALTER COLUMN "fhOther" DROP DEFAULT;
ALTER TABLE cloud_emr.anc_primary_assessments ALTER COLUMN "noOfFetuses" DROP DEFAULT;
ALTER TABLE cloud_emr.anc_primary_assessments ADD FOREIGN KEY(hospital_id,"assessedById") REFERENCES cloud_emr.users(hospital_id,id) ON DELETE RESTRICT;
CREATE UNIQUE INDEX cloud_anc_previous_order ON cloud_emr.anc_previous_pregnancies(hospital_id,"bookingId","orderNumber");
ALTER TABLE cloud_emr.anc_bookings ADD COLUMN cloud_assessment_completed_at timestamptz;
CREATE POLICY anc_assessment_booking_update ON cloud_emr.anc_bookings FOR UPDATE TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND status='ACTIVE' AND "bookingOfficerId"=cloud_core.clinical_actor('DOCTOR') AND cloud_assessment_completed_at IS NULL) WITH CHECK(hospital_id=cloud_core.context_hospital() AND status='ACTIVE' AND "bookingOfficerId"=cloud_core.clinical_actor('DOCTOR') AND cloud_assessment_completed_at IS NOT NULL);
CREATE POLICY anc_assessment_read ON cloud_emr.anc_medical_history FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND EXISTS(SELECT 1 FROM cloud_emr.anc_bookings b WHERE b.hospital_id=anc_medical_history.hospital_id AND b.id=anc_medical_history."bookingId" AND b."bookingOfficerId"=cloud_core.clinical_actor('DOCTOR')));
CREATE POLICY anc_assessment_insert ON cloud_emr.anc_medical_history FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND EXISTS(SELECT 1 FROM cloud_emr.anc_bookings b WHERE b.hospital_id=anc_medical_history.hospital_id AND b.id=anc_medical_history."bookingId" AND b.status='ACTIVE' AND b."bookingOfficerId"=cloud_core.clinical_actor('DOCTOR')));
CREATE POLICY anc_assessment_read ON cloud_emr.anc_previous_pregnancies FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND EXISTS(SELECT 1 FROM cloud_emr.anc_bookings b WHERE b.hospital_id=anc_previous_pregnancies.hospital_id AND b.id=anc_previous_pregnancies."bookingId" AND b."bookingOfficerId"=cloud_core.clinical_actor('DOCTOR')));
CREATE POLICY anc_assessment_insert ON cloud_emr.anc_previous_pregnancies FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND EXISTS(SELECT 1 FROM cloud_emr.anc_bookings b WHERE b.hospital_id=anc_previous_pregnancies.hospital_id AND b.id=anc_previous_pregnancies."bookingId" AND b.status='ACTIVE' AND b."bookingOfficerId"=cloud_core.clinical_actor('DOCTOR')));
CREATE POLICY anc_assessment_read ON cloud_emr.anc_primary_assessments FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND EXISTS(SELECT 1 FROM cloud_emr.anc_bookings b WHERE b.hospital_id=anc_primary_assessments.hospital_id AND b.id=anc_primary_assessments."bookingId" AND b."bookingOfficerId"=cloud_core.clinical_actor('DOCTOR')));
CREATE POLICY anc_assessment_insert ON cloud_emr.anc_primary_assessments FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND EXISTS(SELECT 1 FROM cloud_emr.anc_bookings b WHERE b.hospital_id=anc_primary_assessments.hospital_id AND b.id=anc_primary_assessments."bookingId" AND b.status='ACTIVE' AND b."bookingOfficerId"=cloud_core.clinical_actor('DOCTOR')) AND "assessedById"=cloud_core.clinical_actor('DOCTOR'));
CREATE POLICY anc_assessment_audit ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "userId"=cloud_core.clinical_actor('DOCTOR') AND action='ANC_INITIAL_ASSESSMENT_RECORDED' AND "entityId" IS NOT NULL);
CREATE FUNCTION cloud_emr.anc_validate_text_fields(p jsonb,allowed text[],extra text[]) RETURNS void LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog AS $$
BEGIN
 IF jsonb_typeof(p) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Object required' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_object_keys(p) k WHERE NOT(k=ANY(allowed) OR k=ANY(extra))) THEN RAISE EXCEPTION 'Unknown assessment field' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM unnest(allowed) k WHERE p ? k AND jsonb_typeof(p->k) NOT IN ('null','string')) OR EXISTS(SELECT 1 FROM unnest(allowed) k WHERE length(p->>k)>12000) THEN RAISE EXCEPTION 'Invalid text field' USING ERRCODE='22023'; END IF;
END $$;
REVOKE ALL ON FUNCTION cloud_emr.anc_validate_text_fields(jsonb,text[],text[]) FROM PUBLIC;
CREATE FUNCTION cloud_emr.record_anc_assessment(p_booking text,p_history jsonb,p_past jsonb,p_primary jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=cloud_core.clinical_actor('DOCTOR'); h_id text:=gen_random_uuid()::text; a_id text:=gen_random_uuid()::text; item jsonb; children jsonb; child jsonb; first_child jsonb; n int:=0; updated int; k text; outcome_date date; today date:=(now() AT TIME ZONE 'Africa/Lagos')::date; ht numeric; wt numeric; bmi_value numeric; booking_gravida int;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Unauthorized doctor' USING ERRCODE='42501'; END IF;
 IF p_booking IS NULL OR length(p_booking)>128 OR jsonb_typeof(p_past) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid assessment' USING ERRCODE='22023'; END IF;
 IF jsonb_array_length(p_past)>100 THEN RAISE EXCEPTION 'Too many historical pregnancies' USING ERRCODE='22023'; END IF;
 PERFORM cloud_emr.anc_validate_text_fields(p_history,ARRAY['hypertensionDetails','chestDiseaseDetails','kidneyDiseaseDetails','bloodTransfusionDetails','diabetesMellitusDetails','asthmaDetails','epilepsyDetails','otherPastHistory','redFlag','fhMultipleRelation','fhDiabetesRelation','fhHypertensionRelation','fhHeartRelation','fhSickleCellRelation','fhOtherRelation']::text[],ARRAY['hypertension','chestDisease','kidneyDisease','bloodTransfusion','diabetesMellitus','asthma','epilepsy','fhMultiplePregnancy','fhDiabetes','fhHypertension','fhHeartDisease','fhSickleCell','fhOther']::text[]);
 IF EXISTS(SELECT 1 FROM unnest(ARRAY['hypertension','chestDisease','kidneyDisease','bloodTransfusion','diabetesMellitus','asthma','epilepsy','fhMultiplePregnancy','fhDiabetes','fhHypertension','fhHeartDisease','fhSickleCell','fhOther']::text[]) AS fields(field_name) WHERE p_history ? fields.field_name AND jsonb_typeof(p_history->fields.field_name) NOT IN ('boolean','null')) THEN RAISE EXCEPTION 'History must be yes, no or unknown' USING ERRCODE='22023'; END IF;
 PERFORM cloud_emr.anc_validate_text_fields(p_primary,ARRAY['bleeding','vaginalDischarge','urinarySymptoms','fever','drainageOfLiquor','reducedFetalMovement','otherComplaints','generalCondition','pallor','jaundice','pedalOedema','pedalOedemaDetails','pulse','bp','temperature','respiratoryRate','abdomen','lie','presentation','presentationOther','position','descent','fetalHeartSounds','liver','spleen','kidneys','vaginalExamination','otherAbnormalities','riskAssessmentStatus','riskAssessmentComments','managementPlan']::text[],ARRAY['heightCm','weightKg','fundalHeightCm','noOfFetuses']::text[]);
 IF jsonb_typeof(p_primary->'managementPlan') IS DISTINCT FROM 'string' OR length(trim(p_primary->>'managementPlan')) NOT BETWEEN 1 AND 12000 THEN RAISE EXCEPTION 'Management plan required' USING ERRCODE='22023'; END IF;
 FOR k IN SELECT unnest(ARRAY['heightCm','weightKg','fundalHeightCm','noOfFetuses']::text[]) LOOP
  IF p_primary->>k IS NULL THEN CONTINUE; END IF;
  IF jsonb_typeof(p_primary->k)<>'number' THEN RAISE EXCEPTION 'Invalid measurement' USING ERRCODE='22023'; END IF;
  IF (k='heightCm' AND (p_primary->>k)::numeric NOT BETWEEN 10 AND 300) OR (k='weightKg' AND (p_primary->>k)::numeric NOT BETWEEN 0.1 AND 500) OR (k='fundalHeightCm' AND (p_primary->>k)::numeric NOT BETWEEN 0 AND 100) OR (k='noOfFetuses' AND ((p_primary->>k)::numeric NOT BETWEEN 1 AND 20 OR (p_primary->>k)::numeric<>trunc((p_primary->>k)::numeric))) THEN RAISE EXCEPTION 'Invalid measurement' USING ERRCODE='22023'; END IF;
 END LOOP;
 ht:=(p_primary->>'heightCm')::numeric; wt:=(p_primary->>'weightKg')::numeric;
 IF ht IS NOT NULL AND wt IS NOT NULL THEN bmi_value:=round(wt/power(ht/100,2),1); END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':anc-booking:'||p_booking,0));
 SELECT gravida INTO booking_gravida FROM cloud_emr.anc_bookings WHERE hospital_id=tenant AND id=p_booking AND status='ACTIVE' AND "bookingOfficerId"=actor;
 IF NOT FOUND THEN RAISE EXCEPTION 'Assigned active ANC booking not found' USING ERRCODE='P0002'; END IF;
 IF jsonb_array_length(p_past)>booking_gravida-1 THEN RAISE EXCEPTION 'Historical entries exceed documented previous pregnancies' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.anc_bookings WHERE hospital_id=tenant AND id=p_booking AND cloud_assessment_completed_at IS NOT NULL) THEN RAISE EXCEPTION 'Assessment already recorded' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.anc_medical_history(hospital_id,id,"bookingId","hypertension","chestDisease","kidneyDisease","bloodTransfusion","diabetesMellitus","asthma","epilepsy","fhMultiplePregnancy","fhDiabetes","fhHypertension","fhHeartDisease","fhSickleCell","fhOther","hypertensionDetails","chestDiseaseDetails","kidneyDiseaseDetails","bloodTransfusionDetails","diabetesMellitusDetails","asthmaDetails","epilepsyDetails","otherPastHistory","redFlag","fhMultipleRelation","fhDiabetesRelation","fhHypertensionRelation","fhHeartRelation","fhSickleCellRelation","fhOtherRelation")
 VALUES(tenant,h_id,p_booking,(p_history->>'hypertension')::boolean,(p_history->>'chestDisease')::boolean,(p_history->>'kidneyDisease')::boolean,(p_history->>'bloodTransfusion')::boolean,(p_history->>'diabetesMellitus')::boolean,(p_history->>'asthma')::boolean,(p_history->>'epilepsy')::boolean,(p_history->>'fhMultiplePregnancy')::boolean,(p_history->>'fhDiabetes')::boolean,(p_history->>'fhHypertension')::boolean,(p_history->>'fhHeartDisease')::boolean,(p_history->>'fhSickleCell')::boolean,(p_history->>'fhOther')::boolean,p_history->>'hypertensionDetails',p_history->>'chestDiseaseDetails',p_history->>'kidneyDiseaseDetails',p_history->>'bloodTransfusionDetails',p_history->>'diabetesMellitusDetails',p_history->>'asthmaDetails',p_history->>'epilepsyDetails',p_history->>'otherPastHistory',p_history->>'redFlag',p_history->>'fhMultipleRelation',p_history->>'fhDiabetesRelation',p_history->>'fhHypertensionRelation',p_history->>'fhHeartRelation',p_history->>'fhSickleCellRelation',p_history->>'fhOtherRelation');
 FOR item IN SELECT value FROM jsonb_array_elements(p_past) LOOP
  PERFORM cloud_emr.anc_validate_text_fields(item,ARRAY['outcomeType','durationOfPregnancy','pregnancyLabourPuerperium','modeOfDelivery','placeOfBirth','birthWeight','sex','statusOfChild','managementDetails','dateOfBirth']::text[],ARRAY['babies']::text[]);
  IF item->>'outcomeType' IS NULL OR item->>'outcomeType' NOT IN ('LIVE_BIRTH','MISCARRIAGE','ECTOPIC_PREGNANCY','MOLAR_PREGNANCY','OTHER') THEN RAISE EXCEPTION 'Explicit outcome required' USING ERRCODE='22023'; END IF;
  outcome_date:=NULL;
  IF item->>'dateOfBirth' IS NOT NULL THEN
   IF item->>'dateOfBirth' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RAISE EXCEPTION 'Calendar date required' USING ERRCODE='22023'; END IF;
   outcome_date:=(item->>'dateOfBirth')::date;
   IF outcome_date>today THEN RAISE EXCEPTION 'Future historical outcome' USING ERRCODE='22023'; END IF;
  END IF;
  children:=NULL; first_child:=NULL;
  IF item ? 'babies' AND jsonb_typeof(item->'babies')<>'null' THEN
   children:=item->'babies';
   IF jsonb_typeof(children)<>'array' THEN RAISE EXCEPTION 'Baby list required' USING ERRCODE='22023'; END IF;
   IF jsonb_array_length(children) NOT BETWEEN 2 AND 20 OR item->>'outcomeType' NOT IN ('LIVE_BIRTH','OTHER') THEN RAISE EXCEPTION 'Invalid multiple pregnancy outcome' USING ERRCODE='22023'; END IF;
   IF item->>'birthWeight' IS NOT NULL OR item->>'sex' IS NOT NULL OR item->>'statusOfChild' IS NOT NULL THEN RAISE EXCEPTION 'Use individual baby fields for multiple outcomes' USING ERRCODE='22023'; END IF;
   FOR child IN SELECT value FROM jsonb_array_elements(children) LOOP
    PERFORM cloud_emr.anc_validate_text_fields(child,ARRAY['birthWeight','sex','statusOfChild']::text[],ARRAY[]::text[]);
   END LOOP;
   first_child:=children->0;
  END IF;
  n:=n+1;
  INSERT INTO cloud_emr.anc_previous_pregnancies(hospital_id,id,"bookingId","orderNumber","dateOfBirth","outcomeType","durationOfPregnancy","pregnancyLabourPuerperium","modeOfDelivery","placeOfBirth","birthWeight","sex","statusOfChild","managementDetails",babies)
  VALUES(tenant,gen_random_uuid()::text,p_booking,n,outcome_date::timestamp,item->>'outcomeType',item->>'durationOfPregnancy',item->>'pregnancyLabourPuerperium',item->>'modeOfDelivery',item->>'placeOfBirth',CASE WHEN children IS NOT NULL THEN first_child->>'birthWeight' ELSE item->>'birthWeight' END,CASE WHEN children IS NOT NULL THEN first_child->>'sex' ELSE item->>'sex' END,CASE WHEN children IS NOT NULL THEN first_child->>'statusOfChild' ELSE item->>'statusOfChild' END,item->>'managementDetails',children);
 END LOOP;
 INSERT INTO cloud_emr.anc_primary_assessments(hospital_id,id,"bookingId","assessedById","bleeding","vaginalDischarge","urinarySymptoms","fever","drainageOfLiquor","reducedFetalMovement","otherComplaints","generalCondition","pallor","jaundice","pedalOedema","pedalOedemaDetails","pulse","bp","temperature","respiratoryRate","abdomen","lie","presentation","presentationOther","position","descent","fetalHeartSounds","liver","spleen","kidneys","vaginalExamination","otherAbnormalities","riskAssessmentStatus","riskAssessmentComments","managementPlan","heightCm","weightKg","fundalHeightCm","noOfFetuses",bmi)
 VALUES(tenant,a_id,p_booking,actor,p_primary->>'bleeding',p_primary->>'vaginalDischarge',p_primary->>'urinarySymptoms',p_primary->>'fever',p_primary->>'drainageOfLiquor',p_primary->>'reducedFetalMovement',p_primary->>'otherComplaints',p_primary->>'generalCondition',p_primary->>'pallor',p_primary->>'jaundice',p_primary->>'pedalOedema',p_primary->>'pedalOedemaDetails',p_primary->>'pulse',p_primary->>'bp',p_primary->>'temperature',p_primary->>'respiratoryRate',p_primary->>'abdomen',p_primary->>'lie',p_primary->>'presentation',p_primary->>'presentationOther',p_primary->>'position',p_primary->>'descent',p_primary->>'fetalHeartSounds',p_primary->>'liver',p_primary->>'spleen',p_primary->>'kidneys',p_primary->>'vaginalExamination',p_primary->>'otherAbnormalities',p_primary->>'riskAssessmentStatus',p_primary->>'riskAssessmentComments',p_primary->>'managementPlan',(p_primary->>'heightCm')::float8,(p_primary->>'weightKg')::float8,(p_primary->>'fundalHeightCm')::float8,(p_primary->>'noOfFetuses')::int,bmi_value::float8);
 UPDATE cloud_emr.anc_bookings SET cloud_assessment_completed_at=now(),"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=p_booking AND status='ACTIVE' AND cloud_assessment_completed_at IS NULL;
 GET DIAGNOSTICS updated=ROW_COUNT; IF updated<>1 THEN RAISE EXCEPTION 'Assessment conflict' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'ANC_INITIAL_ASSESSMENT_RECORDED','AncBooking',p_booking);
 RETURN jsonb_build_object('bookingId',p_booking,'historyId',h_id,'assessmentId',a_id,'previousPregnancyCount',n);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.record_anc_assessment(text,jsonb,jsonb,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.record_anc_assessment(text,jsonb,jsonb,jsonb) TO zak_cloud_runtime;
CREATE FUNCTION cloud_emr.read_anc_assessment(p_booking text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=cloud_core.clinical_actor('DOCTOR'); completed timestamptz; h jsonb; a jsonb; prior jsonb;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Unauthorized doctor' USING ERRCODE='42501'; END IF;
 SELECT cloud_assessment_completed_at INTO completed FROM cloud_emr.anc_bookings WHERE hospital_id=tenant AND id=p_booking AND "bookingOfficerId"=actor;
 IF NOT FOUND THEN RAISE EXCEPTION 'Assigned booking not found' USING ERRCODE='P0002'; END IF;
 SELECT to_jsonb(t)-'hospital_id' INTO h FROM cloud_emr.anc_medical_history t WHERE hospital_id=tenant AND "bookingId"=p_booking;
 SELECT to_jsonb(t)-'hospital_id' INTO a FROM cloud_emr.anc_primary_assessments t WHERE hospital_id=tenant AND "bookingId"=p_booking;
 SELECT coalesce(jsonb_agg(to_jsonb(t)-'hospital_id' ORDER BY "orderNumber"),'[]'::jsonb) INTO prior FROM cloud_emr.anc_previous_pregnancies t WHERE hospital_id=tenant AND "bookingId"=p_booking;
 RETURN jsonb_build_object('bookingId',p_booking,'recordedAt',completed,'medicalHistory',h,'previousPregnancies',prior,'primaryAssessment',a);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.read_anc_assessment(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.read_anc_assessment(text) TO zak_cloud_runtime;
COMMIT;
