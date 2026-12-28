import type { Metadata } from "next";

import { Chat } from "@/components/chat/chat";
import { customer } from "@/lib/customer";
import { SignedIn } from "@/components/signed-in";

export const metadata: Metadata = {
  title: "Assistant",
  description: "WorkBot's assistant, inside the admin console.",
};

/**
 * The console's assistant: the same Chat and /api/chat as the public page,
 * with its own conversation id, so the two conversations never mix.
 */
export default function AssistantPage() {
  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">Assistant</h1>
      <SignedIn role="viewer">
        <Chat
          assistant={customer.assistant}
          id="admin-assistant"
          className="mt-6 h-[32rem] rounded-lg border"
        />
      </SignedIn>
    </>
  );
}
