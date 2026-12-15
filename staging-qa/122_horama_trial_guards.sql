-- 122: Trial guards for self-service sign-up. Cloud staging and CI databases only.
--  * A hospital's records belong to its owner: the email it signed up with. A sign-up with another email
--    creates a separate, empty hospital; old records stay with the original hospital and its owner.
--  * A sign-up that looks like an existing hospital (same name once common words are removed, same
--    organisation email domain, or the same mailbox name on another provider) is not created. The page
--    points to the existing hospital's sign-in and a masked hint of its owner email. If the applicant says it
--    is a different hospital, the sign-up waits in the operator console's review list instead.
--  * An operator can move a hospital to a new owner email (after verifying the owner out of band); audited.
BEGIN;
DO $$ BEGIN
 IF current_database() NOT IN ('zakatech_cloud_staging','zakatech_cloud_ci') THEN RAISE EXCEPTION 'Staging or CI database only'; END IF;
END $$;
SET LOCAL ROLE zak_cloud_owner;

ALTER TABLE cloud_core.facility_applications
 ADD COLUMN self_service boolean NOT NULL DEFAULT false,
 ADD COLUMN admin_first text CHECK(admin_first IS NULL OR length(admin_first) BETWEEN 1 AND 80),
 ADD COLUMN admin_last text CHECK(admin_last IS NULL OR length(admin_last) BETWEEN 1 AND 80),
 ADD COLUMN flag text CHECK(flag IS NULL OR length(flag)<=200);
ALTER TABLE cloud_core.horama_self_service ADD COLUMN owner_identity uuid REFERENCES cloud_core.identities(id);

CREATE TABLE cloud_core.horama_owner_changes(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 hospital_id uuid NOT NULL REFERENCES cloud_core.hospitals(id),
 identity_id uuid NOT NULL REFERENCES cloud_core.identities(id),
 old_email text NOT NULL, new_email text NOT NULL,
 reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 3 AND 150),
 operator_id uuid NOT NULL REFERENCES cloud_core.platform_operators(id),
 session_id uuid NOT NULL REFERENCES cloud_core.platform_operator_sessions(id),
 changed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE cloud_core.horama_owner_changes ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.horama_owner_changes FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_core.horama_owner_changes FROM PUBLIC,zak_horama_api,zak_cloud_provision,zak_cloud_runtime,zak_cloud_auth;
CREATE POLICY owner_flow ON cloud_core.horama_owner_changes TO zak_cloud_owner
 USING(current_setting('zakatech.view',true)='horama-owner') WITH CHECK(current_setting('zakatech.view',true)='horama-owner');

-- Reads for the lookalike check (inside the sign-up function) and the owner change.
CREATE POLICY pay_flow_read ON cloud_core.memberships FOR SELECT TO zak_cloud_owner USING(current_setting('zakatech.view',true) IN ('horama-pay','horama-owner'));
CREATE POLICY pay_flow_read ON cloud_core.identities FOR SELECT TO zak_cloud_owner USING(current_setting('zakatech.view',true) IN ('horama-pay','horama-owner'));
CREATE POLICY owner_read ON cloud_core.hospitals FOR SELECT TO zak_cloud_owner USING(current_setting('zakatech.view',true)='horama-owner');
CREATE POLICY owner_read ON cloud_core.staff_links FOR SELECT TO zak_cloud_owner USING(current_setting('zakatech.view',true)='horama-owner');
CREATE POLICY owner_read ON cloud_core.horama_self_service FOR SELECT TO zak_cloud_owner USING(current_setting('zakatech.view',true)='horama-owner');
CREATE POLICY owner_update ON cloud_core.identities FOR UPDATE TO zak_cloud_owner
 USING(current_setting('zakatech.view',true)='horama-owner') WITH CHECK(current_setting('zakatech.view',true)='horama-owner');
CREATE POLICY owner_read ON cloud_emr.users FOR SELECT TO zak_cloud_owner USING(current_setting('zakatech.view',true)='horama-owner');
CREATE POLICY owner_update ON cloud_emr.users FOR UPDATE TO zak_cloud_owner
 USING(current_setting('zakatech.view',true)='horama-owner') WITH CHECK(current_setting('zakatech.view',true)='horama-owner');

-- Hospital name with punctuation, case, word order and common words ignored.
CREATE FUNCTION cloud_core.horama_name_key(x text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT nullif(string_agg(DISTINCT w,' ' ORDER BY w),'') FROM unnest(regexp_split_to_array(lower(coalesce(x,'')),'[^a-z0-9]+')) w
 WHERE w<>'' AND w NOT IN ('the','and','of','hospital','hospitals','clinic','clinics','specialist','specialists','medical','medicals',
  'centre','center','centres','centers','health','healthcare','ltd','limited','nig','nigeria','plc','co','company','services')
$$;
CREATE FUNCTION cloud_core.horama_free_mail(d text) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT d IN ('gmail.com','googlemail.com','yahoo.com','yahoo.co.uk','ymail.com','rocketmail.com','outlook.com','hotmail.com','live.com',
  'msn.com','icloud.com','me.com','aol.com','proton.me','protonmail.com','zoho.com','mail.com','gmx.com','yandex.com','example.invalid','resend.dev')
$$;
-- The email that owns a hospital: its self-service owner, else its first administrator.
CREATE FUNCTION cloud_core.horama_owner(h uuid) RETURNS uuid LANGUAGE sql STABLE SET search_path=pg_catalog,cloud_core AS $$
 SELECT coalesce((SELECT owner_identity FROM cloud_core.horama_self_service WHERE hospital_id=h),
  (SELECT identity_id FROM cloud_core.memberships WHERE hospital_id=h AND role='HOSPITAL_ADMIN' ORDER BY created_at LIMIT 1))
$$;
REVOKE ALL ON FUNCTION cloud_core.horama_name_key(text),cloud_core.horama_free_mail(text),cloud_core.horama_owner(uuid) FROM PUBLIC;

-- An existing hospital the new sign-up looks like, or NULL. Runs inside the sign-up (view horama-pay).
CREATE FUNCTION cloud_core.horama_lookalike(n text,m text) RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path=pg_catalog,cloud_core AS $$
DECLARE k text:=cloud_core.horama_name_key(n); lp text:=split_part(m,'@',1); dom text:=split_part(m,'@',2); r record; owner text;
BEGIN
 SELECT h.id,h.slug,h.name,'name' AS why INTO r FROM cloud_core.hospitals h
  WHERE h.status<>'ARCHIVED' AND k IS NOT NULL AND cloud_core.horama_name_key(h.name)=k ORDER BY h.created_at LIMIT 1;
 IF NOT FOUND THEN
  SELECT h.id,h.slug,h.name,'email' AS why INTO r FROM cloud_core.hospitals h JOIN cloud_core.identities i ON i.id=cloud_core.horama_owner(h.id)
   WHERE h.status<>'ARCHIVED' AND (
    (NOT cloud_core.horama_free_mail(dom) AND split_part(i.email,'@',2)=dom)
    OR (length(lp)>=5 AND split_part(i.email,'@',1)=lp))
   ORDER BY h.created_at LIMIT 1;
 END IF;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT email INTO owner FROM cloud_core.identities WHERE id=cloud_core.horama_owner(r.id);
 RETURN jsonb_build_object('hospitalId',r.id,'slug',r.slug,'name',r.name,'why',r.why,
  'ownerHint',CASE WHEN owner IS NULL THEN NULL ELSE left(split_part(owner,'@',1),2)||'***@'||split_part(owner,'@',2) END);
END $$;
REVOKE ALL ON FUNCTION cloud_core.horama_lookalike(text,text) FROM PUBLIC;

-- Creates, configures and activates the hospital for a self-service application (automation operator).
CREATE FUNCTION cloud_core.horama_self_onboard(app uuid) RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog,cloud_core AS $$
DECLARE a cloud_core.facility_applications%ROWTYPE; i uuid:=gen_random_uuid(); sid uuid; h uuid; auto uuid:=cloud_core.horama_automation(); prior text:=current_setting('zakatech.view',true);
BEGIN
 PERFORM set_config('zakatech.view','horama-pay',true);
 SELECT * INTO a FROM cloud_core.facility_applications WHERE id=app AND self_service;
 IF NOT FOUND THEN RAISE EXCEPTION 'Self-service application required' USING ERRCODE='P0002';END IF;
 IF EXISTS(SELECT 1 FROM cloud_core.hospitals WHERE slug=a.slug) THEN RAISE EXCEPTION 'Hospital code taken' USING ERRCODE='23505';END IF;
 sid:=cloud_core.horama_automation_session();
 h:=(cloud_core.request_hospital_provisioning(auto,sid,a.id,a.slug,a.name,a.email,a.plan,'Automatic sign-up')->>'hospitalId')::uuid;
 INSERT INTO cloud_core.identities(id,email) VALUES(i,a.email);
 PERFORM cloud_core.link_onboarded_staff(auto,sid,h,i,jsonb_build_object('firstName',a.admin_first,'lastName',a.admin_last,'email',a.email,'role','ADMIN','reference','Automatic sign-up'),gen_random_uuid());
 PERFORM cloud_core.configure_onboarded_profile(auto,sid,h,0,jsonb_build_object('displayName',a.name,'address','Not yet provided','email',a.email,'phone','Not yet provided','tagline','Zakatech EMR Cloud','primaryColor','#14766b','timezone','Africa/Lagos'));
 PERFORM cloud_core.configure_initial_hospital(auto,sid,h,1,'Self-service sign-up','Automatic sign-up',gen_random_uuid());
 PERFORM cloud_core.activate_onboarded_hospital(auto,sid,h,'Automatic sign-up');
 UPDATE cloud_core.facility_applications SET hospital_id=h WHERE id=a.id;
 INSERT INTO cloud_core.horama_self_service(hospital_id,application_id,owner_identity) VALUES(h,a.id,i);
 UPDATE cloud_core.platform_operator_sessions SET revoked_at=clock_timestamp() WHERE id=sid;
 PERFORM set_config('zakatech.view',coalesce(prior,''),true);
 RETURN jsonb_build_object('hospitalId',h,'slug',a.slug,'email',a.email);
END $$;
REVOKE ALL ON FUNCTION cloud_core.horama_self_onboard(uuid) FROM PUBLIC;

-- Public sign-up. different=true: the applicant says it is not the hospital it looks like → operator review.
CREATE FUNCTION cloud_core.horama_signup(n text,s text,m text,p text,f text,l text,different boolean) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE prior text:=current_setting('zakatech.view',true); a uuid:=gen_random_uuid(); look jsonb; result jsonb;
BEGIN
 IF session_user<>'zak_ops_provision' OR current_database() NOT IN ('zakatech_cloud_staging','zakatech_cloud_ci') THEN RAISE EXCEPTION 'Restricted' USING ERRCODE='42501';END IF;
 IF length(trim(coalesce(n,''))) NOT BETWEEN 3 AND 120 OR coalesce(s,'') !~ '^[a-z][a-z0-9-]{2,39}$'
  OR s IN ('admin','app','api','www','platform','cloud','login','support','billing','auth','pay','h','setup','enroll','hospital')
  OR length(coalesce(m,''))>200 OR coalesce(m,'') !~ '^[a-z0-9._+-]+@[a-z0-9.-]+[.][a-z]{2,}$'
  OR coalesce(p,'') NOT IN ('DEMO_MONTHLY_V1','DEMO_PLUS_V1')
  OR length(trim(coalesce(f,''))) NOT BETWEEN 1 AND 80 OR length(trim(coalesce(l,''))) NOT BETWEEN 1 AND 80 THEN
  RAISE EXCEPTION 'Invalid sign-up' USING ERRCODE='22023';END IF;
 PERFORM set_config('zakatech.view','horama-pay',true);
 PERFORM pg_advisory_xact_lock(hashtextextended('zak-app-queue',0));
 IF (SELECT count(*) FROM cloud_core.facility_applications WHERE self_service AND submitted>now()-interval '1 hour')>=30 THEN
  RAISE EXCEPTION 'Too many sign-ups; try again later' USING ERRCODE='53400';END IF;
 IF EXISTS(SELECT 1 FROM cloud_core.hospitals WHERE slug=s) OR EXISTS(SELECT 1 FROM cloud_core.identities WHERE email=m) THEN
  RAISE EXCEPTION 'Hospital code or email already in use' USING ERRCODE='23505';END IF;
 look:=cloud_core.horama_lookalike(trim(n),m);
 IF look IS NOT NULL AND NOT coalesce(different,false) THEN
  result:=jsonb_build_object('lookalike',true,'hospital',look->>'name','slug',look->>'slug','ownerHint',look->>'ownerHint');
 ELSIF look IS NOT NULL THEN
  INSERT INTO cloud_core.facility_applications(id,name,slug,email,plan,self_service,admin_first,admin_last,flag)
   VALUES(a,trim(n),s,m,p,true,trim(f),trim(l),'Looks like '||(look->>'slug')||' (same '||(look->>'why')||'); applicant says it is a different hospital');
  result:=jsonb_build_object('review',true);
 ELSE
  INSERT INTO cloud_core.facility_applications(id,name,slug,email,plan,decision,reviewed,reviewer,reason,self_service,admin_first,admin_last)
   VALUES(a,trim(n),s,m,p,'APPROVED',now(),cloud_core.horama_automation(),'Automatic sign-up',true,trim(f),trim(l));
  result:=cloud_core.horama_self_onboard(a);
 END IF;
 PERFORM set_config('zakatech.view',coalesce(prior,''),true);
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION cloud_core.horama_signup(text,text,text,text,text,text,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.horama_signup(text,text,text,text,text,text,boolean) TO zak_cloud_provision;
REVOKE EXECUTE ON FUNCTION cloud_core.horama_signup(text,text,text,text,text,text) FROM zak_cloud_provision;

-- Operator review: a flagged self-service sign-up, once approved, is onboarded exactly like an automatic one.
CREATE OR REPLACE FUNCTION cloud_core.review_facility(o uuid,x uuid,r uuid,approve boolean,note text,digest text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE a cloud_core.facility_applications%ROWTYPE;i uuid:=gen_random_uuid();h uuid;inv jsonb;made jsonb;
BEGIN
 PERFORM cloud_core.require_overview_operator(o,x);
 PERFORM cloud_core.require_billing_operator(o,x);
 IF approve IS NULL OR length(trim(coalesce(note,''))) NOT BETWEEN 3 AND 150 THEN RAISE EXCEPTION 'Review required' USING ERRCODE='22023';END IF;
 SELECT * INTO a FROM cloud_core.facility_applications WHERE id=r AND decision='PENDING' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Decision conflict' USING ERRCODE='23505';END IF;
 IF approve AND a.self_service THEN
  made:=cloud_core.horama_self_onboard(r);
  h:=(made->>'hospitalId')::uuid;
 ELSIF approve THEN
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
 RETURN jsonb_build_object('hospitalId',h,'approved',approve,'invoice',inv->>'id','selfService',a.self_service,'slug',a.slug,'email',a.email);
END $$;

-- The review list shows why a sign-up was held.
CREATE OR REPLACE FUNCTION cloud_core.ops_queue(o uuid,x uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
BEGIN
 PERFORM cloud_core.require_overview_operator(o,x);
 RETURN jsonb_build_object('requests',(SELECT coalesce(jsonb_agg(q),'[]') FROM (SELECT id,name,slug,email,plan,submitted,flag FROM cloud_core.facility_applications WHERE decision='PENDING' ORDER BY submitted LIMIT 50)q),
 'audit',(SELECT coalesce(jsonb_agg(q),'[]') FROM (SELECT slug,decision,reviewed,reason FROM cloud_core.facility_applications WHERE decision<>'PENDING' ORDER BY reviewed DESC LIMIT 20)q),
 'invoices',(SELECT coalesce(jsonb_agg(q),'[]') FROM (SELECT i.id,h.slug,i.hospital_id,i.amount_kobo::text FROM cloud_core.subscription_invoices i JOIN cloud_core.hospitals h ON h.id=i.hospital_id WHERE i.operator_id IN (o,cloud_core.horama_automation()) AND NOT EXISTS(SELECT 1 FROM cloud_core.subscription_receipts r WHERE r.invoice_id=i.id) ORDER BY i.period_start DESC LIMIT 50)q));
END $$;

-- Move a hospital to a new owner email. The owner keeps their password and staff ID; only the email changes.
CREATE FUNCTION cloud_core.horama_change_owner(o uuid,x uuid,s text,m text,why text) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE actor uuid; prior text:=current_setting('zakatech.view',true); h uuid; owner uuid; old text;
BEGIN
 actor:=cloud_core.require_overview_operator(o,x);
 PERFORM cloud_core.require_billing_operator(o,x);
 IF coalesce(m,'') !~ '^[a-z0-9._+-]+@[a-z0-9.-]+[.][a-z]{2,}$' OR length(m)>200 OR length(trim(coalesce(why,''))) NOT BETWEEN 3 AND 150 THEN
  RAISE EXCEPTION 'Valid new email and reason required' USING ERRCODE='22023';END IF;
 PERFORM set_config('zakatech.view','horama-owner',true);
 SELECT id INTO h FROM cloud_core.hospitals WHERE slug=s;
 IF h IS NULL THEN RAISE EXCEPTION 'Hospital not found' USING ERRCODE='P0002';END IF;
 owner:=cloud_core.horama_owner(h);
 IF owner IS NULL THEN RAISE EXCEPTION 'Hospital has no owner' USING ERRCODE='P0002';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('cloud:identity-binding:'||owner::text,0));
 SELECT email INTO old FROM cloud_core.identities WHERE id=owner;
 IF old=m THEN RAISE EXCEPTION 'Same email' USING ERRCODE='22023';END IF;
 IF EXISTS(SELECT 1 FROM cloud_core.identities WHERE email=m) THEN RAISE EXCEPTION 'Email already in use' USING ERRCODE='23505';END IF;
 UPDATE cloud_core.identities SET email=m WHERE id=owner;
 UPDATE cloud_emr.users u SET email=m,"updatedAt"=now() AT TIME ZONE 'UTC' FROM cloud_core.staff_links k
  WHERE k.identity_id=owner AND u.hospital_id=k.hospital_id AND u.id=k.staff_id;
 INSERT INTO cloud_core.horama_owner_changes(hospital_id,identity_id,old_email,new_email,reason,operator_id,session_id)
  VALUES(h,owner,old,m,trim(why),actor,x);
 PERFORM set_config('zakatech.view',coalesce(prior,''),true);
 RETURN jsonb_build_object('slug',s,'oldEmail',old,'newEmail',m);
END $$;
REVOKE ALL ON FUNCTION cloud_core.horama_change_owner(uuid,uuid,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.horama_change_owner(uuid,uuid,text,text,text) TO zak_cloud_provision;
RESET ROLE;

-- Existing self-service hospitals: their owner is the identity created with their sign-up email.
UPDATE cloud_core.horama_self_service s SET owner_identity=i.id
 FROM cloud_core.facility_applications a JOIN cloud_core.identities i ON i.email=a.email
 WHERE a.id=s.application_id AND s.owner_identity IS NULL;
UPDATE cloud_core.facility_applications a SET self_service=true
 FROM cloud_core.horama_self_service s WHERE s.application_id=a.id;
COMMIT;
