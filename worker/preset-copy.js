export const PRESET_BANK_MAX_LEN = 30000;
export const PRESET_COMMENT_MAX_LEN = 120;

const KIND_LABELS = {
  flash: "闪电池",
  normal: "常规池",
  tea: "茶叶蛋池",
};

const UNSAFE_COMMENT_RE = /https?:\/\/\S+|[\w.+-]+@[\w.-]+|\d{12,}|@[\w.-]+/i;
const PLACEHOLDER_RE =
  /%(?:name|model|pool|kind|s)(?![a-zA-Z0-9])|\{(?:name|蛋妈|model|模型|pool|场次|kind|池型)\}/gi;

export function cleanPresetVar(value, fallback = "") {
  const s = String(value || "")
    .replace(/https?:\/\/\S+|[\w.+-]+@[\w.-]+|\d{12,}/gi, "")
    .replace(/@+/g, "")
    .replace(/[\x00-\x1f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return s || fallback;
}

export function normalizePresetBankText(raw) {
  return String(raw || "")
    .replace(/\r\n?/g, "\n")
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, " ");
}

export function parsePresetBank(raw) {
  const seen = new Set();
  const lines = [];
  for (const part of normalizePresetBankText(raw).split("\n")) {
    const clean = part.replace(/\s+/g, " ").trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    lines.push(clean);
  }
  return lines;
}

export function inspectPresetBank(raw) {
  const lines = [];
  const warnings = [];
  const seen = new Set();
  const rawLines = normalizePresetBankText(raw).split("\n");
  rawLines.forEach((part, idx) => {
    const clean = part.replace(/\s+/g, " ").trim();
    if (!clean) return;
    if (seen.has(clean)) {
      warnings.push(`第 ${idx + 1} 行重复`);
      return;
    }
    seen.add(clean);
    lines.push(clean);
    if (clean.length > PRESET_COMMENT_MAX_LEN) {
      warnings.push(`第 ${idx + 1} 行超 ${PRESET_COMMENT_MAX_LEN} 字（${clean.length} 字）`);
    }
    if (UNSAFE_COMMENT_RE.test(clean)) {
      warnings.push(`第 ${idx + 1} 行含链接、@ 或长号码，无法发出`);
    }
  });
  return { lines, warnings };
}

export function resolvePresetContext(pool = {}) {
  const rawAlias = String(pool.alias || "").trim();
  const donorRaw = !rawAlias || rawAlias === "社区赠蛋" ? "蛋妈妈" : rawAlias;
  const donor = cleanPresetVar(donorRaw, "蛋妈妈");

  let modelsList = [];
  if (Array.isArray(pool.modelItems) && pool.modelItems.length) {
    modelsList = pool.modelItems.map((m) => m?.model).filter(Boolean);
  } else if (Array.isArray(pool.modelTags) && pool.modelTags.length) {
    modelsList = pool.modelTags.filter(Boolean);
  }
  const model = cleanPresetVar(modelsList.join("/"), "好蛋");

  const rawPoolTitle =
    pool.baseTitle || String(pool.title || "").split(" · ")[0] || pool.title;
  const poolName = cleanPresetVar(rawPoolTitle, "本场");
  const kind = KIND_LABELS[pool.kind] || "奖池";

  return { donor, model, poolName, kind };
}

export function renderPresetCopy(template, pool = {}) {
  const ctx = resolvePresetContext(pool);
  return String(template || "")
    .replace(PLACEHOLDER_RE, (match) => {
      const key = match.toLowerCase();
      if (
        key === "%name" ||
        key === "%s" ||
        key === "{name}" ||
        key === "{蛋妈}"
      )
        return ctx.donor;
      if (key === "%model" || key === "{model}" || key === "{模型}")
        return ctx.model;
      if (key === "%pool" || key === "{pool}" || key === "{场次}")
        return ctx.poolName;
      if (key === "%kind" || key === "{kind}" || key === "{池型}")
        return ctx.kind;
      return match;
    })
    .replace(/\s+/g, " ")
    .trim();
}

export function drawPresetCopies(
  lines = [],
  count = 3,
  prevIndices = [],
  rand = Math.random,
) {
  const n = Array.isArray(lines) ? lines.length : 0;
  if (!n || count <= 0) return { items: [], indices: [] };

  const shuffle = (arr) => {
    const out = arr.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };

  const want = Math.min(count, n);
  const allIndices = Array.from({ length: n }, (_, i) => i);
  if (n <= want) {
    const picked = shuffle(allIndices);
    return { items: picked.map((i) => lines[i]), indices: picked };
  }

  const prevSet = new Set(
    (Array.isArray(prevIndices) ? prevIndices : []).filter(
      (i) => Number.isInteger(i) && i >= 0 && i < n,
    ),
  );
  const fresh = shuffle(allIndices.filter((i) => !prevSet.has(i)));
  const stale = shuffle(allIndices.filter((i) => prevSet.has(i)));
  const picked = [...fresh, ...stale].slice(0, want);
  return { items: picked.map((i) => lines[i]), indices: picked };
}
