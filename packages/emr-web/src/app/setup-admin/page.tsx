"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import Cookies from "js-cookie";
import { api } from "@/lib/api";
import { CLOUD, hospitalLogo, hospitalName } from "@/lib/hospital";

/**
 * Zakatech EMR Cloud: a new hospital's first administrator sets a password.
 * Without a link (#token) the page asks for the hospital code and email and sends a set-up link;
 * with one it asks for the new password.
 */
export default function SetupAdminPage() {
  const [token, setToken] = useState("");
  const [hospital, setHospital] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [doneEmail, setDoneEmail] = useState<string | null>(null);
  // The hospital is already known from the link (or this device): don't ask for its code.
  const [knownHospital, setKnownHospital] = useState(false);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const known = (q.get("hospital") || (window.location.hash ? "" : Cookies.get("emr_hospital_code")) || "").toLowerCase();
    setHospital(known);
    setKnownHospital(/^[a-z0-9][a-z0-9-]{1,62}$/.test(known));
    const t = window.location.hash.replace(/^#/, "");
    if (t) {
      setToken(t);
      // Keep the one-time code out of the address bar and browser history.
      history.replaceState(null, "", window.location.pathname + window.location.search);
    }
  }, []);

  const code = hospital.trim().toLowerCase();

  async function requestLink(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    setBusy(true);
    try {
      const { data } = await api.post("/cloud/admin-setup/request", { hospital: code, email: email.trim().toLowerCase() });
      setNotice(data?.message || "If this email belongs to the hospital's administrator, a set-up link has been sent to it.");
    } catch (err: any) {
      setError(err?.response?.data?.error || "Could not send the link. Check the hospital code and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function setNewPassword(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (password !== confirm) return setError("The two passwords do not match.");
    if (password.length < 10) return setError("Use a password of at least 10 characters.");
    setBusy(true);
    try {
      const { data } = await api.post("/cloud/admin-setup/complete", { hospital: code, token, password });
      Cookies.set("emr_hospital_code", code, { expires: 365, path: "/", sameSite: "lax" });
      setDoneEmail(data?.email || "");
    } catch (err: any) {
      setError(err?.response?.data?.error || "Could not set the password. Ask for a new link.");
    } finally {
      setBusy(false);
    }
  }

  const card = (title: string, body: React.ReactNode) => (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 24, background: "linear-gradient(135deg, var(--navy-950) 0%, var(--navy-800) 50%, #0a2240 100%)" }}>
      <div className="animate-fade-up" style={{ width: "100%", maxWidth: 420 }}>
        <div style={{ textAlign: "center", marginBottom: 32 }}>
          <img src={hospitalLogo()} alt={hospitalName() + " logo"} style={{ width: 72, height: 72, borderRadius: 16, objectFit: "cover", margin: "0 auto 16px", boxShadow: "var(--glow-teal)" }} />
          <h1 style={{ fontSize: "1.6rem", fontWeight: 800, margin: "0 0 6px" }}>{hospitalName()}</h1>
          <p style={{ color: "var(--text-muted)", fontSize: "0.875rem", margin: 0 }}>Administrator account set-up</p>
        </div>
        <div className="glass" style={{ padding: 32 }}>
          <h2 style={{ fontSize: "1.125rem", fontWeight: 700, margin: "0 0 20px" }}>{title}</h2>
          {error && (
            <div style={{ padding: "12px 16px", background: "rgba(239,68,68,0.12)", border: "1px solid rgba(239,68,68,0.2)", borderRadius: "var(--radius-md)", color: "var(--red-400)", fontSize: "0.875rem", marginBottom: 20 }}>⚠️ {error}</div>
          )}
          {body}
        </div>
        <p style={{ textAlign: "center", marginTop: 20, fontSize: "0.85rem" }}>
          <Link href={code ? `/login?hospital=${encodeURIComponent(code)}` : "/login"} style={{ color: "var(--teal-400)" }}>← Back to sign in</Link>
        </p>
      </div>
    </div>
  );

  if (!CLOUD) return card("Not available", <p style={{ color: "var(--text-secondary)", margin: 0 }}>Ask your administrator to create your account.</p>);

  if (doneEmail !== null) {
    return card(
      "Password set",
      <>
        <p style={{ color: "var(--text-secondary)", marginTop: 0 }}>
          Your administrator password is ready. Sign in with {doneEmail ? <b>{doneEmail}</b> : "your email"}, then add your staff under <b>Staff Users</b>.
        </p>
        <p style={{ color: "var(--text-secondary)" }}>
          Your hospital&apos;s sign-in link is <b>{typeof window !== "undefined" ? window.location.origin : ""}/h/{code}</b>. Share it with your staff: they open it once on each device, then sign in with their staff ID and password.
        </p>
        <Link href={`/login?hospital=${encodeURIComponent(code)}`} className="btn btn-primary" style={{ width: "100%", justifyContent: "center", textDecoration: "none" }}>Go to sign in</Link>
      </>
    );
  }

  if (token) {
    return card(
      "Choose your password",
      <form onSubmit={setNewPassword}>
        {!knownHospital && (
        <div style={{ marginBottom: 20 }}>
          <label className="form-label" htmlFor="hospital">Hospital Code</label>
          <input id="hospital" className="form-control" value={hospital} onChange={(e) => setHospital(e.target.value)} required autoCapitalize="none" />
        </div>
        )}
        <div style={{ marginBottom: 20 }}>
          <label className="form-label" htmlFor="password">New Password</label>
          <input id="password" type="password" className="form-control" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={10} maxLength={128} autoComplete="new-password" />
        </div>
        <div style={{ marginBottom: 24 }}>
          <label className="form-label" htmlFor="confirm">Confirm Password</label>
          <input id="confirm" type="password" className="form-control" value={confirm} onChange={(e) => setConfirm(e.target.value)} required minLength={10} maxLength={128} autoComplete="new-password" />
        </div>
        <button type="submit" className="btn btn-primary" disabled={busy} style={{ width: "100%", justifyContent: "center" }}>
          {busy ? "Saving..." : "Set Password"}
        </button>
      </form>
    );
  }

  return card(
    "Set up your administrator account",
    <form onSubmit={requestLink}>
      <p style={{ color: "var(--text-secondary)", fontSize: "0.875rem", marginTop: 0 }}>
        For a hospital newly set up by Zakatech. Enter the email Zakatech has for you{knownHospital ? "" : " and your hospital code"}, and we will email you a link to choose your password.
      </p>
      {notice && (
        <div style={{ padding: "12px 16px", background: "rgba(34,197,94,0.1)", border: "1px solid rgba(34,197,94,0.25)", borderRadius: "var(--radius-md)", color: "var(--text-secondary)", fontSize: "0.875rem", marginBottom: 20 }}>✅ {notice}</div>
      )}
      {!knownHospital && (
      <div style={{ marginBottom: 20 }}>
        <label className="form-label" htmlFor="hospital">Hospital Code</label>
        <input id="hospital" className="form-control" value={hospital} onChange={(e) => setHospital(e.target.value)} placeholder="your-hospital" required pattern="[a-zA-Z0-9][a-zA-Z0-9\-]{1,62}" autoCapitalize="none" />
      </div>
      )}
      <div style={{ marginBottom: 24 }}>
        <label className="form-label" htmlFor="email">Email Address</label>
        <input id="email" type="email" className="form-control" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@hospital.com" required autoComplete="email" />
      </div>
      <button type="submit" className="btn btn-primary" disabled={busy} style={{ width: "100%", justifyContent: "center" }}>
        {busy ? "Sending..." : "Email Me a Set-up Link"}
      </button>
    </form>
  );
}
