// app/lib/shadow-stage-gate.ts — 段上げの影の関所（純関数・LLM なし・DB なし・import なし）
//
// 2027-01-01 統括役（台帳 #2183・#2182 の子・KB ef2faeff）: 竹内さん 01/01 0時台「試験はちゃんと質上がるように試験されているのか／
//   土台は整っているのか／質上がる為の仕組はちゃんとできているのか／この点かなり強化する必要がある」。
//   本番の影の比べ（shadow_brain_runs の off_hit／on_hit＝off と on の答えがスタッフの実際の一手と合ったか）は 12/08〜12/29 の 160番・22スイッチで、
//   on で合う番が 増えた 1・減った 29（off 114/160＝71%・on 86/160＝54%）。本番のブレインがスタッフと食い違った 26番（off の下書きに
//   引っ張られていない番）でも 直った 1・壊した 6。それなのに段上げの候補（stage-up-candidates）と試験からの自動の on
//   （audit-night-results --apply）は影の当たりを読んでおらず、影で負けた4本（CHECK_ORDER_GUIDE・UNANSWERED_ASKS_LINE・
//   CONDITION_TIERS_BARE_UNITS が all・PREF_MAP_BRAIN が pct:50）が本番で on になっていた＝試験の「悪化0」を本番の数で確かめずに上げていた。
//   → 段を上げる前に影の当たりを見る。負けている物は上げない。on のまま負けている物は朝の1枚と流れの点検に出す（戻すか測り直すかは人が決める）。
// 決まり:
//   ・数えるのは off_hit と on_hit の両方が付いた行だけ（採点の前の行・off が割れて比べない番は入れない）
//   ・block＝減 ≧ SHADOW_GATE_MIN_LOST かつ 減 > 増 → 上げない（段上げの候補・試験からの自動の on の両方）
//   ・watch＝減 > 増 だが減が SHADOW_GATE_MIN_LOST に届かない → 止めない（1番の揺れで止めすぎない）・on のまま負けの一覧には出す
//   ・ok＝行があり 増 ≧ 減／none＝行が無い（測っていない＝止めない・今まで通り）
//   ・期間: 段上げの判定は直近 SHADOW_GATE_WINDOW_DAYS 日（一部 on の物は off の会話で影が続く＝新しい数で決める・直した後の古い負けで止め続けない）。
//     on のまま負けの一覧は期間を区切らない: 影は「この会話で段が off」の対象だけ回す（brain-shadow.ts shadowCandidates）＝全部 on の物は
//     新しい行が出ない。30日で区切ると負けの証拠が消えて見せかけの0になる（型の帳面 T3）
//   ・⚠ 影は DeepSeek（12/06 竹内さんの決め）・本番は 12/27 から OpenAI＝モデルの違いが混ざる（どちらで測るかは竹内さんの選択待ち・#2182）
//   ・⚠ スタッフは off の下書きを見て送る＝影は off に寄る癖がある。上げない側に倒れる誤りなので関所に使ってよい（上げ過ぎにはならない）

export type ShadowHitRow = { switch_name: string; off_hit: boolean | null; on_hit: boolean | null; created_at?: string | null };
export type ShadowTally = { n: number; gained: number; lost: number; offHits: number; onHits: number; firstAt: string | null; lastAt: string | null };
export type ShadowGateState = "block" | "watch" | "ok" | "none";
export type ShadowGateVerdict = { state: ShadowGateState; tally: ShadowTally; why: string };
export type ShadowOnLost = { name: string; stage: string; state: "block" | "watch"; tally: ShadowTally; why: string };

/** 上げない（block）にする減の下限 */
export const SHADOW_GATE_MIN_LOST = 2;
/** 段上げの判定で見る日数 */
export const SHADOW_GATE_WINDOW_DAYS = 30;

const EMPTY: ShadowTally = { n: 0, gained: 0, lost: 0, offHits: 0, onHits: 0, firstAt: null, lastAt: null };

/** スイッチごとの数え（off_hit と on_hit の両方が真偽の行だけ・sinceMs より前の行は入れない） */
export function shadowTallies(rows: ReadonlyArray<ShadowHitRow>, opts: { sinceMs?: number } = {}): Map<string, ShadowTally> {
  const out = new Map<string, ShadowTally>();
  for (const r of rows) {
    if (typeof r.off_hit !== "boolean" || typeof r.on_hit !== "boolean") continue;
    const name = String(r.switch_name ?? "").trim();
    if (!name) continue;
    const at = r.created_at ? String(r.created_at) : null;
    if (opts.sinceMs != null) { const t = at ? Date.parse(at) : NaN; if (!Number.isFinite(t) || t < opts.sinceMs) continue; }
    const t0 = out.get(name) ?? { ...EMPTY };
    const t = { ...t0, n: t0.n + 1 };
    if (r.off_hit) t.offHits++;
    if (r.on_hit) t.onHits++;
    if (r.on_hit && !r.off_hit) t.gained++;
    if (r.off_hit && !r.on_hit) t.lost++;
    if (at) {
      if (!t.firstAt || Date.parse(at) < Date.parse(t.firstAt)) t.firstAt = at;
      if (!t.lastAt || Date.parse(at) > Date.parse(t.lastAt)) t.lastAt = at;
    }
    out.set(name, t);
  }
  return out;
}

/** ISO → JST の MM/DD（読めなければ ?） */
const jstDay = (iso: string | null): string => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? new Date(t + 9 * 3_600_000).toISOString().slice(5, 10).replace("-", "/") : "?";
};

/** 数えの1語（減・増・番・期間） */
export function shadowTallyText(t: ShadowTally): string {
  const span = t.firstAt && t.lastAt ? `・${jstDay(t.firstAt)}〜${jstDay(t.lastAt)}` : "";
  return `減 ${t.lost}・増 ${t.gained}・${t.n}番（off ${t.offHits}・on ${t.onHits}）${span}`;
}

/** 1つのスイッチの判定 */
export function shadowGateVerdictOf(t: ShadowTally | undefined): ShadowGateVerdict {
  const tally = t ?? { ...EMPTY };
  if (tally.n === 0) return { state: "none", tally, why: "本番の影の行なし（測っていない）" };
  if (tally.lost > tally.gained && tally.lost >= SHADOW_GATE_MIN_LOST) return { state: "block", tally, why: `本番の影で負け（${shadowTallyText(tally)}）` };
  if (tally.lost > tally.gained) return { state: "watch", tally, why: `本番の影で負け気味（${shadowTallyText(tally)}・減が ${SHADOW_GATE_MIN_LOST} に届かない＝止めない）` };
  return { state: "ok", tally, why: `本番の影で負けていない（${shadowTallyText(tally)}）` };
}

/** 段上げ・自動の on で上げない名前と理由（直近 windowDays 日の block だけ） */
export function shadowGateBlocks(rows: ReadonlyArray<ShadowHitRow>, nowMs: number, windowDays: number = SHADOW_GATE_WINDOW_DAYS): Map<string, string> {
  const out = new Map<string, string>();
  for (const [name, t] of shadowTallies(rows, { sinceMs: nowMs - windowDays * 864e5 })) {
    const v = shadowGateVerdictOf(t);
    if (v.state === "block") out.set(name, v.why);
  }
  return out;
}

/** off 以外の段か（空・読めない字は off 扱い＝一覧に出さない） */
export function stageIsOn(stage: string | null | undefined): boolean {
  const s = String(stage ?? "").trim().toLowerCase();
  return !!s && s !== "off";
}

/**
 * on のまま本番の影で負けている物（期間を区切らない・block と watch）。stageOf＝名前→本番の段（rollout_overrides の行・無ければコードの既定）。
 * 並び: block が先・減の多い順・名前順
 */
export function shadowOnLost(rows: ReadonlyArray<ShadowHitRow>, stageOf: ReadonlyMap<string, string>): ShadowOnLost[] {
  const out: ShadowOnLost[] = [];
  for (const [name, t] of shadowTallies(rows)) {
    const stage = stageOf.get(name);
    if (!stageIsOn(stage)) continue;
    const v = shadowGateVerdictOf(t);
    if (v.state === "block" || v.state === "watch") out.push({ name, stage: String(stage).trim(), state: v.state, tally: t, why: v.why });
  }
  out.sort((a, b) => (a.state === b.state ? 0 : a.state === "block" ? -1 : 1) || b.tally.lost - a.tally.lost || a.name.localeCompare(b.name));
  return out;
}

/** 朝の1枚の行（on のまま負け）。無ければ空 */
export function shadowOnLostLines(xs: ReadonlyArray<ShadowOnLost>): string[] {
  if (!xs.length) return [];
  const block = xs.filter((x) => x.state === "block");
  const lines = [`  - ${block.length ? "🔴" : "🟡"} on のまま本番の影で負け: ${block.length}本（ほか負け気味 ${xs.length - block.length}本）｜戻す（off に戻すと影が回り直す）か、測り直すかを決めて台帳 #2183 に書く`];
  for (const x of xs) lines.push(`    - ${x.state === "block" ? "負け" : "負け気味"} ${x.name}（今 ${x.stage}）｜${x.why}`);
  return lines;
}
