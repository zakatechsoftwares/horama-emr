-- 117: run the Enterprise (client-horama) server code on the Cloud database, one hospital per request.
-- The server connects as a member of zak_horama_api with zakatech.hospital_id set for its connection.
-- Every Horama table is limited to that hospital's rows, and new rows are stamped with it automatically.
BEGIN;
CREATE ROLE zak_horama_api NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
-- Helper is created before switching role (the owner role cannot create temporary objects on staging).
CREATE FUNCTION pg_temp.patch_function(fn regprocedure,old text,new text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE def text:=pg_get_functiondef(fn);n int;
BEGIN
 n:=(length(def)-length(replace(def,old,'')))/length(old);
 IF n<>1 THEN RAISE EXCEPTION 'Expected one occurrence in %, found %',fn,n;END IF;
 EXECUTE replace(def,old,new);
END $$;
SET LOCAL ROLE zak_cloud_owner;
GRANT USAGE ON SCHEMA cloud_emr, cloud_core TO zak_horama_api;
GRANT EXECUTE ON FUNCTION cloud_core.context_hospital() TO zak_horama_api;
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['users','refresh_tokens','patients','patient_documents','visits','vital_signs','lab_parameters','lab_reference_ranges','antibiotics','service_lab_parameters','encounters','prescriptions','prescription_lines','investigations','wards','beds','admissions','services','drug_items','store_stock','shop_stock','stock_receipts','stock_transfers','dispenses','stock_alerts','stock_disposals','invoices','debt_reminder_logs','invoice_lines','payments','discount_requests','part_payment_requests','ward_clearance_requests','insurance_claims','insurance_claim_lines','notifications','audit_logs','inpatient_vitals','medication_administrations','hmo_companies','family_profiles','family_transactions','patient_wallet_transactions','corporate_organizations','corporate_transactions','hmo_authorizations','exemption_requests','purchase_requisitions','dedicated_accounts','moniepoint_transactions','operation_notes','operation_note_images','theater_rooms','theater_cases','anaesthesia_records','anaesthesia_observations','anaesthesia_events','appointments','supplier_purchase_orders','supplier_purchase_order_lines','anc_bookings','anc_medical_history','anc_previous_pregnancies','anc_primary_assessments','anc_followup_visits','anc_pelvic_assessments','labour_records','labour_observations','labour_delivery_outcome','labour_alerts_log','hmo_email_logs','expenses','payrolls','expense_comments','requisition_comments','AppSetting','procedure_consents','mortality_records','handover_notes','incident_reports','incident_responses','medical_reports','birth_certificates','death_certificates','duty_rosters','blood_units','transfusion_requests','blood_cross_matches','transfusion_records','voluson_scans','lab_report_prints','immunizations','neonatal_observations','bilirubin_measurements','investigation_images'] LOOP
  IF to_regclass(format('cloud_emr.%I',t)) IS NULL THEN RAISE EXCEPTION 'Missing Horama table %',t;END IF;
  EXECUTE format('ALTER TABLE cloud_emr.%I ALTER COLUMN hospital_id SET DEFAULT cloud_core.context_hospital()',t);
  EXECUTE format('CREATE POLICY horama_api_tenant ON cloud_emr.%I FOR ALL TO zak_horama_api USING (hospital_id=cloud_core.context_hospital()) WITH CHECK (hospital_id=cloud_core.context_hospital())',t);
  EXECUTE format('GRANT SELECT,INSERT,UPDATE,DELETE ON cloud_emr.%I TO zak_horama_api',t);
 END LOOP;
END $$;
-- Horama upserts conflict on these columns. Each holds a globally unique id, so a plain unique index keeps the same meaning.
CREATE UNIQUE INDEX horama_discount_requests_invoice ON cloud_emr.discount_requests("invoiceId");
CREATE UNIQUE INDEX horama_part_payment_requests_invoice ON cloud_emr.part_payment_requests("invoiceId");
CREATE UNIQUE INDEX horama_exemption_requests_invoice ON cloud_emr.exemption_requests("invoiceId");
CREATE UNIQUE INDEX horama_ward_clearance_requests_invoice ON cloud_emr.ward_clearance_requests("invoiceId");
CREATE UNIQUE INDEX horama_anc_medical_history_booking ON cloud_emr.anc_medical_history("bookingId");
CREATE UNIQUE INDEX horama_anc_primary_assessments_booking ON cloud_emr.anc_primary_assessments("bookingId");
CREATE UNIQUE INDEX horama_anc_pelvic_assessments_booking ON cloud_emr.anc_pelvic_assessments("bookingId");
CREATE UNIQUE INDEX horama_vital_signs_visit ON cloud_emr.vital_signs("visitId");
CREATE UNIQUE INDEX horama_store_stock_drug ON cloud_emr.store_stock("drugItemId");
CREATE UNIQUE INDEX horama_shop_stock_drug ON cloud_emr.shop_stock("drugItemId");
CREATE UNIQUE INDEX horama_duty_rosters_user_date ON cloud_emr.duty_rosters("userId",date);
-- Sign-in looks up an active hospital by its code before any hospital is selected.
CREATE POLICY horama_hospital_lookup ON cloud_core.hospitals FOR SELECT TO zak_cloud_owner
 USING (current_setting('zakatech.view',true)='horama-login' AND status='ACTIVE');
CREATE FUNCTION cloud_core.horama_hospital(code text) RETURNS TABLE(id uuid,name text) LANGUAGE plpgsql STABLE SECURITY DEFINER
 SET search_path=pg_catalog,cloud_core AS $f$
BEGIN
 IF code IS NULL OR code !~ '^[a-z0-9][a-z0-9-]{1,62}$' THEN RETURN;END IF;
 PERFORM set_config('zakatech.view','horama-login',true);
 RETURN QUERY SELECT h.id,h.name FROM cloud_core.hospitals h WHERE h.slug=code AND h.status='ACTIVE';
 PERFORM set_config('zakatech.view','',true);
END $f$;
REVOKE ALL ON FUNCTION cloud_core.horama_hospital(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.horama_hospital(text) TO zak_horama_api;
-- Background jobs (stock alerts, draft clean-up) run once per active hospital.
CREATE FUNCTION cloud_core.horama_active_hospitals() RETURNS SETOF uuid LANGUAGE plpgsql STABLE SECURITY DEFINER
 SET search_path=pg_catalog,cloud_core AS $f$
BEGIN
 PERFORM set_config('zakatech.view','horama-login',true);
 RETURN QUERY SELECT h.id FROM cloud_core.hospitals h WHERE h.status='ACTIVE' ORDER BY h.id;
 PERFORM set_config('zakatech.view','',true);
END $f$;
REVOKE ALL ON FUNCTION cloud_core.horama_active_hospitals() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.horama_active_hospitals() TO zak_horama_api;
-- The Horama screens show the signed-in hospital's own name, contacts and logo (from its Cloud profile).
CREATE POLICY horama_branding_hospital ON cloud_core.hospitals FOR SELECT TO zak_cloud_owner
 USING (current_setting('zakatech.view',true)='horama-branding' AND id=cloud_core.context_hospital());
CREATE POLICY horama_branding_profile ON cloud_core.hospital_profiles FOR SELECT TO zak_cloud_owner
 USING (current_setting('zakatech.view',true)='horama-branding' AND hospital_id=cloud_core.context_hospital());
CREATE FUNCTION cloud_core.horama_branding() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
 SET search_path=pg_catalog,cloud_core AS $f$
DECLARE out jsonb;
BEGIN
 IF cloud_core.context_hospital() IS NULL THEN RETURN NULL;END IF;
 PERFORM set_config('zakatech.view','horama-branding',true);
 SELECT jsonb_build_object('code',h.slug,'name',coalesce(nullif(p.profile->>'displayName',''),h.name),
  'address',p.profile->>'address','phone',p.profile->>'phone','email',p.profile->>'email',
  'tagline',p.profile->>'tagline','primaryColor',p.profile->>'primaryColor','logo',p.profile->>'logo')
 INTO out FROM cloud_core.hospitals h LEFT JOIN cloud_core.hospital_profiles p ON p.hospital_id=h.id
 WHERE h.id=cloud_core.context_hospital() AND h.status='ACTIVE';
 PERFORM set_config('zakatech.view','',true);
 RETURN out;
END $f$;
REVOKE ALL ON FUNCTION cloud_core.horama_branding() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.horama_branding() TO zak_horama_api;
-- Cloud-native labour and theatre guards apply to Cloud's own workflows; Horama's server runs its own rules for these.
RESET ROLE;
SELECT pg_temp.patch_function('cloud_emr.guard_active_labour_admission()'::regprocedure,'BEGIN
 IF (NEW.status','BEGIN
 IF pg_has_role(session_user,''zak_horama_api'',''MEMBER'') THEN RETURN NEW;END IF;
 IF (NEW.status');
SELECT pg_temp.patch_function('cloud_core.guard_theatre_discharge()'::regprocedure,'BEGIN
 IF (OLD.cloud_discharge_requested_at','BEGIN
 IF pg_has_role(session_user,''zak_horama_api'',''MEMBER'') THEN RETURN NEW;END IF;
 IF (OLD.cloud_discharge_requested_at');
COMMIT;
