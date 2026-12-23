// scripts/lib/quality-chain-health.ts — 質の仕組みが静かに止まっていないかの点検（毎朝の self-improve の一番上・読むだけ・費用0）
//
// 2026-12-10 作業員D（統括役の頼み・竹内さん 12/10 夕「仕組みちゃんとして強化していくようにする」）:
//   ① 昨夜、各台本が quality_daily に行を書いたか（root-cause-diff＝F・brain-dir-loss＝D・AIX のボタン比べ＝D・fc-health）。書いていなければ赤
//   ② 遡りの印が前の晩より進んだか（root_layer:progress・brain_dir_loss:cursor・aix_root:progress）。済み（done）は進まなくてよい
//   ③ 上位の型が台帳「材料に下げる: <鍵>」「AIX の根本: <鍵>」の行になったか・その行の段（案→試験→段上げ→直った）。7日動いていない行は赤
//   ④ 直した型（段が on／done）の件数が段上げの後に減ったか（効き目）。7日たって減っていなければ「効いていない直し」で赤
//   晩の鍵（nightKeyOf と同じ・JST の日付を12時で切る）。朝に読む「昨夜」は nightKeyOf(今−12時間)。
import { fetchAllRowsResult } from "./fetch-all-rows";
export type QRow = { day: string; metric: string; scope: string; value: number | null; n: number | null; detail: Record<string, unknown> | null };
export type LedRow = { id: number; title: string; stage: string; updated_at: string | null; created_at: string | null };
export type LedEvent = { item_id: number; at: string; to_stage: string | null };

export const nightKeyOf = (ms: number) => new Date(ms + 9 * 3_600_000 - 12 * 3_600_000).toISOString().slice(0, 10);
const addDay = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** 点検する夜の台本（metric の頭） */
export const NIGHT_JOBS: ReadonlyArray<{ name: string; owner: string; re: RegExp }> = [
  { name: "root-cause-diff", owner: "F", re: /^root_layer:/ },
  { name: "brain-dir-loss", owner: "D", re: /^brain_dir_loss:/ },
  { name: "AIX のボタン比べ", owner: "D", re: /^aix_match:all$/ },
  { name: "fc-health", owner: "D", re: /^fc_health:/ },
];
export const LEDGER_HEADS = ["材料に下げる: ", "AIX の根本: "] as const;
const ACTIVE = new Set(["todo", "building", "built_off", "testing", "passed", "blocked"]);
const STAGE_JA: Record<string, string> = { todo: "案", building: "作っている", built_off: "試験待ち", testing: "試験中", passed: "試験済み", on: "段上げ済み", done: "直った", blocked: "止まっている", waiting_owner: "竹内さん待ち", dropped: "やめた" };

export type Health = { line: string; reds: string[] };

/** 純関数: 行・台帳・出来事 → 1行と赤 */
export function chainHealth(rows: ReadonlyArray<QRow>, led: ReadonlyArray<LedRow>, ev: ReadonlyArray<LedEvent>, nowMs: number): Health {
  const night = nightKeyOf(nowMs - 12 * 3_600_000);
  const okDays = new Set([night, addDay(night, 1)]);
  const reds: string[] = [];
  const parts: string[] = [];
  // ① 書いたか
  const wrote = NIGHT_JOBS.map((j) => ({ j, n: rows.filter((r) => okDays.has(r.day) && j.re.test(r.metric)).length }));
  for (const w of wrote) if (!w.n) reds.push(`🔴 ${w.j.name}（${w.j.owner}）が昨夜（${night}）quality_daily に書いていない`);
  parts.push(`昨夜の書き ${wrote.filter((w) => w.n).length}/${wrote.length}`);
  // ② 遡り
  // 2026-12-11 作業員C（12/11 朝の 🔴「遡り D 返信…前の晩（2026-12-10）から進んでいない」は数え違い）: 読みの b（brain_dir_loss:%）・a（root_layer:%）と
  //   f（印3つ）が同じ行を2回取り、[a, a] を比べて「進んでいない」と出ていた。日ごとに1行へ重ねを消してから新しい2つを取る
  const latestTwo = (metric: string) => [...new Map(rows.filter((r) => r.metric === metric && r.scope === "all").map((r) => [r.day, r] as const)).values()].sort((a, b) => b.day.localeCompare(a.day)).slice(0, 2);
  const back: string[] = [];
  for (const [metric, name] of [["root_layer:progress", "F"], ["brain_dir_loss:cursor", "D 返信"], ["aix_root:progress", "D AIX"]] as const) {
    const [a, b] = latestTwo(metric);
    if (!a) { back.push(`${name} 印なし`); continue; }
    if (a.detail?.done) { back.push(`${name} 済み`); continue; }
    const oldest = (r: QRow) => (typeof r.detail?.oldest === "string" ? Date.parse(r.detail.oldest as string) : NaN);
    const moved = b ? (metric === "root_layer:progress" ? (a.value ?? 0) > (b.value ?? 0) : oldest(a) < oldest(b)) : true;
    if (!okDays.has(a.day)) { reds.push(`🔴 遡り ${name}（${metric}）が昨夜書かれていない（最後 ${a.day}）`); back.push(`${name} 止まり`); }
    else if (!moved) { reds.push(`🔴 遡り ${name}（${metric}）が前の晩（${b!.day}）から進んでいない`); back.push(`${name} 進まず`); }
    else back.push(`${name} ${String(a.detail?.oldest ?? "").slice(0, 10) || `${a.value}日前`}まで`);
  }
  parts.push(`遡り ${back.join("・")}`);
  // ③ 台帳の行と段
  const mine = led.filter((l) => LEDGER_HEADS.some((h) => l.title.startsWith(h)));
  const lastMove = (l: LedRow) => Math.max(Date.parse(l.updated_at ?? l.created_at ?? "") || 0, ...ev.filter((e) => e.item_id === l.id).map((e) => Date.parse(e.at) || 0));
  const stale = mine.filter((l) => ACTIVE.has(l.stage) && nowMs - lastMove(l) > 7 * 86_400_000);
  for (const l of stale.slice(0, 5)) reds.push(`🔴 台帳 #${l.id}「${l.title.slice(0, 50)}」が${STAGE_JA[l.stage] ?? l.stage}のまま7日動いていない`);
  const byStage = new Map<string, number>(); for (const l of mine) byStage.set(STAGE_JA[l.stage] ?? l.stage, (byStage.get(STAGE_JA[l.stage] ?? l.stage) ?? 0) + 1);
  parts.push(`台帳 ${mine.length}行（${[...byStage].map(([k, n]) => `${k} ${n}`).join("・") || "—"}）`);
  // 上位の型（直近の晩・5件以上）が台帳の行になっていない
  const keyOf = (t: string) => { const h = LEDGER_HEADS.find((x) => t.startsWith(x)); return h ? t.slice(h.length).split("（")[0].trim() : null; };
  const ledKeys = new Set(mine.map((l) => keyOf(l.title)).filter(Boolean) as string[]);
  const lastDay = (re: RegExp, scope: string) => rows.filter((r) => re.test(r.metric) && r.scope === scope).map((r) => r.day).sort().reverse()[0];
  const dDay = lastDay(/^brain_dir_loss:by:/, "all"), aDay = lastDay(/^aix_root:[a-z_]+:.+/, "takeuchi");
  const tops = [
    ...rows.filter((r) => r.day === dDay && r.scope === "all" && r.metric.startsWith("brain_dir_loss:by:")).map((r) => ({ key: r.metric.slice(18), n: r.value ?? 0 })),
    ...rows.filter((r) => r.day === aDay && r.scope === "takeuchi" && /^aix_root:(material|override|old_data|screen):/.test(r.metric)).map((r) => ({ key: r.metric.replace(/^aix_root:[a-z_]+:/, ""), n: r.value ?? 0 })),
  ].filter((x) => x.n >= 5 && !/^(?:brain|none)(?::|$)/.test(x.key)).sort((a, b) => b.n - a.n).slice(0, 5);
  const unled = tops.filter((x) => !ledKeys.has(x.key));
  for (const x of unled) reds.push(`🔴 上位の型 ${x.key}（${x.n}件）が台帳の行になっていない（--ledger が回っていない？）`);
  // ④ 効き目: 段が on／done の行の型の件数が段上げの前より減ったか（7日たってから見る）
  const noEffect: string[] = [];
  for (const l of mine.filter((x) => x.stage === "on" || x.stage === "done")) {
    const key = keyOf(l.title); if (!key) continue;
    const onAt = ev.filter((e) => e.item_id === l.id && (e.to_stage === "on" || e.to_stage === "done")).map((e) => Date.parse(e.at)).sort((a, b) => a - b)[0];
    if (!onAt || nowMs - onAt < 7 * 86_400_000) continue;
    const onNight = nightKeyOf(onAt);
    const series = rows.filter((r) => (r.metric === `brain_dir_loss:by:${key}` && r.scope === "all") || (r.scope === "takeuchi" && r.metric.endsWith(`:${key}`) && r.metric.startsWith("aix_root:")));
    const before = series.filter((r) => r.day <= onNight).sort((a, b) => b.day.localeCompare(a.day))[0];
    const after = series.filter((r) => r.day > onNight).sort((a, b) => b.day.localeCompare(a.day))[0];
    if (before && after && (after.value ?? 0) >= (before.value ?? 0)) noEffect.push(`${key} ${before.value}→${after.value}`);
  }
  for (const x of noEffect) reds.push(`🔴 効いていない直し: ${x}（段上げから7日以上・30日の件数が減っていない）`);
  parts.push(`効き目 ${noEffect.length ? `効いていない ${noEffect.length}` : "赤なし"}`);
  return { line: `- 質の仕組みが回ったか（${night} の晩）: ${reds.length ? `🔴 ${reds.length}` : "✓"}・${parts.join("・")}`, reds };
}

/** self-improve から呼ぶ（軽い読み: 直近40日の該当 metric・台帳の該当行・その出来事） */
export async function qualityChainHealth(sb: { from: (t: string) => any }, nowMs = Date.now()): Promise<Health> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const since = new Date(nowMs - 40 * 86_400_000).toISOString().slice(0, 10);
  const recent = new Date(nowMs - 3 * 86_400_000).toISOString().slice(0, 10);
  const q = () => sb.from("quality_daily").select("day,metric,scope,value,n,detail");
  const [a, b, c, d, e, f, g1, g2] = await Promise.all([
    q().like("metric", "root\\_layer:%").gte("day", recent).limit(50),
    q().like("metric", "brain\\_dir\\_loss:%").gte("day", since).limit(3000),
    q().like("metric", "aix\\_root:%").eq("scope", "takeuchi").gte("day", since).limit(4000),
    q().eq("metric", "aix_match:all").gte("day", recent).limit(20),
    q().like("metric", "fc\\_health:%").gte("day", recent).limit(20),
    q().in("metric", ["root_layer:progress", "brain_dir_loss:cursor", "aix_root:progress"]).order("day", { ascending: false }).limit(12),
    sb.from("work_items").select("id,title,stage,updated_at,created_at").like("title", `${LEDGER_HEADS[0]}%`).limit(500),
    sb.from("work_items").select("id,title,stage,updated_at,created_at").like("title", `${LEDGER_HEADS[1]}%`).limit(500),
  ]);
  const rows = [a, b, c, d, e, f].flatMap((x) => (x.data ?? []) as QRow[]);
  const led = [...((g1.data ?? []) as LedRow[]), ...((g2.data ?? []) as LedRow[])];
  const ids = led.map((l) => l.id);
  const ev: LedEvent[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await fetchAllRowsResult<LedEvent>((a, b) => sb.from("work_item_events").select("item_id,at,to_stage").in("item_id", ids.slice(i, i + 200)).order("id").range(a, b), { label: "quality-chain work_item_events", enabled: true }); // 2026-12-24 作業員W1: .limit(2000)→.range
    ev.push(...((data ?? []) as LedEvent[]));
  }
  return chainHealth(rows, led, ev, nowMs);
}
