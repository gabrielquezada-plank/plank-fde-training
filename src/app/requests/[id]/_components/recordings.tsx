import { Film } from "lucide-react";

import { FileUpload } from "@/components/file-upload";
import { RecordingQuestion } from "@/components/recording-question";
import { attachRecording } from "@/lib/request-actions";
import type { Recording } from "@/lib/recordings";
import { clock } from "@/lib/video";

// UTC so the server renders the same text wherever it runs.
const read = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});

/**
 * The request's Recordings section: each recording WorkBot read, with its
 * length, when it was read, its timeline and a question box, newest first,
 * and the button that attaches another. The page loads the recordings.
 */
export function Recordings({
  id,
  recordings,
  works,
}: {
  id: string;
  recordings: Recording[];
  /** Whether the caller may attach one, and ask about one. */
  works: boolean;
}) {
  return (
    <section aria-labelledby="recordings" className="mt-12 border-t pt-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 id="recordings" className="text-xl font-semibold">
            Recordings
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {recordings.length
              ? `${recordings.length} on this request`
              : "No recordings yet. WorkBot reads a video frame by frame and writes its timeline."}
          </p>
        </div>
        {works && (
          <FileUpload
            action={attachRecording.bind(null, id)}
            name="file"
            accept="video/*"
            icon={<Film aria-hidden />}
            label="Attach a recording"
            busyLabel="Reading the recording…"
          />
        )}
      </div>
      <ul className="mt-6 flex max-w-prose flex-col gap-6">
        {recordings.map((recording) => (
          <li
            key={recording.id}
            className="flex flex-col gap-4 rounded-xl border p-6"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="font-medium break-all">{recording.name}</h3>
              <p className="text-xs text-muted-foreground">
                {clock(recording.seconds)} · read{" "}
                <time dateTime={recording.createdAt}>
                  {read.format(new Date(recording.createdAt))} UTC
                </time>
              </p>
            </div>
            <div className="flex flex-col gap-3 text-sm leading-relaxed">
              {recording.summary
                .split("\n")
                .filter((line) => line.trim())
                .map((line, index) => (
                  <p key={index}>{line}</p>
                ))}
            </div>
            {works && <RecordingQuestion recordingId={recording.id} />}
          </li>
        ))}
      </ul>
    </section>
  );
}
