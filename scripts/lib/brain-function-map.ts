// scripts/lib/brain-function-map.ts — ブレインの働きの表（人の脳の6つの働きに今の部品を当てる・純関数・2026-11-29 作業員A）
//   竹内さん 11/29「スイッチも連携できる部分はちゃんと連携・ブレインは実際の人間の脳のように質高く強化されていくように」・統括役の頼み。
//   読み方は連携の地図（app/lib/linkage-map.ts・作業員L）と同じ「作る側 → 読む側」。部品ごとに地図の行の id（linkage）を付ける（地図に行が無い部品は null）。
//   on/off は env が無ければ表の codeDefault（コードの今の既定・11/29 に読んだ物）。shadow／log は「記録だけ＝判断に届かない」として on に数えない。
//   切れ目（gaps）は、前の働きから受けた物が次の働きに届かない所（表を作った時のコードの読み・直す順は統括役の決め 11/29）。
type Env = Record<string, string | undefined>;
export type Fn = "remember" | "notice" | "now" | "ahead" | "decide" | "learn";
export const FN_JA: Readonly<Record<Fn, string>> = { remember: "①覚える", notice: "②気づく", now: "③今を読む", ahead: "④先を読む", decide: "⑤決める", learn: "⑥学ぶ" };
export type Part = { fn: Fn; name: string; switch: string | null; codeDefault: "on" | "off" | "shadow" | "log"; linkage: string | null };
export const BRAIN_PARTS: readonly Part[] = [
  // ① 覚える（受ける: お客様の通・送った物・AIX の押下 → 渡す: ③④⑤の材料）
  { fn: "remember", name: "送った物件の記録", switch: null, codeDefault: "on", linkage: "read.sent_full" },
  { fn: "remember", name: "行動台帳・約束", switch: null, codeDefault: "on", linkage: "read.promise_read" },
  { fn: "remember", name: "お客様のカルテ", switch: "CUSTOMER_KARTE", codeDefault: "off", linkage: null },
  { fn: "remember", name: "やり取りの照らし（ブレイン）", switch: "CONDUCTOR_EXCHANGE_LEDGER_BRAIN", codeDefault: "off", linkage: "read.exchange" },
  { fn: "remember", name: "時系列の広い窓", switch: "SITUATION_TIMELINE_WIDE", codeDefault: "off", linkage: "read.timeline_wide" },
  { fn: "remember", name: "刺さった点", switch: "SENT_HOOK_POINTS", codeDefault: "on", linkage: "bridge.hooked_to_tool" },
  { fn: "remember", name: "引用の関心", switch: "SENT_QUOTE_INTEREST", codeDefault: "on", linkage: "bridge.interest_to_tool" },
  // ② 気づく・注目する（受ける: ①の材料 → 渡す: 指示書の重点 → ⑤・書き手）
  { fn: "notice", name: "材料の優先順位", switch: "MATERIAL_PRIORITY", codeDefault: "shadow", linkage: "read.material_index" },
  { fn: "notice", name: "統括の重点", switch: "CONDUCTOR_FOCUS", codeDefault: "shadow", linkage: "conductor.focus" },
  { fn: "notice", name: "触れない話題・繰り返しの範囲", switch: "CONDUCTOR_FOCUS_GUARD", codeDefault: "off", linkage: "conductor.focus" },
  { fn: "notice", name: "確かめる順番（P0）", switch: "CHECK_ORDER_GUIDE", codeDefault: "off", linkage: "conductor.check_order" },
  { fn: "notice", name: "統括の指示書", switch: "CONDUCTOR_BRIEF", codeDefault: "shadow", linkage: "conductor.brief" },
  { fn: "notice", name: "指示書が読まない材料を読む", switch: "BRIEF_READ_EXTRA", codeDefault: "off", linkage: "conductor.brief" },
  // ③ 今を読む（受ける: ①・今の通 → 渡す: 駅と状態 → ④⑤・指示書の route の欄）
  { fn: "now", name: "地図の駅の記録", switch: "APPLY_ROUTE_RECORD", codeDefault: "on", linkage: "read.route_map" },
  { fn: "now", name: "駅を指示書へ", switch: "ROUTE_TO_BRIEF", codeDefault: "on", linkage: "conductor.brief" },
  { fn: "now", name: "駅の中の状態", switch: "STATION_STATE_LINE", codeDefault: "off", linkage: "read.route_substate" },
  { fn: "now", name: "状態の文脈", switch: "SUBSTATE_CONTEXT", codeDefault: "off", linkage: "read.route_substate" },
  { fn: "now", name: "内覧後の状態", switch: "VIEWED_STATE_LINE", codeDefault: "off", linkage: "read.route_substate" },
  { fn: "now", name: "気持ちの読み", switch: "CUSTOMER_MINDSET", codeDefault: "on", linkage: "read.mindset" },
  { fn: "now", name: "潜在の5つ", switch: "LATENT_FIVE", codeDefault: "off", linkage: "read.latent_five" },
  { fn: "now", name: "7つの欄", switch: "BRAIN_SEVEN_FIELDS", codeDefault: "off", linkage: "read.seven" },
  { fn: "now", name: "番の読み", switch: "TURN_READ", codeDefault: "log", linkage: "read.turn_read" },
  { fn: "now", name: "今確かめられるか", switch: "CHECK_NOW_POSSIBLE_LINE", codeDefault: "off", linkage: "read.now_fulfillable" },
  // ④ 先を読む（受ける: ③の駅・入居の時期 → 渡す: 次の一手・この番の狙い → ⑤・書き手）
  { fn: "ahead", name: "番の目的・中期・仕込み", switch: "TURN_AIMS_AFTER", codeDefault: "on", linkage: "read.aims_after" },
  { fn: "ahead", name: "次の一手の選び直し", switch: "APPLY_ROUTE_NEXT_BY_TURN", codeDefault: "off", linkage: "read.route_map" },
  { fn: "ahead", name: "次の石", switch: "ROUTE_NEXT_STONE_LINE", codeDefault: "off", linkage: "read.route_map" },
  { fn: "ahead", name: "逆算の次の石", switch: "BACKPLAN_NEXT_STONE", codeDefault: "off", linkage: "read.route_map" },
  { fn: "ahead", name: "申込からの逆算", switch: "APPLY_ROUTE_BACKPLAN", codeDefault: "off", linkage: "read.route_map" },
  { fn: "ahead", name: "入居の時期で次の一手を分ける", switch: "ROUTE_MOVE_IN_LATER_SPLIT", codeDefault: "off", linkage: "read.route_map" },
  { fn: "ahead", name: "連鎖の見立て", switch: "CHAIN_INSIGHT_LINE", codeDefault: "off", linkage: "read.route_map" },
  // ⑤ 決める（受ける: ②〜④ → 渡す: 一手 → 書き手・AIX の文・⑥）
  { fn: "decide", name: "ブレインの判断・決め打ち", switch: null, codeDefault: "on", linkage: "read.brain" },
  { fn: "decide", name: "決め打ちを下げる", switch: "BRAIN_DEMOTE_ANSWERABLE_DIRECT", codeDefault: "off", linkage: "read.brain" },
  { fn: "decide", name: "AIX と返信の境目", switch: "AIX_BOUNDARY_LINE", codeDefault: "off", linkage: "read.brain" },
  { fn: "decide", name: "AIX の辞書", switch: "AIX_DICTIONARY_LINE", codeDefault: "off", linkage: "read.brain" },
  { fn: "decide", name: "AIX の札", switch: "AIX_STATE_CARD", codeDefault: "off", linkage: "read.brain" },
  { fn: "decide", name: "申込予測（決めに行く）", switch: null, codeDefault: "on", linkage: "read.apply_readiness" },
  { fn: "decide", name: "申込予測を7日の通で", switch: "APPLY_READINESS_WIDE", codeDefault: "off", linkage: "read.apply_readiness" },
  // ⑥ 振り返って学ぶ（受ける: ⑤の判断・実送信・成約 → 渡す: 学び → ②・試験の辞書）
  { fn: "learn", name: "統括の学び", switch: "CONDUCTOR_LESSONS", codeDefault: "shadow", linkage: "conductor.lessons" },
  { fn: "learn", name: "成約データの流れを統括へ", switch: "CONDUCTOR_DEAL_FLOW_LINE", codeDefault: "off", linkage: "conductor.intake" },
  { fn: "learn", name: "差分の学び（竹内さんの直し）", switch: null, codeDefault: "on", linkage: "next.ledger" },
  { fn: "learn", name: "手直しの数", switch: "AIX_EDIT_COUNT_RECOMMENDATION", codeDefault: "off", linkage: null },
  { fn: "learn", name: "本番の見張り（悪化で戻す）", switch: null, codeDefault: "on", linkage: "next.measure" },
];
export type Gap = { from: Fn; to: Fn; what: string; plan: string };
export const BRAIN_GAPS: readonly Gap[] = [
  { from: "notice", to: "decide", what: "重点・優先順位が shadow＝判断と書き手に届かない", plan: "MATERIAL_PRIORITY・CONDUCTOR_BRIEF を shadow の当たりが十分な場面だけ段階で on（既定 off）" },
  { from: "learn", to: "notice", what: "学びが shadow＝統括に戻らない", plan: "CONDUCTOR_LESSONS を学びの行が多い場面だけ段階で on・学びの候補は L の CONDUCTOR_LESSONS_FROM_EXAM（A は朝の結果の読みの出口）" },
  { from: "now", to: "ahead", what: "先の駅（逆算・次の石・連鎖）が off＝狙いが今の駅だけ", plan: "試験の3つの条件で自動で on（ROUTE_MOVE_IN_LATER_SPLIT・APPLY_ROUTE_BACKPLAN）" },
  { from: "now", to: "decide", what: "駅の中の状態・潜在が off＝判断・書き手が粗い", plan: "弱い駅の効く問題から試験（STATION_STATE_LINE・SUBSTATE_CONTEXT）" },
  { from: "remember", to: "decide", what: "刺さった点・関心が記録だけ", plan: "数日の埋まりの後に SENT_HOOK_WEIGHT を試験" },
  { from: "decide", to: "decide", what: "AIX の境目・辞書・札が off", plan: "昼の届きの確かめから（a-bnd・a-dict・a-card）" },
];
export function partState(p: Part, env: Env = typeof process !== "undefined" ? process.env : {}): "on" | "off" | "shadow" | "log" {
  if (!p.switch) return p.codeDefault;
  const v = String(env[p.switch] ?? "").trim().toLowerCase();
  if (v === "on" || v === "off" || v === "shadow" || v === "log") return v;
  return p.codeDefault;
}
/** 働きごとの on の数・全部の数と切れ目の数（朝の1枚の1行） */
export function brainFunctionSummary(env?: Env): { byFn: Array<{ fn: Fn; on: number; n: number }>; gaps: number; line: string } {
  const byFn = (Object.keys(FN_JA) as Fn[]).map((fn) => { const ps = BRAIN_PARTS.filter((p) => p.fn === fn); return { fn, on: ps.filter((p) => partState(p, env) === "on").length, n: ps.length }; });
  const line = `${byFn.map((x) => `${FN_JA[x.fn]} on ${x.on}/${x.n}`).join("・")}・切れ目 ${BRAIN_GAPS.length}`;
  return { byFn, gaps: BRAIN_GAPS.length, line };
}
