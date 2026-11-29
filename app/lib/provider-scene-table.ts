// app/lib/provider-scene-table.ts — 場面ごとの切り替えの表（台帳 #670・作業員L・2026-11-30）
//   竹内さん 11/24「GPT 等を使う時は性質に合わせた使い方を表で徹底し、試験も本番も必ず通す仕組みに」・統括役 11/30 の頼み:
//   ブレイン・書き手を Claude→OpenAI へ場面ごとに段階で寄せる。線を満たした場面だけ・悪化で自動で戻す。
//   ここは決まった計算だけ（純関数・LLM なし・DB なし）。材料は影の比べ（PROVIDER_SHADOW の provider_shadow_logs）と、
//   同じ番の Claude の判断の記録（brain_decision_logs の matched＝スタッフの実際と合ったか）。
//   段の表を本番の振り分けに使うのは別のスイッチ（まだ作らない・既定 off・段階で読む・rollout_overrides）。今は案を出すだけ。
//   申込以降の会話は影でも回さない（provider-shadow の止め）＝ここにも入らない。

/** 場面の段（上ほど OpenAI に多く回す） */
export const SCENE_STAGES = ["claude", "pct10", "pct50", "openai"] as const;
export type SceneStage = (typeof SCENE_STAGES)[number];

/** 線（統括役が決めるまでの仮の値・変える時はここだけ） */
export const SCENE_LINE = {
  /** 段を上げるのに要る、前の変更より後の比べの数 */
  minN: 30,
  /** OpenAI の合う率が Claude の合う率からこれ以上下がっていない（0.02＝2点） */
  maxDrop: 0.02,
  /** 2つの答えが同じ道の率（低いと、合う率が同じでも別の番で外している） */
  minAgree: 0.85,
  /** 戻す: 前の変更より後に、OpenAI の合う率が Claude からこれ以上下がった（数は backMinN 以上） */
  backDrop: 0.05,
  backMinN: 10,
} as const;

export type BrainAnswer = { mode: "aix" | "reply"; action: string | null };
/** 影の出力（OpenAI の生の答え）からブレインの道を読む。読めなければ null（数えない） */
export function shadowBrainAnswerOf(output: string | null | undefined): BrainAnswer | null {
  const s = String(output ?? "").trim();
  if (!s) return null;
  const body = s.replace(/^```(?:json)?\s*/i, "").replace(/\s*```\s*$/, "");
  const i = body.indexOf("{"), j = body.lastIndexOf("}");
  if (i < 0 || j <= i) return null;
  try {
    const o = JSON.parse(body.slice(i, j + 1)) as { reply_mode?: unknown; action?: unknown };
    const mode = String(o.reply_mode ?? "").trim();
    if (!mode) return null;
    return mode === "aix" ? { mode: "aix", action: typeof o.action === "string" && o.action.trim() ? o.action.trim() : null } : { mode: "reply", action: null };
  } catch { return null; }
}

/** スタッフの実際（brain_decision_logs の matched・actual_aix_type）。まだ決まっていなければ null */
export function staffTruthOf(r: { matched: boolean | null; actual_aix_type: string | null }): BrainAnswer | null {
  if (r.matched == null) return null;
  return r.actual_aix_type ? { mode: "aix", action: r.actual_aix_type } : { mode: "reply", action: null };
}
const sameRoute = (a: BrainAnswer, b: BrainAnswer) => a.mode === b.mode && (a.mode === "reply" || a.action === b.action);

export type ScenePair = { scene: string; at: string; claudeOk: boolean; openaiOk: boolean; agree: boolean };
/** 1つの番の比べ（影の答え・Claude の答え・スタッフの実際）。どれかが読めなければ null */
export function scenePairOf(i: { scene: string | null; at: string; shadow: BrainAnswer | null; claude: BrainAnswer | null; truth: BrainAnswer | null }): ScenePair | null {
  if (!i.shadow || !i.claude || !i.truth) return null;
  return { scene: i.scene || "(場面なし)", at: i.at, claudeOk: sameRoute(i.claude, i.truth), openaiOk: sameRoute(i.shadow, i.truth), agree: sameRoute(i.shadow, i.claude) };
}

export type SceneStat = { scene: string; n: number; claudeRate: number; openaiRate: number; agreeRate: number };
export function sceneStatsOf(pairs: readonly ScenePair[]): SceneStat[] {
  const by = new Map<string, ScenePair[]>();
  for (const p of pairs) by.set(p.scene, [...(by.get(p.scene) ?? []), p]);
  const r = (xs: ScenePair[], f: (p: ScenePair) => boolean) => (xs.length ? xs.filter(f).length / xs.length : 0);
  return [...by].map(([scene, xs]) => ({ scene, n: xs.length, claudeRate: r(xs, (p) => p.claudeOk), openaiRate: r(xs, (p) => p.openaiOk), agreeRate: r(xs, (p) => p.agree) }))
    .sort((a, b) => b.n - a.n || a.scene.localeCompare(b.scene));
}

export type SceneMove = { scene: string; from: SceneStage; to: SceneStage; why: string; stat: SceneStat };
/** 次の段（純関数）。stat は前の変更より後の比べだけで数えた物を渡す。上げるのは1段ずつ・戻す時は claude まで */
export function nextSceneStage(stat: SceneStat, cur: SceneStage, line = SCENE_LINE): SceneMove {
  const k = SCENE_STAGES.indexOf(cur);
  const drop = stat.claudeRate - stat.openaiRate;
  const pt = (x: number) => `${Math.round(x * 100)}%`;
  const base = `比べ ${stat.n}・Claude ${pt(stat.claudeRate)}・OpenAI ${pt(stat.openaiRate)}・同じ道 ${pt(stat.agreeRate)}`;
  if (cur !== "claude" && stat.n >= line.backMinN && drop > line.backDrop) return { scene: stat.scene, from: cur, to: "claude", why: `戻す（OpenAI が ${pt(drop)} 下がった・${base}）`, stat };
  if (stat.n < line.minN) return { scene: stat.scene, from: cur, to: cur, why: `数が足りない（${line.minN} まで・${base}）`, stat };
  if (drop > line.maxDrop) return { scene: stat.scene, from: cur, to: cur, why: `線に届かない（OpenAI が ${pt(drop)} 下・${base}）`, stat };
  if (stat.agreeRate < line.minAgree) return { scene: stat.scene, from: cur, to: cur, why: `線に届かない（同じ道が ${pt(line.minAgree)} 未満・${base}）`, stat };
  if (k >= SCENE_STAGES.length - 1) return { scene: stat.scene, from: cur, to: cur, why: `もう一番上（${base}）`, stat };
  return { scene: stat.scene, from: cur, to: SCENE_STAGES[k + 1], why: `1段上げる（線を満たした・${base}）`, stat };
}
