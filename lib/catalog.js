// dsh-jdpatterns — 纯函数核心（无 DSH host 依赖，可独立单测）
// 职责：目录索引解析、query 归一化匹配、硬闸门扩展名判定。
// 铁律：本文件零 I/O、零全局状态、只导出纯函数与常量，便于 node --test 直接覆盖。

const SKIP_MODULE_DIRS = new Set(["etc", "src", "lib", "docs"]);
const SKIP_SECTION_RE = /license|contribut|contributors/i;

// 硬闸门受控扩展名：按语言标签映射受拦截的源码后缀；未列出的语言按扩展名 .<lang> 兜底
export const GATE_EXT_BY_LANG = {
  java: [".java"], kotlin: [".kt"], scala: [".scala"],
  python: [".py"], javascript: [".js", ".jsx", ".mjs"], typescript: [".ts", ".tsx"],
  go: [".go"], rust: [".rs"], c: [".c"], cpp: [".cpp", ".cc"], csharp: [".cs"],
};

// ---------- 目录索引解析（通用 markdown 索引：## 分类标题 + [名称](./模块目录) 链接） ----------

export function parseIndexMarkdown(text) {
  const patterns = [];
  const seen = new Set();
  let category = null;
  for (const line of String(text ?? "").split(/\r?\n/)) {
    const heading = /^##\s+(.+?)\s*$/.exec(line);
    if (heading) {
      const title = heading[1].trim();
      if (SKIP_SECTION_RE.test(title)) { category = null; continue; }
      category = title.replace(/\s*[（(]\s*\d+\s*[)）]\s*$/, "").trim();
      continue;
    }
    if (!category) continue;
    const linkRe = /\[([^\]]+)\]\((?:\.\/)?([^)#\s]+?)\/?(?:#[^)]*)?\)/g;
    let m;
    while ((m = linkRe.exec(line)) !== null) {
      const label = m[1].trim();
      const mod = m[2].trim();
      if (!label || !mod) continue;
      if (SKIP_MODULE_DIRS.has(mod.toLowerCase())) continue;
      if (/\.(?:png|jpe?g|gif|svg|pdf|zip)$/i.test(mod)) continue;
      if (seen.has(mod)) continue;
      seen.add(mod);
      patterns.push({ name: label, module: mod, category });
    }
  }
  return patterns;
}

// ---------- query 归一化匹配 ----------
// 历史缺陷：旧实现直接对 name/module 做 lowercase 子串匹配，
// 于是 "template method"（空格）永远匹配不到索引里的 "template-method"（连字符）：
// 189 个模式里 129 个模块名是多词连字符形态，自然英语查询一律 0 命中。
// 归一化把 空格 / 下划线 / 连字符 / 斜杠 / camelCase 边界 统一成 "-"，
// 并额外支持「全 token 命中」，因此 "template method"、"template_method"、
// "TemplateMethod"、"模板方法"、"行为型" 都能命中同一条目。

export function normalizeQueryText(raw) {
  const spaced = String(raw ?? "").replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, "$1 $2");
  const tokens = spaced.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  return { tokens, joined: tokens.join("-") };
}

/** 单条模式是否命中 query（name / module / category 三个字段都参与）。 */
export function matchesQuery(pattern, query) {
  const q = normalizeQueryText(query);
  if (q.tokens.length === 0) return true; // 纯符号查询不构成过滤条件
  const fields = [pattern && pattern.name, pattern && pattern.module, pattern && pattern.category]
    .map((v) => normalizeQueryText(v).joined)
    .filter(Boolean);
  const haystack = fields.join("-");
  if (haystack.includes(q.joined)) return true;
  return q.tokens.every((token) => haystack.includes(token));
}

/** 按 query + category 过滤模式目录（顺序与旧实现一致：先分类、后关键词）。 */
export function filterPatterns(patterns, options = {}) {
  const list = Array.isArray(patterns) ? patterns : [];
  const category = typeof options.category === "string" ? options.category.trim().toLowerCase() : "";
  const query = typeof options.query === "string" ? options.query.trim() : "";
  return list.filter((p) => {
    if (category && !String((p && p.category) || "").toLowerCase().includes(category)) return false;
    if (query && !matchesQuery(p, query)) return false;
    return true;
  });
}

// ---------- 硬闸门扩展名判定 ----------

/** 某语言的闸门受控扩展名；未列出的语言按 .<lang> 兜底。 */
export function gateExtsForLang(lang) {
  return GATE_EXT_BY_LANG[lang] || ["." + lang];
}

/** 判断文件扩展名是否落在某语言闸门的受控集合内。 */
export function gateMatchesLang(rawPath, lang) {
  const lower = String(rawPath).toLowerCase();
  return gateExtsForLang(lang).some((e) => lower.endsWith(e.toLowerCase()));
}

/** 找出当前路径命中哪些已配置且开启闸门的语言。 */
export function matchedGatedLanguages(rawPath, cfg) {
  const hits = [];
  const languages = (cfg && cfg.languages) || {};
  for (const [lang, entry] of Object.entries(languages)) {
    if (!entry || entry.gate === false) continue;
    if (gateMatchesLang(rawPath, lang)) hits.push(lang);
  }
  return hits;
}
