import { describe, expect, test } from "bun:test";

import { validateReportMarkdown } from "./report-quality.js";

const officialUrl = "https://openrouter.ai/docs/api/reference/limits";
const tweetUrl = "https://x.com/example/status/123";

function reportWithSources(sources: string) {
  return `# AI 开发者午报
生成时间：2026-12-10 12:00:00
来源：厂商官方资料
## 今日要点
- 第一条
- 第二条
- 第三条
## 资讯
### 免费模型调用限额调整
官方文档更新了每分钟的调用限额。
${sources}`;
}

describe("report quality", () => {
  test("accepts a first-party document under 官方来源 and rejects unrelated or lookalike URLs", () => {
    const report = reportWithSources(`官方来源：\n- OpenRouter: ${officialUrl}`);
    expect(validateReportMarkdown(report)).toEqual([]);
    expect(validateReportMarkdown(report.replace("openrouter.ai/", "openrouter.ai.example.org/"))).not.toEqual([]);
    expect(validateReportMarkdown(report.replace("官方来源：", "相关推文："))).not.toEqual([]);
  });

  test("validates rendered destinations, including reference links and autolinks", () => {
    for (const link of [`[文档](${officialUrl})`, `<${officialUrl}>`, `[文档][doc]\n\n[doc]: ${officialUrl}`]) {
      expect(validateReportMarkdown(reportWithSources(`官方来源：\n- ${link}`))).toEqual([]);
    }
    for (const link of [
      `[${officialUrl}](https://example.org/other)`,
      `[${officialUrl}][doc]\n\n[doc]: https://example.org/other`,
      `\`${officialUrl}\``,
      `![图片](${officialUrl})`,
      `${officialUrl}\n- [其他](https://example.org/other)`,
    ]) {
      expect(validateReportMarkdown(reportWithSources(`官方来源：\n- ${link}`))).not.toEqual([]);
    }
    expect(validateReportMarkdown(reportWithSources(`相关推文：\n- [${tweetUrl}](${officialUrl})`))).not.toEqual([]);
  });

  test("validates each source block separately in either order", () => {
    const official = `官方来源：\n- ${officialUrl}`;
    const tweets = `相关推文：\n- [原推](${tweetUrl})`;
    for (const sources of [`${official}\n${tweets}`, `${tweets}\n${official}`]) {
      expect(validateReportMarkdown(reportWithSources(sources))).toEqual([]);
    }
    expect(validateReportMarkdown(reportWithSources(`${official}\n相关推文：`))).toEqual([
      { line: 13, message: "相关推文章节缺少有效 X 来源链接" },
    ]);
    expect(validateReportMarkdown(reportWithSources(`${tweets}\n官方来源：\n- https://example.org/other`))).toHaveLength(1);
    expect(validateReportMarkdown(reportWithSources(`相关推文：\n${official}\n${tweets}`))).toHaveLength(1);
  });

  test("keeps the publisher's remote address separate from source links", () => {
    const report = reportWithSources(`官方来源：\n- ${officialUrl}\n\n远端地址：https://example.org/?report=123\n`);
    expect(validateReportMarkdown(report)).toEqual([]);
    expect(validateReportMarkdown(reportWithSources(`官方来源：\n\n远端地址：${officialUrl}`))).toHaveLength(1);
  });

  test("detects repeated X and Twitter links in separate blocks on either side of official sources", () => {
    const report = reportWithSources(`相关推文：
- ${tweetUrl}
官方来源：
- ${officialUrl}
相关推文：
- [另一地址](https://twitter.com/example/status/123)`);
    expect(validateReportMarkdown(report)).toEqual([
      { line: 16, message: "来源推文重复（首次出现于第 12 行）" },
    ]);
  });

  test("detects duplicate tweets after official sources, including a second link on the same line", () => {
    const report = reportWithSources(`官方来源：
- ${officialUrl}
相关推文：
- https://x.com/example/status/456 [原推](${tweetUrl}?s=20)
### 另一条资讯
另一条中文正文。
相关推文：
- ${tweetUrl}`);
    expect(validateReportMarkdown(report)).toEqual([
      { line: 18, message: "来源推文重复（首次出现于第 14 行）" },
    ]);
  });

  test("rejects untranslated English and duplicate source tweets", () => {
    const issues = validateReportMarkdown(`# AI 开发者早报

生成时间：2026-05-18 09:20:38
来源：X 关注时间线

## 今日要点

- 已完成中文摘要一。
- 已完成中文摘要二。
- 已完成中文摘要三。

## 资讯

### Introducing Genie 4 in the Gemini API

Introducing Genie 4 for developers to build world model experiences.

相关推文：
- Logan Kilpatrick: https://x.com/example/status/1

### 第二条中文标题

这是一条中文摘要。

相关推文：
- Logan Kilpatrick: https://x.com/example/status/1
`);
    expect(issues.some((issue) => issue.message.includes("标题"))).toBe(true);
    expect(issues.some((issue) => issue.message.includes("正文"))).toBe(true);
    expect(issues.some((issue) => issue.message.includes("重复"))).toBe(true);
  });

  test("accepts Chinese summaries with product names and links", () => {
    const issues = validateReportMarkdown(`# AI 开发者早报

生成时间：2026-05-18 09:20:38
来源：X 关注时间线

## 今日要点

- OpenAI 发布 GPT-Live-1.1 API。
- Anthropic 更新 Claude API。
- Hugging Face 发布模型工具。

## 资讯

### OpenAI 发布 GPT-Live-1.1 API

OpenAI 表示 GPT-Live-1.1 已上线 API，新增 standby 选项并提升任务可靠性。

相关推文：
- OpenAI Developers: https://x.com/OpenAIDevs/status/2
`);
    expect(issues).toEqual([]);
  });
});
