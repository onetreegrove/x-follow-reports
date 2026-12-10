---
name: x-follow-workflow
description: 编排 X 关注流抓取、中文 AI 开发者简报生成、报告质量检查、可选的报告服务器发布和飞书要点推送。默认只生成并校验本地报告，外部发布必须由用户明确要求。
---

# X Follow 工作流

## 目标

这个技能把以下步骤串成一个可恢复、可检查的流水线：

1. 抓取 X 关注时间线并导出结构化素材。
2. 根据素材生成中文早报、午报或晚报。
3. 校验报告结构、语言和来源链接。
4. 用户明确要求时，将报告发布到报告服务器。
5. 用户明确要求时，将“今日要点”发送到飞书群。

默认运行模式是 **report-only**：只抓取、生成和校验本地报告，不上传、不发送消息。只有用户明确要求“发布”“上报”“发送到飞书”或等价操作时，才能执行外部副作用。

## 不可违反的约束

- 不打印 Token、Cookie、Webhook、Authorization Header 或 `.env` 内容。
- 每次运行只使用一个明确的 `REPORT_PATH`，后续步骤不得重新扫描“最新报告”。
- 外部写入前必须先通过质量检查和 dry-run 预检。
- 只对网络连接、DNS、429 和 5xx 错误进行一次受控重试；401、403、参数错误、质量检查失败和缺少凭据时立即停止。
- 任一步骤失败都要熔断，停止后续步骤，并报告失败阶段、可读原因和下一步建议。
- 抓取结果包含部分错误时，标记为降级结果；未经用户明确允许，不得发布降级结果。
- 成功时不要输出完整报告、素材 JSON 或任何凭据。需要返回结果时，只返回报告路径和阶段状态。

## 运行前准备

从项目根目录执行，不要把工作目录切到某个 `scripts/` 子目录。这样可以正确读取项目根目录的 `.x-follow-report/EXTEND.md` 和 `.env`。

```bash
PROJECT_ROOT="$(git rev-parse --show-toplevel)"
RUN_DIR="$(mktemp -d "${TMPDIR:-/tmp}/x-follow-workflow.XXXXXX")"
trap 'rm -rf "$RUN_DIR"' EXIT
```

首次运行或依赖变化后，安装抓取脚本依赖：

```bash
(cd "$PROJECT_ROOT/.agents/skills/x-follow-report/scripts" && bun install --frozen-lockfile)
```

运行前检查：

- `bun` 可执行。
- X 凭据来自 `X_AUTH_TOKEN`、`X_CT0` 或已批准的本地登录状态。
- 如果需要发布，配置 `REPORT_SERVER_URL` 和 `REPORT_UPLOAD_TOKEN`。
- 如果需要发送飞书，配置 `FEISHU_WEBHOOK`。
- `.x-follow-report/consent.json` 已记录用户对非官方 X Web/API 访问的同意；没有记录时必须先取得同意。

检查变量是否存在即可，不要打印变量值。

## 阶段 1：抓取素材

从项目根目录运行，使用独立的临时素材文件，并显式传入非交互授权参数：

```bash
bun --env-file=.env \
  .agents/skills/x-follow-report/scripts/main.ts \
  --timeline following \
  --max-items 200 \
  --lookback-hours 24 \
  --accept-danger \
  --materials-file "$RUN_DIR/materials.json"
```

读取 `$RUN_DIR/materials.json`，保存其中的 `outputPath` 为 `REPORT_PATH`。后续所有步骤都使用这个路径。

如果 `errors` 非空、`selectedTweets` 为 0，或素材文件无法解析：

- `report-only` 模式可以保留素材并报告降级状态，但不要伪造报告内容。
- `publish`、`notify` 和 `all` 模式必须停止，除非用户明确允许发布降级结果。

网络失败时，只在确认错误属于 DNS、连接失败、429 或 5xx 后请求宿主提供网络权限，再用完全相同的命令重试一次。不要使用固定的、依赖宿主实现的 `ask_permission` 工具名。

## 阶段 2：生成和校验报告

根据素材中的 `generatedAt` 和 `reportKind` 写入 `REPORT_PATH`。报告必须满足：

- 标题为 `# AI 开发者早报`、`# AI 开发者午报` 或 `# AI 开发者晚报`。
- 包含 `生成时间` 和 `来源`。
- 包含 `## 今日要点`，列出 3–6 条具体要点。
- 包含 `## 资讯`，每条资讯使用 `###` 标题。
- 按 [x-follow-report 的资讯写作规则](../x-follow-report/SKILL.md#4-资讯写作规则)选材，交稿前对照素材确认已收录模型或产品的额度重置动态。
- 每条资讯都有中文改写正文、`相关推文：` 和至少一个来源链接。
- 不直接复制英文推文原文，不使用泛化栏目名或虚构事实。
- 不新增其他二级栏目，不把 Token、Cookie 或内部配置写入报告。

报告写入后必须执行质量检查：

```bash
bun .agents/skills/x-follow-report/scripts/report-quality.ts \
  --report "$REPORT_PATH"
```

质量检查失败时立即熔断，不得进入发布或飞书推送阶段。

## 阶段 3：发布到报告服务器

只有用户明确要求发布时执行。先 dry-run：

```bash
bun .agents/skills/server-reporter/scripts/reporter.ts \
  --project-root "$PROJECT_ROOT" \
  --report "$REPORT_PATH" \
  --dry-run
```

预检通过后再执行真实发布：

```bash
bun .agents/skills/server-reporter/scripts/reporter.ts \
  --project-root "$PROJECT_ROOT" \
  --report "$REPORT_PATH"
```

只有用户明确要求覆盖同路径旧报告时，才追加 `--overwrite`。发布成功后检查 `REPORT_PATH` 末尾存在且只有一条 `远端地址：...`，并保存脚本输出的远端地址供下一阶段使用。

如果服务器返回“已存在”，不要自动覆盖；应报告冲突并等待用户明确选择覆盖或换路径。

## 阶段 4：发送飞书要点

只有用户明确要求发送到飞书时执行。先 dry-run：

```bash
bun .agents/skills/feishu-sender/scripts/feishu.ts \
  --project-root "$PROJECT_ROOT" \
  --report "$REPORT_PATH" \
  --dry-run
```

预检通过后再真实发送：

```bash
bun .agents/skills/feishu-sender/scripts/feishu.ts \
  --project-root "$PROJECT_ROOT" \
  --report "$REPORT_PATH"
```

确认每条消息都返回 `code: 0`。如果多段消息只发送了部分，报告“部分发送”，不要自动重复发送全部消息。

## 错误报告格式

失败时只输出脱敏后的结构化信息：

```markdown
❌ **工作流执行失败**

- **阶段**：抓取 / 生成 / 质量检查 / 发布 / 飞书推送
- **状态**：失败或降级
- **原因**：不包含凭据的可读错误
- **报告**：`REPORT_PATH`（如果已经生成）
- **建议**：下一步排查或可重试命令
```

不要把原始环境变量、请求头、完整异常堆栈或包含凭据的 URL 放入错误报告。

## 重试和恢复

- 抓取失败后，保留 `$RUN_DIR/materials.json` 供诊断；不要覆盖已有报告。
- 发布成功但本地回写失败时，停止飞书推送，并报告远端发布已成功、回写未完成。
- 飞书部分发送失败时，不自动重发已经成功的片段。
- 重跑时继续使用原来的 `REPORT_PATH`，除非用户明确要求生成新报告。
- 临时目录在运行结束后清理；需要保留诊断材料时，先复制到用户指定位置，再结束运行。
