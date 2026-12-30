import type { UIMessage } from "ai";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { Overview } from "@/app/admin/channels/_components/overview";
import { Transcript } from "@/app/admin/channels/_components/transcript";
import { linkCode, linkCommand, senderOf, setOptedOut } from "@/lib/channels";
import { query } from "@/lib/db";
import { addMessages, openConversation } from "@/lib/history";
import type { Role } from "@/lib/roles";

const caller = vi.hoisted(() => ({ role: "admin" as Role | undefined }));
vi.mock("@/lib/auth", async (original) => {
  const real = await original<typeof import("@/lib/auth")>();
  const { permits } = await import("@/lib/roles");
  return {
    ...real,
    requireUser: async (role: Role) => {
      if (!permits(caller.role, role)) throw new Error("forbidden");
    },
  };
});

const ANA = "5f0c2a1e-0000-4000-8000-000000000001";
const SLACK = "slack:C1:1700000000.000001";
const says = (id: string, text: string): UIMessage => ({
  id,
  role: "user",
  parts: [{ type: "text", text }],
});
const render = async (page: Promise<React.ReactNode>) =>
  renderToStaticMarkup(await page).replaceAll("<!-- -->", "");

beforeEach(async () => {
  caller.role = "admin";
  for (const table of ["channels", "link_codes", "conversations"]) {
    await query(`delete from ${table}`);
  }
  await openConversation("c1", ANA);
  await addMessages("c1", ANA, "web", [says("a", "Do you deliver?")]);
});

describe("the channels page", () => {
  it("lists the conversations a phone or Slack took part in, and none that stayed on the web", async () => {
    expect(await render(Overview())).toContain("No conversations yet.");

    await addMessages("c1", ANA, "whatsapp", [says("b", "And on Friday?")]);
    await openConversation(SLACK, SLACK);
    await addMessages(SLACK, SLACK, "slack", [says("c", "Hi")]);
    const page = await render(Overview());
    expect(page).toContain('href="/admin/channels/c1"');
    expect(page).toContain("A web visitor");
    expect(page).toContain("Web, WhatsApp");
    expect(page).toContain(
      'href="/admin/channels/slack%3AC1%3A1700000000.000001"',
    );
  });

  it("says who wrote, by the end of their number, and whether they can be answered", async () => {
    const phone = { channel: "whatsapp", address: "+15105550142" } as const;
    await senderOf(phone);
    let page = await render(Overview());
    expect(page).toContain("…0142");
    expect(page).not.toContain("5105550142");
    expect(page).toContain("Nobody");

    await linkCommand(phone, `link ${await linkCode(ANA, "c1")}`);
    await query("update channels set wrote_at = now() - interval '25 hours'");
    page = await render(Overview());
    expect(page).toContain("A web visitor");
    expect(page).toContain("By template: over 24 hours");
    await setOptedOut(phone, true);
    expect(await render(Overview())).toContain("No: they sent STOP");
  });

  it("names what each channel is missing", async () => {
    const page = await render(Overview());
    expect(page).toContain("TWILIO_AUTH_TOKEN");
    expect(page).toContain("numbers.sms in the customer&#x27;s file");
    expect(page).toContain("SLACK_SIGNING_SECRET");
    // The dev server runs the workflow here, without Inngest's keys.
    expect(page).not.toContain("INNGEST_SIGNING_KEY");
  });
});

describe("the transcript", () => {
  it("shows a conversation whole, with its tool calls and channels", async () => {
    await addMessages("c1", ANA, "whatsapp", [
      says("b", "And on Friday?"),
      {
        id: "b:reply",
        role: "assistant",
        parts: [
          {
            type: "tool-find",
            toolCallId: "t1",
            state: "output-available",
            input: { query: "delivery days" },
            output: "Monday to Friday",
          },
          { type: "text", text: "Yes, on Friday." },
        ],
      },
    ]);
    const page = await render(Transcript({ id: "c1" }));
    for (const text of [
      "Do you deliver?",
      "And on Friday?",
      "via WhatsApp",
      "delivery days",
      "Monday to Friday",
      "Yes, on Friday.",
    ]) {
      expect(page).toContain(text);
    }
  });

  it("opens a Slack thread by the id in its address", async () => {
    await openConversation(SLACK, SLACK);
    await addMessages(SLACK, SLACK, "slack", [says("c", "Hello from Slack")]);
    expect(
      await render(Transcript({ id: encodeURIComponent(SLACK) })),
    ).toContain("Hello from Slack");
  });

  it.each([
    ["that stayed on the web", "c1"],
    ["that doesn't exist", "c9"],
    ["with a broken address", "%"],
  ])("doesn't open one %s", async (_, id) => {
    await expect(Transcript({ id })).rejects.toThrow(/404|NOT_FOUND/);
  });

  it("is closed, as is the list, to anyone but an admin", async () => {
    await addMessages("c1", ANA, "sms", [says("b", "Hi")]);
    for (const role of [undefined, "viewer", "agent"] as const) {
      caller.role = role;
      await expect(Transcript({ id: "c1" })).rejects.toThrow("forbidden");
      await expect(Overview()).rejects.toThrow("forbidden");
    }
  });
});
