// Generated from content/entities/location.json by pnpm generate. Don't edit.

import {
  type BadRequest,
  type GetResponse,
  type PostResponse,
} from "@/app/api/admin/locations/types";
import {
  createLocation,
  listLocations,
  LocationInput,
} from "@/lib/entities/location";

const badRequest = (issues: BadRequest["issues"]) =>
  Response.json({ issues } satisfies BadRequest, { status: 400 });

export async function GET() {
  const body: GetResponse = { locations: await listLocations() };
  return Response.json(body);
}

export async function POST(request: Request) {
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

  const result = LocationInput.safeParse(input);
  if (!result.success) {
    return badRequest(
      result.error.issues.map(({ code, path, message }) => ({
        code,
        path: path.map((p) => (typeof p === "symbol" ? String(p) : p)),
        message,
      })),
    );
  }

  const body: PostResponse = await createLocation(result.data);
  return Response.json(body, { status: 201 });
}
