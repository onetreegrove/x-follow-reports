import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, readFile, writeFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { findLatestReport, resolveServerUrl, resolveToken, writeRemoteUrlToReport } from "./reporter.js";

const TEST_DIR = path.join(os.tmpdir(), "server-reporter-test-sandbox");

describe("server-reporter configuration resolution", () => {
  const envFile = {
    REPORT_SERVER_URL: "http://envfile.example.com",
    REPORT_UPLOAD_TOKEN: "env-file-token"
  };
  const savedEnv = new Map<string, string | undefined>();

  // Bun loads the local .env into process.env before the tests run.
  beforeEach(() => {
    for (const key of ["REPORT_SERVER_URL", "REPORT_UPLOAD_TOKEN"]) {
      savedEnv.set(key, process.env[key]);
      delete process.env[key];
    }
  });

  afterEach(() => {
    for (const [key, value] of savedEnv) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    savedEnv.clear();
  });

  test("resolveServerUrl prioritizes CLI argument over environment variables", async () => {
    process.env.REPORT_SERVER_URL = "http://process.example.com";
    const url = await resolveServerUrl("http://cli.example.com", envFile);
    expect(url).toBe("http://cli.example.com");
  });

  test("resolveServerUrl prioritizes the process environment over the env file", async () => {
    process.env.REPORT_SERVER_URL = "http://process.example.com";
    expect(await resolveServerUrl("", envFile)).toBe("http://process.example.com");
  });

  test("resolveServerUrl falls back to the env file", async () => {
    const url = await resolveServerUrl("", envFile);
    expect(url).toBe("http://envfile.example.com");
  });

  test("resolveServerUrl falls back to default URL", async () => {
    const url = await resolveServerUrl("", {});
    expect(url).toBe("http://127.0.0.1:8787");
  });

  test("resolveToken prioritizes CLI token", async () => {
    process.env.REPORT_UPLOAD_TOKEN = "process-token";
    const token = await resolveToken("cli-token", "non-existent-path", envFile, false);
    expect(token).toBe("cli-token");
  });

  test("resolveToken prioritizes the process environment over the env file", async () => {
    process.env.REPORT_UPLOAD_TOKEN = "process-token";
    const token = await resolveToken("", "non-existent-path", envFile, false);
    expect(token).toBe("process-token");
  });

  test("resolveToken falls back to env file token", async () => {
    const token = await resolveToken("", "non-existent-path", envFile, false);
    expect(token).toBe("env-file-token");
  });

  test("resolveToken returns placeholder in dry-run mode when no token is configured", async () => {
    const token = await resolveToken("", "non-existent-path", {}, true);
    expect(token).toBe("dry-run-token-placeholder");
  });
});

describe("server-reporter latest report scanner", () => {
  beforeAll(async () => {
    await mkdir(TEST_DIR, { recursive: true });
  });

  afterAll(async () => {
    await rm(TEST_DIR, { recursive: true, force: true });
  });

  test("findLatestReport returns null if no report files exist", async () => {
    const latest = await findLatestReport(TEST_DIR);
    expect(latest).toBeNull();
  });

  test("findLatestReport discovers the latest report under YYYY-MM/DD format", async () => {
    const outputDir = path.join(TEST_DIR, ".x-follow-report", "report-outputs");
    const day1Dir = path.join(outputDir, "2026-05", "20");
    const day2Dir = path.join(outputDir, "2026-05", "21");

    await mkdir(day1Dir, { recursive: true });
    await mkdir(day2Dir, { recursive: true });

    const file1 = path.join(day1Dir, "120000-午报.md");
    const file2 = path.join(day2Dir, "090000-早报.md");

    // Write file 1 (older)
    await writeFile(file1, "# Older Report");
    // Ensure file 2 is written slightly later or modified later
    await new Promise((r) => setTimeout(r, 100));
    await writeFile(file2, "# Newer Report");

    const latest = await findLatestReport(TEST_DIR);
    expect(latest).not.toBeNull();
    expect(latest).toContain("090000-早报.md");
  });
});

describe("server-reporter report backfill", () => {
  beforeAll(async () => {
    await mkdir(TEST_DIR, { recursive: true });
  });

  afterAll(async () => {
    await rm(TEST_DIR, { recursive: true, force: true });
  });

  test("writeRemoteUrlToReport appends remote URL to the end of the report", async () => {
    const reportPath = path.join(TEST_DIR, "report.md");
    await writeFile(reportPath, `# AI 开发者晚报

生成时间：2026-05-22 17:46:29
来源：X 关注时间线

## 今日要点

- Codex 更新
`);

    await writeRemoteUrlToReport(reportPath, "https://reports.example.com/?report=abc");

    const updated = await readFile(reportPath, "utf8");
    expect(updated).toEndWith("\n\n远端地址：https://reports.example.com/?report=abc\n");
    expect(updated).toContain(`来源：X 关注时间线

## 今日要点`);
  });

  test("writeRemoteUrlToReport moves and replaces an existing remote URL line", async () => {
    const reportPath = path.join(TEST_DIR, "report-with-url.md");
    await writeFile(reportPath, `# AI 开发者晚报

生成时间：2026-05-22 17:46:29
来源：X 关注时间线
远端地址：https://old.example.com/?report=old

## 今日要点
`);

    await writeRemoteUrlToReport(reportPath, "https://reports.example.com/?report=new");

    const updated = await readFile(reportPath, "utf8");
    expect(updated).not.toContain("https://old.example.com");
    expect(updated.match(/^远端地址：/gm)).toHaveLength(1);
    expect(updated).toEndWith("\n\n远端地址：https://reports.example.com/?report=new\n");
    expect(updated).toContain(`来源：X 关注时间线

## 今日要点`);
  });
});
