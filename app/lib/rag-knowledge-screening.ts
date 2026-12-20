// app/lib/rag-knowledge-screening.ts — ブレインの【関連ナレッジ】（RAG）から、審査の事情の網に当たる行を外す（お客様が審査の事情を一度も書いていない会話だけ）
// 2026-12-12 作業員R3（統括役の頼み・試験の網の null の q175）:
//   q175 は brain_fresh が【関連ナレッジ】の型「[pattern/不安対応] 自己破産告白への具体策返し」で網（借金・滞納・信用）に当たり、
//   試験の歯止めで止まって null になった。お客様は審査の事情を書いていない＝その型は今の会話の材料として要らない。
//   判断の手本の入口（brain-judge-examples の JUDGE_EXAMPLES_SKIP_SCREENING）と同じ形で、ナレッジの行を選ぶ所で外す。
//   お客様が会話のどこかで網に当たる事・審査の不安の語（審査・保証会社・保証人 等）を書いていれば外さない（型は役に立つ）。
//   ナレッジのデータは書き換えない。brain-core は既存の行（ragKnowledge を作る行）の中身だけを変えて呼ぶ。
//   スイッチ RAG_KNOWLEDGE_SKIP_SCREENING（既定 off・段は switch-stage の名簿）。本番で on にすると、外した番の呼び先が Claude→DeepSeek に変わり得る。
import { screeningSensitiveSignal } from "./screening-sensitive";
import { CUSTOMER_SCREENING_CONCERN_RE } from "./line-reply-prompts";

type StagedFn = (name: string, env: Record<string, string | undefined>, d: { kind: "off" }) => boolean;
export function ragKnowledgeSkipScreeningOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  const g = (globalThis as { __switchStagedOn?: StagedFn }).__switchStagedOn;
  const name = "RAG_KNOWLEDGE_SKIP_SCREENING";
  return g ? g(name, env, { kind: "off" }) : (env[name] ?? "").trim().toLowerCase() === "on";
}

export type KnowledgeLike = { title?: string | null; content?: string | null; category?: string | null; conversation_state?: string | null };

/** brain-core の【関連ナレッジ】の1行と同じ切り方（題 40字・中身 1200字）。網はこの形で見る */
export function knowledgeLineForNet(k: KnowledgeLike): string {
  return `- [${k.category ?? "knowledge"}${k.conversation_state ? `/${k.conversation_state}` : ""}] ${(k.title ?? "").replace(/\n/g, " ").slice(0, 40)}: ${(k.content ?? "").replace(/\n/g, " ").slice(0, 1200)}`;
}

/** お客様が審査の話を自分からしたか（網に当たる事情か、審査・保証会社・保証人 等の不安の語＝CUSTOMER_SCREENING_CONCERN_RE）。した会話は外さない
 *  12/12 30日の当て: 網の語だけで線を引くと、お客様が「審査が不安」とだけ書いた会話（スタッフは審査・保証会社の話で返した）5番で型が消えた → 不安の語も足して 0番に */
export function customerRaisedScreening(customerTexts: ReadonlyArray<string | null | undefined>): boolean {
  return customerTexts.some((t) => !!screeningSensitiveSignal(t ?? "") || CUSTOMER_SCREENING_CONCERN_RE.test(t ?? ""));
}

/**
 * 網に当たるナレッジの行を外す（純関数）。off・お客様が網に当たる事を書いている会話は、そのまま返す（並びも変えない）
 * @param customerTexts その会話のお客様の文（今の番まで）
 */
export function dropScreeningKnowledge<T extends KnowledgeLike>(rows: ReadonlyArray<T>, customerTexts: ReadonlyArray<string | null | undefined>, on: boolean): T[] {
  if (!on || customerRaisedScreening(customerTexts)) return [...rows];
  return rows.filter((k) => !screeningSensitiveSignal(knowledgeLineForNet(k)));
}
