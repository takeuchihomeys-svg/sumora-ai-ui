// 2026-12-09 作業員C（統括役の頼み）: --switch の名が --env に無い依頼を止める（off 同士の比べを防ぐ・わざと off は --env-off-ok）
// 実行: npx tsx scripts/lib/__tests__/exam-switch-env.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { switchEnvMissing, switchEnvMissingLine } from "../exam-conductor-core";

let n = 0; const t = (name: string, ok: boolean) => { assert.ok(ok, name); n++; };
// 12/09 の実物: --switch=PREF_MAP_BRAIN だけで --env が無かった
t("--env が無い → 名を返す", JSON.stringify(switchEnvMissing("PREF_MAP_BRAIN", {})) === '["PREF_MAP_BRAIN"]');
t("--env にある → 止めない", switchEnvMissing("PREF_MAP_BRAIN", { PREF_MAP_BRAIN: "on" }).length === 0);
t("値が on 以外（段の all 等）でも名があれば止めない", switchEnvMissing("DESIRED_AREA_STATIONS_STORE", { DESIRED_AREA_STATIONS_STORE: "all" }).length === 0);
t("コンマ区切りは足りない名だけ", JSON.stringify(switchEnvMissing("A_ON,B_ON", { A_ON: "on" })) === '["B_ON"]');
t("別の名だけ env にある → 止める", JSON.stringify(switchEnvMissing("LEDGER_APPLY_FORM_LABEL", { EXAM_STOP_EARLY: "off" })) === '["LEDGER_APPLY_FORM_LABEL"]');
t("--switch なし → 見ない", switchEnvMissing("", {}).length === 0 && switchEnvMissing(undefined, undefined).length === 0);
t("環境変数の形でない --switch（説明の字）は見ない", switchEnvMissing("main の確かめ直し", {}).length === 0);
t("tsc・tsc-remote は見ない", switchEnvMissing("PREF_MAP_BRAIN", {}, "tsc-remote").length === 0 && switchEnvMissing("PREF_MAP_BRAIN", {}, "tsc").length === 0);
t("brain-exam・cmd は見る", switchEnvMissing("X_Y", {}, "cmd").length === 1 && switchEnvMissing("X_Y", {}, null).length === 1);
const line = switchEnvMissingLine(["PREF_MAP_BRAIN"]);
t("文: --env=<名>=on が無い（off 同士の比べになる）・--env-off-ok", line.includes("--env=PREF_MAP_BRAIN=on が無い（off 同士の比べになる）") && line.includes("--env-off-ok"));
const src = readFileSync(join(__dirname, "..", "..", "exam-conductor.ts"), "utf8");
t("conductor の --add が呼ぶ（cmd の --switch=NAME=値 も数える）", /switchEnvMissing\(arg\("switch", ""\), \{ \.\.\.env, \.\.\.cmdSwitches \}/.test(src) && /flag\("env-off-ok"\)/.test(src));
console.log(`exam-switch-env: ${n} OK`);
