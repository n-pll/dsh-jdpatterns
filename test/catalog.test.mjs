// dsh-jdpatterns — 纯函数核心单测（目录解析 / query 归一化匹配 / 闸门扩展名）
import test from "node:test";
import assert from "node:assert/strict";

import {
  GATE_EXT_BY_LANG,
  filterPatterns,
  gateExtsForLang,
  gateMatchesLang,
  matchedGatedLanguages,
  matchesQuery,
  normalizeQueryText,
  parseIndexMarkdown,
} from "../lib/catalog.js";

const FIXTURE_INDEX = [
  "# 示例目录",
  "",
  "## 创建型 Creational（11）",
  "",
  "| [抽象工厂 abstract-factory](./abstract-factory) | \`abstract-factory/\` | [工厂方法 factory-method](./factory-method) | \`factory-method/\` |",
  "",
  "## 行为型 Behavioral（28）",
  "",
  "| [模板方法 template-method](./template-method) | \`template-method/\` | [策略 strategy](./strategy) | \`strategy/\` |",
  "",
  "## License",
  "",
  "- [不应被解析](./should-be-skipped)",
  "",
].join("\n");

const TEMPLATE_PATTERN = {
  name: "模板方法 template-method",
  module: "template-method",
  category: "行为型 Behavioral",
};

test("parseIndexMarkdown: 按 ## 分类解析链接，跳过 license 段与 etc/src 目录", () => {
  const patterns = parseIndexMarkdown(FIXTURE_INDEX);
  assert.deepEqual(patterns.map((p) => p.module), [
    "abstract-factory",
    "factory-method",
    "template-method",
    "strategy",
  ]);
  assert.equal(patterns[0].category, "创建型 Creational");
  assert.equal(patterns[2].category, "行为型 Behavioral");
  assert.ok(patterns.every((p) => p.module !== "should-be-skipped"));
});

test("normalizeQueryText: 空格/下划线/连字符/camelCase 统一为连字符", () => {
  for (const input of ["template method", "template-method", "template_method", "TemplateMethod", "  TEMPLATE   METHOD  "]) {
    const normalized = normalizeQueryText(input);
    assert.deepEqual(normalized.tokens, ["template", "method"], input);
    assert.equal(normalized.joined, "template-method", input);
  }
  assert.deepEqual(normalizeQueryText("模板方法").tokens, ["模板方法"]);
  assert.deepEqual(normalizeQueryText("---").tokens, []);
});

test("matchesQuery: 空格写法必须命中连字符模块（历史缺陷回归）", () => {
  assert.equal(matchesQuery(TEMPLATE_PATTERN, "template method"), true);
  assert.equal(matchesQuery(TEMPLATE_PATTERN, "template-method"), true);
  assert.equal(matchesQuery(TEMPLATE_PATTERN, "TemplateMethod"), true);
  assert.equal(matchesQuery(TEMPLATE_PATTERN, "模板方法"), true);
  assert.equal(matchesQuery(TEMPLATE_PATTERN, "template"), true);
  assert.equal(matchesQuery(TEMPLATE_PATTERN, "method template"), true); // token 全命中，顺序无关
  assert.equal(matchesQuery(TEMPLATE_PATTERN, "行为型"), true); // 分类字段参与匹配
  assert.equal(matchesQuery(TEMPLATE_PATTERN, "behavioral"), true);
  assert.equal(matchesQuery(TEMPLATE_PATTERN, "factory method"), false);
  assert.equal(matchesQuery(TEMPLATE_PATTERN, "策略"), false);
});

test("filterPatterns: query 与 category 是 AND 关系，空 query 不过滤", () => {
  const patterns = parseIndexMarkdown(FIXTURE_INDEX);
  assert.equal(filterPatterns(patterns, {}).length, 4);
  assert.equal(filterPatterns(patterns, { query: "template method" }).length, 1);
  assert.equal(filterPatterns(patterns, { query: "factory method" }).length, 1);
  assert.equal(filterPatterns(patterns, { category: "行为型" }).length, 2);
  assert.equal(filterPatterns(patterns, { category: "行为型", query: "template method" }).length, 1);
  assert.equal(filterPatterns(patterns, { category: "创建型", query: "template method" }).length, 0);
  assert.equal(filterPatterns(patterns, { query: "!!!" }).length, 4); // 纯符号不构成过滤
});

test("gateExtsForLang / gateMatchesLang：受控扩展名与大小写", () => {
  assert.deepEqual(gateExtsForLang("java"), [".java"]);
  assert.deepEqual(gateExtsForLang("neolang"), [".neolang"]);
  assert.equal(gateMatchesLang("/a/b/Foo.java", "java"), true);
  assert.equal(gateMatchesLang("/a/b/Foo.JAVA", "java"), true);
  assert.equal(gateMatchesLang("/a/b/Foo.js", "java"), false);
  assert.equal(gateMatchesLang("/a/b/Foo.kt", "kotlin"), true);
  assert.ok(GATE_EXT_BY_LANG.typescript.includes(".tsx"));
});

test("matchedGatedLanguages：逐语言开关生效", () => {
  const cfg = {
    languages: {
      java: { localPath: "/repo", gate: true },
      kotlin: { localPath: "/repo", gate: false },
    },
  };
  assert.deepEqual(matchedGatedLanguages("/x/A.java", cfg), ["java"]);
  assert.deepEqual(matchedGatedLanguages("/x/A.kt", cfg), []);
  assert.deepEqual(matchedGatedLanguages("/x/A.ts", cfg), []);
});
