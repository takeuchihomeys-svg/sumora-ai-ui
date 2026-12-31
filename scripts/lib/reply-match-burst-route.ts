// scripts/lib/reply-match-burst-route.ts — 返信の一致の物差しで、竹内さん（スタッフ）の道を「番の返事のまとまり（burst）」で決める（純関数・DB/LLM なし）
//
// 2026-12-23 作業員W1（統括役の頼み・竹内さんの決め 9e0ef8e5「詰まりはまず埋める」・KB a42e7458 の外れの表の物差し）:
//   本番の外れ 12/02〜19 の「AIX の番を返信にした」20番を両側から読むと、11番は物差しの穴だった:
//   classifyTurn は番の窓（次のお客様の発言まで・最大24時間）に AIX が1つでもあると、竹内さんの道を AIX にしていた。
//   見張り（line-watch-judge）は返事のまとまりを burst の印で持っているのに、物差しは使っていなかった。
//
// 決めは本物の外れの表の作り（W2 scripts/lib/realmiss-table.ts・統括役の採用 12/23）と同じ3つ。表の数と本番の数を同じ番で比べられるように、値も同じ:
//   ① 道はまとまりの送信だけで決める（まとまり＝見張りの印・line-watch-judge の BURST_GAP_MIN=10・BURST_SPAN_MIN=30。印の無い古い形は「まとまりの中」）
//      後の AIX（翌日の内覧の挨拶・前の番の約束の見積書）は番の道にしない 実物 21697・22179・20390
//   ② 人の返事が無く、まとまりで押した AIX が内覧当日・内覧後の挨拶（greeting_viewing）だけ、かつ手打ちが全部 押した時刻の±3分の内（挨拶の文）の番は数えない
//      実物 19903・22021・22086（時刻の分からない手打ちは人の返事とみなす）
//   ③ まとまりの後、同じ窓（お客様の最後の通の後〜次のお客様の通の前・最長24時間＝見張りの staffWindowOf）で約束を果たす AIX
//      （確認の結果→2段:check・物件→2段:pickup・見積書→2段:estimate）を送った番は、その約束もスタッフの道の符号に入れる。AIX の符号そのものは入れない
//      AI の道の符号が全部スタッフの符号に入っていれば道は一致（＝表の mustNot が空）。実物 20643 は一致・19520・21054・21342 は AI が
//      スタッフの言わない約束を足した外れのまま（返信どうしの番は今まで通り中身を比べる）
//   表と違える所（理由）:
//   ④ AI の下書きもブレインの道も種類も無い番は数えない（実物 24873）。本番の物差しは本番の AI の道を比べる物で、道が無い番を「AIX の番を返信にした」に
//      数えると外れの元を取り違える。表は試験でブレインが作り直すので問題にしてよい
//   表だけの外し（申込以降の文・スタッフだけが知る事の手打ち・型の字 M/?/S）は物差しには入れない（物差しは今まで通り会話の状態で申込以降を外す）
//   既定 off（段の表 REPLY_MATCH_BURST_ROUTE）。記録だけの物差し（ブレインの判断・文は変えない）。on にする時は古い数え方と新しい数え方を並べて竹内さんに見せる。
import { staffActsOf } from "../../app/lib/customer-sim-shadow";
import { stagedOnGlobal } from "../../app/lib/staged-global";

export const replyMatchBurstRouteOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}) => stagedOnGlobal("REPLY_MATCH_BURST_ROUTE", env);

export type BurstRouteInput = {
  customer_turn_at: string;
  customer_last_at?: string | null;
  draft_last?: string | null;
  brain_reply_mode?: string | null;
  brain_action?: string | null;
  verdict_detail?: Record<string, unknown> | null;
  staff_texts?: unknown;
  staff_aix?: unknown;
};
export type BurstSkip = "greeting_only" | "no_ai_output";
export type BurstRoute = {
  /** 数えない理由（無ければ null） */
  skip: BurstSkip | null;
  /** 番の返事のまとまりで決めた竹内さん（スタッフ）の道 */
  staffRoute: "reply" | "aix" | null;
  /** スタッフの道の符号（まとまりの送信＋まとまりの後に果たした約束）＝表の accept と同じ */
  staffCodes: string[];
  /** 本番の AI の道の符号（ブレインが AIX ならその種類・返信なら下書きの約束） */
  aiCodes: string[];
  /** AI の符号のうちスタッフの符号に無い物＝表の mustNot と同じ（空なら道は一致） */
  mustNot: string[];
  /** AI は返信・スタッフはまとまりで AIX の番で、AI の約束が全部スタッフの AIX（まとまり・その後）で果たされた（道の一致に数える） */
  twoStageFulfilled: boolean;
  /** 番の道に入れなかった後の AIX の種類 */
  laterIgnored: string[];
  why: string;
};

/** ② 挨拶の文とみなす間（押した時刻から±3分・実物は同じ分〜2分後）。表の作りと同じ値 */
export const GREETING_TEXT_MS = 3 * 60_000;
/** ② 内覧当日・内覧後の挨拶（greeting_viewing は内覧前の当日の挨拶と内覧後のお礼の両方） */
export const GREETING_ONLY_AIX: ReadonlySet<string> = new Set(["greeting_viewing"]);

type Press = { type: string; atMs: number | null; burst: boolean | null };
type Txt = { text: string; atMs: number | null; burst: boolean | null };
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const uniq = <T,>(xs: T[]): T[] => [...new Set(xs)];
const msOf = (v: unknown): number | null => { const t = Date.parse(String(v ?? "")); return Number.isFinite(t) ? t : null; };
const flagOf = (v: unknown): boolean | null => (typeof v === "boolean" ? v : null);

/** ① まとまりの中か（印が無い時は中） */
export const inBurst = (x: { burst: boolean | null }): boolean => x.burst !== false;
/** スタッフが押した AIX（行の staff_aix・押した順。行が空の古い形だけ見張りの名前 verdict_detail.staff_aix＝まとまりか分からない） */
export function staffPressesOf(t: Pick<BurstRouteInput, "verdict_detail" | "staff_aix">): Press[] {
  const row = arr(t.staff_aix).map((x): Press => (typeof x === "string"
    ? { type: x.trim(), atMs: null, burst: null }
    : { type: String((x as { aix_type?: unknown })?.aix_type ?? "").trim(), atMs: msOf((x as { at?: unknown })?.at), burst: flagOf((x as { burst?: unknown })?.burst) }))
    .filter((p) => p.type);
  if (row.length) return row;
  return uniq(arr((t.verdict_detail ?? {}).staff_aix).map((s) => String(s).trim()).filter(Boolean)).map((type) => ({ type, atMs: null, burst: null }));
}
/** スタッフの手打ちの文（AIX の文は見張りが除いている） */
export function staffTextsOf(t: Pick<BurstRouteInput, "staff_texts">): Txt[] {
  return arr(t.staff_texts).map((x): Txt => (typeof x === "string"
    ? { text: x, atMs: null, burst: null }
    : { text: String((x as { text?: unknown })?.text ?? ""), atMs: msOf((x as { at?: unknown })?.at), burst: flagOf((x as { burst?: unknown })?.burst) }))
    .filter((x) => x.text.trim());
}
/** ② 人の返事が無く、最初の送信（まとまり）が内覧当日・内覧後の挨拶だけの番 */
export function greetingOnlyFirstSend(t: Pick<BurstRouteInput, "verdict_detail" | "staff_aix" | "staff_texts">): boolean {
  const ps = staffPressesOf(t).filter(inBurst);
  if (!ps.length || !ps.every((p) => GREETING_ONLY_AIX.has(p.type))) return false;
  return staffTextsOf(t).filter(inBurst).every((x) => x.atMs !== null && ps.some((p) => p.atMs !== null && Math.abs((x.atMs as number) - p.atMs) <= GREETING_TEXT_MS));
}

// ─── 道の符号（試験の採点 scripts/lib/brain-exam-score.ts と同じ語彙・表の作りと同じ） ───
const PROMISE_KIND: ReadonlyArray<[string, string]> = [["check_promise", "check"], ["pickup_promise", "pickup"], ["estimate_promise", "estimate"]];
/** 返信の言った事 → 道の符号（約束があれば 2段:<種類>・無ければ 返信） */
export function replyCodesOf(acts: Iterable<string>): string[] {
  const s = new Set([...acts].map(String));
  const kinds = PROMISE_KIND.filter(([a]) => s.has(a)).map(([, k]) => `2段:${k}`);
  return kinds.length ? kinds : ["返信"];
}
const PROP_RE = /^property_(?:send|recommendation|pickup|search)$/;
/** AIX の種類 → 道の符号（物件の4種は族・物件確認した の族は property_check_result） */
export function aixCodeOf(action: string | null | undefined): string | null {
  const a = String(action ?? "").trim();
  if (!a) return null;
  if (PROP_RE.test(a)) return "AIX:物件";
  if (a === "property_check_result" || a === "acknowledge_check") return "AIX:property_check_result";
  return `AIX:${a}`;
}
/** その AIX を果たす約束の返信（見張りの two_stage_fulfilled と同じ組） */
export function fulfilCodeOf(aixCode: string): string | null {
  if (aixCode === "AIX:property_check_result") return "2段:check";
  if (aixCode === "AIX:物件") return "2段:pickup";
  if (aixCode === "AIX:estimate_sheet") return "2段:estimate";
  return null;
}
const actsField = (vd: Record<string, unknown>, k: string): string[] | null => (Array.isArray(vd[k]) ? (vd[k] as unknown[]).map(String) : null);
const isCode = (x: string | null): x is string => !!x;
/** ①③ スタッフの道の符号（まとまりの送信＋まとまりの後に約束を果たした AIX の約束・AIX の符号そのものは入れない） */
export function staffCodesOf(t: BurstRouteInput, staffRoute: "reply" | "aix"): string[] {
  const ps = staffPressesOf(t);
  const later = uniq(ps.filter((p) => !inBurst(p)).map((p) => p.type)).map(aixCodeOf).filter(isCode).map(fulfilCodeOf).filter(isCode);
  if (staffRoute === "aix") {
    const aix = uniq(ps.filter(inBurst).map((p) => p.type)).map(aixCodeOf).filter(isCode);
    return uniq([...aix, ...aix.map(fulfilCodeOf).filter(isCode), ...later]);
  }
  const acts = actsField(t.verdict_detail ?? {}, "staff_acts") ?? [...staffActsOf(staffTextsOf(t).filter(inBurst).map((x) => x.text).join("\n"))];
  return uniq([...replyCodesOf(acts), ...later]);
}
/** 本番の AI の道の符号（ブレインが AIX ならその種類・返信なら下書きの言った事） */
export function aiCodesOf(t: BurstRouteInput, aiRoute: "reply" | "aix"): string[] {
  const vd = t.verdict_detail ?? {};
  if (aiRoute === "aix") { const c = aixCodeOf(t.brain_action || String(vd.brain_aix ?? "")); return c ? [c] : ["AIX"]; }
  return replyCodesOf(actsField(vd, "draft_acts") ?? [...staffActsOf(String(t.draft_last ?? ""))]);
}

/** 1つの番の竹内さん（スタッフ）の道を返事のまとまりで決める（純関数） */
export function burstRouteOf(t: BurstRouteInput): BurstRoute {
  const presses = staffPressesOf(t);
  const texts = staffTextsOf(t);
  const laterIgnored = presses.filter((p) => !inBurst(p)).map((p) => p.type);
  const vd = (t.verdict_detail ?? {}) as Record<string, unknown>;
  const aiRoute: "reply" | "aix" = t.brain_reply_mode === "aix" || vd.path === "AIX" ? "aix" : "reply";
  const none = { staffCodes: [] as string[], aiCodes: [] as string[], mustNot: [] as string[], twoStageFulfilled: false, laterIgnored };

  // ② 内覧の挨拶だけ（番に人が返事をしていない）。表と同じ決めを先に（両方に当たる番の札を表と揃える）
  if (greetingOnlyFirstSend(t)) return { ...none, skip: "greeting_only", staffRoute: null, why: "最初の送信が内覧当日・内覧後の挨拶だけ" };
  // ④ AI の道が無い（下書きもブレインの道も種類も無い）
  if (!String(t.draft_last ?? "").trim() && !t.brain_reply_mode && !String(t.brain_action ?? "").trim() && aiRoute === "reply") {
    return { ...none, skip: "no_ai_output", staffRoute: null, why: "AI の下書きもブレインの道も無い" };
  }

  // ① まとまりの道（まとまりに何も無い時は今まで通り窓の全部）
  const staffRoute: "reply" | "aix" | null = presses.some(inBurst) ? "aix" : texts.some(inBurst) ? "reply" : presses.length ? "aix" : texts.length ? "reply" : null;
  if (!staffRoute) return { ...none, skip: null, staffRoute: null, why: "" };
  // ③ スタッフの符号（まとまりの後に果たした約束も）と AI の符号
  const staffCodes = staffCodesOf(t, staffRoute);
  const aiCodes = aiCodesOf(t, aiRoute);
  const mustNot = aiCodes.filter((x) => !staffCodes.includes(x));
  const twoStageFulfilled = aiRoute === "reply" && staffRoute === "aix" && mustNot.length === 0;
  const why = twoStageFulfilled ? `AI の約束（${aiCodes.join("・")}）をスタッフの AIX が果たした`
    : laterIgnored.length && staffRoute === "reply" ? `後の AIX（${laterIgnored.join("・")}）は番の道に入れない` : "";
  return { skip: null, staffRoute, staffCodes, aiCodes, mustNot, twoStageFulfilled, laterIgnored, why };
}
