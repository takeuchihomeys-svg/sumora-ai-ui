// scripts/lib/st2-brain.ts — 第2の竹内のブレイン v2（st2-move-v2）の組み立て（純関数・DB も LLM も呼ばない）
//
// 2027-01-02 作業員W1（台帳 #2235・竹内さん 01/02「第2の竹内にもしブレインを作った方がいいんやったら、そのブレインもプロンプトキャッシュと RAG を使ってうまいこと活用できれば理想」
//   ・統括役 01/02 の形「頭＝固定の文（キャッシュ）: 役と答え方 → AIX_DECISION_ORDER と符号 → P0 の決め → 考え（お客様の番の30本を全部）→ AIX-META 88行／
//   後ろ＝番ごとの RAG: 竹内さんの近い番8つ・近い決め6つ・同じ場面の竹内さんの一手の割合・この番」・意見4つは全部そのままで OK）
// 理解の書面（CLAUDE.md 8）:
//   ① 形: 順に行う手（頭を組む → 番ごとに後ろを組む → 1回呼ぶ → 答えを読む → 採点して場面ごと・考えごとに数える）。分かれ道は3つ:
//      (a) その番と近さの表の行が結べない（会話と時刻）→ 近い番と近い決めを空にして呼ぶ（新しく埋め込まない・数に出す）
//      (b) 答えが読めない（考えが長くて切れた）→ 考えを浅く（low）してもう1回（st2-llm の本物の道の中）
//      (c) その番が「考えの元の番」（頭の考えの根拠の問い・決めがその番の正解の元）→ 採点を分けて出す（今夜の線は「それ以外」で見る）。どれも採点の所で合流する。
//   ② 前提: 入口＝試験の問題（scripts/brain-exam/problems.json の竹内さん本人の番＝金）・頭の行（P0・考え・AIX-META＝scripts/lib/exam-pick.ts の headLines と同じ1か所）・
//      番ごとの後ろ（scripts/lib/st2-brain-load.ts が DB から組む）。出口＝system と user の文・答え（符号＋2番目＋確からしさ＋決め＋考え）・場面ごとの数・考えごとの数。
//      例外: 頭の欠け（P0・考え・AIX-META・符号のどれかが空）は呼ばない（st2BrainHeadMissing）。後ろの行は必ずその番より前の物（先を見ない門 assertPriorOnly・送る時は st2Send がもう一度）。
//   ③ 入れ物: 頭は1晩の全部の番で1字も変えない（id の順・時刻を入れない・考えの当たり外れの数も入れない＝その数は金の問題の答えで数えた物が混ざるため）。
//      後ろの近い番は試験の符号に直した一手（AIX の種類と確認の型・返信は竹内さんの送った文の約束の種類）と読む人向けの一手・その後（次のお客様の反応＝その番より前に来た物だけ）。
//      会話の行き先（成約・失注）は時刻で切れない＝入れない。近い決めは P0 を外す（頭にある）。場面の割合は2つ（前の日付の竹内さんの問題の正解・近さの表の竹内さんの番）。
//      立っている AIX（AIX要対応の記録）はその番の時刻で切った事実だけ（種類・何時間前から・直前のこちらの返信の約束の種類）。記録が始まる前の番は行ごと出さない。
//   ④ 言い直し: 「v1 は手本8つ（前の日付の竹内さんの問題）だけで当てていた。v2 は竹内さんの決め・考え・AIX の意味を全部頭に置いてキャッシュで安く読ませ、
//      番ごとに、その番の状況に近い竹内さん本人の番（一手とその後）・近い決め・場面の割合を RAG で足して当てる。v1 は1字も変えない」
// 個人情報: 近い番の文は作る時に伏せた物（pick-st2.cleanText）を、組む時にもう一度伏せる（mask）。送る文の関所（st2-send-gate.st2TextBlockReason）は st2Send が見る。
// テスト: scripts/lib/__tests__/st2-brain.test.ts（値はすべて作った物）
import { AIX_CATALOG, AIX_DECISION_ORDER } from "../../app/lib/aix-catalog";
import { headLines, sha12, type HeadInput } from "./exam-pick";
import {
  agoLabel, checkPatterns, clipText, codeGlossary, dropLoneSurrogates, inputOfProblem, parseMoveAnswer, scoreMove, sceneOfSub, summarizeEval, st2SceneLine,
  type Mask, type MoveScore, type St2Answer, type St2EvalRow, type St2Problem, type St2SceneEval,
} from "./st2-move-predict";
import type { ThoughtAdd } from "./pick-thought-score";

export const ST2_BRAIN_VERSION = "st2-move-v2";
/** 近い番・近い決め・答えに書いてよい考えの数 */
export const ST2_BRAIN_LIKE_N = 8;
export const ST2_BRAIN_KB_N = 6;
export const ST2_BRAIN_THOUGHTS_MAX = 3;
/** 考えの深さと出力の上限（統括役 01/02「DeepSeek flash・effort high・maxTokens 4000 前後・切れたら low でもう1回」） */
export const ST2_BRAIN_EFFORT = "high";
export const ST2_BRAIN_MAX_TOKENS = 4000;
export const ST2_BRAIN_TIMEOUT_MS = 180_000;
/** 場面の割合の行に出す数 */
export const ST2_BRAIN_DIST_TOP = 6;
const GIST_MAX = 160, DID_MAX = 160, KB_TITLE_MAX = 90, KB_INSIGHT_MAX = 170;

const oneLine = (s: string) => s.replace(/\s*\n\s*/g, " ⏎ ").replace(/\s+/g, " ").trim();
const clip = clipText;
const uniq = <T,>(xs: Iterable<T>): T[] => [...new Set(xs)];

// ─── 頭（1晩の全部の番で同じ字＝前置きのキャッシュ） ─────────────────────────────

export type St2BrainHead = { p0: HeadInput["p0"]; thoughts: HeadInput["thoughts"]; aix: HeadInput["aix"] };

export const ST2_BRAIN_RULES = [
  "あなたは「第2の竹内」です。不動産仲介の LINE で、店長の竹内さんが「この番で最初にする一手」を当てます。",
  "一手は下の【符号】から1つだけ選びます（符号の字はそのまま書く）。",
  "【考える順】",
  "1. この番のお客様の発言と、その前のこちらの文から、お客様が今何を求めているかを1つに決める。",
  "2. 竹内さんの判断の順（下）に当てて、返信か AIX か、約束が要るかを決める。",
  "3. 後ろの【竹内さんの近い番】で、竹内さんが実際にした一手（符号）と、その後どうなったかを見る。近さの高い番ほど重く見る。",
  "4. 後ろの【近い決め】と、下の【竹内さんの一番上の決め】【第2の竹内の考え】【AIX-META】に反しないかを確かめる。決めと近い番が食い違う時は決めに従う。",
  "5. 【場面の割合】は参考にとどめる（この番の言葉が違えば違う一手になる）。",
  "使った考え（【第2の竹内の考え】の id・例 or:xxx）を thoughts に0〜3個、使った決め（頭の8字）を kb に入れます。",
  "答えは JSON だけ: {\"code\":\"<符号>\",\"second\":\"<2番目の符号か空>\",\"sure\":<0〜100>,\"kb\":[\"<決めの id8>\"],\"thoughts\":[\"<考えの id>\"],\"why\":\"<40字以内>\"}",
].join("\n");

/** 頭の欠け（空なら呼ばない） */
export function st2BrainHeadMissing(h: St2BrainHead): string[] {
  const out: string[] = [];
  if (!h.p0.length) out.push("P0 の決め");
  if (!h.thoughts.length) out.push("考え");
  if (!h.aix.length) out.push("AIX-META");
  if (!codeGlossary().length) out.push("符号");
  return out;
}
/** system（頭）。考えの当たり外れの数は入れない（金の問題の答えで数えた物が混ざるため・並びは headLines の id の順） */
export function brainSystemPrompt(h: St2BrainHead): string {
  const thoughts = h.thoughts.map((t) => ({ ...t, hit_n: null, miss_n: null }));
  return [
    `■ あなたの仕事と答え方\n${ST2_BRAIN_RULES}`,
    `■ 竹内さんの判断の順\n${AIX_DECISION_ORDER}`,
    `■ 符号\n${codeGlossary().join("\n")}`,
    `■ 竹内さんの一番上の決め（全部）\n${headLines.p0(h.p0)}`,
    `■ 第2の竹内の考え（全部）\n${headLines.thoughts(thoughts)}`,
    `■ AIX-META: ボタンとピッカーの意味・使う時・境目（全部）\n${headLines.aixMeta(h.aix)}`,
  ].join("\n\n");
}
export const brainHeadHash = (h: St2BrainHead): string => sha12(brainSystemPrompt(h));

// ─── 後ろ（番ごとの RAG） ─────────────────────────────────────────────

/** 竹内さんの近い番（近さの表の1行）。at＝お客様のまとまりの最初の通・knownAt＝竹内さんの送信の時刻（その番より前でないと使わない） */
export type St2LikeTurn = { ref: string; at: string; knownAt: string; scene: string; sim: number; gist: string; did: string; code: string | null; after: string | null };
export type St2NearDecision = { id: string; at: string; sim: number; title: string; insight: string };
export type St2DistRow = { code: string; n: number };
export type St2SceneDist = { exam: { n: number; rows: St2DistRow[] }; turns: { n: number; rows: St2DistRow[] } };
/**
 * 立っている AIX（その番の時刻の AIX要対応の記録 aix_action_items・事実だけ）。promise＝直前のこちらの返信の約束の種類（2段:…・会話の文から読んだ物）。
 *   2027-01-02 W1（統括役 01/02 19時台「材料の1行（立っている AIX の種類と数）→ やってください。v2 だけ・番ごとの後ろ。(a) 事実だけ（決まりは書かない）
 *   (b) その番の時刻で切る（作られたのが番の20秒より前 かつ 閉じたのが番より後か、まだ開いている）(c) 記録が始まる前の番は行そのものを出さない」・竹内さん 01/02 18時台「AIX セットして…」）
 */
export type St2OpenAixItem = { type: string; pattern: string | null; sinceMin: number };
export type St2OpenAix = { items: St2OpenAixItem[]; promise: string[] };
/** joined＝その番と近さの表の行が結べた（結べない番は近い番・近い決めが空）。aix＝立っている AIX（null・無し＝記録が始まる前の番＝行を出さない） */
export type St2BrainTail = { like: St2LikeTurn[]; decisions: St2NearDecision[]; dist: St2SceneDist; joined: boolean; aix?: St2OpenAix | null };
export const emptyDist = (): St2SceneDist => ({ exam: { n: 0, rows: [] }, turns: { n: 0, rows: [] } });

// ─── 立っている AIX（その番の時刻で切る・事実だけ） ─────────────────────────────────
/** 作られたのが、この番のお客様のまとまりの始まりのこの秒数より前の物だけ（この番への仕組みの反応＝本番のブレインの答えを入れない） */
export const ST2_AIX_OPEN_LEAD_S = 20;
/** 記録が始まってからこの時間までの番は行を出さない（始まる前に立った AIX が記録に無い＝「無し」と言い切れない） */
export const ST2_AIX_RECORD_WARMUP_H = 72;
export const ST2_AIX_OPEN_MAX = 4;
export type St2AixItemRow = { action: string | null; check_pattern: string | null; status: string | null; created_at: string; done_at: string | null; updated_at: string | null };
/** 閉じた時刻（done＝done_at・dismissed＝updated_at（閉じた時刻の欄が無いので最後に書いた時刻）・ほか（pending）＝まだ開いている＝null） */
export function aixCloseAtOf(r: St2AixItemRow): string | null {
  const s = String(r.status ?? "").trim();
  if (s === "done") return r.done_at ?? r.updated_at;
  if (s === "dismissed") return r.updated_at;
  return null;
}
/** この番のお客様のまとまりの始まり（会話の後ろに続くお客様の通の ago の一番大きい物・ago は分に丸めてあるので 30秒前に寄せる）。読めなければ番の時刻 */
export function turnStartMsOf(p: Pick<St2Problem, "at" | "context">): number {
  const at = Date.parse(p.at);
  const c = p.context ?? [];
  let maxAgo = 0;
  for (let i = c.length - 1; i >= 0 && c[i].s === "customer"; i--) { const a = c[i].ago; if (typeof a === "number" && Number.isFinite(a)) maxAgo = Math.max(maxAgo, a); }
  return maxAgo > 0 ? at - maxAgo * 60_000 - 30_000 : at;
}
/** その番の時刻で立っている AIX（作られたのがまとまりの始まりの20秒より前 かつ 閉じたのが番より後か、まだ開いている）。記録が始まる前（と始まりの72時間）の番は null */
export function openAixAt(p: Pick<St2Problem, "at" | "context">, rows: ReadonlyArray<St2AixItemRow>, recordStartMs: number | null): St2OpenAixItem[] | null {
  const at = Date.parse(p.at);
  if (!Number.isFinite(at) || recordStartMs == null || !Number.isFinite(recordStartMs) || at < recordStartMs + ST2_AIX_RECORD_WARMUP_H * 3_600_000) return null;
  const lim = turnStartMsOf(p) - ST2_AIX_OPEN_LEAD_S * 1000;
  return rows.flatMap((r) => {
    const c = Date.parse(r.created_at);
    if (!Number.isFinite(c) || c >= lim) return [];
    const z = aixCloseAtOf(r);
    if (z != null && !(Date.parse(z) > at)) return []; // 番より前に閉じた（時刻の読めない閉じは立っていると言わない）
    const type = String(r.action ?? "").trim();
    return type ? [{ type, pattern: String(r.check_pattern ?? "").trim() || null, sinceMin: Math.round((at - c) / 60_000) }] : [];
  }).sort((a, b) => a.sinceMin - b.sinceMin || a.type.localeCompare(b.type));
}
/** AIX の種類の名（画面のボタン名・確認の型があればピッカーの名） */
export function aixLabelOf(type: string, pattern: string | null): string {
  const e = pattern ? AIX_CATALOG.find((x) => x.aixType === type && x.picker?.value === pattern) : undefined;
  if (e) return `${e.button}→${e.picker!.label}`;
  return AIX_CATALOG.find((x) => x.aixType === type)?.button ?? type;
}
const PROMISE_JA: Record<string, string> = { "2段:check": "確認", "2段:estimate": "御見積書", "2段:pickup": "お部屋を探す", "2段:photo": "写真" };
/** 立っている AIX の行（事実だけ・決まりは書かない） */
export function aixOpenLines(a: St2OpenAix): string[] {
  const shown = a.items.slice(0, ST2_AIX_OPEN_MAX).map((x) => `${aixLabelOf(x.type, x.pattern)}（${agoLabel(x.sinceMin)}から）`);
  return [
    "【立っている AIX】（この番の時刻の AIX要対応の記録）",
    `- 立っている AIX: ${a.items.length ? `${shown.join("・")}${a.items.length > shown.length ? `・ほか${a.items.length - shown.length}` : ""}` : "無し"}`,
    ...(a.promise.length ? [`- 直前のこちらの返信に${a.promise.map((c) => PROMISE_JA[c] ?? c).join("・")}の約束あり`] : []),
  ];
}

/** 近さの表の一手 → 試験の符号（AIX は種類・物件確認した は確認の型まで／返信は送った文の約束の種類・replyCodes は送った文から読んだ物）。読めない時は null */
export function codeOfTurn(actual: { route?: string | null; aix?: string | null; picker?: string | null } | null | undefined, replyCodes: ReadonlyArray<string> | null): string | null {
  if (actual?.route === "aix") {
    const a = String(actual.aix ?? "").trim();
    if (!a || a === "aix_unknown") return null;
    if (a === "property_check_result" || a === "acknowledge_check") {
      const pk = String(actual.picker ?? "").trim();
      return pk && checkPatterns().includes(pk) ? `AIX:property_check_result/${pk}` : "AIX:property_check_result";
    }
    return `AIX:${a}`;
  }
  if (actual?.route === "reply") return replyCodes && replyCodes.length ? replyCodes.join("＋") : null;
  return null;
}
/** 数えて多い順（同数は符号の字の順） */
export function distOf(codes: Iterable<string | null | undefined>): { n: number; rows: St2DistRow[] } {
  const m = new Map<string, number>();
  let n = 0;
  for (const c of codes) { if (!c) continue; n++; m.set(c, (m.get(c) ?? 0) + 1); }
  return { n, rows: [...m.entries()].map(([code, k]) => ({ code, n: k })).sort((a, b) => b.n - a.n || a.code.localeCompare(b.code)) };
}

/** 近い番の関所の形（st2Send の手本の枠に入れる・送る文の関所と先を見ない門がこの字と時刻を見る） */
export type St2LikeGate = { id: string; at: string; knownAt: string; customer: string; context: Array<{ s: string; t: string }> };
export const likeGateOf = (t: St2LikeTurn): St2LikeGate => ({ id: t.ref, at: t.at, knownAt: t.knownAt, customer: t.gist, context: [{ s: "staff", t: t.did }] });

function likeBlock(t: St2LikeTurn, i: number, targetAt: string, mask: Mask): string {
  const ago = (Date.parse(targetAt) - Date.parse(t.knownAt)) / 60_000;
  return [
    `#${i + 1} 近さ ${t.sim.toFixed(2)}・${agoLabel(ago)}・場面 ${t.scene || "-"}`,
    `  お客様: ${clip(oneLine(mask(t.gist)), GIST_MAX) || "（無し）"}`,
    `  竹内さんの一手: ${clip(oneLine(mask(t.did)), DID_MAX) || "（無し）"}${t.code ? `（符号 ${t.code}）` : ""}`,
    ...(t.after ? [`  その後: ${clip(oneLine(mask(t.after)), 80)}`] : []),
  ].join("\n");
}
const decisionLine = (d: St2NearDecision, mask: Mask) => `- ${d.id.slice(0, 8)} ${clip(oneLine(mask(d.title)), KB_TITLE_MAX)}：${clip(oneLine(mask(d.insight)), KB_INSIGHT_MAX)}`;
const distText = (d: { n: number; rows: St2DistRow[] }) => (d.n ? `${d.rows.slice(0, ST2_BRAIN_DIST_TOP).map((r) => `${r.code} ${r.n}`).join("・")}${d.rows.length > ST2_BRAIN_DIST_TOP ? "・ほか" : ""}` : "（無し）");

/** user（番ごと）: 近い番 → 近い決め → 場面の割合 → この番（この番の書き方は v1 と同じ）。正解・ブレインの答え・種類と札は入れない */
export function brainUserPrompt(target: St2Problem, tail: St2BrainTail, mask: Mask): string {
  const x = inputOfProblem(target, mask);
  const scene = sceneOfSub(target.sub);
  return dropLoneSurrogates([
    `【竹内さんの近い番】（竹内さん本人・この番より前に送った番・別のお客様・近い順 ${tail.like.length}件）`,
    ...(tail.like.length ? tail.like.map((t, i) => likeBlock(t, i, target.at, mask)) : [tail.joined ? "（近い番が無い）" : "（この番の状況の行が無い＝近い番は引けない）"]),
    `【近い決め】（この番より前に決まった竹内さんの決め・近い順 ${tail.decisions.length}件）`,
    ...(tail.decisions.length ? tail.decisions.map((d) => decisionLine(d, mask)) : ["（無し）"]),
    `【場面の割合】（場面 ${scene}・この番より前の竹内さんの一手）`,
    `- 竹内さんの問題の正解（前の日付 ${tail.dist.exam.n}問）: ${distText(tail.dist.exam)}`,
    `- 竹内さんの番（近さの表 ${tail.dist.turns.n}番）: ${distText(tail.dist.turns)}`,
    ...(tail.aix ? aixOpenLines(tail.aix) : []),
    "【この番】",
    `場面 ${x.sub}${x.hourJst !== null ? `・${x.hourJst}時` : ""}`,
    ...(x.conditions.length ? [`条件: ${x.conditions.join("／")}`] : []),
    ...(x.state.length ? [`記録: ${x.state.join("／")}`] : []),
    `会話（古い順・最後の${x.tail.length}通）:`,
    ...x.tail.map((l) => `  ${l}`),
    `この番のお客様の発言: ${x.customer || "（無し）"}`,
  ].join("\n"));
}

// ─── 答え ───────────────────────────────────────────────────────────

export type St2BrainAnswer = St2Answer & { thoughts: string[] };
/** 答えの JSON を読む（v1 と同じ読み＋使った考え＝頭にある id だけ・3つまで）。読めない時は null */
export function parseBrainAnswer(text: string, thoughtIds: ReadonlySet<string>): St2BrainAnswer | null {
  const base = parseMoveAnswer(text);
  if (!base) return null;
  let thoughts: string[] = [];
  const m = String(text ?? "").match(/\{[\s\S]*\}/);
  if (m) {
    try {
      const j = JSON.parse(m[0]) as Record<string, unknown>;
      if (Array.isArray(j.thoughts)) thoughts = uniq(j.thoughts.map((x) => String(x ?? "").trim()).filter((x) => thoughtIds.has(x))).slice(0, ST2_BRAIN_THOUGHTS_MAX);
    } catch { /* parseMoveAnswer が読めた物は読める */ }
  }
  return { ...base, thoughts };
}

// ─── 考えの元の番（採点を分ける） ──────────────────────────────────────────

/**
 * 考えの元の番: 頭の考えがその番の答えを写し得る番（意見2「考えの evidence_record_ids の元の番が的にあると答えが写る」）。どれか1つで元の番:
 *   (a) 問題集の thoughts 欄（takeuchi_thought_problems の in_exam の結び）に頭の考えがある
 *   (b) 考えの根拠の問い（oq:）か、考えの決め（kb_ids・根拠の kb:）から生まれた問いが、その問題（ref_exam_qid）か、その番（ref_watch_turn_id の会話と時刻）を指す
 *   (c) その番の正解の元の決め（書き手の札の answerKb・問題集の decisions）が考えの決めにある
 */
export type St2OriginIn = {
  thoughtIds: ReadonlySet<string>; thoughtKb8: ReadonlySet<string>; qids: ReadonlySet<string>;
  watchTurns: ReadonlyArray<{ conv: string; at: string }>; answerKb8: ReadonlyMap<string, ReadonlyArray<string>>; maxMin?: number;
};
export type St2OriginProblem = St2Problem & { thoughts?: ReadonlyArray<string> | null; decisions?: ReadonlyArray<{ kb?: string | null } | null> | null };
export function originWhyOf(p: St2OriginProblem, o: St2OriginIn): string | null {
  if ((p.thoughts ?? []).some((t) => o.thoughtIds.has(String(t)))) return "問題に結んだ考え";
  if (o.qids.has(p.id)) return "考えの元の問い";
  const at = Date.parse(p.at), lim = (o.maxMin ?? 15) * 60_000;
  const conv = String(p.conv ?? "").toLowerCase();
  if (Number.isFinite(at) && o.watchTurns.some((w) => String(w.conv).toLowerCase() === conv && Math.abs(Date.parse(w.at) - at) <= lim)) return "考えの元の問いの番";
  const kb = [...(o.answerKb8.get(p.id) ?? []), ...(p.decisions ?? []).map((d) => String(d?.kb ?? ""))].map((x) => x.trim().toLowerCase().slice(0, 8)).filter(Boolean);
  if (kb.some((k) => o.thoughtKb8.has(k))) return "正解の元の決めが考えの決め";
  return null;
}

// ─── 採点と数え ─────────────────────────────────────────────────────

/** aixOpen＝立っている AIX の数（null＝行を出さなかった番＝記録が始まる前） */
export type St2BrainRow = St2EvalRow & { origin: string | null; thoughts: string[]; joined: boolean; likeN: number; kbN: number; aixOpen?: number | null };
/** 考えごと: 使った数・当たり・外れ（元の番とそれ以外に分ける） */
export type St2ThoughtTally = Record<"origin" | "other", Record<string, { used: number; hit: number; miss: number }>>;
export function thoughtTallyOf(rows: ReadonlyArray<St2BrainRow>): St2ThoughtTally {
  const out: St2ThoughtTally = { origin: {}, other: {} };
  for (const r of rows) {
    if (!r.llm) continue;
    const g = r.origin ? out.origin : out.other;
    for (const id of r.thoughts) {
      const t = g[id] ?? { used: 0, hit: 0, miss: 0 };
      t.used++;
      if (r.llm.code) t.hit++; else t.miss++;
      g[id] = t;
    }
  }
  return out;
}
/** 考えの表に足す数（それ以外の番だけ＝元の番の当たりは写しかもしれないので数えない） */
export function brainThoughtAddOf(t: St2ThoughtTally): Record<string, ThoughtAdd> {
  const out: Record<string, ThoughtAdd> = {};
  for (const id of Object.keys(t.other).sort()) out[id] = { hit: t.other[id].hit, miss: t.other[id].miss };
  return out;
}
export function brainSummaryOf(rows: ReadonlyArray<St2BrainRow>): { all: ReturnType<typeof summarizeEval>; origin: ReturnType<typeof summarizeEval>; other: ReturnType<typeof summarizeEval> } {
  return { all: summarizeEval(rows), origin: summarizeEval(rows.filter((r) => r.origin)), other: summarizeEval(rows.filter((r) => !r.origin)) };
}
/** 最後の行（場面ごとの道と符号・0円の物差し2つ・考えの元の番とそれ以外に分ける） */
export function brainSceneLines(s: ReturnType<typeof brainSummaryOf>): string[] {
  const part = (label: string, x: ReturnType<typeof summarizeEval>) => [`【${label}】${x.all.n}問`, ...[...x.perScene, x.all].map((e: St2SceneEval) => st2SceneLine(e))];
  return [...part("それ以外（今夜の線はこちら）", s.other), ...part("考えの元の番", s.origin)];
}
export function thoughtTallyLines(t: St2ThoughtTally): string[] {
  const line = (label: string, g: St2ThoughtTally["origin"]) => {
    const ids = Object.keys(g).sort((a, b) => g[b].used - g[a].used || a.localeCompare(b));
    return `${label}: ${ids.length ? ids.map((id) => `${id} ${g[id].used}回（当たり ${g[id].hit}・外れ ${g[id].miss}）`).join("／") : "使った考え無し"}`;
  };
  return [line("考えごと（それ以外）", t.other), line("考えごと（考えの元の番）", t.origin)];
}
/** 1番の採点（v1 と同じ scoreMove・0円の物差し2つは呼ぶ側が v1 と同じ手本から渡す） */
export function brainRowOf(p: St2Problem, a: St2BrainAnswer | null, base: { majority: string | null; nearest: string | null }, examples: number, o: { origin: string | null; joined: boolean; likeN: number; kbN: number; aixOpen?: number | null }): St2BrainRow {
  const acc = p.accept ?? [], mn = p.mustNot ?? [];
  return {
    id: p.id, scene: sceneOfSub(p.sub), examples, llm: a ? scoreMove(a.code, acc, mn) : null,
    majority: base.majority ? scoreMove(base.majority, acc, mn) : null, nearest: base.nearest ? scoreMove(base.nearest, acc, mn) : null, sure: a?.sure ?? null,
    origin: o.origin, thoughts: a?.thoughts ?? [], joined: o.joined, likeN: o.likeN, kbN: o.kbN, aixOpen: o.aixOpen ?? null,
  };
}
/** 立っている AIX の行で分ける（それ以外の番だけ・統括役「この行が出た番と出ない番を分けて当たりを出す（何番に出たかも）」） */
export const AIX_SPLIT = [
  { key: "open", label: "立っている AIX の行あり（立っている物あり）", has: (r: St2BrainRow) => (r.aixOpen ?? 0) > 0 },
  { key: "none", label: "立っている AIX の行あり（無し）", has: (r: St2BrainRow) => r.aixOpen === 0 },
  { key: "noRecord", label: "立っている AIX の行なし（記録の前）", has: (r: St2BrainRow) => r.aixOpen == null },
] as const;
export function aixSplitLines(rows: ReadonlyArray<St2BrainRow>): string[] {
  const other = rows.filter((r) => !r.origin);
  return AIX_SPLIT.map((g) => { const rs = other.filter(g.has); return `【${g.label}】${rs.length}問 ${st2SceneLine(summarizeEval(rs).all).replace(/^- 全体: /, "")}`; });
}

// ─── v1 と同じ問題で比べる（今夜の線: 符号で v1 より3点以上・悪い場面なし・それ以外の番で見る） ─────────────

export type St2V1Row = { id: string; scene: string; llm: MoveScore | null };
export type St2CompareScene = { scene: string; n: number; v1: { route: number; code: number }; v2: { route: number; code: number }; diff: number; worse: boolean };
const pct = (k: number, n: number) => (n ? Math.round((k / n) * 1000) / 10 : 0);
/** v1 の控えの行（rows）と v2 の行を、同じ問題（それ以外の番・両方にある id）だけで場面ごとに比べる。読めなかった番はどちらも外れに数える */
export function compareWithV1(v1: ReadonlyArray<St2V1Row>, v2: ReadonlyArray<St2BrainRow>, linePts = 3): { common: number; scenes: St2CompareScene[]; pass: boolean; lines: string[] } {
  const a = new Map(v1.map((r) => [r.id, r] as const));
  const rows = v2.filter((r) => !r.origin && a.has(r.id));
  const by = new Map<string, St2BrainRow[]>();
  for (const r of rows) { const g = by.get(r.scene) ?? []; g.push(r); by.set(r.scene, g); }
  const sceneOf = (scene: string, rs: ReadonlyArray<St2BrainRow>): St2CompareScene => {
    const n = rs.length;
    const v1c = rs.filter((r) => a.get(r.id)?.llm?.code).length, v1r = rs.filter((r) => a.get(r.id)?.llm?.route).length;
    const v2c = rs.filter((r) => r.llm?.code).length, v2r = rs.filter((r) => r.llm?.route).length;
    const v1s = { route: pct(v1r, n), code: pct(v1c, n) }, v2s = { route: pct(v2r, n), code: pct(v2c, n) };
    return { scene, n, v1: v1s, v2: v2s, diff: Math.round((v2s.code - v1s.code) * 10) / 10, worse: v2s.code < v1s.code };
  };
  const scenes = [...by.entries()].map(([s, rs]) => sceneOf(s, rs)).sort((x, y) => y.n - x.n || x.scene.localeCompare(y.scene));
  const all = sceneOf("全体", rows);
  const pass = rows.length > 0 && all.diff >= linePts && !scenes.some((x) => x.worse);
  const line = (x: St2CompareScene) => `- ${x.scene}: 同じ問題 ${x.n}｜v1 符号 ${x.v1.code}%（道 ${x.v1.route}%）｜v2 符号 ${x.v2.code}%（道 ${x.v2.route}%）｜差 ${x.diff >= 0 ? "+" : ""}${x.diff}点${x.worse ? "【v2 が悪い】" : ""}`;
  return { common: rows.length, scenes, pass, lines: [...scenes.map(line), line(all), `線（符号で v1 より${linePts}点以上・悪い場面なし）: ${pass ? "超えた" : "超えない"}`] };
}

// ─── 考えの採点の3つ目の控え（<exam-cache>/st2-brain/thought-score.json・回の名で置き換え＝2度数えない・形は pick-thought-score.ts） ─────────────

/** 回の名（既定: 版・モデル・金）。同じ名の回はあとの回で置き換える＝同じ問題を毎晩回しても数が膨らまない */
export const brainRunLabelOf = (model: string, set = "金") => `${ST2_BRAIN_VERSION}:${model}:${set}`;
