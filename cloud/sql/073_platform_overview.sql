-- Platform overview privilege distinct from provisioning ownership. Administrative data only.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
ALTER TABLE cloud_core.platform_operators ADD COLUMN overview_enabled boolean NOT NULL DEFAULT false;
CREATE FUNCTION cloud_core.require_overview_operator(p_operator uuid,p_session uuid) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,cloud_core AS $$
DECLARE actor uuid:=cloud_core.require_provision_operator(p_operator,p_session);
BEGIN
 IF NOT EXISTS(SELECT 1 FROM cloud_core.platform_operators WHERE id=actor AND overview_enabled AND active) THEN RAISE EXCEPTION 'Platform overview privilege required' USING ERRCODE='42501';END IF;
 RETURN actor;
END $$;
REVOKE ALL ON FUNCTION cloud_core.require_overview_operator(uuid,uuid) FROM PUBLIC;
CREATE FUNCTION cloud_core.platform_hospital_overview(p_operator uuid,p_session uuid,p_after text,p_limit int) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE actor uuid:=cloud_core.require_overview_operator(p_operator,p_session); data jsonb; total int; next_slug text; more boolean;
BEGIN
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 OR (p_after IS NOT NULL AND p_after !~ '^[a-z0-9][a-z0-9-]{1,62}$') THEN RAISE EXCEPTION 'Invalid pagination' USING ERRCODE='22023';END IF;
 SELECT count(*) INTO total FROM cloud_core.hospital_onboarding;
 WITH page AS (
 SELECT h.id,h.slug,h.name,h.status,o.requested_plan_code,s.plan_code,cloud_core.commercial_status(s.status,s.period_end,now()) AS commercial_status,s.period_end
 FROM cloud_core.hospital_onboarding o JOIN cloud_core.hospitals h ON h.id=o.hospital_id LEFT JOIN cloud_core.subscriptions s ON s.hospital_id=h.id WHERE p_after IS NULL OR h.slug>p_after ORDER BY h.slug LIMIT p_limit
 ) SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'slug',slug,'name',name,'hospitalStatus',status,'requestedPlan',requested_plan_code,'subscribedPlan',plan_code,'commercialStatus',commercial_status,'periodEnd',period_end) ORDER BY slug),'[]'::jsonb),max(slug) INTO data,next_slug FROM page;
 SELECT EXISTS(SELECT 1 FROM cloud_core.hospital_onboarding o JOIN cloud_core.hospitals h ON h.id=o.hospital_id WHERE h.slug>next_slug) INTO more;
 RETURN jsonb_build_object('hospitals',data,'total',total,'nextCursor',CASE WHEN more THEN next_slug END,'includesClinicalData',false);
END $$;
REVOKE ALL ON FUNCTION cloud_core.platform_hospital_overview(uuid,uuid,text,int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.platform_hospital_overview(uuid,uuid,text,int) TO zak_cloud_provision;
COMMIT;
