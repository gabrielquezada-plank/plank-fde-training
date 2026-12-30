# Channels

[What each channel's reply looks like](#replies), [how a conversation reaches a person](#hand-offs), and
how WorkBot answers [in Slack](#slack). Connecting SMS and WhatsApp is in
[`config.md`](config.md#sms-and-whatsapp).

## Replies

The model is told how to write for the channel, in a message after the cached prompt. Whatever it writes
is then turned into what the channel shows (`src/lib/channel-format.ts`).

| Channel  | What arrives                                                             | Longest          |
| -------- | ------------------------------------------------------------------------ | ---------------- |
| Web      | Markdown. The model gets no line, so its measured prompt stays as it was | no limit of ours |
| SMS      | plain words, no emoji, plain quotes and dashes                           | 1,600 characters |
| WhatsApp | WhatsApp's bold, italic, strikethrough and code                          | 1,600 characters |
| Slack    | Markdown, or a card that names the tools, both by the Chat SDK           | 11,000           |

- **On SMS and WhatsApp** a link becomes its words and its address, a heading a line, and a table row
  "Size: Small; Price: $5".
- **A longer reply** is cut at a word and says so. The whole one stays in the conversation.
- **An SMS** is billed by segments of 160 characters, or 70 once one character is outside the basic
  alphabet. That is why emoji and curly quotes go. An accented letter stays, and may cost more.
- **On SMS and WhatsApp a sender who isn't a linked user is a customer,** and the model is told so: it
  answers from the documents, names no internal team, and hands off when they need a person. The web's
  signed-out visitor may be staff, so nothing is said there.

## Hand-offs

When someone asks for a person, on any channel, the assistant calls `hand_off` (`src/lib/handoff.ts`). It
files a high-priority request for the `handOffs` team of the customer's file, with where to reply, the
reason and what was said, on every channel the conversation was on.

- **The model gives only the reason.** The conversation, where to reply and the team come from the code.
- **Where to reply:** the phone number, the Slack thread, or the user's name. A visitor who isn't signed
  in on the web has to write an email address first.
- **One open request for each conversation.** Asking again, or giving more, such as an order
  number, adds what was said since to it. Nothing tells the team that it grew. Once someone marks it done, the person can ask again.
- **Limits in a day:** 5 for a person, and 10 for a phone, a Slack account or a visitor's network address.
- **Nobody can reply from WorkBot.** The team answers with its own phone or mail.

## Slack

**How WorkBot answers in Slack, and how to connect it.** **It has never run against a real Slack workspace:** the
tests and a run of the built app used a stand-in for Slack.

### How it behaves

- **A mention starts a thread.** After it, WorkBot answers every message in that thread without being
  mentioned. It sees nothing written before the mention.
- **The thread is the conversation.** It belongs to the thread, not to a person, and isn't in the web
  chat's list. A direct message works the same way, without a mention.
- **Each author has their own role.** Someone who never linked their account gets the public's tools.
- **Everyone in the channel reads the reply,** as with anything its author posts there. Ask about
  internal matters in a direct message.
- **A channel shared with another company** gets the public's tools, whoever asks.
- **Memories** are used and kept in direct messages only.
- **A reply that used tools** is a card that names them.
- **WorkBot stops following a thread** when its conversation is deleted, 30 days after the last message
  (`retentionDays.conversations`).

### Connect it

1. At [api.slack.com/apps](https://api.slack.com/apps), choose **Create New App**, then **From a
   manifest**, and paste the manifest below with your app's address in `request_url`.
2. Install it to the workspace. Copy the **Bot User OAuth Token** (OAuth & Permissions) and the
   **Signing Secret** (Basic Information).
3. Set `SLACK_BOT_TOKEN` and `SLACK_SIGNING_SECRET` in the deployment, and deploy. Then, in **Event
   Subscriptions**, retry the address: Slack checks that it answers, which it can't without the keys.
4. In a channel, `/invite @WorkBot`, then mention it.
5. Each employee opens `/settings`, makes a code with **Link Slack**, and sends it to WorkBot as a direct
   message. `unlink` ends it.

Slack needs a public address: a deployment, or a tunnel to your machine. One deployment serves one
workspace.

### The manifest

```yaml
display_information:
  name: WorkBot
  description: Answers questions about the company and its requests
features:
  app_home:
    home_tab_enabled: false
    messages_tab_enabled: true
    messages_tab_read_only_enabled: false
  bot_user:
    display_name: WorkBot
    always_online: true
oauth_config:
  scopes:
    bot:
      - app_mentions:read # a mention, which starts a thread
      - channels:history # the messages of a thread in a public channel
      - groups:history # the same in a private channel
      - im:history # direct messages
      - chat:write # its replies
      - users:read # the name of who wrote, so the model can tell people apart
settings:
  event_subscriptions:
    request_url: https://<your app>/api/webhooks/slack
    bot_events:
      - app_mention
      - message.channels
      - message.groups
      - message.im
  org_deploy_enabled: false
  socket_mode_enabled: false
  token_rotation_enabled: false
```

**Slack sends WorkBot every message of a channel it is in,** because following a thread without mentions
needs `message.channels`. WorkBot drops the ones outside its threads before it stores or logs anything.

### How it is built

- `src/app/api/webhooks/slack/route.ts` answers at once, and the turn runs after the response, for up to
  300 seconds. Slack waits 3 seconds and sends an event again up to 3 times.
- `src/lib/bot.ts` checks the signature, drops what isn't for the bot, and hands the rest to the
  [Chat SDK](https://chat-sdk.dev). `chat` and `@chat-adapter/slack` stay on the same version.
- `src/lib/chat-state.ts` is the SDK's state over WorkBot's table `chat_state`: threads, locks, queues,
  duplicates and names.
- **Messages that arrive during a turn wait,** and each then gets its own turn, up to 50 in a thread and
  for 10 minutes.
- **If the server stops during a turn, that reply is lost.** SMS and WhatsApp survive that, because
  Inngest runs them. Messages that waited are answered when someone writes in the thread again, within
  the 10 minutes.
- `SLACK_API_URL`, read by the SDK itself, changes Slack's host: a stand-in for tests.
