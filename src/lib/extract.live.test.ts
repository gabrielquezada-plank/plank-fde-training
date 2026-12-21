import { chromium } from "playwright-core";
import { describe, expect, it } from "vitest";

import { findBrowser } from "@/lib/browser-agent";
import { modelFor } from "@/lib/routing";
import { Email, Invoice, Letter } from "@/lib/document-model";
import { LIVE_PROVIDER } from "@/lib/env";
import { extract } from "@/lib/extract";

const INVOICE_HTML = `<html><body style="font-family:sans-serif;padding:40px">
<h1>Acme Supplies Co.</h1><p>120 Harbor Road, Oakland, CA</p>
<h2>Invoice INV-4471</h2>
<p>Issued: October 1, 2026<br>Due: October 31, 2026<br>Terms: Net 30</p>
<table border="1" cellpadding="6"><tr><th>Item</th><th>Qty</th><th>Unit</th><th>Amount</th></tr>
<tr><td>Steel shelving unit, 5 tier</td><td>4</td><td>$310.00</td><td>$1,240.00</td></tr>
<tr><td>Delivery and assembly</td><td>1</td><td>$180.00</td><td>$180.00</td></tr></table>
<p>Subtotal: $1,420.00<br>Tax: $131.35<br><b>Total due: USD 1,551.35</b></p></body></html>`;

const FORM_HTML = `<html><body style="font-family:sans-serif;padding:40px;width:700px">
<h1>Northwind Traders: Visitor sign-in</h1>
<table cellpadding="8" style="font-size:20px">
<tr><td>Visitor name</td><td style="border-bottom:1px solid #000">Tomás Reyes</td></tr>
<tr><td>Company</td><td style="border-bottom:1px solid #000">Harbor Logistics</td></tr>
<tr><td>Host</td><td style="border-bottom:1px solid #000">Priya Shah</td></tr>
<tr><td>Date</td><td style="border-bottom:1px solid #000">12 October 2026</td></tr>
<tr><td>Purpose</td><td style="border-bottom:1px solid #000">Site inspection</td></tr>
</table></body></html>`;

const DAMAGED_DELIVERY = `From: Priya Shah <priya@northwind.example>
To: orders@acme-supplies.example
Subject: Order 5521 arrived damaged

Hello,

Our order 5521 arrived this morning and 3 of the 8 office chairs are broken: cracked bases and a torn seat. We open the new office on Monday, so please send 3 replacements by Friday and arrange to collect the damaged ones.

Thanks,
Priya Shah
Office manager, Northwind Traders`;

// Extraction runs through the AI SDK, which the Claude Code CLI cannot stand
// in for, so this runs only on the API key, with Chrome to render the PDF and
// the image: pnpm test:live:api src/lib/extract.live.test.ts.
describe("extract live", () => {
  it.runIf(LIVE_PROVIDER === "anthropic" && findBrowser())(
    "reads an invoice PDF, a form image and the damaged-delivery email",
    async () => {
      const browser = await chromium.launch({
        ...findBrowser(),
        headless: true,
      });
      let pdf: Uint8Array;
      let png: Uint8Array;
      try {
        const page = await browser.newPage({
          viewport: { width: 800, height: 600 },
        });
        await page.setContent(INVOICE_HTML);
        pdf = new Uint8Array(await page.pdf({ format: "A4" }));
        await page.setContent(FORM_HTML);
        png = new Uint8Array(await page.screenshot({ fullPage: true }));
      } finally {
        await browser.close();
      }
      const model = modelFor("extract");

      const invoice = await extract(
        { kind: "file", data: pdf, mediaType: "application/pdf" },
        Invoice,
        model,
      );
      console.log(invoice);
      expect(invoice.data.vendor.name).toMatch(/Acme Supplies/);
      expect(invoice.data.number).toBe("INV-4471");
      expect(invoice.data.due).toBe("2026-10-31");
      expect(invoice.data.total).toBeCloseTo(1551.35, 2);

      const form = await extract(
        { kind: "file", data: png, mediaType: "image/png" },
        Letter,
        model,
      );
      console.log(form);
      expect(form.data.fields.map((f) => f.value).join(" ")).toContain(
        "Tomás Reyes",
      );

      const email = await extract(
        { kind: "text", text: DAMAGED_DELIVERY },
        Email,
        model,
      );
      console.log(email);
      expect(email.data.intent).toBe("complaint");
      expect(email.data.urgency).toBe("high");
    },
  );
});
