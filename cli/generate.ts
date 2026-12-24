// pnpm generate [--check]: turns each description in content/entities/ into
// its files (src/lib/entity-generator.ts), formatted with the repository's
// Prettier, and removes generated files no description asks for. --check
// writes nothing: it fails when a generated file differs from its
// description, is missing, or has no description. pnpm check runs it first,
// so a hand edit to a generated file fails the check, and CI with it.

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

import { format, resolveConfig } from "prettier";
import { z } from "zod";

import { generate, HEADER } from "@/lib/entity-generator";
import { Entity } from "@/lib/entity-model";

/** The descriptions in a folder, each parsed, or an error naming the file. */
export function readEntities(dir: string): Entity[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((file) => file.endsWith(".json"))
    .sort()
    .map((file) => {
      const result = Entity.safeParse(
        JSON.parse(readFileSync(path.join(dir, file), "utf8")),
      );
      if (!result.success)
        throw new Error(
          `content/entities/${file} is invalid:\n${z.prettifyError(result.error)}`,
        );
      if (`${result.data.name}.json` !== file)
        throw new Error(
          `content/entities/${file} describes "${result.data.name}"; name the file ${result.data.name}.json.`,
        );
      return result.data;
    });
}

/** Every file under src/ that starts with the generated header. */
function generatedFiles(root: string, dir = "src"): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(path.join(root, dir), {
    withFileTypes: true,
  })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) found.push(...generatedFiles(root, rel));
    else if (
      /\.tsx?$/.test(entry.name) &&
      readFileSync(path.join(root, rel), "utf8").startsWith(HEADER)
    )
      found.push(rel);
  }
  return found;
}

/** The files the descriptions ask for, formatted as the repository formats. */
export async function planned(root: string): Promise<Record<string, string>> {
  const files = generate(readEntities(path.join(root, "content/entities")));
  const out: Record<string, string> = {};
  for (const [rel, text] of Object.entries(files)) {
    const filepath = path.join(root, rel);
    out[rel] = await format(text, {
      ...(await resolveConfig(filepath)),
      filepath,
    });
  }
  return out;
}

/**
 * What differs between the files on disk and the descriptions: each file
 * that differs or is missing, and each generated file no description asks
 * for.
 */
export async function differences(root: string): Promise<string[]> {
  const files = await planned(root);
  const problems: string[] = [];
  for (const [rel, text] of Object.entries(files)) {
    const file = path.join(root, rel);
    if (!existsSync(file)) problems.push(`${rel} is missing.`);
    else if (readFileSync(file, "utf8") !== text)
      problems.push(`${rel} differs from its description.`);
  }
  for (const rel of generatedFiles(root))
    if (!(rel in files)) problems.push(`${rel} has no description.`);
  return problems;
}

/** Writes the files the descriptions ask for and removes the rest. */
export async function write(root: string): Promise<string[]> {
  const files = await planned(root);
  const changed: string[] = [];
  for (const [rel, text] of Object.entries(files)) {
    const file = path.join(root, rel);
    if (existsSync(file) && readFileSync(file, "utf8") === text) continue;
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
    changed.push(`wrote ${rel}`);
  }
  for (const rel of generatedFiles(root))
    if (!(rel in files)) {
      rmSync(path.join(root, rel));
      changed.push(`removed ${rel}`);
    }
  return changed;
}

async function main() {
  const { values } = parseArgs({ options: { check: { type: "boolean" } } });
  const root = process.cwd();
  if (values.check) {
    const problems = await differences(root);
    if (problems.length) {
      console.error(
        `${problems.join("\n")}\nGenerated files come from content/entities/. Edit the description and run pnpm generate.`,
      );
      process.exit(1);
    }
    console.log("Generated files match their descriptions.");
    return;
  }
  const changed = await write(root);
  console.log(changed.length ? changed.join("\n") : "Nothing to change.");
}

// Run only as the command, not when a test imports this file.
if (process.argv[1]?.endsWith("generate.ts"))
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
