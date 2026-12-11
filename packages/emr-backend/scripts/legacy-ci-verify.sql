DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "patients" WHERE id='legacy-ci-patient' AND "hospitalNumber"='LEGACY-CI-01') THEN RAISE EXCEPTION 'Patient fixture lost'; END IF;
  IF NOT EXISTS (SELECT 1 FROM "encounters" WHERE id='legacy-ci-encounter' AND "managementPlan"='Synthetic plan') THEN RAISE EXCEPTION 'Encounter fixture lost'; END IF;
  IF NOT EXISTS (SELECT 1 FROM "invoices" WHERE id='legacy-ci-invoice' AND "balanceDue"=1250 AND "totalAmount"=1250) THEN RAISE EXCEPTION 'Billing fixture lost'; END IF;
  IF (SELECT count(*) FROM "insurance_claim_lines" WHERE "claimId"='legacy-ci-claim' AND "invoiceLineId"='legacy-ci-line') <> 1 THEN RAISE EXCEPTION 'Claim relationship missing or duplicated'; END IF;
  IF NOT EXISTS (SELECT 1 FROM "investigation_images" WHERE "investigationId"='legacy-ci-investigation' AND "dataUri"='data:image/png;base64,c3ludGhldGlj' AND "contentHash"=md5('data:image/png;base64,c3ludGhldGlj')) THEN RAISE EXCEPTION 'Image payload not preserved'; END IF;
  IF NOT EXISTS (SELECT 1 FROM "investigations" WHERE id='legacy-ci-investigation' AND "resultData"->'images'->0->>'url'='inline-image://legacy-ci-investigation/legacy-ci-investigation_1' AND "resultData"->'images'->1->>'url'='https://example.invalid/synthetic.png' AND "resultData"->>'other'='preserve') THEN RAISE EXCEPTION 'Image reference or unrelated metadata lost'; END IF;
END $$;
