"use client";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { ThumbprintSetup } from "@/components/consent/ThumbprintSetup";

/** Is the server able to seal (encrypt) thumbprints? Doctors and admins can check; others see nothing. */
function ServerStatus() {
  const q = useQuery({
    queryKey: ["consent-reader-ready"],
    queryFn: async () => (await api.get("/consents/capture/readiness")).data.ready === true,
    retry: false,
  });
  if (q.isLoading || q.isError) return null;
  return q.data ? (
    <div className="glass" style={{ padding: 12, borderLeft: "4px solid var(--green-400)", fontSize: "0.85rem" }}>
      ✅ The server is ready to save thumbprints securely (encrypted).
    </div>
  ) : (
    <div className="glass" style={{ padding: 12, borderLeft: "4px solid var(--red-400)", fontSize: "0.85rem" }}>
      ❌ The server can&apos;t save thumbprints yet: its encryption key (CONSENT_FINGERPRINT_KEY) isn&apos;t set. Ask your system administrator.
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
