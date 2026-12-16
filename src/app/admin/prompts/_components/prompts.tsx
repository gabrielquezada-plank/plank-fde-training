import { NewVersionForm } from "@/app/admin/prompts/_components/new-version-form";
import { SplitForm } from "@/app/admin/prompts/_components/split-form";
import {
  MAX_NOTE_LENGTH,
  MAX_PROMPT_LENGTH,
  promptOf,
  versions,
} from "@/lib/prompts";
import { PROMPT_NAME, SYSTEM_PROMPT } from "@/lib/system-prompt";

/** The chat prompt's versions with their split, and a form for a new one. */
export async function Prompts() {
  // Seeds version 1 from the code if the chat hasn't run yet.
  await promptOf(PROMPT_NAME, "admin", SYSTEM_PROMPT);
  const all = await versions(PROMPT_NAME);

  return (
    <>
      <h2 className="font-mono text-lg font-semibold">{PROMPT_NAME}</h2>
      <div className="mt-4">
        {/* A new version's key remounts the form with its fresh shares. */}
        <SplitForm key={all.map((v) => v.version).join()} versions={all} />
      </div>
      <section aria-labelledby="new-version" className="mt-10">
        <h2 id="new-version" className="mb-4 text-lg font-semibold">
          New version
        </h2>
        <NewVersionForm
          key={all[0].version}
          latest={all[0].text}
          maxNote={MAX_NOTE_LENGTH}
          maxText={MAX_PROMPT_LENGTH}
        />
      </section>
    </>
  );
}
