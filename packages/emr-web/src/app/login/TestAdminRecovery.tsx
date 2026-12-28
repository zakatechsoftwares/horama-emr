"use client";

import { PasswordDialog, PasswordFields } from "@/components/PasswordDialog";
import { Smartphone } from "lucide-react";
import { useState, type FormEvent } from "react";
import { TEST_API, TEST_CODE, staffSession } from "@/lib/paymentTest";

export default function TestAdminRecovery({ onDone, close }: { close: () => void; onDone: () => void }) {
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

  return <PasswordDialog title={done ? "Password updated" : "Reset your password"}
    account="pilot-admin · Paystack TEST" busy={busy} close={done ? onDone : close}>
    {done ? <div role="status">
      <p>You can now sign in with your new password.</p>
      <button type="button" onClick={onDone}>Back to sign in</button>
    </div> : <form onSubmit={reset}>
      <PasswordFields min={12}/>
      <aside><Smartphone size={18}/>Enter the current Google Authenticator code for pilot-admin. Wait for the next code, enter it and submit before it changes.</aside>
      <section>
        {["first", "second"].map((name,i) => <div key={name}>
          <label htmlFor={name}>{i ? "Next code" : "Current code"}</label>
          <input id={name} name={name} type="password" autoComplete="off" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required />
        </div>)}
      </section>
      {error && <div role="alert">{error}</div>}
      <button type="submit" disabled={busy}>{busy ? "Checking…" : "Reset password"}</button>
    </form>}
  </PasswordDialog>;
}
