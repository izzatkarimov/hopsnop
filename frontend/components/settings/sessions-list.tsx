"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { Ref } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { IconClock, IconDoor } from "@/components/ui/icons";
import { Notice } from "@/components/ui/notice";
import { isApiError, unexpectedErrorMessage } from "@/lib/api";
import { formatDate, formatFullDate, formatLastActive } from "@/lib/format";
import { revokeOtherSessions, revokeSession } from "@/lib/sessions";
import type { Session } from "@/lib/types";
import { SettingsRow, SettingsRowSkeleton } from "./settings-row";
import type { Sessions } from "./use-sessions";

const OTHERS = "others";

type SessionsListProps = {
  sessions: Sessions;
  headingRef: Ref<HTMLHeadingElement>;
};

/** The backend keeps no browser or device, on purpose, so none is shown. */
export function SessionsList({ sessions: list, headingRef }: SessionsListProps) {
  const { expireSession } = useAuth();
  const { state, restart, refresh, keep } = list;
  const [pending, setPending] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [notice, setNotice] = useState<{ tone: "info" | "error"; text: string } | null>(null);
  // A ref: `pending` only changes on the next render.
  const inFlight = useRef(false);
  // The id to focus once what was pressed is gone or enabled again; or the heading.
  const focusNext = useRef<string | null>(null);
  const baseId = useId();
  const headingId = `${baseId}-heading`;
  const othersButtonId = `${baseId}-others`;
  const revokeButtonId = (session: Session) => `${baseId}-revoke-${session.id}`;

  useEffect(() => {
    if (focusNext.current === null) return;
    const target =
      document.getElementById(focusNext.current) ?? document.getElementById(headingId);
    focusNext.current = null;
    target?.focus();
  });

  async function logOutSession(session: Session) {
    if (inFlight.current) return;

    inFlight.current = true;
    setPending(session.id);
    setNotice(null);
    try {
      await revokeSession(session.id);
      keep((other) => other.id !== session.id);
      setNotice({ tone: "info", text: "The session was logged out." });
      refresh();
    } catch (error) {
      if (isApiError(error) && error.kind === "unauthenticated") {
        expireSession();
        return;
      }
      if (isApiError(error) && error.kind === "not_found") {
        // It had already ended, which is what was asked for.
        keep((other) => other.id !== session.id);
        setNotice({ tone: "info", text: "That session had already ended." });
        refresh();
      } else {
        setNotice({ tone: "error", text: unexpectedErrorMessage(error) });
      }
    } finally {
      inFlight.current = false;
      setPending(null);
      focusNext.current = revokeButtonId(session);
    }
  }

  async function logOutOthers() {
    if (inFlight.current) return;

    inFlight.current = true;
    setPending(OTHERS);
    setNotice(null);
    try {
      const count = await revokeOtherSessions();
      keep((session) => session.isCurrent);
      setNotice({
        tone: "info",
        text:
          count === 0
            ? "There were no other sessions to log out of."
            : `Logged out of ${count} other ${count === 1 ? "session" : "sessions"}.`,
      });
      refresh();
    } catch (error) {
      if (isApiError(error) && error.kind === "unauthenticated") {
        expireSession();
        return;
      }
      setNotice({ tone: "error", text: unexpectedErrorMessage(error) });
    } finally {
      inFlight.current = false;
      setPending(null);
      setConfirming(false);
      focusNext.current = othersButtonId;
    }
  }

  let content;
  if (state.status === "loading") {
    content = (
      <div role="status">
        <span className="sr-only">Loading sessions…</span>
        <SettingsRowSkeleton />
        <SettingsRowSkeleton />
      </div>
    );
  } else if (state.status === "error") {
    content = (
      <div className="flex flex-col items-start gap-3 px-4 py-3">
        <Notice tone="error" title="Couldn't load your sessions">
          {state.message}
        </Notice>
        <Button onClick={restart}>Try again</Button>
      </div>
    );
  } else {
    // Current first; the others as the backend orders them.
    const sessions = [...state.sessions].sort(
      (a, b) => Number(b.isCurrent) - Number(a.isCurrent),
    );
    const others = sessions.filter((session) => !session.isCurrent);

    content = (
      <>
        <ul>
          {sessions.map((session) => {
            const signedIn = (
              <>
                Signed in <time dateTime={session.createdAt}>{formatDate(session.createdAt)}</time>
              </>
            );
            return (
              <li key={session.id}>
                {session.isCurrent ? (
                  <SettingsRow
                    icon={<IconClock />}
                    title={signedIn}
                    badge={<Badge tone="ink">This browser</Badge>}
                    detail="Active now"
                  />
                ) : (
                  <SettingsRow
                    icon={<IconClock />}
                    title={signedIn}
                    detail={
                      <>
                        Last active{" "}
                        <time
                          dateTime={session.lastUsedAt}
                          title={formatFullDate(session.lastUsedAt)}
                        >
                          {formatLastActive(session.lastUsedAt)}
                        </time>
                      </>
                    }
                    action={
                      <Button
                        id={revokeButtonId(session)}
                        variant="outline"
                        onClick={() => logOutSession(session)}
                        disabled={pending !== null}
                        // Same button on every row: the position separates same-minute sessions.
                        aria-label={`${pending === session.id ? "Logging out" : "Log out"} other session ${
                          others.indexOf(session) + 1
                        }, signed in ${formatFullDate(session.createdAt)}`}
                      >
                        {pending === session.id ? "Logging out…" : "Log out"}
                      </Button>
                    }
                  />
                )}
              </li>
            );
          })}
        </ul>

        <div className="px-4 pt-1 pb-2">
          {others.length === 0 ? (
            <p className="py-1 text-meta text-muted">You aren&apos;t logged in anywhere else.</p>
          ) : confirming ? (
            <OthersConfirmation
              pending={pending === OTHERS}
              onConfirm={logOutOthers}
              onCancel={() => {
                setConfirming(false);
                focusNext.current = othersButtonId;
              }}
            />
          ) : (
            <button
              id={othersButtonId}
              type="button"
              onClick={() => {
                setNotice(null);
                setConfirming(true);
              }}
              disabled={pending !== null}
              className="-ml-2 inline-flex items-center gap-2 rounded-chip px-2 py-2 text-meta font-semibold text-danger focus-ring hover:bg-danger/12 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <IconDoor size={16} />
              Log out of all other sessions
            </button>
          )}
        </div>
      </>
    );
  }

  return (
    <section aria-labelledby={headingId} className="flex flex-col">
      <h3
        id={headingId}
        ref={headingRef}
        tabIndex={-1}
        className="mx-4 mt-3 scroll-mt-6 self-start rounded-sm text-meta font-semibold text-muted"
      >
        Where you&apos;re logged in
      </h3>
      {notice && (
        <div className="px-4 pt-3">
          <Notice tone={notice.tone}>{notice.text}</Notice>
        </div>
      )}
      {content}
    </section>
  );
}

type OthersConfirmationProps = {
  pending: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

/** Cancel has focus first, so Enter logs nothing out by accident. */
function OthersConfirmation({ pending, onConfirm, onCancel }: OthersConfirmationProps) {
  const questionId = useId();

  return (
    <div
      role="group"
      aria-labelledby={questionId}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !pending) onCancel();
      }}
      className="flex flex-wrap items-center justify-end gap-2 py-1"
    >
      <p id={questionId} className="mr-auto text-body text-primary">
        Log out of every other session? Each of them will have to log in again.
      </p>
      <Button autoFocus onClick={onCancel} disabled={pending}>
        Cancel
      </Button>
      <Button variant="danger" onClick={onConfirm} disabled={pending}>
        {pending ? "Logging out…" : "Log out others"}
      </Button>
    </div>
  );
}
