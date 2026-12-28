"use client";

import { useEffect, useState } from "react";
import TestAdminRecovery from "./TestAdminRecovery";
import { staffSession as Cookies, PAYMENT_TEST, STAGING, TEST_CODE } from "@/lib/paymentTest";

import { useRouter } from "next/navigation";
import { useAuthStore } from "@/store/authStore";
import { UserRole } from "@emr/shared";
import { KeyRound, X } from "lucide-react";
import { CLOUD, hospitalName, hospitalLogo } from "@/lib/hospital";
import { api } from "@/lib/api";

// Zakatech EMR Cloud builds (CLOUD) sign in to the hospital named by its own link (/h/<code>), remembered on
// this device; staff type only their staff ID (or email) and password. The Enterprise build is unchanged.

const ROLE_HOME: Record<UserRole, string> = {
  [UserRole.ADMIN]: "/admin",
  [UserRole.PROPRIETOR]: "/proprietor",
  [UserRole.ACCOUNTANT]: "/accountant",
  [UserRole.CASHIER]: "/cashier",
  [UserRole.DOCTOR]: "/doctor",
  [UserRole.NURSE]: "/nurse",
  [UserRole.PHARMACIST]: "/pharmacy",
  [UserRole.RECEPTIONIST]: "/reception",
  [UserRole.LAB_TECHNICIAN]: "/laboratory",
  [UserRole.LAB_SCIENTIST]: "/laboratory",
  [UserRole.RADIOLOGIST]: "/radiology",
  [UserRole.PHARMACY_TECH]: "/pharmacy",
};

export default function LoginPage() {
  const [mounted,setMounted]=useState(false);
  useEffect(()=>setMounted(true),[]);
  const [hospital, setHospital] = useState("");
  // Cloud: "checking" until the hospital's link is known; then its name, or "missing"/"unknown".
  const [cloudHospital, setCloudHospital] = useState<{ state: "checking" | "ready" | "missing" | "unknown"; name?: string }>({ state: "checking" });
  useEffect(() => {
    if (!CLOUD) return;
    if (new URLSearchParams(window.location.search).get("renew") === "1")
      setError("Your hospital\u2019s access has been suspended. Contact Zakatech or your hospital administrator.");
    const fromLink = new URLSearchParams(window.location.search).get("hospital");
    const code = (fromLink || Cookies.get("emr_hospital_code") || "").toLowerCase();
    setHospital(code);
    if (!/^[a-z0-9][a-z0-9-]{1,62}$/.test(code)) { setCloudHospital({ state: "missing" }); return; }
    if (fromLink) Cookies.set("emr_hospital_code", code, { expires: 365, path: "/", sameSite: "lax" });
    api.get("/cloud/hospital", { params: { hospital: code } })
      .then(({ data }) => setCloudHospital({ state: "ready", name: data.name }))
      .catch((e) => setCloudHospital({ state: e?.response?.status === 404 ? "unknown" : "ready" }));
  }, []);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [showForgotModal, setShowForgotModal] = useState(false);
  const [resetToken, setResetToken] = useState("");
  useEffect(() => {
    if (!PAYMENT_TEST || !window.location.hash.startsWith("#reset=")) return;
    const token = window.location.hash.slice(7);
    window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    setResetToken(token);
    setShowForgotModal(true);
  }, []);
  const [forgotEmail, setForgotEmail] = useState("");
  const [forgotSubmitted, setForgotSubmitted] = useState(false);

  const { login, isLoading } = useAuthStore();
  const router = useRouter();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (CLOUD && cloudHospital.state !== "ready") return;
    try {
      await login(email, password, CLOUD ? hospital.trim().toLowerCase() : undefined);
      const user = useAuthStore.getState().user;
      if (user) router.push(ROLE_HOME[user.role] || "/");
    } catch (err: any) {
      if (err.message === "Network Error" || err.code === "ERR_NETWORK") {
        setError("Network error: Unable to connect to server.");
      } else {
        setError(err.response?.data?.error || (CLOUD ? "Invalid staff ID, email or password" : "Invalid email or password"));
      }
    }
  };

  const handleForgotSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!forgotEmail) return;
    setForgotSubmitted(true);
  };

  return (
    <div style={{
      minHeight: "100vh",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      background: "linear-gradient(135deg, var(--navy-950) 0%, var(--navy-800) 50%, #0a2240 100%)",
      padding: "24px",
    }}>
      {/* Background decoration */}
      <div style={{
        position: "fixed", inset: 0, overflow: "hidden", pointerEvents: "none",
      }}>
        <div style={{
          position: "absolute", top: "15%", left: "10%",
          width: 400, height: 400, borderRadius: "50%",
          background: "radial-gradient(circle, rgba(26,94,140,0.12) 0%, transparent 70%)",
        }} />
        <div style={{
          position: "absolute", bottom: "15%", right: "10%",
          width: 300, height: 300, borderRadius: "50%",
          background: "radial-gradient(circle, rgba(26,94,140,0.08) 0%, transparent 70%)",
        }} />
      </div>

      <div className="animate-fade-up" style={{ width: "100%", maxWidth: 420, position: "relative" }}>
        {/* Logo & Title */}
        <div style={{ textAlign: "center", marginBottom: 40 }}>
          <img 
            src={hospitalLogo()} 
            alt={hospitalName() + " logo"} 
            style={{ 
              width: 80, height: 80, borderRadius: 16, 
              objectFit: "cover", margin: "0 auto 20px",
              boxShadow: "var(--glow-teal)"
            }} 
          />
          <h1 style={{ fontSize: "1.875rem", fontWeight: 800, margin: "0 0 8px", letterSpacing: "-0.03em" }}>
            {(CLOUD && cloudHospital.name) || hospitalName()}
          </h1>
          <p style={{ color: "var(--text-muted)", fontSize: "0.875rem", margin: 0 }}>
            {mounted && PAYMENT_TEST ? "Paystack TEST · Fictional patients only" : "Electronic Medical Records Portal"}
          </p>
        </div>

        {/* Card */}
        <div className="glass" style={{ padding: 36 }}>
          <h2 style={{ fontSize: "1.125rem", fontWeight: 700, marginBottom: 28, marginTop: 0 }}>
            Sign in to your account
          </h2>

          {error && (
            <div style={{
              padding: "12px 16px",
              background: "rgba(239,68,68,0.12)",
              border: "1px solid rgba(239,68,68,0.2)",
              borderRadius: "var(--radius-md)",
              color: "var(--red-400)",
              fontSize: "0.875rem",
              marginBottom: 20,
            }}>
              ⚠️ {error}
            </div>
          )}

          {CLOUD && (cloudHospital.state === "missing" || cloudHospital.state === "unknown") ? (
            <div style={{ color: "var(--text-muted)", fontSize: "0.9rem", lineHeight: 1.6 }}>
              <p style={{ marginTop: 0 }}>
                {cloudHospital.state === "unknown"
                  ? "This sign-in link isn't recognised."
                  : "Please open your hospital's own sign-in link."}
              </p>
              <p style={{ marginBottom: 0 }}>
                It looks like <strong>{typeof window !== "undefined" ? window.location.origin : ""}/h/your-hospital</strong>.
                Ask your hospital administrator if you don't have it. You only need it once on each device.
              </p>
            </div>
          ) : (
          <form onSubmit={handleSubmit}>
            <div style={{ marginBottom: 20 }}>
              <label className="form-label" htmlFor="email">{CLOUD ? "Staff ID or Email" : "Email Address"}</label>
              <input
                id="email"
                type={CLOUD ? "text" : "email"}
                className="form-control"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={CLOUD ? "e.g. NRS-001" : "you@hospital.com"}
                required
                autoFocus
                autoCapitalize={CLOUD ? "characters" : undefined}
                autoComplete="username"
              />
            </div>

            <div style={{ marginBottom: 20 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                <label className="form-label" htmlFor="password" style={{ marginBottom: 0 }}>Password</label>
                <button 
                  type="button" 
                  onClick={() => {
                    setForgotEmail(email);
                    setForgotSubmitted(false);
                    setShowForgotModal(true);
                  }}
                  style={{ background: "none", border: "none", color: "#3b82f6", fontSize: "0.78rem", cursor: "pointer", fontWeight: 500 }}
                >
                  Forgot password?
                </button>
              </div>
              <input
                id="password"
                type="password"
                className="form-control"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                required
                autoComplete="current-password"
              />
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              disabled={isLoading || (CLOUD && cloudHospital.state !== "ready")}
              style={{ width: "100%", justifyContent: "center", padding: "13px 20px", fontSize: "0.9375rem" }}
            >
              {isLoading ? (
                <>
                  <span style={{
                    width: 16, height: 16, border: "2px solid rgba(255,255,255,0.4)",
                    borderTopColor: "white", borderRadius: "50%",
                    animation: "spin 0.7s linear infinite", display: "inline-block",
                  }} />
                  Signing in...
                </>
              ) : "Sign In"}
            </button>
          </form>
          )}
        </div>

        {mounted && STAGING && <p style={{textAlign:"center",marginTop:16}}>
          <a href={PAYMENT_TEST?"/login?regular=1":"/login?hospital="+TEST_CODE} style={{color:"var(--teal-400)"}}>
            {PAYMENT_TEST?"Return to hospital sign-in":"Paystack TEST hospital"}
          </a></p>}
        {CLOUD && !(mounted && PAYMENT_TEST) && (
          <p style={{ textAlign: "center", marginTop: 20, fontSize: "0.85rem" }}>
            <a href={hospital ? `/setup-admin?hospital=${encodeURIComponent(hospital.trim().toLowerCase())}` : "/setup-admin"} style={{ color: "var(--teal-400)" }}>
              New hospital administrator? Set up your account
            </a>
            <br />
            <a href="/register-hospital" style={{color:"var(--teal-400)"}}>Register a new hospital</a>
          </p>
        )}
        <p style={{ textAlign: "center", marginTop: 20, color: "var(--text-muted)", fontSize: "0.8rem" }}>
          Secure clinical information system • v1.0
        </p>
      </div>

      {/* Forgot Password Modal */}
      {showForgotModal && (
        <div className="modal-backdrop">
          <div className="glass modal-content animate-fade-up" style={{ maxWidth: 420, maxHeight: "90dvh", overflowY: "auto" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
              <div>
                <div className="section-title" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <KeyRound size={18} color="#3b82f6" /> Password Recovery
                </div>
                <div className="section-subtitle">Forgot your account password?</div>
              </div>
              <button className="btn btn-secondary btn-sm" onClick={() => { setResetToken(""); setShowForgotModal(false); }}>
                <X size={16} />
              </button>
            </div>

            {PAYMENT_TEST ? <TestAdminRecovery token={resetToken} onDone={() => { setResetToken(""); setError(""); setEmail("pilot-admin"); setPassword(""); setShowForgotModal(false); }} /> : !forgotSubmitted ? (
              <form onSubmit={handleForgotSubmit}>
                <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                  <p style={{ fontSize: "0.85rem", color: "var(--text-muted)", margin: 0 }}>
                    Enter your registered email address below to view password retrieval instructions:
                  </p>
                  <div>
                    <label className="form-label">Email Address *</label>
                    <input 
                      type="email" 
                      className="form-control" 
                      placeholder="you@hospital.com" 
                      value={forgotEmail} 
                      onChange={(e) => setForgotEmail(e.target.value)} 
                      required 
                    />
                  </div>
                </div>

                <div style={{ display: "flex", justifyContent: "flex-end", gap: 12, marginTop: 20 }}>
                  <button type="button" className="btn btn-secondary" onClick={() => { setResetToken(""); setShowForgotModal(false); }}>
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-primary">
                    Submit Request
                  </button>
                </div>
              </form>
            ) : (
              <div style={{ padding: 8 }}>
                <div style={{ padding: 16, background: "rgba(59,130,246,0.08)", border: "1px solid rgba(59,130,246,0.2)", borderRadius: "var(--radius-md)", marginBottom: 16 }}>
                  <div style={{ fontWeight: 600, color: "#3b82f6", fontSize: "0.9rem", marginBottom: 6 }}>
                    🔐 Password Reset Procedure
                  </div>
                  <p style={{ fontSize: "0.83rem", color: "var(--text-primary)", margin: 0, lineHeight: 1.5 }}>
                    For security compliance, passwords for <b>{forgotEmail}</b> can be reset directly by your <b>Hospital System Administrator</b> or <b>Proprietor</b>.
                  </p>
                  <p style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: 10, marginBottom: 0 }}>
                    Please contact your Hospital Admin to receive a new temporary login password from the Staff Directory.
                  </p>
                </div>

                <div style={{ display: "flex", justifyContent: "flex-end" }}>
                  <button className="btn btn-primary" onClick={() => { setResetToken(""); setShowForgotModal(false); }}>
                    Got It
                  </button>
                </div>
              </div>
            )}

          </div>
        </div>
      )}

      <style>{`
        @keyframes spin { to { transform: rotate(360deg); } }
      `}</style>
    </div>
  );
}
