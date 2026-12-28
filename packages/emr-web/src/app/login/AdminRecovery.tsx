"use client";

import { useState, type FormEvent } from "react";
import { Mail, ShieldCheck } from "lucide-react";
import { PasswordDialog, PasswordFields } from "@/components/PasswordDialog";

type Props = {
  hospital: string; name?: string; token: string; initialEmail: string;
  close: () => void; retry: () => void;
};

export default function AdminRecovery({ hospital, name, token, initialEmail, close, retry }: Props) {
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState<"form" | "sent" | "expired" | "done">("form");
  const [error, setError] = useState("");
  const title = stage === "sent" ? "Check your email" : stage === "done" ? "Password updated" :
    stage === "expired" ? "Link unavailable" : token ? "Choose a new password" : "Reset your password";

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const data = new FormData(e.currentTarget);
    const newPassword = String(data.get("newPassword"));
    if (token && (newPassword.trim().length < 12 || new TextEncoder().encode(newPassword).length > 72))
      return setError("Use at least 12 characters and no more than 72 bytes.");
    if (token && newPassword !== data.get("confirm")) return setError("Passwords must match.");
    setBusy(true);
    setError("");
    try {
      // No bearer token, cookies or automatic retry on the public recovery route.
      const api = process.env.NEXT_PUBLIC_API_URL || window.location.protocol+"//"+window.location.hostname+":4001";
      const response = await fetch(api+"/api/cloud/admin-setup/recover", {
        method: "POST", cache: "no-store", credentials: "omit", redirect: "error",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(token ? { hospital, action: "reset", token, newPassword } :
          { hospital, action: "request", email: String(data.get("email")).trim() })
      });
      if (token && response.status === 200 && (await response.json()).ok) setStage("done");
      else if (!token && response.status === 202) setStage("sent");
      else if (token && [400,403].includes(response.status)) setStage("expired");
      else setError("Password recovery is unavailable. Please try again later.");
    } catch {
      setError(token ? "Couldn’t confirm the reset. Try signing in with your new password." :
        "Couldn’t confirm delivery. Check your inbox or try again later.");
    } finally { setBusy(false); }
  }

  return <PasswordDialog title={title} account={name || hospital} close={close} busy={busy}>
    {stage === "form" ? <form onSubmit={submit}>
      {token ? <PasswordFields min={12}/> : <>
        <p>Hospital administrators can request a private link to reset their password.</p>
        <div>
          <label htmlFor="admin-email">Administrator email</label>
          <input id="admin-email" name="email" type="email" autoComplete="email" maxLength={254}
            defaultValue={initialEmail.includes("@") ? initialEmail : ""} required/>
        </div>
        <aside><ShieldCheck size={18}/>Other staff can ask their hospital administrator or proprietor for a password reset.</aside>
      </>}
      {error && <p role="alert">{error}</p>}
      <button type="submit" disabled={busy}>{busy ? "Please wait…" : token ? "Reset password" : "Email reset link"}</button>
    </form> : <div role="status">
      {stage === "sent" && <>
        <p>If this email belongs to an active administrator with a password, a reset link will arrive shortly.</p>
        <aside><Mail size={18}/>Check your spam folder too. The link works once and expires in 15 minutes.</aside>
      </>}
      {stage === "done" && <p>Sign in with your administrator email and new password.</p>}
      {stage === "expired" && <p>This link is invalid, expired or already used. Request a new one to continue.</p>}
      <button type="button" onClick={stage === "expired" ? retry : close}>
        {stage === "expired" ? "Request another link" : "Back to sign in"}
      </button>
    </div>}
  </PasswordDialog>;
}
