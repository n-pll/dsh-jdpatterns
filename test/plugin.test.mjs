// dsh-jdpatterns — 插件全链路单测：mock ctx 驱动真实 apply()，
// 覆盖工具注册、路由、硬闸门放行/拦截、读时提醒 source kind、query 归一化、取消信号。
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve as pathResolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import * as plugin from "../lib/index.js";

const PLUGIN_DIR = dirname(dirname(fileURLToPath(import.meta.url)));
const CONFIG_PATH = join(PLUGIN_DIR, "config.json");

function configuredJavaIndex() {
  try {
    const cfg = JSON.parse(readFileSync(CONFIG_PATH, "utf8"));
    const java = cfg && cfg.languages && cfg.languages.java;
    if (!java || !java.localPath) return null;
    const indexFile = java.indexFile || "PATTERNS.zh.md";
    const indexPath = isAbsolute(indexFile) ? indexFile : join(java.localPath, indexFile);
    return existsSync(indexPath) ? indexPath : null;
  } catch {
    return null;
  }
}
const JAVA_INDEX = configuredJavaIndex();

function createHarness() {
  const tools = new Map();
  const routes = new Map();
  const hooks = new Map();
  let section = null;
  const ctx = {
    systemPrompt: { section: (value) => { section = value; return () => { section = null; }; } },
    tools: { register: (definition) => { tools.set(definition.name, definition); return () => tools.delete(definition.name); } },
    webServer: { register: (route) => { routes.set(route.path, route); return () => routes.delete(route.path); } },
    fs: {
      resolve: async (value) => pathResolve(String(value)),
      contains: (parent, child) => child === parent || child.startsWith(parent + sep),
    },
    on: (event, handler) => { hooks.set(event, handler); return () => hooks.delete(event); },
    effect: (fn) => { const dispose = fn(); return () => { try { dispose && dispose(); } catch { /* noop */ } }; },
  };
  plugin.apply(ctx);
  return { tools, routes, hooks, section: () => section };
}

function execOf(signal) {
  return { signal: signal || new AbortController().signal };
}

function callRoute(handler, { method = "GET", url = "/" } = {}) {
  return new Promise((resolvePromise, rejectPromise) => {
    const res = {
      statusCode: 0,
      headers: {},
      body: "",
      setHeader(name, value) { this.headers[name] = value; },
      writeHead(code, headers) { this.statusCode = code; Object.assign(this.headers, headers || {}); return this; },
      end(chunk) { if (chunk) this.body += chunk; resolvePromise({ status: this.statusCode, headers: this.headers, body: this.body }); },
    };
    Promise.resolve(handler({ method, url, on() {}, destroy() {} }, res)).catch(rejectPromise);
  });
}

test("apply：注册 3 个工具、4 条路由与系统提示节", () => {
  const h = createHarness();
  assert.deepEqual([...h.tools.keys()].sort(), ["jdpatterns_catalog", "jdpatterns_read", "jdpatterns_update"]);
  assert.deepEqual([...h.routes.keys()].sort(), [
    "/api/jdpatterns/config",
    "/api/jdpatterns/gate",
    "/api/jdpatterns/pull",
    "/api/jdpatterns/status",
  ]);
  const text = h.section().text();
  assert.match(text, /设计模式参考库/);
  assert.match(text, /硬闸门/);
  // defineTool 在 args 校验通过后才回调 isConcurrencySafe，故按真实调用形态传参。
  assert.equal(h.tools.get("jdpatterns_catalog").isConcurrencySafe({}), true);
  assert.equal(h.tools.get("jdpatterns_read").isConcurrencySafe({ module: "template-method" }), true);
  assert.equal(h.tools.get("jdpatterns_read").isConcurrencySafe({}), false);
});

test("硬闸门：参考仓库外的 .java 写入被拒绝，非受控扩展名放行", async () => {
  const h = createHarness();
  const pre = h.hooks.get("tools/pre-execute");
  const deny = await pre({ name: "edit", arguments: { file_path: "/tmp/outside/Some.java" }, agent: { id: "gate-deny-agent" } }, async () => ({ kind: "allow" }));
  assert.equal(deny.kind, "deny");
  assert.match(deny.reason, /尚未查阅设计模式参考库/);

  const allowJs = await pre({ name: "edit", arguments: { file_path: "/tmp/outside/Some.js" }, agent: { id: "gate-deny-agent" } }, async () => ({ kind: "allow" }));
  assert.equal(allowJs.kind, "allow");

  const noAgent = await pre({ name: "edit", arguments: { file_path: "/tmp/outside/Some.java" } }, async () => ({ kind: "allow" }));
  assert.equal(noAgent.kind, "allow");
});

test("硬闸门：catalog 成功后同一 agent 放行", async () => {
  const h = createHarness();
  const pre = h.hooks.get("tools/pre-execute");
  const post = h.hooks.get("tools/post-execute");
  const agent = { id: "gate-release-agent" };
  const before = await pre({ name: "edit", arguments: { file_path: "/tmp/outside/X.java" }, agent }, async () => ({ kind: "allow" }));
  assert.equal(before.kind, "deny");

  const released = await post(
    { name: "jdpatterns_catalog", agent },
    { isError: false, content: [{ type: "text", text: "ok" }], value: { count: 1 } },
    async () => ({ kind: "accept" }),
  );
  assert.equal(released.kind, "accept");

  const after = await pre({ name: "edit", arguments: { file_path: "/tmp/outside/X.java" }, agent }, async () => ({ kind: "allow" }));
  assert.equal(after.kind, "allow");
});

test("读时提醒：source 为生产者自有 kind（session format v4 准入）", async () => {
  const h = createHarness();
  const post = h.hooks.get("tools/post-execute");
  const decision = await post(
    { name: "read", agent: { id: "gate-remind-agent" }, arguments: { file_path: "/tmp/outside/Foo.java" } },
    { isError: false, content: [{ type: "text", text: "source" }] },
    async () => ({ kind: "accept" }),
  );
  assert.equal(decision.kind, "accept");
  const contexts = decision.additionalContexts || [];
  assert.equal(contexts.length, 1);
  assert.equal(contexts[0].source.kind, "plugin:dsh-jdpatterns");
  assert.equal(contexts[0].source.form, "notice");
  assert.match(contexts[0].content[0].text, /设计模式参考库/);
});

test("catalog：空格 query 命中连字符模块（真实索引，缺失则跳过）", { skip: !JAVA_INDEX }, async () => {
  const h = createHarness();
  const catalog = h.tools.get("jdpatterns_catalog");
  const bySpace = await catalog.execute({ query: "template method" }, execOf());
  assert.equal(bySpace.count, 1);
  assert.equal(bySpace.patterns[0].module, "template-method");

  const byHyphen = await catalog.execute({ query: "template-method" }, execOf());
  assert.equal(byHyphen.count, 1);

  const byChinese = await catalog.execute({ query: "模板方法" }, execOf());
  assert.equal(byChinese.count, 1);

  const byCategoryWord = await catalog.execute({ query: "行为型" }, execOf());
  assert.ok(byCategoryWord.count > 0);
  assert.ok(byCategoryWord.patterns.every((p) => p.category.includes("行为型")));

  const all = await catalog.execute({}, execOf());
  assert.equal(all.count, 189);
});

test("取消信号：execute 观察到 aborted 立即中止", async () => {
  const h = createHarness();
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    h.tools.get("jdpatterns_catalog").execute({}, execOf(controller.signal)),
    (err) => err && err.name === "AbortError",
  );
});

test("HTTP：status / gate 路由返回结构化 JSON", async () => {
  const h = createHarness();
  const status = await callRoute(h.routes.get("/api/jdpatterns/status").handler, { method: "GET", url: "/api/jdpatterns/status" });
  assert.equal(status.status, 200);
  const parsed = JSON.parse(status.body);
  assert.equal(typeof parsed.gateEnabled, "boolean");
  assert.ok(Array.isArray(parsed.statuses));

  const gate = await callRoute(h.routes.get("/api/jdpatterns/gate").handler, { method: "GET", url: "/api/jdpatterns/gate" });
  assert.equal(gate.status, 200);
  assert.equal(typeof JSON.parse(gate.body).gateEnabled, "boolean");
});
