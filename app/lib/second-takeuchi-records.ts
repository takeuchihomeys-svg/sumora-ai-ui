// app/lib/second-takeuchi-records.ts — 第2の竹内 ①記録（takeuchi_records）と③予想（takeuchi_predictions）の1行の作り方（純関数・LLM なし・DB なし）
//
// 2026-12-24 作業員W1（竹内さんの決め KB 20a19fea「第2の竹内」・6241d4b1「表は4つ」・台帳 #1613／#1624・統括役の決め 12/24 15:42 と 15:53）:
//   竹内さんの言葉と行動を1か所に持つ。元の表ごとの1行の作り方・伏せ方・二重の外し方はここだけに置く。
//   読む・書くのは app/lib/second-takeuchi-import-server.ts（手元の台本 scripts/second-takeuchi-import.ts と毎日の cron が同じ物を使う）。
//
// ★ 竹内さんの答えの数え方（統括役の決め 12/24・固定）: owner_questions の status='answered' かつ answer が空でない かつ answered_at がある行だけ。
//   obsolete と、答えの無い answered は入れない（12/24 夕方 133行・昼の数えは 131）。正本は isOwnerAnswered。
//
// 元の表 → 記録の種類（origin_ref で二重を防ぐ・同じ物が2つの表にある時は1行にして、もう1つは also_in に書く）:
//   system_design_thinking … 竹内さんの決め（isOwnerDecisionKb・P0/P1）→ decision。題が「竹内さんの指示」→ instruction・「竹内さんの訂正」→ correction。kb:<uuid>
//     言葉は状況の竹内さんの「…」（ownerQuoteOfContext・verbatim=true）、無ければ題（verbatim=false）。元が退役しても消さない（retired_at）
//   owner_pointers … source=kb は同じ決めの写し＝kb:<source_ref> の also_in に op:<id>。meeting → meeting・work_item／chat → instruction。op:<id>
//     帳面の kb_ids は8字＝表の uuid に引き直す（引けない・2つに当たる物は入れない）
//   owner_questions … 竹内さんの答え（isOwnerAnswered）→ answer。言葉は答え・context は問い。oq:<uuid>
//   memory（このPCの feedback_*.md・fact_*.md）→ memory_note。mem:<ファイル名>（cron からは読めない＝手元の台本だけ）
//   messages（staff_writer=takeuchi・sure）… AIX でない送信 → sent_line（msg:<id>）／AIX の送信（aix_usage_logs と line_message_id でつなぐ）→ pressed_aix（aix:<uuid>・also_in に msg:<id>）
//   line_watch_turns（竹内さんの番・下書きがあり、送った文が下書きと違う）→ edited_draft（turn:<id>・言葉は送った文・context は下書き）
//   takeuchi_compose_examples・takeuchi_exemplars … 12/24 で 1,366・181 とも竹内さんの AIX でない送信（messages にある）→ msg:<id> の also_in に tc:<message_id>／tx:<id>
//   second_takeuchi_examples … src は aix_usage_logs の id（12/24 で 412 とも）→ aix:<src> の also_in に st2:<id>
//
// 伏せ方（mask_version）: 文に残さない物＝お客様の名前・連絡先・住所・申込の書類の値。物件名・金額・日付は残す（竹内さんの書き方の材料）。
//   会話の文: 書類・記入済みの申込フォームは塊ごと伏せる（sanitizeExampleText・その送信は入れない）→ その会話のお客様の表示名・呼び名・竹内さんの呼び方を YUMA
//     （maskCustomerNames・staffHeadNames）→ 他のお客様の名前は敬称が続く時だけ「お客様」（maskHonorificNames）→ 氏名の欄・個人の値（maskPersonalValues）・URL・電話・〒（maskContactBits）
//   竹内さんの決め・指摘・答え・記憶の文: 敬称の続く名前（全部の会話の表示名・呼び名）と「#12 名前」の形だけ伏せる。
//     maskPII の敬称の網は使わない（「管理会社様」「ご担当者様」「竹内さん、」までお客様に変わる・日付も月に丸める＝竹内さんの言葉が変わる）
//   申込の書類の番（APPLY_DOCS_RE）は送信もお客様の番も入れない（試験・近い番の表と同じ線＝申込の書類の手前まで）。テストの会話（YUMA 等）は入れない
//
// テスト: npx tsx app/lib/__tests__/second-takeuchi-records.test.ts（合成の値だけ）

import { customerNameTokens, maskCustomerNames, staffHeadNames } from "./compose-name-mask";
import { maskHonorificNames } from "./pii-mask";
import { maskPersonalValues, sanitizeExampleText } from "./example-pii-guard";
import { APPLY_DOCS_RE, maskContactBits, stripLoneSurrogates } from "./conductor-turn-vectors";
import { isOwnerDecisionKb, ownerQuoteOfContext } from "./owner-pointers";
import { KB_SCENES, rowInScene, type KbScene } from "./design-knowledge-rag";
import { resolveReplyScene } from "./reply-scene";
import { isTestConversation } from "./test-conversations";

/** 伏せ方の版（伏せ方を変えたら上げる。表の mask_version に残る） */
export const ST2_MASK_VERSION = "st2m-20261224a";
export const ST2_INGESTED_BY = "second-takeuchi-import";

/** 記録の種類（DDL の CHECK と同じ並び） */
export const ST2_KINDS = ["decision", "instruction", "correction", "answer", "meeting", "pointer", "memory_note", "sent_line", "pressed_aix", "edited_draft", "exemplar"] as const;
// 2027-01-02 作業員W1（台帳 #2252）: sent_line＝第2の竹内の記録（takeuchi_records.kind）の1つ: 竹内さん本人の送信（messages の staff_writer=takeuchi・sure）のうち AIX でない送信（origin_ref は msg:<id>・AIX の送信は pressed_aix）
export type St2Kind = (typeof ST2_KINDS)[number];

/** takeuchi_records の1行（id・ingested_at は表が付ける） */
export type St2Record = {
  origin_ref: string;
  kind: St2Kind;
  said_at: string;
  scene: KbScene | null;
  scene_raw: string | null;
  source_table: string;
  source_id: string;
  also_in: string[];
  quote: string;
  context: string | null;
  verbatim: boolean;
  axis_values: Record<string, unknown>;
  axis_values_by: string | null;
  conversation_id: string | null;
  turn_id: number | null;
  kb_ids: string[];
  mask_version: string;
  retired_at: string | null;
  retired_reason: string | null;
  ingested_by: string;
};
/** 二重の印: into（残す行の origin_ref）の also_in に also を足す。fallback＝合流先が作られない時に代わりに入れる行（帳面の写しだけ・pointerKeepPlan が決める） */
export type St2Merge = { into: string; also: string; fallback?: St2Record };
export type St2Skip =
  | "not_owner" | "not_p01" | "empty" | "apply_docs" | "pii_document" | "test_conversation" | "not_takeuchi"
  | "same_as_draft" | "no_draft" | "not_memory_kind" | "bad_time";
export type St2Built = { record?: St2Record; merge?: St2Merge; skip?: St2Skip };

export const QUOTE_MAX = 3000;
export const CONTEXT_MAX = 800;
/** 書類の番の代わりに context に残す文字列 */
export const DOC_CONTEXT = "〔お客様の書類・記入（個人情報のため伏せ）〕";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (s: string | null | undefined): s is string => !!s && UUID_RE.test(s);
const chars = (s: string) => Array.from(s);
export function cutText(s: string, n: number): string {
  const a = chars(s);
  return a.length <= n ? s : `${a.slice(0, n - 1).join("")}…`;
}
const clean = (s: string | null | undefined): string => stripLoneSurrogates(String(s ?? "").replace(/\r\n?/g, "\n").trim());
const isoOrNull = (s: string | null | undefined): string | null => (s && Number.isFinite(Date.parse(s)) ? new Date(s).toISOString() : null);
const uniq = (xs: ReadonlyArray<string>) => [...new Set(xs.filter(Boolean))];
const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function base(r: Partial<St2Record> & Pick<St2Record, "origin_ref" | "kind" | "said_at" | "source_table" | "source_id" | "quote">): St2Record {
  return {
    scene: null, scene_raw: null, also_in: [], context: null, verbatim: false, axis_values: {}, axis_values_by: null,
    conversation_id: null, turn_id: null, kb_ids: [], mask_version: ST2_MASK_VERSION, retired_at: null, retired_reason: null, ingested_by: ST2_INGESTED_BY,
    ...r,
  };
}

// ─── 伏せ方 ──────────────────────────────────────────────────────────────────────────────────

/** スタッフの名前（伏せない・竹内さんの言葉の主語） */
export const ST2_STAFF_NAMES: readonly string[] = ["竹内", "鈴木", "山之内"];
/** 名前に見えても人でない語（全部の会話の表示名から作る名簿に入れない） */
const NOT_NAME_WORDS = new Set(["お客", "お客様", "皆", "皆様", "管理会社", "大家", "業者", "オーナー", "担当", "担当者", "こちら", "弊社", "スモラ", "YUMA", "スタッフ", "店長", "社長"]);

/** 竹内さんの決め・指摘・答え・記憶の文を伏せる名前の名簿（全部の会話の表示名・呼び名とその姓・名。2字未満・スタッフの名前・人でない語は外す・長い順） */
export function ownerTextNames(people: ReadonlyArray<{ customer_name?: string | null; call_name?: string | null }>): string[] {
  const out = new Set<string>();
  for (const t of customerNameTokens(people.flatMap((p) => [p.customer_name ?? null, p.call_name ?? null]))) {
    const n = t.normalize("NFKC").trim();
    if (chars(n).length < 2) continue;
    if (NOT_NAME_WORDS.has(n)) continue;
    if (ST2_STAFF_NAMES.some((s) => n.includes(s))) continue;
    if (!/[ぁ-んァ-ヶ一-龯々A-Za-z]/.test(n)) continue;
    out.add(t);
  }
  return [...out].sort((a, b) => chars(b).length - chars(a).length);
}

/** その会話の伏せる名前（表示名・呼び名・竹内さんの送った文の頭の呼び方） */
export function convNameTokens(c: { customer_name?: string | null; call_name?: string | null } | null | undefined, staffTexts: ReadonlyArray<string | null | undefined> = []): string[] {
  return customerNameTokens([c?.customer_name ?? null, c?.call_name ?? null, ...staffHeadNames(staffTexts)]);
}

/** 「#12 名前」の形（ターゲットの名簿の写し）の名前を伏せる（名簿にある名前だけ・続く字が名前の字でない時だけ） */
function maskListedNames(text: string, names: ReadonlyArray<string>): string {
  let r = text;
  for (const n of names) r = r.replace(new RegExp(`(#\\d{1,4}[ 　]*)${escRe(n)}(?![ぁ-んァ-ヶ一-龯々A-Za-z])`, "g"), "$1お客様");
  return r;
}
/** 氏名の欄の値（「氏名：〇〇」「お名前: 〇〇」）。空の記入欄（値が無い）は触らない */
const NAME_LABEL_G = /((?:氏名|お名前|フリガナ|ふりがな|契約者名|入居者名)[ 　]*[:：][ 　]*)([^\s、。][^\n、。]{0,29})/g;
function maskNameLabels(t: string): string {
  return t.replace(NAME_LABEL_G, (_m, label: string) => `${label}〇〇`);
}

/** 竹内さんの決め・指摘・答え・記憶の文の伏せ（名簿の名前は敬称が続く時と「#12 名前」の時だけ・個人の値・URL・電話・〒） */
export function maskOwnerText(text: string | null | undefined, names: ReadonlyArray<string>): string {
  let r = clean(text);
  if (!r) return r;
  const present = names.filter((n) => r.includes(n));
  if (present.length) {
    r = maskHonorificNames(r, present);
    r = maskListedNames(r, present);
  }
  r = maskNameLabels(r);
  r = maskPersonalValues(r);
  r = maskContactBits(r);
  return r;
}

/** 会話の文の伏せ。doc＝書類・記入済みの申込フォーム（塊ごと伏せた＝その送信は記録に入れない） */
export function maskConvText(text: string | null | undefined, o: { tokens: ReadonlyArray<string>; names: ReadonlyArray<string>; side: "customer" | "staff" }): { text: string; doc: boolean } {
  const s = sanitizeExampleText(clean(text), o.side);
  const doc = !!s.hit && s.hit.kind !== "personal_value";
  let r = maskCustomerNames(s.text, o.tokens);
  const present = o.names.filter((n) => r.includes(n));
  if (present.length) r = maskHonorificNames(r, present);
  r = maskNameLabels(r);
  r = maskPersonalValues(r);
  r = maskContactBits(r);
  return { text: r, doc };
}

// ─── 場面 ────────────────────────────────────────────────────────────────────────────────────

const SCENE_KEYS = (Object.keys(KB_SCENES) as KbScene[]).filter((k) => k !== "other");
/** 設計知見の行の場面（札「場面:〇〇」か題の型・KB_SCENES の語）と元の札 */
export function kbSceneOf(r: { title: string; tags?: ReadonlyArray<string> | null }): { scene: KbScene | null; raw: string | null } {
  const tags = [...(r.tags ?? [])];
  const raw = tags.filter((t) => t.startsWith("場面:")).join("・") || null;
  for (const k of SCENE_KEYS) if (rowInScene({ title: r.title, tags } as Parameters<typeof rowInScene>[0], k)) return { scene: k, raw };
  return { scene: null, raw };
}
/** AIX の種類 → 場面（物件の確認の結果・電話・全力サポート 等はお客様の番で決める） */
const AIX_SCENE: Readonly<Record<string, KbScene>> = {
  property_recommendation: "property_send", property_send: "property_send",
  estimate_sheet: "cost", cost_explain: "cost", cost_breakdown: "cost",
  viewing_invite: "viewing", meeting_place: "viewing", greeting_viewing: "viewing",
  application_push: "apply", guarantor_info: "apply",
  condition_hearing: "conditions",
};
/** 送信の場面: AIX の種類で決まる物はそれ・ほかはお客様の番を返信の場面で読む（other は null） */
export function sendSceneOf(aixType: string | null | undefined, customerTurn: string | null | undefined): KbScene | null {
  if (aixType && AIX_SCENE[aixType]) return AIX_SCENE[aixType];
  const t = clean(customerTurn);
  if (!t) return null;
  const s = resolveReplyScene({ customerText: t, purpose: "count" }).scene;
  return s === "other" ? null : s;
}

// ─── 言葉の記録 ──────────────────────────────────────────────────────────────────────────────

export type KbRowIn = {
  id: string; title: string; context?: string | null; tags?: string[] | null; priority?: number | null; is_current?: boolean | null;
  created_at: string; updated_at?: string | null; retired_at?: string | null; retired_reason?: string | null;
};
/** 題の頭で種類を分ける（竹内さんの指示・訂正。ほかの決め・承認・答えの題は決め） */
export function kbKindOf(title: string): St2Kind {
  const t = String(title ?? "").trim();
  if (/^竹内さんの指示/.test(t)) return "instruction";
  if (/^竹内さんの訂正/.test(t)) return "correction";
  return "decision";
}
export function kbRecord(r: KbRowIn, names: ReadonlyArray<string>): St2Built {
  if (!isOwnerDecisionKb(r)) return { skip: "not_owner" };
  if ((r.priority ?? 2) > 1) return { skip: "not_p01" };
  const saidAt = isoOrNull(r.created_at);
  if (!saidAt) return { skip: "bad_time" };
  const title = clean(r.title);
  const q = ownerQuoteOfContext(r.context, QUOTE_MAX);
  const quote = cutText(maskOwnerText(q ?? title, names), QUOTE_MAX);
  if (!quote) return { skip: "empty" };
  const sc = kbSceneOf({ title, tags: r.tags });
  const retired = r.is_current === false;
  return {
    record: base({
      origin_ref: `kb:${r.id}`, kind: kbKindOf(title), said_at: saidAt, scene: sc.scene, scene_raw: sc.raw,
      source_table: "system_design_thinking", source_id: r.id, quote,
      context: q ? cutText(maskOwnerText(title, names), CONTEXT_MAX) : null, verbatim: !!q,
      kb_ids: isUuid(r.id) ? [r.id] : [],
      retired_at: retired ? isoOrNull(r.retired_at) ?? isoOrNull(r.updated_at) ?? saidAt : null,
      retired_reason: retired ? clean(r.retired_reason) || "退役（理由の記録なし）" : null,
    }),
  };
}

export type PointerRowIn = {
  id: string | number; said_at?: string | null; quote?: string | null; areas?: string[] | null; kb_ids?: string[] | null;
  source?: string | null; source_ref?: string | null; created_at: string;
};
/** 帳面の8字の kb_ids を表の uuid に（引けない・2つに当たる物は外す）。resolve は8字→uuid か null */
export function resolveKbIds(ids: ReadonlyArray<string> | null | undefined, resolve: (id8: string) => string | null): string[] {
  return uniq((ids ?? []).map((x) => (isUuid(x) ? x : resolve(String(x).trim().toLowerCase().slice(0, 8)))).filter((x): x is string => !!x));
}
/** 帳面の1行を記録の行に（meeting → meeting・ほか → instruction）。時刻が無ければ null */
function pointerOwnRecord(p: PointerRowIn, raw: string, names: ReadonlyArray<string>, resolve: (id8: string) => string | null): St2Record | null {
  const saidAt = isoOrNull(p.said_at) ?? isoOrNull(p.created_at);
  if (!saidAt) return null;
  const q = ownerQuoteOfContext(raw, QUOTE_MAX);
  const kind: St2Kind = p.source === "meeting" ? "meeting" : "instruction";
  // 打ち合わせ・会話の帳面の言葉は竹内さんの言葉そのまま。台帳から入った行の半分（12/24 147行中74行）は台帳の題＝作業員の言葉
  const verbatim = !!q || p.source === "meeting" || p.source === "chat";
  return base({
    origin_ref: `op:${p.id}`, kind, said_at: saidAt, scene: kbSceneOf({ title: raw }).scene, scene_raw: (p.areas ?? []).filter(Boolean).join("・") || null,
    source_table: "owner_pointers", source_id: String(p.id), quote: cutText(maskOwnerText(q ?? raw, names), QUOTE_MAX),
    context: q ? cutText(maskOwnerText(raw, names), CONTEXT_MAX) : null, verbatim, kb_ids: resolveKbIds(p.kb_ids, resolve),
  });
}
/**
 * 帳面の1行。source=kb は同じ決めの写し＝kb:<source_ref> の also_in に op:<id>（合流）。
 *   2026-12-24 夜 W1（#1635 の found_gap・統括役の答え (b)・SECOND_TAKEUCHI_POINTER_KEEP 既定 all）: keep の時は、合流先が作られない時に残す
 *   帳面の行（指示）を fallback に持たせる（使うかは取り込みが表と決めの段を見て決める＝pointerKeepPlan）
 */
export function pointerRecord(p: PointerRowIn, names: ReadonlyArray<string>, resolve: (id8: string) => string | null = () => null, opts: { keep?: boolean } = {}): St2Built {
  const raw = clean(p.quote);
  if (!raw) return { skip: "empty" };
  if (p.source === "kb" && p.source_ref) {
    const fallback = opts.keep ? pointerOwnRecord(p, raw, names, resolve) : null;
    return { merge: { into: `kb:${p.source_ref}`, also: `op:${p.id}`, ...(fallback ? { fallback } : {}) } };
  }
  const rec = pointerOwnRecord(p, raw, names, resolve);
  return rec ? { record: rec } : { skip: "bad_time" };
}

/** 合流先の決めの今（system_design_thinking の1行・無ければ null） */
export type KbStateIn = { id: string; title?: string | null; tags?: string[] | null; priority?: number | null; is_current?: boolean | null };
/**
 * 帳面の写し（fallback 付きの合流）を、帳面の行として残すか（純関数）。
 *   残す: 合流先 kb:<id> が窓の中にも表にも無く、その決めが現行で、取り込みが作らない段（竹内さんの決めの印が無い・P2/P3）か、決めの行が見つからない
 *   残さない: 合流先が表にある（表の行に印を足す）・決めが退役（退役した決めの写しを今の指示にしない）・決めが P0/P1 で作られる（次の取り込みで合流する）
 */
export function pointerKeepPlan(o: { unresolved: ReadonlyArray<St2Merge>; inTable: ReadonlySet<string>; kb: ReadonlyMap<string, KbStateIn | null> }): { keep: St2Merge[]; stay: St2Merge[] } {
  const keep: St2Merge[] = [], stay: St2Merge[] = [];
  for (const m of o.unresolved) {
    if (!m.fallback || !m.into.startsWith("kb:") || o.inTable.has(m.into)) { stay.push(m); continue; }
    const k = o.kb.get(m.into.slice(3));
    if (k === undefined) { stay.push(m); continue; } // 決めの今を読めていない＝今まで通り（行き先なし）
    if (k === null) { keep.push(m); continue; }
    if (k.is_current === false) { stay.push(m); continue; }
    const built = isOwnerDecisionKb(k) && (k.priority ?? 2) <= 1;
    (built ? stay : keep).push(m);
  }
  return { keep, stay };
}

export type QuestionRowIn = {
  id: string; topic?: string | null; question?: string | null; recommended?: string | null; status?: string | null; answer?: string | null;
  answered_at?: string | null; kb_id?: string | null; created_at: string; ai_verdict?: string | null; owner_verdict?: string | null;
};
/** ★ 竹内さんの答え（統括役の決め・固定）: status='answered' かつ answer が空でない かつ answered_at がある */
export function isOwnerAnswered(q: { status?: string | null; answer?: string | null; answered_at?: string | null }): boolean {
  return q.status === "answered" && !!String(q.answer ?? "").trim() && !!q.answered_at && Number.isFinite(Date.parse(q.answered_at));
}
export function answerRecord(q: QuestionRowIn, names: ReadonlyArray<string>): St2Built {
  if (!isOwnerAnswered(q)) return { skip: "not_owner" };
  const saidAt = isoOrNull(q.answered_at) as string;
  const question = clean(q.question);
  const ctx = `${q.topic ? `【${clean(q.topic)}】` : ""}${question}`;
  return {
    record: base({
      origin_ref: `oq:${q.id}`, kind: "answer", said_at: saidAt, scene: kbSceneOf({ title: question }).scene, scene_raw: clean(q.topic) || null,
      source_table: "owner_questions", source_id: q.id, quote: cutText(maskOwnerText(q.answer, names), QUOTE_MAX),
      context: ctx ? cutText(maskOwnerText(ctx, names), CONTEXT_MAX) : null, verbatim: true, kb_ids: isUuid(q.kb_id) ? [q.kb_id] : [],
    }),
  };
}

export type MemoryFileIn = { file: string; text: string; mtimeMs: number };
/** 記憶のファイルの頭（--- で囲んだ name・description・type・modified）と本文 */
export function parseMemoryNote(text: string): { name: string | null; description: string | null; type: string | null; modified: string | null; body: string } {
  const t = String(text ?? "").replace(/\r\n?/g, "\n");
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(t);
  if (!m) return { name: null, description: null, type: null, modified: null, body: t };
  const get = (k: string) => {
    const r = new RegExp(`^\\s*${k}:\\s*(.*)$`, "m").exec(m[1]);
    return r ? r[1].trim().replace(/^["']|["']$/g, "").trim() || null : null;
  };
  return { name: get("name"), description: get("description"), type: get("type"), modified: get("modified"), body: m[2] };
}
/** 説明の頭の「12/21」を日に（年は modified から・modified より先の月なら前の年）。無ければ null。JST の昼に置く */
export function memoryDateOf(description: string | null | undefined, modifiedIso: string): string | null {
  const head = chars(String(description ?? "")).slice(0, 40).join("");
  const m = /(?<!\d)(\d{1,2})\/(\d{1,2})(?!\d)/.exec(head);
  if (!m || !Number.isFinite(Date.parse(modifiedIso))) return null;
  const mo = Number(m[1]), d = Number(m[2]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const mod = new Date(Date.parse(modifiedIso) + 9 * 3_600_000);
  const y = mo > mod.getUTCMonth() + 1 ? mod.getUTCFullYear() - 1 : mod.getUTCFullYear();
  const iso = `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}T12:00:00+09:00`;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) && new Date(ms + 9 * 3_600_000).getUTCDate() === d ? new Date(ms).toISOString() : null;
}
export function memoryRecord(f: MemoryFileIn, names: ReadonlyArray<string>): St2Built {
  const file = String(f.file ?? "").split(/[\\/]/).pop() ?? "";
  if (!/^(?:feedback|fact)_[^\\/]+\.md$/.test(file)) return { skip: "not_memory_kind" };
  const n = parseMemoryNote(f.text);
  const desc = clean(n.description), body = clean(n.body);
  if (!desc && !body) return { skip: "empty" };
  const modifiedIso = isoOrNull(n.modified) ?? (Number.isFinite(f.mtimeMs) ? new Date(f.mtimeMs).toISOString() : null);
  if (!modifiedIso) return { skip: "bad_time" };
  const saidAt = memoryDateOf(desc, modifiedIso) ?? modifiedIso;
  const q = ownerQuoteOfContext(`${desc}\n${body}`, QUOTE_MAX);
  return {
    record: base({
      origin_ref: `mem:${file}`, kind: "memory_note", said_at: saidAt, scene: kbSceneOf({ title: desc || file }).scene, scene_raw: n.type,
      source_table: "memory_file", source_id: file, quote: cutText(maskOwnerText(q ?? (desc || body), names), QUOTE_MAX),
      context: q && desc ? cutText(maskOwnerText(desc, names), CONTEXT_MAX) : null, verbatim: !!q,
    }),
  };
}

// ─── 行動の記録 ──────────────────────────────────────────────────────────────────────────────

export type MsgIn = {
  id: string; conversation_id: string; sender: string; text: string | null; created_at: string;
  is_aix_generated?: boolean | null; line_message_id?: string | null; staff_writer?: string | null; staff_writer_confidence?: string | null;
};
export type AixUseIn = { id: string; aix_type: string | null; check_pattern?: string | null; line_message_id?: string | null };
/** 竹内さん本人の送信か（見分けが sure の物だけ） */
export function isTakeuchiSend(m: Pick<MsgIn, "sender" | "staff_writer" | "staff_writer_confidence">): boolean {
  return m.sender !== "customer" && m.staff_writer === "takeuchi" && m.staff_writer_confidence === "sure";
}
/** 送信の前のお客様の番（間のこちらの送信は飛ばし、続けて並んだお客様の発言を古い順に・6通まで）。all は会話の通（古い順）。無ければ null */
export function customerTurnBefore(all: ReadonlyArray<Pick<MsgIn, "id" | "sender" | "text">>, sendId: string, maxMsgs = 6): string | null {
  const i = all.findIndex((m) => m.id === sendId);
  if (i < 0) return null;
  let j = i - 1;
  while (j >= 0 && all[j].sender !== "customer") j--;
  const out: string[] = [];
  for (; j >= 0 && all[j].sender === "customer" && out.length < maxMsgs; j--) {
    const t = clean(all[j].text);
    if (t) out.push(t);
  }
  return out.length ? out.reverse().join("\n") : null;
}
export function sendRecord(o: {
  m: MsgIn; aix?: AixUseIn | null; customerTurn: string | null; tokens: ReadonlyArray<string>; names: ReadonlyArray<string>; also?: ReadonlyArray<string>;
}): St2Built {
  const { m } = o;
  if (!isTakeuchiSend(m)) return { skip: "not_takeuchi" };
  if (isTestConversation(m.conversation_id)) return { skip: "test_conversation" };
  const raw = clean(m.text);
  if (!raw) return { skip: "empty" };
  const turn = clean(o.customerTurn);
  if (APPLY_DOCS_RE.test(raw) || (turn && APPLY_DOCS_RE.test(turn))) return { skip: "apply_docs" };
  const sent = maskConvText(raw, { tokens: o.tokens, names: o.names, side: "staff" });
  if (sent.doc) return { skip: "pii_document" };
  const saidAt = isoOrNull(m.created_at);
  if (!saidAt) return { skip: "bad_time" };
  const ctx = turn ? maskConvText(turn, { tokens: o.tokens, names: o.names, side: "customer" }) : null;
  const aix = o.aix ?? null;
  const isAix = !!aix || !!m.is_aix_generated;
  return {
    record: base({
      origin_ref: aix ? `aix:${aix.id}` : `msg:${m.id}`, kind: isAix ? "pressed_aix" : "sent_line", said_at: saidAt,
      scene: sendSceneOf(aix?.aix_type ?? null, turn || null),
      scene_raw: isAix ? [aix?.aix_type ?? "aix_unknown", aix?.check_pattern ?? null].filter(Boolean).join("/") : null,
      source_table: aix ? "aix_usage_logs" : "messages", source_id: aix ? aix.id : m.id,
      also_in: uniq([...(aix ? [`msg:${m.id}`] : []), ...(o.also ?? [])]),
      quote: cutText(sent.text, QUOTE_MAX), context: ctx ? cutText(ctx.doc ? DOC_CONTEXT : ctx.text, CONTEXT_MAX) : null, verbatim: true,
      conversation_id: m.conversation_id,
    }),
  };
}

export type WatchTurnIn = {
  id: number; conversation_id: string; customer_turn_at: string; draft_first: string | null; staff_texts: unknown;
  staff_first_at?: string | null; scene_key?: string | null; verdict_detail?: { staff_writer?: string | null } | null;
};
/** 見張りの番のスタッフの文（最初のまとまり burst=true の通・無ければ全部）を改行でつなぐ */
export function watchSentText(staffTexts: unknown): string {
  const xs = Array.isArray(staffTexts) ? (staffTexts as Array<{ text?: unknown; burst?: unknown }>) : [];
  const texts = (pick: (x: { burst?: unknown }) => boolean) => xs.filter((x) => x && typeof x === "object" && pick(x)).map((x) => clean(typeof x.text === "string" ? x.text : "")).filter(Boolean);
  const first = texts((x) => x.burst === true);
  return (first.length ? first : texts(() => true)).join("\n");
}
/** 見張りの番のスタッフの文の時刻（at）。also_in の msg:<id> を時刻で引くのに使う */
export function watchSentTimes(staffTexts: unknown): string[] {
  const xs = Array.isArray(staffTexts) ? (staffTexts as Array<{ at?: unknown }>) : [];
  return xs.map((x) => (x && typeof x.at === "string" ? isoOrNull(x.at) : null)).filter((x): x is string => !!x);
}
const squashWs = (s: string) => s.replace(/\s+/g, "");
export function editedDraftRecord(t: WatchTurnIn, o: { tokens: ReadonlyArray<string>; names: ReadonlyArray<string>; also?: ReadonlyArray<string> }): St2Built {
  if (t.verdict_detail?.staff_writer !== "takeuchi") return { skip: "not_takeuchi" };
  if (isTestConversation(t.conversation_id)) return { skip: "test_conversation" };
  const draft = clean(t.draft_first);
  const sent = clean(watchSentText(t.staff_texts));
  if (!draft) return { skip: "no_draft" };
  if (!sent) return { skip: "empty" };
  if (squashWs(draft) === squashWs(sent)) return { skip: "same_as_draft" };
  if (APPLY_DOCS_RE.test(draft) || APPLY_DOCS_RE.test(sent)) return { skip: "apply_docs" };
  const s = maskConvText(sent, { tokens: o.tokens, names: o.names, side: "staff" });
  if (s.doc) return { skip: "pii_document" };
  const d = maskConvText(draft, { tokens: o.tokens, names: o.names, side: "staff" });
  const saidAt = isoOrNull(t.staff_first_at) ?? isoOrNull(t.customer_turn_at);
  if (!saidAt) return { skip: "bad_time" };
  const sk = t.scene_key && (SCENE_KEYS as string[]).includes(t.scene_key) ? (t.scene_key as KbScene) : null;
  return {
    record: base({
      origin_ref: `turn:${t.id}`, kind: "edited_draft", said_at: saidAt, scene: sk, scene_raw: clean(t.scene_key) || null,
      source_table: "line_watch_turns", source_id: String(t.id), also_in: uniq(o.also ?? []),
      quote: cutText(s.text, QUOTE_MAX), context: cutText(`下書き: ${d.doc ? DOC_CONTEXT : d.text}`, CONTEXT_MAX), verbatim: true,
      conversation_id: t.conversation_id, turn_id: Number.isSafeInteger(t.id) ? t.id : null,
    }),
  };
}

/** 手本の表の行 → 残す行への二重の印（手本の表は全部 messages／aix_usage_logs の写し） */
export function exemplarMerge(table: "takeuchi_compose_examples" | "takeuchi_exemplars" | "second_takeuchi_examples", id: string | number, ref: string | null | undefined): St2Merge | null {
  const r = String(ref ?? "").trim();
  if (!r) return null;
  if (table === "takeuchi_compose_examples") return { into: `msg:${r}`, also: `tc:${id}` };
  if (table === "takeuchi_exemplars") return { into: `msg:${r}`, also: `tx:${id}` };
  return { into: `aix:${r}`, also: `st2:${id}` };
}

/**
 * 二重を外す: 同じ origin_ref は最初の1行・印は into（無ければ also_in に into を持つ AIX の行＝AIX の送信の msg:<id>）に足す。行の無い印は unresolved（表にある行に足す）
 *   also_in で引くのは pressed_aix の msg: だけ（直した下書き edited_draft も also_in に送信の msg: を持つが、別の行＝手本の印をそちらへ付けない）
 */
export function applyMerges(records: ReadonlyArray<St2Record>, merges: ReadonlyArray<St2Merge>): { records: St2Record[]; applied: number; unresolved: St2Merge[] } {
  const byRef = new Map<string, St2Record>();
  for (const r of records) if (!byRef.has(r.origin_ref)) byRef.set(r.origin_ref, { ...r, also_in: [...r.also_in] });
  const byAlso = new Map<string, St2Record>();
  for (const r of byRef.values()) if (r.kind === "pressed_aix") for (const a of r.also_in) if (a.startsWith("msg:") && !byAlso.has(a)) byAlso.set(a, r);
  const unresolved: St2Merge[] = [];
  let applied = 0;
  for (const m of merges) {
    const t = byRef.get(m.into) ?? byAlso.get(m.into);
    if (!t) { unresolved.push(m); continue; }
    if (t.origin_ref !== m.also && !t.also_in.includes(m.also)) { t.also_in.push(m.also); applied++; }
  }
  return { records: [...byRef.values()], applied, unresolved };
}

// ─── ③予想（問いの予想の埋め・毎日の採点） ────────────────────────────────────────────────

export type St2Verdict = "当たり" | "外れ" | "はみ出し";
export type St2MissLayer = "axis" | "principle" | "order" | "emphasis" | "style" | "material";
export type St2Prediction = {
  /** 2026-12-27 W2（#1624 ④）: send＝試験の回×問の一手（scripts/lib/thought-exam.ts examPredictionRows）。DB の CHECK は owner_question・send・decision を既に持つ */
  target_kind: "owner_question" | "send"; target_ref: string; basis_at: string; predicted_at: string; made_before: boolean;
  predicted: string; predicted_option: string | null; confidence: "高" | "中" | "低" | null; elements: Record<string, unknown> | null;
  thought_ids: string[]; predicted_by: string; model: string | null; cost_usd: number;
  actual: string | null; resolved_at: string | null; verdict: St2Verdict | null; miss_layer: St2MissLayer | null; miss_thought_id: string | null;
  verdict_by: string | null; verdict_at: string | null; new_axis: string | null; note: string | null;
};
/** ai_verdict の形「予想: …｜軸: …｜原則: …｜自信: 高/中/低（後ろに注があってもよい）」（scripts/lib/takeuchi-model.ts parseAiVerdict と同じ形・注付きも読む） */
export function parseVerdictText(s: string | null | undefined): { predicted: string; axis: string; principle: string; confidence: "高" | "中" | "低" } | null {
  const m = /^予想:\s*(.+?)｜軸:\s*(.+?)｜原則:\s*(.+?)｜自信:\s*(高|中|低)[^｜]*$/.exec(String(s ?? "").trim());
  return m ? { predicted: m[1].trim(), axis: m[2].trim(), principle: m[3].trim(), confidence: m[4] as "高" | "中" | "低" } : null;
}
/** 軸・原則の欄の（id）を考えの id に（知っている id だけ・現れた順） */
export function thoughtIdsIn(part: string, known: ReadonlySet<string>, prefix: "ax" | "pr"): string[] {
  const out: string[] = [];
  for (const m of String(part ?? "").matchAll(/[（(]([a-z][a-z0-9_]{1,39})[）)]/g)) if (known.has(m[1]) && !out.includes(`${prefix}:${m[1]}`)) out.push(`${prefix}:${m[1]}`);
  return out;
}
const optionNorm = (s: string | null | undefined) => clean(s).replace(/[（(]おすすめ[）)]/g, "").replace(/\s+/g, "");
/** 答えがおすすめ（予想）で始まるか（答えは選んだ選択肢＋竹内さんの一言の形が多い） */
export function answerStartsWithOption(answer: string | null | undefined, option: string | null | undefined): boolean {
  const a = optionNorm(answer), o = optionNorm(option);
  return !!a && !!o && a.startsWith(o);
}
/**
 * 2027-01-02 作業員W1（台帳 #1667 ①・#1882 ④・統括役 01/02 14時台「竹内さんの答え → 採点（自動）」「答えが自由文の物は規則で当てようとせず夜の DeepSeek で選択肢に当てる一覧へ」）:
 *   選択肢の印（ア〜カ・①〜⑨）。予想と答えの両方が印で始まる時だけ、同じ印なら当たり・違えば外れ（ST2_OPTION_MARK_RULE）。
 *   カタカナの印は後ろに区切り（空白・括弧・句読点・記号・終わり）がある時だけ印にする（「アリバイ」「イベント」の頭を印にしない・「イ。」の句点は区切り）。頭の括弧（「（ 等）は読み飛ばす。
 *   印の無い答え（自由文）はここでは当てない＝scripts/lib/st2-loop の「自由文」の一覧（夜の DeepSeek）
 */
export const ST2_OPTION_MARK_RULE = "rule:option_mark";
export function optionMarkOf(s: string | null | undefined): string | null {
  const t = String(s ?? "").replace(/^[\s\u3000]*[「『【（(]?[\s\u3000]*/, "");
  const c = /^[①②③④⑤⑥⑦⑧⑨]/.exec(t);
  if (c) return c[0];
  const k = /^([アイウエオカ])(?=$|[\s\u3000)）:：.．。、,，｜|」』】（(・])/.exec(t);
  return k ? k[1] : null;
}
/** 考えを外れに結ぶ時に読む列（takeuchi_thoughts の id・種類・名前・根拠の決めの uuid・状態） */
export type ThoughtLinkLite = { id: string; kind?: string | null; name?: string | null; kb_ids?: ReadonlyArray<string> | null; status?: string | null };
/** 結び方: id＝欄に（考えの id）の字 ／ kb＝欄の決めの id8 を根拠に持つ考え ／ name＝考えの名前がそのまま欄にある */
export type MissThoughtHow = "id" | "kb" | "name";
export type MissThoughtLink = { id: string | null; how: MissThoughtHow | null; kb8: string[]; candidates: string[] };
/** 欄の字の決めの id（8字の16進・前後が16進でない・数字だけの8字＝日付は外す） */
export function kb8sIn(text: string | null | undefined): string[] {
  return [...new Set([...String(text ?? "").toLowerCase().matchAll(/(?<![0-9a-f])([0-9a-f]{8})(?![0-9a-f])/g)].map((m) => m[1]).filter((x) => /[a-f]/.test(x)))];
}
/**
 * 外れた予想の欄（軸か原則の字）から、どの考えが違ったかを決める（純関数・表にある考えだけ・退いた考えは使わない）。
 *   2027-01-02 作業員W1（#1667 ②）: 本番の 21本の外れのうち考えに結べたのは 1本だけ。訳＝統括役の予想の欄は考えの id（（certainty）の形）でなく
 *   決めの id8（ca55d42b 等）や自由な言葉で書かれていて、今の読み（thoughtIdsIn）は（id）の字しか見なかった。考えは根拠の決め（kb_ids）を持つので、決めの id から考えへ渡れる。
 *   順: ①（id）の字 ②決めの id8 → その決めを根拠に持つ考え ③考えの名前（4字以上）がそのまま欄にある。同じ段に候補が2つ以上ある時は
 *   欄の種類（軸＝ax・原則＝pr）と同じ種類の考え → 先に出た物（候補は全部 candidates に残す）。どれも無い時は id null＝「考えが無い」（決めの id は kb8 に残す＝足す案の出所）
 */
export function missThoughtLinkOf(part: string | null | undefined, prefer: "ax" | "pr" | null, thoughts: ReadonlyArray<ThoughtLinkLite>): MissThoughtLink {
  const text = String(part ?? "");
  const live = thoughts.filter((t) => !!t && ST2_THOUGHT_ID_RE.test(String(t.id ?? "")) && t.status !== "retired");
  const kb8 = kb8sIn(text);
  const pick = (ids: string[], how: MissThoughtHow): MissThoughtLink | null => {
    const c = [...new Set(ids)];
    if (!c.length) return null;
    return { id: (prefer ? c.find((x) => x.startsWith(`${prefer}:`)) : undefined) ?? c[0], how, kb8, candidates: c };
  };
  const paren = [...text.matchAll(/[（(]([a-z][a-z0-9_]{1,39})[）)]/g)].map((m) => m[1]);
  const byId = pick(paren.flatMap((x) => live.filter((t) => t.id.slice(t.id.indexOf(":") + 1) === x).map((t) => t.id)), "id");
  if (byId) return byId;
  const byKb = pick(kb8.flatMap((k) => live.filter((t) => (t.kb_ids ?? []).some((u) => String(u ?? "").toLowerCase().startsWith(k))).map((t) => t.id)), "kb");
  if (byKb) return byKb;
  const byName = pick(live.filter((t) => String(t.name ?? "").trim().length >= 4 && text.includes(String(t.name).trim())).map((t) => t.id), "name");
  if (byName) return byName;
  return { id: null, how: null, kb8, candidates: [] };
}
const MISS_LAYER_OF_THOUGHT_KIND: Readonly<Record<string, St2MissLayer>> = { axis: "axis", principle: "principle", order: "order", emphasis: "emphasis", style: "style" };
/** 竹内さんが「推奨で」と任せた問いの印（owner_verdict・KB 7349b51e・scripts/lib/owner-model-metrics.ts の OWNER_VERDICT_DELEGATED と同じ字） */
export const OWNER_DELEGATED = "任せた";
/** 任せた問いの予想の行の注（verdict は null のまま＝当たりの数にも分母にも入れない） */
export const DELEGATED_NOTE = "任せた（竹内さんが推奨で任せた問い・当たりの数にも分母にも入れない・KB 7349b51e）";
/**
 * 問いの予想の1行。予想＝ai_verdict の予想（無ければ recommended）・作った時刻＝問いを作った時刻（おすすめは問いと一緒に書く）。
 *   当たり外れ: 統括役の owner_verdict（当たり／外れ:軸／外れ:原則／はみ出し）が正。任せた（OWNER_DELEGATED）は verdict null・verdict_by owner_verdict・注 DELEGATED_NOTE
 *   （採点済みで当たりの数に入れない）。owner_verdict が無い時は答えがおすすめで始まれば当たり（rule）・ほかは採点待ち（null）
 */
export function questionPrediction(q: QuestionRowIn, o: { axes: ReadonlySet<string>; principles: ReadonlySet<string>; names: ReadonlyArray<string>; thoughts?: ReadonlyArray<ThoughtLinkLite> }): St2Prediction | null {
  const rec = clean(q.recommended);
  const v = parseVerdictText(q.ai_verdict);
  if (!v && !rec) return null;
  const created = isoOrNull(q.created_at);
  if (!created) return null;
  const answered = isOwnerAnswered(q);
  const ansAt = answered ? isoOrNull(q.answered_at) : null;
  const madeBefore = !ansAt || Date.parse(created) < Date.parse(ansAt);
  const axisIds = v ? thoughtIdsIn(v.axis, o.axes, "ax") : [];
  const prIds = v ? thoughtIdsIn(v.principle, o.principles, "pr") : [];
  let verdict: St2Verdict | null = null, miss: St2MissLayer | null = null, missThought: string | null = null, by: string | null = null;
  let delegated = false;
  if (answered) {
    const ov = clean(q.owner_verdict);
    if (ov === "当たり") verdict = "当たり";
    else if (ov === "外れ:軸") { verdict = "外れ"; miss = "axis"; missThought = axisIds[0] ?? null; }
    else if (ov === "外れ:原則") { verdict = "外れ"; miss = "principle"; missThought = prIds[0] ?? null; }
    else if (ov === "はみ出し") verdict = "はみ出し";
    // 2026-12-31 統括役（流れの詰まり second_takeuchi_import・台帳 #2177・KB 7349b51e）: 竹内さんが「推奨で」と任せた問い（owner_verdict「任せた」）は
    //   当たりの数にも分母にも入れない（scripts/lib/owner-model-metrics.ts の OWNER_VERDICT_DELEGATED と同じ字）。今までは どの印にも写らず、
    //   ①オススメの無い問いは採点待ちのまま（点検が3日で赤・12/28 の2件）②オススメのある問いは下の規則で当たりにされた（当たりの率が上がって見える）。
    //   verdict は null のまま（表の CHECK は 当たり・外れ・はみ出し の3つ）・verdict_by に owner_verdict を書いて採点済み（任せた）と分ける
    //   （流れの点検は verdict_by の無い行だけを採点待ちに数える）
    else if (ov === OWNER_DELEGATED) delegated = true;
    if (verdict || delegated) by = "owner_verdict";
    else if (rec && answerStartsWithOption(q.answer, rec)) { verdict = "当たり"; by = "rule:answer_starts_with_recommended"; }
    else {
      // 2027-01-02 作業員W1（#1667 ①）: 予想と答えの両方が選択肢の印で始まる時だけ印で採点（自由文は当てない＝夜の DeepSeek の一覧）
      const pm = optionMarkOf(v?.predicted ?? rec), am = optionMarkOf(q.answer);
      if (pm && am) { verdict = pm === am ? "当たり" : "外れ"; by = ST2_OPTION_MARK_RULE; }
    }
  }
  // 2027-01-02 作業員W1（#1667 ②）: （id）で決まらなかった外れは、欄の決めの id8 と考えの名前からも結ぶ（統括役の層があればその欄・無ければ原則→軸の順）。
  //   結べない外れは elements.miss_link に「考えが無い」の種（決めの id8）を残す。使った考え（当たりにも）は elements.used に（thought_ids は（id）の字だけのまま）
  let link: MissThoughtLink | null = null;
  const used: string[] = [];
  if (v && o.thoughts?.length) {
    for (const [part, pre] of [[v.axis, "ax"], [v.principle, "pr"]] as const) { const l = missThoughtLinkOf(part, pre, o.thoughts); if (l.id) used.push(...l.candidates); }
    if (verdict === "外れ" && !missThought) {
      const parts = miss === "axis" ? ([[v.axis, "ax"]] as const) : miss === "principle" ? ([[v.principle, "pr"]] as const) : ([[v.principle, "pr"], [v.axis, "ax"]] as const);
      for (const [part, pre] of parts) { const l = missThoughtLinkOf(part, pre, o.thoughts); if (!link || (l.id && !link.id) || (!link.id && l.kb8.length > link.kb8.length)) link = l; if (l.id) break; }
      if (link?.id) {
        missThought = link.id;
        if (!miss) miss = MISS_LAYER_OF_THOUGHT_KIND[o.thoughts.find((t) => t.id === link!.id)?.kind ?? ""] ?? null;
      }
    }
  }
  const usedIds = [...new Set(used)];
  const elements = link || usedIds.length
    ? { ...(link ? { miss_link: { how: link.how, kb8: link.kb8, candidates: link.candidates } } : {}), ...(usedIds.length ? { used: usedIds } : {}) }
    : null;
  return {
    target_kind: "owner_question", target_ref: `oq:${q.id}`, basis_at: created, predicted_at: created, made_before: madeBefore,
    predicted: cutText(maskOwnerText(v?.predicted ?? rec, o.names), CONTEXT_MAX), predicted_option: rec ? cutText(maskOwnerText(rec, o.names), CONTEXT_MAX) : null,
    confidence: v?.confidence ?? null, elements, thought_ids: [...axisIds, ...prIds], predicted_by: v ? "oq.ai_verdict" : "oq.recommended", model: null, cost_usd: 0,
    actual: answered ? cutText(maskOwnerText(q.answer, o.names), QUOTE_MAX) : null, resolved_at: ansAt, verdict, miss_layer: miss, miss_thought_id: missThought,
    verdict_by: by, verdict_at: verdict ? ansAt : null, new_axis: null, note: delegated ? DELEGATED_NOTE : null,
  };
}

/** ②考えの id の形（DDL の CHECK と同じ） */
export const ST2_THOUGHT_ID_RE = /^(ax|pr|or|em|st):[a-z][a-z0-9_]{1,39}$/;
