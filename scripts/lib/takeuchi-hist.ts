// scripts/lib/takeuchi-hist.ts — 竹内さんの過去の番を1行ずつにし、傾向の地図と竹内さんの番の表（試験の問題の候補）を作る（純関数・DB/LLM なし）
//
// 2026-12-23 作業員W1（竹内さんの決め KB e7be4f09「過去の竹内さんの実送信を全部集め、1番ずつ①その前のお客様の文と状況②竹内さんの一手③書き方の部品を1行に。
//   (a) 場面×お客様の型→竹内さんの一手の傾向の地図（過半数の物だけを決まりの候補に）(b) 竹内さんの番の表を試験の問題に」・台帳 #1434・統括役の承認 12/23）:
//   1番＝見張りの番（line_watch_turns・07/02〜。05/25 の1行の後は 07/02 から）。
//   ① 書き手は送った通の端末の印（messages.staff_writer_source=device）。まとまりの最初の送信の印で決める。通が見つからない時は見張りが付けた端末の印
//      （verdict_detail.staff_writer_src=device）。文の癖だけの番は「書き手:たぶん」で、決まりの候補にも表にも入れない（統括役の承認①）
//   ② 竹内さんの一手は番の返事のまとまり（burst）の送信で決める＝本物の外れの表（W2 scripts/lib/realmiss-table.ts）と同じ部品をそのまま使う（承認③）
//      AIX の列は 06/26 から（承認②）＝見張りの番は全部その後。数えるのは「最初の一手」とまとまりの「順」と「二段（約束→後で果たした AIX）」
//   ③ 場面はブレインの道に引きずられない場面（見張りの場面の返信の側＝TPO→お客様の文。line-watch-turn.sceneKeyOf を返信の道で呼ぶ）。
//      見張りの scene_key はブレインが AIX を選ぶと「AIX:<種類>」になる（竹内さんの一手と比べると AI と同じかを数えてしまう）ので地図の場面にしない。
//      「その他」は今ある網で「その他:<網>」に分ける。その前の状況として、前の番でスタッフが最後にした事（前:<符号>）も持つ（お客様が何に返しているか）
//   ④ お客様の文は持たない（印だけ: 費用の語・見積の見張り estimate_to_reply が返信に戻すか・審査の相談・この物件の審査・名義・物件の画像や URL・最初の番）
//   表は realmiss-table の missSpecOf／guardSpecOf をそのまま通し（外し・符号・札が同じ）、札を takeuchi-hist に、出所を W1 に替える
import {
  aixCodeOf, aiCodesOf, burstRouteOf, fulfilCodeOf, greetingOnlyFirstSend, guardSpecOf, inBurst, missSpecOf, OUT_OF_SCOPE_SCENE_RE, POST_APPLY_TEXT_RE,
  replyCodesOf, staffCodesOf, staffPressesOf, staffTextsOf, type RealmissRow, type TableMeta, type TableSpec, type TurnClassLite,
} from "./realmiss-table";
import { sentencesOf, tagSentence, type SentenceTag } from "../../app/lib/compose-blueprint";
import { estimateToReply } from "../../app/lib/turn-route-guards";
import { staffActsOf } from "../../app/lib/customer-sim-shadow";
import { CUSTOMER_SCREENING_CONCERN_RE } from "../../app/lib/line-reply-prompts";
import { nameLendingTurn, screeningConsultTurn, screeningRiskHereTurn } from "../../app/lib/screening-phone-material";
import { sceneKeyOf } from "../../app/lib/line-watch-turn";
import { GUARANTOR_Q_RE, MOVEIN_Q_RE, SCREENING_Q_RE, VIEWING_INTENT_RE } from "../../app/lib/scene-patterns";
import { analyzeSubstance } from "../../app/lib/reply-context";
import { isAckOnlyTurn } from "../../app/lib/ack-topic-scope";

export type HistRow = RealmissRow & { tpo_label?: string | null };
/** 番の近くのスタッフの通（messages・sender=staff・本文は持たない） */
export type StaffMsg = { atMs: number; writer: string | null; source: string | null; aix: boolean };
export type WriterClass = "takeuchi_device" | "employee_device" | "takeuchi_style" | "employee_style" | "unknown";
export const WRITER_JA: Record<WriterClass, string> = {
  takeuchi_device: "竹内さん（端末）", employee_device: "従業員（端末）", takeuchi_style: "書き手:たぶん竹内さん（文の癖だけ）", employee_style: "書き手:たぶん従業員（文の癖だけ）", unknown: "書き手不明",
};
export type WriterBasis = "messages" | "judge_device" | "style" | "none";

const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const uniq = <T,>(xs: T[]): T[] => [...new Set(xs)];
const nonName = (v: unknown) => arr(v).map(String).filter((k) => k !== "name");

/** 手打ちの文の時刻と通の時刻（同じ通・見張りの staff_texts.at は messages.created_at） */
export const TEXT_MATCH_MS = 3_000;
/** AIX を押した時刻（aix_usage_logs）→ その AIX の通（is_aix_generated）。実物は数秒〜1分後 */
export const AIX_MSG_BEFORE_MS = 10_000, AIX_MSG_AFTER_MS = 180_000;

export type BurstSend = { kind: "text" | "aix"; atMs: number | null; code: string };
/** まとまりの送信（時刻の順・時刻の無い物は後ろに元の順） */
export function burstSendsOf(r: Pick<RealmissRow, "verdict_detail" | "staff_aix" | "staff_texts">): BurstSend[] {
  const xs: BurstSend[] = [
    ...staffTextsOf(r).filter(inBurst).map((t): BurstSend => ({ kind: "text", atMs: t.atMs, code: "手打ち" })),
    ...staffPressesOf(r).filter(inBurst).map((p): BurstSend => ({ kind: "aix", atMs: p.atMs, code: aixCodeOf(p.type) ?? "AIX" })),
  ];
  return xs.map((x, i) => ({ x, i })).sort((a, b) => (a.x.atMs ?? Infinity) - (b.x.atMs ?? Infinity) || a.i - b.i).map((o) => o.x);
}

/** 書き手（まとまりの最初の送信の端末の印→見張りの端末の印→文の癖）。mixed＝まとまりに竹内さんと従業員の両方の端末の送信 */
export function writerOf(r: HistRow, msgs: ReadonlyArray<StaffMsg>): { cls: WriterClass; basis: WriterBasis; mixed: boolean } {
  const used = new Set<number>();
  const labels: Array<"takeuchi" | "employee"> = [];
  for (const s of burstSendsOf(r)) {
    if (s.atMs === null) continue;
    const at = s.atMs;
    let best = -1, bestD = Infinity;
    msgs.forEach((m, k) => {
      if (used.has(k)) return;
      const d = m.atMs - at;
      const ok = s.kind === "text" ? !m.aix && Math.abs(d) <= TEXT_MATCH_MS : m.aix && d >= -AIX_MSG_BEFORE_MS && d <= AIX_MSG_AFTER_MS;
      if (ok && Math.abs(d) < bestD) { best = k; bestD = Math.abs(d); }
    });
    if (best < 0) continue;
    used.add(best);
    const m = msgs[best];
    if (m.source === "device" && (m.writer === "takeuchi" || m.writer === "employee")) labels.push(m.writer);
  }
  const mixed = labels.includes("takeuchi") && labels.includes("employee");
  if (labels.length) return { cls: labels[0] === "takeuchi" ? "takeuchi_device" : "employee_device", basis: "messages", mixed };
  const vd = r.verdict_detail ?? {};
  const w = String(vd.staff_writer ?? ""), src = String(vd.staff_writer_src ?? "");
  if (src === "device" && (w === "takeuchi" || w === "employee")) return { cls: w === "takeuchi" ? "takeuchi_device" : "employee_device", basis: "judge_device", mixed: false };
  if (w === "takeuchi" || w === "employee") return { cls: w === "takeuchi" ? "takeuchi_style" : "employee_style", basis: "style", mixed: false };
  return { cls: "unknown", basis: "none", mixed: false };
}

/** お客様の文の印（文そのものは持たない）。見積の見張りの判定は brain-core と同じ呼び方（画像か URL があれば物件の番） */
export type Flags = {
  cost: boolean; estimateGuardBlocks: boolean; screening: boolean; screeningConsult: boolean; screeningHere: boolean; nameLending: boolean; media: boolean; firstTurn: boolean;
};
export const FLAG_JA: Record<keyof Flags, string> = {
  cost: "費用の語", estimateGuardBlocks: "見積の見張りが返信に戻す（費用を聞いていない・まだ送っていない物件の費用）", screening: "審査の心配の語", screeningConsult: "審査の相談（審査と相談が同じ文・職場の案内）",
  screeningHere: "この物件の審査", nameLending: "名義の話", media: "物件の画像・URL", firstTurn: "会話の最初の番",
};
export function flagsOf(customerText: string, ctx: { hasImage: boolean; firstTurn: boolean }): Flags {
  const t = String(customerText ?? "").normalize("NFKC");
  const media = ctx.hasImage || /https?:\/\//.test(t);
  const er = estimateToReply({ text: t, turnHasPropertyMedia: media });
  return {
    cost: er.why !== "費用を聞いていない", estimateGuardBlocks: er.yes, screening: CUSTOMER_SCREENING_CONCERN_RE.test(t), screeningConsult: screeningConsultTurn(t),
    screeningHere: screeningRiskHereTurn(t), nameLending: nameLendingTurn(t), media, firstTurn: ctx.firstTurn,
  };
}

/**
 * ブレインの道に引きずられない場面（見張りの場面の返信の側＝TPO→お客様の文。対象外:申込以降 はそのまま）。
 * 「その他」（TPO が無い・お客様の文の型に当たらない＝7日の見本で 230番中 105番が TPO なし）は、今ある網（scene-patterns の内覧の希望・入居の時期・審査・保証会社、
 * 見積の見張りの費用の語、物件の画像）で「その他:<網>」に分ける（新しい網は作らない）
 */
export function situationOf(i: { tpoLabel?: string | null; convStatus?: string | null; customerText?: string | null; hasImage?: boolean }): string {
  const k = sceneKeyOf({ brainAction: null, brainReplyMode: "reply", tpoLabel: i.tpoLabel ?? null, convStatus: i.convStatus ?? null, watchScenes: true, customerText: i.customerText ?? null });
  if (k.path === "対象外") return k.key;
  if (k.label !== "その他") return k.label;
  const t = String(i.customerText ?? "").normalize("NFKC");
  if (i.hasImage) return "その他:画像";
  if (VIEWING_INTENT_RE.test(t)) return "その他:内覧の希望";
  if (MOVEIN_Q_RE.test(t)) return "その他:入居の時期";
  if (SCREENING_Q_RE.test(t) || GUARANTOR_Q_RE.test(t)) return "その他:審査・保証会社";
  if (estimateToReply({ text: t, turnHasPropertyMedia: false }).why !== "費用を聞いていない") return "その他:費用";
  return "その他";
}

/** その番の前の番でスタッフが最後にした事（時刻の一番遅い送信: AIX ならその符号・手打ちなら言った約束の符号）＝お客様が何に返しているか */
export function lastMoveOf(r: Pick<RealmissRow, "verdict_detail" | "staff_aix" | "staff_texts">): string {
  const ps = staffPressesOf(r), ts = staffTextsOf(r);
  const lastP = ps.filter((p) => p.atMs !== null).sort((a, b) => (b.atMs as number) - (a.atMs as number))[0];
  const lastT = ts.filter((x) => x.atMs !== null).sort((a, b) => (b.atMs as number) - (a.atMs as number))[0];
  const textCodes = () => {
    const vd = r.verdict_detail ?? {};
    return replyCodesOf(Array.isArray(vd.staff_acts) ? (vd.staff_acts as unknown[]).map(String) : [...staffActsOf(ts.map((x) => x.text).join("\n"))]).join("+");
  };
  if (lastP && (!lastT || (lastP.atMs as number) >= (lastT.atMs as number))) return aixCodeOf(lastP.type) ?? "AIX";
  if (lastT) return textCodes();
  if (ps.length) return aixCodeOf(ps[ps.length - 1].type) ?? "AIX";
  if (ts.length) return textCodes();
  return "送信なし";
}

/** 前の番が無い（窓の最初の番）時に、その前の AIX を「前:」に使う日数 */
export const PREV_PRESS_MAX_DAYS = 7;
/**
 * その番の前の一手。前の番の窓の最後の送信（lastMoveOf）で、窓が閉じた後（次のお客様の番の前）に押した AIX（aix_usage_logs）があればその AIX。
 * 2026-12-23 W1（#23143: 前の番の窓は約24時間で閉じ、翌日にスタッフから送った新着の物件オススメが「前:」に入らず 前:AIX:property_check_result になっていた）。
 * 窓の最初の番は、7日以内に押した AIX があればそれ・無ければ「なし」
 */
export function prevMoveOf(prev: Pick<RealmissRow, "verdict_detail" | "staff_aix" | "staff_texts"> | null, presses: ReadonlyArray<{ atMs: number; type: string }>, t0: number): string {
  let lastPress: { atMs: number; type: string } | null = null;
  for (const p of presses) if (p.atMs < t0 && (!lastPress || p.atMs >= lastPress.atMs)) lastPress = p;
  if (!prev) return lastPress && t0 - lastPress.atMs <= PREV_PRESS_MAX_DAYS * 86_400_000 ? (aixCodeOf(lastPress.type) ?? "AIX") : "なし";
  const sends = [...staffPressesOf(prev), ...staffTextsOf(prev)].map((x) => x.atMs).filter((x): x is number => x !== null);
  const windowEnd = sends.length ? Math.max(...sends) : -Infinity;
  if (lastPress && lastPress.atMs > windowEnd + 60_000) return aixCodeOf(lastPress.type) ?? "AIX";
  return lastMoveOf(prev);
}

/** 地図から外す番（理由ごとに数える・黙って外さない） */
export type MapExclude = "test" | "post_apply" | "duplicate" | "pending" | "no_send" | "greeting" | "promise_only" | "staff_only_fact";
export const MAP_EXCLUDE_JA: Record<MapExclude, string> = {
  test: "テスト・社内の会話", post_apply: "申込以降", duplicate: "同じ番の重ね", pending: "番の窓がまだ閉じていない", no_send: "送信なし",
  greeting: "内覧当日・内覧後の挨拶だけ（人の返事なし）", promise_only: "前の番の約束を果たしただけ", staff_only_fact: "スタッフだけが知る事の手打ち",
};
/** まとまりの道（まとまりに何も無い古い形は押した AIX→手打ちの順＝表の作りの c.staffRoute と同じ） */
export function routeOf(r: Pick<RealmissRow, "verdict_detail" | "staff_aix" | "staff_texts">): "reply" | "aix" | null {
  return burstRouteOf(r) ?? (staffPressesOf(r).length ? "aix" : staffTextsOf(r).length ? "reply" : null);
}
export function mapExcludeOf(r: HistRow, c: Pick<TurnClassLite, "skip">): MapExclude | null {
  if (c.skip === "test") return "test";
  if (c.skip === "post_apply" || c.skip === "out_of_scope" || OUT_OF_SCOPE_SCENE_RE.test(String(r.scene_key ?? ""))) return "post_apply";
  if (POST_APPLY_TEXT_RE.test(staffTextsOf(r).map((x) => x.text).join("\n").normalize("NFKC"))) return "post_apply";
  if (c.skip === "duplicate_turn") return "duplicate";
  if (c.skip === "pending") return "pending";
  const route = routeOf(r);
  if (!route) return "no_send";
  if (c.skip === "after_viewing_greeting" || greetingOnlyFirstSend(r)) return "greeting";
  if (c.skip === "promise_fulfilment_only") return "promise_only";
  if (route === "reply" && nonName(((r.verdict_detail ?? {}).facts as { staffOnly?: unknown } | undefined)?.staffOnly).length) return "staff_only_fact";
  return null;
}

export type TakeuchiTurn = {
  id: number; conv8: string; at: string; month: string;
  /** ブレインの道に引きずられない場面（地図の場面） */
  sit: string;
  /** その前の番でスタッフが最後にした事（「前:<符号>」・窓の最初の番は「前:なし」） */
  prev: string;
  /** 見張りの scene_key（AI の道を含む・参考） */
  aiScene: string;
  writer: WriterClass; writerBasis: WriterBasis; mixed: boolean;
  route: "reply" | "aix" | null;
  /** 最初の一手の符号（AIX ならまとまりの最初の AIX・返信なら言った約束の符号を + でつなぐ） */
  primary: string;
  /** まとまりの順（手打ち・AIX の符号を時刻の順に・続く同じ物は1つ） */
  seq: string;
  /** 竹内さんの道の符号（表の accept と同じ） */
  codes: string[];
  /** 二段: 約束の返信→まとまりの後（同じ窓）に約束を果たした AIX と、最初の送信から何分後 */
  twoStage: { code: string; aix: string; afterMin: number | null } | null;
  parts: SentenceTag[];
  aiRoute: "reply" | "aix"; aiCodes: string[] | null; mustNot: string[];
  /** 見張りが本来の AIX に当てはめて一致にした番（same_via_mapping）で、一手を本来の AIX にした */
  mapped: boolean;
  /** ブレインの決めの出所（brain_decision_logs.decision_source を部品に分けた物・決めの記録が無い番は「ブレインの記録なし」） */
  src: string[];
  pattern: string; stage: string; bringsOwn: boolean | null; flags: Flags;
  exclude: MapExclude | null;
};
export type TurnCtx = {
  customerText: string; hasImage: boolean; firstTurn: boolean; pattern?: string | null; stage?: string | null; bringsOwn?: boolean | null; prev?: string | null;
  /** brain_decision_logs の行があったか・その decision_source（undefined＝読んでいない） */
  decision?: { found: boolean; source: string | null };
};

/** 決めの記録が無い番（ブレインが動いていない・落ちた・記録が結ばれていない） */
export const SRC_NO_DECISION = "ブレインの記録なし";
/** 出所の空（記録はあるが decision_source が空＝LLM の決めのまま） */
export const SRC_EMPTY = "出所なし（LLM の決めのまま）";
/**
 * decision_source を部品に分ける（例 "no_aix:llm+estimate_to_reply" → llm・estimate_to_reply、
 * "rule:two_stage_promise(brought_estimate)+two_choice_narrow(estimate)" → その2つ）。頭の no_aix:（AIX にしなかった印）は外す
 */
export function srcPartsOf(d: TurnCtx["decision"]): string[] {
  if (!d) return [];
  if (!d.found) return [SRC_NO_DECISION];
  const s = String(d.source ?? "").trim().replace(/^no_aix:/, "");
  if (!s) return [SRC_EMPTY];
  return uniq(s.split("+").map((x) => x.trim()).filter(Boolean));
}
export const monthOf = (iso: string): string => new Date(Date.parse(iso) + 9 * 3_600_000).toISOString().slice(0, 7);

/**
 * 見張りが送った文を「本来の AIX」に当てはめて一致にした番（reason=same_via_mapping・押し間違い／手打ち・line-watch-judge.applyAixMapping）の本来の AIX のボタン。無ければ null。
 * 2026-12-23 W1（#23212: 見積書4部屋を 物件確認した のボタンで送った＝見張りは本来の 見積書 で一致・出所の表は押したボタンで外れと数えていた）
 */
export function mappedAixOf(r: Pick<RealmissRow, "verdict_detail">): string | null {
  const vd = (r.verdict_detail ?? {}) as Record<string, unknown>;
  if (String(vd.reason ?? "") !== "same_via_mapping") return null;
  const key = String((vd.should_be as { key?: unknown } | null | undefined)?.key ?? "").trim();
  return key ? key.split("/")[0] : null; // 鍵は「ボタン」か「ボタン/ピッカー」（aix-should-be.shouldBeButtons と同じ読み）
}

export function takeuchiTurnOf(r: HistRow, c: Pick<TurnClassLite, "skip" | "aiRoute">, msgs: ReadonlyArray<StaffMsg>, ctx: TurnCtx): TakeuchiTurn {
  const presses = staffPressesOf(r), texts = staffTextsOf(r);
  const bt = texts.filter(inBurst), bp = presses.filter(inBurst);
  const route = routeOf(r);
  const vd = r.verdict_detail ?? {};
  const replyCodes = replyCodesOf(Array.isArray(vd.staff_acts) ? (vd.staff_acts as unknown[]).map(String) : [...staffActsOf(bt.map((x) => x.text).join("\n"))]);
  // 押し間違い・手打ちを見張りが本来の AIX に当てはめた番は、本来の AIX を一手にする（押したボタンで数えない・本番の一致の物差しと同じ）
  const mappedBtn = mappedAixOf(r), mappedCode = mappedBtn ? aixCodeOf(mappedBtn) : null;
  const primary = mappedCode ?? (route === "aix" ? (aixCodeOf((bp[0] ?? presses[0])?.type) ?? "AIX") : route === "reply" ? replyCodes.join("+") : "-");
  const seq = burstSendsOf(r).map((s) => s.code).filter((x, i, a) => i === 0 || a[i - 1] !== x).join("→") || (route === "aix" ? primary : route === "reply" ? "手打ち" : "-");
  let twoStage: TakeuchiTurn["twoStage"] = null;
  if (route === "reply") {
    const firstMs = Math.min(...bt.map((x) => x.atMs ?? Infinity));
    for (const p of presses.filter((x) => !inBurst(x))) {
      const ac = aixCodeOf(p.type), fc = ac ? fulfilCodeOf(ac) : null;
      if (ac && fc && replyCodes.includes(fc)) { twoStage = { code: fc, aix: ac, afterMin: p.atMs !== null && Number.isFinite(firstMs) ? Math.round((p.atMs - firstMs) / 60_000) : null }; break; }
    }
  }
  const parts: SentenceTag[] = [];
  for (const x of bt) for (const s of sentencesOf(x.text)) { const tg = tagSentence(s); if (!parts.includes(tg)) parts.push(tg); }
  const hasAi = !!String(r.draft_last ?? "").trim() || !!String(r.brain_reply_mode ?? "").trim() || !!String(r.brain_action ?? "").trim();
  const aiCodes = hasAi ? aiCodesOf(r, c.aiRoute) : null;
  const codes = uniq([...(mappedCode ? [mappedCode] : []), ...(route ? staffCodesOf(r, route) : [])]);
  const at = String(r.customer_last_at || r.customer_turn_at);
  const w = writerOf(r, msgs);
  return {
    // 月は番の始まり（お客様の最初の通・読む窓と同じ）。at（お客様の最後の通）はその時点の型・段に使う
    id: r.id, conv8: String(r.conversation_id).slice(0, 8), at, month: monthOf(r.customer_turn_at),
    sit: situationOf({ tpoLabel: r.tpo_label, convStatus: r.conv_status, customerText: ctx.customerText, hasImage: ctx.hasImage }), prev: ctx.prev || "前:なし", aiScene: r.scene_key || "場面なし",
    writer: w.cls, writerBasis: w.basis, mixed: w.mixed, route, primary, seq, codes, twoStage, parts,
    aiRoute: c.aiRoute, aiCodes, mustNot: aiCodes ? aiCodes.filter((x) => !codes.includes(x)) : [], mapped: !!mappedCode, src: srcPartsOf(ctx.decision),
    pattern: ctx.pattern || "不明", stage: ctx.stage || "不明", bringsOwn: ctx.bringsOwn ?? null,
    flags: flagsOf(ctx.customerText, { hasImage: ctx.hasImage, firstTurn: ctx.firstTurn }), exclude: mapExcludeOf(r, c),
  };
}

// ─── 傾向の地図 ───
/** 決まりの候補にする升の大きさ（端末で確かな竹内さんの番） */
export const MIN_N = 5;
export type CodeShare = { code: string; n: number; pct: number };
export type Cell = {
  key: string;
  /** 端末で確かな竹内さんの番 */
  n: number;
  /** 文の癖だけで竹内さんとみた番（数えるだけ・候補に入れない） */
  nStyle: number;
  codes: CodeShare[];
  /** 決まりの候補（n が MIN_N 以上・一番多い一手が過半数） */
  majority: { code: string; pct: number } | null;
  aixPct: number; twoStagePct: number;
  seqs: CodeShare[];
  parts: Array<{ part: SentenceTag; pct: number }>;
  /** 前半と後半（時刻の順・半分ずつ）で一番多い一手が変わった（n が 2×MIN_N 以上） */
  changed: { early: string; late: string } | null;
  /** 同じ升の本番の AI の一手（書き手を問わず・aiSince より後） */
  ai: { code: string; pct: number; n: number } | null;
  /** 竹内さんの決まりの候補と本番の AI の一番多い一手が違う（AI の番が MIN_N 以上） */
  aiDiffers: boolean;
  /** 新しい順に5番（見張りの id） */
  ids: number[];
};
const pct1 = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);
const sharesOf = (xs: string[]): CodeShare[] => {
  const m = new Map<string, number>();
  for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1);
  return [...m.entries()].map(([code, n]) => ({ code, n, pct: pct1(n, xs.length) })).sort((a, b) => b.n - a.n || a.code.localeCompare(b.code));
};
export const isSure = (t: TakeuchiTurn): boolean => !t.exclude && t.writer === "takeuchi_device";
/** 升に分ける（keyOf）。竹内さんの番は端末で確かな物だけ・AI の一手は aiSince より後の外さない番（書き手を問わず） */
export function trendMapOf(turns: ReadonlyArray<TakeuchiTurn>, keyOf: (t: TakeuchiTurn) => string, opts: { minN?: number; aiSince?: string | null } = {}): Cell[] {
  const minN = opts.minN ?? MIN_N;
  const sure = new Map<string, TakeuchiTurn[]>(), style = new Map<string, number>(), ai = new Map<string, string[]>();
  for (const t of turns) {
    if (t.exclude) continue;
    const k = keyOf(t);
    if (t.writer === "takeuchi_device") sure.set(k, [...(sure.get(k) ?? []), t]);
    else if (t.writer === "takeuchi_style") style.set(k, (style.get(k) ?? 0) + 1);
    if (t.aiCodes && (!opts.aiSince || t.at >= opts.aiSince)) ai.set(k, [...(ai.get(k) ?? []), t.aiCodes.join("+")]);
  }
  const keys = uniq([...sure.keys(), ...style.keys()]);
  return keys.map((key): Cell => {
    const xs = (sure.get(key) ?? []).slice().sort((a, b) => a.at.localeCompare(b.at) || a.id - b.id);
    const codes = sharesOf(xs.map((t) => t.primary));
    const majority = codes[0] && xs.length >= minN && codes[0].n * 2 > xs.length ? { code: codes[0].code, pct: codes[0].pct } : null;
    const pm = new Map<SentenceTag, number>();
    for (const t of xs) for (const p of t.parts) pm.set(p, (pm.get(p) ?? 0) + 1);
    const half = Math.floor(xs.length / 2);
    const early = sharesOf(xs.slice(0, half).map((t) => t.primary))[0]?.code ?? null, late = sharesOf(xs.slice(half).map((t) => t.primary))[0]?.code ?? null;
    const aiXs = ai.get(key) ?? [];
    const aiTop = sharesOf(aiXs)[0];
    return {
      key, n: xs.length, nStyle: style.get(key) ?? 0, codes, majority,
      aixPct: pct1(xs.filter((t) => t.route === "aix").length, xs.length), twoStagePct: pct1(xs.filter((t) => t.twoStage).length, xs.length),
      seqs: sharesOf(xs.map((t) => t.seq)).slice(0, 4),
      parts: [...pm.entries()].map(([part, n]) => ({ part, pct: pct1(n, xs.length) })).sort((a, b) => b.pct - a.pct),
      changed: xs.length >= 2 * minN && early && late && early !== late ? { early, late } : null,
      ai: aiTop ? { code: aiTop.code, pct: aiTop.pct, n: aiXs.length } : null,
      aiDiffers: !!majority && !!aiTop && aiXs.length >= minN && aiTop.code !== majority.code,
      ids: xs.slice(-5).reverse().map((t) => t.id),
    };
  }).sort((a, b) => b.n - a.n || a.key.localeCompare(b.key));
}

/** 印ごとの竹内さんの一手（端末で確かな番・外さない番）。印あり／なし・印ありの一手ごとの見張りの id（8つまで） */
export function flagSplitOf(turns: ReadonlyArray<TakeuchiTurn>, flag: keyof Flags, pick: (t: TakeuchiTurn) => boolean = () => true): { on: CodeShare[]; off: CodeShare[]; onIds: Record<string, number[]> } {
  const on: TakeuchiTurn[] = [], off: TakeuchiTurn[] = [];
  for (const t of turns) { if (!isSure(t) || !pick(t)) continue; (t.flags[flag] ? on : off).push(t); }
  const onIds: Record<string, number[]> = {};
  for (const t of on) { const ids = (onIds[t.primary] ??= []); if (ids.length < 8) ids.push(t.id); }
  return { on: sharesOf(on.map((t) => t.primary)), off: sharesOf(off.map((t) => t.primary)), onIds };
}

/**
 * 決めの出所ごと（地図で外さない番・書き手を問わず）: 番の数・道の外れ（本番の AI の符号がスタッフの符号に無い）・スタッフと AI と端末の竹内さんの一手。
 * 外れの多い順＝直す順の材料（根本の③「古い決まり・決め打ちがブレインの判断を上書きする」を出所の名で数える）
 */
export type SourceRow = { src: string; n: number; withAi: number; routeMiss: number; missPct: number; staff: CodeShare[]; ai: CodeShare[]; takeuchi: CodeShare[]; missIds: number[] };
export function sourceTableOf(turns: ReadonlyArray<TakeuchiTurn>): SourceRow[] {
  const by = new Map<string, TakeuchiTurn[]>();
  for (const t of turns) { if (t.exclude) continue; for (const s of t.src) by.set(s, [...(by.get(s) ?? []), t]); }
  return [...by.entries()].map(([src, xs]): SourceRow => {
    const withAi = xs.filter((t) => t.aiCodes);
    const miss = withAi.filter((t) => t.mustNot.length > 0);
    return {
      src, n: xs.length, withAi: withAi.length, routeMiss: miss.length, missPct: pct1(miss.length, withAi.length),
      staff: sharesOf(xs.map((t) => t.primary)).slice(0, 3), ai: sharesOf(withAi.map((t) => (t.aiCodes as string[]).join("+"))).slice(0, 3),
      takeuchi: sharesOf(xs.filter(isSure).map((t) => t.primary)).slice(0, 3), missIds: miss.slice().sort((a, b) => b.id - a.id).slice(0, 6).map((t) => t.id),
    };
  }).sort((a, b) => b.routeMiss - a.routeMiss || b.n - a.n || a.src.localeCompare(b.src));
}

/** 1晩に回す数と一巡の晩の数（上限 capUsd・main と全部 on の2組・1回ずつ・外れ→守りの順） */
export function rotationPlanOf(nMiss: number, nGuard: number, unitUsd: number, capUsd = 10, sets = 2): { perNight: number; nights: number; perNightUsd: number } {
  const perNight = Math.max(1, Math.floor(capUsd / (unitUsd * sets)));
  const total = nMiss + nGuard;
  const nights = total ? Math.ceil(total / perNight) : 0;
  const per = nights ? Math.ceil(total / nights) : 0;
  return { perNight: per, nights, perNightUsd: Math.round(per * unitUsd * sets * 10) / 10 };
}

// ─── 竹内さんの番の表（試験の問題の候補・本物の外れの表と同じ形） ───
export const TAKEUCHI_TABLE_TAG = "takeuchi-hist";
export const TAKEUCHI_TABLE_SOURCE = "竹内さんの番の表（見張りの番×送った通の端末の書き手・scripts/takeuchi-hist.ts）";
export const TAKEUCHI_TABLE_BY = "W1 takeuchi-hist";
/** 表の候補の外す理由（本物の外れの表の外しの前に、書き手と地図の外しで外す） */
export const TABLE_SKIP = { writer: "書き手が端末で確かな竹内さんでない", mixed: "まとまりに従業員の端末の送信も混ざる" } as const;
/**
 * 端末で確かな竹内さんの番 → 問題の候補。外れ（物差しの外れ）は missSpecOf・合っていた番は guardSpecOf をそのまま通す
 * （型の字は "-"・申込以降・挨拶だけ・スタッフだけが知る事・道だけでは見えない・後の AIX で一致 等の外しは表の作りと同じ）
 */
export function tableItemOf(r: HistRow, c: TurnClassLite, t: TakeuchiTurn): { spec: TableSpec; meta: TableMeta } | { skip: string } {
  if (t.writer !== "takeuchi_device") return { skip: TABLE_SKIP.writer };
  if (t.mixed) return { skip: TABLE_SKIP.mixed };
  if (t.exclude) return { skip: MAP_EXCLUDE_JA[t.exclude] };
  const cc: TurnClassLite = { ...c, writerTakeuchi: true };
  const o = c.cause ? missSpecOf(r, cc, "-", "takeuchi", { includeM: true }) : guardSpecOf(r, cc, "takeuchi");
  if ("skip" in o) return o;
  // 表の作りの札の1つ目（realmiss-<窓>／guard-<窓>）を竹内さんの番の札に替える
  const tags = [TAKEUCHI_TABLE_TAG, `${TAKEUCHI_TABLE_TAG}:${o.meta.kind === "miss" ? "外れ" : "守り"}`, ...o.spec.tags.slice(1), `場面:${t.sit}`, `月:${t.month}`];
  return { spec: { ...o.spec, tags, why: `竹内さんの番の表・${o.spec.why}`, source: TAKEUCHI_TABLE_SOURCE, addedBy: TAKEUCHI_TABLE_BY }, meta: o.meta };
}

// ─── 見積の決め打ち・見張りの道と竹内さんの決め（統括役 12/23 の頼み・台帳 #1434） ───
// 竹内さんの決め（どれも P1）: a092eb66（見積の約束の後: 確認＋見積の約束なら物件確認した が先・見積だけの約束ならすぐ見積書）・30deb9fb（見積の約束の後の催促は返信を挟まずすぐ見積書）・
//   a95995dd（物件オススメの後にお客様が自分で見つけた部屋の見積→物件確認した が先）・9de893ed／0f475703／44fd05d5（持ち込みの部屋の費用は先に募集状況・確認＋見積の両方）。
//   12/10〜16 の照らし（23143・22444・23460＝条件に当たるのに見積書・23855＝見積だけの約束の後に見張りが返信へ）を、30日の番で「条件に当たる／当たらない」に分けて数える。
//   条件はこちらの文（本文）・AIX の記録・その番のお客様の文で決める（ブレインの答えは見ない）
/** 見積の決め打ち・見張りの道（decision_source の部品） */
export const ESTIMATE_SRC_RE = /^(?:estimate_to_reply|promise:estimate|two_choice_narrow\((?:estimate|brought_estimate_promise)\)|rule:two_stage_promise\(brought_estimate\)|signal:focused_estimate_request|check_first)$/;
/** 決め打ちの部品が無く、本番の AI が見積書・見積の約束にした番 */
export const LLM_ESTIMATE_PATH = "LLM の見積（決め打ちなし）";
/** どの見積の道でも（1番1回） */
export const ALL_EST_PATHS = "見積の道のどれか（1番1回）";
const EST_AI_CODES = new Set(["AIX:estimate_sheet", "2段:estimate"]);
export function estimatePathsOf(t: Pick<TakeuchiTurn, "src" | "aiCodes">): string[] {
  const ps = t.src.filter((s) => ESTIMATE_SRC_RE.test(s));
  if (ps.length) return ps;
  return (t.aiCodes ?? []).some((c) => EST_AI_CODES.has(c)) ? [LLM_ESTIMATE_PATH] : [];
}

export type EstimateCond = "check_est_promise" | "recommend_then_own" | "brought_cost" | "est_only_promise" | "cost_only" | "none";
export const EST_COND_JA: Record<EstimateCond, string> = {
  check_est_promise: "確認＋見積の約束が残る（a092eb66 ①→物件確認した が先）",
  recommend_then_own: "物件オススメの後にお客様が見つけた部屋の費用（a95995dd→物件確認した が先）",
  brought_cost: "お客様が持ち込んだ部屋の費用（9de893ed・0f475703・44fd05d5→募集状況の確認が先）",
  est_only_promise: "見積だけの約束が残る（a092eb66 ②・30deb9fb→すぐ見積書）",
  cost_only: "費用の問い（持ち込みの部屋なし・約束なし）",
  none: "決めの条件なし",
};
export const EST_CONDS = Object.keys(EST_COND_JA) as EstimateCond[];
const CHECK_FIRST_CODES = ["AIX:property_check_result", "2段:check"];
/** 決めが言う先の一手（null＝決めが無い） */
export const EST_COND_WANT: Record<EstimateCond, string[] | null> = {
  check_est_promise: CHECK_FIRST_CODES, recommend_then_own: CHECK_FIRST_CODES, brought_cost: CHECK_FIRST_CODES, est_only_promise: ["AIX:estimate_sheet"], cost_only: null, none: null,
};
export const isCheckFirstCond = (c: EstimateCond): boolean => c === "check_est_promise" || c === "recommend_then_own" || c === "brought_cost";

const CHECK_WORD_SRC = "(?:募集状況|空室状況|空き状況|空室|空き)";
/**
 * 空きを確かめる約束（未来形）。今の決め打ちの読み（estimate-check-first・aix-task-link の G4）の形
 * 「確認させて頂き／いたし／致し／して参ります」に、「確認し、」「確認して〜（お願い・報告でない）」「確認の上」も足す
 * （#23460「お送り頂きました6件それぞれの募集状況を確認し、…御見積書を…お送りさせて頂きます」は今の読みでは当たらない）
 */
const CHECK_PROMISE_WIDE_RE = new RegExp(`${CHECK_WORD_SRC}[^\\n。！!]{0,40}?確認(?:させて(?:頂|いただ)き(?!まし)|(?:いた|致)し(?!まし)|して(?:参|まい)ります|し[、,]|して(?!おり|(?:頂|いただ)|くださ|下さ|ほし|欲し)|の上)`);
/** 確かめた後の報告（結果・過去形）。報告の文に添えた見積の約束は「見積だけの約束」 */
const CHECK_DONE_RE = /確認(?:させて(?:頂|いただ)きました|(?:いた|致)しました|しました|が取れ)|募集(?:中|して(?:おり|い)|に出て(?:おり|い)|(?:が)?終了)|空いて(?:おり|ござい)|空室(?:で|となって)(?:おり|ござい)/;
/** 見積を送る約束（未来形） */
const EST_PROMISE_RE = /御?見積(?:書|もり)?[^\n。！!]{0,30}?(?:お送り|作成|ご連絡|お出し)[^\n。！!]{0,30}?(?:させて(?:頂|いただ)きます|(?:いた|致)します|します|して(?:参|まい)ります)|初期費用[^\n。！!]{0,20}?(?:お送り|ご連絡)[^\n。！!]{0,20}?(?:させて(?:頂|いただ)きます|(?:いた|致)します|します)/;
const nfkc = (s: string) => String(s ?? "").normalize("NFKC");
/** 確認＋見積の約束の文か（a092eb66 ①・報告の文は除く） */
export function isCheckEstPromiseWide(text: string): boolean {
  const s = nfkc(text);
  return CHECK_PROMISE_WIDE_RE.test(s) && EST_PROMISE_RE.test(s) && !CHECK_DONE_RE.test(s);
}
/** 見積だけの約束の文か（a092eb66 ②） */
export function isEstOnlyPromise(text: string): boolean {
  const s = nfkc(text);
  return EST_PROMISE_RE.test(s) && !(CHECK_PROMISE_WIDE_RE.test(s) && !CHECK_DONE_RE.test(s));
}

export type EstCondInput = {
  /** その番より前のこちらの文（古い順・媒体の印だけの通は除く・AIX の文も入れる） */
  staffTexts: ReadonlyArray<{ atMs: number; text: string }>;
  /** その番より前に押した AIX（古い順・aix_usage_logs の種類） */
  presses: ReadonlyArray<{ atMs: number; type: string }>;
  /** その番のお客様の文（画像の通を除く） */
  customerText: string;
  /** その番のお客様の物件の画像（間取り図・物件の写真）の通の文（画像の読み） */
  propImageTexts: ReadonlyArray<string>;
};
/** 約束を果たす AIX（これより前の約束は果たした扱い） */
const FULFIL_AIX = new Set(["property_check_result", "estimate_sheet"]);
/** お客様の費用の問い（estimateToReply の費用の語と同じ並び） */
const COST_ASK_RE = /初期費用|見積|いくら|幾ら|費用|お値段|金額/;
const URL_G = /https?:\/\/[^\s　]+/g;
const PROP_NAME_RE = /物件名[:：]\s*([^\s　]{3,40})/;
/**
 * その番が決めのどの条件に当たるか。順: 確認＋見積の約束が残る → 持ち込みの部屋の費用（直前の AIX が物件オススメなら a95995dd）→ 見積だけの約束が残る → 費用の問い → なし。
 * 持ち込みの部屋＝こちらの文に無い URL・物件名がこちらの文に無い物件の画像（物件名の読めない画像は持ち込みとみる）
 */
export function estimateCondOf(i: EstCondInput): { cond: EstimateCond; why: string } {
  const lastFul = [...i.presses].reverse().find((p) => FULFIL_AIX.has(p.type)) ?? null;
  const open = i.staffTexts.filter((s) => !lastFul || s.atMs > lastFul.atMs);
  if (open.some((s) => isCheckEstPromiseWide(s.text))) return { cond: "check_est_promise", why: "まだ果たしていない確認＋見積の約束" };
  const staffAll = i.staffTexts.map((s) => nfkc(s.text)).join("\n");
  const t = nfkc(i.customerText);
  const cost = COST_ASK_RE.test(t);
  const ownUrls = (t.match(URL_G) ?? []).filter((u) => !staffAll.includes(u));
  const ownImgs = i.propImageTexts.filter((x) => { const m = PROP_NAME_RE.exec(nfkc(x)); return !m || !staffAll.includes(m[1].slice(0, 8)); });
  const own = ownUrls.length > 0 || ownImgs.length > 0;
  const lastPress = i.presses[i.presses.length - 1] ?? null;
  if (own && cost) {
    return lastPress?.type === "property_recommendation"
      ? { cond: "recommend_then_own", why: `直前の AIX が物件オススメ・持ち込み（URL ${ownUrls.length}・画像 ${ownImgs.length}）の費用` }
      : { cond: "brought_cost", why: `持ち込み（URL ${ownUrls.length}・画像 ${ownImgs.length}）の費用・直前の AIX ${lastPress?.type ?? "なし"}` };
  }
  if (open.some((s) => isEstOnlyPromise(s.text))) return { cond: "est_only_promise", why: "まだ果たしていない見積だけの約束" };
  if (cost) return { cond: "cost_only", why: "費用の問い（持ち込みの部屋なし）" };
  return { cond: "none", why: "条件なし" };
}

export type EstCondCell = {
  n: number;
  /** 道の外れ（本番の AI の符号がスタッフの符号に無い） */
  miss: number;
  /** スタッフの最初の一手が決めの言う一手（決めの無い条件は null） */
  staffOk: number | null;
  /** 本番の AI が決めの言う一手（物件確認した が先の条件で見積書の AIX は外す） */
  aiOk: number | null;
  /** 本番の AI が見積書・見積の約束 */
  aiEstimate: number;
  /** 端末で確かな竹内さんの番 */
  takeuchi: number;
  staff: CodeShare[];
  missIds: number[];
};
export type EstimateRow = { path: string; n: number; miss: number; byCond: Partial<Record<EstimateCond, EstCondCell>> };
const firstMoves = (primary: string) => primary.split("+");
export const staffFollows = (t: Pick<TakeuchiTurn, "primary">, cond: EstimateCond): boolean | null => {
  const want = EST_COND_WANT[cond];
  return want ? firstMoves(t.primary).some((p) => want.includes(p)) : null;
};
export const aiFollows = (t: Pick<TakeuchiTurn, "aiCodes">, cond: EstimateCond): boolean | null => {
  const want = EST_COND_WANT[cond];
  if (!want) return null;
  const ai = t.aiCodes ?? [];
  if (isCheckFirstCond(cond) && ai.includes("AIX:estimate_sheet")) return false;
  return ai.some((c) => want.includes(c));
};
/** 見積の道ごと×決めの条件ごとの数（外さない番・書き手を問わず・condOf にある番だけ） */
export function estimateTableOf(turns: ReadonlyArray<TakeuchiTurn>, condOf: ReadonlyMap<number, EstimateCond>): EstimateRow[] {
  const by = new Map<string, TakeuchiTurn[]>();
  for (const t of turns) {
    if (t.exclude || !condOf.has(t.id)) continue;
    for (const p of [ALL_EST_PATHS, ...estimatePathsOf(t)]) by.set(p, [...(by.get(p) ?? []), t]);
  }
  const isMiss = (t: TakeuchiTurn) => !!t.aiCodes && t.mustNot.length > 0;
  return [...by.entries()].map(([path, xs]): EstimateRow => {
    const byCond: Partial<Record<EstimateCond, EstCondCell>> = {};
    for (const cond of EST_CONDS) {
      const ys = xs.filter((t) => condOf.get(t.id) === cond);
      if (!ys.length) continue;
      const want = EST_COND_WANT[cond];
      byCond[cond] = {
        n: ys.length, miss: ys.filter(isMiss).length,
        staffOk: want ? ys.filter((t) => staffFollows(t, cond)).length : null,
        aiOk: want ? ys.filter((t) => t.aiCodes && aiFollows(t, cond)).length : null,
        aiEstimate: ys.filter((t) => (t.aiCodes ?? []).some((c) => EST_AI_CODES.has(c))).length,
        takeuchi: ys.filter(isSure).length,
        staff: sharesOf(ys.map((t) => t.primary)).slice(0, 3),
        missIds: ys.filter(isMiss).sort((a, b) => b.id - a.id).slice(0, 8).map((t) => t.id),
      };
    }
    return { path, n: xs.length, miss: xs.filter(isMiss).length, byCond };
  }).sort((a, b) => (a.path === ALL_EST_PATHS ? -1 : b.path === ALL_EST_PATHS ? 1 : b.miss - a.miss || b.n - a.n || a.path.localeCompare(b.path)));
}
/** 端末で確かな竹内さんが、決めの言う一手と違う一手をした番（そのまま竹内さんに見せる） */
export function takeuchiAgainstOf(turns: ReadonlyArray<TakeuchiTurn>, condOf: ReadonlyMap<number, EstimateCond>): Array<{ id: number; at: string; cond: EstimateCond; primary: string }> {
  return turns.filter((t) => isSure(t) && condOf.has(t.id) && staffFollows(t, condOf.get(t.id)!) === false)
    .map((t) => ({ id: t.id, at: t.at, cond: condOf.get(t.id)!, primary: t.primary })).sort((a, b) => b.id - a.id);
}

// ─── ひらがなの了承（統括役 12/23 の頼み (c)） ───
// #23855: 見積だけの約束の後の「おねがいします！」が了承と読まれず（reply-context.PURE_ACK_SENT_RE・ack-topic-scope.ACK_TOKEN_RE は漢字の「お願い」だけ）、
//   約束の AIX（aix-task-link.resolveStaffPromiseAix）が立たずに見積の見張りが返信にした。見積の番の外でも同じ読みの穴があるかを数える
const HIRA_ACK_FIX: Array<[RegExp, string]> = [[/おねがい/g, "お願い"], [/りょうかい/g, "了解"], [/しょうち/g, "承知"]];
/** ひらがなの了承の語を漢字にすると了承だけになるのに、今の読み（ブレインの約束の了承＝analyzeSubstance・2択の了承＝isAckOnlyTurn）のどちらかが了承と読まない文 */
export function hiraganaAckGap(text: string): { gap: boolean; substance: boolean; turn: boolean; ackNow: boolean } {
  const s = String(text ?? "").trim();
  if (!s) return { gap: false, substance: false, turn: false, ackNow: false };
  const fixed = HIRA_ACK_FIX.reduce((x, [re, to]) => x.replace(re, to), s);
  const subNow = analyzeSubstance(s, [s]).isAckOnly, turnNow = isAckOnlyTurn(s);
  if (fixed === s) return { gap: false, substance: false, turn: false, ackNow: subNow };
  const subFix = analyzeSubstance(fixed, [fixed]).isAckOnly, turnFix = isAckOnlyTurn(fixed);
  const substance = subFix && !subNow, turn = turnFix && !turnNow;
  return { gap: substance || turn, substance, turn, ackNow: subNow };
}
