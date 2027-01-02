// scripts/lib/pick-st2.ts — 試験のブレインが外れた問題ごとに「竹内さんならどう考えるか」の材料を RAG で引く（第2の竹内の考え・竹内さん本人の近い番）
//
// 2027-01-02 作業員W1（#2235・竹内さん 01/02 17時台の決め KB 56470b45・cb9a0410「試験のブレインは絶対読む物＋RAG・AIX-META と第2の竹内と協力・足りない部分は強化」・統括役の頼み A）
// 理解の書面（CLAUDE.md 8）:
//   ① 形: 順に行う手の1つ（外れた問題の並び → 問題ごとに 考えの近い3つ＋竹内さん本人の近い番3つ を引く → 試験のブレインのメモ〔exam-pick〕の材料）。
//      分かれ道・合流は無い（引けない問題は空の組で返す・止めない）。
//   ② 前提: 入口＝統括役の手が渡す問題の id・埋め込み（exam_problem_index.embedding＝場面・言葉・正解を伏せて埋めた物・新しく埋めない）・場面・その問題の番。
//      出口＝問題の id ごとの PickSt2。LLM 0・埋め込み 0・DB は読むだけ。
//      例外: 埋め込みが無い（形が違う）問題は引かない（空の組）・考えの表が読めない時は考えを空に・近い番の RPC が落ちた問題は近い番を空にして数える。
//   ③ 入れ物: 考え＝takeuchi_thoughts（01/02 の今 46本）。仕事の場面（scenes に work）の16本は頭の固定の部分に全部入る＝ここでは外す。退役した考えも外す。
//      外し方は表の側（.not の work の絞り・scenes は NOT NULL 既定 '{}'＝空の行は落ちない・01/02 の実測 30本）＋手元でもう1度（isWorkThought）。
//      表を読む台本の見張り（scripts/lib/__tests__/second-takeuchi-thoughts.test.ts）が、絞りの無い読み口を止める。
//      場面の限り（scenes）がある考えは、その場面の問題にだけ出す（場面が英字の鍵の時だけ当てる・空なら当てない）。
//      並べ方: 8問以上を渡した呼び出しでは、考えごとの「渡された問題の全部への近さの平均」を引いた値で並べる（ハブの考えを均す・01/02 統括役「アの軽い形」
//      ＝実測で or:promise_then_aix が7問中6問で1番目だった・出す sim は近さのまま・8問より少ない時は近さの順）。
//      近い番＝conductor_turn_vectors（竹内さん本人の番だけ 1,583・AIX 456・返信 1,127）を、本番と同じ RPC match_conductor_focus（embedding_v2）で引く
//      （01/02 の実測: 問題の埋め込みとの距離は v2 が近い＝最も近い番 0.24〜0.33・v1 は 0.30〜0.39。RPC の既定の線 0.25 では殆ど空＝線は 0.45）。
//      takeuchi_compose_examples は返信だけ（AIX の番が無い）＝一手が AIX か返信か言えない。近い番は turn の表から引き、返信の要旨だけ compose の main_line
//      （伏せ済み・160字まで・01/02 の今 755/1,583 に有る）を借りる。無い番は返信の種類（focus）だけ言う。
//      その問題の番（selfTurn）と同じ会話は必ず外す（RPC の p_exclude_conv＋手元でもう1度）。同じ会話の番は1つだけ（一番近い物）＝違う場面を3つ見せる。
//   ④ 言い直し: 外れた問題ごとに、第2の竹内の考えの近い3つと、竹内さん本人が近い場面で実際にした一手（AIX のボタン×ピッカーか返信の要旨）と、
//      その後どうなったか（次のお客様の反応・会話の行き先）を、伏せた短い文（160字まで）で渡す。ref は表の鍵（source_key）＝後で答え合わせに引ける。
//   文は DeepSeek に渡る＝作る時に伏せた文を、渡す前にもう1度伏せる（maskContactBits＋maskForEmbedding）。
// テスト: scripts/lib/__tests__/pick-st2.test.ts（偽の DB・値はすべて作った物）
import type { SupabaseClient } from "@supabase/supabase-js";
import { maskContactBits, stripLoneSurrogates } from "../../app/lib/conductor-turn-vectors";
import { REPLY_KIND_LABEL, situationGist } from "../../app/lib/conductor-near-opinion";
import { maskForEmbedding } from "../../app/lib/pii-mask";
import { AIX_BUTTON_LABELS } from "../../app/lib/aix-taxonomy";
import { AIX_PICKERS } from "../../app/lib/aix-pickers";
import { ST2_NOT_WORK_CS } from "./second-takeuchi-thoughts";

export type PickSt2Thought = { id: string; name: string; statement: string; whenYes: string; whenNo: string; sim: number };
/** move は機械で読む一手の鍵（"AIX:ボタン/ピッカー"・"返信:種類"・"返信"）。did は読む人向けの言葉 */
export type PickSt2Turn = { ref: string; when: string; gist: string; did: string; after: string | null; sim: number; move: string };
export type PickSt2 = { thoughts: PickSt2Thought[]; likeTurns: PickSt2Turn[] };
/** conv は任意（その問題の会話 id が分かる時・spec.conv）。無ければ selfTurn（"msg:<送信の id>"・送信の uuid・見張りの番の数字）から表で引く */
export type PickSt2Item = { id: string; embedding: number[] | string; scene: string; selfTurn?: string | null; conv?: string | null };
export type PickSt2Opts = { thoughts?: number; turns?: number; maxDistance?: number; candidates?: number; concurrency?: number };
export type PickSt2Stat = {
  items: number; noEmbedding: number; thoughtsRead: number; thoughtsUsable: number; thoughtsError: string | null;
  withThoughts: number; withTurns: number; rpcErrors: number; selfConvResolved: number; selfConvUnknown: number; replyWithMainLine: number; replyNoMainLine: number;
  /** ハブの考えを均したか（問題が PICK_ST2_CENTER_MIN 以上の時） */ centered: boolean;
};

export const PICK_ST2_THOUGHTS = 3;
export const PICK_ST2_TURNS = 3;
export const PICK_ST2_TEXT_MAX = 160;
export const PICK_ST2_MAX_DISTANCE = 0.45;
export const PICK_ST2_CANDIDATES = 15;
const FAR_FUTURE = "2999-01-01T00:00:00Z";
const CHUNK = 100;

/** 次のお客様の反応（customer-reaction-predict.REACTION_JA と同じ言葉・重い import を避けて写す）と、会話の行き先（outcome_stage） */
const NEXT_KIND_JA: Record<string, string> = { question: "質問", thanks: "お礼・了承", stall: "止まる・検討", complaint: "不満", proceed: "内覧・申込へ進む", silent: "返事なし", other: "その他" };
const OUTCOME_JA: Record<string, string> = { won: "成約", applied: "申込", viewed: "内覧済み", viewing_set: "内覧の予定", open: "続いている", stalled: "止まった", lost: "失注" };

/** 伏せて短く（改行は空白に・片割れの絵文字を外す・max 字で「…」） */
export function cleanText(s: string | null | undefined, max = PICK_ST2_TEXT_MAX): string {
  const t = stripLoneSurrogates(maskForEmbedding(maskContactBits(String(s ?? ""))).replace(/\s+/g, " ").trim());
  return t.length > max ? stripLoneSurrogates(t.slice(0, max - 1)) + "…" : t;
}

/** 埋め込みの形を揃える（DB の文字列 "[..]" か数の並び）。読めない・空は null */
export function vecOf(e: unknown): number[] | null {
  let v: unknown = e;
  if (typeof e === "string") { try { v = JSON.parse(e); } catch { return null; } }
  if (!Array.isArray(v) || !v.length || !v.every((x) => typeof x === "number" && Number.isFinite(x))) return null;
  return v as number[];
}

export function cosineSim(a: ReadonlyArray<number>, b: ReadonlyArray<number>): number {
  if (a.length !== b.length || !a.length) return 0;
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;

export type ThoughtRowLite = { id: string; name: string | null; statement: string | null; when_yes?: string | null; when_no?: string | null; scenes?: string[] | null; status?: string | null; retired_by?: string | null; embedding?: unknown };

/** 仕事の場面の考え（頭の固定の部分に全部入る物） */
export const isWorkThought = (t: Pick<ThoughtRowLite, "scenes">) => (t.scenes ?? []).includes("work");
/** 問題の場面で使える考えか（退役・仕事の場面・埋め込みの無い物は外す。場面の限りは scene が英字の鍵の時だけ当てる） */
export function thoughtUsableFor(t: ThoughtRowLite, scene: string | null | undefined): boolean {
  if (t.status === "retired" || t.retired_by) return false;
  if (isWorkThought(t)) return false;
  const sc = (t.scenes ?? []).filter(Boolean);
  const s = String(scene ?? "").trim();
  if (sc.length && /^[a-z_]+$/.test(s) && !sc.includes(s)) return false;
  return true;
}

/**
 * ハブの考えを均す（01/02 統括役「アの軽い形」）: どの問題にも近い考え（01/02 の実測 or:promise_then_aix が7問中6問で1番目）が全部の外れに付かないように、
 *   その呼び出しで渡された問題の全部への近さの平均を考えごとに出す（並べる時だけ引く・出す sim はそのまま）。問題が PICK_ST2_CENTER_MIN より少ない時は均さない（null）
 */
export const PICK_ST2_CENTER_MIN = 8;
export function thoughtCenterOf(queries: ReadonlyArray<ReadonlyArray<number>>, rows: ReadonlyArray<{ id: string; vec: number[] | null }>, min = PICK_ST2_CENTER_MIN): Map<string, number> | null {
  if (queries.length < min) return null;
  const out = new Map<string, number>();
  for (const t of rows) {
    if (!t.vec) continue;
    const sims = queries.filter((q) => q.length === t.vec!.length).map((q) => cosineSim(q, t.vec as number[]));
    if (sims.length) out.set(t.id, sims.reduce((a, b) => a + b, 0) / sims.length);
  }
  return out;
}

/** 問題の埋め込みに近い考えを k 個（近い順・center を渡すと「近さ − その考えの平均の近さ」の順・同点は近さ→id の順） */
export function pickThoughts(query: ReadonlyArray<number>, rows: ReadonlyArray<ThoughtRowLite & { vec: number[] | null }>, scene: string | null | undefined, k = PICK_ST2_THOUGHTS, center?: ReadonlyMap<string, number> | null): PickSt2Thought[] {
  const lift = (id: string, sim: number) => sim - (center?.get(id) ?? 0);
  return rows
    .filter((t) => t.vec && t.vec.length === query.length && thoughtUsableFor(t, scene))
    .map((t) => ({ t, sim: cosineSim(query, t.vec as number[]) }))
    .sort((a, b) => lift(b.t.id, b.sim) - lift(a.t.id, a.sim) || b.sim - a.sim || a.t.id.localeCompare(b.t.id))
    .slice(0, Math.max(0, k))
    .map(({ t, sim }) => ({
      id: t.id, name: cleanText(t.name, 60), statement: cleanText(t.statement), whenYes: cleanText(t.when_yes), whenNo: cleanText(t.when_no), sim: r3(sim),
    }));
}

/** その問題の番の読み: "msg:<uuid>"／素の uuid → 表の鍵・"watch:<数>"／素の数 → 見張りの番の id。読めなければ空 */
export function selfRefOf(selfTurn: string | null | undefined): { key: string | null; watchId: number | null } {
  const s = String(selfTurn ?? "").trim();
  const uuid = /^(?:msg:)?([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(s);
  if (uuid) return { key: `msg:${uuid[1].toLowerCase()}`, watchId: null };
  const w = /^(?:watch:)?(\d{1,12})$/.exec(s);
  if (w) return { key: null, watchId: Number(w[1]) };
  return { key: null, watchId: null };
}

/** 日本の時刻で「YYYY-MM-DD H時台」（読めなければ空） */
export function whenOf(at: string | null | undefined): string {
  const ms = Date.parse(String(at ?? ""));
  if (!Number.isFinite(ms)) return "";
  const d = new Date(ms + 9 * 3600_000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${d.getUTCHours()}時台`;
}

export type TurnActualLite = { route?: string | null; aix?: string | null; picker?: string | null } | null | undefined;

/** ピッカーの画面の言葉（無ければ値のまま） */
export function pickerLabelOf(aixType: string, picker: string): string {
  for (const pk of AIX_PICKERS[aixType]?.pickers ?? []) for (const op of pk.options ?? []) if (op.value === picker) return op.label;
  return picker;
}
/** 返信の種類の短い言葉（REPLY_KIND_LABEL の括弧の頭・＝の手前） */
export function replyKindOf(focus: string | null | undefined): string {
  const l = focus ? REPLY_KIND_LABEL[focus] : undefined;
  return l ? (/^返信（([^＝）]+)/.exec(l)?.[1] ?? "").trim() : "";
}
/** 機械で読む一手の鍵 */
export function moveOf(actual: TurnActualLite, focus: string | null | undefined): string {
  if (actual?.route === "aix") return `AIX:${actual.aix || "aix_unknown"}${actual.picker ? `/${actual.picker}` : ""}`;
  return focus ? `返信:${focus}` : "返信";
}
/** 読む人向けの一手: 「AIX 物件確認した（物件あった）」／「返信（約束の文）: 要旨」 */
export function didOf(actual: TurnActualLite, focus: string | null | undefined, mainLine: string | null | undefined): string {
  if (actual?.route === "aix") {
    const t = actual.aix || "aix_unknown";
    const btn = AIX_BUTTON_LABELS[t] ?? t;
    return cleanText(actual.picker ? `AIX ${btn.replace(/（[^（）]*）$/, "")}（${pickerLabelOf(t, actual.picker)}）` : `AIX ${btn}`);
  }
  const kind = replyKindOf(focus);
  const head = kind ? `返信（${kind}）` : "返信";
  const ml = cleanText(mainLine, PICK_ST2_TEXT_MAX);
  return cleanText(ml ? `${head}: ${ml}` : head);
}
/** その後（次のお客様の反応・会話の行き先）。どちらも無ければ null */
export function afterOf(nextKind: string | null | undefined, outcomeStage: string | null | undefined): string | null {
  const a = nextKind ? `次のお客様: ${NEXT_KIND_JA[nextKind] ?? nextKind}` : "";
  const b = outcomeStage ? `会話の行き先: ${OUTCOME_JA[outcomeStage] ?? outcomeStage}` : "";
  const s = [a, b].filter(Boolean).join("・");
  return s ? cleanText(s) : null;
}
/** お客様の言葉の要旨（状況の文の［場面］お客様… を伏せて 160字まで） */
export const gistOf = (situation: string | null | undefined) => cleanText(situationGist(situation, PICK_ST2_TEXT_MAX), PICK_ST2_TEXT_MAX);

export type TurnHit = { source_key: string; distance: number };
export type TurnMeta = { source_key: string; conversation_id: string | null; situation: string | null; turn_at: string | null; next_customer_kind: string | null; outcome_stage: string | null; actual: TurnActualLite; focus: string | null };

/** 近い番の候補から k 個（その問題の番・同じ会話は外す・1会話1つ・近い順） */
export function pickTurns(hits: ReadonlyArray<TurnHit>, meta: ReadonlyMap<string, TurnMeta>, mainLines: ReadonlyMap<string, string>, self: { key: string | null; conv: string | null }, k = PICK_ST2_TURNS): PickSt2Turn[] {
  const seen = new Set<string>();
  const out: PickSt2Turn[] = [];
  for (const h of [...hits].sort((a, b) => a.distance - b.distance)) {
    if (out.length >= k) break;
    if (self.key && h.source_key.toLowerCase() === self.key) continue;
    const m = meta.get(h.source_key);
    if (!m) continue; // 表で引けない番は ref で答え合わせできない＝出さない
    const conv = (m.conversation_id ?? "").toLowerCase();
    if (self.conv && conv && conv === self.conv) continue;
    if (conv && seen.has(conv)) continue;
    if (conv) seen.add(conv);
    const ml = mainLines.get(h.source_key.replace(/^msg:/, "").toLowerCase()) ?? null;
    out.push({
      ref: h.source_key, when: whenOf(m.turn_at), gist: gistOf(m.situation), did: didOf(m.actual, m.focus, ml),
      after: afterOf(m.next_customer_kind, m.outcome_stage), sim: r3(1 - h.distance), move: moveOf(m.actual, m.focus),
    });
  }
  return out;
}

async function inChunks<T>(ids: ReadonlyArray<string | number>, read: (chunk: Array<string | number>) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += CHUNK) {
    const { data, error } = await read(ids.slice(i, i + CHUNK));
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
  }
  return out;
}

/** 数え付き（朝の行・晩の記録に数を出す時） */
export async function loadPickSt2Detailed(sb: SupabaseClient, items: ReadonlyArray<PickSt2Item>, o: PickSt2Opts = {}): Promise<{ picks: Map<string, PickSt2>; stat: PickSt2Stat }> {
  const kT = o.thoughts ?? PICK_ST2_THOUGHTS, kR = o.turns ?? PICK_ST2_TURNS;
  const stat: PickSt2Stat = { items: items.length, noEmbedding: 0, thoughtsRead: 0, thoughtsUsable: 0, thoughtsError: null, withThoughts: 0, withTurns: 0, rpcErrors: 0, selfConvResolved: 0, selfConvUnknown: 0, replyWithMainLine: 0, replyNoMainLine: 0, centered: false };
  const picks = new Map<string, PickSt2>();
  const its = items.map((it) => ({ it, vec: vecOf(it.embedding), self: selfRefOf(it.selfTurn) }));
  stat.noEmbedding = its.filter((x) => !x.vec).length;

  // 考え（46本・軽い）: 全部読んで手元で近さ
  let thoughts: Array<ThoughtRowLite & { vec: number[] | null }> = [];
  if (kT > 0 && its.some((x) => x.vec)) {
    const { data, error } = await sb.from("takeuchi_thoughts").select("id, name, statement, when_yes, when_no, scenes, status, retired_by, embedding").not("scenes", "cs", ST2_NOT_WORK_CS);
    if (error) stat.thoughtsError = error.message;
    else thoughts = ((data ?? []) as ThoughtRowLite[]).map((t) => ({ ...t, vec: vecOf(t.embedding) }));
    stat.thoughtsRead = thoughts.length;
    stat.thoughtsUsable = thoughts.filter((t) => t.vec && !isWorkThought(t) && !(t.status === "retired" || t.retired_by)).length;
  }

  // その問題の会話（conv が無ければ selfTurn から表で引く）
  const selfConv = new Map<string, string>();
  const withVec = its.filter((x) => x.vec);
  for (const x of withVec) if (x.it.conv) selfConv.set(x.it.id, String(x.it.conv).toLowerCase());
  const needKey = [...new Set(withVec.filter((x) => !selfConv.has(x.it.id) && x.self.key).map((x) => x.self.key as string))];
  const needWatch = [...new Set(withVec.filter((x) => !selfConv.has(x.it.id) && x.self.watchId != null).map((x) => x.self.watchId as number))];
  const convOfKey = new Map<string, string>(), convOfWatch = new Map<number, string>();
  if (kR > 0 && withVec.length) {
    try {
      for (const r of await inChunks<{ source_key: string; conversation_id: string | null }>(needKey, (c) => sb.from("conductor_turn_vectors").select("source_key, conversation_id").in("source_key", c as string[])))
        if (r.conversation_id) convOfKey.set(r.source_key.toLowerCase(), String(r.conversation_id).toLowerCase());
      for (const r of await inChunks<{ id: number; conversation_id: string | null }>(needWatch, (c) => sb.from("line_watch_turns").select("id, conversation_id").in("id", c as number[])))
        if (r.conversation_id) convOfWatch.set(Number(r.id), String(r.conversation_id).toLowerCase());
    } catch { /* 引けない時は会話で外せない（番の鍵では外す）＝数に出す */ }
    for (const x of withVec) {
      if (selfConv.has(x.it.id)) { stat.selfConvResolved++; continue; }
      const c = (x.self.key && convOfKey.get(x.self.key)) || (x.self.watchId != null ? convOfWatch.get(x.self.watchId) : undefined);
      if (c) { selfConv.set(x.it.id, c); stat.selfConvResolved++; } else stat.selfConvUnknown++;
    }
  }

  // 近い番: 問題ごとに RPC（本番と同じ match_conductor_focus・竹内さん本人だけ・同じ会話は外す）
  const hitsOf = new Map<string, TurnHit[]>();
  if (kR > 0) {
    const queue = withVec;
    const conc = Math.max(1, Math.min(o.concurrency ?? 3, 6));
    let next = 0;
    const work = async () => {
      while (next < queue.length) {
        const x = queue[next++];
        const { data, error } = await sb.rpc("match_conductor_focus", {
          query_embedding: JSON.stringify(x.vec), p_before: FAR_FUTURE, p_exclude_conv: selfConv.get(x.it.id) ?? "", p_exclude_pc: null,
          match_count: o.candidates ?? PICK_ST2_CANDIDATES, max_distance: o.maxDistance ?? PICK_ST2_MAX_DISTANCE, p_writer: "takeuchi",
        });
        if (error) { stat.rpcErrors++; continue; }
        hitsOf.set(x.it.id, ((data ?? []) as TurnHit[]).filter((h) => h && typeof h.source_key === "string" && Number.isFinite(h.distance)));
      }
    };
    await Promise.all(Array.from({ length: conc }, work));
  }
  const keys = [...new Set([...hitsOf.values()].flat().map((h) => h.source_key))];
  const meta = new Map<string, TurnMeta>();
  const mainLines = new Map<string, string>();
  if (keys.length) {
    try {
      for (const r of await inChunks<TurnMeta>(keys, (c) => sb.from("conductor_turn_vectors").select("source_key, conversation_id, situation, turn_at, next_customer_kind, outcome_stage, actual, focus").in("source_key", c as string[])))
        meta.set(r.source_key, r);
    } catch { stat.rpcErrors++; }
    const uuids = keys.filter((k) => meta.get(k)?.actual?.route !== "aix").map((k) => k.replace(/^msg:/, "")).filter((u) => /^[0-9a-f-]{36}$/i.test(u));
    try {
      for (const r of await inChunks<{ message_id: string; main_line: string | null }>(uuids, (c) => sb.from("takeuchi_compose_examples").select("message_id, main_line").in("message_id", c as string[])))
        if (r.main_line) mainLines.set(String(r.message_id).toLowerCase(), r.main_line);
    } catch { /* 要旨が無くても返信の種類は言える */ }
  }

  const center = kT > 0 && thoughts.length ? thoughtCenterOf(withVec.map((x) => x.vec as number[]), thoughts) : null;
  stat.centered = !!center;
  for (const x of its) {
    const th = x.vec && thoughts.length && kT > 0 ? pickThoughts(x.vec, thoughts, x.it.scene, kT, center) : [];
    const lt = x.vec && kR > 0 ? pickTurns(hitsOf.get(x.it.id) ?? [], meta, mainLines, { key: x.self.key, conv: selfConv.get(x.it.id) ?? null }, kR) : [];
    if (th.length) stat.withThoughts++;
    if (lt.length) stat.withTurns++;
    for (const t of lt) if (t.move.startsWith("返信")) { if (/^返信[^:]*: /.test(t.did)) stat.replyWithMainLine++; else stat.replyNoMainLine++; }
    picks.set(x.it.id, { thoughts: th, likeTurns: lt });
  }
  return { picks, stat };
}

/** 統括役の頼みの形（id → PickSt2）。数えが要る時は loadPickSt2Detailed */
export async function loadPickSt2(sb: SupabaseClient, items: ReadonlyArray<PickSt2Item>, o: PickSt2Opts = {}): Promise<Map<string, PickSt2>> {
  return (await loadPickSt2Detailed(sb, items, o)).picks;
}

/** 朝の行・晩の記録の1行（数だけ・本文は出さない） */
export function pickSt2StatLine(s: PickSt2Stat): string {
  return `竹内さんならの材料（pick-st2・#2235）: 問題 ${s.items}（埋め込み無し ${s.noEmbedding}）・考え ${s.withThoughts}問に（使える考え ${s.thoughtsUsable}/${s.thoughtsRead}${s.centered ? "・ハブの考えを均した" : ""}${s.thoughtsError ? `・読めない: ${s.thoughtsError}` : ""}）・近い竹内さんの番 ${s.withTurns}問に（RPC の落ち ${s.rpcErrors}・その問題の会話が分からず番の鍵だけで外した ${s.selfConvUnknown}）・返信の要旨あり ${s.replyWithMainLine}／種類だけ ${s.replyNoMainLine}`;
}
