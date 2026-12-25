// app/lib/__tests__/brain-shadow-mask-apply-docs.test.ts — 影の比べの申込の書類の門を 414dc9d4 に揃える（SHADOW_MASK_APPLY_DOCS 既定 off・2026-12-24 作業員W1）
//   竹内さんの決め 414dc9d4「申込中の所の情報は伏せてから DeepSeek に渡す — 網に当たったら Claude に戻すのではなく、まず値を伏せて渡し、伏せきれない時だけ Claude」
//   影では「伏せきれない時」は回さない（Claude にもしない）。伏せ方は本番の DeepSeek の道と同じ maskAltBody（影の shadowDsMaskBody の中）を使う
//   本文は brain-core の会話の行の形（[顧客 12/10 14:05] …・記入済みの申込フォームは brain-core が置き換えた札）。値はどれも作り物
//   実行: npx tsx app/lib/__tests__/brain-shadow-mask-apply-docs.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { shadowApplyDocsGate, shadowApplyDocsRowMark, shadowDsMaskBody, shadowDsBodyText, shadowConversationStopWhy, shadowPartyNames, SHADOW_APPLY_DOCS_MASKED_MARK, SHADOW_MASK_STOP_PREFIX } from "../brain-shadow-pii";
import { STAGED_SWITCHES, runWithSwitchStage, stagedOn, type SwitchStageCtx } from "../switch-stage";
import { piiValueSignal } from "../test-pii-guard";
import { altPiiSignal } from "../alt-pii-gate";

let pass = 0;
const t = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { pass++; console.log(`  OK  ${name}`); });
const body = (user: string, system: string) => ({ model: "claude-sonnet-5-5", max_tokens: 2000, system: [{ type: "text", text: system }], messages: [{ role: "user", content: [{ type: "text", text: user }] }] });

// 作り物の値（実物の形: 申込フォーマットを送った後に、お客様が欄の外に値を書いた1通・運転免許証の書き起こし・スタッフが名前で呼ぶ1通・セーブデータの勤務先と年収）
const NAME = "架空 太郎", CALL = "たろう";
const VALUES = ["テスト物流", "380万", "090-1111-2222", "kakuu.taro@example.com", "テスト町1丁目2-3", "平成8年5月20日", "123456789012", "架空", "太郎", CALL];
const SYSTEM = [
  "あなたは不動産仲介のブレインです。会話を読んで次の一手を決めてください。申込では本人確認書類（運転免許証）と収入の書類をお願いします。",
  "【セーブデータ】",
  "入居希望: 1月中旬",
  "勤務先: テスト物流株式会社",
  "年収 380万円",
].join("\n");
const RAW = [
  "梅田で1K探しています。家賃7万まで",
  "かしこまりました！！",
  "【お申込者様記入欄】\n・氏名 架空 太郎\n・生年月日 1996年5月20日\n・携帯番号 090-1111-2222",
  "勤務先：テスト物流株式会社　年収：380万円です。携帯は090-1111-2222、メールはkakuu.taro@example.com",
];
const USER = [
  "【会話】",
  "[顧客 12/08 10:00] 梅田で1K探しています。家賃7万まで",
  "[スタッフ 12/08 10:05] かしこまりました！！",
  "[AIX:application_push 12/10 13:00] [こちらが申込フォーマット（記入欄）を送付]",
  "[顧客 12/10 14:05] [お客様が申込フォームに記入して送信（個人情報のため非表示）]",
  "[顧客 12/10 14:06] 勤務先：テスト物流株式会社　年収：380万円です。携帯は090-1111-2222、メールはkakuu.taro@example.com",
  "[顧客 12/10 14:08] [画像] 運転免許証",
  "氏名 架空 太郎",
  "住所 大阪府大阪市北区テスト町1丁目2-3",
  "平成8年5月20日生",
  "免許証番号 第123456789012号",
  "大阪府公安委員会",
  "[スタッフ 12/10 14:10] 架空様、ありがとうございます！！お申込み進めさせて頂きます",
  "[顧客 12/10 14:12] 内覧は12月14日でお願いします",
].join("\n");

(async () => {
  await t("門: 申込の書類の通が無い番は今まで通り・ある番は off で止める・on で伏せて回す", () => {
    assert.deepEqual(shadowApplyDocsGate(null, false), { skip: null, masked: false });
    assert.deepEqual(shadowApplyDocsGate(null, true), { skip: null, masked: false }, "通が無い番は印を付けない");
    const why = shadowConversationStopWhy(RAW.map((text) => ({ text })));
    assert.ok(why, "実物の形の会話は今の門で止まる（on で変わる番）");
    assert.deepEqual(shadowApplyDocsGate(why, false), { skip: why, masked: false });
    assert.deepEqual(shadowApplyDocsGate(why, true), { skip: null, masked: true });
  });
  await t("伏せ方（実物の形・本番の DeepSeek の道と同じ maskAltBody）: 伏せた後の本文に元の値が1つも残らない・網にも当たらない", () => {
    const pn = shadowPartyNames([NAME, CALL], () => false);
    assert.equal(pn.stop, null);
    const r = shadowDsMaskBody(body(USER, SYSTEM), pn.mask);
    assert.equal(r.stop, null, `止まった: ${r.stop}`);
    assert.equal(r.changed, true);
    const sent = shadowDsBodyText(r.body);
    for (const v of VALUES) assert.ok(!sent.includes(v), `元の値が残る: ${v}\n${sent}`);
    assert.equal(piiValueSignal(sent), null); assert.equal(altPiiSignal(sent), null);
    // 日付の日は当事者の名前の伏せ（maskPIIForAlt→maskPII の丸め）で「12月中」になる＝前からの形（この直しでは変えない）
    assert.ok(sent.includes("内覧は12月") && sent.includes("梅田で1K探しています。家賃7万まで"), "判断に要る条件・月は残す");
  });
  await t("伏せきれない番は回さない（審査の事情・伏せても値の網に当たる）＝出口が止める理由を返す", () => {
    const pn = shadowPartyNames([NAME], () => false);
    const r = shadowDsMaskBody(body(`${USER}\n[顧客 12/10 14:15] 実は過去に家賃の滞納があって審査が不安です`, SYSTEM), pn.mask);
    assert.match(r.stop ?? "", /審査の事情/);
  });
  await t("行の印: 回せた行は on_marks に印（1回だけ）・伏せきれず止めた行は error を ds_mask_stop: に・off／ほかの失敗は1字も変えない", () => {
    const ok = shadowApplyDocsRowMark({ error: undefined as unknown, on_marks: ["core_cond"] }, true);
    assert.deepEqual(ok.on_marks, ["core_cond", SHADOW_APPLY_DOCS_MASKED_MARK]);
    assert.deepEqual(shadowApplyDocsRowMark(ok, true).on_marks, ok.on_marks, "重ねない");
    assert.deepEqual(shadowApplyDocsRowMark({ on_marks: undefined }, true).on_marks, [SHADOW_APPLY_DOCS_MASKED_MARK], "下見まで来なかった行にも印");
    // llm-alt-provider の影の道が投げる形・下見で止まった形の両方
    assert.equal(shadowApplyDocsRowMark({ error: "[brain-shadow] pii_stop: 審査の事情（滞納）" }, true).error, `${SHADOW_MASK_STOP_PREFIX}審査の事情（滞納）`);
    assert.equal(shadowApplyDocsRowMark({ error: "pii_stop: 伏せきれない値（申込フォームの値）" }, true).error, `${SHADOW_MASK_STOP_PREFIX}伏せきれない値（申込フォームの値）`);
    const other = { error: "timeout", on_marks: ["a"] };
    assert.equal(shadowApplyDocsRowMark(other, true), other, "ほかの失敗は変えない");
    const off = { error: "[brain-shadow] pii_stop: x", on_marks: ["a"] };
    assert.equal(shadowApplyDocsRowMark(off, false), off, "off は1字も変えない");
  });
  await t("段の表: SHADOW_MASK_APPLY_DOCS は名簿にあり既定 off・入れ物で all にした時だけ on", () => {
    const r = STAGED_SWITCHES.find((s) => s.name === "SHADOW_MASK_APPLY_DOCS");
    assert.ok(r, "名簿に無い");
    assert.equal(r!.defaultStage.kind, "off");
    const ctx = (stage: string): SwitchStageCtx => ({ conversationId: "conv-test-0000", overrides: [{ switch_name: "SHADOW_MASK_APPLY_DOCS", stage, reason: "test" }], loadedAt: Date.now(), fellBack: false } as unknown as SwitchStageCtx);
    assert.equal(runWithSwitchStage({ conversationId: "conv-test-0000", overrides: [], loadedAt: Date.now(), fellBack: false } as unknown as SwitchStageCtx, () => stagedOn("SHADOW_MASK_APPLY_DOCS")), false);
    assert.equal(runWithSwitchStage(ctx("all"), () => stagedOn("SHADOW_MASK_APPLY_DOCS")), true);
  });
  await t("配線: 影の門は shadowApplyDocsGate を通し、行は shadowApplyDocsRowMark で印を付ける（本体・足した対象の両方）", () => {
    const src = readFileSync(join(__dirname, "..", "brain-shadow-server.ts"), "utf8");
    assert.ok(/const docGate = shadowApplyDocsGate\(why, runWithSwitchStage\(base, \(\) => shadowMaskApplyDocsOn\(\)\)\);/.test(src), "門が shadowApplyDocsGate を通らない");
    assert.ok(/applyDocsMasked = docGate\.masked;/.test(src) && /if \(docGate\.skip\) \{ row\.error = `ds_skip: \$\{docGate\.skip\}`/.test(src), "止める・伏せるの分かれが無い");
    assert.ok(!/if \(why\) \{ row\.error/.test(src), "古い門（why で必ず止める）が残る");
    assert.ok(/Object\.assign\(row, shadowApplyDocsRowMark\(row, applyDocsMasked\)\);/.test(src), "本体の行に印が付かない");
    // 2026-12-25 統括役（全部の試験の回 changed-tests で見つけた・KB 75d4b655 の型）: 12/25 00:44 の合流の型の直し 158fb6e7a で呼び出しに型の引数 <Record<string, unknown>> が付いた＝印は付いたまま。型の引数はあっても無くても通す
    assert.ok(/return shadowApplyDocsRowMark(?:<Record<string, unknown>>)?\(\{ \.\.\.rest, ms: row\.ms \}, applyDocsMasked\);/.test(src), "足した対象の行に印が付かない");
    assert.ok(/export const shadowMaskApplyDocsOn = \(\) => stagedOn\("SHADOW_MASK_APPLY_DOCS", process\.env, STAGE_OFF\);/.test(src), "読み手が段の表を読まない");
  });
  console.log(`brain-shadow-mask-apply-docs: ${pass} pass / 0 fail`);
})().catch((e) => { console.error("NG", e); process.exit(1); });
