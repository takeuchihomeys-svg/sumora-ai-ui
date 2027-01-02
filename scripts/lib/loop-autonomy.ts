// scripts/lib/loop-autonomy.ts — 自律の輪のつなぎ目の名簿と判定（台帳 #2236・KB b034e57b・77a90990・ea6e70ef）。LLM 0・DB 0・純関数
//
// 竹内さん 01/01 20時台「試験のところでちゃんとできてないとか、ちゃんと本番まで反映されてないと見つかったら、ちゃんとそれ反映されるように必ずできるようにっていう
//   土台を作って強化する…他にもこれ仕組みとして欠けてるって部分があるんやったら、ちゃんと見つけて強化する」／同 20時台「自律的に質上がるようにちゃんと強化できるのが理想」
//
// 実物（01/01 20時台の本番 DB とコード）:
//   ・竹内さん 11/27 の決め「本番で悪化したら自動で1段戻す（env は書き換えない）」（KB ea6e70ef）の係 rollout-watch は、12/24〜01/01 の8晩 env dry のまま
//     （quality_daily watch:rollout の mode が毎晩 dry・ops_anomalies rollout_down は全部で 0）。コードの注の「12/26 朝に統括役が on を決める」が抜け、
//     流れの点検 watch_running は「dry か on なら緑」だった＝作った係が門の所で止まっていても誰も気づかない形。
//   ・段上げ pct:10→50→all は毎朝候補が一覧に出る（app/lib/stage-up-candidates.ts）が上げるのは統括役の手。段の表の書き手は統括役が 300行超・自動は 1行。
//   ・柱の自動の入口（pillar-intake-run）は毎朝回るが数の行を書かない＝回ったかを DB で確かめられない。
// 理解の書面（私の要約）:
//   ①形: 順に行う手の輪（根を分ける→行にする→直す→試験を積む→一部に出す→上げる／戻す→測る→閉じる）。直すだけは作業員の手（自動にしない）
//   ②前提: 自動の係は「門が開いている」と「毎晩の証拠の行がある」の両方で初めて自動。門が閉じたまま（dry・off）は人の手と同じ
//   ③入れ物: つなぎ目ごとに 係のファイル・門の証拠（quality_daily の物差しと detail の欄）・竹内さんの決め・人の手を自動にする台帳の行・竹内さんに聞く事 を持つ
//   ④言い直し: 「見つかった抜けは、反映されるまで仕組みが追いかける。追いかける係そのものが止まっていても見つける」
export type JunctionBy = "auto" | "partial" | "manual" | "worker";
/** 門の証拠: quality_daily（scope all）の物差し。field と want がある時は detail[field] が want でなければ「門が閉じている」 */
export type JunctionEvidence = { metric: string; maxAgeDays: number; field?: string; want?: string };
export type LoopJunction = {
  id: string;
  label: string;
  by: JunctionBy;
  /** 係のファイル（実在を試験で確かめる） */
  jobs: ReadonlyArray<string>;
  evidence: JunctionEvidence | null;
  /** 自動にしてよいという竹内さんの決め（KB id8 か日付つきの言葉） */
  ownerDecision: string | null;
  /** 人の手の所・証拠の無い所を自動にする台帳の行 */
  gapItem: number | null;
  /** 自動にしてよいかの竹内さんの決めが無い時に聞く事（答え待ちの間は赤に数えない） */
  ask: string | null;
  /** 今の形（コードで確かめた事） */
  now: string;
};

export const LOOP_JUNCTIONS: ReadonlyArray<LoopJunction> = [
  { id: "find_root", label: "外れの根を分ける（事実・層・土台）", by: "auto", jobs: ["app/lib/fact-root.ts", "app/lib/miss-layer.ts", "app/lib/foundation-gap.ts"],
    evidence: { metric: "miss_layer:coverage", maxAgeDays: 2 }, ownerDecision: null, gapItem: null, ask: null,
    now: "夜の根の分け（01/01 夜が1晩目）。竹内さんとの外れを根の層と事実の根に分けて数える" },
  { id: "intake", label: "見つけた物を台帳の行と持ち主に", by: "auto", jobs: ["scripts/lib/pillar-intake-run.ts"],
    evidence: null, ownerDecision: "e237c114", gapItem: 2236, ask: null,
    now: "毎朝の self-improve と流れの点検が回す。数の行を書かない＝回ったかを DB で確かめられない（#2236 で証拠の行を足す）" },
  { id: "fix", label: "直す", by: "worker", jobs: [], evidence: null, ownerDecision: null, gapItem: null, ask: null,
    now: "作業員の仕事そのもの（自動にしない）" },
  { id: "exam_stack", label: "直した物の試験を積む", by: "partial", jobs: ["scripts/lib/final-check-auto.ts", "scripts/audit-night-results.ts"],
    evidence: { metric: "auto_final_check_queue", maxAgeDays: 7 }, ownerDecision: null, gapItem: 2240, ask: null,
    now: "最後の確かめ（断りの理由 no_claude）だけ自動で積む（1朝2本）。組の試験・1本ずつの試験は人の手（#2240）" },
  { id: "stage_first", label: "試験がそろえば一部（pct:10）で本番に", by: "auto", jobs: ["scripts/audit-night-results.ts", "scripts/lib/night-results.ts"],
    evidence: { metric: "auto_stage_refusals", maxAgeDays: 2 }, ownerDecision: "11/29 竹内さん（試験で悪化0・効きあり・Claude 通過の3つで一部から自動で on）", gapItem: null, ask: null,
    now: "毎晩 --apply で3つがそろった物を pct:10 で書く（01/01 に AIMS_AFTER_AIX_TOO が1本目）。断りは理由ごとに次の手（scripts/lib/exam-not-reflected.ts）" },
  // 2027-01-02 作業員W2（竹内さんの決め a172936d〔問 3739692e のオススメ ア〕・統括役 01/02 の続き④）: 人の手（決め待ち）→ 自動の形に。門＝auto_stage_up の mode が on
  //   （今は既定 dry＝一覧だけ・段の表は書かない＝門が閉じている と出る。AUTO_STAGE_UP=on と見張りの on がそろえば自動）
  { id: "stage_up", label: "本番の数で pct:10→50→all に上げる", by: "auto", jobs: ["app/lib/stage-up-candidates.ts", "scripts/lib/stage-up-auto.ts", "scripts/audit-night-results.ts"],
    evidence: { metric: "auto_stage_up", maxAgeDays: 2, field: "mode", want: "on" }, ownerDecision: "a172936d", gapItem: 2236, ask: null,
    now: "毎朝の audit-night-results --apply が候補から1段ずつ上げる一覧を quality_daily auto_stage_up に書く（01/02 から既定 dry＝一覧だけ・段の表は書かない）。書くのは AUTO_STAGE_UP=on・見張り（watch:rollout）が on・朝の回の3つがそろった時だけ。yuma→pct:10 は人の手のまま（4704e294）" },
  { id: "rollback", label: "本番で悪化したら1段戻す", by: "auto", jobs: ["app/api/cron/rollout-watch/route.ts", "app/lib/rollout-watch.ts"],
    evidence: { metric: "watch:rollout", maxAgeDays: 2, field: "mode", want: "on" }, ownerDecision: "ea6e70ef", gapItem: null, ask: null,
    now: "毎晩の見張り。門は段の表 ROLLOUT_WATCH_APPLY（01/01 から・既定 all）。戻したらそのスイッチの台帳の行に1行積む" },
  { id: "measure", label: "本番で効いたかを測る", by: "partial", jobs: ["scripts/lib/auto-forecast.ts", "scripts/lib/metric-map-server.ts"],
    evidence: { metric: "forecast:checked", maxAgeDays: 2 }, ownerDecision: null, gapItem: 2236, ask: null,
    now: "スイッチのある行は見込みを自動で付けて測る（measured_after・forecast_verdict）。スイッチの無い行は人の手" },
  { id: "close", label: "測れた行を閉じる（済み・やめる）", by: "partial", jobs: ["scripts/lib/flow-ledger-sync.ts", "scripts/lib/brain-health.ts", "scripts/lib/count-verified.ts"],
    evidence: null, ownerDecision: null, gapItem: 2236, ask: null,
    now: "点検の結果で閉じる係は一部の種類だけ。スイッチの行（all で測れた・見込みの内）を済みにする係は無い" },
];

export type JunctionRow = { day: string; detail?: Record<string, unknown> | null };
export type JunctionState = "auto_ok" | "gate_closed" | "stale" | "no_evidence" | "manual" | "waiting_owner" | "worker";
export type JunctionJudge = { id: string; label: string; state: JunctionState; why: string; gapItem: number | null };
export type LoopVerdict = { state: "ok" | "bad" | "unknown"; why: string; rows: JunctionJudge[]; autoN: number; countN: number };

const DAY = 86_400_000;
const jstDay = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);
const ageDays = (day: string, nowMs: number) => Math.round((Date.parse(`${jstDay(nowMs)}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / DAY);

/** 1つのつなぎ目の今の形。latest＝その証拠の物差しの一番新しい行（無ければ undefined） */
export function judgeJunction(j: LoopJunction, latest: JunctionRow | undefined, nowMs: number): JunctionJudge {
  const base = { id: j.id, label: j.label, gapItem: j.gapItem };
  if (j.by === "worker") return { ...base, state: "worker", why: "作業員の手（自動にしない）" };
  if (j.by === "manual") {
    if (j.ask && !j.ownerDecision) return { ...base, state: "waiting_owner", why: `人の手・竹内さんの決め待ち（${j.ask}）` };
    return { ...base, state: "manual", why: `人の手${j.gapItem ? `（#${j.gapItem} で自動に）` : "（自動にする行が無い）"}` };
  }
  if (!j.evidence) return { ...base, state: "no_evidence", why: `回ったかの証拠の行が無い${j.gapItem ? `（#${j.gapItem} で足す）` : ""}` };
  if (!latest) return { ...base, state: "stale", why: `証拠 ${j.evidence.metric} が一度も無い` };
  const age = ageDays(latest.day, nowMs);
  if (age > j.evidence.maxAgeDays) return { ...base, state: "stale", why: `証拠 ${j.evidence.metric} の最後が ${latest.day}（${age}日前・${j.evidence.maxAgeDays}日まで）` };
  if (j.evidence.field && j.evidence.want !== undefined) {
    const got = latest.detail?.[j.evidence.field];
    if (String(got ?? "") !== j.evidence.want) return { ...base, state: "gate_closed", why: `門が閉じている（${j.evidence.metric} の ${j.evidence.field}=${got ?? "無い"}・要る ${j.evidence.want}${j.ownerDecision ? `・竹内さんの決め ${j.ownerDecision} が届いていない` : ""}）` };
  }
  if (j.by === "partial") return { ...base, state: "manual", why: `一部だけ自動（${latest.day} に回った）・残りは人の手${j.gapItem ? `（#${j.gapItem}）` : ""}` };
  return { ...base, state: "auto_ok", why: `自動（${latest.day}）` };
}

/** 輪の全体: 赤＝門が閉じた・止まった・証拠が無い・人の手のまま（竹内さんの決め待ちと作業員の手は除く）。自律の割合＝自動で動いている数／作業員の手を除いた数 */
export function loopAutonomyVerdict(junctions: ReadonlyArray<LoopJunction>, latest: ReadonlyMap<string, JunctionRow>, nowMs: number): LoopVerdict {
  const rows = junctions.map((j) => judgeJunction(j, j.evidence ? latest.get(j.evidence.metric) : undefined, nowMs));
  const counted = rows.filter((r) => r.state !== "worker");
  const autoN = counted.filter((r) => r.state === "auto_ok").length;
  const bad = counted.filter((r) => r.state !== "auto_ok" && r.state !== "waiting_owner");
  const wait = counted.filter((r) => r.state === "waiting_owner");
  const head = `自律 ${autoN}/${counted.length}`;
  const tail = wait.length ? `・竹内さんの決め待ち: ${wait.map((r) => r.label).join("／")}` : "";
  if (!bad.length) return { state: "ok", why: `${head}（人の手のままの所は無い）${tail}`, rows, autoN, countN: counted.length };
  // 門が閉じた・止まった物を先に（作った係が動いていない＝直せばすぐ自動）
  const order: Record<JunctionState, number> = { gate_closed: 0, stale: 1, no_evidence: 2, manual: 3, waiting_owner: 4, auto_ok: 5, worker: 6 };
  const sorted = [...bad].sort((a, b) => order[a.state] - order[b.state]);
  return { state: "bad", why: `${head}・${sorted.map((r) => `${r.label}: ${r.why}`).join("／")}${tail}`, rows, autoN, countN: counted.length };
}

/** 名簿の穴（試験で止める）: id の重なり・空の欄・人の手なのに行も問いも無い・自動なのに証拠も行も無い・門の欄の片方だけ・係のファイルの実在 */
export function loopRegistryProblems(junctions: ReadonlyArray<LoopJunction>, exists: (path: string) => boolean): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const j of junctions) {
    if (!/^[a-z_]+$/.test(j.id)) out.push(`${j.id}: id の形`);
    if (seen.has(j.id)) out.push(`${j.id}: id の重なり`);
    seen.add(j.id);
    if (!j.label.trim() || !j.now.trim()) out.push(`${j.id}: 空の欄`);
    if (j.by !== "worker" && !j.jobs.length && j.by !== "manual") out.push(`${j.id}: 係のファイルが無い`);
    for (const p of j.jobs) if (!exists(p)) out.push(`${j.id}: 係のファイルが無い（${p}）`);
    if ((j.by === "manual" || j.by === "partial") && !j.gapItem && !j.ask) out.push(`${j.id}: 人の手なのに自動にする行も竹内さんへの問いも無い`);
    if (j.by === "auto" && !j.evidence && !j.gapItem) out.push(`${j.id}: 自動なのに証拠の行も、それを足す行も無い`);
    if (j.evidence && (j.evidence.field === undefined) !== (j.evidence.want === undefined)) out.push(`${j.id}: 門の欄と要る値の片方だけ`);
  }
  return out;
}
