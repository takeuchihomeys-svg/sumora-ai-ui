// 実行: npx tsx app/lib/__tests__/stage-up-candidates.test.ts
// 2026-12-12 作業員R4: 段上げの候補（純関数）
import { stageUpCandidates, stageUpMorningLines, stepUp, isHumanWaitReason, stageUpCandidatesWatchOn, stageUpSql } from "../stage-up-candidates";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, note = "") { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${note}`); } }
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const NOW = Date.parse("2026-12-13T00:00:00Z");
const ago = (h: number) => new Date(NOW - h * 3_600_000).toISOString();

console.log("1段上");
t("yuma→pct:10→pct:50→all・off/all は無し",
  eq(stepUp({ kind: "yuma" }), { kind: "pct", pct: 10 }) && eq(stepUp({ kind: "pct", pct: 10 }), { kind: "pct", pct: 50 }) &&
  eq(stepUp({ kind: "pct", pct: 5 }), { kind: "pct", pct: 10 }) && eq(stepUp({ kind: "pct", pct: 50 }), { kind: "all" }) &&
  stepUp({ kind: "all" }) === null && stepUp({ kind: "off" }) === null);

console.log("12/12 朝の漏れの形");
{
  const r = stageUpCandidates([
    { switch_name: "A", stage: "pct:50", reason: "朝の段上げ 12/11: pct:10", set_by: "統括役 12/11", updated_at: ago(30) },
    { switch_name: "B", stage: "pct:10", reason: "x", set_by: "統括役", updated_at: ago(80) },
    { switch_name: "C", stage: "all", reason: "x", set_by: "統括役", updated_at: ago(200) },
    { switch_name: "D", stage: "off", reason: "x", set_by: "統括役", updated_at: ago(200) },
  ], NOW);
  t("pct で1日以上は候補・off と all は見ない・長い順", eq(r.candidates.map((c) => [c.name, c.from, c.to]), [["B", "pct:10", "pct:50"], ["A", "pct:50", "all"]]), JSON.stringify(r.candidates));
  t("SQL の雛形は upsert", r.candidates[0].sql.includes("on conflict (switch_name)") && r.candidates[0].sql.includes("'pct:50'"));
}

console.log("1日未満");
{
  const r = stageUpCandidates([{ switch_name: "A", stage: "pct:50", reason: "", set_by: "統括役", updated_at: ago(23.9) }], NOW);
  t("候補にせず 1日未満に数える", r.candidates.length === 0 && eq(r.young.map((y) => y.name), ["A"]));
}

console.log("人の確認待ち（実の理由欄）");
{
  const r = stageUpCandidates([
    { switch_name: "STAFF_RESULT_TYPED_NUDGE", stage: "yuma", reason: "12/11 竹内さん「どちらもそれでよい」: YUMA の会話だけで入れて竹内さんが画面で確かめる（D 27a851cb6・main 37580bed9）", set_by: "統括役", updated_at: ago(40) },
    { switch_name: "PICKUP_FOCUS_ONE", stage: "yuma", reason: "12/12 竹内さん #253「YUMA で見てから on」（KB 24404266）", set_by: "統括役", updated_at: ago(30) },
    { switch_name: "FLOOR_NG_SECOND_READ", stage: "yuma", reason: "12/12 朝 出口の決定論・変わる1人を目読み誤り0（C）", set_by: "統括役", updated_at: ago(30) },
  ], NOW);
  t("確かめ待ちの yuma は別に数える", eq(r.humanWait.map((h) => h.name).sort(), ["PICKUP_FOCUS_ONE", "STAFF_RESULT_TYPED_NUDGE"]), JSON.stringify(r.humanWait));
  t("済んだ目読みの yuma は候補", eq(r.candidates.map((c) => [c.name, c.to]), [["FLOOR_NG_SECOND_READ", "pct:10"]]), JSON.stringify(r.candidates));
}
t("言い方: 済んだ目読みには当てない",
  isHumanWaitReason("STAFF_RESULT_TYPED_NUDGE と一緒に YUMA で目読み") && !isHumanWaitReason("437人で変わる4人を目読み誤り0（C）") && !isHumanWaitReason(null));

console.log("見張りの戻し");
{
  const r = stageUpCandidates([
    { switch_name: "A", stage: "pct:50", reason: "一致 on 60%・8pt 下がった", set_by: "rollout-watch", updated_at: ago(50) },
    { switch_name: "B", stage: "pct:10", reason: "統括役が書き直した", set_by: "統括役", updated_at: ago(50) },
    { switch_name: "C", stage: "pct:10", reason: "x", set_by: "統括役", updated_at: ago(50) },
  ], NOW, [
    { switch_name: "B", at: ago(60), from: "pct:50", to: "pct:10" },
    { switch_name: "C", at: ago(24 * 8), from: "pct:50", to: "pct:10" }, // 7日より前は数えない
  ]);
  t("set_by=rollout-watch と rollout_down（7日内）は候補にしない", eq(r.rolledBack.map((b) => b.name).sort(), ["A", "B"]) && eq(r.candidates.map((c) => c.name), ["C"]), JSON.stringify(r));
}

console.log("朝の行の印");
{
  const none = stageUpMorningLines(stageUpCandidates([], NOW));
  const y = stageUpMorningLines(stageUpCandidates([{ switch_name: "A", stage: "pct:50", updated_at: ago(30) }], NOW));
  const r = stageUpMorningLines(stageUpCandidates([{ switch_name: "A", stage: "pct:50", updated_at: ago(73) }], NOW));
  t("✅ 0本・🟡 1日以上・🔴 3日以上・候補の行と SQL",
    /^- ✅ 段上げの候補.*0本/.test(none[0]) && /^- 🟡 段上げの候補.*1本/.test(y[0]) && y.some((l) => l.includes("A: pct:50→all（30時間）")) &&
    y.some((l) => l.includes("insert into rollout_overrides")) && /^- 🔴/.test(r[0]), JSON.stringify([none[0], y, r[0]]));
}

console.log("効き目が比べられない名（settings_reach の赤・要確認）は上げない（2026-12-23 統括役の頼み⑤）");
{
  const rows = [{ switch_name: "JUDGE_PARALLEL_LOAD", stage: "pct:10", updated_at: ago(30) }, { switch_name: "B", stage: "pct:10", updated_at: ago(30) }, { switch_name: "C", stage: "pct:50", updated_at: ago(5) }];
  const hold = new Map([["JUDGE_PARALLEL_LOAD", "settings_reach 赤: 入れ物の外だけ"], ["C", "settings_reach 要確認: 口だけ"]]);
  const r = stageUpCandidates(rows, NOW, [], hold);
  t("hold の名は候補にせず held に（1日未満でも held）・他は今まで通り",
    r.candidates.map((c) => c.name).join() === "B" && r.held.map((h) => `${h.name}:${h.stage}`).join() === "C:pct:50,JUDGE_PARALLEL_LOAD:pct:10" && r.young.length === 0, JSON.stringify(r));
  const lines = stageUpMorningLines(r);
  t("朝の行に「効き目が比べられない」の数と理由の1行", lines[0].includes("効き目が比べられない 2") && lines.some((l) => l.includes("上げない（効き目が比べられない）: JUDGE_PARALLEL_LOAD（今 pct:10・30時間）｜settings_reach 赤: 入れ物の外だけ")), JSON.stringify(lines));
  const plain = stageUpCandidates(rows, NOW);
  t("hold を渡さなければ今まで通り（held 0）", plain.held.length === 0 && plain.candidates.length === 2 && !stageUpMorningLines(plain)[0].includes("効き目"), JSON.stringify(plain));
}

console.log("スイッチと SQL");
t("既定 on・=off で止まる・引用符を逃がす",
  stageUpCandidatesWatchOn({}) && !stageUpCandidatesWatchOn({ STAGE_UP_CANDIDATES_WATCH: "OFF" }) && stageUpSql("X'Y", "pct:10", "pct:50", 30).includes("'X''Y'"));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
