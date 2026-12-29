import { isToolUIPart, type UIMessage } from "ai";

import { Markdown } from "@/components/chat/markdown";
import { ToolCall } from "@/components/chat/tool-call";
import { CHANNEL_LABELS, channelOf } from "@/lib/channel-model";

/**
 * A user message as a bubble; an assistant message as Markdown for its text
 * parts and a ToolCall for each tool part, in the order they arrived. One that
 * came by another channel says which.
 */
export function Message({ message }: { message: UIMessage }) {
  const channel = channelOf(message);
  const label = channel !== "web" && (
    <p className="text-xs text-muted-foreground">
      via {CHANNEL_LABELS[channel]}
    </p>
  );
  if (message.role === "user") {
    const text = message.parts
      .map((part) => (part.type === "text" ? part.text : ""))
      .join("");
    return (
      <div className="flex flex-col items-end gap-1">
        <div className="max-w-[80%] rounded-2xl bg-primary px-4 py-2 whitespace-pre-wrap text-primary-foreground">
          {text}
        </div>
        {label}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {label}
      {message.parts.map((part, index) => {
        if (part.type === "text") {
          return <Markdown key={index}>{part.text}</Markdown>;
        }
        if (isToolUIPart(part)) {
          return <ToolCall key={part.toolCallId} part={part} />;
        }
        return null;
      })}
    </div>
  );
}
