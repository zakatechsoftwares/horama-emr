-- Owner management actions, staging and disposable CI only. Never install via automatic bootstrap.
BEGIN;
DO $$ BEGIN
 IF current_database() NOT IN ('zakatech_cloud_staging','zakatech_cloud_ci') THEN RAISE EXCEPTION 'Staging or CI database only'; END IF;
 IF to_regclass('cloud_core.horama_payment_reviews') IS NULL OR to_regprocedure('cloud_core.horama_claim_hospital(uuid,uuid,text,text)') IS NULL THEN
  RAISE EXCEPTION 'Reviewed reactivation and stewardship migrations required';
 END IF;
END $$;
SET LOCAL ROLE zak_cloud_owner;
CREATE TABLE cloud_core.horama_facility_actions(
 request_id uuid PRIMARY KEY,
 hospital_id uuid NOT NULL REFERENCES cloud_core.hospitals(id),
 operator_id uuid NOT NULL REFERENCES cloud_core.platform_operators(id),
 session_id uuid NOT NULL REFERENCES cloud_core.platform_operator_sessions(id),
 previous_action uuid REFERENCES cloud_core.horama_facility_actions(request_id),
 operation text NOT NULL CHECK(operation IN ('SUSPEND','REINSTATE','EXTEND')),
 before_status text NOT NULL CHECK(before_status IN ('ACTIVE','SUSPENDED')),
 after_status text NOT NULL CHECK(after_status IN ('ACTIVE','SUSPENDED')),
 days int, complimentary_until timestamptz,
 reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 3 AND 250),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK((operation='SUSPEND' AND before_status='ACTIVE' AND after_status='SUSPENDED' AND days IS NULL AND complimentary_until IS NULL)
    OR (operation='REINSTATE' AND before_status='SUSPENDED' AND after_status='ACTIVE' AND days IS NULL AND complimentary_until IS NULL)
    OR (operation='EXTEND' AND before_status='ACTIVE' AND after_status='ACTIVE' AND days IS NOT NULL AND days BETWEEN 1 AND 30 AND complimentary_until IS NOT NULL AND complimentary_until>recorded_at))
);
CREATE INDEX horama_facility_actions_recent ON cloud_core.horama_facility_actions(hospital_id,recorded_at DESC,request_id DESC);
ALTER TABLE cloud_core.horama_facility_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.horama_facility_actions FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_core.horama_facility_actions FROM PUBLIC,zak_horama_api,zak_cloud_provision,zak_cloud_runtime,zak_cloud_auth;
CREATE POLICY management_action_read ON cloud_core.horama_facility_actions FOR SELECT TO zak_cloud_owner
 USING(session_user='zak_ops_provision' AND current_setting('zakatech.view',true)='horama-management');
CREATE POLICY management_action_insert ON cloud_core.horama_facility_actions FOR INSERT TO zak_cloud_owner
 WITH CHECK(session_user='zak_ops_provision' AND current_setting('zakatech.view',true)='horama-management');
CREATE POLICY management_access_read ON cloud_core.horama_facility_actions FOR SELECT TO zak_cloud_owner
 USING(current_setting('zakatech.view',true)='horama-access' AND hospital_id=cloud_core.context_hospital() AND operation='EXTEND');
-- Only the separately authenticated provisioning login, within the audited transition, may change facility status.
CREATE POLICY management_hospital_status ON cloud_core.hospitals FOR UPDATE TO zak_cloud_owner
 USING(session_user='zak_ops_provision' AND current_setting('zakatech.view',true)='horama-management' AND status IN ('ACTIVE','SUSPENDED'))
 WITH CHECK(session_user='zak_ops_provision' AND current_setting('zakatech.view',true)='horama-management' AND status IN ('ACTIVE','SUSPENDED'));
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['horama_self_service','horama_charges','horama_billing_settings','subscription_invoices','subscription_receipts','subscriptions'] LOOP
 EXECUTE format('CREATE POLICY management_read ON cloud_core.%I FOR SELECT TO zak_cloud_owner USING(session_user=''zak_ops_provision'' AND current_setting(''zakatech.view'',true)=''horama-management'')',t);
 END LOOP;
END $$;

-- Commercial dates are projections only. An extension never changes these dates or financial rows.
CREATE FUNCTION cloud_core.horama_management_due() RETURNS TABLE(hospital_id uuid,due_at timestamptz,due_kind text,unpaid_kobo bigint)
 LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,cloud_core AS $$
 SELECT h.id,
 CASE WHEN s.status IN ('ACTIVE','TRIAL','PAST_DUE') THEN s.period_end
      WHEN s.hospital_id IS NULL AND fee.paid_at IS NOT NULL THEN coalesce(first_month.due,fee.paid_at)
      WHEN s.hospital_id IS NULL THEN h.created_at+make_interval(days=>b.trial_days)
 END AS due_at,
 CASE WHEN s.status IN ('ACTIVE','PAST_DUE') THEN 'MONTHLY'
      WHEN s.status='TRIAL' THEN 'TRIAL'
      WHEN s.hospital_id IS NULL AND fee.paid_at IS NOT NULL THEN 'FIRST_MONTHLY'
      WHEN s.hospital_id IS NULL AND fee.id IS NOT NULL THEN 'SETUP'
      WHEN s.hospital_id IS NULL THEN 'TRIAL'
      ELSE s.status END AS due_kind,
 coalesce(unpaid.amount,0)::bigint + CASE WHEN fee.id IS NOT NULL AND fee.paid_at IS NULL THEN fee.amount_kobo ELSE 0 END
 FROM cloud_core.hospitals h JOIN cloud_core.hospital_onboarding o ON o.hospital_id=h.id
 CROSS JOIN cloud_core.horama_billing_settings b
 LEFT JOIN cloud_core.subscriptions s ON s.hospital_id=h.id
 LEFT JOIN cloud_core.horama_charges fee ON fee.hospital_id=h.id AND fee.kind='SETUP'
 LEFT JOIN LATERAL (SELECT min(i.period_start) due FROM cloud_core.subscription_invoices i WHERE i.hospital_id=h.id AND i.superseded_by IS NULL) first_month ON true
 LEFT JOIN LATERAL (SELECT sum(i.amount_kobo) amount FROM cloud_core.subscription_invoices i WHERE i.hospital_id=h.id AND i.superseded_by IS NULL AND NOT EXISTS(SELECT 1 FROM cloud_core.subscription_receipts r WHERE r.invoice_id=i.id)) unpaid ON true
 WHERE h.status='ACTIVE'
$$;
REVOKE ALL ON FUNCTION cloud_core.horama_management_due() FROM PUBLIC;

CREATE FUNCTION cloud_core.horama_manage_facility(o uuid,x uuid,h uuid,req uuid,revision uuid,op text,n int,why text) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE actor uuid:=cloud_core.require_overview_operator(o,x); prior text:=current_setting('zakatech.view',true);
 facility cloud_core.hospitals%ROWTYPE; old cloud_core.horama_facility_actions%ROWTYPE;
 last_action uuid; current_until timestamptz; due timestamptz; extension timestamptz; changed text; ts timestamptz;
BEGIN
 PERFORM cloud_core.require_billing_operator(o,x);
 IF session_user<>'zak_ops_provision' OR actor=cloud_core.horama_automation() THEN RAISE EXCEPTION 'Human operator required' USING ERRCODE='42501';END IF;
 IF h IS NULL OR req IS NULL OR op IS NULL OR op NOT IN ('SUSPEND','REINSTATE','EXTEND') OR length(trim(coalesce(why,''))) NOT BETWEEN 3 AND 250
 OR (op='EXTEND' AND (n IS NULL OR n NOT BETWEEN 1 AND 30)) OR (op<>'EXTEND' AND n IS NOT NULL) THEN
  RAISE EXCEPTION 'Valid action and reason required' USING ERRCODE='22023';END IF;
 PERFORM set_config('zakatech.view','horama-management',true);
 -- Use the same lock as verified settlement, then lock the facility row. A concurrent payment cannot bypass suspension.
 PERFORM pg_advisory_xact_lock(hashtextextended('cloud:subscription:'||h::text,0));
 SELECT z.* INTO facility FROM cloud_core.hospitals z JOIN cloud_core.hospital_onboarding b ON b.hospital_id=z.id
 WHERE z.id=h AND b.operator_id=actor FOR UPDATE OF z;
 IF NOT FOUND THEN RAISE EXCEPTION 'Hospital not found or not managed by this operator' USING ERRCODE='P0002';END IF;
 SELECT * INTO old FROM cloud_core.horama_facility_actions WHERE request_id=req;
 IF FOUND THEN
  IF old.operator_id<>actor OR old.hospital_id<>h OR old.operation<>op OR old.days IS DISTINCT FROM n
    OR old.previous_action IS DISTINCT FROM revision OR old.reason<>trim(why) THEN RAISE EXCEPTION 'Request already used' USING ERRCODE='23505';END IF;
  PERFORM set_config('zakatech.view',coalesce(prior,''),true);
  RETURN jsonb_build_object('slug',facility.slug,'operation',op,'facilityStatus',facility.status,'complimentaryUntil',old.complimentary_until,'replayed',true);
 END IF;
 SELECT request_id INTO last_action FROM cloud_core.horama_facility_actions WHERE hospital_id=h ORDER BY recorded_at DESC,request_id DESC LIMIT 1;
 IF revision IS DISTINCT FROM last_action THEN RAISE EXCEPTION 'Hospital changed; reload the dashboard' USING ERRCODE='23505';END IF;
 ts:=clock_timestamp();
 changed:=facility.status;
 IF op='SUSPEND' AND facility.status='ACTIVE' THEN changed:='SUSPENDED';
 ELSIF op='REINSTATE' AND facility.status='SUSPENDED' THEN changed:='ACTIVE';
 ELSIF op='EXTEND' AND facility.status='ACTIVE' THEN
  SELECT max(complimentary_until) INTO current_until FROM cloud_core.horama_facility_actions WHERE hospital_id=h AND operation='EXTEND';
  SELECT d.due_at INTO due FROM cloud_core.horama_management_due() d WHERE d.hospital_id=h;
  extension:=greatest(ts,due,current_until)+n*interval '24 hours';
  IF extension>ts+interval '90 days' THEN RAISE EXCEPTION 'Maximum complimentary horizon is 90 days' USING ERRCODE='22023';END IF;
 ELSE RAISE EXCEPTION 'Action not permitted in current facility status' USING ERRCODE='23505';
 END IF;
 IF changed<>facility.status THEN UPDATE cloud_core.hospitals SET status=changed WHERE id=h; END IF;
 INSERT INTO cloud_core.horama_facility_actions(request_id,hospital_id,operator_id,session_id,previous_action,operation,before_status,after_status,days,complimentary_until,reason)
 VALUES(req,h,actor,x,revision,op,facility.status,changed,n,extension,trim(why));
 PERFORM set_config('zakatech.view',coalesce(prior,''),true);
 RETURN jsonb_build_object('slug',facility.slug,'operation',op,'facilityStatus',changed,'complimentaryUntil',extension,'replayed',false);
END $$;
REVOKE ALL ON FUNCTION cloud_core.horama_manage_facility(uuid,uuid,uuid,uuid,uuid,text,int,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.horama_manage_facility(uuid,uuid,uuid,uuid,uuid,text,int,text) TO zak_cloud_provision;

CREATE FUNCTION cloud_core.horama_operator_management(o uuid,x uuid,after_slug text,page_limit int) RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE actor uuid:=cloud_core.require_overview_operator(o,x); prior text:=current_setting('zakatech.view',true);
 billing boolean; controls jsonb; watch jsonb; summary jsonb; actions jsonb;
BEGIN
 IF session_user<>'zak_ops_provision' THEN RAISE EXCEPTION 'Dedicated operator connection required' USING ERRCODE='42501';END IF;
 IF page_limit IS NULL OR page_limit NOT BETWEEN 1 AND 50 OR (after_slug IS NOT NULL AND after_slug !~ '^[a-z0-9][a-z0-9-]{1,62}$') THEN RAISE EXCEPTION 'Invalid pagination' USING ERRCODE='22023';END IF;
 SELECT billing_enabled AND actor<>cloud_core.horama_automation() INTO billing FROM cloud_core.platform_operators WHERE id=actor;
 PERFORM set_config('zakatech.view','horama-management',true);
 SELECT coalesce(jsonb_object_agg(p.id,jsonb_build_object('canManage',p.can_manage,'revision',p.rev,'complimentaryUntil',p.complimentary_end)),'{}') INTO controls FROM (
  SELECT h.id,(billing AND b.operator_id=actor AND h.status IN ('ACTIVE','SUSPENDED')) can_manage,
   (SELECT request_id FROM cloud_core.horama_facility_actions a WHERE a.hospital_id=h.id ORDER BY recorded_at DESC,request_id DESC LIMIT 1) rev,
   (SELECT max(complimentary_until) FROM cloud_core.horama_facility_actions a WHERE a.hospital_id=h.id AND a.operation='EXTEND') complimentary_end
  FROM cloud_core.hospitals h JOIN cloud_core.hospital_onboarding b ON b.hospital_id=h.id
  WHERE after_slug IS NULL OR h.slug>after_slug ORDER BY h.slug LIMIT page_limit
 ) p;
 WITH due AS MATERIALIZED (SELECT d.*,h.slug,h.name FROM cloud_core.horama_management_due() d JOIN cloud_core.hospitals h ON h.id=d.hospital_id WHERE d.due_at<=now()+interval '168 hours')
 SELECT jsonb_build_object('dueSoon',count(*) FILTER(WHERE due_at>now()),'overdue',count(*) FILTER(WHERE due_at<=now())),
  (SELECT coalesce(jsonb_agg(jsonb_build_object('slug',t.slug,'name',t.name,'dueAt',t.due_at,'kind',t.due_kind,'overdue',t.due_at<=now(),'unpaidKobo',t.unpaid_kobo::text) ORDER BY t.due_at,t.slug),'[]') FROM (SELECT * FROM due ORDER BY due_at,slug LIMIT 50) t)
 INTO summary,watch FROM due;
 IF billing THEN
  SELECT coalesce(jsonb_agg(jsonb_build_object('slug',p.slug,'operation',p.operation,'beforeStatus',p.before_status,'afterStatus',p.after_status,'complimentaryUntil',p.complimentary_until,'reason',p.reason,'operator',p.email,'recordedAt',p.recorded_at) ORDER BY p.recorded_at DESC,p.request_id DESC),'[]')
  INTO actions FROM (SELECT a.*,h.slug,u.email FROM cloud_core.horama_facility_actions a JOIN cloud_core.hospitals h ON h.id=a.hospital_id
   JOIN cloud_core.hospital_onboarding b ON b.hospital_id=h.id JOIN cloud_core.platform_operators u ON u.id=a.operator_id
   WHERE b.operator_id=actor ORDER BY a.recorded_at DESC,a.request_id DESC LIMIT 50) p;
 END IF;
 PERFORM set_config('zakatech.view',coalesce(prior,''),true);
 RETURN jsonb_build_object('controls',controls,'summary',summary,'watch',watch,'actions',coalesce(actions,'[]'::jsonb));
END $$;
REVOKE ALL ON FUNCTION cloud_core.horama_operator_management(uuid,uuid,text,int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.horama_operator_management(uuid,uuid,text,int) TO zak_cloud_provision;

CREATE OR REPLACE FUNCTION cloud_core.horama_access(sandbox boolean) RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE
 h uuid:=cloud_core.context_hospital(); prior text:=current_setting('zakatech.view',true);
 state text; begins timestamptz; ends timestamptz; test_end timestamptz; created timestamptz; setup timestamptz; self boolean:=false; courtesy timestamptz;
BEGIN
 IF h IS NULL THEN RETURN NULL; END IF;
 PERFORM set_config('zakatech.view','horama-access',true);
 SELECT created_at INTO created FROM cloud_core.hospitals WHERE id=h AND status='ACTIVE';
 IF NOT FOUND THEN
   state:='UNAVAILABLE';
 ELSE
   SELECT status,period_start,period_end INTO state,begins,ends FROM cloud_core.subscriptions WHERE hospital_id=h;
   self:=EXISTS(SELECT 1 FROM cloud_core.horama_self_service WHERE hospital_id=h);
   IF state IS NULL AND self THEN
     SELECT paid_at INTO setup FROM cloud_core.horama_charges WHERE hospital_id=h AND kind='SETUP' AND paid_at IS NOT NULL;
     IF setup IS NOT NULL THEN
       SELECT min(period_start) INTO ends FROM cloud_core.subscription_invoices WHERE hospital_id=h;
       state:='SETUP_PAID'; ends:=coalesce(ends,setup);
     END IF;
   END IF;
   IF sandbox AND current_database() IN ('zakatech_cloud_staging','zakatech_cloud_ci')
      AND coalesce(state,'') NOT IN ('CANCELLED','PAST_DUE','SETUP_PAID') THEN
     SELECT max(i.period_end) INTO test_end FROM cloud_core.horama_sandbox_periods p
      JOIN cloud_core.subscription_invoices i ON i.id=p.invoice_id AND i.hospital_id=p.hospital_id
      WHERE p.hospital_id=h AND i.superseded_by IS NULL AND i.period_start<=now() AND i.period_end>now();
     IF test_end IS NOT NULL AND (ends IS NULL OR test_end>ends OR begins>now()) THEN
       state:='SANDBOX'; begins:=now(); ends:=test_end;
     END IF;
   END IF;
   -- A self-signed-up hospital that pays during its trial has a first month starting when the trial ends.
   SELECT max(complimentary_until) INTO courtesy FROM cloud_core.horama_facility_actions WHERE hospital_id=h AND operation='EXTEND';
   state:=CASE WHEN begins>now() AND NOT self THEN 'FUTURE'
     WHEN state IN ('SANDBOX','SETUP_PAID') THEN state
     ELSE cloud_core.commercial_status(state,ends,now()) END;
 END IF;
 PERFORM set_config('zakatech.view',coalesce(prior,''),true);
 RETURN jsonb_build_object('status',state,'end',ends,'created',created,'asOf',now(),'setupFeeDue',self AND setup IS NULL AND state='NOT_STARTED','complimentaryUntil',courtesy);
END $$;

COMMIT;
