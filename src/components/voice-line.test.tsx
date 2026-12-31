import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  type RecognitionConstructor,
  Notice,
  speakingTime,
  VoiceLine,
  webSpeechListener,
  webSpeechSpeaker,
} from "@/components/voice-line";

/** A recognizer that records its starts, to stand in for the browser's. */
function fakeRecognition() {
  const instances: FakeRecognition[] = [];
  class FakeRecognition {
    continuous = false;
    interimResults = false;
    lang = "";
    onresult: ((event: unknown) => void) | null = null;
    onerror: ((event: { error: string }) => void) | null = null;
    onend: (() => void) | null = null;
    starts = 0;
    constructor() {
      instances.push(this);
    }
    start() {
      this.starts++;
    }
    stop() {
      this.onend?.();
    }
    /** Delivers results, the last one being the latest. */
    say(...results: [string, boolean][]) {
      this.onresult?.({
        resultIndex: 0,
        results: results.map(([transcript, isFinal]) => ({
          isFinal,
          0: { transcript },
        })),
      });
    }
  }
  return {
    Recognition: FakeRecognition as unknown as RecognitionConstructor,
    instances,
  };
}

describe("webSpeechListener", () => {
  it("reports the latest result and restarts on end until stopped", () => {
    const { Recognition, instances } = fakeRecognition();
    const heard: [string, boolean][] = [];
    const listener = webSpeechListener({ Recognition });

    listener.start((text, final) => heard.push([text, final]));
    const recognition = instances[0];
    expect(recognition).toMatchObject({
      continuous: true,
      interimResults: true,
    });

    recognition.say(["The printer", false]);
    recognition.say(["The printer is down. ", true], [" Since", false]);
    expect(heard).toEqual([
      ["The printer", false],
      ["Since", false],
    ]);

    // Chrome ends a continuous recognition on its own: it starts again.
    recognition.onend?.();
    expect(recognition.starts).toBe(2);

    listener.stop();
    expect(recognition.starts).toBe(2);
  });

  it("stops for good when the microphone is refused", () => {
    const { Recognition, instances } = fakeRecognition();
    const onFatal = vi.fn();
    webSpeechListener({ Recognition, onFatal }).start(() => {});

    instances[0].onerror?.({ error: "no-speech" });
    instances[0].onend?.();
    expect(instances[0].starts).toBe(2);

    instances[0].onerror?.({ error: "not-allowed" });
    instances[0].onend?.();
    expect(onFatal).toHaveBeenCalledWith("not-allowed");
    expect(instances[0].starts).toBe(2);
  });
});

describe("webSpeechSpeaker", () => {
  afterEach(() => vi.useRealTimers());

  /** A synthesizer that keeps the utterances it's given. */
  function fakeSynth() {
    class Utterance {
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(public text: string) {}
    }
    const spoken: Utterance[] = [];
    const synth = {
      speak: (u: Utterance) => void spoken.push(u),
      cancel: vi.fn(() => spoken.at(-1)?.onerror?.()),
    };
    return {
      speaker: webSpeechSpeaker(
        synth as never,
        Utterance as unknown as typeof SpeechSynthesisUtterance,
      ),
      spoken,
      synth,
    };
  }

  it("resolves when the line ends, or when stop() cuts it off", async () => {
    const { speaker, spoken, synth } = fakeSynth();

    const first = speaker.speak("Who is affected?");
    expect(spoken[0].text).toBe("Who is affected?");
    spoken[0].onend?.();
    await expect(first).resolves.toBeUndefined();

    const second = speaker.speak("And since when?");
    speaker.stop();
    expect(synth.cancel).toHaveBeenCalledOnce();
    await expect(second).resolves.toBeUndefined();
  });

  it("resolves on a timer sized to the text when end never comes", async () => {
    vi.useFakeTimers();
    const { speaker } = fakeSynth();
    let done = false;
    void speaker.speak("A line Chrome never finishes.").then(() => {
      done = true;
    });

    await vi.advanceTimersByTimeAsync(
      speakingTime("A line Chrome never finishes.") - 1,
    );
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toBe(true);
  });
});

describe("Notice", () => {
  it("announces its text to screen readers as an alert", () => {
    const html = renderToStaticMarkup(<Notice text="The microphone is off." />);

    expect(html).toMatch(
      /<p role="alert"[^>]*text-destructive[^>]*>The microphone is off\.<\/p>/,
    );
  });
});

describe("VoiceLine", () => {
  it("tells the caller that the team can follow, only where it can", () => {
    const html = (live: boolean) =>
      renderToStaticMarkup(
        <VoiceLine
          assistant="WorkBot"
          teamLabels={{ support: "Support" }}
          live={live}
        />,
      );
    expect(html(true)).toContain("Your team can follow this call");
    expect(html(false)).not.toContain("Your team can follow this call");
  });

  it("renders idle, with Start the call and the text field", () => {
    const html = renderToStaticMarkup(
      <VoiceLine assistant="WorkBot" teamLabels={{ support: "Support" }} />,
    );

    expect(html).toContain('role="status"');
    expect(html).not.toContain('role="alert"');
    expect(html).toContain("Idle");
    expect(html).toContain("Start the call");
    expect(html).toContain('placeholder="Or type what happened"');
    expect(html).toContain("<canvas");
    // The server can't tell whether the browser listens, so it offers typing.
    expect(html).toContain("type what happened below");
    expect(html).not.toContain("Hang up");
  });
});
