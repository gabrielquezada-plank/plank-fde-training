import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  experimental: {
    // The workspace's packages live in the root node_modules, which pnpm links
    // into site/node_modules. Let Turbopack follow those links.
    turbopackAdditionalRoots: {
      workspacePackages: { path: path.join(__dirname, "../node_modules") },
    },
  },
  turbopack: {
    // This app's root is site/, not the repository root that the lockfile
    // points to. Otherwise the build picks up the WorkBot app's src/proxy.ts.
    root: __dirname,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
