import * as React from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { BanIcon, CircleCheckIcon, Trash2Icon, ZapIcon } from "lucide-react";
import {
  useDeleteOpenshiftTarget,
  useOpenshiftTarget,
  useSetOpenshiftTargetEnabled,
  useTestOpenshiftTarget,
  useUpdateOpenshiftTarget,
} from "@/api/hooks/openshift-targets";
import { useAllImporterConfigs } from "@/api/hooks/importers";
import { errorMessage } from "@/ux/lib/api-state";
import { useLeafCrumb } from "@/ux/components/app/app-header";
import { PageContainer, PageHeader } from "@/ux/components/patterns/page-header";
import { ErrorState, TableSkeleton } from "@/ux/components/patterns/states";
import { ConfirmDialog } from "@/ux/components/patterns/confirm-dialog";
import { DescriptionList } from "@/ux/components/patterns/primitives";
import { StatusBadge } from "@/ux/components/patterns/status-badge";
import { Button } from "@/ux/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/ux/components/ui/card";
import { Field, FieldDescription, FieldLabel } from "@/ux/components/ui/field";
import { Input } from "@/ux/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/ux/components/ui/select";
import { Textarea } from "@/ux/components/ui/textarea";
import { formatDateTime } from "@/ux/lib/format";
import { ux } from "@/ux/lib/paths";

const NONE = "__none__";

export function UxOpenshiftTargetDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const target = useOpenshiftTarget(id);
  useLeafCrumb(target.data?.target?.label ?? null);
  const configs = useAllImporterConfigs();
  const update = useUpdateOpenshiftTarget(id!);
  const setEnabled = useSetOpenshiftTargetEnabled(id!);
  const del = useDeleteOpenshiftTarget(id!);
  const test = useTestOpenshiftTarget(id!);
  const [label, setLabel] = React.useState<string | null>(null);
  const [description, setDescription] = React.useState<string | null>(null);
  const [testConfig, setTestConfig] = React.useState<string>(NONE);

  if (target.isPending) return <PageContainer><Card className="py-0"><TableSkeleton rows={4} columns={2} /></Card></PageContainer>;
  if (target.error) return <PageContainer><ErrorState description={errorMessage(target.error)} onRetry={() => void target.refetch()} /></PageContainer>;
  const t = target.data.target;
  const usage = target.data.usage;
  // Hub-bound OpenShift configs that select this target — they supply the credentials a test needs.
  const hubConfigs = (configs.data ?? []).filter(
    (c) => c.importerName === "openshift" && c.agentId === null && (c.scope as { targetId?: string }).targetId === t.targetId,
  );
  const testConfigId = testConfig !== NONE ? testConfig : hubConfigs[0]?.id;

  return (
    <PageContainer>
      <PageHeader
        title={t.label}
        description={<span className="font-mono text-sm">{t.targetId}</span>}
        meta={<StatusBadge tone={t.enabled ? "success" : "warning"} label={t.enabled ? "Enabled" : "Disabled"} />}
        actions={
          <>
            <Button
              variant="outline"
              disabled={!t.enabled || test.isPending || !testConfigId}
              onClick={() =>
                testConfigId &&
                test.mutate(testConfigId, {
                  onSuccess: (r) => (r.ok ? toast.success("OpenShift cluster is reachable") : toast.error(`Test failed: ${r.message ?? r.error}`)),
                  onError: (e) => toast.error(errorMessage(e)),
                })
              }
            >
              <ZapIcon data-icon="inline-start" />
              {test.isPending ? "Testing…" : "Test connection"}
            </Button>
            {t.enabled ? (
              <ConfirmDialog
                trigger={<Button variant="outline"><BanIcon data-icon="inline-start" />Disable</Button>}
                title={`Disable ${t.label}?`}
                description="New runs, tests, and config assignments are blocked. Active Hub runs and tests using this target are asked to cancel."
                confirmLabel="Disable target"
                onConfirm={() => setEnabled.mutate(false, { onSuccess: () => toast.success("Target disabled"), onError: (e) => toast.error(errorMessage(e)) })}
              />
            ) : (
              <Button variant="outline" onClick={() => setEnabled.mutate(true, { onSuccess: () => toast.success("Target enabled"), onError: (e) => toast.error(errorMessage(e)) })}>
                <CircleCheckIcon data-icon="inline-start" />Enable
              </Button>
            )}
            <ConfirmDialog
              trigger={<Button variant="destructive"><Trash2Icon data-icon="inline-start" />Delete</Button>}
              title={`Delete ${t.label}?`}
              description="Deletion is blocked while an importer config references this target."
              confirmLabel="Delete target"
              onConfirm={() =>
                del.mutate(undefined, {
                  onSuccess: () => { toast.success("Target deleted"); navigate(ux("/openshift-targets")); },
                  onError: (e) => toast.error(errorMessage(e)),
                })
              }
            />
          </>
        }
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Route</CardTitle><CardDescription>Immutable after creation — a different address requires a new target ID.</CardDescription></CardHeader>
          <CardContent>
            <DescriptionList items={[
              { label: "API address", value: <code className="font-mono text-xs break-all">{t.profile.endpoint}</code> },
              { label: "Created", value: formatDateTime(t.createdAt) },
              { label: "Updated", value: formatDateTime(t.updatedAt) },
              { label: "Used by", value: `${usage.configCount} importer configuration${usage.configCount === 1 ? "" : "s"}` },
            ]} />
            {hubConfigs.length > 0 && (
              <ul className="mt-3 flex flex-col gap-1 text-sm">
                {hubConfigs.map((c) => (
                  <li key={c.id}><Link className="hover:underline" to={ux(`/importers/${c.id}`)}>{c.label}</Link></li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Details</CardTitle><CardDescription>Label and description are the only editable fields.</CardDescription></CardHeader>
          <CardContent className="flex flex-col gap-4">
            <Field>
              <FieldLabel htmlFor="os-edit-label">Label</FieldLabel>
              <Input id="os-edit-label" value={label ?? t.label} onChange={(e) => setLabel(e.target.value)} />
            </Field>
            <Field>
              <FieldLabel htmlFor="os-edit-desc">Description</FieldLabel>
              <Textarea id="os-edit-desc" rows={2} value={description ?? t.description ?? ""} onChange={(e) => setDescription(e.target.value)} />
            </Field>
            <div>
              <Button
                size="sm"
                variant="secondary"
                disabled={update.isPending}
                onClick={() =>
                  update.mutate(
                    { label: (label ?? t.label).trim(), description: (description ?? t.description ?? "").trim() || null },
                    { onSuccess: () => { setLabel(null); setDescription(null); toast.success("Target updated"); }, onError: (e) => toast.error(errorMessage(e)) },
                  )
                }
              >
                Save details
              </Button>
            </div>
            <Field>
              <FieldLabel htmlFor="os-test-config">Test with credential context</FieldLabel>
              <Select value={testConfig} onValueChange={setTestConfig}>
                <SelectTrigger id="os-test-config" className="w-full">
                  <SelectValue placeholder={hubConfigs.length ? "Select a Hub OpenShift config" : "No Hub config references this target"} />
                </SelectTrigger>
                <SelectContent>
                  {hubConfigs.map((c) => <SelectItem key={c.id} value={c.id}>{c.label}</SelectItem>)}
                </SelectContent>
              </Select>
              <FieldDescription>The test reads only the cluster version, using the token linked to the selected configuration.</FieldDescription>
            </Field>
          </CardContent>
        </Card>
      </div>
    </PageContainer>
  );
}
