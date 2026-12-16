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
  restart: () => void;
  refresh: () => void;
  keep: (keep: (session: Session) => boolean) => void;
};

export function useSessions(): Sessions {
  const { expireSession } = useAuth();
  const [state, setState] = useState<SessionsState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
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

export function otherSessions({ state }: Sessions): number | null {
  if (state.status !== "ready") return null;
  return state.sessions.filter((session) => !session.isCurrent).length;
}
