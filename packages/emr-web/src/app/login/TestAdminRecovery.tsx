"use client";

import { useState, type FormEvent } from "react";
import { TEST_API, TEST_CODE, staffSession } from "@/lib/paymentTest";

export default function TestAdminRecovery({ token, onDone }: { token: string; onDone: () => void }) {
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");

  async function reset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const newPassword = String(data.get("newPassword"));
    if (token && (newPassword.trim().length < 12 || new TextEncoder().encode(newPassword).length > 72))
      return setError("Use at least 12 characters and at most 72 bytes.");
    if (token && newPassword !== data.get("confirm")) return setError("The passwords must match.");
    setBusy(true);
    setError("");
    try {
      const response = await fetch(TEST_API + "/api/auth/test-admin/recover", {
        method: "POST", credentials: "omit", cache: "no-store", redirect: "error",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(token ? { hospital: TEST_CODE, action: "reset", token, newPassword } : { hospital: TEST_CODE, action: "request" })
      });
      if (!token && response.status === 202) {
        setSent(true);
      } else if (token && response.status === 200) {
        form.reset();
        for (const name of ["emr_access_token", "emr_refresh_token"]) staffSession.remove(name, { path: "/" });
        sessionStorage.removeItem("payment-test-auth");
        setDone(true);
      } else if (response.status === 429) setError("Too many attempts. Wait 15 minutes before trying again.");
      else if (token && [400, 403].includes(response.status)) setError("This link is invalid or expired. Close this window and request another link.");
      else setError("Recovery is unavailable. Please try again later.");
    } catch {
      setError(token ? "Could not confirm the reset. Try signing in with your new password." : "Could not confirm delivery. Check your inbox.");
    } finally {
      setBusy(false);
    }
  }

  if (done) return <div role="status">
    <p>Password updated. Sign in as pilot-admin with your new password.</p>
    <button className="btn btn-primary" onClick={onDone}>Back to sign in</button>
  </div>;

  if (sent) return <p role="status">Check the administrator’s linked inbox and spam folder. The link expires in 15 minutes and works once.</p>;

  if (!token) return <form onSubmit={reset}>
    <p>Send a private password reset link to the email linked to <b>pilot-admin</b> at the Paystack TEST hospital.</p>
    {error && <p role="alert">{error}</p>}
    <button type="submit" disabled={busy} className="btn btn-primary">{busy ? "Sending…" : "Email reset link"}</button>
  </form>;

  return <form onSubmit={reset} style={{ display: "grid", gap: 12 }}>
    <p>Reset <b>pilot-admin</b> for the payment test hospital only. Other staff should contact their administrator.</p>
    {["newPassword", "confirm"].map(name => <label key={name} className="form-label">
      {name === "confirm" ? "Confirm new password" : "New password (12+ characters)"}
      <input className="form-control" name={name} type="password" autoComplete="new-password" minLength={12} required />
    </label>)}
    {error && <div role="alert">{error}</div>}
    <button type="submit" disabled={busy} className="btn btn-primary">{busy ? "Checking…" : "Reset password"}</button>
  </form>;
}
