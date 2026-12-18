import type { Role } from "../constants/roles.js";

export interface AppSettings {
  allowSelfRegistration: boolean;
  sessionIdleTimeoutMs: number;
  sessionAbsoluteTimeoutMs: number;
  defaultUserRole: Role;
  /** Spec 105: Hub-run OpenShift configurations must select a registered target. */
  requireOpenshiftTarget: boolean;
}
