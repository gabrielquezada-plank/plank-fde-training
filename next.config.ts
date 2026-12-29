import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // The customer's file is read at start by a name CUSTOMER chooses
  // (src/lib/customer.ts), so the tracer can't follow it: ship every
  // customer's file and rules with every route.
  outputFileTracingIncludes: {
    "/**": ["./content/customers/**", "./content/rules.rules"],
    // The tracer finds DuckDB's binding, but not the library it loads.
    "/admin/sheets": [
      "./node_modules/.pnpm/@duckdb+node-bindings-*/node_modules/@duckdb/node-bindings-*/*",
    ],
  },
  // DuckDB is a native library: it is loaded from node_modules, not bundled.
  serverExternalPackages: ["@duckdb/node-api"],
  experimental: {
    // forbidden(), the 403 page and status for a role that is too low.
    authInterrupts: true,
    // A recording attached to a request reaches its Server Action as FormData;
    // the default limit is 1 MB.
    serverActions: { bodySizeLimit: "50mb" },
  },
  // pnpm dev would print every action's arguments, a pasted key or token among them.
  logging: { serverFunctions: false },
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
