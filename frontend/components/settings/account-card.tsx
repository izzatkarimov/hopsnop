import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { IconAt, IconCheck, IconMail, IconPencil } from "@/components/ui/icons";
import { Notice } from "@/components/ui/notice";
import type { AccountSettings } from "@/lib/types";
import { SettingsCard, SettingsRow, SettingsRowSkeleton } from "./settings-row";

export type AccountState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; account: AccountSettings };

type AccountCardProps = {
  state: AccountState;
  onEdit: () => void;
  onRetry: () => void;
};

export function AccountCard({ state, onEdit, onRetry }: AccountCardProps) {
  let rows;
  if (state.status === "loading") {
    rows = (
      <div role="status">
        <span className="sr-only">Loading your account…</span>
        <SettingsRowSkeleton />
        <SettingsRowSkeleton />
        <SettingsRowSkeleton />
      </div>
    );
  } else if (state.status === "error") {
    rows = (
      <div className="flex flex-col items-start gap-3 px-4 py-3">
        <Notice tone="error" title="Couldn't load your account">
          {state.message}
        </Notice>
        <Button onClick={onRetry}>Try again</Button>
      </div>
    );
  } else {
    const { profile, email, emailVerified } = state.account;
    rows = (
      <>
        <SettingsRow
          icon={<IconPencil />}
          title="Display name"
          detail={profile.displayName}
          onOpen={onEdit}
          divided
        />
        {/* The API can't change these two. */}
        <SettingsRow icon={<IconAt />} title="Username" detail={`@${profile.username}`} divided />
        <SettingsRow
          icon={<IconMail />}
          title="Email"
          badge={
            emailVerified && (
              <Badge tone="success" icon={<IconCheck size={12} />}>
                Verified
              </Badge>
            )
          }
          detail={email}
        />
      </>
    );
  }

  return (
    <SettingsCard id="settings-account" title="Account" hint="How people see and reach you">
      {rows}
    </SettingsCard>
  );
}
