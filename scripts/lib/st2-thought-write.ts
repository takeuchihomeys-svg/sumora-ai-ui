// scripts/lib/st2-thought-write.ts — 第2の竹内の考えの表へ書く道（外れ → 直す・足す → 毎日の問いで確かめる → 確か／退く）（純関数・DB/LLM なし）
//
// 2027-01-02 作業員W1（台帳 #1667 ①・#1882 ④・統括役 01/02 15時台「① 考えの表へ書く道: 直す案・足す案を今ある状態の値で書く／種は上書きしない・
//   直す時は新しい行を足して古い行に結ぶ／1晩に書く上限 5本・効く外れの多い型から／使われて2回続けて外れた仮は退ける／書いた物は毎日の4問のうち1問で
//   「この考えで合っていますか」と聞ける形に／1件だけの外れで広い考えを足さない・前半の答えで直して後半の当たりが下がったら書かない」・
//   竹内さん 01/02 14時台「第2の竹内も強化されるようになっとんか…外れてる部分をちゃんと原因見つけて強化する」）。台本は scripts/st2-loop.ts（晩の鎖）。
//   理解の書面（CLAUDE.md 8）:
//   ① 形: 晩ごとに順に行う手。1 前に書いた考えの行き先（使われて当たった → 確か／使われて2回続けて外れた・確かめの問いで「違う」→ 退く／
//      直した版が確かになった → 元の版を退く）→ 2 今晩の案を候補に（分かれ道: 問いの外れで考えに結べた＝直す（新しい版）／結べない＝足す／
//      本番の番の同じ型が2番以上＝足す（一手の決まり））→ 3 自己点検の門 → 4 上限（効く外れの多い型から5本）→ 5 書いた仮は毎日の4問の1問で確かめる。
//      5 の答えは次の晩の 1 に戻る（問いの予想の（id）の字が thought_ids になり、当たり外れが付く）。
//   ② 前提: 入口は st2-loop の直す・足す案（draftsOf）と、その元の問い（owner_questions の題・答え）・①記録（takeuchi_records の伏せた答え＝mask 済み）・
//      決め（設計知見の札「場面:」＝お客様の番の決め）。種（second-takeuchi-import --thoughts が竹内さんの決めから入れた考え）は書き換えない:
//      直す時は新しい行（id の後ろに _v<版>・supersedes に元の id・前の文はそのまま残す）を足す。元の版を退くのは、新しい版が確かになった時だけ（戻せる）。
//      例外: 輪が書いた仮（確かめ待ち）には次の版を作らない（その仮の行き先は 1 が決める）・直しの版が確かめ待ちの種にも次の版を作らない。
//      本番の番の外れで「考えが届いていない」（候補の考えがある）は書く物ではない＝届ける仕事（#1882 ③）。
//   ③ 入れ物: takeuchi_thoughts の今ある列（DDL なし）。status は CHECK の3つ: hypothesis＝仮・confirmed＝確か・retired（統括役 01/02「今ある値で表す」）。
//      竹内さんの答えの字そのままで作った考え（1問の答え・伏せた記録が verbatim）は確かから（統括役 01/02）。confirmed_by は rule:…（誰の何で確かか）。
//      退く時は status retired と retired_by（readers の多くが retired_by で絞る）・retired_reason。hit_n・miss_n は試験（thought-exam）の列なので使わない
//      （使われて当たったかは takeuchi_predictions から毎晩数え直す）。evidence_record_ids は CHECK で1つ以上＝根拠の記録の無い案は書かない。
//      埋め込みは書かない（LLM 0）＝ask-second-takeuchi は語の重なりで拾い、second-takeuchi-import --thoughts-only --write の次の回が埋める。
//   ④ 言い直し: 「外れた番から考えを直すか足し、竹内さんの答えの字そのままの物は確かから、それ以外は仮で書く。仮は毎日の問いで確かめ、
//      当たれば確か、2回続けて外れたら退く。種は消さずに新しい版を足し、新しい版が確かになった時だけ古い版を退く。1件だけの外れからは広げず、
//      本番の番の決まりは前半の番で作って後半の番で下がらない時だけ書く」
// テスト: scripts/lib/__tests__/st2-thought-write.test.ts
import { kbSceneOf, optionMarkOf, ST2_THOUGHT_ID_RE } from "../../app/lib/second-takeuchi-records";
import { ST2_THOUGHT_READERS } from "./second-takeuchi-thoughts";
import { actJa, putDropJa, AIX_BUTTON_JA, type PredRowLite, type St2AskItem, type St2Draft } from "./st2-loop";

const s0 = (x: unknown) => String(x ?? "").trim();
const uniq = <T,>(xs: ReadonlyArray<T>): T[] => [...new Set(xs)];

/** 輪が書いた考えの created_by（種の取り込み ST2_THOUGHT_CREATED_BY と分ける＝isChangedThought が数える） */
export const ST2_LOOP_CREATED_BY = "scripts/st2-loop.ts";
/** 1晩に書く上限（統括役 01/02 の案） */
export const ST2_WRITE_MAX = 5;
/** 確かめの問いの題（統括役が問いに写す時の topic・答えの印で 1 の行き先を決める） */
export const ST2_VERIFY_TOPIC = "第2の竹内の考えの確かめ";
export const ST2_VERIFY_OPTIONS = ["ア 合っている（このまま使う）", "イ 一部ちがう（直す所を一言）", "ウ ちがう（この考えは使わない）"] as const;
export const ST2_CONFIRM_RULE = { ownerWords: "rule:st2_owner_words", usedHit: "rule:st2_used_hit" } as const;
export const ST2_RETIRE_RULE = { usedMiss2: "rule:st2_used_miss2", ownerNo: "rule:st2_owner_no" } as const;
/** 直した版の when_no に足す例外の頭（確かめの問いの「直した所」はこの字の後ろ） */
const FIX_PREFIX = "竹内さんの答えで分かった例外: ";

export type ThoughtFull = {
  id: string; kind: string; name: string; statement: string; when_yes: string | null; when_no: string | null;
  axis_values?: Record<string, unknown> | null; rank?: number | null; scenes?: ReadonlyArray<string> | null; readers?: ReadonlyArray<string> | null;
  status: string; version?: number | null; supersedes?: string | null; retired_by?: string | null;
  evidence_record_ids?: ReadonlyArray<number> | null; kb_ids?: ReadonlyArray<string> | null; created_by?: string | null; created_at?: string | null;
};
export type QuestionFull = { id: string; topic?: string | null; answer?: string | null; answered_at?: string | null; kb_id?: string | null; ai_verdict?: string | null; status?: string | null; created_at?: string | null; options?: unknown };
/** 確かめの問いか（題が同じ・統括役が題を変えて写しても選択肢の「ウ ちがう」で分かる） */
export const isVerifyQuestion = (q: Pick<QuestionFull, "topic" | "options"> | null | undefined): boolean =>
  !!q && (s0(q.topic) === ST2_VERIFY_TOPIC || (Array.isArray(q.options) && q.options.some((o) => s0(typeof o === "string" ? o : (o as { label?: unknown } | null)?.label).startsWith(ST2_VERIFY_OPTIONS[2]))));
export type RecordLite = { id: number; origin_ref: string; quote: string; verbatim: boolean; scene?: string | null; kb_ids?: ReadonlyArray<string> | null };
export type KbLite = { id: string; title: string; tags?: ReadonlyArray<string> | null; is_current?: boolean | null };
export type NewThoughtRow = {
  id: string; kind: string; name: string; statement: string; when_yes: string | null; when_no: string | null; axis_values: Record<string, unknown> | null; rank: number | null;
  scenes: string[]; readers: string[]; status: "hypothesis" | "confirmed"; confirmed_by: string | null; confirmed_at: string | null;
  evidence_record_ids: number[]; kb_ids: string[]; version: number; supersedes: string | null; created_by: string;
};
export const ST2_WRITE_SKIP = [
  "お客様の場面でない", "根拠の記録が無い", "もう使った", "答えが読めない", "答えが指すだけ", "値らしい字", "もうある", "直しの版が確かめ待ち", "輪の仮は版を作らない", "種の元が無い",
  "届いていない", "一手の違いが無い", "1件から広げない", "前半で上がらない", "後半で下がる", "後半が無い", "上限",
] as const;
export type St2WriteSkipWhy = (typeof ST2_WRITE_SKIP)[number];
export type WriteCand = { ok: true; act: "直す" | "足す"; from: "問い" | "本番の番"; row: NewThoughtRow; effects: number; at: string; refs: string[]; note: string };
export type WriteSkip = { ok: false; group: string; why: St2WriteSkipWhy; refs: string[] };

// ─── 字の整え（伏せた記録の答え・問いの題だけを使う・値らしい字は書かない） ─────────────────────────
/** 伏せた記録の答えの芯（竹内さん 12/28 0時台「…」の中・「｜竹内さん…」の出所・「→ 設計知見…」・（12/28 13時台 選択式）を外す）。160字まで */
export function answerCoreOf(quote: string | null | undefined): string {
  let t = s0(quote);
  // 出所の頭は「竹内さん 12/28 0時台「…」」の形と「竹内さん 12/28 12時台（選択式の…）「…」／: …」の形（括弧の中が 40字を超える事がある＝01/02 の dry で1問）
  const m = /^竹内さん[^「｜]{0,80}「([^」]{1,400})」/.exec(t);
  if (m) t = m[1];
  else t = t.replace(/^竹内さん\s*\d{1,2}\/\d{1,2}\s*\d{1,2}時台\s*(?:[（(][^）)]{0,80}[）)])?\s*[:：]?\s*/, "");
  t = t.split("｜")[0];
  t = t.replace(/\s*→\s*設計知見.*$/, "");
  t = t.replace(/[（(][^（）()]*\d{1,2}\/\d{1,2}[^（）()]*[）)]\s*$/, "");
  t = t.replace(/^（その他に入力）/, "");
  // 選択肢の印だけの頭（「イ【保証会社について】」「ア 合っている」）は外す＝考えの行には選択肢が無いので印は読めない（印の採点は問いの答えの字で別にする）
  t = t.replace(/^[アイウエ](?:\s+|(?=【))/, "");
  return t.replace(/\s+/g, " ").trim().slice(0, 160);
}
/**
 * 指す物が答えの外にある答え（「いまのままで」「このままで良い」「はい」「お任せします」等）＝問いの下書き・選択肢を指すだけで、考えの言い分だけでは読めない
 *   （01/02 の dry で1問: 会社の事実の問いに「いまのままで」＝下書きの字を指す。確かから書くと、読む側は何のままか分からない）
 */
export const POINTING_ANSWER_RE = /^(?:(?:いま|今|この|その|あの|現状|今回|今まで|いつも)の?(?:まま|とおり|通り)|はい|いいえ|ok|オーケー|お?任せ(?:る|します)?|おまかせ(?:する|します)?|それ|これ|同じ)(?:で|に|にする|で(?:よい|良い|いい|大丈夫|お願いします)|です|して)?[。．.!！]?$/i;
/** 問いの題の芯（【】と「（〇〇の決め）」「（12/09 …）」の括弧を外す）。40字まで（考えの名前の長さ） */
export function topicCoreOf(topic: string | null | undefined): string {
  let t = s0(topic).replace(/[【】]/g, "");
  t = t.replace(/[（(][^（）()]*(の決め|\d{1,2}\/\d{1,2})[^（）()]*[）)]/g, "");
  return t.replace(/\s+/g, " ").trim().slice(0, 40);
}
/** お客様の値らしい字（金額・電話・郵便・号室・URL・時刻・日付）。出所の日付は answerCoreOf・topicCoreOf が先に外す＝残っていたら書かない */
export function valueLikeIn(s: string): boolean {
  return /\d[\d,]*\s*(円|万円)|\d{2,4}-\d{2,4}-\d{3,4}|〒|号室|https?:\/\/|\d{1,2}:\d{2}|\d{1,2}\/\d{1,2}/.test(s);
}
/** 考えの種類 → id の頭（表の CHECK と同じ） */
const PREFIX: Readonly<Record<string, string>> = { axis: "ax", principle: "pr", order: "or", emphasis: "em", style: "st" };
/** 新しい版の id（元の id の _v<n> を付け替え・40字を超えたら元の字を縮める） */
export function versionIdOf(baseId: string, version: number): string | null {
  const m = /^(ax|pr|or|em|st):(.+)$/.exec(baseId);
  if (!m) return null;
  const root = m[2].replace(/_v\d+$/, ""), suf = `_v${version}`;
  const id = `${m[1]}:${root.slice(0, 40 - suf.length)}${suf}`;
  return ST2_THOUGHT_ID_RE.test(id) ? id : null;
}
/** 決めがお客様の番の決めか（札「場面:」がある・現行）と、その場面（kbSceneOf） */
export function customerSceneOfKb(kb: KbLite | null | undefined): { ok: boolean; scenes: string[] } {
  if (!kb || kb.is_current === false) return { ok: false, scenes: [] };
  const tags = [...(kb.tags ?? [])];
  if (!tags.some((t) => t.startsWith("場面:"))) return { ok: false, scenes: [] };
  const sc = kbSceneOf({ title: kb.title, tags }).scene;
  return { ok: true, scenes: sc && sc !== "other" ? [sc] : [] };
}

// ─── 2 案 → 書く候補 ──────────────────────────────────────────────────────────────────────────
/**
 * 輪が書いた考え（退いた物も）の根拠の記録＝もう使った答え。同じ答えから次の晩にまた版を作らない
 *   （問いの外れは採点が変わらないので毎晩残る。足した考えは決めの id を持つ＝次の晩はその考えに結ばれて「直す」になり、同じ答えで v2・v3 を作ってしまう）
 */
export function loopEvidenceOf(thoughts: ReadonlyArray<Pick<ThoughtFull, "created_by" | "evidence_record_ids">>): Set<number> {
  return new Set(thoughts.filter((t) => s0(t.created_by) === ST2_LOOP_CREATED_BY).flatMap((t) => [...(t.evidence_record_ids ?? [])].map(Number)).filter((x) => Number.isFinite(x)));
}
/** 問いの外れ1つ分の材料（呼ぶ側が DB から集める） */
export type QuestionMaterial = { q: QuestionFull; rec: RecordLite | null; kb: KbLite | null; kbRecIds: ReadonlyArray<number> };
const newestFirst = (a: QuestionMaterial, b: QuestionMaterial) => (s0(b.q.answered_at) > s0(a.q.answered_at) ? 1 : s0(b.q.answered_at) < s0(a.q.answered_at) ? -1 : 0);
/** 材料ごとの門（お客様の場面・根拠の記録・答え・値）。通れば題・答えの芯・場面・根拠 */
function materialGate(m: QuestionMaterial, used?: ReadonlySet<number>): { ok: true; topic: string; answer: string; scenes: string[]; ev: number[]; kb: string[] } | { ok: false; why: St2WriteSkipWhy } {
  const cs = customerSceneOfKb(m.kb);
  if (!cs.ok) return { ok: false, why: "お客様の場面でない" };
  if (!m.rec || !m.rec.verbatim) return { ok: false, why: "根拠の記録が無い" };
  if (used?.has(m.rec.id)) return { ok: false, why: "もう使った" };
  const topic = topicCoreOf(m.q.topic), answer = answerCoreOf(m.rec.quote);
  if (!topic || !answer) return { ok: false, why: "答えが読めない" };
  if (POINTING_ANSWER_RE.test(answer)) return { ok: false, why: "答えが指すだけ" };
  if (valueLikeIn(`${topic}｜${answer}`)) return { ok: false, why: "値らしい字" };
  return { ok: true, topic, answer, scenes: cs.scenes, ev: uniq([m.rec.id, ...m.kbRecIds]), kb: uniq([m.kb!.id, ...(m.rec.kb_ids ?? [])]) };
}
/**
 * 問いの外れで考えに結べない（足す）→ 竹内さんの答えの字そのままの考え（1問なら確か・同じ決めの答えが2つ以上なら仮＝確かめる）。
 *   id は pr:q_<問いの id の頭8字>（新しい答えの問い）・名前は問いの題・言い分は「「題」の番は、竹内さんの答えのとおりにする: 答え」
 */
export function questionAddCand(d: St2Draft, mats: ReadonlyArray<QuestionMaterial>, o: { existing: ReadonlySet<string>; nowIso: string; used?: ReadonlySet<number> }): WriteCand | WriteSkip {
  const refs = [...d.refs];
  const ms = [...mats].sort(newestFirst);
  const gates = ms.map((m) => ({ m, g: materialGate(m, o.used) }));
  const okG = gates.filter((x): x is { m: QuestionMaterial; g: Extract<ReturnType<typeof materialGate>, { ok: true }> } => x.g.ok);
  if (!okG.length) return { ok: false, group: d.group, why: (gates[0]?.g as { why?: St2WriteSkipWhy } | undefined)?.why ?? "根拠の記録が無い", refs };
  const head = okG[0];
  const kind = d.kind_hint === "order" || d.kind_hint === "style" || d.kind_hint === "emphasis" ? d.kind_hint : "principle";
  const id = `${PREFIX[kind]}:q_${head.m.q.id.slice(0, 8).toLowerCase()}`;
  if (!ST2_THOUGHT_ID_RE.test(id)) return { ok: false, group: d.group, why: "答えが読めない", refs };
  if (o.existing.has(id)) return { ok: false, group: d.group, why: "もうある", refs };
  const sure = d.certainty === "確か" && okG.length === 1;
  const row: NewThoughtRow = {
    id, kind, name: head.g.topic, statement: `「${head.g.topic}」の番は、竹内さんの答えのとおりにする: ${head.g.answer}`,
    when_yes: head.g.topic, when_no: okG.length > 1 ? `同じ決めへの別の答え: ${okG.slice(1).map((x) => `${x.g.answer}（問い ${x.m.q.id.slice(0, 8)}）`).join("／")}` : null,
    axis_values: null, rank: 1, scenes: uniq(okG.flatMap((x) => x.g.scenes)), readers: [...ST2_THOUGHT_READERS],
    status: sure ? "confirmed" : "hypothesis", confirmed_by: sure ? `${ST2_CONFIRM_RULE.ownerWords}:oq:${head.m.q.id.slice(0, 8)}` : null, confirmed_at: sure ? o.nowIso : null,
    evidence_record_ids: uniq(okG.flatMap((x) => x.g.ev)), kb_ids: uniq(okG.flatMap((x) => x.g.kb)), version: 1, supersedes: null, created_by: ST2_LOOP_CREATED_BY,
  };
  return { ok: true, act: "足す", from: "問い", row, effects: refs.length, at: s0(head.m.q.answered_at), refs, note: sure ? "竹内さんの答えの字そのまま＝確か" : `同じ決めの答え ${okG.length}＝仮（確かめる）` };
}
/**
 * 問いの外れで考えに結べた（直す）→ 元の考えの新しい版（言い分・当たる時は同じ・当たらない時に竹内さんの答えで分かった例外を足す・仮）。
 *   種は書き換えない＝新しい行（supersedes＝元の id・版＝元＋1）。輪の仮（確かめ待ち）と、直しの版が確かめ待ちの元には作らない
 */
export function questionFixCand(d: St2Draft, mats: ReadonlyArray<QuestionMaterial>, o: { base: ThoughtFull | undefined; thoughts: ReadonlyArray<ThoughtFull>; existing: ReadonlySet<string>; used?: ReadonlySet<number> }): WriteCand | WriteSkip {
  const refs = [...d.refs];
  const base = o.base;
  if (!base || base.status === "retired" || base.retired_by) return { ok: false, group: d.group, why: "種の元が無い", refs };
  if (s0(base.created_by) === ST2_LOOP_CREATED_BY && base.status === "hypothesis") return { ok: false, group: d.group, why: "輪の仮は版を作らない", refs };
  if (o.thoughts.some((t) => t.supersedes === base.id && t.status !== "retired" && !t.retired_by)) return { ok: false, group: d.group, why: "直しの版が確かめ待ち", refs };
  const okG = [...mats].sort(newestFirst).map((m) => ({ m, g: materialGate(m, o.used) })).filter((x): x is { m: QuestionMaterial; g: Extract<ReturnType<typeof materialGate>, { ok: true }> } => x.g.ok);
  if (!okG.length) {
    const g0 = mats[0] ? materialGate([...mats].sort(newestFirst)[0], o.used) : null;
    return { ok: false, group: d.group, why: g0 && !g0.ok ? g0.why : "根拠の記録が無い", refs };
  }
  const version = Number(base.version ?? 1) + 1;
  const id = versionIdOf(base.id, version);
  if (!id) return { ok: false, group: d.group, why: "答えが読めない", refs };
  if (o.existing.has(id)) return { ok: false, group: d.group, why: "もうある", refs };
  const cases = okG.map((x) => `「${x.g.topic}」では竹内さんは「${x.g.answer}」（問い ${x.m.q.id.slice(0, 8).toLowerCase()}）`);
  // 名前は元と分ける（同じ名前だと、元の考えの名前で結ばれた予想が新しい版の「使われた」にも数わる）
  const name = `${s0(base.name).replace(/（直した版 v\d+）$/, "")}（直した版 v${version}）`;
  const row: NewThoughtRow = {
    id, kind: base.kind, name, statement: base.statement, when_yes: base.when_yes ?? null,
    when_no: [s0(base.when_no), `${FIX_PREFIX}${cases.join("／")}`].filter(Boolean).join("／"),
    axis_values: base.axis_values ?? null, rank: base.rank ?? null, scenes: [...(base.scenes ?? [])], readers: [...(base.readers ?? ST2_THOUGHT_READERS)],
    status: "hypothesis", confirmed_by: null, confirmed_at: null,
    evidence_record_ids: uniq([...(base.evidence_record_ids ?? []), ...okG.flatMap((x) => x.g.ev)]), kb_ids: uniq([...(base.kb_ids ?? []), ...okG.flatMap((x) => x.g.kb)]),
    version, supersedes: base.id, created_by: ST2_LOOP_CREATED_BY,
  };
  return { ok: true, act: "直す", from: "問い", row, effects: refs.length, at: s0(okG[0].m.q.answered_at), refs, note: `${base.id} の版 ${version}（例外 ${cases.length}・仮＝確かめる）` };
}

/** 本番の竹内さん本人の番（同じ場面の番の全部＝当たりも外れも・一手の符号は見張りの staff_acts／draft_acts） */
export type SendTurnLite = { id: string; at: string; staff_acts: ReadonlyArray<string> | null; draft_acts: ReadonlyArray<string> | null };
export type HalfCheck = { first: { n: number; rule: number; draft: number }; second: { n: number; rule: number; draft: number } };
/** 一手の決まり（put を入れる・drop を入れない）が番で竹内さんと合うか（符号の無い番は数えない） */
const ruleOk = (acts: ReadonlyArray<string>, put: ReadonlyArray<string>, drop: ReadonlyArray<string>) => put.every((a) => acts.includes(a)) && drop.every((a) => !acts.includes(a));
const sameOn = (staff: ReadonlyArray<string>, draft: ReadonlyArray<string>, keys: ReadonlyArray<string>) => keys.every((a) => staff.includes(a) === draft.includes(a));
/** 前半の番で作り、後半の番で下書きより下がらないか（統括役 01/02「前半の答えで直して後半の当たりが下がったら書かない」）。時刻の順に半分に分ける */
export function halfCheckOf(turns: ReadonlyArray<SendTurnLite>, put: ReadonlyArray<string>, drop: ReadonlyArray<string>): HalfCheck {
  const xs = turns.filter((t) => Array.isArray(t.staff_acts) && Array.isArray(t.draft_acts)).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  const cut = Math.ceil(xs.length / 2);
  const keys = uniq([...put, ...drop]);
  const score = (ys: typeof xs) => ({ n: ys.length, rule: ys.filter((t) => ruleOk(t.staff_acts!, put, drop)).length, draft: ys.filter((t) => sameOn(t.staff_acts!, t.draft_acts!, keys)).length });
  return { first: score(xs.slice(0, cut)), second: score(xs.slice(cut)) };
}
const fnv6 = (s: string): string => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16).padStart(8, "0").slice(0, 6); };
/** 要点の無い場面の字（返信の場面は頭を外す・AIX の場面はボタンの名前）＝考えの名前・言い分（確かめの問いで竹内さんが読む）に型の符号を出さない */
export function sceneFallbackJa(scene: string): string {
  const m = /^AIX:(.+)$/.exec(s0(scene));
  return m ? `AIX【${AIX_BUTTON_JA[m[1]] ?? m[1]}】の場面` : s0(scene).replace(/^返信:/, "");
}
/**
 * 本番の番の同じ型の外れ（考えが無い）→ 一手の決まりの考え（仮）。2番以上の外れ（1件からは広げない）・一手の違いがある・前半で下書きより上がり後半で下がらない・
 *   根拠の記録（turn:<番> の記録）がある時だけ。id は pr:s_<一手>_<場面の字の fnv 6字>
 */
export function sendAddCand(d: St2Draft, o: { scene: string; missing: ReadonlyArray<string>; extra: ReadonlyArray<string>; sceneTurns: ReadonlyArray<SendTurnLite>; recIds: ReadonlyArray<number>; recScenes: ReadonlyArray<string>; gist: string | null; existing: ReadonlySet<string> }): WriteCand | WriteSkip {
  const refs = [...d.refs];
  if (d.act === "直す") return { ok: false, group: d.group, why: "届いていない", refs };
  const put = uniq(o.missing), drop = uniq(o.extra);
  if (!put.length && !drop.length) return { ok: false, group: d.group, why: "一手の違いが無い", refs };
  if (refs.length < 2) return { ok: false, group: d.group, why: "1件から広げない", refs };
  const h = halfCheckOf(o.sceneTurns, put, drop);
  if (!(h.first.rule > h.first.draft)) return { ok: false, group: d.group, why: "前半で上がらない", refs };
  if (!h.second.n) return { ok: false, group: d.group, why: "後半が無い", refs };
  if (h.second.rule < h.second.draft) return { ok: false, group: d.group, why: "後半で下がる", refs };
  if (!o.recIds.length) return { ok: false, group: d.group, why: "根拠の記録が無い", refs };
  const actKey = [...put.map((a) => `put_${a}`), ...drop.map((a) => `drop_${a}`)].join("_").replace(/[^a-z0-9_]/g, "").slice(0, 28);
  const id = `pr:s_${actKey}_${fnv6(o.scene)}`;
  if (!ST2_THOUGHT_ID_RE.test(id)) return { ok: false, group: d.group, why: "答えが読めない", refs };
  if (o.existing.has(id)) return { ok: false, group: d.group, why: "もうある", refs };
  const sceneJa = o.gist || sceneFallbackJa(o.scene);
  const rule = putDropJa(put, drop);
  const row: NewThoughtRow = {
    id, kind: "principle", name: `${sceneJa.slice(0, 20)}: ${rule}`.slice(0, 40), statement: `${sceneJa}は、${rule}（竹内さん本人の番の外れ ${refs.length}・同じ場面の前半 ${h.first.n}番中 ${h.first.rule}・後半 ${h.second.n}番中 ${h.second.rule} で竹内さんと同じ）`,
    when_yes: sceneJa, when_no: null, axis_values: null, rank: null, scenes: uniq(o.recScenes.filter(Boolean)), readers: [...ST2_THOUGHT_READERS],
    status: "hypothesis", confirmed_by: null, confirmed_at: null, evidence_record_ids: uniq([...o.recIds]), kb_ids: [], version: 1, supersedes: null, created_by: ST2_LOOP_CREATED_BY,
  };
  return { ok: true, act: "足す", from: "本番の番", row, effects: refs.length, at: "", refs, note: `一手の決まり（${put.map(actJa).join("・") || "—"}／${drop.map(actJa).join("・") || "—"}）・前半 +${h.first.rule - h.first.draft}・後半 ${h.second.rule - h.second.draft >= 0 ? "+" : ""}${h.second.rule - h.second.draft}` };
}

// ─── 4 上限 ─────────────────────────────────────────────────────────────────────────────────
/** 効く外れの多い型から上限まで（同じ数は新しい答えから）。同じ id の2つ目は「もうある」 */
export function writePlanOf(cands: ReadonlyArray<WriteCand | WriteSkip>, max = ST2_WRITE_MAX): { write: WriteCand[]; skipped: WriteSkip[] } {
  const ok = cands.filter((c): c is WriteCand => c.ok).sort((a, b) => b.effects - a.effects || (a.at < b.at ? 1 : a.at > b.at ? -1 : 0) || (a.row.id < b.row.id ? -1 : 1));
  const skipped: WriteSkip[] = cands.filter((c): c is WriteSkip => !c.ok);
  const write: WriteCand[] = [];
  const ids = new Set<string>();
  for (const c of ok) {
    if (ids.has(c.row.id)) { skipped.push({ ok: false, group: c.row.id, why: "もうある", refs: c.refs }); continue; }
    if (write.length >= max) { skipped.push({ ok: false, group: c.row.id, why: "上限", refs: c.refs }); continue; }
    ids.add(c.row.id); write.push(c);
  }
  return { write, skipped };
}
export const skipCountsOf = (xs: ReadonlyArray<WriteSkip>): Record<string, number> => { const o: Record<string, number> = {}; for (const x of xs) o[x.why] = (o[x.why] ?? 0) + 1; return o; };

// ─── 1 行き先（確か・退く） ─────────────────────────────────────────────────────────────────────
export type LifeChange = { id: string; to: "confirmed" | "retired"; by: string; reason: string; refs: string[] };
export type LifeWarn = { id: string; why: "確かの外れ2"; refs: string[] };
const scoredAt = (r: PredRowLite) => s0(r.verdict_at ?? r.resolved_at ?? r.predicted_at);
/** 欄の（id）の字（頭の ax: 等は有っても無くてもよい）→ 表の考えの id（頭を除いた字が同じ物） */
export function parenThoughtIdsIn(text: string | null | undefined, ids: ReadonlyArray<string>): string[] {
  const out: string[] = [];
  for (const m of s0(text).matchAll(/[（(]((?:ax|pr|or|em|st):)?([a-z][a-z0-9_]{1,39})[）)]/g)) {
    for (const id of ids) if ((m[1] ? id === `${m[1]}${m[2]}` : id.slice(id.indexOf(":") + 1) === m[2]) && !out.includes(id)) out.push(id);
  }
  return out;
}
/**
 * 予想がはっきり使った考え（thought_ids と、問いの予想なら ai_verdict の（id）の字）。elements.used の名前・決めの id8 の結びは数えない
 *   （直した版は元と決めを共にするので、元の考えの決めで結ばれた予想を新しい版の「使われた」にしない）
 */
export function explicitUseIdsOf(r: PredRowLite, qById: ReadonlyMap<string, Pick<QuestionFull, "ai_verdict">>, ids: ReadonlyArray<string>): string[] {
  const out = new Set<string>((r.thought_ids ?? []).map(s0).filter(Boolean));
  if (r.target_kind === "owner_question") for (const id of parenThoughtIdsIn(qById.get(r.target_ref.replace(/^oq:/, ""))?.ai_verdict, ids)) out.add(id);
  return [...out];
}
/**
 * 輪が書いた考えの行き先（純関数）。使われた予想＝考えを作った後の予想ではっきり使った行（explicitUseIdsOf・当たり・外れの付いた物だけ・採点の時刻の順）。
 *   仮: 一番新しい使われ方が当たり → 確か（rule:st2_used_hit）／確かめの問い（題 ST2_VERIFY_TOPIC）に竹内さんが「ウ ちがう」→ 退く（rule:st2_owner_no）／
 *       「イ 一部ちがう」は外れの1回／新しい2回が続けて外れ → 退く（rule:st2_used_miss2）。
 *   確か: 新しい2回が続けて外れ → 変えない・統括役へ（LifeWarn）。種（輪の外の考え）は変えない。
 *   直した版（supersedes あり）が確かになったら（この晩になった物も）元の版を退く（retired_by＝新しい版の id・戻せる）
 */
export function lifecycleOf(o: { thoughts: ReadonlyArray<ThoughtFull>; preds: ReadonlyArray<PredRowLite>; qs: ReadonlyArray<QuestionFull> }): { changes: LifeChange[]; warns: LifeWarn[] } {
  const qById = new Map(o.qs.map((q) => [q.id, q] as const));
  const changes: LifeChange[] = [], warns: LifeWarn[] = [];
  const confirmedNow = new Set<string>();
  const ids = o.thoughts.map((t) => t.id);
  for (const t of o.thoughts) {
    if (s0(t.created_by) !== ST2_LOOP_CREATED_BY || t.status === "retired" || t.retired_by) continue;
    const at = Date.parse(s0(t.created_at)) || 0;
    const uses = o.preds.filter((r) => (r.verdict === "当たり" || r.verdict === "外れ") && (Date.parse(s0(r.predicted_at)) || 0) > at && explicitUseIdsOf(r, qById, ids).includes(t.id))
      .sort((a, b) => (scoredAt(a) < scoredAt(b) ? -1 : scoredAt(a) > scoredAt(b) ? 1 : 0));
    if (!uses.length) { if (t.status === "confirmed") confirmedNow.add(t.id); continue; }
    const last = uses[uses.length - 1], prev = uses[uses.length - 2];
    const refs = uses.slice(-2).map((r) => r.target_ref.replace(/^(oq|turn):/, "").slice(0, 8));
    if (t.status === "hypothesis") {
      const q = last.target_kind === "owner_question" ? qById.get(last.target_ref.replace(/^oq:/, "")) : undefined;
      const ownerNo = !!q && isVerifyQuestion(q) && optionMarkOf(q.answer) === "ウ";
      if (last.verdict === "当たり") { changes.push({ id: t.id, to: "confirmed", by: ST2_CONFIRM_RULE.usedHit, reason: `使われて当たった（${refs[refs.length - 1]}）`, refs }); confirmedNow.add(t.id); }
      else if (ownerNo) changes.push({ id: t.id, to: "retired", by: ST2_RETIRE_RULE.ownerNo, reason: `確かめの問いで竹内さんが「ちがう」（${refs[refs.length - 1]}）`, refs });
      else if (prev?.verdict === "外れ") changes.push({ id: t.id, to: "retired", by: ST2_RETIRE_RULE.usedMiss2, reason: `使われて2回続けて外れ（${refs.join("・")}）`, refs });
    } else if (t.status === "confirmed") {
      confirmedNow.add(t.id);
      if (last.verdict === "外れ" && prev?.verdict === "外れ") warns.push({ id: t.id, why: "確かの外れ2", refs });
    }
  }
  for (const t of o.thoughts) {
    if (!confirmedNow.has(t.id) || !t.supersedes) continue;
    const base = o.thoughts.find((x) => x.id === t.supersedes);
    if (!base || base.status === "retired" || base.retired_by) continue;
    changes.push({ id: base.id, to: "retired", by: t.id, reason: `直した版 ${t.id} が確かになった（元の文はこの行に残す）`, refs: [] });
  }
  return { changes, warns };
}

// ─── 5 確かめの問い（毎日の4問のうち1問） ──────────────────────────────────────────────────────────
/** 問いの予想（ai_verdict）に（id）の字で出た考え＝もう確かめに出した（退いた問いは数えない） */
export function askedThoughtIdsOf(qs: ReadonlyArray<Pick<QuestionFull, "ai_verdict" | "status">>, ids: ReadonlyArray<string>): Set<string> {
  const out = new Set<string>();
  for (const q of qs) if (q.status !== "obsolete") for (const id of parenThoughtIdsIn(q.ai_verdict, ids)) out.add(id);
  return out;
}
/**
 * 輪が書いた仮のうち、まだ確かめに出していない1本の問い（純関数）。並び: 効く外れの多い物 → 新しい物。
 *   問いの文は竹内さんがそのまま読む（考えの名前・言い分・直した所だけ・個人の情報なし）。予想は ア（控え）・自信 中・オススメなし
 */
export function verifyAskOf(o: { thoughts: ReadonlyArray<ThoughtFull>; asked: ReadonlySet<string>; effectsOf?: (id: string) => string[] }): St2AskItem | null {
  const pool = o.thoughts.filter((t) => s0(t.created_by) === ST2_LOOP_CREATED_BY && t.status === "hypothesis" && !t.retired_by && !o.asked.has(t.id))
    .map((t) => ({ t, eff: o.effectsOf?.(t.id) ?? [] }))
    .sort((a, b) => b.eff.length - a.eff.length || (s0(a.t.created_at) < s0(b.t.created_at) ? 1 : s0(a.t.created_at) > s0(b.t.created_at) ? -1 : 0) || (a.t.id < b.t.id ? -1 : 1));
  const x = pool[0];
  if (!x) return null;
  const t = x.t;
  // 直した所＝この版で足した例外（when_no の最後の「竹内さんの答えで分かった例外: 」から後ろ・例外が2つ以上なら「／」で並ぶ）
  const wn = s0(t.when_no), at = wn.lastIndexOf(FIX_PREFIX);
  const fixed = t.supersedes && at >= 0 ? wn.slice(at + FIX_PREFIX.length) : "";
  // 問いの id（（問い xxxxxxxx））は竹内さんに読む字でないので外す（根拠は json の effects と考えの行の when_no に残る）
  // 問いは選択式で竹内さんがそのまま読む＝長い所は縮める（言い分 120字・直した所 180字。全文は考えの行に残る）
  const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
  const fixedJa = cut(fixed.replace(/（問い [0-9a-f]{8}）/g, "").trim(), 180);
  const question = `第2の竹内が、外れから考えを${t.supersedes ? "直し" : "足し"}ました（まだ確かめていません）。考え「${t.name}」: ${cut(s0(t.statement), 120)}${fixedJa ? `。直した所: ${fixedJa}` : ""}。この考えで合っていますか？`;
  const predicted = ST2_VERIFY_OPTIONS[0];
  // （id）は頭（ax: 等）を外した字で書く＝取り込み（questionPrediction）の読み: 軸の欄は ax の考え・原則の欄は pr の考えを thought_ids に、
  //   ほかの種類（or・st・em）も missThoughtLinkOf の（id）で結ぶ。どちらの欄に書くかは考えの種類で決める
  const cite = `${t.name}（${t.id.slice(t.id.indexOf(":") + 1)}）`;
  const axisPart = t.kind === "axis" ? cite : "—", prPart = t.kind === "axis" ? "—" : cite;
  return {
    kind: "考えの確かめ", turn: "", scene: (t.scenes ?? [])[0] ?? null, type_key: `考えの確かめ｜${t.id}`, question, options: [...ST2_VERIFY_OPTIONS], recommended: null,
    predicted, confidence: "中", effects: x.eff, candidates: [t.id],
    ai_verdict: `予想: ${predicted}｜軸: ${axisPart}｜原則: ${prPart}｜自信: 中`, topic: ST2_VERIFY_TOPIC,
  };
}
