# dsh-jdpatterns · 设计模式参考库

静态自研 DSH 插件：把本地设计模式参考仓库（java-design-patterns 等）接入 DSH——
目录检索、模块阅读（README+全源码含测试）、git 更新（优先 ff-only，分叉且工作区干净时自动 rebase 本地提交），并在执行层以硬闸门
强制「写 .java 前先查模式库」。

## 组件

- `lib/catalog.js`（纯函数核心，无 host 依赖）：索引解析 `parseIndexMarkdown`、
  query 归一化匹配 `normalizeQueryText`/`matchesQuery`/`filterPatterns`、闸门扩展名判定
  `gateExtsForLang`/`gateMatchesLang`/`matchedGatedLanguages`。可被 `node --test` 直接覆盖。
- `lib/index.js`（host 半）：inject `["systemPrompt","tools","webServer","fs"]`
  - 工具 `jdpatterns_catalog` / `jdpatterns_read` / `jdpatterns_update`（均带 `language` 参数，默认 java）
  - 只读工具声明 `isConcurrencySafe`；三者均观察 `exec.signal`（dsh 0.2.x 契约）
  - 系统提示节（order 118）：动态列出全部已配置语言 + 硬闸门规则
  - HTTP 路由 `/api/jdpatterns/{config,status,pull,gate}`
  - v3 硬闸门：`tools/pre-execute` 拦截参考仓库外的 `.java` write/edit（deny + 行动指令）；
    `tools/post-execute` 记录 catalog/read 成功后按 `exec.agent.id` 放行。
    旁路：参考仓库内写入、闸门关闭、无 agent 上下文；闸门自身异常一律 fail-open。
- `lib/client.js`（client 半）：`__ModuleLoader__.load` 自注册；设置 →「设计模式参考库」页：
  硬闸门开关（顶部）、语言二级标签 + `+` 新建自定义语言（`^[a-z][a-z0-9-]*$`，java 内置不可删）、
  每语言三可配项（开源地址/本地地址/索引文件）、仓库状态卡 + 拉取更新。
- 配置 `~/.dsh/jdpatterns/config.json`（兼容读取旧插件目录内的 `config.json`）：自管 JSON `{gateEnabled, languages:{<lang>:{remoteUrl,localPath,indexFile}}}`，
  不依赖 settings 服务（避免热重载竞态）。

## 安装

```sh
dsh plugin --profile web add github:n-pll/dsh-jdpatterns
```

重启宿主后生效。

## 测试

```bash
node --test test/*.test.mjs   # 或 npm test
```

- `test/catalog.test.mjs`：索引解析、query 归一化（空格/下划线/连字符/camelCase/中文/分类）、
  分类 AND 语义、闸门扩展名与逐语言开关。
- `test/plugin.test.mjs`：mock ctx 驱动真实 `apply()`——工具/路由/提示节注册、硬闸门
  拦截与 catalog 放行、读时提醒 source kind、真实索引查询、取消信号、HTTP 路由。
  真实索引缺失时该用例自动跳过。

## 历史

2026-08-31 首建（v1 动态版崩溃 → v2 静态多语言 → v3 硬闸门）；2026-09-02 源码丢失后按
mnemon 文档 dsh-jdpatterns-v2-f764c2bc.md + 开发范式记忆完整重建。

2026-10-19 v3.2：
- 修复 catalog query 匹配缺陷：旧实现用 `name/module.toLowerCase().includes(query)`，
  空格查询永远匹配不到连字符模块（189 个模式中 129 个是多词连字符形态）。
  现统一归一化空格/下划线/连字符/camelCase，并让 query 同时匹配分类字段；
  `template method`、`template-method`、`TemplateMethod`、`模板方法`、`行为型` 均命中。
- 适配 dsh 0.2.1-rc.2：`package.json` 增补 `dsh.manifestVersion: 1`、
  `engines.dsh: >=0.2.1-rc.2 <0.3.0`、peer 下限对齐；工具观察 `exec.signal`；
  只读工具声明 `isConcurrencySafe`；抽出纯函数核心并补齐单测。

2026-12-28 v0.4.0-rc.1.3：
- 配置迁到 `~/.dsh/jdpatterns/config.json`（仍兼容读取旧插件目录 `config.json`），Git 安装/更新不再丢失本机配置；新增 config path 回归测试，测试 19 → 20。

2026-12-28 v0.4.0-rc.1.2：
- 修复更新遇到本地提交分叉时直接失败：先尝试 `ff-only`；工作区干净且本地提交与上游分叉时自动 `rebase` 到 `origin/<branch>` 保留本地提交；有未提交改动时明确拒绝且不改文件，rebase 冲突则自动中止恢复原状。
- 新增 updateRepo 回归测试（分叉 rebase、脏工作区保护、冲突回滚），测试 16 → 19 条。

2026-12-28 v0.4.0-rc.1.1：
- 版本控制与 DSH 对齐：完整沿用 DSH 版本 `0.4.0-rc.1`，末尾 `.1` 为自身迭代后缀；
  `engines.dsh` 收紧为 `>=0.4.0-rc.1 <0.5.0-0`。

2026-12-28 v3.3：
- 适配 dsh 0.4.0-rc.1：profile 启动按 `engines.dsh` 准入，v3.2 的区间
  （最高 `0.3.x`）导致插件整包被跳过；`engines.dsh` 增补
  `>=0.4.0-rc.1 <0.5.0-0`，版本升至 3.3.0。
- 逐项复核 0.4.0-rc.1 契约未变：`defineTool` / `ctx.tools.register` /
  `tools/pre-execute`·`post-execute` waterfall / `systemPrompt.section` /
  `webServer.register(exact)` / `ctx.fs.resolve`·`contains` /
  `createUserMessage`（session format v4 生产者自有 source kind）、
  客户端 `settings.section` 槽与 `__ModuleLoader__.load` 惰性 CJS 形态；
  16 条单测在 0.4.0-rc.1 宿主包下全绿（新增 manifest 准入/client 槽注册回归）。
- 本地联调依赖链接 `~/.dsh/profiles/node_modules` 原指向已不存在的
  v24.22.2 宿主包（悬空软链，单测报 ERR_MODULE_NOT_FOUND），已改指当前
  v24.24.0 宿主 node_modules。
