// app/lib/stage-up-candidates.ts — 段上げの候補（一部のまま止まっているスイッチ）の照らし（純関数・LLM なし・DB なし）
//
// 2026-12-12 作業員R4（統括役の頼み・竹内さん 12/12 晩「どんどんすすめていく・ちゃんと反映されるようにする」）:
//   12/12 朝の段上げで rollout_overrides の pct:50 のまま1〜3日たったスイッチ17本が上げ漏れた（晩に統括役が手で all に）。
//   原因＝段上げが手作業で「一部のまま止まっている物」を一覧で出す仕組みが無い。→ 毎朝の自己改善に1行で出す（記録だけ・上げるのは統括役）。
// 決まり（12/11 から運用）: yuma／pct:10／pct:50 で1日以上・見張り（rollout-watch）の戻し0・悪化の印なし → 1段上げ（yuma→pct:10→pct:50→all）。
//   ・理由欄に人の確認待ち（「竹内さんが画面で確かめる」「YUMA で見てから」等）がある yuma 行は候補にせず「竹内さんの確認待ち」として別に数える。
//   ・戻しの見分け（app/api/cron/rollout-watch/route.ts の書き方をコードで確かめた）:
//       rollout_overrides に set_by="rollout-watch"・reason=判断の why で1段下を upsert し、ops_anomalies に kind="rollout_down"（detail.switch・from・to）を足す。
//     → 今の行の set_by が "rollout-watch" の物と、戻しの記録（rollout_down）が近い日数内にある物は候補にしない（「最近戻された」に出す）。
//   ・止まった時間は今の行の updated_at から（同じ段で理由だけ書き直すと時計が戻る＝短く見える側の誤り・上げ過ぎにはならない）。
//   ・off（止めてある）と all は見ない。
//   ・2026-12-23 作業員W2（統括役の頼み⑤・#1481）: 毎朝の点検 settings_reach が「段が効かない／要確認」とした名前（入れ物の外だけで読む・読み込み時の定数・
//     本番ログに no-ctx の印・口だけで印を数えていない）は候補にせず「効き目が比べられない」として理由を1行（pct・yuma のまま上げても効き目の比べにならない）。
//     名前と理由は呼ぶ側（scripts/lib/stage-up-candidates-load.ts が settings-reach.noCtxVerdicts で）作って hold で渡す。渡さなければ今まで通り
//   ・2027-01-01 統括役（#2183・KB ef2faeff・竹内さん 01/01 0時台「試験はちゃんと質上がるように試験されているのか」）: 本番の影の比べで負けた
//     （減 ≧2 かつ 減 > 増・直近30日）名前は候補にせず「上げない（本番の影で負け）」に分ける（shadow で渡す・判定は app/lib/shadow-stage-gate.ts）。
//     on のまま負けている物（期間を区切らない）は呼ぶ側が shadowOnLost に入れて朝の1枚に出す。渡さなければ今まで通り
// 🟡: 1日以上止まった候補が1本でも／🔴: 3日以上の候補がある。止める: STAGE_UP_CANDIDATES_WATCH=off
import { parseStage, stageText, type Stage } from "./rollout";
import { stagedOnGlobal } from "./staged-global"; // 2026-12-16 W1（stage-coverage）
import { shadowOnLostLines, type ShadowOnLost } from "./shadow-stage-gate"; // 2027-01-01 統括役（#2183）

type Env = Record<string, string | undefined>;
export function stageUpCandidatesWatchOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  return stagedOnGlobal("STAGE_UP_CANDIDATES_WATCH", env, { kind: "all" }); // 2026-12-16 W1: 段で読む（既定 all＝今まで通り on・=off で止まる・stage-coverage）
}

export type OverrideRow = { switch_name: string; stage: string; reason?: string | null; set_by?: string | null; updated_at?: string | null };
export type RollbackRecord = { switch_name: string; at: string; from?: string | null; to?: string | null };
export type StageUpCandidate = { name: string; from: string; to: string; hours: number; reason: string; sql: string };
export type StageUpResult = {
  candidates: StageUpCandidate[];
  young: Array<{ name: string; stage: string; hours: number }>;
  humanWait: Array<{ name: string; hours: number; reason: string }>;
  rolledBack: Array<{ name: string; stage: string; at: string; from?: string | null; to?: string | null }>;
  /** 効き目が比べられない（settings_reach の赤・要確認）＝候補にしない */
  held: Array<{ name: string; stage: string; hours: number; why: string }>;
  /** 本番の影の比べで負けた（#2183）＝候補にしない */
  shadowLost: Array<{ name: string; stage: string; hours: number; why: string }>;
  /** on のまま本番の影で負け（呼ぶ側が入れる・期間を区切らない） */
  shadowOnLost?: ShadowOnLost[];
};

export const STAGE_UP_MIN_HOURS = 24;
export const STAGE_UP_RED_HOURS = 72;
export const ROLLBACK_LOOKBACK_DAYS = 7;
export const ROLLOUT_WATCH_SET_BY = "rollout-watch";

/** 人の確認待ち（理由欄の言い方）。「目読み誤り0」のような済んだ報告は当てない */
const HUMAN_WAIT_RE = /画面で確かめ|画面で確認|YUMA\s*で\s*(?:見て|確かめ|目読み|確認)|見てから\s*on|竹内さんの確認待ち|竹内さんが確かめ|竹内さんに見て/i;
export function isHumanWaitReason(reason: string | null | undefined): boolean { return HUMAN_WAIT_RE.test(String(reason ?? "")); }

/** 1段上（yuma→pct:10→pct:50→all）。off と all は null */
export function stepUp(s: Stage): Stage | null {
  if (s.kind === "yuma") return { kind: "pct", pct: 10 };
  if (s.kind === "pct") return s.pct < 10 ? { kind: "pct", pct: 10 } : s.pct < 50 ? { kind: "pct", pct: 50 } : { kind: "all" };
  return null;
}

const sqlStr = (s: string) => `'${s.replace(/'/g, "''")}'`;
/** upsert の雛形（実行はしない＝上げるのは統括役） */
export function stageUpSql(name: string, from: string, to: string, hours: number): string {
  const reason = `段上げ: ${from} で ${Math.floor(hours)}時間・見張りの戻し0→${to}`;
  return `insert into rollout_overrides (switch_name, stage, reason, set_by, updated_at) values (${sqlStr(name)}, ${sqlStr(to)}, ${sqlStr(reason)}, '統括役', now()) on conflict (switch_name) do update set stage = excluded.stage, reason = excluded.reason, set_by = excluded.set_by, updated_at = excluded.updated_at;`;
}

export function stageUpCandidates(rows: ReadonlyArray<OverrideRow>, nowMs: number, rollbacks: ReadonlyArray<RollbackRecord> = [], hold: ReadonlyMap<string, string> = new Map(), shadow: ReadonlyMap<string, string> = new Map()): StageUpResult {
  const since = nowMs - ROLLBACK_LOOKBACK_DAYS * 864e5;
  const recentRb = new Map<string, RollbackRecord>();
  for (const r of rollbacks) { const t = Date.parse(r.at); if (Number.isFinite(t) && t >= since && t <= nowMs + 60_000) { const p = recentRb.get(r.switch_name); if (!p || Date.parse(p.at) < t) recentRb.set(r.switch_name, r); } }
  const out: StageUpResult = { candidates: [], young: [], humanWait: [], rolledBack: [], held: [], shadowLost: [] };
  for (const row of rows) {
    const st = parseStage(row.stage);
    if (!st || st.kind === "off" || st.kind === "all") continue;
    const stage = stageText(st);
    const t = Date.parse(String(row.updated_at ?? ""));
    const hours = Number.isFinite(t) ? Math.max(0, (nowMs - t) / 3_600_000) : 0;
    const rb = recentRb.get(row.switch_name);
    if (String(row.set_by ?? "").trim() === ROLLOUT_WATCH_SET_BY || rb) {
      out.rolledBack.push({ name: row.switch_name, stage, at: rb?.at ?? String(row.updated_at ?? ""), from: rb?.from ?? null, to: rb?.to ?? stage });
      continue;
    }
    if (st.kind === "yuma" && isHumanWaitReason(row.reason)) { out.humanWait.push({ name: row.switch_name, hours, reason: String(row.reason ?? "") }); continue; }
    const up = stepUp(st);
    if (!up) continue;
    const why = hold.get(row.switch_name);
    if (why) { out.held.push({ name: row.switch_name, stage, hours, why }); continue; }
    const lost = shadow.get(row.switch_name); // 2027-01-01 統括役（#2183）: 1日未満でも先に出す（上げる時に気づくのでは遅い）
    if (lost) { out.shadowLost.push({ name: row.switch_name, stage, hours, why: lost }); continue; }
    if (hours < STAGE_UP_MIN_HOURS) { out.young.push({ name: row.switch_name, stage, hours }); continue; }
    const to = stageText(up);
    out.candidates.push({ name: row.switch_name, from: stage, to, hours, reason: String(row.reason ?? ""), sql: stageUpSql(row.switch_name, stage, to, hours) });
  }
  out.candidates.sort((a, b) => b.hours - a.hours || a.name.localeCompare(b.name));
  out.humanWait.sort((a, b) => b.hours - a.hours);
  out.young.sort((a, b) => b.hours - a.hours);
  out.held.sort((a, b) => a.name.localeCompare(b.name));
  out.shadowLost.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}

const dur = (h: number) => (h >= 48 ? `${(h / 24).toFixed(1)}日` : `${Math.floor(h)}時間`);
/** 朝の1行（＋候補ごとの下の行と SQL の雛形）。🟡 1日以上の候補あり／🔴 3日以上の候補あり／✅ 候補なし */
export function stageUpMorningLines(r: StageUpResult, opts: { maxList?: number; withSql?: boolean } = {}): string[] {
  const max = opts.maxList ?? 20;
  const red = r.candidates.some((c) => c.hours >= STAGE_UP_RED_HOURS);
  const mark = r.candidates.length === 0 ? "✅" : red ? "🔴" : "🟡";
  const byTo = ["pct:10", "pct:50", "all"].map((to) => `→${to} ${r.candidates.filter((c) => c.to === to).length}`).join("・");
  const head = `- ${mark} 段上げの候補（一部のまま1日以上・戻し0）: ${r.candidates.length}本（${byTo}・3日以上 ${r.candidates.filter((c) => c.hours >= STAGE_UP_RED_HOURS).length}）｜竹内さんの確認待ち ${r.humanWait.length}｜1日未満 ${r.young.length}｜最近戻された ${r.rolledBack.length}${r.held.length ? `｜効き目が比べられない ${r.held.length}` : ""}${r.shadowLost.length ? `｜本番の影で負け ${r.shadowLost.length}` : ""}（上げるのは統括役・記録だけ・STAGE_UP_CANDIDATES_WATCH=off で止まる）`;
  const lines = [head];
  for (const c of r.candidates.slice(0, max)) {
    lines.push(`  - ${c.name}: ${c.from}→${c.to}（${dur(c.hours)}）｜${c.reason.slice(0, 50)}`);
    if (opts.withSql !== false) lines.push(`    \`${c.sql}\``);
  }
  if (r.candidates.length > max) lines.push(`  - ほか ${r.candidates.length - max}本`);
  if (r.humanWait.length) lines.push(`  - 竹内さんの確認待ち（yuma）: ${r.humanWait.map((h) => `${h.name}（${dur(h.hours)}）`).join("・")}`);
  for (const h of r.held) lines.push(`  - 上げない（効き目が比べられない）: ${h.name}（今 ${h.stage}・${dur(h.hours)}）｜${h.why}`);
  for (const h of r.shadowLost) lines.push(`  - 上げない（本番の影で負け・#2183）: ${h.name}（今 ${h.stage}・${dur(h.hours)}）｜${h.why}`);
  if (r.rolledBack.length) lines.push(`  - 最近戻された（7日）: ${r.rolledBack.map((b) => `${b.name}（今 ${b.stage}）`).join("・")}`);
  lines.push(...shadowOnLostLines(r.shadowOnLost ?? []));
  return lines;
}
