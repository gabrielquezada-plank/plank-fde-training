import { ConfirmButton } from "@/components/confirm-button";
import { LinkCode } from "@/components/link-code";
import { currentUser } from "@/lib/auth";
import { makeSlackCode, unlinkChannel } from "@/lib/channel-actions";
import { CHANNEL_LABELS } from "@/lib/channel-model";
import { listLinks } from "@/lib/channels";
import { customer } from "@/lib/customer";
import { SLACK_BOT_TOKEN, SLACK_SIGNING_SECRET } from "@/lib/env";
import { memoryOwner } from "@/lib/memory-owner";

const day = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeZone: "UTC",
});

/** The phones and Slack accounts linked to the caller, and a code for Slack. */
export async function Channels() {
  const [user, person] = [await currentUser(), await memoryOwner()];
  const links = person ? await listLinks(person) : [];
  if (!user && links.length === 0) return null;
  return (
    <section className="mt-12 grid gap-5">
      <div className="grid gap-1">
        <h2 className="text-xl font-semibold">Linked channels</h2>
        <p className="text-muted-foreground">
          What a linked phone writes joins your chat with {customer.assistant}
          {user && ", and a linked phone or Slack can do what your role can"}.
          Unlink one you lost or don&apos;t know.
        </p>
      </div>
      {links.length > 0 && (
        <ul className="divide-y rounded-xl border bg-card">
          {links.map(({ id, channel, ending, since }) => (
            <li
              key={id}
              className="flex flex-wrap items-center justify-between gap-4 px-4 py-3"
            >
              <div>
                <p className="font-medium">
                  {CHANNEL_LABELS[channel]}
                  {ending && ` ending in ${ending}`}
                </p>
                <p className="text-sm text-muted-foreground">
                  Linked since {day.format(since)}.
                </p>
              </div>
              <ConfirmButton
                action={unlinkChannel.bind(null, id)}
                title={`Unlink this ${CHANNEL_LABELS[channel]}?`}
                description="What it writes from now on is a conversation of its own. What it wrote before stays in yours."
                confirmLabel="Unlink"
              >
                Unlink
              </ConfirmButton>
            </li>
          ))}
        </ul>
      )}
      {user && (
        <LinkCode label="Link Slack" make={makeSlackCode}>
          Send this to {customer.assistant} in Slack, as a direct message. An
          administrator can read what is written to it there.
          {!(SLACK_BOT_TOKEN && SLACK_SIGNING_SECRET) &&
            ` ${customer.assistant} isn't connected to Slack here, so there is nowhere to send it for now.`}
        </LinkCode>
      )}
    </section>
  );
}
