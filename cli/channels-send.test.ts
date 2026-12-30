import { execFile } from "node:child_process";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { promisify } from "node:util";

import { describe, expect, it } from "vitest";

import { signedByTwilio } from "@/lib/twilio";

const TOKEN = "a-made-up-token";
/** Runs the command without .env.local; its output, whether or not it failed. */
const run = (args: string[], env: Record<string, string> = {}) =>
  promisify(execFile)(
    process.execPath,
    ["--import", "tsx", "cli/channels-send.ts", ...args],
    {
      env: {
        PATH: process.env.PATH,
        NODE_ENV: "test",
        DATABASE_URL: "memory://",
        ...env,
      },
    },
  ).then(
    ({ stdout }) => stdout,
    ({ stderr }: { stderr: string }) => stderr,
  );

describe("pnpm channels:send", () => {
  it("posts a message signed as Twilio signs it, and never prints the token", async () => {
    const seen: { url: string; body: string; signature: string }[] = [];
    const server = createServer((request, response) => {
      let body = "";
      request.on("data", (chunk) => (body += chunk));
      request.on("end", () => {
        const signature = String(request.headers["x-twilio-signature"]);
        seen.push({ url: request.url!, body, signature });
        response.end("<Response/>");
      });
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const app = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const output = await run(["whatsapp", "+15105550142", "Do you deliver?"], {
      APP_URL: app,
      TWILIO_AUTH_TOKEN: TOKEN,
    });
    server.close();

    expect(output).toContain("WorkBot took it");
    expect(output).not.toContain(TOKEN);
    const [{ url, body, signature }] = seen;
    const params = new URLSearchParams(body);
    expect(Object.fromEntries(params)).toMatchObject({
      From: "whatsapp:+15105550142",
      Body: "Do you deliver?",
    });
    expect(signedByTwilio(app + url, params, signature, TOKEN)).toBe(true);
  });

  it("sends nothing to another machine, for a real number or without a token", async () => {
    const send = ["sms", "+15105550142", "Hi"];
    const token = { TWILIO_AUTH_TOKEN: TOKEN };
    const [away, real, bare] = await Promise.all([
      run(send, { ...token, APP_URL: "https://workbot.example" }),
      run(["sms", "+15105551234", "Hi"], {
        ...token,
        APP_URL: "http://localhost:1",
      }),
      run(send),
    ]);
    expect(away).toContain("isn't this machine");
    expect(real).toContain("Usage:");
    expect(bare).toContain("TWILIO_AUTH_TOKEN isn't set");
  });
});
