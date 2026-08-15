"use client";

import { TopBar } from "@/components/TopBar";
import { TabbedSettingsView } from "@/components/settings/TabbedSettingsView";

export default function SettingsPage() {
  return (
    <>
      <TopBar title="Settings" subtitle="Manage hospital settings and configurations" />
      <TabbedSettingsView defaultTab="profile" hidePermissionsTab={true} />
    </>
  );
}
