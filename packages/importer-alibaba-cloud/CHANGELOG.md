# @componode/importer-alibaba-cloud

## 1.1.1

### Patch Changes

- Updated dependencies [21ba7da]
- Updated dependencies [60b31e6]
- Updated dependencies [af9cdf0]
- Updated dependencies [e617918]
- Updated dependencies [816b892]
- Updated dependencies [971af8d]
- Updated dependencies [b8559e9]
- Updated dependencies [cb86eb5]
- Updated dependencies [f985d7e]
  - @componode/core@1.2.0

## 1.1.0

### Minor Changes

- dc07ca0: Alibaba Cloud importer (spec `024-alibaba-cloud-importer`, ADR-115): Resource Center `SearchResources` discovery across all regions, `sts:GetCallerIdentity` credential test, coverage summary for unmapped `ACS::*::*` skips, and opt-in `enrichResources`/`includeCosts` capability markers.

### Patch Changes

- 4f7e358: Alibaba Cloud importer SDK client fixes (spec `057-bugfix-alibaba-sdk-clients`, GitHub issues #231/#232): SDK client constructors resolve through a `.default`-unwrapping interop fallback so `new Client()` works under bundled CJS runtimes; new `region`, `stsEndpoint`, `bssEndpoint` config fields pin/redirect all three clients — STS/BSS fall back to their documented global endpoints, and endpoint URLs normalize to host[:port] + protocol at the SDK boundary.
- 539a2b6: Docs automation: importer config schemas carry `.describe()` annotations
  surfaced through `GET /importers/{name}/schema`; importer docs
  (`index.md` table + per-page contract blocks) are generated from
  manifests via `docs:importers` and drift-checked in CI along with a
  sidebar-coverage check.
- Updated dependencies [dc07ca0]
- Updated dependencies [dc07ca0]
- Updated dependencies [dc07ca0]
- Updated dependencies [5fc108c]
- Updated dependencies [5fc108c]
- Updated dependencies [f3ef2f2]
- Updated dependencies [dc07ca0]
- Updated dependencies [174ab5e]
- Updated dependencies [973dae2]
- Updated dependencies [b3c6eea]
- Updated dependencies [5fc108c]
- Updated dependencies [87879bf]
- Updated dependencies [dc07ca0]
- Updated dependencies [dc07ca0]
- Updated dependencies [7c96dc4]
- Updated dependencies [dc07ca0]
- Updated dependencies [dc07ca0]
- Updated dependencies [a33d4f0]
  - @componode/core@1.1.0
