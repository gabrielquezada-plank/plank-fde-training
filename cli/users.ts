// pnpm users: the people and services that may use WorkBot, and their keys,
// in the database that DATABASE_URL names, for the customer CUSTOMER names.
// The first admin is made here, since /admin/users needs an admin.

import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { text } from "node:stream/consumers";
import { parseArgs } from "node:util";

import { createUser, issueKey, listUsers, revokeKey } from "@/lib/auth";
import {
  connections,
  GitHubToken,
  resealTokens,
  revokeToken,
  saveToken,
} from "@/lib/credentials";
import { CUSTOMER, SECRETS_KEY } from "@/lib/env";
import { NewUser, permits } from "@/lib/roles";

const USAGE = `Usage:
  pnpm users                                    everyone, with their live keys
  pnpm users add "<name>" [--role viewer|agent|admin] [--service]
  pnpm users key "<name>"                       another key for someone
  pnpm users revoke "<name>" <last 4>           end one of their keys
  pnpm users connect "<name>"                   keep their GitHub token, asked for
                                                or piped in, never an argument
  pnpm users disconnect "<name>"                delete that token
  pnpm users reseal                             move every token to SECRETS_KEY`;

async function named(name: string) {
  const user = (await listUsers()).find((u) => u.name === name);
  if (!user) throw new Error(`There is no user named ${name}.`);
  return user;
}

const show = (name: string, key: string) =>
  console.log(
    `The key of ${name}, shown once. Keep it like a password:\n${key}`,
  );

/** A secret, typed without showing it, or piped in. */
async function readSecret(prompt: string): Promise<string> {
  if (!process.stdin.isTTY) return text(process.stdin);
  process.stdout.write(prompt);
  const hidden = new Writable({ write: (_chunk, _encoding, done) => done() });
  const lines = createInterface({
    input: process.stdin,
    output: hidden,
    terminal: true,
  });
  try {
    return await lines.question("");
  } finally {
    lines.close();
    process.stdout.write("\n");
  }
}

// A function, not top-level await: tsx compiles this file to CommonJS.
async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      role: { type: "string", default: "viewer" },
      service: { type: "boolean", default: false },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) return console.log(USAGE);
  const [command, name, last4] = positionals;

  if (!command) {
    const [users, github] = await Promise.all([
      listUsers(),
      connections("github"),
    ]);
    console.log(`${users.length} user(s) of ${CUSTOMER}`);
    for (const { id, name, kind, role, keys } of users) {
      const ends = keys.map((key) => `…${key.last4}`).join(" ") || "no key";
      console.log(
        `  ${name} (${kind}, ${role}): ${ends}${github.has(id) ? ", GitHub connected" : ""}`,
      );
    }
  } else if (command === "add" && name) {
    const input = NewUser.safeParse({
      name,
      role: values.role,
      kind: values.service ? "service" : "person",
    });
    if (!input.success) throw new Error(input.error.issues[0].message);
    const user = await createUser(input.data);
    console.log(
      `Added ${user.name} (${user.kind}, ${user.role}) to ${CUSTOMER}.`,
    );
    show(user.name, await issueKey(user.id));
  } else if (command === "key" && name) {
    const user = await named(name);
    show(user.name, await issueKey(user.id));
  } else if (command === "revoke" && name && last4) {
    const user = await named(name);
    const keys = user.keys.filter((key) => key.last4 === last4);
    if (keys.length !== 1) {
      throw new Error(
        `${name} has ${keys.length} live keys ending in ${last4}.`,
      );
    }
    await revokeKey(keys[0].id);
    console.log(`Revoked the key of ${name} ending in ${last4}.`);
  } else if (command === "connect" && name) {
    if (!SECRETS_KEY) throw new Error("Set SECRETS_KEY to keep a token.");
    const user = await named(name);
    if (!permits(user.role, "agent")) {
      throw new Error(`${name} is a viewer, who writes no tickets.`);
    }
    const token = GitHubToken.safeParse(
      await readSecret(`GitHub token of ${name} (not shown): `),
    );
    if (!token.success) throw new Error(token.error.issues[0].message);
    await saveToken(user.id, "github", token.data);
    console.log(`Connected GitHub for ${name}.`);
  } else if (command === "disconnect" && name) {
    const user = await named(name);
    console.log(
      (await revokeToken(user.id, "github"))
        ? `Deleted the GitHub token of ${name}. It works elsewhere until they delete it on GitHub.`
        : `${name} has no GitHub token here.`,
    );
  } else if (command === "reseal") {
    const { moved, unopened } = await resealTokens();
    console.log(`Moved ${moved} token(s) to the current SECRETS_KEY.`);
    if (unopened > 0) {
      throw new Error(
        `${unopened} token(s) were sealed with a key that isn't set here. Set it as SECRETS_KEY_PREVIOUS and run this again.`,
      );
    }
  } else {
    throw new Error(USAGE);
  }
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  },
);
