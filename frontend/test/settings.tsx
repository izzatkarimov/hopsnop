import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { UserEvent } from "@testing-library/user-event";
import { vi } from "vitest";
import { RequireAuth } from "@/components/auth/require-auth";
import { RailSlot, RailSlotProvider } from "@/components/layout/rail-slot";
import { Settings } from "@/components/settings/settings";
import type { MyProfileResponse } from "@/lib/profiles";
import type { SessionResponse } from "@/lib/sessions";
import { api, json } from "./api";
import type { Reply } from "./api";
import { myProfile } from "./fixtures";
import { renderSignedIn } from "./render";

export const TWO_FACTOR_ON: Partial<MyProfileResponse> = {
  two_factor_enabled: true,
  recovery_codes_left: 10,
};

export function session(n: number, extra: Partial<SessionResponse> = {}): SessionResponse {
  const id = String(n).repeat(8);
  return {
    id: `${id}-1111-4111-8111-111111111111`,
    created_at: `2026-10-1${n}T08:00:00.000000Z`,
    last_used_at: new Date(Date.now() - 2 * 60 * 60_000).toISOString(),
    expires_at: "2026-12-18T09:00:00.000000Z",
    is_current: false,
    ...extra,
  };
}

export const current = session(1, { is_current: true });
export const other = session(2);
export const another = session(3);

type SetupOptions = {
  account?: Partial<MyProfileResponse>;
  /** Instead of `account`. */
  accountReplies?: Reply[];
  /** One list per request. */
  sessions?: SessionResponse[][];
  sessionsReplies?: Reply[];
};

/** The whole page, with the panel its card goes to. */
export async function renderSettings({
  account,
  accountReplies,
  sessions = [[current]],
  sessionsReplies,
}: SetupOptions = {}) {
  api.on("GET", "/users/me", ...(accountReplies ?? [json(200, myProfile(account))]));
  api.on("GET", "/auth/sessions", ...(sessionsReplies ?? sessions.map((list) => json(200, list))));
  const result = await renderSignedIn(
    <RequireAuth>
      <RailSlotProvider>
        <Settings />
        <aside aria-label="Panel">
          <RailSlot />
        </aside>
      </RailSlotProvider>
    </RequireAuth>,
  );
  await waitFor(() => {
    if (screen.queryByText(/^Loading (your account|sessions)…$/)) throw new Error("Loading");
  });
  return { ...result, user: userEvent.setup() };
}

/** Pasted: typing renders the whole page once per character. */
export async function fill(user: UserEvent, field: HTMLElement, text: string) {
  await user.click(field);
  await user.paste(text);
}

/** jsdom can't download: what would have been, and from which address. */
export function fakeDownloads() {
  const downloads: { name: string; href: string }[] = [];
  URL.createObjectURL = vi.fn(() => "blob:http://localhost/file");
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    downloads.push({ name: this.download, href: this.href });
  });
  return {
    downloads,
    blob: () => vi.mocked(URL.createObjectURL).mock.calls[0][0] as Blob,
    restore() {
      Reflect.deleteProperty(URL, "createObjectURL");
      Reflect.deleteProperty(URL, "revokeObjectURL");
    },
  };
}
