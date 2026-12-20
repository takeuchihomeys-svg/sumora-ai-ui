// 2026-12-09 作業員C（統括役の頼み）: 試験の地図の種（EXAM_PREF_MAP_SEED=columns）の試験
//   守り ① 旗 off は何も入れない ② 埋め戻しと同じ作り（backfillOf）・印 conv=examseed ③ 段 tiers 等は残し pref_map だけ ④ 種は外せる（戻せなかった回の残りを外す）
//        ⑤ 前（main）の子にも旗が渡る（defaultEnvOf が EXAM_ を残す）・構成の鍵に入る ⑥ 指紋の隣に種の有無 ⑦ 印 pref_map_seed
//   実行: npx tsx scripts/lib/__tests__/exam-pref-map-seed.test.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { prefMapSeedMode, seedFpText, seedConditionTiers, stripExamSeed, isExamSeeded, EXAM_SEED_CONV } from "../exam-pref-map-seed";
import { backfillOf } from "../pref-map-backfill-core";
import { defaultEnvOf } from "../exam-env-fp";
import { readPrefMap } from "../../../app/lib/pref-map";

let pass = 0, fail = 0;
const ok = (name: string, c: boolean, x?: unknown) => { if (c) pass++; else { fail++; console.log("NG", name, x ?? ""); } };

// ① 旗
ok("旗 off（無し・違う値）", prefMapSeedMode({}) === null && prefMapSeedMode({ EXAM_PREF_MAP_SEED: "on" }) === null);
ok("旗 columns", prefMapSeedMode({ EXAM_PREF_MAP_SEED: "columns" }) === "columns" && prefMapSeedMode({ EXAM_PREF_MAP_SEED: " Columns " }) === "columns");
ok("指紋の隣の字", seedFpText({ EXAM_PREF_MAP_SEED: "columns" }).startsWith("地図の種: columns") && seedFpText({}) === "地図の種: なし");

// ② 埋め戻しと同じ作り
const pc = { desired_area: "京橋行きやすいエリア", floor_plan: "1DK希望（1Kでも8畳あれば可）", rent_max: 80000, building_age: 20, walk_minutes: 10, move_in_time: "3月中" };
const at = "2026-12-08T09:40:33.042Z";
const base = { tiers: [{ n: 1 }], search_mode: { mode: "station" } };
const sd = seedConditionTiers(pc, at, base);
const bf = backfillOf({ ...pc, id: "x", status: null, condition_tiers: null }, at);
const map = readPrefMap(sd.tiers as { condition_tiers?: unknown } as never) ?? readPrefMap({ condition_tiers: sd.tiers });
ok("項目がある", sd.n > 0 && sd.n === bf.next?.items.length, sd);
ok("埋め戻しと同じ項目・強さ", JSON.stringify((sd.tiers as { pref_map: { items: unknown } }).pref_map.items) === JSON.stringify(bf.next?.items));
ok("印 conv=examseed", (sd.tiers as { pref_map: { conv: string } }).pref_map.conv === EXAM_SEED_CONV && isExamSeeded(sd.tiers));
ok("readPrefMap で読める（使う側が読む形）", !!map && map.items.length === sd.n);
ok("③ 段 tiers・search_mode は残す", JSON.stringify((sd.tiers as Record<string, unknown>).tiers) === JSON.stringify(base.tiers) && JSON.stringify((sd.tiers as Record<string, unknown>).search_mode) === JSON.stringify(base.search_mode));
ok("条件の列が空 → 入れない（元のまま・0）", (() => { const r = seedConditionTiers({ desired_area: null }, at, base); return r.n === 0 && r.tiers === base; })());
ok("pc なし → 元のまま", seedConditionTiers(null, at, null).tiers === null);
ok("元に種が残っていても、作り直す（重ねない）", (() => { const again = seedConditionTiers(pc, at, sd.tiers); return JSON.stringify(again.tiers) === JSON.stringify(sd.tiers); })());

// ④ 外す
ok("種を外すと元に戻る", JSON.stringify(stripExamSeed(sd.tiers)) === JSON.stringify(base));
ok("種だけの段は外すと null（YUMA の行に残さない）", stripExamSeed(seedConditionTiers(pc, at, null).tiers) === null);
ok("本物の地図（種でない）は外さない", (() => { const real = { pref_map: { v: 1, at, conv: "dd34f5b0", items: [], disagree: [] } }; return stripExamSeed(real) === real && !isExamSeeded(real); })());
ok("null・文字は種でない", !isExamSeeded(null) && !isExamSeeded("x") && stripExamSeed(null) === null);

// ⑤ 前（main）の子にも渡る
{
  const env = { EXAM_PREF_MAP_SEED: "columns", PREF_MAP_BRAIN: "on", SEARCH_RESULT_PREF_LINE: "on" };
  const fp = { hash: "h", text: "x", pairs: [["PREF_MAP_BRAIN", "on"], ["SEARCH_RESULT_PREF_LINE", "on"]] } as never;
  const m = defaultEnvOf(env, fp, {});
  ok("前の子: スイッチは既定に戻し、旗は残す", m.EXAM_PREF_MAP_SEED === "columns" && m.PREF_MAP_BRAIN === undefined && m.SEARCH_RESULT_PREF_LINE === undefined, m);
}

// 配線（brain-exam.ts）
const src = readFileSync(join(__dirname, "..", "..", "brain-exam.ts"), "utf8");
const fnOf = (name: string) => src.slice(src.indexOf(`async function ${name}(`), src.indexOf("\n}", src.indexOf(`async function ${name}(`)));
const ap = fnOf("applyPrefMapSeed"), rs = fnOf("restorePrefMapSeed"), rp = fnOf("restorePc");
ok("回の始めに前の回の種を旗に関わらず外す（戻せなかった時に残さない）", ap.indexOf("isExamSeeded(ct)") > 0 && ap.indexOf("isExamSeeded(ct)") < ap.lastIndexOf("if (!prefMapSeedMode()) return;"));
ok("控えは種を外した元の値", ap.includes("L.ctRestore = { id: yumaPc, ct: stripExamSeed(ct) }"));
ok("旗 on の時だけ入れる", ap.includes("seedConditionTiers(pc, at, L.ctRestore?.ct ?? null)") && ap.indexOf("seedConditionTiers") > ap.lastIndexOf("if (!prefMapSeedMode()) return;"));
ok("戻す: 控えの値を書く・失敗は次の回の始めで外す", rs.includes("update({ condition_tiers: cr.ct })") && rs.includes("examseed"));
ok("restorePc が先に種を戻す", rp.includes("await restorePrefMapSeed()"));
ok("問題の pc を写した後に呼ぶ", /await applyPrefMapSeed\(S\(\)\.yumaPc, p\.pc \?\? null, String\(p\.at \?\? ""\)\)/.test(src));
ok("⑤ 構成の鍵に prefMapSeed（種なしの前と比べない）", src.includes('...(prefMapSeedMode(mainEnv as Record<string, string | undefined>) ? { prefMapSeed: "columns" } : {})'));
ok("⑥ 指紋の隣に種の有無・meta にも", src.includes("スイッチの指紋: ${formatEnvFp(ENV_FP)}${prefMapSeedMode() ? `・${seedFpText()}` : \"\"}") && src.includes('...(prefMapSeedMode() ? { prefMapSeed: "columns" } : {}), envFp:'));
ok("⑦ 印 pref_map_seed（入れた番だけ）", src.includes("if (S().seedN && row.brain)") && src.includes("pref_map_seed: S().seedN!"));

console.log(`exam-pref-map-seed: ${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
