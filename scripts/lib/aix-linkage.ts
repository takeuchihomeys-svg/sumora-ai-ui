// scripts/lib/aix-linkage.ts — AIX の連携の地図（AIX の番ごとに、ブレイン→統括の指示書→AIX の統括→竹内さんの一手 を並べ、どこで食い違ったかを決まった計算で分ける）
//   作業員A・2026-12-01・統括役の頼み（竹内さん「AIX とも連携強化・ブレイン強化の仕組みを徹底・細分化」）。純関数・LLM なし・DB なし・記録だけ。
//   段: ①ブレインの判断（道の code・AIX の種類）②統括の指示書（next.form＝返信／AIX／組・重点 focus）③AIX の統括（aix_desk の pick・ran）
//       ④AIX の文の書き手（aix-template-generate）は試験の写しの番が別＝ここでは数えず、exam-aix-text の結果を別に並べる（aixTextTally）
//       ⑤竹内さん本人の一手（試験の正解の最初の一手）
//   外れの分け（最初に食い違った段）:
//     ブレイン→: AIX の番を返信にした（統括は AIX と読んだ＝統括→ブレインで落ちた／統括も返信と読んだ＝統括の重点）・返信の番を AIX にした・AIX の種類違い
//     AIX の統括→: 種類違いの番で AIX の統括は合っていた（直す口が shadow＝届いていない）／AIX の統括も外れ／AIX の統括が動いていない
//   隣り合う AIX の組（#688 aix-pair-boundary）に当たる種類違いは「境目」と印を付ける
import { AIX_PAIRS } from "./aix-pair-boundary";

/** 道の code から AIX の種類（AIX:x・2段:check 等）。AIX でなければ null */
export function aixOfCode(code: string | null | undefined): string | null {
  const c = String(code ?? "");
  const m = c.match(/^(?:aix|AIX):([a-z_]+)/); if (m) return m[1];
  if (/^2段:check/.test(c)) return "property_check_result";
  if (/^2段:pickup/.test(c)) return "property_send";
  if (/^2段:estimate/.test(c)) return "estimate_sheet";
  return null;
}
/** 2択（「2択（AIX:x｜2段:check）」）の選択肢ごとの AIX の種類（2択でなければ null）。2026-12-01: 2択を返信と数えていた数え違いを直す */
export function choiceAixesOf(code: string | null | undefined): string[] | null {
  const m = String(code ?? "").match(/^2択[（(](.+)[）)]$/);
  if (!m) return null;
  return m[1].split(/[｜|]/).map((x) => aixOfCode(x.trim().replace(/\/.*$/, ""))).filter((x): x is string => !!x);
}
export type AixLinkTurn = {
  id: string;
  /** ⑤ 竹内さん本人の最初の一手（正解の最初） */
  takeuchi: string;
  /** ① ブレインの道の code */
  brainCode: string | null;
  /** ② 統括の指示書の形（reply／aix／combo・無ければ null） */
  briefForm?: string | null;
  focus?: string | null;
  /** ③ AIX の統括の pick（"aix_type" か "aix_type|picker"・無ければ null）・動いたか */
  deskPick?: string | null; deskRan?: boolean;
};
export type AixLinkStage = "一致" | "ブレイン→AIX の番を返信に（統括は AIX と読んだ）" | "ブレイン→AIX の番を返信に（統括も返信と読んだ）" | "ブレイン→AIX の番を返信に（統括の読みなし）"
  | "ブレイン→返信の番を AIX に" | "ブレイン→2択（竹内さんの一手を含む）" | "ブレイン→2択（竹内さんの一手を含まない）" | "AIX の種類違い→AIX の統括は合っていた（直す口に届いていない）" | "AIX の種類違い→AIX の統括も外れ" | "AIX の種類違い→AIX の統括が動いていない" | "AIX の番でない";
export type AixLinkVerdict = { id: string; stage: AixLinkStage; takeuchiAix: string | null; brainAix: string | null; deskAix: string | null; pair: string | null };

const pairOf = (a: string | null, b: string | null): string | null => {
  if (!a || !b) return null;
  const p = AIX_PAIRS.find((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a));
  return p ? p.id : null;
};

export function aixLinkOf(t: AixLinkTurn): AixLinkVerdict {
  const tk = aixOfCode(t.takeuchi), choices = choiceAixesOf(t.brainCode);
  const br = choices ? (choices[0] ?? null) : aixOfCode(t.brainCode);
  const desk = t.deskPick ? String(t.deskPick).split("|")[0] : null;
  const base = { id: t.id, takeuchiAix: tk, brainAix: br, deskAix: desk, pair: pairOf(tk, br) };
  // 2択の番: ブレインは AIX を候補に出した（決めきらなかった）。竹内さんの一手が候補にあるか
  if (choices && tk) return { ...base, stage: choices.includes(tk) ? "ブレイン→2択（竹内さんの一手を含む）" : "ブレイン→2択（竹内さんの一手を含まない）" };
  if (!tk && !br) return { ...base, stage: "AIX の番でない" };
  if (!tk && br) return { ...base, stage: "ブレイン→返信の番を AIX に" };
  if (tk && !br) {
    const f = t.briefForm ?? null;
    return { ...base, stage: f === "aix" || f === "combo" ? "ブレイン→AIX の番を返信に（統括は AIX と読んだ）" : f === "reply" ? "ブレイン→AIX の番を返信に（統括も返信と読んだ）" : "ブレイン→AIX の番を返信に（統括の読みなし）" };
  }
  if (tk === br) return { ...base, stage: "一致" };
  if (!t.deskRan || !desk) return { ...base, stage: "AIX の種類違い→AIX の統括が動いていない" };
  return { ...base, stage: desk === tk ? "AIX の種類違い→AIX の統括は合っていた（直す口に届いていない）" : "AIX の種類違い→AIX の統括も外れ" };
}

export type AixLinkTally = { n: number; aixTurns: number; agree: number; byStage: Record<string, number>; byPair: Record<string, number>; examples: Record<string, string[]> };
export function aixLinkTally(vs: readonly AixLinkVerdict[], maxEx = 6): AixLinkTally {
  const t: AixLinkTally = { n: vs.length, aixTurns: 0, agree: 0, byStage: {}, byPair: {}, examples: {} };
  for (const v of vs) {
    if (v.takeuchiAix) { t.aixTurns++; if (v.stage === "一致") t.agree++; }
    if (v.stage === "AIX の番でない") continue;
    t.byStage[v.stage] = (t.byStage[v.stage] ?? 0) + 1;
    if (v.pair && v.stage !== "一致") t.byPair[v.pair] = (t.byPair[v.pair] ?? 0) + 1;
    if (v.stage !== "一致") { const ex = (t.examples[v.stage] ??= []); if (ex.length < maxEx) ex.push(v.id); }
  }
  return t;
}

/** gap-intake へ流す穴（層 aix_link・段ごとに1つ）。L の Gap の形（cause は近い物）に合わせ、層は欄 layer に持つ */
export function aixLinkGapsOf(t: AixLinkTally, nowIso: string): Array<{ source: "found_gap"; layer: "aix_link"; foundation: string; scene: null; station: null; cause: "material" | "misread" | "aix_turn_as_reply"; what: string; count: number; convs: string[]; examIds: string[]; firstSeen: string; lastSeen: string }> {
  const causeOf = (s: string): "material" | "misread" | "aix_turn_as_reply" => (/AIX の番を返信に/.test(s) ? "aix_turn_as_reply" : /届いていない|動いていない/.test(s) ? "material" : "misread");
  return Object.entries(t.byStage).filter(([s]) => s !== "一致").map(([s, n]) => ({
    source: "found_gap" as const, layer: "aix_link" as const, foundation: "n.asks", scene: null, station: null, cause: causeOf(s),
    what: `AIX の連携: ${s}`.slice(0, 30), count: n, convs: [], examIds: t.examples[s] ?? [], firstSeen: nowIso, lastSeen: nowIso,
  }));
}

/** 今の AIX の土台が持っていない段（新しい土台の案）: 段ごとに記録が無い番の割合が大きい物 */
export function aixFoundationGapsOf(turns: readonly AixLinkTurn[]): string[] {
  const aix = turns.filter((t) => aixOfCode(t.takeuchi));
  if (!aix.length) return [];
  const out: string[] = [];
  const noBrief = aix.filter((t) => !t.briefForm).length, noDesk = aix.filter((t) => !t.deskRan).length;
  if (noBrief / aix.length >= 0.3) out.push(`統括の指示書の形（next.form）が AIX の番の ${Math.round((noBrief / aix.length) * 100)}% で無い＝統括が AIX の番を読んだかの記録の土台が要る`);
  if (noDesk / aix.length >= 0.3) out.push(`AIX の統括（aix_desk）が AIX の番の ${Math.round((noDesk / aix.length) * 100)}% で動いていない＝ブレインが AIX と決めた番だけ動く作り。ブレインが返信にした AIX の番を AIX の統括が見る土台が無い`);
  out.push("AIX の文の書き手（aix-template-generate）がブレインの重点・統括の指示書を受け取ったかの印が無い（書き手の印の口 d540dfab5 は AIX の文の段の8つの部品だけ）＝重点・指示書を受け取った時の印（aix_brief_received 等）を足す土台");
  return out;
}
