-- Isolated pharmacy candidate. No operational release, stock receipt or procurement endpoints.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE FUNCTION cloud_core.pharmacy_actor() RETURNS text LANGUAGE sql STABLE SECURITY INVOKER
SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
 SELECT u.id FROM cloud_core.staff_links l
 JOIN cloud_core.memberships m ON m.hospital_id=l.hospital_id AND m.identity_id=l.identity_id
 JOIN cloud_core.identities a ON a.id=l.identity_id
 JOIN cloud_core.sessions s ON s.identity_id=a.id AND s.id=cloud_core.context_session()
 JOIN cloud_core.hospitals h ON h.id=l.hospital_id
 JOIN cloud_emr.users u ON u.hospital_id=l.hospital_id AND u.id=l.staff_id
 WHERE l.hospital_id=cloud_core.context_hospital() AND l.identity_id=cloud_core.context_identity()
 AND a.active AND m.active AND s.revoked_at IS NULL AND s.expires_at>now() AND u."isActive"
 AND h.status IN ('ACTIVE','SUSPENDED') AND m.role='STAFF' AND u.role='PHARMACIST'
$$;
REVOKE ALL ON FUNCTION cloud_core.pharmacy_actor() FROM PUBLIC;
CREATE POLICY pharmacy_encounter_read ON cloud_emr.encounters FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND status='SUBMITTED' AND cloud_core.pharmacy_actor() IS NOT NULL);
CREATE POLICY pharmacy_invoice_read ON cloud_emr.invoices FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND notes='CLOUD_CONSULTATION' AND status='PAID' AND "balanceDue"=0 AND "isClearedToQueue" AND cloud_core.pharmacy_actor() IS NOT NULL);
-- Header eligibility includes current queue and a fully paid encounter invoice.
CREATE FUNCTION cloud_emr.pharmacy_eligible(p_enc text,p_patient text)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
 SELECT EXISTS(SELECT 1 FROM cloud_emr.invoices i JOIN cloud_emr.encounters e ON e.hospital_id=i.hospital_id AND e.id=i."encounterId" AND e."patientId"=i."patientId"
 JOIN cloud_emr.visits v ON v.hospital_id=e.hospital_id AND v.id=e."visitId" AND v."patientId"=e."patientId"
 WHERE i.hospital_id=cloud_core.context_hospital() AND i.notes='CLOUD_CONSULTATION' AND i.status='PAID' AND i."balanceDue"=0 AND i."paidAmount"=i."netAmount" AND i."isClearedToQueue"
 AND e.id=p_enc AND e."patientId"=p_patient AND e.status='SUBMITTED' AND v.status='WAITING_PHARMACY')
$$;
REVOKE ALL ON FUNCTION cloud_emr.pharmacy_eligible(text,text) FROM PUBLIC;
CREATE POLICY pharmacy_rx_read ON cloud_emr.prescriptions FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_request_id IS NOT NULL AND cloud_core.pharmacy_actor() IS NOT NULL AND cloud_emr.pharmacy_eligible("encounterId","patientId"));
CREATE POLICY pharmacy_rx_update ON cloud_emr.prescriptions FOR UPDATE TO zak_cloud_owner
 USING(hospital_id=cloud_core.context_hospital() AND status IN ('PENDING','PARTIAL') AND cloud_core.pharmacy_actor() IS NOT NULL AND cloud_emr.pharmacy_eligible("encounterId","patientId"))
 WITH CHECK(hospital_id=cloud_core.context_hospital() AND status IN ('PARTIAL','DISPENSED') AND cloud_core.pharmacy_actor() IS NOT NULL AND cloud_emr.pharmacy_eligible("encounterId","patientId"));
-- Existing order_line_read already uses visible prescription header; add paid-line condition for writes.
CREATE FUNCTION cloud_emr.pharmacy_line_paid(p_line text,p_rx text,p_drug text,p_qty int)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
 SELECT EXISTS(SELECT 1 FROM cloud_emr.prescriptions p JOIN cloud_emr.invoices i ON i.hospital_id=p.hospital_id AND i."encounterId"=p."encounterId" AND i."patientId"=p."patientId"
 JOIN cloud_emr.invoice_lines l ON l.hospital_id=i.hospital_id AND l."invoiceId"=i.id
 WHERE p.hospital_id=cloud_core.context_hospital() AND p.id=p_rx AND cloud_emr.pharmacy_eligible(p."encounterId",p."patientId") AND i.notes='CLOUD_CONSULTATION' AND i.status='PAID' AND i."balanceDue"=0 AND i."isClearedToQueue"
 AND l.cloud_prescription_line_id=p_line AND l."drugItemId"=p_drug AND l.quantity=p_qty AND l."approvalStatus"='APPROVED')
$$;
REVOKE ALL ON FUNCTION cloud_emr.pharmacy_line_paid(text,text,text,int) FROM PUBLIC;
CREATE POLICY pharmacy_line_update ON cloud_emr.prescription_lines FOR UPDATE TO zak_cloud_owner
 USING(hospital_id=cloud_core.context_hospital() AND status IN ('PENDING','PARTIAL') AND cloud_core.pharmacy_actor() IS NOT NULL AND cloud_emr.pharmacy_line_paid(id,"prescriptionId","drugItemId",quantity))
 WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_core.pharmacy_actor() IS NOT NULL AND "dispensedQty">0 AND "dispensedQty"<=quantity AND ((status='PARTIAL' AND "dispensedQty"<quantity) OR (status='DISPENSED' AND "dispensedQty"=quantity)) AND cloud_emr.pharmacy_line_paid(id,"prescriptionId","drugItemId",quantity));
CREATE POLICY pharmacy_drug_read ON cloud_emr.drug_items FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND "isActive" AND cloud_core.pharmacy_actor() IS NOT NULL);
CREATE POLICY pharmacy_stock_read ON cloud_emr.shop_stock FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_core.pharmacy_actor() IS NOT NULL);
CREATE POLICY pharmacy_stock_update ON cloud_emr.shop_stock FOR UPDATE TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_core.pharmacy_actor() IS NOT NULL) WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_core.pharmacy_actor() IS NOT NULL AND quantity>=0);
ALTER TABLE cloud_emr.shop_stock ADD CHECK(quantity>=0);
ALTER TABLE cloud_emr.prescription_lines ADD CHECK("dispensedQty">=0 AND "dispensedQty"<=quantity);
-- Candidate lot ledger. Fresh, verified opening lots only; never infer lot balances
-- from legacy aggregate stock or receipts. No runtime lot intake grants.
CREATE TABLE cloud_emr.cloud_shop_lots(
 hospital_id uuid NOT NULL, id text NOT NULL, drug_id text NOT NULL, batch_number text NOT NULL CHECK(length(trim(batch_number)) BETWEEN 1 AND 128),
 expiry_date date NOT NULL, quantity int NOT NULL CHECK(quantity>=0),
 PRIMARY KEY(hospital_id,id), UNIQUE(hospital_id,drug_id,batch_number,expiry_date),
 FOREIGN KEY(hospital_id,drug_id) REFERENCES cloud_emr.drug_items(hospital_id,id) ON DELETE RESTRICT
);
ALTER TABLE cloud_emr.cloud_shop_lots ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_emr.cloud_shop_lots FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_emr.cloud_shop_lots FROM PUBLIC,zak_cloud_runtime,zak_cloud_control;
CREATE POLICY pharmacy_lot_read ON cloud_emr.cloud_shop_lots FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_core.pharmacy_actor() IS NOT NULL);
CREATE POLICY pharmacy_lot_update ON cloud_emr.cloud_shop_lots FOR UPDATE TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_core.pharmacy_actor() IS NOT NULL) WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_core.pharmacy_actor() IS NOT NULL AND quantity>=0);
ALTER TABLE cloud_emr.dispenses ADD COLUMN cloud_request_id uuid, ADD COLUMN cloud_lot_id text;
ALTER TABLE cloud_emr.dispenses ADD FOREIGN KEY(hospital_id,cloud_lot_id) REFERENCES cloud_emr.cloud_shop_lots(hospital_id,id) ON DELETE RESTRICT;
CREATE UNIQUE INDEX cloud_dispense_request ON cloud_emr.dispenses(hospital_id,cloud_request_id) WHERE cloud_request_id IS NOT NULL;
CREATE POLICY pharmacy_dispense_read ON cloud_emr.dispenses FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_request_id IS NOT NULL AND "dispensedById"=cloud_core.pharmacy_actor());
CREATE POLICY pharmacy_dispense_insert ON cloud_emr.dispenses FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "dispensedById"=cloud_core.pharmacy_actor() AND quantity>0 AND cloud_request_id IS NOT NULL AND cloud_lot_id IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.prescription_lines l WHERE l.hospital_id=dispenses.hospital_id AND l.id=dispenses."prescriptionLineId" AND cloud_emr.pharmacy_line_paid(l.id,l."prescriptionId",l."drugItemId",l.quantity)));
CREATE POLICY pharmacy_audit ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND action='PRESCRIPTION_DISPENSED' AND "userId"=cloud_core.pharmacy_actor() AND "entityId" IS NOT NULL);

CREATE FUNCTION cloud_emr.pharmacy_worklist()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE output jsonb;
BEGIN
 IF cloud_core.pharmacy_actor() IS NULL THEN RAISE EXCEPTION 'Unauthorized pharmacist' USING ERRCODE='42501'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) INTO output FROM
 (SELECT l.id,p."patientId",p."encounterId",l."drugItemId",l."drugName",l.dose,l.frequency,l.duration,l.route,l.quantity,l."dispensedQty",l.status
 FROM cloud_emr.prescriptions p JOIN cloud_emr.prescription_lines l ON l.hospital_id=p.hospital_id AND l."prescriptionId"=p.id
 WHERE p.hospital_id=cloud_core.context_hospital() AND p.cloud_request_id IS NOT NULL AND p.status IN ('PENDING','PARTIAL') AND l.status IN ('PENDING','PARTIAL')
 AND cloud_emr.pharmacy_line_paid(l.id,p.id,l."drugItemId",l.quantity) ORDER BY p."createdAt",l.id LIMIT 100) q;
 RETURN output;
END $$;
REVOKE ALL ON FUNCTION cloud_emr.pharmacy_worklist() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.pharmacy_worklist() TO zak_cloud_runtime;
CREATE FUNCTION cloud_emr.pharmacy_lots(p_line text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE drug text; output jsonb;
BEGIN
 IF cloud_core.pharmacy_actor() IS NULL THEN RAISE EXCEPTION 'Unauthorized pharmacist' USING ERRCODE='42501'; END IF;
 SELECT l."drugItemId" INTO drug FROM cloud_emr.prescription_lines l WHERE l.hospital_id=cloud_core.context_hospital() AND l.id=p_line AND l.status IN ('PENDING','PARTIAL') AND cloud_emr.pharmacy_line_paid(l.id,l."prescriptionId",l."drugItemId",l.quantity);
 IF NOT FOUND THEN RAISE EXCEPTION 'Eligible prescription line not found' USING ERRCODE='P0002'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) INTO output FROM (SELECT id,batch_number,expiry_date,quantity FROM cloud_emr.cloud_shop_lots WHERE hospital_id=cloud_core.context_hospital() AND drug_id=drug AND quantity>0 AND expiry_date>(now() AT TIME ZONE 'Africa/Lagos')::date ORDER BY expiry_date,id LIMIT 100) q;
 RETURN output;
END $$;
REVOKE ALL ON FUNCTION cloud_emr.pharmacy_lots(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.pharmacy_lots(text) TO zak_cloud_runtime;
CREATE FUNCTION cloud_emr.dispense_paid_line(p_line text,p_lot text,p_qty int,p_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text; line cloud_emr.prescription_lines%ROWTYPE; lot cloud_emr.cloud_shop_lots%ROWTYPE; old cloud_emr.dispenses%ROWTYPE; rx_id text; disp_id text:=gen_random_uuid()::text; n int; remaining int; stock int; lot_total bigint; rx_status cloud_emr."PrescriptionStatus";
BEGIN
 actor:=cloud_core.pharmacy_actor();
 IF actor IS NULL THEN RAISE EXCEPTION 'Unauthorized pharmacist' USING ERRCODE='42501'; END IF;
 IF p_line IS NULL OR length(p_line)>128 OR p_lot IS NULL OR length(p_lot)>128 OR p_qty IS NULL OR p_qty NOT BETWEEN 1 AND 100000 OR p_request IS NULL THEN RAISE EXCEPTION 'Invalid dispense' USING ERRCODE='22023'; END IF;
 -- Request lock serializes retries, including conflicting requests on different lines.
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':dispense-request:'||p_request::text,0));
 SELECT * INTO old FROM cloud_emr.dispenses WHERE hospital_id=tenant AND cloud_request_id=p_request;
 IF FOUND THEN
  IF old."prescriptionLineId"<>p_line OR old.cloud_lot_id<>p_lot OR old.quantity<>p_qty THEN RAISE EXCEPTION 'Request already used' USING ERRCODE='23505'; END IF;
  RETURN jsonb_build_object('dispenseId',old.id,'quantity',old.quantity,'replayed',true);
 END IF;
 SELECT "prescriptionId" INTO rx_id FROM cloud_emr.prescription_lines WHERE hospital_id=tenant AND id=p_line;
 IF NOT FOUND THEN RAISE EXCEPTION 'Eligible line not found' USING ERRCODE='P0002'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':rx:'||rx_id,0));
 SELECT * INTO line FROM cloud_emr.prescription_lines WHERE hospital_id=tenant AND id=p_line AND "prescriptionId"=rx_id AND cloud_emr.pharmacy_line_paid(id,"prescriptionId","drugItemId",quantity);
 IF NOT FOUND THEN RAISE EXCEPTION 'Paid line not found' USING ERRCODE='P0002'; END IF;
 IF line.status NOT IN ('PENDING','PARTIAL') OR p_qty>line.quantity-line."dispensedQty" THEN RAISE EXCEPTION 'Quantity exceeds remaining prescription' USING ERRCODE='23505'; END IF;
 PERFORM 1 FROM cloud_emr.drug_items WHERE hospital_id=tenant AND id=line."drugItemId" AND "isActive" AND NOT "requiresLoadingDose";
 IF NOT FOUND THEN RAISE EXCEPTION 'Active eligible drug required' USING ERRCODE='22023'; END IF;
 -- Per-drug lock across prescriptions. Future stock intake/transfer must use this lock.
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':shop-stock:'||line."drugItemId",0));
 SELECT * INTO lot FROM cloud_emr.cloud_shop_lots WHERE hospital_id=tenant AND id=p_lot AND drug_id=line."drugItemId" AND expiry_date>(now() AT TIME ZONE 'Africa/Lagos')::date;
 IF NOT FOUND THEN RAISE EXCEPTION 'Eligible unexpired lot required' USING ERRCODE='22023'; END IF;
 SELECT quantity INTO stock FROM cloud_emr.shop_stock WHERE hospital_id=tenant AND "drugItemId"=line."drugItemId";
 SELECT coalesce(sum(quantity),0) INTO lot_total FROM cloud_emr.cloud_shop_lots WHERE hospital_id=tenant AND drug_id=line."drugItemId";
 IF stock IS NULL OR stock<>lot_total OR stock<p_qty OR lot.quantity<p_qty THEN RAISE EXCEPTION 'Insufficient or unreconciled stock' USING ERRCODE='23505'; END IF;
 UPDATE cloud_emr.cloud_shop_lots SET quantity=quantity-p_qty WHERE hospital_id=tenant AND id=p_lot AND quantity>=p_qty;
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Lot conflict' USING ERRCODE='23505'; END IF;
 UPDATE cloud_emr.shop_stock SET quantity=quantity-p_qty,"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND "drugItemId"=line."drugItemId" AND quantity>=p_qty;
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Stock conflict' USING ERRCODE='23505'; END IF;
 UPDATE cloud_emr.prescription_lines SET "dispensedQty"="dispensedQty"+p_qty,status=CASE WHEN "dispensedQty"+p_qty=quantity THEN 'DISPENSED'::cloud_emr."PrescriptionStatus" ELSE 'PARTIAL'::cloud_emr."PrescriptionStatus" END WHERE hospital_id=tenant AND id=p_line AND "dispensedQty"+p_qty<=quantity;
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Line conflict' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.dispenses(hospital_id,id,"prescriptionLineId","dispensedById",quantity,"batchNumber","expiryDate",cloud_request_id,cloud_lot_id)
 VALUES(tenant,disp_id,p_line,actor,p_qty,lot.batch_number,lot.expiry_date::timestamp,p_request,p_lot);
 IF EXISTS(SELECT 1 FROM cloud_emr.prescription_lines WHERE hospital_id=tenant AND "prescriptionId"=rx_id AND status<>'DISPENSED') THEN rx_status:='PARTIAL'; ELSE rx_status:='DISPENSED'; END IF;
 UPDATE cloud_emr.prescriptions SET status=rx_status,"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=rx_id;
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Prescription conflict' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'PRESCRIPTION_DISPENSED','Dispense',disp_id);
 remaining:=line.quantity-line."dispensedQty"-p_qty;
 RETURN jsonb_build_object('dispenseId',disp_id,'quantity',p_qty,'remaining',remaining,'prescriptionStatus',rx_status,'replayed',false);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.dispense_paid_line(text,text,int,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.dispense_paid_line(text,text,int,uuid) TO zak_cloud_runtime;
COMMIT;
