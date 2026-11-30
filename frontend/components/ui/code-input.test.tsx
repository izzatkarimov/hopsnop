import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { CodeInput } from "./code-input";

function Example({ error, onSubmit }: { error?: string; onSubmit?: () => void }) {
  const [value, setValue] = useState("");
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit?.();
      }}
    >
      <CodeInput label="6-digit code" labelHidden name="code" value={value} onChange={setValue} error={error} />
      <button type="submit">Send</button>
    </form>
  );
}

function setup(props: Parameters<typeof Example>[0] = {}) {
  render(<Example {...props} />);
  return { user: userEvent.setup(), input: screen.getByLabelText("6-digit code") as HTMLInputElement };
}

function boxes() {
  return Array.from(document.querySelectorAll('[aria-hidden="true"] > span.flex-1'), (box) => box.textContent);
}

function activeBox() {
  return Array.from(document.querySelectorAll('[aria-hidden="true"] > span.flex-1')).findIndex((box) =>
    box.hasAttribute("data-active"),
  );
}

describe("CodeInput", () => {
  it("is one input with one label, made for one-time codes", () => {
    const { input } = setup();

    expect(screen.getAllByRole("textbox")).toEqual([input]);
    expect(input).toHaveAccessibleName("6-digit code");
    expect(input).toHaveAttribute("inputmode", "numeric");
    expect(input).toHaveAttribute("autocomplete", "one-time-code");
    expect(boxes()).toHaveLength(6);
  });

  it("draws each digit in its box as it is typed, and where the next one goes", async () => {
    const { user, input } = setup();
    expect(activeBox()).toBe(-1);

    await user.type(input, "391");

    expect(input).toHaveValue("391");
    expect(boxes()).toEqual(["3", "9", "1", "", "", ""]);
    expect(activeBox()).toBe(3);

    await user.tab();
    expect(activeBox()).toBe(-1);
  });

  it.each([
    ["123456", "123456"],
    ["123 456", "123456"],
    ["123-456\n", "123456"],
    ["1234567", "123456"],
    ["ABCD-EFGH", ""],
  ])("keeps the digits of a pasted %j", async (pasted, value) => {
    const { user, input } = setup();

    await user.click(input);
    await user.paste(pasted);

    expect(input).toHaveValue(value);
  });

  it("marks where the next digit goes when the code is filled in without keys", async () => {
    const { user, input } = setup();
    await user.click(input);

    fireEvent.change(input, { target: { value: "39" } });

    expect(boxes()).toEqual(["3", "9", "", "", "", ""]);
    expect(activeBox()).toBe(2);
  });

  it("drops letters, and ignores a seventh digit", async () => {
    const { user, input } = setup();

    await user.type(input, "12a3b4567");

    expect(input).toHaveValue("123456");
    expect(activeBox()).toBe(5);
  });

  it("deletes like any input", async () => {
    const { user, input } = setup();
    await user.type(input, "1234");

    await user.keyboard("{Backspace}{Backspace}");
    expect(boxes()).toEqual(["1", "2", "", "", "", ""]);

    await user.clear(input);
    expect(input).toHaveValue("");
  });

  it("never sends by itself: a wrong code counts", async () => {
    const onSubmit = vi.fn();
    const { user, input } = setup({ onSubmit });

    await user.type(input, "123456");
    expect(onSubmit).not.toHaveBeenCalled();

    await user.keyboard("{Enter}");
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("links its error", () => {
    const { input } = setup({ error: "That code didn't work." });

    expect(input).toBeInvalid();
    expect(input).toHaveAccessibleDescription("That code didn't work.");
  });
});
