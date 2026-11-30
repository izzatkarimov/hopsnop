import { describe, expect, it } from "vitest";
import { firstName, formatLastActive, formatMonth, formatTimestamp, greeting } from "./format";

describe("firstName", () => {
  it("is the first word of the display name", () => {
    expect(firstName({ displayName: "  Alice  Example ", username: "alice_92" })).toBe("Alice");
  });

  it("falls back to the username when there is no display name", () => {
    expect(firstName({ displayName: "   ", username: "alice_92" })).toBe("alice_92");
  });
});

describe("greeting", () => {
  it.each([
    [4, "evening"],
    [5, "morning"],
    [11, "morning"],
    [12, "afternoon"],
    [17, "afternoon"],
    [18, "evening"],
    [23, "evening"],
  ])("at %i:59 is good %s", (hour, part) => {
    expect(greeting("Alice", new Date(2026, 10, 17, hour, 59))).toBe(`Good ${part}, Alice`);
  });
});

describe("formatMonth", () => {
  it.each([
    ["2026-11-01T00:00:00.000000Z", "November 2026"],
    ["2026-10-31T23:59:59.000000Z", "October 2026"],
  ])("gives the month of %s in UTC, wherever this device is", (iso, month) => {
    expect(formatMonth(iso)).toBe(month);
  });
});

describe("formatLastActive", () => {
  const now = new Date(2026, 10, 16, 12, 0).getTime();
  const MINUTE = 60_000;
  const HOUR = 60 * MINUTE;

  it.each([
    [-2 * MINUTE, "in the last 5 minutes"],
    [0, "in the last 5 minutes"],
    [5 * MINUTE - 1, "in the last 5 minutes"],
    [5 * MINUTE, "about 5 minutes ago"],
    [59 * MINUTE, "about 59 minutes ago"],
    [HOUR, "1 hour ago"],
    [23 * HOUR, "23 hours ago"],
    [24 * HOUR, "1 day ago"],
    [6 * 24 * HOUR, "6 days ago"],
    [7 * 24 * HOUR, "on Nov 9, 2026"],
  ])("%i ms ago is %s", (age, text) => {
    expect(formatLastActive(new Date(now - age).toISOString(), now)).toBe(text);
  });
});

describe("formatTimestamp", () => {
  it("gives the time, then the date, in this device's time zone", () => {
    const local = new Date(2026, 10, 16, 9, 41);

    expect(formatTimestamp(local.toISOString())).toBe("9:41 AM · Nov 16, 2026");
  });
});
