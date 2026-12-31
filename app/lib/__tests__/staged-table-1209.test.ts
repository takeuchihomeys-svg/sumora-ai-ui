// npx tsx app/lib/__tests__/staged-table-1209.test.ts
// 2026-12-09 作業員F（統括役の頼み）: env だけで読んでいた12件を段の表に移した。表が空の時は今の答えと1字も同じか（env の組すべて）・表の all／pct が効くか
import assert from "node:assert/strict";
import { STAGED_SWITCHES, runWithSwitchStage } from "../switch-stage"; // 読み込むと globalThis.__switchStagedOn が置かれる
import { conductorDealFlowLineOn } from "../deal-flow-line";
import { routeMindsetLineOn } from "../mindset-station-move";
import { briefFillFromTypeOn, briefReadExtraOn } from "../conductor-brief";
import { aixCatalogMapEnabled } from "../aix-catalog-map";
import { unansweredLineOn } from "../unanswered-asks";
import { brainScreenshotSpeakerOn } from "../chat-screenshot-speaker";
import { checkResultStateOn } from "../check-result-state";
import { ackFormCountWithAixOn } from "../repeat-brain-align";
import { imageReadRoomsOn } from "../property-image-read";
import { materialPriorityMode } from "../material-priority";
import { turnReadMode } from "../turn-read";

let n = 0;
const t = (name: string, f: () => void) => { f(); n++; console.log("ok", name); };
type Env = Record<string, string | undefined>;
const SIMPLE: Array<[string, (e: Env) => boolean]> = [
  ["CONDUCTOR_DEAL_FLOW_LINE", conductorDealFlowLineOn], ["ROUTE_MINDSET_LINE", routeMindsetLineOn], ["BRIEF_FILL_FROM_TYPE", briefFillFromTypeOn],
  ["BRIEF_READ_EXTRA", briefReadExtraOn], ["BRAIN_AIX_CATALOG_MAP", aixCatalogMapEnabled], ["UNANSWERED_ASKS_LINE", unansweredLineOn],
  ["BRAIN_SCREENSHOT_SPEAKER", brainScreenshotSpeakerOn], ["CHECK_RESULT_STATE", checkResultStateOn], ["ACK_FORM_COUNT_WITH_AIX", ackFormCountWithAixOn],
  ["IMAGE_READ_ROOMS", imageReadRoomsOn],
];
const ctx = (stage: string | null, conversationId = "11111111-2222-3333-4444-555555555555") =>
  ({ conversationId, overrides: stage ? [{ switch_name: "", stage } as never] : [], loadedAt: Date.now(), fellBack: false });
const withRow = (name: string, stage: string) => ({ conversationId: "11111111-2222-3333-4444-555555555555", overrides: [{ switch_name: name, stage }] as never, loadedAt: Date.now(), fellBack: false });

const ALL12 = ["CONDUCTOR_DEAL_FLOW_LINE", "MATERIAL_PRIORITY", "ROUTE_MINDSET_LINE", "BRIEF_FILL_FROM_TYPE", "BRAIN_AIX_CATALOG_MAP", "UNANSWERED_ASKS_LINE",
  "BRAIN_SCREENSHOT_SPEAKER", "CHECK_RESULT_STATE", "ACK_FORM_COUNT_WITH_AIX", "BRIEF_READ_EXTRA", "TURN_READ", "IMAGE_READ_ROOMS"];
t("12件が名簿にあり既定は off・重なりなし", () => {
  for (const s of ALL12) { const rows = STAGED_SWITCHES.filter((x) => x.name === s); assert.equal(rows.length, 1, s); assert.equal(rows[0].defaultStage.kind, "off", s); }
});

for (const [name, fn] of SIMPLE) {
  t(`${name}: 表が空なら今の答え（env の =on だけ）`, () => {
    for (const v of [undefined, "on", "ON", " on ", "off", "1", "true", "shadow"]) {
      const env: Env = { [name]: v };
      const old = (v ?? "").trim().toLowerCase() === "on";
      assert.equal(fn(env), old, `${name}=${v} 入れ物の外`);
      assert.equal(runWithSwitchStage(ctx(null), () => fn(env)), old, `${name}=${v} 入れ物の中・表は空`);
    }
  });
  t(`${name}: 表の all で on・off で off（env より表が先＝他の名簿の名前と同じ）`, () => {
    assert.equal(runWithSwitchStage(withRow(name, "all"), () => fn({})), true);
    assert.equal(runWithSwitchStage(withRow(name, "off"), () => fn({ [name]: "on" })), false);
  });
}

t("MATERIAL_PRIORITY: 表が空なら今の3段の答え", () => {
  const old = (v: string | undefined) => { const x = (v ?? "").trim().toLowerCase(); return x === "on" ? "on" : x === "off" ? "off" : "shadow"; };
  for (const v of [undefined, "on", "off", "shadow", "x"]) {
    assert.equal(materialPriorityMode({ MATERIAL_PRIORITY: v }), old(v), String(v));
    assert.equal(runWithSwitchStage(ctx(null), () => materialPriorityMode({ MATERIAL_PRIORITY: v })), old(v), String(v));
  }
});
t("MATERIAL_PRIORITY: 表の all で on・入らない番は shadow のまま", () => {
  assert.equal(runWithSwitchStage(withRow("MATERIAL_PRIORITY", "all"), () => materialPriorityMode({})), "on");
  assert.equal(runWithSwitchStage(withRow("MATERIAL_PRIORITY", "off"), () => materialPriorityMode({})), "shadow");
  assert.equal(runWithSwitchStage(withRow("MATERIAL_PRIORITY", "pct:0"), () => materialPriorityMode({})), "shadow");
});
t("TURN_READ: 表が空なら今の3段の答え（既定 log）", () => {
  const old = (v: string | undefined) => { const x = (v ?? "").trim().toLowerCase(); return x === "on" ? "on" : x === "off" ? "off" : "log"; };
  for (const v of [undefined, "on", "off", "log", "x"]) {
    assert.equal(turnReadMode({ TURN_READ: v }), old(v), String(v));
    assert.equal(runWithSwitchStage(ctx(null), () => turnReadMode({ TURN_READ: v })), old(v), String(v));
  }
});
// 2026-12-23 作業員W1（統括役の決め C）: TURN_READ は読み込み時の定数（プロンプトの固定部の出力の欄）＝表を見ない。上げる時は env
t("TURN_READ: 表の all でも env 無しは log のまま（読み込み時の定数・env で上げる）", () => {
  assert.equal(runWithSwitchStage(withRow("TURN_READ", "all"), () => turnReadMode({})), "log");
  assert.equal(runWithSwitchStage(withRow("TURN_READ", "all"), () => turnReadMode({ TURN_READ: "on" })), "on");
  assert.equal(runWithSwitchStage(withRow("TURN_READ", "off"), () => turnReadMode({})), "log");
});
console.log(`${n} ok`);
