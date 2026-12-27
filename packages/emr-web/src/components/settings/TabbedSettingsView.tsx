"use client";

import { CLOUD } from "@/lib/hospital";
import { CloudAdministration } from "./CloudAdministration";
import { CloudPlan } from "./CloudPlan";
import { CloudThumbprintSwitch } from "./CloudThumbprintSwitch";
import { CloudMerchantConnections } from "./CloudMerchantConnections";
import React, { useState } from "react";
import { SettingsManager } from "./SettingsManager";
import { DedicatedAccountsManager } from "./DedicatedAccountsManager";
import { StaffAuthManager } from "./StaffAuthManager";
import { ThumbprintSettings } from "./ThumbprintSettings";
import { Building2, CreditCard, ShieldCheck, Fingerprint } from "lucide-react";

export function TabbedSettingsView({ defaultTab = "profile", hidePermissionsTab = false }: { defaultTab?: string, hidePermissionsTab?: boolean }) {
  const [activeTab, setActiveTab] = useState(defaultTab);

  let tabs = [
    {
      id: "profile",
      label: "Hospital Profile & Letterhead",
      icon: <Building2 size={18} />,
      component: <SettingsManager />,
    },
    {
      id: "accounts",
      label: "Dedicated Accounts & Payments",
      icon: <CreditCard size={18} />,
      component: <DedicatedAccountsManager />,
    },
    {
      id: "permissions",
      label: "Staff Approvals & Permissions",
      icon: <ShieldCheck size={18} />,
      component: <StaffAuthManager />,
    },
    {
      id: "thumbprint",
      label: "Thumbprint Reader",
      icon: <Fingerprint size={18} />,
      component: <ThumbprintSettings extra={CLOUD ? <CloudThumbprintSwitch /> : undefined} />,
    },
  ];

  if (CLOUD && process.env.NEXT_PUBLIC_CLOUD_PAYMENT_PILOT==="manual") {
    tabs = tabs.filter(t => t.id !== "accounts");
    tabs.push({id:"payment-integrations",label:"Payments",icon:<CreditCard size={18}/>,component:<section>
      <h3>Manual payments · TEST only</h3>
      <p>No API keys or payment authenticator needed. The cashier opens a fictional invoice, checks the payment in the hospital’s test records and enters its reference to issue a receipt.</p>
    </section>});
  } else if (CLOUD && (hidePermissionsTab || process.env.NEXT_PUBLIC_CLOUD_PAYMENT_PILOT==="on")) {
    tabs.push({id:"payment-integrations",label:"Payment Integrations",icon:<CreditCard size={18}/>,component:<CloudMerchantConnections/>});
  }
  if (CLOUD && hidePermissionsTab) {
    tabs.push({id:"administration",label:"Export & offboarding",icon:<ShieldCheck size={18}/>,component:<CloudAdministration/>});
    tabs.splice(1,0,{id:"plan",label:"Subscription",icon:<CreditCard size={18}/>,component:<CloudPlan/>});
  }
  if (hidePermissionsTab) {
    tabs = tabs.filter(t => t.id !== "permissions");
  }

  return (
    <div className="page-content">
      {/* Category Tabs Bar */}
      <div 
        style={{ 
          display: "flex", 
          gap: 10, 
          marginBottom: 20, 
          borderBottom: "1px solid var(--border-color)", 
          paddingBottom: 12, 
          overflowX: "auto" 
        }}
      >
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`btn ${isActive ? "btn-primary" : "btn-secondary"}`}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                padding: "10px 18px",
                fontSize: "0.9rem",
                fontWeight: isActive ? 600 : 500,
                borderRadius: "var(--radius-md)",
                boxShadow: isActive ? "0 4px 12px rgba(var(--primary-rgb), 0.25)" : "none",
                transition: "all 0.2s ease",
              }}
            >
              {tab.icon}
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Active Category Content */}
      <div className="animate-fade-up">
        {tabs.find((t) => t.id === activeTab)?.component}
      </div>
    </div>
  );
}

