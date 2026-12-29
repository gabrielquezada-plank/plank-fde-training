import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { findBrowser } from "@/lib/browser-agent";
import { documents, DOCUMENTS_DIR, documentScore } from "@/lib/eval-documents";
import { route } from "@/lib/extract";
import { IntakeCases, routeRow, ROUTES_HEADER, triageScore } from "@/lib/eval";
import type { Row } from "@/lib/extract-eval";
import { PRIORITIES } from "@/lib/request-model";
import { TEAMS } from "@/lib/requests";

describe("the triage set", () => {
  it("has at least 30 cases, every team at every priority", async () => {
    const cases = IntakeCases.parse(
      JSON.parse(
        await readFile(join(process.cwd(), "content/eval/intake.json"), "utf8"),
      ),
    );

    expect(cases.length).toBeGreaterThanOrEqual(30);
    for (const team of TEAMS) {
      const mine = cases.filter((c) => c.team === team);
      expect(new Set(mine.map((c) => c.priority))).toEqual(new Set(PRIORITIES));
    }
  });

  it("rejects a duplicate id and an unknown team", () => {
    const one = {
      id: "a",
      message: "Printer jam",
      team: "operations",
      priority: "low",
      source: "golden",
    };
    expect(IntakeCases.safeParse([one, one]).success).toBe(false);
    expect(IntakeCases.safeParse([{ ...one, team: "legal" }]).success).toBe(
      false,
    );
  });
});

describe("triageScore", () => {
  const expected = { team: "support", priority: "high" } as const;

  it("gives half a point for the team and half for the priority", () => {
    expect(triageScore(expected, { team: "support", priority: "high" })).toBe(
      1,
    );
    expect(triageScore(expected, { team: "support", priority: "low" })).toBe(
      0.5,
    );
    expect(triageScore(expected, { team: "finance", priority: "high" })).toBe(
      0.5,
    );
    expect(triageScore(expected, { team: "finance", priority: "low" })).toBe(0);
  });
});

describe("documentScore", () => {
  const row: Row = {
    file: "invoice-1.html",
    expected: "invoice",
    classified: "invoice",
    right: 3,
    scored: 4,
    wrong: ["total"],
    got: {},
    data: {},
    path: null,
    usage: { inputTokens: 0, outputTokens: 0 },
  };

  it("is the share of fields right", () => {
    expect(documentScore(row)).toBe(0.75);
  });

  it("is 0 when the kind is wrong, whatever the fields", () => {
    expect(documentScore({ ...row, classified: "letter", right: 4 })).toBe(0);
  });
});

describe("routeRow", () => {
  it("prints the score, sd, cost per case, p95 and calls", () => {
    expect(
      routeRow({
        task: "chat",
        size: "small",
        measured: {
          scores: [1, 0.5],
          cases: 2,
          calls: 5,
          dollars: 0.003,
          p95: 3412,
        },
      }),
    ).toBe("| chat | small | 0.75 | 0.25 | $0.0015 | 3.4 s | 5 |");
  });

  it("says a size wasn't measured", () => {
    expect(routeRow({ task: "triage", size: "large" })).toBe(
      "| triage | large | not measured | | | | |",
    );
  });

  it("has as many columns as its header", () => {
    const columns = (line: string) => line.split("|").length;
    expect(columns(routeRow({ task: "extract", size: "large" }))).toBe(
      columns(ROUTES_HEADER.split("\n")[0]),
    );
  });
});

describe.skipIf(!findBrowser())("documents", () => {
  it("renders every labeled document: invoices as PDFs, the rest as PNGs", async () => {
    const expected = JSON.parse(
      await readFile(join(DOCUMENTS_DIR, "expected.json"), "utf8"),
    );
    const seen: string[] = [];
    for await (const { file, labels, source } of documents()) {
      seen.push(file);
      expect(source.kind).toBe("file");
      if (source.kind !== "file") continue;
      expect(source.mediaType).toBe(
        labels.kind === "invoice" ? "application/pdf" : "image/png",
      );
      expect(source.data.length).toBeGreaterThan(1000);
      // The scan and the images go as files, the other invoices as text.
      expect((await route(source)).path).toBe(
        labels.kind === "invoice" && !labels.scan ? "text" : "file",
      );
    }
    expect(seen).toEqual(Object.keys(expected));
  }, 120_000);
});
