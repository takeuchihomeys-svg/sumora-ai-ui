// scripts/lib/compound-six.ts — 複利の線の6つの数を毎朝1枚に（台帳 #1666・純関数・DB/LLM なし・数と台帳の番号と仕事の名前だけ）
//
// 2026-12-25 作業員W1（統括役 12/24 23時「W1 は #1662 の分けの表の後、#1641 と一緒に作る（②は #1641 の地図そのもの）。昼に作れる（試験なし）」・
//   越える線（統括役の案・12/24 23時に竹内さんに伝えた）: ①止めたままの決め 50本以下 ②作ってから on まで中央値5日以内 ③毎週の P0/P1 で閉じる数≧見つかる数
//   ④夜の仕事の失敗に1日以内に持ち主 ⑤試験の正解が全部竹内さん基準 ⑥分野ごとに30問以上で予想の当たり9割。途中の目標: 12/31 ①120本以下／1月中旬 ②10日・③閉じる≧見つかる／1月末 ②5日）:
//   数の元はすでにある物を読む（新しく数え直さない）:
//     ① quality_daily core:decision_built_off（止めたまま・check-decisions-reflected が毎朝書く）と core:decision_off_days_gt3（3日超）
//     ② road-to-prod.ts の buildToOnOf（動きの記録 work_item_events の最初の on・台帳の更新の時刻は使わない）
//     ③ work_items の priority 0/1 の行: 見つかった＝7日の内に作った行・閉じた＝7日の内に初めて done・dropped・on に動いた行（スイッチの行は on で終わる＝done にならない）
//     ④ cron_run_logs の落ち（2回以上続けて落ちた回の並び＝落ちの山）と、その仕事の名を書いた台帳の行（山の始まりの後に作った行・
//        または山の始まりに開いていた流れの点検の赤の行「改善の流れの詰まり: 」）が付くまでの日数。今も開いている山・7日の内に持ち主が付いた山・持ち主の無いまま7日の内に戻った山の一番長い物
//     ⑤ 試験の書き手の札 writer-labels.json の正解の元（from:takeuchi_send＋from:owner_decision）÷問題の数（scripts/lib/exam-writer-labels.ts の counts）
//     ⑥ quality_daily owner_model:question_hit（竹内さんの答えの予想の当たり・n＝答えの数）
//   一番遅れている数＝越える線からの離れ（lagOf: 少ない方が良い物は (値−線)÷線・多い方が良い物は (線−値)÷線・数の足りない物は足りない割合も）が一番大きい物。
//   台帳の行と持ち主はその1つにだけ付ける（--ledger の時だけ・scripts/compound-road-daily.ts）。
export const SIX_KEYS = ["decisions_off", "build_to_on", "p01_close", "night_fail_owner", "owner_standard", "owner_hit"] as const;
export type SixKey = typeof SIX_KEYS[number];
export const SIX_JA: Readonly<Record<SixKey, string>> = {
  decisions_off: "①作ったまま止めている竹内さんの決め",
  build_to_on: "②作ってから本番で on までの日数（中央値）",
  p01_close: "③週の P0/P1 の閉じた数÷見つかった数",
  night_fail_owner: "④夜の仕事の落ちに持ち主が付くまでの日数（7日の一番長い物）",
  owner_standard: "⑤試験の正解が竹内さん基準の問題の割合",
  owner_hit: "⑥竹内さんの答えの予想の当たり",
};
export type Goal = { dir: "le" | "ge"; final: number; unit: string; milestones: ReadonlyArray<{ by: string; v: number }>; minN?: number };
export const SIX_GOALS: Readonly<Record<SixKey, Goal>> = {
  decisions_off: { dir: "le", final: 50, unit: "本", milestones: [{ by: "2026-12-31", v: 120 }] },
  build_to_on: { dir: "le", final: 5, unit: "日", milestones: [{ by: "2027-01-15", v: 10 }, { by: "2027-01-31", v: 5 }] },
  p01_close: { dir: "ge", final: 1, unit: "倍", milestones: [{ by: "2027-01-15", v: 1 }] },
  night_fail_owner: { dir: "le", final: 1, unit: "日", milestones: [] },
  owner_standard: { dir: "ge", final: 100, unit: "%", milestones: [] },
  owner_hit: { dir: "ge", final: 90, unit: "%", milestones: [], minN: 30 },
};
/** 持ち主（台帳の行を作る時）: 数を作る仕事の持ち場 */
export const SIX_OWNER: Readonly<Record<SixKey, string>> = {
  decisions_off: "統括役", build_to_on: "統括役", p01_close: "統括役", night_fail_owner: "統括役", owner_standard: "作業員W2", owner_hit: "統括役",
};
const D = 86_400_000;
const r1 = (x: number) => Math.round(x * 10) / 10;
const r2 = (x: number) => Math.round(x * 100) / 100;
const ms = (iso: string | null | undefined) => (iso ? Date.parse(iso) : NaN);

/** 越える線からの離れ（0＝越えた・null＝数が無い） */
export function lagOf(g: Goal, value: number | null, n: number | null): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  let lag = g.dir === "le" ? (value <= g.final ? 0 : (value - g.final) / Math.max(g.final, 1e-9)) : (value >= g.final ? 0 : (g.final - value) / Math.max(g.final, 1e-9));
  if (g.minN && (n ?? 0) < g.minN) lag = Math.max(lag, (g.minN - (n ?? 0)) / g.minN);
  return r2(lag);
}
/** 今日（JST の日 YYYY-MM-DD）から見た次の途中の目標（無ければ最後の線） */
export function nextMilestoneOf(g: Goal, day: string): { by: string | null; v: number } {
  const m = g.milestones.find((x) => x.by >= day);
  return m ? { by: m.by, v: m.v } : { by: null, v: g.final };
}
const meets = (g: Goal, v: number, line: number) => (g.dir === "le" ? v <= line : v >= line);

// ── ③ 週の P0/P1 ──
export type P01Item = { id: number; priority: number | null; createdAt: string | null; doneAt: string | null; events: ReadonlyArray<{ at: string; to: string | null }> };
export const P01_CLOSE_TO: ReadonlySet<string> = new Set(["done", "dropped", "on"]);
export function p01Of(items: readonly P01Item[], atMs: number, days = 7): { found: number; closed: number; ratio: number | null } {
  const from = atMs - days * D;
  const inWin = (t: number) => Number.isFinite(t) && t > from && t <= atMs;
  let found = 0, closed = 0;
  for (const it of items) {
    if (it.priority !== 0 && it.priority !== 1) continue;
    if (inWin(ms(it.createdAt))) found++;
    const closeAts = it.events.filter((e) => e.to !== null && P01_CLOSE_TO.has(e.to)).map((e) => ms(e.at)).filter(Number.isFinite);
    const first = closeAts.length ? Math.min(...closeAts) : ms(it.doneAt);
    if (inWin(first)) closed++;
  }
  return { found, closed, ratio: found > 0 ? r2(closed / found) : null };
}

// ── ④ 夜の仕事の落ちの山 ──
export type CronRunLite = { name: string; at: string; ok: boolean | null };
/** 台帳の行の読みの一部（text＝題＋次の一手＋完了の条件・仕事の名が書かれているかだけ見る＝出さない） */
export type LedgerMention = { id: number; createdAt: string | null; doneAt: string | null; title: string; text: string };
export const FLOW_RED_PREFIX = "改善の流れの詰まり: ";
export type FailEpisode = { name: string; start: string; end: string | null; fails: number; ownerId: number | null; ownerAt: string | null; days: number };
/** 名前ごとに古い順に並べ、2回以上続けて落ちた並びを山にする（ok=null＝走っている回は飛ばす）。atMs より後の回は見ない */
export function failEpisodesOf(runs: readonly CronRunLite[], rows: readonly LedgerMention[], atMs: number, o: { minFails?: number; windowDays?: number } = {}): FailEpisode[] {
  const minFails = o.minFails ?? 2, windowDays = o.windowDays ?? 7;
  const byName = new Map<string, CronRunLite[]>();
  for (const r of runs) { const t = ms(r.at); if (!Number.isFinite(t) || t > atMs || r.ok === null) continue; byName.set(r.name, [...(byName.get(r.name) ?? []), r]); }
  const out: FailEpisode[] = [];
  for (const [name, rs] of byName) {
    rs.sort((a, b) => ms(a.at) - ms(b.at));
    // 今の落ちの並び（start＝最初の落ちの時刻・null＝並びの外）
    const cur: { start: string | null; fails: number } = { start: null, fails: 0 };
    const close = (end: string | null) => {
      const start = cur.start, fails = cur.fails;
      cur.start = null; cur.fails = 0;
      if (start === null || fails < minFails) return;
      const startMs = ms(start), endMs = end ? ms(end) : atMs;
      const owner = ownerOf(name, rows, startMs, endMs);
      const ownerMs = owner ? Math.max(startMs, ms(owner.createdAt)) : null;
      const lastSeen = ownerMs ?? endMs;
      if (end === null || lastSeen >= atMs - windowDays * D) {
        out.push({ name, start, end, fails, ownerId: owner?.id ?? null, ownerAt: ownerMs !== null ? new Date(ownerMs).toISOString() : null, days: r1(((ownerMs ?? endMs) - startMs) / D) });
      }
    };
    for (const r of rs) {
      if (r.ok !== false) { close(r.at); continue; }
      if (cur.start === null) cur.start = r.at;
      cur.fails++;
    }
    close(null);
  }
  return out.sort((a, b) => b.days - a.days || a.name.localeCompare(b.name));
}
/** 仕事の名が語として書かれているか（前後が英数・_・-・: でない＝ job-a は job-ab・update-knowledge は update-knowledge:fold-usage に当てない） */
export function mentionsName(text: string, name: string): boolean {
  if (!name) return false;
  const esc = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![A-Za-z0-9_:-])${esc}(?![A-Za-z0-9_:-])`).test(text);
}
/** 山に付いた持ち主の行: 山の始まりの後〜終わり（開いていれば今）に作った、仕事の名を書いた行の一番早い物。
 *  山の始まりの前に作った行は、流れの点検の赤の行（題が「改善の流れの詰まり: 」）で、始まりの時に開いていて名を書いた物だけ（古い行が名を書いているだけでは数えない） */
function ownerOf(name: string, rows: readonly LedgerMention[], startMs: number, endMs: number): LedgerMention | null {
  let best: LedgerMention | null = null;
  for (const r of rows) {
    const c = ms(r.createdAt);
    if (!Number.isFinite(c) || c > endMs || !mentionsName(r.text, name)) continue;
    if (c < startMs) {
      const done = ms(r.doneAt);
      if (!r.title.startsWith(FLOW_RED_PREFIX) || (Number.isFinite(done) && done < startMs)) continue;
    }
    if (!best || Math.max(c, startMs) < Math.max(ms(best.createdAt), startMs) || (Math.max(c, startMs) === Math.max(ms(best.createdAt), startMs) && r.id < best.id)) best = r;
  }
  return best;
}

// ── 6つをまとめる ──
export type SixInput = {
  decisionsOff: { value: number | null; gt3: number | null; day: string | null };
  buildToOn: { medianDays: number | null; n: number; p80Days: number | null };
  p01: { found: number; closed: number; ratio: number | null };
  nightFail: { episodes: readonly FailEpisode[] };
  ownerStandard: { owner: number; problems: number } | null;
  ownerHit: { value: number | null; n: number | null; day: string | null };
};
export type SixValue = { key: SixKey; value: number | null; n: number | null; text: string; lag: number | null; milestone: { by: string | null; v: number }; onTrack: boolean | null };
export function sixOf(x: SixInput, day: string): SixValue[] {
  const mk = (key: SixKey, value: number | null, n: number | null, text: string): SixValue => {
    const g = SIX_GOALS[key], m = nextMilestoneOf(g, day);
    const enough = !g.minN || (n ?? 0) >= g.minN;
    return { key, value, n, text, lag: lagOf(g, value, n), milestone: m, onTrack: value === null ? null : meets(g, value, m.v) && enough };
  };
  const ep = x.nightFail.episodes;
  const worst = ep[0] ?? null;
  const unowned = ep.filter((e) => e.ownerId === null).length;
  const os = x.ownerStandard;
  return [
    mk("decisions_off", x.decisionsOff.value, null, x.decisionsOff.value === null ? "？（core:decision_built_off の行が無い）" : `${x.decisionsOff.value}本（3日超 ${x.decisionsOff.gt3 ?? "？"}・${x.decisionsOff.day ?? "？"}）`),
    mk("build_to_on", x.buildToOn.medianDays, x.buildToOn.n, x.buildToOn.medianDays === null ? "？（30日に on になった行が無い）" : `${x.buildToOn.medianDays}日（80% ${x.buildToOn.p80Days ?? "—"}日・${x.buildToOn.n}本）`),
    mk("p01_close", x.p01.ratio, x.p01.found, `閉じた ${x.p01.closed} ÷ 見つかった ${x.p01.found}${x.p01.ratio === null ? "（見つかった 0）" : ` ＝ ${x.p01.ratio}`}`),
    mk("night_fail_owner", worst ? worst.days : 0, ep.length, worst ? `${worst.days}日（${worst.name}・落ちの山 ${ep.length}・持ち主なし ${unowned}）` : "落ちの山なし（7日）"),
    mk("owner_standard", os && os.problems > 0 ? r1((100 * os.owner) / os.problems) : null, os?.problems ?? null, os && os.problems > 0 ? `${os.owner}/${os.problems}` : "？（writer-labels.json が無い）"),
    mk("owner_hit", x.ownerHit.value, x.ownerHit.n, x.ownerHit.value === null ? "？（owner_model:question_hit の行が無い）" : `${x.ownerHit.value}%（${x.ownerHit.n ?? "？"}問・${x.ownerHit.day ?? "？"}）`),
  ];
}
/** 一番遅れている数（離れが一番大きい・数が無い物は除く・同じなら並びの順） */
export function mostBehindOf(six: readonly SixValue[]): SixValue | null {
  let best: SixValue | null = null;
  for (const s of six) if (s.lag !== null && s.lag > 0 && (!best || s.lag > (best.lag ?? 0))) best = s;
  return best;
}
const diffText = (now: number | null, prev: number | null | undefined) => (now === null || prev == null ? "—" : `${now - prev >= 0 ? "+" : ""}${r1(now - prev)}`);
/** 朝の1枚の行（数だけ）: 6つの今・前の日との差・7日前との差・越える線（途中の目標） */
export function compoundMorningLines(six: readonly SixValue[], prev1: Partial<Record<SixKey, number | null>>, prev7: Partial<Record<SixKey, number | null>>, ledger?: { id: number | null; owner: string } | null): string[] {
  const lines = six.map((s) => {
    const g = SIX_GOALS[s.key];
    const line = `線 ${g.dir === "le" ? "≦" : "≧"}${g.final}${g.unit}${s.milestone.by ? `（${s.milestone.by.slice(5).replace("-", "/")} まで ${s.milestone.v}${g.unit}）` : ""}${g.minN ? `・${g.minN}問以上` : ""}`;
    const mark = s.onTrack === null ? "？" : s.onTrack ? "○" : "×";
    return `${mark} ${SIX_JA[s.key]}: ${s.text}｜前の日 ${diffText(s.value, prev1[s.key])}・7日前 ${diffText(s.value, prev7[s.key])}｜${line}`;
  });
  const b = mostBehindOf(six);
  lines.push(b ? `一番遅れている数＝${SIX_JA[b.key]}（線からの離れ ${b.lag}）${ledger ? `→ 台帳 ${ledger.id ? `#${ledger.id}` : "（作る案）"}・持ち主 ${ledger.owner}` : ""}` : "一番遅れている数＝なし（全部の線を越えた・または数が無い）");
  return lines;
}
/** quality_daily の行（--write の時だけ書く）: compound:<key> */
export function compoundQualityRows(day: string, six: readonly SixValue[], source: string) {
  return six.map((s) => ({ day, metric: `compound:${s.key}`, scope: "all", value: s.value, n: s.n, detail: { text: s.text, lag: s.lag, milestone: s.milestone, onTrack: s.onTrack, goal: SIX_GOALS[s.key] }, source }));
}
/** 一番遅れている数の台帳の行の案（題の頭は毎朝同じ＝addFoundGaps が重ねずに更新する） */
export function compoundGapOf(six: readonly SixValue[]): { title: string; owner: string; next: string; key: SixKey } | null {
  const b = mostBehindOf(six);
  if (!b) return null;
  const g = SIX_GOALS[b.key];
  return {
    key: b.key, owner: SIX_OWNER[b.key],
    title: `複利の線の一番遅れている数 ${b.key}: ${SIX_JA[b.key]}（${b.text}・線 ${g.dir === "le" ? "≦" : "≧"}${g.final}${g.unit}・離れ ${b.lag}）`,
    next: `この数を線の側へ動かす一手を決める（scripts/compound-road-daily.ts の朝の1枚・一番遅れている数が別の物に替わったら閉じて新しい行に）`,
  };
}
