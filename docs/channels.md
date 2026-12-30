# Channels

[What each channel's reply looks like](#replies), [how a conversation reaches a person](#hand-offs), and
how WorkBot answers [in Slack](#slack). Then [trying it on your machine](#try-it-on-your-machine),
[what going live needs](#going-live), [what is still unproven](#what-is-unproven) and
[what isn't built](#what-isnt-built). The settings for SMS and WhatsApp are in
[`config.md`](config.md#sms-and-whatsapp).

An admin sees all of it at `/admin/channels`: what each channel still misses, who wrote, what became of
each reply, and each conversation that a phone or Slack took part in, whole. A chat that stayed on the
web isn't there.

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
  number, adds what was said since to it. Nothing tells the team that it grew. It starts with
  up to 20,000 characters of the conversation and stops at 60,000 in all, which it says. Once someone marks it done, the person can ask again.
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

## Try it on your machine

It needs no account. The model's answers are real, on the Anthropic key: the run below cost $0.003.

1. In `.env.local`, set `APP_URL=http://localhost:3000`, and `TWILIO_AUTH_TOKEN` to a made-up value from
   `openssl rand -hex 16`. Leave `TWILIO_ACCOUNT_SID` empty, so nothing can leave the machine.
2. Run `pnpm dev`, and `pnpm inngest` in another terminal.
3. On `/chat`, ask something, then choose **Continue on your phone** for a code.
4. Send it as a phone would. The command signs the message as Twilio does, and takes only numbers
   reserved for fiction:

   ```sh
   pnpm channels:send whatsapp +15105550142 "link <code>"
   pnpm channels:send whatsapp +15105550142 "And what if nobody is there when it comes?"
   ```

5. Open the chat again: the new turns say "via WhatsApp". `/admin/channels` has the conversation, and
   each reply as failed, "no Twilio account is configured".

**The run of 2026-12-30:** a built app, its own database and Inngest's dev server. A visitor asked about
delivery on the web, linked a WhatsApp number, asked "what if nobody is there when it comes?" and got the
answer for that delivery, then reported 2 broken boxes and asked for a person. `hand_off` filed the
request with both channels' messages. 3 turns on Haiku, 10 model calls with the memories, $0.0026.

If a dev server keeps reloading after a build or `pnpm typecheck`, restart it: those rewrite
`next-env.d.ts`, which it watches.

## Going live

Every channel needs a deployment on a public address, `INNGEST_EVENT_KEY` and `INNGEST_SIGNING_KEY` for
SMS and WhatsApp, and a customer who has agreed to the retention windows (`retentionDays`). New tables
are made when the new version first starts. The rules below are the vendors' own, read on 2026-12-30.
Check them again before you start: some reviews take weeks.

**First, a privacy notice.** It should say that an AI answers, that an administrator can read what is
written on these channels, and how long it is kept. The app says the second only beside the codes it
shows, so someone who just texts the number never sees it.

**SMS**

- A paid Twilio account and a number, in the customer's file as `numbers.sms`.
- An ordinary 10-digit number that texts the US:
  [register a brand and a campaign](https://www.twilio.com/docs/messaging/compliance/a2p-10dlc).
  Unregistered traffic is filtered more and costs more.
- A toll-free number for the US and Canada:
  [Twilio has to verify it](https://www.twilio.com/docs/messaging/compliance/toll-free/console-onboarding)
  before it can send.
- The webhook's address on the number, and the 3 settings, as in [`config.md`](config.md#sms-and-whatsapp).

**WhatsApp**

- [A sender](https://www.twilio.com/docs/whatsapp/self-sign-up): a paid Twilio account, a Meta Business
  Portfolio, a number not already on WhatsApp, and Meta's verification of the business, which can take
  several weeks. Meta also reviews the name people see.
- The number in the customer's file as `numbers.whatsapp`, and the same webhook.
- [A template that WhatsApp approved](https://www.twilio.com/docs/whatsapp/key-concepts), in
  `TWILIO_TEMPLATE_SID`. Over 24 hours after someone last wrote, nothing else may be sent.
- [An opt-in](https://whatsappbusiness.com/policy/) before the business contacts someone. WorkBot only
  answers people who wrote first, and collects none, so don't use it to write first.

**Slack**

- An app made from [the manifest](#the-manifest), installed in the workspace, and its 2 keys, as in
  [Connect it](#connect-it).

**Then check each one:** write from a real phone or workspace, see the reply arrive, see it reach
Delivered on `/admin/channels`, send STOP and START, and ask for a person.

## What is unproven

The code for these runs in tests or against a stand-in, and never ran against the real service:

- Any message reaching a phone, Twilio's reports on it, and its trying again when the app is down.
- Twilio's own signature. Ours matches the example in the tests of its SDK.
- A WhatsApp template after 24 hours.
- Anything in Slack.
- The workflow on Inngest Cloud.

## What isn't built

- **iMessage.** [Apple Messages for Business](https://register.apple.com/resources/messages/messaging-documentation/)
  goes through a provider that Apple approved, and Apple reviews the experience before it opens.
- **Quiet hours.** A reply goes out at any hour, since it answers someone who just wrote.
- **Typing indicators, and attachments.** A photo gets a reply that WorkBot reads only text.
- **An alert when a hand-off arrives.** The team has to look at its requests.
- **A reply by a person from WorkBot.** They use their own phone or mail.
- **A record of which admin opened a conversation.**
