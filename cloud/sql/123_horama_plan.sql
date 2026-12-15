-- 123. The signed-in native administrator's staff link supplies the billing identity.
-- No caller-supplied hospital ID, price, membership, or invoice mutation.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['memberships','staff_links','plan_choices','hospital_onboarding',
   'subscription_invoices','subscription_receipts','subscriptions'] LOOP
   EXECUTE format('CREATE POLICY horama_plan_read ON cloud_core.%I FOR SELECT TO zak_cloud_owner
     USING (current_setting(''zakatech.view'',true)=''horama-plan'' AND hospital_id=cloud_core.context_hospital())',t);
 END LOOP;
END $$;
CREATE POLICY horama_plan_user ON cloud_emr.users FOR SELECT TO zak_cloud_owner
 USING(current_setting('zakatech.view',true)='horama-plan' AND hospital_id=cloud_core.context_hospital());
CREATE POLICY horama_plan_hospital ON cloud_core.hospitals FOR SELECT TO zak_cloud_owner
 USING(current_setting('zakatech.view',true)='horama-plan' AND id=cloud_core.context_hospital());
-- Keep the staff-link subquery out of unrelated clinical query plans (same approach as 093).
CREATE FUNCTION cloud_core.horama_plan_identity_linked(subject uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog,cloud_core AS $$
BEGIN
 IF current_setting('zakatech.view',true) IS DISTINCT FROM 'horama-plan' THEN RETURN false; END IF;
 RETURN EXISTS(SELECT 1 FROM cloud_core.staff_links
   WHERE hospital_id=cloud_core.context_hospital() AND identity_id=subject);
END $$;
REVOKE ALL ON FUNCTION cloud_core.horama_plan_identity_linked(uuid) FROM PUBLIC;
CREATE POLICY horama_plan_identity ON cloud_core.identities FOR SELECT TO zak_cloud_owner
 USING(current_setting('zakatech.view',true)='horama-plan' AND cloud_core.horama_plan_identity_linked(id));
CREATE POLICY horama_plan_prices ON cloud_core.plans FOR SELECT TO zak_cloud_owner
 USING(current_setting('zakatech.view',true)='horama-plan' AND active);
CREATE POLICY horama_plan_versions ON cloud_core.platform_plan_versions FOR SELECT TO zak_cloud_owner
 USING(current_setting('zakatech.view',true)='horama-plan');
CREATE POLICY horama_plan_insert ON cloud_core.plan_choices FOR INSERT TO zak_cloud_owner
 WITH CHECK(current_setting('zakatech.view',true)='horama-plan' AND hospital_id=cloud_core.context_hospital()
   AND actor IN (SELECT identity_id FROM cloud_core.memberships WHERE hospital_id=cloud_core.context_hospital() AND active AND role='HOSPITAL_ADMIN'));

CREATE FUNCTION cloud_core.horama_plan(staff text, requested text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE h uuid:=cloud_core.context_hospital(); prior text:=current_setting('zakatech.view',true);
 actor_id uuid; options jsonb; chosen text; outstanding boolean; current_plan text;
BEGIN
 IF h IS NULL THEN RETURN NULL; END IF;
 PERFORM set_config('zakatech.view','horama-plan',true);
 SELECT k.identity_id INTO actor_id FROM cloud_core.staff_links k
 JOIN cloud_core.memberships m USING(hospital_id,identity_id)
 JOIN cloud_core.identities i ON i.id=k.identity_id
 JOIN cloud_core.hospitals hosp ON hosp.id=k.hospital_id
 JOIN cloud_emr.users u ON u.hospital_id=k.hospital_id AND u.id=k.staff_id
 WHERE k.hospital_id=h AND k.staff_id=staff AND m.active AND i.active AND m.role='HOSPITAL_ADMIN'
 AND hosp.status='ACTIVE' AND u.role='ADMIN' AND u."isActive";
 IF actor_id IS NULL THEN
   PERFORM set_config('zakatech.view',coalesce(prior,''),true);
   RETURN NULL;
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('cloud:subscription:'||h::text,0));
 SELECT coalesce(jsonb_agg(jsonb_build_object('name',name,'code',code,'kobo',monthly_minor_units::text)
  ORDER BY monthly_minor_units,code),'[]'::jsonb) INTO options FROM (
   SELECT DISTINCT ON(v.family) p.code,p.name,p.monthly_minor_units
   FROM cloud_core.platform_plan_versions v JOIN cloud_core.plans p ON p.code=v.code
   WHERE p.active AND p.monthly_minor_units=v.monthly_kobo ORDER BY v.family,v.revision DESC) versions;
 SELECT plan_code INTO current_plan FROM cloud_core.subscriptions WHERE hospital_id=h;
 SELECT coalesce((SELECT code FROM cloud_core.plan_choices WHERE hospital_id=h ORDER BY seq DESC LIMIT 1),
   current_plan,(SELECT requested_plan_code FROM cloud_core.hospital_onboarding WHERE hospital_id=h)) INTO chosen;
 SELECT EXISTS(SELECT 1 FROM cloud_core.subscription_invoices inv WHERE inv.hospital_id=h AND NOT EXISTS
   (SELECT 1 FROM cloud_core.subscription_receipts r WHERE r.hospital_id=h AND r.invoice_id=inv.id)) INTO outstanding;
 IF requested IS NOT NULL THEN
   IF outstanding THEN RAISE EXCEPTION 'Open invoice' USING ERRCODE='23505'; END IF;
   IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(options) e WHERE e->>'code'=requested) THEN
     RAISE EXCEPTION 'Unavailable plan' USING ERRCODE='22023';
   END IF;
   IF chosen IS DISTINCT FROM requested THEN
     INSERT INTO cloud_core.plan_choices(hospital_id,actor,code) VALUES(h,actor_id,requested);
     chosen:=requested;
   END IF;
 END IF;
 PERFORM set_config('zakatech.view',coalesce(prior,''),true);
 RETURN jsonb_build_object('plans',options,'selection',chosen,'current',current_plan,'outstanding',outstanding);
END $$;
REVOKE ALL ON FUNCTION cloud_core.horama_plan(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.horama_plan(text,text) TO zak_horama_api;
COMMIT;
