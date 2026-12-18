import { useParams } from "react-router-dom";
import { useCrumbLabel } from "@/ux/components/app/app-header";
import { useAllAgents } from "@/api/hooks/agents";
import { useCredentials } from "@/api/hooks/credentials";
import { useImporterConfig, useImporters } from "@/api/hooks/importers";
import { useAllDockerTargets } from "@/api/hooks/docker-targets";
import { useAllOpenshiftTargets } from "@/api/hooks/openshift-targets";
import { useImporterPolicy } from "@/api/hooks/settings";
import { useSession } from "@/api/hooks/auth";
import { canAccess } from "@/ux/lib/nav";
import { ImporterForm } from "@/ux/components/importers/importer-form";
import { PageContainer } from "@/ux/components/patterns/page-header";
import { ErrorState, ForbiddenState, NotFoundState, TableSkeleton } from "@/ux/components/patterns/states";
import { Card } from "@/ux/components/ui/card";
import { errorMessage, isForbidden, isNotFound } from "@/ux/lib/api-state";
import { ux } from "@/ux/lib/paths";

export function UxImporterEditPage() {
  const { id } = useParams<{ id: string }>();
  const config = useImporterConfig(id ?? null);
  useCrumbLabel(id, config.data?.config?.label ?? null);
  const manifests = useImporters();
  const credentials = useCredentials();
  const agents = useAllAgents();
  const dockerTargets = useAllDockerTargets();
  // Spec 104: viewers who cannot list targets still get the address option, so a
  // failed/pending target list never blocks the form.
  const openshiftTargets = useAllOpenshiftTargets();
  const session = useSession();
  // Spec 105: the policy read is admin-only; other roles skip it (no 403 toast).
  const policy = useImporterPolicy(canAccess(session.data?.role ?? "VIEWER", "ADMIN"));

  if (config.isPending || manifests.isPending || credentials.isPending || agents.isPending || dockerTargets.isPending || policy.isLoading) {
    return (
      <PageContainer width="narrow">
        <Card className="py-0">
          <TableSkeleton rows={4} columns={2} />
        </Card>
      </PageContainer>
    );
  }

  const err = config.error ?? manifests.error ?? credentials.error ?? agents.error ?? dockerTargets.error;
  if (err || !config.data) {
    if (err && isForbidden(err)) {
      return (
        <PageContainer>
          <ForbiddenState />
        </PageContainer>
      );
    }
    if (!err || isNotFound(err)) {
      return (
        <PageContainer>
          <NotFoundState
            title="Importer not found"
            description="This importer configuration does not exist."
            backHref={ux("/importers")}
            backLabel="All importers"
          />
        </PageContainer>
      );
    }
    return (
      <PageContainer>
        <ErrorState description={errorMessage(err)} onRetry={() => void config.refetch()} />
      </PageContainer>
    );
  }

  return (
    <ImporterForm
      config={config.data.config}
      manifests={manifests.data?.importers ?? []}
      credentials={credentials.data?.credentials ?? []}
      agents={agents.data ?? []}
      dockerTargets={dockerTargets.data ?? []}
      openshiftTargets={openshiftTargets.data ?? []}
      requireOpenshiftTarget={policy.data?.policy.requireOpenshiftTarget ?? false}
    />
  );
}
