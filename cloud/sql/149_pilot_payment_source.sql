BEGIN;
SET LOCAL ROLE zak_cloud_owner;
DO $$ BEGIN IF current_database() NOT IN ('zakatech_cloud_ci','zakatech_cloud_payment_pilot','zakatech_cloud_staging')
 THEN RAISE EXCEPTION 'Isolated pilot only'; END IF; END $$;
ALTER TABLE cloud_emr.payments
 ADD COLUMN payment_source text,
 ADD COLUMN merchant_provider text,
 ADD COLUMN provider_transaction text,
 ADD COLUMN link_created_by text,
 ADD FOREIGN KEY(hospital_id,link_created_by) REFERENCES cloud_emr.users(hospital_id,id),
 ADD UNIQUE(hospital_id,merchant_provider,provider_transaction);
-- Preserve provenance for earlier pilot payments only when a bound receipt exists.
UPDATE cloud_emr.payments p SET payment_source='PROVIDER_WEBHOOK',merchant_provider=r.provider,
 provider_transaction=r.transaction_id,link_created_by=o.cashier_id,"processedById"=NULL
 FROM cloud_core.horama_pilot_orders o JOIN cloud_core.horama_merchant_sandbox_receipts r USING(hospital_id,intent_id)
 WHERE p.hospital_id=o.hospital_id AND p.id=o.payment_id AND p.method='PAYMENT_LINK'
 AND r.verification_source='WEBHOOK';

CREATE FUNCTION cloud_core.stamp_pilot_payment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' AND (OLD.payment_source IS NOT NULL OR NEW.method='PAYMENT_LINK') THEN
   RAISE EXCEPTION 'Provider evidence is immutable';
 END IF;
 IF NEW.method='PAYMENT_LINK' THEN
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
CREATE TRIGGER stamp_pilot_payment BEFORE INSERT OR UPDATE ON cloud_emr.payments
 FOR EACH ROW EXECUTE FUNCTION cloud_core.stamp_pilot_payment();
COMMIT;
