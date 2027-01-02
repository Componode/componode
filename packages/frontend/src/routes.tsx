import { lazy, type ComponentType } from "react";
import { Navigate, useLocation, useParams, type RouteObject } from "react-router-dom";
import { AuthGuard } from "@/ux/lib/auth-guard";
import { NotFoundState } from "@/ux/components/patterns/states";
import { PageContainer } from "@/ux/components/patterns/page-header";
import { LoginPage } from "@/pages/login";
import { RegisterPage } from "@/pages/register";
import { OidcCallbackPage } from "@/pages/oidc-callback";
import { UxShell } from "@/ux/ux-shell";
import { SettingsShell } from "@/ux/components/settings/settings-shell";

// Each page's code is fetched when its route is opened (spec 119 FR-016); the
// shell shows the fallback. Auth pages stay in the entry chunk.
const page = <K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) =>
  lazy(() => load().then((module) => ({ default: module[name] })));

const UxIndexPage = page(() => import("@/ux/app/index"), "UxIndexPage");
const UxAttentionPage = page(() => import("@/ux/app/attention"), "UxAttentionPage");
const UxProductsPage = page(() => import("@/ux/app/products/index"), "UxProductsPage");
const UxProductDetailPage = page(() => import("@/ux/app/products/$slug"), "UxProductDetailPage");
const UxProductNewPage = page(() => import("@/ux/app/products/new"), "UxProductNewPage");
const UxProductImportPage = page(() => import("@/ux/app/products/import"), "UxProductImportPage");
const UxProductEditPage = page(() => import("@/ux/app/products/$slug.edit"), "UxProductEditPage");
const UxProductHistoryPage = page(() => import("@/ux/app/products/$slug.history"), "UxProductHistoryPage");
const UxComponentsPage = page(() => import("@/ux/app/components/index"), "UxComponentsPage");
const UxComponentNewPage = page(() => import("@/ux/app/components/new"), "UxComponentNewPage");
const UxComponentDetailPage = page(() => import("@/ux/app/components/$slug"), "UxComponentDetailPage");
const UxUrlCheckDetailPage = page(() => import("@/ux/app/components/$slug.checks.$checkId"), "UxUrlCheckDetailPage");
const UxComponentPromotePage = page(() => import("@/ux/app/components/$slug.promote"), "UxComponentPromotePage");
const UxComponentHistoryPage = page(() => import("@/ux/app/components/$slug.history"), "UxComponentHistoryPage");
const UxComponentGroupsPage = page(() => import("@/ux/app/component-groups/index"), "UxComponentGroupsPage");
const UxComponentGroupDetailPage = page(() => import("@/ux/app/component-groups/$slug"), "UxComponentGroupDetailPage");
const UxPackagesPage = page(() => import("@/ux/app/packages/index"), "UxPackagesPage");
const UxSuggestionsPage = page(() => import("@/ux/app/suggestions"), "UxSuggestionsPage");
const UxActivityPage = page(() => import("@/ux/app/activity"), "UxActivityPage");
const UxUsersPage = page(() => import("@/ux/app/users"), "UxUsersPage");
const UxUserDetailPage = page(() => import("@/ux/app/users/$id"), "UxUserDetailPage");
const UxSessionsPage = page(() => import("@/ux/app/sessions"), "UxSessionsPage");
const UxCredentialsPage = page(() => import("@/ux/app/credentials"), "UxCredentialsPage");
const UxCredentialDetailPage = page(() => import("@/ux/app/credentials/$id"), "UxCredentialDetailPage");
const UxCredentialNewPage = page(() => import("@/ux/app/credentials/new"), "UxCredentialNewPage");
const UxCredentialEditPage = page(() => import("@/ux/app/credentials/$id.edit"), "UxCredentialEditPage");
const UxTeamsPage = page(() => import("@/ux/app/teams"), "UxTeamsPage");
const UxTeamDetailPage = page(() => import("@/ux/app/teams/$slug"), "UxTeamDetailPage");
const UxLobsPage = page(() => import("@/ux/app/lobs"), "UxLobsPage");
const UxLobDetailPage = page(() => import("@/ux/app/lobs/$slug"), "UxLobDetailPage");
const UxSettingsProfilePage = page(() => import("@/ux/app/settings/profile"), "UxSettingsProfilePage");
const UxSettingsAppearancePage = page(() => import("@/ux/app/settings/appearance"), "UxSettingsAppearancePage");
const UxSettingsSecurityPage = page(() => import("@/ux/app/settings/security"), "UxSettingsSecurityPage");
const UxSettingsNotificationsPage = page(() => import("@/ux/app/settings/notifications"), "UxSettingsNotificationsPage");
const UxSettingsWorkspacePage = page(() => import("@/ux/app/settings/workspace"), "UxSettingsWorkspacePage");
const UxSettingsAuthenticationPage = page(() => import("@/ux/app/settings/authentication"), "UxSettingsAuthenticationPage");
const UxSettingsSessionPolicyPage = page(() => import("@/ux/app/settings/session-policy"), "UxSettingsSessionPolicyPage");
const UxSettingsAdvancedPage = page(() => import("@/ux/app/settings/advanced"), "UxSettingsAdvancedPage");
const UxImportersPage = page(() => import("@/ux/app/importers/index"), "UxImportersPage");
const UxImporterDetailPage = page(() => import("@/ux/app/importers/$id"), "UxImporterDetailPage");
const UxImporterNewPage = page(() => import("@/ux/app/importers/new"), "UxImporterNewPage");
const UxDockerSetupPage = page(() => import("@/ux/app/importers/docker-setup"), "UxDockerSetupPage");
const UxImporterEditPage = page(() => import("@/ux/app/importers/$id.edit"), "UxImporterEditPage");
const UxRunDetailPage = page(() => import("@/ux/app/importers/$id.runs.$runId"), "UxRunDetailPage");
const UxAgentsPage = page(() => import("@/ux/app/agents/index"), "UxAgentsPage");
const UxAgentDetailPage = page(() => import("@/ux/app/agents/$id"), "UxAgentDetailPage");
const UxSourcesPage = page(() => import("@/ux/app/sources/index"), "UxSourcesPage");
const UxSourceDetailPage = page(() => import("@/ux/app/sources/$id"), "UxSourceDetailPage");
const UxTargetsPage = page(() => import("@/ux/app/targets"), "UxTargetsPage");
const UxTargetNewPage = page(() => import("@/ux/app/targets/new"), "UxTargetNewPage");
const UxTargetDetailPage = page(() => import("@/ux/app/targets/$id"), "UxTargetDetailPage");

// Auth pages render outside the shell (no sidebar/top bar/palette).
const authed = (element: React.ReactNode, requiredRole?: string) => (
  <AuthGuard requiredRole={requiredRole}>{element}</AuthGuard>
);

/** Legacy `/ux/*` staging prefix — permanent redirect to the real route. */
function UxRedirect() {
  const { pathname, search } = useLocation();
  return <Navigate to={`${pathname.replace(/^\/ux/, "") || "/"}${search}`} replace />;
}

/** Spec 107: `/docker-targets/:id` and `/openshift-targets/:id` land on the generic detail page. */
function TargetRedirect() {
  const { id } = useParams();
  return <Navigate to={`/targets/${id ?? ""}`} replace />;
}

export const routes: RouteObject[] = [
  { path: "/login", element: <LoginPage /> },
  { path: "/register", element: <RegisterPage /> },
  { path: "/auth/oidc/callback", element: <OidcCallbackPage /> },
  { path: "/ux/*", element: <UxRedirect /> },
  {
    path: "/",
    element: <UxShell />,
    children: [
      { index: true, element: authed(<UxIndexPage />) },
      { path: "attention", element: authed(<UxAttentionPage />) },
      { path: "products", element: authed(<UxProductsPage />) },
      { path: "products/new", element: authed(<UxProductNewPage />) },
      { path: "products/import", element: authed(<UxProductImportPage />) },
      { path: "products/:slug", element: authed(<UxProductDetailPage />) },
      { path: "products/:slug/edit", element: authed(<UxProductEditPage />) },
      { path: "products/:slug/history", element: authed(<UxProductHistoryPage />) },
      { path: "components", element: authed(<UxComponentsPage />) },
      { path: "components/new", element: authed(<UxComponentNewPage />, "EDITOR") },
      { path: "components/:slug", element: authed(<UxComponentDetailPage />) },
      { path: "components/:slug/checks/:checkId", element: authed(<UxUrlCheckDetailPage />) },
      { path: "components/:slug/promote", element: authed(<UxComponentPromotePage />) },
      { path: "components/:slug/history", element: authed(<UxComponentHistoryPage />) },
      { path: "component-groups", element: authed(<UxComponentGroupsPage />) },
      { path: "component-groups/:slug", element: authed(<UxComponentGroupDetailPage />) },
      { path: "suggestions", element: authed(<UxSuggestionsPage />) },
      { path: "packages", element: authed(<UxPackagesPage />) },
      { path: "importers", element: authed(<UxImportersPage />) },
      { path: "importers/new", element: authed(<UxImporterNewPage />, "ADMIN") },
      { path: "importers/new/docker", element: authed(<UxDockerSetupPage />, "ADMIN") },
      { path: "importers/:id", element: authed(<UxImporterDetailPage />) },
      { path: "importers/:id/edit", element: authed(<UxImporterEditPage />, "ADMIN") },
      { path: "importers/:id/runs/:runId", element: authed(<UxRunDetailPage />) },
      { path: "sources", element: authed(<UxSourcesPage />) },
      { path: "sources/:id", element: authed(<UxSourceDetailPage />) },
      { path: "agents", element: authed(<UxAgentsPage />, "ADMIN") },
      { path: "agents/:id", element: authed(<UxAgentDetailPage />, "ADMIN") },
      { path: "users", element: authed(<UxUsersPage />, "ADMIN") },
      { path: "users/:id", element: authed(<UxUserDetailPage />, "ADMIN") },
      { path: "sessions", element: authed(<UxSessionsPage />) },
      { path: "credentials", element: authed(<UxCredentialsPage />, "ADMIN") },
      { path: "credentials/new", element: authed(<UxCredentialNewPage />, "ADMIN") },
      { path: "credentials/:id", element: authed(<UxCredentialDetailPage />, "ADMIN") },
      { path: "credentials/:id/edit", element: authed(<UxCredentialEditPage />, "ADMIN") },
      { path: "targets", element: authed(<UxTargetsPage />, "ADMIN") },
      { path: "targets/new", element: authed(<UxTargetNewPage />, "ADMIN") },
      { path: "targets/:id", element: authed(<UxTargetDetailPage />, "ADMIN") },
      // Spec 107 / ADR-139: the per-kind admin paths are permanent redirects to the generic pages.
      { path: "docker-targets", element: <Navigate to="/targets?kind=DOCKER" replace /> },
      { path: "docker-targets/new", element: <Navigate to="/targets/new?kind=DOCKER" replace /> },
      { path: "docker-targets/:id", element: <TargetRedirect /> },
      { path: "openshift-targets", element: <Navigate to="/targets?kind=OPENSHIFT" replace /> },
      { path: "openshift-targets/new", element: <Navigate to="/targets/new?kind=OPENSHIFT" replace /> },
      { path: "openshift-targets/:id", element: <TargetRedirect /> },
      { path: "teams", element: authed(<UxTeamsPage />) },
      { path: "teams/:slug", element: authed(<UxTeamDetailPage />) },
      { path: "lobs", element: authed(<UxLobsPage />) },
      { path: "lobs/:slug", element: authed(<UxLobDetailPage />) },
      { path: "activity", element: authed(<UxActivityPage />, "ADMIN") },
      {
        path: "settings",
        element: authed(<SettingsShell />),
        children: [
          { index: true, element: <Navigate to="/settings/profile" replace /> },
          { path: "profile", element: authed(<UxSettingsProfilePage />) },
          { path: "appearance", element: authed(<UxSettingsAppearancePage />) },
          { path: "security", element: authed(<UxSettingsSecurityPage />) },
          { path: "notifications", element: authed(<UxSettingsNotificationsPage />) },
          { path: "workspace", element: authed(<UxSettingsWorkspacePage />, "ADMIN") },
          { path: "authentication", element: authed(<UxSettingsAuthenticationPage />, "ADMIN") },
          { path: "session-policy", element: authed(<UxSettingsSessionPolicyPage />, "ADMIN") },
          { path: "advanced", element: authed(<UxSettingsAdvancedPage />, "ADMIN") },
        ],
      },
      {
        path: "*",
        element: authed(
          <PageContainer>
            <NotFoundState
              title="We couldn't find that page"
              description="The page may have moved, or the link is stale."
              backHref="/"
              backLabel="Back to dashboard"
            />
          </PageContainer>,
        ),
      },
    ],
  },
];
