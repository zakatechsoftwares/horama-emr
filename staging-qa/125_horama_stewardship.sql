-- 125: Human stewardship of self-service hospitals. Cloud staging and CI databases only.
-- Self-service sign-ups are provisioned by the automation operator, so no person "owns" them in
-- hospital_onboarding, and owner-only operator actions (offboarding acknowledgement, receipts, invoices)
-- were unavailable for them. An overview + billing operator may take responsibility for such a hospital
-- once, with a reason; the change is audited and cannot move a hospital between two human operators.
BEGIN;
DO $$ BEGIN
 IF current_database() NOT IN ('zakatech_cloud_staging','zakatech_cloud_ci') THEN RAISE EXCEPTION 'Staging or CI database only'; END IF;
END $$;
SET LOCAL ROLE zak_cloud_owner;

CREATE TABLE cloud_core.horama_stewardship_claims(
 hospital_id uuid PRIMARY KEY REFERENCES cloud_core.hospitals(id),
 operator_id uuid NOT NULL REFERENCES cloud_core.platform_operators(id),
 session_id uuid NOT NULL REFERENCES cloud_core.platform_operator_sessions(id),
 reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 3 AND 150),
 claimed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(operator_id<>'7a7a0000-0000-4000-8000-000000000001'::uuid)
);
ALTER TABLE cloud_core.horama_stewardship_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.horama_stewardship_claims FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_core.horama_stewardship_claims FROM PUBLIC,zak_horama_api,zak_cloud_provision,zak_cloud_runtime,zak_cloud_auth;
CREATE POLICY claim_flow ON cloud_core.horama_stewardship_claims TO zak_cloud_owner
 USING(current_setting('zakatech.view',true)='horama-claim') WITH CHECK(current_setting('zakatech.view',true)='horama-claim');
-- Only an automation-owned row may change, and only to a human operator.
CREATE POLICY claim_from_automation ON cloud_core.hospital_onboarding FOR UPDATE TO zak_cloud_owner
 USING(current_setting('zakatech.view',true)='horama-claim' AND operator_id=cloud_core.horama_automation())
 WITH CHECK(current_setting('zakatech.view',true)='horama-claim' AND operator_id<>cloud_core.horama_automation());
CREATE POLICY claim_read ON cloud_core.hospital_onboarding FOR SELECT TO zak_cloud_owner USING(current_setting('zakatech.view',true)='horama-claim');
CREATE POLICY claim_read ON cloud_core.hospitals FOR SELECT TO zak_cloud_owner USING(current_setting('zakatech.view',true)='horama-claim');

CREATE FUNCTION cloud_core.horama_claim_hospital(o uuid,x uuid,s text,why text) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE actor uuid; prior text:=current_setting('zakatech.view',true); h uuid; owner uuid;
BEGIN
 actor:=cloud_core.require_overview_operator(o,x);
 PERFORM cloud_core.require_billing_operator(o,x);
 IF length(trim(coalesce(why,''))) NOT BETWEEN 3 AND 150 THEN RAISE EXCEPTION 'Reason required' USING ERRCODE='22023';END IF;
 PERFORM set_config('zakatech.view','horama-claim',true);
 SELECT h2.id INTO h FROM cloud_core.hospitals h2 JOIN cloud_core.hospital_onboarding b ON b.hospital_id=h2.id WHERE h2.slug=s;
 IF h IS NULL THEN RAISE EXCEPTION 'Hospital not found' USING ERRCODE='P0002';END IF;
 UPDATE cloud_core.hospital_onboarding SET operator_id=actor WHERE hospital_id=h AND operator_id=cloud_core.horama_automation() RETURNING operator_id INTO owner;
 IF owner IS NULL THEN RAISE EXCEPTION 'Hospital already has a responsible operator' USING ERRCODE='23505';END IF;
 INSERT INTO cloud_core.horama_stewardship_claims(hospital_id,operator_id,session_id,reason) VALUES(h,actor,x,trim(why));
 PERFORM set_config('zakatech.view',coalesce(prior,''),true);
 RETURN jsonb_build_object('slug',s,'hospitalId',h,'operatorId',actor);
END $$;
REVOKE ALL ON FUNCTION cloud_core.horama_claim_hospital(uuid,uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.horama_claim_hospital(uuid,uuid,text,text) TO zak_cloud_provision;
COMMIT;
