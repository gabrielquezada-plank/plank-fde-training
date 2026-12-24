"use client";

import { useActionState } from "react";

import { PendingButton } from "@/components/pending-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import type { EntityState, Field } from "@/lib/entity-model";

/**
 * The form a generated entity page renders, one input per field of its
 * description: text (or a textarea when multiline), a number, or a native
 * select of the options. A field left empty isn't sent, so its default
 * applies; the server checks every value again and names a field it refuses.
 */
export function EntityForm({
  fields,
  action,
  submitLabel,
}: {
  fields: readonly Field[];
  action: (state: EntityState, form: FormData) => Promise<EntityState>;
  submitLabel: string;
}) {
  const [state, formAction] = useActionState(action, {});
  return (
    <form action={formAction} className="flex max-w-xl flex-col gap-4">
      {fields.map((field) => {
        const id = `entity-${field.name}`;
        return (
          <div key={field.name} className="flex flex-col gap-2">
            <Label htmlFor={id}>
              {field.label}
              {!field.required && (
                <span className="font-normal text-muted-foreground">
                  {" "}
                  (optional)
                </span>
              )}
            </Label>
            {field.type === "choice" ? (
              <NativeSelect
                id={id}
                name={field.name}
                required={field.required}
                defaultValue={field.default ?? ""}
              >
                {!field.required && <option value="">None</option>}
                {field.options.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </NativeSelect>
            ) : field.type === "text" && field.multiline ? (
              <Textarea
                id={id}
                name={field.name}
                required={field.required}
                maxLength={field.max}
                placeholder={field.default}
                rows={4}
              />
            ) : (
              <Input
                id={id}
                name={field.name}
                type={field.type === "number" ? "number" : "text"}
                step={field.type === "number" ? "any" : undefined}
                required={field.required}
                maxLength={field.type === "text" ? field.max : undefined}
                placeholder={
                  field.default === undefined
                    ? undefined
                    : String(field.default)
                }
              />
            )}
          </div>
        );
      })}
      <div className="flex items-center gap-3">
        <PendingButton
          label={submitLabel}
          busyLabel="Saving…"
          variant="default"
        />
        {state.saved && (
          <p role="status" className="text-sm text-muted-foreground">
            Saved.
          </p>
        )}
      </div>
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
    </form>
  );
}
