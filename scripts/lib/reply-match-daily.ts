// scripts/lib/reply-match-daily.ts — 返信の一致の毎日の物差し（竹内さん本人の返信の番・30日と90日）（純関数・DB/LLM なし）
//
// 2026-12-03 作業員L 2代目（竹内さん 12/03「つくる」・統括役の頼み・CLAUDE.md「返信は100%一致が目標」の物差し）:
//   新しく作らず、見張り（line_watch_turns）が番ごとに既に付けている物を数える＝費用 0:
//     verdict（same／same_meaning／partial／different）・verdict_detail（書き手 staff_writer・理由 reason・言った事 draft_acts/staff_acts/missing_acts/extra_acts・
//     事実 facts.conflict/draftOnly/staffOnly）・ブレインの道 brain_reply_mode・最後の下書き draft_last・竹内さんの実送信 staff_texts／押した AIX staff_aix。
//   数える番: 書き手が竹内さん（verdict_detail.staff_writer＝takeuchi・端末で確かな物）・テストの会話と申込以降（reason out_of_scope・状態）は外す・
//     判定の対象外の理由（窓が閉じていない・重複・内覧の後のお礼・前の約束の AIX だけ・スタッフが送っていない 等）も外す。
//   ① 判断の一致: 竹内さんが返信（手打ちだけ）か AIX かと、AI（ブレイン）の道が同じか（約束の返信→その AIX を直接＝two_stage_fulfilled は一致）
//   ② 中身の一致: 返信の番で AI も返信・下書きがある番の verdict（same・same_meaning＝一致／partial／different）
//   ③ 直しの量: 下書きと実送信を edit-diff.classifyEdit で（none/tiny＝そのまま・small＝少し・large＝大きく・rewrite＝使わなかった）・下書きなしは別に数える
//   ④ 外れの元（CLAUDE.md の3つ）: 材料が届いていない（竹内さんだけが書いた事実・食い違う事実＝facts.staffOnly／conflict）／場面・決まりの読み違い
//     （言った事の違い＝missing_acts／extra_acts・AI だけが書いた事実 draftOnly・聞き返しの有無 ask・AI は AIX で竹内さんは返信）／AIX の番を返信にした（竹内さんは AIX・AI は返信）／分けられない物は未分類
//   一番の数（返信の一致）＝竹内さんの返信の番のうち、AI も返信で中身が一致した割合（100% が目標）
import { classifyEdit } from "../../app/lib/edit-diff";
import { DRAFT_SKIP_STATUSES } from "../../app/lib/conversation-status";
import { aixTurnByText, aixContentByText, aixSameTextTurn, aixEstimateSentByText } from "../../app/lib/aix-by-text-turn";
import { stagedOnGlobal } from "../../app/lib/staged-global";
import { burstRouteOf, replyMatchBurstRouteOn, staffTextsOf, inBurst } from "./reply-match-burst-route"; // 2026-12-23 W1（REPLY_MATCH_BURST_ROUTE・既定 off）

/** 2026-12-21 W2: AI は AIX・スタッフは AIX の中身を手打ちの番を判断の一致に数える（既定 off・段の表 REPLY_MATCH_AIX_BY_TEXT） */
export const replyMatchAixByTextOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}) => stagedOnGlobal("REPLY_MATCH_AIX_BY_TEXT", env);
/** 2026-12-24 W1（統括役 12/24・型E 12問）: ブレインの AIX と同じ種類の中身（申込の受け・保証会社・費用の内訳・内覧の予定の別の言い方）の手打ちも一致に数える（12/24 午後から既定 all・段の表 REPLY_MATCH_AIX_BY_TEXT_KINDS・aix-by-text-turn.aixContentByText） */
export const replyMatchAixByTextKindsOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}) => stagedOnGlobal("REPLY_MATCH_AIX_BY_TEXT_KINDS", env, { kind: "all" }); // 2026-12-24 W1 午後（統括役・KB 31314d83 ②「記録だけは試験なしで即 all」）: 既定 all（env=off で止まる）
/** 2026-12-24 W1（統括役 12/24「一致の物差しの穴2つ」(a)）: AI は AIX・スタッフの手打ちが AI の下書きと同じ文（見張りの文の近さ exact／acts_equal_close）の番を一致に（12/24 午後から既定 all・段の表 REPLY_MATCH_AIX_SAME_TEXT・aix-by-text-turn.aixSameTextTurn） */
export const replyMatchAixSameTextOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}) => stagedOnGlobal("REPLY_MATCH_AIX_SAME_TEXT", env, { kind: "all" }); // 2026-12-24 W1 午後（統括役・KB 31314d83 ②）: 既定 all（env=off で止まる）
/** 2026-12-24 W1（統括役 12/24「一致の物差しの穴2つ」(b)）: AI は見積書の AIX・スタッフは返事のまとまりで見積書を手で送った（過去形の送った文）番を一致に（既定 off・段の表 REPLY_MATCH_AIX_ESTIMATE_BY_TEXT・aix-by-text-turn.aixEstimateSentByText） */
export const replyMatchAixEstimateByTextOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}) => stagedOnGlobal("REPLY_MATCH_AIX_ESTIMATE_BY_TEXT", env);
/**
 * 2026-12-21 W2（統括役の頼み・型F と型M）: AI は返信・スタッフも同じ中身の文を送り（見張りの文の判定が same／same_meaning）、その後で AIX を押した番。
 *   後の AIX は次の手（確認の結果・見積書・内覧の後の挨拶・条件のヒアリング）で、この番の判断は返信どおり。今は押した AIX があるだけで道が違うと数えていた
 *   （12/09〜19: 型F 16番のうち4番・型M 16番の多く）。見張りの理由が AIX の判定（aix_*・two_stage_*）の番は今まで通り。既定 off（段の表 REPLY_MATCH_LATER_AIX）
 */
export const replyMatchLaterAixOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}) => stagedOnGlobal("REPLY_MATCH_LATER_AIX", env);
export function laterAixAfterSameText(o: { aiRoute: "reply" | "aix"; staffRoute: "reply" | "aix"; verdict: string | null; reason: string }): boolean {
  return o.aiRoute === "reply" && o.staffRoute === "aix" && (o.verdict === "same" || o.verdict === "same_meaning") && !/^(?:aix_|two_stage_|text_but_|text_plus_aix|text_same_plus_aix|first_text_same_plus_aix)/.test(o.reason);
}

/**
 * 2026-12-24 W1 午後（統括役・KB 31314d83 ②）: 一致の物差しの数え方の版。数え方が変わった日に一致の数字が跳ねるので、毎日の数字（quality_daily reply_turn:* の detail.measure・
 *   毎朝の1行）に版と、その日に on だった物差しの名前を残す。朝の報告で「質が上がった」と読み違えないため、前の数え方（下の DEFAULT_ALL を off に戻した数）も並べて出す。
 *   版の付け方: 物差しの既定を変えた日（2026-12-24＝AIX_BY_TEXT_KINDS・AIX_SAME_TEXT を既定 all）。既定を変える時は版と REPLY_MATCH_DEFAULT_ALL を同じコミットで変える。
 */
export const REPLY_MATCH_MEASURE_VERSION = "2026-12-24";
export const REPLY_MATCH_MEASURES = ["REPLY_MATCH_BURST_ROUTE", "REPLY_MATCH_AIX_BY_TEXT", "REPLY_MATCH_LATER_AIX", "REPLY_MATCH_AIX_BY_TEXT_KINDS", "REPLY_MATCH_AIX_SAME_TEXT", "REPLY_MATCH_AIX_ESTIMATE_BY_TEXT"] as const;
export type ReplyMatchMeasure = (typeof REPLY_MATCH_MEASURES)[number];
/** この版で既定 all にした物差し（前の数え方＝これを off に戻した数） */
export const REPLY_MATCH_DEFAULT_ALL: ReadonlyArray<ReplyMatchMeasure> = ["REPLY_MATCH_AIX_BY_TEXT_KINDS", "REPLY_MATCH_AIX_SAME_TEXT"];
const MEASURE_ON: Record<ReplyMatchMeasure, (env: Record<string, string | undefined>) => boolean> = {
  REPLY_MATCH_BURST_ROUTE: (env) => replyMatchBurstRouteOn(env), REPLY_MATCH_AIX_BY_TEXT: (env) => replyMatchAixByTextOn(env), REPLY_MATCH_LATER_AIX: (env) => replyMatchLaterAixOn(env),
  REPLY_MATCH_AIX_BY_TEXT_KINDS: (env) => replyMatchAixByTextKindsOn(env), REPLY_MATCH_AIX_SAME_TEXT: (env) => replyMatchAixSameTextOn(env), REPLY_MATCH_AIX_ESTIMATE_BY_TEXT: (env) => replyMatchAixEstimateByTextOn(env),
};
/** 今 on の物差しの名前（読み口と同じ既定・env で読む） */
export function replyMatchMeasuresOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): ReplyMatchMeasure[] {
  return REPLY_MATCH_MEASURES.filter((k) => MEASURE_ON[k](env));
}
/** 物差しを on の名前だけに決めて fn を回す（env は呼ぶ間だけ書き換えて戻す・前の数え方を並べる用） */
export function withReplyMatchMeasures<T>(on: ReadonlyArray<string>, fn: () => T, env: Record<string, string | undefined> = process.env): T {
  const old = REPLY_MATCH_MEASURES.map((k) => [k, env[k]] as const);
  try { for (const k of REPLY_MATCH_MEASURES) env[k] = on.includes(k) ? "on" : "off"; return fn(); }
  finally { for (const [k, v] of old) { if (v === undefined) delete env[k]; else env[k] = v; } }
}
/** 毎日の数字に残す数え方（版・on の名前・前の数え方の on） */
export type ReplyMatchMeasureInfo = { version: string; on: ReadonlyArray<string>; prevOn: ReadonlyArray<string> };
export function replyMatchMeasureInfo(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): ReplyMatchMeasureInfo {
  const on = replyMatchMeasuresOn(env);
  return { version: REPLY_MATCH_MEASURE_VERSION, on, prevOn: on.filter((k) => !REPLY_MATCH_DEFAULT_ALL.includes(k)) };
}

export type WatchTurn = {
  conversation_id: string;
  customer_turn_at: string;
  /** 番の最後のお客様の発言（REPLY_MATCH_BURST_ROUTE の「内覧の挨拶だけ」の線に使う・無ければ customer_turn_at） */
  customer_last_at?: string | null;
  conv_status?: string | null;
  verdict: string | null;
  verdict_detail: Record<string, unknown> | null;
  brain_reply_mode?: string | null;
  brain_action?: string | null;
  /** 見張りの場面（line_watch_turns.scene_key） */
  scene_key?: string | null;
  draft_last?: string | null;
  staff_texts?: unknown;
  staff_aix?: unknown;
};
export type Cause = "material" | "scene" | "aix_as_reply" | "unclassified";
export const CAUSE_JA: Record<Cause, string> = { material: "材料が届いていない", scene: "場面・決まりの読み違い", aix_as_reply: "AIX の番を返信にした", unclassified: "未分類" };
export type EditBucket = "asis" | "minor" | "major" | "unused";
export const EDIT_JA: Record<EditBucket, string> = { asis: "そのまま", minor: "少し直した", major: "大きく直した", unused: "使わなかった" };

/** 数えない理由（見張りの判定の対象外・申込以降） */
export const SKIP_REASONS: ReadonlySet<string> = new Set(["pending", "duplicate_turn", "out_of_scope", "no_staff", "no_staff_out_of_topic", "no_brain", "no_reply_needed_same", "no_reply_needed_but_sent", "after_viewing_greeting", "promise_fulfilment_only"]);
/** 申込以降の状態（conversation-status.DRAFT_SKIP_STATUSES の8つ・見張りの out_of_scope と同じ線） */
export const POST_APPLY_STATUSES: ReadonlySet<string> = DRAFT_SKIP_STATUSES;

const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const textsOf = (v: unknown): string[] => arr(v).map((x) => (typeof x === "string" ? x : String((x as { text?: unknown })?.text ?? ""))).filter((s) => s.trim());

export type TurnClass = {
  key: string;
  writerTakeuchi: boolean;
  skip: string | null;
  /** 竹内さんの道 */
  staffRoute: "reply" | "aix" | null;
  aiRoute: "reply" | "aix";
  judgeMatch: boolean | null;
  /** 返信の番（竹内さんが手打ちだけ）の時の中身 */
  content: "match" | "partial" | "different" | null;
  edit: EditBucket | "no_draft" | null;
  sim: number | null;
  cause: Cause | null;
  /** 場面の組（外れの時だけ）: 「場面｜AI がした事 → 竹内さんがした事」 */
  pair: string | null;
  /** 組の粗い型（外れの時だけ） */
  pairKind: string | null;
};

/**
 * 2026-12-03 統括役の頼み: 外れを「どの場面で、AI は何をして、竹内さんは何をしたか」の組にする（見張りが付けた物だけ）:
 *   場面＝line_watch_turns.scene_key・AI＝AIX の種類か返信の言った事 draft_acts（＋AI だけの事実・聞き返し）・竹内さん＝押した AIX か返信の言った事 staff_acts（＋聞き返し）
 */
export function pairOf(t: WatchTurn, vd: Record<string, unknown>, aiRoute: "reply" | "aix", staffRoute: "reply" | "aix"): string {
  const acts = (v: unknown) => arr(v).map(String).filter(Boolean).sort().join("+");
  const ask = Array.isArray(vd.ask) && vd.ask.length === 2 ? (vd.ask as boolean[]) : null;
  const factsD = arr((vd.facts as { draftOnly?: unknown } | undefined)?.draftOnly).filter((k) => k !== "name").map(String);
  const da = acts(vd.draft_acts), sa = acts(vd.staff_acts);
  const ai = aiRoute === "aix" ? `AIX:${String(t.brain_action || vd.brain_aix || "?")}` : `返信${da ? `（${da}）` : ""}${factsD.length ? `＋事実:${factsD.join("・")}` : ""}${ask?.[0] ? "＋聞き返し" : ""}`;
  const staffAix = [...arr(vd.staff_aix), ...arr(t.staff_aix)].map((x) => (typeof x === "string" ? x : String((x as { aix_type?: unknown })?.aix_type ?? ""))).filter(Boolean);
  const st = staffRoute === "aix" ? `AIX:${staffAix[0] ?? "?"}` : `返信${sa ? `（${sa}）` : ""}${ask?.[1] ? "＋聞き返し" : ""}`;
  return `${t.scene_key || "場面なし"}｜AI ${ai} → 竹内さん ${st}`;
}
/** 組の粗い型（細かい組が1件ずつに割れるため・まとめて見る）: AI は AIX:種類→竹内さんは返信／AI だけの事実:種類／聞き返しの違い／言った事の違い（足りない・余分） */
export function pairKindOf(vd: Record<string, unknown>, aiRoute: "reply" | "aix", staffRoute: "reply" | "aix", brainAction?: string | null): string {
  if (aiRoute !== staffRoute) return aiRoute === "aix" ? `AI は AIX:${String(brainAction || vd.brain_aix || "?")} → 竹内さんは返信` : "竹内さんは AIX・AI は返信";
  const fd = arr((vd.facts as { draftOnly?: unknown } | undefined)?.draftOnly).filter((k) => k !== "name").map(String);
  if (fd.length) return `AI だけが書いた事実:${fd.sort().join("・")}`;
  const ask = Array.isArray(vd.ask) && vd.ask.length === 2 ? (vd.ask as boolean[]) : null;
  if (ask && ask[0] !== ask[1]) return ask[1] ? "竹内さんだけ聞き返した" : "AI だけ聞き返した";
  const mi = arr(vd.missing_acts).map(String), ex = arr(vd.extra_acts).map(String);
  if (mi.length || ex.length) return `言った事の違い（${[mi.length ? `足りない ${mi.sort().join("+")}` : "", ex.length ? `余分 ${ex.sort().join("+")}` : ""].filter(Boolean).join("・")}）`;
  return "その他";
}

/** 1つの番を分ける（純関数） */
export function classifyTurn(t: WatchTurn, isTest: (cid: string) => boolean = () => false): TurnClass {
  const vd = (t.verdict_detail ?? {}) as Record<string, unknown>;
  const reason = String(vd.reason ?? "");
  const key = `${String(t.conversation_id).slice(0, 8)}@${t.customer_turn_at}`;
  const writerTakeuchi = vd.staff_writer === "takeuchi";
  const aiRoute: "reply" | "aix" = t.brain_reply_mode === "aix" || vd.path === "AIX" ? "aix" : "reply";
  const base: TurnClass = { key, writerTakeuchi, skip: null, staffRoute: null, aiRoute, judgeMatch: null, content: null, edit: null, sim: null, cause: null, pair: null, pairKind: null };
  if (isTest(t.conversation_id)) return { ...base, skip: "test" };
  if (!t.verdict || t.verdict === "na") return { ...base, skip: reason || "na" };
  if (SKIP_REASONS.has(reason)) return { ...base, skip: reason };
  if (POST_APPLY_STATUSES.has(String(t.conv_status ?? ""))) return { ...base, skip: "post_apply" };
  // 2026-12-23 W1（REPLY_MATCH_BURST_ROUTE・既定 off）: 道は返事のまとまり（burst）で決める・内覧の挨拶だけの番と AI の道が無い番は数えない・
  //   スタッフがまとまりで AIX の番は AI の約束が全部その AIX（まとまり・その後）で果たされたら一致（reply-match-burst-route.ts・本物の外れの表の作りと同じ3つの決め）
  const br = replyMatchBurstRouteOn() ? burstRouteOf(t) : null;
  if (br?.skip) return { ...base, skip: br.skip };
  const staffAix = arr(vd.staff_aix).length > 0 || arr(t.staff_aix).length > 0;
  const staffTexts = textsOf(t.staff_texts);
  const staffRoute: "reply" | "aix" | null = br ? br.staffRoute : staffAix ? "aix" : staffTexts.length ? "reply" : null;
  if (!staffRoute) return { ...base, skip: "no_staff_send" };
  // ① 判断: 約束の返信→その AIX を直接（決まりどおり）は一致
  // 2026-12-21 W2（REPLY_MATCH_AIX_BY_TEXT・既定 off）: AI は AIX・スタッフは AIX の中身（スタッフだけが知る事）を手打ち＝AIX の番どおり（見張りの判定と揃える・aix-by-text-turn.ts）
  const byText = aiRoute === "aix" && staffRoute === "reply" && replyMatchAixByTextOn()
    ? aixTurnByText({ verdict: t.verdict, reason, brainAction: t.brain_action, staffTexts }) : null;
  const byKind = aiRoute === "aix" && staffRoute === "reply" && !byText && replyMatchAixByTextKindsOn() ? aixContentByText(t.brain_action, staffTexts) : null; // 2026-12-24 W1（既定 off）
  const laterAix = replyMatchLaterAixOn() && laterAixAfterSameText({ aiRoute, staffRoute, verdict: t.verdict, reason });
  // 2026-12-24 W1（既定 off・(a) 同じ文／(b) 見積書を手で送った・まとまりの手打ちだけ）
  const aixWhenReply = aiRoute === "aix" && staffRoute === "reply";
  const sameText = aixWhenReply && replyMatchAixSameTextOn() && aixSameTextTurn({ verdict: t.verdict, reason, draft: t.draft_last });
  const estimateSent = aixWhenReply && replyMatchAixEstimateByTextOn() && aixEstimateSentByText(t.brain_action, staffTextsOf(t).filter(inBurst).map((x) => x.text));
  const judgeMatch = reason === "two_stage_fulfilled" || !!byText || !!byKind || laterAix || sameText || estimateSent || !!br?.twoStageFulfilled ? true : staffRoute === aiRoute;
  let content: TurnClass["content"] = null, edit: TurnClass["edit"] = null, sim: number | null = null, cause: Cause | null = null;
  if (staffRoute === "reply") {
    const draft = String(t.draft_last ?? "").trim();
    if (aiRoute === "reply") {
      content = t.verdict === "same" || t.verdict === "same_meaning" ? "match" : t.verdict === "partial" ? "partial" : "different";
      if (draft) { const d = classifyEdit(draft, staffTexts.join("\n")); sim = Math.round(d.sim * 100) / 100; edit = d.amount === "none" || d.amount === "tiny" ? "asis" : d.amount === "small" ? "minor" : d.amount === "large" ? "major" : "unused"; }
      else edit = "no_draft";
    }
  }
  // ④ 外れの元
  const miss = !judgeMatch || (content !== null && content !== "match");
  if (miss) {
    // 事実の種類のうち name（名前）は見張りの判定でも数えない（line-watch-judge の factHard・fact_one_side と同じ）
    const facts = (vd.facts ?? {}) as { conflict?: unknown; staffOnly?: unknown; draftOnly?: unknown };
    const fk = (v: unknown) => arr(v).filter((k) => k !== "name");
    if (!judgeMatch && staffRoute === "aix" && aiRoute === "reply") cause = "aix_as_reply";
    else if (!judgeMatch) cause = "scene"; // AI は AIX・竹内さんは返信＝場面・決まりの読み違い
    else if (fk(facts.staffOnly).length || fk(facts.conflict).length || vd.fact_diff === true) cause = "material";
    else if (arr(vd.missing_acts).length || arr(vd.extra_acts).length) cause = "scene";
    // 2026-12-03（30日の実物の未分類7番を読んで）: AI だけが書いた事実（facts.draftOnly・例 お金の話を竹内さんは言わなかった＝理由 fact_one_side）と
    //   聞き返しの有無の違い（ask・理由 ask_diff）は、その場面で何を言うかの読み違い＝場面に数える
    else if (fk(facts.draftOnly).length || (Array.isArray(vd.ask) && vd.ask.length === 2 && vd.ask[0] !== vd.ask[1])) cause = "scene";
    else cause = "unclassified";
  }
  return { ...base, staffRoute, judgeMatch, content, edit, sim, cause, pair: cause ? pairOf(t, vd, aiRoute, staffRoute) : null, pairKind: cause ? pairKindOf(vd, aiRoute, staffRoute, t.brain_action) : null };
}

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);
export type ReplyMatchTally = {
  days: number; turns: number; takeuchi: number; skipped: Record<string, number>;
  scope: number; judgeMatch: number; judgeRate: number | null; aixAsReply: number; aixWhenReply: number;
  replyTurns: number; replyMatch: number; replyRate: number | null;
  contentN: number; content: { match: number; partial: number; different: number }; contentRate: number | null;
  edit: Record<EditBucket | "no_draft", number>; editRate: Record<EditBucket, number | null>;
  misses: number; causes: Record<Cause, number>;
  examples: Partial<Record<Cause, string[]>>;
  /** 元ごとの場面の組（多い順） */
  pairs: Partial<Record<Cause, Array<{ pair: string; n: number; examples: string[] }>>>;
  /** 元ごとの粗い型（多い順） */
  pairKinds: Partial<Record<Cause, Array<{ pair: string; n: number; examples: string[] }>>>;
};
/** 窓の中の番を数える（純関数）。now から days 日 */
export function tallyReplyMatch(turns: ReadonlyArray<WatchTurn>, days: number, nowMs: number, isTest?: (cid: string) => boolean): ReplyMatchTally {
  const since = nowMs - days * 86_400_000;
  const inWin = turns.filter((t) => { const x = Date.parse(t.customer_turn_at); return Number.isFinite(x) && x >= since && x <= nowMs; });
  const cls = inWin.map((t) => classifyTurn(t, isTest));
  const tk = cls.filter((c) => c.writerTakeuchi);
  const skipped: Record<string, number> = {};
  for (const c of tk) if (c.skip) skipped[c.skip] = (skipped[c.skip] ?? 0) + 1;
  const sc = tk.filter((c) => !c.skip);
  const reply = sc.filter((c) => c.staffRoute === "reply");
  const replyMatch = reply.filter((c) => c.judgeMatch && c.content === "match").length;
  const withContent = reply.filter((c) => c.content);
  const edit = { asis: 0, minor: 0, major: 0, unused: 0, no_draft: 0 } as Record<EditBucket | "no_draft", number>;
  for (const c of reply) if (c.edit) edit[c.edit]++;
  const withDraft = edit.asis + edit.minor + edit.major + edit.unused;
  const causes = { material: 0, scene: 0, aix_as_reply: 0, unclassified: 0 } as Record<Cause, number>;
  const examples: Partial<Record<Cause, string[]>> = {};
  for (const c of sc) if (c.cause) { causes[c.cause]++; const e = (examples[c.cause] ??= []); if (e.length < 5) e.push(c.key); }
  const judgeMatch = sc.filter((c) => c.judgeMatch).length;
  const group = (pick: (c: TurnClass) => string | null): ReplyMatchTally["pairs"] => {
    const out: ReplyMatchTally["pairs"] = {};
    for (const k of ["material", "scene", "aix_as_reply", "unclassified"] as const) {
      const m = new Map<string, string[]>();
      for (const c of sc) { const p = c.cause === k ? pick(c) : null; if (p) m.set(p, [...(m.get(p) ?? []), c.key]); }
      const list = [...m].map(([pair, ks]) => ({ pair, n: ks.length, examples: ks.slice(0, 3) })).sort((a, b) => b.n - a.n || a.pair.localeCompare(b.pair));
      if (list.length) out[k] = list;
    }
    return out;
  };
  const pairs = group((c) => c.pair), pairKinds = group((c) => c.pairKind);
  return {
    days, turns: inWin.length, takeuchi: tk.length, skipped,
    scope: sc.length, judgeMatch, judgeRate: pct(judgeMatch, sc.length),
    aixAsReply: causes.aix_as_reply, aixWhenReply: reply.filter((c) => c.aiRoute === "aix").length,
    replyTurns: reply.length, replyMatch, replyRate: pct(replyMatch, reply.length),
    contentN: withContent.length, content: { match: withContent.filter((c) => c.content === "match").length, partial: withContent.filter((c) => c.content === "partial").length, different: withContent.filter((c) => c.content === "different").length },
    contentRate: pct(withContent.filter((c) => c.content === "match").length, withContent.length),
    edit, editRate: { asis: pct(edit.asis, withDraft), minor: pct(edit.minor, withDraft), major: pct(edit.major, withDraft), unused: pct(edit.unused, withDraft) },
    misses: sc.filter((c) => c.cause).length, causes, examples, pairs, pairKinds,
  };
}

/** quality_daily の行（scope=all・30d／90d の窓ごと） */
// 2026-12-24 W1 午後（統括役・KB 31314d83 ②）: measure を渡すと全部の行の detail.measure に版と on の名前、match／judge の行の detail.prev に前の数え方の数（prev の同じ窓）
export function replyMatchRows(ts: ReadonlyArray<ReplyMatchTally>, day: string, source = "scripts/audit-reply-match-daily.ts（作業員L 2代目）", measure?: { info: ReplyMatchMeasureInfo; prev?: ReadonlyArray<ReplyMatchTally> }): Array<{ day: string; metric: string; scope: string; value: number | null; n: number; source: string; detail: Record<string, unknown> }> {
  const out: Array<{ day: string; metric: string; scope: string; value: number | null; n: number; source: string; detail: Record<string, unknown> }> = [];
  const m = measure ? { version: measure.info.version, on: [...measure.info.on] } : null;
  for (const t of ts) {
    const w = `${t.days}d`;
    const pv = measure?.prev?.find((x) => x.days === t.days) ?? null;
    const prevOf = (value: number | null, match: number, n: number) => (pv && measure ? { prev: { on: [...measure.info.prevOn], value, match, n } } : {});
    const put = (metric: string, value: number | null, n: number, detail: Record<string, unknown> = {}) => out.push({ day, metric: `reply_turn:${metric}_${w}`, scope: "all", value, n, source, detail: m ? { ...detail, measure: m } : detail });
    put("match", t.replyRate, t.replyTurns, { writer: "takeuchi", match: t.replyMatch, takeuchi_turns: t.takeuchi, skipped: t.skipped, ...(pv ? prevOf(pv.replyRate, pv.replyMatch, pv.replyTurns) : {}) });
    put("judge", t.judgeRate, t.scope, { match: t.judgeMatch, ai_aix_when_reply: t.aixWhenReply, aix_as_reply: t.aixAsReply, ...(pv ? prevOf(pv.judgeRate, pv.judgeMatch, pv.scope) : {}) });
    put("content", t.contentRate, t.contentN, t.content);
    for (const k of ["asis", "minor", "major", "unused"] as const) put(`edit:${k}`, t.editRate[k], t.edit.asis + t.edit.minor + t.edit.major + t.edit.unused, { count: t.edit[k], no_draft: t.edit.no_draft });
    for (const k of ["material", "scene", "aix_as_reply", "unclassified"] as const) put(`cause:${k}`, t.causes[k], t.misses, { examples: t.examples[k] ?? [], kinds: (t.pairKinds[k] ?? []).slice(0, 10), pairs: (t.pairs[k] ?? []).slice(0, 10) });
  }
  return out;
}

/** 毎朝の1枚の一番上の1行 */
// 2026-12-24 W1 午後（統括役・KB 31314d83 ②）: measure を渡すと末尾に数え方の版と、前の数え方（既定 all にした物差しを off）の 返信の一致・判断（30日）を並べる（跳ねを「質が上がった」と読まない）
export function replyMatchMorningLine(t30: ReplyMatchTally, t90?: ReplyMatchTally | null, measure?: { info: ReplyMatchMeasureInfo; prev30?: ReplyMatchTally | null }): string {
  const f = (v: number | null) => (v == null ? "—" : `${v}%`);
  const c = t30.causes;
  const short = (k: string) => k.replace(/^REPLY_MATCH_/, "");
  const added = measure ? measure.info.on.filter((k) => !measure.info.prevOn.includes(k)) : [];
  const ms = measure
    ? `｜数え方 ${measure.info.version} 版（on: ${measure.info.on.map(short).join("・") || "なし"}）${measure.prev30 && added.length ? `・前の数え方（${added.map(short).join("・")} を off）${f(measure.prev30.replyRate)}（${measure.prev30.replyMatch}/${measure.prev30.replyTurns}番）・判断 ${f(measure.prev30.judgeRate)}` : ""}`
    : "";
  return `- 返信の一致（竹内さんの返信の番・30日）: ${f(t30.replyRate)}（${t30.replyMatch}/${t30.replyTurns}番・目標100%）｜判断 ${f(t30.judgeRate)}・中身 ${f(t30.contentRate)}・そのまま ${f(t30.editRate.asis)}`
    + `｜外れ ${t30.misses}: 材料 ${c.material}・場面 ${c.scene}・AIX の番を返信 ${c.aix_as_reply}・未分類 ${c.unclassified}${t90 ? `｜90日 ${f(t90.replyRate)}（${t90.replyTurns}番）` : ""}${ms}`;
}
