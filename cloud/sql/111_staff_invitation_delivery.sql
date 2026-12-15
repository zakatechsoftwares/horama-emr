BEGIN;
SET LOCAL ROLE zak_cloud_owner;

CREATE POLICY invitation_delivery_staff ON cloud_emr.users FOR SELECT TO zak_cloud_owner USING(
 hospital_id=cloud_core.context_hospital() AND current_setting('zakatech.view',true)='invitation_delivery');

CREATE FUNCTION cloud_core.admin_invite_delivery(p_first text,p_last text,p_email text,p_role text,p_staff text,p_hash text,p_issuer text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE h uuid:=cloud_core.context_hospital(); enrollment jsonb; result jsonb;
BEGIN
 enrollment:=cloud_core.admin_invite(p_first,p_last,p_email,p_role,p_staff,p_hash,p_issuer);
 PERFORM set_config('zakatech.view','invitation_delivery',true);
 SELECT enrollment||jsonb_build_object('recipient',u.email,'login',lower(u."staffId"),'slug',t.slug,'hospitalName',t.name)
 INTO result FROM cloud_emr.users u JOIN cloud_core.hospitals t ON t.id=u.hospital_id
 WHERE u.hospital_id=h AND u.id=enrollment->>'staffId';
 IF result IS NULL THEN RAISE EXCEPTION 'Invitation account unavailable' USING ERRCODE='P0002'; END IF;
 PERFORM set_config('zakatech.view','',true);
 RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION cloud_core.admin_invite_delivery(text,text,text,text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.admin_invite_delivery(text,text,text,text,text,text,text) TO zak_cloud_runtime;

CREATE POLICY invitation_credential_insert ON cloud_core.staff_login_credentials
 FOR INSERT TO zak_cloud_owner WITH CHECK(cloud_core.auth_connection() AND
 current_setting('zakatech.view',true)='activate_staff' AND hospital_id=cloud_core.context_hospital());

CREATE FUNCTION cloud_core.staff_activation_invitation(p_token text,p_slug text,p_issuer text)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
 SELECT v.id FROM cloud_core.auth_invitations v JOIN cloud_core.hospitals h ON h.id=v.hospital_id
 WHERE cloud_core.auth_connection() AND v.issuer=p_issuer AND v.token_hash=p_token AND h.slug=p_slug
 AND h.status='ACTIVE' AND v.invited_by IS NOT NULL AND v.revoked_at IS NULL AND v.consumed_at IS NULL AND v.expires_at>now()
$$;
REVOKE ALL ON FUNCTION cloud_core.staff_activation_invitation(text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.staff_activation_invitation(text,text,text) TO zak_cloud_auth;

CREATE FUNCTION cloud_core.activate_staff(p_token text,p_slug text,p_issuer text,p_password text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE v cloud_core.auth_invitations%ROWTYPE; code text; subject text;
BEGIN
 IF NOT cloud_core.auth_connection() OR coalesce(p_password,'') !~ '^scrypt:[0-9a-f]{64}:[0-9a-f]{64}$' THEN
  RAISE EXCEPTION 'Invalid activation' USING ERRCODE='28000';
 END IF;
 SELECT * INTO v FROM cloud_core.auth_invitations WHERE id=cloud_core.staff_activation_invitation(p_token,p_slug,p_issuer);
 IF v.id IS NULL THEN RAISE EXCEPTION 'Invitation unavailable' USING ERRCODE='28000'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('cloud:identity-binding:'||v.identity_id::text,0));
 IF cloud_core.staff_activation_invitation(p_token,p_slug,p_issuer) IS DISTINCT FROM v.id THEN
  RAISE EXCEPTION 'Invitation unavailable' USING ERRCODE='28000';
 END IF;
 PERFORM set_config('zakatech.hospital_id',v.hospital_id::text,true);
 SELECT lower(u."staffId") INTO code FROM cloud_core.staff_links l
 JOIN cloud_emr.users u ON u.hospital_id=l.hospital_id AND u.id=l.staff_id
 JOIN cloud_core.memberships m ON m.hospital_id=l.hospital_id AND m.identity_id=l.identity_id
 JOIN cloud_core.identities i ON i.id=l.identity_id
 WHERE l.hospital_id=v.hospital_id AND l.identity_id=v.identity_id AND i.active AND m.active AND u."isActive"
 AND ((m.role='CLINICIAN' AND u.role='DOCTOR') OR (m.role='NURSE' AND u.role='NURSE') OR
 (m.role='STAFF' AND u.role IN ('RECEPTIONIST','CASHIER','PHARMACIST','LAB_SCIENTIST','LAB_TECHNICIAN','PHYSIOTHERAPIST','ACCOUNTANT','RADIOLOGIST')))
 AND NOT coalesce((SELECT paused FROM cloud_core.staff_access_changes a WHERE a.hospital_id=v.hospital_id AND a.identity_id=v.identity_id ORDER BY seq DESC LIMIT 1),false);
 IF code IS NULL OR EXISTS(SELECT 1 FROM cloud_core.auth_bindings WHERE identity_id=v.identity_id)
 OR (SELECT count(*) FROM cloud_core.memberships WHERE identity_id=v.identity_id AND active)<>1 THEN
  RAISE EXCEPTION 'Invitation unavailable' USING ERRCODE='28000';
 END IF;
 subject:='staff:'||v.identity_id::text;
 INSERT INTO cloud_core.auth_bindings(issuer,subject,identity_id) VALUES(p_issuer,subject,v.identity_id);
 PERFORM set_config('zakatech.view','activate_staff',true);
 INSERT INTO cloud_core.staff_login_credentials(hospital_id,login_name,identity_id,issuer,subject,password_hash)
 VALUES(v.hospital_id,code,v.identity_id,p_issuer,subject,p_password);
 UPDATE cloud_core.auth_invitations SET consumed_at=clock_timestamp()
 WHERE id=v.id AND revoked_at IS NULL AND consumed_at IS NULL AND expires_at>clock_timestamp();
 IF NOT FOUND THEN RAISE EXCEPTION 'Invitation unavailable' USING ERRCODE='28000'; END IF;
 PERFORM set_config('zakatech.view','',true);
 RETURN jsonb_build_object('staffId',code);
END;
$$;
REVOKE ALL ON FUNCTION cloud_core.activate_staff(text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.activate_staff(text,text,text,text) TO zak_cloud_auth;
COMMIT;
