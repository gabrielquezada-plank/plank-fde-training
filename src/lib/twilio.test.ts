import { describe, expect, it } from "vitest";

import { phoneOf, signedByTwilio } from "@/lib/twilio";

// The example in the tests of Twilio's own SDK.
const URL = "https://mycompany.com/myapp.php?foo=1&bar=2";
const params = (change: Record<string, string> = {}) =>
  new URLSearchParams({
    To: "+18005551212",
    CallSid: "CA1234567890ABCDE",
    Caller: "+14158675309",
    Digits: "1234",
    From: "+14158675309",
    ...change,
  });
const SIGNATURE = "RSOYDt4T1cUTdK1PDd93/VVr8B8=";

describe("signedByTwilio", () => {
  it("takes the SDK's example, whatever the parameters' order", () => {
    expect(signedByTwilio(URL, params(), SIGNATURE, "12345")).toBe(true);
  });

  it.each([
    [
      "a changed parameter",
      URL,
      params({ Digits: "1235" }),
      SIGNATURE,
      "12345",
    ],
    ["an added parameter", URL, params({ Extra: "" + 1 }), SIGNATURE, "12345"],
    ["another URL", `${URL}&baz=3`, params(), SIGNATURE, "12345"],
    ["another token", URL, params(), SIGNATURE, "54321"],
    ["no signature", URL, params(), null, "12345"],
    ["an empty signature", URL, params(), "", "12345"],
  ])("refuses %s", (_, url, sent, signature, token) => {
    expect(signedByTwilio(url, sent, signature, token)).toBe(false);
  });
});

describe("phoneOf", () => {
  it.each([
    ["whatsapp:+15105550142", { channel: "whatsapp", address: "+15105550142" }],
    ["+15105550142", { channel: "sms", address: "+15105550142" }],
    ["72975", undefined],
    ["Fieldstone", undefined],
    ["messenger:123456789", undefined],
  ])("reads %s", (from, phone) => {
    expect(phoneOf(from)).toEqual(phone);
  });
});
