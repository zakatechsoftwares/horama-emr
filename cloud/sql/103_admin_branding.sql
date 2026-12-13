-- Self-service branding for active hospitals, with an immutable record of each revision.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE TABLE cloud_core.hospital_profile_admin_history(
 hospital_id uuid NOT NULL, revision int NOT NULL CHECK(revision>0), identity_id uuid NOT NULL,
 profile jsonb NOT NULL, session_id uuid NOT NULL REFERENCES cloud_core.sessions(id), recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(hospital_id,revision),FOREIGN KEY(hospital_id,identity_id) REFERENCES cloud_core.memberships(hospital_id,identity_id)
);
ALTER TABLE cloud_core.hospital_profile_admin_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.hospital_profile_admin_history FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_core.hospital_profile_admin_history FROM PUBLIC,zak_cloud_runtime;
CREATE POLICY admin_profile_insert_log ON cloud_core.hospital_profile_admin_history FOR INSERT TO zak_cloud_owner
 WITH CHECK(hospital_id=cloud_core.context_hospital() AND identity_id=cloud_core.export_admin_identity() AND session_id=cloud_core.context_session());
CREATE POLICY admin_profile_insert ON cloud_core.hospital_profiles FOR INSERT TO zak_cloud_owner
 WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_core.export_admin_identity() IS NOT NULL);
CREATE POLICY admin_profile_update ON cloud_core.hospital_profiles FOR UPDATE TO zak_cloud_owner
 USING(hospital_id=cloud_core.context_hospital() AND cloud_core.export_admin_identity() IS NOT NULL)
 WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_core.export_admin_identity() IS NOT NULL);
CREATE FUNCTION cloud_core.update_my_hospital_profile(expected integer, details jsonb) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE actor uuid:=cloud_core.export_admin_identity(); h uuid:=cloud_core.context_hospital();
 rev int; logo text; png bytea; k text; maxlen int;
BEGIN
 IF actor IS NULL OR NOT EXISTS(SELECT FROM cloud_core.hospitals WHERE id=h AND status='ACTIVE') THEN
  RAISE EXCEPTION 'Active hospital administrator required' USING ERRCODE='42501';
 END IF;
 IF expected IS NULL OR expected<0 OR NOT cloud_core.rehearsal_keys(details,ARRAY['displayName','address','email','phone','tagline','primaryColor','timezone','logo'])
 OR coalesce(details->>'primaryColor','') !~ '^#[0-9a-fA-F]{6}$' OR details->>'timezone' IS DISTINCT FROM 'Africa/Lagos'
 OR coalesce(details->>'email','') !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' THEN
  RAISE EXCEPTION 'Invalid profile' USING ERRCODE='22023';
 END IF;
 FOR k,maxlen IN SELECT * FROM (VALUES('displayName',200),('address',1000),('email',254),('phone',50),('tagline',200)) AS limits(key,len) LOOP
  IF jsonb_typeof(details->k) IS DISTINCT FROM 'string' OR length(trim(details->>k)) NOT BETWEEN (CASE WHEN k='tagline' THEN 0 ELSE 1 END) AND maxlen THEN
   RAISE EXCEPTION 'Invalid profile field' USING ERRCODE='22023';
  END IF;
  details:=jsonb_set(details,ARRAY[k],to_jsonb(trim(details->>k)));
 END LOOP;
 logo:=details->>'logo';
 IF logo IS NOT NULL THEN
  IF length(logo)>32022 OR logo !~ '^data:image/png;base64,[A-Za-z0-9+/]+={0,2}$' THEN RAISE EXCEPTION 'PNG logo required' USING ERRCODE='22023';END IF;
  png:=decode(substr(logo,23),'base64');
  IF octet_length(png)<33 OR substring(png for 16)<>decode('89504e470d0a1a0a0000000d49484452','hex')
   OR get_byte(png,16)<>0 OR get_byte(png,17)<>0 OR get_byte(png,20)<>0 OR get_byte(png,21)<>0
   OR get_byte(png,18)*256+get_byte(png,19) NOT BETWEEN 1 AND 256
   OR get_byte(png,22)*256+get_byte(png,23) NOT BETWEEN 1 AND 256 THEN
   RAISE EXCEPTION 'Invalid PNG logo' USING ERRCODE='22023';
  END IF;
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('cloud:tenant-admin:'||h::text,0));
 IF NOT EXISTS(SELECT FROM cloud_core.hospitals WHERE id=h AND status='ACTIVE') THEN RAISE EXCEPTION 'Hospital unavailable' USING ERRCODE='42501';END IF;
 SELECT revision INTO rev FROM cloud_core.hospital_profiles WHERE hospital_id=h;
 IF coalesce(rev,0)<>expected THEN RAISE EXCEPTION 'Profile revision conflict' USING ERRCODE='23505';END IF;
 INSERT INTO cloud_core.hospital_profiles(hospital_id,revision,profile) VALUES(h,expected+1,details)
 ON CONFLICT(hospital_id) DO UPDATE SET revision=excluded.revision,profile=excluded.profile,updated_at=clock_timestamp();
 INSERT INTO cloud_core.hospital_profile_admin_history(hospital_id,revision,identity_id,profile,session_id)
 VALUES(h,expected+1,actor,details,cloud_core.context_session());
 RETURN jsonb_build_object('hospitalId',h,'revision',expected+1,'profile',details);
END $$;
-- The owner needs a tenant-scoped SELECT policy to read the current revision.
CREATE POLICY admin_profile_current ON cloud_core.hospital_profiles FOR SELECT TO zak_cloud_owner
 USING(hospital_id=cloud_core.context_hospital() AND cloud_core.export_admin_identity() IS NOT NULL);
REVOKE ALL ON FUNCTION cloud_core.update_my_hospital_profile(integer,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.update_my_hospital_profile(integer,jsonb) TO zak_cloud_runtime;
COMMIT;
