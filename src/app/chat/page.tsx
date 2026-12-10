import type { Metadata } from "next";

import { Chat } from "@/components/chat/chat";

export const metadata: Metadata = { title: "Chat" };

export default function ChatPage() {
  return (
    <main className="mx-auto flex h-[calc(100dvh-8rem)] w-full max-w-3xl flex-col px-4 py-6">
      <h1 className="mb-4 text-2xl font-bold">Chat</h1>
      <Chat className="flex-1 rounded-lg border" />
    </main>
  );
}
