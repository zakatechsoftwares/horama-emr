-- 124. Native Cloud administrator access to the existing V1 audit and request records.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['hospital_profiles','hospital_settings','hospital_offboarding_requests','hospital_offboarding_reviews'] LOOP
   EXECUTE format('CREATE POLICY native_admin_read ON cloud_core.%I FOR SELECT TO zak_cloud_owner
    USING (current_setting(''zakatech.view'',true)=''horama-plan'' AND hospital_id=cloud_core.context_hospital())',t);
 END LOOP;
END $$;
CREATE POLICY native_admin_settings ON cloud_emr."AppSetting" FOR SELECT TO zak_cloud_owner
 USING(current_setting('zakatech.view',true)='horama-plan' AND hospital_id=cloud_core.context_hospital());
CREATE POLICY native_admin_export ON cloud_core.hospital_export_events FOR INSERT TO zak_cloud_owner
 WITH CHECK(current_setting('zakatech.view',true)='horama-plan' AND hospital_id=cloud_core.context_hospital()
 AND identity_id::text=current_setting('zakatech.native_admin',true));
CREATE POLICY native_admin_exit ON cloud_core.hospital_offboarding_requests FOR INSERT TO zak_cloud_owner
 WITH CHECK(current_setting('zakatech.view',true)='horama-plan' AND hospital_id=cloud_core.context_hospital()
 AND requested_by::text=current_setting('zakatech.native_admin',true));

CREATE FUNCTION cloud_core.horama_administration(staff text,operation text,reason_text text,authority text,confirmed boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE h uuid:=cloud_core.context_hospital(); prior text:=current_setting('zakatech.view',true);
 prev_actor text:=current_setting('zakatech.native_admin',true);
 actor uuid; p_request uuid:=gen_random_uuid(); result jsonb;
 profile_data jsonb; settings jsonb; invoices jsonb; receipts jsonb; sub jsonb; hospital jsonb;
BEGIN
 IF h IS NULL THEN RETURN NULL; END IF;
 PERFORM set_config('zakatech.view','horama-plan',true);
 SELECT k.identity_id INTO actor FROM cloud_core.staff_links k
 JOIN cloud_core.memberships m USING(hospital_id,identity_id)
 JOIN cloud_core.identities i ON i.id=k.identity_id
 JOIN cloud_core.hospitals hosp ON hosp.id=k.hospital_id
 JOIN cloud_emr.users u ON u.hospital_id=k.hospital_id AND u.id=k.staff_id
 WHERE k.hospital_id=h AND k.staff_id=staff AND m.active AND i.active AND m.role='HOSPITAL_ADMIN'
 AND hosp.status='ACTIVE' AND u.role='ADMIN' AND u."isActive";

 IF actor IS NULL THEN
  PERFORM set_config('zakatech.view',coalesce(prior,''),true);
  RETURN NULL;
 END IF;
 PERFORM set_config('zakatech.native_admin',actor::text,true);
 IF operation='EXPORT' THEN
 -- Scope and bounds: no patient/staff identifiers, credentials, clinical records or bank references.
 IF (SELECT count(*) FROM cloud_core.subscription_invoices WHERE hospital_id=h)>1200 OR (SELECT count(*) FROM cloud_core.subscription_receipts WHERE hospital_id=h)>1200 THEN RAISE EXCEPTION 'Large export requires reviewed pagination' USING ERRCODE='23505';END IF;
 SELECT jsonb_build_object('id',id,'slug',slug,'name',name,'status',status) INTO hospital FROM cloud_core.hospitals WHERE id=h;
 SELECT jsonb_build_object('revision',revision,'profile',profile-'logo') INTO profile_data FROM cloud_core.hospital_profiles WHERE hospital_id=h;
 SELECT coalesce(jsonb_object_agg(setting_key,setting_value),'{}'::jsonb) INTO settings FROM cloud_core.hospital_settings WHERE hospital_id=h;
 SELECT settings || coalesce(jsonb_object_agg(key,value),'{}'::jsonb) INTO settings FROM cloud_emr."AppSetting" WHERE hospital_id=h AND key IN ('HOSPITAL_NAME','HOSPITAL_TAGLINE','HOSPITAL_ADDRESS','HOSPITAL_PHONE','HOSPITAL_EMAIL');
 SELECT jsonb_build_object('planCode',plan_code,'status',status,'periodStart',period_start,'periodEnd',period_end) INTO sub FROM cloud_core.subscriptions WHERE hospital_id=h;
 SELECT coalesce(jsonb_agg(jsonb_build_object('invoiceId',id,'planCode',plan_code,'periodStart',period_start,'periodEnd',period_end,'amountKobo',amount_kobo::text,'currency',currency,'issuedAt',issued_at) ORDER BY period_start,id),'[]'::jsonb) INTO invoices FROM cloud_core.subscription_invoices WHERE hospital_id=h;
 SELECT coalesce(jsonb_agg(jsonb_build_object('receiptId',id,'invoiceId',invoice_id,'amountKobo',amount_kobo::text,'recordedAt',recorded_at) ORDER BY recorded_at,id),'[]'::jsonb) INTO receipts FROM cloud_core.subscription_receipts WHERE hospital_id=h;
 INSERT INTO cloud_core.hospital_export_events(hospital_id,request_id,identity_id,scope) VALUES(h,p_request,actor,'ADMINISTRATIVE_V1');
 result:=jsonb_build_object('format','ADMINISTRATIVE_V1','exportedAt',clock_timestamp(),'hospital',hospital,'profile',profile_data,'settings',settings,'subscription',sub,'invoices',invoices,'receipts',receipts,'clinicalRecordsIncluded',false,'completeHospitalExport',false);

 ELSIF operation IN ('STATUS','REQUEST') THEN
  IF operation='REQUEST' THEN
   IF confirmed IS NOT TRUE OR length(trim(coalesce(reason_text,''))) NOT BETWEEN 1 AND 2000
    OR length(trim(coalesce(authority,''))) NOT BETWEEN 1 AND 250 THEN
    RAISE EXCEPTION 'Explicit authority and reason required' USING ERRCODE='22023';
   END IF;
   PERFORM pg_advisory_xact_lock(hashtextextended('cloud:tenant-admin:'||h::text,0));
   INSERT INTO cloud_core.hospital_offboarding_requests(hospital_id,id,requested_by,request_id,reason,authority_reference)
   SELECT h,gen_random_uuid(),actor,p_request,trim(reason_text),trim(authority)
   WHERE NOT EXISTS(SELECT 1 FROM cloud_core.hospital_offboarding_requests WHERE hospital_id=h);
  END IF;
  SELECT jsonb_build_object('status',CASE WHEN v.hospital_id IS NULL THEN 'REQUESTED' ELSE 'ACKNOWLEDGED' END,
   'requestedAt',r.requested_at,'reviewedAt',v.reviewed_at,'id',r.id) INTO result
   FROM cloud_core.hospital_offboarding_requests r LEFT JOIN cloud_core.hospital_offboarding_reviews v USING(hospital_id)
   WHERE r.hospital_id=h;
  result:=coalesce(result,jsonb_build_object('status','NONE'));
 ELSE RAISE EXCEPTION 'Unsupported action' USING ERRCODE='22023';
 END IF;
 PERFORM set_config('zakatech.native_admin',coalesce(prev_actor,''),true);
 PERFORM set_config('zakatech.view',coalesce(prior,''),true);
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION cloud_core.horama_administration(text,text,text,text,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.horama_administration(text,text,text,text,boolean) TO zak_horama_api;

-- Keep the privileged overview on its dedicated operator origin. No request reasons in the summary.
CREATE OR REPLACE FUNCTION cloud_core.platform_hospital_overview(p_operator uuid,p_session uuid,p_after text,p_limit int) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE actor uuid:=cloud_core.require_overview_operator(p_operator,p_session); data jsonb; total int; next_slug text; more boolean;
BEGIN
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 OR (p_after IS NOT NULL AND p_after !~ '^[a-z0-9][a-z0-9-]{1,62}$') THEN RAISE EXCEPTION 'Invalid pagination' USING ERRCODE='22023';END IF;
 SELECT count(*) INTO total FROM cloud_core.hospital_onboarding;
 WITH page AS (
 SELECT h.id,h.slug,h.name,h.status,o.requested_plan_code,s.plan_code,cloud_core.commercial_status(s.status,s.period_end,now()) AS commercial_status,s.period_end,
 CASE WHEN rev.hospital_id IS NOT NULL THEN 'Acknowledged' WHEN req.hospital_id IS NOT NULL THEN 'Requested' ELSE 'None' END AS exit_status,
 (o.operator_id=actor AND req.hospital_id IS NOT NULL AND rev.hospital_id IS NULL) AS can_review
 FROM cloud_core.hospital_onboarding o JOIN cloud_core.hospitals h ON h.id=o.hospital_id LEFT JOIN cloud_core.subscriptions s ON s.hospital_id=h.id LEFT JOIN cloud_core.hospital_offboarding_requests req ON req.hospital_id=h.id LEFT JOIN cloud_core.hospital_offboarding_reviews rev ON rev.hospital_id=h.id WHERE p_after IS NULL OR h.slug>p_after ORDER BY h.slug LIMIT p_limit
 ) SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'slug',slug,'name',name,'hospitalStatus',status,'requestedPlan',requested_plan_code,'subscribedPlan',plan_code,'commercialStatus',commercial_status,'periodEnd',period_end,'offboarding',exit_status,'canReview',can_review) ORDER BY slug),'[]'::jsonb),max(slug) INTO data,next_slug FROM page;
 SELECT EXISTS(SELECT 1 FROM cloud_core.hospital_onboarding o JOIN cloud_core.hospitals h ON h.id=o.hospital_id WHERE h.slug>next_slug) INTO more;
 RETURN jsonb_build_object('hospitals',data,'total',total,'nextCursor',CASE WHEN more THEN next_slug END,'includesClinicalData',false);
END $$;

COMMIT;
