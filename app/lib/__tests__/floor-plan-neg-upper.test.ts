// 実行: npx tsx app/lib/__tests__/floor-plan-neg-upper.test.ts（決定論・DB なし）
// 2026-12-11 作業員D（竹内さんの答え 12/11 16時台・統括役）:
//   Q6〜Q9 間取りの欄の否定・上限・片側の範囲を並べて保存（FLOOR_PLAN_COLUMN_NEG_UPPER 既定 off・KB 1867335e・4e1a3511）
//   Q11 「2階NG」は2階だけ外す・基本は1階希望・3階以上の希望は文から読む（FLOOR_NG_SECOND_READ 既定 off・KB 938a4611）
//   本番の実物（伏せる物は無い・間取りの欄の字だけ）: 「1K以外」「最大1LDK」「〜2LDK」「1〜2LDK」「2LDK〜」「1LDK〜」・NG 欄「1階・2階NG[必須]」
import { readFileSync } from "node:fs";
import { applyFloorPlanColumn, expandFloorPlanWords, floorPlanNegUpperOn, normalizeFloorPlanColumn, FLOOR_PLAN_ORIGINAL_NOTE_HEAD } from "../floor-plan-column";
import { parseEquipmentWants, matchEquipment, wantLabel, type ListingEquipment } from "../listing-equipment";

let pass = 0, fail = 0;
const ok = (c: boolean, name: string, d?: unknown) => { if (c) pass++; else { fail++; console.log("NG", name, d === undefined ? "" : JSON.stringify(d)); } };
const plans = (s: string) => expandFloorPlanWords(s)?.plans.join("・") ?? null;

// ── Q6〜Q9 の読み（純関数）
ok(plans("1K以外") === "1DK・1LDK・2K・2DK・2LDK・3K・3DK・3LDK・4K・4DK・4LDK", "Q6 1K以外＝1K と 1R を除いて並べる", plans("1K以外"));
ok(plans("2LDK以外") === "1R・1K・1DK・1LDK・2K・2DK・3K・3DK・3LDK・4K・4DK・4LDK", "2LDK以外＝2LDK だけ除く（1R は残す）", plans("2LDK以外"));
ok(plans("1KNG") === plans("1K以外") && plans("1Kは不可") === plans("1K以外"), "1KNG・1Kは不可 も同じ");
ok(plans("最大1LDK") === "1R・1K・1DK・1LDK", "Q7 最大1LDK＝1R〜1LDK", plans("最大1LDK"));
ok(plans("〜2LDK") === "1R・1K・1DK・1LDK・2K・2DK・2LDK" && plans("2LDKまで") === plans("〜2LDK") && plans("2LDK以下") === plans("〜2LDK"), "Q7 〜2LDK・2LDKまで・2LDK以下＝1R〜2LDK");
ok(plans("1〜2LDK") === "1LDK・2K・2DK・2LDK", "Q8 1〜2LDK＝1LDK〜2LDK（1K からではない）", plans("1〜2LDK"));
ok(plans("1〜2DK") === "1DK・1LDK・2K・2DK", "1〜2DK＝1DK〜2DK");
ok(expandFloorPlanWords("2LDK〜") === null && normalizeFloorPlanColumn("2LDK〜").floorPlan === "2LDK以上", "Q9 2LDK〜＝2LDK以上（今の読みのまま）");
ok(normalizeFloorPlanColumn("1LDK～").floorPlan === "1LDK以上", "1LDK～（全角の波）も以上");
ok(expandFloorPlanWords("1DK希望（1Kは不可）") === null, "混ざった文は並べない（今まで通り止める）");
ok(expandFloorPlanWords("1K以外で広め") === null, "記号と否定の語の外の文がある時は並べない");
ok(expandFloorPlanWords("") === null && expandFloorPlanWords(null) === null, "空は null");

// ── 書く口（applyFloorPlanColumn）: 2本とも on の時だけ並べる・元の文は other_requests の先頭
const run = (fp: string, env: Record<string, string>, other: string | null = "南向き") => {
  const keep = { ...process.env };
  Object.assign(process.env, env);
  try { const u: Record<string, unknown> = { floor_plan: fp }; const r = applyFloorPlanColumn(u, { other_requests: other }, env.FLOOR_PLAN_COLUMN_SYMBOLS === "on"); return { u, r }; }
  finally { for (const k of Object.keys(env)) { if (keep[k] === undefined) delete process.env[k]; else process.env[k] = keep[k]; } }
};
const BOTH = { FLOOR_PLAN_COLUMN_SYMBOLS: "on", FLOOR_PLAN_COLUMN_NEG_UPPER: "on" };
{
  const { u, r } = run("1K以外", BOTH);
  ok(r.changed && u.floor_plan === "1DK・1LDK・2K・2DK・2LDK・3K・3DK・3LDK・4K・4DK・4LDK", "on: 1K以外を並べて書く", u);
  ok(u.other_requests === `${FLOOR_PLAN_ORIGINAL_NOTE_HEAD}1K以外\n南向き`, "on: 元の言い方を other_requests の先頭に", u.other_requests);
}
{ const { u, r } = run("最大1LDK", BOTH, null); ok(r.changed && u.floor_plan === "1R・1K・1DK・1LDK" && u.other_requests === `${FLOOR_PLAN_ORIGINAL_NOTE_HEAD}最大1LDK`, "on: 最大1LDK", u); }
{ const { u, r } = run("1〜2LDK", BOTH); ok(r.changed && u.floor_plan === "1LDK・2K・2DK・2LDK", "on: 1〜2LDK", u); }
{ const { u, r } = run("1K以外", { FLOOR_PLAN_COLUMN_SYMBOLS: "on" }); ok(!r.changed && u.floor_plan === "1K以外" && !("other_requests" in u), "NEG_UPPER off: 今まで通り書き換えない", u); }
{ const { u, r } = run("1K以外", { FLOOR_PLAN_COLUMN_NEG_UPPER: "on" }); ok(!r.changed && u.floor_plan === "1K以外", "SYMBOLS off: 書き換えない（親のスイッチの下）", u); }
{ const { u, r } = run("1DK希望（1Kは不可）", BOTH); ok(!r.changed && u.floor_plan === "1DK希望（1Kは不可）", "on でも混ざった文は書き換えない", u); }
{ const { u, r } = run("1DK・1LDK", BOTH); ok(!r.changed && u.floor_plan === "1DK・1LDK", "記号だけは今まで通り", u); }
ok(!floorPlanNegUpperOn({}) && floorPlanNegUpperOn({ FLOOR_PLAN_COLUMN_NEG_UPPER: "on" }), "FLOOR_PLAN_COLUMN_NEG_UPPER 既定 off");

// ── Q11 階の NG（parseEquipmentWants）
const floorLabels = (c: Record<string, string>, on: boolean) => {
  const keep = process.env.FLOOR_NG_SECOND_READ;
  process.env.FLOOR_NG_SECOND_READ = on ? "on" : "off";
  try { const w = parseEquipmentWants(c); return { labels: w.wants.filter((x) => x.key === "floor" || x.key === "floor2").map(wantLabel), w }; }
  finally { if (keep === undefined) delete process.env.FLOOR_NG_SECOND_READ; else process.env.FLOOR_NG_SECOND_READ = keep; }
};
{
  const off = floorLabels({ ng_points: "2階NG" }, false), on = floorLabels({ ng_points: "2階NG" }, true);
  ok(off.labels.length === 0 && off.w.uncovered.some((u) => u.text === "2階NG"), "off: 2階NG は今まで通り読めない（uncovered）", off);
  ok(on.labels.join() === "2階NG（基本は1階希望・3階以上の希望の可能性あり）" && !on.w.uncovered.length, "on: 2階NG＝2階だけ外す・基本は1階希望（決め打ちしない）", on.labels);
}
ok(floorLabels({ ng_points: "2階NG[必須]", preferences: "1階希望" }, true).labels.join() === "2階NG（1階希望）", "on: 1階希望の文があれば 1階希望と読む");
ok(floorLabels({ ng_points: "2階NG", preferences: "3階以上" }, true).labels.join() === "3階以上", "on: 文に3階以上があればそれが勝つ（3階以上の希望を読み分ける）");
ok(floorLabels({ ng_points: "1階・2階NG[必須]" }, true).labels.join() === "3階以上", "on: 1階・2階NG＝3階以上（本番 382d4296 の形・floor_min 3 と同じ）");
ok(floorLabels({ ng_points: "1階・2階NG[必須]" }, false).labels.join() === "2階以上", "off: 1階・2階NG は今まで通り 2階以上");
ok(floorLabels({ ng_points: "1階NG" }, true).labels.join() === "2階以上" && floorLabels({ ng_points: "4階以上NG" }, true).labels.join() === "3階以下", "on: 1階NG・4階以上NG は変えない");
ok(floorLabels({ other_requests: "5階" }, true).labels.length === 0, "on: NG 欄でない「5階」は読まない（NG の語が無い）");
{
  // 照らし: 2階の部屋だけ ×・1階と3階は ○
  const w = floorLabels({ ng_points: "2階NG" }, true).w;
  const fact = (floor: number) => ({ floor, basement: false, items: { floor2: { status: floor >= 2 ? "ok" : "ng", evidence: `${floor}階` } } }) as unknown as ListingEquipment;
  const res = (f: number) => matchEquipment(w, fact(f)).rows.find((r) => r.want.key === "floor")?.result;
  ok(res(2) === "ng" && res(1) === "ok" && res(3) === "ok", "照らし: 2階だけ ×", [res(1), res(2), res(3)]);
}

// ── 段の表（既定 off）
const ss = readFileSync("app/lib/switch-stage.ts", "utf8");
ok(ss.includes('{ name: "FLOOR_PLAN_COLUMN_NEG_UPPER", defaultStage: { kind: "off" } }') && ss.includes('{ name: "FLOOR_NG_SECOND_READ", defaultStage: { kind: "off" } }'), "段の表に2本（既定 off）");

console.log(`floor-plan-neg-upper: ${pass} pass / ${fail} fail`);
if (fail) process.exitCode = 1;
