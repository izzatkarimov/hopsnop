import type { Metadata } from "next";
import { PageHeader } from "@/components/layout/page-header";
import { PrivacyNotice, lastUpdated } from "@/components/privacy/privacy-notice";

export const metadata: Metadata = {
  title: "Privacy notice",
  description: "What Hopsnop does with your personal data, why, and for how long.",
};

export default function PrivacyPage() {
  return (
    <>
      <PageHeader title="Privacy notice" eyebrow={`Last updated ${lastUpdated()}`} />
      <PrivacyNotice />
    </>
  );
}
