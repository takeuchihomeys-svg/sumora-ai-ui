// npx tsx app/lib/__tests__/client-stages.test.ts
// 2026-12-10 作業員L2: 画面で読む段のスイッチをサーバーの段に揃える口（CLIENT_STAGE_MIRROR）。初期費用ゼロの札が画面だけ出ていなかった
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { installClientStages, CLIENT_STAGE_SWITCHES } from "../client-stages";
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

console.log(`client-stages: ${n} OK`);
