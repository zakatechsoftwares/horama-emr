-- Cloud staging and disposable CI only. No payment or entitlement mutation.
BEGIN;
DO $$ BEGIN
 IF current_database() NOT IN ('zakatech_cloud_staging','zakatech_cloud_ci') OR
 to_regclass('cloud_core.horama_facility_actions') IS NULL THEN
  RAISE EXCEPTION 'Reviewed owner controls and staging/CI target required';
 END IF;
END $$;
SET LOCAL ROLE zak_cloud_owner;
CREATE TABLE cloud_core.horama_reminder_preferences(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 hospital_id uuid NOT NULL REFERENCES cloud_core.hospitals(id),
 owner_id uuid NOT NULL REFERENCES cloud_core.identities(id),
 recipient text NOT NULL CHECK(length(recipient) BETWEEN 3 AND 254),
 enabled boolean NOT NULL,
 operator_id uuid NOT NULL REFERENCES cloud_core.platform_operators(id),
 session_id uuid NOT NULL REFERENCES cloud_core.platform_operator_sessions(id),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX horama_reminder_preferences_recent ON cloud_core.horama_reminder_preferences(hospital_id,recorded_at DESC,id DESC);
CREATE TABLE cloud_core.horama_reminder_deliveries(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 hospital_id uuid NOT NULL REFERENCES cloud_core.hospitals(id),
 preference_id uuid NOT NULL REFERENCES cloud_core.horama_reminder_preferences(id),
 kind text NOT NULL CHECK(kind IN ('DUE_7','DUE_3','DUE_NOW','GRACE_END_SOON','PAST_GRACE','SUSPENDED','RENEWED')),
 event_key text NOT NULL,
 event_at timestamptz NOT NULL,
 claimed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 state text NOT NULL DEFAULT 'CLAIMED' CHECK(state IN ('CLAIMED','ACCEPTED','FAILED','UNKNOWN')),
 completed_at timestamptz,
 CHECK((state='CLAIMED')=(completed_at IS NULL)),
 UNIQUE(hospital_id,kind,event_key)
);
CREATE INDEX horama_reminder_deliveries_recent ON cloud_core.horama_reminder_deliveries(hospital_id,claimed_at DESC);
DO $$ DECLARE t text;BEGIN
 FOREACH t IN ARRAY ARRAY['horama_reminder_preferences','horama_reminder_deliveries'] LOOP
  EXECUTE format('ALTER TABLE cloud_core.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE cloud_core.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON cloud_core.%I FROM PUBLIC,zak_horama_api,zak_cloud_provision,zak_cloud_runtime,zak_cloud_auth,zak_cloud_control',t);
  EXECUTE format('CREATE POLICY reminder_read ON cloud_core.%I FOR SELECT TO zak_cloud_owner USING(session_user=''zak_ops_provision'' AND current_setting(''zakatech.view'',true)=''horama-reminders'')',t);
  EXECUTE format('CREATE POLICY reminder_insert ON cloud_core.%I FOR INSERT TO zak_cloud_owner WITH CHECK(session_user=''zak_ops_provision'' AND current_setting(''zakatech.view'',true)=''horama-reminders'')',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['hospitals','hospital_onboarding','horama_self_service','identities','memberships','subscriptions','subscription_invoices','subscription_receipts','horama_facility_actions'] LOOP
  EXECUTE format('CREATE POLICY reminder_source_read ON cloud_core.%I FOR SELECT TO zak_cloud_owner USING(session_user=''zak_ops_provision'' AND current_setting(''zakatech.view'',true)=''horama-reminders'')',t);
 END LOOP;
END $$;
CREATE POLICY reminder_delivery_result ON cloud_core.horama_reminder_deliveries FOR UPDATE TO zak_cloud_owner
 USING(session_user='zak_ops_provision' AND current_setting('zakatech.view',true)='horama-reminders' AND state='CLAIMED')
 WITH CHECK(session_user='zak_ops_provision' AND current_setting('zakatech.view',true)='horama-reminders' AND state IN ('ACCEPTED','FAILED','UNKNOWN'));

-- The currently active owner identity, not a stale signup/profile address.
CREATE FUNCTION cloud_core.horama_reminder_contacts()
 RETURNS TABLE(hospital_id uuid,slug text,facility_status text,operator_id uuid,owner_id uuid,recipient text)
 LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,cloud_core AS $$
 SELECT h.id,h.slug,h.status,o.operator_id,i.id,i.email
 FROM cloud_core.hospitals h JOIN cloud_core.hospital_onboarding o ON o.hospital_id=h.id
 JOIN cloud_core.identities i ON i.id=cloud_core.horama_owner(h.id) AND i.active
 JOIN cloud_core.memberships m ON m.hospital_id=h.id AND m.identity_id=i.id AND m.active AND m.role='HOSPITAL_ADMIN'
 WHERE h.status IN ('ACTIVE','SUSPENDED') AND i.email ~ '^[^[:space:]@,<>]+@[^[:space:]@,<>]+[.][^[:space:]@,<>]+$'
$$;
REVOKE ALL ON FUNCTION cloud_core.horama_reminder_contacts() FROM PUBLIC;

CREATE FUNCTION cloud_core.horama_reminder_preference(o uuid,x uuid,h uuid,email text,on_off boolean) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE actor uuid:=cloud_core.require_overview_operator(o,x); prior text:=current_setting('zakatech.view',true); c record; p record;
BEGIN
 PERFORM cloud_core.require_billing_operator(o,x);
 IF session_user<>'zak_ops_provision' OR actor=cloud_core.horama_automation() THEN RAISE EXCEPTION 'Human responsible operator required' USING ERRCODE='42501'; END IF;
 IF h IS NULL OR on_off IS NULL THEN RAISE EXCEPTION 'Invalid preference' USING ERRCODE='22023'; END IF;
 PERFORM set_config('zakatech.view','horama-reminders',true);
 PERFORM pg_advisory_xact_lock(hashtextextended('cloud:subscription:'||h::text,0));
 SELECT * INTO c FROM cloud_core.horama_reminder_contacts() z WHERE z.hospital_id=h AND z.operator_id=actor;
 IF NOT FOUND THEN RAISE EXCEPTION 'Eligible hospital owner not found or not managed' USING ERRCODE='P0002'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('cloud:identity-binding:'||c.owner_id::text,0));
 SELECT * INTO c FROM cloud_core.horama_reminder_contacts() z WHERE z.hospital_id=h AND z.operator_id=actor;
 IF NOT FOUND OR email IS DISTINCT FROM c.recipient THEN RAISE EXCEPTION 'Owner changed; reload and verify the recipient' USING ERRCODE='23505'; END IF;
 SELECT * INTO p FROM cloud_core.horama_reminder_preferences z WHERE z.hospital_id=h ORDER BY recorded_at DESC,id DESC LIMIT 1;
 IF NOT FOUND OR p.enabled IS DISTINCT FROM on_off OR p.recipient IS DISTINCT FROM c.recipient OR p.owner_id IS DISTINCT FROM c.owner_id THEN
  INSERT INTO cloud_core.horama_reminder_preferences(hospital_id,owner_id,recipient,enabled,operator_id,session_id) VALUES(h,c.owner_id,c.recipient,on_off,actor,x);
 END IF;
 PERFORM set_config('zakatech.view',coalesce(prior,''),true);
 RETURN jsonb_build_object('slug',c.slug,'enabled',on_off);
END $$;
REVOKE ALL ON FUNCTION cloud_core.horama_reminder_preference(uuid,uuid,uuid,text,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.horama_reminder_preference(uuid,uuid,uuid,text,boolean) TO zak_cloud_provision;

CREATE FUNCTION cloud_core.horama_reminder_overview(o uuid,x uuid,after_slug text,page_limit int) RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE actor uuid:=cloud_core.require_overview_operator(o,x); prior text:=current_setting('zakatech.view',true); controls jsonb; history jsonb;
BEGIN
 IF session_user<>'zak_ops_provision' THEN RAISE EXCEPTION 'Dedicated operator connection required' USING ERRCODE='42501';END IF;
 IF page_limit IS NULL OR page_limit NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'Invalid pagination' USING ERRCODE='22023';END IF;
 IF actor=cloud_core.horama_automation() OR NOT EXISTS(SELECT 1 FROM cloud_core.platform_operators WHERE id=actor AND billing_enabled AND active) THEN
  RETURN jsonb_build_object('controls','{}'::jsonb,'history','[]'::jsonb);
 END IF;
 PERFORM set_config('zakatech.view','horama-reminders',true);
 SELECT coalesce(jsonb_object_agg(z.hospital_id,jsonb_build_object('recipient',z.recipient,'enabled',coalesce(z.enabled,false),'changed',coalesce(z.changed,false))),'{}')
 INTO controls FROM (
  SELECT c.hospital_id,c.recipient,(p.enabled AND p.owner_id=c.owner_id AND p.recipient=c.recipient) enabled,
   (p.enabled AND (p.owner_id IS DISTINCT FROM c.owner_id OR p.recipient IS DISTINCT FROM c.recipient)) changed
  FROM cloud_core.horama_reminder_contacts() c
  LEFT JOIN LATERAL (SELECT v.* FROM cloud_core.horama_reminder_preferences v WHERE v.hospital_id=c.hospital_id ORDER BY recorded_at DESC,id DESC LIMIT 1) p ON true
  WHERE c.operator_id=actor AND (after_slug IS NULL OR c.slug>after_slug) ORDER BY c.slug LIMIT page_limit
 ) z;
 SELECT coalesce(jsonb_agg(jsonb_build_object('slug',z.slug,'kind',z.kind,'state',CASE WHEN z.state='CLAIMED' AND z.claimed_at<now()-interval '15 minutes' THEN 'UNKNOWN' ELSE z.state END,'recordedAt',z.claimed_at) ORDER BY z.claimed_at DESC),'[]') INTO history
 FROM (SELECT d.*,h.slug FROM cloud_core.horama_reminder_deliveries d JOIN cloud_core.hospitals h ON h.id=d.hospital_id
 JOIN cloud_core.hospital_onboarding b ON b.hospital_id=h.id WHERE b.operator_id=actor ORDER BY d.claimed_at DESC LIMIT 50) z;
 PERFORM set_config('zakatech.view',coalesce(prior,''),true);
 RETURN jsonb_build_object('controls',controls,'history',history);
END $$;
REVOKE ALL ON FUNCTION cloud_core.horama_reminder_overview(uuid,uuid,text,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.horama_reminder_overview(uuid,uuid,text,integer) TO zak_cloud_provision;

-- Current milestone only (no burst of old notices). No historical receipt/suspension
-- confirmations on opt-in. The calendar is exact elapsed time, displayed in Lagos time.
CREATE FUNCTION cloud_core.horama_reminder_candidates(at_time timestamptz)
 RETURNS TABLE(hospital_id uuid,preference_id uuid,recipient text,slug text,kind text,event_key text,event_at timestamptz,due_at timestamptz,courtesy_until timestamptz)
 LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,cloud_core AS $$
 WITH eligible AS MATERIALIZED (
  SELECT c.*,p.id preference_id,p.recorded_at
  FROM cloud_core.horama_reminder_contacts() c
  JOIN LATERAL (SELECT v.* FROM cloud_core.horama_reminder_preferences v WHERE v.hospital_id=c.hospital_id ORDER BY recorded_at DESC,id DESC LIMIT 1) p
   ON p.enabled AND p.owner_id=c.owner_id AND p.recipient=c.recipient AND p.operator_id=c.operator_id
 ), monthly AS (
  SELECT e.*,s.period_end due_at,
   CASE WHEN at_time<s.period_end-interval '72 hours' THEN 'DUE_7'
        WHEN at_time<s.period_end THEN 'DUE_3'
        WHEN at_time<s.period_end+interval '144 hours' THEN 'DUE_NOW'
        WHEN at_time<s.period_end+interval '168 hours' THEN 'GRACE_END_SOON' ELSE 'PAST_GRACE' END kind,
   (SELECT max(a.complimentary_until) FROM cloud_core.horama_facility_actions a WHERE a.hospital_id=e.hospital_id AND a.operation='EXTEND') courtesy
  FROM eligible e JOIN cloud_core.subscriptions s ON s.hospital_id=e.hospital_id
  WHERE e.facility_status='ACTIVE' AND s.status='ACTIVE' AND s.period_start<=at_time
   AND at_time>=s.period_end-interval '168 hours' AND at_time<s.period_end+interval '192 hours'
 ), events AS (
  SELECT m.hospital_id,m.preference_id,m.recipient,m.slug,m.kind,
   extract(epoch FROM m.due_at)::text event_key,m.due_at event_at,m.due_at,m.courtesy courtesy_until FROM monthly m
  UNION ALL
  SELECT e.hospital_id,e.preference_id,e.recipient,e.slug,'SUSPENDED',a.request_id::text,a.recorded_at,NULL::timestamptz,NULL::timestamptz
   FROM eligible e JOIN LATERAL (SELECT z.* FROM cloud_core.horama_facility_actions z WHERE z.hospital_id=e.hospital_id ORDER BY recorded_at DESC,request_id DESC LIMIT 1) a ON true
   WHERE e.facility_status='SUSPENDED' AND a.operation='SUSPEND' AND a.recorded_at>=e.recorded_at AND a.recorded_at>at_time-interval '24 hours' AND a.recorded_at<=at_time
  UNION ALL
  SELECT e.hospital_id,e.preference_id,e.recipient,e.slug,'RENEWED',r.id::text,r.recorded_at,i.period_end,NULL::timestamptz
   FROM eligible e JOIN cloud_core.subscriptions s ON s.hospital_id=e.hospital_id
   JOIN cloud_core.subscription_invoices i ON i.hospital_id=s.hospital_id AND i.period_start=s.period_start AND i.period_end=s.period_end AND i.superseded_by IS NULL
   JOIN cloud_core.subscription_receipts r ON r.invoice_id=i.id
   WHERE e.facility_status='ACTIVE' AND s.status='ACTIVE' AND r.recorded_at>=e.recorded_at AND r.recorded_at>at_time-interval '24 hours' AND r.recorded_at<=at_time
 )
 SELECT v.* FROM events v WHERE NOT EXISTS(SELECT 1 FROM cloud_core.horama_reminder_deliveries d WHERE d.hospital_id=v.hospital_id AND d.kind=v.kind AND d.event_key=v.event_key)
$$;
REVOKE ALL ON FUNCTION cloud_core.horama_reminder_candidates(timestamptz) FROM PUBLIC;

-- Claim exactly once before contacting the mail provider. A crash/ambiguous result is
-- reviewed, never silently replayed (provider acceptance might have occurred).
CREATE FUNCTION cloud_core.horama_reminder_claim() RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE prior text:=current_setting('zakatech.view',true); c record; selected record; oid uuid; delivery uuid;
BEGIN
 IF session_user<>'zak_ops_provision' OR current_database() NOT IN ('zakatech_cloud_staging','zakatech_cloud_ci') THEN RAISE EXCEPTION 'Dedicated staging operator connection required' USING ERRCODE='42501';END IF;
 PERFORM set_config('zakatech.view','horama-reminders',true);
 SELECT * INTO selected FROM cloud_core.horama_reminder_candidates(clock_timestamp()) z ORDER BY event_at,hospital_id,kind LIMIT 1;
 IF FOUND THEN
  PERFORM pg_advisory_xact_lock(hashtextextended('cloud:subscription:'||selected.hospital_id::text,0));
  SELECT owner_id INTO oid FROM cloud_core.horama_reminder_contacts() WHERE hospital_id=selected.hospital_id;
  IF oid IS NOT NULL THEN PERFORM pg_advisory_xact_lock(hashtextextended('cloud:identity-binding:'||oid::text,0)); END IF;
  SELECT * INTO c FROM cloud_core.horama_reminder_candidates(clock_timestamp()) z WHERE z.hospital_id=selected.hospital_id AND z.kind=selected.kind AND z.event_key=selected.event_key AND z.preference_id=selected.preference_id;
  IF FOUND THEN
   INSERT INTO cloud_core.horama_reminder_deliveries(hospital_id,preference_id,kind,event_key,event_at)
    VALUES(c.hospital_id,c.preference_id,c.kind,c.event_key,c.event_at)
    ON CONFLICT(hospital_id,kind,event_key) DO NOTHING RETURNING id INTO delivery;
  END IF;
 END IF;
 PERFORM set_config('zakatech.view',coalesce(prior,''),true);
 IF delivery IS NULL THEN RETURN NULL;END IF;
 RETURN jsonb_build_object('id',delivery,'recipient',c.recipient,'slug',c.slug,'kind',c.kind,'dueAt',c.due_at,'courtesyUntil',c.courtesy_until);
END $$;
REVOKE ALL ON FUNCTION cloud_core.horama_reminder_claim() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.horama_reminder_claim() TO zak_cloud_provision;
CREATE FUNCTION cloud_core.horama_reminder_finish(delivery uuid,result text) RETURNS boolean
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE prior text:=current_setting('zakatech.view',true); changed boolean;
BEGIN
 IF session_user<>'zak_ops_provision' OR current_database() NOT IN ('zakatech_cloud_staging','zakatech_cloud_ci') THEN RAISE EXCEPTION 'Dedicated staging operator connection required' USING ERRCODE='42501';END IF;
 IF result IS NULL OR result NOT IN ('ACCEPTED','FAILED','UNKNOWN') THEN RAISE EXCEPTION 'Invalid delivery result' USING ERRCODE='22023';END IF;
 PERFORM set_config('zakatech.view','horama-reminders',true);
 UPDATE cloud_core.horama_reminder_deliveries SET state=result,completed_at=clock_timestamp() WHERE id=delivery AND state='CLAIMED';
 changed:=FOUND;
 PERFORM set_config('zakatech.view',coalesce(prior,''),true);
 RETURN changed;
END $$;
REVOKE ALL ON FUNCTION cloud_core.horama_reminder_finish(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.horama_reminder_finish(uuid,text) TO zak_cloud_provision;
COMMIT;
