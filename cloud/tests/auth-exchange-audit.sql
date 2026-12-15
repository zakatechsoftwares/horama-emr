\set ON_ERROR_STOP on
DO $$ BEGIN
 IF (SELECT count(*) FROM cloud_core.auth_bindings WHERE identity_id='20000000-0000-4000-8000-000000000177')<>1 OR (SELECT count(*) FROM cloud_core.auth_invitations WHERE identity_id='20000000-0000-4000-8000-000000000177' AND consumed_at IS NOT NULL)<>1 OR (SELECT count(*) FROM cloud_core.auth_invitations WHERE identity_id='20000000-0000-4000-8000-000000000177' AND revoked_at IS NOT NULL)<>1 OR (SELECT count(*) FROM cloud_core.auth_exchange_events)<>3 THEN RAISE EXCEPTION 'Auth ledger mismatch';END IF;
 IF (SELECT count(*) FROM cloud_core.auth_exchange_events e JOIN cloud_core.sessions s ON s.id=e.session_id WHERE e.kind='TENANT' AND s.revoked_at IS NOT NULL)<>1 OR (SELECT count(*) FROM cloud_core.auth_exchange_events e JOIN cloud_core.platform_operator_sessions s ON s.id=e.session_id WHERE e.kind='OPERATOR' AND e.mfa_attested AND s.revoked_at IS NOT NULL)<>1 THEN RAISE EXCEPTION 'Session revocation audit mismatch';END IF;
END $$;
