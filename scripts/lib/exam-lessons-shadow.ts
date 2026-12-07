// scripts/lib/exam-lessons-shadow.ts — 試験で外れた問題を統括の学び（conductor_lessons）の下書きにする（純関数・LLM なし・作業員L）
// 2026-11-29 竹内さん「試験のブレインとブレインはちゃんと連携できているのか」: 試験の外れ（確かな悪化）が本番の統括の学びに返っていない
//   （conductor_lessons は2行で 11/23 から止まっている・#433／#463）。係の結果の missStages（道 A → B・場面・スイッチ）から1行の学びの下書きを作り、
//   毎晩 conductor_lessons に shadow（is_current=false＝本番のブレインは読まない）で書く（CONDUCTOR_LESSONS_FROM_EXAM・既定 off）。
//   読ませるのは、下書きを数晩見てから（統括役の決め）。表の決まり: lesson は120字まで・miss_kind は material_missing／scene_misread／reply_vs_aix・dedupe_key は一意
export const lessonsFromExamOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}) => (env.CONDUCTOR_LESSONS_FROM_EXAM ?? "").trim().toLowerCase() === "on";
export type MissLite = { id: string; stage?: string; line?: string; perRep?: string[]; essence?: string };
export type ExamResultLite = { label: string; switches: string[]; at: string; worseSure: Array<{ id: string; why?: string }>; missStages: MissLite[] };
export type ShadowLesson = { source: "exam_shadow"; source_conv: null; dedupe_key: string; scene: string; stage: string | null; expected_act: string; got_act: string; miss_kind: "material_missing" | "scene_misread" | "reply_vs_aix"; lesson: string; situation_text: string; is_current: false };
const isAix = (a: string) => /^AIX/.test(a);
/** 道の向き（missStages の「道 A → B」・A＝正解の道・B＝答えの道） */
export function routeOf(m: MissLite): { expected: string; got: string } | null {
  const s = [m.line ?? "", ...(m.perRep ?? [])].join("\n");
  const r = /道\s+([^\s・、。]+)\s+→\s+([^\s・、。]+)/.exec(s);
  return r ? { expected: r[1].replace(/[・、。]$/, ""), got: r[2].replace(/[・、。]$/, "") } : null;
}
export function missKindOf(expected: string, got: string, m: MissLite): ShadowLesson["miss_kind"] {
  if (isAix(expected) !== isAix(got)) return "reply_vs_aix";
  if (/材料|material/.test([m.line ?? "", ...(m.perRep ?? [])].join(" "))) return "material_missing";
  return "scene_misread";
}
/** 1つの結果の確かな悪化を下書きに（場面は問題の場面・無ければ「-」） */
export function shadowLessonsOf(r: ExamResultLite, sceneOf: (id: string) => string | null): ShadowLesson[] {
  const out: ShadowLesson[] = [];
  for (const w of r.worseSure) {
    const m = r.missStages.find((x) => x.id === w.id); if (!m) continue;
    const rt = routeOf(m); if (!rt || rt.expected === rt.got) continue;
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
