"use client";

import { cn } from "cn";
import { ArrowRight, Phone, PhoneOff, Send } from "lucide-react";
import Link from "next/link";
import {
  type FormEvent,
  Fragment,
  useCallback,
  useEffect,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { PostResponse } from "@/app/api/voice/types";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useRealtime } from "@/hooks/use-realtime";
import type { ServerFrame } from "@/lib/realtime-model";
import { IDLE, next, type VoiceState } from "@/lib/voice-model";

/**
 * The ears: start(on) reports each result's text and whether it's final,
 * until stop(). A hosted recognizer (Deepgram over a WebSocket, say) can
 * stand in without changing the call.
 */
export type Listener = {
  start(on: (text: string, final: boolean) => void): void;
  stop(): void;
};

/**
 * The voice: speak(text) resolves when the line has been said or cut off,
 * and stop() cuts it off. A hosted voice (Cartesia, ElevenLabs) fits too.
 */
export type Speaker = { speak(text: string): Promise<void>; stop(): void };

// The Web Speech API's recognizer, which TypeScript's DOM types don't cover.
type Recognition = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult:
    | ((event: {
        resultIndex: number;
        results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
      }) => void)
    | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
};
export type RecognitionConstructor = new () => Recognition;

function recognitionConstructor(): RecognitionConstructor | undefined {
  if (typeof window === "undefined") return undefined;
  const w = window as unknown as {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

/** Whether this browser can both listen and speak. */
function speechSupported(): boolean {
  return (
    recognitionConstructor() !== undefined &&
    typeof window !== "undefined" &&
    "speechSynthesis" in window
  );
}

// Errors after which listening again would only fail again.
const FATAL = new Set(["not-allowed", "service-not-allowed", "audio-capture"]);

/**
 * The browser's speech recognizer as a Listener. Chrome ends a continuous
 * recognition on its own after a while, so it restarts on end until stop().
 */
export function webSpeechListener({
  Recognition = recognitionConstructor(),
  lang = "en-US",
  onFatal,
}: {
  Recognition?: RecognitionConstructor;
  lang?: string;
  /** Called when the microphone is refused or missing. */
  onFatal?: (error: string) => void;
} = {}): Listener {
  let recognition: Recognition | undefined;
  let running = false;
  return {
    start(on) {
      if (!Recognition) throw new Error("This browser can't recognize speech.");
      running = true;
      const r = new Recognition();
      r.continuous = true;
      r.interimResults = true;
      r.lang = lang;
      r.onresult = (event) => {
        const result = event.results[event.results.length - 1];
        if (result) on(result[0].transcript.trim(), result.isFinal);
      };
      r.onerror = ({ error }) => {
        if (!FATAL.has(error)) return;
        running = false;
        onFatal?.(error);
      };
      r.onend = () => {
        if (running) r.start();
      };
      recognition = r;
      r.start();
    },
    stop() {
      // Cleared first, so the end that stop() fires doesn't restart it.
      running = false;
      recognition?.stop();
      recognition = undefined;
    },
  };
}

/** How long a line may take before speak() gives up waiting for end. */
export const speakingTime = (text: string) => 1_500 + 80 * text.length;

/**
 * The browser's speech synthesizer as a Speaker. Chrome doesn't always fire
 * an utterance's end, so a timer sized to the text resolves speak() too.
 * stop() cancels, which fires error on the cut-off utterance.
 */
export function webSpeechSpeaker(
  synth: Pick<SpeechSynthesis, "speak" | "cancel"> = window.speechSynthesis,
  Utterance: typeof SpeechSynthesisUtterance = SpeechSynthesisUtterance,
): Speaker {
  return {
    speak(text) {
      return new Promise((resolve) => {
        const utterance = new Utterance(text);
        const finish = () => {
          clearTimeout(timer);
          resolve();
        };
        const timer = setTimeout(finish, speakingTime(text));
        utterance.onend = finish;
        utterance.onerror = finish;
        synth.speak(utterance);
      });
    },
    stop() {
      synth.cancel();
    },
  };
}

const STATUS: Record<VoiceState, { label: string; dot: string }> = {
  idle: { label: "Idle", dot: "bg-muted-foreground/50" },
  listening: { label: "Listening", dot: "bg-emerald-500" },
  thinking: { label: "Thinking", dot: "bg-amber-500" },
  speaking: { label: "Speaking", dot: "bg-sky-500" },
};

type Filed = NonNullable<PostResponse["request"]>;

const subscribeNever = () => () => {};

/**
 * WorkBot's voice line: the caller speaks, WorkBot asks what it needs and
 * files the request. The reducer holds the call's rules; this component owns
 * the microphone, the recognizer and the synthesizer, and a text field feeds
 * the same reducer where the browser can't listen.
 */
export function VoiceLine({
  assistant,
  teamLabels,
  live = false,
}: {
  /** The assistant's name, from the customer's file. */
  assistant: string;
  /** Each team's label by its id, from the customer's file. */
  teamLabels: Record<string, string>;
  /** Whether the team can follow the call, on /admin/calls. */
  live?: boolean;
}) {
  const [voice, dispatch] = useReducer(next, IDLE);
  const [filed, setFiled] = useState<Filed>();
  const [notice, setNotice] = useState<string>();
  const [microphone, setMicrophone] = useState(false);
  const [typed, setTyped] = useState("");
  // What the team wrote, each under the turn it came after. The model never
  // reads them, so they aren't turns.
  const [notes, setNotes] = useState<
    { from: string; text: string; after: number }[]
  >([]);
  const [call, setCall] = useState<string>();
  const turnCount = voice.turns.length;
  const onFrame = useCallback(
    (frame: ServerFrame) => {
      if (frame.type !== "note") return;
      const { from, text } = frame;
      setNotes((all) => [...all, { from, text, after: turnCount }]);
    },
    [turnCount],
  );
  useRealtime({ on: live && voice.state !== "idle", call, onFrame });
  const listener = useRef<Listener>(undefined);
  const speaker = useRef<Speaker>(undefined);
  // Set when the reply filed the request: the call ends after that line,
  // since another turn would file a second request.
  const lastLine = useRef(false);
  const supported = useSyncExternalStore(
    subscribeNever,
    speechSupported,
    () => false,
  );

  function startCall(withMicrophone: boolean) {
    setFiled(undefined);
    setNotice(undefined);
    setNotes([]);
    setCall(crypto.randomUUID());
    lastLine.current = false;
    dispatch({ type: "start" });
    if (!withMicrophone) return;
    speaker.current = webSpeechSpeaker();
    listener.current = webSpeechListener({
      onFatal: () => {
        setNotice("The microphone is off or missing, so type instead.");
        setMicrophone(false);
        listener.current = undefined;
      },
    });
    listener.current.start((text, final) =>
      dispatch({ type: "heard", text, final }),
    );
    setMicrophone(true);
  }

  // When the call ends, the devices stop.
  useEffect(() => {
    if (voice.state !== "idle") return;
    listener.current?.stop();
    listener.current = undefined;
    speaker.current?.stop();
    speaker.current = undefined;
  }, [voice.state]);
  useEffect(
    () => () => {
      listener.current?.stop();
      speaker.current?.stop();
    },
    [],
  );

  // Thinking: ask the route for the next line.
  const { state, turns } = voice;
  useEffect(() => {
    if (state !== "thinking") return;
    let current = true;
    (async () => {
      try {
        const response = await fetch("/api/voice", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ turns, call: live ? call : undefined }),
        });
        const body: unknown = await response.json();
        if (!response.ok) {
          const error = (body as { error?: string }).error;
          throw new Error(error ?? `${assistant} couldn't answer just now.`);
        }
        const reply = PostResponse.parse(body);
        // A request filed after a hang-up still shows, so the caller
        // doesn't file it again.
        if (reply.request) setFiled(reply.request);
        if (!current) return;
        if (reply.request) lastLine.current = true;
        dispatch({ type: "reply", text: reply.say });
      } catch (error) {
        if (!current) return;
        setNotice(error instanceof Error ? error.message : String(error));
        dispatch({ type: "stop" });
      }
    })();
    return () => {
      current = false;
    };
  }, [state, turns, assistant, call, live]);

  // Speaking: say the last line. When the caller cuts in, the state leaves
  // speaking early, and the cleanup cancels the speech; current stops the
  // cut-off line's late resolution from dispatching spoken.
  useEffect(() => {
    if (state !== "speaking") return;
    let current = true;
    const voiceOut = speaker.current;
    const done = () => {
      if (!current) return;
      dispatch({ type: lastLine.current ? "stop" : "spoken" });
    };
    if (voiceOut) void voiceOut.speak(turns.at(-1)?.text ?? "").then(done);
    else done();
    return () => {
      current = false;
      voiceOut?.stop();
    };
  }, [state, turns]);

  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = typed.trim();
    if (!text || voice.state === "thinking") return;
    if (voice.state === "idle") startCall(false);
    dispatch({ type: "heard", text, final: true });
    setTyped("");
  }

  const status = STATUS[voice.state];
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <span
          role="status"
          className="inline-flex items-center gap-2 rounded-full border px-3 py-1 text-sm"
        >
          <span aria-hidden className={cn("size-2 rounded-full", status.dot)} />
          {status.label}
        </span>
        {voice.state === "idle" ? (
          <Button
            size="sm"
            variant="outline"
            disabled={!supported}
            onClick={() => startCall(true)}
          >
            <Phone aria-hidden /> Start the call
          </Button>
        ) : (
          <Button
            size="sm"
            variant="outline"
            onClick={() => dispatch({ type: "stop" })}
          >
            <PhoneOff aria-hidden /> Hang up
          </Button>
        )}
      </div>

      {live && (
        <p className="text-sm text-muted-foreground">
          Your team can follow this call and write to you.
        </p>
      )}
      {!supported && (
        <p className="text-sm text-muted-foreground">
          This browser can&apos;t listen or speak here, so type what happened
          below.
        </p>
      )}
      {notice && <Notice text={notice} />}

      <Waveform on={microphone && voice.state !== "idle"} />

      {(voice.turns.length > 0 || voice.interim) && (
        <ol aria-label="Transcript" className="flex flex-col gap-4">
          {voice.turns.map((turn, index) => (
            <Fragment key={index}>
              <li
                className={cn(
                  "max-w-[85%] text-sm leading-relaxed",
                  turn.role === "caller"
                    ? "self-end rounded-2xl bg-muted px-4 py-2.5"
                    : "self-start",
                )}
              >
                {turn.text}
              </li>
              <TeamNotes notes={notes.filter((n) => n.after === index + 1)} />
            </Fragment>
          ))}
          {voice.interim && (
            <li className="max-w-[85%] self-end rounded-2xl bg-muted px-4 py-2.5 text-sm italic text-muted-foreground">
              {voice.interim}
            </li>
          )}
        </ol>
      )}

      {filed && (
        <div className="flex flex-col items-start gap-3 rounded-xl border p-4 text-sm">
          <p>
            Filed with the{" "}
            {(teamLabels[filed.team] ?? filed.team).toLowerCase()} team as{" "}
            <span className="font-semibold">{filed.title}</span>
          </p>
          <Link
            href={`/requests/${filed.id}`}
            className={buttonVariants({ size: "sm", variant: "outline" })}
          >
            Open the request <ArrowRight aria-hidden />
          </Link>
        </div>
      )}

      <form onSubmit={send} className="flex gap-2">
        <Input
          aria-label="Type what happened"
          placeholder="Or type what happened"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          maxLength={2_000}
        />
        <Button
          type="submit"
          variant="ghost"
          disabled={!typed.trim() || voice.state === "thinking"}
        >
          <Send aria-hidden /> Send
        </Button>
      </form>
    </div>
  );
}

/** What the team wrote, in the transcript but marked as theirs. */
function TeamNotes({ notes }: { notes: { from: string; text: string }[] }) {
  return notes.map(({ from, text }, index) => (
    <li
      key={index}
      className="max-w-[85%] self-start rounded-2xl border px-4 py-2.5 text-sm leading-relaxed"
    >
      <span className="block text-xs font-medium text-muted-foreground">
        {from}, from your team
      </span>
      {text}
    </li>
  ));
}

/** An error notice the screen reader announces as soon as it appears. */
export function Notice({ text }: { text: string }) {
  return (
    <p role="alert" className="text-sm text-destructive">
      {text}
    </p>
  );
}

/**
 * The microphone's samples as a line: an AnalyserNode on the getUserMedia
 * stream, drawn each frame. Flat when the call is off or the microphone is
 * refused; the stream and the audio context close when it turns off.
 */
function Waveform({ on }: { on: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (!element || !context) return;
    const draw = (samples?: Uint8Array) => {
      const { width, height } = element;
      context.clearRect(0, 0, width, height);
      context.strokeStyle = "#10b981";
      context.lineWidth = 2;
      context.beginPath();
      const points = samples?.length ?? 2;
      for (let i = 0; i < points; i++) {
        const x = (i / (points - 1)) * width;
        const y = samples ? (samples[i] / 255) * height : height / 2;
        if (i === 0) context.moveTo(x, y);
        else context.lineTo(x, y);
      }
      context.stroke();
    };
    draw();
    if (!on || !navigator.mediaDevices?.getUserMedia) return;

    let stopped = false;
    let frame = 0;
    let stream: MediaStream | undefined;
    let audio: AudioContext | undefined;
    navigator.mediaDevices
      .getUserMedia({ audio: true })
      .then((media) => {
        stream = media;
        if (stopped) return;
        audio = new AudioContext();
        const analyser = audio.createAnalyser();
        analyser.fftSize = 1024;
        audio.createMediaStreamSource(media).connect(analyser);
        const samples = new Uint8Array(analyser.fftSize);
        const tick = () => {
          analyser.getByteTimeDomainData(samples);
          draw(samples);
          frame = requestAnimationFrame(tick);
        };
        tick();
      })
      // Refused: the recognizer reports it too, so the line stays flat.
      .catch(() => {})
      .finally(() => {
        if (stopped) stream?.getTracks().forEach((track) => track.stop());
      });
    return () => {
      stopped = true;
      cancelAnimationFrame(frame);
      stream?.getTracks().forEach((track) => track.stop());
      void audio?.close();
      draw();
    };
  }, [on]);

  return (
    <div className="rounded-xl border px-1">
      <canvas
        ref={canvas}
        width={640}
        height={96}
        aria-hidden
        className="h-24 w-full"
      />
    </div>
  );
}
