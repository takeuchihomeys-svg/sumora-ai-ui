// app/lib/__tests__/action-item-same-turn-keep.test.ts — 2026-12-17 作業員W1 AIX_ITEM_KEEP_SAME_TURN
//   実行: npx tsx app/lib/__tests__/action-item-same-turn-keep.test.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { keepSameTurnItem, aixItemKeepSameTurnOn } from "../action-item-same-turn-keep";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`); } };

const T0 = "2026-12-10T03:00:00.000Z"; // お客様の発言（要対応を作った番）
const CREATED = "2026-12-10T03:01:00.000Z";
const NOW = Date.parse("2026-12-10T05:00:00.000Z");
const base = { openAction: "property_check_result", openAnalyzedTs: T0, openCreatedAt: CREATED, analyzedMsgTs: T0, paused: false, nowMs: NOW };

t("既定 off", aixItemKeepSameTurnOn({}) === false);
t("env on で on", aixItemKeepSameTurnOn({ AIX_ITEM_KEEP_SAME_TURN: "on" }) === true);
const stageSrc = readFileSync(join(__dirname, "..", "switch-stage.ts"), "utf8");
t("名簿にある（既定 off）", /name: "AIX_ITEM_KEEP_SAME_TURN", defaultStage: \{ kind: "off" \}/.test(stageSrc));

t("同じ番の読み直しの物件確認は残す", keepSameTurnItem(base).keep === true && keepSameTurnItem(base).why === "same_turn_reread");
t("物件を送るも残す", keepSameTurnItem({ ...base, openAction: "property_send" }).keep === true);
t("番の無い古い行は作った時刻で見る", keepSameTurnItem({ ...base, openAnalyzedTs: null }).keep === true);
t("新しい発言があれば守らない", keepSameTurnItem({ ...base, analyzedMsgTs: "2026-12-10T04:00:00.000Z" }).why === "new_customer_turn");
t("番の無い行で作った後の発言は新しい番", keepSameTurnItem({ ...base, openAnalyzedTs: null, analyzedMsgTs: "2026-12-10T03:30:00.000Z" }).why === "new_customer_turn");
t("止まった・断ったは取り下げ", keepSameTurnItem({ ...base, paused: true }).why === "paused");
for (const a of ["estimate_sheet", "viewing_invite", "condition_hearing"]) t(`対象外 ${a}`, keepSameTurnItem({ ...base, openAction: a }).why === "action_out_of_scope");
t("判断の番が無い", keepSameTurnItem({ ...base, analyzedMsgTs: null }).why === "no_turn_ts");
t("72時間を過ぎたら守らない", keepSameTurnItem({ ...base, nowMs: Date.parse(CREATED) + 73 * 3600 * 1000 }).why === "over_72h");

// 呼び出し: W4 の初回の守り・ピックアップ宣言の守りの後、最後の取り下げの直前にあること
const src = readFileSync(join(__dirname, "..", "aix-action-items.ts"), "utf8");
const iKeep = src.indexOf("aixItemKeepSameTurnOn()");
const iPickup = src.indexOf("keep pending (未履行のピックアップ宣言あり)");
const iDismiss = src.indexOf('dismissed_reason: "brain_no_aix"');
t("呼び出しはピックアップの守りの後・取り下げの前", iKeep > iPickup && iKeep < iDismiss && iPickup > 0);
t("要対応の番を読む", src.includes("resolution_note, brain_analyzed_msg_ts"));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
