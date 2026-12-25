// app/lib/provider-scene-table.ts — 場面ごとの切り替えの表（台帳 #670・作業員L・2026-11-30）
//   竹内さん 11/24「GPT 等を使う時は性質に合わせた使い方を表で徹底し、試験も本番も必ず通す仕組みに」・統括役 11/30 の頼み:
//   ブレイン・書き手を Claude→OpenAI へ場面ごとに段階で寄せる。線を満たした場面だけ・悪化で自動で戻す。
//   ここは決まった計算だけ（純関数・LLM なし・DB なし）。材料は影の比べ（PROVIDER_SHADOW の provider_shadow_logs）と、
//   同じ番の Claude の判断の記録（brain_decision_logs の matched＝スタッフの実際と合ったか）。
//   段の表を本番の振り分けに使うのは別のスイッチ（まだ作らない・既定 off・段階で読む・rollout_overrides）。今は案を出すだけ。
//   申込以降の会話も影で回す（竹内さんの決め: OpenAI は申込以降も可・DeepSeek には渡さない＝影の投げ先は OpenAI だけ）。2026-11-30 作業員L: 決めに合わせてコメントを直した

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
const keyText = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
/** 影の出力（OpenAI の生の答え）からブレインの道を読む。読めなければ null（数えない）
 *  2026-12-26 作業員W1（統括役の頼み・#1765 の後）: AIX の種類は aix の欄を先に読む。action は一手の説明の文で、
 *  16日の影で AIX を選んだ 606件のうち action に種類 0・aix に 492（残り 114 は aix が null）＝action だけ読むと AIX の答えが当たりに数えられなかった。
 *  aix の無い古い形の行は今までどおり action を読む */
export function shadowBrainAnswerOf(output: string | null | undefined): BrainAnswer | null {
  const s = String(output ?? "").trim();
  if (!s) return null;
  const body = s.replace(/^```(?:json)?\s*/i, "").replace(/\s*```\s*$/, "");
  const i = body.indexOf("{"), j = body.lastIndexOf("}");
  if (i < 0 || j <= i) return null;
  try {
    const o = JSON.parse(body.slice(i, j + 1)) as { reply_mode?: unknown; aix?: unknown; action?: unknown };
    const mode = String(o.reply_mode ?? "").trim();
    if (!mode) return null;
    return mode === "aix" ? { mode: "aix", action: keyText(o.aix) ?? keyText(o.action) } : { mode: "reply", action: null };
  } catch { return null; }
}

// ─── 2026-12-26 作業員W1（統括役の頼み）: Claude の判断の出どころで比べを分ける（表に出すだけ・段の計算は変えない）───
//   影は OpenAI の生の答え（決め打ちの前）・Claude は brain_decision_logs の最後の答え（決め打ちの後）＝決め打ちの番は同じ物を比べていない。
//   16日・組 768（直した読み）: 決め打ち n392 Claude 67.1%・OpenAI 25.3%／llm n140 Claude 27.1%・OpenAI 34.3%／なし n236 Claude 93.2%・OpenAI 55.1%
export type ClaudeSource = "決め打ち" | "llm" | "なし";
export const CLAUDE_SOURCES: readonly ClaudeSource[] = ["決め打ち", "llm", "なし"];
/** brain_decision_logs.decision_source を3つに。llm だけが Claude の LLM の答えのまま。
 *  no_aix:…（AIX を外した番の記録・no_aix:llm も LLM の AIX を後で外した番）・llm+…（後の直し）・rule・guard・signal・promise ほかは決め打ち。空は なし */
export function claudeSourceOf(ds: string | null | undefined): ClaudeSource {
  const s = String(ds ?? "").trim();
  if (!s || s === "no_aix:") return "なし";
  return s === "llm" ? "llm" : "決め打ち";
}

/** スタッフの実際（brain_decision_logs の matched・actual_aix_type）。まだ決まっていなければ null */
export function staffTruthOf(r: { matched: boolean | null; actual_aix_type: string | null }): BrainAnswer | null {
  if (r.matched == null) return null;
  return r.actual_aix_type ? { mode: "aix", action: r.actual_aix_type } : { mode: "reply", action: null };
}
const sameRoute = (a: BrainAnswer, b: BrainAnswer) => a.mode === b.mode && (a.mode === "reply" || a.action === b.action);

export type ScenePair = { scene: string; at: string; claudeOk: boolean; openaiOk: boolean; agree: boolean; /** 2026-12-26: Claude の答えの出どころ（ブレインの組だけ） */ source?: ClaudeSource };
/** 1つの番の比べ（影の答え・Claude の答え・スタッフの実際）。どれかが読めなければ null */
export function scenePairOf(i: { scene: string | null; at: string; shadow: BrainAnswer | null; claude: BrainAnswer | null; truth: BrainAnswer | null; source?: ClaudeSource | null }): ScenePair | null {
  if (!i.shadow || !i.claude || !i.truth) return null;
  return { scene: i.scene || "(場面なし)", at: i.at, claudeOk: sameRoute(i.claude, i.truth), openaiOk: sameRoute(i.shadow, i.truth), agree: sameRoute(i.shadow, i.claude), ...(i.source ? { source: i.source } : {}) };
}

export type SceneStat = { scene: string; n: number; claudeRate: number; openaiRate: number; agreeRate: number };
export function sceneStatsOf(pairs: readonly ScenePair[]): SceneStat[] {
  const by = new Map<string, ScenePair[]>();
  for (const p of pairs) by.set(p.scene, [...(by.get(p.scene) ?? []), p]);
  const r = (xs: ScenePair[], f: (p: ScenePair) => boolean) => (xs.length ? xs.filter(f).length / xs.length : 0);
  return [...by].map(([scene, xs]) => ({ scene, n: xs.length, claudeRate: r(xs, (p) => p.claudeOk), openaiRate: r(xs, (p) => p.openaiOk), agreeRate: r(xs, (p) => p.agree) }))
    .sort((a, b) => b.n - a.n || a.scene.localeCompare(b.scene));
}
/** 2026-12-26: 出どころごとの数（sceneStatsOf と同じ形・scene の欄に出どころ・並びは 決め打ち→llm→なし）。出どころの無い組は数えない */
export function sourceStatsOf(pairs: readonly ScenePair[]): SceneStat[] {
  const st = sceneStatsOf(pairs.filter((p) => p.source).map((p) => ({ ...p, scene: String(p.source) })));
  return CLAUDE_SOURCES.flatMap((s) => st.filter((x) => x.scene === s));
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

// ─── 2026-11-30 作業員L（統括役の決め ②）: 書き手の比べ。影の下書きと Claude の下書きを、竹内さんの実送信と同じ読み（judgeTurn）で並べる ───
//   読みは呼ぶ側（scripts/lib/exam-writer-match.matchDraft）で両方に同じ物を当てる（見張りの verdict は窓が違うので使わない）。
export type WriterMatchKind = "as_is" | "same_meaning" | "miss" | "na";
const writerOk = (m: WriterMatchKind) => m === "as_is" || m === "same_meaning";
/** 書き手の1つの番の比べ。どちらかが読めない（na）なら null（数えない）。同じ道＝どちらも合う／どちらも外す */
export function writerScenePairOf(i: { scene: string | null; at: string; claude: WriterMatchKind; openai: WriterMatchKind }): ScenePair | null {
  if (i.claude === "na" || i.openai === "na") return null;
  const c = writerOk(i.claude), o = writerOk(i.openai);
  return { scene: i.scene || "(場面なし)", at: i.at, claudeOk: c, openaiOk: o, agree: c === o };
}

// ─── 置き場所: 新しい表は作らず、今の rollout_overrides に場面ごとの行を持たせる（統括役の決め・列も足さない）───
//   switch_name = PROVIDER_SCENE:<brain|writer>:<場面>・stage = off|pct:10|pct:50|all（rollout.parseStage と同じ形）。
//   rollout-watch は名簿と _STAGE の名前しか見ない＝この行は見張りの対象外（戻すのはこの表の計算だけ）。
export type SceneRoute = "brain" | "writer";
export const sceneSwitchName = (route: SceneRoute, scene: string) => `PROVIDER_SCENE:${route}:${scene}`;
export function sceneOfSwitchName(name: string): { route: SceneRoute; scene: string } | null {
  const m = /^PROVIDER_SCENE:(brain|writer):(.+)$/.exec(name);
  return m ? { route: m[1] as SceneRoute, scene: m[2] } : null;
}
const STAGE_TEXT: Record<SceneStage, string> = { claude: "off", pct10: "pct:10", pct50: "pct:50", openai: "all" };
export const sceneStageText = (s: SceneStage) => STAGE_TEXT[s];
export function sceneStageOfText(t: string | null | undefined): SceneStage {
  const v = String(t ?? "").trim().toLowerCase();
  if (v === "all") return "openai";
  const m = /^pct:(\d+)$/.exec(v);
  if (m) return Number(m[1]) >= 50 ? "pct50" : "pct10";
  return "claude";
}
/** 晩の仕事の決め（純関数）: 戻す物だけ書く（自動）。上げる物は案だけ（朝の1枚に出して竹内さんに聞く・11/29 の竹内さんの決め） */
export function sceneNightPlan(moves: ReadonlyArray<SceneMove & { route: SceneRoute }>): { backs: Array<{ name: string; stage: string; why: string }>; ups: Array<{ name: string; to: SceneStage; why: string }> } {
  const backs: Array<{ name: string; stage: string; why: string }> = [], ups: Array<{ name: string; to: SceneStage; why: string }> = [];
  for (const m of moves) {
    const name = sceneSwitchName(m.route, m.scene);
    if (m.to === "claude" && m.from !== "claude") backs.push({ name, stage: sceneStageText("claude"), why: m.why });
    else if (SCENE_STAGES.indexOf(m.to) > SCENE_STAGES.indexOf(m.from)) ups.push({ name, to: m.to, why: m.why });
  }
  return { backs, ups };
}
/** 朝の1枚の1行 */
export function sceneMorningLine(o: { pairsBrain: number; pairsWriter: number; ups: ReadonlyArray<{ name: string; to: SceneStage }>; backs: ReadonlyArray<{ name: string }>; wrote: boolean }): string {
  const head = `- 場面ごとの切り替えの表（#670・影の比べ ブレイン ${o.pairsBrain}・書き手 ${o.pairsWriter}）`;
  if (!o.ups.length && !o.backs.length) return `${head}: 動かす場面なし`;
  const up = o.ups.length ? `上げる案（竹内さんに聞く）: ${o.ups.map((u) => `${u.name.replace(/^PROVIDER_SCENE:/, "")}→${u.to}`).join("・")}` : "";
  const bk = o.backs.length ? `${o.wrote ? "戻した" : "戻す案"}: ${o.backs.map((b) => b.name.replace(/^PROVIDER_SCENE:/, "")).join("・")}` : "";
  return `${head}: ${[up, bk].filter(Boolean).join("／")}`;
}
