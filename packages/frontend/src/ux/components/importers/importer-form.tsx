import { Link, useNavigate } from "react-router-dom"
import * as React from "react"
import { toast } from "sonner"
import {
  useCreateImporterConfig,
  useUpdateImporterConfig,
} from "@/api/hooks/importers"
import { apiFetch, fieldErrors, type ApiError } from "@/api/client"
import type { Credential, DockerTarget, ImporterConfig, ImporterManifest, OpenshiftTarget } from "@/api/types"
import { OPENSHIFT_IMPORTER_NAME, typedOpenshiftEndpoint, type ImportAgent } from "@componode/core"
import { FormPage, FormSection } from "@/ux/components/forms/form-shell"
import { PageContainer, PageHeader } from "@/ux/components/patterns/page-header"
import { Alert, AlertDescription, AlertTitle } from "@/ux/components/ui/alert"
import { AlertTriangleIcon, ChevronDownIcon } from "lucide-react"
import { Button } from "@/ux/components/ui/button"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/ux/components/ui/field"
import { Input } from "@/ux/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/ux/components/ui/select"
import { Switch } from "@/ux/components/ui/switch"
import { Textarea } from "@/ux/components/ui/textarea"
import { ux } from "@/ux/lib/paths"
import { flags } from "@/ux/lib/flags"
import { useAllImporterSources } from "@/api/hooks/importer-sources"
import {
  CollectionScopeBuilder,
  draftFromScope,
  emptyCollection,
  scopeFromDraft,
  type CollectionDraft,
} from "./collection-scope-builder"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/ux/components/ui/collapsible"
import { ScopeFields } from "./scope-fields"
import {
  fieldsForSchema,
  defaultsFor,
  scopeFromValues,
  unknownKeys,
  schemaRenderable,
  isRecord,
  type ScopeField,
} from "./scope-schema"

const NONE = "__none__"
const HUB = "__hub__"

const SCHEDULES = [
  { value: "0 * * * *", label: "Every hour" },
  { value: "0 */6 * * *", label: "Every 6 hours" },
  { value: "0 2 * * *", label: "Daily at 02:00" },
  { value: "0 2 * * 1", label: "Weekly on Monday" },
  { value: "manual", label: "Manual only" },
  { value: "custom", label: "Custom cron" },
] as const

// Power-user scope keys hidden behind an "Advanced" disclosure per importer
// (spec 063). Render-only — seeding, validation, and submit are unchanged,
// and stored values round-trip whether expanded or not.
const ADVANCED_SCOPE_KEYS: Record<string, string[]> = {
  docker: ["environmentMap", "componentIdLabel", "sourceKey"],
  openshift: ["environmentMap", "environmentLabel", "sourceKey"],
}

const CRON_FIELD = /^(\*|\d+|\*\/\d+|\d+-\d+|\d+(,\d+)+)$/
const isCron = (v: string) => {
  const parts = v.trim().split(/\s+/)
  return parts.length === 5 && parts.every((p) => CRON_FIELD.test(p))
}

interface Errors {
  label?: string
  cron?: string
  scope?: string
}

const UNKNOWN_FIELD = "__unknown"

// Split a stored/parsed scope into schema-known values, unknown keys,
// rendered JSON text, and the unrecognized-fields buffer — shared by the
// seeding effect and the raw→typed toggle.
function seedScope(
  stored: Record<string, unknown>,
  fields: ScopeField[],
  schema: unknown,
) {
  const unknown = unknownKeys(stored, schema)
  const known = Object.fromEntries(
    Object.entries(stored).filter(([k]) => !(k in unknown)),
  )
  return {
    known,
    unknown,
    unknownText: Object.keys(unknown).length
      ? JSON.stringify(unknown, null, 2)
      : "",
    jsonTexts: Object.fromEntries(
      fields
        .filter((f) => f.kind === "json" && stored[f.key] !== undefined)
        .map((f) => [f.key, JSON.stringify(stored[f.key], null, 2)]),
    ),
  }
}

// Spec 104: importers whose target reference is an OPTIONAL alternative to a
// typed connection field — the key that is exclusive with `targetRefKey`.
const TARGET_ALTERNATIVE_KEY: Record<string, string> = { openshift: "endpoint" }

type ConnectionMode = "target" | "address"

interface ImporterFormProps {
  config?: ImporterConfig
  manifests: ImporterManifest[]
  credentials: Credential[]
  agents: Pick<ImportAgent, "id" | "name" | "status">[]
  dockerTargets?: Pick<DockerTarget, "id" | "targetId" | "label" | "enabled" | "profile">[]
  /** Spec 104: Hub-managed OpenShift targets (empty when the viewer cannot list them). */
  openshiftTargets?: Pick<OpenshiftTarget, "id" | "targetId" | "label" | "enabled" | "profile">[]
  /** Spec 105/106: workspace policy — OpenShift configs (Hub-run or Agent-run) must select a registered target. */
  requireOpenshiftTarget?: boolean
}

export function ImporterForm({ config, manifests, credentials, agents, dockerTargets = [], openshiftTargets = [], requireOpenshiftTarget = false }: ImporterFormProps) {
  const navigate = useNavigate()
  const createConfig = useCreateImporterConfig()
  const updateConfig = useUpdateImporterConfig()
  const editing = Boolean(config)
  const initialPreset = !config
    ? "0 */6 * * *"
    : config.schedule === null
      ? "manual"
      : SCHEDULES.some((s) => s.value === config.schedule)
        ? config.schedule
        : "custom"

  const [importerName, setImporterName] = React.useState(config?.importerName ?? manifests[0]?.name ?? "")
  const [label, setLabel] = React.useState(config?.label ?? "")
  const [credentialId, setCredentialId] = React.useState(config?.credentialIds[0] ?? NONE)
  const [agentId, setAgentId] = React.useState(config?.agentId ?? HUB)
  const [preset, setPreset] = React.useState<string>(initialPreset)
  const [cron, setCron] = React.useState(config?.schedule ?? "")
  const [enabled, setEnabled] = React.useState(config?.enabled ?? true)
  const [scopeValues, setScopeValues] = React.useState<Record<string, unknown>>({})
  const [jsonTexts, setJsonTexts] = React.useState<Record<string, string>>({})
  const [unknownText, setUnknownText] = React.useState("")
  const [unknownScope, setUnknownScope] = React.useState<Record<string, unknown>>({})
  const [rawMode, setRawMode] = React.useState(false)
  const [rawText, setRawText] = React.useState("{}")
  const [scopeFieldErrors, setScopeFieldErrors] = React.useState<Record<string, string>>({})
  const [errors, setErrors] = React.useState<Errors>({})
  const [collectionDraft, setCollectionDraft] = React.useState<CollectionDraft | null>(null)
  const [reattachSourceId, setReattachSourceId] = React.useState(NONE)
  const [connectionChoice, setConnectionChoice] = React.useState<ConnectionMode | null>(null)

  const boundToAgent = agentId !== HUB
  const manifest = manifests.find((m) => m.name === importerName)
  // Web/API collection importers use the nested profile builder instead of
  // the schema-driven scope editor (spec 058).
  const isCollection = importerName === "web-url" || importerName === "api-url"
  const reattach = isCollection && !editing
  const requiresAgent = Boolean(manifest?.requiresAgent)
  const requiresSecrets = Boolean(manifest?.secrets?.length)
  const schema = manifest?.configSchema
  const scopeFields = React.useMemo(() => fieldsForSchema(schema), [schema])
  const renderable = schemaRenderable(schema)
  const targetRefKey = manifest?.targetRefKey
  // Hub-bound targetRefKey importers pick from the Hub target registry;
  // agent-bound keep free-text because the Hub can't enumerate agent-local
  // registries (spec 049).
  // Spec 104: an optional target reference sits next to a typed connection
  // field (OpenShift `endpoint`); the user picks one — exactly one is sent.
  const targetOptional = Boolean(manifest?.targetRefOptional)
  const alternativeKey = targetOptional ? TARGET_ALTERNATIVE_KEY[importerName] : undefined
  const targetKind = manifest?.targetKind ?? "DOCKER"
  const targetLabel = targetKind === "OPENSHIFT" ? "OpenShift" : "Docker"
  const kindTargets = targetKind === "OPENSHIFT" ? openshiftTargets : dockerTargets
  // Spec 105/106: with the workspace policy on, an OpenShift config (Hub-run or
  // Agent-run) may only select a target. A config that already carries a typed
  // address on the same executor kind is grandfathered: it keeps the address
  // option so unrelated edits still save.
  const policyActive = requireOpenshiftTarget && importerName === OPENSHIFT_IMPORTER_NAME && targetOptional
  const hasTypedAddress =
    config !== undefined &&
    config.importerName === OPENSHIFT_IMPORTER_NAME &&
    (config.agentId != null) === boundToAgent &&
    typedOpenshiftEndpoint(config.scope as Record<string, unknown> | null) !== null
  const targetOnly = policyActive && !hasTypedAddress
  const storedTargetId = Boolean(config?.scope && (config.scope as Record<string, unknown>).targetId)
  const connectionMode: ConnectionMode = !targetOptional
    ? "address"
    : targetOnly
      ? "target"
      : (connectionChoice ??
        (config
          ? storedTargetId
            ? "target"
            : "address"
          : // An Agent's registry cannot be listed, so a new Agent config defaults to the address.
            !boundToAgent && kindTargets.some((t) => t.enabled)
            ? "target"
            : "address"))
  const usesTarget = Boolean(targetRefKey) && (targetOptional ? connectionMode === "target" : !boundToAgent)
  // Hub-run: pick from the Hub registry. Agent-run (spec 106): free-text ID of an
  // entry in the Agent's own openshift-targets.json — the Hub cannot enumerate it.
  const hubTargetPicker = usesTarget && !boundToAgent
  const agentTargetInput = usesTarget && boundToAgent && targetOptional
  const renderedScopeFields = scopeFields.filter(
    (f) =>
      (!hubTargetPicker || f.key !== targetRefKey) &&
      // Optional target: the target side has its own control; hide the unused side.
      !(targetOptional && f.key === targetRefKey) &&
      !(targetOptional && usesTarget && f.key === alternativeKey) &&
      // Spec 076 / FR-011 — the declared-edge opt-in is a bomImporterEdges
      // surface: flag-off hides the switch entirely, never disables it.
      (flags.bomImporterEdges || f.key !== manifest?.declaredEdgesConfigKey),
  )
  const advancedKeys = new Set(ADVANCED_SCOPE_KEYS[importerName] ?? [])
  const primaryScopeFields = renderedScopeFields.filter((f) => !advancedKeys.has(f.key))
  const advancedScopeFields = renderedScopeFields.filter((f) => advancedKeys.has(f.key))
  const scopeRequired = renderedScopeFields.filter((f) => f.required).map((f) => f.key)

  // Seed scope state once per (config, importer) pair — the seededFor ref
  // means a manifest refetch (new array identity) can never wipe entered
  // values, and switching importers reseeds from the new schema's defaults
  // so one importer's keys never leak into another's scope (spec 037 US3).
  const manifestsRef = React.useRef(manifests)
  manifestsRef.current = manifests
  const seededFor = React.useRef<string | null>(null)
  const seededSchemaLess = React.useRef<string | null>(null)
  React.useEffect(() => {
    const m = manifestsRef.current.find((x) => x.name === importerName)
    const s = m?.configSchema
    const key = `${config?.id ?? "new"}:${importerName}`
    // A schema arriving after a schema-less seed upgrades to typed fields,
    // seeded from the live raw buffer so in-progress edits survive.
    const upgradeFromRaw = Boolean(s && seededSchemaLess.current === key)
    if (seededFor.current === key && !upgradeFromRaw) return
    if (config && !upgradeFromRaw) {
      // The raw fallback must always mirror the stored scope — a missing
      // schema may never surface an empty editor over real data.
      setRawText(
        JSON.stringify(isRecord(config.scope) ? config.scope : {}, null, 2),
      )
      // Mark seeded even without a schema — otherwise a manifest refetch
      // would re-run this and wipe raw-mode edits over a stored scope.
      if (!s) {
        seededFor.current = key
        seededSchemaLess.current = key
        return
      }
    } else if (!s) {
      return
    }
    seededFor.current = key
    const fields = fieldsForSchema(s)
    if (config) {
      const fromRaw = (() => {
        try {
          return upgradeFromRaw ? JSON.parse(rawText) : undefined
        } catch {
          return undefined
        }
      })()
      const stored = isRecord(fromRaw)
        ? fromRaw
        : isRecord(config.scope)
          ? config.scope
          : {}
      seededSchemaLess.current = null
      const split = seedScope(stored, fields, s)
      setScopeValues({ ...defaultsFor(fields), ...split.known })
      setJsonTexts(split.jsonTexts)
      setUnknownScope(split.unknown)
      setUnknownText(split.unknownText)
    } else {
      seededSchemaLess.current = null
      setScopeValues(defaultsFor(fields))
      setJsonTexts({})
      setUnknownScope({})
      setUnknownText("")
      setRawText("{}")
    }
    setScopeFieldErrors({})
  }, [config, importerName, manifest, rawText])

  // Collection importers: seed the builder once per (config, importer)
  // pair — stored scope wins, else a fresh draft with generated keys.
  const collectionSeededFor = React.useRef<string | null>(null)
  React.useEffect(() => {
    if (!isCollection) return
    const key = `${config?.id ?? "new"}:${importerName}`
    if (collectionSeededFor.current === key) return
    collectionSeededFor.current = key
    setCollectionDraft(
      config ? (draftFromScope(config.scope) ?? emptyCollection()) : emptyCollection(),
    )
  }, [config, importerName, isCollection])

  function typedScope(): Record<string, unknown> {
    return scopeFromValues(scopeFields, scopeValues, unknownScope)
  }

  function setScopeValue(key: string, value: unknown) {
    setScopeValues((prev) => ({ ...prev, [key]: value }))
    setScopeFieldErrors((prev) => {
      if (!prev[key]) return prev
      const next = { ...prev }
      delete next[key]
      return next
    })
  }

  function setJsonFieldText(key: string, text: string) {
    setJsonTexts((prev) => ({ ...prev, [key]: text }))
    const label = scopeFields.find((f) => f.key === key)?.label ?? key
    if (!text.trim()) {
      setScopeValue(key, undefined)
      return
    }
    try {
      // Any valid JSON is accepted — the server validates the value's
      // type; the editor only owns syntax (contract rule: JSON fallback).
      setScopeValue(key, JSON.parse(text))
    } catch {
      setScopeFieldErrors((prev) => ({
        ...prev,
        [key]: `${label} must be valid JSON.`,
      }))
    }
  }

  function setUnknownJson(text: string) {
    setUnknownText(text)
    if (!text.trim()) {
      setUnknownScope({})
      setScopeFieldErrors((prev) => {
        const next = { ...prev }
        delete next[UNKNOWN_FIELD]
        return next
      })
      return
    }
    try {
      const parsed = JSON.parse(text)
      if (!isRecord(parsed)) throw new Error("not-object")
      setUnknownScope(parsed)
      setScopeFieldErrors((prev) => {
        const next = { ...prev }
        delete next[UNKNOWN_FIELD]
        return next
      })
    } catch {
      setScopeFieldErrors((prev) => ({
        ...prev,
        [UNKNOWN_FIELD]: "Unrecognized fields must be a valid JSON object.",
      }))
    }
  }

  function toggleScopeMode() {
    if (!rawMode) {
      // Invalid JSON buffers can't be represented in scopeValues —
      // switching would silently drop the edit, so block instead. Covers
      // per-field editors AND the unrecognized-fields buffer.
      const parseJson = (t: string | undefined): unknown => {
        try {
          return JSON.parse(t ?? "")
        } catch {
          return undefined
        }
      }
      const badJson =
        scopeFields.some(
          (f) =>
            f.kind === "json" &&
            Boolean(jsonTexts[f.key]?.trim()) &&
            parseJson(jsonTexts[f.key]) === undefined,
        ) ||
        (Boolean(unknownText.trim()) && !isRecord(parseJson(unknownText)))
      if (badJson) {
        setErrors((prev) => ({
          ...prev,
          scope: "Fix the invalid JSON fields before editing as JSON.",
        }))
        return
      }
      setRawText(JSON.stringify(typedScope(), null, 2))
      setRawMode(true)
      setErrors((prev) => ({ ...prev, scope: undefined }))
      return
    }
    try {
      const parsed = JSON.parse(rawText || "{}")
      if (!isRecord(parsed)) throw new Error("not-object")
      const split = seedScope(parsed, scopeFields, schema)
      // Exactly what raw mode held: absent keys stay absent — deleted
      // defaults must not resurrect on the way back.
      setScopeValues(split.known)
      setJsonTexts(split.jsonTexts)
      setUnknownScope(split.unknown)
      setUnknownText(split.unknownText)
      setScopeFieldErrors({})
      setRawMode(false)
      setErrors((prev) => ({ ...prev, scope: undefined }))
    } catch {
      setErrors((prev) => ({ ...prev, scope: "Scope must be a valid JSON object." }))
    }
  }

  function applyServerErrors(err: unknown) {
    const fe = fieldErrors(err as ApiError)
    // Scope validation issues arrive either as ["scope", key] paths or as
    // bare scope-key paths ([key]) from validateScopeForImporter — both
    // attach to the matching field. Paths that resolve to no field fall
    // back to the section-level error instead of going invisible.
    const known = new Set(scopeFields.map((f) => f.key))
    const fieldsRendered = renderable && !rawMode
    const scoped: [string, string][] = []
    const unresolvable: string[] = []
    for (const [k, v] of Object.entries(fe)) {
      if (k.startsWith("scope.")) {
        const fieldKey = k.slice("scope.".length)
        if (fieldsRendered && known.has(fieldKey)) scoped.push([fieldKey, v])
        else unresolvable.push(`${fieldKey}: ${v}`)
      } else if (fieldsRendered && known.has(k)) {
        scoped.push([k, v])
      } else if (k === "label") {
        setErrors((prev) => ({ ...prev, label: v }))
      } else if (k !== "scope") {
        // Bare paths that resolve to nothing visible (nested indices like
        // "repos.0", unknown keys) still surface at the section level.
        unresolvable.push(`${k}: ${v}`)
      }
    }
    if (scoped.length) {
      setScopeFieldErrors((prev) => ({ ...prev, ...Object.fromEntries(scoped) }))
    }
    if (unresolvable.length) {
      setErrors((prev) => ({ ...prev, scope: unresolvable.join("; ") }))
    }
    // Strict-schema unrecognized_keys issues name keys that live in the
    // Unrecognized-fields block — surface them there, not on a toast only.
    const details = (err as ApiError).details
    if (Array.isArray(details)) {
      const unknownNames = (details as { code?: string; keys?: unknown[] }[])
        .filter((i) => i.code === "unrecognized_keys" && Array.isArray(i.keys))
        .flatMap((i) => i.keys as string[])
      if (unknownNames.length) {
        setScopeFieldErrors((prev) => ({
          ...prev,
          [UNKNOWN_FIELD]: `Server rejected scope keys: ${unknownNames.join(", ")}`,
        }))
      }
    }
    if (fe.scope) setErrors((prev) => ({ ...prev, scope: fe.scope }))
  }
  // Agent-bound configs resolve AGENT_MANAGED references on the agent host;
  // hub-bound configs use stored credentials (spec 026/027).
  const matching = credentials.filter((c) =>
    boundToAgent ? c.kind === "AGENT_MANAGED" : c.kind !== "AGENT_MANAGED",
  )
  const credentialMissing = credentialId !== NONE && !matching.some((c) => c.id === credentialId)

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const next: Errors = {}
    if (!label.trim()) next.label = "Label is required."
    if (preset === "custom" && !isCron(cron)) next.cron = "Enter a five-field cron expression, for example 0 */4 * * *."
    let scope: Record<string, unknown> = {}
    const fieldErrs: Record<string, string> = {}
    if (isCollection) {
      const built = scopeFromDraft(
        collectionDraft ?? emptyCollection(),
        importerName === "api-url",
      )
      if (built.error) {
        next.scope = built.error
      } else {
        scope = built.scope as Record<string, unknown>
      }
    } else if (rawMode || !renderable) {
      try {
        const parsed = JSON.parse(rawText || "{}")
        if (!isRecord(parsed)) {
          next.scope = "Scope must be a JSON object."
        } else {
          scope = parsed
        }
      } catch {
        next.scope = "Scope must be valid JSON."
      }
    } else {
      if (hubTargetPicker && !scopeValues[targetRefKey!]) {
        fieldErrs[targetRefKey!] = `${targetLabel} target is required.`
      }
      if (agentTargetInput) {
        const v = scopeValues[targetRefKey!]
        if (typeof v !== "string" || v.trim() === "") {
          fieldErrs[targetRefKey!] = "Agent target ID is required."
        } else if (v.trim().length > 200) {
          fieldErrs[targetRefKey!] = "Agent target ID must be at most 200 characters."
        }
      }
      if (targetOptional && !usesTarget && alternativeKey) {
        const v = scopeValues[alternativeKey]
        if (v === undefined || v === "") {
          fieldErrs[alternativeKey] = `${scopeFields.find((f) => f.key === alternativeKey)?.label ?? alternativeKey} is required.`
        }
      }
      for (const f of scopeFields) {
        if (hubTargetPicker && f.key === targetRefKey) continue
        // Optional-target importers validate the active side above.
        if (targetOptional && (f.key === targetRefKey || f.key === alternativeKey)) continue
        const v = scopeValues[f.key]
        const missing =
          v === undefined ||
          v === "" ||
          (f.kind === "string-list" &&
            (!Array.isArray(v) || v.every((s) => String(s).trim() === "")))
        if (f.required && missing) fieldErrs[f.key] = `${f.label} is required.`
      }
      scope = typedScope()
      // Exactly one connection source is sent (spec 104, FR-007).
      if (targetOptional && targetRefKey && alternativeKey) {
        if (usesTarget) delete scope[alternativeKey]
        else delete scope[targetRefKey]
        if (agentTargetInput && typeof scope[targetRefKey] === "string") scope[targetRefKey] = (scope[targetRefKey] as string).trim()
      }
    }
    // JSON sub-editors / unrecognized-fields parse errors block submit —
    // a live parse error outranks a required-field miss for the same key.
    const blocking = { ...fieldErrs, ...scopeFieldErrors }
    setScopeFieldErrors(blocking)
    setErrors(next)
    if (Object.keys(next).length || Object.keys(blocking).length) return

    const schedule = preset === "manual" ? null : preset === "custom" ? cron : preset
    const input = {
      label: label.trim(),
      scope,
      secretRefs: [] as { key: string; env?: string; file?: string }[],
      credentialIds: credentialId === NONE ? [] : [credentialId],
      agentId: boundToAgent ? agentId : null,
      schedule,
      enabled,
    }
    if (editing) {
      updateConfig.mutate(
        { id: config!.id, ...input },
        {
          onSuccess: () => {
            toast.success(`${label} saved`)
            navigate(ux(`/importers/${config!.id}`))
          },
          onError: (err) => {
            applyServerErrors(err)
            toast.error(err.message)
          },
        },
      )
    } else {
      createConfig.mutate(
        { importerName, ...input },
        {
          onSuccess: (result) => {
            toast.success(`${label} created`)
            navigate(ux(`/importers/${result.config.id}`))
          },
          onError: (err) => {
            applyServerErrors(err)
            toast.error(err.message)
          },
        },
      )
    }
  }

  const pending = createConfig.isPending || updateConfig.isPending

  return (
    <PageContainer width="narrow">
      <PageHeader
        title={editing ? `Edit ${config!.label}` : "New importer"}
        description="An importer discovers components in one provider account on a schedule using a credential."
      />
      {editing && config!.agentIncompatible && (
        <Alert variant="destructive">
          <AlertTriangleIcon />
          <AlertTitle>Bound agent no longer covers this importer</AlertTitle>
          <AlertDescription>
            The agent is revoked or its allowed-importers policy excludes {config!.importerName}. Rebind or adjust the agent policy — the next scheduled run will fail.
          </AlertDescription>
        </Alert>
      )}
      {editing && config!.secretRefsDeprecated && (
        <Alert>
          <AlertTriangleIcon />
          <AlertTitle>Legacy secret references</AlertTitle>
          <AlertDescription>
            This config still uses env/file secret references. Link a stored credential below, or run “convert secrets” from the importer detail page.
          </AlertDescription>
        </Alert>
      )}
      {!editing && importerName === "docker" && (
        <Alert>
          <AlertTriangleIcon />
          <AlertTitle>Setting up Docker?</AlertTitle>
          <AlertDescription>
            The <Link className="underline" to={ux("/importers/new/docker")}>guided Docker setup</Link> walks you through the connection, secrets, and schedule in one flow. This form remains available for manual setup and edits.
          </AlertDescription>
        </Alert>
      )}
      <FormPage
        onSubmit={handleSubmit}
        cancelHref={ux(editing ? `/importers/${config!.id}` : "/importers")}
        submitLabel={editing ? "Save changes" : "Create importer"}
        pending={pending}
      >
        <FormSection title="Source">
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="i-provider">Importer</FieldLabel>
              <Select
                value={importerName}
                disabled={editing}
                onValueChange={(v) => {
                  setImporterName(v)
                  // requiresAgent importers can never run on the hub —
                  // pre-select an agent when the picker had Hub selected.
                  if (
                    manifests.find((m) => m.name === v)?.requiresAgent &&
                    agentId === HUB
                  ) {
                    const first = agents.find((a) => a.status === "CONNECTED") ?? agents[0]
                    if (first) setAgentId(first.id)
                  }
                }}
              >
                <SelectTrigger id="i-provider" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {manifests.map((m) => (
                    <SelectItem key={m.name} value={m.name}>
                      {m.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldDescription>
                {editing
                  ? "The importer cannot change after creation. Create a new config instead."
                  : (manifest?.description ?? "")}
              </FieldDescription>
            </Field>
            <Field data-invalid={errors.label ? true : undefined}>
              <FieldLabel htmlFor="i-label">Label</FieldLabel>
              <Input
                id="i-label"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                aria-invalid={errors.label ? true : undefined}
                placeholder="AWS: production org"
              />
              {errors.label && <FieldError>{errors.label}</FieldError>}
            </Field>
            <Field>
              <FieldLabel htmlFor="i-agent">Execution</FieldLabel>
              <Select
                value={agentId}
                onValueChange={(v) => {
                  setAgentId(v)
                  setCredentialId(NONE)
                  // Executor-local registries: the same targetId text can
                  // mean a different route on the other executor.
                  if (targetRefKey) setScopeValue(targetRefKey, undefined)
                  setConnectionChoice(null)
                }}
              >
                <SelectTrigger id="i-agent" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={HUB} disabled={requiresAgent}>
                    Hub (in-process){requiresAgent ? " — not supported" : ""}
                  </SelectItem>
                  {agents.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.name}
                      {a.status !== "CONNECTED" ? " (offline)" : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldDescription>
                {boundToAgent
                  ? "Runs on the selected agent. Only AGENT_MANAGED credentials can be linked."
                  : "Runs inside the hub process on its schedule."}
              </FieldDescription>
            </Field>
            <Field data-invalid={credentialMissing ? true : undefined}>
              <FieldLabel htmlFor="i-cred">Credential</FieldLabel>
              <Select value={credentialId} onValueChange={setCredentialId}>
                <SelectTrigger id="i-cred" className="w-full" aria-invalid={credentialMissing ? true : undefined}>
                  <SelectValue placeholder={matching.length ? "Select a credential" : "No matching credentials"} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>None</SelectItem>
                  {matching.map((c) => (
                    <SelectItem key={c.id} value={c.id} disabled={c.status === "REVOKED"}>
                      {c.label}
                      {c.status !== "ACTIVE" && ` (${c.status.toLowerCase()})`}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {credentialMissing ? (
                <FieldError>The linked credential is not valid for this executor.</FieldError>
              ) : (
                <FieldDescription>
                  {requiresSecrets
                    ? `${manifest!.label} needs secrets — link a credential.`
                    : "Optional unless this importer needs secrets."}
                </FieldDescription>
              )}
            </Field>
          </FieldGroup>
        </FormSection>

        <FormSection
          title="Scope"
          description={
            isCollection
              ? "Component profiles — each declares instances and one managed URL check per instance."
              : scopeRequired.length
                ? `What the importer reads — orgs, clusters, accounts, URLs. ${manifest?.label} requires: ${scopeRequired.join(", ")}.`
                : "What the importer reads — orgs, clusters, accounts, URLs."
          }
        >
          {isCollection ? (
            <FieldGroup>
              {reattach && (
                <ReattachSourceSelect
                  importerName={importerName}
                  value={reattachSourceId}
                  onChange={(v) => {
                    setReattachSourceId(v)
                    if (v === NONE) {
                      setCollectionDraft((d) =>
                        d
                          ? { ...d, sourceKey: emptyCollection().sourceKey }
                          : d,
                      )
                      return
                    }
                    // Rehydrate the scope from the Source's memberships
                    // (spec 058 US5/FR-018): the fetched draft keeps the
                    // original component/instance/check keys so the next
                    // run reuses memberships instead of retiring the graph.
                    apiFetch(`/api/v1/importer-sources/${v}/collection-scope`)
                      .then((scope) => {
                        const hydrated = draftFromScope(scope)
                        if (hydrated) setCollectionDraft(hydrated)
                      })
                      .catch(() => {
                        // Fallback: keep the current draft — the Source
                        // still binds by identity even without rehydration.
                      })
                  }}
                />
              )}
              {collectionDraft && (
                <CollectionScopeBuilder
                  draft={collectionDraft}
                  onChange={setCollectionDraft}
                  isApi={importerName === "api-url"}
                />
              )}
              {errors.scope && <FieldError>{errors.scope}</FieldError>}
            </FieldGroup>
          ) : (
          <>
          {renderable && (
            <div className="flex justify-end">
              <Button type="button" variant="outline" size="sm" onClick={toggleScopeMode}>
                {rawMode ? "Edit fields" : "Edit as JSON"}
              </Button>
            </div>
          )}
          {rawMode || !renderable ? (
            <FieldGroup>
              <Field data-invalid={errors.scope ? true : undefined}>
                <FieldLabel htmlFor="i-scope-json">Scope JSON</FieldLabel>
                <Textarea
                  id="i-scope-json"
                  value={rawText}
                  onChange={(e) => setRawText(e.target.value)}
                  rows={6}
                  className="font-mono text-xs"
                  aria-invalid={errors.scope ? true : undefined}
                  placeholder="{}"
                />
                {errors.scope ? (
                  <FieldError>{errors.scope}</FieldError>
                ) : (
                  !renderable && (
                    <FieldDescription>
                      This importer's scope can't be rendered as fields — edit the raw JSON.
                    </FieldDescription>
                  )
                )}
              </Field>
            </FieldGroup>
          ) : (
            <>
              {policyActive && (
                <Alert variant={hasTypedAddress ? "destructive" : "default"} data-testid="target-policy-note">
                  <AlertDescription>
                    {hasTypedAddress
                      ? boundToAgent
                        ? "This configuration still uses a typed address, which workspace policy no longer allows for new or changed addresses. Enter an Agent registry target ID to convert it; leaving the address unchanged is still allowed."
                        : "This configuration still uses a typed address, which workspace policy no longer allows for new or changed addresses. Select a Hub-managed target to convert it; leaving the address unchanged is still allowed."
                      : boundToAgent
                        ? "Workspace policy requires a registered target for OpenShift. Enter the ID of a target in the selected Agent's OpenShift registry; ask the Agent's operator if you do not know it."
                        : kindTargets.some((t) => t.enabled)
                          ? "Workspace policy requires a registered Hub-managed target for OpenShift. Select one below."
                          : "Workspace policy requires a registered Hub-managed target for OpenShift, and none is available yet. Ask an administrator to register one under Administration → Targets."}
                  </AlertDescription>
                </Alert>
              )}
              {targetOptional && !targetOnly && (
                <Field>
                  <FieldLabel htmlFor="i-connection">Connection</FieldLabel>
                  <Select
                    value={connectionMode}
                    onValueChange={(v) => {
                      const mode = v as ConnectionMode
                      setConnectionChoice(mode)
                      // One connection source per config: drop the other side.
                      if (mode === "target" && alternativeKey) setScopeValue(alternativeKey, undefined)
                      if (mode === "address" && targetRefKey) setScopeValue(targetRefKey, undefined)
                    }}
                  >
                    <SelectTrigger id="i-connection" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="target">{boundToAgent ? "Agent registry target" : "Hub-managed target"}</SelectItem>
                      <SelectItem value="address">Type the API address</SelectItem>
                    </SelectContent>
                  </Select>
                  <FieldDescription>
                    {connectionMode === "target"
                      ? boundToAgent
                        ? "The Agent connects only to the address in its own OpenShift target registry; the Hub never sees it."
                        : kindTargets.length === 0
                        ? "No targets are available to you. Ask an administrator to register one under Administration → OpenShift targets, or type the API address instead."
                        : "The Hub connects only to the address an administrator registered for the selected target."
                      : "The address is stored in this configuration. Prefer a Hub-managed target when one exists."}
                  </FieldDescription>
                </Field>
              )}
              {hubTargetPicker && (
                <Field data-invalid={scopeFieldErrors[targetRefKey!] ? true : undefined}>
                  <FieldLabel htmlFor="i-target">{targetLabel} target <span className="text-destructive"> *</span></FieldLabel>
                  <Select
                    value={typeof scopeValues[targetRefKey!] === "string" ? String(scopeValues[targetRefKey!]) : ""}
                    onValueChange={(v) => setScopeValue(targetRefKey!, v)}
                  >
                    <SelectTrigger id="i-target" className="w-full" aria-invalid={scopeFieldErrors[targetRefKey!] ? true : undefined}>
                      <SelectValue placeholder={`Select ${targetKind === "OPENSHIFT" ? "an" : "a"} ${targetLabel} target`} />
                    </SelectTrigger>
                    <SelectContent>
                      {kindTargets
                        .filter((t) => t.enabled || t.targetId === scopeValues[targetRefKey!])
                        .map((t) => (
                          <SelectItem key={t.id} value={t.targetId} disabled={!t.enabled}>
                            {t.label} — {String((t.profile as Record<string, unknown>).transport ?? (t.profile as Record<string, unknown>).endpoint)}{t.enabled ? "" : " (disabled)"}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                  <FieldDescription>
                    Hub-managed access route. Manage targets under Administration → {targetLabel} targets.
                  </FieldDescription>
                  {scopeFieldErrors[targetRefKey!] && <FieldError>{scopeFieldErrors[targetRefKey!]}</FieldError>}
                </Field>
              )}
              {agentTargetInput && (
                <Field data-invalid={scopeFieldErrors[targetRefKey!] ? true : undefined}>
                  <FieldLabel htmlFor="i-agent-target">Agent target ID <span className="text-destructive"> *</span></FieldLabel>
                  <Input
                    id="i-agent-target"
                    value={typeof scopeValues[targetRefKey!] === "string" ? String(scopeValues[targetRefKey!]) : ""}
                    onChange={(e) => setScopeValue(targetRefKey!, e.target.value)}
                    aria-invalid={scopeFieldErrors[targetRefKey!] ? true : undefined}
                    placeholder="prod-ocp"
                    maxLength={200}
                    autoComplete="off"
                  />
                  <FieldDescription>
                    The ID of an entry in the selected Agent&apos;s openshift-targets.json. The Hub cannot check it: an unknown ID fails the credential test and the run.
                  </FieldDescription>
                  {scopeFieldErrors[targetRefKey!] && <FieldError>{scopeFieldErrors[targetRefKey!]}</FieldError>}
                </Field>
              )}
              {renderedScopeFields.length === 0 && !hubTargetPicker && !agentTargetInput && (
                <p className="text-sm text-muted-foreground">
                  This importer has no configurable scope options.
                </p>
              )}
              <ScopeFields
                fields={primaryScopeFields}
                values={scopeValues}
                jsonTexts={jsonTexts}
                fieldErrors={scopeFieldErrors}
                onValue={setScopeValue}
                onJsonText={setJsonFieldText}
                unknownText={unknownText}
                unknownError={scopeFieldErrors[UNKNOWN_FIELD]}
                onUnknownText={setUnknownJson}
              />
              {advancedScopeFields.length > 0 && (
                <Collapsible>
                  <CollapsibleTrigger asChild>
                    <Button type="button" variant="ghost" size="sm">
                      <ChevronDownIcon data-icon="inline-start" className="group-data-[state=open]/collapsible:rotate-180" />
                      Advanced options ({advancedScopeFields.length})
                      {advancedScopeFields.some((f) => scopeFieldErrors[f.key]) && (
                        <span className="text-destructive"> — fix required</span>
                      )}
                    </Button>
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <ScopeFields
                      fields={advancedScopeFields}
                      values={scopeValues}
                      jsonTexts={jsonTexts}
                      fieldErrors={scopeFieldErrors}
                      onValue={setScopeValue}
                      onJsonText={setJsonFieldText}
                      unknownText=""
                      onUnknownText={() => undefined}
                    />
                  </CollapsibleContent>
                </Collapsible>
              )}
              {errors.scope && <FieldError>{errors.scope}</FieldError>}
            </>
          )}
          </>
          )}
        </FormSection>

        <FormSection title="Schedule">
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="i-schedule">Run</FieldLabel>
              <Select
                value={preset}
                onValueChange={(v) => {
                  setPreset(v)
                  if (v !== "custom" && v !== "manual") setCron(v)
                  if (v === "manual") setCron("")
                }}
              >
                <SelectTrigger id="i-schedule" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SCHEDULES.map((s) => (
                    <SelectItem key={s.value} value={s.value}>
                      {s.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            {preset === "custom" && (
              <Field data-invalid={errors.cron ? true : undefined}>
                <FieldLabel htmlFor="i-cron">Cron expression</FieldLabel>
                <Input
                  id="i-cron"
                  value={cron}
                  className="font-mono"
                  onChange={(e) => setCron(e.target.value)}
                  aria-invalid={errors.cron ? true : undefined}
                  placeholder="0 */4 * * *"
                />
                {errors.cron ? <FieldError>{errors.cron}</FieldError> : <FieldDescription>Minute, hour, day of month, month, day of week. Times are UTC.</FieldDescription>}
              </Field>
            )}
            <Field orientation="horizontal">
              <Switch id="i-enabled" checked={enabled} onCheckedChange={setEnabled} />
              <div className="flex flex-col gap-0.5">
                <FieldLabel htmlFor="i-enabled">Enabled</FieldLabel>
                <FieldDescription>Disabled importers keep their history but never run, including manual runs.</FieldDescription>
              </div>
            </Field>
          </FieldGroup>
        </FormSection>
      </FormPage>
    </PageContainer>
  )
}

/** Renders the unmonitored-source reattach picker; null when none exist. */
function ReattachSourceSelect({
  importerName,
  value,
  onChange,
}: {
  importerName: string
  value: string
  onChange: (v: string) => void
}) {
  // The reattach picker needs every UNMONITORED Source — fetch-all sweep
  // (spec 068 exempt surface).
  const sources = useAllImporterSources()
  const orphaned = (sources.data ?? []).filter(
    (s) =>
      s.importerName === importerName &&
      s.status === "UNMONITORED" &&
      // Only collection-era Sources are reattachable — pre-v2 Sources have
      // no `collection:` identity to bind and no memberships to reuse.
      s.externalIdentity.startsWith("collection:"),
  )
  if (orphaned.length === 0) return null
  return (
    <Field>
      <FieldLabel htmlFor="i-reattach">Collection identity</FieldLabel>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id="i-reattach" className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE}>New collection</SelectItem>
          {orphaned.map((s) => (
            // The option value is the Source row id — the onChange handler
            // fetches the collection-scope endpoint to rehydrate the draft
            // with the Source's real stable keys (spec 058 US5/FR-018).
            <SelectItem key={s.id} value={s.id}>
              Reattach — {s.label ?? s.externalIdentity}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <FieldDescription>
        Reattach an unmonitored collection Source to keep its Components,
        checks, and observation history.
      </FieldDescription>
    </Field>
  )
}
