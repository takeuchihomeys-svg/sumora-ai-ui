import { describe, it, expect } from "vitest";
import { stageUpCandidates, stageUpMorningLines, stepUp, isHumanWaitReason, stageUpCandidatesWatchOn, stageUpSql } from "../stage-up-candidates";

const NOW = Date.parse("2026-12-13T00:00:00Z");
const ago = (h: number) => new Date(NOW - h * 3_600_000).toISOString();

describe("stage-up-candidates", () => {
  it("1段上: yuma→pct:10→pct:50→all・off/all は無し", () => {
    expect(stepUp({ kind: "yuma" })).toEqual({ kind: "pct", pct: 10 });
    expect(stepUp({ kind: "pct", pct: 10 })).toEqual({ kind: "pct", pct: 50 });
    expect(stepUp({ kind: "pct", pct: 5 })).toEqual({ kind: "pct", pct: 10 });
    expect(stepUp({ kind: "pct", pct: 50 })).toEqual({ kind: "all" });
    expect(stepUp({ kind: "all" })).toBeNull();
    expect(stepUp({ kind: "off" })).toBeNull();
  });

  it("12/12 朝の漏れの形: pct:50 で1日以上は候補（→all）・off と all は見ない", () => {
    const r = stageUpCandidates([
      { switch_name: "A", stage: "pct:50", reason: "朝の段上げ 12/11: pct:10", set_by: "統括役 12/11", updated_at: ago(30) },
      { switch_name: "B", stage: "pct:10", reason: "x", set_by: "統括役", updated_at: ago(80) },
      { switch_name: "C", stage: "all", reason: "x", set_by: "統括役", updated_at: ago(200) },
      { switch_name: "D", stage: "off", reason: "x", set_by: "統括役", updated_at: ago(200) },
    ], NOW);
    expect(r.candidates.map((c) => [c.name, c.from, c.to])).toEqual([["B", "pct:10", "pct:50"], ["A", "pct:50", "all"]]);
    expect(r.candidates[0].sql).toContain("on conflict (switch_name)");
    expect(r.candidates[0].sql).toContain("'pct:50'");
  });

  it("1日未満は候補にしない（1日未満に数える）", () => {
    const r = stageUpCandidates([{ switch_name: "A", stage: "pct:50", reason: "", set_by: "統括役", updated_at: ago(23.9) }], NOW);
    expect(r.candidates).toHaveLength(0);
    expect(r.young.map((y) => y.name)).toEqual(["A"]);
  });

  it("人の確認待ちの yuma 行は候補にせず別に数える（実の理由欄）", () => {
    const r = stageUpCandidates([
      { switch_name: "STAFF_RESULT_TYPED_NUDGE", stage: "yuma", reason: "12/11 竹内さん「どちらもそれでよい」: YUMA の会話だけで入れて竹内さんが画面で確かめる（D 27a851cb6・main 37580bed9）", set_by: "統括役", updated_at: ago(40) },
      { switch_name: "PICKUP_FOCUS_ONE", stage: "yuma", reason: "12/12 竹内さん #253「YUMA で見てから on」（KB 24404266）", set_by: "統括役", updated_at: ago(30) },
      { switch_name: "FLOOR_NG_SECOND_READ", stage: "yuma", reason: "12/12 朝 出口の決定論・変わる1人を目読み誤り0（C）", set_by: "統括役", updated_at: ago(30) },
    ], NOW);
    expect(r.humanWait.map((h) => h.name).sort()).toEqual(["PICKUP_FOCUS_ONE", "STAFF_RESULT_TYPED_NUDGE"]);
    expect(r.candidates.map((c) => [c.name, c.to])).toEqual([["FLOOR_NG_SECOND_READ", "pct:10"]]);
  });

  it("人の確認待ちの言い方: 済んだ目読みには当てない", () => {
    expect(isHumanWaitReason("STAFF_RESULT_TYPED_NUDGE と一緒に YUMA で目読み")).toBe(true);
    expect(isHumanWaitReason("437人で変わる4人を目読み誤り0（C）")).toBe(false);
    expect(isHumanWaitReason(null)).toBe(false);
  });

  it("見張りが戻した物（set_by=rollout-watch か rollout_down の記録 7日内）は候補にしない", () => {
    const r = stageUpCandidates([
      { switch_name: "A", stage: "pct:50", reason: "一致 on 60%・8pt 下がった", set_by: "rollout-watch", updated_at: ago(50) },
      { switch_name: "B", stage: "pct:10", reason: "統括役が書き直した", set_by: "統括役", updated_at: ago(50) },
      { switch_name: "C", stage: "pct:10", reason: "x", set_by: "統括役", updated_at: ago(50) },
    ], NOW, [
      { switch_name: "B", at: ago(60), from: "pct:50", to: "pct:10" },
      { switch_name: "C", at: ago(24 * 8), from: "pct:50", to: "pct:10" }, // 7日より前は数えない
    ]);
    expect(r.rolledBack.map((b) => b.name).sort()).toEqual(["A", "B"]);
    expect(r.candidates.map((c) => c.name)).toEqual(["C"]);
  });

  it("朝の行の印: 候補なし ✅・1日以上 🟡・3日以上 🔴", () => {
    const none = stageUpMorningLines(stageUpCandidates([], NOW));
    expect(none[0]).toMatch(/^- ✅ 段上げの候補.*0本/);
    const y = stageUpMorningLines(stageUpCandidates([{ switch_name: "A", stage: "pct:50", updated_at: ago(30) }], NOW));
    expect(y[0]).toMatch(/^- 🟡 段上げの候補.*1本/);
    expect(y.some((l) => l.includes("A: pct:50→all（30時間）"))).toBe(true);
    expect(y.some((l) => l.includes("insert into rollout_overrides"))).toBe(true);
    const r = stageUpMorningLines(stageUpCandidates([{ switch_name: "A", stage: "pct:50", updated_at: ago(73) }], NOW));
    expect(r[0]).toMatch(/^- 🔴/);
  });

  it("スイッチ: 既定 on・=off で止まる", () => {
    expect(stageUpCandidatesWatchOn({})).toBe(true);
    expect(stageUpCandidatesWatchOn({ STAGE_UP_CANDIDATES_WATCH: "OFF" })).toBe(false);
  });

  it("SQL の雛形は引用符を逃がす", () => {
    expect(stageUpSql("X'Y", "pct:10", "pct:50", 30)).toContain("'X''Y'");
  });
});
