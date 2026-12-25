// app/lib/__tests__/brain-shadow-mask-keep-dates.test.ts — 影の比べの出口の伏せで、名前のある番も日付の日を残す（SHADOW_MASK_KEEP_DATES 既定 off・2026-12-24 作業員W1）
//   見つけ（12/24 W1・SHADOW_MASK_APPLY_DOCS の試験の途中）: shadowDsMaskBody の名前の伏せ（maskPIIForAlt→maskPII）が日付の日を月に丸めていた（「12月14日」→「12月中」）。
//   名前の無い番は system も messages も日付を残す（brain-shadow-pii の注「日付は残す＝内覧・入居の日が比べに要る」）＝名前の有無で影の材料が割れていた。
//   on: 名前のある番も日付を残す。名前・電話・メール・申込の値の伏せと網は変えない。off は今まで通り1字も変えない
//   値はどれも作り物。実行: npx tsx app/lib/__tests__/brain-shadow-mask-keep-dates.test.ts
import assert from "node:assert/strict";
import { shadowDsMaskBody, shadowDsBodyText, shadowMaskKeepDatesOn, SHADOW_MASK_KEEP_DATES } from "../brain-shadow-pii";
import { maskPIIForAlt, buildAltNameMask } from "../pii-mask";
import { STAGED_SWITCHES, runWithSwitchStage, stagedOn, type SwitchStageCtx } from "../switch-stage";
import { piiValueSignal } from "../test-pii-guard";
import { altPiiSignal } from "../alt-pii-gate";

let pass = 0;
const t = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { pass++; console.log(`  OK  ${name}`); });
const body = (user: string, system: string) => ({ model: "claude-sonnet-5-5", max_tokens: 2000, system: [{ type: "text", text: system }], messages: [{ role: "user", content: [{ type: "text", text: user }] }] });

const NAME = "架空 太郎";
const SYSTEM = ["あなたは不動産仲介のブレインです。", "【内覧の予定】12月14日（日）15時・梅田駅の改札で待ち合わせ", "入居希望: 1月20日ごろ"].join("\n");
const USER = [
  "【会話】",
  "[顧客 12/10 14:05] 架空です。内覧は12月14日の15時でお願いします",
  "[スタッフ 12/10 14:10] 架空様、かしこまりました！！12月14日15時に梅田駅でお待ちしております",
  "[顧客 12/10 14:12] 入居は1月20日ごろ希望です。携帯は090-1111-2222です",
].join("\n");
const withEnv = <T>(v: string | undefined, fn: () => T): T => {
  const prev = process.env.SHADOW_MASK_KEEP_DATES;
  if (v === undefined) delete process.env.SHADOW_MASK_KEEP_DATES; else process.env.SHADOW_MASK_KEEP_DATES = v;
  try { return fn(); } finally { if (prev === undefined) delete process.env.SHADOW_MASK_KEEP_DATES; else process.env.SHADOW_MASK_KEEP_DATES = prev; }
};

(async () => {
  await t("off（既定・env 無し）: 名前のある番は今まで通り日付の日を月に丸める（1字も変えない）", () => {
    const off = withEnv(undefined, () => shadowDsMaskBody(body(USER, SYSTEM), [NAME]));
    const explicitOff = shadowDsMaskBody(body(USER, SYSTEM), [NAME], { keepDates: false });
    assert.equal(shadowDsBodyText(off.body), shadowDsBodyText(explicitOff.body));
    const txt = shadowDsBodyText(off.body);
    assert.ok(txt.includes("12月中") && !txt.includes("12月14日"), "off で丸めが変わった");
    assert.ok(!txt.includes("1月20日"), "off で入居の日が残った");
    // maskPIIForAlt の opts を渡さない呼び出しは今までと同じ
    const nm = buildAltNameMask([], [NAME]);
    assert.equal(maskPIIForAlt("架空様 12月14日", nm), maskPIIForAlt("架空様 12月14日", nm, undefined));
    assert.ok(maskPIIForAlt("架空様 12月14日", nm).includes("12月中"));
    assert.ok(maskPIIForAlt("架空様 12月14日", nm, { keepDates: true }).includes("12月14日"));
  });
  await t("on: 名前のある番も日付の日を残す（system と messages の両方）・名前と電話は伏せる・止めない", () => {
    const on = shadowDsMaskBody(body(USER, SYSTEM), [NAME], { keepDates: true });
    assert.equal(on.stop, null);
    const sys = typeof on.body.system === "string" ? on.body.system : on.body.system.map((b) => b.text).join("\n");
    const msg = shadowDsBodyText({ messages: on.body.messages });
    assert.ok(sys.includes("12月14日（日）15時") && sys.includes("1月20日"), "system の日付が残らない");
    assert.ok(msg.includes("内覧は12月14日の15時") && msg.includes("12月14日15時に梅田駅") && msg.includes("1月20日ごろ"), "messages の日付が残らない");
    const txt = shadowDsBodyText(on.body);
    for (const v of ["架空", "太郎", "090-1111-2222"]) assert.ok(!txt.includes(v), `伏せる値が残る: ${v}`);
    assert.equal(piiValueSignal(txt) ?? altPiiSignal(txt), null);
  });
  await t("on と off の違いは日付だけ（日付を丸めた形にそろえると同じ字）", () => {
    const on = shadowDsBodyText(shadowDsMaskBody(body(USER, SYSTEM), [NAME], { keepDates: true }).body);
    const off = shadowDsBodyText(shadowDsMaskBody(body(USER, SYSTEM), [NAME], { keepDates: false }).body);
    assert.notEqual(on, off);
    assert.equal(on.replace(/(\d{1,2})月\d{1,2}日/g, "$1月中"), off);
  });
  await t("名前の無い番は on でも off でも同じ（前から日付を残す）", () => {
    const u = "[顧客 12/10 14:05] 内覧は12月14日の15時でお願いします";
    const a = shadowDsMaskBody(body(u, SYSTEM), [], { keepDates: false }), b = shadowDsMaskBody(body(u, SYSTEM), [], { keepDates: true });
    assert.equal(shadowDsBodyText(a.body), shadowDsBodyText(b.body));
    assert.ok(shadowDsBodyText(a.body).includes("12月14日"));
  });
  await t("on: 年つきの生年月日は伏せるか止める（日付を残しても生年月日は渡さない）", () => {
    const u = `${USER}\n[顧客 12/10 14:20] 生年月日は1996年5月20日です`;
    const on = shadowDsMaskBody(body(u, SYSTEM), [NAME], { keepDates: true });
    assert.ok(on.stop !== null || !shadowDsBodyText(on.body).includes("1996年5月20日"), "生年月日がそのまま渡る");
  });
  await t("スイッチ: 既定 off・env=on で on・段の表の all で on（読み込み時の定数ではない）", () => {
    assert.equal(SHADOW_MASK_KEEP_DATES, "SHADOW_MASK_KEEP_DATES");
    assert.equal(shadowMaskKeepDatesOn({}), false);
    assert.equal(shadowMaskKeepDatesOn({ SHADOW_MASK_KEEP_DATES: "off" }), false);
    assert.equal(shadowMaskKeepDatesOn({ SHADOW_MASK_KEEP_DATES: "on" }), true);
    const r = STAGED_SWITCHES.find((s) => s.name === "SHADOW_MASK_KEEP_DATES");
    assert.ok(r, "段の表の名簿に無い");
    assert.deepEqual(r!.defaultStage, { kind: "off" });
    assert.ok(!(r as { loadTimeOnly?: boolean }).loadTimeOnly);
    const ctx = (stage: string): SwitchStageCtx => ({ conversationId: "conv-test-0000", overrides: [{ switch_name: "SHADOW_MASK_KEEP_DATES", stage, reason: "test" }], loadedAt: Date.now(), fellBack: false } as unknown as SwitchStageCtx);
    assert.equal(runWithSwitchStage({ conversationId: "conv-test-0000", overrides: [], loadedAt: Date.now(), fellBack: false } as unknown as SwitchStageCtx, () => stagedOn("SHADOW_MASK_KEEP_DATES")), false);
    assert.equal(runWithSwitchStage(ctx("all"), () => shadowMaskKeepDatesOn({})), true);
    // opts を渡さない呼び出し（llm-alt-provider の影の道）はスイッチを読む
    const viaEnv = withEnv("on", () => shadowDsBodyText(shadowDsMaskBody(body(USER, SYSTEM), [NAME]).body));
    assert.ok(viaEnv.includes("12月14日"));
    const viaTable = runWithSwitchStage(ctx("all"), () => withEnv(undefined, () => shadowDsBodyText(shadowDsMaskBody(body(USER, SYSTEM), [NAME]).body)));
    assert.ok(viaTable.includes("12月14日"));
  });
  console.log(`brain-shadow-mask-keep-dates: ${pass} pass / 0 fail`);
})().catch((e) => { console.error("NG", e); process.exit(1); });
