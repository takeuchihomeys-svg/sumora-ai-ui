// scripts/lib/exam-net-gate.ts — 積む前の関所（審査の事情の網）: 場面の会話の文が網に当たる問題を、お金を使う前に数える（LLM なし・DB なし）
//
// 2026-12-24 作業員W2（台帳 #1669 ②・統括役「材料が読めるか、Claude に行く問題がどれだけあるかを、お金を使う前に数えて、足りなければ $0 で止める形に」）:
//   審査の事情の網（app/lib/screening-sensitive.ts）に当たる文は、本番の決め（竹内さん: DeepSeek には網を必ず残す）で Claude に回る。
//   試験の既定（LLM_TEST_MODE=deepseek-all）では Claude に行く呼び出しはテストの歯止めで止まる＝ブレインが null・下書きが「生成に失敗」になり、
//   その回は比べに使えない。12/23 の晩の本物の外れの表は 132問のうち場面の文が網に当たる 15（借金 9・国籍 3・職業 2・他人の名義 1）・全問 595 のうち 68。
//   ここでは場面の会話の文とお客様の今の文（伏せた後＝exam-screening-mask を通した後）だけを見る。決まった文（プロンプトの見出し）や RAG の文が
//   網に当たる分（12/23 は on の null 20 のうち 10）は流す前には数えられない＝流した後の歯止めの数（llm-test-harness）で見る。
//   止める: 測れる問題が 0、または 10問以上で測れる問題が半分に届かない時だけ（最後の Claude の回・EXAM_NET_GATE=off は止めない）。shadow＝数えて書くだけ
import { screeningSensitiveSignal, type ScreeningSensitiveHit } from "../../app/lib/screening-sensitive";

export type NetProblem = { id: string; context?: ReadonlyArray<{ t?: string | null } | null> | null; customer?: string | null };
export type NetHit = { id: string; category: string };

/** 場面の会話の文とお客様の今の文が網に当たる問題（id と区分だけ・本文は返さない） */
export function sceneNetHits(ps: readonly NetProblem[], signal: (t: string) => ScreeningSensitiveHit | null = screeningSensitiveSignal): NetHit[] {
  const out: NetHit[] = [];
  for (const p of ps) {
    const texts = [...(p.context ?? []).map((c) => String(c?.t ?? "")), String(p.customer ?? "")];
    for (const t of texts) {
      if (!t.trim()) continue;
      const h = signal(t);
      if (h) { out.push({ id: p.id, category: h.category }); break; }
    }
  }
  return out;
}

export const NET_GATE_MIN_TOTAL = 10;
export const NET_GATE_MIN_RATIO = 0.5;
export type NetGate = { hold: boolean; measurable: number; line: string };

/**
 * 止めるか（純）。finalClaude＝最後の Claude の回（網に当たっても Claude で答える＝止めない）。
 *   2026-12-25 作業員W2（#1680・KB 061d883d）: spareProblems＝OpenAI の余りの道（EXAM_OPENAI_SPARE）で測れる見込みの網に当たる問題の数（関所 exam-openai-spare の回数から）。
 *   その分は測れる問題に数える（無ければ今まで通り）
 *   2026-12-25 作業員W2（#1707・統括役「流す前に測れない問題（材料の欠け #1698・審査の事情）を費用0で数えて線より下なら積まない」）: materialGap＝材料が欠ける見込みの問題の id
 *   （写しの日に一度も流れておらず、下ごしらえ（EXAM_NEAR_PREP）もしない＝鍵が要る読みの控えが無い＝比べに使えない）。網の問題と重ねて1問1回で数える（両方に当たる問題は1つ）。
 *   線は同じ（測れる問題が 0、または 10問以上で半分に届かない）。OpenAI の余りが救うのは網の問題だけ。brain-exam は今まで通り渡さない（材料の関所は係が流す直前に見る）
 */
export function decideNetGate(i: { total: number; hits: readonly NetHit[]; finalClaude: boolean; env?: Record<string, string | undefined>; force?: boolean; spareProblems?: number; materialGap?: readonly string[] }): NetGate {
  const env = i.env ?? {};
  const sw = (env.EXAM_NET_GATE ?? "").trim().toLowerCase();
  const netIds = new Set(i.hits.map((h) => h.id));
  const n = netIds.size;
  const gap = [...new Set(i.materialGap ?? [])];
  const gapOnly = gap.filter((id) => !netIds.has(id)).length;
  const covered = Math.min(n, Math.max(0, Math.floor(i.spareProblems ?? 0)));
  const measurable = Math.max(0, i.total - n - gapOnly + covered);
  if (sw === "off" || i.total <= 0) return { hold: false, measurable, line: "" };
  const cat: Record<string, number> = {};
  for (const h of i.hits) cat[h.category] = (cat[h.category] ?? 0) + 1;
  const ids = [...new Set(i.hits.map((h) => h.id))];
  const head = `審査の事情の網（場面の文・伏せた後）: ${i.total}問のうち当たる ${n}${n ? `（${Object.entries(cat).map(([k, v]) => `${k} ${v}`).join("・")}・${ids.slice(0, 20).join(",")}${ids.length > 20 ? ` ほか ${ids.length - 20}` : ""}）` : ""}${gap.length ? `・材料が欠ける見込み ${gap.length}（写しの日に流れておらず下ごしらえもしない・${gap.slice(0, 10).join(",")}${gap.length > 10 ? ` ほか ${gap.length - 10}` : ""}）` : ""}・測れる ${measurable}${covered ? `（うち OpenAI の余りで測る見込み ${covered}）` : ""}`;
  if (i.finalClaude) return { hold: false, measurable, line: `${head}（最後の Claude の回＝網に当たっても Claude で答える）` };
  if (!n && !gap.length) return { hold: false, measurable, line: head };
  const ratio = Number(env.EXAM_NET_GATE_RATIO ?? "");
  const r = ratio > 0 && ratio <= 1 ? ratio : NET_GATE_MIN_RATIO;
  const few = measurable === 0 || (i.total >= NET_GATE_MIN_TOTAL && measurable / i.total < r);
  const tail = "（当たる問題は deepseek-all だとブレインが止まる＝比べに使えない・Claude に回すのは LLM_TEST_FINAL_CLAUDE=1 の回）";
  if (!few) return { hold: false, measurable, line: `${head}${tail}` };
  if (sw === "shadow") return { hold: false, measurable, line: `${head}＝本当なら止める（EXAM_NET_GATE=shadow・流す）` };
  if (i.force) return { hold: false, measurable, line: `${head}＝止める所だが EXAM_NET_GATE_FORCE=1 で流す` };
  return { hold: true, measurable, line: `${head}＝流さない（$0・測れる問題が足りない${tail}）` };
}
