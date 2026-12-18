---
"@componode/importer-openshift": minor
---

OpenShift importer: opt-in `importPlatformObjects` (spec `102-openshift-operators-imagestreams-builds`, ADR-138 Amendment 7) imports Operators (one per OLM Subscription, with installed version and phase), ImageStreams and BuildConfigs, and records which Operator manages a workload and which ImageStream its image came from (catalog dependency edges with `importDeclaredEdges`). Needs three extra read-only ClusterRole rules (`operators.coreos.com`, `image.openshift.io`, `build.openshift.io`); Secrets, build logs and individual Builds are never read.
