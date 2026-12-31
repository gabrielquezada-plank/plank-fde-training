// The only module that reads process.env. Each variable is checked when this
// module loads, and the rest of the app imports the typed values from here.

const vercelEnvironments = ["production", "preview", "development"] as const;

type VercelEnv = (typeof vercelEnvironments)[number];

function readVercelEnv(): VercelEnv | undefined {
  const value = process.env.VERCEL_ENV;
  if (value === undefined || value === "") return undefined;
  if (!(vercelEnvironments as readonly string[]).includes(value)) {
    throw new Error(
      `VERCEL_ENV must be one of ${vercelEnvironments.join(", ")}; got "${value}"`,
    );
  }
  return value as VercelEnv;
}

function readOptional(name: string): string | undefined {
  const value = process.env[name];
  return value === undefined || value === "" ? undefined : value;
}

/** Set by Vercel on every deployment; undefined on your machine. */
export const VERCEL_ENV = readVercelEnv();

/** Full SHA of the deployed commit, set by Vercel; undefined on your machine. */
export const VERCEL_GIT_COMMIT_SHA = readOptional("VERCEL_GIT_COMMIT_SHA");

function readDatabaseUrl(): string | undefined {
  const value = readOptional("DATABASE_URL");
  if (value === undefined) return undefined;
  if (!/^(postgres|postgresql):\/\//.test(value) && value !== "memory://") {
    throw new Error(
      'DATABASE_URL must start with postgres:// or postgresql://, or be "memory://"',
    );
  }
  return value;
}

/**
 * Where requests are stored. A postgres:// URL connects to that server;
 * memory:// holds an embedded database in memory, for tests; unset opens an
 * embedded database in .data/pg.
 */
export const DATABASE_URL = readDatabaseUrl();

/**
 * PostHog's project API key (starts with phc_). It is safe to expose, but the
 * app only uses it on the server. Unset turns analytics off.
 */
export const POSTHOG_KEY = readOptional("POSTHOG_KEY");

function readPosthogHost(): string {
  const value = readOptional("POSTHOG_HOST") ?? "https://us.i.posthog.com";
  if (!/^https?:\/\//.test(value)) {
    throw new Error("POSTHOG_HOST must be an http:// or https:// URL");
  }
  return value.replace(/\/+$/, "");
}

/** PostHog's ingestion host: US cloud unless set, such as the EU one. */
export const POSTHOG_HOST = readPosthogHost();

function readPosthogProjectId(): string | undefined {
  const value = readOptional("POSTHOG_PROJECT_ID");
  if (value !== undefined && !/^\d+$/.test(value)) {
    throw new Error("POSTHOG_PROJECT_ID must be the project's number");
  }
  return value;
}

/** PostHog's project number, for the PostHog MCP server's API calls. */
export const POSTHOG_PROJECT_ID = readPosthogProjectId();

/**
 * A PostHog personal API key (starts with phx_), for the PostHog MCP server.
 * It can read the project's data: keep it in .env.local, never in the repo.
 */
export const POSTHOG_PERSONAL_KEY = readOptional("POSTHOG_PERSONAL_KEY");

function readPosthogApiHost(): string {
  const value = readOptional("POSTHOG_API_HOST") ?? "https://us.posthog.com";
  if (!/^https?:\/\//.test(value)) {
    throw new Error("POSTHOG_API_HOST must be an http:// or https:// URL");
  }
  return value.replace(/\/+$/, "");
}

/** PostHog's API host, which differs from the ingestion host: US unless set. */
export const POSTHOG_API_HOST = readPosthogApiHost();

/**
 * The Anthropic API key. Optional at startup: without it, the provider fails
 * at its first request, where the error can be shown. Keep it in .env.local,
 * never in the repo.
 */
export const ANTHROPIC_API_KEY = readOptional("ANTHROPIC_API_KEY");

/**
 * Which provider the live tests use: "claude-cli" (the default, on the Claude
 * Code subscription) or "anthropic" (the API key, which costs money).
 */
export const LIVE_PROVIDER = readOptional("LIVE_PROVIDER") || "claude-cli";

/**
 * The environment for a `claude` subprocess, without ANTHROPIC_API_KEY, so the
 * CLI signs in with the Claude Code subscription instead of billing the key.
 */
export function claudeCliEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  delete env.ANTHROPIC_API_KEY;
  return env;
}

/**
 * A Brave Search API key. Optional: without it, the tool registry leaves out
 * web_search. Keep it in .env.local, never in the repo.
 */
export const BRAVE_SEARCH_KEY = readOptional("BRAVE_SEARCH_KEY");

/**
 * A Voyage AI API key, for embedding the knowledge base. Optional: without
 * it, knowledge search matches words only. Keep it in .env.local.
 */
export const VOYAGE_API_KEY = readOptional("VOYAGE_API_KEY");

/**
 * A fine-grained GitHub token for the tickets' repository, with Issues read
 * and write. Optional: without it and GITHUB_REPO, tickets are off. Keep it in
 * .env.local, never print it.
 */
export const GITHUB_TOKEN = readOptional("GITHUB_TOKEN");

function readGithubRepo(): string | undefined {
  const value = readOptional("GITHUB_REPO");
  if (value !== undefined && !/^[\w.-]+\/[\w.-]+$/.test(value)) {
    throw new Error(`GITHUB_REPO must be owner/name; got "${value}"`);
  }
  return value;
}

/** The repository that holds the tickets, as owner/name. Optional. */
export const GITHUB_REPO = readGithubRepo();

/** 32 random bytes in base64. The error never shows the value. */
function secretsKey(name: string, value: string | undefined) {
  if (value !== undefined && Buffer.from(value, "base64").length !== 32) {
    throw new Error(
      `${name} must be 32 bytes in base64: make one with openssl rand -base64 32`,
    );
  }
  return value;
}

/**
 * Seals the tokens people connect (src/lib/secrets.ts). Optional: without it
 * nobody can connect one. Losing it loses the tokens, and people connect
 * again. Keep it in .env.local, never print it.
 */
export const SECRETS_KEY = secretsKey(
  "SECRETS_KEY",
  readOptional("SECRETS_KEY"),
);
/** The key before it, only during a rotation: it opens, and never seals. */
export const SECRETS_KEY_PREVIOUS = secretsKey(
  "SECRETS_KEY_PREVIOUS",
  readOptional("SECRETS_KEY_PREVIOUS"),
);

/**
 * The secret GitHub signs each webhook delivery with. Optional: without it,
 * /api/webhooks/github answers 503 and accepts nothing. Never print it.
 */
export const GITHUB_WEBHOOK_SECRET = readOptional("GITHUB_WEBHOOK_SECRET");

function readUrl(name: string): string | undefined {
  const value = readOptional(name);
  if (value !== undefined && !/^https?:\/\/[^/?#]+\/?$/.test(value)) {
    throw new Error(`${name} must be an address such as https://example.com`);
  }
  return value?.replace(/\/$/, "");
}

/**
 * The app's own public address, which Twilio signs its webhooks with and
 * reports to. Optional: without it, SMS and WhatsApp are off.
 */
export const APP_URL = readUrl("APP_URL");

/**
 * The Twilio account that carries SMS and WhatsApp (src/lib/twilio.ts). The
 * token also signs Twilio's webhooks. Optional: without the token they accept
 * nothing, and without either no reply is sent. Never print the token.
 */
export const TWILIO_ACCOUNT_SID = readOptional("TWILIO_ACCOUNT_SID");
export const TWILIO_AUTH_TOKEN = readOptional("TWILIO_AUTH_TOKEN");
/** Twilio's API: a regional host, or a stand-in for tests. */
export const TWILIO_API_URL =
  readUrl("TWILIO_API_URL") ?? "https://api.twilio.com";
/**
 * The template (HX…), approved by WhatsApp and with no variables, sent when
 * someone last wrote over 24 hours ago. Optional: without it that send fails.
 */
export const TWILIO_TEMPLATE_SID = readOptional("TWILIO_TEMPLATE_SID");

/**
 * The Slack app's bot token (xoxb-...) and the secret Slack signs each request
 * with (src/lib/bot.ts). Optional: without both, /api/webhooks/slack answers
 * 503 and accepts nothing. Never print them.
 */
export const SLACK_BOT_TOKEN = readOptional("SLACK_BOT_TOKEN");
export const SLACK_SIGNING_SECRET = readOptional("SLACK_SIGNING_SECRET");

/**
 * Inngest Cloud's keys, for the workflow engine (src/inngest/client.ts).
 * Optional: Inngest's Vercel integration sets both in production. Without a
 * signing key the client runs in dev mode, against the local dev server
 * (pnpm inngest), which is also how the tests run.
 */
export const INNGEST_EVENT_KEY = readOptional("INNGEST_EVENT_KEY");
export const INNGEST_SIGNING_KEY = readOptional("INNGEST_SIGNING_KEY");

function readCustomer(): string {
  const value = readOptional("CUSTOMER") ?? "fieldstone-supply";
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(value)) {
    throw new Error(
      `CUSTOMER names a file in content/customers/, such as fieldstone-supply; got "${value}"`,
    );
  }
  return value;
}

/**
 * The customer this deployment serves: content/customers/<CUSTOMER>.json.
 * Optional: fieldstone-supply by default. Read at start, so a build carries
 * its customer into every page it prerenders.
 */
export const CUSTOMER = readCustomer();

/**
 * Overrides of the models each task tries, as comma-separated
 * task=provider/size pairs such as chat=anthropic/large. Each pair's route
 * goes first among its task's routes (src/lib/settings.ts). Optional: empty
 * means no override. A bad pair stops the app at start.
 */
export const ROUTES = readOptional("ROUTES");

/**
 * Fault injection: a provider name (anthropic) or a model id whose every
 * call fails with a 503 before the network, to rehearse an outage locally.
 * Optional: empty means no outage. Never set it in production.
 */
export const OUTAGE = readOptional("OUTAGE");

/**
 * The chat's context budget in tokens, for the message history only: the
 * system prompt, memories and summary come on top, about 1,000 to 2,000
 * tokens. A longer history is fitted to it before each reply, and the part
 * dropped is summarized. Optional: 24,000 by default, far under the reply
 * model's context window, so the summary controls cost before it is ever a
 * limit. A smaller value makes the summary easy to try by hand.
 */
export const CONTEXT_BUDGET = readContextBudget();

/**
 * How many paid requests (/api/chat, /api/generate) each caller may make per
 * hour. Optional: 20 by default. A test or a demo can raise or lower it.
 */
export const RATE_LIMIT_PER_HOUR = readRateLimit();

/**
 * The WebSocket server of live calls (pnpm realtime), as browsers reach it.
 * On your machine it is that command's own address. On Vercel, unset means
 * there is none, and the voice line works without it.
 */
export const REALTIME_URL = readRealtimeUrl();

function readRealtimeUrl(): string | undefined {
  const value = readOptional("REALTIME_URL");
  if (value === undefined) {
    return VERCEL_ENV ? undefined : "ws://localhost:3301";
  }
  if (!/^wss?:\/\/[^?#]+$/.test(value)) {
    throw new Error("REALTIME_URL must start with ws:// or wss://");
  }
  return value;
}

/** The app's addresses, whose pages that server lets connect. */
export const REALTIME_ORIGINS = (
  readOptional("REALTIME_ORIGINS") ?? "http://localhost:3000"
)
  .split(",")
  .map((origin) => origin.trim());

/**
 * The database's direct address, for that server only: LISTEN doesn't work
 * through a pooler. Unset means DATABASE_URL.
 */
export const REALTIME_DATABASE_URL = readOptional("REALTIME_DATABASE_URL");

/**
 * The day's model spend, in dollars, past which the hourly watch
 * alerts the operations team. Optional: 5 by default.
 */
export const ALERT_DAILY_DOLLARS = readAlertDollars();

function readAlertDollars(): number {
  const value = readOptional("ALERT_DAILY_DOLLARS");
  if (value === undefined) return 5;
  const dollars = Number(value);
  if (!Number.isFinite(dollars) || dollars <= 0) {
    throw new Error(
      "ALERT_DAILY_DOLLARS must be a positive number of dollars.",
    );
  }
  return dollars;
}

function readRateLimit(): number {
  const value = readOptional("RATE_LIMIT_PER_HOUR");
  if (value === undefined) return 20;
  const limit = Number(value);
  if (!Number.isInteger(limit) || limit <= 0) {
    throw new Error("RATE_LIMIT_PER_HOUR must be a positive whole number.");
  }
  return limit;
}

function readContextBudget(): number {
  const value = readOptional("CONTEXT_BUDGET");
  if (value === undefined) return 24_000;
  const budget = Number(value);
  if (!Number.isInteger(budget) || budget <= 0) {
    throw new Error(
      "CONTEXT_BUDGET must be a positive whole number of tokens.",
    );
  }
  return budget;
}
