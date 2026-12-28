/**
 * Personal data and secrets out of text that is about to be stored or logged,
 * such as an error that quotes what WorkBot sent. Each is replaced by a label.
 * The patterns know common formats, not every kind of personal data: a name
 * or a street address passes, and so does a phone number typed as bare
 * digits, which looks like an order number.
 */

/** Digits not joined to a longer number, id or word. */
const alone = (pattern: string) =>
  new RegExp(String.raw`(?<![\w-])${pattern}(?![\w-])`, "g");

/** The Luhn checksum every payment card's number passes. */
function passesLuhn(number: string): boolean {
  const digits = number.replace(/\D/g, "").split("").reverse().map(Number);
  const sum = digits.reduce((total, digit, i) => {
    const value = i % 2 === 1 ? digit * 2 : digit;
    return total + (value > 9 ? value - 9 : value);
  }, 0);
  return sum % 10 === 0;
}

// Every repeat has a limit, so a long input can't make a pattern slow.
const RULES: [RegExp, string | ((match: string) => string)][] = [
  // Secrets first: a key can hold what looks like something else.
  [/\bBearer\s+[\w.~+/=-]{8,4096}/gi, "Bearer [token]"],
  [/:\/\/[^\s:/@]{1,256}:[^\s/@]{1,256}@/g, "://[credentials]@"],
  [
    /\b(?:sk-|github_pat_|gh[opsur]_|wb_|pa-|ph[cx]_|signkey-)[\w-]{16,512}/g,
    "[key]",
  ],
  [/\beyJ[\w-]{8,4096}\.[\w-]{8,4096}\.[\w-]{8,4096}/g, "[token]"],
  [
    /[\w.!#$%&'*+/=?^`{|}~-]{1,64}@[a-z\d-]{1,63}(?:\.[a-z\d-]{1,63}){1,8}/gi,
    "[email]",
  ],
  [
    // Cards start with 22 to 69, which leaves out years and times in ms.
    alone(String.raw`(?:2[2-7]|[3-6]\d)(?:[ -]?\d){11,17}`),
    (match) => (passesLuhn(match) ? "[card]" : match),
  ],
  [alone(String.raw`\d{3}-\d{2}-\d{4}`), "[ssn]"],
  [
    alone(String.raw`(?:\+?1[ .-]?)?(?:\(\d{3}\) ?|\d{3}[ .-])\d{3}[ .-]\d{4}`),
    "[phone]",
  ],
  [/(?<![\w+])\+\d(?:[ .()-]{0,2}\d){7,14}(?![\w-])/g, "[phone]"],
];

/** The text with a label where each secret or piece of personal data was. */
export function redact(text: string): string {
  return RULES.reduce(
    (out, [pattern, label]) =>
      typeof label === "string"
        ? out.replace(pattern, label)
        : out.replace(pattern, label),
    text,
  );
}

/**
 * Logs an error that may quote a provider or what was sent to it: its stack
 * and its cause's message, redacted. The object itself isn't logged, since a
 * provider's error carries the whole request.
 */
export function logError(label: string, error: unknown): void {
  const text =
    error instanceof Error ? (error.stack ?? error.message) : String(error);
  const cause =
    error instanceof Error && error.cause instanceof Error
      ? `\nCaused by: ${error.cause.message}`
      : "";
  console.error(label, redact(text + cause));
}
