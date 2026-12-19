import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup, screen, fireEvent } from "@testing-library/react";
import {
  ProfileFields,
  commonTargetErrors,
  initialProfileState,
  profileFieldErrors,
  profileFieldsFromSchema,
  profileFromFields,
  profileFromState,
  profileStateErrors,
  type ProfileState,
} from "@/ux/components/admin/hub-target-form";
import type { HubTargetKindInfo } from "@/api/types";

// Spec 107 / ADR-139 — the target form is generated from the kind's profile
// JSON Schema; Docker uses the transport override; unrenderable schemas fall
// back to a JSON editor.

const OPENSHIFT: HubTargetKindInfo = {
  kind: "OPENSHIFT", label: "OpenShift", importerName: "openshift", testRequiresConfig: true, capabilities: { probe: false },
  profileSchema: {
    type: "object",
    properties: { endpoint: { type: "string", maxLength: 2048, format: "uri", title: "Cluster API address", description: "https only" } },
    required: ["endpoint"],
  },
};
// A kind that exists only in this test: proves a new kind needs no frontend code (SC-003).
const FIXTURE: HubTargetKindInfo = {
  kind: "TEST_FIXTURE", label: "Fixture hypervisor", importerName: "fixture-hypervisor", testRequiresConfig: false, capabilities: { probe: false },
  profileSchema: {
    type: "object",
    required: ["host", "port"],
    properties: {
      host: { type: "string", maxLength: 10 },
      port: { type: "integer" },
      tokenKey: { type: "string" },
      mode: { type: "string", enum: ["ro", "rw"] },
      verify: { type: "boolean" },
    },
  },
};
const DOCKER: HubTargetKindInfo = { kind: "DOCKER", label: "Docker", importerName: "docker", testRequiresConfig: false, capabilities: { probe: true }, profileSchema: { anyOf: [{ type: "object" }] } };
const UNION: HubTargetKindInfo = { kind: "ODD", label: "Odd", importerName: "odd", testRequiresConfig: false, capabilities: { probe: false }, profileSchema: { anyOf: [{ type: "object" }] } };

afterEach(cleanup);

describe("schema → fields", () => {
  it("derives fields, titles, required flags and types", () => {
    const defs = profileFieldsFromSchema(FIXTURE.profileSchema)!;
    expect(defs.map((d) => [d.key, d.type, d.required])).toEqual([
      ["host", "string", true], ["port", "number", true], ["tokenKey", "string", false], ["mode", "enum", false], ["verify", "boolean", false],
    ]);
    expect(defs[2]!.label).toBe("Token Key");
    expect(profileFieldsFromSchema(OPENSHIFT.profileSchema)![0]).toMatchObject({ label: "Cluster API address", description: "https only", format: "uri" });
  });
  it("returns null for unions / no properties so the caller falls back", () => {
    expect(profileFieldsFromSchema(UNION.profileSchema)).toBeNull();
    expect(profileFieldsFromSchema(null)).toBeNull();
    expect(profileFieldsFromSchema({ type: "object", properties: { x: { type: "array" } } })).toBeNull();
  });
  it("builds profiles (numbers, omitted blanks) and validates required/type/length/uri", () => {
    const defs = profileFieldsFromSchema(FIXTURE.profileSchema)!;
    expect(profileFromFields(defs, { host: " h ", port: "22", tokenKey: "", verify: "true" })).toEqual({ host: "h", port: 22, verify: true });
    expect(Object.keys(profileFieldErrors(defs, {})).sort()).toEqual(["profile.host", "profile.port"]);
    expect(profileFieldErrors(defs, { host: "x".repeat(11), port: "1.5" })).toMatchObject({ "profile.host": expect.any(String), "profile.port": expect.any(String) });
    const os = profileFieldsFromSchema(OPENSHIFT.profileSchema)!;
    expect(profileFieldErrors(os, { endpoint: "nope" })["profile.endpoint"]).toBeTruthy();
    expect(profileFieldErrors(os, { endpoint: "https://api.c.example:6443" })).toEqual({});
  });
  it("validates the common fields", () => {
    expect(Object.keys(commonTargetErrors({ targetId: " ", label: "", description: "" })).sort()).toEqual(["label", "targetId"]);
    expect(commonTargetErrors({ targetId: "a", label: "A", description: "" })).toEqual({});
  });
});

describe("profile state per kind", () => {
  it("uses the Docker override, generated fields for others, JSON for unions", () => {
    expect(initialProfileState(DOCKER).mode).toBe("override");
    expect(initialProfileState(OPENSHIFT).mode).toBe("fields");
    expect(initialProfileState(UNION).mode).toBe("json");
  });
  it("Docker override validates transport fields and builds the profile", () => {
    const s = initialProfileState(DOCKER) as Extract<ProfileState, { mode: "override" }>;
    expect(profileStateErrors(DOCKER, s)["profile.path"]).toBeTruthy();
    const filled = { mode: "override" as const, value: { ...(s.value as object), fields: { path: "/var/run/docker.sock" } } };
    expect(profileStateErrors(DOCKER, filled)).toEqual({});
    expect(profileFromState(DOCKER, filled)).toEqual({ transport: "socket", path: "/var/run/docker.sock" });
  });
  it("JSON fallback requires a JSON object", () => {
    expect(profileStateErrors(UNION, { mode: "json", text: "[1]" }).profile).toBeTruthy();
    expect(profileStateErrors(UNION, { mode: "json", text: "{nope" }).profile).toBeTruthy();
    expect(profileStateErrors(UNION, { mode: "json", text: '{"a":1}' })).toEqual({});
    expect(profileFromState(UNION, { mode: "json", text: '{"a":1}' })).toEqual({ a: 1 });
  });
});

describe("<ProfileFields>", () => {
  it("renders generated inputs for a kind added with no frontend code and reports edits", () => {
    const onChange = vi.fn();
    render(<ProfileFields kind={FIXTURE} state={initialProfileState(FIXTURE)} onChange={onChange} errors={{ "profile.host": "Host is required." }} />);
    expect(screen.getByLabelText(/^Host/)).toBeTruthy();
    expect(screen.getByLabelText(/^Port/)).toBeTruthy();
    expect(screen.getByText("Host is required.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/^Host/), { target: { value: "pve" } });
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ mode: "fields", raw: { host: "pve" } }));
  });
  it("renders the Docker override's transport selector", () => {
    render(<ProfileFields kind={DOCKER} state={initialProfileState(DOCKER)} onChange={vi.fn()} errors={{}} />);
    expect(screen.getByText("Transport")).toBeTruthy();
    expect(screen.getByLabelText(/Socket or pipe path/)).toBeTruthy();
  });
  it("renders the JSON editor for an unrenderable schema", () => {
    render(<ProfileFields kind={UNION} state={initialProfileState(UNION)} onChange={vi.fn()} errors={{}} />);
    expect(screen.getByLabelText(/Profile \(JSON\)/)).toBeTruthy();
  });
});
