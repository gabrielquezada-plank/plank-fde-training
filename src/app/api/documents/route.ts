import {
  type BadRequest,
  DocumentBody,
  type DocumentFailed,
  type PostResponse,
} from "@/app/api/documents/types";
import { logError } from "@/lib/redact";
import { track } from "@/lib/analytics";
import { ingest } from "@/lib/documents";
import {
  MAX_FILE_BYTES,
  looksLike,
  MEDIA_TYPES,
  type MediaType,
  type Source,
} from "@/lib/extract";
import { rateLimited } from "@/lib/rate-limit";
import { assertPublic, defaultLookup } from "@/lib/tools/web";
import { modelFor } from "@/lib/routing";
import { withTrace } from "@/lib/tracing";
import { authorized } from "@/lib/auth";

// Classifying and extracting are 2 model calls, more on a retry.
export const maxDuration = 120;

const badRequest = (issues: BadRequest["issues"]) =>
  Response.json({ issues } satisfies BadRequest, { status: 400 });

const issue = (code: string, path: string[], message: string) =>
  badRequest([{ code, path, message }]);

/**
 * Files a document as a request: its text or a public page as JSON, or a
 * PDF or image as multipart form data under "document". 201 with the request
 * and the record kept on it.
 */
export async function POST(request: Request) {
  const user = await authorized(request, "agent");
  if (user instanceof Response) return user;
  let source: Source;
  let name: string;

  // One check tells the 2 shapes apart: a multipart body is a file.
  if (request.headers.get("content-type")?.startsWith("multipart/form-data")) {
    let file: FormDataEntryValue | null;
    try {
      file = (await request.formData()).get("document");
    } catch {
      return issue("invalid_form", [], "The body must be valid form data.");
    }
    if (!(file instanceof File) || file.size === 0) {
      return issue("invalid_type", ["document"], "Attach a file as document.");
    }
    // Checked before a byte is read.
    if (!MEDIA_TYPES.includes(file.type as MediaType)) {
      return issue(
        "invalid_value",
        ["document"],
        "Send a PDF, PNG, JPEG or WebP file.",
      );
    }
    if (file.size > MAX_FILE_BYTES) {
      return issue("too_big", ["document"], "Files can be at most 10 MB.");
    }
    const data = new Uint8Array(await file.arrayBuffer());
    // A browser labels a file by its name, so check the bytes too: a renamed
    // file would otherwise cost a model call.
    if (!looksLike(data, file.type as MediaType)) {
      return issue(
        "invalid_value",
        ["document"],
        `${file.name} isn't the file its name says it is.`,
      );
    }
    source = {
      kind: "file",
      data,
      mediaType: file.type as MediaType,
    };
    name = file.name;
  } else {
    let input: unknown;
    try {
      input = await request.json();
    } catch {
      return issue("invalid_json", [], "The body must be valid JSON.");
    }
    const body = DocumentBody.safeParse(input);
    if (!body.success) {
      return badRequest(
        body.error.issues.map(({ code, path, message }) => ({
          code,
          path: path.map((p) => (typeof p === "symbol" ? String(p) : p)),
          message,
        })),
      );
    }
    if ("url" in body.data) {
      try {
        await assertPublic(new URL(body.data.url), defaultLookup);
      } catch (error) {
        return issue(
          "invalid_url",
          ["url"],
          error instanceof Error ? error.message : "That address isn't public.",
        );
      }
      source = { kind: "url", url: body.data.url };
      name = body.data.url;
    } else {
      source = { kind: "text", text: body.data.text };
      name = "Pasted text";
    }
  }

  // Checked before the model calls, so a refused request costs nothing.
  const limited = await rateLimited(request);
  if (limited) return limited;

  let filed;
  try {
    filed = await withTrace({ caller: "api", name: "document" }, () =>
      ingest(source, name, modelFor("extract")),
    );
  } catch (error) {
    logError("POST /api/documents:", error);
    return Response.json(
      {
        error:
          "WorkBot couldn't read that document. Try again, or file it by hand.",
      } satisfies DocumentFailed,
      { status: 502 },
    );
  }

  await track("request_submitted", {
    requestId: filed.request.id,
    team: filed.request.team,
    priority: filed.request.priority,
    channel: "document",
  });
  return Response.json(
    {
      request: filed.request,
      document: filed.document,
    } satisfies PostResponse,
    { status: 201 },
  );
}
