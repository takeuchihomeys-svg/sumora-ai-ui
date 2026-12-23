// 2026-11-10 作業員8: 試験の係の前段で鍵が要る読みを解く決め（exam-near-hook）
// 実行: npx tsx scripts/lib/__tests__/exam-near-hook.test.ts（env 不要・全 OK で exit 0）
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pendingCounts, decideNearResolve, isExamJob, ownerBaseDue, nearLeakByOrigin, selfImproveDue, selfImproveRunDue, selfImproveTryMark, selfImproveDoneMark, SELF_IMPROVE_MAX_TRIES } from "../exam-near-hook";
import { readFileSync } from "node:fs";

let passed = 0, failed = 0;
function t(name: string, cond: boolean, extra?: unknown) {
  if (cond) { passed++; console.log("  OK  " + name); } else { failed++; console.log("  NG  " + name + (extra !== undefined ? "  " + JSON.stringify(extra).slice(0, 300) : "")); }
}

const root = mkdtempSync(join(tmpdir(), "near-hook-"));
try {
  mkdirSync(join(root, "2026-11-09", "pending"), { recursive: true });
  mkdirSync(join(root, "2026-11-10", "pending"), { recursive: true });
  mkdirSync(join(root, "2026-11-08", "pending-leaked-before-8c1b057c"), { recursive: true });
  writeFileSync(join(root, "2026-11-09", "pending", "k-a.json"), "{}");
  writeFileSync(join(root, "2026-11-09", "pending", "k-b.json"), "{}");
  writeFileSync(join(root, "2026-11-09", "pending", "note.txt"), "");
  writeFileSync(join(root, "2026-11-08", "pending-leaked-before-8c1b057c", "k-c.json"), "{}");
  mkdirSync(join(root, "keys"), { recursive: true });
  const c = pendingCounts(root);
  t("日ごとの頼みの数（.json だけ・空の日と退けた置き場は数えない）", JSON.stringify(c) === JSON.stringify({ "2026-11-09": 2 }), c);
  t("置き場が無ければ空", Object.keys(pendingCounts(join(root, "none"))).length === 0);
} finally { rmSync(root, { recursive: true, force: true }); }

t("試験の依頼だけ（tsc・tsc-remote・読むだけの cmd は除く）", isExamJob({}) && isExamJob({ runner: "cmd" }) && !isExamJob({ runner: "tsc-remote" }) && !isExamJob({ runner: "tsc" }) && !isExamJob({ runner: "cmd", readOnly: true }));
const counts = { "2026-11-10": 3, "2026-11-09": 2 };
const has = () => true;
const d1 = decideNearResolve({ job: {}, counts, configEnv: "C:/x/.env.local", env: {}, envExists: has });
t("頼みがあり鍵の env があれば解く（日は古い順・数は合計）", d1.run && d1.days.join() === "2026-11-09,2026-11-10" && d1.total === 5 && d1.envPath === "C:/x/.env.local", d1);
t("config が無ければ EXAM_NEAR_RESOLVE_ENV", (() => { const d = decideNearResolve({ job: {}, counts, env: { EXAM_NEAR_RESOLVE_ENV: "C:/y" }, envExists: has }); return d.run && d.envPath === "C:/y"; })());
t("鍵の env が無ければ解かない（no_env）", decideNearResolve({ job: {}, counts, env: {}, envExists: has }).run === false);
t("env のファイルが無ければ解かない（env_missing）", (() => { const d = decideNearResolve({ job: {}, counts, configEnv: "C:/x", env: {}, envExists: () => false }); return !d.run && d.why === "env_missing"; })());
t("頼みが無ければ解かない", (() => { const d = decideNearResolve({ job: {}, counts: {}, configEnv: "C:/x", env: {}, envExists: has }); return !d.run && d.why === "no_pending"; })());
t("tsc-remote の依頼では解かない", (() => { const d = decideNearResolve({ job: { runner: "tsc-remote" }, counts, configEnv: "C:/x", env: {}, envExists: has }); return !d.run && d.why === "not_exam"; })());
t("EXAM_NEAR_RESOLVE_HOOK=off で止まる", (() => { const d = decideNearResolve({ job: {}, counts, configEnv: "C:/x", env: { EXAM_NEAR_RESOLVE_HOOK: "OFF" }, envExists: has }); return !d.run && d.why === "switch_off"; })());

// 2026-11-11 作業員8: 取りこぼしの網を1日1回・JST 1:30 以降
{
  const at = (jst: string) => Date.parse(`${jst}+09:00`);
  t("JST 1:29 は流さない", !ownerBaseDue(null, at("2026-11-12T01:29:00")).due);
  t("JST 1:30 は流す（日は JST）", (() => { const d = ownerBaseDue("2026-11-11", at("2026-11-12T01:30:00")); return d.due && d.day === "2026-11-12"; })());
  t("同じ日に2回は流さない", !ownerBaseDue("2026-11-12", at("2026-11-12T10:00:00")).due);
  t("係が 1:30 に止まっていても、その日のうちに立ち上がれば流す", ownerBaseDue("2026-11-11", at("2026-11-12T09:00:00")).due);
  t("EXAM_OWNER_BASE_NIGHTLY=off で流さない", !ownerBaseDue(null, at("2026-11-12T02:00:00"), { EXAM_OWNER_BASE_NIGHTLY: "off" }).due);
}

{
  // 2026-11-21 作業員H: q453 の2本（別の会話の決まり文句の受けが 0.005）は漏れでない・元の会話の番は漏れ
  const body = JSON.stringify({ p_before: "2026-10-15T09:31:23.524Z", p_exclude_conv: "orig" });
  const rows = [{ source_key: "msg:a", distance: 0.005, turn_at: "2026-09-12T07:15:29Z" }, { source_key: "msg:b", distance: 0.2, turn_at: "2026-09-01T00:00:00Z" }];
  const conv = (m: Record<string, string>) => (k: string) => m[k];
  const other = nearLeakByOrigin("match_conductor_focus", body, rows, conv({ "msg:a": "other" }), "orig");
  t("別の会話の 0.01 未満は漏れに数えない", !other.leak && other.closeOther === 1 && other.close === 0);
  t("元の会話の 0.01 未満は漏れ", nearLeakByOrigin("match_conductor_focus", body, rows, conv({ "msg:a": "orig" }), "orig").leak);
  t("会話が分からない番は漏れ（安全側）", nearLeakByOrigin("match_conductor_focus", body, rows, conv({}), "orig").leak);
  t("元の番より後の番は会話に関係なく漏れ", nearLeakByOrigin("match_conductor_focus", body, [{ source_key: "msg:c", distance: 0.3, turn_at: "2026-10-16T00:00:00Z" }], conv({ "msg:c": "other" }), "orig").leak);
  t("元の会話が分からない頼みは今まで通り", nearLeakByOrigin("match_conductor_focus", body, rows, conv({ "msg:a": "other" }), null).leak);
}
{
  // 2026-11-21 作業員N: 毎朝の1枚は JST 6:30〜8:59 と 22時以降だけ・1日1回
  const at = (hm: string) => Date.parse(`2026-11-22T${hm}:00+09:00`);
  t("6:29 はまだ", !selfImproveDue(null, at("06:29")).due);
  t("6:30 は流す", selfImproveDue("2026-11-21", at("06:30")).due);
  t("9:00 は流さない（営業時間）", !selfImproveDue("2026-11-21", at("09:00")).due);
  t("22:00 は取り返す", selfImproveDue("2026-11-21", at("22:00")).due);
  t("同じ日は繰り返さない", !selfImproveDue("2026-11-22", at("07:00")).due);
  t("off で止まる", !selfImproveDue(null, at("07:00"), { EXAM_SELF_IMPROVE_DAILY: "off" }).due);
}
{
  // 2026-12-24 作業員W1（統括役・KB 9e0ef8e5）: 「この日は済み」は成功の後だけ・落ちた日は同じ日の窓でもう1回だけ
  const at = (hm: string) => Date.parse(`2026-12-24T${hm}:00+09:00`);
  const day = "2026-12-24";
  t("印なし・6:30＝1回目", (() => { const d = selfImproveRunDue(null, at("06:30")); return d.due && d.tryNo === 1 && d.day === day; })());
  t("前の日の印・6:30＝1回目", selfImproveRunDue({ day: "2026-12-23", ok: true, tries: 1 }, at("06:30")).tryNo === 1);
  t("窓の外（9:00〜21:59）は流さない", !selfImproveRunDue(null, at("12:00")).due);
  const t1 = selfImproveTryMark(day, 1, at("06:30"));
  t("流す前の印は ok: null（済みではない）・1回と数える", t1.ok === null && t1.tries === 1 && t1.day === day);
  const okMark = selfImproveDoneMark(t1, 0, at("06:45"));
  t("exit 0 の後だけ済み", okMark.ok === true && !selfImproveRunDue(okMark, at("07:30")).due && !selfImproveRunDue(okMark, at("22:30")).due);
  const ng1 = selfImproveDoneMark(t1, 1, at("06:30"));
  t("落ちた印は済みではない（ok: false）", ng1.ok === false && ng1.status === 1);
  t("落ちた直後（30分以内）は待つ", !selfImproveRunDue(ng1, at("06:50")).due);
  t("30分後・同じ窓でもう1回（2回目）", (() => { const d = selfImproveRunDue(ng1, at("07:01")); return d.due && d.tryNo === 2; })());
  t("落ちた日の流し直しは9時を過ぎたら22時以降の窓", !selfImproveRunDue(ng1, at("10:00")).due && selfImproveRunDue(ng1, at("22:00")).due);
  const ng2 = selfImproveDoneMark(selfImproveTryMark(day, 2, at("07:01")), 1, at("07:02"));
  t("2回落ちたら同じ日はもう流さない（何回も回さない）", SELF_IMPROVE_MAX_TRIES === 2 && !selfImproveRunDue(ng2, at("08:00")).due && !selfImproveRunDue(ng2, at("23:00")).due);
  t("2回目で成功すれば済み", !selfImproveRunDue(selfImproveDoneMark(selfImproveTryMark(day, 2, at("07:01")), 0, at("07:20")), at("08:00")).due);
  t("流している途中で係が落ちた印（ok: null）も1回と数え、30分後に2回目", (() => { const d = selfImproveRunDue(t1, at("07:05")); return d.due && d.tryNo === 2; })());
  t("古い形の印（{day, at} だけ）は今まで通り済み", !selfImproveRunDue({ day, at: new Date(at("06:30")).toISOString() }, at("07:30")).due);
  t("off で止まる（流し直しも）", !selfImproveRunDue(null, at("07:00"), { EXAM_SELF_IMPROVE_DAILY: "off" }).due && !selfImproveRunDue(ng1, at("07:30"), { EXAM_SELF_IMPROVE_DAILY: "off" }).due);
  // 係の配線（壊して落ちる）: 先に「済み」を付ける形に戻っていない・流した後に結果の印・鍵の関所を通してから流す
  const src = readFileSync(join(__dirname, "..", "..", "exam-conductor.ts"), "utf8");
  const spawnAt = src.indexOf('"scripts/self-improve.ts", "--write"]');
  t("係: 流す前に { day, at } だけの済みの印を付けない", !/writeFileSync\(siFile, JSON\.stringify\(\{ day: si\.day, at: new Date\(\)\.toISOString\(\) \}\)\)/.test(src));
  t("係: 流した後に selfImproveDoneMark で結果の印", spawnAt > 0 && src.indexOf("selfImproveDoneMark(siTry, r.status", spawnAt) > spawnAt);
  t("係: 印の判定は selfImproveRunDue", /const si = selfImproveRunDue\(/.test(src) && !/const si = selfImproveDue\(/.test(src));
  t("係: 朝の1枚と晩の仕事は鍵の関所を通してから", /if \(si\.due && jobEnvGate\(/.test(src) && /const nzGate = !nz\.due \|\| jobEnvGate\(/.test(src));
}

console.log(`\n${passed} OK / ${failed} NG`);
process.exit(failed ? 1 : 0);
