import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, matchesGlob } from "node:path";

import { parse as parseJsonc } from "jsonc-parser";
import { parse as parseToml } from "smol-toml";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
  COMMANDS,
  renderCommand,
  SKILLS,
  skillNames,
} from "./sync-commands.mjs";

// The policy has one source: AGENTS.md, .claude/settings.json, .mcp.json and
// .claude/skills. These tests keep Codex's and OpenCode's views of it in step.

const ROOT = join(import.meta.dirname, "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

const ClaudeMcp = z.object({ mcpServers: z.record(z.string(), z.unknown()) });
const Codex = z.object({
  mcp_servers: z.record(z.string(), z.unknown()),
  skills: z.object({
    config: z.array(z.object({ name: z.string(), enabled: z.literal(true) })),
  }),
});
const OpenCode = z.object({
  instructions: z.array(z.string()),
  mcp: z.record(z.string(), z.unknown()),
  permission: z.object({ read: z.record(z.string(), z.string()) }),
});

const claudeMcp = ClaudeMcp.parse(JSON.parse(read(".mcp.json")));
const codex = Codex.parse(parseToml(read(".codex/config.toml")));
const openCode = OpenCode.parse(parseJsonc(read("opencode.jsonc")));

// The folders with their own instructions, which OpenCode loads only when listed.
const NESTED = ["content/knowledge", "site", "src/app/api"];

const sorted = (names: Iterable<string>) => [...names].sort();

describe("the agent configuration", () => {
  it("names the same MCP servers for all 3 CLIs", () => {
    const servers = sorted(Object.keys(claudeMcp.mcpServers));
    expect(servers).toHaveLength(5);
    expect(sorted(Object.keys(codex.mcp_servers))).toEqual(servers);
    expect(sorted(Object.keys(openCode.mcp))).toEqual(servers);
  });

  it("lists the brain and every nested AGENTS.md for OpenCode, with a CLAUDE.md beside it", () => {
    expect(sorted(openCode.instructions)).toEqual([
      "brain/README.md",
      ...NESTED.map((folder) => `${folder}/AGENTS.md`),
    ]);
    for (const folder of ["", ...NESTED.map((f) => `${f}/`)]) {
      expect(existsSync(join(ROOT, `${folder}AGENTS.md`))).toBe(true);
      expect(read(`${folder}CLAUDE.md`)).toBe("@AGENTS.md\n");
    }
  });

  it("gives every skill a Codex entry", () => {
    expect(sorted(codex.skills.config.map((skill) => skill.name))).toEqual(
      skillNames(),
    );
  });

  it("keeps every skill's OpenCode command equal to what the sync writes", () => {
    expect(sorted(readdirSync(COMMANDS))).toEqual(
      skillNames().map((name: string) => `${name}.md`),
    );
    for (const name of skillNames()) {
      const skill = readFileSync(join(SKILLS, name, "SKILL.md"), "utf8");
      const command = readFileSync(join(COMMANDS, `${name}.md`), "utf8");
      expect(command, `run pnpm sync:commands for ${name}`).toBe(
        renderCommand(skill),
      );
    }
  });
  it("keeps the env files out of reach in all 3", () => {
    const claude = JSON.parse(read(".claude/settings.json"));
    expect(claude.permissions.deny).toContain("Read(./.env.local)");
    expect(read(".codex/config.toml")).toMatch(/"\*\*\/\.env\.local" = "deny"/);
    expect(openCode.permission.read).toMatchObject({
      "*.env": "deny",
      "*.env.local": "deny",
    });
  });

  it("keeps .env.example readable in all 3", () => {
    // The template has no secrets, and agents read it to learn the variables.
    const example = ".env.example";
    expect(existsSync(join(ROOT, example))).toBe(true);

    const claude = JSON.parse(read(".claude/settings.json"));
    for (const rule of claude.permissions.deny as string[]) {
      if (!rule.startsWith("Read(")) continue;
      const glob = rule.slice("Read(".length, -1).replace(/^\.\//, "");
      expect(matchesGlob(example, glob), `Claude denies ${rule}`).toBe(false);
    }

    const codexFilesystem = parseToml(read(".codex/config.toml")) as {
      permissions: { workbot: { filesystem: Record<string, unknown> } };
    };
    const codexRules = codexFilesystem.permissions.workbot.filesystem[
      ":workspace_roots"
    ] as Record<string, string>;
    for (const [glob, value] of Object.entries(codexRules)) {
      if (value !== "deny") continue;
      expect(matchesGlob(example, glob), `Codex denies ${glob}`).toBe(false);
    }

    for (const [glob, value] of Object.entries(openCode.permission.read)) {
      if (value !== "deny") continue;
      expect(matchesGlob(example, glob), `OpenCode denies ${glob}`).toBe(false);
    }
  });
});

describe("renderCommand", () => {
  it("keeps only the description and the body", () => {
    const skill =
      '---\nname: x\ndescription: "Does a thing"\ndisable-model-invocation: true\n---\n\nRun `$ARGUMENTS`.\n';
    expect(renderCommand(skill)).toBe(
      '---\ndescription: "Does a thing"\n---\n\nRun `$ARGUMENTS`.\n',
    );
  });

  it("refuses a skill with no description", () => {
    expect(() => renderCommand("---\nname: x\n---\nBody\n")).toThrow(
      "no description",
    );
  });
});
