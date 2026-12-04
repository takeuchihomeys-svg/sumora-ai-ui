// 2026-12-05 作業員L 2代目（返信の下書きの材料に条件の段・REPLY_CONDITION_TIERS 既定 off）
// 実行: npx tsx app/lib/__tests__/reply-condition-tiers.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildConditionTiers } from "../condition-tiers";
import { replyTiersNoteOf, replyConditionTiersOn, replyConditionTiersNote, REPLY_TIERS_HEAD } from "../reply-condition-tiers";
import { STAGED_SWITCHES } from "../switch-stage";

let n = 0; const t = (name: string, ok: boolean) => { assert.ok(ok, name); n++; };
const ON = { PROPERTY_CONDITION_TIERS: "on" };
t("既定 off・名簿に off", !replyConditionTiersOn({}) && STAGED_SWITCHES.some((s) => s.name === "REPLY_CONDITION_TIERS" && s.defaultStage.kind === "off"));
t("段が無い・null は空", replyTiersNoteOf(null) === "" && replyTiersNoteOf(undefined) === "");
const ct = buildConditionTiers({ form: { floor_plan: "1dkあれば嬉しいが1k5など、8畳あれば助かる", rent: "60000円台前半", area: "京橋行きやすいエリア、東淀川なども" }, env: ON })!;
const note = replyTiersNoteOf(ct);
t("見出しと第一希望・第二希望", note.startsWith(`\n${REPLY_TIERS_HEAD}\n`) && note.includes("第一希望:") && note.includes("第二希望:"));
t("帖数は文に書かない（洋室の広さの条件ありに替える）", !/\d+帖/.test(note) && note.includes("洋室の広さの条件あり"));
t("㎡も数字で渡さない", !/\d+\s*(?:㎡|平米)/.test(replyTiersNoteOf(buildConditionTiers({ form: { floor_plan: "1LDK", area: "梅田" }, env: { ...ON, CONDITION_TIERS_SIZE_PLAN: "on" } }))));
(async () => {
  t("off は DB を読まずに空", (await replyConditionTiersNote({} as never, "c", {})) === "");
  const route = readFileSync(join(__dirname, "..", "..", "api", "generate-reply", "route.ts"), "utf8");
  t("返信の下書きのお客様の概要の後ろに足す（テンプレの最適化は除く）", route.includes("const resolvedSummary = (customerSummary || autoSummary) + checkpointNote + replyTiersNote;") && /isTemplateOptimize \? "" : await .*replyConditionTiersNote/.test(route));
  console.log(`reply-condition-tiers ok ${n}`);
})();
