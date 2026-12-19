import type { HubTargetKindInfo, JsonSchemaObject } from "@/api/types";
import { Input } from "@/ux/components/ui/input";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/ux/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/ux/components/ui/select";
import { Switch } from "@/ux/components/ui/switch";
import { Textarea } from "@/ux/components/ui/textarea";
import { TARGET_FORM_OVERRIDES } from "./target-form-overrides";

// Spec 107 / ADR-139 — one target form for every kind. Common fields (target
// ID, label, description) are fixed; the profile fields are generated from the
// kind's profile JSON Schema (`GET /hub-targets/kinds`). A kind whose profile
// cannot be rendered from its schema (Docker's transport variants) registers
// an override in `target-form-overrides.tsx`; anything else falls back to a
// JSON editor.

export interface CommonTargetValue {
  targetId: string;
  label: string;
  description: string;
}

export const emptyCommonTarget = (): CommonTargetValue => ({ targetId: "", label: "", description: "" });

export function commonTargetErrors(v: CommonTargetValue): Record<string, string> {
  const e: Record<string, string> = {};
  if (!v.targetId.trim()) e.targetId = "Target ID is required.";
  else if (v.targetId.trim().length > 200) e.targetId = "Target ID must be 200 characters or fewer.";
  if (!v.label.trim()) e.label = "Label is required.";
  else if (v.label.trim().length > 100) e.label = "Label must be 100 characters or fewer.";
  return e;
}

export function CommonTargetFields({
  value,
  onChange,
  errors,
}: {
  value: CommonTargetValue;
  onChange: (v: CommonTargetValue) => void;
  errors: Record<string, string>;
}) {
  const set = (patch: Partial<CommonTargetValue>) => onChange({ ...value, ...patch });
  return (
    <FieldGroup>
      <Field data-invalid={errors.targetId ? true : undefined}>
        <FieldLabel htmlFor="target-id">Target ID <span className="text-destructive">*</span></FieldLabel>
        <Input id="target-id" value={value.targetId} onChange={(e) => set({ targetId: e.target.value })} aria-invalid={errors.targetId ? true : undefined} />
        <FieldDescription>Immutable selector that importer configurations reference. 1–200 characters, unique across all kinds.</FieldDescription>
        {errors.targetId && <FieldError>{errors.targetId}</FieldError>}
      </Field>
      <Field data-invalid={errors.label ? true : undefined}>
        <FieldLabel htmlFor="target-label">Label <span className="text-destructive">*</span></FieldLabel>
        <Input id="target-label" value={value.label} onChange={(e) => set({ label: e.target.value })} aria-invalid={errors.label ? true : undefined} />
        {errors.label && <FieldError>{errors.label}</FieldError>}
      </Field>
      <Field>
        <FieldLabel htmlFor="target-desc">Description</FieldLabel>
        <Textarea id="target-desc" rows={2} value={value.description} onChange={(e) => set({ description: e.target.value })} />
      </Field>
    </FieldGroup>
  );
}

/** A schema property the generated form can render. */
export interface ProfileFieldDef {
  key: string;
  label: string;
  type: "string" | "number" | "boolean" | "enum";
  required: boolean;
  description?: string;
  options?: string[];
  integer?: boolean;
  format?: string;
  maxLength?: number;
}

const humanize = (key: string) => key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase());

/** Fields for a flat object schema, or `null` when it needs a custom form (unions, nesting, no properties). */
export function profileFieldsFromSchema(schema: JsonSchemaObject | null | undefined): ProfileFieldDef[] | null {
  if (!schema || schema.type !== "object" || !schema.properties || schema.anyOf || schema.oneOf) return null;
  const required = new Set(schema.required ?? []);
  const out: ProfileFieldDef[] = [];
  for (const [key, p] of Object.entries(schema.properties)) {
    if (p.anyOf || p.oneOf) return null;
    const base = { key, label: p.title ?? humanize(key), required: required.has(key), description: p.description };
    if (Array.isArray(p.enum) && p.enum.every((v) => typeof v === "string")) {
      out.push({ ...base, type: "enum", options: p.enum as string[] });
    } else if (p.type === "string") {
      out.push({ ...base, type: "string", format: p.format, maxLength: p.maxLength });
    } else if (p.type === "integer" || p.type === "number") {
      out.push({ ...base, type: "number", integer: p.type === "integer" });
    } else if (p.type === "boolean") {
      out.push({ ...base, type: "boolean" });
    } else {
      return null;
    }
  }
  return out.length ? out : null;
}

export function profileFromFields(defs: ProfileFieldDef[], raw: Record<string, string>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const d of defs) {
    const v = (raw[d.key] ?? "").trim();
    if (d.type === "boolean") {
      if (raw[d.key] === "true") out[d.key] = true;
      continue;
    }
    if (!v) continue;
    out[d.key] = d.type === "number" ? Number(v) : v;
  }
  return out;
}

export function profileFieldErrors(defs: ProfileFieldDef[], raw: Record<string, string>): Record<string, string> {
  const e: Record<string, string> = {};
  for (const d of defs) {
    const v = (raw[d.key] ?? "").trim();
    const k = `profile.${d.key}`;
    if (d.type === "boolean") continue;
    if (!v) {
      if (d.required) e[k] = `${d.label} is required.`;
      continue;
    }
    if (d.type === "number" && (!/^-?\d+(\.\d+)?$/.test(v) || (d.integer && !/^-?\d+$/.test(v)))) e[k] = `${d.label} must be a ${d.integer ? "whole " : ""}number.`;
    if (d.type === "string" && d.maxLength && v.length > d.maxLength) e[k] = `${d.label} must be ${d.maxLength} characters or fewer.`;
    if (d.type === "string" && d.format === "uri") {
      try {
        new URL(v);
      } catch {
        e[k] = `${d.label} must be a valid URL.`;
      }
    }
  }
  return e;
}

/** State the page keeps for the profile portion of the form. */
export type ProfileState =
  | { mode: "override"; value: unknown }
  | { mode: "fields"; defs: ProfileFieldDef[]; raw: Record<string, string> }
  | { mode: "json"; text: string };

export function initialProfileState(kind: HubTargetKindInfo): ProfileState {
  const override = TARGET_FORM_OVERRIDES[kind.kind];
  if (override) return { mode: "override", value: override.initial() };
  const defs = profileFieldsFromSchema(kind.profileSchema);
  return defs ? { mode: "fields", defs, raw: {} } : { mode: "json", text: "{}" };
}

/** Validates the profile portion; returns field errors keyed `profile.<key>` (or `profile`). */
export function profileStateErrors(kind: HubTargetKindInfo, s: ProfileState): Record<string, string> {
  if (s.mode === "override") return TARGET_FORM_OVERRIDES[kind.kind]!.validate(s.value);
  if (s.mode === "fields") return profileFieldErrors(s.defs, s.raw);
  try {
    const parsed = JSON.parse(s.text);
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return { profile: "Profile must be a JSON object." };
    return {};
  } catch {
    return { profile: "Profile must be valid JSON." };
  }
}

export function profileFromState(kind: HubTargetKindInfo, s: ProfileState): Record<string, unknown> | null {
  if (s.mode === "override") return TARGET_FORM_OVERRIDES[kind.kind]!.toProfile(s.value);
  if (s.mode === "fields") return profileFromFields(s.defs, s.raw);
  return JSON.parse(s.text) as Record<string, unknown>;
}

export function ProfileFields({
  kind,
  state,
  onChange,
  errors,
}: {
  kind: HubTargetKindInfo;
  state: ProfileState;
  onChange: (s: ProfileState) => void;
  errors: Record<string, string>;
}) {
  if (state.mode === "override") {
    const Fields = TARGET_FORM_OVERRIDES[kind.kind]!.Fields;
    return <Fields value={state.value} onChange={(value) => onChange({ mode: "override", value })} errors={errors} />;
  }
  if (state.mode === "json") {
    return (
      <Field data-invalid={errors.profile ? true : undefined}>
        <FieldLabel htmlFor="target-profile-json">Profile (JSON)</FieldLabel>
        <Textarea id="target-profile-json" rows={6} className="font-mono text-xs" value={state.text} onChange={(e) => onChange({ mode: "json", text: e.target.value })} />
        <FieldDescription>The non-secret profile for this kind. Secret values belong in stored credentials, never here.</FieldDescription>
        {errors.profile && <FieldError>{errors.profile}</FieldError>}
      </Field>
    );
  }
  const setRaw = (key: string, v: string) => onChange({ ...state, raw: { ...state.raw, [key]: v } });
  return (
    <FieldGroup>
      {state.defs.map((d) => {
        const err = errors[`profile.${d.key}`];
        const id = `target-profile-${d.key}`;
        return (
          <Field key={d.key} data-invalid={err ? true : undefined}>
            <FieldLabel htmlFor={id}>{d.label}{d.required && <span className="text-destructive"> *</span>}</FieldLabel>
            {d.type === "boolean" ? (
              <Switch id={id} checked={state.raw[d.key] === "true"} onCheckedChange={(c) => setRaw(d.key, c ? "true" : "false")} />
            ) : d.type === "enum" ? (
              <Select value={state.raw[d.key] ?? ""} onValueChange={(v) => setRaw(d.key, v)}>
                <SelectTrigger id={id} className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{d.options!.map((o) => <SelectItem key={o} value={o}>{o}</SelectItem>)}</SelectContent>
              </Select>
            ) : (
              <Input id={id} value={state.raw[d.key] ?? ""} onChange={(e) => setRaw(d.key, e.target.value)} aria-invalid={err ? true : undefined} />
            )}
            {d.description && <FieldDescription>{d.description}</FieldDescription>}
            {err && <FieldError>{err}</FieldError>}
          </Field>
        );
      })}
    </FieldGroup>
  );
}
