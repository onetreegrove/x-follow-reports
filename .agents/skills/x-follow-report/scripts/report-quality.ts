import { readFile } from "node:fs/promises";
import process from "node:process";

type QualityIssue = { line: number; message: string };

function hasCjk(text: string): boolean {
  return /[\u3400-\u9fff]/u.test(text);
}

function englishWordCount(text: string): number {
  return (text.match(/[A-Za-z]+(?:['’.-][A-Za-z]+)*/g) ?? []).length;
}

function looksLikeUntranslatedEnglish(text: string): boolean {
  const compact = text.replace(/https?:\/\/\S+/g, "").trim();
  return !hasCjk(compact) && englishWordCount(compact) >= 5;
}

function sectionEnd(lines: string[], start: number): number {
  for (let index = start + 1; index < lines.length; index++) {
    if (/^#{1,2}\s+/.test(lines[index]!.trim())) return index;
  }
  return lines.length;
}

function parseReport(markdown: string): { lines: string[]; issues: QualityIssue[] } {
  const lines = markdown.split(/\r?\n/);
  const issues: QualityIssue[] = [];
  const titleIndex = lines.findIndex((line) => line.startsWith("# "));
  const title = titleIndex >= 0 ? lines[titleIndex]!.replace(/^#\s+/, "").trim() : "";
  if (!/^AI 开发者(?:早报|午报|晚报)(?:\s|$)/.test(title)) {
    issues.push({ line: titleIndex >= 0 ? titleIndex + 1 : 1, message: "标题必须是 AI 开发者早报、午报或晚报" });
  }
  if (!lines.some((line) => /^生成时间[：:]\s*\S+/.test(line.trim()))) {
    issues.push({ line: 1, message: "缺少生成时间" });
  }
  if (!lines.some((line) => /^来源[：:]\s*\S+/.test(line.trim()))) {
    issues.push({ line: 1, message: "缺少来源" });
  }

  const highlightsIndex = lines.findIndex((line) => line.trim() === "## 今日要点");
  const infoIndex = lines.findIndex((line) => line.trim() === "## 资讯");
  if (highlightsIndex < 0) {
    issues.push({ line: 1, message: "缺少“## 今日要点”章节" });
  }
  if (infoIndex < 0) {
    issues.push({ line: 1, message: "缺少“## 资讯”章节" });
  }

  const allowedH2 = new Set(["## 今日要点", "## 资讯"]);
  for (const [index, line] of lines.entries()) {
    const trimmed = line.trim();
    if (trimmed.startsWith("## ") && !allowedH2.has(trimmed)) {
      issues.push({ line: index + 1, message: `不允许的二级章节：${trimmed}` });
    }
  }

  if (highlightsIndex >= 0) {
    const end = sectionEnd(lines, highlightsIndex);
    const bulletCount = lines
      .slice(highlightsIndex + 1, end)
      .filter((line) => /^\s*[-*]\s+\S/.test(line)).length;
    if (bulletCount < 3 || bulletCount > 6) {
      issues.push({ line: highlightsIndex + 1, message: "今日要点必须包含 3–6 条项目符号" });
    }
  }

  const headingIndexes = lines
    .map((line, index) => (line.startsWith("### ") ? index : -1))
    .filter((index) => index >= 0);
  const sourceUrls: Array<{ line: number; url: string }> = [];
  for (const headingIndex of headingIndexes) {
    const title = lines[headingIndex]!.replace(/^###\s+/, "").trim();
    if (looksLikeUntranslatedEnglish(title)) {
      issues.push({ line: headingIndex + 1, message: "资讯标题疑似仍为英文原文" });
    }
    const end = headingIndexes.find((index) => index > headingIndex) ?? lines.length;
    const section = lines.slice(headingIndex + 1, end);
    const relatedIndex = section.findIndex((line) => line.trim() === "相关推文：");
    if (relatedIndex < 0) {
      issues.push({ line: headingIndex + 1, message: "资讯缺少“相关推文：”和来源链接" });
    }
    const body = relatedIndex >= 0 ? section.slice(0, relatedIndex) : section;
    if (!body.some((line) => line.trim() && !line.trim().startsWith("---"))) {
      issues.push({ line: headingIndex + 1, message: "资讯缺少正文" });
    }
    for (let offset = 0; offset < body.length; offset++) {
      const line = body[offset]!.trim();
      if (!line || line.startsWith("-") || /^[*`]/.test(line)) continue;
      if (looksLikeUntranslatedEnglish(line)) {
        issues.push({ line: headingIndex + offset + 2, message: "资讯正文疑似直接使用英文原文" });
      }
    }
    let sectionSourceCount = 0;
    for (let offset = 0; offset < section.length; offset++) {
      const match = section[offset]!.match(/https?:\/\/(?:x\.com|twitter\.com)\/[^\s)]+\/status\/\d+/);
      if (match) {
        sectionSourceCount += 1;
        sourceUrls.push({ line: headingIndex + offset + 2, url: match[0] });
      }
    }
    if (relatedIndex >= 0 && sectionSourceCount === 0) {
      issues.push({ line: headingIndex + relatedIndex + 2, message: "相关推文章节缺少有效 X 来源链接" });
    }
  }

  const seen = new Map<string, number>();
  for (const source of sourceUrls) {
    const previous = seen.get(source.url);
    if (previous !== undefined) {
      issues.push({ line: source.line, message: `来源推文重复（首次出现于第 ${previous} 行）` });
    } else {
      seen.set(source.url, source.line);
    }
  }
  return { lines, issues };
}

export function validateReportMarkdown(markdown: string): QualityIssue[] {
  return parseReport(markdown).issues;
}

async function main(): Promise<void> {
  const reportFlag = process.argv.indexOf("--report");
  const reportPath = reportFlag >= 0 ? process.argv[reportFlag + 1] : undefined;
  if (!reportPath) throw new Error("用法：bun report-quality.ts --report <报告路径>");
  const markdown = await readFile(reportPath, "utf8");
  const issues = validateReportMarkdown(markdown);
  if (issues.length > 0) {
    for (const issue of issues) console.error(`[report-quality] 第 ${issue.line} 行：${issue.message}`);
    process.exit(1);
  }
  console.log(`[report-quality] 通过：${reportPath}`);
}

if (import.meta.main) {
  main().catch((error) => {
    console.error(`[report-quality] ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}
