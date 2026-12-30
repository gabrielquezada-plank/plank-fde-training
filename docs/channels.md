# Slack

How WorkBot answers in Slack, and how to connect it. SMS and WhatsApp are in
[`config.md`](config.md#sms-and-whatsapp). **It has never run against a real Slack workspace:** the
tests and a run of the built app used a stand-in for Slack.

## How it behaves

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

## Connect it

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

## The manifest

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

## How it is built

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
