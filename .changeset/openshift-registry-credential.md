---
"@componode/core": minor
"@componode/importer-openshift": minor
---

OpenShift pod-image SBOMs can read private registries (spec
`103-openshift-registry-credential`, ADR-138 Amendment 8):

- New optional credential secrets `registryUsername` / `registryPassword` and
  config `registryCredentialHosts` (up to 20 exact `host[:port]` entries). The
  credential is presented only to the listed registries (and the https token
  service they name), never read from the cluster, never sent together with the
  ServiceAccount token, and never forwarded across redirects. An incomplete
  configuration or a rejected credential degrades with a marker; runs still
  complete.
- `@componode/core`'s OCI resolver gains an optional `credential` option plus
  `normalizeRegistryHost` / `credentialAppliesTo`; behaviour without it is
  unchanged.
- The setup guide explains how to create a dedicated read-only ServiceAccount for
  the OpenShift internal registry. Importer version 1.6.0.
