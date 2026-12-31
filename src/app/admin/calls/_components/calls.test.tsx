import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { Calls, LiveCall } from "@/app/admin/calls/_components/calls";
import type { Call } from "@/lib/realtime-model";

const call: Call = {
  call: "3f2a9c1d",
  ended: false,
  lines: [
    { type: "turn", call: "3f2a9c1d", role: "caller", text: "It leaks." },
    { type: "turn", call: "3f2a9c1d", role: "workbot", text: "Where?" },
    { type: "note", call: "3f2a9c1d", from: "Ana", text: "On my way." },
  ],
};
const show = (props: Partial<Parameters<typeof LiveCall>[0]> = {}) =>
  renderToStaticMarkup(
    <LiveCall
      call={call}
      assistant="WorkBot"
      canWrite
      onNote={() => true}
      {...props}
    />,
  );

describe("LiveCall", () => {
  it("names who said each line", () => {
    const text = show().replace(/<[^>]+>/g, "");
    expect(text).toContain("Caller: It leaks.");
    expect(text).toContain("WorkBot: Where?");
    expect(text).toContain("Ana, to the caller: On my way.");
  });

  it("offers the note field to who can write, until the call ends", () => {
    expect(show()).toContain("Write to the caller");
    expect(show({ canWrite: false })).not.toContain("Write to the caller");
    const ended = show({ call: { ...call, ended: true } });
    expect(ended).not.toContain("Write to the caller");
    expect(ended).toContain("Ended");
  });
});

describe("Calls", () => {
  it("says so when the site has no live-call server", () => {
    const html = renderToStaticMarkup(
      <Calls assistant="WorkBot" live={false} canWrite />,
    );
    expect(html).toContain("Not connected");
    expect(html).toContain("has no live-call server");
  });
});
