import type { UserEvent } from "@testing-library/user-event";

/** Pasted: typing renders the whole form once per character. Type where keys matter. */
export async function fill(user: UserEvent, field: HTMLElement, text: string) {
  await user.click(field);
  await user.paste(text);
}
