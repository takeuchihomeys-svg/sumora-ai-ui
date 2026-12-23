// 読み込み時の定数（名簿の loadTimeOnly）は表を見ず env／コードの既定だけ・表に行を書く道具は断る・SEARCH_MODE_BRAIN の既定 all
//   （統括役の決め C・台帳 #1473 の続き・2026-12-23 作業員W1）
//   実行: npx tsx app/lib/__tests__/load-time-only-table.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { STAGED_SWITCHES, stagedOn, runWithSwitchStage, loadTimeOnlyRefusal, STAGE_OFF } from "../switch-stage";
import { searchModeBrainOn } from "../search-mode-brain";
import { stageUpHold } from "../../../scripts/lib/stage-up-candidates-load";
import { loadTimeOnlyNames } from "../../../scripts/lib/settings-reach";

delete process.env.SEARCH_MODE_BRAIN;
delete process.env.SEARCH_MODE_BRAIN_STAGE;
const ROOT = join(__dirname, "..", "..", "..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");
let n = 0;
const ok = (c: boolean, m: string) => { assert.ok(c, m); n++; };
const ctx = (cid: string | null, name: string, stage: string) => ({ conversationId: cid, overrides: [{ switch_name: name, stage }], loadedAt: 0, fellBack: false });

// ① 名簿の印: 7本＋3本
const LT = STAGED_SWITCHES.filter((s) => s.loadTimeOnly).map((s) => s.name).sort();
const WANT = ["ABOUT_MOVE_IN", "BRAIN_READ_CANDIDATES", "BRAIN_RULE6_OPEN_PROMISE", "BRAIN_RULES_678_FACTS", "BRAIN_SEVEN_FIELDS", "CHECK_SOURCE_AXIS", "LATENT_FIVE", "LIFELINE_RULE_V2", "MINDSET_GAP_NEAR_ONLY", "TURN_READ"];
ok(WANT.every((w) => LT.includes(w)), `読み込み時の定数の印が10本にある（${LT.join(",")}）`);
ok(!LT.includes("SEARCH_MODE_BRAIN"), "SEARCH_MODE_BRAIN は印を付けない（既定 all で揃える）");
const srcSS = read("app/lib/switch-stage.ts");
ok(["TURN_READ", "MINDSET_GAP_NEAR_ONLY", "CHECK_SOURCE_AXIS"].every((x) => loadTimeOnlyNames(srcSS).has(x)), "点検（settings-reach）も同じ印を読む");

// ② 表を見ない: 入れ物の中でも外でも env／コードの既定だけ
for (const name of WANT) {
  const id = "00000000-0000-4000-8000-000000000001";
  ok(runWithSwitchStage(ctx(id, name, "all"), () => stagedOn(name, {}, STAGE_OFF)) === false, `${name}: 表 all でも env が無ければ off`);
  ok(runWithSwitchStage(ctx(id, name, "off"), () => stagedOn(name, { [name]: "on" }, STAGE_OFF)) === true, `${name}: 表 off でも env=on は on`);
  ok(runWithSwitchStage(ctx("dd34f5b0-03bf-4dfb-a598-a4d18ebb8df7", name, "yuma"), () => stagedOn(name, {}, STAGE_OFF)) === false, `${name}: 表 yuma は効かない（読み込み時の定数と同じ）`);
  ok(stagedOn(name, { [`${name}_STAGE`]: "pct:100" }, STAGE_OFF) === true && stagedOn(name, {}, STAGE_OFF) === false, `${name}: 入れ物の外も env だけ`);
}
// 印の無い名は今まで通り表の段が効く
ok(runWithSwitchStage(ctx("c1", "APPLICATION_LINE_DOCS_ONLY", "all"), () => stagedOn("APPLICATION_LINE_DOCS_ONLY", {}, STAGE_OFF)) === true, "印の無い名は表 all が効く（今と同じ）");

// ③ 表に行を書く道具は断る
for (const name of WANT) ok(!!loadTimeOnlyRefusal(name)?.includes("env"), `${name}: 書く道具は断る（env で上げる）`);
ok(loadTimeOnlyRefusal("SEARCH_MODE_BRAIN") === null && loadTimeOnlyRefusal("APPLICATION_LINE_DOCS_ONLY") === null, "印の無い名は断らない");
const hold = stageUpHold([{ switch_name: "TURN_READ", stage: "pct:10" }, { switch_name: "LATENT_FIVE", stage: "yuma" }], join(ROOT, "__no_such_dir__"));
ok(!!hold.get("TURN_READ")?.includes("読み込み時の定数") && !!hold.get("LATENT_FIVE")?.includes("読み込み時の定数"), "段上げの候補・試験からの自動 on（stageUpHold）は止める");
const rw = read("app/api/cron/rollout-watch/route.ts");
const refAt = rw.indexOf("const ltRefuse = loadTimeOnlyRefusal(d.name);");
const upAt = rw.indexOf('else await db.from("rollout_overrides").upsert(');
ok(refAt > 0 && upAt > refAt, "夜の見張りの戻しは断ってから書く（読み込み時の定数の名は表に書かない）");
const an = read("scripts/audit-night-results.ts");
ok(an.indexOf("stageUpHold([{ switch_name: d.switch, stage: first }])") > 0 && an.indexOf("stageUpHold([{ switch_name: d.switch, stage: first }])") < an.indexOf('set_by: "auto-stage-on"'), "試験からの自動 on は stageUpHold を通ってから書く");

// ④ SEARCH_MODE_BRAIN の既定 all
ok(STAGED_SWITCHES.find((s) => s.name === "SEARCH_MODE_BRAIN")?.defaultStage.kind === "all", "名簿の既定 all");
ok(searchModeBrainOn({}) === true, "env も表も無ければ on（コードの既定 all）");
ok(searchModeBrainOn({ SEARCH_MODE_BRAIN: "off" }) === false, "env=off で戻せる");
ok(runWithSwitchStage(ctx("c1", "SEARCH_MODE_BRAIN", "off"), () => searchModeBrainOn({})) === false, "表 off で戻せる（印の無い名は表が効く）");

// ⑤ 壊す: stagedOn の頭の守りを外す／印を外す → 点検が落ちる
{
  const fnAt = srcSS.indexOf("export function stagedOn(");
  const body = srcSS.slice(fnAt, srcSS.indexOf("\n}\n", fnAt));
  const guardOk = (b: string) => { const g = b.indexOf("if (LOAD_TIME_ONLY.has(name)) return stageOn(name, null, env, [], defaultStage);"); const c = b.indexOf("const ctx = als.getStore();"); return g > 0 && c > g; };
  ok(guardOk(body), "stagedOn の頭で読み込み時の定数を表から外す（入れ物の読みより前）");
  ok(!guardOk(body.replace("if (LOAD_TIME_ONLY.has(name)) return stageOn(name, null, env, [], defaultStage);", "")), "壊す①（守りを外す）で落ちる");
  const noMark = srcSS.replace('{ name: "TURN_READ", defaultStage: { kind: "off" }, loadTimeOnly: true }', '{ name: "TURN_READ", defaultStage: { kind: "off" } }');
  ok(noMark !== srcSS && !loadTimeOnlyNames(noMark).has("TURN_READ"), "壊す②（TURN_READ の印を外す）で落ちる");
}

console.log(`load-time-only-table: ${n} OK`);
