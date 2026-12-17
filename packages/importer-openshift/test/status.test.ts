import { describe, expect, it } from "vitest";
import { replicaFacts, routeStatus, workloadStatus } from "../src/status.js";

const cond = (type: string, status: "True" | "False") => ({ type, status });

describe("workloadStatus — Deployment / StatefulSet / DeploymentConfig", () => {
  it.each(["Deployment", "StatefulSet", "DeploymentConfig"] as const)("%s", (kind) => {
    // desired 0 → STOPPED
    expect(workloadStatus(kind, { spec: { replicas: 0 }, status: {} })).toBe("STOPPED");
    // ready >= desired → RUNNING
    expect(workloadStatus(kind, { spec: { replicas: 3 }, status: { readyReplicas: 3 } })).toBe("RUNNING");
    expect(workloadStatus(kind, { spec: { replicas: 2 }, status: { readyReplicas: 5 } })).toBe("RUNNING");
    // ready 0 < desired → ERROR
    expect(workloadStatus(kind, { spec: { replicas: 2 }, status: {} })).toBe("ERROR");
    expect(workloadStatus(kind, { spec: { replicas: 2 }, status: { readyReplicas: 0 } })).toBe("ERROR");
  });

  it("defaults spec.replicas to 1", () => {
    expect(workloadStatus("Deployment", { spec: {}, status: { readyReplicas: 1 } })).toBe("RUNNING");
    expect(workloadStatus("Deployment", { spec: {}, status: {} })).toBe("ERROR");
    expect(workloadStatus("Deployment", {})).toBe("ERROR");
  });

  it("treats 0 < ready < desired as a rolling update (RUNNING) unless Available=False or Progressing=False", () => {
    const partial = { spec: { replicas: 4 } };
    expect(workloadStatus("Deployment", { ...partial, status: { readyReplicas: 2 } })).toBe("RUNNING");
    expect(
      workloadStatus("Deployment", { ...partial, status: { readyReplicas: 2, conditions: [cond("Available", "True"), cond("Progressing", "True")] } }),
    ).toBe("RUNNING");
    expect(
      workloadStatus("Deployment", { ...partial, status: { readyReplicas: 2, conditions: [cond("Available", "False")] } }),
    ).toBe("ERROR");
    expect(
      workloadStatus("Deployment", { ...partial, status: { readyReplicas: 2, conditions: [cond("Progressing", "False")] } }),
    ).toBe("ERROR");
  });

  it("scaled to zero wins over failing conditions", () => {
    expect(
      workloadStatus("Deployment", { spec: { replicas: 0 }, status: { conditions: [cond("Available", "False")] } }),
    ).toBe("STOPPED");
  });
});

describe("workloadStatus — DaemonSet", () => {
  it("uses desiredNumberScheduled / numberReady", () => {
    expect(workloadStatus("DaemonSet", { status: { desiredNumberScheduled: 0 } })).toBe("STOPPED");
    expect(workloadStatus("DaemonSet", { status: { desiredNumberScheduled: 3, numberReady: 3 } })).toBe("RUNNING");
    expect(workloadStatus("DaemonSet", { status: { desiredNumberScheduled: 3, numberReady: 0 } })).toBe("ERROR");
    expect(workloadStatus("DaemonSet", { status: { desiredNumberScheduled: 3, numberReady: 1 } })).toBe("RUNNING");
  });
});

describe("workloadStatus — CronJob", () => {
  it("is STOPPED when suspended and RUNNING otherwise", () => {
    expect(workloadStatus("CronJob", { spec: { suspend: true } })).toBe("STOPPED");
    expect(workloadStatus("CronJob", { spec: { suspend: false } })).toBe("RUNNING");
    expect(workloadStatus("CronJob", { spec: {} })).toBe("RUNNING");
  });
});

describe("routeStatus", () => {
  const ingress = (...admitted: ("True" | "False")[]) => ({
    status: { ingress: admitted.map((s) => ({ conditions: [cond("Admitted", s)] })) },
  });
  it("is RUNNING when any router admitted it", () => {
    expect(routeStatus(ingress("True"))).toBe("RUNNING");
    expect(routeStatus(ingress("False", "True"))).toBe("RUNNING");
  });
  it("is ERROR when every router rejected it", () => {
    expect(routeStatus(ingress("False"))).toBe("ERROR");
    expect(routeStatus(ingress("False", "False"))).toBe("ERROR");
  });
  it("is null when no router has reported", () => {
    expect(routeStatus({})).toBeNull();
    expect(routeStatus({ status: { ingress: [] } })).toBeNull();
    expect(routeStatus({ status: { ingress: [{ conditions: [] }] } })).toBeNull();
  });
});

describe("replicaFacts", () => {
  it("reports bounded replica counts", () => {
    expect(
      replicaFacts("Deployment", { spec: { replicas: 3 }, status: { readyReplicas: 2, availableReplicas: 2, updatedReplicas: 3 } }),
    ).toEqual({ desired: 3, ready: 2, available: 2, updated: 3 });
    expect(replicaFacts("DaemonSet", { status: { desiredNumberScheduled: 5, numberReady: 4, numberAvailable: 4, updatedNumberScheduled: 5 } })).toEqual({
      desired: 5, ready: 4, available: 4, updated: 5,
    });
    expect(replicaFacts("CronJob", { spec: {} })).toBeNull();
  });
});
