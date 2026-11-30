"use client";

import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { isApiError, unexpectedErrorMessage } from "@/lib/api";
import { listSessions } from "@/lib/sessions";
import type { Session } from "@/lib/types";

type SessionsState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; sessions: Session[] };

export type Sessions = {
  state: SessionsState;
  /** Shows the list as loading, e.g. once the backend has ended other sessions. */
  restart: () => void;
  /** Keeps what is shown until the new list arrives. */
  refresh: () => void;
  keep: (keep: (session: Session) => boolean) => void;
};

export function useSessions(): Sessions {
  const { expireSession } = useAuth();
  const [state, setState] = useState<SessionsState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    // Set by the cleanup, so a stale request can't change the state.
    let ignore = false;

    listSessions().then(
      (sessions) => {
        if (!ignore) setState({ status: "ready", sessions });
      },
      (error: unknown) => {
        if (ignore) return;
        if (isApiError(error) && error.kind === "unauthenticated") {
          expireSession();
          return;
        }
        // A failed refresh keeps the list: it already leaves out what was logged out.
        setState((current) =>
          current.status === "ready"
            ? current
            : { status: "error", message: unexpectedErrorMessage(error) },
        );
      },
    );

    return () => {
      ignore = true;
    };
  }, [attempt, expireSession]);

  const refresh = useCallback(() => setAttempt((current) => current + 1), []);

  const restart = useCallback(() => {
    setState({ status: "loading" });
    setAttempt((current) => current + 1);
  }, []);

  const keep = useCallback((keepSession: (session: Session) => boolean) => {
    setState((current) =>
      current.status === "ready"
        ? { status: "ready", sessions: current.sessions.filter(keepSession) }
        : current,
    );
  }, []);

  return { state, restart, refresh, keep };
}

/** Null until the list is known. */
export function otherSessions({ state }: Sessions): number | null {
  if (state.status !== "ready") return null;
  return state.sessions.filter((session) => !session.isCurrent).length;
}
