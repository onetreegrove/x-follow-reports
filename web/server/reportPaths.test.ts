import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  deriveReportPath,
  idToRelativePath,
  isValidReportPath,
  relativePathToId,
  resolveReportRoot
} from "./reportPaths";

describe("resolveReportRoot", () => {
  let workspace: string;
  let web: string;
  let parentRoot: string;
  let localRoot: string;

  beforeEach(() => {
    workspace = mkdtempSync(path.join(tmpdir(), "report-root-"));
    web = path.join(workspace, "web");
    mkdirSync(web);
    parentRoot = path.join(workspace, ".x-follow-report", "report-outputs");
    localRoot = path.join(web, ".x-follow-report", "report-outputs");
  });

  afterEach(() => rmSync(workspace, { recursive: true, force: true }));

  it("keeps existing reports under web when the workspace has no parent reports", () => {
    mkdirSync(path.join(workspace, ".agents", "skills", "x-follow-report"), { recursive: true });
    mkdirSync(localRoot, { recursive: true });
    expect(resolveReportRoot(web)).toBe(localRoot);
  });

  it("prefers an existing parent root unless REPORT_ROOT overrides it", () => {
    mkdirSync(parentRoot, { recursive: true });
    mkdirSync(localRoot, { recursive: true });
    expect(resolveReportRoot(web)).toBe(parentRoot);
    expect(resolveReportRoot(web, "custom")).toBe(path.join(web, "custom"));
    expect(resolveReportRoot(web, localRoot)).toBe(localRoot);
  });

  it("uses the workspace marker only when neither report directory exists", () => {
    expect(resolveReportRoot(web)).toBe(localRoot);
    mkdirSync(path.join(workspace, ".agents", "skills", "x-follow-report"), { recursive: true });
    expect(resolveReportRoot(web)).toBe(parentRoot);
  });
});

describe("reportPaths", () => {
  it("accepts only report markdown paths", () => {
    expect(isValidReportPath("2026-05/19/144437-晚报.md")).toBe(true);
    expect(isValidReportPath("2026-05/19/report.md")).toBe(true);
    expect(isValidReportPath("../secret.md")).toBe(false);
    expect(isValidReportPath("/tmp/secret.md")).toBe(false);
    expect(isValidReportPath("2026/05/19.md")).toBe(false);
    expect(isValidReportPath("2026-05/19/report.txt")).toBe(false);
  });

  it("round-trips ids and relative paths", () => {
    const path = "2026-05/19/144437-晚报.md";
    const id = relativePathToId(path);

    expect(idToRelativePath(id)).toBe(path);
  });

  it("derives a report path from generatedAt and kind", () => {
    expect(deriveReportPath("2026-05-19T06:44:37.000Z", "晚报")).toBe(
      "2026-05/19/144437-晚报.md"
    );
  });
});
