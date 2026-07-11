"use client";

import { TopBar } from "@/components/TopBar";
import { SettingsManager } from "@/components/settings/SettingsManager";

export default function SettingsPage() {
  return (
    <>
      <TopBar title="Settings" subtitle="Manage hospital settings and configurations" />
      <SettingsManager />
    </>
  );
}
