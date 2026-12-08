import {
  PostRequest,
  type GetResponse,
  type PostResponse,
} from "@/app/api/requests/types";
import { createRequest, listRequests } from "@/lib/requests";

export async function GET() {
  // listRequests awaits io(), so this answers at request time, not build time.
  const body: GetResponse = { requests: await listRequests() };
  return Response.json(body);
}

export async function POST(request: Request) {
  let input: unknown;
  try {
    input = await request.json();
  } catch {
    return Response.json(
      {
        issues: [
          {
            code: "invalid_json",
            path: [],
            message: "The body must be valid JSON.",
          },
        ],
      },
      { status: 400 },
    );
  }

  const result = PostRequest.safeParse(input);
  if (!result.success) {
    return Response.json({ issues: result.error.issues }, { status: 400 });
  }

  const body: PostResponse = await createRequest(result.data);
  return Response.json(body, { status: 201 });
}
