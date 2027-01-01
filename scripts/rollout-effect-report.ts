// scripts/rollout-effect-report.ts — 本番の見張り（rollout-watch）の今の線と影の線を数晩並べ、効きの無い偽のスイッチで誤った下げの率を数え、
//   直しの印が本番の測る番にどれだけ当たっているか（一致の物差しが横ばいの訳）を数で出す（読むだけ・LLM なし・DB に書かない）
// 2026-12-24 作業員W1（統括役の頼み・台帳 #1591・#1584 ③・竹内さん 12/24 KB e6103ed5「試験の後に本番へ届くのが遅い・届かない抜けを直す」）
//   読む物は小さい（昼でも軽い）: line_watch_turns（判定済みの番だけ・数百行）・brain_decision_logs の印（その id だけ）・rollout_overrides・quality_daily の watch:rollout
//   計算は scripts/lib/rollout-effect.ts（夜の見張りと同じ decideRollout・rolloutShadowRows を当て直す）。お客様の名前・文は読まない・出さない
//   なぞりの限り: 段の表は今の段と変えた時刻しか持たない＝今の段になった後の晩だけなぞる（env の段・前の段の晩はなぞれない）。
//     判定はなぞる時点の物（その晩には未判定だった番も入る＝その晩の見張りより番が少し多い）
// 実行: npx tsx --env-file=.env.local scripts/rollout-effect-report.ts [--since=2026-11-16] [--nights=8] [--last=2026-12-24] [--placebo=300] [--json=<出力>]
// 2026-12-30 統括役（台帳 #2111 ①②・KB d23853c4）: ③b 朝の止め線＝最後の晩の pct の段の物ごとに、同じ窓・同じ pct・同じ分け方の偽の on−off の 10% 点と「偽で y%」。
//   朝の段上げはこの欄で止める訳を決める（on＜off だけでは止めない・戻すのは夜の見張りの線だけ）
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { isJudgedVerdict, marksOfMtk, ROLLOUT_MIN_N, SHADOW_MARKED_MIN_N, type ShadowRow } from "../app/lib/rollout-watch";
import { parseStage, stageText, type RolloutOverride } from "../app/lib/rollout";
import { STAGED_SWITCHES } from "../app/lib/switch-stage";
import { isTestConversation } from "../app/lib/test-conversations";
import { SWITCH_TARGET_MARK } from "./lib/exam-snapshot-need";
import { CLUSTER_MIN_CONV, DAY_MS, ZERO_REACH_FRESH_DAYS, ZERO_REACH_LONG_DAYS, zeroReachByAge, anyMarkBound, markReach, nightSummary, nPerWeekToSee, placeboAllChange, placeboFalseDown, replayNight, weeklyRates, type EffTurn, type NightSummary } from "./lib/rollout-effect";
import { MORNING_HOLD_Q, morningHoldRows } from "./lib/rollout-effect"; // 12/30 統括役（#2111 朝の止め線）
import { SWITCH_WRITER_MARK } from "./lib/writer-marks-table"; // 01/01 統括役（#2218 効きの道が AIX の文だけの物は返信の一致で止めない）

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const jstDay = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL・SUPABASE_SERVICE_ROLE_KEY が env に無い");
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const since = arg("since", "2026-11-16");
  const nNights = Math.max(1, Number(arg("nights", "8")) || 8);
  const last = arg("last", jstDay(Date.now()));
  const nPlacebo = Math.max(10, Number(arg("placebo", "300")) || 300);
  const nightsMs = Array.from({ length: nNights }, (_, i) => Date.parse(`${last}T03:40:00+09:00`) - (nNights - 1 - i) * DAY_MS);
  const loadFrom = Math.min(Date.parse(`${since}T00:00:00+09:00`), nightsMs[0] - 15 * DAY_MS);

  // 番（判定済み・試験の会話は除く）
  type Raw = { conversation_id: string; customer_turn_at: string; verdict: string | null; scene_key: string | null; decision_id: string | null; writer: string | null };
  const raw: Raw[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from("line_watch_turns").select("conversation_id, customer_turn_at, verdict, scene_key, decision_id, writer:verdict_detail->>staff_writer").gte("customer_turn_at", new Date(loadFrom).toISOString()).order("customer_turn_at").order("id").range(from, from + 999);
    if (error) throw new Error(`line_watch_turns: ${error.message}`);
    raw.push(...((data ?? []) as unknown as Raw[]));
    if (!data || data.length < 1000) break;
  }
  const judged = raw.filter((t) => isJudgedVerdict(t.verdict) && !isTestConversation(t.conversation_id));
  // 印（判断の digest.mtk）
  const ids = [...new Set(judged.map((t) => t.decision_id).filter((x): x is string => !!x))];
  const marksOf = new Map<string, Set<string>>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await sb.from("brain_decision_logs").select("id, mtk:digest->>mtk").in("id", ids.slice(i, i + 200));
    if (error) throw new Error(`brain_decision_logs: ${error.message}`);
    for (const d of (data ?? []) as unknown as Array<{ id: string; mtk: string | null }>) marksOf.set(d.id, marksOfMtk(d.mtk));
  }
  const turns: EffTurn[] = judged.map((t) => ({ conversationId: t.conversation_id, at: t.customer_turn_at, verdict: t.verdict, sceneKey: t.scene_key ?? null, writer: t.writer ?? null, decisionId: t.decision_id ?? null, marks: (t.decision_id && marksOf.get(t.decision_id)) || new Set<string>() }));
  // 2026-12-26 作業員W2（#1640 ③）: 振り分けの名 bucket_key も読む（列を名指ししない＝列の無い表でも落ちない）＝on/off の組を本番の stageOn と同じ鍵で分ける
  const { data: ov, error: oe } = await sb.from("rollout_overrides").select("*");
  if (oe) throw new Error(`rollout_overrides: ${oe.message}`);
  const overrides = (ov ?? []) as RolloutOverride[];
  const { data: wr } = await sb.from("quality_daily").select("day, value, n, detail").eq("metric", "watch:rollout").order("day");
  const markOf = (n: string): string | null => SWITCH_TARGET_MARK[n] ?? null;
  const out: Record<string, unknown> = { since, last, nights: nightsMs.map(jstDay), turnsLoaded: turns.length };
  console.log(`# 本番の見張りの今の線と影の線・直しの当たり（${jstDay(Date.now())}・判定済みの番 ${turns.length}・印のある判断 ${marksOf.size}）\n`);

  // ① 実際の晩（夜の見張りが書いた影の行）
  console.log("## ① 実際の晩（quality_daily watch:rollout・夜の見張りが書いた影）");
  const real: Array<{ day: string; mode: string; names: number; s: NightSummary | null }> = [];
  for (const r of (wr ?? []) as Array<{ day: string; n: number; detail: { mode?: string; shadow?: ShadowRow[] | { error: string } } | null }>) {
    const sh = Array.isArray(r.detail?.shadow) ? (r.detail!.shadow as ShadowRow[]) : null;
    real.push({ day: r.day, mode: String(r.detail?.mode ?? "?"), names: r.n, s: sh ? nightSummary(sh) : null });
  }
  for (const x of real) console.log(x.s ? `- ${x.day}（${x.mode}・見た ${x.names}本・比べた ${x.s.names}本＝pct ${x.s.pct}・all の前後 ${x.s.allChange}）: 今の下げ ${x.s.nowDown}・影の下げ ${x.s.shadowDown}（(b) 全部の番 ${x.s.seAllDown}）・違う ${x.s.differs}・今は下げ→影は下げない ${x.s.falseDownCut}・印あり ${x.s.marked}（足りない ${x.s.markedThin}・下げ ${x.s.markedDown}）・今の thin ${x.s.nowThin}` : `- ${x.day}（${x.mode}）: 影の行なし`);
  out.real = real;

  // ② 晩のなぞり（段の表で今の段になった後の晩だけ）
  console.log("\n## ② 晩のなぞり（段の表で今の段になった後の晩・夜の見張りと同じ計算）");
  const replay: Array<{ night: string; s: NightSummary; downs: string[]; differs: string[] }> = [];
  for (const night of nightsMs) {
    const rows = replayNight(turns, overrides, night, markOf);
    const s = nightSummary(rows);
    const downs = rows.filter((r) => r.now.action === "down").map((r) => `${r.name}（${r.from}・${r.now.dropPt}pt・影の線 ${r.all.linePt ?? "—"}pt・SE ${r.all.sePt ?? "—"}）`);
    const differs = rows.filter((r) => r.differs).map((r) => `${r.name}:${r.now.action}→${r.shadow}${r.marked ? `（印 ${r.marked.mark} ${r.marked.markedTurns}番）` : ""}`);
    replay.push({ night: jstDay(night), s, downs, differs });
    console.log(`- ${jstDay(night)} 3:40: 比べた ${s.names}本（pct ${s.pct}・all の前後 ${s.allChange}）・今の下げ ${s.nowDown}・影の下げ ${s.shadowDown}（(b) ${s.seAllDown}）・違う ${s.differs}・今は下げ→影は下げない ${s.falseDownCut}・印あり ${s.marked}（足りない ${s.markedThin}）・今の thin ${s.nowThin}`);
    for (const d of downs) console.log(`    今の下げ: ${d}`);
  }
  const sum = (f: (s: NightSummary) => number) => replay.reduce((a, r) => a + f(r.s), 0);
  console.log(`  計（${replay.length}晩）: 比べた ${sum((s) => s.names)}・今の下げ ${sum((s) => s.nowDown)}・影の下げ ${sum((s) => s.shadowDown)}・違う ${sum((s) => s.differs)}・印あり ${sum((s) => s.marked)}（足りない ${sum((s) => s.markedThin)}）`);
  out.replay = replay;

  // ③ 偽のスイッチ（効きが無いのに下げる率）
  console.log(`\n## ③ 偽のスイッチ（効きが無い名前 ${nPlacebo}本・本物と同じ会話の分け方）で、今の線と影の線が下げと言う率`);
  const names = Array.from({ length: nPlacebo }, (_, i) => `PLACEBO_W1_${i}`);
  const placebo: Record<string, unknown> = {};
  for (const pct of [10, 50]) {
    const rowsP = nightsMs.map((night) => ({ night: jstDay(night), ...placeboFalseDown(turns.filter((t) => Date.parse(t.at) < night && Date.parse(t.at) >= night - 7 * DAY_MS), names, pct) }));
    const t = rowsP.reduce((a, r) => ({ judged: a.judged + r.judged, thin: a.thin + r.thin, now: a.now + r.nowDown, se: a.se + r.seDown, clThin: a.clThin + r.clThin, cl: a.cl + r.clDown, tried: a.tried + r.tried }), { judged: 0, thin: 0, now: 0, se: 0, clThin: 0, cl: 0, tried: 0 });
    const clJ = t.tried - t.clThin;
    console.log(`- pct:${pct}: 判断できた ${t.judged}／${t.judged + t.thin}（thin ${t.thin}）・今の線の下げ ${t.now}（${t.judged ? ((100 * t.now) / t.judged).toFixed(1) : "—"}%）・影の線の下げ ${t.se}（${t.judged ? ((100 * t.se) / t.judged).toFixed(1) : "—"}%）・晩ごとの SE ${rowsP.map((r) => r.meanSePt ?? "—").join("/")}pt`);
    console.log(`  (c) 会話でまとめた SE の線（各組 ${ROLLOUT_MIN_N}番かつ ${CLUSTER_MIN_CONV}会話から）: 判断できた ${clJ}（thin ${t.clThin}）・下げ ${t.cl}（${clJ ? ((100 * t.cl) / clJ).toFixed(1) : "—"}%）・晩ごとの会話でまとめた SE ${rowsP.map((r) => r.meanClSePt ?? "—").join("/")}pt`);
    placebo[`pct${pct}`] = rowsP;
  }
  const allP = placeboAllChange(turns, nightsMs);
  console.log(`- all の前後比べ（変えていない時刻 ${allP.tried}通り＝${nightsMs.length}晩×1〜7日前）: 判断できた ${allP.judged}（thin ${allP.thin}）・今の線（8pt）の下げ ${allP.nowDown}（${allP.nowRate ?? "—"}%）・影の線の下げ ${allP.seDown}（${allP.seRate ?? "—"}%）・SE 平均 ${allP.meanSePt ?? "—"}pt`);
  console.log(`  (c) 会話でまとめた SE の線: 判断できた ${allP.tried - allP.clThin}（thin ${allP.clThin}）・下げ ${allP.clDown}（${allP.clRate ?? "—"}%）・会話でまとめた SE 平均 ${allP.meanClSePt ?? "—"}pt`);
  placebo.allChange = allP;
  out.placebo = placebo;

  // ③b 朝の止め線（2026-12-30 統括役・#2111 ①②）: 最後の晩の pct の段の物ごとに、同じ窓・同じ pct・同じ分け方の偽の on−off の 10% 点と「偽で y%」
  const lastNight = nightsMs[nightsMs.length - 1];
  const hold = morningHoldRows(turns, overrides, lastNight, names, MORNING_HOLD_Q, { pathOf: (n) => SWITCH_WRITER_MARK[n]?.path ?? null, markOf });
  console.log(`\n## ③b 朝の止め線（${jstDay(lastNight)} 3:40 の窓・pct の段の物 ${hold.length}本・偽 ${nPlacebo}本・止める訳は偽の ${Math.round(MORNING_HOLD_Q * 100)}% 点以下だけ）`);
  console.log("  （「on が off を下回った」だけでは止めない＝効きの無い物でも半分は下回る。戻すのは夜の見張りの線だけ。段上げの理由の文に「偽で y%」を書く）");
  for (const r of hold) console.log(`- ${r.name}（${r.from}）: on ${r.on.n ? ((100 * r.on.match) / r.on.n).toFixed(1) : "—"}%（${r.on.match}/${r.on.n}）・off ${r.off.n ? ((100 * r.off.match) / r.off.n).toFixed(1) : "—"}%（${r.off.match}/${r.off.n}）｜${r.why}${r.placebo.p50 !== null ? `（偽の真ん中 ${r.placebo.p50}pt・判断できた偽 ${r.placebo.judged}/${r.placebo.tried}）` : ""}`);
  console.log(`  計: 止める訳になる ${hold.filter((r) => r.hold === true).length}・ならない ${hold.filter((r) => r.hold === false).length}・数が足りない ${hold.filter((r) => r.hold === null && r.reach !== "aix_text").length}・効きの道が AIX の文（返信の一致で止めない） ${hold.filter((r) => r.reach === "aix_text").length}`);
  out.morningHold = { night: jstDay(lastNight), q: MORNING_HOLD_Q, rows: hold };

  // ④ 週ごとの一致率と揺れ
  const sinceMs = Date.parse(`${since}T00:00:00+09:00`);
  const inSince = turns.filter((t) => Date.parse(t.at) >= sinceMs);
  console.log(`\n## ④ 週ごとの一致率（判定済み・${since} から・試験の会話を除く）`);
  const wAll = weeklyRates(inSince), wTk = weeklyRates(inSince, "takeuchi");
  for (const w of wAll) { const k = wTk.find((x) => x.week === w.week); console.log(`- ${w.week} 週: 全体 ${w.rate}%（${w.match}/${w.n}・SE ${w.sePt}pt）｜竹内さん ${k?.rate ?? "—"}%（${k?.match ?? 0}/${k?.n ?? 0}・SE ${k?.sePt ?? "—"}pt）`); }
  const p0 = inSince.length ? inSince.filter((t) => t.verdict === "same" || t.verdict === "same_meaning").length / inSince.length : 0.63;
  const avgN = wAll.length ? Math.round(inSince.length / wAll.length) : 0;
  console.log(`  1週の番 平均 ${avgN}・一致 ${(100 * p0).toFixed(1)}% → 2つの週の差を 2×SE で見分けるのに要る1週の番: 効き 3pt で ${nPerWeekToSee(3, p0)}・5pt で ${nPerWeekToSee(5, p0)}・10pt で ${nPerWeekToSee(10, p0)}`);
  out.weekly = { all: wAll, takeuchi: wTk, avgN, p0, need: { d3: nPerWeekToSee(3, p0), d5: nPerWeekToSee(5, p0), d10: nPerWeekToSee(10, p0) } };

  // ⑤ 直しの印の当たり（段上げしたスイッチが本番の測る番に当たっているか）
  const roster = new Map(STAGED_SWITCHES.map((r) => [r.name, r.defaultStage]));
  const lastShadow = [...real].reverse().find((x) => x.s);
  const watchRow = ((wr ?? []) as Array<{ day: string; detail: { shadow?: ShadowRow[] } | null }>).find((r) => r.day === lastShadow?.day);
  const stageNow = new Map<string, string>();
  for (const [n, s] of roster) if (s.kind === "pct" || s.kind === "all") stageNow.set(n, stageText(s));
  for (const r of Array.isArray(watchRow?.detail?.shadow) ? watchRow!.detail!.shadow! : []) stageNow.set(r.name, r.from);
  for (const o of overrides) { const s = parseStage(o.stage); if (s) { if (s.kind === "pct" || s.kind === "all") stageNow.set(o.switch_name, stageText(s)); else stageNow.delete(o.switch_name); } }
  const onNames = [...stageNow.keys()];
  const onWithMark = onNames.filter((n) => markOf(n));
  const markToSw = new Map<string, string[]>();
  for (const [sw, m] of Object.entries(SWITCH_TARGET_MARK)) markToSw.set(m, [...(markToSw.get(m) ?? []), sw]);
  const reach = markReach(inSince, markToSw);
  const onMarks = new Set(onWithMark.map((n) => markOf(n)!).filter(Boolean));
  const bound = anyMarkBound(inSince, onMarks);
  const anyBound = anyMarkBound(inSince, new Set(markToSw.keys()));
  console.log(`\n## ⑤ 直しの印の当たり（${since} から・判定済み ${inSince.length}番・印は SWITCH_TARGET_MARK と判断の digest.mtk）`);
  console.log(`- 今 on（pct か all）のスイッチ ${onNames.length}本のうち、目当ての印がある物 ${onWithMark.length}本（無い ${onNames.length - onWithMark.length}本＝本番のどの番に当たったか数えられない）`);
  console.log(`- on の物の印のどれかが付いた番: ${bound.hit}／${bound.total}（${bound.share ?? "—"}%）・その番の一致 ${bound.hitRate ?? "—"}%・その外れが全部一致になっても全体は +${bound.maxLiftPt ?? "—"}pt まで`);
  console.log(`- 印の表の全部（off の物も）のどれかが付いた番: ${anyBound.hit}（${anyBound.share ?? "—"}%）・上限 +${anyBound.maxLiftPt ?? "—"}pt`);
  console.log("- 印ごと（当たった番の多い順・当たり0は略）: 印｜スイッチ（今の段）｜当たった番（全体の%）｜その一致率｜同じ場面の印の無い番の一致率｜上限");
  for (const r of reach.filter((x) => x.hit > 0)) console.log(`  - ${r.mark}｜${r.switches.map((s) => `${s}（${stageNow.get(s) ?? "off"}）`).join("・")}｜${r.hit}（${r.shareOfAll}%）｜${r.hitRate}%｜${r.otherRate ?? "—"}%（${r.sameSceneOther}番）｜+${r.maxLiftPt}pt`);
  const zero = reach.filter((x) => x.hit === 0);
  const zeroOn = zero.filter((r) => r.switches.some((s) => stageNow.has(s)));
  console.log(`- 当たり0の印 ${zero.length}（そのうち on のスイッチの印 ${zeroOn.length}: ${zeroOn.map((r) => `${r.mark}〔${r.switches.filter((s) => stageNow.has(s)).map((s) => `${s} ${stageNow.get(s)}`).join("・")}〕`).join("、") || "なし"}）`);
  // 当たり0の印を on にしてからの日数で分ける（on にしたばかりの 0 は当たり前）
  const zr = zeroReachByAge(zeroOn.map((r) => r.mark), markToSw, overrides, Date.now());
  for (const band of ["long", "watch", "fresh", "unknown"] as const) {
    const b = zr.filter((r) => r.band === band);
    const label = band === "long" ? `${ZERO_REACH_LONG_DAYS}日以上 on で当たり0（配線か場面の少なさを夜に確かめる）` : band === "watch" ? `${ZERO_REACH_FRESH_DAYS}〜${ZERO_REACH_LONG_DAYS - 1}日` : band === "fresh" ? `${ZERO_REACH_FRESH_DAYS}日未満（当たり0は当たり前）` : "on にした時刻が段の表に無い";
    console.log(`  - ${label}: ${b.length}${b.length ? "＝" + b.map((r) => `${r.mark}〔${r.switches.join("・") || "—"} ${r.onSince ?? "—"}〕`).join("、") : ""}`);
  }
  // 印の番の数が影の (a) に足りるか（7日・各組 SHADOW_MARKED_MIN_N 番から）
  const last7 = turns.filter((t) => Date.parse(t.at) >= nightsMs[nightsMs.length - 1] - 7 * DAY_MS && Date.parse(t.at) < nightsMs[nightsMs.length - 1]);
  const mark7 = markReach(last7, markToSw).filter((r) => r.switches.some((s) => stageNow.get(s)?.startsWith("pct")));
  console.log(`- pct の物の印が直近7日に付いた番（影の (a) は on の組で ${SHADOW_MARKED_MIN_N}番から）: ${mark7.map((r) => `${r.mark} ${r.hit}`).join("・") || "なし"}`);
  out.reach = { onNames: onNames.length, onWithMark: onWithMark.length, bound, anyBound, rows: reach.filter((x) => x.hit > 0), zeroOn: zeroOn.map((r) => r.mark), zeroByAge: zr, mark7: mark7.map((r) => ({ mark: r.mark, hit: r.hit })) };
  out.lines = { ROLLOUT_MIN_N, SHADOW_MARKED_MIN_N };

  const j = arg("json", "");
  if (j) { writeFileSync(j, JSON.stringify(out, null, 1)); console.log(`\n（数を ${j} に書いた）`); }
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
