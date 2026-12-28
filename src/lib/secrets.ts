import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";

import { SECRETS_KEY, SECRETS_KEY_PREVIOUS } from "@/lib/env";

/**
 * Sealing for what must be stored and read back, such as a person's token:
 * AES-256-GCM under SECRETS_KEY. A copy of the database opens nothing without
 * the key. What only has to be compared, such as a WorkBot key, is hashed
 * instead (src/lib/auth.ts).
 */

const IV_BYTES = 12;
const TAG_BYTES = 16;

/** A secret as it is stored: the text, and which key sealed it. */
export type Sealed = { sealed: string; key: string };

/** Names a key without revealing it: the start of its SHA-256. */
const fingerprint = (key: Buffer) =>
  createHash("sha256").update(key).digest("hex").slice(0, 16);

const bytes = (key: string) => Buffer.from(key, "base64");

/** The key that seals; without one, nothing can be stored. */
function sealingKey(): Buffer {
  if (!SECRETS_KEY) throw new Error("SECRETS_KEY is not set.");
  return bytes(SECRETS_KEY);
}

/** Whether a secret was sealed with the current key, or needs a reseal. */
export const isCurrent = ({ key }: Pick<Sealed, "key">) =>
  key === fingerprint(sealingKey());

/**
 * Seals text for one owner. The owner isn't secret, but the seal covers it:
 * a row copied to another owner doesn't open there.
 */
export function seal(text: string, owner: string): Sealed {
  const key = sealingKey();
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv).setAAD(
    Buffer.from(owner),
  );
  const body = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return {
    sealed: Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64"),
    key: fingerprint(key),
  };
}

/**
 * Opens what seal made for the same owner, with the current key or, during a
 * rotation, the previous one. It throws when neither made it, and when the
 * row or its owner changed.
 */
export function open({ sealed, key: name }: Sealed, owner: string): string {
  const key = [SECRETS_KEY, SECRETS_KEY_PREVIOUS]
    .flatMap((value) => (value ? [bytes(value)] : []))
    .find((candidate) => fingerprint(candidate) === name);
  if (!key) throw new Error("No key here opens this secret.");
  const all = Buffer.from(sealed, "base64");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    key,
    all.subarray(0, IV_BYTES),
    { authTagLength: TAG_BYTES },
  )
    .setAAD(Buffer.from(owner))
    .setAuthTag(all.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
  return Buffer.concat([
    decipher.update(all.subarray(IV_BYTES + TAG_BYTES)),
    decipher.final(),
  ]).toString("utf8");
}
