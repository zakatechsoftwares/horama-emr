"use client";
/** Cloud: the hospital administrator switches thumbprint consent on or off (off by default). */
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { api } from "@/lib/api";

export function CloudThumbprintSwitch() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["consent-capture-settings"],
    queryFn: async () => (await api.get("/consents/capture/readiness")).data as { ready: boolean; enabled: boolean; switchOn?: boolean; planOk?: boolean; requiredPlan?: string; keyReady: boolean },
    retry: false,
  });
  const save = useMutation({
    mutationFn: (thumbprintEnabled: boolean) => api.put("/consents/capture/settings", { thumbprintEnabled }),
    onSuccess: (_r, on) => {
      toast.success(on ? "Thumbprint consent switched on" : "Thumbprint consent switched off");
      qc.invalidateQueries({ queryKey: ["consent-capture-settings"] });
      qc.invalidateQueries({ queryKey: ["consent-reader-ready"] });
    },
    onError: (e: any) => toast.error(e?.response?.data?.error || "Could not save the setting"),
  });
  if (q.isLoading) return <div className="glass" style={{ padding: 16 }}>Loading…</div>;
  if (q.isError) return null; // only administrators and doctors can see the switch
  const s = q.data!;
  return (
    <div className="glass" style={{ padding: 16, display: "grid", gap: 10, borderLeft: `4px solid ${s.enabled ? "var(--green-400)" : "var(--text-muted)"}` }}>
      <h3 style={{ margin: 0 }}>Thumbprint consent for this hospital: {s.enabled ? "ON" : "OFF"}</h3>
      <p style={{ margin: 0, fontSize: "0.85rem", color: "var(--text-muted)" }}>
        When it&apos;s on, doctors can take the patient&apos;s (or relative&apos;s) thumbprint on a consent form, after the signer agrees to
        it being stored. Each thumbprint is encrypted with this hospital&apos;s own key and can only be opened to print that consent.
        Fingerprints are sensitive personal data: make sure your consent wording and policies cover them.
      </p>
      {s.planOk === false && <div style={{ color: "var(--amber-400)", fontSize: "0.85rem" }}>🔒 Thumbprint consent is part of the {s.requiredPlan || "Premium"} plan. Upgrade your plan in Settings → Subscription to switch it on.{s.switchOn ? " (It was switched on before; thumbprints already saved still print.)" : ""}</div>}
      {!s.keyReady && <div style={{ color: "var(--amber-400)", fontSize: "0.85rem" }}>⚠️ Fingerprint encryption isn&apos;t set up on the server yet, so it can&apos;t be switched on. Please contact Zakatech support.</div>}
      <div>
        {s.enabled ? (
          <button className="btn btn-secondary" disabled={save.isPending} onClick={() => confirm("Switch off thumbprint consent? Thumbprints already saved stay on their consent forms.") && save.mutate(false)}>Switch off</button>
        ) : (
          <button className="btn btn-primary" disabled={save.isPending || !s.keyReady || s.planOk === false} onClick={() => save.mutate(true)}>Switch on thumbprint consent</button>
        )}
      </div>
    </div>
  );
}
