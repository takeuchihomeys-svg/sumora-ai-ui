// scripts/lib/exam-step-times.ts — 試験の時だけ、ブレインの段の印（{"tag":"brain:..."}）に経過時間を付け、止まった時にどの段の後で待っているかを出す
//
// 2026-12-03 作業員A（統括役の頼み・a-acksearch-1202-p2 が 8回 40分で切れ・止まる await が時刻の無いログから決められなかった）:
//   brain-core には何も足さない（制御の流れの上限）。試験の台本（brain-exam）の中で console.log を包み、
//   ①段の印の行の頭に「+経過秒・前の印からの秒」を付ける ②60秒ごとに、会話ごとの最後の印と、そこから経った秒・待っている物の種類（ソケット・タイマー等）を1行出す。
//   これで「どの印の後・何を待って」止まったかが分かる。スイッチ EXAM_STEP_TIMES（既定 off・on の時だけ包む）。本番のコードには入らない（scripts の中だけ）。

type Env = Record<string, string | undefined>;
export const examStepTimesOn = (env: Env = process.env) => (env.EXAM_STEP_TIMES ?? "").trim().toLowerCase() === "on";

export type StepState = { t0: number; last: Map<string, { tag: string; at: number }>; prevAt: number };

/** 1行が段の印なら {tag, conv} を返す（JSON の行だけ・壊れた行は null） */
export function stepOf(line: string): { tag: string; conv: string } | null {
  if (!line.startsWith("{") || !line.includes('"tag"')) return null;
  try {
    const o = JSON.parse(line) as { tag?: unknown; conversationId?: unknown };
    if (typeof o.tag !== "string") return null;
    return { tag: o.tag, conv: typeof o.conversationId === "string" ? o.conversationId.slice(0, 8) : "-" };
  } catch { return null; }
}

/** 印の行に付ける頭（+経過秒 Δ前の印からの秒） */
export function stampOf(st: StepState, now: number): string {
  const s = `[+${((now - st.t0) / 1000).toFixed(1)}s Δ${((now - st.prevAt) / 1000).toFixed(1)}s]`;
  st.prevAt = now;
  return s;
}

/** 心拍の1行（会話ごとの最後の印と経った秒・待っている物の種類） */
export function heartbeatLine(st: StepState, now: number, handles: ReadonlyArray<string>): string {
  const lanes = [...st.last].map(([c, v]) => `${c}:${v.tag}(${Math.round((now - v.at) / 1000)}s前)`).join(" ");
  const kinds = new Map<string, number>();
  for (const h of handles) kinds.set(h, (kinds.get(h) ?? 0) + 1);
  return `[step-times +${Math.round((now - st.t0) / 1000)}s] 最後の印: ${lanes || "-"}｜待っている物: ${[...kinds].map(([k, n]) => `${k}×${n}`).join(" ") || "-"}`;
}

/** console.log を包んで心拍を始める（off の時は何もしない）。戻り値で止める */
export function installStepTimes(env: Env = process.env): () => void {
  if (!examStepTimesOn(env)) return () => {};
  const st: StepState = { t0: Date.now(), last: new Map(), prevAt: Date.now() };
  const orig = console.log; // 止める時はこの物そのものに戻す（bind した写しにしない）
  const out = (...a: unknown[]) => orig.apply(console, a as []);
  console.log = (...args: unknown[]) => {
    const first = args[0];
    if (typeof first === "string") {
      const s = stepOf(first);
      if (s) { const now = Date.now(); st.last.set(s.conv, { tag: s.tag, at: now }); out(`${stampOf(st, now)} ${first}`, ...args.slice(1)); return; }
    }
    out(...args);
  };
  const handles = (): string[] => {
    try { return ((process as unknown as { _getActiveHandles?: () => unknown[] })._getActiveHandles?.() ?? []).map((h) => (h as { constructor?: { name?: string } })?.constructor?.name ?? "?"); } catch { return []; }
  };
  const timer = setInterval(() => out(heartbeatLine(st, Date.now(), handles())), Number(env.EXAM_STEP_TIMES_EVERY_MS ?? 60_000));
  timer.unref?.();
  return () => { clearInterval(timer); console.log = orig; };
}
