// Which plan tier each API path needs (staging migration 132, packages/emr-backend/src/lib/planModules.ts).
import test from "node:test";
import assert from "node:assert/strict";
import { requiredTier } from "../../packages/emr-backend/src/lib/planModules.ts";

test("Basic keeps the outpatient clinic", () => {
  for (const p of ["/patients", "/visits/1", "/encounters", "/prescriptions", "/investigations/x", "/pharmacy/stock",
    "/billing/invoices", "/payments", "/patient-wallet/1/deposit", "/family", "/maternity/bookings", "/requisitions",
    "/certificates", "/reports/revenue", "/reports/analytics", "/users", "/settings", "/auth/login", "/cloud/modules"])
    assert.equal(requiredTier(p), 1, p);
});
test("Standard unlocks inpatient, labour ward, HMO, handovers and expenses", () => {
  for (const p of ["/admissions", "/admissions/1/discharge", "/wards", "/inpatient/x", "/labour/records", "/neonatal",
    "/blood-transfusion", "/hmo/providers", "/claims", "/corporate",
    "/handovers", "/finance/expenses", "/finance/expenses/1/pay", "/reports/insurance"])
    assert.equal(requiredTier(p), 2, p);
});
test("Premium unlocks theatre, duty roster and payroll", () => {
  for (const p of ["/theater/bookings", "/operation-notes", "/roster", "/roster/2026-12", "/finance/payroll", "/finance/payroll/2026-12/pay", "/finance/set-pin", "/finance/wallet-balance"])
    assert.equal(requiredTier(p), 3, p);
});
test("fertility and ENT are not Cloud modules (owner decision, 23 Dec 2026): no plan rule, and the API has no such routes", () => {
  assert.equal(requiredTier("/fertility/couples"), 1);
  assert.equal(requiredTier("/ent/patients/1"), 1);
  assert.equal(requiredTier("/patients"), 1);
});
test("prefixes match whole path segments only", () => {
  assert.equal(requiredTier("/wardsx"), 1);
  assert.equal(requiredTier("/hmo-lookup"), 1);
  assert.equal(requiredTier("/ADMISSIONS"), 2);
});
