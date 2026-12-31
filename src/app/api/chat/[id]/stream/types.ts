import { z } from "zod";

import { ConversationId } from "@/app/api/chat/types";

/** The conversation, from the address. Someone else's answers as an idle one. */
export const Params = z.object({ id: ConversationId });

/** DELETE ?reply=…: the reply to stop, so a late stop can't end a newer one. */
export const DeleteRequest = z.object({ reply: z.string().min(1).max(100) });
