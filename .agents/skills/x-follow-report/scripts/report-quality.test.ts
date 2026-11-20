import { describe, expect, test } from "bun:test";

import { validateReportMarkdown } from "./report-quality.js";

describe("report quality", () => {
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
