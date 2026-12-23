// app/lib/__tests__/rollout-watch.test.ts — 段階のスイッチの夜の見張りの判断
//   実行: npx tsx app/lib/__tests__/rollout-watch.test.ts
import { decideRollout, watchedSwitches, isMatchVerdict, isJudgedVerdict, rolloutWatchMode, pctWindowStartMs, tableAllSinceMs, overrideSinceMs } from "../rollout-watch";
let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`); } };
const pct10 = { kind: "pct", pct: 10 } as const, all = { kind: "all" } as const;
t("6pt 下がれば pct:10 → yuma", (() => { const d = decideRollout({ name: "X", stage: pct10, on: { n: 50, match: 30 }, off: { n: 50, match: 33 }, mode: "pct" }); return d.action === "down" && d.to === "yuma" && d.dropPt === 6; })());
t("4pt なら残す", decideRollout({ name: "X", stage: pct10, on: { n: 50, match: 31 }, off: { n: 50, match: 33 }, mode: "pct" }).action === "keep");
t("数が足りなければ戻さない", decideRollout({ name: "X", stage: pct10, on: { n: 19, match: 0 }, off: { n: 50, match: 40 }, mode: "pct" }).action === "thin");
t("all の前後比べは線 8pt（6pt は残す）", decideRollout({ name: "X", stage: all, on: { n: 50, match: 30 }, off: { n: 50, match: 33 }, mode: "all_change" }).action === "keep");
t("all の前後比べで 10pt 下がれば pct:50", decideRollout({ name: "X", stage: all, on: { n: 50, match: 28 }, off: { n: 50, match: 33 }, mode: "all_change" }).to === "pct:50");
t("良くなった時は残す", decideRollout({ name: "X", stage: pct10, on: { n: 50, match: 45 }, off: { n: 50, match: 30 }, mode: "pct" }).action === "keep");
t("見張る名前は pct・all の _STAGE だけ", watchedSwitches({ A_STAGE: "pct:10", B_STAGE: "yuma", C_STAGE: "all", D: "on", E_STAGE: "off" }).join(",") === "A,C");
t("一致は same・same_meaning", isMatchVerdict("same") && isMatchVerdict("same_meaning") && !isMatchVerdict("partial"));
t("na・未判定は数えない", !isJudgedVerdict("na") && !isJudgedVerdict(null) && isJudgedVerdict("different"));
t("既定 off", rolloutWatchMode({}) === "off" && rolloutWatchMode({ ROLLOUT_WATCH: "dry" }) === "dry");
// 2026-12-23 統括役（KB 4704e294）: 段の表で pct にした物が見張られていなかった
const NOW = Date.parse("2026-12-23T10:00:00Z"), H = 3_600_000, D = 24 * H;
const roster = [{ name: "R1", defaultStage: { kind: "off" } as const }, { name: "R2", defaultStage: { kind: "off" } as const }, { name: "R3", defaultStage: { kind: "all" } as const }];
const tbl = [
  { switch_name: "R1", stage: "pct:10", updated_at: new Date(NOW - 2 * H).toISOString() },
  { switch_name: "R2", stage: "yuma", updated_at: new Date(NOW - D).toISOString() },
  { switch_name: "T_NEW_ALL", stage: "all", updated_at: new Date(NOW - 2 * D).toISOString() },
  { switch_name: "T_OLD_ALL", stage: "all", updated_at: new Date(NOW - 30 * D).toISOString() },
  { switch_name: "T_PCT50", stage: "pct:50", updated_at: new Date(NOW - 10 * D).toISOString() },
  { switch_name: "T_BAD", stage: "nonsense", updated_at: new Date(NOW - H).toISOString() },
];
const w = watchedSwitches({}, roster, tbl, NOW);
t("表の pct:10 の名前は見張る（前は表を読まずに外れていた）", w.includes("R1"));
t("表の yuma・読めない段は見張らない", !w.includes("R2") && !w.includes("T_BAD"));
t("表の all は7日以内に変えた物だけ", w.includes("T_NEW_ALL") && !w.includes("T_OLD_ALL"));
t("表の pct は古くても見張る", w.includes("T_PCT50"));
t("コードの既定 all の名簿の物は前と同じに見張る", w.includes("R3"));
t("表を渡さない時は前と同じ答え", watchedSwitches({ A_STAGE: "pct:10" }, roster).join(",") === "A,R3");
t("pct の比べの始まりは表で段を変えた時（7日より新しい時）", pctWindowStartMs("R1", tbl, NOW) === NOW - 2 * H);
t("表で段を変えたのが7日より前なら直近7日", pctWindowStartMs("T_PCT50", tbl, NOW) === NOW - 7 * D);
t("表の行が無い物は直近7日", pctWindowStartMs("NONE", tbl, NOW) === NOW - 7 * D);
t("表の all の時刻", tableAllSinceMs("T_NEW_ALL", tbl) === NOW - 2 * D && tableAllSinceMs("R1", tbl) === null && tableAllSinceMs("NONE", tbl) === null);
t("時刻の読めない行は null", overrideSinceMs("X", [{ switch_name: "X", stage: "pct:10", updated_at: "bad" }]) === null && overrideSinceMs("X", [{ switch_name: "X", stage: "pct:10" }]) === null);
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
