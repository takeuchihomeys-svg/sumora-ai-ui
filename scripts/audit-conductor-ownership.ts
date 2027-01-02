// scripts/audit-conductor-ownership.ts — 統括の受け持ち表を数える（台帳 #662・読むだけ・LLM なし・DB は --write の時だけ quality_daily に書く）
// 2026-11-26 作業員A: 部品ごとに ①持つ（digest.mk）②使う（mpr の先頭・USED_MARKERS）③反映する（目当ての AIX が2時間の内に出た）
//   JST 9〜22時は --days=1 に絞る（--force で外す）。本文は読まない（digest と AIX の種類・時刻だけ）
// 2026-12-26 作業員W1（#1770・#662）: 同じ番で連携の4つ（持つ→届く→使う→反映・app/lib/part-reach.ts の partReachTable＝試験の報告と同じ関数）と
//   lift（届いた番 − 届かなかった番の一致率・見張りの番 line_watch_turns.decision_id）を足した。今までの own:<key>:hold|used|reflect は数を変えない。
//   --write は持つのある部品だけ own:<key>:delivered・own:<key>:lift と、全体の own:_reach:summary を足す（下書きは目印の照らしにだけ使い、出さない・書かない）
// 実行: npx tsx --env-file=.env.local scripts/audit-conductor-ownership.ts [--days=7] [--write]
import { createClient } from "@supabase/supabase-js";
import { ownershipTable, ownershipLines, OWN_ROWS, type OwnDecision, type OwnAix } from "../app/lib/conductor-ownership";
import { placedOwnRows } from "./lib/duty-placed"; // 2027-01-02 統括役（#2253）
import { SWITCH_TARGET_MARK } from "./lib/exam-snapshot-need";
import { partMarkerCoverage, partReachLines, partReachSummary, partReachTable, PART_ROWS } from "../app/lib/part-reach";
import { aixVocab, prodReachTurns, staffAixTypesOf, staticPartLines, type ProdDecision, type ProdWatch } from "./lib/part-reach-inputs";
// 2026-12-30 統括役（#1770・#2066）: 部品を流れの手に置き、手ごとの4つを出す（試験の報告 audit-exam-part-reach と同じ関数・own:_reach:summary の detail.byPlace）
import { partPlaceDetail, partPlaceLines, partPlacesOf, partReachByPlace } from "./lib/part-place";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
(async () => {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
  const h = new Date(Date.now() + 9 * 3_600_000).getUTCHours();
  const day = h >= 9 && h < 22 && !process.argv.includes("--force");
  const days = day ? 1 : Number(arg("days", "7"));
  const since = new Date(Date.now() - days * 864e5).toISOString();
  const ds: OwnDecision[] = [];
  const pd: ProdDecision[] = [];
  for (let from = 0; from < 20000; from += 1000) {
    const { data, error } = await sb.from("brain_decision_logs").select("id,conversation_id,created_at,digest").gte("created_at", since).order("created_at").order("id").range(from, from + 999);
    if (error) throw new Error(error.message);
    for (const r of (data ?? []) as Array<{ id: string; conversation_id: string; created_at: string; digest: Record<string, unknown> | null }>) {
      ds.push({ conv: r.conversation_id, at: r.created_at, digest: r.digest ?? {} });
      pd.push({ id: String(r.id), conv: r.conversation_id, at: r.created_at, digest: r.digest ?? {} });
    }
    if ((data ?? []).length < 1000) break;
  }
  // 2026-12-26 W1（#1770）: 見張りの番（判定・スタッフの AIX・下書き）。判断の記録の id で結ぶ
  const wt: ProdWatch[] = [];
  for (let from = 0; from < 20000; from += 1000) {
    const { data, error } = await sb.from("line_watch_turns").select("id,decision_id,verdict,staff_aix,draft_last").gte("created_at", since).not("decision_id", "is", null).order("id").range(from, from + 999);
    if (error) throw new Error(error.message);
    for (const r of (data ?? []) as Array<{ decision_id: string | null; verdict: string | null; staff_aix: unknown; draft_last: string | null }>) {
      if (r.decision_id) wt.push({ decisionId: String(r.decision_id), verdict: r.verdict ?? null, staffAix: staffAixTypesOf(r.staff_aix), draft: r.draft_last ?? null });
    }
    if ((data ?? []).length < 1000) break;
  }
  const ax: OwnAix[] = [];
  for (let from = 0; from < 20000; from += 1000) {
    const { data, error } = await sb.from("aix_usage_logs").select("conversation_id,created_at,aix_type").gte("created_at", since).order("created_at").range(from, from + 999);
    if (error) throw new Error(error.message);
    for (const r of (data ?? []) as Array<{ conversation_id: string; created_at: string; aix_type: string | null }>) ax.push({ conv: r.conversation_id, at: r.created_at, type: String(r.aix_type ?? "") });
    if ((data ?? []).length < 1000) break;
  }
  // 2027-01-02 統括役（#2253）: 受け持ち表に自動で載せた行（流れの置き場から・印のある物）も同じ数えに入れる＝載せただけで数えない、を作らない
  const cs = ownershipTable(ds, ax, [...OWN_ROWS, ...placedOwnRows(SWITCH_TARGET_MARK)]);
  const marked = ds.filter((d) => typeof d.digest.mtk === "string").length;
  console.log(ownershipLines(cs, ds.length, marked).join("\n"));
  for (const c of cs) if (c.gaps.length) console.log(`  欠け ${c.name}: ${c.gaps.join("／")}`);
  // 2026-12-26 W1（#1770）: 連携の4つと lift（同じ番・試験の報告と同じ関数）
  const lines = staticPartLines();
  const pr = partReachTable(prodReachTurns(pd, wt, ax, lines), { vocab: aixVocab() });
  const sum = partReachSummary(pr);
  console.log(partReachLines(pr, `本番 ${days}日・判断 ${pd.length}番・見張りの番 ${wt.length}`).join("\n"));
  const places = partPlacesOf(PART_ROWS);
  const byPlace = partReachByPlace(pr, places);
  console.log(partPlaceLines(byPlace, `本番 ${days}日`, places).join("\n"));
  const cov = partMarkerCoverage(PART_ROWS, undefined, new Set(Object.keys(lines)));
  const oldUsed = cs.filter((c) => c.gaps.some((g) => g.startsWith("②"))).length, oldRefl = cs.filter((c) => c.gaps.some((g) => g.startsWith("③"))).length;
  console.log(`- 表の目印（番によらない）: 使うの目印が無い 前 ${oldUsed}/${cs.length} → 今 ${cov.parts - cov.usedMarker}/${cov.parts}・反映の目当てが無い 前 ${oldRefl}/${cs.length} → 番で数える目当てが無い ${cov.liftOnly}/${cov.parts}（全部の部品が lift を持つ）・仕組み ${cov.mech}・外へ渡す ${cov.via}・型が表に無い ${cov.untyped.length}`);
  if (process.argv.includes("--write")) {
    const jd = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
    const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);
    const qd: Array<Record<string, unknown>> = cs.flatMap((c): Array<Record<string, unknown>> => [
      { day: jd, metric: `own:${c.key}:hold`, scope: "all", value: c.hold, n: marked, source: "scripts/audit-conductor-ownership.ts（作業員A・#662）" },
      { day: jd, metric: `own:${c.key}:used`, scope: "all", value: pct(c.usedOk, c.usedOf), n: c.usedOf, detail: { head: c.head, gaps: c.gaps }, source: "scripts/audit-conductor-ownership.ts（作業員A・#662）" },
      { day: jd, metric: `own:${c.key}:reflect`, scope: "all", value: pct(c.reflectOk, c.reflectOf), n: c.reflectOf, source: "scripts/audit-conductor-ownership.ts（作業員A・#662）" },
    ]);
    // 2026-12-26 W1（#1770）: 持つのある部品だけ 届く・lift（数だけ・detail に判定済みの番の数）＋全体の1行
    const src2 = "scripts/audit-conductor-ownership.ts（作業員W1・#1770 part-reach）";
    for (const c of pr.filter((x) => x.hold > 0)) {
      qd.push({ day: jd, metric: `own:${c.key}:delivered`, scope: "all", value: pct(c.delivered.ok, c.delivered.of), n: c.delivered.of, detail: { hold: c.hold, kind: c.kind, via: c.via, mech: c.mech, used: c.used, reflected: c.reflected, gaps: c.gaps }, source: src2 });
      qd.push({ day: jd, metric: `own:${c.key}:lift`, scope: "all", value: c.lift.pts, n: c.lift.judgedOn, detail: { closeOn: c.lift.closeOn, judgedOn: c.lift.judgedOn, closeOff: c.lift.closeOff, judgedOff: c.lift.judgedOff, verdict: c.lift.verdict }, source: src2 });
    }
    qd.push({ day: jd, metric: "own:_reach:summary", scope: "all", value: sum.usedCounted, n: sum.held, detail: { ...sum, coverage: { parts: cov.parts, usedMarker: cov.usedMarker, reflectTarget: cov.reflectTarget, liftOnly: cov.liftOnly, mech: cov.mech, via: cov.via, untyped: cov.untyped.length }, old: { usedGap: oldUsed, reflectGap: oldRefl, parts: cs.length }, byPlace: partPlaceDetail(byPlace) }, source: src2 });
    const { error } = await sb.from("quality_daily").upsert(qd, { onConflict: "day,metric,scope" });
    if (error) throw new Error(error.message);
    console.log(`書いた: quality_daily ${qd.length}行（${jd}）`);
  }
  process.exitCode = 0; // process.exit は使わない（Windows の 0xC0000409 の落ち・13330ed0b と同じ・晩の鎖で書いた後に落ちた 5回）
})().catch((e) => { console.error(e); process.exit(1); });
