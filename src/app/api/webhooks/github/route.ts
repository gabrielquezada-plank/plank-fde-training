import {
  PostRequest,
  type BadRequest,
  type PostResponse,
  type Refused,
} from "@/app/api/webhooks/github/types";
import { GITHUB_REPO, GITHUB_WEBHOOK_SECRET } from "@/lib/env";
import { receiveIssue, signedBy } from "@/lib/github-webhook";

const badRequest = (issues: BadRequest["issues"]) =>
  Response.json({ issues } satisfies BadRequest, { status: 400 });

const refused = (error: string, status: number) =>
  Response.json({ error } satisfies Refused, { status });

export async function POST(request: Request) {
  // Without a secret and a repository, nothing can be checked: take nothing.
  if (!GITHUB_WEBHOOK_SECRET || !GITHUB_REPO) {
    return refused("The GitHub webhook isn't set up.", 503);
  }
  const body = await request.text();
  const signature = request.headers.get("x-hub-signature-256");
  if (!signedBy(body, signature, GITHUB_WEBHOOK_SECRET)) {
    return refused("The signature doesn't match.", 401);
  }
  if (request.headers.get("x-github-event") !== "issues") {
    return new Response(null, { status: 204 });
  }

  let input: unknown;
  try {
    input = JSON.parse(body);
  } catch {
    return badRequest([
      {
        code: "invalid_json",
        path: [],
        message: "The body must be valid JSON.",
      },
    ]);
  }
  const result = PostRequest.safeParse(input);
  if (!result.success) {
    return badRequest(
      result.error.issues.map(({ code, path, message }) => ({
        code,
        path: path.map((p) => (typeof p === "symbol" ? String(p) : p)),
        message,
      })),
    );
  }
  const { action, issue, repository } = result.data;
  if (repository.full_name.toLowerCase() !== GITHUB_REPO.toLowerCase()) {
    return new Response(null, { status: 204 });
  }

  const received: PostResponse = await receiveIssue(action, issue, GITHUB_REPO);
  return Response.json(received);
}
