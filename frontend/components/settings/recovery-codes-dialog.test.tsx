import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/test/api";
import { RECOVERY_CODES } from "@/test/fixtures";
import { renderSignedIn } from "@/test/render";
import { fakeDownloads } from "@/test/settings";
import { RECOVERY_CODES_FILENAME, RecoveryCodesDialog } from "./recovery-codes-dialog";

let files: ReturnType<typeof fakeDownloads>;

beforeEach(() => {
  files = fakeDownloads();
});

afterEach(() => {
  files.restore();
});

async function setup(replaced = false) {
  const onClose = vi.fn();
  await renderSignedIn(
    <RecoveryCodesDialog codes={RECOVERY_CODES} replaced={replaced} onClose={onClose} />,
  );
  return {
    user: userEvent.setup(),
    onClose,
    dialog: screen.getByRole("dialog", { name: "Recovery codes" }),
  };
}

function shownCodes() {
  const list = screen.getByRole("list", { name: "Recovery codes" });
  return within(list)
    .getAllByRole("listitem")
    .map((item) => item.lastElementChild!.textContent);
}

const requestsBeyondTheSessionCheck = () => api.calls().filter((call) => call.path !== "/auth/me");

describe("RecoveryCodesDialog", () => {
  it("shows every code in full, kept from page translation, with focus in the dialog", async () => {
    const { dialog } = await setup();

    expect(dialog).toHaveFocus();
    expect(screen.getByRole("list", { name: "Recovery codes" })).toHaveAttribute("translate", "no");
    expect(shownCodes()).toEqual(RECOVERY_CODES);
    for (const code of shownCodes()) expect(code).toMatch(/^[0-9A-Z]{4}(-[0-9A-Z]{4}){3}$/);
    expect(dialog).toHaveTextContent("We'll only show these once.");
    expect(dialog).toHaveTextContent("each code below works once, in place of a code from your app.");
    expect(screen.queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument();
  });

  it("is the last step of turning it on, and no step of replacing codes", async () => {
    const { dialog } = await setup();
    expect(dialog).toHaveTextContent("Step 3 of 3");
    expect(dialog).toHaveTextContent("Two-factor login is on");
  });

  it("says that the old codes no longer work when they were replaced", async () => {
    const { dialog } = await setup(true);

    expect(dialog).not.toHaveTextContent("Step 3 of 3");
    expect(dialog).toHaveTextContent("The old ones no longer work.");
  });

  it("copies all the codes, one per line", async () => {
    const { user } = await setup();

    await user.click(screen.getByRole("button", { name: "Copy all" }));

    expect(await navigator.clipboard.readText()).toBe(RECOVERY_CODES.join("\n"));
    expect(screen.getByText("Copied.")).toHaveAttribute("role", "status");
  });

  it("says so when the browser refuses to copy, and logs nothing", async () => {
    const { user } = await setup();
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("Denied."));
    const consoles = (["log", "warn", "error"] as const).map((method) => vi.spyOn(console, method));

    await user.click(screen.getByRole("button", { name: "Copy all" }));

    expect(
      await screen.findByText("Couldn't copy. Select the text and copy it yourself."),
    ).toBeInTheDocument();
    for (const spy of consoles) expect(spy).not.toHaveBeenCalled();
  });

  it("downloads exactly the codes as a text file made in the browser, sending nothing", async () => {
    const { user } = await setup();

    await user.click(screen.getByRole("button", { name: "Download .txt" }));

    expect(files.downloads).toEqual([
      { name: RECOVERY_CODES_FILENAME, href: "blob:http://localhost/file" },
    ]);
    expect(RECOVERY_CODES_FILENAME).toBe("hopsnop-recovery-codes.txt");
    expect(files.blob().type).toBe("text/plain;charset=utf-8");
    expect(await files.blob().text()).toBe(
      [
        "Hopsnop recovery codes for @test_viewer",
        "",
        "Each code works once, in place of a code from your authenticator app.",
        "",
        ...RECOVERY_CODES,
        "",
      ].join("\n"),
    );
    expect(requestsBeyondTheSessionCheck()).toEqual([]);
  });

  it("can't be finished until the user says the codes are saved", async () => {
    const { user, onClose } = await setup();
    const saved = screen.getByRole("checkbox", { name: "I saved these codes somewhere safe" });

    await user.click(screen.getByRole("button", { name: "Done" }));

    expect(onClose).not.toHaveBeenCalled();
    expect(saved).toHaveFocus();
    expect(saved).toHaveAccessibleDescription("Confirm that you've saved your recovery codes.");
    expect(shownCodes()).toEqual(RECOVERY_CODES);

    await user.click(saved);
    await user.click(screen.getByRole("button", { name: "Done" }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("asks on Escape before the codes are lost, and goes back to them", async () => {
    const { user, onClose } = await setup();

    await user.keyboard("{Escape}");

    expect(onClose).not.toHaveBeenCalled();
    expect(
      screen.getByRole("group", { name: "Close without saving your codes?" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Go back" })).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Done" })).not.toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("checkbox")).toHaveFocus();
    expect(shownCodes()).toEqual(RECOVERY_CODES);
  });

  it("closes without saving only when told to", async () => {
    const { user, onClose } = await setup();

    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Close anyway" }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes on Escape once the codes are said to be saved", async () => {
    const { user, onClose } = await setup();

    await user.click(screen.getByRole("checkbox"));
    await user.keyboard("{Escape}");

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("stays open on a click beside it", async () => {
    const { user, dialog, onClose } = await setup();

    await user.click(dialog);

    expect(onClose).not.toHaveBeenCalled();
    expect(shownCodes()).toEqual(RECOVERY_CODES);
  });
});
