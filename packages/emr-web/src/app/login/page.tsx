"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useAuthStore } from "@/store/authStore";
import { UserRole } from "@emr/shared";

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
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const { login, isLoading } = useAuthStore();
  const router = useRouter();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      await login(email, password);
      const user = useAuthStore.getState().user;
      if (user) router.push(ROLE_HOME[user.role] || "/");
    } catch (err: any) {
      if (err.message === "Network Error" || err.code === "ERR_NETWORK") {
        setError("Network error: Unable to connect to server.");
      } else {
        setError(err.response?.data?.error || "Invalid email or password");
      }
    }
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
            src="/logo.jpg" 
            alt="Horama Specialist Hospital Logo" 
            style={{ 
              width: 80, height: 80, borderRadius: 16, 
              objectFit: "cover", margin: "0 auto 20px",
              boxShadow: "var(--glow-teal)"
            }} 
          />
          <h1 style={{ fontSize: "1.875rem", fontWeight: 800, margin: "0 0 8px", letterSpacing: "-0.03em" }}>
            Horama Specialist Hospital
          </h1>
          <p style={{ color: "var(--text-muted)", fontSize: "0.875rem", margin: 0 }}>
            Electronic Medical Records Portal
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

          <form onSubmit={handleSubmit} autoComplete="off">
            <div style={{ marginBottom: 20 }}>
              <label className="form-label" htmlFor="email">Email Address</label>
              <input
                id="email"
                type="email"
                className="form-control"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@hospital.com"
                required
                autoFocus
                autoComplete="off"
              />
            </div>

            <div style={{ marginBottom: 28 }}>
              <label className="form-label" htmlFor="password">Password</label>
              <input
                id="password"
                type="password"
                className="form-control"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                required
                autoComplete="new-password"
              />
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              disabled={isLoading}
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
        </div>

        <p style={{ textAlign: "center", marginTop: 20, color: "var(--text-muted)", fontSize: "0.8rem" }}>
          Secure clinical information system • v1.0
        </p>
      </div>

      <style>{`
        @keyframes spin { to { transform: rotate(360deg); } }
      `}</style>
    </div>
  );
}
