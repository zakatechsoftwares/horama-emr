"use client";

import { useState, type FormEvent } from "react";
import { TEST_API, TEST_CODE, staffSession } from "@/lib/paymentTest";

export default function TestAdminRecovery({ onDone }: { onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");

  async function reset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const newPassword = String(data.get("newPassword"));
    if (newPassword.trim().length < 12 || new TextEncoder().encode(newPassword).length > 72)
      return setError("Use at least 12 characters and at most 72 bytes.");
    if (newPassword !== data.get("confirm")) return setError("The passwords must match.");
    setBusy(true);
    setError("");
    try {
      const response = await fetch(TEST_API + "/api/auth/test-admin/recover", {
        method: "POST", credentials: "omit", cache: "no-store", redirect: "error",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hospital: TEST_CODE, newPassword, first: data.get("first"), second: data.get("second") })
      });
      if (response.ok) {
        form.reset();
        for (const name of ["emr_access_token", "emr_refresh_token"]) staffSession.remove(name, { path: "/" });
        sessionStorage.removeItem("payment-test-auth");
        setDone(true);
      } else if (response.status === 429) setError("Too many attempts. Wait 15 minutes before trying again.");
      else if (response.status === 403) setError("Use two fresh codes in order from the pilot-admin authenticator.");
      else setError("Recovery is unavailable. Please try again later.");
    } catch {
      setError("Could not confirm the reset. Try signing in with your new password.");
    } finally {
      setBusy(false);
    }
  }

  if (done) return <div role="status">
    <p>Password updated. Sign in as pilot-admin with your new password.</p>
    <button className="btn btn-primary" onClick={onDone}>Back to sign in</button>
  </div>;

  return <form onSubmit={reset} style={{ display: "grid", gap: 12 }}>
    <p>Reset <b>pilot-admin</b> for the payment test hospital only. Other staff should contact their administrator.</p>
    {["newPassword", "confirm"].map(name => <label key={name} className="form-label">
      {name === "confirm" ? "Confirm new password" : "New password (12+ characters)"}
      <input className="form-control" name={name} type="password" autoComplete="new-password" minLength={12} required />
    </label>)}
    <p>Open Google Authenticator for pilot-admin. Enter the current code, wait for it to change, then enter the next code and submit before it changes again.</p>
    {["first", "second"].map(name => <label key={name} className="form-label">
      {name === "first" ? "First code" : "Next code"}
      <input className="form-control" name={name} type="password" autoComplete="off" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required />
    </label>)}
    {error && <div role="alert">{error}</div>}
    <button type="submit" disabled={busy} className="btn btn-primary">{busy ? "Checking…" : "Reset password"}</button>
  </form>;
}
