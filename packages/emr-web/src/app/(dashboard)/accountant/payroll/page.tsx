"use client";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { useAuthStore } from "@/store/authStore";

import { PayrollView } from "@/components/PayrollView";

import AccountantWorkersSettings from "./AccountantWorkersSettings";

export default function PayrollPage() {
  const [activeTab, setActiveTab] = useState("payroll");
  return (
    <>
      <TopBar title="Staff Payroll & Workers" subtitle="Manage salaries, bank details, and monthly payouts" />
      <div className="page-content">
        <div className="glass" style={{ marginBottom: 24, padding: "8px 24px", display: "flex", gap: 24 }}>
          <button 
            className={`btn ${activeTab === "payroll" ? "btn-primary" : "btn-secondary"}`} 
            onClick={() => setActiveTab("payroll")}
          >
            Monthly Payroll
          </button>
          <button 
            className={`btn ${activeTab === "workers" ? "btn-primary" : "btn-secondary"}`} 
            onClick={() => setActiveTab("workers")}
          >
            Manage Workers
          </button>
        </div>
        
        {activeTab === "payroll" ? (
          <div style={{ marginTop: "-24px" }}>
            <PayrollView hideTopBar={true} />
          </div>
        ) : (
          <AccountantWorkersSettings />
        )}
      </div>
    </>
  );
}
