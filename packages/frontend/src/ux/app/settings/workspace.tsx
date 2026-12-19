import { Link } from "react-router-dom";
import { Alert, AlertDescription } from "@/ux/components/ui/alert";
import { toast } from "sonner";
import { SettingsSection, SettingRow } from "@/ux/components/settings/settings-section";
import { ErrorState } from "@/ux/components/patterns/states";
import { Skeleton } from "@/ux/components/ui/skeleton";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/ux/components/ui/select";
import { Switch } from "@/ux/components/ui/switch";
import { useAllHubTargets } from "@/api/hooks/hub-targets";
import { useImporterPolicy, useSettings, useUpdateSettings } from "@/api/hooks/settings";
import { ux } from "@/ux/lib/paths";
import { errorMessage } from "@/ux/lib/api-state";
import { flags } from "@/ux/lib/flags";

export function UxSettingsWorkspacePage() {
  const settings = useSettings();
  const update = useUpdateSettings();
  const policy = useImporterPolicy();
  const openshiftTargets = useAllHubTargets({ kind: "OPENSHIFT" });

  if (settings.isPending) {
    return <Skeleton className="h-48 w-full" />;
  }
  if (settings.error || !settings.data) {
    return <ErrorState description={errorMessage(settings.error)} onRetry={() => void settings.refetch()} />;
  }

  const s = settings.data.settings;
  const save = (patch: Partial<typeof s>) =>
    update.mutate(
      { ...s, ...patch },
      {
        onSuccess: () => toast.success("Workspace settings saved"),
        onError: (e) => toast.error(e.message),
      },
    );

  const requireTarget = s.requireOpenshiftTarget ?? false;
  const nonCompliant = policy.data?.policy.nonCompliantConfigCount ?? 0;

  return (
    <>
      <SettingsSection title="Sign-up" description="Control who can create an account in this workspace.">
        <SettingRow
          id="open-signup"
          label="Allow self-registration"
          description="Anyone can create an account with the default role below."
          control={
            <Switch
              id="open-signup"
              checked={s.allowSelfRegistration}
              onCheckedChange={(v) => save({ allowSelfRegistration: v })}
              disabled={update.isPending}
            />
          }
        />
        <SettingRow
          id="default-role"
          label="Default role for new users"
          description="Applies to self-registered users."
          control={
            <Select
              value={s.defaultUserRole}
              onValueChange={(v) => save({ defaultUserRole: v as typeof s.defaultUserRole })}
              disabled={update.isPending}
            >
              <SelectTrigger id="default-role" className="w-32">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="VIEWER">Viewer</SelectItem>
                  <SelectItem value="EDITOR">Editor</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          }
        />
        {!flags.workspaceProfile && (
          <Alert>
            <AlertDescription>Workspace name, URL and regional defaults need backend support — tracked as gap G18.</AlertDescription>
          </Alert>
        )}
      </SettingsSection>
      <SettingsSection title="Importers" description="Workspace policy for importer configurations.">
        <SettingRow
          id="require-openshift-target"
          label="Require Hub-managed targets for OpenShift"
          description="OpenShift configurations must select a registered target (a Hub-managed target, or an entry in the Agent's own registry for Agent-run configurations); typing a cluster address is refused. Existing configurations keep running and are flagged for conversion."
          control={
            <Switch
              id="require-openshift-target"
              checked={requireTarget}
              onCheckedChange={(v) => save({ requireOpenshiftTarget: v })}
              disabled={update.isPending}
            />
          }
        />
        {requireTarget && openshiftTargets.data && !openshiftTargets.data.some((t) => t.enabled) && (
          <Alert variant="destructive" data-testid="no-openshift-target">
            <AlertDescription>
              No enabled OpenShift target is registered, so new Hub-run OpenShift importers cannot be created. Register one under Administration → Targets.
            </AlertDescription>
          </Alert>
        )}
        {requireTarget && nonCompliant > 0 && (
          <Alert data-testid="non-compliant-count">
            <AlertDescription>
              {nonCompliant} OpenShift configuration{nonCompliant === 1 ? "" : "s"} still use{nonCompliant === 1 ? "s" : ""} a typed address.{" "}
              <Link className="underline" to={ux("/importers")}>Review importers</Link> and switch them to a Hub-managed target.
            </AlertDescription>
          </Alert>
        )}
        <p className="text-sm text-muted-foreground">
          Register targets under <Link className="underline" to={ux("/targets")}>Administration → Targets</Link>.
        </p>
      </SettingsSection>
    </>
  );
}
