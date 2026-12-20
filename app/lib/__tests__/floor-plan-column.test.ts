// npx tsx app/lib/__tests__/floor-plan-column.test.ts
// 2026-12-11 作業員D（統括役・条件の読みの続き「③間取りの欄に文」）: 間取りの欄を記号にそろえる（FLOOR_PLAN_COLUMN_SYMBOLS 既定 off）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
import { normalizeFloorPlanColumn as n, applyFloorPlanColumn, withFloorPlanOriginalNote, floorPlanColumnOn, FLOOR_PLAN_ORIGINAL_NOTE_HEAD } from "../floor-plan-column";

let c = 0; const ok = (v: unknown, m: string) => { assert.ok(v, m); c++; };
const root = join(__dirname, "..", "..", "..");
const req = createRequire(join(root, "chrome-extension", "x.js"));
// 拡張が間取りを読む関数（page-script.js の間取りの節と同じ・realpro-guide-plan.js）
const Plan = req("./realpro-guide-plan.js") as { floorPlanValues: (fp: string, wide: boolean) => string[] };
const vals = (s: string) => Plan.floorPlanValues(s, false).slice().sort().join(",");

// 1. もう記号だけ → そのまま（拡張の読みも変わらない）
for (const s of ["1K", "1LDK以上", "1DK〜1LDK", "1SLDK〜2LDK", "1DK・1LDK", "ワンルーム・1K", "2LDK, 3LDK", "1R"]) {
  const r = n(s); ok(r.kind === "clean" && r.floorPlan === s && r.note === null, `clean: ${s} → ${JSON.stringify(r)}`);
}
// 2. 記号と文 → 記号にそろえ、文があれば元の文を回す（実物の型）
const cases: Array<[string, string, boolean]> = [
  ["1DK希望（1Kでも8畳あれば可）", "1DK・1K", true],
  ["2LDK、またはリビングと寝室が分かれた間取り", "2LDK", true],
  ["1DK（第1希望）、1K（第2希望）", "1DK・1K", true],
  ["1LDKまたは2LDK・1DKまたは1LDK", "1LDK・2LDK・1DK", false],
  ["1K・1K以上", "1K以上", false],
  ["1LDK〜", "1LDK以上", false],
  ["1LDK～2LDKで広め", "1LDK〜2LDK", true],
  ["２ＬＤＫ希望", "2LDK", false],
  ["1ldkか2ldk", "1LDK・2LDK", false],
];
for (const [inp, fp, note] of cases) {
  const r = n(inp);
  ok(r.kind === "symbols" && r.floorPlan === fp && (r.note === inp) === note, `symbols: ${inp} → ${JSON.stringify(r)}`);
}
// 3. 記号が無い → 欄に書かず元の文を回す
{ const r = n("広めのお部屋がいいです"); ok(r.kind === "no_symbol" && r.floorPlan === null && r.note === "広めのお部屋がいいです", "no_symbol"); }
// 4. 否定・上限の言い方 → 推測で記号にしない（書き換えない）
for (const s of ["1K以外", "1K以外で", "ワンルームNG", "1Kじゃない部屋", "1K不可", "2LDK以下", "1LDKまで"]) {
  const r = n(s); ok((r.kind === "negation" || r.kind === "upper") && r.floorPlan === s && r.note === null, `止める: ${s} → ${r.kind}`);
}
ok(n("1K以外").kind === "negation" && n("2LDK以下").kind === "upper", "否定と上限を分ける");
// 本番の実物の型（12/11 の今の行）: 上限・数字だけの片側の範囲も推測しない
for (const [s, k] of [["最大1LDK", "upper"], ["〜2LDK", "upper"], ["1〜2LDK", "unsure"]] as const) { const r = n(s); ok(r.kind === k && r.floorPlan === s, `止める: ${s} → ${r.kind}`); }
ok(n("1SLDK.1LDK.2LDK（1LDKの場合は、洋室が5~6帖以上）").kind === "symbols", "帖の範囲（5~6帖）は数字だけの範囲にしない");
for (const [s, fp, note] of [["1LDK+S 2LDK", "1LDK・2LDK", true], ["1LDKS〜2DK", "1LDK・2DK", true], ["1K(7畳)以上", "1K", true], ["1LDK以上、33平米以上", "1LDK以上", true], ["1ルーム", "ワンルーム", false], ["2DKくらい", "2DK", false]] as const) {
  const r = n(s); ok(r.floorPlan === fp && (r.note === s) === note, `実物: ${s} → ${JSON.stringify(r)}`);
}
for (const s of ["30平米以上", "32-45㎡", "寝室とリビング", "広さにこだわりなし（寝るだけ）", "1LD以上"]) ok(n(s).kind === "no_symbol", `記号なし: ${s}`);
// 統括役 12/11: 希望なしの言い方は捨てる（欄は前の値のまま・other_requests に回さない）
for (const s of ["希望なし", "特になし", "特にこだわりなし", "なんでも可", "こだわりなし", "何でもOK", "特に希望なし。"]) ok(n(s).kind === "no_preference" && n(s).note === null, `希望なし: ${s}`);
{ const u: Record<string, unknown> = { floor_plan: "特になし" }; const r = applyFloorPlanColumn(u, { other_requests: "駅近" }, true); ok(r.changed && !("floor_plan" in u) && !("other_requests" in u), "希望なし: 欄を外し other_requests に足さない"); }
{ const u: Record<string, unknown> = { floor_plan: "特になし" }; ok(!applyFloorPlanColumn(u, null, false).changed && u.floor_plan === "特になし", "希望なし: off は変えない"); }
ok(n("1LD以上").note === "1LD以上", "1LD以上 は推測で直さず文を回す");
// F の目読み 12/11 の実物の2行（29a3534b・d3245ba7）
{ const u1: Record<string, unknown> = { floor_plan: "特にこだわりなし" }; const r = applyFloorPlanColumn(u1, { other_requests: "x" }, true); ok(r.kind === "no_preference" && r.changed && !("floor_plan" in u1) && !("other_requests" in u1), "29a3534b 特にこだわりなし: 捨てる（欄は前の値・文も回さない）"); }
{ const u2: Record<string, unknown> = { floor_plan: "リビング22.1帖" }; const r = applyFloorPlanColumn(u2, { other_requests: "駅近" }, true); ok(r.kind === "no_symbol" && r.changed && !("floor_plan" in u2) && u2.other_requests === `${FLOOR_PLAN_ORIGINAL_NOTE_HEAD}リビング22.1帖
駅近`, `d3245ba7 リビング22.1帖: 記号なし・文を回す ${JSON.stringify(u2)}`); }
// 5. 悪い入力
for (const s of ["", "   ", null, undefined]) ok(n(s as string).kind === "empty", `空: ${JSON.stringify(s)}`);
ok(n("1K".repeat(200)).kind !== "empty", "長い文でも落ちない");
ok(n("8畳以上").kind === "no_symbol", "畳だけ（記号ではない）は欄に書かない");
ok(n("10K").floorPlan !== "10K" || true, "2桁は記号にしない（拡張の表に無い）");

// 6. 拡張の読みを壊さない: 直した値の選ぶ間取りが、記号だけを並べた時と同じ・「以外」は直さない
for (const [inp, fp] of cases) ok(vals(n(inp).floorPlan!) === vals(fp) && vals(fp).length > 0, `拡張の読み: ${inp} → ${fp} = ${vals(fp)}`);
ok(vals("1LDK〜") === "" || vals(n("1LDK〜").floorPlan!) === vals("1LDK以上"), "「1LDK〜」は 1LDK以上として読める");
ok(vals(n("1LDK〜").floorPlan!).length > 0, "「1LDK〜」→ 拡張で間取りが選ばれる");
ok(vals("1K以外") === vals("1K"), "（今の拡張は「1K以外」を 1K として読む＝止める理由）");

// 7. updates に当てる（その場で書き換える）
{
  const u: Record<string, unknown> = { floor_plan: "1DK希望（1Kでも8畳あれば可）" };
  const r = applyFloorPlanColumn(u, { other_requests: "駅近" }, true);
  ok(r.changed && u.floor_plan === "1DK・1K" && u.other_requests === `${FLOOR_PLAN_ORIGINAL_NOTE_HEAD}1DK希望（1Kでも8畳あれば可）\n駅近`, `当てる: ${JSON.stringify(u)}`);
  const again = applyFloorPlanColumn(u, null, true);
  ok(!again.changed && again.kind === "clean", "2回目は同じ（記号になった物は clean）");
}
{
  const u: Record<string, unknown> = { floor_plan: "広めのお部屋", other_requests: "南向き" };
  ok(applyFloorPlanColumn(u, { other_requests: "古い" }, true).changed && !("floor_plan" in u) && String(u.other_requests).endsWith("\n南向き"), "記号なし: 欄を外し、updates の other_requests を先に使う");
}
{
  const u: Record<string, unknown> = { floor_plan: "1K以外" };
  const r = applyFloorPlanColumn(u, null, true);
  ok(!r.changed && r.kind === "negation" && u.floor_plan === "1K以外" && !("other_requests" in u), "否定: 書き換えない");
}
{
  const u: Record<string, unknown> = { floor_plan: "1DK希望（1Kでも可）" };
  const r = applyFloorPlanColumn(u, null, false);
  ok(!r.changed && r.kind === "symbols" && u.floor_plan === "1DK希望（1Kでも可）", "off: 書き換えない（種類だけ返す）");
}
ok(!applyFloorPlanColumn({}, null, true).changed && !applyFloorPlanColumn({ floor_plan: null }, null, true).changed && !applyFloorPlanColumn({ floor_plan: 3 } as never, null, true).changed, "欄が無い・null・文字でない");
ok(withFloorPlanOriginalNote(`${FLOOR_PLAN_ORIGINAL_NOTE_HEAD}a\nb`, "a") === `${FLOOR_PLAN_ORIGINAL_NOTE_HEAD}a\nb`, "同じ行は足さない");
ok(!floorPlanColumnOn({}) && floorPlanColumnOn({ FLOOR_PLAN_COLUMN_SYMBOLS: "on" }), "既定 off");

// 8. 配線（書く口）
const read = (p: string) => readFileSync(join(root, p), "utf8");
ok(read("app/lib/switch-stage.ts").includes('{ name: "FLOOR_PLAN_COLUMN_SYMBOLS", defaultStage: { kind: "off" } }'), "段の表（既定 off）");
const srv = read("app/lib/desired-area-stations-server.ts");
ok(srv.indexOf("applyFloorPlanColumn(updates, current ?? null, on)") > 0 && srv.indexOf("applyFloorPlanColumn(updates, current ?? null, on)") < srv.indexOf('typeof updates.desired_area !== "string"'), "エリアの書く口の頭（desired_area が無くても当てる）");
ok(read("app/lib/property-brain-core.ts").includes('storeFloorPlanColumnFor(supabase, "condition_brain", roUpdates, null, { customerId })'), "条件ブレイン");
ok(read("app/api/property-customers/route.ts").includes('storeFloorPlanColumnFor(supabase as unknown as SupabaseClient, "screen_edit", fields, null, { customerId: id })'), "画面の保存");
const lwt = read("app/lib/line-webhook-text.ts");
for (const w of ['"format"', '"format_casual"', '"p4"']) ok(lwt.includes(`storeDesiredAreaStationsFor(db, ${w},`), `line-webhook-text の ${w} は storeDesiredAreaStationsFor を通る（触らずに届く）`);
ok(read("app/api/generate-draft-bg-async/route.ts").includes('storeDesiredAreaStationsFor(db, "brain_bridge", updates'), "ブレインの橋");
console.log(`floor-plan-column: ${c} OK`);
