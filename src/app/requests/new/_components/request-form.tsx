"use client";

import { useActionState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { MAX_DETAILS_LENGTH, MAX_TITLE_LENGTH } from "@/lib/request-model";
import { submitRequest, type SubmitRequestState } from "@/lib/request-actions";

const initialState: SubmitRequestState = {};

type Option = { value: string; label: string };

type RequestFormProps = {
  teams: Option[];
  priorities: Option[];
  defaultPriority: string;
};

export function RequestForm({
  teams,
  priorities,
  defaultPriority,
}: RequestFormProps) {
  const [state, formAction, pending] = useActionState(
    submitRequest,
    initialState,
  );
  const errors = state.errors ?? {};
  const values = state.values;

  // Each control is described by its error, so screen readers read it too.
  const invalid = (field: keyof typeof errors) =>
    errors[field]
      ? { "aria-invalid": true, "aria-describedby": `${field}-error` }
      : {};

  return (
    <form action={formAction} className="flex max-w-xl flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Label htmlFor="title">Title</Label>
        <Input
          id="title"
          name="title"
          maxLength={MAX_TITLE_LENGTH}
          defaultValue={values?.title}
          {...invalid("title")}
        />
        <FieldError id="title-error" messages={errors.title} />
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="details">Details</Label>
        <Textarea
          id="details"
          name="details"
          maxLength={MAX_DETAILS_LENGTH}
          defaultValue={values?.details}
          {...invalid("details")}
        />
        <FieldError id="details-error" messages={errors.details} />
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="flex flex-col gap-2">
          <Label htmlFor="team">Team</Label>
          <NativeSelect
            id="team"
            name="team"
            className="w-full"
            defaultValue={values?.team ?? teams[0]?.value}
            {...invalid("team")}
          >
            {teams.map(({ value, label }) => (
              <NativeSelectOption key={value} value={value}>
                {label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <FieldError id="team-error" messages={errors.team} />
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="priority">Priority</Label>
          <NativeSelect
            id="priority"
            name="priority"
            className="w-full"
            defaultValue={values?.priority ?? defaultPriority}
            {...invalid("priority")}
          >
            {priorities.map(({ value, label }) => (
              <NativeSelectOption key={value} value={value}>
                {label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <FieldError id="priority-error" messages={errors.priority} />
        </div>
      </div>

      <div className="pt-1">
        <Button type="submit" disabled={pending}>
          {pending ? "Submitting…" : "Submit request"}
        </Button>
      </div>
    </form>
  );
}

function FieldError({ id, messages }: { id: string; messages?: string[] }) {
  if (!messages?.length) return null;
  return (
    <p id={id} className="text-sm text-destructive">
      {messages[0]}
    </p>
  );
}
