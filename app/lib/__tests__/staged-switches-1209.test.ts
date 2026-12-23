// app/lib/__tests__/staged-switches-1209.test.ts
// 2026-12-09 作業員D（統括役の決め 12/09・built_off ①の6本）: env だけで読んでいた6本を段階で読む形に。
//   env の =on／未設定の答えは今と同じ・会話の入れ物の中では表の段が効く。
//   BRAIN_READ_CANDIDATES・LATENT_FIVE は brain-core が読み込み時の定数で読む＝loadTimeOnly の印（上げる時は all か env）。
import { brainDepthV2On } from "../brain-depth";
import { readCandidatesOn, readCandidatesMode } from "../brain-read-candidates";
import { latentFiveOn } from "../latent-five";
import { composePhraseCatalogOn } from "../compose-phrase-catalog";
import { composePlanRowsV2On } from "../compose-plan-rows-v2";
import { stagedOnGlobal } from "../staged-global";
import { STAGED_SWITCHES, runWithSwitchStage } from "../switch-stage";
import { YUMA_CONVERSATION_ID } from "../test-conversations";
import { readFileSync } from "fs";
import { join } from "path";

let passed = 0, failed = 0;
function t(name: string, ok: boolean) { if (ok) { passed++; console.log("  ✓ " + name); } else { failed++; console.log("  ✗ " + name); } }

type Env = Record<string, string | undefined>;
const READERS: Array<[string, (env: Env) => boolean]> = [
  ["BRAIN_DEPTH_V2", (e) => brainDepthV2On(e)],
  ["BRAIN_READ_CANDIDATES", (e) => readCandidatesOn(e)],
  ["LATENT_FIVE", (e) => latentFiveOn(e)],
  ["CONDITION_SHAPE_KEEP_FIRST_ONLY", (e) => stagedOnGlobal("CONDITION_SHAPE_KEEP_FIRST_ONLY", e)], // generate-reply の読み（関数に出していない・同じ口）
  ["COMPOSE_PHRASE_CATALOG", (e) => composePhraseCatalogOn(e)],
  ["COMPOSE_PLAN_ROWS_V2", (e) => composePlanRowsV2On(e)],
];
const LOAD_TIME = new Set(["BRAIN_READ_CANDIDATES", "LATENT_FIVE"]);
const ctx = (conversationId: string, name: string, stage: string | null) => ({ conversationId, overrides: stage ? [{ switch_name: name, stage }] : [], loadedAt: 0, fellBack: false });
const other = "00000000-0000-0000-0000-000000000001";

for (const [name, read] of READERS) {
  console.log("■ " + name);
  const row = STAGED_SWITCHES.find((s) => s.name === name);
  t("名簿に既定 off で入る", !!row && row.defaultStage.kind === "off");
  t(LOAD_TIME.has(name) ? "loadTimeOnly の印がある" : "loadTimeOnly の印は無い", LOAD_TIME.has(name) ? row?.loadTimeOnly === true : row?.loadTimeOnly === undefined);
  t("入れ物の外: env 無しは off・=on は on・=off は off（今と同じ）", !read({}) && read({ [name]: "on" }) && !read({ [name]: "off" }));
  if (LOAD_TIME.has(name)) {
    // 2026-12-23 作業員W1（統括役の決め C）: 読み込み時の定数（loadTimeOnly）は表を見ず env／コードの既定だけ（プロンプトの固定部と番ごとの読みを揃える）。上げる・戻すは env
    t("読み込み時の定数: 表の yuma・all は効かない（env で上げる）", !runWithSwitchStage(ctx(YUMA_CONVERSATION_ID, name, "yuma"), () => read({})) && !runWithSwitchStage(ctx(other, name, "all"), () => read({})));
    t("読み込み時の定数: 表の off も効かない（env の =on のまま・戻すのも env）", runWithSwitchStage(ctx(other, name, "off"), () => read({ [name]: "on" })));
  } else {
    t("表の yuma: YUMA の会話だけ on", runWithSwitchStage(ctx(YUMA_CONVERSATION_ID, name, "yuma"), () => read({})) && !runWithSwitchStage(ctx(other, name, "yuma"), () => read({})));
    t("表の all: どの会話でも on・表の off は env の =on より先", runWithSwitchStage(ctx(other, name, "all"), () => read({})) && !runWithSwitchStage(ctx(other, name, "off"), () => read({ [name]: "on" })));
  }
  t("表に行が無い: 既定 off（env の =on は効く）", !runWithSwitchStage(ctx(other, name, null), () => read({})) && runWithSwitchStage(ctx(other, name, null), () => read({ [name]: "on" })));
}

console.log("■ BRAIN_READ_CANDIDATES の3段（off／shadow／on）は今と同じ");
t("env 無しは off", readCandidatesMode({}) === "off");
t("env =shadow は shadow", readCandidatesMode({ BRAIN_READ_CANDIDATES: "shadow" }) === "shadow");
t("env =on は on", readCandidatesMode({ BRAIN_READ_CANDIDATES: "on" }) === "on");
// 2026-12-23 作業員W1（統括役の決め C）: 読み込み時の定数＝表の all は効かない（env 無しは off のまま）
t("表の all は効かない（env 無しは off）・env の =shadow は shadow のまま", runWithSwitchStage(ctx(other, "BRAIN_READ_CANDIDATES", "all"), () => readCandidatesMode({})) === "off" && runWithSwitchStage(ctx(other, "BRAIN_READ_CANDIDATES", "all"), () => readCandidatesMode({ BRAIN_READ_CANDIDATES: "shadow" })) === "shadow");

console.log("■ generate-reply の CONDITION_SHAPE_KEEP_FIRST_ONLY は同じ口で読む");
const route = readFileSync(join(__dirname, "..", "..", "api", "generate-reply", "route.ts"), "utf8");
t("env を直に読んでいない", !/process\.env\.CONDITION_SHAPE_KEEP_FIRST_ONLY/.test(route) && /stagedOnGlobal\("CONDITION_SHAPE_KEEP_FIRST_ONLY", process\.env\)/.test(route));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
