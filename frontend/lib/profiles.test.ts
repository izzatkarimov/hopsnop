import { describe, expect, it } from "vitest";
import { api, json } from "@/test/api";
import { myProfile } from "@/test/fixtures";
import { getAccountSettings, getCurrentProfile } from "./profiles";

describe("getAccountSettings", () => {
  it("gives the profile, the email and the two-factor fields, apart from each other", async () => {
    const response = myProfile({ two_factor_enabled: true, recovery_codes_left: 7 });
    api.on("GET", "/users/me", json(200, response));

    const { profile, ...rest } = await getAccountSettings();

    expect(rest).toEqual({
      email: response.email,
      emailVerified: true,
      twoFactor: { enabled: true, recoveryCodesLeft: 7 },
    });
    expect(JSON.stringify(profile)).not.toContain(response.email);
  });

  it("says when the email isn't verified", async () => {
    api.on("GET", "/users/me", json(200, myProfile({ email_verified_at: null })));

    await expect(getAccountSettings()).resolves.toMatchObject({ emailVerified: false });
  });

  it.each([
    ["no two-factor flag", myProfile({ two_factor_enabled: undefined })],
    ["a count that isn't a whole number", myProfile({ recovery_codes_left: 1.5 })],
    ["a negative count", myProfile({ recovery_codes_left: -1 })],
    ["no email", myProfile({ email: undefined })],
    ["no verification field", myProfile({ email_verified_at: undefined })],
  ])("refuses a profile with %s", async (_, body) => {
    api.on("GET", "/users/me", json(200, body));

    await expect(getAccountSettings()).rejects.toMatchObject({ kind: "server" });
  });
});

describe("getCurrentProfile", () => {
  it("leaves the email behind", async () => {
    const response = myProfile();
    api.on("GET", "/users/me", json(200, response));

    expect(JSON.stringify(await getCurrentProfile())).not.toContain(response.email);
  });
});
