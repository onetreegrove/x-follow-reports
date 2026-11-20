---
name: x-follow-workflow
description: 这是一个全自动整合型工作流技能。支持一键执行：抓取 X/Twitter 关注时间线、生成 AI 开发者简报并落盘、上报至本地/远端报告服务器、以及将今日要点发送到飞书群。包含沙箱网络限制自动提权（require_escalated）重试机制，以及静默成功/失败汇报机制。
---

# X Follow 全自动发布工作流 (x-follow-workflow)

## 概览
此技能将以下三个子工作流编排为一个完整的自动化流水线：
1. **抓取 X 时间线并生成简报**：采集 `following` 时间线数据，并在本地生成中文 AI 开发者简报 Markdown 报告。
2. **发布至报告服务器**：将最新报告上报至 reports server，并将返回的远端地址回写到报告末尾。
3. **飞书群要点推送**：提取报告中的“今日要点”发送到飞书群，并附带完整报告的远端链接。

## 核心设计要求
- **零敏感信息泄露**：不要打印任何 Token、Cookie、Webhook 或任何敏感凭据。
- **沙箱网络受限自动提权机制**：在抓取 X 时间线时，如果默认未提权的沙箱环境因网络/DNS限制导致请求失败，**必须立刻自动以 `unsandboxed` 提权方式重跑一次**。
- **单步失败熔断与报告**：任一步骤失败，熔断并停止后续步骤，并将失败步骤、可读原因和建议处理方式输出到当前对话中。
- **成功静默机制**：如果所有步骤全部成功，**不需要**在当前对话中输出任何消息。

---

## 详细工作流执行步骤

### 步骤 1：X/Twitter 关注流抓取与素材生成

#### A. 执行抓取
切到 `.agents/skills/x-follow-report/scripts` 目录并运行以下命令（默认使用 `following`、`max_items 200`、`lookback_hours 24`，输出素材到 `/tmp/x-follow-materials.json`）：
```bash
cd .agents/skills/x-follow-report/scripts
bun --env-file=../../../../.env main.ts --timeline following --max-items 200 --lookback-hours 24 --materials-file /tmp/x-follow-materials.json
```

#### B. 沙箱网络受限重试与提权逻辑 (CRITICAL)
1. **识别网络限制**：
   若上述命令运行失败，检查其 stdout 或 stderr 输出。如果包含以下任何一项：
   - 无法访问或连接到 `https://x.com` 或 `api.x.com`
   - `getaddrinfo ENOTFOUND`、`connect ETIMEDOUT`、`ECONNREFUSED` 或其他 DNS/端口连通性异常
   - `"Was there a typo in the url or port?"`
   - 其他明显的沙箱网络访问限制症状
2. **提权（Escalation）重跑**：
   - **不要**直接判定步骤 1 失败。
   - 立即向系统申请对 `bun` 或 `bash` 命令的 `unsandboxed` 权限：
     调用 `ask_permission` 工具，设置 `Action="unsandboxed"`, `Target="bun"` (或 `bun main.ts` / `bash`)。
   - 申请成功后，在 **提权（Unsandboxed）** 状态下，立即**重跑一次**相同的抓取命令。
3. **最终判定**：
   - 只有在提权重跑后依然失败时，才判定步骤 1 为真正失败，停止后续步骤，并向用户报告。

#### C. 中文 AI 开发者简报撰写与落盘
抓取成功后，读取 `/tmp/x-follow-materials.json` 的素材：
1. **生成时间与文件名判定**：
   根据当前系统的本地时间，决定简报类型及文件名：
   - **00:00 - 12:00**：AI 开发者早报
   - **12:00 - 14:00**：AI 开发者午报
   - **14:00 之后**：AI 开发者晚报
2. **报告结构**：
   必须严格按照以下 Markdown 模板撰写，不得包含任何泛化模板话（如 "开发者社区信号"、"产品发布与关键更新"、"新工具/资源" 等）：
   ```markdown
   # AI 开发者早报|午报|晚报
   
   生成时间：YYYY-MM-DD HH:mm:ss
   来源：X 关注时间线
   
   ## 今日要点
   
   - 要点一
   - 要点二
   
   ## 资讯
   
   ### 具体资讯标题
   
   正文内容，说明该动态的具体内容 and 影响。
   
   相关推文：
   - 账号名: https://x.com/...
   ```
3. **落盘保存**：
   将生成的 Markdown 报告保存到项目根目录下的 `.x-follow-report/report-outputs/` 目录，按照日期层次结构保存：
   `.x-follow-report/report-outputs/YYYY-MM/DD/HHMMSS-早|午|晚报.md`
   （示例：`.x-follow-report/report-outputs/2026-05/29/175028-晚报.md`）。

---

### 步骤 2：上报至报告服务器与远端链接回写

1. 切到 `.agents/skills/server-reporter/scripts` 目录并运行以下命令，将刚生成的最新报告上传至服务器：
   ```bash
   cd .agents/skills/server-reporter/scripts
   bun reporter.ts --report ../../../.x-follow-report/report-outputs/YYYY-MM/DD/HHMMSS-早|午|晚报.md
   ```
   *注意：项目已在 `.env` 中妥善保存了服务器的 `REPORT_SERVER_URL` 和 `REPORT_UPLOAD_TOKEN`，脚本会自动加载，切勿在命令行或日志中打印这些值。*
2. **确认远端链接回写**：
   - 上报成功后，确认原 Markdown 报告的末尾已由脚本成功回写了远端访问地址：
     `远端地址：https://x-ai.tuanshuji.cn/?report=...`
   - 如果发生上传失败或无法回写，则判定步骤 2 失败，熔断并停止后续步骤。

---

### 步骤 3：飞书今日要点富文本推送

1. 切到 `.agents/skills/feishu-sender/scripts` 目录并运行飞书发送脚本：
   ```bash
   cd .agents/skills/feishu-sender/scripts
   bun feishu.ts --report ../../../.x-follow-report/report-outputs/YYYY-MM/DD/HHMMSS-早|午|晚报.md
   ```
   *注意：项目已在 `.env` 中保存了 `FEISHU_WEBHOOK`，脚本会自动加载，切勿在命令行或日志中打印。*
2. **确认发送成功**：
   - 确认飞书发送接口返回 `code: 0` 成功响应。
   - 确认发送的富文本卡片中包含了“今日要点”信息，且如果步骤 2 成功回写了远端地址，消息底部应正确附带“点击查看完整报告”的超链接。
   - 如果推送失败，判定步骤 3 失败。

---

## 错误汇报与成功静默机制

### 失败汇报规则
如果工作流中的**任一步骤**失败：
1. 立即停止后续所有步骤（熔断）。
2. 在当前对话中向用户发送一条清晰且结构化的中文错误报告，格式如下：
   ```markdown
   ❌ **工作流执行失败**
   
   - **失败步骤**：[步骤名称，例如：步骤 1 (抓取 X 时间线)]
   - **错误原因**：[可读原因，例如：提权后抓取仍提示 API 401 Unauthorized，可能需要刷新 Token。]
   - **建议处理方式**：[具体的排查或操作建议，例如：请运行 `bun main.ts --login` 重新登录。]
   ```

### 成功静默规则
- 如果工作流**全部成功**完成：
  - **不要向当前对话发送任何消息或总结**。
  - 直接结束本次 turn 即可。
