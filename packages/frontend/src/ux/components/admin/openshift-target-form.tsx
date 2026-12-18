import { Input } from "@/ux/components/ui/input";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/ux/components/ui/field";
import { Textarea } from "@/ux/components/ui/textarea";

export interface OpenshiftTargetFormValue {
  targetId: string;
  label: string;
  description: string;
  endpoint: string;
}

export function emptyOpenshiftTargetForm(): OpenshiftTargetFormValue {
  return { targetId: "", label: "", description: "", endpoint: "" };
}

/** https only, no credentials, query or fragment — mirrors the importer's profile schema. */
export function isSafeOpenshiftEndpoint(raw: string): boolean {
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash;
  } catch {
    return false;
  }
}

export function openshiftFormErrors(v: OpenshiftTargetFormValue): Record<string, string> {
  const e: Record<string, string> = {};
  if (!v.targetId.trim()) e.targetId = "Target ID is required.";
  else if (v.targetId.trim().length > 200) e.targetId = "Target ID must be 200 characters or fewer.";
  if (!v.label.trim()) e.label = "Label is required.";
  else if (v.label.trim().length > 100) e.label = "Label must be 100 characters or fewer.";
  const endpoint = v.endpoint.trim();
  if (!endpoint) e["profile.endpoint"] = "API address is required.";
  else if (!isSafeOpenshiftEndpoint(endpoint)) {
    e["profile.endpoint"] = "Use an https:// address without credentials, query or fragment.";
  }
  return e;
}

export function OpenshiftTargetForm({
  value,
  onChange,
  errors,
}: {
  value: OpenshiftTargetFormValue;
  onChange: (v: OpenshiftTargetFormValue) => void;
  errors: Record<string, string>;
}) {
  const set = (patch: Partial<OpenshiftTargetFormValue>) => onChange({ ...value, ...patch });
  return (
    <FieldGroup>
      <Field data-invalid={Boolean(errors.targetId)}>
        <FieldLabel htmlFor="os-target-id">Target ID <span className="text-destructive"> *</span></FieldLabel>
        <Input id="os-target-id" value={value.targetId} onChange={(e) => set({ targetId: e.target.value })} aria-invalid={Boolean(errors.targetId)} />
        <FieldDescription>Immutable selector that importer configurations reference.</FieldDescription>
        {errors.targetId && <FieldError>{errors.targetId}</FieldError>}
      </Field>
      <Field data-invalid={Boolean(errors.label)}>
        <FieldLabel htmlFor="os-target-label">Label <span className="text-destructive"> *</span></FieldLabel>
        <Input id="os-target-label" value={value.label} onChange={(e) => set({ label: e.target.value })} aria-invalid={Boolean(errors.label)} />
        {errors.label && <FieldError>{errors.label}</FieldError>}
      </Field>
      <Field>
        <FieldLabel htmlFor="os-target-desc">Description</FieldLabel>
        <Textarea id="os-target-desc" rows={2} value={value.description} onChange={(e) => set({ description: e.target.value })} />
      </Field>
      <Field data-invalid={Boolean(errors["profile.endpoint"])}>
        <FieldLabel htmlFor="os-target-endpoint">Cluster API address <span className="text-destructive"> *</span></FieldLabel>
        <Input
          id="os-target-endpoint"
          value={value.endpoint}
          placeholder="https://api.cluster.example.com:6443"
          onChange={(e) => set({ endpoint: e.target.value })}
          aria-invalid={Boolean(errors["profile.endpoint"])}
        />
        <FieldDescription>https only. The ServiceAccount token and optional CA certificate are stored credentials linked on the importer configuration.</FieldDescription>
        {errors["profile.endpoint"] && <FieldError>{errors["profile.endpoint"]}</FieldError>}
      </Field>
    </FieldGroup>
  );
}
