import type { UserEvent } from "@testing-library/user-event";

/** Pasted, because typing renders the whole form once per character. */
export async function fill(user: UserEvent, field: HTMLElement, text: string) {
  await user.click(field);
  await user.paste(text);
}
