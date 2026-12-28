import {
  ConnectGitHubForm,
  DisconnectGitHubButton,
} from "@/app/settings/_components/connect-github";
import { currentUser } from "@/lib/auth";
import { connections } from "@/lib/credentials";
import { customer } from "@/lib/customer";
import { GITHUB_REPO, SECRETS_KEY } from "@/lib/env";
import { permits } from "@/lib/roles";

const day = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeZone: "UTC",
});

/**
 * The accounts the signed-in user connected. Only someone whose role can
 * write to the tickets sees it: nobody else's token would ever be used.
 */
export async function Connections() {
  const user = await currentUser();
  if (!GITHUB_REPO || !user || !permits(user.role, "agent")) return null;
  const since = (await connections("github")).get(user.id);
  return (
    <section className="mt-12 grid gap-5">
      <div className="grid gap-1">
        <h2 className="text-xl font-semibold">Connections</h2>
        <p className="text-muted-foreground">
          Connect your own GitHub token, and the tickets and comments{" "}
          {customer.assistant} writes for you carry your name. Without one, they
          carry WorkBot&apos;s.
        </p>
      </div>
      <div className="grid gap-4 rounded-xl border bg-card px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="font-medium">GitHub</h3>
            <p className="text-sm text-muted-foreground">
              {since
                ? `Connected since ${day.format(since)}.`
                : "Not connected."}
            </p>
          </div>
          {since && <DisconnectGitHubButton />}
        </div>
        {SECRETS_KEY ? (
          <ConnectGitHubForm repository={GITHUB_REPO} connected={!!since} />
        ) : (
          <p className="text-sm text-muted-foreground">
            Connecting is off until an admin sets SECRETS_KEY.
          </p>
        )}
      </div>
    </section>
  );
}
