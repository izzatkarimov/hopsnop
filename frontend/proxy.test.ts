// Experimental Next.js API: after a Next upgrade, check it before the matcher.
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { describe, expect, it } from "vitest";
import { config } from "./proxy";

const matches = (url: string, headers = {}) =>
  unstable_doesMiddlewareMatch({ config, url, headers });

describe("proxy matcher", () => {
  it.each(["/", "/settings", "/login"])("gives the page %s its CSP", (path) => {
    expect(matches(path)).toBe(true);
  });

  it.each([
    "/favicon.ico",
    "/icon.svg",
    "/icon.svg?icon.0a1b2c3d.svg",
    "/apple-icon.png",
    "/apple-icon.png?apple-icon.0a1b2c3d.png",
  ])("leaves the icon %s alone", (path) => {
    expect(matches(path)).toBe(false);
  });

  it("leaves link prefetches alone", () => {
    expect(matches("/settings", { "next-router-prefetch": "1" })).toBe(false);
  });
});
