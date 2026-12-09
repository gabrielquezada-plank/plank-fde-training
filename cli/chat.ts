// WorkBot in the terminal: a thin loop around a Session. `pnpm chat` runs it
// with Node's --env-file-if-exists=.env.local, so the API key comes from that
// file. Lines come through readline's async iterator, so piped input works
// too: printf 'question\n/exit\n' | pnpm chat
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";

import { providers, type Completion } from "@/lib/providers";
import { research } from "@/lib/research";
import { Session } from "@/lib/session";
import { SYSTEM_PROMPT } from "@/lib/system-prompt";
import { registry } from "@/lib/tools";

const DIM = "\x1b[2m";
const RESET = "\x1b[0m";

const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;

const HELP = `Commands:
  /model [provider] [model]  switch models, or list them with no arguments
  /system [text]             show the system prompt, or replace it
  /research <question>       answer from the policies (and the web, with
                             a Brave key), citing each source
  /cost                      tokens and dollars so far
  /help                      this list
  /exit                      quit`;

async function main() {
  const { values } = parseArgs({
    options: {
      // The Claude Code subscription by default; --provider anthropic uses
      // the API key, which costs money.
      provider: { type: "string", default: "claude-cli" },
      model: { type: "string" },
      effort: { type: "string" },
      temperature: { type: "string" },
      "max-tokens": { type: "string" },
    },
  });

  const provider = findProvider(values.provider)?.();
  if (!provider) fail(`Unknown provider: ${values.provider}.`);
  const effort = values.effort as Completion["effort"];
  if (effort && !EFFORTS.includes(effort)) {
    fail(`--effort must be one of ${EFFORTS.join(", ")}.`);
  }
  const temperature = numberFlag("--temperature", values.temperature);
  const maxTokens = numberFlag("--max-tokens", values["max-tokens"]);

  const session = new Session(
    provider,
    values.model ?? provider.models[0].id,
    SYSTEM_PROMPT,
    { effort, temperature, maxTokens, tools: registry() },
  );

  const interactive = process.stdin.isTTY;
  const prompt = () => {
    // Only a person at a terminal needs a prompt; piped output stays clean.
    if (interactive) process.stdout.write("> ");
  };

  if (interactive) {
    console.log(
      `WorkBot on ${provider.name} ${session.model}. /help for commands.`,
    );
  }
  prompt();
  for await (const raw of createInterface({ input: process.stdin })) {
    const line = raw.trim();
    if (!line) {
      prompt();
      continue;
    }
    if (line.startsWith("/")) {
      const [command, ...args] = line.split(/\s+/);
      if (command === "/exit") break;
      if (command === "/research") await runResearch(session, line);
      else runCommand(session, command, args, line);
    } else {
      try {
        await session.send(line, {
          text: (delta) => process.stdout.write(delta),
          // Each call as it happens, dimmed, with its input and result.
          tool: (call) =>
            process.stdout.write(
              `${DIM}[${call.name} ${JSON.stringify(call.input)} → ` +
                `${call.isError ? "error: " : ""}${call.result}]${RESET}\n`,
            ),
        });
        process.stdout.write("\n");
      } catch (error) {
        // The failed turn left nothing in the history, so the next line
        // carries on from the last good turn.
        console.error(`\nError: ${(error as Error).message}`);
      }
    }
    prompt();
  }
}

function runCommand(
  session: Session,
  command: string,
  args: string[],
  line: string,
) {
  switch (command) {
    case "/model": {
      if (args.length === 0) {
        for (const [name, create] of Object.entries(providers)) {
          for (const model of create().models) {
            const current =
              name === session.provider.name && model.id === session.model;
            const price = model.price
              ? `$${model.price.input} / $${model.price.output} per million tokens`
              : "no published price";
            console.log(
              `${current ? "*" : " "} ${name} ${model.id}  (${price})`,
            );
          }
        }
        return;
      }
      // /model <provider> [model] or /model <model> on the current provider.
      const named = findProvider(args[0]);
      const provider = named ? named() : session.provider;
      const model = (named ? args[1] : args[0]) ?? provider.models[0].id;
      if (!named && args.length > 1) {
        console.error(`Unknown provider: ${args[0]}.`);
        return;
      }
      // A model id that is not on the list is used anyway, and counted as
      // unpriced.
      session.use(provider, model);
      console.log(`Now on ${provider.name} ${model}.`);
      return;
    }
    case "/system": {
      const text = line.slice("/system".length).trim();
      if (text) {
        session.system = text;
        console.log("System prompt replaced.");
      } else {
        console.log(session.system);
      }
      return;
    }
    case "/cost": {
      const cost = session.cost();
      console.log(
        `${cost.inputTokens} input and ${cost.outputTokens} output tokens, $${cost.dollars.toFixed(6)}`,
      );
      if (cost.unpriced.length > 0) {
        console.log(
          `Not priced (no published price): ${cost.unpriced.join(", ")}`,
        );
      }
      return;
    }
    case "/help":
      console.log(HELP);
      return;
    default:
      console.error(`Unknown command: ${command}. /help lists them.`);
  }
}

async function runResearch(session: Session, line: string) {
  const question = line.slice("/research".length).trim();
  if (!question) {
    console.error("Usage: /research <question>");
    return;
  }
  const provider = session.provider;
  // The provider's smallest model plans; the session's model does the rest.
  const small =
    provider.models.find((m) => m.id.includes("haiku"))?.id ?? session.model;
  try {
    const { answer } = await research(
      question,
      provider,
      {
        step: (message) => process.stdout.write(`${DIM}${message}…${RESET}\n`),
        text: (delta) => process.stdout.write(delta),
        // /cost counts every call of the chain.
        spend: (model, usage) => session.record(model, usage, provider),
      },
      { models: { small, large: session.model } },
    );
    process.stdout.write("\n");
    // Only a finished run enters the conversation.
    session.history.push(
      { role: "user", content: question },
      { role: "assistant", content: answer },
    );
  } catch (error) {
    console.error(`\nResearch failed: ${(error as Error).message}`);
  }
}

function findProvider(name: string) {
  return Object.hasOwn(providers, name) ? providers[name] : undefined;
}

function numberFlag(flag: string, value: string | undefined) {
  if (value === undefined) return undefined;
  const number = Number(value);
  if (!Number.isFinite(number)) fail(`${flag} must be a number.`);
  return number;
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

// tsx runs this file as CommonJS, so there is no top-level await.
main().catch((error) => fail((error as Error).message));
