// scripts/lib/st2-llm.ts — 第2の竹内の台本が LLM を呼ぶ共通の1か所（台帳 #1639・統括役 01/01 02:4x「関所は ③ の中だけでなく、
//   第2の竹内の台本が LLM を呼ぶ共通の1か所に置いてください…どの台本からも、関所を通らずに DeepSeek へ行けない形にしてください」）
//
//   2027-01-01 作業員W2。第2の竹内の番（お客様の会話の番）を送る台本は、LLM をここの st2Send だけで呼ぶ。
//   試験 scripts/lib/__tests__/st2-send-gate.test.ts が、第2の竹内の番を扱う台本（st2-*.ts と st2 の部品を読む台本）に DeepSeek の直の呼び出しが無い事を見る。
//   順（どれも送る前・LLM は最後の1つだけ）:
//     1. 送り先をモデルの名前で決める（分からない名前＝止める）
//     2. 番ごとの関所（st2-send-gate.gateSt2Job: この番が出せない＝呼ばない・手本は出せない物だけ抜く）
//     3. 先を見ない門（st2-move-predict.assertPriorOnly: 手本はこの番より前の記録だけ・#1639 ア の条件1）
//     4. 文を組む（台本の render に、関所を通った手本だけを渡す）
//     5. 送る文の関所（st2-send-gate.st2TextBlockReason: system と user そのものをもう一度見る。render が関所の前の手本を使っても、ここで止まる）
//     6. 送る（送り先の道。DeepSeek＝callDeepSeekRead・OpenAI＝③ で足す・道が無い送り先＝止める）
//   --dry の見込みは st2Plan（1〜5 だけ）を使う＝見込みと本番で同じ物を数える
import { assertPriorOnly } from "./st2-move-predict";
import { gateSt2Job, st2ProviderOf, st2TextBlockReason, type St2GateDrop, type St2GateMask, type St2GateTurn, type St2Provider } from "./st2-send-gate";

export type St2SendReq<T> = { system: string; user: string; model: string; maxTokens: number; timeoutMs: number; action: string; parse: (text: string) => T | null };
/** 送り先の道（関所を通った文だけを受け取る） */
export type St2Transport = <T>(r: St2SendReq<T>) => Promise<T | null>;
export type St2Transports = Partial<Record<St2Provider, St2Transport>>;

/** 本物の道。呼ぶ時に読み込む（--dry と試験では読まない）。OpenAI の道は ③ で足す（それまでは OpenAI のモデルを渡すと止まる） */
export const ST2_REAL_TRANSPORTS: St2Transports = {
  deepseek: async <T>(r: St2SendReq<T>): Promise<T | null> => {
    const { callDeepSeekRead } = await import("../../app/lib/vision-alt-provider");
    const out = await callDeepSeekRead(r.system, r.user, { model: r.model, maxTokens: r.maxTokens, timeoutMs: r.timeoutMs, action: r.action }, r.parse);
    return out.value;
  },
};

export type St2PlanIn<P> = { model: string; system: string; render: (p: P, ex: ReadonlyArray<P>) => string; mask: St2GateMask };
export type St2Plan<P> =
  | { status: "ready"; to: St2Provider; user: string; ex: P[]; dropped: St2GateDrop[] }
  | { status: "blocked"; to: St2Provider; why: string; dropped: St2GateDrop[] };

/** 送る前の全部（送り先・番の関所・先を見ない門・文を組む・送る文の関所）。LLM は呼ばない */
export function st2Plan<P extends St2GateTurn & { at: string }>(job: { p: P; ex: ReadonlyArray<P> }, o: St2PlanIn<P>): St2Plan<P> {
  const to = st2ProviderOf(o.model);
  if (!to) throw new Error(`送り先の分からないモデル: ${o.model}（第2の竹内の関所は deepseek-* と gpt-* だけを通す）`);
  const g = gateSt2Job(job, to, o.mask);
  if (!g.send) return { status: "blocked", to, why: g.why, dropped: g.dropped };
  assertPriorOnly(g.p, g.ex.map((e) => ({ at: e.at, id: e.id })));
  const user = o.render(g.p, g.ex);
  const tw = st2TextBlockReason(o.system, to) ?? st2TextBlockReason(user, to);
  if (tw) return { status: "blocked", to, why: tw, dropped: [...g.dropped, { id: g.p.id, role: "この番", why: tw }] };
  return { status: "ready", to, user, ex: g.ex, dropped: g.dropped };
}

export type St2SendOut<T, P> =
  | { status: "sent"; to: St2Provider; value: T | null; ex: P[]; dropped: St2GateDrop[] }
  | { status: "blocked"; to: St2Provider; why: string; dropped: St2GateDrop[] };

/** 第2の竹内の番を LLM に送る唯一の口。関所で止まった時は送らずに訳を返す */
export async function st2Send<P extends St2GateTurn & { at: string }, T>(
  job: { p: P; ex: ReadonlyArray<P> },
  o: St2PlanIn<P> & { parse: (text: string) => T | null; maxTokens: number; timeoutMs: number; action: string },
  transports: St2Transports = ST2_REAL_TRANSPORTS,
): Promise<St2SendOut<T, P>> {
  const plan = st2Plan(job, o);
  if (plan.status === "blocked") return plan;
  const tr = transports[plan.to];
  if (!tr) throw new Error(`第2の竹内の ${plan.to} の道がまだ無い（OpenAI の道は ③ で足す）`);
  const value = await tr<T>({ system: o.system, user: plan.user, model: o.model, maxTokens: o.maxTokens, timeoutMs: o.timeoutMs, action: o.action, parse: o.parse });
  return { status: "sent", to: plan.to, value, ex: plan.ex, dropped: plan.dropped };
}
