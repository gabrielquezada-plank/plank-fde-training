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
