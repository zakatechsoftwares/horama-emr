"use client";

import { TopBar } from "@/components/TopBar";
import { SettingsManager } from "@/components/settings/SettingsManager";
import { StaffAuthManager } from "@/components/settings/StaffAuthManager";

export default function SettingsPage() {
  return (
    <>
      <TopBar title="Settings" subtitle="Manage hospital settings and configurations" />
      <StaffAuthManager />
      <SettingsManager />
    </>
  );
}
