// scripts/lib/exam-aix-text-verdict.ts — AIX の文の試験（exam-aix-text）の off と on を、欄の有る無しの決まった計算で比べる（純関数・DB なし・LLM なし）
//
// 2026-12-15 作業員W4（台帳 #868・竹内さん 11/29「試験のブレインとブレインはちゃんと連携できているのか・必要なら AIX のブレインも連携」・統括役の頼み）:
//   係（exam-conductor）の runner=cmd の試験は「流し終えた（採点は依頼者）」で終わり、AIX の文の組は依頼者が手で読んで決めていた
//   ＝試験の土台の表（exam-foundation・verdictClassOf）で「読めない」になり、ブレインの組と同じ「確かな悪化0／比べた問題が少ない」で出なかった。
//   ここで決まった計算にする:
//   ① 欄（fieldsOfRow）: 竹内さんが実際に送った文にあって、材料（入力）でも作れる欄（物件名・号室・金額・日付・時刻・徒歩・築年・広さ・
//      スタッフだけが知る事）＝scoreAixText の fields。生成にある欄＝have、生成の作り事（材料に無い事実・物件名）と根拠の無い断定（募集終了 等）＝bad
//   ② 比べ（compareAixFields）: 同じ問題（id と hash が同じ）の off と on で、off にあった欄が on で消えた（lost）か、on だけに作り事が出た（gained）＝確かな悪化。
//      off に無かった欄が on で入った・off の作り事が on で消えた＝直った。生成の文が同じ問題は比べない（同じ文）
//   ③ 判定の文（aixFieldVerdict）: 比べた問題が MIN_COMPARED 未満なら「比べた問題が少ない」・それ以外は「確かな悪化N」（verdictClassOf がそのまま読める形）
//   近さ（dice）・形・LLM の判定は使わない（言い回しの揺れで悪化と数えない）。既定 off（EXAM_AIX_FIELD_VERDICT=shadow で記録だけ・on で係の判定に使う）
import { scoreAixText, shiftQuestionDates, type AixQuestion } from "./exam-aix-text";

export type AixFieldVerdictMode = "off" | "shadow" | "on";
export function aixFieldVerdictMode(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): AixFieldVerdictMode {
  const v = (env.EXAM_AIX_FIELD_VERDICT ?? "").trim().toLowerCase();
  return v === "on" ? "on" : v === "shadow" ? "shadow" : "off";
}
export const MIN_COMPARED = 3;

export type AixFields = { need: string[]; have: string[]; bad: string[] };
type QLite = Pick<AixQuestion, "gold" | "inputText" | "body" | "at">;
/** 1つの生成の欄（決まった計算・点と LLM の判定は使わない） */
// 2026-12-16 作業員W1（統括役の頼み・#827 の試験 e0ac64a9）: 号室の無い物件名（「お送り頂きましたクリエオーレ本庄につきまして」）は
//   scoreAixText の propNamesOf（〇〇 123号室・【】・🌟 の形だけ）に拾われず、on で「物件1件」に消えても欄の比べが悪化と数えなかった。
//   画面で入れた物件名（body.property_names／property_name）が竹内さんの文にある時は「物件名:〇〇」を欄に足す（推測で名前を作らない・点は変えない）
const squashName = (t: string) => String(t ?? "").normalize("NFKC").replace(/[\s・()（）「」『』【】🌟,，]/g, "").toLowerCase();
/** 画面で入れた物件名（号室・階を外す・2字以上） */
export function bodyPropNames(body: unknown): string[] {
  const b = (body ?? {}) as { property_names?: unknown; property_name?: unknown };
  const raw = [...(Array.isArray(b.property_names) ? b.property_names : []), b.property_name];
  const out = new Set<string>();
  for (const r of raw) {
    if (typeof r !== "string") continue;
    const nm = r.normalize("NFKC").replace(/\s*(?:\d{1,4}[A-Za-z]?\s*号室?|\d{1,3}\s*階(?:部分)?)\s*$/, "").trim();
    if (nm.length >= 2 && !/^物件[①-⑩\d]*$/.test(nm)) out.add(nm);
  }
  return [...out];
}
export function fieldsOfRow(q: QLite, gen: string, shiftDays = 0): AixFields {
  const s = scoreAixText(shiftQuestionDates(q, shiftDays), gen);
  const need = [...new Set(s.fields ?? [])];
  const missing = new Set([...s.missing, ...s.staffOnly.filter((x) => x.startsWith("抜け:")).map((x) => `スタッフだけ:${x.slice(3)}`)]);
  const goldSq = squashName(q.gold ?? ""), genSq = squashName(gen ?? "");
  const named = need.filter((f) => f.startsWith("物件名:")).map((f) => squashName(f.slice(4)));
  for (const nm of bodyPropNames(q.body)) {
    const sq = squashName(nm);
    if (!goldSq.includes(sq) || named.some((x) => x.includes(sq) || sq.includes(x))) continue;
    const f = `物件名:${nm}`;
    need.push(f); named.push(sq);
    if (!genSq.includes(sq)) missing.add(f);
  }
  const have = need.filter((f) => !missing.has(f));
  const bad = [...new Set([...s.fabricated.map((x) => `作り事:${x}`), ...s.staffOnly.filter((x) => x.startsWith("根拠なし:"))])];
  return { need, have, bad };
}

export type AixResultRow = { id: string; hash: string; text: string; err?: string | null; shiftDays?: number };
export type AixFieldDiff = { id: string; lost: string[]; gained: string[]; fixed: string[]; kind: "悪化" | "直った" | "変わらない" | "同じ文" };
/** 同じ問題の off と on の比べ（questions は id→問題・hash が合わない問題は比べない） */
export function compareAixFields(questions: ReadonlyMap<string, QLite & { hash: string }>, off: readonly AixResultRow[], on: readonly AixResultRow[]): { diffs: AixFieldDiff[]; skipped: number } {
  const offBy = new Map(off.filter((r) => r.text && !r.err).map((r) => [`${r.id}|${r.hash}`, r]));
  const diffs: AixFieldDiff[] = [];
  let skipped = 0;
  for (const r of on) {
    const b = offBy.get(`${r.id}|${r.hash}`);
    const q = questions.get(r.id);
    if (!b || !r.text || r.err || !q || q.hash !== r.hash) { skipped++; continue; }
    if (b.text === r.text) { diffs.push({ id: r.id, lost: [], gained: [], fixed: [], kind: "同じ文" }); continue; }
    const fo = fieldsOfRow(q, b.text, b.shiftDays ?? 0), fn = fieldsOfRow(q, r.text, r.shiftDays ?? 0);
    const lost = fo.have.filter((f) => !fn.have.includes(f));
    const gained = fn.bad.filter((f) => !fo.bad.includes(f));
    const fixed = [...fn.have.filter((f) => !fo.have.includes(f)), ...fo.bad.filter((f) => !fn.bad.includes(f)).map((f) => `消えた${f}`)];
    diffs.push({ id: r.id, lost, gained, fixed, kind: lost.length || gained.length ? "悪化" : fixed.length ? "直った" : "変わらない" });
  }
  return { diffs, skipped };
}

/** 係の判定の文（exam-foundation の verdictClassOf が読む形: 「確かな悪化0」「確かな悪化 N」「比べた問題が少ない」） */
export function aixFieldVerdict(diffs: readonly AixFieldDiff[], minCompared = MIN_COMPARED): { line: string; worse: string[]; fixed: string[]; compared: number } {
  const compared = diffs.length;
  const worse = diffs.filter((d) => d.kind === "悪化").map((d) => d.id);
  const fixed = diffs.filter((d) => d.kind === "直った").map((d) => d.id);
  const same = diffs.filter((d) => d.kind === "同じ文").length;
  const tail = `比べた ${compared}問（同じ文 ${same}）・直った ${fixed.length}・欄の有る無し`;
  if (compared < minCompared) return { line: `比べた問題が少ない（${compared}問 < ${minCompared}・欄の有る無し）`, worse, fixed, compared };
  if (worse.length) {
    const why = diffs.filter((d) => d.kind === "悪化").slice(0, 3).map((d) => `${d.id}[${[...d.lost.map((x) => `消えた ${x}`), ...d.gained].slice(0, 3).join(" ")}]`).join("・");
    return { line: `確かな悪化 ${worse.length}（${why}）・${tail}`, worse, fixed, compared };
  }
  return { line: `確かな悪化0・${tail}`, worse, fixed, compared };
}

/** 係の流した記録（out.log）の今回の分から、exam-aix-text の結果の json の道を順に拾う（「  結果: <道>」の行） */
export function aixResultFilesOf(logPart: string): string[] {
  return [...logPart.matchAll(/^\s*結果:\s*(\S.*\.json)\s*$/gm)].map((m) => m[1].trim());
}
/** cmd の中の --qfile=（無ければ questions.json） */
export function aixQfileOf(cmd: string): string {
  const m = /--qfile=(?:"([^"]+)"|(\S+))/.exec(cmd);
  return m ? (m[1] ?? m[2]) : "questions.json";
}
/** 結果の json の組から off と on を決める: その依頼のスイッチが meta.switches で off 以外の値の回＝on・無い回＝off。ちょうど1つずつの時だけ */
export type AixResultMeta = { switches?: Array<[string, string]> };
export function pickOffOn<T extends { meta?: AixResultMeta }>(runs: readonly T[], sw: string): { off: T; on: T } | null {
  const isOn = (r: T) => (r.meta?.switches ?? []).some(([k, v]) => k === sw && !/^(?:off|0|false|\(unset\))$/i.test(String(v)));
  const ons = runs.filter(isOn), offs = runs.filter((r) => !isOn(r));
  return ons.length === 1 && offs.length === 1 ? { off: offs[0], on: ons[0] } : null;
}
