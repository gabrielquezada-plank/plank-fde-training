import { z } from "zod";

import { query } from "@/lib/db";
import { customer } from "@/lib/customer";
import type {
  Contract,
  Email,
  Invoice,
  Kind,
  Letter,
} from "@/lib/document-model";
import type { WorkRequest } from "@/lib/request-model";
import { applyRules } from "@/lib/rules";

/**
 * One shape per concept, whatever system a record comes from. Each source has
 * a mapping here, and the provider's record stays whole in raw; a field only
 * one provider has stays in raw until a second one needs it. The upserts run
 * the rules (content/rules.rules, then the customer's) and keep what they changed in applied.
 */

/** A ticket, from GitHub or a WorkBot request. Its id is source#key. */
export type Ticket = {
  id: string;
  source: "github" | "workbot";
  key: string;
  title: string;
  body: string;
  state: "open" | "closed";
  assignee: string | null;
  labels: string[];
  team: string | null;
  link: string;
  updatedAt: string;
  raw: unknown;
};

/**
 * A person or business WorkBot has seen: a login on a ticket, or a
 * document's sender. The source is in the id, so a login and a sender with
 * the same key never merge.
 */
export type Contact = {
  id: string;
  source: "github" | "document";
  key: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  company: string | null;
  raw: unknown;
};

/** A name, or an object that carries it: GitHub sends both. */
const Named = z.union([
  z.string(),
  z.object({ name: z.string() }).transform((label) => label.name),
]);
const Login = z.union([
  z.string(),
  z.object({ login: z.string() }).transform((user) => user.login),
]);

/**
 * An issue as GitHub's MCP server lists it or as a webhook delivers it. The
 * list omits empty labels and assignees and gives names; a delivery sends []
 * and objects, its state in lower case, and html_url.
 */
export const GitHubIssue = z.object({
  number: z.number().int().positive(),
  title: z.string(),
  body: z
    .string()
    .nullish()
    .transform((body) => body ?? ""),
  state: z
    .string()
    .transform((s) => s.toLowerCase())
    .pipe(z.enum(["open", "closed"])),
  labels: z.array(Named).default([]),
  assignees: z.array(Login).default([]),
  user: Login.nullish(),
  updated_at: z.iso.datetime({ offset: true }),
  html_url: z.url().optional(),
});

/** A GitHub issue of owner/repo in the one shape. */
export function fromIssue(raw: unknown, repository: string): Ticket {
  const issue = GitHubIssue.parse(raw);
  const key = `${repository}#${issue.number}`;
  return {
    id: `github#${key}`,
    source: "github",
    key,
    title: issue.title,
    body: issue.body,
    state: issue.state,
    assignee: issue.assignees[0] ?? null,
    labels: issue.labels,
    team: null,
    link:
      issue.html_url ??
      `https://github.com/${repository}/issues/${issue.number}`,
    updatedAt: new Date(issue.updated_at).toISOString(),
    raw,
  };
}

/** The logins on an issue: its author and its assignees, once each. */
export function issueLogins(raw: unknown): string[] {
  const issue = GitHubIssue.parse(raw);
  return [...new Set([issue.user, ...issue.assignees].filter((l) => l))].map(
    String,
  );
}

/** A GitHub login as a contact. */
export function fromLogin(login: string): Contact {
  return {
    id: `github#${login}`,
    source: "github",
    key: login,
    name: login,
    email: null,
    phone: null,
    company: null,
    raw: { login },
  };
}

/** A WorkBot request: its team is already set, so no rule routes it. */
export function fromRequest(request: WorkRequest): Ticket {
  return {
    id: `workbot#${request.id}`,
    source: "workbot",
    key: request.id,
    title: request.title,
    body: request.details,
    state: request.status === "done" ? "closed" : "open",
    assignee: null,
    labels: [],
    team: request.team,
    link: `/requests/${request.id}`,
    updatedAt: request.createdAt,
    raw: request,
  };
}

/** "Name <address>" or a bare address, as an email's From reads. */
function parseFrom(from: string): {
  name: string | null;
  email: string | null;
} {
  const address = from.match(/[^\s<>"]+@[^\s<>"]+\.[^\s<>"]+/)?.[0] ?? null;
  const name = from
    .replace(/<[^>]*>/, "")
    .replace(address ?? "", "")
    .replace(/["()]/g, "")
    .trim();
  return { name: name || null, email: address };
}

/** The value of the first form field whose label matches. */
function field(letter: Letter, label: RegExp): string | null {
  const value = letter.fields.find((f) => label.test(f.label))?.value.trim();
  return value || null;
}

/**
 * The contact a document names: an invoice's vendor, an email's sender, a
 * letter's writer with the fields its form carries. A job posting names
 * nobody to reach. Keyed by the email, lower-cased, when there is one, so a
 * sender seen twice is one contact; otherwise by the document.
 */
export function fromDocument(document: {
  id: string;
  type: Kind;
  data: unknown;
}): Contact | null {
  const found = ((): Omit<Contact, "id" | "source" | "key" | "raw"> | null => {
    switch (document.type) {
      case "invoice": {
        const { vendor } = document.data as Invoice;
        return {
          name: vendor.name,
          email: vendor.email,
          phone: vendor.phone,
          company: vendor.name,
        };
      }
      case "email": {
        const { from } = document.data as Email;
        return { ...parseFrom(from), phone: null, company: null };
      }
      case "letter": {
        const letter = document.data as Letter;
        return {
          name: letter.from,
          email: field(letter, /e-?mail/i),
          phone: field(letter, /phone|tel/i),
          company: field(letter, /company|organi[sz]ation|business/i),
        };
      }
      case "job":
        return null;
      case "contract": {
        // The other party, when it's clear which one is the customer.
        const { parties } = document.data as Contract;
        const ours = (name: string) =>
          name.toLowerCase().includes(customer.name.toLowerCase());
        const others = parties.filter(({ name }) => !ours(name));
        if (others.length !== 1 || parties.length !== 2) return null;
        const [{ name }] = others;
        return { name, email: null, phone: null, company: name };
      }
    }
  })();
  if (!found) return null;
  const email = found.email?.toLowerCase() ?? null;
  const key = email ?? document.id;
  return {
    id: `document#${key}`,
    source: "document",
    key,
    ...found,
    email,
    raw: document.data,
  };
}

/**
 * Stores a ticket after its rules. A version older than the stored row's is
 * dropped, so an old delivery loses to a newer pull; the same version again
 * writes the same row. Returns whether the row was written.
 */
export async function upsertTicket(input: Ticket): Promise<boolean> {
  const { record: ticket, changes: applied } = applyRules("ticket", input);
  const rows = await query(
    `insert into tickets (id, source, key, title, body, state, assignee,
       labels, team, link, raw, applied, updated_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8::text::jsonb, $9, $10,
       $11::text::jsonb, $12::text::jsonb, $13)
     on conflict (tenant, id) do update set
       title = excluded.title, body = excluded.body, state = excluded.state,
       assignee = excluded.assignee, labels = excluded.labels,
       team = excluded.team, link = excluded.link, raw = excluded.raw,
       applied = excluded.applied, updated_at = excluded.updated_at
     where tickets.updated_at <= excluded.updated_at
     returning id`,
    [
      ticket.id,
      ticket.source,
      ticket.key,
      ticket.title,
      ticket.body,
      ticket.state,
      ticket.assignee,
      JSON.stringify(ticket.labels),
      ticket.team,
      ticket.link,
      JSON.stringify(ticket.raw),
      JSON.stringify(applied),
      ticket.updatedAt,
    ],
  );
  return rows.length > 0;
}

/**
 * Stores a contact after its rules. A contact seen again fills the fields
 * its row lacks from the new sighting and keeps the rest, the first record
 * in raw included, so a company derived from a domain stays even when a
 * later record names it. The audit keeps the entries that set the stored
 * values: the new sighting's join only for the fields it fills.
 */
export async function upsertContact(input: Contact): Promise<void> {
  const { record: contact, changes } = applyRules("contact", input);
  await query(
    `insert into contacts (id, source, key, name, email, phone, company, raw,
       applied)
     values ($1, $2, $3, $4, $5, $6, $7, $8::text::jsonb, $9::text::jsonb)
     on conflict (tenant, id) do update set
       name = coalesce(contacts.name, excluded.name),
       email = coalesce(contacts.email, excluded.email),
       phone = coalesce(contacts.phone, excluded.phone),
       company = coalesce(contacts.company, excluded.company),
       applied = contacts.applied || coalesce((
         select jsonb_agg(change) from jsonb_array_elements(excluded.applied) change
         where to_jsonb(contacts) ->> (change ->> 'field') is null), '[]'),
       updated_at = now()`,
    [
      contact.id,
      contact.source,
      contact.key,
      contact.name,
      contact.email,
      contact.phone,
      contact.company,
      JSON.stringify(contact.raw),
      JSON.stringify(changes),
    ],
  );
}

/** How a ticket is named on screen: #164 for an issue, else its source. */
export const ticketRef = (ticket: Pick<Ticket, "source" | "key">) =>
  ticket.source === "github" ? `#${ticket.key.split("#").at(-1)}` : "request";
