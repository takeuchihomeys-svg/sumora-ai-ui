// scripts/audit-karte-tiers.ts — 台帳 #806 カルテ × 条件の段（CUSTOMER_KARTE_TIERS）を、手元の正解の束 condition-read-set.json に当てて確かめる（DB/LLM なし）
// 2026-12-02 夜 作業員L 2代目（統括役の頼み: 試験と重い DB の読みは無し・手元の condition-read-set.json で確かめる）
// 実行: npx tsx scripts/audit-karte-tiers.ts [--set=<json>] [--show]   （--show で1件ずつ カルテの欄 と 正解 を並べる＝目で読む）
// 物差し（項目ごと・正解の束は作業員C が人の目で付けた強さ）:
//   第一の届き  = 正解に第一の値がある項目のうち、カルテ「優先する条件（第一）」に項目が出た割合
//   第二の届き  = 正解に second がある項目のうち、カルテ「第二でもよい」に出た割合
//   譲れない線の届き = 正解に ng があるか強さが必須の項目のうち、カルテ「譲れない線」に出た割合
//   譲れない線の誤り = カルテ「譲れない線」に出たのに、正解では ng も必須も無い項目（材料の誤り＝0 にしたい）
//   要確認の届き = 正解の強さが要確認の項目のうち、カルテ「確かめる条件」に出た割合
import { existsSync, readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { join } from "node:path";
import { karteOf, karteBlock } from "../app/lib/customer-karte";
import { ITEM_JA, type CondItem } from "../app/lib/condition-tiers";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const show = process.argv.includes("--show");
// --cols: 登録の列（toolFields＝ツールが読んだ property_customers の列）も渡す＝本番の brain-core と同じ（フォームが読めない時は列から作る）
const useCols = process.argv.includes("--cols");
function setPath(): string {
  const given = arg("set"); if (given) return given;
  const here = join(process.cwd(), ".claude/exam-cache/condition-read-set.json"); if (existsSync(here)) return here;
  const common = execSync("git rev-parse --path-format=absolute --git-common-dir", { encoding: "utf8" }).trim();
  return join(common, "..", ".claude/exam-cache/condition-read-set.json");
}
type Truth = Record<string, { strength?: string; first?: unknown; second?: unknown; ng?: unknown[]; stations?: unknown[]; wards?: unknown[]; lines?: unknown[]; commute?: unknown } | undefined>;
const FIELD_ITEM: Record<string, CondItem | null> = { move_in: "move_in", rent: "rent", layout: "floor_plan", size: "floor_area", area: "area", built: "building_age", walk: "walk", floor: "floor_level", equipment: "equipment", initial_cost: "initial_cost", other: null };
const has = (v: unknown) => (Array.isArray(v) ? v.length > 0 : v != null && String(v).trim() !== "");
const rowHas = (row: string | null | undefined, item: CondItem) => !!row && row.split("・").some((x) => x.startsWith(ITEM_JA[item]));

const set = JSON.parse(readFileSync(setPath(), "utf8")) as { items: Array<{ id: string; conv8: string; createdAt: string; text: string; truth: Truth; toolFields?: Record<string, unknown> }> };
// --off: 比べ（今までのカルテ＝登録の列の1行と ng_points の生の字）
const env: Record<string, string> = process.argv.includes("--off") ? { CUSTOMER_KARTE: "on" } : { CUSTOMER_KARTE: "on", CUSTOMER_KARTE_TIERS: "on" };
const n = { first: [0, 0], second: [0, 0], nogo: [0, 0], nogoWrong: 0, nogoRaw: 0, unsure: [0, 0], tiersItems: 0, offSame: 0 };
const wrongs: string[] = [], misses: string[] = [];
for (const it of set.items) {
  const msgs = [{ sender: "customer", text: it.text, created_at: it.createdAt }];
  const tf = (it.toolFields ?? {}) as Record<string, string | number | null>;
  const pc = useCols ? { desired_area: tf.desired_area as string, floor_plan: tf.floor_plan as string, rent_max: tf.rent_max as number, rent_min: tf.rent_min as number, building_age: tf.building_age as number, walk_minutes: tf.walk_minutes as number, initial_cost_limit: tf.initial_cost_limit as number, move_in_time: tf.move_in_time as string, preferences: tf.preferences as string, ng_points: tf.ng_points as string, floor_area_min: tf.floor_area_min as number } : null;
  const k = karteOf({ pc, msgs, nowIso: it.createdAt, env });
  const off = karteOf({ pc, msgs, nowIso: it.createdAt, env: { CUSTOMER_KARTE: "on" } });
  if (karteBlock(off) === karteBlock(karteOf({ pc, msgs, nowIso: it.createdAt }))) n.offSame++;
  if (k.tiersFrom) n.tiersItems++;
  // 項目の名前が付かない譲れない線（列 ng_points の生の字）は誤りに数える（項目で数える物差しをすり抜けるため）
  if (k.noGo && !Object.values(FIELD_ITEM).some((x) => x && rowHas(k.noGo, x))) { n.nogoRaw++; wrongs.push(`${it.id}（${it.conv8}）項目なしの譲れない線: ${k.noGo}`); }
  for (const [f, item] of Object.entries(FIELD_ITEM)) {
    const t = it.truth[f]; if (!t || !item) continue;
    const firstV = f === "area" ? has(t.stations) || has(t.wards) || has(t.lines) || has(t.commute) || has(t.first) : has(t.first);
    if (firstV && t.strength !== "要確認") { n.first[1]++; if (rowHas(k.priorities, item)) n.first[0]++; else misses.push(`${it.id} 第一 ${ITEM_JA[item]}`); }
    if (has(t.second)) { n.second[1]++; if (rowHas(k.second, item)) n.second[0]++; else misses.push(`${it.id} 第二 ${ITEM_JA[item]}: ${String(t.second)}`); }
    const nogoTruth = has(t.ng) || t.strength === "必須";
    if (nogoTruth) { n.nogo[1]++; if (rowHas(k.noGo, item)) n.nogo[0]++; else misses.push(`${it.id} 譲れない ${ITEM_JA[item]}: ${JSON.stringify(t.ng)}${t.strength === "必須" ? "（必須）" : ""}`); }
    else if (rowHas(k.noGo, item)) { n.nogoWrong++; wrongs.push(`${it.id}（${it.conv8}）${ITEM_JA[item]}: カルテ「${k.noGo}」／正解 ${t.strength}・ng なし`); }
    if (t.strength === "要確認") { n.unsure[1]++; if (rowHas(k.unsure, item)) n.unsure[0]++; else misses.push(`${it.id} 要確認 ${ITEM_JA[item]}`); }
  }
  if (show) console.log(`\n── ${it.id}（${it.conv8}）\n${karteBlock(k)}`);
}
const pct = ([a, b]: number[]) => `${a}/${b}${b ? `（${Math.round((a / b) * 100)}%）` : ""}`;
console.log(`カルテ×条件の段（${useCols ? "登録の列あり・" : "会話だけ・"}${set.items.length}件・段の第一から作れた ${n.tiersItems}件・off の時は今までと同じ ${n.offSame}/${set.items.length}）`);
console.log(`  第一の届き ${pct(n.first)}・第二の届き ${pct(n.second)}・譲れない線の届き ${pct(n.nogo)}・譲れない線の誤り ${n.nogoWrong}＋項目なし ${n.nogoRaw}・要確認の届き ${pct(n.unsure)}`);
if (wrongs.length) console.log(`  譲れない線の誤り:\n${wrongs.map((w) => `    ${w}`).join("\n")}`);
if (misses.length) console.log(`  届かなかった（${misses.length}）:\n${misses.slice(0, 60).map((w) => `    ${w}`).join("\n")}`);
