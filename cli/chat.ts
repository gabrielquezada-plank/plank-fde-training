// WorkBot in the terminal: a thin loop around a Session. `pnpm chat` runs it
// with Node's --env-file-if-exists=.env.local, so the API key comes from that
// file. Lines come through readline's async iterator, so piped input works
// too: printf 'question\n/exit\n' | pnpm chat
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";

import { withTrace } from "@/lib/tracing";
import { chatModel } from "@/lib/chat";
import { chromeBrowser, findBrowser } from "@/lib/browser-agent";
import { formatCost, formatEntry, investigate } from "@/lib/investigate";
import { anthropic, providers, type Completion } from "@/lib/providers";
import { research } from "@/lib/research";
import { Session } from "@/lib/session";
import { SYSTEM_PROMPT } from "@/lib/system-prompt";
import { employeeTools } from "@/lib/tools";

const DIM = "\x1b[2m";
const RESET = "\x1b[0m";

const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;

const HELP = `Commands:
  /model [provider] [model]  switch models, or list them with no arguments
  /system [text]             show the system prompt, or replace it
  /research <question>       answer from the policies (and the web, with
                             a Brave key), citing each source
  /investigate <question>    an agent searches and reads the policies,
                             saves findings and writes a report (API key)
  /cost                      tokens and dollars so far
  /help                      this list
  /exit                      quit`;

const USAGE = `Usage: pnpm chat [options]

Options:
  --provider <name>      claude-cli (default, subscription) or anthropic (API key)
  --model <id>           the model to start with
  --effort <level>       ${EFFORTS.join(", ")}
  --temperature <n>      a number from 0 to 1
  --max-tokens <n>       a whole number of 1 or more
  --help                 this message
`;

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
      help: { type: "boolean" },
    },
  });

  if (values.help) {
    console.log(`${USAGE}\n${HELP}`);
    return;
  }

  // Every check runs before a provider is created or stdin is read.
  const effort = values.effort as Completion["effort"];
  if (effort && !EFFORTS.includes(effort)) {
    fail(`--effort must be one of ${EFFORTS.join(", ")}.`);
  }
  const temperature = temperatureFlag(values.temperature);
  const maxTokens = maxTokensFlag(values["max-tokens"]);

  const provider = findProvider(values.provider)?.();
  if (!provider) fail(`Unknown provider: ${values.provider}.`);

  const session = new Session(
    provider,
    values.model ?? provider.models[0].id,
    SYSTEM_PROMPT,
    { effort, temperature, maxTokens, tools: employeeTools() },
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
      else if (command === "/investigate") await runInvestigate(session, line);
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
        spend: (model, usage) =>
          session.record(model, usage, provider, { name: "research" }),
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

async function runInvestigate(session: Session, line: string) {
  const question = line.slice("/investigate".length).trim();
  if (!question) {
    console.error("Usage: /investigate <question>");
    return;
  }
  // The agent runs WorkBot's tools itself through the AI SDK, which the
  // Claude Code CLI can't stand in for, so it always uses the API key: the
  // session's model when it's on the API already, otherwise the small one.
  // The analyst runs on the session's model when it's on the API already,
  // otherwise the small one; the specialists always run on the small one.
  const api = anthropic();
  const small = api.models[0].id;
  const model = session.provider.name === "anthropic" ? session.model : small;
  process.stdout.write(
    `${DIM}Investigating on anthropic: analyst ${model}, specialists ${small} (API key)…${RESET}\n`,
  );
  try {
    // Its calls go through chatModel, which traces each one as it runs.
    const result = await withTrace(
      { tenant: "terminal", name: "investigate" },
      () =>
        investigate(
          question,
          { analyst: chatModel(model), specialist: chatModel(small) },
          {
            browser: findBrowser()
              ? (start) => chromeBrowser(start)
              : undefined,
            on: {
              log: (entry) =>
                process.stdout.write(
                  entry.kind === "thought"
                    ? `${formatEntry(entry)}\n`
                    : `${DIM}${formatEntry(entry)}${RESET}\n`,
                ),
            },
          },
        ),
    );
    // /cost counts the run's tokens, priced by the API's model list; the
    // traces have them already.
    session.record(model, result.tokens.analyst, api, { trace: false });
    for (const agent of ["knowledge", "web"] as const) {
      session.record(small, result.tokens[agent], api, { trace: false });
    }
    process.stdout.write(`\n${result.report}\n`);
    process.stdout.write(
      `${DIM}(${result.steps} steps, ${result.stopped})\n${formatCost(result)}${RESET}\n`,
    );
    session.history.push(
      { role: "user", content: question },
      { role: "assistant", content: result.report },
    );
  } catch (error) {
    console.error(`\nInvestigation failed: ${(error as Error).message}`);
  }
}

function findProvider(name: string) {
  return Object.hasOwn(providers, name) ? providers[name] : undefined;
}

function temperatureFlag(value: string | undefined) {
  if (value === undefined) return undefined;
  const number = Number(value);
  // A blank value would read as 0, so it is rejected with the rest.
  if (value.trim() === "" || !(number >= 0 && number <= 1)) {
    fail("--temperature must be a number from 0 to 1.");
  }
  return number;
}

function maxTokensFlag(value: string | undefined) {
  if (value === undefined) return undefined;
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1) {
    fail("--max-tokens must be a whole number of 1 or more.");
  }
  return number;
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

// tsx runs this file as CommonJS, so there is no top-level await.
main().catch((error) => fail((error as Error).message));
