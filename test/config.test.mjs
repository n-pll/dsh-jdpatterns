// dsh-jdpatterns — 配置固定在 DSH_HOME/jdpatterns/config.json，不随插件包目录变化。
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const PLUGIN_DIR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

test("plugin reads config from DSH_HOME/jdpatterns/config.json", async (t) => {
  const home = await mkdtemp(path.join(os.tmpdir(), "jdpatterns-home-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  await mkdir(path.join(home, "jdpatterns"), { recursive: true });
  await writeFile(path.join(home, "jdpatterns", "config.json"), JSON.stringify({
    gateEnabled: false,
    languages: { java: { remoteUrl: "", localPath: "/tmp/config-sentinel", indexFile: "PATTERNS.zh.md", gate: false } },
  }));
  const script = `
    import * as plugin from "./lib/index.js";
    const routes = new Map();
    const ctx = {
      systemPrompt: { section: () => () => {} },
      tools: { register: () => () => {} },
      webServer: { register: (r) => { routes.set(r.path, r); return () => {}; } },
      fs: { resolve: async (v) => String(v), contains: () => true },
      on: () => () => {},
      effect: (fn) => { fn(); },
    };
    plugin.apply(ctx);
    const handler = routes.get("/api/jdpatterns/config").handler;
    const res = {
      statusCode: 0, headers: {}, body: "",
      setHeader(k, v) { this.headers[k] = v; },
      writeHead(code, headers) { this.statusCode = code; Object.assign(this.headers, headers || {}); },
      end(chunk) { if (chunk) this.body += chunk; },
    };
    await handler({ method: "GET", url: "/api/jdpatterns/config", on() {}, destroy() {} }, res);
    console.log(JSON.stringify(JSON.parse(res.body)));
  `;
  const result = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    cwd: PLUGIN_DIR,
    env: { ...process.env, DSH_HOME: home },
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  const payload = JSON.parse(result.stdout.trim().split("\n").at(-1));
  assert.equal(payload.config.gateEnabled, false);
  assert.equal(payload.config.languages.java.localPath, "/tmp/config-sentinel");
});
