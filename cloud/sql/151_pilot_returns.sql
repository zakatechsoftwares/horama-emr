BEGIN;
SET LOCAL ROLE zak_cloud_owner;
DO $$ BEGIN IF current_database() NOT IN ('zakatech_cloud_ci','zakatech_cloud_payment_pilot','zakatech_cloud_staging')
 THEN RAISE EXCEPTION 'Isolated pilot only'; END IF; END $$;
CREATE TABLE cloud_core.return_requests(
 hospital_id uuid NOT NULL DEFAULT cloud_core.context_hospital(),
 id uuid NOT NULL DEFAULT gen_random_uuid(), intent_id uuid NOT NULL,
 requester text NOT NULL, kind text NOT NULL CHECK(kind IN ('REFUND','REVERSAL')),
 refund_id text NOT NULL CHECK(refund_id ~ '^[1-9][0-9]{0,29}$'),
 amount_kobo integer NOT NULL CHECK(amount_kobo>0), created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(hospital_id,id), UNIQUE(hospital_id,id,requester,refund_id),
 FOREIGN KEY(hospital_id,intent_id) REFERENCES cloud_core.horama_pilot_orders(hospital_id,intent_id),
 FOREIGN KEY(hospital_id,requester) REFERENCES cloud_emr.users(hospital_id,id)
);
CREATE TABLE cloud_core.return_decisions(
 hospital_id uuid NOT NULL DEFAULT cloud_core.context_hospital(), request_id uuid NOT NULL,
 requester text NOT NULL, approver text NOT NULL CHECK(approver<>requester),
 refund_id text NOT NULL, approved boolean NOT NULL, credit_id text, credit_receipt text,
 decided_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(hospital_id,request_id), UNIQUE(hospital_id,credit_id), UNIQUE(hospital_id,credit_receipt),
 CHECK(approved=(credit_receipt IS NOT NULL) AND (approved OR credit_id IS NULL)),
 FOREIGN KEY(hospital_id,request_id,requester,refund_id) REFERENCES cloud_core.return_requests(hospital_id,id,requester,refund_id),
 FOREIGN KEY(hospital_id,approver) REFERENCES cloud_emr.users(hospital_id,id),
 FOREIGN KEY(hospital_id,credit_id) REFERENCES cloud_emr.payments(hospital_id,id) DEFERRABLE INITIALLY DEFERRED
);
-- Only Paystack is supported. A processed refund ID may back exactly one credit.
CREATE UNIQUE INDEX applied_paystack_return ON cloud_core.return_decisions(refund_id) WHERE approved;
ALTER TABLE cloud_core.return_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.return_requests FORCE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.return_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.return_decisions FORCE ROW LEVEL SECURITY;
CREATE POLICY request_scope ON cloud_core.return_requests TO zak_horama_api
 USING(hospital_id=cloud_core.context_hospital()) WITH CHECK(hospital_id=cloud_core.context_hospital());
CREATE POLICY decision_scope ON cloud_core.return_decisions TO zak_horama_api
 USING(hospital_id=cloud_core.context_hospital()) WITH CHECK(hospital_id=cloud_core.context_hospital());
REVOKE ALL ON cloud_core.return_requests,cloud_core.return_decisions FROM PUBLIC,zak_horama_api;
GRANT SELECT,INSERT ON cloud_core.return_requests,cloud_core.return_decisions TO zak_horama_api;
CREATE OR REPLACE FUNCTION cloud_core.stamp_pilot_payment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' AND (OLD.payment_source IS NOT NULL OR NEW.method='PAYMENT_LINK') THEN
   RAISE EXCEPTION 'Provider evidence is immutable';
 END IF;
 IF NEW.method='PAYMENT_LINK' AND NEW.amount<0 THEN
   SELECT p.merchant_provider,'RETURN-'||d.refund_id,p.link_created_by
    INTO STRICT NEW.merchant_provider,NEW.provider_transaction,NEW.link_created_by
    FROM cloud_core.return_decisions d JOIN cloud_core.return_requests q ON q.hospital_id=d.hospital_id AND q.id=d.request_id
    JOIN cloud_core.horama_pilot_orders o ON o.hospital_id=q.hospital_id AND o.intent_id=q.intent_id
    JOIN cloud_emr.payments p ON p.hospital_id=o.hospital_id AND p.id=o.payment_id
    WHERE d.hospital_id=NEW.hospital_id AND d.approved AND d.credit_id=NEW.id AND d.credit_receipt=NEW."receiptNo"
      AND p."invoiceId"=NEW."invoiceId" AND p.payment_source='PROVIDER_WEBHOOK' AND p.merchant_provider='PAYSTACK'
      AND d.approver=NEW."processedById" AND q.amount_kobo=-NEW.amount*100 AND NEW.reference='RETURN-'||d.refund_id;
   NEW.payment_source:='PROVIDER_RETURN';
 ELSIF NEW.method='PAYMENT_LINK' THEN
   SELECT r.provider,r.transaction_id,o.cashier_id
    INTO STRICT NEW.merchant_provider,NEW.provider_transaction,NEW.link_created_by
    FROM cloud_core.horama_pilot_orders o JOIN cloud_core.horama_merchant_sandbox_receipts r USING(hospital_id,intent_id)
    WHERE o.hospital_id=NEW.hospital_id AND o.invoice_id=NEW."invoiceId"
      AND o.payment_id IS NULL AND NOT o.review_required AND o.resolution IS NULL
      AND upper(r.receipt_no)=NEW.reference AND r.amount_kobo=NEW.amount*100 AND r.verification_source='WEBHOOK';
   NEW.payment_source:='PROVIDER_WEBHOOK';
   NEW."processedById":=NULL;
 ELSIF NEW.payment_source IS NOT NULL OR NEW.merchant_provider IS NOT NULL OR NEW.provider_transaction IS NOT NULL OR NEW.link_created_by IS NOT NULL THEN
   RAISE EXCEPTION 'Provider evidence requires a signed receipt';
 END IF;
 RETURN NEW;
END $$;
CREATE TABLE cloud_core.late_payment_links(
 hospital_id uuid NOT NULL DEFAULT cloud_core.context_hospital(), intent_id uuid NOT NULL,
 actor_id text NOT NULL, payment_id text NOT NULL, linked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(hospital_id,intent_id), UNIQUE(hospital_id,payment_id),
 FOREIGN KEY(hospital_id,intent_id) REFERENCES cloud_core.horama_pilot_orders(hospital_id,intent_id),
 FOREIGN KEY(hospital_id,payment_id) REFERENCES cloud_emr.payments(hospital_id,id),
 FOREIGN KEY(hospital_id,actor_id) REFERENCES cloud_emr.users(hospital_id,id)
);
ALTER TABLE cloud_core.late_payment_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.late_payment_links FORCE ROW LEVEL SECURITY;
CREATE POLICY late_scope ON cloud_core.late_payment_links TO zak_horama_api
 USING(hospital_id=cloud_core.context_hospital()) WITH CHECK(hospital_id=cloud_core.context_hospital());
REVOKE ALL ON cloud_core.late_payment_links FROM PUBLIC,zak_horama_api;
GRANT SELECT,INSERT ON cloud_core.late_payment_links TO zak_horama_api;
CREATE TABLE cloud_core.provider_statements(
 hospital_id uuid NOT NULL DEFAULT cloud_core.context_hospital(), intent_id uuid NOT NULL,
 actor_id text NOT NULL, settlement_id text NOT NULL, checked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 fee_kobo integer NOT NULL CHECK(fee_kobo>=0), net_kobo integer NOT NULL CHECK(net_kobo>=0),
 PRIMARY KEY(hospital_id,intent_id), UNIQUE(hospital_id,settlement_id),
 FOREIGN KEY(hospital_id,intent_id) REFERENCES cloud_core.horama_pilot_orders(hospital_id,intent_id),
 FOREIGN KEY(hospital_id,actor_id) REFERENCES cloud_emr.users(hospital_id,id)
);
ALTER TABLE cloud_core.provider_statements ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.provider_statements FORCE ROW LEVEL SECURITY;
CREATE POLICY statement_scope ON cloud_core.provider_statements TO zak_horama_api
 USING(hospital_id=cloud_core.context_hospital()) WITH CHECK(hospital_id=cloud_core.context_hospital());
REVOKE ALL ON cloud_core.provider_statements FROM PUBLIC,zak_horama_api;
GRANT SELECT,INSERT ON cloud_core.provider_statements TO zak_horama_api;
COMMIT;
