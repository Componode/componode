import { toast } from "sonner"
import {
  CERTIFICATE_CHANGE_LABELS,
  isCertificateChangePending,
  type CertificateChangeClassification,
} from "@componode/core"
import { useSession } from "@/api/hooks/auth"
import { useAcknowledgeCertificate } from "@/api/hooks/certificates"
import { DescriptionList, DetailSection, RelativeTime } from "@/ux/components/patterns/primitives"
import { Alert, AlertDescription, AlertTitle } from "@/ux/components/ui/alert"
import { Badge } from "@/ux/components/ui/badge"
import { Button } from "@/ux/components/ui/button"
import { formatDate } from "@/ux/lib/format"
import { asObj, bool, num, str, strArr } from "@/ux/lib/guards"
import { canAccess } from "@/ux/lib/nav"
import type { Component } from "@/ux/lib/view-types"

// Bounded certificate rendering (spec 096, ADR-137): extracts ONLY the
// allowlisted keys of a Certificate Component's `details` — unknown keys
// never render and there is no generic dump (ADR-121 pattern).

interface CertificateFacts {
  subject?: string
  issuer?: string
  sans?: string[]
  serialNumber?: string
  fingerprintSha256?: string
  notBefore?: string
  notAfter?: string
  keyType?: string
  keyBits?: number
  signatureAlgorithm?: string
  /** `null` = trust was not assessed (a provider-declared certificate). */
  trusted?: boolean | null
  authorizationError?: string
}

interface PreviousFacts {
  issuer?: string
  notAfter?: string
  classification?: string
}

export interface CertificateDetailFacts {
  certificate: CertificateFacts | null
  tlsAbsent: boolean
  changedAt?: string
  acknowledgedAt?: string
  previous?: PreviousFacts
}

export function certificateFactsOf(details: unknown): CertificateDetailFacts | null {
  const d = asObj<Record<string, unknown>>(details)
  if (!d) return null
  const c = asObj<Record<string, unknown>>(d.certificate)
  const previous = asObj<Record<string, unknown>>(d.previous)
  const certificate: CertificateFacts | null = c
    ? {
        subject: str(c.subject),
        issuer: str(c.issuer),
        sans: strArr(c.sans),
        serialNumber: str(c.serialNumber),
        fingerprintSha256: str(c.fingerprintSha256),
        notBefore: str(c.notBefore),
        notAfter: str(c.notAfter),
        keyType: str(c.keyType),
        keyBits: num(c.keyBits),
        signatureAlgorithm: str(c.signatureAlgorithm),
        trusted: c.trusted === null ? null : bool(c.trusted),
        authorizationError: str(c.authorizationError),
      }
    : null
  if (!certificate && !bool(d.tlsAbsent)) return null
  return {
    certificate,
    tlsAbsent: bool(d.tlsAbsent) ?? false,
    changedAt: str(d.changedAt),
    acknowledgedAt: str(d.acknowledgedAt),
    previous: previous
      ? {
          issuer: str(previous.issuer),
          notAfter: str(previous.notAfter),
          classification: str(previous.classification),
        }
      : undefined,
  }
}

export { isCertificateChangePending }

export function CertificateDetailsSection({ component }: { component: Component }) {
  const facts = certificateFactsOf(component.details)
  const { data: user } = useSession()
  const acknowledge = useAcknowledgeCertificate()
  if (!facts) return null

  const cert = facts.certificate
  const pending = isCertificateChangePending(facts)
  const canAck = canAccess(user?.role ?? "VIEWER", "EDITOR")
  const classification = facts.previous?.classification
  const label = classification ? (CERTIFICATE_CHANGE_LABELS[classification as CertificateChangeClassification] ?? classification) : "Changed"

  return (
    <DetailSection title="TLS certificate">
      <div className="flex flex-col gap-4">
        {pending && facts.changedAt ? (
          <Alert>
            <AlertTitle>
              {label} · <RelativeTime iso={facts.changedAt} />
            </AlertTitle>
            <AlertDescription className="flex flex-col gap-3">
              <span>
                {facts.tlsAbsent
                  ? classification === "CERTIFICATE_NOT_DECLARED"
                    ? "This Route no longer declares its own certificate."
                    : "This endpoint no longer serves TLS."
                  : "The endpoint is serving a different certificate than before."}
                {facts.previous?.issuer ? (
                  <>
                    {" "}Previous issuer: <span className="font-mono">{facts.previous.issuer}</span>
                    {facts.previous.notAfter ? ` (expired ${formatDate(facts.previous.notAfter)})` : null}.
                  </>
                ) : null}
              </span>
              {canAck ? (
                <div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={acknowledge.isPending}
                    onClick={() =>
                      acknowledge.mutate(component.id, {
                        onSuccess: () => toast.success("Certificate change acknowledged"),
                        onError: () => toast.error("Could not acknowledge the change"),
                      })
                    }
                  >
                    Acknowledge
                  </Button>
                </div>
              ) : null}
            </AlertDescription>
          </Alert>
        ) : null}
        {cert ? (
          <DescriptionList
            items={[
              { label: "Subject", value: <span className="font-mono break-all">{cert.subject ?? "—"}</span> },
              { label: "Issuer", value: <span className="font-mono break-all">{cert.issuer ?? "—"}</span> },
              {
                label: "Names (SANs)",
                value: cert.sans ? (
                  <span className="font-mono break-all">{cert.sans.join(", ")}</span>
                ) : (
                  "—"
                ),
              },
              {
                label: "Valid",
                value:
                  cert.notBefore && cert.notAfter
                    ? `${formatDate(cert.notBefore)} → ${formatDate(cert.notAfter)}`
                    : "—",
              },
              {
                label: "Trust",
                value: (
                  <span className="flex flex-wrap items-center gap-2">
                    <Badge variant={cert.trusted ? "secondary" : "outline"}>
                      {cert.trusted === null ? "Trust not assessed" : cert.trusted ? "Trusted" : "Untrusted"}
                    </Badge>
                    {cert.trusted !== null && !cert.trusted && cert.authorizationError ? (
                      <span className="font-mono text-xs text-muted-foreground">
                        {cert.authorizationError}
                      </span>
                    ) : null}
                  </span>
                ),
              },
              {
                label: "Key",
                value:
                  [cert.keyType?.toUpperCase(), cert.keyBits ? `${cert.keyBits}-bit` : undefined, cert.signatureAlgorithm]
                    .filter(Boolean)
                    .join(" · ") || "—",
              },
              { label: "Serial", value: <span className="font-mono break-all">{cert.serialNumber ?? "—"}</span> },
              {
                label: "SHA-256",
                value: <span className="font-mono text-xs break-all">{cert.fingerprintSha256 ?? "—"}</span>,
              },
            ]}
          />
        ) : null}
      </div>
    </DetailSection>
  )
}
