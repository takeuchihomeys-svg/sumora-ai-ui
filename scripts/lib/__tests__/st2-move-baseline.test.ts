// 実行: npx tsx scripts/lib/__tests__/st2-move-baseline.test.ts
// 2026-12-24 夜 作業員W1（台帳 #1639）: 第2の竹内の一手の0円の物差し（場面の多い道・近い番の道・先を見ない・線の案）。値はすべて合成
import { priorOf, sceneMajority, nearestOwn, evalBaselines, rateBand, overLine, sceneLine, routeOfCode, type GoldTurn } from "../st2-move-baseline";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, note = "") { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${note}`); } }

const g = (conv: string, at: string, scene: string, codes: string[], tpo: string | null = null): GoldTurn =>
  ({ key: `${conv.slice(0, 8)}@${at}`, conv, at, scene, tpo, route: routeOfCode(codes[0]), codes });
const A = "aaaaaaaa-0000-4000-8000-000000000001", B = "bbbbbbbb-0000-4000-8000-000000000002", C = "cccccccc-0000-4000-8000-000000000003", D = "dddddddd-0000-4000-8000-000000000004";

console.log("先を見ない（前の日・同じ会話を外す）");
const turns = [
  g(A, "2026-12-01T01:00:00Z", "物件の反応", ["AIX:property_check_result", "2段:check"], "検討"),
  g(B, "2026-12-02T01:00:00Z", "物件の反応", ["AIX:property_check_result", "2段:check"], "検討"),
  g(C, "2026-12-03T01:00:00Z", "物件の反応", ["返信"], "お礼"),
  g(A, "2026-12-04T01:00:00Z", "物件の反応", ["2段:check"], "検討"),
  g(D, "2026-12-04T05:00:00Z", "物件の反応", ["返信"], "お礼"),
  g(B, "2026-12-05T01:00:00Z", "内覧の日程", ["AIX:viewing_invite"]),
];
const t4 = turns[3];
const pr4 = priorOf(turns, t4);
t("手本は前の日の番だけ・同じ会話（A）は外す・同じ日（D の 12/04）も外す", pr4.map((x) => x.conv.slice(0, 1)).join() === "b,c", pr4.map((x) => x.key).join());
t("場面の多い道: 同じ数なら新しい番の符号（B の AIX・2段:check と C の返信が1つずつ → 新しい C の返信）", sceneMajority(pr4, "物件の反応")?.code === "返信");
t("場面の多い道は符号の組を数える（同じ番の AIX:property_check_result と 2段:check は同じ数・時刻も同じ＝名前の順で 2段:check）", sceneMajority(turns.slice(0, 2), "物件の反応")?.code === "2段:check");
t("近い番の道: 同じ TPO のいちばん新しい番が先（検討 → B）", nearestOwn(pr4, t4)?.code === "AIX:property_check_result");
t("同じ TPO が無ければ同じ場面のいちばん新しい番（お礼 → C）", nearestOwn(pr4, { ...t4, tpo: "見送り" })?.code === "返信");
t("同じ場面の手本が無ければ予想なし", sceneMajority(pr4, "内覧の日程") === null && nearestOwn(pr4, turns[5]) === null);

console.log("場面ごとの当たり（道と符号の2段）");
const ev = evalBaselines(turns);
const pv = ev.perScene.find((e) => e.scene === "物件の反応")!;
t("場面の番の数・手本のある番（最初の番は手本なし）", pv.n === 5 && pv.covered === 4 && ev.all.n === 6, JSON.stringify(pv));
t("当たりの数（場面の多い道 道3・符号1／近い番の道 道2・符号2・どちらも4番）", JSON.stringify(pv.majority) === JSON.stringify({ n: 4, route: 3, code: 1 }) && JSON.stringify(pv.nearest) === JSON.stringify({ n: 4, route: 2, code: 2 }), JSON.stringify([pv.majority, pv.nearest]));
t("主の符号の数（多い順・同じ数は先に出た順）", JSON.stringify(pv.codes) === JSON.stringify([["AIX:property_check_result", 2], ["返信", 2], ["2段:check", 1]]), JSON.stringify(pv.codes));

console.log("率と幅・線の案");
const b = rateBand(9, 10);
t("率 90%・SE 9.5・下の端 71", b.rate === 90 && b.se === 9.5 && b.low === 71, JSON.stringify(b));
t("番が10未満は線を超えない", !overLine({ n: 9, route: 9, code: 9 }).route);
t("20番で道 19・符号 18 ＝ 道は超える（下 85.3）・符号は超える（下 76.6）", (() => { const o = overLine({ n: 20, route: 19, code: 18 }); return o.route && o.code; })());
t("20番で符号 15 ＝ 符号は超えない（下 55.6）", !overLine({ n: 20, route: 19, code: 15 }).code);
t("1行に数と符号だけ（会話の id は出さない）", (() => { const l = sceneLine(pv); return l.startsWith("- 物件の反応: 金 5番") && !l.includes("aaaaaaaa") && !l.includes("bbbbbbbb"); })(), sceneLine(pv));
t("道の符号: AIX で始まれば AIX・ほか（返信・2段）は返信", routeOfCode("AIX:物件") === "aix" && routeOfCode("2段:check") === "reply" && routeOfCode("返信") === "reply");

console.log(`\n${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
