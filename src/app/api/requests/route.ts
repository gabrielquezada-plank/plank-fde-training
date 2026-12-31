import {
  type BadRequest,
  type GetResponse,
  type PostResponse,
} from "@/app/api/requests/types";
import { createRequest, listRequests, RequestInput } from "@/lib/requests";
import { authorized } from "@/lib/auth";

const badRequest = (issues: BadRequest["issues"]) =>
  Response.json({ issues } satisfies BadRequest, { status: 400 });

export async function GET(request: Request) {
  const user = await authorized(request, "viewer");
  if (user instanceof Response) return user;
  // listRequests awaits io(), so this answers at request time, not build time.
  const body: GetResponse = { requests: await listRequests() };
  return Response.json(body);
}

export async function POST(request: Request) {
  const user = await authorized(request, "agent");
  if (user instanceof Response) return user;
  let input: unknown;
  try {
    input = await request.json();
  } catch {
    return badRequest([
      {
        code: "invalid_json",
        path: [],
        message: "The body must be valid JSON.",
      },
    ]);
  }

  const result = RequestInput.safeParse(input);
  if (!result.success) {
    return badRequest(
      result.error.issues.map(({ code, path, message }) => ({
        code,
        path: path.map((p) => (typeof p === "symbol" ? String(p) : p)),
        message,
      })),
    );
  }

  const body: PostResponse = await createRequest(result.data, "requests_api");
  return Response.json(body, { status: 201 });
}
