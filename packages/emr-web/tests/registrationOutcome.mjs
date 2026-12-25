// Run with Node 22.6+ using node --experimental-strip-types --test tests/registrationOutcome.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { registrationLabel, visitMessage } from "../src/lib/registrationOutcome.ts";

test("check-in instructions follow the saved visit status", () => {
  assert.match(visitMessage("WAITING_PAYMENT"), /cashier/);
  assert.match(visitMessage("WAITING_TRIAGE"), /triage queue/);
  for (const status of ["WAITING_TRIAGE", "WAITING_DOCTOR", undefined, null])
    assert.doesNotMatch(visitMessage(status), /cashier/);
});

test("only the zero-price onboarding placeholder gets the patient-facing label", () => {
  assert.equal(registrationLabel("Self-service sign-up", 0), "Patient registration");
  assert.equal(registrationLabel("Self-service sign-up", 200), "Self-service sign-up");
  assert.equal(registrationLabel("Child registration", 0), "Child registration");
});
