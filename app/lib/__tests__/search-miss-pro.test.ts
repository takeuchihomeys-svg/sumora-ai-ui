// npx tsx app/lib/__tests__/search-miss-pro.test.ts — 物件検索の外れを統括Pro（案3）と段A の候補（案4）につなぐ（純関数・DB/LLM なし）
import { weakestFromQdRows, missEvidenceRow, parseMissEvidence, runsHittingWeakest, missExamCandidate, MISS_EVIDENCE_LABEL, type MissRun } from "../search-miss-daily";
import { buildCauseRelearn } from "../pro-cause-relearn";
import { causeRelearnFromEvidence } from "../learn-supervisor-pro";
import { withSearchMissEvidence } from "../search-miss-daily-server";

let pass = 0, fail = 0;
const t = (name: string, cond: boolean, extra?: unknown) => { if (cond) { pass++; console.log("  OK  " + name); } else { fail++; console.log("  NG  " + name + (extra !== undefined ? "  " + JSON.stringify(extra).slice(0, 300) : "")); } };

(async () => {
  const qd = [
    { day: "2026-12-08", metric: "pro_search_miss_weakest:all", value: 2, n: 9, detail: { cells: [{ kind: "cond", item: "rent", n: 2 }], label: "条件違い（家賃）" } },
    { day: "2026-12-09", metric: "pro_search_miss_weakest:all", value: 3, n: 11, detail: { cells: [{ kind: "zero", item: "other", n: 3, runs: ["sa_x"] }], label: "0件" } },
    { day: "2026-12-09", metric: "pro_search_miss_weakest:realpro", value: 3, n: 10, detail: { cells: [{ kind: "pref_soft_zero", item: "building_age", n: 3 }] } },
  ];
  const w = weakestFromQdRows(qd);
  t("一番弱い所: 最新の日の all", w?.day === "2026-12-09" && w.kind === "zero" && w.n === 3 && w.judged === 11, w);
  t("一番弱い所: サイトを指せばそのサイト", weakestFromQdRows(qd, "realpro")?.item === "building_age");
  t("一番弱い所: 回数0・行なしは null", weakestFromQdRows([{ day: "2026-12-09", metric: "pro_search_miss_weakest:all", value: 0, n: 5, detail: { cells: [] } }]) === null && weakestFromQdRows([]) === null);
  const ev = missEvidenceRow(w!);
  t("根拠の1行: 読み直せる（往復）", (["day", "site", "kind", "item", "n", "judged"] as const).every((k) => parseMissEvidence([ev])?.[k] === w![k]), [ev, parseMissEvidence([ev])]);
  t("根拠の1行: 無ければ null", parseMissEvidence([{ label: "別", value: "型=zero" }]) === null);

  // 案3: 原子
  const base = buildCauseRelearn({});
  const withMiss = buildCauseRelearn({ searchMiss: w });
  t("原子: 外れがある時だけ c_search_miss_zero", !base.atoms.some((a) => a.id.startsWith("c_search_miss_")) && withMiss.atoms.some((a) => a.id === "c_search_miss_zero" && a.layer === "auto"), withMiss.atoms.map((a) => a.id));
  t("原子: 回数0は作らない（数の無い原因は作らない）", !buildCauseRelearn({ searchMiss: { ...w!, n: 0 } }).atoms.some((a) => a.id.startsWith("c_search_miss_")));
  t("原子: 地図の必須の抜けは連携の層", buildCauseRelearn({ searchMiss: { ...w!, kind: "pref_must", item: "floor_plan" } }).atoms.find((a) => a.id === "c_search_miss_pref_must")?.layer === "link");
  {
    const other = buildCauseRelearn({ auditStatus: "started", filledNull: true, searchMiss: w });
    t("原子: 並びは変えない（今の先頭の原子のまま）", other.atoms[0].id === "c_before_acquire" && other.atoms.some((a) => a.id === "c_search_miss_zero"), other.atoms.map((a) => a.id));
  }
  t("根拠の行から: causeRelearnFromEvidence が読む", causeRelearnFromEvidence([ev], null).atoms.some((a) => a.id === "c_search_miss_zero"));
  t("根拠の行が無い時: 今まで通り（原子なし）", !causeRelearnFromEvidence([{ label: "土台", value: "x" }], null).atoms.some((a) => a.id.startsWith("c_search_miss_")));

  // 案3: 根拠の行を足す（スイッチ）
  const adv = { verdict: "x", meeting: { today: [], evidence: [{ label: "土台 F", value: "✓3/5" }] } };
  const off = await withSearchMissEvidence(adv, { on: false, load: async () => qd as never });
  t("スイッチ off: 足さない（同じ物）", off === adv);
  const on = await withSearchMissEvidence(adv, { on: true, load: async () => qd as never });
  t("スイッチ on: 先頭に1行", on.meeting.evidence[0].label === MISS_EVIDENCE_LABEL && on.meeting.evidence.length === 2 && adv.meeting.evidence.length === 1, on.meeting.evidence);
  t("スイッチ on: 2回目は足さない", (await withSearchMissEvidence(on, { on: true, load: async () => qd as never })).meeting.evidence.length === 2);
  t("読めない時: そのまま", (await withSearchMissEvidence(adv, { on: true, load: async () => { throw new Error("x"); } })) === adv);
  t("時間切れ: そのまま", (await withSearchMissEvidence(adv, { on: true, timeoutMs: 10, load: () => new Promise((r) => setTimeout(() => r(qd as never), 200)) })) === adv);

  // 案4: 当たった回
  const AT = "2026-12-09T00:00:00.000Z";
  const zc = { code: "ZERO_CONFIRMED", severity: "warn", cause_key: "zero_confirmed:realpro", title: "", detail: "" } as never;
  const runs: Array<MissRun & { id: number }> = [
    { id: 11, run_id: "sa_aaaa1111", created_at: AT, site: "realpro", status: "finished", checks: [zc], intended: { station_names: ["x"] } },
    { id: 12, run_id: "sa_bbbb2222", created_at: AT, site: "realpro", status: "finished", checks: [], intended: { station_names: ["x"] } },
    { id: 13, run_id: "sa_cccc3333", created_at: AT, site: "itandi", status: "finished", checks: [zc], intended: { station_names: ["x"] } },
    { id: 14, run_id: "sa_dddd4444", created_at: AT, site: "realpro", status: "abandoned", checks: [zc] },
  ];
  const hit = runsHittingWeakest(runs, new Map(), { kind: "zero", item: "other", site: "all" });
  t("候補: 0件の終わった回だけ（止まった回は入れない）", JSON.stringify(hit.map((h) => h.id)) === "[11,13]", hit);
  t("候補: サイトを指せばそのサイトだけ", JSON.stringify(runsHittingWeakest(runs, new Map(), { kind: "zero", item: "other", site: "itandi" }).map((h) => h.id)) === "[13]");

  {
    const c0 = missExamCandidate(w!, hit, [{ id: 900, evidence: [{ label: "土台", value: "x" }] }]);
    t("段A の候補: 統括Pro の行が無ければ log_id は null", c0.log_id === null && c0.atoms_all[0] === "c_search_miss_zero" && JSON.stringify(c0.search_audit_ids) === "[11,13]" && c0.runs[0] === "sa_aaaa1", c0);
    const c1 = missExamCandidate(w!, hit, [{ id: 901, evidence: [missEvidenceRow(w!)] }, { id: 902, evidence: [missEvidenceRow({ ...w!, day: "2026-12-01" })] }]);
    t("段A の候補: 同じ外れの行を持つ統括Pro の行を選ぶ（日が違う行は選ばない）", c1.log_id === 901, c1);
  }
  console.log(`\n${pass} OK / ${fail} NG`);
  if (fail) process.exit(1);
})();
