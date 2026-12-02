import { act, createEvent, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RequireAuth } from "@/components/auth/require-auth";
import { ProfileChip } from "@/components/layout/profile-chip";
import { API_URL, api, deferred, json, networkError } from "@/test/api";
import { fakeCanvas, loadPicture } from "@/test/canvas";
import { myProfile, page } from "@/test/fixtures";
import { account, authState, renderSignedIn } from "@/test/render";
import { OwnProfile } from "./own-profile";

const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const AVATAR = "/users/me/avatar";
const OLD_PICTURE = `/users/${account.username}/avatar/0b6f1c3e-6a51-4c71-9a4a-0f1f2b3c4d5e`;
const NEW_PICTURE = `/users/${account.username}/avatar/7d2e9a10-3b4c-4d5e-8f60-718293a4b5c6`;
const NOTE = "Drag to reposition. We remove location and camera details when you save.";

function preview(n: number) {
  return `blob:http://localhost/preview-${n}`;
}

beforeEach(() => {
  // jsdom has no object URLs and no pointer capture.
  let made = 0;
  URL.createObjectURL = vi.fn(() => preview(++made));
  URL.revokeObjectURL = vi.fn();
  Element.prototype.setPointerCapture = vi.fn();
});

afterEach(() => {
  Reflect.deleteProperty(URL, "createObjectURL");
  Reflect.deleteProperty(URL, "revokeObjectURL");
  Reflect.deleteProperty(Element.prototype, "setPointerCapture");
});

function photo(name = "me.jpg", type = "image/jpeg", size = 1000): File {
  return new File([new Uint8Array(size)], name, { type });
}

type User = ReturnType<typeof userEvent.setup>;

async function setup(avatarUrl: string | null = OLD_PICTURE) {
  api.on("GET", "/users/me", json(200, myProfile({ avatar_url: avatarUrl, bio: "Old bio" })));
  api.on("GET", `/users/${account.username}/posts`, json(200, page([])));
  await renderSignedIn(
    <RequireAuth>
      <ProfileChip />
      <OwnProfile />
    </RequireAuth>,
  );
  const user = userEvent.setup({ applyAccept: false });
  await user.click(await screen.findByRole("button", { name: "Edit profile" }));
  await user.click(screen.getByRole("button", { name: "Change profile photo" }));
  return { user, dialog: photoDialog() };
}

function photoDialog() {
  return screen.getByRole("dialog", { name: "Profile photo" });
}

function image() {
  return within(photoDialog()).getByAltText("Preview of the chosen photo");
}

function cropArea() {
  return within(photoDialog()).getByRole("application", { name: "Photo position" });
}

function zoom() {
  return within(photoDialog()).getByRole("slider", { name: "Zoom" });
}

function saveButton() {
  return within(photoDialog()).getByRole("button", { name: "Save" });
}

async function choose(user: User, file = photo(), width = 2000, height = 1000) {
  await user.upload(within(photoDialog()).getByLabelText("Choose photo"), file);
  loadPicture(image(), width, height);
}

/** The source square of the one picture drawn: x, y, width, height. */
async function savedSquare(user: User, drawings: { args: number[] }[]) {
  await user.click(saveButton());
  await waitFor(() => expect(drawings).toHaveLength(1));
  return drawings[0].args.slice(0, 4);
}

const uploads = () => api.calls("PUT", AVATAR);
const removals = () => api.calls("DELETE", AVATAR);

function pictureSources(): string[] {
  return Array.from(document.querySelectorAll("img"), (img) => img.getAttribute("src") ?? "");
}

describe("Choosing a profile photo", () => {
  it("opens on the choice, with the limits and no preset avatars", async () => {
    const { dialog } = await setup();

    const input = within(dialog).getByLabelText("Choose photo");
    expect(input).toHaveFocus();
    expect(input).toHaveAttribute("accept", "image/jpeg,image/png,image/webp");
    expect(input).toHaveAccessibleDescription("JPG, PNG or WebP, up to 10 MB");
    expect(within(dialog).queryByRole("tab")).not.toBeInTheDocument();
    expect(dialog).not.toHaveTextContent(/pick an avatar/i);
  });

  it.each([
    ["a file that is not a picture", photo("notes.txt", "text/plain"), "Choose a JPEG, PNG or WebP picture."],
    ["a picture larger than 10 MB", photo("big.jpg", "image/jpeg", 10 * 1024 * 1024 + 1), "Choose a picture of at most 10 MB."],
  ])("refuses %s before anything is sent", async (_, file, message) => {
    const { user, dialog } = await setup();
    await user.upload(within(dialog).getByLabelText("Choose photo"), file);

    expect(within(dialog).getByRole("alert")).toHaveTextContent(message);
    expect(within(dialog).getByLabelText("Choose photo")).toHaveAccessibleDescription(message);
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    expect(uploads()).toEqual([]);
  });

  it("goes back to the choice when the browser can't read the file", async () => {
    const { user, dialog } = await setup();
    await user.upload(within(dialog).getByLabelText("Choose photo"), photo());
    expect(saveButton()).toBeDisabled();
    fireEvent.error(image());

    expect(within(dialog).getByRole("alert")).toHaveTextContent(
      "This file isn't a picture that can be read.",
    );
    expect(within(dialog).getByLabelText("Choose photo")).toHaveFocus();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(preview(1));
  });

  it("shows another photo from the start, and lets go of the one before", async () => {
    const { user, dialog } = await setup();
    await choose(user);
    fireEvent.change(zoom(), { target: { value: "2" } });

    await user.upload(within(dialog).getByLabelText("Choose another"), photo("other.jpg"));
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(preview(1));
    expect(image()).toHaveAttribute("src", preview(2));
    expect(saveButton()).toBeDisabled();
    loadPicture(image(), 500, 500);

    expect(zoom()).toHaveAttribute("aria-valuetext", "100%");
    expect(saveButton()).toBeEnabled();
  });

  it("keeps the photo being cropped when another file is refused", async () => {
    const { user, dialog } = await setup();
    await choose(user);
    await user.upload(within(dialog).getByLabelText("Choose another"), photo("a.txt", "text/plain"));

    expect(within(dialog).getByRole("alert")).toHaveTextContent("Choose a JPEG, PNG or WebP picture.");
    expect(image()).toHaveAttribute("src", preview(1));
    expect(saveButton()).toBeEnabled();
  });

  it("closes on Escape without saving, only itself, and lets go of the preview", async () => {
    const { user } = await setup();
    await choose(user);
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("dialog", { name: "Profile photo" })).not.toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Edit profile" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Change profile photo" })).toHaveFocus();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(preview(1));
    expect(uploads()).toEqual([]);
  });
});

describe("Cropping a profile photo", () => {
  function ready() {
    api.on("PUT", AVATAR, json(200, myProfile({ avatar_url: NEW_PICTURE })));
    return fakeCanvas();
  }

  it("starts with the largest square in the middle", async () => {
    const { drawings } = ready();
    const { user, dialog } = await setup();
    await choose(user);

    expect(dialog).toHaveTextContent(NOTE);
    expect(zoom()).toHaveAttribute("aria-valuetext", "100%");
    expect(await savedSquare(user, drawings)).toEqual([500, 0, 1000, 1000]);
  });

  it("follows a drag, at the picture's scale", async () => {
    const { drawings } = ready();
    const { user } = await setup();
    await choose(user);

    // The 280px circle shows 1000 pixels of the picture.
    fireEvent.pointerDown(cropArea(), { pointerId: 1, button: 0, clientX: 200, clientY: 100 });
    fireEvent.pointerMove(cropArea(), { pointerId: 1, clientX: 228, clientY: 100 });
    fireEvent.pointerMove(cropArea(), { pointerId: 1, clientX: 256, clientY: 100 });
    fireEvent.pointerUp(cropArea(), { pointerId: 1 });
    fireEvent.pointerMove(cropArea(), { pointerId: 1, clientX: 0, clientY: 0 });

    const [x, y, width, height] = await savedSquare(user, drawings);
    expect(x).toBeCloseTo(300);
    expect([y, width, height]).toEqual([0, 1000, 1000]);
  });

  it("ignores a second finger and other mouse buttons", async () => {
    const { drawings } = ready();
    const { user } = await setup();
    await choose(user);

    fireEvent.pointerDown(cropArea(), { pointerId: 9, button: 2, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(cropArea(), { pointerId: 9, clientX: 100, clientY: 0 });
    fireEvent.pointerDown(cropArea(), { pointerId: 1, button: 0, clientX: 0, clientY: 0 });
    fireEvent.pointerDown(cropArea(), { pointerId: 2, button: 0, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(cropArea(), { pointerId: 2, clientX: 100, clientY: 0 });

    expect(await savedSquare(user, drawings)).toEqual([500, 0, 1000, 1000]);
  });

  it("can't be dragged off the photo", async () => {
    const { drawings } = ready();
    const { user } = await setup();
    await choose(user);

    fireEvent.pointerDown(cropArea(), { pointerId: 1, button: 0, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(cropArea(), { pointerId: 1, clientX: 5000, clientY: 5000 });

    expect(await savedSquare(user, drawings)).toEqual([0, 0, 1000, 1000]);
  });

  it("moves with the arrow keys, further with Shift", async () => {
    const { drawings } = ready();
    const { user } = await setup();
    await choose(user);

    act(() => cropArea().focus());
    await user.keyboard("{ArrowRight}{Shift>}{ArrowLeft}{/Shift}");

    // 24 screen pixels to the left, at 1000 / 280.
    const [x] = await savedSquare(user, drawings);
    expect(x).toBeCloseTo(500 + (24 * 1000) / 280);
  });

  it("zooms with plus and minus, staying between 100% and 300%", async () => {
    ready();
    const { user } = await setup();
    await choose(user);

    act(() => cropArea().focus());
    await user.keyboard("+=+");
    expect(zoom()).toHaveAttribute("aria-valuetext", "130%");
    await user.keyboard("-----");
    expect(zoom()).toHaveAttribute("aria-valuetext", "100%");
    await user.keyboard("+".repeat(30));
    expect(zoom()).toHaveAttribute("aria-valuetext", "300%");
  });

  it("leaves the browser's own shortcuts alone", async () => {
    ready();
    const { user } = await setup();
    await choose(user);

    for (const modifier of ["ctrlKey", "metaKey", "altKey"]) {
      const press = createEvent.keyDown(cropArea(), { key: "+", [modifier]: true });
      fireEvent(cropArea(), press);
      expect(press.defaultPrevented).toBe(false);
    }
    expect(zoom()).toHaveAttribute("aria-valuetext", "100%");
  });

  it("zooms with the slider and the buttons beside it", async () => {
    const { drawings } = ready();
    const { user, dialog } = await setup();
    await choose(user);

    fireEvent.change(zoom(), { target: { value: "2" } });
    expect(zoom()).toHaveAttribute("aria-valuetext", "200%");
    await user.click(within(dialog).getByRole("button", { name: "Zoom in" }));
    expect(zoom()).toHaveAttribute("aria-valuetext", "210%");
    await user.click(within(dialog).getByRole("button", { name: "Zoom out" }));

    expect(await savedSquare(user, drawings)).toEqual([750, 250, 500, 500]);
  });

  it("uploads the cropped square, not the chosen file, with nothing of its name", async () => {
    const { drawings } = ready();
    const { user } = await setup();
    const file = photo("beach-at-home.jpg");
    await choose(user, file);
    await user.click(saveButton());

    await waitFor(() => expect(uploads()).toHaveLength(1));
    const body = uploads()[0].body as FormData;
    const sent = body.get("image") as File;
    expect([...body.keys()]).toEqual(["image"]);
    expect(sent.type).toBe("image/jpeg");
    expect(sent.name).not.toContain("beach");
    expect(await sent.text()).toBe("cropped");
    expect(drawings[0]).toMatchObject({ width: 800, height: 800 });
    expect(uploads()[0].init.headers).toBeUndefined();
  });
});

describe("Saving a profile photo", () => {
  beforeEach(() => {
    fakeCanvas();
  });

  it("shows the new photo everywhere at once, also when the text is then left", async () => {
    api.on("PUT", AVATAR, json(200, myProfile({ avatar_url: NEW_PICTURE })));
    const { user } = await setup();
    await choose(user);
    await user.click(saveButton());

    const edit = screen.getByRole("dialog", { name: "Edit profile" });
    expect(await within(edit).findByText("Photo saved.")).toHaveAttribute("role", "status");
    expect(screen.queryByRole("dialog", { name: "Profile photo" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Change profile photo" })).toHaveFocus();
    await waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalledWith(preview(1)));
    // The sidebar's, the header's and the dialog's.
    expect(pictureSources()).toEqual(Array(3).fill(`${API_URL}${NEW_PICTURE}`));

    // Nothing is left to cancel.
    expect(within(edit).queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument();
    await user.click(within(edit).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(pictureSources()).toEqual(Array(2).fill(`${API_URL}${NEW_PICTURE}`));
    expect(api.calls("PATCH")).toEqual([]);
  });

  it("says that the photo stays when only text would be discarded", async () => {
    api.on("PUT", AVATAR, json(200, myProfile({ avatar_url: NEW_PICTURE })));
    const { user } = await setup();
    await choose(user);
    await user.click(saveButton());
    await screen.findByText("Photo saved.");

    await user.type(screen.getByLabelText("Bio"), "!");
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.getByRole("group", { name: "Discard your changes?" })).toHaveTextContent(
      "Your new photo is already saved.",
    );
    await user.click(screen.getByRole("button", { name: "Discard" }));
    expect(pictureSources()).toEqual(Array(2).fill(`${API_URL}${NEW_PICTURE}`));
  });

  it("keeps text typed before the photo was changed, and saves only that text", async () => {
    api.on("PUT", AVATAR, json(200, myProfile({ avatar_url: NEW_PICTURE, bio: "Old bio" })));
    api.on("PATCH", "/users/me", json(200, myProfile({ avatar_url: NEW_PICTURE, bio: "Old bio!" })));
    const { user } = await setup();
    await user.keyboard("{Escape}");
    await user.type(screen.getByLabelText("Bio"), "!");
    await user.click(screen.getByRole("button", { name: "Change profile photo" }));
    await choose(user);
    await user.click(saveButton());
    await screen.findByText("Photo saved.");

    expect(screen.getByLabelText("Bio")).toHaveValue("Old bio!");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(api.calls("PATCH", "/users/me").map((call) => call.body)).toEqual([{ bio: "Old bio!" }]),
    );
  });

  it("saves once and can't be closed meanwhile", async () => {
    const answer = deferred();
    api.on("PUT", AVATAR, answer.reply);
    const { user, dialog } = await setup();
    await choose(user);
    const save = saveButton();
    act(() => {
      save.click();
      save.click();
    });
    await waitFor(() => expect(uploads()).toHaveLength(1));

    expect(within(dialog).queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(photoDialog()).toBeInTheDocument();

    await act(() => answer.respond(json(200, myProfile({ avatar_url: NEW_PICTURE }))));
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Profile photo" })).not.toBeInTheDocument(),
    );
    expect(uploads()).toHaveLength(1);
  });

  it.each([
    ["too large a file", json(413, { detail: "The file is too large." }), "The file is too large."],
    [
      "a file it can't read",
      json(422, { detail: "The file is not a JPEG, PNG or WebP picture that can be read." }),
      "The file is not a JPEG, PNG or WebP picture that can be read.",
    ],
    [
      "an unverified address",
      json(403, { detail: "Email address is not verified." }),
      "Verify your email address before adding a picture.",
    ],
    [
      "a rate limit",
      json(429, { detail: "Too many uploads." }, { "Retry-After": "120" }),
      "Too many attempts. Please wait about 2 minutes before trying again.",
    ],
    [
      "no connection",
      networkError(),
      "Couldn't reach Hopsnop. Check your connection and try again.",
    ],
    ["a server error", json(500, { detail: "Internal server error." }), "Something went wrong. Please try again."],
  ])("explains %s, and keeps the crop to try again", async (_, reply, message) => {
    api.on("PUT", AVATAR, reply, json(200, myProfile({ avatar_url: NEW_PICTURE })));
    const { user, dialog } = await setup();
    await choose(user);
    fireEvent.change(zoom(), { target: { value: "2" } });
    await user.click(saveButton());

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(message);
    expect(zoom()).toHaveAttribute("aria-valuetext", "200%");
    expect(pictureSources()).not.toContain(`${API_URL}${NEW_PICTURE}`);

    await user.click(saveButton());
    expect(await screen.findByText("Photo saved.")).toBeInTheDocument();
  });

  it("lets go of the user when the session has ended", async () => {
    api.on("PUT", AVATAR, json(401, { detail: "Not authenticated." }));
    const { user } = await setup();
    await choose(user);
    await user.click(saveButton());

    await waitFor(() => expect(authState()).toBe("unauthenticated"));
  });

  it("explains a browser that blocks the canvas, and uploads nothing", async () => {
    fakeCanvas({ pixel: () => [255, 255, 255, 255] });
    const { user, dialog } = await setup();
    await choose(user);
    await user.click(saveButton());

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "This browser's privacy settings block cropping.",
    );
    expect(uploads()).toEqual([]);
  });
});

describe("Removing the profile photo", () => {
  it("is offered only when there is one", async () => {
    const { dialog } = await setup(null);

    expect(within(dialog).queryByRole("button", { name: "Remove photo" })).not.toBeInTheDocument();
  });

  it("asks first, with the safe answer focused, and keeps it on Escape", async () => {
    const { user, dialog } = await setup();
    await user.click(within(dialog).getByRole("button", { name: "Remove photo" }));

    expect(within(dialog).getByRole("group", { name: "Remove your photo?" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Keep photo" })).toHaveFocus();

    await user.keyboard("{Escape}");
    expect(photoDialog()).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Remove photo" })).toBeInTheDocument();
    expect(removals()).toEqual([]);
  });

  it("shows the initials everywhere at once, and nothing left to cancel", async () => {
    api.on("DELETE", AVATAR, json(200, myProfile({ avatar_url: null })));
    const { user, dialog } = await setup();
    await user.click(within(dialog).getByRole("button", { name: "Remove photo" }));
    await user.click(screen.getByRole("button", { name: "Remove" }));

    expect(await screen.findByText("Photo removed.")).toHaveAttribute("role", "status");
    expect(removals()).toHaveLength(1);
    expect(pictureSources()).toEqual([]);

    await user.type(screen.getByLabelText("Bio"), "!");
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.getByRole("group", { name: "Discard your changes?" })).toHaveTextContent(
      "Your photo is already removed.",
    );
  });

  it("sends one request, however often it is pressed at the same moment", async () => {
    const answer = deferred();
    api.on("DELETE", AVATAR, answer.reply);
    const { user, dialog } = await setup();
    await user.click(within(dialog).getByRole("button", { name: "Remove photo" }));
    const remove = screen.getByRole("button", { name: "Remove" });
    act(() => {
      remove.click();
      remove.click();
    });

    expect(removals()).toHaveLength(1);
    await act(() => answer.respond(json(200, myProfile({ avatar_url: null }))));
    expect(await screen.findByText("Photo removed.")).toBeInTheDocument();
  });

  it.each([
    ["no connection", networkError(), "Couldn't reach Hopsnop. Check your connection and try again."],
    ["a server error", json(500, { detail: "Internal server error." }), "Something went wrong. Please try again."],
    ["a refusal", json(403, { detail: "Origin not allowed." }), "Something went wrong. Please try again."],
  ])("explains %s, and keeps the photo", async (_, reply, message) => {
    api.on("DELETE", AVATAR, reply);
    const { user, dialog } = await setup();
    await user.click(within(dialog).getByRole("button", { name: "Remove photo" }));
    await user.click(screen.getByRole("button", { name: "Remove" }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(message);
    expect(pictureSources()).toContain(`${API_URL}${OLD_PICTURE}`);
    expect(screen.getByRole("button", { name: "Remove" })).toBeEnabled();
  });

  it("lets go of the user when the session has ended", async () => {
    api.on("DELETE", AVATAR, json(401, { detail: "Not authenticated." }));
    const { user, dialog } = await setup();
    await user.click(within(dialog).getByRole("button", { name: "Remove photo" }));
    await user.click(screen.getByRole("button", { name: "Remove" }));

    await waitFor(() => expect(authState()).toBe("unauthenticated"));
  });
});
