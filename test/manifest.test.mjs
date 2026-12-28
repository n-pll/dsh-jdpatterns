// 兼容性回归：engines.dsh 必须覆盖当前宿主版本（dsh 0.4 起 profile 按该字段准入，
// 不覆盖则整包被跳过），同时守住 bundle/client manifest 的关键声明。
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const PLUGIN_DIR = dirname(dirname(fileURLToPath(import.meta.url)));
const manifest = JSON.parse(readFileSync(join(PLUGIN_DIR, "package.json"), "utf8"));

test("engines.dsh 覆盖当前已安装宿主版本（兼容性准入回归）", (t) => {
  let semver;
  let hostVersion;
  try {
    semver = require("semver");
    const toolsPkg = JSON.parse(readFileSync(require.resolve("@deepseek-ai/dsh-tools/package.json"), "utf8"));
    hostVersion = toolsPkg.version;
  } catch {
    t.skip("未建立宿主包解析链接，跳过宿主版本区间校验");
    return;
  }
  const range = manifest.engines && manifest.engines.dsh;
  assert.equal(typeof range, "string");
  assert.ok(
    semver.satisfies(hostVersion, range, { includePrerelease: true }),
    `engines.dsh \"${range}\" 不覆盖宿主 ${hostVersion}`,
  );
});

test("manifest：bundle patch 与 client 声明在当前宿主可解析", () => {
  assert.equal(manifest.dsh && manifest.dsh.manifestVersion, 1);
  assert.equal(manifest.dsh.bundle && manifest.dsh.bundle.patch, "./cordis.patch.yml");
  assert.equal(manifest.dsh.client && manifest.dsh.client.platform, "web");
  for (const pkg of ["@deepseek-ai/dsh-client-locale", "@deepseek-ai/dsh-client-ui-settings"]) {
    assert.ok((manifest.dsh.client.inject || []).includes(pkg), `client.inject 缺少 ${pkg}`);
    assert.doesNotThrow(() => require.resolve(`${pkg}/package.json`));
  }
  assert.ok(existsSync(join(PLUGIN_DIR, "cordis.patch.yml")));
  const clientEntry = manifest.exports && manifest.exports["./client"];
  assert.equal(typeof clientEntry, "string");
  assert.ok(existsSync(join(PLUGIN_DIR, clientEntry)));
});

