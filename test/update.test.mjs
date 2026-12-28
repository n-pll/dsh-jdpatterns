// dsh-jdpatterns — updateRepo 回归：ff-only 优先、分叉自动 rebase、脏工作区/冲突保护。
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

import { updateRepo } from "../lib/index.js";

const INDEX = "## 行为型 Behavioral（1）\n| [模板方法 template-method](./template-method) | `template-method/` |\n";

function git(cwd, ...args) {
  return execFileSync("git", ["-c", "safe.directory=*", "-c", "core.hooksPath=/dev/null", ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

async function createFixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), "jdpatterns-update-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const remote = path.join(root, "remote.git");
  const seed = path.join(root, "seed");
  const local = path.join(root, "local");
  git(root, "init", "--bare", "-b", "master", remote);
  git(root, "clone", remote, seed);
  for (const dir of [seed]) {
    git(dir, "config", "user.email", "test@example.com");
    git(dir, "config", "user.name", "test");
  }
  await writeFile(path.join(seed, "README.md"), "base\n");
  await writeFile(path.join(seed, "PATTERNS.zh.md"), INDEX);
  git(seed, "add", ".");
  git(seed, "commit", "-m", "init");
  git(seed, "push", "origin", "master");
  git(root, "clone", remote, local);
  git(local, "config", "user.email", "test@example.com");
  git(local, "config", "user.name", "test");
  return { root, remote, seed, local };
}

function stateFor(localPath) {
  return {
    config: { gateEnabled: true, languages: { java: { remoteUrl: "", localPath, indexFile: "PATTERNS.zh.md", gate: true } } },
    catalogCache: new Map(),
  };
}

async function upstreamCommit(seed, files, message) {
  for (const [name, text] of Object.entries(files)) await writeFile(path.join(seed, name), text);
  git(seed, "add", ".");
  git(seed, "commit", "-m", message);
  git(seed, "push", "origin", "master");
}

test("updateRepo rebases local commits onto upstream when branches diverge", async (t) => {
  const { seed, local } = await createFixture(t);
  await writeFile(path.join(local, "local.txt"), "local work\n");
  git(local, "add", "local.txt");
  git(local, "commit", "-m", "local change");
  await upstreamCommit(seed, { "upstream.txt": "upstream work\n" }, "upstream change");

  const result = await updateRepo(stateFor(local), "java");
  assert.equal(result.strategy, "rebase");
  assert.equal(result.branch, "master");
  assert.equal(result.patterns, 1);
  assert.equal((await readFile(path.join(local, "local.txt"), "utf8")), "local work\n");
  assert.equal((await readFile(path.join(local, "upstream.txt"), "utf8")), "upstream work\n");
  assert.equal(git(local, "rev-list", "--count", "origin/master..HEAD"), "1");
  assert.equal(git(local, "rev-list", "--count", "HEAD..origin/master"), "0");
});

test("updateRepo refuses a dirty worktree without touching it", async (t) => {
  const { seed, local } = await createFixture(t);
  await writeFile(path.join(local, "README.md"), "dirty local edit\n");
  await upstreamCommit(seed, { "README.md": "upstream edit\n" }, "upstream readme");

  await assert.rejects(() => updateRepo(stateFor(local), "java"), /工作区有未提交改动/);
  assert.equal(await readFile(path.join(local, "README.md"), "utf8"), "dirty local edit\n");
});

test("updateRepo aborts a conflicting rebase and restores local state", async (t) => {
  const { seed, local } = await createFixture(t);
  await writeFile(path.join(local, "README.md"), "local edit\n");
  git(local, "add", "README.md");
  git(local, "commit", "-m", "local conflict");
  const before = git(local, "rev-parse", "HEAD");
  await upstreamCommit(seed, { "README.md": "upstream edit\n" }, "upstream conflict");

  await assert.rejects(() => updateRepo(stateFor(local), "java"), /自动 rebase 遇到冲突，已中止/);
  assert.equal(git(local, "rev-parse", "HEAD"), before);
  assert.equal(await readFile(path.join(local, "README.md"), "utf8"), "local edit\n");
  assert.equal(git(local, "status", "--porcelain"), "");
});
