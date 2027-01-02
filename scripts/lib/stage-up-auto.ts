// scripts/lib/stage-up-auto.ts — 一部に出したスイッチを本番の数で1段ずつ自動で上げる（pct:10→pct:50→all）の一覧（純関数・LLM 0・DB 0）
//
// 竹内さん 01/01 20時台の決め a172936d「一部（pct:10）に出したスイッチは、本番の数で 50%→全部 と自動で1段ずつ上げる
//   （戻し0・悪化の印なし・同じ段で1日以上・悪化したら自動で戻す係が本番で on の時だけ）」。統括役 01/02「今日は dry の一覧まで（段の表は書き換えない）」。
// 実物（01/02 のコードと本番 DB）:
//   ・候補は毎朝 app/lib/stage-up-candidates.ts が出す（12/11 からの運用の決まり）が、上げるのは統括役の手（段の表の書き手は統括役が 300行超・自動は1行・12/12 に17本の上げ漏れ）。
//   ・戻す係 rollout-watch は段の表 ROLLOUT_WATCH_APPLY（01/01 から）で、quality_daily watch:rollout の detail.mode に on／dry を毎晩書く。
// 理解の書面（私の要約）:
//   ①形: 分かれ道の並び。候補（stage-up-candidates が決めた物）→ 名ごとの関所（yuma は人の手のまま／悪化の印／1日1段）→ 上げる一覧と上げない訳 → 前提（見張りが on）と
//       形（off／dry／on）で「書く物」を決める → quality_daily auto_stage_up に合流（毎朝1行）
//   ②前提: 候補の決まり（戻し0・同じ段で1日以上・竹内さんの確認待ち・効き目が比べられない・本番の影で負け は上げない）は stage-up-candidates が決める＝ここで作り直さない。
//       戻す係が本番で on（watch:rollout の mode=on が2日以内）の時だけ書く（ea6e70ef と組）。yuma→pct:10 は今まで通り人の手（4704e294）。
//       悪化の印＝見張りの最新の行の detail.shadow で、その名が今夜の線を超えた（over）か今の線で down。手で上げた行も自動で上げた行も同じに見る（set_by を「誰が今の段にしたか」で残す）。
//       1日1段＝同じ名を同じ日に2度上げない（同じ段で 24時間以上が前提なので、上げた日のうちにもう1段は上がらない）・書くのは朝の回（JST 12時より前）だけ
//   ③入れ物: この純関数が一覧（moves・skips・訳の数）を作る → scripts/audit-night-results.ts の --apply（朝の回）が quality_daily に書く。
//       段の表に書くのは形 on・前提が通る・朝の回 の3つがそろった時だけ（今は既定 dry＝書かない）
//   ④言い直し: 一部に出して1日以上たち、戻されず悪化の印も無い物は、戻す係が本番で動いている時だけ、朝に1段ずつ自動で上げる。今日は上げる一覧だけを毎朝残す。
// 止める: AUTO_STAGE_UP=off（一覧も作らない）。書く: AUTO_STAGE_UP=on（既定 dry）
import type { OverrideRow, StageUpResult } from "../../app/lib/stage-up-candidates";

export type StageUpAutoMode = "off" | "dry" | "on";
export function stageUpAutoMode(env: Record<string, string | undefined>): StageUpAutoMode {
  const v = String(env.AUTO_STAGE_UP ?? "").trim().toLowerCase();
  return v === "off" ? "off" : v === "on" ? "on" : "dry";
}

/** 見張りの最新の行（quality_daily watch:rollout・scope all） */
export type WatchLatest = { day: string; detail: Record<string, unknown> | null } | null;
export const STAGE_UP_WATCH_MAX_DAYS = 2;
export const STAGE_UP_AUTO_METRIC = "auto_stage_up";
export const STAGE_UP_AUTO_SET_BY = "auto-stage-up";

const jstDay = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);
const ageDays = (day: string, nowMs: number) => Math.round((Date.parse(`${jstDay(nowMs)}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / 86_400_000);

/** 前提（純）: 戻す係が本番で on（watch:rollout の mode=on が2日以内） */
export function stageUpWatchGate(w: WatchLatest, nowMs: number): { ok: boolean; why: string } {
  if (!w) return { ok: false, why: "見張りの行（watch:rollout）が無い＝戻す係が動いているか分からない" };
  const age = ageDays(w.day, nowMs);
  if (age > STAGE_UP_WATCH_MAX_DAYS) return { ok: false, why: `見張りの行の最後が ${w.day}（${age}日前・${STAGE_UP_WATCH_MAX_DAYS}日まで）` };
  const mode = String(w.detail?.mode ?? "");
  if (mode !== "on") return { ok: false, why: `見張りが ${mode || "形なし"}（${w.day}）＝悪化しても戻さない・竹内さんの決め ea6e70ef と組でないと上げない` };
  return { ok: true, why: `見張りが on（${w.day}）` };
}

/** 悪化の印（純）: 見張りの最新の行の detail.shadow で、今夜の線を超えた（over）か今の線で down の名 → 訳 */
export function stageUpWorseMarks(w: WatchLatest): Map<string, string> {
  const out = new Map<string, string>();
  const rows = w?.detail?.shadow;
  if (!Array.isArray(rows)) return out;
  for (const r of rows) {
    const o = (r ?? {}) as { name?: unknown; from?: unknown; over?: unknown; now?: { action?: unknown } | null; shadow?: unknown };
    if (typeof o.name !== "string") continue;
    const why = o.over === true ? "見張りの新しい線を今夜超えた" : o.shadow === "down" ? "見張りの新しい線で down" : o.now?.action === "down" ? "見張りの今の線で down" : null;
    if (why && !out.has(o.name)) out.set(o.name, `${why}（${w!.day}・段 ${typeof o.from === "string" ? o.from : "?"}）`);
  }
  return out;
}

export type StageUpMove = { name: string; from: string; to: string; hours: number; by: string; reason: string };
export type StageUpSkip = { name: string; stage: string; kind: "yuma" | "worse" | "young" | "human_wait" | "rolled_back" | "held" | "shadow_lost"; why: string; by?: string };
export type StageUpAutoPlan = {
  mode: StageUpAutoMode; gate: { ok: boolean; why: string }; morning: boolean;
  /** 上げてよい一覧（形と前提に関わらず・dry の時はこれが「上げる一覧」） */ moves: StageUpMove[];
  /** 段の表に書く物（形 on・前提が通る・朝の回 の3つがそろった時だけ moves と同じ） */ writes: StageUpMove[];
  skips: StageUpSkip[];
  counts: Record<StageUpSkip["kind"] | "moves", number>;
  line: string;
};

/** 一覧（純）。r＝stage-up-candidates の結果（候補と上げない訳）・rows＝段の表（誰が今の段にしたか set_by を引く）・watch＝見張りの最新の行 */
export function planAutoStageUp(r: StageUpResult, o: { rows: ReadonlyArray<OverrideRow>; watch: WatchLatest; nowMs: number; mode: StageUpAutoMode }): StageUpAutoPlan {
  const byOf = new Map(o.rows.map((x) => [x.switch_name, String(x.set_by ?? "").trim() || "?"] as const));
  const worse = stageUpWorseMarks(o.watch);
  const gate = stageUpWatchGate(o.watch, o.nowMs);
  const morning = new Date(o.nowMs + 9 * 3_600_000).getUTCHours() < 12;
  const moves: StageUpMove[] = [], skips: StageUpSkip[] = [];
  for (const c of r.candidates) {
    const by = byOf.get(c.name) ?? "?";
    if (c.from === "yuma") { skips.push({ name: c.name, stage: c.from, kind: "yuma", why: "yuma→pct:10 は今まで通り人の手（4704e294）", by }); continue; }
    const w = worse.get(c.name);
    if (w) { skips.push({ name: c.name, stage: c.from, kind: "worse", why: `悪化の印: ${w}`, by }); continue; }
    moves.push({ name: c.name, from: c.from, to: c.to, hours: Math.floor(c.hours), by, reason: c.reason.slice(0, 80) });
  }
  for (const y of r.young) skips.push({ name: y.name, stage: y.stage, kind: "young", why: `同じ段で ${Math.floor(y.hours)}時間（1日に届かない）`, by: byOf.get(y.name) });
  for (const h of r.humanWait) skips.push({ name: h.name, stage: "yuma", kind: "human_wait", why: "竹内さんの確認待ち", by: byOf.get(h.name) });
  for (const b of r.rolledBack) skips.push({ name: b.name, stage: b.stage, kind: "rolled_back", why: `最近戻された（${String(b.at).slice(0, 10)}）`, by: byOf.get(b.name) });
  for (const h of r.held) skips.push({ name: h.name, stage: h.stage, kind: "held", why: `効き目が比べられない: ${h.why.slice(0, 100)}`, by: byOf.get(h.name) });
  for (const s of r.shadowLost) skips.push({ name: s.name, stage: s.stage, kind: "shadow_lost", why: `本番の影で負け: ${s.why.slice(0, 100)}`, by: byOf.get(s.name) });
  const writes = o.mode === "on" && gate.ok && morning ? moves : [];
  const counts = { moves: moves.length, yuma: 0, worse: 0, young: 0, human_wait: 0, rolled_back: 0, held: 0, shadow_lost: 0 } as StageUpAutoPlan["counts"];
  for (const s of skips) counts[s.kind]++;
  const byTo = ["pct:50", "all"].map((to) => `→${to} ${moves.filter((m) => m.to === to).length}`).join("・");
  const state = o.mode === "off" ? "止めてある" : writes.length ? `${writes.length}本を書く` : o.mode === "dry" ? "dry＝書かない（一覧だけ）" : !gate.ok ? `書かない（${gate.why}）` : "書かない（朝の回だけ書く）";
  const line = `自動の段上げ（a172936d・${o.mode}）: 上げる一覧 ${moves.length}本（${byTo}）・${state}｜上げない: 悪化の印 ${counts.worse}・yuma（人の手）${counts.yuma}・1日未満 ${counts.young}・戻された ${counts.rolled_back}・効き目が比べられない ${counts.held}・影で負け ${counts.shadow_lost}・確認待ち ${counts.human_wait}｜前提: ${gate.why}`;
  return { mode: o.mode, gate, morning, moves, writes, skips, counts, line };
}

/** quality_daily の1行（純・毎朝1行・value＝段の表に書いた本数・n＝上げる一覧の本数） */
export function stageUpAutoQualityRow(day: string, p: StageUpAutoPlan, wrote: readonly string[], source: string) {
  return {
    day, metric: STAGE_UP_AUTO_METRIC, scope: "all", value: wrote.length, n: p.moves.length,
    detail: { mode: p.mode, gate: p.gate, morning: p.morning, counts: p.counts, line: p.line.slice(0, 400), wrote,
      moves: p.moves.slice(0, 60).map((m) => ({ name: m.name, from: m.from, to: m.to, hours: m.hours, by: m.by })),
      skips: p.skips.filter((s) => s.kind !== "young").slice(0, 60).map((s) => ({ name: s.name, stage: s.stage, kind: s.kind, why: s.why.slice(0, 120), ...(s.by ? { by: s.by } : {}) })) },
    source,
  };
}

/** 段の表に書く1行の理由（書く時だけ使う・今は既定 dry） */
export function stageUpAutoReason(m: StageUpMove): string {
  return `自動の段上げ（a172936d）: ${m.from} で ${m.hours}時間・戻し0・悪化の印なし・見張り on→${m.to}（前の段は ${m.by}）`;
}
