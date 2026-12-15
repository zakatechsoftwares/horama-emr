\set ON_ERROR_STOP on
INSERT INTO cloud_emr.services(hospital_id,id,name,category,price,"isActive","updatedAt") VALUES
 ('10000000-0000-4000-8000-000000000001','physio-service-a','Synthetic rehabilitation session','OTHER',500,true,now()),
 ('10000000-0000-4000-8000-000000000001','implant-service-a','Synthetic separately chargeable implant','OTHER',1000,true,now());
-- Disposable test-only access to prior synthetic implant fixture, removed by audit.
SET ROLE zak_cloud_owner;
CREATE FUNCTION cloud_emr.ci_specialist_implant() RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
 SELECT jsonb_build_object('item',u."implantItemId",'use',u.id) FROM cloud_emr.implant_usage_records u WHERE u.hospital_id=cloud_core.context_hospital() AND u."serialNumber"='SYN-SERIAL-1' AND u.cloud_receipt_id IS NOT NULL AND cloud_core.hmo_admin() IS NOT NULL
$$;
REVOKE ALL ON FUNCTION cloud_emr.ci_specialist_implant() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.ci_specialist_implant() TO zak_cloud_runtime;
RESET ROLE;
