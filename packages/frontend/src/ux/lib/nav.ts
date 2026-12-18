import {
  ActivityIcon,
  ContainerIcon,
  BoxesIcon,
  Building2Icon,
  DatabaseIcon,
  DownloadCloudIcon,
  KeyRoundIcon,
  LayersIcon,
  LayoutDashboardIcon,
  type LucideIcon,
  BlocksIcon,
  MonitorSmartphoneIcon,
  PackageIcon,
  RadioTowerIcon,
  SettingsIcon,
  SparklesIcon,
  UsersIcon,
  UsersRoundIcon,
} from "lucide-react"
import type { Role } from "@/ux/lib/domain"
import { flags, type GapFlag } from "@/ux/lib/flags"
import { ux } from "@/ux/lib/paths"

export interface NavItem {
  title: string
  href: string
  icon: LucideIcon
  /** Minimum role. Hide (don't disable) items the user cannot reach. */
  minRole?: Role
  /** Gap flag gating the item — hidden while the flag is off. */
  flag?: GapFlag
  /** Optional live count rendered as a nav pill. */
  badgeKey?: "pendingSuggestions" | "agentsAttention"
}

/** Item visible when role allows AND its gap flag (if any) is on. */
export const navVisible = (role: Role, item: NavItem) =>
  canAccess(role, item.minRole) && (!item.flag || flags[item.flag])

export interface NavSection {
  label: string
  items: NavItem[]
}

/** One source of truth for sidebar + ⌘K navigation. minRole hides the entry only; routes/APIs remain the enforcement. */
export const NAV_SECTIONS: NavSection[] = [
  {
    label: "Overview",
    items: [{ title: "Dashboard", href: ux("/"), icon: LayoutDashboardIcon }],
  },
  {
    label: "Catalog",
    items: [
      { title: "Products", href: ux("/products"), icon: PackageIcon },
      { title: "Components", href: ux("/components"), icon: BoxesIcon },
      { title: "Component groups", href: ux("/component-groups"), icon: LayersIcon },
      { title: "Packages", href: ux("/packages"), icon: BlocksIcon, flag: "packagesExplorer" },
      { title: "Suggestions", href: ux("/suggestions"), icon: SparklesIcon, badgeKey: "pendingSuggestions" },
    ],
  },
  {
    label: "Organization",
    items: [
      { title: "Lines of business", href: ux("/lobs"), icon: Building2Icon },
      { title: "Teams", href: ux("/teams"), icon: UsersRoundIcon },
    ],
  },
  {
    label: "Sources",
    items: [
      { title: "Importers", href: ux("/importers"), icon: DownloadCloudIcon },
      { title: "Import agents", href: ux("/agents"), icon: RadioTowerIcon, minRole: "ADMIN", badgeKey: "agentsAttention" },
      { title: "Importer sources", href: ux("/sources"), icon: DatabaseIcon },
    ],
  },
  {
    label: "Administration",
    items: [
      { title: "Users", href: ux("/users"), icon: UsersIcon, minRole: "ADMIN" },
      { title: "Sessions", href: ux("/sessions"), icon: MonitorSmartphoneIcon },
      { title: "Credentials", href: ux("/credentials"), icon: KeyRoundIcon, minRole: "ADMIN" },
      { title: "Docker targets", href: ux("/docker-targets"), icon: ContainerIcon, minRole: "ADMIN" },
      { title: "OpenShift targets", href: ux("/openshift-targets"), icon: ContainerIcon, minRole: "ADMIN" },
      { title: "Activity", href: ux("/activity"), icon: ActivityIcon, minRole: "ADMIN" },
      { title: "Settings", href: ux("/settings"), icon: SettingsIcon },
    ],
  },
]

export const SETTINGS_NAV: NavSection[] = [
  {
    label: "Personal",
    items: [
      { title: "Profile", href: ux("/settings/profile"), icon: SettingsIcon },
      { title: "Appearance", href: ux("/settings/appearance"), icon: SettingsIcon },
      { title: "Security", href: ux("/settings/security"), icon: SettingsIcon },
      { title: "Notifications", href: ux("/settings/notifications"), icon: SettingsIcon },
    ],
  },
  {
    label: "Workspace",
    items: [
      { title: "General", href: ux("/settings/workspace"), icon: SettingsIcon, minRole: "ADMIN" },
      { title: "Authentication", href: ux("/settings/authentication"), icon: SettingsIcon, minRole: "ADMIN" },
      { title: "Session policy", href: ux("/settings/session-policy"), icon: SettingsIcon, minRole: "ADMIN" },
      { title: "Advanced", href: ux("/settings/advanced"), icon: SettingsIcon, minRole: "ADMIN" },
    ],
  },
]

const ROLE_RANK: Record<Role, number> = { VIEWER: 0, EDITOR: 1, ADMIN: 2 }
export const canAccess = (role: Role, min?: Role) => !min || ROLE_RANK[role] >= ROLE_RANK[min]

export const SEGMENT_LABELS: Record<string, string> = {
  products: "Products",
  components: "Components",
  "component-groups": "Component groups",
  packages: "Packages",
  suggestions: "Suggestions",
  lobs: "Lines of business",
  teams: "Teams",
  importers: "Importers",
  sources: "Sources",
  agents: "Import agents",
  users: "Users",
  sessions: "Sessions",
  credentials: "Credentials",
  activity: "Activity",
  settings: "Settings",
  profile: "Profile",
  appearance: "Appearance",
  security: "Security",
  notifications: "Notifications",
  workspace: "General",
  authentication: "Authentication",
  "session-policy": "Session policy",
  advanced: "Advanced",
  new: "New",
  checks: "Checks",
  edit: "Edit",
  import: "Import",
  history: "History",
  promote: "Promote",
}
