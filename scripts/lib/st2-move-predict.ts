// scripts/lib/st2-move-predict.ts — 第2の竹内の一手の予想（竹内さんならこの番で最初に何をするか）の組み立て（純関数・DB も LLM も呼ばない）
//   2026-12-24 夜 作業員W1（台帳 #1639・竹内さんの決め be7569b1・統括役 12/24 20時「金＝竹内さんの実際の番・銀＝第2の竹内の予想…場面ごとに線を超えた所だけ」）。
//   材料は試験の問題（scripts/brain-exam/problems.json）。brain-exam-add.buildProblem が伏せて、申込の書類の手前で切った物。
//   予想に入れない物:
//     - 正解（accept・mustNot・why・asks・ng・staffText）
//     - 本番のブレインの答え（prodBrain）。ブレインの写しを採点しないため
//     - 問題の種類と札（type・tags）。何を試す問題かが分かってしまうため
//     - 画像の URL・引用の id・書き手の札
//   手本は竹内さん本人の問題だけ（書き手の札 writer-labels.json）。前の日付・別の会話に限る（先を見ない・同じ会話の写しで当てない）。
//   出す物: 試験の accept と同じ語彙の符号1つ（返信／なし／2段:<種類>／AIX:<action>[/<確認の型>]）＋2番目・確からしさ（0〜100）・決めの id8。
//   採点は試験と同じ judgePath（符号は codeOfLabel で読む）。場面の線は st2-move-baseline の ST2_LINE_DRAFT（案）と同じ物を使う。
//   0円の物差し2つ（手本の場面の多い一手・一番近い手本の一手）も、同じ手本・同じ問題で並べて数える。線を超えても、この2つより当たらない場面は使わない。
import { AIX_CATALOG, AIX_DECISION_ORDER } from "../../app/lib/aix-catalog";
import { judgePath } from "./brain-exam-score";
import { codeOfLabel } from "./exam-rag-run";
import { overLine, rateBand, routeOfCode, ST2_LINE_DRAFT, type Hits } from "./st2-move-baseline";

export const ST2_PROMPT_VERSION = "st2-move-v1";
/** 銀（第2の竹内の予想）を置く表（W1 の別の表・重ねる形。試験が読む口は W2 が足す・統括役 12/24）。.gitignore 済み */
export const ST2_SILVER_REL = "scripts/brain-exam/st2-silver.json";
export const ST2_TAIL_MSGS = 12;
export const ST2_TEXT_MAX = 220;
export const ST2_CUSTOMER_MAX = 600;
export const ST2_EXAMPLES = 8;
/** 手本が足りない時に別の場面から足す数の上限（場面の違う手本で引っぱられないように） */
export const ST2_OTHER_SCENE_MAX = 3;

export type St2Msg = { s: string; t?: string | null; aix?: boolean | null; ago?: number | null; it?: string | null };
export type St2LedgerRow = { ago?: number | null; row?: Record<string, unknown> | null };
export type St2Problem = {
  id: string; conv: string; at: string;
  sub?: string | null; hourJst?: number | null; customer?: string | null;
  context?: ReadonlyArray<St2Msg> | null; pc?: Record<string, unknown> | null;
  ledger?: Record<string, ReadonlyArray<St2LedgerRow>> | null;
  accept?: ReadonlyArray<string> | null; mustNot?: ReadonlyArray<string> | null;
};
export type Mask = (s: string) => string;
const noMask: Mask = (s) => s;

const isHighSurrogate = (c: number) => c >= 0xd800 && c <= 0xdbff;
const isLowSurrogate = (c: number) => c >= 0xdc00 && c <= 0xdfff;
/**
 * 2027-01-01 作業員W2（台帳 #1639 ①・統括役 01/01 1時台「①は字の切れ目で切る純関数＋試験（切れ目に絵文字の組がある時）＋壊す試し」）:
 *   12/24 の HTTP 400（unexpected end of hex escape・2問）の訳（私の読み）: 前の切り方 s.slice(0, n) は UTF-16 の数で切るので、絵文字などの組（サロゲートの組）の間で切ると
 *   前半（0xD800〜0xDBFF）だけが残る。JSON.stringify はそれを \ud83c と書き、後ろに \u が続かないので、API の JSON の読みがそこで止まる。
 *   直し＝切る所が組の前半の直後なら、組ごと外して（その前で）切る。組の間で切らない文と n 以下の文は前と1字も変わらない（問いの版 st2-move-v1 のまま）
 */
export function clipText(s: string, n: number): string {
  if (s.length <= n) return s;
  let end = n;
  if (end > 0 && isHighSurrogate(s.charCodeAt(end - 1))) end--;
  return `${s.slice(0, end)}…`;
}
/** 組になっていないサロゲート（前半だけ・後半だけ）を外す（元の文に壊れた字が入っていた時の歯止め）。組の字と他の字は変えない・壊れた字が無い文はそのまま返す */
export function dropLoneSurrogates(s: string): string {
  if (!/[\ud800-\udfff]/.test(s)) return s;
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (isHighSurrogate(c)) {
      if (i + 1 < s.length && isLowSurrogate(s.charCodeAt(i + 1))) { out += s.slice(i, i + 2); i++; }
      continue; // 組の無い前半は外す
    }
    if (isLowSurrogate(c)) continue; // 組の無い後半は外す
    out += s[i];
  }
  return out;
}
const clip = clipText;
const oneLine = (s: string) => s.replace(/\s*\n\s*/g, " ⏎ ").replace(/\s+/g, " ").trim();
const jstDay = (iso: string) => { const t = Date.parse(iso); return Number.isFinite(t) ? new Date(t + 9 * 3600_000).toISOString().slice(0, 10) : ""; };

/** 何分前の字（場面の時計の見え方だけ） */
export function agoLabel(min: number | null | undefined): string {
  if (typeof min !== "number" || !Number.isFinite(min)) return "時刻不明";
  const m = Math.max(0, Math.round(min));
  if (m < 60) return `${m}分前`;
  if (m < 48 * 60) return `${Math.round(m / 60)}時間前`;
  return `${Math.round(m / 1440)}日前`;
}
/** 線を引く場面（sub の頭・ack／property_share／conditions／question／cost／other／viewing／apply／considering） */
export function sceneOfSub(sub: string | null | undefined): string {
  const s = String(sub ?? "").trim();
  return (s.split(":")[0] ?? "").trim() || "-";
}

// ─── 予想に渡す材料（正解・ブレインの答え・種類と札は入れない） ─────────────────────────

const PC_SHOW: ReadonlyArray<readonly [string, string]> = [
  ["desired_area", "希望エリア"], ["area_mode", "エリアの決め方"], ["floor_plan", "間取り"], ["rent_min", "家賃の下"], ["rent_max", "家賃の上"],
  ["move_in_time", "入居時期"], ["walk_minutes", "駅徒歩"], ["building_age", "築年数"], ["pet", "ペット"], ["occupants", "入居人数"],
  ["initial_cost_limit", "初期費用の上限"], ["preferences", "こだわり"], ["ng_points", "NG"], ["other_requests", "その他の希望"],
  ["commute_station", "通勤駅"], ["commute_minutes", "通勤の分"], ["floor_area_min", "広さの下"], ["floor_area_max", "広さの上"],
  ["property_send_count", "物件を送った数"],
];
/** 条件の行（その番の時点に巻き戻した物）を1行ずつ。要約・人物像は buildProblem が空にしている */
export function conditionsOf(pc: Record<string, unknown> | null | undefined, mask: Mask = noMask): string[] {
  if (!pc) return [];
  const out: string[] = [];
  for (const [k, label] of PC_SHOW) {
    const v = pc[k];
    if (v === null || v === undefined || v === "") continue;
    if (typeof v === "boolean") out.push(`${label}: ${v ? "あり" : "なし"}`);
    else if (typeof v === "number") { if (Number.isFinite(v)) out.push(`${label}: ${v}`); }
    else if (typeof v === "string") { const t = oneLine(mask(v)); if (t) out.push(`${label}: ${clip(t, 80)}`); }
  }
  if (pc.last_property_sent_at) out.push("物件を送った事: あり");
  return out;
}
const minAgo = (rows: ReadonlyArray<St2LedgerRow>) => rows.reduce<number | null>((m, r) => (typeof r.ago === "number" && (m === null || r.ago < m) ? r.ago : m), null);
/** 台帳の写し（その番の時点）を数と AIX の種類の名前だけにする（文・物件名・金額は入れない） */
export function stateOf(ledger: St2Problem["ledger"]): string[] {
  if (!ledger) return [];
  const rows = (t: string): ReadonlyArray<St2LedgerRow> => ledger[t] ?? [];
  const out: string[] = [];
  const sent = rows("sent_properties");
  if (sent.length) {
    const checked = sent.filter((r) => !!r.row?.recruitment_checked_at).length;
    out.push(`送った物件 ${sent.length}件（最後 ${agoLabel(minAgo(sent))}${checked ? `・募集状況を確かめた ${checked}件` : ""}）`);
  }
  const est = rows("estimate_records");
  if (est.length) out.push(`作った御見積書 ${est.length}件（最後 ${agoLabel(minAgo(est))}）`);
  const pk = rows("property_pickups");
  if (pk.length) out.push(`ピックアップの候補 ${pk.length}件`);
  const vw = rows("viewings").length + rows("viewing_history").length;
  if (vw) out.push(`内覧の記録 ${vw}件`);
  const aix = rows("aix_usage_logs").filter((r) => { const t = r.row?.aix_type; return typeof t === "string" && t.length > 0; })
    .slice().sort((a, b) => (a.ago ?? 0) - (b.ago ?? 0)).slice(0, 6);
  if (aix.length) {
    const name = (r: St2LedgerRow) => { const t = String(r.row?.aix_type); const cp = r.row?.check_pattern; return typeof cp === "string" && cp ? `${t}/${cp}` : t; };
    out.push(`最近送った AIX（新しい順）: ${aix.map((r) => `${name(r)}（${agoLabel(r.ago)}）`).join("、")}`);
  }
  return out;
}
/** その番のお客様の通の前の、最後のこちらの通（こちらが後に送った通＝afterOurs の写しは飛ばす） */
export function prevStaffOf(ctx: ReadonlyArray<St2Msg> | null | undefined): St2Msg | null {
  const c = ctx ?? [];
  let i = c.length - 1;
  while (i >= 0 && c[i].s !== "customer") i--;
  while (i >= 0 && c[i].s === "customer") i--;
  return i >= 0 ? c[i] : null;
}
const msgLine = (m: St2Msg, mask: Mask, max: number) => {
  const who = m.s === "customer" ? "お客様" : m.aix ? "こちら（AIX）" : "こちら";
  const t = clip(oneLine(mask(String(m.t ?? ""))) || "[画像]", max);
  return `${who}・${agoLabel(m.ago)}: ${t}${m.it ? `［画像の種類: ${m.it}］` : ""}`;
};
export type St2Input = { sub: string; scene: string; hourJst: number | null; conditions: string[]; state: string[]; tail: string[]; customer: string };
export function inputOfProblem(p: St2Problem, mask: Mask = noMask): St2Input {
  return {
    sub: String(p.sub ?? "").trim() || "-", scene: sceneOfSub(p.sub), hourJst: typeof p.hourJst === "number" ? p.hourJst : null,
    conditions: conditionsOf(p.pc, mask), state: stateOf(p.ledger),
    tail: (p.context ?? []).slice(-ST2_TAIL_MSGS).map((m) => msgLine(m, mask, ST2_TEXT_MAX)),
    customer: clip(oneLine(mask(String(p.customer ?? ""))), ST2_CUSTOMER_MAX),
  };
}

// ─── 手本（竹内さん本人の問題・前の日付・別の会話） ──────────────────────────────────

const goldOf = (p: St2Problem) => (p.accept ?? []).map((a) => String(a).trim()).filter(Boolean);
/** 手本を選ぶ: 同じ sub → 同じ場面 → 他の場面（ST2_OTHER_SCENE_MAX まで）。同じ順の中は新しい順・id の順 */
export function pickExamples<T extends St2Problem>(target: St2Problem, pool: ReadonlyArray<T>, k = ST2_EXAMPLES): T[] {
  const day = jstDay(target.at);
  const sub = String(target.sub ?? "").trim(), scene = sceneOfSub(target.sub);
  const prior = pool.filter((p) => p.id !== target.id && p.conv !== target.conv && !!day && jstDay(p.at) !== "" && jstDay(p.at) < day && goldOf(p).length > 0);
  const rank = (p: St2Problem) => (String(p.sub ?? "").trim() === sub ? 0 : sceneOfSub(p.sub) === scene ? 1 : 2);
  const sorted = [...prior].sort((a, b) => rank(a) - rank(b) || Date.parse(b.at) - Date.parse(a.at) || a.id.localeCompare(b.id));
  const out: T[] = [];
  let other = 0;
  for (const p of sorted) {
    if (out.length >= k) break;
    if (rank(p) === 2) { if (other >= ST2_OTHER_SCENE_MAX) continue; other++; }
    out.push(p);
  }
  return out;
}
// ─── 手本・RAG はその番より前の記録だけ（台帳 #1639 ② ア の条件1） ─────────────────────────
// 2027-01-01 作業員W2（統括役 01/01 1時台「第2の竹内が取っておいた番に答える時、RAG で引くのはその番より前の記録だけにする（その番と、それより後の番は引かない＝
//   答えの写し取りを防ぐ）。これを試験で止める（後の番が混ざったら落ちる形）」）: 手本（pickExamples）と、後で足す RAG の行（近さの表 conductor_turn_vectors）は、
//   呼ぶ前に必ず assertPriorOnly を通す。比べる時刻は「その記録の番の時刻」と「答えが出た時刻」の2つ。手本の問題は at（その番のお客様の最後の通）で比べ、
//   近さの表の行は turn_at（お客様のまとまりの最初の通）が答え（竹内さんの送信）より前なので、送信の時刻を knownAt に入れる（knownAt の無い近さの表の行 msg: は止める）
/** 番の名の頭（取っておいた番 h-・近さの表 msg:）を外す＝同じ送信の番を名の形によらず見分ける */
export function turnKeyOf(id: string | null | undefined): string {
  const s = String(id ?? "").trim();
  return s.startsWith("h-") ? s.slice(2) : s.startsWith("msg:") ? s.slice(4) : s;
}
export type PriorRec = { at: string; id?: string | null; knownAt?: string | null };
/** その番の手本・RAG に使ってよくない訳（使ってよければ null） */
export function notPriorReason(target: { at: string; id?: string | null }, r: PriorRec): string | null {
  const t = Date.parse(target.at);
  if (!Number.isFinite(t)) return "その番の時刻が読めない";
  const x = Date.parse(r.at);
  if (!Number.isFinite(x)) return "時刻が読めない";
  if (target.id && r.id && turnKeyOf(r.id) === turnKeyOf(target.id)) return "その番そのもの";
  if (x >= t) return "その番か後の番";
  if (r.knownAt != null) {
    const k = Date.parse(r.knownAt);
    if (!Number.isFinite(k) || k >= t) return "答えがその番より後";
  } else if (String(r.id ?? "").startsWith("msg:")) return "近さの表の行に答えの時刻が無い";
  return null;
}
/** その番より前の記録だけを残す */
export function priorOnly<T extends PriorRec>(target: { at: string; id?: string | null }, rows: ReadonlyArray<T>): T[] {
  return rows.filter((r) => !notPriorReason(target, r));
}
/** 手本・RAG に、その番か後の番が1つでも混ざっていたら止める（呼ぶ前に必ず通す・落ちる形） */
export function assertPriorOnly(target: { at: string; id?: string | null }, used: ReadonlyArray<PriorRec>): void {
  const bad: string[] = [];
  for (const r of used) { const why = notPriorReason(target, r); if (why) bad.push(`${r.id ?? "?"}=${why}`); }
  if (bad.length) throw new Error(`手本・RAG に その番か後の番が混ざった（${target.id ?? "?"}: ${bad.slice(0, 3).join("・")}${bad.length > 3 ? ` ほか${bad.length - 3}` : ""}）`);
}
/** 0円の物差し2つ（同じ手本から）: 手本の同じ場面の多い一手（同数は新しい方・字の順）／一番近い手本（同じ場面の中の1つ目）の一手。同じ場面の手本が無ければ null */
export function baselineOf(target: St2Problem, examples: ReadonlyArray<St2Problem>): { majority: string | null; nearest: string | null } {
  const scene = sceneOfSub(target.sub);
  const same = examples.filter((p) => sceneOfSub(p.sub) === scene);
  if (!same.length) return { majority: null, nearest: null };
  const cnt = new Map<string, { n: number; last: number }>();
  for (const p of same) { const g = goldOf(p)[0]; if (!g) continue; const t = Date.parse(p.at); const c = cnt.get(g) ?? { n: 0, last: 0 }; c.n++; c.last = Math.max(c.last, t); cnt.set(g, c); }
  const top = [...cnt.entries()].sort((a, b) => b[1].n - a[1].n || b[1].last - a[1].last || a[0].localeCompare(b[0]))[0];
  return { majority: top ? top[0] : null, nearest: goldOf(same[0])[0] ?? null };
}

// ─── 符号（試験の accept と同じ語彙） ─────────────────────────────────────────────

const REPLY_CODES: ReadonlyArray<readonly [string, string]> = [
  ["返信", "返信の本文で答える（約束なし）"],
  ["2段:check", "確認すると約束する返信（結果は後で AIX【物件確認した】）"],
  ["2段:pickup", "物件をピックアップしてお送りすると約束する返信（物件は後で AIX）"],
  ["2段:estimate", "御見積書を作成してお送りすると約束する返信（後で AIX【見積書】）"],
  ["2段:photo", "室内の写真を撮影してお送りすると約束する返信"],
  ["なし", "送らない（お客様の連絡待ち）"],
];
/** 予想に選ばせる AIX（試験の正解に出る種類だけ・acknowledge_check は物件確認した の族なので出さない） */
export const ST2_AIX_TYPES: ReadonlyArray<string> = [
  "property_check_result", "property_recommendation", "property_send", "property_search", "estimate_sheet", "viewing_invite", "meeting_place",
  "condition_hearing", "application_push", "phone_call", "cost_explain", "cost_breakdown", "guarantor_info", "greeting_viewing", "zenryoku_support", "followup_revive",
];
/** 物件確認した の確認の型（AIX:property_check_result/<型> で書いてよい物＝カタログのピッカーの値） */
export function checkPatterns(): string[] {
  return [...new Set(AIX_CATALOG.filter((e) => e.aixType === "property_check_result" && e.picker).map((e) => e.picker!.value))].sort();
}
export function allowedMoveCodes(): string[] { return [...REPLY_CODES.map(([c]) => c), ...ST2_AIX_TYPES.map((t) => `AIX:${t}`)]; }
/** 符号の説明の行（system に入れる・回の中で同じ字＝前置きのキャッシュが当たる） */
export function codeGlossary(): string[] {
  const lines = REPLY_CODES.map(([c, d]) => `- ${c}: ${d}`);
  for (const t of ST2_AIX_TYPES) {
    const e = AIX_CATALOG.find((x) => x.aixType === t);
    const when = e?.when ?? "";
    lines.push(`- AIX:${t}: 【${e?.button ?? t}】${when ? ` ${clip(oneLine(when), 70)}` : ""}`);
  }
  const pats = checkPatterns();
  if (pats.length) lines.push(`- AIX:property_check_result/<型>: 確認の型まで決まる時だけ（型: ${pats.join("・")}）`);
  return lines;
}
/** 答えの符号を揃える（全角の：・空白・括弧を外す）。一覧に無い符号は null */
export function normalizeMoveCode(raw: unknown, allowed: ReadonlySet<string> = new Set(allowedMoveCodes()), patterns: ReadonlySet<string> = new Set(checkPatterns())): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.replace(/[：]/g, ":").replace(/[\s「」【】"'`]/g, "").replace(/^AIX[:：]?(?=[a-z])/i, "AIX:");
  if (!s) return null;
  if (allowed.has(s)) return s;
  const m = s.match(/^AIX:property_check_result\/([a-z_]+)$/);
  if (m && patterns.has(m[1])) return s;
  return null;
}
export type St2Answer = { code: string; second: string | null; sure: number | null; kb: string[]; why: string };
/** 答えの JSON を読む（最初の {…}）。符号が一覧に無い・読めない時は null（数では「読めない」に数える） */
export function parseMoveAnswer(text: string): St2Answer | null {
  const m = String(text ?? "").match(/\{[\s\S]*\}/);
  if (!m) return null;
  let j: Record<string, unknown>;
  try { j = JSON.parse(m[0]) as Record<string, unknown>; } catch { return null; }
  const code = normalizeMoveCode(j.code);
  if (!code) return null;
  const second = normalizeMoveCode(j.second);
  const sureN = typeof j.sure === "number" ? j.sure : typeof j.sure === "string" ? Number(j.sure) : NaN;
  const kb = Array.isArray(j.kb) ? [...new Set(j.kb.map((x) => String(x).trim().toLowerCase()).filter((x) => /^[0-9a-f]{8}$/.test(x)))].slice(0, 5) : [];
  return { code, second: second && second !== code ? second : null, sure: Number.isFinite(sureN) ? Math.max(0, Math.min(100, Math.round(sureN))) : null, kb, why: clip(oneLine(String(j.why ?? "")), 60) };
}

// ─── 問いの組み立て ───────────────────────────────────────────────────────────

export type St2Decision = { id8: string; title: string };
/** system（回の中で同じ字）。竹内さんの判断の順番（AIX_DECISION_ORDER・P0 ca55d42b）と符号の説明だけ（どの番で何を選ぶかの決め打ちは入れない） */
export function moveSystemPrompt(): string {
  return [
    "あなたは「第2の竹内」です。不動産仲介の LINE で、店長の竹内さんが「この番で最初にする一手」を当てます。",
    "一手は下の【符号】から1つだけ選びます（符号の字はそのまま書く）。",
    AIX_DECISION_ORDER,
    "【符号】",
    ...codeGlossary(),
    "【手本】は竹内さん本人が実際にした一手です（前の日付・別のお客様）。場面・前のこちらの文・お客様の発言・記録が近い手本に合わせてください。",
    "【決め】がある時は竹内さんの決めです（頭の8字が id）。使った決めの id を kb に入れます。",
    "答えは JSON だけ: {\"code\":\"<符号>\",\"second\":\"<2番目の符号か空>\",\"sure\":<0〜100>,\"kb\":[\"<決めの id8>\"],\"why\":\"<30字以内>\"}",
  ].join("\n");
}
function exampleBlock(p: St2Problem, i: number, mask: Mask): string {
  const prev = prevStaffOf(p.context);
  const gold = goldOf(p);
  const ng = (p.mustNot ?? []).map(String).filter(Boolean);
  const st = stateOf(p.ledger);
  return [
    `#${i + 1} 場面 ${String(p.sub ?? "").trim() || "-"}${typeof p.hourJst === "number" ? `・${p.hourJst}時` : ""}`,
    `  前のこちら: ${prev ? clip(oneLine(mask(String(prev.t ?? ""))) || "[画像]", 120) : "（無し）"}`,
    `  お客様: ${clip(oneLine(mask(String(p.customer ?? ""))), 200) || "（無し）"}`,
    ...(st.length ? [`  記録: ${st.join("／")}`] : []),
    `  竹内さんの一手: ${gold[0]}${gold.length > 1 ? `（他に正解: ${gold.slice(1).join("・")}）` : ""}${ng.length ? `（してはいけない: ${ng.join("・")}）` : ""}`,
  ].join("\n");
}
/** user の中身（手本 → 決め → この番）。正解・ブレインの答え・種類と札は入れない */
export function moveUserPrompt(target: St2Problem, examples: ReadonlyArray<St2Problem>, decisions: ReadonlyArray<St2Decision> = [], mask: Mask = noMask): string {
  const x = inputOfProblem(target, mask);
  // 2027-01-01 W2（#1639 ①）: 元の文に壊れた字（組になっていないサロゲート）があっても API の JSON の読みで止まらないように、最後にも外す（壊れた字の無い問いは1字も変わらない）
  return dropLoneSurrogates([
    `【手本】（竹内さん本人の番・${examples.length}件）`,
    ...(examples.length ? examples.map((p, i) => exampleBlock(p, i, mask)) : ["（無し）"]),
    ...(decisions.length ? ["【決め】", ...decisions.slice(0, 5).map((d) => `- ${d.id8} ${clip(oneLine(d.title), 80)}`)] : []),
    "【この番】",
    `場面 ${x.sub}${x.hourJst !== null ? `・${x.hourJst}時` : ""}`,
    ...(x.conditions.length ? [`条件: ${x.conditions.join("／")}`] : []),
    ...(x.state.length ? [`記録: ${x.state.join("／")}`] : []),
    `会話（古い順・最後の${x.tail.length}通）:`,
    ...x.tail.map((l) => `  ${l}`),
    `この番のお客様の発言: ${x.customer || "（無し）"}`,
  ].join("\n"));
}

// ─── 採点と場面の線 ──────────────────────────────────────────────────────────

export type MoveScore = { code: boolean; route: boolean };
/** 試験と同じ採点（judgePath）。道は 返信系（返信・2段・なし）か AIX か（st2-move-baseline.routeOfCode） */
export function scoreMove(code: string | null, accept: ReadonlyArray<string>, mustNot: ReadonlyArray<string> = []): MoveScore {
  if (!code) return { code: false, route: false };
  const v = judgePath(codeOfLabel(code), accept, mustNot);
  const r = routeOfCode(code);
  return { code: v.ok, route: accept.some((a) => routeOfCode(a) === r) };
}
export type St2EvalRow = { id: string; scene: string; examples: number; llm: MoveScore | null; majority: MoveScore | null; nearest: MoveScore | null; sure: number | null };
export type St2SceneEval = { scene: string; n: number; unread: number; llm: Hits; majority: Hits; nearest: Hits; over: { route: boolean; code: boolean }; beats: boolean; use: boolean };
const add = (h: Hits, s: MoveScore | null) => { h.n++; if (s?.route) h.route++; if (s?.code) h.code++; };
const rate = (h: Hits) => rateBand(h.code, h.n).rate ?? 0;
function sceneEval(scene: string, rows: ReadonlyArray<St2EvalRow>): St2SceneEval {
  const llm: Hits = { n: 0, route: 0, code: 0 }, majority: Hits = { n: 0, route: 0, code: 0 }, nearest: Hits = { n: 0, route: 0, code: 0 };
  let unread = 0;
  for (const r of rows) { add(llm, r.llm); add(majority, r.majority); add(nearest, r.nearest); if (!r.llm) unread++; }
  const over = overLine(llm, ST2_LINE_DRAFT);
  const beats = llm.n > 0 && rate(llm) > rate(majority) && rate(llm) > rate(nearest);
  return { scene, n: llm.n, unread, llm, majority, nearest, over, beats, use: over.route && over.code && beats };
}
/** 場面ごと（と全体）の当たり。使う＝線（番10以上・下の端 道80%・符号70%）を超え、0円の物差し2つより符号で当たる場面だけ */
export function summarizeEval(rows: ReadonlyArray<St2EvalRow>): { perScene: St2SceneEval[]; all: St2SceneEval } {
  const by = new Map<string, St2EvalRow[]>();
  for (const r of rows) { const a = by.get(r.scene) ?? []; a.push(r); by.set(r.scene, a); }
  const perScene = [...by.entries()].map(([s, rs]) => sceneEval(s, rs)).sort((a, b) => b.n - a.n || a.scene.localeCompare(b.scene));
  return { perScene, all: sceneEval("全体", rows) };
}
/** 1場面の1行（数と符号だけ） */
export function st2SceneLine(e: St2SceneEval): string {
  const f = (h: Hits) => { const r = rateBand(h.route, h.n), c = rateBand(h.code, h.n); return `道 ${r.rate ?? "—"}%（下 ${r.low ?? "—"}）・符号 ${c.rate ?? "—"}%（下 ${c.low ?? "—"}）`; };
  return `- ${e.scene}: 金 ${e.n}問${e.unread ? `（読めない ${e.unread}）` : ""}｜第2の竹内 ${f(e.llm)}｜場面の多い一手 ${f(e.majority)}｜近い手本 ${f(e.nearest)}${e.use ? "【使う】" : e.over.route && e.over.code ? "【線は超えたが0円の物差しより当たらない】" : ""}`;
}

// ─── 銀の表（作り直しの正解の重ね・W1 の表） ──────────────────────────────────────

export type St2SilverRow = { id: string; hash: string; scene: string; code: string; second: string | null; sure: number | null; kb: string[]; use: boolean };
export type St2SilverFile = { version: 1; builtAt: string; model: string; prompt: string; line: typeof ST2_LINE_DRAFT; scenes: St2SceneEval[]; rows: St2SilverRow[] };
/** 作り直す問題の銀の行。場面が「使う」でない行も残す（use=false＝試験は読まない・数と見直しのため） */
export function silverRowOf(p: St2Problem, hash: string, a: St2Answer, useScenes: ReadonlySet<string>): St2SilverRow {
  const scene = sceneOfSub(p.sub);
  return { id: p.id, hash, scene, code: a.code, second: a.second, sure: a.sure, kb: a.kb, use: useScenes.has(scene) };
}
