import { serve } from "inngest/next";

import { inngest } from "@/inngest/client";
import { functions } from "@/inngest/functions";

// The Inngest SDK's handler: the engine reads the function list with GET,
// syncs with PUT, and runs each step with POST.
export const { GET, POST, PUT } = serve({ client: inngest, functions });
