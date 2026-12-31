// app/lib/material-missing-key.ts の OTHER_REFINE_RULES・materialMissingKeyRefined の試験（台帳 #1874・2026-12-31 作業員W2・LLM 0・DB 0）
//   統括役 12/31 16時台の条件:
//     ① 文に届く道（materialBookOf → fetchSourceOf → conductor-brief の fetch 欄 → compose-brief-roles.briefRolesNote）と判断に届く道（fetchSourceOf）と
//        digest.mk（brain-decision-ledger）は1字も変えない ② 前の当たり（今の辞書で other でない名前の鍵）は変えない ③ 持ち主の違う鍵に寄せない
//     ④ 規則にも試験にもお客様・物件を指せる語（名前・電話・住所・部屋番号）を入れない＝下の名前は全部作り物の一般の語
//   下の表の「今の帳面|印」「今の取り先」は、直す前の束の頭（8c48cf932）の material-missing-key・material-gap-ledger・material-fetch で出した字（前と同じかを見る）
// 実行: npx tsx app/lib/__tests__/material-missing-key-refined.test.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { materialMissingKey, materialMissingKeyRefined, OTHER_REFINE_RULES, MATERIAL_KEY_SIDE, type MaterialKey, type MaterialSide } from "../material-missing-key";
import { materialBookOf } from "../material-gap-ledger";
import { fetchSourceOf } from "../material-fetch";
import { buildConductorBrief } from "../conductor-brief";
import { briefRolesNote } from "../compose-brief-roles";
import type { PlanRowV2 } from "../compose-plan-rows-v2";
import { brainDecisionDigestExtra } from "../brain-decision-ledger";
import { weaknessKeyForUnknown } from "../brain-weaknesses";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, extra: unknown = "") => { if (ok) pass++; else { fail++; console.log(`  NG  ${name}`, extra); } };
const norm = (s: string) => s.normalize("NFKC").replace(/\s+/g, "");

// 細かくする名前（作り物）: [名前, 細かい鍵, 持ち主, 今の帳面|印（materialBookOf）, 今の取り先（fetchSourceOf・null＝staff）]
type Row = [string, MaterialKey, MaterialSide, string, string | null];
const REFINE: Row[] = [
  ["審査結果の連絡", "screening_status", "staff", "our_side|fetch", null],
  ["申込の繰り上がりの見込み", "screening_status", "staff", "our_side|fetch", null],
  ["書類の提出状況", "screening_status", "staff", "our_side|fetch", null],
  ["今月の募集結果", "vacancy_status", "staff", "our_side|fetch", null],
  ["空き確認の結果", "vacancy_status", "staff", "our_side|fetch", null],
  ["空き間取りの一覧", "vacancy_status", "staff", "our_side|fetch", null],
  ["募集中の部屋", "vacancy_status", "staff", "our_side|fetch", null],
  ["確定の家賃", "mgmt_answer", "staff", "our_side|fetch", null],
  ["内覧候補の日", "viewing_slot", "staff", "our_side|fetch", "pickup_ready"],
  ["内覧の空き日程", "viewing_slot", "staff", "our_side|fetch", null],
  ["内覧の開始時刻", "viewing_slot", "staff", "our_side|fetch", null],
  ["宅建士の予定", "viewing_slot", "staff", "our_side|fetch", null],
  ["開始の確保", "viewing_slot", "staff", "our_side|fetch", null],
  ["内覧順の決め", "viewing_record", "system", "our_side|fetch", null],
  ["内覧物件の決定", "viewing_record", "system", "our_side|fetch", null],
  ["入居可能時期", "move_in_date", "system", "our_side|fetch", null],
  ["掲載住戸の号室", "brought_property_detail", "system", "our_side|fetch", "property_doc"],
  ["掲載ページの間取り", "brought_property_detail", "system", "our_side|fetch", null],
  ["物件名の正式な字", "brought_property_detail", "system", "our_side|fetch", null],
  ["参考の物件画像", "brought_property_detail", "system", "our_side|fetch", null],
  ["スーモの間取り", "brought_property_detail", "system", "our_side|fetch", null],
  ["LDK候補", "sendable_candidates", "system", "our_side|fetch", "pickup_ready"],
  ["予算に収まる見込みの物件", "sendable_candidates", "system", "our_side|fetch", null],
  ["周辺の募集物件", "sendable_candidates", "system", "our_side|fetch", null],
  ["値下げの対象物件", "conversation_context", "system", "our_side|fetch", null],
  ["画像の記載内容", "conversation_context", "system", "our_side|fetch", null],
  ["対象の号室", "property_doc", "system", "our_side|fetch", "property_doc"],
  ["物件の所在地", "property_doc", "system", "our_side|fetch", null],
  ["玄関の方角", "property_doc", "system", "our_side|fetch", null],
  ["物件情報の詳細", "property_doc", "system", "our_side|fetch", null],
  ["PDFの中身", "property_doc", "system", "our_side|fetch", null],
  ["内覧開始の日", "property_doc", "system", "our_side|fetch", null],
  ["候補の家賃", "property_doc", "system", "our_side|fetch", "pickup_ready"],
  ["年始の営業開始日", "company_knowledge", "knowledge", "our_side|fetch", null],
  ["弊社の休業日", "company_knowledge", "knowledge", "our_side|fetch", null],
  ["申込フォーマット", "company_knowledge", "knowledge", "our_side|fetch", null],
  ["社内の運用", "company_knowledge", "knowledge", "our_side|fetch", null],
  ["探す駅の範囲", "customer_conditions", "customer", "our_side|fetch", null],
  ["具体的な駅", "customer_conditions", "customer", "our_side|fetch", null],
  ["区の読み", "customer_conditions", "customer", "our_side|fetch", null],
  ["生年月日", "customer_conditions", "customer", "our_side|fetch", null],
  ["来意", "customer_feedback", "customer", "our_side|fetch", null],
  ["発言の背景", "customer_feedback", "customer", "our_side|fetch", null],
];
// 細かい規則にも当たるが、今の辞書（RULES）が先に鍵を決める名前（作り物）: [名前, 今の鍵]＝細かい規則は other の名前だけに効く
const KEEP: Array<[string, MaterialKey]> = [
  ["送った物件の号室", "sent_property_status"],
  ["管理会社の審査結果", "mgmt_answer"],
  ["保証会社の審査結果", "guarantor_company"],
  ["見積の確定家賃", "estimate_amount"],
  ["持ち込みの物件の号室", "brought_property_detail"],
  ["見積の掲載ページ", "estimate_amount"],
];

// ① 細かくする名前 → 細かい鍵（今の辞書では other）
for (const [label, want] of REFINE) {
  t(`細かく: ${label} → ${want}`, materialMissingKeyRefined(label) === want, materialMissingKeyRefined(label));
  t(`細かく: ${label} は今の辞書では other`, materialMissingKey(label) === "other", materialMissingKey(label));
}
t("細かくする名前は 1つの鍵に偏らない（3つ以上の鍵）", new Set(REFINE.map((r) => r[1])).size >= 3, [...new Set(REFINE.map((r) => r[1]))]);

// ② 前の当たりは変わらない: 前の試験（material-missing-key.test.ts の k("名前", "鍵")）の名前全部と、細かい規則にも当たる名前
const prevSrc = readFileSync(join(__dirname, "material-missing-key.test.ts"), "utf8");
const prev = [...prevSrc.matchAll(/\bk\("([^"]*)", "([a-z_]+)"\)/g)].map((m) => [m[1], m[2]] as const);
t("前の試験の名前を読めた（30 以上）", prev.length >= 30, prev.length);
let prevBad = 0;
for (const [l, want] of prev) if (materialMissingKeyRefined(l) !== want || materialMissingKey(l) !== want) { prevBad++; console.log("  前の当たりが変わった", l, want, materialMissingKeyRefined(l)); }
t("前の試験の名前は全部、前と同じ鍵", prevBad === 0, prevBad);
for (const [l, want] of KEEP) {
  t(`今の辞書が先: ${l} → ${want}`, materialMissingKey(l) === want && materialMissingKeyRefined(l) === want, materialMissingKeyRefined(l));
  t(`今の辞書が先: ${l} は細かい規則にも当たる名前（この試しが効いている）`, OTHER_REFINE_RULES.some(([, re]) => re.test(norm(l))));
}

// ③ 文と判断に届く道は前と同じ字（materialBookOf・fetchSourceOf）
for (const [label, , , book, src] of REFINE) {
  const b = materialBookOf(label);
  t(`文の道: materialBookOf の鍵は other のまま（${label}）`, b.key === "other", b);
  t(`文の道: 帳面と印は前と同じ（${label}）`, `${b.book}|${b.mark}` === book, `${b.book}|${b.mark}`);
  t(`判断の道: 取り先は前と同じ（${label}）`, fetchSourceOf(label) === src, fetchSourceOf(label));
}
// ④ 書き手への注記（conductor-brief の fetch 欄 → briefRolesNote の「取りに行く先」）は前と同じ字
{
  const rows = [{ role: "press" }, { role: "trust" }] as unknown as PlanRowV2[];
  for (let i = 0; i < REFINE.length; i += 3) {
    const chunk = REFINE.slice(i, i + 3);
    const brief = buildConductorBrief({ material_missing: chunk.map((r) => r[0]) });
    const note = briefRolesNote(rows, { conductor_brief: brief }, {});
    const want = `取りに行く先: ${chunk.map((r) => `${r[0].slice(0, 16)}→${String(r[4] ?? "staff").slice(0, 10)}`).join("・")}`;
    const lineOf = (role: string) => note.split("\n").find((l) => l.trim().startsWith(`${role}:`)) ?? "";
    t(`文の道: 書き手への注記の取り先は前と同じ字（${i + 1}〜${i + chunk.length}）`, lineOf("press").includes(want) && lineOf("trust").includes(want), note);
  }
}
// ⑤ 記録の digest.mk は今の辞書のまま（細かくする名前は other・mks は付かない）
{
  const dg = brainDecisionDigestExtra({ material_missing: REFINE.slice(0, 5).map((r) => r[0]) }, {}) as Record<string, unknown>;
  t("記録: digest.mk は今の辞書の鍵のまま（other）", JSON.stringify(dg.mk) === JSON.stringify(["other"]), dg.mk);
  t("記録: digest.mks は付かない", dg.mks === undefined, dg.mks);
}
// ⑥ 弱い所の行は細かい鍵で寄る（持ち主で族: staff＝AIX の番・system＝材料の切れ目の行・それ以外＝残り）
const famOf = (side: MaterialSide, key: MaterialKey) => (side === "staff" ? "unknown:aix-turn:staff-material" : side === "system" ? `unknown:material-missing:wiring:${key}` : "unknown:material-missing");
for (const [label, key, side] of REFINE) {
  const w = weaknessKeyForUnknown("material_missing", `mm:${label}`);
  t(`弱い所の行: ${label} → ${famOf(side, key)}`, w?.key === famOf(side, key), w?.key);
}
t("弱い所の行: 残りの行から外へ出る名前がある（細かくした効き目）", REFINE.some(([, k, s]) => famOf(s, k) !== "unknown:material-missing"));
// ⑦ 持ち主の違う鍵に寄せない（表の持ち主＝MATERIAL_KEY_SIDE の正本）
for (const [label, key, side] of REFINE) t(`持ち主: ${label} の鍵 ${key} は ${side}`, MATERIAL_KEY_SIDE[key] === side, MATERIAL_KEY_SIDE[key]);
// ⑧ 規則はどれも試験の名前で当たる（試していない規則が無い）
{
  const firstRule = (label: string) => OTHER_REFINE_RULES.findIndex(([, re]) => re.test(norm(label)));
  const used = new Set(REFINE.map((r) => firstRule(r[0])));
  t("規則はどれも試験の名前で1回以上、最初に当たる", OTHER_REFINE_RULES.length > 0 && OTHER_REFINE_RULES.every((_, i) => used.has(i)), { rules: OTHER_REFINE_RULES.length, used: [...used] });
  t("試験の名前で最初に当たる規則の鍵が、表の鍵と同じ", REFINE.every((r) => { const i = firstRule(r[0]); return i >= 0 && OTHER_REFINE_RULES[i][0] === r[1]; }));
}
// ⑨ お客様・物件を指せる語を入れない（規則の字と試験の名前に、数字・数字の型・敬称・連絡先の形が無い）
{
  const BAD = /[0-9０-９]|\\d|様|さん|電話番号|@|https?:/;
  t("規則に数字・数字の型・敬称・連絡先の形が無い", OTHER_REFINE_RULES.every(([, re]) => !BAD.test(re.source)), OTHER_REFINE_RULES.filter(([, re]) => BAD.test(re.source)).map(([k]) => k));
  t("試験の名前も作り物の一般の語（数字・敬称なし）", [...REFINE.map((r) => r[0]), ...KEEP.map((r) => r[0])].every((l) => !BAD.test(l)));
}
// ⑩ 配線（静的）: 文と判断の道・記録の digest は細かい鍵を読まない／弱い所の行の寄せ先だけが読む
{
  const src = (f: string) => readFileSync(join(__dirname, "..", f), "utf8");
  for (const f of ["material-gap-ledger.ts", "material-fetch.ts", "material-fetch-server.ts", "conductor-brief.ts", "compose-brief-roles.ts", "brain-decision-ledger.ts", "brain-core.ts"]) {
    t(`配線: ${f} は細かい鍵を読まない`, !/materialMissingKeyRefined|OTHER_REFINE_RULES/.test(src(f)));
  }
  t("配線: 弱い所の行の寄せ先（materialMissingFamily）は細かい鍵", /const mk = materialMissingKeyRefined\(k\.slice\(3\)\);/.test(src("brain-weaknesses.ts")));
  const body = src("material-missing-key.ts").match(/export function materialMissingKey\(label[^\n]*\n([\s\S]*?)\n\}/);
  t("配線: materialMissingKey の中は RULES だけ（細かい規則を読まない）", !!body && /RULES/.test(body[1]) && !/OTHER_REFINE_RULES|materialMissingKeyRefined/.test(body[1]), body?.[1]);
}
// ⑪ 端: 空・null・空白は other・空白と字の幅のゆれは同じ鍵（NFKC と空白を詰める）
t("端: 空・null・空白は other", materialMissingKeyRefined("") === "other" && materialMissingKeyRefined(null) === "other" && materialMissingKeyRefined(undefined) === "other" && materialMissingKeyRefined("　 ") === "other");
// ⑫ 端の続き: 字の幅と空白のゆれ・除く語（お客の側の日程・保証の範囲）・狭くした語（入居可能か）・読めなかった材料（mx）と空の名前は今まで通り
t("端: 字の幅と空白のゆれは同じ鍵（ＰＤＦ の 中身）", materialMissingKeyRefined("ＰＤＦ の 中身") === "property_doc", materialMissingKeyRefined("ＰＤＦ の 中身"));
t("端: お客の側の日程は内覧の枠（staff）に寄せない", materialMissingKeyRefined("お客の内覧候補日") === "other", materialMissingKeyRefined("お客の内覧候補日"));
t("端: 保証の範囲はお客様の条件に寄せない", materialMissingKeyRefined("保証の範囲") === "other", materialMissingKeyRefined("保証の範囲"));
t("端: 入居可能か（人数・条件の問い）は入居の時期に寄せない", materialMissingKeyRefined("入居可能か") === "other", materialMissingKeyRefined("入居可能か"));
t("端: 読めなかった材料（mx）の行は今まで通り", weaknessKeyForUnknown("material_missing", "mx:property_doc")?.key === "unknown:material-missing:wiring:unread", weaknessKeyForUnknown("material_missing", "mx:property_doc")?.key);
t("端: 空の名前の行は残りのまま", weaknessKeyForUnknown("material_missing", "mm:")?.key === "unknown:material-missing", weaknessKeyForUnknown("material_missing", "mm:")?.key);
t("端: 細かい規則に当たらない名前は other・残りの行のまま", materialMissingKeyRefined("架空の項目") === "other" && weaknessKeyForUnknown("material_missing", "mm:架空の項目")?.key === "unknown:material-missing");

console.log(`material-missing-key-refined: ${pass}/${pass + fail}`);
if (fail) process.exit(1);
