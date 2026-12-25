// scripts/compound-road-daily.ts — 本番までの道の地図（台帳 #1641）と複利の線の6つの数（台帳 #1666）を1枚に（記録だけ・LLM 0・費用 0）
// 実行: npx tsx --env-file=.env.local scripts/compound-road-daily.ts [--json=<file>] [--write] [--ledger]
//   読む物（台帳と見張りの小さい表だけ・数千行・朝の1枚と流れの点検が3時間ごとに読む物と同じ大きさ）:
//     work_items（段・スイッチ名・持ち主・作った／閉じた時刻・blocker・priority、off の理由の分けに題・次の一手・試験の結果の欄＝出さない）・
//     work_item_events（kind=stage の item_id・at・to_stage）・rollout_overrides（switch_name・stage・updated_at）・
//     quality_daily（core:decision_built_off・core:decision_off_days_gt3・owner_model:question_hit・compound:owner_standard・auto_stage_refusals の新しい行）・
//     cron_run_logs（60日の落ちの仕事の名→その名の回の ok と時刻だけ）・git grep（origin/main の app と scripts/lib にスイッチの名があるか）・writer-labels.json（札の数だけ）
//   画面に出すのは数・駅・理由の札・台帳の番号・仕事の名だけ（台帳の文・お客様の文は出さない）。
//   --write: quality_daily に compound:<6つ>・road:jam・road:wip_over・road:wait を書く（統括役の了承の後だけ・晩の鎖や朝の1枚に入れるのも了承の後）
//   --ledger: 一番詰まっている駅の理由（3本以上・上位3）と一番遅れている数を台帳の行に（scripts/lib/found-gap-ledger.ts addFoundGaps・題の頭で重ねない・了承の後だけ）
// 2026-12-25 作業員W1（統括役 12/24 22:50・23時・23時半・12/25 4時の頼み・竹内さん「試験してから本番反映のとこめっちゃ時間かかってる」）
import { createClient } from "@supabase/supabase-js";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { LINKAGE_MAP } from "../app/lib/linkage-map";
import { classifyOff, type OffReason } from "./lib/off-reason";
import { AUTO_ON_CODES, type AutoOnCode } from "./lib/night-results";
import { roadOf, checkRoad, roadGapsOf, roadMorningLine, buildToOnOf, reasonJaOf, ROAD_STATIONS, ROAD_STATION_JA, type RoadItem } from "./lib/road-to-prod";
import { sixOf, p01Of, failEpisodesOf, compoundMorningLines, compoundQualityRows, compoundGapOf, mostBehindOf, SIX_KEYS, type SixKey, type CronRunLite, type LedgerMention, type P01Item } from "./lib/compound-six";
import { fetchAllRowsResult } from "./lib/fetch-all-rows";
import { addFoundGaps } from "./lib/found-gap-ledger";
import { examCacheRoot } from "./lib/llm-cassette";
import type { ExamWriterLabelsFile } from "./lib/exam-writer-labels";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? "";
const WRITE = process.argv.includes("--write");
const LEDGER = process.argv.includes("--ledger");
const SOURCE = "scripts/compound-road-daily.ts（作業員W1・#1641・#1666）";
const D = 86_400_000;
const jstDay = (msv: number) => new Date(msv + 9 * 3_600_000).toISOString().slice(0, 10);
const jstMd = (iso: string | null) => (iso ? new Date(Date.parse(iso) + 9 * 3_600_000).toISOString().slice(5, 16).replace("T", " ") : "—");

type WRow = {
  id: number; title: string; stage: string | null; switch_name: string | null; owner: string | null; created_at: string | null; done_at: string | null;
  blocker: string | null; priority: number | null; next_step: string | null; done_definition: string | null; exam_result: string | null; exam_labels: string[] | null;
  owner_question_id: unknown; owner_question_uuid: unknown;
};
type ERow = { item_id: number; at: string; to_stage: string | null };

/** origin/main の app と scripts/lib に名前が語として出るか（git grep -o -w -F・名前だけ出る）。git が使えなければ null（＝確かめていない） */
function namesInMain(names: readonly string[]): Set<string> | null {
  if (!names.length) return new Set();
  try { execFileSync("git", ["rev-parse", "--verify", "-q", "origin/main"], { stdio: "ignore", timeout: 60_000 }); } catch { return null; }
  try {
    const out = execFileSync("git", ["grep", "-o", "-h", "-w", "-F", ...names.flatMap((n) => ["-e", n]), "origin/main", "--", "app", "scripts/lib"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 120_000, maxBuffer: 256 * 1024 * 1024 });
    return new Set(out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean));
  } catch (e) {
    // 1 件も当たらない時の git grep は 1 で終わる
    return (e as { status?: number }).status === 1 ? new Set() : null;
  }
}

/** writer-labels.json（係の作業ツリー → 今の作業ツリー・check-improve-flow の writerLabelFacts と同じ置き場の順）。無ければ null */
function ownerStandardFromLabels(): { owner: number; problems: number; at: string | null } | null {
  const repo = join(examCacheRoot(), "..", "..");
  const names = String(process.env.EXAM_SYNC_WORKTREES ?? "exam-night").split(",").map((s) => s.trim()).filter(Boolean);
  const dirs = [...names.map((n) => join(repo, ".claude", "worktrees", n, "scripts", "brain-exam")), join(process.cwd(), "scripts", "brain-exam")];
  for (const dir of [...new Set(dirs)]) {
    const f = join(dir, "writer-labels.json");
    if (!existsSync(f)) continue;
    try {
      const j = JSON.parse(readFileSync(f, "utf8")) as ExamWriterLabelsFile;
      const c = j.counts ?? {};
      return { owner: (c["from:takeuchi_send"] ?? 0) + (c["from:owner_decision"] ?? 0), problems: Number(j.problems ?? 0), at: j.builtAt ?? null };
    } catch { return null; }
  }
  return null;
}

(async () => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) { console.error("NEXT_PUBLIC_SUPABASE_URL・SUPABASE_SERVICE_ROLE_KEY が無い（--env-file=.env.local）"); process.exit(1); }
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const now = Date.now();
  const day = jstDay(now);

  // ── 台帳と動きの記録・段の表（全部読む・頁読み） ──
  const w = await fetchAllRowsResult<WRow>((a, b) => sb.from("work_items").select("id, title, stage, switch_name, owner, created_at, done_at, blocker, priority, next_step, done_definition, exam_result, exam_labels, owner_question_id, owner_question_uuid").order("id").range(a, b), { label: "work_items", enabled: true });
  if (w.error) throw new Error(`work_items: ${w.error.message}`);
  const ev = await fetchAllRowsResult<ERow>((a, b) => sb.from("work_item_events").select("item_id, at, to_stage").eq("kind", "stage").order("id").range(a, b), { label: "work_item_events", enabled: true });
  if (ev.error) throw new Error(`work_item_events: ${ev.error.message}`);
  const ro = await fetchAllRowsResult<{ switch_name: string; stage: string; updated_at: string | null }>((a, b) => sb.from("rollout_overrides").select("switch_name, stage, updated_at").order("switch_name").range(a, b), { label: "rollout_overrides", enabled: true });
  if (ro.error) throw new Error(`rollout_overrides: ${ro.error.message}`);
  const rows = w.data ?? [];
  const evBy = new Map<number, Array<{ at: string; to: string | null }>>();
  for (const e of ev.data ?? []) evBy.set(e.item_id, [...(evBy.get(e.item_id) ?? []), { at: e.at, to: e.to_stage }]);
  const roBy = new Map((ro.data ?? []).map((r) => [r.switch_name.trim(), { stage: r.stage, updatedAt: r.updated_at }]));

  // ── 前の晩の自動の段上げの断りの印（新しい1行の names・1つの印に30名まで） ──
  const { data: refRow } = await sb.from("quality_daily").select("day, detail").eq("metric", "auto_stage_refusals").eq("scope", "all").order("day", { ascending: false }).limit(1);
  const refusalOf = new Map<string, AutoOnCode>();
  const names0 = ((refRow ?? [])[0] as { detail?: { names?: Partial<Record<string, string[]>> } } | undefined)?.detail?.names ?? {};
  for (const code of AUTO_ON_CODES) for (const sw of names0[code] ?? []) if (code !== "ok" && !refusalOf.has(sw)) refusalOf.set(sw, code);

  // ── main にスイッチの名があるか（built_off の行だけ） ──
  const offNames = [...new Set(rows.filter((r) => r.stage === "built_off" && r.switch_name).map((r) => r.switch_name!.trim()))];
  const inMain = namesInMain(offNames);

  const items: RoadItem[] = rows.map((r) => {
    const sw = r.switch_name?.trim() || null;
    const offReason: OffReason | null = r.stage === "built_off" ? classifyOff({ id: r.id, title: r.title, owner: r.owner, switch_name: sw, next_step: r.next_step, blocker: r.blocker, exam_result: r.exam_result, exam_labels: r.exam_labels, owner_question_id: r.owner_question_id, owner_question_uuid: r.owner_question_uuid }, { map: LINKAGE_MAP }).reason : null;
    return {
      id: r.id, stage: r.stage, switchName: sw, owner: r.owner, createdAt: r.created_at, doneAt: r.done_at, blocker: r.blocker,
      events: evBy.get(r.id) ?? [], rollout: sw ? roBy.get(sw) ?? null : null,
      inMain: r.stage === "built_off" && sw && inMain ? inMain.has(sw) : null, offReason, refusal: sw ? refusalOf.get(sw) ?? null : null,
    };
  });
  const road = roadOf(items, now);
  const bad = checkRoad(road, items);

  // ── ① ⑥ ⑤の前の値: quality_daily の日ごとの行（今日から10日） ──
  const since10 = jstDay(now - 10 * D);
  const { data: qd, error: qe } = await sb.from("quality_daily").select("day, metric, value, n").eq("scope", "all").in("metric", ["core:decision_built_off", "core:decision_off_days_gt3", "owner_model:question_hit", "compound:owner_standard"]).gte("day", since10).order("day", { ascending: false }).limit(200);
  if (qe) throw new Error(`quality_daily: ${qe.message}`);
  const q = (qd ?? []) as Array<{ day: string; metric: string; value: number | string | null; n: number | null }>;
  /** その日か、その前の3日の内の一番新しい行（無ければ null） */
  const qAt = (metric: string, d: string) => {
    const lo = jstDay(Date.parse(`${d}T00:00:00+09:00`) - 3 * D);
    const r = q.find((x) => x.metric === metric && x.day <= d && x.day >= lo);
    return r ? { value: r.value === null ? null : Number(r.value), n: r.n, day: r.day } : null;
  };

  // ── ④ 夜の仕事の落ち（60日の落ちの名前 → その名前の回） ──
  const since60 = new Date(now - 60 * D).toISOString();
  const f = await fetchAllRowsResult<{ cron_name: string; started_at: string }>((a, b) => sb.from("cron_run_logs").select("cron_name, started_at").eq("ok", false).is("result_json->>only", null).gte("started_at", since60).order("started_at").range(a, b), { label: "cron fails", enabled: true });
  if (f.error) throw new Error(`cron_run_logs: ${f.error.message}`);
  const failNames = [...new Set((f.data ?? []).map((r) => r.cron_name).filter(Boolean))];
  const runs: CronRunLite[] = [];
  for (const name of failNames) {
    const r = await fetchAllRowsResult<{ started_at: string; ok: boolean | null }>((a, b) => sb.from("cron_run_logs").select("started_at, ok").eq("cron_name", name).is("result_json->>only", null).gte("started_at", since60).order("started_at").range(a, b), { label: `cron ${name}`, enabled: true });
    if (r.error) throw new Error(`cron_run_logs ${name}: ${r.error.message}`);
    for (const x of r.data ?? []) runs.push({ name, at: x.started_at, ok: x.ok });
  }
  const mentions: LedgerMention[] = rows.map((r) => ({ id: r.id, createdAt: r.created_at, doneAt: r.done_at, title: r.title, text: `${r.title}\n${r.next_step ?? ""}\n${r.done_definition ?? ""}` }));
  const p01Items: P01Item[] = rows.map((r) => ({ id: r.id, priority: r.priority, createdAt: r.created_at, doneAt: r.done_at, events: evBy.get(r.id) ?? [] }));
  const labels = ownerStandardFromLabels();

  const sixAt = (t: number) => {
    const d = jstDay(t);
    const dec = qAt("core:decision_built_off", d), gt3 = qAt("core:decision_off_days_gt3", d), hit = qAt("owner_model:question_hit", d), os = qAt("compound:owner_standard", d);
    const b = buildToOnOf(items, t);
    return sixOf({
      decisionsOff: { value: dec?.value ?? null, gt3: gt3?.value ?? null, day: dec?.day ?? null },
      buildToOn: { medianDays: b.medianDays, n: b.n, p80Days: b.p80Days },
      p01: p01Of(p01Items, t),
      nightFail: { episodes: failEpisodesOf(runs, mentions, t) },
      // ⑤ は札の表に前の日が無い＝今日だけ札の表から・前の日と7日前は compound:owner_standard の行（--write の後から）
      ownerStandard: t === now ? (labels ? { owner: labels.owner, problems: labels.problems } : null) : os?.value != null && os.n ? { owner: Math.round((os.value * os.n) / 100), problems: os.n } : null,
      ownerHit: { value: hit?.value ?? null, n: hit?.n ?? null, day: hit?.day ?? null },
    }, d);
  };
  const six = sixAt(now), six1 = sixAt(now - D), six7 = sixAt(now - 7 * D);
  const valOf = (s: ReturnType<typeof sixAt>) => Object.fromEntries(s.map((x) => [x.key, x.value])) as Partial<Record<SixKey, number | null>>;
  const episodes = failEpisodesOf(runs, mentions, now);

  // ── 出す（数だけ） ──
  console.log(`# 本番までの道の地図と複利の線の6つ（${day}・台帳 ${rows.length}行・動き ${(ev.data ?? []).length}・段の表 ${(ro.data ?? []).length}・main の名の確かめ ${inMain ? "済み" : "できなかった（合流した側に置いた）"}）`);
  console.log(roadMorningLine(road));
  console.log("\n## 駅ごと（本数・止まった日数の中央値／80%／和・着いた時刻の無い行）");
  for (const s of ROAD_STATIONS) { const x = road.stations.get(s); console.log(`- ${ROAD_STATION_JA[s]}: ${x?.n ?? 0}本・中央値 ${x?.medianDays ?? "—"}日・80% ${x?.p80Days ?? "—"}日・和 ${x?.sumDays ?? 0}日${x?.noSince ? `・時刻なし ${x.noSince}` : ""}`); }
  console.log(`- 道の外: ${[...road.offRoad].map(([k, n]) => `${k} ${n}`).join("・")}`);
  console.log("\n## 駅×理由（止まった日数の和の大きい順・上位12）");
  for (const c of road.cells.slice(0, 12)) console.log(`- ${ROAD_STATION_JA[c.station]}｜${reasonJaOf(c.reason)}: ${c.n}本・和 ${c.sumDays}日・持ち主の1位 ${c.ownerTop}`);
  console.log("\n## 作業員ごとの、作ったが本番に入っていない物（上限 3）");
  console.log([...road.wipByOwner].sort((a, b) => b[1] - a[1]).map(([o, n]) => `${o} ${n}`).join("・") || "なし");
  console.log("\n## 複利の線の6つ（今｜前の日との差・7日前との差｜越える線）");
  const gap = compoundGapOf(six);
  for (const l of compoundMorningLines(six, valOf(six1), valOf(six7), gap ? { id: null, owner: gap.owner } : null)) console.log(`- ${l}`);
  console.log("\n## ④ 夜の仕事の落ちの山（今も開いている・7日の内に持ち主が付いた・持ち主の無いまま戻った）");
  for (const e of episodes) console.log(`- ${e.name}: 始まり ${jstMd(e.start)}・落ち ${e.fails}回・${e.end ? `戻った ${jstMd(e.end)}` : "開いたまま"}・持ち主 ${e.ownerId ? `#${e.ownerId}（${jstMd(e.ownerAt)}）` : "なし"}・${e.days}日`);
  if (!episodes.length) console.log("- なし");
  const gaps = roadGapsOf(road);
  console.log("\n## 台帳の行の案（--ledger の時だけ入れる・題の頭で重ねない）");
  for (const g of gaps) console.log(`- [${g.owner}] ${g.title}`);
  if (gap) console.log(`- [${gap.owner}] ${gap.title}`);
  if (bad.length) console.log(`\n## 自己点検の誤り\n${bad.map((b) => `- ${b}`).join("\n")}`);

  const out = arg("json");
  if (out) writeFileSync(out, JSON.stringify({ day, at: new Date(now).toISOString(), stations: Object.fromEntries(road.stations), offRoad: Object.fromEntries(road.offRoad), jam: road.jam, cells: road.cells.map(({ ids, ...c }) => ({ ...c, ids: ids.slice(0, 50) })), wip: Object.fromEntries(road.wipByOwner), wipOver: road.wipOver, inProgress: road.inProgress, onPerDay30: road.onPerDay30, waitDays: road.waitDays, week: road.week, buildToOn: road.buildToOn, six, six1: valOf(six1), six7: valOf(six7), episodes, mostBehind: mostBehindOf(six)?.key ?? null }, null, 2));

  if (WRITE) {
    const qRows = [
      ...compoundQualityRows(day, six, SOURCE),
      { day, metric: "road:jam", scope: "all", value: road.jam?.sumDays ?? 0, n: road.jam ? road.stations.get(road.jam.station)?.n ?? 0 : 0, detail: { station: road.jam?.station ?? null, reasons: road.jam?.reasons.slice(0, 5) ?? [], stations: Object.fromEntries([...road.stations].map(([k, v]) => [k, { n: v.n, medianDays: v.medianDays, sumDays: v.sumDays }])) }, source: SOURCE },
      { day, metric: "road:wip_over", scope: "all", value: road.wipOver.length, n: road.wipByOwner.size, detail: { over: road.wipOver, cap: 3 }, source: SOURCE },
      { day, metric: "road:wait", scope: "all", value: road.waitDays, n: road.inProgress.total, detail: { onPerDay30: road.onPerDay30, inProgress: road.inProgress, week: road.week }, source: SOURCE },
    ];
    const { error } = await sb.from("quality_daily").upsert(qRows, { onConflict: "day,metric,scope" });
    console.log(error ? `\n- quality_daily: 書けなかった（${error.message}）` : `\n- quality_daily: ${qRows.length}行を書いた（compound:* ${SIX_KEYS.length}・road:* 3）`);
  }
  if (LEDGER) {
    const all = [...gaps.map((g) => ({ title: g.title, owner: g.owner, next: g.next, priority: 1, area: "土台" })), ...(gap ? [{ title: gap.title, owner: gap.owner, next: gap.next, priority: 1, area: "土台" }] : [])];
    const added = await addFoundGaps(sb, all, "作業員W1");
    console.log(`- 台帳: 新しい行 ${added.length}（${added.map((x) => `#${x}`).join(" ") || "なし"}・ほかは開いた行の次の一手を更新）`);
  }
  if (bad.length) process.exit(1);
})().catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); });
