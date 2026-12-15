import { describe, expect, it } from "vitest";
import { dashboardViews, viewModules } from "../src/lib/routes";
import {
  groupOf,
  statusOf,
  workspaceGroups,
  workspaceList,
  workspaceRegistry,
} from "../src/workspaceRegistry";

describe("workspace registry", () => {
  it("places every workspace in exactly one navigation section", () => {
    const placed = workspaceGroups.flatMap((group) => group.ids);
    expect([...placed].sort()).toEqual([...dashboardViews].sort());
    for (const view of dashboardViews)
      expect(groupOf(view)).not.toBe("Workspace");
  });

  it("names and describes every workspace once", () => {
    const labels = workspaceList.map((workspace) => workspace.label);
    expect(new Set(labels).size).toBe(labels.length);
    for (const workspace of workspaceList) {
      expect(workspace.label.trim()).not.toBe("");
      expect(workspace.description.trim()).not.toBe("");
      expect(workspace.icon).toBeTruthy();
    }
  });

  it("lists workspaces in route order, for the tabs and the palette", () => {
    expect(workspaceList.map((workspace) => workspace.id)).toEqual([
      ...dashboardViews,
    ]);
    expect(Object.keys(workspaceRegistry).sort()).toEqual(
      [...dashboardViews].sort(),
    );
  });

  it("gives every workspace a status, by default its layout's snapshot", () => {
    for (const view of dashboardViews) {
      const status = statusOf(view);
      expect(status.label.trim()).not.toBe("");
      expect(status.value.trim()).not.toBe("");
      expect(status.value).not.toContain("undefined");
      if (!workspaceRegistry[view].status)
        expect(status.value).toBe(
          workspaceRegistry[view].layout === "instrument"
            ? statusOf("dashboard").value
            : "Sep 6, 2026",
        );
    }
    expect(statusOf("dashboard").value).toMatch(/^Through \d{4}-\d{2}-\d{2}$/);
  });

  it("keeps alive only workspaces that load their own code", () => {
    // A kept-alive workspace stays mounted; it must be a lazily loaded one,
    // never the catalog the shell renders inline.
    for (const view of dashboardViews)
      if (workspaceRegistry[view].keepAlive)
        expect(viewModules[view].length).toBeGreaterThan(0);
  });
});
