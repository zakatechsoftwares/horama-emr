BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE TABLE cloud_core.facility_applications(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),slug text NOT NULL,name text NOT NULL,email text NOT NULL,plan text NOT NULL,submitted timestamptz NOT NULL DEFAULT now(),decision text NOT NULL DEFAULT 'PENDING' CHECK(decision IN ('PENDING','APPROVED','DECLINED')),reviewed timestamptz,reviewer uuid REFERENCES cloud_core.platform_operators(id),review_session uuid REFERENCES cloud_core.platform_operator_sessions(id),hospital_id uuid REFERENCES cloud_core.hospitals(id),reason text);
CREATE UNIQUE INDEX pending_facility_slug ON cloud_core.facility_applications(slug) WHERE decision='PENDING';
ALTER TABLE cloud_core.facility_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.facility_applications FORCE ROW LEVEL SECURITY;
CREATE POLICY app_ops ON cloud_core.facility_applications TO zak_cloud_owner USING(session_user='zak_ops_provision') WITH CHECK(session_user='zak_ops_provision');
CREATE POLICY app_identity ON cloud_core.identities FOR INSERT TO zak_cloud_owner WITH CHECK(session_user='zak_ops_provision' AND active);
CREATE FUNCTION cloud_core.apply_facility(n text,s text,m text,p text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
BEGIN
 IF session_user<>'zak_ops_provision' OR length(trim(coalesce(n,''))) NOT BETWEEN 3 AND 120 OR coalesce(s,'') !~ '^[a-z][a-z0-9-]{2,39}$' OR s IN ('admin','app','api','www','platform','cloud','login','support','billing','auth') OR length(m)>200 OR coalesce(m,'') !~ '^[a-z0-9._+-]+@[a-z0-9.-]+[.][a-z]{2,}$' OR coalesce(p,'') NOT IN ('DEMO_MONTHLY_V1','DEMO_PLUS_V1') THEN RAISE EXCEPTION 'Invalid application' USING ERRCODE='22023';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('zak-app-queue',0));
 IF (SELECT count(*) FROM cloud_core.facility_applications WHERE submitted>now()-interval '1 hour')>=30 THEN RAISE EXCEPTION 'Review queue full' USING ERRCODE='23505';END IF;
 INSERT INTO cloud_core.facility_applications(name,slug,email,plan) VALUES(trim(n),s,m,p) ON CONFLICT DO NOTHING;
 RETURN true;
END $$;
CREATE FUNCTION cloud_core.ops_queue(o uuid,x uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
BEGIN
 PERFORM cloud_core.require_overview_operator(o,x);
 RETURN jsonb_build_object('requests',(SELECT coalesce(jsonb_agg(q),'[]') FROM (SELECT id,name,slug,email,plan,submitted FROM cloud_core.facility_applications WHERE decision='PENDING' ORDER BY submitted LIMIT 50)q),
 'audit',(SELECT coalesce(jsonb_agg(q),'[]') FROM (SELECT slug,decision,reviewed,reason FROM cloud_core.facility_applications WHERE decision<>'PENDING' ORDER BY reviewed DESC LIMIT 20)q),
 'invoices',(SELECT coalesce(jsonb_agg(q),'[]') FROM (SELECT i.id,h.slug,i.hospital_id,i.amount_kobo::text FROM cloud_core.subscription_invoices i JOIN cloud_core.hospitals h ON h.id=i.hospital_id WHERE i.operator_id=o AND NOT EXISTS(SELECT 1 FROM cloud_core.subscription_receipts r WHERE r.invoice_id=i.id) ORDER BY i.period_start DESC LIMIT 50)q));
END $$;
CREATE FUNCTION cloud_core.review_facility(o uuid,x uuid,r uuid,approve boolean,note text,digest text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE a cloud_core.facility_applications%ROWTYPE;i uuid:=gen_random_uuid();h uuid;inv jsonb;
BEGIN
 PERFORM cloud_core.require_overview_operator(o,x);
 PERFORM cloud_core.require_billing_operator(o,x);
 IF approve IS NULL OR length(trim(coalesce(note,''))) NOT BETWEEN 3 AND 150 THEN RAISE EXCEPTION 'Review required' USING ERRCODE='22023';END IF;
 SELECT * INTO a FROM cloud_core.facility_applications WHERE id=r AND decision='PENDING' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Decision conflict' USING ERRCODE='23505';END IF;
 IF approve THEN
  h:=(cloud_core.request_hospital_provisioning(o,x,r,a.slug,a.name,a.email,a.plan,note)->>'hospitalId')::uuid;
  INSERT INTO cloud_core.identities(id,email) VALUES(i,a.email);
  PERFORM cloud_core.link_onboarded_staff(o,x,h,i,jsonb_build_object('firstName','Staging','lastName','Administrator','email',a.email,'role','ADMIN','reference',note),gen_random_uuid());
  PERFORM cloud_core.configure_onboarded_profile(o,x,h,0,jsonb_build_object('displayName',a.name,'address','Staging only','email',a.email,'phone','Unverified','tagline','Synthetic pilot','primaryColor','#14766b','timezone','Africa/Lagos'));
  PERFORM cloud_core.configure_initial_hospital(o,x,h,1,'Free staging registration',note,gen_random_uuid());
  PERFORM cloud_core.activate_onboarded_hospital(o,x,h,note);
  PERFORM cloud_core.issue_staff_invitation(o,x,h,i,'https://zakatech-hms.up.railway.app',digest,note);
  inv:=cloud_core.issue_subscription_invoice(o,x,h,(now() AT TIME ZONE 'Africa/Lagos')::date,gen_random_uuid());
 END IF;
 UPDATE cloud_core.facility_applications SET decision=CASE WHEN approve THEN 'APPROVED' ELSE 'DECLINED' END,reviewed=now(),reviewer=o,review_session=x,hospital_id=h,reason=note WHERE id=r;
 RETURN jsonb_build_object('hospitalId',h,'approved',approve,'invoice',inv->>'id');
END $$;
REVOKE ALL ON FUNCTION cloud_core.apply_facility(text,text,text,text),cloud_core.ops_queue(uuid,uuid),cloud_core.review_facility(uuid,uuid,uuid,boolean,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.apply_facility(text,text,text,text),cloud_core.ops_queue(uuid,uuid),cloud_core.review_facility(uuid,uuid,uuid,boolean,text,text) TO zak_ops_provision;
RESET ROLE;
COMMIT;
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
ALTER TABLE cloud_core.subscription_invoices ADD COLUMN scheduled boolean NOT NULL DEFAULT false,ALTER COLUMN session_id DROP NOT NULL,ADD CONSTRAINT invoice_origin CHECK(scheduled=(session_id IS NULL));
CREATE FUNCTION cloud_core.schedule_renewals() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE subject uuid; done int:=0;n int;
BEGIN
 IF session_user<>'zak_ops_provision' THEN RAISE EXCEPTION 'Restricted job' USING ERRCODE='42501';END IF;
 FOR subject IN SELECT s.hospital_id FROM cloud_core.subscriptions s WHERE s.status='ACTIVE' AND s.period_end<=now() AND s.period_end+interval '168 hours'>now() AND NOT EXISTS(SELECT FROM cloud_core.subscription_invoices i WHERE i.hospital_id=s.hospital_id AND i.period_start=s.period_end) ORDER BY s.period_end LIMIT 50 LOOP
  IF NOT pg_try_advisory_xact_lock(hashtextextended('cloud:subscription:'||subject::text,0)) THEN CONTINUE; END IF;
  INSERT INTO cloud_core.subscription_invoices(id,hospital_id,plan_code,period_start,period_end,amount_kobo,request_id,operator_id,scheduled)
  SELECT gen_random_uuid(),s.hospital_id,v.code,s.period_end,((s.period_end AT TIME ZONE 'Africa/Lagos')+interval '1 month') AT TIME ZONE 'Africa/Lagos',v.monthly_kobo,gen_random_uuid(),o.operator_id,true
  FROM cloud_core.subscriptions s JOIN cloud_core.hospitals h ON h.id=s.hospital_id JOIN cloud_core.hospital_onboarding o ON o.hospital_id=h.id
  JOIN cloud_core.platform_plan_versions v ON v.code=coalesce((SELECT code FROM cloud_core.plan_choices WHERE hospital_id=subject ORDER BY seq DESC LIMIT 1),s.plan_code)
  JOIN cloud_core.plans p ON p.code=v.code AND p.active AND p.monthly_minor_units=v.monthly_kobo
  WHERE s.hospital_id=subject AND h.status='ACTIVE' AND s.status='ACTIVE' AND s.period_end<=now() AND s.period_end+interval '168 hours'>clock_timestamp()
  AND NOT EXISTS(SELECT FROM cloud_core.subscription_invoices i WHERE i.hospital_id=subject AND NOT EXISTS(SELECT FROM cloud_core.subscription_receipts r WHERE r.invoice_id=i.id))
  ON CONFLICT(hospital_id,period_start) DO NOTHING;
  GET DIAGNOSTICS n=ROW_COUNT;done:=done+n;
 END LOOP;
 RETURN done;
END $$;
REVOKE ALL ON FUNCTION cloud_core.schedule_renewals() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.schedule_renewals() TO zak_ops_provision;
RESET ROLE;
COMMIT;
