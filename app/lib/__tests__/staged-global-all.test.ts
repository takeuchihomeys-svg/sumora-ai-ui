// 実行: npx tsx app/lib/__tests__/staged-global-all.test.ts
// 2026-12-16 作業員W1（統括役の頼み・stage-coverage の落ち）: env だけで読んでいた既定 on の8本を段で読む形（stagedOnGlobal(…, { kind: "all" })）へ。
//   動きを変えない＝口（__switchStagedOn）が無い所も有る所も、今までの読み手（!== "off"）と env の値すべてで同じ答え・表の off で止まる
import assert from "node:assert/strict";
import { stagedOnGlobal } from "../staged-global";
import { companyFactAreaAllPrefsOn } from "../company-facts";
import { fcRuleCiteRecordOn } from "../fc-rule-cite";
import * as ss from "../switch-stage";

const EIGHT = ["COMPANY_FACT_AREA_ALL_PREFS", "DESK_CARD_SCREENING_MORNING", "FC_RULE_CITE_RECORD", "LEDGER_LAG_WATCH", "LINE_WATCH_EVAL_V2", "OVERRIDE_WATCH_MORNING", "STAGE_UP_CANDIDATES_WATCH", "WRITER_PART_MARKS"];
const VALUES = [undefined, "", "on", "ON", "off", "OFF", " off ", "1", "true", "all", "yes", "0"];
const oldOn = (v: string | undefined) => (v ?? "").trim().toLowerCase() !== "off";
let pass = 0, fail = 0;
function t(name: string, fn: () => void) { try { fn(); pass++; console.log(`  ok  ${name}`); } catch (e) { fail++; console.log(`  NG  ${name}\n      ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`); } }

t("口が無い所（画面・台本）: 今までの !== off と12通り同じ", () => {
  const g = globalThis as { __switchStagedOn?: unknown }; const keep = g.__switchStagedOn; delete g.__switchStagedOn;
  try { for (const n of EIGHT) for (const v of VALUES) assert.equal(stagedOnGlobal(n, { [n]: v }, { kind: "all" }), oldOn(v), `${n}=${v}`); }
  finally { if (keep) g.__switchStagedOn = keep; }
});
t("既定 off の読み（第3引数なし）は今まで通り =on だけ", () => {
  const g = globalThis as { __switchStagedOn?: unknown }; const keep = g.__switchStagedOn; delete g.__switchStagedOn;
  try { for (const v of VALUES) assert.equal(stagedOnGlobal("X_ANY_SWITCH", { X_ANY_SWITCH: v }), (v ?? "").trim().toLowerCase() === "on"); }
  finally { if (keep) g.__switchStagedOn = keep; }
});
t("口が有る所（サーバー）: 入れ物の外で今までと同じ（yuma・pct の値は除く）・表の off で止まる", () => {
  for (const n of EIGHT) {
    assert.ok(ss.STAGED_SWITCHES.some((r) => r.name === n && r.defaultStage.kind === "all"), `名簿に既定 all: ${n}`);
    for (const v of VALUES) assert.equal(stagedOnGlobal(n, { [n]: v }, { kind: "all" }), oldOn(v), `${n}=${v}`);
    assert.equal(ss.runWithSwitchStage({ conversationId: "c1", overrides: [{ switch_name: n, stage: "off" }], loadedAt: 0, fellBack: false }, () => stagedOnGlobal(n, {}, { kind: "all" })), false, `表の off: ${n}`);
  }
});
t("読み手の関数（例2つ）も同じ答え", () => {
  for (const v of VALUES) { assert.equal(companyFactAreaAllPrefsOn({ COMPANY_FACT_AREA_ALL_PREFS: v }), oldOn(v)); assert.equal(fcRuleCiteRecordOn({ FC_RULE_CITE_RECORD: v }), oldOn(v)); }
});
console.log(`\nstaged-global-all: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
