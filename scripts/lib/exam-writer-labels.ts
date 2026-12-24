// scripts/lib/exam-writer-labels.ts — 試験の問題ごとの書き手の札と作り直しの印（scripts/brain-exam/writer-labels.json だけに置く・純関数・LLM なし・DB なし）
//
// 2026-12-24 夜 作業員W1（台帳 #1649・竹内さんの決め be7569b1「従業員の番と分からない番の問題の正解は第2の竹内で作り直す」・統括役 12/24 夜の5つの決まり）:
//   ① 書き手の札と作り直しの印は writer-labels.json だけ（problems.json には書かない＝試験の鎖は W2）。ほかに同じ情報を置く所を作らない
//   ② 元の材料は W2 の札（tags の「書き手:竹内さん／書き手:従業員」・writer の欄）と出所の文（source・writerNote）。それで決まらない問題だけ messages.staff_writer（sure）で引く
//   ③ 札の各行に、札を付けた時の問題の中身の印（problemHash）を持つ。W2 が問題を変えたら（印が違えば）その札は無い扱い＝次の晩に付け直す
//   ④ 台本 scripts/exam-writer-labels.ts を毎晩、係の晩の費用0の仕事（scripts/lib/exam-night-jobs.ts）で回す。流れの点検に「札の無い問題の数」を1行（exam_writer_labels）
//   ⑤ 作り直しの印: 従業員・分からないの問題は rebuild="pending"（正解の作り直し待ち）。#1639 で第2の竹内の正解を W1 の別の表に置いたら "done:<置き場>" にする（その時に W2 が試験の読む口を足す）
//   竹内さん本人の番は rebuild=null（正解は竹内さんの実送信のまま・完成の判定 44ff1d0c は本人の番だけ）
// テスト: npx tsx scripts/lib/__tests__/exam-writer-labels.test.ts（合成の値だけ）
import { createHash } from "node:crypto";

export const WRITER_LABELS_REL = "scripts/brain-exam/writer-labels.json";
export const WRITER_LABELS_VERSION = 1;
export type ExamWriter = "takeuchi" | "employee" | "unknown";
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
  /** 作り直しの印（pending＝作り直し待ち・done:<置き場>＝作り直した・null＝竹内さん本人の番） */
  rebuild: string | null;
  /** lookup_failed が続いている時の最初の時刻（2晩続けば流れの点検が赤） */
  failedSince: string | null;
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
};

/**
 * 問題の中身の印＝試験の鎖と同じ線（scripts/lib/brain-exam-baseline.ts の problemHash・前の取り置きと揺れの記録が使う物）。
 *   作った時刻 builtAt と返すまでの分 staffDelayMin は中身でない（builtAt のある行だけ外す）＝W2 が問題を作り直しても中身が同じなら札はそのまま。
 *   ほかの欄が1つでも変われば変わる（W2 が問題を変えた＝札は無い扱い）。そろいは試験が止める（同じ値になるか）。ここで import しないのは、流れの点検が読む判定を軽くするため
 */
export function problemHash(p: unknown): string {
  const sha = (s: string) => createHash("sha256").update(s).digest("hex");
  if (p && typeof p === "object" && !Array.isArray(p) && "builtAt" in (p as Record<string, unknown>)) {
    const rest = { ...(p as Record<string, unknown>) }; delete rest.builtAt; delete rest.staffDelayMin;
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
 * この問題の札を引き直す（messages を読む）か。材料で決まる問題・印が同じで決まっている問題は読まない。
 *   読む: 前の札が無い／印が違う（W2 が変えた）／読みの誤りだった／分からないのまま7日たった
 */
export function needsLookup(p: ExamProblemLite, hash: string, prev: ExamWriterLabel | null | undefined, nowMs: number): boolean {
  if (writerFromMaterials(p).writer) return false;
  if (!prev || prev.hash !== hash || prev.how === "lookup_failed") return true;
  return prev.writer === "unknown" && nowMs - Date.parse(prev.labeledAt) >= UNKNOWN_RECHECK_DAYS * 86_400_000;
}

const rebuildOf = (writer: ExamWriter, prev: ExamWriterLabel | null | undefined, sameHash: boolean): string | null => {
  if (writer === "takeuchi") return null;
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
}): ExamWriterLabelsFile {
  const labels: Record<string, ExamWriterLabel> = {};
  for (const p of o.problems) {
    const hash = problemHash(p);
    const prev = o.prev?.labels?.[p.id] ?? null;
    const same = !!prev && prev.hash === hash;
    const mat = writerFromMaterials(p);
    let row: Pick<ExamWriterLabel, "writer" | "how" | "msg8" | "conflict">;
    if (mat.writer) {
      // 材料で決まる（統括役の決め ②・messages は読まない）
      row = { writer: mat.writer, how: mat.how as ExamWriterHow, msg8: null, conflict: mat.conflict };
    } else if (o.lookups.has(p.id)) {
      const sends = o.lookups.get(p.id) ?? null;
      const w = staffSendWindow(p) ? writerFromSend(sends) : { writer: "unknown" as const, how: "no_turn" as const, msg8: null };
      row = { ...w, conflict: mat.conflict };
    } else if (same && prev) {
      row = { writer: prev.writer, how: prev.how, msg8: prev.msg8, conflict: prev.conflict };
    } else {
      // 読むはずだったのに読んでいない（窓が無い問題）
      row = staffSendWindow(p) ? { writer: "unknown", how: "lookup_failed", msg8: null, conflict: mat.conflict } : { writer: "unknown", how: "no_turn", msg8: null, conflict: mat.conflict };
    }
    const changed = !same || prev?.writer !== row.writer || prev?.how !== row.how;
    labels[p.id] = {
      hash, ...row,
      // 決め直した時刻（引き直した時・中身か札が変わった時）。分からないの引き直しは7日ごと（needsLookup）
      labeledAt: changed || !prev || o.lookups.has(p.id) ? o.nowIso : prev.labeledAt,
      checkedAt: o.nowIso,
      rebuild: rebuildOf(row.writer, prev, same),
      failedSince: row.how === "lookup_failed" ? (prev?.how === "lookup_failed" && prev.failedSince ? prev.failedSince : o.nowIso) : null,
    };
  }
  const counts: Record<string, number> = {};
  const add = (k: string) => { counts[k] = (counts[k] ?? 0) + 1; };
  for (const l of Object.values(labels)) {
    add(`writer:${l.writer}`); add(`how:${l.how}`);
    if (l.rebuild === "pending") add("rebuild:pending");
    if (l.conflict) add("conflict");
    if (l.how === "lookup_failed") add("unlabeled");
  }
  return {
    _note: "試験の問題ごとの書き手の札と作り直しの印（2026-12-24 作業員W1・#1649・be7569b1）。ここだけに置く。hash は札を付けた時の問題の中身の印＝違えば札は無い扱い。作るのは scripts/exam-writer-labels.ts（毎晩・係の晩の仕事）",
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
  const head = `札 ${f.problems - f.unlabeled.length}/${f.problems}（竹内さん ${c["writer:takeuchi"] ?? 0}・従業員 ${c["writer:employee"] ?? 0}・分からない ${c["writer:unknown"] ?? 0}）・作り直し待ち ${c["rebuild:pending"] ?? 0}`;
  if (ageH == null || ageH > WRITER_LABELS_STALE_H) return { state: "bad", why: `札を付けた最後の晩が${ageH == null ? "分からない" : `${ageH}時間前`}（2晩続けて付けていない）・${head}` };
  const old = f.unlabeled.filter((u) => u.since && nowMs - Date.parse(u.since) > WRITER_LABELS_FAIL_H * 3_600_000);
  if (old.length) return { state: "bad", why: `2晩続けて札の付かない問題 ${old.length}（例 ${old.slice(0, 3).map((u) => u.id).join(" ")}・messages の読みの誤り）・${head}` };
  const later = f.problemsMtime && f.builtAt && Date.parse(f.problemsMtime) > Date.parse(f.builtAt) ? `・前の晩の後に問題が変わった（今夜付ける）` : "";
  return { state: "ok", why: `${head}・札の無い問題 ${f.unlabeled.length}${later}・食い違い ${c.conflict ?? 0}（${ageH}時間前）` };
}
