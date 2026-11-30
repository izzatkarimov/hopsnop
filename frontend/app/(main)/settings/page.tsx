import type { Metadata } from "next";
import { PageHeader } from "@/components/layout/page-header";
import { Settings } from "@/components/settings/settings";

export const metadata: Metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" eyebrow="Manage your account" />
      <Settings />
    </>
  );
}
