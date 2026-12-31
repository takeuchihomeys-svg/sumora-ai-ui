// app/lib/reply-match-map.ts — 返信の一致（reply_match_28d＝90% の数）の番を、毎朝の地図の木の番にする（純関数だけ・DB/LLM なし）
//
// 2027-01-01 統括役（台帳 #2190 ①）: 竹内さん 01/01 2時台「これでさ、外れてる部分やさ、弱い部分とかをさ、ちゃんと深掘りしてさ、原因とか見つけてさ、
//   強化したり土台作ったりとかってするような仕組みになってるのかな。なってなければちゃんとそのように仕組みして、で絶対それするように」。
//   前の形: 90% の数（reply_match_28d）は毎朝の木（MAP_ROOTS）に割り方が無かった（builder null）。外れ18番（12/04〜12/31・57番中39番が一致＝68.4%）の型が、
//   毎朝の穴（場面の段で外れ3以上・作業の無い所）と台帳の行（地図の穴:）に乗らず、深掘りは人が思い出した時だけだった。
//   この部品: 見張りの判定の欄（verdict・scene_key・verdict_detail の reason／missing_acts／extra_acts／facts.staffOnly）から、場面 → 外れの型 → 原因 の番を作る。
//   数え方は reply_match_28d と同じ（scripts/lib/owner-model-metrics の replyMatchDaysOf: same／same_meaning が一致・判定なしと na と試しの会話は外す）
//   ＝木の根の値は朝の 90% の数と同じになる（試験 app/lib/__tests__/reply-match-map.test.ts が本番の 57番の形で止める）。
//   外れの型は見張りの reason（app/lib/line-watch-judge）・原因は missCauseOf（app/lib/auto-reply-map）。どちらも数え方を新しく作らない。
import { missCauseOf } from "./auto-reply-map";
import { sceneOfWatchKey, type MapCause, type MapMiss, type MapTurn } from "./metric-map";
import { isTestConversation } from "./test-conversations";

/** 出所の台本（scripts/audit-reply-match-tree.ts）の1行。顧客の文・下書きの文・事実の中身は持たない（事実はスタッフだけの数だけ） */
export type ReplyMatchTreeRow = {
  id: number;
  /** 会話の id（台本は試しの会話を外してから書くので、無くてもよい） */
  conv?: string | null;
  at: string;
  verdict: string | null;
  sceneKey: string | null;
  brainAix?: string | null;
  reason?: string | null;
  missingActs?: readonly string[] | null;
  extraActs?: readonly string[] | null;
  /** verdict_detail.facts.staffOnly の数（中身は読まない） */
  staffOnly?: number | null;
};

/** 一致の判定（replyMatchDaysOf と同じ線） */
export const REPLY_MATCH_OK: ReadonlySet<string> = new Set(["same", "same_meaning"]);

/** 見張りの理由 → 外れの型。無い理由は watch_other（木に出して見つける＝黙って読み違いに入れない） */
export const REASON_MISS: Readonly<Record<string, MapMiss>> = {
  text_but_aix: "reply_not_aix", text_but_staff_fact: "reply_not_aix", aix_other: "aix_kind", aix_but_text: "aix_but_text", text_plus_aix: "text_plus_aix",
  no_reply_needed_but_sent: "no_reply_needed", ask_diff: "ask_diff", fact_conflict: "fact_conflict", fact_one_side: "fact_one_side",
  wording_far: "wording_far", wording_far_v2: "wording_far",
  acts_missing: "acts_missing", acts_extra: "acts_extra", acts_conflict: "acts_conflict",
};

/** 約束の名前の並び（鍵の区切りの字 / = → は _ に・同じ名前は1つ・名前の順） */
const actKey = (xs: readonly string[] | null | undefined): string =>
  [...new Set((xs ?? []).map((x) => String(x).trim().replace(/[/=→]/g, "_")).filter(Boolean))].sort().join("+");

/** 外れの型（純関数）: 約束の型は約束の名前まで（acts_missing:pickup_promise）・取り違えは「抜け→足し」（acts_conflict:pickup_promise→check_promise） */
export function replyMatchMissOf(r: Pick<ReplyMatchTreeRow, "reason" | "missingActs" | "extraActs">): MapMiss {
  const base = REASON_MISS[String(r.reason ?? "")] ?? "watch_other";
  const miss = actKey(r.missingActs), extra = actKey(r.extraActs);
  if (base === "acts_missing" && miss) return `acts_missing:${miss}`;
  if (base === "acts_extra" && extra) return `acts_extra:${extra}`;
  if (base === "acts_conflict" && (miss || extra)) return `acts_conflict:${miss || "—"}→${extra || "—"}`;
  return base;
}

/**
 * 原因（純関数）: missCauseOf（auto-reply-map・本文で確かめた当て方）を地図の原因に。
 *   aix（スタッフは AIX・スタッフだけの事実）と、返信か AIX かの取り違え（aix_but_text・text_plus_aix）は「返信か AIX かの判断の誤り」。
 *   staff_only は「AI が知り得ない」で片付けない箱（CLAUDE.md 外れの見方: 材料が届いていないか、AIX で送る番かを本文で分ける）。
 *   決まった計算で分からない型（AIX の種類違い・理由なし）は読み違いの箱（本文で読んで直す）。
 */
export function replyMatchCauseOf(r: Pick<ReplyMatchTreeRow, "reason" | "staffOnly">): MapCause {
  const reason0 = String(r.reason ?? "");
  const reason = reason0 === "wording_far_v2" ? "wording_far" : reason0;
  if (reason === "aix_but_text" || reason === "text_plus_aix") return "aix_turn_as_reply";
  const n = Math.max(0, Math.floor(Number(r.staffOnly ?? 0)) || 0);
  const c = missCauseOf({ reason, facts: { staffOnly: Array.from({ length: n }, () => 1) } });
  return c === "aix" ? "aix_turn_as_reply" : c === "material" ? "material" : c === "staff_only" ? "staff_only" : c === "style" ? "style" : "misread";
}

/** 木の番（純関数）: 判定の無い番・na・試しの会話は外す（reply_match_28d と同じ）・一致は miss=ok（原因なし）・場面は見張りの scene_key を地図の場面に */
export function replyMatchTurnsOf(rows: readonly ReplyMatchTreeRow[]): MapTurn[] {
  const out: MapTurn[] = [];
  for (const r of rows) {
    const v = String(r.verdict ?? "");
    if (!v || v === "na" || (r.conv && isTestConversation(r.conv))) continue;
    const ok = REPLY_MATCH_OK.has(v);
    out.push({ id: r.id, kind: "reply", scene: sceneOfWatchKey(r.sceneKey, r.brainAix ?? null), miss: ok ? "ok" : replyMatchMissOf(r), cause: ok ? null : replyMatchCauseOf(r) });
  }
  return out;
}
