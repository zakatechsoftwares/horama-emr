"use client";
import { useState } from "react";
import { PayrollView } from "../../accountant/payroll/page";
import WorkersSettings from "./WorkersSettings";
import { TopBar } from "@/components/TopBar";

export default function ProprietorPayrollWrapper() {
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
          <WorkersSettings />
        )}
      </div>
    </>
  );
}
