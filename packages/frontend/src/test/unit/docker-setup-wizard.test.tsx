import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, cleanup, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { DockerSetupWizard } from "@/ux/components/importers/docker-setup-wizard";

const probeMutate = vi.fn();
const createTargetMutate = vi.fn();
const createCredMutate = vi.fn();
const createConfigMutate = vi.fn();
const navigateMock = vi.fn();
let credentialsList: unknown[] = [];

vi.mock("@/api/hooks/hub-targets", () => ({
  useProbeHubTarget: () => ({ mutateAsync: probeMutate, isPending: false }),
  useCreateHubTarget: () => ({ mutateAsync: createTargetMutate, isPending: false }),
}));
vi.mock("@/api/hooks/credentials", () => ({
  useCredentials: () => ({ data: { credentials: credentialsList }, isPending: false }),
  useCreateCredential: () => ({ mutateAsync: createCredMutate, isPending: false }),
}));
vi.mock("@/api/hooks/importers", () => ({
  useCreateImporterConfig: () => ({ mutateAsync: createConfigMutate, isPending: false }),
}));
vi.mock("react-router-dom", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, useNavigate: () => navigateMock };
});

const renderWizard = () =>
  render(
    <MemoryRouter>
      <DockerSetupWizard />
    </MemoryRouter>,
  );

const pick = (triggerId: string, label: string) => {
  const trigger = document.getElementById(triggerId)!;
  fireEvent.keyDown(trigger, { key: "ArrowDown" });
  const item = Array.from(document.querySelectorAll('[data-slot="select-item"]')).find(
    (el) => el.textContent === label,
  )!;
  fireEvent.click(item);
};

const fill = (id: string, value: string) =>
  fireEvent.change(document.getElementById(id)!, { target: { value } });

const next = () => fireEvent.click(screen.getByRole("button", { name: "Next" }));

describe("DockerSetupWizard (spec 063)", () => {
  beforeEach(() => {
    credentialsList = [];
    probeMutate.mockResolvedValue({ ok: true });
    createTargetMutate.mockResolvedValue({ target: { id: "row-1", targetId: "prod-docker", label: "Prod" } });
    createCredMutate.mockResolvedValue({ credential: { id: "cred-1" } });
    createConfigMutate.mockResolvedValue({ config: { id: "cfg-1" } });
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("socket path skips the secrets step and creates target+config without a credential", async () => {
    renderWizard();
    // Route step — socket is the default transport.
    expect(screen.getByText(/mount the Docker socket/i)).toBeTruthy();
    fill("ds-path", "/var/run/docker.sock");
    next();
    // Secrets step is skipped for socket — we land on identity.
    expect(document.getElementById("ds-label")).toBeTruthy();
    expect(document.getElementById("ds-sec-clientCert")).toBeNull();
    fill("ds-label", "Prod Docker");
    // Suggested targetId tracks the label.
    await waitFor(() => expect((document.getElementById("ds-targetid") as HTMLInputElement).value).toBe("prod-docker"));
    next();
    // Verify & create step.
    fireEvent.click(screen.getByRole("button", { name: /verify & create/i }));
    await waitFor(() => expect(probeMutate).toHaveBeenCalled());
    expect(probeMutate).toHaveBeenCalledWith({ kind: "DOCKER", profile: { transport: "socket", path: "/var/run/docker.sock" } });
    await waitFor(() => expect(createConfigMutate).toHaveBeenCalled());
    expect(createTargetMutate).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "DOCKER", targetId: "prod-docker", profile: { transport: "socket", path: "/var/run/docker.sock" } }),
    );
    expect(createCredMutate).not.toHaveBeenCalled();
    expect(createConfigMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        importerName: "docker",
        label: "Prod Docker",
        scope: { targetId: "prod-docker" },
        credentialIds: [],
        agentId: null,
      }),
    );
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith("/importers/cfg-1"));
    // Probe ran before any create.
    const probeOrder = probeMutate.mock.invocationCallOrder[0]!;
    expect(probeOrder).toBeLessThan(createTargetMutate.mock.invocationCallOrder[0]!);
    expect(createTargetMutate.mock.invocationCallOrder[0]!).toBeLessThan(createConfigMutate.mock.invocationCallOrder[0]!);
  });

  const CERT_PEM = "-----BEGIN CERTIFICATE-----\nMIIB-client\n-----END CERTIFICATE-----\n";
  const KEY_PEM = "-----BEGIN EC PRIVATE KEY-----\nMHc-client\n-----END EC PRIVATE KEY-----\n";

  it("tcp shows secret textareas and preserves pasted PEM newlines end-to-end", async () => {
    renderWizard();
    pick("ds-transport", "TCP (mutual TLS)");
    fill("ds-host", "engine.example.com");
    fill("ds-port", "2376");
    next();
    // Secrets step — multi-line textareas for canonical keys (single-line
    // inputs strip PEM newlines — spec 063 bugfix).
    const cert = document.getElementById("ds-sec-clientCert") as HTMLTextAreaElement;
    const key = document.getElementById("ds-sec-clientKey") as HTMLTextAreaElement;
    const ca = document.getElementById("ds-sec-caCert") as HTMLTextAreaElement;
    expect(cert.tagName).toBe("TEXTAREA");
    expect(key.tagName).toBe("TEXTAREA");
    expect(ca.tagName).toBe("TEXTAREA");
    // Each file-shaped secret offers an upload picker.
    expect(document.getElementById("ds-sec-clientCert-file")).toBeTruthy();
    expect(document.getElementById("ds-sec-clientKey-file")).toBeTruthy();
    expect(document.getElementById("ds-sec-caCert-file")).toBeTruthy();
    // Required validation blocks advancing without values.
    next();
    expect(screen.getByText(/Client certificate \(PEM\) is required/i)).toBeTruthy();
    fireEvent.change(cert, { target: { value: CERT_PEM } });
    fireEvent.change(key, { target: { value: KEY_PEM } });
    // caCert left empty — optional.
    next();
    fill("ds-label", "MTLS engine");
    next();
    fireEvent.click(screen.getByRole("button", { name: /verify & create/i }));
    await waitFor(() => expect(probeMutate).toHaveBeenCalled());
    expect(probeMutate).toHaveBeenCalledWith({
      kind: "DOCKER",
      profile: {
        transport: "tcp",
        host: "engine.example.com",
        port: 2376,
        clientCertKey: "clientCert",
        clientKeyKey: "clientKey",
      },
      // Trailing newline trimmed at submit; interior newlines preserved.
      secrets: { clientCert: CERT_PEM.trimEnd(), clientKey: KEY_PEM.trimEnd() },
    });
    await waitFor(() => expect(createCredMutate).toHaveBeenCalled());
    expect(createCredMutate).toHaveBeenCalledWith({
      kind: "STORED",
      label: "Docker — MTLS engine",
      secrets: { clientCert: CERT_PEM.trimEnd(), clientKey: KEY_PEM.trimEnd() },
    });
    expect(createTargetMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        profile: expect.objectContaining({ clientCertKey: "clientCert", clientKeyKey: "clientKey" }),
      }),
    );
    expect((createTargetMutate.mock.calls[0]![0].profile as Record<string, unknown>).caCertKey).toBeUndefined();
    await waitFor(() => expect(createConfigMutate).toHaveBeenCalledWith(
      expect.objectContaining({ credentialIds: ["cred-1"] }),
    ));
  });

  it("loads PEM secrets from uploaded files and sends their contents", async () => {
    renderWizard();
    pick("ds-transport", "TCP (mutual TLS)");
    fill("ds-host", "engine.example.com");
    fill("ds-port", "2376");
    next();
    // Upload clientCert + caCert; paste clientKey.
    const certFile = new File([CERT_PEM], "cert.pem", { type: "application/x-pem-file" });
    const caFile = new File(["-----BEGIN CERTIFICATE-----\nMIIB-ca\n-----END CERTIFICATE-----\n"], "ca.pem");
    fireEvent.change(document.getElementById("ds-sec-clientCert-file")!, { target: { files: [certFile] } });
    fireEvent.change(document.getElementById("ds-sec-caCert-file")!, { target: { files: [caFile] } });
    await waitFor(() => expect((document.getElementById("ds-sec-clientCert") as HTMLTextAreaElement).value).toBe(CERT_PEM));
    await waitFor(() => expect((document.getElementById("ds-sec-caCert") as HTMLTextAreaElement).value).toContain("MIIB-ca"));
    // File names surface next to the picker.
    expect(screen.getByText("cert.pem")).toBeTruthy();
    expect(screen.getByText("ca.pem")).toBeTruthy();
    fireEvent.change(document.getElementById("ds-sec-clientKey")!, { target: { value: KEY_PEM } });
    next();
    fill("ds-label", "MTLS upload");
    next();
    fireEvent.click(screen.getByRole("button", { name: /verify & create/i }));
    await waitFor(() => expect(probeMutate).toHaveBeenCalled());
    expect(probeMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        secrets: {
          clientCert: CERT_PEM.trimEnd(),
          clientKey: KEY_PEM.trimEnd(),
          caCert: "-----BEGIN CERTIFICATE-----\nMIIB-ca\n-----END CERTIFICATE-----",
        },
      }),
    );
    expect(probeMutate.mock.calls[0]![0].profile).toMatchObject({ caCertKey: "caCert" });
  });

  it("blocks non-PEM values on file-shaped secrets before probing", async () => {
    renderWizard();
    pick("ds-transport", "TCP (mutual TLS)");
    fill("ds-host", "engine.example.com");
    fill("ds-port", "2376");
    next();
    // Mangeled paste — BEGIN marker present but armor not on its own line.
    fireEvent.change(document.getElementById("ds-sec-clientCert")!, {
      target: { value: "-----BEGIN CERTIFICATE----- MIIB -----END CERTIFICATE-----" },
    });
    fireEvent.change(document.getElementById("ds-sec-clientKey")!, { target: { value: KEY_PEM } });
    next();
    expect(screen.getByText(/not PEM|PEM-formatted/i)).toBeTruthy();
    // Still on the secrets step — no probe, no identity fields.
    expect(document.getElementById("ds-label")).toBeNull();
    expect(probeMutate).not.toHaveBeenCalled();
  });

  it("keeps ssh passphrase a single-line masked input (not file-shaped)", async () => {
    renderWizard();
    pick("ds-transport", "SSH (pinned host key)");
    fill("ds-host", "engine.example.com");
    fill("ds-user", "docker");
    fill("ds-hostKeySha256", "SHA256:abc");
    next();
    const priv = document.getElementById("ds-sec-sshPrivateKey") as HTMLTextAreaElement;
    const pass = document.getElementById("ds-sec-sshPassphrase") as HTMLInputElement;
    expect(priv.tagName).toBe("TEXTAREA");
    expect(pass.tagName).toBe("INPUT");
    expect(pass.type).toBe("password");
    // Passphrase is exempt from PEM validation — a plain string advances.
    fireEvent.change(priv, { target: { value: "-----BEGIN OPENSSH PRIVATE KEY-----\nb3Bl\n-----END OPENSSH PRIVATE KEY-----" } });
    fireEvent.change(pass, { target: { value: "correct horse" } });
    next();
    expect(document.getElementById("ds-label")).toBeTruthy();
  });

  it("offers covering STORED credentials for reuse and probes with credentialId", async () => {
    credentialsList = [
      { id: "cred-cover", label: "MTLS bundle", kind: "STORED", status: "ACTIVE", keyHints: { clientCert: "c", clientKey: "k" } },
      { id: "cred-partial", label: "Partial", kind: "STORED", status: "ACTIVE", keyHints: { clientCert: "c" } },
      { id: "cred-agent", label: "Agent managed", kind: "AGENT_MANAGED", status: "ACTIVE", keyHints: { clientCert: "c", clientKey: "k" } },
    ];
    renderWizard();
    pick("ds-transport", "TCP (mutual TLS)");
    fill("ds-host", "engine.example.com");
    fill("ds-port", "2376");
    next();
    // Switch to reuse mode — only the covering STORED credential is listed.
    pick("ds-secretmode", "Reuse an existing credential");
    fireEvent.keyDown(document.getElementById("ds-reusecred")!, { key: "ArrowDown" });
    const items = Array.from(document.querySelectorAll('[data-slot="select-item"]')).map((el) => el.textContent);
    expect(items).toContain("MTLS bundle");
    expect(items).not.toContain("Partial");
    expect(items).not.toContain("Agent managed");
    const item = Array.from(document.querySelectorAll('[data-slot="select-item"]')).find((el) => el.textContent === "MTLS bundle")!;
    fireEvent.click(item);
    next();
    fill("ds-label", "Reused cred");
    next();
    fireEvent.click(screen.getByRole("button", { name: /verify & create/i }));
    await waitFor(() => expect(probeMutate).toHaveBeenCalled());
    // Reuse mode must still emit *Key refs for the keys the credential covers.
    expect(probeMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        credentialId: "cred-cover",
        profile: expect.objectContaining({
          clientCertKey: "clientCert",
          clientKeyKey: "clientKey",
        }),
      }),
    );
    expect(probeMutate.mock.calls[0]![0]).not.toHaveProperty("secrets");
    // No new credential created; config links the reused one.
    expect(createCredMutate).not.toHaveBeenCalled();
    await waitFor(() => expect(createConfigMutate).toHaveBeenCalledWith(
      expect.objectContaining({ credentialIds: ["cred-cover"] }),
    ));
  });

  it("surfaces probe failure without creating anything", async () => {
    probeMutate.mockResolvedValue({ ok: false, error: "Docker probe failed: connect ECONNREFUSED" });
    renderWizard();
    fill("ds-path", "/var/run/docker.sock");
    next();
    fill("ds-label", "Prod Docker");
    next();
    fireEvent.click(screen.getByRole("button", { name: /verify & create/i }));
    await waitFor(() => expect(screen.getByText(/Verify connection failed/i)).toBeTruthy());
    expect(screen.getByText(/ECONNREFUSED/)).toBeTruthy();
    expect(createTargetMutate).not.toHaveBeenCalled();
    expect(createConfigMutate).not.toHaveBeenCalled();
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it("reports which step failed on partial creation and keeps artifacts for retry", async () => {
    createConfigMutate.mockRejectedValue(Object.assign(new Error("boom"), { code: "VALIDATION_FAILED" }));
    renderWizard();
    fill("ds-path", "/var/run/docker.sock");
    next();
    fill("ds-label", "Prod Docker");
    next();
    fireEvent.click(screen.getByRole("button", { name: /verify & create/i }));
    await waitFor(() => expect(screen.getByText(/Create importer failed/i)).toBeTruthy());
    // Target was created; the failure panel links to it.
    expect(createTargetMutate).toHaveBeenCalled();
    expect(screen.getByRole("link", { name: "target" })).toBeTruthy();
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it("keeps the persisted target selector on retry even if the label changes", async () => {
    createConfigMutate.mockRejectedValueOnce(Object.assign(new Error("boom"), { code: "VALIDATION_FAILED" }));
    renderWizard();
    fill("ds-path", "/var/run/docker.sock");
    next();
    fill("ds-label", "Prod Docker");
    next();
    fireEvent.click(screen.getByRole("button", { name: /verify & create/i }));
    await waitFor(() => expect(screen.getByText(/Create importer failed/i)).toBeTruthy());
    // Go Back to identity and rename — the auto-suggestion must not rewrite
    // the selector the already-created target persisted with.
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    fill("ds-label", "Renamed Docker");
    const targetInput = document.getElementById("ds-targetid") as HTMLInputElement;
    expect(targetInput.value).toBe("prod-docker");
    expect(targetInput.disabled).toBe(true);
    next();
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    await waitFor(() => expect(createConfigMutate).toHaveBeenCalledTimes(2));
    expect(createConfigMutate).toHaveBeenLastCalledWith(
      expect.objectContaining({ scope: { targetId: "prod-docker" } }),
    );
    // Target creation was skipped on retry.
    expect(createTargetMutate).toHaveBeenCalledTimes(1);
  });

  it("targetId suggestion is editable and validates length", async () => {
    renderWizard();
    fill("ds-path", "/var/run/docker.sock");
    next();
    fill("ds-label", "Prod Docker");
    const targetInput = document.getElementById("ds-targetid") as HTMLInputElement;
    await waitFor(() => expect(targetInput.value).toBe("prod-docker"));
    fireEvent.change(targetInput, { target: { value: "custom-id" } });
    expect(targetInput.value).toBe("custom-id");
    fireEvent.change(targetInput, { target: { value: "x".repeat(201) } });
    next();
    expect(screen.getByText(/200 characters or fewer/i)).toBeTruthy();
  });
});
