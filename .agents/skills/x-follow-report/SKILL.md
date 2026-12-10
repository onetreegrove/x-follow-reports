---
name: x-follow-report
description: 抓取用户的 X/Twitter 关注流或主页时间线，使用非官方 X Web/API 凭据采集内容，并导出 AI 开发者早/午/晚报素材。当用户要求抓取、总结、分析、监控或报告 X 关注列表消息流、Following feed、Home timeline 时使用。
---

# X 关注流报告

## 概览

使用此 skill 抓取用户的 X 关注流或主页时间线。脚本只采集并导出结构化素材：默认向 stdout 打印素材 JSON；传入 `--materials-file` 时写入指定文件。当前执行环境根据素材直接撰写中文 AI 开发者早/午/晚报，并按照日期结构保存到项目根目录下的 .x-follow-report/report-outputs 目录。脚本不生成兜底 Markdown 报告。

此 skill 必须保持独立。不要调用、依赖、导入或委托给其他 X-to-Markdown 类 skill。

## 必须确认同意

抓取 X 数据前，必须确认用户同意使用非官方 X Web/API 行为。

同意文件位置：
- 项目根目录下：`.x-follow-report/consent.json` (默认)
- 亦可通过环境变量 `X_FOLLOW_REPORT_CONSENT_PATH` 或 `X_FOLLOW_REPORT_DATA_DIR` 来自定义。

如果文件存在且包含 `accepted: true`，打印简短风险提示后继续。否则，展示免责声明并请求用户授权。

## 配置

按以下顺序查找配置：
1. `.x-follow-report/EXTEND.md`
2. `${XDG_CONFIG_HOME:-$HOME/.config}/x-follow-report/EXTEND.md`
3. `$HOME/.x-follow-report/EXTEND.md`

`EXTEND.md` 只支持简单 `key: value` 行，不是完整 Markdown/YAML 解析器。支持键：

- `output_dir`
- `timeline`
- `max_items`
- `lookback_hours`
- `include_replies`
- `include_reposts`

## 认证

按以下顺序使用凭据：
1. 环境变量：`X_AUTH_TOKEN`、`X_CT0`
2. 用户明确提供的项目本地认证文件
3. 从浏览器提取（需批准）

不要打印 Token 或 Cookie。不要提交凭据。

## 工作流

优先使用内置 Bun TypeScript 脚本执行抓取：

```bash
PROJECT_ROOT="$(git rev-parse --show-toplevel)"
RUN_DIR="$(mktemp -d "${TMPDIR:-/tmp}/x-follow-report.XXXXXX")"
trap 'rm -rf "$RUN_DIR"' EXIT

(cd "$PROJECT_ROOT/.agents/skills/x-follow-report/scripts" && bun install --frozen-lockfile)
bun --env-file="$PROJECT_ROOT/.env" \
  "$PROJECT_ROOT/.agents/skills/x-follow-report/scripts/main.ts" \
  --timeline following --max-items 200 --lookback-hours 24 \
  --accept-danger --materials-file "$RUN_DIR/materials.json"
```

执行流程：
1. **确认授权**：检查 `consent.json`。
2. **数据采集**：分次请求 X API，直到满足时间窗口（默认 24h）或条目数限制。
3. **素材导出**：默认向 stdout 打印结构化推文事实；如传入 `--materials-file` 则写入指定文件。不包含 Cookie、Token 或原始 API 响应。
4. **报告撰写**：当前执行环境读取素材，按下方“报告模板”生成中文 AI 开发者早/午/晚报，包含今日要点、资讯标题、正文和关联推文。
5. **文件落盘**：将最终 Markdown 写入素材中的 `outputPath`，路径格式为 `YYYY-MM/DD/HHMMSS-早|午|晚报.md`。
6. **质量检查**：写完后运行 `bun report-quality.ts --report <报告路径>`。检查必须通过后才能进入上报或飞书推送；它会拦截英文原文标题/正文、重复来源推文和缺失章节。
7. **可选发送**：如果用户要求发到飞书群，使用 `feishu-sender` skill 进行推送。

## AI 开发者早/午/晚报生成规则

### 1. 标题与时间判定
根据生成时刻的本地时间决定标题及文件名后缀：
- **00:00 - 12:00**：AI 开发者早报
- **12:00 - 14:00**：AI 开发者午报
- **14:00 之后**：AI 开发者晚报

### 2. 存储规范 (重要)
- **存储位置**：项目根目录下的 `.x-follow-report/report-outputs/` 目录。
- **目录结构**：`.x-follow-report/report-outputs/YYYY-MM/DD/HHMMSS-早|午|晚报.md`
- **写入方式**：使用 `write_file` 写入。**严禁**生成 `x-follow-reports/` 目录或逐条推文的 `.md` 文件。

### 3. 报告模板

最终 Markdown 必须使用以下结构：

```markdown
# AI 开发者早报|午报|晚报

生成时间：YYYY-MM-DD HH:mm:ss
来源：X 关注时间线

## 今日要点

- 要点一
- 要点二

## 资讯

### 具体资讯标题

正文内容，说明该动态的具体内容和影响。

相关推文：
- 账号名: https://x.com/...
```

模板要求：
- 顶部字段只保留 `生成时间`、`来源`。
- `今日要点` 使用 3-6 条项目符号，概括当天最重要的产品、模型、工具、生态或行业变化。
- `资讯` 下每条动态使用三级标题 `###`，标题必须包含具体主体和动作。
- 每条资讯正文后保留 `相关推文：` 和来源链接；如果多条推文属于同一事件，合并在同一个资讯条目下。
- 不使用额外的二级栏目分组；除 `今日要点` 和 `资讯` 外，不新增其他 `##` 标题。

### 4. 资讯写作规则

- 不需要 `OPENAI_API_KEY`，也不从脚本调用任何大模型 API。
- 脚本只导出素材，报告正文由当前执行环境撰写；没有兜底 Markdown 输出。
- 所有说明性文字使用中文；产品名、账号、模型名、URL 可保留原文。
- 每条资讯必须先翻译或改写成中文，再写入标题和正文；禁止直接复制素材中的 `text` 字段。英文推文只能作为理解依据，不能作为资讯正文输出。
- 每条资讯标题必须包含具体主体和动作，让读者一眼看出发生了什么。
- 摘要必须说明该动态的具体内容，不允许使用“开发者社区信号”“产品发布与关键更新”“技术洞察与社区热议”等泛化表达。
- 不设置资讯条数上限；只过滤明显无关噪声。
- 素材中提到具体 AI 模型或产品的使用额度、调用次数或速率限制已重置、即将重置，或平台补发重置机会时，即使推文简短、互动少，也要纳入 `资讯`。同一事件合并并附原推链接。写清来源明确给出的适用套餐或账号范围、重置时间及是否需要手动领取。社区反馈按实际观察范围表述，未知细节不要推断。影响面广或有明确操作时限时，优先列入 `今日要点`。
- 不再生成独立的“新工具/资源”栏目。工具、项目、链接都按普通资讯条目处理。

执行日报时优先使用：

```bash
PROJECT_ROOT="$(git rev-parse --show-toplevel)"
RUN_DIR="$(mktemp -d "${TMPDIR:-/tmp}/x-follow-report.XXXXXX")"
trap 'rm -rf "$RUN_DIR"' EXIT

bun --env-file="$PROJECT_ROOT/.env" \
  "$PROJECT_ROOT/.agents/skills/x-follow-report/scripts/main.ts" \
  --timeline following --max-items 200 --lookback-hours 24 \
  --accept-danger --materials-file "$RUN_DIR/materials.json"
```

然后读取 `$RUN_DIR/materials.json`，将报告写入其中的 `outputPath`。后续质量检查和发布步骤都使用同一个报告路径。

写入后执行：

```bash
bun report-quality.ts --report <报告路径>
```


## 失败处理
- `401`：提示刷新 Token。
- `429` 或后续分页抓取失败：停止继续抓取；如果已有推文，导出已有素材并在 `errors` 中记录失败原因；如果没有任何推文则报错。
- 响应结构变化：说明解析失败，不编造数据。

## 飞书推送

如果用户要求将报告发送到飞书群，使用 `feishu-sender` skill（`.agents/skills/feishu-sender/`）。
