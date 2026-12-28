"use server";

import { refresh } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { z } from "zod";

import { logError } from "@/lib/redact";
import { track } from "@/lib/analytics";
import { requireUser } from "@/lib/auth";
import { chromeBrowser, findBrowser } from "@/lib/browser-agent";
import { ingest } from "@/lib/documents";
import {
  looksLike,
  MAX_FILE_BYTES,
  MEDIA_TYPES,
  type MediaType,
} from "@/lib/extract";
import { costOf, type Usage } from "@/lib/providers";
import { investigate } from "@/lib/investigate";
import { hit, TOO_MANY_REQUESTS, userKey } from "@/lib/rate-limit";
import { getRecording, saveRecording } from "@/lib/recordings";
import { saveReport } from "@/lib/reports";
import { modelFor } from "@/lib/routing";
import type { User } from "@/lib/roles";
import { RequestStatus } from "@/lib/request-model";
import {
  createRequest,
  deleteRequest,
  getRequest,
  RequestInput,
  updateRequest,
} from "@/lib/requests";
import {
  askRecording,
  describeFrames,
  duration,
  EVERY,
  extractFrames,
  LIMIT,
  summarize,
} from "@/lib/video";
import { withTrace } from "@/lib/tracing";

type Field = "title" | "details" | "team" | "priority";

export type SubmitRequestState = {
  errors?: Partial<Record<Field, string[]>>;
  values?: Record<Field, string>;
};

/**
 * The intake form's Server Action. Invalid input comes back as one message per
 * field, with what was typed, so the form can show both. Valid input is stored
 * and redirect() throws, so nothing after it runs.
 */
export async function submitRequest(
  _state: SubmitRequestState,
  formData: FormData,
): Promise<SubmitRequestState> {
  await requireUser("agent");
  const read = (name: Field) => {
    const value = formData.get(name);
    return typeof value === "string" ? value : "";
  };
  const values = {
    title: read("title"),
    details: read("details"),
    team: read("team"),
    priority: read("priority"),
  };

  const parsed = RequestInput.safeParse(values);
  if (!parsed.success) {
    return { errors: z.flattenError(parsed.error).fieldErrors, values };
  }

  const request = await createRequest(parsed.data);
  await track("request_submitted", {
    requestId: request.id,
    team: request.team,
    priority: request.priority,
    channel: "form",
  });
  redirect("/requests");
}

/**
 * The status buttons' Server Action. Each button binds the request id and its
 * own status. An agent can POST to an action with any bound values, so both are
 * checked here: a status outside the enum throws before anything changes, and
 * an unknown id answers with a 404. refresh() re-renders the page in the same
 * response, so it shows the new badge and buttons.
 */
export async function setStatus(id: string, status: unknown): Promise<void> {
  await requireUser("agent");
  const parsed = RequestStatus.safeParse(status);
  if (!parsed.success) {
    throw new Error("Invalid status.");
  }

  // Read the status first, so the event says where the request came from.
  const previous = await getRequest(id);
  if (!previous) notFound();

  const updated = await updateRequest(id, parsed.data);
  if (!updated) notFound();

  await track("request_status_changed", {
    requestId: updated.id,
    team: updated.team,
    status: updated.status,
    previousStatus: previous.status,
  });

  refresh();
}

/**
 * The admin console's Delete button. Deletes the request for good. An
 * admin can POST anything, so the id is checked as a string here and as a UUID
 * by deleteRequest: an unknown or invalid id deletes nothing. The event
 * records what was deleted, and refresh() re-renders the list without it.
 */
export async function removeRequest(id: unknown): Promise<void> {
  await requireUser("admin");
  if (typeof id !== "string") return;
  const deleted = await deleteRequest(id);
  if (!deleted) return;

  await track("request_deleted", {
    requestId: deleted.id,
    team: deleted.team,
    status: deleted.status,
  });

  refresh();
}

/**
 * The request page's Investigate button. Runs the analyst on the request's
 * title and details, with its specialists on the small model, and files the
 * report on the request. It spends money, so it counts against the caller's
 * hourly limit like the chat, before any model call. The cost goes to the
 * analytics event, which carries the request id and the dollars, and
 * refresh() re-renders the page with the new report.
 *
 * The browser agent needs Chrome (or Playwright's Chromium) on the machine
 * that serves the page; without one, browse_site isn't offered and the web
 * specialist reads pages as text.
 */
export async function investigateRequest(id: unknown): Promise<void> {
  const user = await requireUser("agent");
  if (typeof id !== "string") notFound();
  const request = await getRequest(id);
  if (!request) notFound();

  if (!(await allowed(user))) throw new Error(TOO_MANY_REQUESTS);

  const result = await asUser(user, "investigate", () =>
    investigate(
      `${request.title}\n\n${request.details}`,
      modelFor("research"),
      { browser: findBrowser() ? (start) => chromeBrowser(start) : undefined },
    ),
  );
  await saveReport({
    requestId: request.id,
    report: result.report,
    findings: result.findings,
    dollars: result.total,
  });
  await track("request_investigated", {
    requestId: request.id,
    team: request.team,
    dollars: result.total,
    findings: result.findings.length,
    complete: result.complete,
  });

  refresh();
}

/** Counts a paid action against the user's hourly limit, as the API does. */
const allowed = async (user: User) => (await hit(userKey(user))).allowed;

/**
 * Runs fn in the user's name: its model calls are charged to them, and its
 * tools do only what their role may.
 */
function asUser<T>(user: User, name: string, fn: () => Promise<T>) {
  const { id: userId, role } = user;
  return withTrace({ caller: userKey(user), role, userId, name }, fn);
}

/** The largest recording accepted, as next.config.ts lets through. */
const MAX_RECORDING_BYTES = 50 * 1024 * 1024;

export type AttachState = { error?: string };

/**
 * The Recordings section's upload. The file goes to a temporary directory,
 * where ffmpeg takes its frames and length; the small model describes the
 * frames and writes the timeline, and the notes are filed on the request. A
 * finally removes the directory, so WorkBot never keeps the video. A failure
 * comes back as a message for the form, such as a server without ffmpeg.
 */
export async function attachRecording(
  id: unknown,
  _state: AttachState,
  formData: FormData,
): Promise<AttachState> {
  const user = await requireUser("agent");
  if (typeof id !== "string") notFound();
  const request = await getRequest(id);
  if (!request) notFound();

  // Checked before a byte is read, and before any model call.
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return { error: "Choose a video to attach." };
  }
  if (!file.type.startsWith("video/")) {
    return { error: "That file isn't a video." };
  }
  if (file.size > MAX_RECORDING_BYTES) {
    return { error: "Recordings can be at most 50 MB." };
  }
  if (!(await allowed(user))) return { error: TOO_MANY_REQUESTS };

  const model = modelFor("read");
  let dir: string | undefined;
  try {
    dir = await mkdtemp(join(tmpdir(), "workbot-recording-"));
    // A fixed name: the caller's file name is kept as data, never as a path.
    const path = join(dir, "recording");
    await writeFile(path, new Uint8Array(await file.arrayBuffer()));
    const seconds = await duration(path);
    // 1 frame every 2 seconds, spread wider past 3 minutes so the 90 frames
    // still cover the whole recording rather than its start.
    const frames = await extractFrames(path, {
      every: Math.max(EVERY, seconds / LIMIT),
    });
    if (frames.length === 0) {
      return { error: "WorkBot couldn't find any frames in that video." };
    }
    const { scenes, usage: described } = await asUser(user, "recording", () =>
      describeFrames(frames, model),
    );
    const { timeline, usage: summarized } = await asUser(
      user,
      "recording",
      () => summarize(scenes, model),
    );
    const recording = await saveRecording({
      requestId: request.id,
      name: file.name.slice(0, 200) || "recording",
      seconds,
      scenes,
      summary: timeline,
    });
    await track("recording_attached", {
      requestId: request.id,
      seconds: Math.round(recording.seconds),
      frames: frames.length,
      dollars: dollars(model, described, summarized),
    });
  } catch (error) {
    logError("attachRecording:", error);
    return {
      error:
        error instanceof Error && /not installed/.test(error.message)
          ? "This server can't read videos: it has no ffmpeg."
          : "WorkBot couldn't read that recording. Try a shorter or more common video file.",
    };
  } finally {
    if (dir) await rm(dir, { recursive: true, force: true });
  }

  refresh();
  return {};
}

export type AskState =
  | { question: string; answer: string }
  | { question: string; error: string }
  | null;

/**
 * A question about a recording, answered from its stored frame notes in one
 * text call, for useActionState: the last question and its answer.
 */
export async function askAboutRecording(
  recordingId: unknown,
  state: AskState,
  formData: FormData,
): Promise<AskState> {
  const user = await requireUser("agent");
  const raw = formData.get("question");
  const question = typeof raw === "string" ? raw.trim().slice(0, 500) : "";
  if (!question || typeof recordingId !== "string") return state;
  const recording = await getRecording(recordingId);
  if (!recording) notFound();
  if (!(await allowed(user))) return { question, error: TOO_MANY_REQUESTS };

  try {
    const { answer } = await asUser(user, "recording-question", () =>
      askRecording(recording.scenes, question, modelFor("read")),
    );
    return { question, answer };
  } catch (error) {
    logError("askAboutRecording:", error);
    return { question, error: "WorkBot couldn't answer just now." };
  }
}

/** What the calls cost on the model's price, or 0 without one. */
function dollars(
  model: ReturnType<typeof modelFor>,
  ...spent: Usage[]
): number {
  const modelId = typeof model === "string" ? model : model.modelId;
  const total = spent.reduce(
    (sum, u) => ({
      inputTokens: sum.inputTokens + u.inputTokens,
      outputTokens: sum.outputTokens + u.outputTokens,
    }),
    { inputTokens: 0, outputTokens: 0 },
  );
  return costOf(modelId, total) ?? 0;
}

export type DocumentState = { error?: string };

const UNREADABLE =
  "WorkBot couldn't read that document. Try again, or fill in the form.";

/**
 * The new-request page's "File it from a document": the file arrives in
 * FormData under "document", is checked before a byte is read, and is
 * classified, extracted and filed as a request; then the page goes to it.
 */
export async function submitDocument(
  _state: DocumentState,
  formData: FormData,
): Promise<DocumentState> {
  const user = await requireUser("agent");
  const file = formData.get("document");
  if (!(file instanceof File) || file.size === 0) {
    return { error: "Choose a document to file." };
  }
  if (!MEDIA_TYPES.includes(file.type as MediaType)) {
    return { error: "WorkBot reads PDF, PNG, JPEG and WebP files." };
  }
  if (file.size > MAX_FILE_BYTES) {
    return { error: "Documents can be at most 10 MB." };
  }
  // The name and type are the browser's claim; the bytes must back them up.
  // Only the first bytes are read, before the rate limit, so a refused file
  // costs no hit and no full read.
  let head: Uint8Array;
  try {
    head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  } catch (error) {
    logError("submitDocument:", error);
    return { error: UNREADABLE };
  }
  if (!looksLike(head, file.type as MediaType)) {
    return { error: `${file.name} isn't the file its name says it is.` };
  }
  if (!(await allowed(user))) return { error: TOO_MANY_REQUESTS };

  let id: string;
  try {
    const data = new Uint8Array(await file.arrayBuffer());
    const model = modelFor("extract");
    const { request, usage } = await asUser(user, "document", () =>
      ingest(
        { kind: "file", data, mediaType: file.type as MediaType },
        file.name,
        model,
      ),
    );
    id = request.id;
    await track("request_submitted", {
      requestId: request.id,
      team: request.team,
      priority: request.priority,
      channel: "document",
      dollars: dollars(model, usage),
    });
  } catch (error) {
    logError("submitDocument:", error);
    return { error: UNREADABLE };
  }
  // Outside the try: redirect() throws to navigate.
  redirect(`/requests/${id}`);
}
