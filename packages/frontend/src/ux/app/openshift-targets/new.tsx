import * as React from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { ShieldCheckIcon } from "lucide-react";
import { useCreateOpenshiftTarget } from "@/api/hooks/openshift-targets";
import { describeApiError, fieldErrors, type ApiError } from "@/api/client";
import { OpenshiftTargetForm, emptyOpenshiftTargetForm, openshiftFormErrors } from "@/ux/components/admin/openshift-target-form";
import { FormPage, FormSection } from "@/ux/components/forms/form-shell";
import { PageContainer, PageHeader } from "@/ux/components/patterns/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/ux/components/ui/alert";
import { ux } from "@/ux/lib/paths";

export function UxOpenshiftTargetNewPage() {
  const navigate = useNavigate();
  const create = useCreateOpenshiftTarget();
  const [value, setValue] = React.useState(emptyOpenshiftTargetForm());
  const [errors, setErrors] = React.useState<Record<string, string>>({});

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const errs = openshiftFormErrors(value);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    create.mutate(
      {
        targetId: value.targetId.trim(),
        label: value.label.trim(),
        ...(value.description.trim() ? { description: value.description.trim() } : {}),
        profile: { endpoint: value.endpoint.trim() },
      },
      {
        onSuccess: (r) => {
          toast.success(`${r.target.label} created`);
          navigate(ux(`/openshift-targets/${r.target.id}`));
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
      <PageHeader title="New OpenShift target" description="A non-secret access route the Hub uses to reach an OpenShift cluster API." />
      <Alert>
        <ShieldCheckIcon />
        <AlertTitle>No secret values</AlertTitle>
        <AlertDescription>The target holds only the API address. The ServiceAccount token and CA certificate stay in stored credentials.</AlertDescription>
      </Alert>
      <FormPage onSubmit={onSubmit} cancelHref={ux("/openshift-targets")} submitLabel="Create target" pending={create.isPending}>
        <FormSection title="Target">
          <OpenshiftTargetForm value={value} onChange={setValue} errors={errors} />
        </FormSection>
      </FormPage>
    </PageContainer>
  );
}
