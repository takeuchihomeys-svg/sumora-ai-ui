// npx tsx app/lib/__tests__/client-stages.test.ts
// 2026-12-10 作業員L2: 画面で読む段のスイッチをサーバーの段に揃える口（CLIENT_STAGE_MIRROR）。初期費用ゼロの札が画面だけ出ていなかった
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { installClientStages, CLIENT_STAGE_SWITCHES, installClientStageLevels, clientStagedOnFor, clientStageLevels } from "../client-stages";
import { YUMA_CONVERSATION_ID } from "../test-conversations";
import { itemizeWants } from "../customer-wants";

let n = 0; const ok = (c: unknown, m: string) => { assert.ok(c, m); n++; };
type G = { __switchStagedOn?: (name: string, env: Record<string, string | undefined>, d: { kind: "off" }) => boolean; __clientStages?: Record<string, boolean> };

// 1. 画面（口が無い）: 名簿の名前だけ置く・名簿の外は env の =on のまま
const g: G = {};
ok(installClientStages({ ZERO_INITIAL_COST_COND: true, OTHER_SWITCH: true }, g as never), "置いた");
ok(g.__switchStagedOn!("ZERO_INITIAL_COST_COND", {}, { kind: "off" }) === true, "名簿の名前は段どおり");
ok(g.__switchStagedOn!("OTHER_SWITCH", {}, { kind: "off" }) === false, "名簿の外は env だけ（受け取っても使わない）");
ok(g.__switchStagedOn!("OTHER_SWITCH", { OTHER_SWITCH: "on" }, { kind: "off" }) === true, "名簿の外の env =on は今まで通り");

// 2. サーバー（本物の口がある）: 触らない
const real = () => true;
const gs: G = { __switchStagedOn: real };
ok(!installClientStages({ ZERO_INITIAL_COST_COND: false }, gs as never), "サーバーでは置かない");
ok(gs.__switchStagedOn === real, "本物の口のまま");

// 3. 空（CLIENT_STAGE_MIRROR off の答え）: 置かない＝今まで通り
const ge: G = {};
ok(!installClientStages({}, ge as never) && !ge.__switchStagedOn, "空なら置かない");

// 4. 札: 口を置く前は古い札・置いた後は初期費用ゼロの札（globalThis で）
const cust = { preferences: "", other_requests: "初期費用0円の物件がいいです", ng_points: "" };
const before = itemizeWants(cust as never).map((w) => w.key);
ok(!before.includes("other:zero_initial_cost"), `置く前（画面の今）: ${before.join(",")}`);
installClientStages({ ZERO_INITIAL_COST_COND: true });
const after = itemizeWants(cust as never).map((w) => w.key);
ok(after.includes("other:zero_initial_cost"), `置いた後: ${after.join(",")}`);
delete (globalThis as G).__switchStagedOn; delete (globalThis as G).__clientStages;

// 5. つなぎの見張り
const root = join(__dirname, "..", "..", "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");
ok(CLIENT_STAGE_SWITCHES.includes("ZERO_INITIAL_COST_COND"), "名簿");
ok(read("app/lib/switch-stage.ts").includes('{ name: "CLIENT_STAGE_MIRROR", defaultStage: { kind: "off" } }'), "段の表（既定 off）");
ok(read("app/api/client-stages/route.ts").includes('stagedOn("CLIENT_STAGE_MIRROR")'), "route は CLIENT_STAGE_MIRROR を見る");
ok(read("app/components/WantChips.tsx").includes("useClientStagesVersion();"), "WantChips");
ok(read("app/components/PickupConditionsBar.tsx").includes("[conditions, stagesV]"), "売上サポの条件の札");

// 6. 2026-12-11 作業員D: 段の文字（levels）で会話つきに読む（yuma＝YUMA の会話だけ on）
{
  const YUMA = YUMA_CONVERSATION_ID;
  const OTHER = "00000000-0000-4000-8000-000000000001";
  // サーバーの段の文字: 表 → _STAGE → env → 既定
  const lv = clientStageLevels(["CHECK_RESULT_AIX_OFFER", "STAFF_RESULT_TYPED_NUDGE", "ZERO_INITIAL_COST_COND"], { ZERO_INITIAL_COST_COND: "on" },
    [{ switch_name: "CHECK_RESULT_AIX_OFFER", stage: "yuma" }, { switch_name: "STAFF_RESULT_TYPED_NUDGE", stage: "pct:10" }]);
  ok(lv.CHECK_RESULT_AIX_OFFER === "yuma" && lv.STAFF_RESULT_TYPED_NUDGE === "pct:10" && lv.ZERO_INITIAL_COST_COND === "all", `段の文字 ${JSON.stringify(lv)}`);
  ok(clientStageLevels(["X_NONE"], {}, [], () => ({ kind: "all" })).X_NONE === "all", "表も env も無ければコードの既定");

  const gl: Record<string, unknown> = {};
  ok(installClientStageLevels({ CHECK_RESULT_AIX_OFFER: "yuma", STAFF_RESULT_TYPED_NUDGE: "off", OTHER_SWITCH: "all", ZERO_INITIAL_COST_COND: "bogus" }, gl as never), "置いた");
  const store = gl.__clientStageLevels as Record<string, string>;
  ok(!("OTHER_SWITCH" in store) && !("ZERO_INITIAL_COST_COND" in store), "名簿の外・読めない文字は控えない");
  ok(clientStagedOnFor("CHECK_RESULT_AIX_OFFER", YUMA, {}, gl as never) === true, "yuma: YUMA の会話は on");
  ok(clientStagedOnFor("CHECK_RESULT_AIX_OFFER", OTHER, {}, gl as never) === false, "yuma: 他の会話は off");
  ok(clientStagedOnFor("CHECK_RESULT_AIX_OFFER", null, {}, gl as never) === false, "yuma: 会話なしは off");
  ok(clientStagedOnFor("STAFF_RESULT_TYPED_NUDGE", YUMA, { STAFF_RESULT_TYPED_NUDGE: "on" }, gl as never) === false, "表の off は env の =on より強い（サーバーと同じ）");
  const gAll: Record<string, unknown> = {};
  installClientStageLevels({ CHECK_RESULT_AIX_OFFER: "all" }, gAll as never);
  ok(clientStagedOnFor("CHECK_RESULT_AIX_OFFER", OTHER, {}, gAll as never) === true, "all: どの会話も on");
  // 控えが無い（CLIENT_STAGE_MIRROR off・levels={}）: 今まで通り env の =on だけ
  ok(!installClientStageLevels({}, {} as never), "空なら置かない");
  ok(clientStagedOnFor("CHECK_RESULT_AIX_OFFER", YUMA, {}, {} as never) === false && clientStagedOnFor("CHECK_RESULT_AIX_OFFER", YUMA, { CHECK_RESULT_AIX_OFFER: "on" }, {} as never) === true, "控え無し＝env だけ（今まで通り）");
  // サーバー（本物の口がある）では控えない
  ok(!installClientStageLevels({ CHECK_RESULT_AIX_OFFER: "all" }, { __switchStagedOn: () => true } as never), "サーバーでは置かない");
  // つなぎ: 画面の部品が今の会話 id を渡す・route が levels を返す
  ok(read("app/components/CheckResultAixOffer.tsx").includes("checkResultAixOfferOn(undefined, conversationId)") && read("app/components/CheckResultAixOffer.tsx").includes("staffResultTypedNudgeOn(undefined, conversationId)"), "画面の部品が会話 id を渡す");
  ok(read("app/api/client-stages/route.ts").includes("levels: clientStageLevels("), "route が levels を返す");
}

console.log(`client-stages: ${n} OK`);
