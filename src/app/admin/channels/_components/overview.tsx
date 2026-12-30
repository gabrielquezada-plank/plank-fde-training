import Link from "next/link";

import { timeOf } from "@/app/admin/inbox/_components/inbox-table";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { requireUser } from "@/lib/auth";
import { CHANNEL_LABELS, whoIs } from "@/lib/channel-model";
import { missingFor } from "@/lib/channel-status";
import { type ChannelSender, listSenders } from "@/lib/channels";
import {
  type ChannelConversation,
  listChannelConversations,
} from "@/lib/history";

const CHANNELS = ["sms", "whatsapp", "slack"] as const;

/** What is on, who wrote and what was said. Only admins may see it. */
export async function Overview() {
  await requireUser("admin");
  const [conversations, senders] = await Promise.all([
    listChannelConversations(),
    listSenders(),
  ]);
  return (
    <div className="grid gap-10">
      <ul className="grid gap-3 sm:grid-cols-3">
        {CHANNELS.map((channel) => (
          <ChannelCard
            key={channel}
            label={CHANNEL_LABELS[channel]}
            missing={missingFor(channel)}
          />
        ))}
      </ul>
      <section className="grid gap-3">
        <h2 className="text-xl font-semibold">Conversations</h2>
        <ConversationTable conversations={conversations} />
      </section>
      <section className="grid gap-3">
        <h2 className="text-xl font-semibold">Who wrote</h2>
        <SenderTable senders={senders} />
      </section>
    </div>
  );
}

export function ChannelCard({
  label,
  missing,
}: {
  label: string;
  missing: string[];
}) {
  return (
    <li className="rounded-xl border bg-card p-4">
      <p className="flex items-center justify-between gap-2 font-medium">
        {label}
        <Badge variant={missing.length === 0 ? "secondary" : "outline"}>
          {missing.length === 0 ? "Set up" : "Off"}
        </Badge>
      </p>
      {missing.length > 0 && (
        <p className="mt-2 text-sm wrap-anywhere text-muted-foreground">
          Missing: {missing.join(", ")}
        </p>
      )}
    </li>
  );
}

export function ConversationTable({
  conversations,
}: {
  conversations: ChannelConversation[];
}) {
  if (conversations.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">No conversations yet.</p>
    );
  }
  return (
    <div className="rounded-xl border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="px-3">With</TableHead>
            <TableHead className="px-3">Channels</TableHead>
            <TableHead className="px-3">Messages</TableHead>
            <TableHead className="px-3">Last message</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {conversations.map(
            ({ id, person, name, channels, count, updatedAt }) => (
              <TableRow key={id}>
                <TableCell className="px-3 py-2.5">
                  <Link
                    href={`/admin/channels/${encodeURIComponent(id)}`}
                    className="font-medium underline-offset-4 hover:underline"
                  >
                    {whoIs(person, name)}
                  </Link>
                </TableCell>
                <TableCell className="px-3 py-2.5">
                  {channels
                    .map((channel) => CHANNEL_LABELS[channel])
                    .join(", ")}
                </TableCell>
                <TableCell className="px-3 py-2.5 tabular-nums">
                  {count}
                </TableCell>
                <TableCell className="px-3 py-2.5 text-muted-foreground tabular-nums">
                  {timeOf(updatedAt.toISOString())}
                </TableCell>
              </TableRow>
            ),
          )}
        </TableBody>
      </Table>
    </div>
  );
}

export function SenderTable({ senders }: { senders: ChannelSender[] }) {
  if (senders.length === 0) {
    return <p className="text-sm text-muted-foreground">Nobody yet.</p>;
  }
  return (
    <div className="rounded-xl border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="px-3">From</TableHead>
            <TableHead className="px-3">Linked to</TableHead>
            <TableHead className="px-3">Can be answered</TableHead>
            <TableHead className="px-3">Last wrote</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {senders.map((sender) => (
            <TableRow key={sender.id}>
              <TableCell className="px-3 py-2.5">
                {CHANNEL_LABELS[sender.channel]}
                {sender.ending && (
                  <span className="text-muted-foreground tabular-nums">
                    {" "}
                    …{sender.ending}
                  </span>
                )}
              </TableCell>
              <TableCell className="px-3 py-2.5">
                {sender.person ? whoIs(sender.person, sender.name) : "Nobody"}
              </TableCell>
              <TableCell className="px-3 py-2.5">
                {sender.optedOut
                  ? "No: they sent STOP"
                  : sender.channel === "whatsapp" && !sender.open
                    ? "By template: over 24 hours"
                    : "Yes"}
              </TableCell>
              <TableCell className="px-3 py-2.5 text-muted-foreground tabular-nums">
                {timeOf(sender.wroteAt.toISOString())}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
