// 実行: npx tsx app/lib/__tests__/brain-fresh-volatile.test.ts（決定論・LLM/DB なし）
// 2026-12-02 作業員A（BRAIN_FRESH_VOLATILE_LAST・試験の費用の見直し）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { brainFreshVolatileLastOn, splitFreshParts, freshVolatileBlocks, sameChars, FRESH_STABLE_KEYS, FRESH_PART_ORDER, freshSplitFor } from "../brain-fresh-volatile";
let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log("  OK ", name); } else { fail++; console.log("  NG ", name); } };
t("既定 off", !brainFreshVolatileLastOn({}) && brainFreshVolatileLastOn({ BRAIN_FRESH_VOLATILE_LAST: "on" }));
const parts = [{ key: "templates", text: "T1" }, { key: "status", text: "S1" }, { key: "timing", text: "TM" }, { key: "ledger", text: "L1" }, { key: "history", text: "\n\n会話履歴（…）:\nH" }];
const sp = splitFreshParts(parts);
t("変わりにくい物と毎回変わる物に分ける・それぞれの中の並びは元のまま", sp.stable === "S1L1" && sp.volatile === "T1TM\n\n会話履歴（…）:\nH");
t("字の合計が元と同じか", sameChars(parts.map((p) => p.text).join(""), sp.stable, sp.volatile) && !sameChars("x", sp.stable, sp.volatile));
const conv = [{ type: "text" as const, text: "A", cache_control: { type: "ephemeral" as const, ttl: "1h" as const } }, { type: "text" as const, text: "B", cache_control: { type: "ephemeral" as const } }];
const bl = freshVolatileBlocks({ stable: sp.stable, conv, mid: [{ type: "text", text: "P" }], volatile: sp.volatile });
t("並び: 変わりにくい物（区切り 1h）→ A → B → 引いた知見 → 毎回変わる物", bl.map((b) => b.text).join("|") === `S1L1|A|B|P|${sp.volatile}` && bl[0].cache_control?.ttl === "1h");
t("A・B の区切りは外す（区切りの数の上限の内）", bl.slice(1).every((b) => !b.cache_control));
t("変わりにくい物が空なら区切りの塊を作らない", freshVolatileBlocks({ stable: " ", conv, mid: [], volatile: "V" })[0].text === "A");
t("変わりにくい物の鍵（会話履歴・時刻・手本は入らない）", FRESH_STABLE_KEYS.has("ledger") && FRESH_STABLE_KEYS.has("sentProps") && !FRESH_STABLE_KEYS.has("history") && !FRESH_STABLE_KEYS.has("timing") && !FRESH_STABLE_KEYS.has("templates"));
// 配線: brain-core の部品の並びが buildCustomerSpecific の今回の層の並びと同じ（ずれると中身の順が変わる）
const src = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8").replace(/\r\n/g, "\n");
const tmplStart = src.indexOf("? `${cacheOrderOn ? \"\" : `${aixCatalogText}${actionRulesText}`}${d(\"templates\", templatesText)}");
const tmpl = src.slice(tmplStart, src.indexOf("会話履歴（", tmplStart));
const tmplVars = [...tmpl.matchAll(/\$\{(?:d\("[a-zA-Z]+", )?([a-zA-Z]+)\)?\}/g)].map((m) => m[1]).filter((v) => v !== "cacheOrderOn");
// 並び: テンプレートの部品の名前（aixCatalogText と actionRulesText は1つの aixCatalog）と FRESH_PART_ORDER が同じ
const tmplKeys = tmplVars.filter((v) => v !== "actionRulesText").map((v) => v.replace(/Text$/, "").replace(/BrainText$|Brain$/, "").replace(/^promiseBrain$/, "promise").replace(/BlockText$|Block$/, ""));
const norm2 = (k: string) => ({ promiseBrain: "promise", seeMoreBrain: "seeMore", customerStateBlock: "customerState", parallelSearchBrain: "parallelSearch" } as Record<string, string>)[k] ?? k;
t("並び: テンプレートと FRESH_PART_ORDER が同じ（30 部品）", tmplStart > 0 && JSON.stringify(tmplKeys.map(norm2)) === JSON.stringify([...FRESH_PART_ORDER]));
// freshSplitFor: off は null・on で分ける・字の合計が違えば null
{ const T = Object.fromEntries(FRESH_PART_ORDER.map((k) => [k, `[${k}]`])) as Record<(typeof FRESH_PART_ORDER)[number], string>;
  const text = FRESH_PART_ORDER.map((k) => T[k]).join("") + "\n\n会話履歴（…）:\nH"; const marks: Record<string, number> = {};
  t("freshSplitFor: off は null", freshSplitFor({ text, drop: new Set(), cacheOrderOn: false, t: T }, marks, null, {}) === null);
  const r = freshSplitFor({ text, drop: new Set(), cacheOrderOn: false, t: T }, marks, null, { BRAIN_FRESH_VOLATILE_LAST: "on" });
  t("freshSplitFor: on で分ける・字の合計が同じ・印", !!r && r.stable.startsWith("[aixCatalog][status]") && r.volatile.endsWith("H") && r.stable.length + r.volatile.length === text.length && marks.fresh_volatile_last === r.stable.length);
  t("freshSplitFor: 元の文と合わなければ null（安全の線）", freshSplitFor({ text, drop: new Set(), cacheOrderOn: false, t: { ...T, status: T.status + "+" } }, {}, null, { BRAIN_FRESH_VOLATILE_LAST: "on" }) === null); }
t("配線: brain-core は freshSplitFor の1つの口を呼ぶ", /\.freshSplitFor\(\{ text: customerSpecificText, drop: fsDropSet, cacheOrderOn, t: \{/.test(src));
console.log(`brain-fresh-volatile: ${pass} pass / ${fail} fail`);
if (fail) process.exitCode = 1;
