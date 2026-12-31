import {
  type BadRequest,
  DocumentBody,
  type NotStarted,
  type PostResponse,
} from "@/app/api/documents/types";
import { authorized } from "@/lib/auth";
import { MAX_FILE_BYTES } from "@/lib/extract";
import { checkUpload } from "@/lib/files";
import { type InboxType, receive, start } from "@/lib/inbox";
import { rateLimited, userKey } from "@/lib/rate-limit";
import { assertPublic, defaultLookup } from "@/lib/tools/web";

const badRequest = (issues: BadRequest["issues"]) =>
  Response.json({ issues } satisfies BadRequest, { status: 400 });

const issue = (code: string, path: string[], message: string) =>
  badRequest([{ code, path, message }]);

/**
 * Takes a document to file as a request: its text or a public page as JSON,
 * or a file as multipart form data under "document". It is checked and kept
 * here, and read by the approval workflow. 202 with the address that says how
 * that goes.
 */
export async function POST(request: Request) {
  const user = await authorized(request, "agent");
  if (user instanceof Response) return user;
  let bytes: Uint8Array;
  let mediaType: InboxType;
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
    if (file.size > MAX_FILE_BYTES) {
      return issue("too_big", ["document"], "Files can be at most 10 MB.");
    }
    bytes = new Uint8Array(await file.arrayBuffer());
    const checked = checkUpload(bytes);
    if ("problem" in checked) {
      return issue(
        "invalid_value",
        ["document"],
        `${file.name} ${checked.problem}.`,
      );
    }
    mediaType = checked.mediaType;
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
      // The page itself is fetched by the workflow, which checks it again.
      mediaType = "text/uri-list";
      name = body.data.url;
      bytes = new TextEncoder().encode(name);
    } else {
      mediaType = "text/plain";
      name = "Pasted text";
      bytes = new TextEncoder().encode(body.data.text);
    }
  }

  // Checked before anything is kept, so a refused request costs nothing.
  const limited = await rateLimited(request);
  if (limited) return limited;

  const uploader = userKey(user);
  const { id } = await receive({
    name: name.trim().slice(0, 200) || "document",
    mediaType,
    bytes,
    uploader,
  });
  if (!(await start([id], uploader))) {
    return Response.json(
      {
        error: "WorkBot couldn't start reading that document. Send it again.",
      } satisfies NotStarted,
      { status: 503 },
    );
  }

  const url = `/api/documents/${id}`;
  return Response.json({ id, status: "received", url } satisfies PostResponse, {
    status: 202,
    headers: { location: url, "retry-after": "2" },
  });
}
