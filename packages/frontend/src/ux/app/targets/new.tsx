import * as React from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { ShieldCheckIcon } from "lucide-react";
import { useCreateHubTarget, useHubTargetKinds } from "@/api/hooks/hub-targets";
import { describeApiError, fieldErrors, type ApiError } from "@/api/client";
import {
  CommonTargetFields,
  ProfileFields,
  commonTargetErrors,
  emptyCommonTarget,
  initialProfileState,
  profileFromState,
  profileStateErrors,
  type ProfileState,
} from "@/ux/components/admin/hub-target-form";
import { FormPage, FormSection } from "@/ux/components/forms/form-shell";
import { PageContainer, PageHeader } from "@/ux/components/patterns/page-header";
import { ErrorState, TableSkeleton } from "@/ux/components/patterns/states";
import { Alert, AlertDescription, AlertTitle } from "@/ux/components/ui/alert";
import { Card } from "@/ux/components/ui/card";
import { Field, FieldLabel } from "@/ux/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/ux/components/ui/select";
import { errorMessage } from "@/ux/lib/api-state";
import { ux } from "@/ux/lib/paths";

/** Spec 107 / ADR-139: one create flow for every kind — pick the kind, then fill the generated form. */
export function UxTargetNewPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const kinds = useHubTargetKinds();
  const create = useCreateHubTarget();
  const kindKey = params.get("kind") ?? "";
  const kind = (kinds.data ?? []).find((k) => k.kind === kindKey);
  const [common, setCommon] = React.useState(emptyCommonTarget());
  const [profile, setProfile] = React.useState<ProfileState | null>(null);
  const [errors, setErrors] = React.useState<Record<string, string>>({});

  // Reset the profile form whenever the chosen kind changes.
  React.useEffect(() => {
    setProfile(kind ? initialProfileState(kind) : null);
    setErrors({});
  }, [kind]);

  if (kinds.isPending) return <PageContainer width="narrow"><Card className="py-0"><TableSkeleton rows={3} columns={2} /></Card></PageContainer>;
  if (kinds.error) return <PageContainer><ErrorState description={errorMessage(kinds.error)} onRetry={() => void kinds.refetch()} /></PageContainer>;

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!kind || !profile) return;
    const errs = { ...commonTargetErrors(common), ...profileStateErrors(kind, profile) };
    setErrors(errs);
    if (Object.keys(errs).length) return;
    const body = profileFromState(kind, profile);
    if (!body) {
      setErrors({ profile: "Profile is incomplete." });
      return;
    }
    create.mutate(
      {
        kind: kind.kind,
        targetId: common.targetId.trim(),
        label: common.label.trim(),
        ...(common.description.trim() ? { description: common.description.trim() } : {}),
        profile: body,
      },
      {
        onSuccess: (r) => {
          toast.success(`${r.target.label} created`);
          navigate(ux(`/targets/${r.target.id}`));
        },
        onError: (err) => {
          const fe = fieldErrors(err as unknown as ApiError);
          if (Object.keys(fe).length) setErrors(fe);
          toast.error(describeApiError(err as unknown as ApiError));
        },
      },
    );
  }

  return (
    <PageContainer width="narrow">
      <PageHeader title="New target" description="A non-secret access route the Hub uses to reach a system an importer reads from." />
      <Alert>
        <ShieldCheckIcon />
        <AlertTitle>No secret values</AlertTitle>
        <AlertDescription>Targets hold only the route. Tokens, certificates and keys stay in stored credentials linked on the importer configuration.</AlertDescription>
      </Alert>
      <FormPage onSubmit={onSubmit} cancelHref={ux("/targets")} submitLabel="Create target" pending={create.isPending} disabled={!kind}>
        <FormSection title="Kind">
          <Field>
            <FieldLabel htmlFor="target-kind">Kind <span className="text-destructive">*</span></FieldLabel>
            <Select value={kindKey} onValueChange={(v) => setParams({ kind: v }, { replace: true })}>
              <SelectTrigger id="target-kind" className="w-full"><SelectValue placeholder="Select a target kind" /></SelectTrigger>
              <SelectContent>
                {(kinds.data ?? []).map((k) => <SelectItem key={k.kind} value={k.kind}>{k.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
        </FormSection>
        {kind && profile && (
          <>
            <FormSection title="Target">
              <CommonTargetFields value={common} onChange={setCommon} errors={errors} />
            </FormSection>
            <FormSection title={`${kind.label} route`}>
              <ProfileFields kind={kind} state={profile} onChange={setProfile} errors={errors} />
            </FormSection>
          </>
        )}
      </FormPage>
    </PageContainer>
  );
}
