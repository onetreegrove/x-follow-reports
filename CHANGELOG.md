## 0.4.0 - 2026-12-19

### Features
- Add the X Follow workflow for collecting timeline posts, preparing Chinese reports, checking their quality, and optionally publishing reports or sending highlights to Feishu.
- Check report structure, Chinese summaries, and source links before publishing. Validate the actual destinations of official links and detect repeated tweets across mixed source sections.
- Include short AI product quota reset announcements, including posts that mix Chinese and English.

### Fixes
- Discover timeline queries from the signed-in X client and record the end of the collection period after fetching posts.
- Preserve existing reports under `web/` when the workspace has no report directory. Use the project root for new workspace installations.
- Add configurable timeouts for X, report uploads, and Feishu requests. Save the published report URL atomically.
- Update and lock the web service dependencies.

### Testing
- Isolate server reporter tests from local `.env` settings and run the Bun and Vitest suites separately.

## 0.3.1 - 2026-07-07

### Fixes
- Improve tweet source links in the web report reader by replacing raw X/Twitter URLs with readable "查看原文" link text while preserving the original target URL.
- Tune the tweet source link typography so it fits the report reader's visual hierarchy.

### Documentation
- Document the repository release process for version bumps, changelog updates, annotated tags, and automated GitHub Release publishing.

## 0.3.0 - 2026-05-29

### Features
- Improve report reader user experience with an interactive Table of Contents (TOC), enhanced scrollbars, and improved responsive styling.
- Add a custom favicon (`.ico` and `.svg`) to the web browser interface.

### Documentation
- Add comprehensive web UI interaction optimization plan and design documentation.

## 0.2.0 - 2026-05-23

### Features
- Add theme switching to the report browser with system, light, and dark preferences.
- Improve report browser interactions with clearer sidebar behavior, selection syncing, and reading states.

### Fixes
- Remove low-value report search and kind filters from the report toolbar.
- Improve report publishing workflows for Feishu, server reporting, and X follow report automation.
