import { readFile } from "node:fs/promises";
import process from "node:process";
import MarkdownIt from "markdown-it";

// Match the reader's Markdown settings, including automatic links for bare URLs.
const md = new MarkdownIt({ html: false, linkify: true, typographer: true });

function linksByLine(markdown: string): Map<number, string[]> {
  const links = new Map<number, string[]>();
  // Parse the whole document so reference links resolve even across sections.
  for (const token of md.parse(markdown, {})) {
    if (token.type !== "inline" || !token.map || !token.children) continue;
    let index = token.map[0];
    for (const child of token.children) {
      if (child.type === "softbreak" || child.type === "hardbreak") index++;
      if (child.type !== "link_open") continue;
      const href = child.attrGet("href");
      if (href === null) continue;
      const urls = links.get(index) ?? [];
      urls.push(href);
      links.set(index, urls);
    }
  }
  return links;
}

function isCodexNoticeLink(value: string) {
  return /^https:\/\/(?:developers\.openai\.com\/codex\/changelog|learn\.chatgpt\.com\/docs\/changelog)\/?#codex-\d{4}-\d{2}-\d{2}-[a-z0-9-]+$/.test(value);
}

function isOfficialReportSource(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
    if (isCodexNoticeLink(value)) return true;
    if (url.hostname === "github.com") return /^\/(openai\/codex|anthropics\/claude-code)\/releases\/tag\/[^/]+$/.test(url.pathname);
    if (url.hostname === "openrouter.ai") return ["/api/v1/models", "/docs/api/reference/limits", "/docs/api_reference/limits"].includes(url.pathname);
    if (url.hostname === "docs.bigmodel.cn") return url.pathname === "/cn/guide/start/pricing";
    return url.hostname === "developers.cloudflare.com" && url.pathname === "/workers-ai/platform/pricing/";
  } catch {
    return false;
  }
}

type QualityIssue = { line: number; message: string };
type SourceBlock = {
  index: number;
  official: boolean;
  links: Array<{ line: number; href: string }>;
};

function validateSourceBlock(block: SourceBlock, seenTweets: Map<string, number>): QualityIssue[] {
  const issues: QualityIssue[] = [];
  if (block.official) {
    if (!block.links.length) {
      issues.push({ line: block.index + 1, message: "缺少已接入的官方文档或发布链接" });
    }
    for (const { line, href } of block.links) {
      if (!isOfficialReportSource(href)) {
        issues.push({ line, message: "官方来源包含未接入的文档或发布链接" });
      }
    }
    return issues;
  }

  let hasTweet = false;
  for (const { line, href } of block.links) {
    const tweetId = href.match(/^https?:\/\/(?:www\.)?(?:x\.com|twitter\.com)\/(?:\w+|i\/web)\/status\/(\d+)(?:[/?#]|$)/i)?.[1];
    if (!tweetId) continue;
    hasTweet = true;
    const previous = seenTweets.get(tweetId);
    if (previous !== undefined) {
      issues.push({ line, message: `来源推文重复（首次出现于第 ${previous} 行）` });
    } else {
      seenTweets.set(tweetId, line);
    }
  }
  if (!hasTweet) {
    issues.push({ line: block.index + 1, message: "相关推文章节缺少有效 X 来源链接" });
  }
  return issues;
}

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
  const links = linksByLine(markdown);
  const seenTweets = new Map<string, number>();
  for (const [position, headingIndex] of headingIndexes.entries()) {
    const title = lines[headingIndex]!.replace(/^###\s+/, "").trim();
    if (looksLikeUntranslatedEnglish(title)) {
      issues.push({ line: headingIndex + 1, message: "资讯标题疑似仍为英文原文" });
    }
    const end = headingIndexes[position + 1] ?? lines.length;
    const sources: SourceBlock[] = [];
    for (let index = headingIndex + 1; index < end; index++) {
      const label = lines[index]!.trim();
      if (label === "相关推文：" || label === "官方来源：") {
        sources.push({ index, official: label === "官方来源：", links: [] });
        continue;
      }
      const source = sources.at(-1);
      if (!source) continue;
      // The publisher appends this metadata after the last source block.
      if (/^远端地址：https?:\/\/\S+$/.test(label)) continue;
      for (const href of links.get(index) ?? []) {
        source.links.push({ line: index + 1, href });
      }
    }
    if (sources.length === 0) {
      issues.push({ line: headingIndex + 1, message: "资讯缺少“相关推文：”或“官方来源：”和来源链接" });
    }
    const body = lines.slice(headingIndex + 1, sources[0]?.index ?? end);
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
    for (const source of sources) {
      issues.push(...validateSourceBlock(source, seenTweets));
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
