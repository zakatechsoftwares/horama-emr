"use client";
import { TopBar } from "@/components/TopBar";
import { ThumbprintSetup } from "@/components/consent/ThumbprintSetup";

export default function ThumbprintSetupPage() {
  return (
    <>
      <TopBar title="Thumbprint reader setup" />
      <div className="page-content">
        <ThumbprintSetup
          serverStatus={
            <div className="glass" style={{ padding: 12, borderLeft: "4px solid var(--amber-400)", fontSize: "0.85rem" }}>
              Demo site: thumbprints taken here are shown in your browser only and never saved. Use this page to check a reader before using it at a hospital.
            </div>
          }
        />
      </div>
    </>
  );
}
