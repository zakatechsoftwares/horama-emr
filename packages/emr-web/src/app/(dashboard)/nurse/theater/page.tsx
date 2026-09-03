"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { TopBar } from "@/components/TopBar";
import { useWebSocket } from "@/hooks/useWebSocket";
import { NotificationType } from "@emr/shared";
import { getTheaterCases } from "@/lib/api/theater";
import { TheaterQueueTable } from "@/components/theater/TheaterQueueTable";

const STATUS_TABS = [
  { key: "ACTIVE", label: "Active Cases" },
  { key: "SCHEDULED", label: "Scheduled" },
  { key: "COMPLETED", label: "Completed" },
  { key: "CANCELLED", label: "Cancelled" },
];

export default function NurseTheaterPage() {
  const [tab, setTab] = useState("ACTIVE");

  const { data: cases = [], refetch } = useQuery({
    queryKey: ["theater-cases", tab],
    queryFn: () => getTheaterCases(tab === "ACTIVE" ? undefined : { status: tab }),
    refetchInterval: 20_000,
  });

  useWebSocket({
    [NotificationType.THEATER_UPDATE]: () => refetch(),
  });

  const filtered = tab === "ACTIVE"
    ? cases.filter((c) => !["COMPLETED", "CANCELLED"].includes(c.status))
    : cases;

  return (
    <>
      <TopBar title="Theater" subtitle="Surgical case queue and safety checklist" />
      <div className="page-content">
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
          <div style={{ display: "flex", gap: 12 }}>
            {STATUS_TABS.map((t) => (
              <button key={t.key} className={`btn ${tab === t.key ? "btn-primary" : "btn-secondary"}`} onClick={() => setTab(t.key)}>
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="table-scroll-container animate-fade-up">
          <TheaterQueueTable cases={filtered} onUpdate={() => refetch()} />
        </div>
      </div>
    </>
  );
}
