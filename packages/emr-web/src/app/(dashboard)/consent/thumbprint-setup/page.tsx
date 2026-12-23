"use client";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { ThumbprintSetup } from "@/components/consent/ThumbprintSetup";

/** Is the server able to seal (encrypt) thumbprints? Doctors and admins can check; others see nothing. */
function ServerStatus() {
  const q = useQuery({
    queryKey: ["consent-capture-settings"],
    queryFn: async () => (await api.get("/consents/capture/readiness")).data as { ready: boolean; enabled?: boolean; planOk?: boolean; requiredPlan?: string; keyReady?: boolean },
    retry: false,
  });
  if (q.isLoading || q.isError) return null;
  const d = q.data!;
  if (d.planOk === false) return (
    <div className="glass" style={{ padding: 12, borderLeft: "4px solid var(--amber-400)", fontSize: "0.85rem" }}>
      🔒 Thumbprint consent is part of the <strong>{d.requiredPlan || "Premium"}</strong> plan. An administrator can upgrade in Settings → Subscription. You can still set up and test the reader here.
    </div>
  );
  if (d.enabled === false) return (
    <div className="glass" style={{ padding: 12, borderLeft: "4px solid var(--amber-400)", fontSize: "0.85rem" }}>
      Thumbprint consent is switched <strong>off</strong> for this hospital. An administrator can switch it on in Settings → Thumbprint Reader. You can still set up and test the reader here.
    </div>
  );
  return d.ready ? (
    <div className="glass" style={{ padding: 12, borderLeft: "4px solid var(--green-400)", fontSize: "0.85rem" }}>
      ✅ The server is ready to save thumbprints securely (encrypted).
    </div>
  ) : (
    <div className="glass" style={{ padding: 12, borderLeft: "4px solid var(--red-400)", fontSize: "0.85rem" }}>
      ❌ The server can&apos;t save thumbprints yet: fingerprint encryption isn&apos;t set up. Please contact Zakatech support.
    </div>
  );
}

export default function ThumbprintSetupPage() {
  return (
    <>
      <TopBar title="Thumbprint reader setup" />
      <div className="page-content">
        <ThumbprintSetup serverStatus={<ServerStatus />} />
      </div>
    </>
  );
}
