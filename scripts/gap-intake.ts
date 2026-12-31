// scripts/gap-intake.ts — 穴の集め口を流す（作業員L・2026-11-30・LLM なし・既定は記録だけ）
//   読む物（ファイル）: <exam-cache>/exam-lessons-shadow.json・chain-pattern-candidates.json・ledger-on-prod.json・loop-table.json（輪の表）・conductor-marks の最新の scene-tree-*.json と *-shadow-aix-as-reply.json。
//   重ねない: 台帳（--ledger=<json> か、--db の時だけ work_items の todo〜on を読む＝夜だけ）・作業員の枝のコミット名（git log・7日）・渡し済みの頼み（<exam-cache>/handoffs.jsonl・7日）。
//   閉じる: <exam-cache>/gap-history.json（晩ごとの数）と、直しのスイッチを on にした日（--db の時だけ work_item_events の to_stage=on）。
//   書く物: <exam-cache>/gap-intake.json（朝の1枚の1行・試験の問題の候補）。--write の時だけ gap-history.json を足す（台帳には書かない＝まだ記録だけ）。
//   実行: npx tsx --env-file=.env.local scripts/gap-intake.ts [--db] [--write] [--branches=HEAD,a-aix-1123]
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { examCacheRoot } from "./lib/llm-cassette";
import { fetchAllRowsResult } from "./lib/fetch-all-rows";
import { asksGapsForIntake } from "./lib/asks-gap-subdivide";
import { gapsFromExamLessons, gapsFromChain, gapsFromSceneTree, gapsFromAixAsReply, gapsFromConductorCheck, gapsFromFoundGapRows, gapsFromPromiseLife, gapsFromSceneGrid, gapsFromDutyCoverage, intakeOf, appendHistory, intakeMorningLine, type LedgerRowLite, type GapHistory } from "./lib/gap-intake";
import type { Gap } from "./lib/gap-types";
import { readLayerGapFiles } from "./lib/layer-gap-files"; // 2026-12-02 作業員A: 層 writer（返信の組み立て・AIX の2通目）と aix_link の穴

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const C = examCacheRoot(), M = join(C, "conductor-marks");
const rd = <T>(f: string): T | null => { try { return JSON.parse(readFileSync(f, "utf8")) as T; } catch { return null; } };
const latest = (re: RegExp) => { try { return readdirSync(M).filter((f) => re.test(f)).sort().pop() ?? null; } catch { return null; } };

(async () => {
  const day = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
  const tree = latest(/^scene-tree-\d{4}-\d{2}-\d{2}\.json$/), aar = latest(/-shadow-aix-as-reply\.json$/);
  const lop = rd<{ gaps?: Gap[] }>(join(C, "ledger-on-prod.json"));
  const loop = rd<{ gaps?: Gap[] }>(join(C, "loop-table.json")); // 2026-11-30: 輪の表の「無い」「手」の段
  const dc = rd<{ gaps?: Gap[] }>(join(C, "domain-close.json")); // 2026-11-30: 分野ごとの閉じるで「直っていない」
  const dea = rd<{ gaps?: Gap[] }>(join(C, "decision-exam-align.json")); // 2026-12-01 作業員D: 竹内さんの決めと試験の正解の食い違い（counting）・ブレインに届いていない決め（material）
  const asm = rd<{ gaps?: Gap[] }>(join(C, "asks-map.json")); // 2026-12-01 作業員D: お客様の頼み事の地図（答え漏れ・約束の抜け・聞き返し）
  const fps = rd<{ gaps?: Gap[] }>(join(C, "fix-pattern-spread.json")); // 2026-12-01 作業員D: 効いた直しの型を広げる案（KB 0f38f47f）
  const cpl = rd<{ gaps?: Gap[] }>(join(C, "completeness.json")); // 2026-11-30: 完成度の段が7日止まった物（前の晩の audit-completeness）
  const mml = rd<{ gaps?: Gap[] }>(join(C, "exam-miss-layer.json")); // 2026-12-01: 試験の外れの層（連携・統括・ブレイン・書き手）＝晩の audit-exam-miss-layer
  const pmap = rd<{ gaps?: Gap[] }>(join(C, "property-map.json")); // 2026-12-01 作業員C: 物件の地図の穴（同じ物件の出し直し・見送った物件の出し直し・取り違え・scripts/audit-property-map.ts --write）
  const chkF = latest(/\.check-conductor\.json$/); // 2026-11-30: 統括の判断の外れ（晩の check-conductor --out）
  const chk = chkF ? rd<Parameters<typeof gapsFromConductorCheck>[0]>(join(M, chkF)) : null;
  const parts = [
    ...gapsFromExamLessons(rd(join(C, "exam-lessons-shadow.json")), day),
    ...gapsFromChain(rd(join(C, "chain-pattern-candidates.json")), day),
    ...(tree ? gapsFromSceneTree(rd(join(M, tree)), day) : []),
    ...(aar ? gapsFromAixAsReply(rd(join(M, aar)), day) : []),
    ...((lop?.gaps ?? []) as Gap[]),
    ...((loop?.gaps ?? []) as Gap[]),
    ...((dc?.gaps ?? []) as Gap[]),
    ...((dea?.gaps ?? []) as Gap[]),
    ...((fps?.gaps ?? []) as Gap[]),
    ...((asm?.gaps ?? []) as Gap[]),
    ...asksGapsForIntake((rd<{ gaps?: Gap[] }>(join(C, "asks-gap-subdivide.json"))?.gaps ?? []) as Gap[]), // 2026-12-01 夜 作業員D: 頼み事の漏れの細分化（数え方の counting は入れない）
    ...((cpl?.gaps ?? []) as Gap[]),
    ...((mml?.gaps ?? []) as Gap[]),
    ...(readLayerGapFiles(C) as unknown as Gap[]), // 2026-12-02 作業員A（L2 の地図の型の表）: reply-assembly.json・aix-second-assembly.json・aix-linkage.json（無い晩は空）
    ...((pmap?.gaps ?? []) as Gap[]),
    ...((rd<{ gaps?: Gap[] }>(join(C, "condition-read.json"))?.gaps ?? []) as Gap[]), // 2026-12-02 作業員D: 物件出しの条件の読み違い（scripts/audit-condition-read.ts --write）
    ...((rd<{ gaps?: Gap[] }>(join(C, "time-map.json"))?.gaps ?? []) as Gap[]), // 2026-12-02 作業員L 2代目: 時間の地図の弱い所（scripts/audit-time-map.ts --write）
    ...((rd<{ gaps?: Gap[] }>(join(C, "map-types.json"))?.gaps ?? []) as Gap[]),
    ...((rd<{ gaps?: Gap[] }>(join(C, "condition-link.json"))?.gaps ?? []) as Gap[]), // 2026-12-02 作業員L 2代目: 物件出しの条件の連携の地図（穴・途切れ）
    ...((rd<{ gaps?: Gap[] }>(join(C, "not-on-subdivide.json"))?.gaps ?? []) as Gap[]), // 2026-12-02 作業員L 2代目: on にならなかったスイッチ（効き無し・余地0・問題の揺れの疑い） // 2026-12-02 作業員L 2代目: 地図の型の欠けた段（scripts/audit-map-types.ts --write）
    ...((rd<{ gaps?: Gap[] }>(join(C, "subdivide-leaves.json"))?.gaps ?? []) as Gap[]), // 2026-12-07 作業員L 2代目（竹内さん 12/06「細かくしていく仕組化」）: 本番の外れを葉ごと（line_watch different／partial）・影の比べで遠のいた直し（scripts/audit-subdivide-leaves.ts --write）
    ...(chk ? gapsFromConductorCheck(chk, day) : []),
  ];
  let ledger: LedgerRowLite[] = rd<LedgerRowLite[]>(arg("ledger")) ?? [];
  const onAt = new Map<string, string>();
  if (process.argv.includes("--db")) {
    const { createClient } = await import("@supabase/supabase-js");
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
    // 2026-12-24 作業員W1（KB 4dfe36db・統括役の頼み）: .limit(N>1000) は1回 1,000行で静かに切れる＝.range で全部読む（開いた行 890＝もうすぐ 1,000 を超える）
    const { data } = await fetchAllRowsResult<LedgerRowLite & { origin?: string | null }>((a, b) => sb.from("work_items").select("id, title, stage, switch_name, origin").in("stage", ["todo", "building", "built_off", "testing", "passed", "on", "blocked", "waiting_owner"]).order("id").range(a, b), { label: "gap-intake work_items", enabled: true });
    ledger = (data ?? []) as LedgerRowLite[];
    // 2026-11-30 残りの口（夜だけ）: ①self-improve が足した found_gap の台帳の行 ②約束の一生の段の数 ③土台×場面の表で決まりが0の欄 ④受け持ち表の抜け（A の関数がある時だけ）
    parts.push(...gapsFromFoundGapRows(((data ?? []) as Array<LedgerRowLite & { origin?: string | null }>).filter((r) => r.origin === "found_gap"), day));
    try {
      const { data: pl } = await sb.from("quality_daily").select("day, metric, value, n").like("metric", "promise_life:%").eq("scope", "all").order("day", { ascending: false }).limit(40);
      const lastDay = ((pl ?? []) as Array<{ day: string }>)[0]?.day;
      parts.push(...gapsFromPromiseLife(((pl ?? []) as Array<{ day: string; metric: string; value: number; n: number | null }>).filter((r) => r.day === lastDay).map((r) => ({ ...r, value: Number(r.value) })), day));
    } catch { /* 読めなければ飛ばす */ }
    try { const { sceneGrid } = await import("./foundation-scene-grid"); parts.push(...gapsFromSceneGrid((await sceneGrid(sb)).grid, day)); } catch (e) { console.warn("土台×場面の表を読めない:", String(e).slice(0, 80)); }
    try {
      const cd = await import("./lib/conductor-duty") as Record<string, unknown>;
      const fn = cd.dutyCoverageGaps as ((o: unknown) => Parameters<typeof gapsFromDutyCoverage>[0]) | undefined;
      if (typeof fn === "function") {
        const [{ FOUNDATION_N }, { OWN_ROWS }, { SWITCH_TARGET_MARK }] = await Promise.all([import("./lib/foundation-table"), import("../app/lib/conductor-ownership"), import("./lib/exam-snapshot-need")]);
        parts.push(...gapsFromDutyCoverage(fn({ foundations: FOUNDATION_N.map((f) => f.id), duty: cd.CONDUCTOR_DUTY, ownRows: OWN_ROWS, marks: Object.values(SWITCH_TARGET_MARK) }), day));
      }
    } catch { /* A の関数がまだ無い枝 */ }
    const sws = [...new Set(parts.map((p) => p.fixSwitch).filter((x): x is string => !!x))];
    const ids = ledger.filter((r) => r.switch_name && sws.includes(r.switch_name)).map((r) => r.id);
    if (ids.length) {
      const { data: ev } = await sb.from("work_item_events").select("item_id, at, to_stage").in("item_id", ids).eq("to_stage", "on").order("at", { ascending: true }).limit(2000);
      for (const e of (ev ?? []) as Array<{ item_id: number; at: string }>) { const sw = ledger.find((r) => r.id === e.item_id)?.switch_name; if (sw && !onAt.has(sw)) onAt.set(sw, e.at); }
    }
  }
  const commits: string[] = [];
  for (const b of arg("branches", "HEAD,a-aix-1123").split(",").filter(Boolean)) {
    try { commits.push(...execFileSync("git", ["log", b, "--since=7.days", "--format=%s"], { encoding: "utf8" }).split(/\r?\n/).filter(Boolean)); } catch { /* 枝が無ければ飛ばす */ }
  }
  // 2026-11-30 作業員L（統括役の決め）: 渡し済みの頼み（handoffs.jsonl・統括役が書く）の題もコミット名と同じに照らす
  try { const { handoffTitlesOf } = await import("./lib/gap-intake"); commits.push(...handoffTitlesOf(readFileSync(join(C, "handoffs.jsonl"), "utf8"), Date.now())); } catch { /* まだ無い */ }
  const histFile = join(C, "gap-history.json");
  const hist = rd<GapHistory>(histFile) ?? {};
  const r = intakeOf({ parts, ledger, commits, hist, onAt });
  const line = intakeMorningLine(r);
  console.log(line);
  const bySrc: Record<string, number> = {};
  for (const x of r.gaps) bySrc[x.source] = (bySrc[x.source] ?? 0) + 1;
  console.log(`  見つけ口ごと: ${Object.entries(bySrc).map(([k, v]) => `${k} ${v}`).join("・")}・台帳 ${ledger.length}行・コミット名 ${commits.length}`);
  for (const x of r.gaps.slice(0, 10)) console.log(`  ${x.count}  ${x.source}・${x.cause}・${x.what}${x.ledgerId ? `（台帳 #${x.ledgerId}）` : ""}`);
  // 2026-11-30 作業員L（統括役の頼み・A の gap-unplaced f9a903a24）: 付く先の無い穴→新しい土台・地図の案（記録だけ・台帳には書かない）。
  //   番の実物は 6/1 以降・60日の照らしの行（--rp=<json,…>・無ければ A の晩の置き場 night-a-*/audit-route-progress-takeuchi.json の新しい物）。案の md は晩の置き場に書く
  let unplaced: import("./lib/gap-intake").UnplacedResult | null = null; let uLine = "";
  try {
    const [{ FOUNDATION_N }, { ROUTE_NODES, ROUTE_BRANCHES }, { gapTurnOfRow }, { unplacedProposalMd }] = await Promise.all([import("./lib/foundation-table"), import("../app/lib/apply-route-map"), import("./audit-branch-wide"), import("./lib/gap-unplaced")]);
    const nightA = (() => { try { return readdirSync(C).filter((f) => /^night-a-/.test(f) && existsSync(join(C, f, "audit-route-progress-takeuchi.json"))).sort().pop() ?? null; } catch { return null; } })();
    const rpFiles = arg("rp") ? arg("rp").split(",").filter(Boolean) : nightA ? [join(C, nightA, "audit-route-progress-takeuchi.json")] : [];
    const byConv = new Map<string, import("./lib/gap-subdivide").GapTurn[]>();
    const seen = new Set<string>();
    for (const f of rpFiles) for (const row of (rd<import("./audit-branch-wide").RpRow[]>(f) ?? [])) {
      const k = `${row.conv}|${row.at}`; if (seen.has(k)) continue; seen.add(k);
      const c8 = String(row.conv).slice(0, 8); byConv.set(c8, [...(byConv.get(c8) ?? []), gapTurnOfRow(row)]);
    }
    const { unplacedOf, unplacedMorningLine } = await import("./lib/gap-intake");
    unplaced = unplacedOf(r.gaps, { foundations: new Set(FOUNDATION_N.map((x) => x.id)), stations: new Set([...Object.keys(ROUTE_NODES), ...Object.keys(ROUTE_BRANCHES)]) }, (c) => byConv.get(c) ?? []);
    uLine = unplacedMorningLine(unplaced);
    console.log(uLine + `（番の実物 ${seen.size}・元 ${rpFiles.length} 本）`);
    const outDir = nightA ? join(C, nightA) : C;
    writeFileSync(join(outDir, "gap-unplaced-proposals.md"), `# 付く先の無い穴→新しい土台・地図の案（${day}・記録だけ）\n\n${unplacedProposalMd(unplaced.proposals)}\n`);
  } catch (e) { console.warn("付く先の無い穴の案を作れない:", String(e).slice(0, 120)); }
  // 2026-11-30 作業員L（統括役の頼み）: 並べ順を「弱さ×数」に（分野の弱さは前の晩の completeness.json）・上位3を朝の1枚に・渡しは weakTop[0] から1件ずつ
  const { rankByWeakness, weakOfCompleteness, weakTopLine } = await import("./lib/gap-intake");
  const ranked = rankByWeakness(r.gaps, weakOfCompleteness(rd<{ domain?: Parameters<typeof weakOfCompleteness>[0] }>(join(C, "completeness.json"))?.domain));
  r.gaps = ranked.map((x) => x.gap);
  const subdivided = new Set<string>();
  try { // 細分化の案がある穴の鍵: A の晩の置き場の json（gap-subdivide-*・audit-closing-when 等）にある "key"
    for (const d of readdirSync(C).filter((f) => /^night-a-/.test(f)).sort().slice(-2)) for (const f of readdirSync(join(C, d)).filter((x) => x.endsWith(".json"))) {
      const s = readFileSync(join(C, d, f), "utf8"); for (const m of s.matchAll(/"key":\s*"([^"]+)"/g)) subdivided.add(m[1]);
    }
  } catch { /* 置き場が無い */ }
  const wLine = weakTopLine(ranked, subdivided);
  console.log(wLine);
  const weakTop = ranked.slice(0, 3).map((x) => ({ key: x.gap.key, domain: x.domain, weak: x.weak, what: x.gap.what, count: x.gap.count, subdivided: subdivided.has(x.gap.key) }));
  writeFileSync(join(C, "gap-intake.json"), JSON.stringify({ at: new Date().toISOString(), day, ...r, weakTop, morningWeak: wLine /* 朝の1枚の一番上（morning-cache-lines） */, morning: [line, uLine].filter(Boolean).join("\n"), ...(unplaced ? { unplaced: { unplaced: unplaced.unplaced, byKind: unplaced.byKind, proposals: unplaced.proposals.length, needsOwner: unplaced.proposals.filter((p) => p.needsOwner).length, items: unplaced.proposals.slice(0, 30).map((p) => ({ name: p.name, n: p.n, top: p.top, share: p.share, needsOwner: p.needsOwner, why: p.why, part: p.part, convs: p.convs })) } } : {}) }, null, 1));
  if (process.argv.includes("--write")) writeFileSync(histFile, JSON.stringify(appendHistory(hist, r.gaps, day)));
  process.exitCode = 0;
})().catch((e) => { console.error(e); process.exitCode = 1; });
