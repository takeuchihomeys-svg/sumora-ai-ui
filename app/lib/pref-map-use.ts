// app/lib/pref-map-use.ts — こだわりの地図（pref-map.ts）を使う側 ⑤⑥⑦（純関数＋スイッチの読み・DB/LLM なし）
//
// 2026-12-09 作業員L 2代目（竹内さんの決定 12/09・設計知見 P1 f77f229c・統括役の割り当て ⑤⑥⑦）:
//   地図は readPrefMap だけで読む（作業員C の約束）。地図が無い・項目が無い・要確認（needs_check）の項目は今まで通り（何も変えない）。
//   ⑤ 送る物件の判定（PREF_MAP_JUDGE）: 判定は決定論のまま。保留の札が付いた項目を地図で見て、
//        必須（must）・NG の項目の外れ → 外す候補（drop）に上げる／第二（second）・要確認（unsure）の項目の外れ → 保留にしない（札は残す）／第一（first）は今まで通り保留
//      ⑤' 🌟の並べ（PREF_MAP_RANK）: 🌟を選ぶ DeepSeek の条件の文に地図の1行（prefMapLine）を足す（呼ぶ側で maskPII を通す）
//   ⑥ 送れる候補の2択の材料（SEARCH_RESULT_PREF_LINE）: 今送れる候補のうち、地図の必須を満たす数の1行
//   ⑦ 設備（PREF_MAP_EQUIP）: 資料の読み（照合）は決定論のまま。設備の希望の強さ（strong/soft）だけ地図から読む
//      （PREF_MAP_AIX_ABOUT）: AIX【物件について】→「設備について」の設備の先入れを、問いに設備の語が無い時は地図の強く言った・必須の設備から選ぶ
//   スイッチは全部 off から（段で読む・pref-map-use-server.ts）。ここはスイッチを読まない（property-brain は画面の束にも入る＝switch-stage を入れない）。
//   30日の実データ（scripts/count-pref-map-judge.ts）: 保留なのにスタッフが送った 24行・9会話（初期費用 12行・築年数 10行）。
//   築年数の10行は、強い条件で物件が少ない時にスタッフが築年数をゆるめた形（築年数を「絶対」と言ったお客様は0）＝地図の second で保留にしない所。
import { prefItemOf, prefMapLine, normQuote, PREF_KEY_JA, type PrefKey, type PrefMap, type PrefItem } from "./pref-map";

/** 地図の項目で強さを見てよいか（要確認に下げた項目は使わない＝今まで通り） */
function usable(x: PrefItem | null): x is PrefItem {
  return !!x && !x.needs_check;
}

// ═════════════════════════════════════════════════════════════════════════════
// ⑤ 送る物件の判定
// ═════════════════════════════════════════════════════════════════════════════

/** 保留の札 → 地図の項目（judgeProperty の保留の札のうち、お客様の希望の外れを表す物だけ。
 *  設備（EQUIP_*）は項目が1つにまとまっているので ⑦ の強さで扱う。AD・利益・同じ部屋・契約の形などはお客様の希望ではないので入れない） */
export const PREF_HOLD_CODE_ITEM: Readonly<Record<string, PrefKey>> = {
  RENT_OVER_110: "rent", RENT_UNDER_MIN: "rent",
  INITIAL_COST_NOT_ZERO: "initial_cost", INITIAL_COST_OVER_LIMIT: "initial_cost",
  FLOOR_PLAN_MISMATCH: "floor_plan",
  SQM_UNDER: "floor_area", ROOM_JO_SOFT_NG: "floor_area", ROOM_JO_IMG_NG: "floor_area", LDK_JO_NG: "floor_area",
  WALK_OVER: "walk",
  BUILDING_AGE_OVER: "building_age",
  PET_NG: "pet",
  MOVE_IN_LATE: "move_in",
};
/** 地図で必須の外れと読んで外す候補に上げた印（0点・property-brain の DROP_REASON_CODES に入れる＝後の付け直しでも外す候補のまま） */
export const PREF_MAP_MUST_DROP = "PREF_MAP_MUST_DROP";
/** 地図で第二・要確認の外れと読んで保留にしなかった札の尾（BUILDING_AGE_OVER → BUILDING_AGE_OVER_PREF_SOFT。
 *  点は元の札と同じ・保留の札の表に無い＝後の付け直し（画像・設備の読み）でも保留に戻らない） */
export const PREF_SOFT_SUFFIX = "_PREF_SOFT";
export const prefSoftBase = (code: string): string | null => (code.endsWith(PREF_SOFT_SUFFIX) ? code.slice(0, -PREF_SOFT_SUFFIX.length) : null);

export type PrefJudgeAdjust = { holds: string[]; drops: string[]; marks: string[]; rename: Record<string, string>; moved: Array<{ code: string; item: PrefKey; to: "drop" | "keep" }> };

/** 判定の保留・外す候補を地図で読み直す（地図が無い時はそのまま返す） */
export function prefMapJudgeAdjust(holds: ReadonlyArray<string>, drops: ReadonlyArray<string>, map: PrefMap | null | undefined): PrefJudgeAdjust {
  const out: PrefJudgeAdjust = { holds: [...holds], drops: [...drops], marks: [], rename: {}, moved: [] };
  if (!map || !map.items.length) return out;
  const keepHolds: string[] = [];
  for (const code of out.holds) {
    const key = PREF_HOLD_CODE_ITEM[code];
    const it = key ? prefItemOf(map, key) : null;
    if (!key || !usable(it) || it.strength === "first") { keepHolds.push(code); continue; }
    if (it.strength === "must" || it.strength === "ng") {
      keepHolds.push(code); // 札は保留の札のまま残し、外す候補の印を足す
      out.moved.push({ code, item: key, to: "drop" });
    } else {
      out.rename[code] = `${code}${PREF_SOFT_SUFFIX}`;
      out.moved.push({ code, item: key, to: "keep" });
    }
  }
  out.holds = keepHolds;
  if (out.moved.some((m) => m.to === "drop")) {
    out.marks.push(PREF_MAP_MUST_DROP);
    if (!out.drops.includes(PREF_MAP_MUST_DROP)) out.drops.push(PREF_MAP_MUST_DROP);
  }
  return out;
}

/** 物件の札（保存済みの reason_codes）が、地図の必須・NG の項目を外しているか（⑥ の数え） */
export function missesPrefMust(codes: ReadonlyArray<string> | null | undefined, map: PrefMap | null | undefined): PrefKey[] {
  if (!map) return [];
  const out: PrefKey[] = [];
  for (const c of codes ?? []) {
    if (c.endsWith(PREF_SOFT_SUFFIX)) continue; // 第二の外れ（必須ではない）
    const base = c.replace(/_HELD$/, "");
    const key = PREF_HOLD_CODE_ITEM[base] ?? (base === "RENT_OVER_130" || base === "RENT_OVER_MUST" ? "rent" : base === "FLOOR_PLAN_TOO_SMALL" ? "floor_plan" : base === "ROOM_JO_NG" ? "floor_area" : base === "PET_NG_MUST" ? "pet" : base === "MOVE_IN_LATE_MUST" ? "move_in" : undefined);
    if (!key || out.includes(key)) continue;
    const it = prefItemOf(map, key);
    if (usable(it) && (it.strength === "must" || it.strength === "ng")) out.push(key);
  }
  return out;
}

// ═════════════════════════════════════════════════════════════════════════════
// ⑥ 送れる候補の2択の材料（地図の必須を満たす数）
// ═════════════════════════════════════════════════════════════════════════════

/** 1行（地図に必須・NG の項目が無い・候補が0件の時は空） */
export function prefMustFitLine(rows: ReadonlyArray<{ reason_codes?: string[] | null; verdict?: string | null }>, map: PrefMap | null | undefined): string {
  if (!map || !rows.length) return "";
  const musts = map.items.filter((x) => usable(x) && (x.strength === "must" || x.strength === "ng"));
  if (!musts.length) return "";
  let fit = 0;
  const missBy = new Map<PrefKey, number>();
  for (const r of rows) {
    const miss = missesPrefMust(r.reason_codes, map);
    if (!miss.length) fit++;
    for (const k of miss) missBy.set(k, (missBy.get(k) ?? 0) + 1);
  }
  const missTxt = [...missBy.entries()].map(([k, n]) => `${PREF_KEY_JA[k]}の外れ ${n}件`).join("・");
  return `【送れる候補とこだわりの地図（材料）】今送れる候補 ${rows.length}件のうち、お客様の必須（${musts.map((x) => PREF_KEY_JA[x.item]).join("・")}）を全部満たすのは ${fit}件${missTxt ? `（${missTxt}）` : ""}。`
    + `${fit === 0 ? "必須を満たす候補が無い＝送れる物件の AIX ではなく、探す約束か AIX【全力サポート】の側も考える。" : "送る時は必須を満たす候補から選ぶ。"}決めるのはブレイン。`;
}

// ═════════════════════════════════════════════════════════════════════════════
// ⑦ 設備
// ═════════════════════════════════════════════════════════════════════════════

/** 地図の設備の項目が、この設備の希望を指しているか（項目の quote・value にその設備の語がある） */
function equipItemCovers(it: PrefItem, words: ReadonlyArray<string>): boolean {
  const hay = normQuote(`${it.quote ?? ""} ${it.value ?? ""}`);
  return words.some((w) => { const n = normQuote(w); return n.length >= 2 && hay.includes(n); });
}

/**
 * 設備の希望の強さを地図から読む（照合そのものは触らない）。
 *   地図の設備の項目（要確認でない）が、その希望の語（text・label）を含む時だけ:
 *     must → strong=true・soft=false ／ second・unsure → strong=false・soft=true ／ first → 今まで通り
 *   NG（mode=ng）の希望・語が当たらない希望は今まで通り
 */
export function prefMapEquipWants<W extends { mode: "must" | "ng"; strong: boolean; soft: boolean; text: string }>(wants: ReadonlyArray<W>, map: PrefMap | null | undefined, labelOf: (w: W) => string): W[] {
  const it = prefItemOf(map ?? null, "equipment");
  if (!usable(it) || it.strength === "first" || it.strength === "ng") return [...wants];
  return wants.map((w) => {
    if (w.mode !== "must" || !equipItemCovers(it, [labelOf(w), w.text])) return w;
    return it.strength === "must" ? { ...w, strong: true, soft: false } : { ...w, strong: false, soft: true };
  });
}

/**
 * AIX【物件について】→「設備について」の設備の先入れ。問いから設備が拾えた時はそれ（今まで通り）。
 *   拾えない時だけ、地図の設備の項目が必須か強く言った物なら、その value（無ければ quote）から設備の名前を拾う。
 *   equipmentFromQuestion を渡す（循環の import を避ける）
 */
export function prefMapAboutEquipment(fromQuestion: string, map: PrefMap | null | undefined, pick: (text: string) => string): string {
  if (fromQuestion) return fromQuestion;
  const it = prefItemOf(map ?? null, "equipment");
  if (!usable(it) || !(it.strength === "must" || it.emphasis)) return "";
  return pick(it.value ?? "") || pick(it.quote ?? "");
}

// ═════════════════════════════════════════════════════════════════════════════
// ⑤' 🌟の並べ
// ═════════════════════════════════════════════════════════════════════════════

/** 🌟の DeepSeek に渡す1行（地図が無い時は空・呼ぶ側で maskPII を通す） */
export function prefMapRankLine(map: PrefMap | null | undefined): string {
  const line = prefMapLine(map);
  return line ? `${line}（必須・NG は外さない・強く言った項目を優先・ゆるめる順の小さい項目から外れてよい）` : "";
}
