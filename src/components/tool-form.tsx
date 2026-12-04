"use client";

import { useState, type FormEvent } from "react";
import {
  CATEGORY_LABELS,
  CONDITION_LABELS,
  LIMITS,
  TOOL_CATEGORIES,
  TOOL_CONDITIONS,
  type ToolCategory,
  type ToolCondition,
} from "@convex/lib/constants";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/form";

export type ToolFormValues = {
  name: string;
  category: ToolCategory;
  condition: ToolCondition;
  description: string;
};

const EMPTY: ToolFormValues = {
  name: "",
  category: "power_tools",
  condition: "good",
  description: "",
};

export function ToolForm({
  initial = EMPTY,
  submitLabel,
  pending,
  error,
  onSubmit,
  onCancel,
}: {
  initial?: ToolFormValues;
  submitLabel: string;
  pending: boolean;
  /** A failed save, shown next to the buttons. */
  error?: string | null;
  onSubmit: (values: ToolFormValues) => void;
  onCancel: () => void;
}) {
  const [values, setValues] = useState(initial);
  const set = <K extends keyof ToolFormValues>(key: K, value: ToolFormValues[K]) =>
    setValues((current) => ({ ...current, [key]: value }));

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    onSubmit(values);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <Field label="Name" validates>
        <Input
          required
          data-autofocus
          autoComplete="off"
          maxLength={LIMITS.toolName}
          placeholder="Cordless drill"
          value={values.name}
          onChange={(event) => set("name", event.target.value)}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Category">
          <Select
            value={values.category}
            onChange={(event) => set("category", event.target.value as ToolCategory)}
          >
            {TOOL_CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {CATEGORY_LABELS[category]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Condition">
          <Select
            value={values.condition}
            onChange={(event) => set("condition", event.target.value as ToolCondition)}
          >
            {TOOL_CONDITIONS.map((condition) => (
              <option key={condition} value={condition}>
                {CONDITION_LABELS[condition]}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field
        label="Short description"
        hint={`${values.description.length}/${LIMITS.toolDescription}`}
      >
        <Textarea
          maxLength={LIMITS.toolDescription}
          placeholder="What's included, anything a borrower should know."
          value={values.description}
          onChange={(event) => set("description", event.target.value)}
        />
      </Field>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2 pt-2">
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" pending={pending}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
