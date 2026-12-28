// app/lib/pref-map-tiers.ts — こだわりの地図（condition_tiers.pref_map）で段を決める②・0件／少ない時のゆるめる順③（作業員D・2026-12-09・統括役の頼み）
//
// 作業員C の地図（app/lib/pref-map.ts）の上に積む。約束: 地図は readPrefMap だけで読む・自分のスイッチ（off）の中で使う・
//   condition_tiers は書かない（API の出口で返す段に重ねるだけ＝pref_map を消す事が無い）。地図が無い時は今とまったく同じ段を返す。
//
// ② PREF_MAP_TIERS（既定 off）: 第二の段でどの項目を替えるかを地図で決める
//   - 地図で「必須」「NG」の項目は第二の段で替えない（お客様が譲らない物を第二でゆるめない）。替える物が無くなったら第二の段を作らない（「条件を1つ変えた物も」の頼みは残す）
//   - 地図で一番先にゆるめてよい（relax_rank が一番小さい）項目が家賃で、第二の段が家賃を替えていない時は、第二の家賃＝第一＋1万（RENT_SECOND_TIER の1つの額の形と同じ・30万を超える人は作らない）
//   - 要確認（needs_check）の項目・地図に無い項目は今のまま（決めつけない）
// ③ PREF_MAP_RELAX_ORDER（既定 off）: condition_tiers.relax_order に、ゆるめる順（relaxOrderOf）を1手ずつの値で渡す。拡張は件数が0か5未満の時にこの順で1つずつ当てる
//   （Cursor への頼み H・memory/cursor_handoff_1208.md）。値が決まらない項目（設備・入居時期 等）は入れない。
import type { ConditionTiers, ConditionTier, CondItem } from "./condition-tiers";
import { tierLine, RENT_SECOND_STEP_YEN, RENT_SECOND_MAX_FIRST_YEN } from "./condition-tiers";
import { readPrefMap, prefItemOf, relaxOrderOf, PREF_KEY_JA, type PrefMap, type PrefKey } from "./pref-map";
import { stagedOnGlobal } from "./staged-global";

type Env = Record<string, string | undefined>;
export const prefMapTiersOn = (env?: Env) => stagedOnGlobal("PREF_MAP_TIERS", env);
export const prefMapRelaxOrderOn = (env?: Env) => stagedOnGlobal("PREF_MAP_RELAX_ORDER", env);

/** 徒歩・築年数を1手ゆるめる幅（スタッフの広げ方の目安・拡張の選べる値に寄せるのは拡張の側） */
export const RELAX_WALK_STEP_MIN = 5;
export const RELAX_AGE_STEP_YEARS = 10;

export type RelaxStep = { item: PrefKey; to: number | string | string[]; why: string };

const firmOf = (map: PrefMap, item: PrefKey) => {
  const p = prefItemOf(map, item);
  return !!p && !p.needs_check && (p.strength === "must" || p.strength === "ng");
};

/** ② 段に地図を当てる（純関数）。地図が無い・項目が無い時は t をそのまま返す */
export function applyPrefMapToTiers(t: ConditionTiers, map: PrefMap | null | undefined): ConditionTiers {
  if (!map || !map.items.length || !t.tiers.length) return t;
  const t1 = t.tiers[0];
  // 2026-12-28 作業員W1（#2024 ③）: 第二の段は rank で引く（第三希望だけの人の tiers[1] は段3）・段3は地図で替えずにそのまま後ろへ残す
  const sec = t.tiers.find((x) => x.rank === 2) ?? null;
  const rest3 = t.tiers.filter((x) => x.rank === 3);
  let t2: ConditionTier | null = sec ? { ...sec, changed: [...sec.changed] } : null;
  const notes: string[] = [];
  let touched = false;
  // 必須・NG の項目は第二で替えない
  if (t2) {
    for (const c of [...t2.changed]) {
      if (!firmOf(map, c)) continue;
      // 2026-12-27 統括役（SECOND_PREF_CUSTOMER_ONLY・KB a4fa6861）: お客様が「第二希望」と書いた項目は、地図の必須・NG の読みで第一に戻さない（お客様の言葉の方が細かい）
      if (t.second_rule === "customer_only" && (t2.said ?? []).some((x) => x.item === c)) continue;
      const q = prefItemOf(map, c)?.quote;
      if (c === "floor_plan") t2.floor_plans = [...t1.floor_plans];
      else if (c === "floor_area") { t2.room_jo_min = t1.room_jo_min; t2.floor_area_min = t1.floor_area_min; }
      else if (c === "rent") t2.rent_max = t1.rent_max;
      else if (c === "area") { delete t2.area_add; if (t1.area) t2.area = t1.area; }
      else continue; // 他の項目は段で値を持たない
      t2.changed = t2.changed.filter((x) => x !== c);
      notes.push(`${PREF_KEY_JA[c]}は${prefItemOf(map, c)?.strength === "ng" ? "NG" : "必須"}なので第二で替えない${q ? `「${q}」` : ""}`);
      touched = true;
    }
  }
  // 一番先にゆるめてよい項目が家賃なら、第二の家賃＝第一＋1万
  const firstRelax = relaxOrderOf(map)[0];
  // 2026-12-27 統括役（SECOND_PREF_CUSTOMER_ONLY・竹内さん 12/27 01時台「家賃も　そういったのは広げて検索したら大丈夫」）: 段の印 customer_only の時は作らない（推測の第二）
  if (t.second_rule !== "customer_only" && firstRelax === "rent" && t1.rent_max != null && t1.rent_max <= RENT_SECOND_MAX_FIRST_YEN && !(t2?.changed.includes("rent"))) {
    if (!t2) t2 = { ...t1, rank: 2, changed: [], line: "" };
    t2.rent_max = t1.rent_max + RENT_SECOND_STEP_YEN;
    t2.changed.push("rent");
    notes.push(`家賃は一番先にゆるめてよい（こだわりの地図）ので第二は+1万`);
    touched = true;
  }
  if (!touched) return t;
  const tiers: ConditionTier[] = [t1];
  if (t2 && (t2.changed.length || t2.relax)) {
    const areaTail = t2.area?.added && t2.changed.includes("area") ? `／エリアの第二: ${[...t2.area.added.stations, ...t2.area.added.wards].slice(0, 8).join("・")}` : "";
    tiers.push({ ...t2, line: `${tierLine(t2)}${areaTail}`, pref: notes });
  } else if (notes.length) {
    tiers[0] = { ...t1, pref: [...notes, "第二の段で替える物が無いので第二は作らない"] };
  }
  tiers.push(...rest3);
  return { ...t, tiers };
}

/** ③ ゆるめる順を1手ずつの値に（純関数）。地図が無い・順が無ければ [] */
export function relaxStepsOf(t: ConditionTiers, map: PrefMap | null | undefined): RelaxStep[] {
  const order = relaxOrderOf(map);
  if (!order.length || !t.tiers.length) return [];
  const t1 = t.tiers[0], t2 = t.tiers.find((x) => x.rank === 2) ?? null;
  const partNum = (item: CondItem, k: "minutes" | "years") => { const v = t.parts.filter((p) => p.item === item && (p.strength === "first" || p.strength === "must")).map((p) => p.norm?.[k]).filter((x): x is number => typeof x === "number"); return v.length ? Math.max(...v) : null; };
  const out: RelaxStep[] = [];
  for (const k of order) {
    const q = prefItemOf(map, k)?.quote;
    const why = `${PREF_KEY_JA[k]}をゆるめる（こだわりの地図の順 ${out.length + 1}）${q ? `「${q}」` : ""}`;
    if (k === "rent" && t1.rent_max != null) {
      const to = t2?.changed.includes("rent") && t2.rent_max != null ? t2.rent_max : t1.rent_max <= RENT_SECOND_MAX_FIRST_YEN ? t1.rent_max + RENT_SECOND_STEP_YEN : null;
      if (to != null) out.push({ item: k, to, why });
    } else if (k === "area" && t2?.changed.includes("area") && (t2.area?.added || t2.area_add?.length)) {
      out.push({ item: k, to: "second", why: `${why}・第二の段のエリア` });
    } else if (k === "floor_plan" && t2?.changed.includes("floor_plan") && t2.floor_plans.length) {
      out.push({ item: k, to: [...t2.floor_plans], why });
    } else if (k === "floor_area" && t2?.changed.includes("floor_area")) {
      out.push({ item: k, to: t2.floor_area_min ?? 0, why });
    } else if (k === "walk") {
      const m = partNum("walk", "minutes");
      if (m != null) out.push({ item: k, to: m + RELAX_WALK_STEP_MIN, why });
    } else if (k === "building_age") {
      const y = partNum("building_age", "years");
      if (y != null) out.push({ item: k, to: y + RELAX_AGE_STEP_YEARS, why });
    }
    // 設備・入居時期・初期費用・階・通勤・ペット・その他は1手の値が決まらないので入れない（拡張は今まで通り）
  }
  return out;
}

/** API の出口: 返す段に②③を重ねる。地図は保存した condition_tiers（storedTiers）から readPrefMap で読む。スイッチ off・地図なしは t のまま */
export function withPrefMapTiers(t: ConditionTiers | null, storedTiers: unknown, env?: Env): ConditionTiers | null {
  if (!t) return t;
  const tiersOn = prefMapTiersOn(env), relaxOn = prefMapRelaxOrderOn(env);
  if (!tiersOn && !relaxOn) return t;
  const map = readPrefMap({ condition_tiers: storedTiers });
  if (!map) return t;
  const t2 = tiersOn ? applyPrefMapToTiers(t, map) : t;
  if (!relaxOn) return t2;
  const steps = relaxStepsOf(t2, map);
  return steps.length ? { ...t2, relax_order: steps } : t2;
}
