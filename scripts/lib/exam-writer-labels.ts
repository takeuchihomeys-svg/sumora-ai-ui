// scripts/lib/exam-writer-labels.ts — 試験の問題ごとの書き手の札と作り直しの印（scripts/brain-exam/writer-labels.json だけに置く・純関数・LLM なし・DB なし）
//
// 2026-12-24 夜 作業員W1（台帳 #1649・竹内さんの決め be7569b1「従業員の番と分からない番の問題の正解は第2の竹内で作り直す」・統括役 12/24 夜の5つの決まり）:
//   ① 書き手の札と作り直しの印は writer-labels.json だけ（problems.json には書かない＝試験の鎖は W2）。ほかに同じ情報を置く所を作らない
//   ② 元の材料は W2 の札（tags の「書き手:竹内さん／書き手:従業員」・writer の欄）と出所の文（source・writerNote）。それで決まらない問題だけ messages.staff_writer（sure）で引く
//   ③ 札の各行に、札を付けた時の問題の中身の印（problemHash）を持つ。W2 が問題を変えたら（印が違えば）その札は無い扱い＝次の晩に付け直す
//   ④ 台本 scripts/exam-writer-labels.ts を毎晩、係の晩の費用0の仕事（scripts/lib/exam-night-jobs.ts）で回す。流れの点検に「札の無い問題の数」を1行（exam_writer_labels）
//   ⑤ 作り直しの印: 従業員・分からないの問題は rebuild="pending"（正解の作り直し待ち）。#1639 で第2の竹内の正解を W1 の別の表に置いたら "done:<置き場>" にする（その時に W2 が試験の読む口を足す）
//   竹内さん本人の番は rebuild=null（正解は竹内さんの実送信のまま・完成の判定 44ff1d0c は本人の番だけ）
// 2026-12-24 夜 作業員W1（統括役の頼み・竹内さんの決め c6366918「止める理由にしない」・KB 2cea51db）: 版 2
//   ⑥ 正解の元（answerFrom）を1つ足す: 竹内さんの送信／竹内さんの決め／従業員の送信／分からない。
//      正解が竹内さんの決めに合わせて直された問題（W2 の札「正解:竹内さんの決め」等・spec の decisions 欄が正解と合い決めが現行）は、
//      番の書き手が従業員でも竹内さんの基準に数える。作り直し待ち（rebuild=pending）は「従業員の送信」と「分からない」だけ
//   ⑦ 材料の「従業員」（W2 の札「書き手:従業員」は realmiss-table の writerTakeuchi が偽＝従業員と分からないの両方）も messages.staff_writer（sure）で引いて分ける。
//      sure が無ければ分からない。引けない晩（昼・上限の外・会話の無い問題）は材料のまま
// テスト: npx tsx scripts/lib/__tests__/exam-writer-labels.test.ts（合成の値だけ）
import { createHash } from "node:crypto";

export const WRITER_LABELS_REL = "scripts/brain-exam/writer-labels.json";
export const WRITER_LABELS_VERSION = 2;
export type ExamWriter = "takeuchi" | "employee" | "unknown";
/** 正解の元（版 2・KB 2cea51db）。takeuchi_send＝竹内さん本人の送信・owner_decision＝竹内さんの決めに合わせた正解・employee_send＝従業員の送信・unknown＝分からない */
export type ExamAnswerFrom = "takeuchi_send" | "owner_decision" | "employee_send" | "unknown";
export const ANSWER_FROM_JA: Record<ExamAnswerFrom, string> = { takeuchi_send: "竹内さんの送信", owner_decision: "竹内さんの決め", employee_send: "従業員の送信", unknown: "分からない" };
/** 竹内さんの基準に数える正解の元（夜の判定の良くなった・悪くなったに数える側・c6366918） */
export const OWNER_STANDARD_FROM: ReadonlySet<ExamAnswerFrom> = new Set<ExamAnswerFrom>(["takeuchi_send", "owner_decision"]);
/** 札の決め方: tag＝W2 の札・field＝writer の欄・source＝出所の文・msg＝messages.staff_writer（sure）・msg:unsure＝書き手が sure でない・msg:none＝送信が見つからない・no_turn＝会話か時刻が無い・lookup_failed＝読みの誤り（札なし扱い） */
export type ExamWriterHow = "tag" | "field" | "source" | "msg" | "msg:unsure" | "msg:none" | "no_turn" | "lookup_failed";
export type ExamWriterLabel = {
  hash: string; writer: ExamWriter; how: ExamWriterHow;
  /** messages で引いた送信の id の8字（引いた時だけ） */
  msg8: string | null;
  /** 材料どうしの食い違い（例「tag:employee≠source:takeuchi」「source:両方」）。札は材料を先にする（統括役の決め ②）。
   *  材料で決まった問題は messages を読まないので、材料と messages の食い違いはここに出ない（確かめるなら別に1回だけ・統括役の許しの後） */
  conflict: string | null;
  labeledAt: string; checkedAt: string;
  /** 作り直しの印（pending＝作り直し待ち・done:<置き場>＝作り直した・null＝竹内さんの基準＝正解の元が竹内さんの送信か決め） */
  rebuild: string | null;
  /** lookup_failed が続いている時の最初の時刻（2晩続けば流れの点検が赤） */
  failedSince: string | null;
  /** 正解の元（版 2・毎晩その晩の材料で決め直す＝W2 が決めの欄を足せば次の晩に変わる） */
  answerFrom: ExamAnswerFrom;
  /** 正解の元が竹内さんの決めの時の決めの頭8字（札の「決め:」・decisions 欄・現行の物だけ・最大5） */
  answerKb: string[];
};
export type ExamWriterLabelsFile = {
  _note: string; version: number; builtAt: string; problemsPath: string; problems: number;
  counts: Record<string, number>;
  labels: Record<string, ExamWriterLabel>;
};
/** 問題の欄のうち札に使う物（ほかの欄は印 hash にだけ入る） */
export type ExamProblemLite = {
  id: string; conv?: string | null; at?: string | null; staffDelayMin?: number | null; addedAt?: string | null;
  tags?: ReadonlyArray<string> | null; writer?: string | null; source?: string | null; writerNote?: string | null;
  accept?: ReadonlyArray<string> | null; acceptStrict?: ReadonlyArray<string> | null; mustNot?: ReadonlyArray<string> | null;
  decisions?: ReadonlyArray<ProblemDecisionLite> | null;
};
/** 問題が試す竹内さんの決めの1行（W2 の scripts/lib/exam-problem-decisions.ts の ProblemDecision と同じ欄・読むだけ） */
export type ProblemDecisionLite = { kb?: string | null; move?: string | null; polarity?: string | null; quote?: string | null };
/** spec.json の1問のうち正解の元に使う欄だけ（W2 の物・読むだけ・書かない） */
export type ExamSpecLite = { id: string; tags?: ReadonlyArray<string> | null; decisions?: ReadonlyArray<ProblemDecisionLite> | null };

const famOf = (m: string) => (m === "AIX:property_send" || m === "AIX:property_recommendation" ? "AIX:物件" : m);
const baseOf = (m: string) => m.replace(/\/[a-z_]+$/, "");
/** 試験の符号が並びにあるか（decision-exam-align の hasMove と同じ当て方＋ピッカーの無い形＝W2 の exam-problem-decisions.goldHas と同じ） */
export function moveIn(list: ReadonlyArray<string> | null | undefined, m: string): boolean {
  const one = (l: readonly string[], x: string) => l.some((y) => y === x || famOf(y) === famOf(x) || (y === "2段" && x.startsWith("2段:")));
  const l = [...(list ?? [])].map(String);
  return one(l, m) || one(l.map(baseOf), baseOf(m));
}
/** 正解を竹内さんの決めに合わせて直した札（W2 と作業員C の札・spec の tags）。「決め:<8字>」だけの札は試す決めの印で、直した印ではない */
export const OWNER_DECISION_TAG = /^(?:正解:竹内さんの決め|正解の出所:竹内さんの決め|決めの正解$|竹内さんの決め\d|決めで外れ)/;
const KB8 = /^[0-9a-f]{8}$/;
const kbOfTag = (t: string): string | null => (/^決め:([0-9a-f]{8})$/.exec(t) ?? /竹内さんの決め\s*([0-9a-f]{8})\b/.exec(t))?.[1] ?? null;

/**
 * 正解の元（版 2・KB 2cea51db）。順: ①直した札（決めが全部退役なら使わない）→ ②書き手が竹内さん → ③決めの欄が正解と合う（食い違いなし・決めが現行）→ ④従業員／分からない
 *   kbCurrent … 決めの頭8字 → 現行 true／退役 false／分からない undefined（読めない晩は渡さない＝現行の扱い）
 */
export function answerFromOf(o: {
  p: ExamProblemLite; spec?: ExamSpecLite | null; writer: ExamWriter;
  kbCurrent?: (kb8: string) => boolean | undefined;
}): { from: ExamAnswerFrom; kb: string[]; how: "tag" | "writer" | "decisions" | "retired" | "none" } {
  const tags = [...new Set([...(o.p.tags ?? []), ...(o.spec?.tags ?? [])].map(String))];
  const decs = [...(o.p.decisions ?? []), ...(o.spec?.decisions ?? [])]
    .map((d) => ({ kb: String(d?.kb ?? "").trim().toLowerCase().slice(0, 8), move: String(d?.move ?? "").trim(), polarity: String(d?.polarity ?? "").trim() }))
    .filter((d) => KB8.test(d.kb) && d.move && (d.polarity === "allow" || d.polarity === "forbid"));
  const live = (kb: string) => o.kbCurrent?.(kb) !== false;
  const uniq = (xs: string[]) => [...new Set(xs)];
  let retired = false;
  if (tags.some((t) => OWNER_DECISION_TAG.test(t))) {
    const kbs = uniq([...tags.map(kbOfTag).filter((x): x is string => !!x), ...decs.map((d) => d.kb)]);
    if (!kbs.length || kbs.some(live)) return { from: "owner_decision", kb: kbs.filter(live).slice(0, 5), how: "tag" };
    retired = true; // 直した元の決めが全部退役＝見直し待ち（W2 の退役の見張り #1623）・竹内さんの基準に数えない
  }
  if (o.writer === "takeuchi") return { from: "takeuchi_send", kb: [], how: "writer" };
  const ok = [...(o.p.accept ?? []), ...(o.p.acceptStrict ?? [])];
  const aligned = decs.filter((d) => live(d.kb) && (d.polarity === "allow" ? moveIn(ok, d.move) : moveIn(o.p.mustNot, d.move)));
  const clash = decs.some((d) => (d.polarity === "allow" ? moveIn(o.p.mustNot, d.move) : moveIn(o.p.accept, d.move) && !moveIn(o.p.mustNot, d.move)));
  if (aligned.length && !clash) return { from: "owner_decision", kb: uniq(aligned.map((d) => d.kb)).slice(0, 5), how: "decisions" };
  if (decs.length && !aligned.length && decs.every((d) => !live(d.kb))) retired = true;
  return { from: o.writer === "employee" ? "employee_send" : "unknown", kb: [], how: retired ? "retired" : "none" };
}
/** 竹内さんの基準の問題か（正解の元が竹内さんの送信か決め・札の印が今の中身と同じ物だけ＝validLabelOf の後に使う） */
export function isOwnerStandard(l: Pick<ExamWriterLabel, "answerFrom"> | null | undefined): boolean {
  return !!l && OWNER_STANDARD_FROM.has(l.answerFrom);
}

/**
 * 問題の中身の印＝試験の鎖と同じ線（scripts/lib/brain-exam-baseline.ts の problemHash・前の取り置きと揺れの記録が使う物）。
 *   作った時刻 builtAt と返すまでの分 staffDelayMin は中身でない（builtAt のある行だけ外す）＝W2 が問題を作り直しても中身が同じなら札はそのまま。
 *   ほかの欄が1つでも変われば変わる（W2 が問題を変えた＝札は無い扱い）。そろいは試験が止める（同じ値になるか）。ここで import しないのは、流れの点検が読む判定を軽くするため
 */
export function problemHash(p: unknown): string {
  const sha = (s: string) => createHash("sha256").update(s).digest("hex");
  if (p && typeof p === "object" && !Array.isArray(p) && "builtAt" in (p as Record<string, unknown>)) {
    const rest = { ...(p as Record<string, unknown>) }; delete rest.builtAt; delete rest.staffDelayMin;
    // 2026-12-25 W2（台帳 #1708）: 作戦の欄も外す（brain-exam-baseline.problemHash と同じ・今ある問題に欄は無い＝今の札の hash は変わらない）
    delete rest.strategy; delete rest.station; delete rest.aimStation; delete rest.nextMoves; delete rest.outcome;
    // 2026-12-26 W2（台帳 #1835）: 考えの欄（thoughts）も外す（brain-exam-baseline.problemHash と同じ・毎晩の写しで札を読み直さない）
    delete rest.thoughts;
    // 2026-12-26 W2（台帳 #1887）: 試す決めの欄（decisions）も外す（brain-exam-baseline.problemHash は 12/24 #1622 から外している＝ここだけ欄込みで「試験の鎖と同じ線」が割れていた）。
    //   毎晩の写し（scripts/exam-problem-fields.ts）が spec の決めを問題集に写しても札を作り直さない。12/26 の exam-night で札があり欄も持つのは 1問（q777）だけ＝その札だけ次の晩に1回付け直す（前の取り置きの印は写しで 0問変わる・読むだけで数えた）
    delete rest.decisions;
    return sha(JSON.stringify(rest)).slice(0, 12);
  }
  return sha(JSON.stringify(p)).slice(0, 12);
}

const TK_SRC = /竹内さん(?:本人)?の(?:番|実送信|返信|送信)/;
const EM_SRC = /従業員の(?:番|実送信|返信|送信)/;
/** 元の材料（W2 の札 → writer の欄 → 出所の文）で決まる書き手。決まらなければ writer=null */
export function writerFromMaterials(p: ExamProblemLite): { writer: Exclude<ExamWriter, "unknown"> | null; how: "tag" | "field" | "source" | null; conflict: string | null } {
  const tags = (p.tags ?? []).map(String);
  const tagTk = tags.includes("書き手:竹内さん"), tagEm = tags.includes("書き手:従業員");
  const field = p.writer === "takeuchi" || p.writer === "employee" ? p.writer : null;
  const text = `${p.source ?? ""}\n${p.writerNote ?? ""}`;
  const srcTk = TK_SRC.test(text), srcEm = EM_SRC.test(text);
  const src: "takeuchi" | "employee" | null = srcTk && !srcEm ? "takeuchi" : srcEm && !srcTk ? "employee" : null;
  const tag: "takeuchi" | "employee" | null = tagTk && !tagEm ? "takeuchi" : tagEm && !tagTk ? "employee" : null;
  const picks: Array<["tag" | "field" | "source", "takeuchi" | "employee" | null]> = [["tag", tag], ["field", field], ["source", src]];
  const first = picks.find(([, w]) => w);
  const others = picks.filter(([h, w]) => w && first && h !== first[0] && w !== first[1]).map(([h, w]) => `${h}:${w}`);
  const conflict = [
    tagTk && tagEm ? "tag:両方" : "",
    srcTk && srcEm ? "source:両方" : "",
    ...(first && others.length ? [`${first[0]}:${first[1]}≠${others.join("・")}`] : []),
  ].filter(Boolean).join("・") || null;
  return first ? { writer: first[1], how: first[0], conflict } : { writer: null, how: null, conflict };
}

/** messages で引く窓（お客様の番の時刻 at から、スタッフが返すまでの分＋10分。分が無ければ48時間） */
export function staffSendWindow(p: ExamProblemLite): { conv: string; from: string; to: string } | null {
  const t = Date.parse(String(p.at ?? ""));
  if (!p.conv || !Number.isFinite(t)) return null;
  const d = typeof p.staffDelayMin === "number" && Number.isFinite(p.staffDelayMin) && p.staffDelayMin >= 0 ? p.staffDelayMin : null;
  return { conv: p.conv, from: new Date(t).toISOString(), to: new Date(t + (d == null ? 48 * 60 : d + 10) * 60_000).toISOString() };
}
export type StaffSendIn = { id: string; created_at: string; staff_writer: string | null; staff_writer_confidence: string | null };
/** 窓の中の最初のスタッフの送信の書き手（sure の物だけ・無ければ unknown） */
export function writerFromSend(sends: ReadonlyArray<StaffSendIn> | null): { writer: ExamWriter; how: ExamWriterHow; msg8: string | null } {
  if (!sends) return { writer: "unknown", how: "lookup_failed", msg8: null };
  const s = [...sends].sort((a, b) => a.created_at.localeCompare(b.created_at))[0];
  if (!s) return { writer: "unknown", how: "msg:none", msg8: null };
  const sure = s.staff_writer_confidence === "sure" && (s.staff_writer === "takeuchi" || s.staff_writer === "employee");
  return sure ? { writer: s.staff_writer as ExamWriter, how: "msg", msg8: s.id.slice(0, 8) } : { writer: "unknown", how: "msg:unsure", msg8: s.id.slice(0, 8) };
}

/** 分からない札を引き直す間（staff_writer は後から端末の書き手で埋まる事がある） */
export const UNKNOWN_RECHECK_DAYS = 7;
/**
 * messages の読みの既定（2026-12-25 W1 #1677 の 1・統括役「1回だけの旗ではなく、コードの既定を直してください」）:
 *   上限なし＝時間の枠（WRITER_LOOKUP_READ_SECS）の中で、読む問題が全部そろうまで読む。--max-lookups=<n> は上限を付けたい時だけ。
 *   12/24 夜は既定 400 で 93問が読み残し（lookup_failed）のまま朝に出た（--max-lookups=700 で全部そろった）。
 *   枠は係の晩の仕事の時間切れ（exam-night-jobs の 10分）の内側（試験が止める）。2回目の晩からは変わった問題と7日たった分からないだけ読む
 */
export const WRITER_LOOKUP_READ_SECS = 420;
/** --max-lookups の値 → 上限。無い・空・字＝上限なし（Infinity）・0 以下＝読まない */
export function lookupCapOf(v: string | undefined): number {
  if (v == null || v.trim() === "") return Infinity;
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : Infinity;
}
/** --max-read-secs の値 → 読みの時間の枠（秒）。無い・0 以下・字＝既定 */
export function lookupReadSecsOf(v: string | undefined): number {
  const n = Number(v);
  return v != null && v.trim() !== "" && Number.isFinite(n) && n > 0 ? n : WRITER_LOOKUP_READ_SECS;
}
const MSG_HOWS: ReadonlySet<ExamWriterHow> = new Set<ExamWriterHow>(["msg", "msg:unsure", "msg:none"]);
/**
 * この問題の札を引き直す（messages を読む）か。材料で竹内さんと決まる問題・印が同じで messages で決まっている問題は読まない。
 *   読む: 前の札が無い／印が違う（W2 が変えた）／読みの誤りだった／材料が従業員で、まだ messages で分けていない（版 2 ⑦）／分からないのまま7日たった
 *   12/24 統括役: 材料が出所の文だけで竹内さん（札・writer の欄でない）の問題も、まだ引いていなければ読む（sure の従業員なら従業員＝q176 等の4問）
 */
/** 材料が出所の文だけで竹内さん（札・writer の欄ではない）。12/24 統括役: 端末で分かった sure が材料の文より確か＝この時も messages を引く */
export const sourceOnlyTakeuchi = (m: { writer: string | null; how: string | null }): boolean => m.writer === "takeuchi" && m.how === "source";
/** 出所の文だけの竹内さんで、messages をもう引いた印（msg の how・sure でない／送信なしの注記）がある前の札か */
const srcLookedUp = (prev: ExamWriterLabel): boolean => MSG_HOWS.has(prev.how) || /(?:^|・)msg:(?:unsure|none)(?:・|$)/.test(prev.conflict ?? "");
/** 食い違いの欄から「引いたが sure でない／送信なし」の注記を除いた本当の食い違い（数える物）。無ければ null */
export const realConflictOf = (c: string | null | undefined): string | null => String(c ?? "").split("・").filter((x) => x && !/^msg:(?:unsure|none)$/.test(x)).join("・") || null;
export function needsLookup(p: ExamProblemLite, hash: string, prev: ExamWriterLabel | null | undefined, nowMs: number): boolean {
  const m = writerFromMaterials(p);
  const mat = m.writer;
  if (sourceOnlyTakeuchi(m)) return !prev || prev.hash !== hash || prev.how === "lookup_failed" || !srcLookedUp(prev);
  if (mat === "takeuchi") return false;
  if (!prev || prev.hash !== hash || prev.how === "lookup_failed") return true;
  if (mat === "employee" && !MSG_HOWS.has(prev.how)) return true;
  return prev.writer === "unknown" && nowMs - Date.parse(prev.labeledAt) >= UNKNOWN_RECHECK_DAYS * 86_400_000;
}

/** 作り直しの印（版 2）: 正解の元が従業員の送信・分からないの時だけ pending（c6366918・KB 2cea51db）。竹内さんの送信・決めは null */
const rebuildOf = (from: ExamAnswerFrom, prev: ExamWriterLabel | null | undefined, sameHash: boolean): string | null => {
  if (OWNER_STANDARD_FROM.has(from)) return null;
  // 作り直した印（done:…）は、問題が同じ間は残す
  if (prev && sameHash && prev.rebuild && prev.rebuild !== "pending") return prev.rebuild;
  return "pending";
};

/**
 * 全部の問題の札を作る（毎晩・全部の行を確かめた時刻 checkedAt を新しくする）。
 *   lookups … 問題の id → 窓の中のスタッフの送信（読んだ問題だけ・読みの誤りは null）
 */
export function buildWriterLabels(o: {
  problems: ReadonlyArray<ExamProblemLite & Record<string, unknown>>;
  prev: ExamWriterLabelsFile | null;
  lookups: ReadonlyMap<string, ReadonlyArray<StaffSendIn> | null>;
  nowIso: string; problemsPath: string;
  /** spec.json の正解の元の欄（id → 札・decisions・W2 の物・無ければ問題の欄だけ） */
  specs?: ReadonlyMap<string, ExamSpecLite>;
  /** 決めの頭8字 → 現行か（読めない晩は渡さない＝現行の扱い） */
  kbCurrent?: (kb8: string) => boolean | undefined;
}): ExamWriterLabelsFile {
  const labels: Record<string, ExamWriterLabel> = {};
  const fromHow: Record<string, number> = {};
  for (const p of o.problems) {
    const hash = problemHash(p);
    const prev = o.prev?.labels?.[p.id] ?? null;
    const same = !!prev && prev.hash === hash;
    const mat = writerFromMaterials(p);
    const win = staffSendWindow(p);
    const matRow = (): Pick<ExamWriterLabel, "writer" | "how" | "msg8" | "conflict"> => ({ writer: mat.writer as Exclude<ExamWriter, "unknown">, how: mat.how as ExamWriterHow, msg8: null, conflict: mat.conflict });
    let row: Pick<ExamWriterLabel, "writer" | "how" | "msg8" | "conflict">;
    const srcTk = sourceOnlyTakeuchi(mat);
    const joinC = (...xs: Array<string | null | undefined>) => xs.filter(Boolean).join("・") || null;
    if (mat.writer === "takeuchi" && !srcTk) {
      // 札か writer の欄で竹内さんと決まる（統括役の決め ②・messages は読まない）
      row = matRow();
    } else if (o.lookups.has(p.id)) {
      const sends = o.lookups.get(p.id) ?? null;
      const w = win ? writerFromSend(sends) : { writer: "unknown" as const, how: "no_turn" as const, msg8: null };
      if (srcTk) {
        // 12/24 統括役（q176・q177・q179・q181）: 出所の文だけの竹内さんは、端末で分かった sure の書き手を先にする。
        //   sure の従業員 → 従業員（作り直しの側）・sure の竹内さん → msg の札・sure でない／送信なし → 材料のまま（引いた注記を残す＝毎晩は引かない）・引けない → 材料のまま
        if (w.how === "msg") row = { ...w, conflict: joinC(mat.conflict, w.writer === "employee" ? "source:takeuchi→msg:employee" : "") };
        else if (w.how === "msg:unsure" || w.how === "msg:none") row = { ...matRow(), msg8: w.msg8, conflict: joinC(mat.conflict, w.how) };
        else row = matRow();
      } else if (mat.writer === "employee" && (w.how === "lookup_failed" || w.how === "no_turn")) row = matRow(); // 引けない晩は材料のまま（札なしにしない）
      else row = { ...w, conflict: joinC(mat.conflict, mat.writer === "employee" && w.how === "msg" && w.writer === "takeuchi" ? `${mat.how}:employee→msg:takeuchi` : "") };
    } else if (same && prev) {
      row = { writer: prev.writer, how: prev.how, msg8: prev.msg8, conflict: prev.conflict };
    } else if (mat.writer === "employee" || srcTk) {
      // まだ messages で分けていない（昼・上限の外）＝材料のまま。次の晩に引く（needsLookup）
      row = matRow();
    } else {
      // 読むはずだったのに読んでいない（窓が無い問題）
      row = win ? { writer: "unknown", how: "lookup_failed", msg8: null, conflict: mat.conflict } : { writer: "unknown", how: "no_turn", msg8: null, conflict: mat.conflict };
    }
    const af = answerFromOf({ p, spec: o.specs?.get(p.id) ?? null, writer: row.writer, kbCurrent: o.kbCurrent });
    fromHow[af.how] = (fromHow[af.how] ?? 0) + 1;
    const changed = !same || prev?.writer !== row.writer || prev?.how !== row.how;
    labels[p.id] = {
      hash, ...row,
      // 決め直した時刻（引き直した時・中身か札が変わった時）。分からないの引き直しは7日ごと（needsLookup）
      labeledAt: changed || !prev || o.lookups.has(p.id) ? o.nowIso : prev.labeledAt,
      checkedAt: o.nowIso,
      rebuild: rebuildOf(af.from, prev, same),
      failedSince: row.how === "lookup_failed" ? (prev?.how === "lookup_failed" && prev.failedSince ? prev.failedSince : o.nowIso) : null,
      answerFrom: af.from, answerKb: af.kb,
    };
  }
  const counts: Record<string, number> = {};
  const add = (k: string) => { counts[k] = (counts[k] ?? 0) + 1; };
  for (const l of Object.values(labels)) {
    add(`writer:${l.writer}`); add(`how:${l.how}`); add(`from:${l.answerFrom}`);
    if (l.rebuild === "pending") add("rebuild:pending");
    if (realConflictOf(l.conflict)) add("conflict");
    else if (l.conflict) add("source:msg_unsure"); // 出所の文だけの竹内さんで、引いたが sure でない／送信なし（食い違いには数えない）
    if (l.how === "lookup_failed") add("unlabeled");
  }
  for (const [k, v] of Object.entries(fromHow)) counts[`fromHow:${k}`] = v;
  return {
    _note: "試験の問題ごとの書き手の札・正解の元・作り直しの印（2026-12-24 作業員W1・#1649・be7569b1・版 2 は KB 2cea51db）。ここだけに置く。hash は札を付けた時の問題の中身の印＝違えば札は無い扱い。正解の元（answerFrom）は毎晩その晩の材料で決め直す。作り直し待ちは正解の元が従業員の送信・分からないの問題だけ。作るのは scripts/exam-writer-labels.ts（毎晩・係の晩の仕事）",
    version: WRITER_LABELS_VERSION, builtAt: o.nowIso, problemsPath: o.problemsPath, problems: o.problems.length, counts,
    labels: Object.fromEntries(Object.entries(labels).sort((a, b) => a[0].localeCompare(b[0]))),
  };
}

/** 札の読み（問題の今の中身と印が同じ札だけ使う。違えば null＝札なし） */
export function validLabelOf(file: ExamWriterLabelsFile | null, p: { id: string } & Record<string, unknown>): ExamWriterLabel | null {
  const l = file?.labels?.[p.id];
  if (!l || l.how === "lookup_failed") return null;
  return l.hash === problemHash(p) ? l : null;
}

/** 流れの点検の事実（writer-labels.json だけを読む・problems.json は更新の時刻だけ） */
export type WriterLabelFacts = {
  builtAt: string | null; problems: number; counts: Record<string, number>;
  unlabeled: Array<{ id: string; since: string | null }>;
  problemsMtime: string | null;
} | null;
export function writerLabelFactsOf(file: ExamWriterLabelsFile | null, problemsMtimeMs: number | null): WriterLabelFacts {
  if (!file) return null;
  const unlabeled = Object.entries(file.labels ?? {}).filter(([, l]) => l.how === "lookup_failed").map(([id, l]) => ({ id, since: l.failedSince }));
  return { builtAt: file.builtAt ?? null, problems: file.problems ?? 0, counts: file.counts ?? {}, unlabeled, problemsMtime: problemsMtimeMs != null && Number.isFinite(problemsMtimeMs) ? new Date(problemsMtimeMs).toISOString() : null };
}
export const WRITER_LABELS_STALE_H = 50;
export const WRITER_LABELS_FAIL_H = 30;
/** 赤: 札を付けた最後の晩が50時間より前（2晩続けて付けていない）／2晩続けて札の付かない問題がある。札の表が無い＝？ */
export function writerLabelVerdict(f: WriterLabelFacts | undefined, nowMs: number): { state: "ok" | "bad" | "unknown"; why: string } {
  if (!f) return { state: "unknown", why: "札の表 writer-labels.json がまだ無い（毎晩の係の仕事で作る・合流の後の晩から）" };
  const ageH = f.builtAt && Number.isFinite(Date.parse(f.builtAt)) ? Math.round((nowMs - Date.parse(f.builtAt)) / 3_600_000) : null;
  const c = f.counts;
  // 版 2: 正解の元（竹内さんの基準＝送信＋決め）も並べる。版 1 の表（from: の数が無い）は書き手だけ
  const from = c["from:takeuchi_send"] != null || c["from:owner_decision"] != null ? `・竹内さんの基準 ${(c["from:takeuchi_send"] ?? 0) + (c["from:owner_decision"] ?? 0)}（送信 ${c["from:takeuchi_send"] ?? 0}・決め ${c["from:owner_decision"] ?? 0}）` : "";
  const head = `札 ${f.problems - f.unlabeled.length}/${f.problems}（竹内さん ${c["writer:takeuchi"] ?? 0}・従業員 ${c["writer:employee"] ?? 0}・分からない ${c["writer:unknown"] ?? 0}）${from}・作り直し待ち ${c["rebuild:pending"] ?? 0}`;
  if (ageH == null || ageH > WRITER_LABELS_STALE_H) return { state: "bad", why: `札を付けた最後の晩が${ageH == null ? "分からない" : `${ageH}時間前`}（2晩続けて付けていない）・${head}` };
  const old = f.unlabeled.filter((u) => u.since && nowMs - Date.parse(u.since) > WRITER_LABELS_FAIL_H * 3_600_000);
  if (old.length) return { state: "bad", why: `2晩続けて札の付かない問題 ${old.length}（例 ${old.slice(0, 3).map((u) => u.id).join(" ")}・messages の読みの誤り）・${head}` };
  const later = f.problemsMtime && f.builtAt && Date.parse(f.problemsMtime) > Date.parse(f.builtAt) ? `・前の晩の後に問題が変わった（今夜付ける）` : "";
  return { state: "ok", why: `${head}・札の無い問題 ${f.unlabeled.length}${later}・食い違い ${c.conflict ?? 0}（${ageH}時間前）` };
}
