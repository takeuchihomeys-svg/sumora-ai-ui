// scripts/lib/exam-lessons-shadow.ts — 試験で外れた問題を統括の学び（conductor_lessons）の下書きにする（純関数・LLM なし・作業員L）
// 2026-11-29 竹内さん「試験のブレインとブレインはちゃんと連携できているのか」: 試験の外れ（確かな悪化）が本番の統括の学びに返っていない
//   （conductor_lessons は2行で 11/23 から止まっている・#433／#463）。係の結果の missStages（道 A → B・場面・スイッチ）から1行の学びの下書きを作り、
//   毎晩 conductor_lessons に shadow（is_current=false＝本番のブレインは読まない）で書く（CONDUCTOR_LESSONS_FROM_EXAM・既定 off）。
//   読ませるのは、下書きを数晩見てから（統括役の決め）。表の決まり: lesson は120字まで・miss_kind は material_missing／scene_misread／reply_vs_aix・dedupe_key は一意
// 2027-01-02 W2（台帳 #1661 ア B・統括役 01/02 12時前「ア（A と B の両方）・12/31 の『足さない』を改める・shadow で3晩見てから #2253 の関所」）:
//   理解の書面 ① 形: 夜の鎖の順に行う手（audit-night-results が組を読む → --lessons-out の json → この台本が下書き → conductor_lessons に shadow）の、
//      下書きを作る手の中の「道を読む」所を直す（分かれ道なし・合流なし）。② 前提: missStages の行の「道 A → B」は exam-miss-stage.classifyMiss の
//      「道 {本質＝ブレインの生の答えの道} → {最終の道}」で、A は正解ではない（前の読みは A を正解・B を答えとして「正解 A を B にした」と書いた）。
//      正解は問題の accept（scripts/brain-exam/spec.json・試験の採点の正解）、答えは最終の道（summarizeMisses の to・前の版の結果は行の B）。
//      例外: 道が正解の回（pathOk・accept に答えがある）＝文の外れ＝道の学びにしない／accept を読めない問題＝正解が分からない＝書かない（取り違えを書かない）。
//   ③ 入れ物: 下書きの行（expected_act＝正解・got_act＝答え）は形を変えない。書かなかった訳を数える（shadowLessonsTally＝見張りが「書いた数 0」の訳を読む）。
//   ④ 言い直し（私の要約）: 「試験の確かな悪化の下書きは、正解の道＝問題の正解、答えの道＝最終の道で書く。道が正解の回と正解の分からない回は書かない。」
export const lessonsFromExamOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}) => (env.CONDUCTOR_LESSONS_FROM_EXAM ?? "").trim().toLowerCase() === "on";
export type MissLite = { id: string; stage?: string; line?: string; perRep?: string[]; essence?: string | null; /** 2027-01-02 W2（#1661 B）: 最終の道（summarizeMisses の to） */ to?: string | null; /** 道が正解の回（summarizeMisses の pathOk） */ pathOk?: boolean | null };
export type ExamResultLite = { label: string; switches: string[]; at: string; worseSure: Array<{ id: string; why?: string }>; missStages: MissLite[] };
export type ShadowLesson = { source: "exam_shadow"; source_conv: null; dedupe_key: string; scene: string; stage: string | null; expected_act: string; got_act: string; miss_kind: "material_missing" | "scene_misread" | "reply_vs_aix"; lesson: string; situation_text: string; is_current: false };
const isAix = (a: string) => /^AIX/.test(a);
/** missStages の行の「道 A → B」（A＝本質＝ブレインの生の答えの道・B＝最終の道。どちらも正解ではない） */
export function routeLineOf(m: MissLite): { essence: string; fin: string } | null {
  const s = [m.line ?? "", ...(m.perRep ?? [])].join("\n");
  const r = /道\s+([^\s・、。]+)\s+→\s+([^\s・、。]+)/.exec(s);
  return r ? { essence: r[1].replace(/[・、。]$/, ""), fin: r[2].replace(/[・、。]$/, "") } : null;
}
/** 書かなかった訳（route＝答えの道が読めない・accept＝正解が分からない・pathOk＝道は正解（文の外れ）・noMiss＝外れの段の記録が無い） */
export type RouteSkip = "route" | "accept" | "pathOk" | "noMiss";
/**
 * 道の向き（2027-01-02 W2・#1661 B で直した）: 正解＝問題の accept の頭・答え＝最終の道（to・無ければ行の B）。
 *   道が正解（pathOk か accept に答えがある）・正解が分からない・答えが読めない時は null と訳
 */
export function routeOf(m: MissLite, accept?: ReadonlyArray<string> | null): { expected: string; got: string } | { skip: RouteSkip } {
  const got = String(m.to ?? routeLineOf(m)?.fin ?? "").trim();
  if (!got || got === "?") return { skip: "route" };
  if (m.pathOk === true) return { skip: "pathOk" };
  const acc = (accept ?? []).map((a) => String(a ?? "").trim()).filter(Boolean);
  if (!acc.length) return { skip: "accept" };
  if (acc.includes(got)) return { skip: "pathOk" };
  return { expected: acc[0], got };
}
const isRoute = (x: ReturnType<typeof routeOf>): x is { expected: string; got: string } => !("skip" in x);
export function missKindOf(expected: string, got: string, m: MissLite): ShadowLesson["miss_kind"] {
  if (isAix(expected) !== isAix(got)) return "reply_vs_aix";
  if (/材料|material/.test([m.line ?? "", ...(m.perRep ?? [])].join(" "))) return "material_missing";
  return "scene_misread";
}
/** 1つの結果の確かな悪化を下書きに（場面は問題の場面・無ければ「-」・正解は acceptOf＝問題の accept・書かなかった訳は tally に足す） */
export function shadowLessonsOf(r: ExamResultLite, sceneOf: (id: string) => string | null, acceptOf?: (id: string) => ReadonlyArray<string> | null, tally?: Partial<Record<RouteSkip, number>>): ShadowLesson[] {
  const out: ShadowLesson[] = [];
  const skip = (k: RouteSkip) => { if (tally) tally[k] = (tally[k] ?? 0) + 1; };
  for (const w of r.worseSure) {
    const m = r.missStages.find((x) => x.id === w.id); if (!m) { skip("noMiss"); continue; }
    const rt = routeOf(m, acceptOf ? acceptOf(w.id) : null); if (!isRoute(rt)) { skip(rt.skip); continue; }
    const sw = r.switches.join("+") || "-";
    const scene = sceneOf(w.id) ?? "-";
    // 組の試験はスイッチが多く、120字で切れて問題の id が消えた＝3本以上は「先頭 ほか N本」
    const swShort = r.switches.length <= 2 ? sw : `${r.switches[0]} ほか${r.switches.length - 1}本`;
    const lesson = `${scene}の番で正解 ${rt.expected} を ${rt.got} にした（${w.id}・${swShort} on・確かな悪化）`;
    out.push({ source: "exam_shadow", source_conv: null, dedupe_key: `exam:${sw}:${w.id}:${rt.expected}>${rt.got}`.slice(0, 200), scene, stage: m.stage ?? null, expected_act: rt.expected, got_act: rt.got,
      miss_kind: missKindOf(rt.expected, rt.got, m), lesson: [...lesson].slice(0, 120).join(""), situation_text: `試験 ${r.label}（${r.at.slice(0, 10)}）${w.why ? `・${w.why}` : ""}`, is_current: false });
  }
  return out;
}
/** 試験の土台の列: スイッチごとの確かな悪化の数と、そのうち学びの下書き（shadow か本物）がある数 */
export function lessonBackOf(results: readonly ExamResultLite[], drafted: ReadonlySet<string>): Record<string, { misses: number; drafted: number }> {
  const out: Record<string, { misses: number; drafted: number }> = {};
  for (const r of results) for (const sw of r.switches) {
    const c = (out[sw] ??= { misses: 0, drafted: 0 });
    for (const w of r.worseSure) { c.misses++; if ([...drafted].some((k) => k.includes(`:${w.id}:`) && k.includes(sw))) c.drafted++; }
  }
  return out;
}
