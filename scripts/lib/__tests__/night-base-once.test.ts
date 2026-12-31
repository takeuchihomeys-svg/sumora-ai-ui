// 夜の基準と2つ目の目（OpenAI）の二重の数え（stall-detectors の nightBaseOnceOf）と流れの点検の行 night_base_once の単体テスト（LLM も DB も使わない）
// 2026-12-27 夜 統括役（台帳 #1951）: 12/27 21:00:11 に main の係と remote-1 の係が2本ずつ積んだ（札は記録だけの既定のまま）
// 実行: npx tsx scripts/lib/__tests__/night-base-once.test.ts（全 PASS で exit 0）
import { nightBaseOnceOf } from "../stall-detectors";
import { IMPROVE_FLOW_BOTTLENECKS, nightBaseOnceVerdict } from "../improve-flow-bottlenecks";
import { stallTypeOf } from "../stall-types";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, detail = "") => { if (cond) pass++; else { fail++; console.error(`✗ ${name}${detail ? `\n   ${detail}` : ""}`); } };

// 12/27 の晩の実物の形（conductor.log の行・本文は名と時刻だけ）
const LOG = [
  "2026-12-20T12:00:11.000Z 夜の基準の依頼を積んだ: night-base-2026-12-20（夜だけ流す）",
  "2026-12-20T12:00:11.001Z 夜の基準の依頼を積んだ: night-base-2026-12-20（夜だけ流す）",
  "2026-12-26T12:00:10.100Z 夜の基準の依頼を積んだ: night-base-2026-12-26（夜だけ流す）",
  "2026-12-26T12:00:10.200Z 夜の2つ目の目（OpenAI）を積んだ: night-oa-2026-12-26（30問・gpt-6.2-sol）",
  "2026-12-26T23:08:07.157Z 流す: night-oa-2026-12-26（夜の2つ目の目（OpenAI）・（OpenAI のブレイン）・1本・C:\\x\\exam-night）",
  "2026-12-27T12:00:11.937Z   ⚠ 夜の基準の札はもう取られている（2026-12-27・別の係が積んだ）: 記録だけ・今まで通り積む（EXAM_NIGHT_BASE_CLAIM=on で積まない）",
  "2026-12-27T12:00:11.945Z 夜の基準の依頼を積んだ: night-base-2026-12-27（夜だけ流す）\r",
  "2026-12-27T12:00:11.977Z 夜の2つ目の目（OpenAI）を積んだ: night-oa-2026-12-27（30問・gpt-6.2-sol）\r",
  "2026-12-27T12:00:12.041Z 夜の基準の依頼を積んだ: night-base-2026-12-27（夜だけ流す）",
  "2026-12-27T12:00:12.064Z 夜の2つ目の目（OpenAI）を積んだ: night-oa-2026-12-27（30問・gpt-6.2-sol）",
  "2026-12-27T12:15:19.432Z 足した: nlc1227r-on（作業員W1・NEAR_OPINION_LINE_TO_COMPOSE・1本の試験）",
];
const NOW = Date.parse("2026-12-27T13:00:00Z"); // JST 12/27 22:00

const n3 = nightBaseOnceOf(LOG, NOW, 3);
ok("直近3晩だけ数える（12/20 は外す）", n3.map((x) => x.day).join(",") === "2026-12-26,2026-12-27", JSON.stringify(n3));
const d27 = n3.find((x) => x.day === "2026-12-27");
ok("12/27 は夜の基準も2つ目の目も2本ずつ（CRLF の行も数える）", d27?.baseQueued === 2 && d27?.oaQueued === 2 && d27?.baseRan === 0 && d27?.oaRan === 0, JSON.stringify(d27));
const d26 = n3.find((x) => x.day === "2026-12-26");
ok("12/26 は1本ずつ・2つ目の目は1回流れた", d26?.baseQueued === 1 && d26?.oaQueued === 1 && d26?.oaRan === 1 && d26?.baseRan === 0, JSON.stringify(d26));
ok("札の注意の行（⚠）は積んだに数えない", nightBaseOnceOf([LOG[5]], NOW, 3).length === 0);
ok("10晩なら 12/20 の二重も入る", nightBaseOnceOf(LOG, NOW, 10).find((x) => x.day === "2026-12-20")?.baseQueued === 2);

// 判定
ok("読めない＝？", nightBaseOnceVerdict(null).state === "unknown");
const bad = nightBaseOnceVerdict({ nights: n3, days: 3 });
ok("12/27 の形は赤", bad.state === "bad" && /2本ずつの晩 1/.test(bad.why) && /12\/27 夜の基準 積んだ 2/.test(bad.why), bad.why);
const good = nightBaseOnceVerdict({ nights: [d26!], days: 3 });
ok("1本ずつなら緑", good.state === "ok" && /12\/26 積んだ 1・1/.test(good.why), good.why);
ok("積んだ晩が無くても緑", nightBaseOnceVerdict({ nights: [], days: 3 }).state === "ok");
const ranTwice = nightBaseOnceVerdict({ nights: [{ day: "2026-12-09", baseQueued: 1, oaQueued: 1, baseRan: 2, oaRan: 1 }], days: 3 });
ok("積んだのは1本でも2回流れたら赤（12/09 の夜の基準は2回流れた）", ranTwice.state === "bad" && /流れた 2/.test(ranTwice.why), ranTwice.why);

// 正本の行
const row = IMPROVE_FLOW_BOTTLENECKS.find((r) => r.id === "night_base_once");
ok("流れの点検の正本に行がある（台帳 #1951）", !!row && row.ledgerItem === 1951 && row.owner === "統括役");
ok("行の判定は nightBaseOnce を読む", row?.judge({ nightBaseOnce: { nights: n3, days: 3 } } as never).state === "bad" && row?.judge({ nightBaseOnce: null } as never).state === "unknown");

// 止まりの型（12/27 21:38 の型なし 2つ＋この行）
ok("night_base_once は on にしていない", stallTypeOf({ id: "night_base_once", state: "bad", why: bad.why }) === "not_on");
ok("must_do_pillar_stall は持ち主が止まっている", stallTypeOf({ id: "must_do_pillar_stall", state: "bad", why: "絶対リストの止まり 1（作業員W1 は #1943 を作っているのに、柱6 の今は並びの一番前の #1491（試験通過）＝絶対リストの今が本当の今と違う）" }) === "owner_stalled");
ok("fit_loop_nightly は作っていない（毎晩の仕事に無い）", stallTypeOf({ id: "fit_loop_nightly", state: "bad", why: "当てはめの輪が 47時間 回っていない（線 36時間）" }) === "not_built");

console.log(`night-base-once: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
