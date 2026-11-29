// 台帳 #870: 試験の候補のスイッチを段階で読む形（stagedOn）に移しても、今の読み（env の文字）と答えが1字も変わらないこと
// 実行: npx tsx app/lib/__tests__/staged-move-870.test.ts
import assert from "node:assert/strict";
import { applyRouteNextByTurnOn } from "../apply-route-next";
import { checkOrderGuideOn } from "../check-order-guide";
import { STAGED_SWITCHES } from "../switch-stage";

/** 移す前の読み（そのまま写した） */
const OLD: Record<string, (env: Record<string, string | undefined>) => boolean> = {
  APPLY_ROUTE_NEXT_BY_TURN: (env) => (env.APPLY_ROUTE_NEXT_BY_TURN ?? "").trim().toLowerCase() === "on",
  CHECK_ORDER_GUIDE: (env) => String(env.CHECK_ORDER_GUIDE ?? "").trim().toLowerCase() === "on",
};
const NEW: Record<string, (env: Record<string, string | undefined>) => boolean> = {
  APPLY_ROUTE_NEXT_BY_TURN: applyRouteNextByTurnOn,
  CHECK_ORDER_GUIDE: checkOrderGuideOn,
};
const VALUES = [undefined, "", "on", "ON", " on ", "off", "OFF", "shadow", "log", "true", "1", "yes"];
let n = 0;
for (const name of Object.keys(OLD)) {
  assert.ok(STAGED_SWITCHES.some((s) => s.name === name && s.defaultStage.kind === "off"), `${name} は名簿に既定 off で入っている`);
  for (const v of VALUES) {
    const env = v === undefined ? {} : { [name]: v };
    assert.equal(NEW[name](env), OLD[name](env), `${name}=${JSON.stringify(v)} の答えが同じ`);
    n++;
  }
}
console.log(`staged-move-870: PASS（${n} 通り）`);
