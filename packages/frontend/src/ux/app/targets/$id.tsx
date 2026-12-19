import * as React from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { BanIcon, CircleCheckIcon, Trash2Icon, ZapIcon } from "lucide-react";
import {
  useDeleteHubTarget,
  useHubTarget,
  useHubTargetKinds,
  useSetHubTargetEnabled,
  useTestHubTarget,
  useUpdateHubTarget,
} from "@/api/hooks/hub-targets";
import { useAllImporterConfigs } from "@/api/hooks/importers";
import { errorMessage } from "@/ux/lib/api-state";
import { useLeafCrumb } from "@/ux/components/app/app-header";
import { PageContainer, PageHeader } from "@/ux/components/patterns/page-header";
import { ErrorState, NotFoundState, TableSkeleton } from "@/ux/components/patterns/states";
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
import { isNotFound } from "@/ux/lib/api-state";
import { ux } from "@/ux/lib/paths";

const NONE = "__none__";

/** Spec 107 / ADR-139: one detail page for every kind. */
export function UxTargetDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const target = useHubTarget(id);
  const kinds = useHubTargetKinds();
  useLeafCrumb(target.data?.target?.label ?? null);
  const configs = useAllImporterConfigs();
  const update = useUpdateHubTarget(id!);
  const setEnabled = useSetHubTargetEnabled(id!);
  const del = useDeleteHubTarget(id!);
  const test = useTestHubTarget(id!);
  const [label, setLabel] = React.useState<string | null>(null);
  const [description, setDescription] = React.useState<string | null>(null);
  const [testConfig, setTestConfig] = React.useState<string>(NONE);

  if (target.isPending) return <PageContainer><Card className="py-0"><TableSkeleton rows={4} columns={2} /></Card></PageContainer>;
  if (target.error) {
    return (
      <PageContainer>
        {isNotFound(target.error) ? (
          <NotFoundState title="Target not found" description="This target does not exist." backHref={ux("/targets")} backLabel="All targets" />
        ) : (
          <ErrorState description={errorMessage(target.error)} onRetry={() => void target.refetch()} />
        )}
      </PageContainer>
    );
  }
  const t = target.data.target;
  const usage = target.data.usage;
  const kind = (kinds.data ?? []).find((k) => k.kind === t.kind);
  const kindLabel = kind?.label ?? t.kind;
  const needsConfig = Boolean(kind?.testRequiresConfig) || Object.keys(t.profile).some((k) => k.endsWith("Key"));
  // Hub-bound configs of this kind's importer that select the target — they supply the credentials a test needs.
  const hubConfigs = (configs.data ?? []).filter(
    (c) => c.importerName === kind?.importerName && c.agentId === null && (c.scope as { targetId?: string }).targetId === t.targetId,
  );
  const testConfigId = testConfig !== NONE ? testConfig : hubConfigs[0]?.id;

  return (
    <PageContainer>
      <PageHeader
        title={t.label}
        description={<span className="font-mono text-sm">{t.targetId}</span>}
        meta={
          <>
            <StatusBadge tone="neutral" label={kindLabel} />
            <StatusBadge tone={t.enabled ? "success" : "warning"} label={t.enabled ? "Enabled" : "Disabled"} />
          </>
        }
        actions={
          <>
            <Button
              variant="outline"
              disabled={!t.enabled || test.isPending || (needsConfig && !testConfigId)}
              onClick={() =>
                test.mutate(needsConfig ? testConfigId : undefined, {
                  onSuccess: (r) => (r.ok ? toast.success(`${kindLabel} target is reachable`) : toast.error(`Test failed: ${r.message ?? r.error}`)),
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
                  onSuccess: () => { toast.success("Target deleted"); navigate(ux("/targets")); },
                  onError: (e) => toast.error(errorMessage(e)),
                })
              }
            />
          </>
        }
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Route</CardTitle><CardDescription>Immutable after creation — a different route requires a new target ID.</CardDescription></CardHeader>
          <CardContent>
            <DescriptionList items={[
              ...Object.entries(t.profile).map(([k, v]) => ({
                label: k,
                value: <code className="font-mono text-xs break-all">{typeof v === "object" ? JSON.stringify(v) : String(v)}</code>,
              })),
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
              <FieldLabel htmlFor="target-edit-label">Label</FieldLabel>
              <Input id="target-edit-label" value={label ?? t.label} onChange={(e) => setLabel(e.target.value)} />
            </Field>
            <Field>
              <FieldLabel htmlFor="target-edit-desc">Description</FieldLabel>
              <Textarea id="target-edit-desc" rows={2} value={description ?? t.description ?? ""} onChange={(e) => setDescription(e.target.value)} />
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
            {needsConfig && (
              <Field>
                <FieldLabel htmlFor="target-test-config">Test with credential context</FieldLabel>
                <Select value={testConfig} onValueChange={setTestConfig}>
                  <SelectTrigger id="target-test-config" className="w-full">
                    <SelectValue placeholder={hubConfigs.length ? `Select a Hub ${kindLabel} config` : "No Hub config references this target"} />
                  </SelectTrigger>
                  <SelectContent>
                    {hubConfigs.map((c) => <SelectItem key={c.id} value={c.id}>{c.label}</SelectItem>)}
                  </SelectContent>
                </Select>
                <FieldDescription>The test reads only version information, using the credentials linked to the selected configuration.</FieldDescription>
              </Field>
            )}
          </CardContent>
        </Card>
      </div>
    </PageContainer>
  );
}
