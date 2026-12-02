"use client";

import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { LogoutButton } from "@/components/auth/logout-button";
import { RailCard } from "@/components/layout/rail-slot";
import { EditProfileDialog } from "@/components/profile/edit-profile-dialog";
import { useReducedMotion } from "@/components/stories/use-reduced-motion";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import {
  IconDoor,
  IconDownload,
  IconInfo,
  IconLock,
  IconShieldCheck,
  IconTrash,
  IconWarning,
} from "@/components/ui/icons";
import { Notice } from "@/components/ui/notice";
import { isApiError, unexpectedErrorMessage } from "@/lib/api";
import { getAccountSettings } from "@/lib/profiles";
import type { AccountSettings, Profile, TwoFactorStatus } from "@/lib/types";
import { AccountCard } from "./account-card";
import type { AccountState } from "./account-card";
import { DeleteAccountDialog } from "./delete-account-dialog";
import { ExportDialog } from "./export-dialog";
import { PasswordDialog } from "./password-dialog";
import { PrivacyCheckup } from "./privacy-checkup";
import { RecoveryCodesDialog } from "./recovery-codes-dialog";
import { SessionsList } from "./sessions-list";
import { SettingsCard, SettingsRow } from "./settings-row";
import { TwoFactorManageDialog, lowRecoveryCodesWarning } from "./two-factor-manage-dialog";
import { TwoFactorSetupDialog } from "./two-factor-setup-dialog";
import { otherSessions, useSessions } from "./use-sessions";

/** Anything secret lives in the open dialog, and goes when it closes. */
type OpenDialog =
  | { name: "profile" | "password" | "setup" | "manage" | "export" | "delete" }
  | { name: "codes"; codes: string[]; replaced: boolean };

const SESSIONS_ENDED = "Your other sessions have been logged out.";

/** The email is only in this state: it's gone when the page is left. */
export function Settings() {
  const { updateUser, expireSession } = useAuth();
  const reducedMotion = useReducedMotion();
  const sessions = useSessions();
  const [account, setAccount] = useState<AccountState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const [securityNotice, setSecurityNotice] = useState<string | null>(null);
  const [dataNotice, setDataNotice] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const sessionsHeadingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    // Set by the cleanup, so a stale request can't change the state.
    let ignore = false;

    getAccountSettings().then(
      (loaded) => {
        if (!ignore) setAccount({ status: "ready", account: loaded });
      },
      (error: unknown) => {
        if (ignore) return;
        if (isApiError(error) && error.kind === "unauthenticated") {
          expireSession();
          return;
        }
        setAccount({ status: "error", message: unexpectedErrorMessage(error) });
      },
    );

    return () => {
      ignore = true;
    };
  }, [attempt, expireSession]);

  function reloadAccount() {
    setAccount({ status: "loading" });
    setAttempt((current) => current + 1);
  }

  function updateAccount(change: (account: AccountSettings) => Partial<AccountSettings>) {
    setAccount((current) =>
      current.status === "ready"
        ? { status: "ready", account: { ...current.account, ...change(current.account) } }
        : current,
    );
  }

  function open(name: Exclude<OpenDialog["name"], "codes">) {
    setSecurityNotice(null);
    setDataNotice(null);
    setAnnouncement("");
    setDialog({ name });
  }

  function close() {
    setDialog(null);
  }

  function handleProfileSaved(profile: Profile) {
    updateAccount(() => ({ profile }));
    updateUser({ displayName: profile.displayName, avatarUrl: profile.avatarUrl });
    setAnnouncement("Profile updated.");
    close();
  }

  function handlePhotoChange(avatarUrl: string | null) {
    updateAccount(({ profile }) => ({ profile: { ...profile, avatarUrl } }));
    updateUser({ avatarUrl });
  }

  /** The backend has ended the other sessions. */
  function securityChanged(message: string) {
    setSecurityNotice(message);
    sessions.restart();
  }

  function twoFactorChanged(twoFactor: TwoFactorStatus, message: string) {
    updateAccount(() => ({ twoFactor }));
    securityChanged(`${message} ${SESSIONS_ENDED}`);
  }

  function showCodes(codes: string[], replaced: boolean) {
    twoFactorChanged(
      { enabled: true, recoveryCodesLeft: codes.length },
      replaced
        ? "Your recovery codes have been replaced, and the old ones no longer work."
        : "Two-factor login is on.",
    );
    setDialog({ name: "codes", codes, replaced });
  }

  function twoFactorOutOfDate() {
    close();
    setSecurityNotice(
      "Two-factor login was changed elsewhere, so nothing was done here. What's shown is now up to date.",
    );
    reloadAccount();
  }

  function reviewSessions() {
    const heading = sessionsHeadingRef.current;
    heading?.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "start" });
    heading?.focus({ preventScroll: true });
  }

  const twoFactor = account.status === "ready" ? account.account.twoFactor : null;
  const others = otherSessions(sessions);
  const codesWarning =
    twoFactor?.enabled ? lowRecoveryCodesWarning(twoFactor.recoveryCodesLeft) : null;

  return (
    <>
      <AccountCard
        state={account}
        onEdit={() => open("profile")}
        onRetry={reloadAccount}
      />

      <SettingsCard
        id="settings-security"
        title="Security"
        hint="Keep your account yours"
        notice={securityNotice && <Notice tone="info">{securityNotice}</Notice>}
      >
        <SettingsRow
          icon={<IconLock />}
          title="Password"
          detail="Changing it logs out your other sessions"
          action={
            <Button
              aria-label="Change password"
              aria-haspopup="dialog"
              onClick={() => open("password")}
            >
              Change
            </Button>
          }
          divided
        />
        <TwoFactorRow
          twoFactor={twoFactor}
          failed={account.status === "error"}
          onOpen={() => open(twoFactor?.enabled ? "manage" : "setup")}
        />
        {codesWarning && (
          <p className="flex gap-2 px-4 pt-3 text-meta font-medium text-warning">
            <IconWarning size={16} className="shrink-0" />
            <span>
              <span className="sr-only">Warning: </span>
              {codesWarning}
            </span>
          </p>
        )}
        <SessionsList sessions={sessions} headingRef={sessionsHeadingRef} />
        <div className="border-t border-edge/6">
          <SettingsRow
            icon={<IconDoor />}
            title="Log out"
            detail="End your session in this browser"
            action={<LogoutButton variant="button" />}
          />
        </div>
      </SettingsCard>

      <SettingsCard
        id="settings-data"
        title="Your data"
        hint="Take a copy with you"
        notice={dataNotice && <Notice tone="info">{dataNotice}</Notice>}
      >
        <SettingsRow
          icon={<IconDownload />}
          title="Download your data"
          detail="A ZIP with your profile, posts and pictures"
          action={
            <Button
              icon={<IconDownload size={16} />}
              aria-label="Download your data"
              aria-haspopup="dialog"
              onClick={() => open("export")}
            >
              Download
            </Button>
          }
          divided
        />
        <SettingsRow
          icon={<IconInfo />}
          title="Privacy notice"
          detail="What Hopsnop keeps, why, and for how long"
          action={
            <ButtonLink href="/privacy" aria-label="Read the privacy notice">
              Read
            </ButtonLink>
          }
        />
      </SettingsCard>

      <SettingsCard id="settings-delete" title="Delete account" danger>
        <SettingsRow
          icon={<IconTrash />}
          tone="danger"
          title="Delete your account"
          detail="Erases your profile, posts and pictures for good. This can't be undone."
          action={
            <Button
              variant="danger-soft"
              aria-label="Delete your account"
              aria-haspopup="dialog"
              onClick={() => open("delete")}
            >
              Delete
            </Button>
          }
        />
      </SettingsCard>

      <p role="status" className="sr-only">
        {announcement}
      </p>

      {twoFactor && others !== null && (
        <RailCard>
          <PrivacyCheckup
            twoFactorOn={twoFactor.enabled}
            otherSessions={others}
            onReviewSessions={reviewSessions}
            onSetUpTwoFactor={() => open("setup")}
          />
        </RailCard>
      )}

      {dialog?.name === "profile" && account.status === "ready" && (
        <EditProfileDialog
          profile={account.account.profile}
          onSaved={handleProfileSaved}
          onPhotoChange={handlePhotoChange}
          onClose={close}
        />
      )}
      {dialog?.name === "password" && (
        <PasswordDialog
          twoFactorOn={twoFactor?.enabled ?? false}
          onChanged={() => {
            close();
            securityChanged(
              "Your password has been changed. Any other sessions have been logged out.",
            );
          }}
          onClose={close}
        />
      )}
      {dialog?.name === "setup" && (
        <TwoFactorSetupDialog
          onEnabled={(codes) => showCodes(codes, false)}
          onClose={close}
          onOutOfDate={twoFactorOutOfDate}
        />
      )}
      {dialog?.name === "manage" && twoFactor && (
        <TwoFactorManageDialog
          recoveryCodesLeft={twoFactor.recoveryCodesLeft}
          onReplaced={(codes) => showCodes(codes, true)}
          onDisabled={() => {
            close();
            twoFactorChanged({ enabled: false, recoveryCodesLeft: 0 }, "Two-factor login is off.");
          }}
          onClose={close}
          onOutOfDate={twoFactorOutOfDate}
        />
      )}
      {dialog?.name === "codes" && (
        <RecoveryCodesDialog codes={dialog.codes} replaced={dialog.replaced} onClose={close} />
      )}
      {dialog?.name === "export" && (
        <ExportDialog
          twoFactorOn={twoFactor?.enabled ?? false}
          onSaved={(filename) => {
            close();
            setDataNotice(`Your download has started: ${filename}`);
          }}
          onClose={close}
        />
      )}
      {dialog?.name === "delete" && (
        <DeleteAccountDialog
          twoFactorOn={twoFactor?.enabled ?? false}
          onDownloadFirst={() => open("export")}
          onClose={close}
        />
      )}
    </>
  );
}

type TwoFactorRowProps = {
  /** Null until known. */
  twoFactor: TwoFactorStatus | null;
  failed: boolean;
  onOpen: () => void;
};

function TwoFactorRow({ twoFactor, failed, onOpen }: TwoFactorRowProps) {
  if (!twoFactor) {
    return (
      <SettingsRow
        icon={<IconShieldCheck />}
        title="Two-factor login"
        detail={failed ? "Couldn't be loaded" : "Loading…"}
        divided
      />
    );
  }

  const { enabled, recoveryCodesLeft } = twoFactor;
  return (
    <SettingsRow
      icon={<IconShieldCheck />}
      tone={enabled ? "success" : "default"}
      title="Two-factor login"
      badge={<Badge tone={enabled ? "success" : "neutral"}>{enabled ? "On" : "Off"}</Badge>}
      detail={
        enabled
          ? `Authenticator app · ${recoveryCodesLeft} recovery ${
              recoveryCodesLeft === 1 ? "code" : "codes"
            } left`
          : "Ask for a code from an app on your phone when you log in"
      }
      onOpen={onOpen}
      divided
    />
  );
}
