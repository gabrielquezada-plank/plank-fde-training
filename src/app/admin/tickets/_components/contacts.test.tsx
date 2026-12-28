import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { Contacts } from "@/app/admin/tickets/_components/contacts";
import { query } from "@/lib/db";
import { fromLogin, upsertContact } from "@/lib/unified";

vi.mock("@/lib/auth", async () =>
  (await import("@/lib/fixtures/signed-in")).signedIn(),
);

beforeEach(async () => {
  await query("delete from contacts");
});

describe("Contacts", () => {
  it("says so when there are none", async () => {
    expect(renderToStaticMarkup(await Contacts())).toContain(
      "No contacts yet.",
    );
  });

  it("shows each contact with the rules that changed it", async () => {
    await upsertContact({
      id: "document#dana@brightline-retail.example",
      source: "document",
      key: "dana@brightline-retail.example",
      name: "Dana Whitfield",
      email: "dana@brightline-retail.example",
      phone: "(510) 555-0142",
      company: null,
      raw: {},
    });
    await upsertContact(fromLogin("lee"));

    const html = renderToStaticMarkup(await Contacts());

    expect(html).toContain("Brightline Retail");
    expect(html).toContain("+15105550142");
    expect(html).toContain("phone-e164");
    expect(html).toContain("company-from-email");
    expect(html).toContain("from tickets");
    expect(html).toContain("phone: (510) 555-0142 → +15105550142");
  });
});
