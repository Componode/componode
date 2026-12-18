# Quickstart: validate OpenShift Agent-local targets

1. Provision the Agent: create `${SECRETS_DIR}/openshift-targets.json` with one entry (see contracts/agent-registry-file.md); restart not required (read per job).
2. Create an `AGENT_MANAGED` credential covering `token` (and `caCert` if needed) and an Agent-run OpenShift configuration selecting `targetId = <id>`.
3. Run the credential test, then a run: expect success and the same Source as a typed-address config for the cluster.
4. Negative: select an ID absent from the file → run fails `TARGET_RESOLUTION_FAILED`, nothing retired. Remove the file → "not provisioned".
5. Policy: turn on "Require Hub-managed targets for OpenShift"; saving an Agent-run config with a typed endpoint → `400 TARGET_REQUIRED`; with a target ID → saved. Existing typed Agent config still runs and appears in the non-compliant count.
6. Automated: `pnpm --filter @componode/core test`, `@componode/agent test`, `@componode/importer-openshift test`, `@componode/backend test`, `@componode/frontend test`; `pnpm e2e --grep openshift`.
