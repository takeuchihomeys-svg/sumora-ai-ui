// npx tsx scripts/lib/__tests__/aix-layer-cross.test.ts
// 2026-12-25 作業員W1（#1727・統括役「aix-miss-layer と aix-root-layer を1つにする」）: AIX の外れの2つの層分けを番ごとに突き合わせる（作り物の行だけ・DB なし・LLM なし）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { crossTable, checkCross, topGaps, pickMiss, pickRoot, pairKindOf, crossWriterOf, SAME_MEANING, H_ROWS, ROOT_COLS, type MissMarkJ, type RootMarkJ } from "../aix-layer-cross";
import { AIX_LAYERS } from "../aix-root-layer";
import { MISS_NET_ORDER } from "../../../app/lib/aix-miss-layer";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, info?: unknown) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`, info ?? ""); } };
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// ── 1. 名前の点検（2つの網の名前が変わったら止める）
t("根本の層の名前は全部 SAME_MEANING にあり、余りも無い", AIX_LAYERS.every((l) => l in SAME_MEANING) && Object.keys(SAME_MEANING).length === AIX_LAYERS.length);
t("H の行は網の8つ＋unknown", eq([...H_ROWS].sort(), [...MISS_NET_ORDER, "unknown"].sort()));
{
  const seen = new Map<string, number>();
  for (const xs of Object.values(SAME_MEANING)) for (const h of xs) seen.set(h, (seen.get(h) ?? 0) + 1);
  t("H の8つはどれもちょうど1つの根本の層と組（重ならない・抜けない）", MISS_NET_ORDER.every((h) => seen.get(h) === 1) && !seen.has("unknown"), [...seen]);
}
t("根本の列は層6つ＋外れでない＋窓の外", ROOT_COLS.length === AIX_LAYERS.length + 2 && AIX_LAYERS.every((l) => (ROOT_COLS as readonly string[]).includes(l)));
t("同じ意味の組の芯: 時間切れ（H8）は読めていない＝material・決め打ち（H6）＝override・印の揺れ（H7）＝staff_only", pairKindOf("material", "H8") === "合う" && pairKindOf("override", "H6") === "合う" && pairKindOf("staff_only", "H7") === "合う" && pairKindOf("read", "H8") === "食い違い");
t("組の種類: read と H3 は合う・read と H2 は食い違い・old_data は組なし", pairKindOf("read", "H3") === "合う" && pairKindOf("read", "H2") === "食い違い" && pairKindOf("old_data", "H5") === "組なし" && pairKindOf("screen", "H1") === "組なし");

// ── 2. 書き手（2つの網の名前を1つに）
t("書き手の名前を寄せる", crossWriterOf("takeuchi") === "竹内さん" && crossWriterOf("employee") === "従業員" && crossWriterOf("unknown") === "不明" && crossWriterOf("竹内さん") === "竹内さん" && crossWriterOf(null) === "不明" && crossWriterOf("x") === "不明");

// ── 3. 使う欄だけを取る（本文・名前の欄が混ざっていても持たない）
t("H の行は id・書き手・原因・どう外れたかだけ", eq(pickMiss({ id: "12", writer: "竹内さん", cause: "H3", direction: "same_dest", text: "本文", name: "名前", hits: [1] }), { id: 12, writer: "竹内さん", cause: "H3", direction: "same_dest" }));
t("id が数でない行は捨てる", pickMiss({ id: "x", cause: "H1" }) === null && pickRoot({ cause: "H1" }) === null);
t("根本の行は決まった欄だけ", eq(pickRoot({ id: 5, writer: "takeuchi", av: "other", inScope: true, match: false, layer: "read", key: "read:a-to-b", body: "本文" }), { id: 5, writer: "takeuchi", av: "other", inScope: true, match: false, layer: "read", key: "read:a-to-b" }));
t("真偽でない inScope・match は 外・不明", eq(pickRoot({ id: 6, inScope: "yes", match: "no" }), { id: 6, writer: "unknown", av: null, inScope: false, match: null, layer: null, key: null }));

// ── 4. 突き合わせ（作り物の行）
const miss: MissMarkJ[] = [
  { id: 1, writer: "竹内さん", cause: "H2", direction: "unknown" },   // 根本 material → 合う
  { id: 2, writer: "竹内さん", cause: "H3", direction: "same_dest" }, // 根本 read → 合う
  { id: 3, writer: "竹内さん", cause: "H2", direction: "unknown" },   // 根本 read → 食い違い（read>H2）
  { id: 4, writer: "竹内さん", cause: "H5", direction: "same_dest" }, // 根本 old_data → 組なし
  { id: 5, writer: "従業員", cause: "H6", direction: "other_dest" },  // 根本 override → 合う
  { id: 6, writer: "竹内さん", cause: "unknown", direction: null },   // 根本の窓に無い → 窓の外
  { id: 7, writer: "竹内さん", cause: "H9x", direction: null },       // 知らない名前 → unknown・根本に層なし → 外れでない
  { id: 10, writer: "竹内さん", cause: "H1", direction: null },       // 根本の書き手が従業員（書き手の違い 1）
];
const root: RootMarkJ[] = [
  { id: 1, writer: "takeuchi", av: "other", inScope: true, match: false, layer: "material", key: "material:no_read" },
  { id: 2, writer: "takeuchi", av: "other", inScope: true, match: false, layer: "read", key: "read:a-to-b" },
  { id: 3, writer: "takeuchi", av: "not_pressed", inScope: true, match: false, layer: "read", key: "read:a-to-reply" },
  { id: 4, writer: "takeuchi", av: "unexpected", inScope: true, match: false, layer: "old_data", key: "old:x" },
  { id: 5, writer: "employee", av: "other", inScope: true, match: false, layer: "override", key: "B07" },
  { id: 7, writer: "takeuchi", av: "other", inScope: false, match: null, layer: null, key: null },
  { id: 8, writer: "takeuchi", av: "other", inScope: true, match: false, layer: "read", key: "read:c-to-d" },   // 根本の網だけの外れ
  { id: 9, writer: "takeuchi", av: "same", inScope: true, match: true, layer: null, key: null },                // 合う＝数えない
  { id: 10, writer: "employee", av: "other", inScope: true, match: false, layer: "read", key: "read:e-to-f" },
  { id: 11, writer: "takeuchi", av: "other", inScope: false, match: false, layer: "staff_only", key: "staff_only:ack_late" }, // 分母の外＝根本だけの外れに数えない
];
const tk = crossTable(miss, root, "竹内さん");
t("竹内さん: H の行 7・根本の窓にある 6", tk.missN === 7 && tk.joined === 6, tk);
t("竹内さん: 升（H2×material・H3×read・H2×read・H5×old_data・unknown×窓の外・unknown×外れでない・H1×read）",
  tk.cells.H2.material === 1 && tk.cells.H3.read === 1 && tk.cells.H2.read === 1 && tk.cells.H5.old_data === 1 && tk.cells.unknown["窓の外"] === 1 && tk.cells.unknown["外れでない"] === 1 && tk.cells.H1.read === 1, tk.cells);
t("竹内さん: 組 合う 3・食い違い 1・組なし 1", eq(tk.pair, { 合う: 3, 食い違い: 1, 組なし: 1 }), tk.pair);
t("竹内さん: 例は食い違い・組なしの組だけ（見張りの行 id）", eq(tk.examples, { "read>H2": [3], "old_data>H5": [4] }), tk.examples);
t("竹内さん: 根本の網だけの外れは read 1（合う行・分母の外は数えない）", eq(tk.rootOnly, { read: 1 }), tk.rootOnly);
t("書き手が2つの網で違う番を数える（H は竹内さん・根本は従業員）", tk.writerDiff === 1);
const em = crossTable(miss, root, "従業員");
t("従業員: H の行 1・合う 1・根本だけの外れは無い（id 10 は H の行にある）", em.missN === 1 && em.joined === 1 && em.pair.合う === 1 && eq(em.rootOnly, {}), em);
const al = crossTable(miss, root, "all");
t("全部: H の行 8・突き合わせた 7", al.missN === 8 && al.joined === 7);
t("自己点検: 3つの表とも問題なし", [tk, em, al].every((x) => checkCross(x).length === 0), [tk, em, al].map(checkCross));
t("食い違いの多い組を出す（合う組は出さない）", eq(topGaps(tk).map((g) => `${g.pair}:${g.kind}:${g.n}`), ["old_data>H5:組なし:1", "read>H2:食い違い:1"]), topGaps(tk));
{
  const more = crossTable([...miss, { id: 30, writer: "竹内さん", cause: "H2", direction: null }, { id: 31, writer: "竹内さん", cause: "H2", direction: null }],
    [...root, { id: 30, writer: "takeuchi", av: "other", inScope: true, match: false, layer: "read", key: "k" }, { id: 31, writer: "takeuchi", av: "other", inScope: true, match: false, layer: "read", key: "k" }], "竹内さん", 2);
  t("例の数の上限", eq(more.examples["read>H2"], [3, 30]));
  t("食い違いの多い組は数の多い順（read>H2 3 → old_data>H5 1）", eq(topGaps(more).map((g) => `${g.pair}:${g.n}`), ["read>H2:3", "old_data>H5:1"]), topGaps(more));
}

// ── 5. 自己点検が壊れた表を止める
{
  // 升の計だけが合わない表（ほかの2つの式は合うように突き合わせた数と組も1つ足す）
  const p = checkCross({ ...tk, missN: tk.missN + 1, joined: tk.joined + 1, pair: { ...tk.pair, 合う: tk.pair.合う + 1 } });
  t("自己点検: H の行の数が升と合わない表を止める（その1つだけ）", p.length === 1 && p[0].startsWith("升の計"), p);
}
t("自己点検: 突き合わせた数が合わない表を止める", checkCross({ ...tk, joined: tk.joined - 1 }).length > 0);
t("自己点検: 組の数が合わない表を止める", checkCross({ ...tk, pair: { ...tk.pair, 合う: tk.pair.合う + 1 } }).length > 0);
t("自己点検: 例の鍵の形が違う表を止める", checkCross({ ...tk, examples: { "read>本文": [1] } }).length > 0);

// ── 6. 台本の形（DB なし・2つの JSONL だけ・止めた・書かない）
const src = readFileSync(join(__dirname, "..", "..", "aix-layer-cross.ts"), "utf8");
t("台本は DB を使わない", !/supabase|createClient|fetch\(/.test(src));
t("台本は2つの JSONL を pickMiss・pickRoot だけで読む", /readJsonl\(arg\("miss"\), "miss", pickMiss\)/.test(src) && /readJsonl\(arg\("root"\), "root", pickRoot\)/.test(src));
t("読めない・形の違う行は 止めた: と exit 1", /止めた: \$\{m\}/.test(src) && /process\.exit\(1\)/.test(src) && /読めない行/.test(src));
t("台本は何も書かない", !/writeFileSync|appendFileSync|\.insert\(|\.upsert\(/.test(src));

// ── 7. 2つの網の --json（行 id・本文なし・書く物は変えない）
const ml = readFileSync(join(__dirname, "..", "..", "aix-miss-layers.ts"), "utf8");
t("aix-miss-layers --json は見張りの行 id を書く", /rows\.push\(\{ id: Number\(t\.id\),/.test(ml) && /JSON\.stringify\(\{ id: r\.id, conv: r\.conv,/.test(ml));
const rt = readFileSync(join(__dirname, "..", "..", "audit-aix-takeuchi-root.ts"), "utf8");
const jl = rt.split(/\r?\n/).find((l) => l.includes("JSON.stringify({ id: t.id")) ?? "";
const keys = (jl.match(/JSON\.stringify\(\{ (.*?) \}\)\)/)?.[1] ?? "").split(/, (?=[A-Za-z]+: )/).map((kv) => kv.split(":")[0].trim());
t("audit-aix-takeuchi-root --json は決まった欄だけ（本文・顧客の欄なし・会話は頭8字）", eq(keys, ["id", "conv", "at", "writer", "av", "inScope", "match", "pickerMatch", "layer", "key"]) && /conv: t\.conv\.slice\(0, 8\)/.test(jl), keys);
t("--json は --write と別（quality_daily は --write の時だけ）", /const jsonOut = arg\("json"\);/.test(rt) && /if \(flag\("write"\)\) \{/.test(rt));
{
  const gate = rt.indexOf("昼（JST"), js = rt.indexOf('const jsonOut = arg("json")');
  t("--json も昼の門の後（夜だけ読む）", gate > 0 && js > gate);
}

console.log(`\naix-layer-cross: ${pass} OK / ${fail} NG`);
assert.equal(fail, 0);
