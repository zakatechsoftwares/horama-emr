"use client";

import React, { useEffect, useState } from "react";
import { SettingsManager } from "./SettingsManager";
import { DedicatedAccountsManager } from "./DedicatedAccountsManager";
import { StaffAuthManager } from "./StaffAuthManager";
import { ThumbprintSettings } from "./ThumbprintSettings";
import { PaystackTestSettings } from "./PaystackTestSettings";
import { Building2, Landmark, CreditCard, ShieldCheck, Fingerprint } from "lucide-react";
import styles from "./settings.module.css";

type Section = { id: string; group: string; title: string; hint: string; intro: string; icon: React.ReactNode; component: React.ReactNode };

const SECTIONS: Section[] = [
  { id: "profile", group: "Hospital", title: "Profile and letterhead", hint: "Name, contacts, address",
    intro: "The hospital's name, contacts and address. They appear on receipts, invoices and other official documents.",
    icon: <Building2 size={18} />, component: <SettingsManager /> },
  { id: "accounts", group: "Payments", title: "Bank accounts", hint: "For purchases and procurement",
    intro: "The hospital's bank accounts used to pay for purchase requisitions and procurement.",
    icon: <Landmark size={18} />, component: <DedicatedAccountsManager /> },
  { id: "paystack", group: "Payments", title: "Paystack TEST", hint: "Card and online payment links",
    intro: "Let patients pay a bill on Paystack's own page. Test mode only, so no real money moves.",
    icon: <CreditCard size={18} />, component: <PaystackTestSettings /> },
  { id: "permissions", group: "Staff and security", title: "Payment approvals", hint: "Deferred and part payments",
    intro: "Choose which staff can approve or reject deferred payments and part-payment requests.",
    icon: <ShieldCheck size={18} />, component: <StaffAuthManager /> },
  { id: "thumbprint", group: "Staff and security", title: "Thumbprint reader", hint: "For consent forms",
    intro: "Set up and test the thumbprint reader patients use to sign consent forms.",
    icon: <Fingerprint size={18} />, component: <ThumbprintSettings /> },
];

export function TabbedSettingsView({ defaultTab = "profile", hidePermissionsTab = false }: { defaultTab?: string; hidePermissionsTab?: boolean }) {
  const sections = SECTIONS.filter(s => !(hidePermissionsTab && s.id === "permissions"));
  const [active, setActive] = useState(defaultTab);

  // Keep the open section in the address (?section=…) so a refresh or a shared link lands in the same place.
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get("section");
    if (wanted && sections.some(s => s.id === wanted)) setActive(wanted);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const open = (id: string) => {
    setActive(id);
    const url = new URL(window.location.href);
    url.searchParams.set("section", id);
    window.history.replaceState(null, "", url.toString());
  };

  const current = sections.find(s => s.id === active) ?? sections[0];
  const groups = Array.from(new Set(sections.map(s => s.group)));

  return (
    <div className="page-content">
      <div className={styles.shell}>
        <nav className={styles.index} aria-label="Settings sections">
          {groups.map(g => (
            <div key={g} className={styles.group}>
              <p className={styles.groupName}>{g}</p>
              {sections.filter(s => s.group === g).map(s => (
                <button key={s.id} type="button" className={styles.item} aria-current={s.id === current.id ? "page" : undefined} onClick={() => open(s.id)}>
                  <span className={styles.itemIcon} aria-hidden>{s.icon}</span>
                  <span className={styles.itemTitle}>{s.title}</span>
                  <span className={styles.itemHint}>{s.hint}</span>
                </button>
              ))}
            </div>
          ))}
        </nav>
        <section className={styles.panel} aria-labelledby="settings-section-title">
          <header className={styles.panelHead}>
            <h2 id="settings-section-title" className={styles.panelTitle}>{current.title}</h2>
            <p className={styles.panelText}>{current.intro}</p>
          </header>
          <div key={current.id}>{current.component}</div>
        </section>
      </div>
    </div>
  );
}
