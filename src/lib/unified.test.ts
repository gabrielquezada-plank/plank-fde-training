import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { beforeEach, describe, expect, it } from "vitest";

import { query } from "@/lib/db";
import { SCHEMA } from "@/lib/schema";
import { findContacts, listTickets } from "@/lib/tickets";
import {
  fromDocument,
  fromIssue,
  fromLogin,
  fromRequest,
  upsertContact,
  upsertTicket,
} from "@/lib/unified";

const REPO = "fieldstone/tickets";

/** Issue 164 as GitHub's MCP server lists it: names, an upper-case state. */
const listed = {
  number: 164,
  title: "Loading dock light out",
  body: "Night crew working in the dark.",
  state: "OPEN",
  labels: ["operations"],
  assignees: ["dana"],
  user: "lee",
  updated_at: "2026-12-22T14:21:32Z",
};

/** The same issue as a webhook delivers it: objects, lower case, html_url. */
const delivered = {
  number: 164,
  title: "Loading dock light out",
  body: "Night crew working in the dark.",
  state: "open",
  labels: [{ id: 7, name: "operations", color: "ededed" }],
  assignees: [{ login: "dana", id: 1 }],
  user: { login: "lee", id: 2 },
  updated_at: "2026-12-22T14:21:32Z",
  html_url: `https://github.com/${REPO}/issues/164`,
};

/** A mapped record without the provider's own record. */
const withoutRaw = <T extends { raw: unknown }>(record: T): Omit<T, "raw"> => {
  const rest: Partial<T> = { ...record };
  delete rest.raw;
  return rest as Omit<T, "raw">;
};

beforeEach(async () => {
  await query("delete from tickets");
  await query("delete from contacts");
});

describe("fromIssue", () => {
  it("maps a listed issue and a delivered one to the same ticket", () => {
    const fromList = fromIssue(listed, REPO);
    const fromDelivery = fromIssue(delivered, REPO);

    expect(withoutRaw(fromList)).toEqual(withoutRaw(fromDelivery));
    expect(withoutRaw(fromList)).toEqual({
      id: `github#${REPO}#164`,
      source: "github",
      key: `${REPO}#164`,
      title: "Loading dock light out",
      body: "Night crew working in the dark.",
      state: "open",
      assignee: "dana",
      labels: ["operations"],
      team: null,
      link: `https://github.com/${REPO}/issues/164`,
      updatedAt: "2026-12-22T14:21:32.000Z",
    });
    expect(fromDelivery.raw).toBe(delivered);
  });

  it("reads a listed issue that omits empty labels, assignees and body", () => {
    const { labels, assignees, body, ...bare } = listed;
    void labels;
    void assignees;
    void body;

    expect(fromIssue(bare, REPO)).toMatchObject({
      labels: [],
      assignee: null,
      body: "",
    });
  });

  it("refuses an issue with no number or an unknown state", () => {
    expect(() => fromIssue({ ...listed, number: undefined }, REPO)).toThrow();
    expect(() => fromIssue({ ...listed, state: "MERGED" }, REPO)).toThrow();
  });

  it("makes one row of the same issue, listed or delivered", async () => {
    await upsertTicket(fromIssue(listed, REPO));
    await upsertTicket(fromIssue(delivered, REPO));

    expect(await listTickets()).toHaveLength(1);
  });
});

describe("fromRequest", () => {
  it("maps a request with the team it was filed to, and no rule", async () => {
    const ticket = fromRequest({
      id: "6f1c1f9e-2b4e-4b7a-9c39-0d2f4f2d6a10",
      title: "Short delivery on INV-48213",
      details: "Two cartons missing.",
      team: "finance",
      priority: "normal",
      status: "done",
      createdAt: "2026-12-22T14:16:50.000Z",
    });

    expect(withoutRaw(ticket)).toEqual({
      id: "workbot#6f1c1f9e-2b4e-4b7a-9c39-0d2f4f2d6a10",
      source: "workbot",
      key: "6f1c1f9e-2b4e-4b7a-9c39-0d2f4f2d6a10",
      title: "Short delivery on INV-48213",
      body: "Two cartons missing.",
      state: "closed",
      assignee: null,
      labels: [],
      team: "finance",
      link: "/requests/6f1c1f9e-2b4e-4b7a-9c39-0d2f4f2d6a10",
      updatedAt: "2026-12-22T14:16:50.000Z",
    });
    await upsertTicket(ticket);
    expect((await listTickets())[0]).toMatchObject({
      team: "finance",
      applied: [],
    });
  });
});

describe("fromDocument", () => {
  const id = "0b9d6a52-5f1e-4c55-8f53-6a1c3f0e9b21";

  it("takes an invoice's vendor, keyed by its email in lower case", () => {
    expect(
      fromDocument({
        id,
        type: "invoice",
        data: {
          vendor: {
            name: "Tamarack Fleet Services LLC",
            address: null,
            email: "Billing@TamarackFleet.example",
            phone: "(510) 555-0142",
          },
        },
      }),
    ).toMatchObject({
      id: "document#billing@tamarackfleet.example",
      source: "document",
      key: "billing@tamarackfleet.example",
      name: "Tamarack Fleet Services LLC",
      email: "billing@tamarackfleet.example",
      phone: "(510) 555-0142",
      company: "Tamarack Fleet Services LLC",
    });
  });

  it("takes an email's From, name and address", () => {
    expect(
      fromDocument({
        id,
        type: "email",
        data: { from: "Dana Whitfield <dana@brightline-retail.example>" },
      }),
    ).toMatchObject({
      key: "dana@brightline-retail.example",
      name: "Dana Whitfield",
      email: "dana@brightline-retail.example",
      phone: null,
      company: null,
    });
  });

  it("takes a letter's writer and the fields its form carries, keyed by the document without an email", () => {
    expect(
      fromDocument({
        id,
        type: "letter",
        data: {
          from: "Inspector R. Alvarez, Oakland Fire Department",
          fields: [
            { label: "Phone", value: "510 555 0187" },
            { label: "Organization", value: "Oakland Fire Department" },
            { label: "Visitor name", value: "Sam" },
          ],
        },
      }),
    ).toMatchObject({
      id: `document#${id}`,
      key: id,
      name: "Inspector R. Alvarez, Oakland Fire Department",
      email: null,
      phone: "510 555 0187",
      company: "Oakland Fire Department",
    });
  });

  it("takes a contract's other party, and nobody when it isn't clear", () => {
    const contact = (...names: string[]) =>
      fromDocument({
        id,
        type: "contract",
        data: { parties: names.map((name) => ({ name, role: null })) },
      });
    expect(
      contact("Fieldstone Supply, Inc.", "Routewise Telematics, Inc."),
    ).toMatchObject({
      key: id,
      name: "Routewise Telematics, Inc.",
      company: "Routewise Telematics, Inc.",
    });
    expect(contact("Alder Print", "Routewise Telematics")).toBeNull();
    expect(contact("Fieldstone Supply", "Alder Print", "Routewise")).toBeNull();
  });

  it("maps a job posting to nobody", () => {
    expect(
      fromDocument({ id, type: "job", data: { title: "Driver" } }),
    ).toBeNull();
  });
});

describe("upsertContact", () => {
  it("keeps a sender seen twice as one row, filling only what it lacked", async () => {
    const first = fromDocument({
      id: "a1b2c3d4-0000-4000-8000-000000000001",
      type: "email",
      data: { from: "billing@tamarackfleet.example" },
    })!;
    const second = fromDocument({
      id: "a1b2c3d4-0000-4000-8000-000000000002",
      type: "invoice",
      data: {
        vendor: {
          name: "Tamarack Fleet Services LLC",
          address: null,
          email: "BILLING@tamarackfleet.example",
          phone: "(510) 555-0142",
        },
      },
    })!;

    await upsertContact(first);
    await upsertContact(second);

    const rows = await findContacts("tamarack");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      name: "Tamarack Fleet Services LLC",
      email: "billing@tamarackfleet.example",
      phone: "+15105550142",
      // The first sighting's company, derived from the domain, stays: the
      // upsert keeps what the row already has.
      company: "Tamarackfleet",
      raw: { from: "billing@tamarackfleet.example" },
      applied: [
        {
          rule: "company-from-email",
          field: "company",
          from: null,
          to: "Tamarackfleet",
        },
        // The phone came with the second sighting, so its rule joins.
        {
          rule: "phone-e164",
          field: "phone",
          from: "(510) 555-0142",
          to: "+15105550142",
        },
      ],
    });
  });

  it("finds a contact by a phone typed differently from its document", async () => {
    await upsertContact(
      fromDocument({
        id: "a1b2c3d4-0000-4000-8000-000000000003",
        type: "invoice",
        data: {
          vendor: {
            name: "Tamarack Fleet Services LLC",
            address: null,
            email: null,
            phone: "(510) 555-0142",
          },
        },
      })!,
    );

    for (const typed of ["510.555.0142", "510 555 0142", "+1 510-555-0142"])
      expect((await findContacts(typed)).map((c) => c.phone)).toEqual([
        "+15105550142",
      ]);
    expect(await findContacts("510 555 9999")).toEqual([]);
  });

  it("never merges a login with a sender of the same key", async () => {
    await upsertContact(fromLogin("dana"));
    await upsertContact({
      ...fromLogin("dana"),
      id: "document#dana",
      source: "document",
    });

    expect(await findContacts("dana")).toHaveLength(2);
  });
});

describe("upsertTicket", () => {
  it("stores the team the rules gave it, with the rule", async () => {
    await upsertTicket(fromIssue(listed, REPO));

    expect((await listTickets())[0]).toMatchObject({
      team: "operations",
      applied: [
        {
          rule: "label-operations",
          field: "team",
          from: null,
          to: "operations",
        },
      ],
    });
  });

  it("drops a version older than the row's, and changes nothing on the same one twice", async () => {
    const newer = {
      ...listed,
      title: "Fixed",
      updated_at: "2026-12-22T15:00:00Z",
    };
    expect(await upsertTicket(fromIssue(newer, REPO))).toBe(true);

    expect(await upsertTicket(fromIssue(listed, REPO))).toBe(false);
    expect(await upsertTicket(fromIssue(newer, REPO))).toBe(true);

    const [row] = await listTickets();
    expect(row).toMatchObject({
      title: "Fixed",
      updatedAt: "2026-12-22T15:00:00.000Z",
    });
  });
});

describe("the migration", () => {
  it("re-keys Day 27's rows under their source and drops the number, once", async () => {
    const db = new PGlite("memory://", { extensions: { vector } });
    await db.query("select set_config('app.tenant', 'acme', false)");
    // The table as Day 27 made it, with a row in it.
    const day27 = SCHEMA.findIndex((s) =>
      s.includes("table if not exists tickets"),
    );
    for (const statement of SCHEMA.slice(0, day27 + 1))
      await db.query(statement);
    // And one already under its new id, which wins over its old copy.
    await db.query(
      `insert into tickets (id, source, number, title, body, state, link, updated_at)
       values ('github#acme/t#4', 'github', 4, 'New', '', 'open', 'x', now()),
              ('acme/t#4', 'github', 4, 'Old', '', 'open', 'x', now())`,
    );
    await db.query(
      `insert into tickets (id, source, number, title, body, state, link, updated_at)
       values ('acme/t#3', 'github', 3, 'Invoice paid twice', '', 'open',
               'https://github.com/acme/t/issues/3', now())`,
    );

    for (const run of [1, 2]) {
      void run;
      for (const statement of SCHEMA) await db.query(statement);
    }

    const { rows } = await db.query<{ id: string; title: string }>(
      "select id, title from tickets order by id",
    );
    expect(rows).toEqual([
      { id: "github#acme/t#3", title: "Invoice paid twice" },
      { id: "github#acme/t#4", title: "New" },
    ]);
    const { rows: columns } = await db.query(
      `select 1 from information_schema.columns
       where table_name = 'tickets' and column_name = 'number'`,
    );
    expect(columns).toEqual([]);
    await db.close();
  });
});
