// pnpm users: the people and services that may use WorkBot, and their keys,
// in the database that DATABASE_URL names, for the customer CUSTOMER names.
// The first admin is made here, since /admin/users needs an admin.

import { parseArgs } from "node:util";

import { createUser, issueKey, listUsers, revokeKey } from "@/lib/auth";
import { CUSTOMER } from "@/lib/env";
import { NewUser } from "@/lib/roles";

const USAGE = `Usage:
  pnpm users                                    everyone, with their live keys
  pnpm users add "<name>" [--role viewer|agent|admin] [--service]
  pnpm users key "<name>"                       another key for someone
  pnpm users revoke "<name>" <last 4>           end one of their keys`;

async function named(name: string) {
  const user = (await listUsers()).find((u) => u.name === name);
  if (!user) throw new Error(`There is no user named ${name}.`);
  return user;
}

const show = (name: string, key: string) =>
  console.log(
    `The key of ${name}, shown once. Keep it like a password:\n${key}`,
  );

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
    const users = await listUsers();
    console.log(`${users.length} user(s) of ${CUSTOMER}`);
    for (const { name, kind, role, keys } of users) {
      const ends = keys.map((key) => `…${key.last4}`).join(" ") || "no key";
      console.log(`  ${name} (${kind}, ${role}): ${ends}`);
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
