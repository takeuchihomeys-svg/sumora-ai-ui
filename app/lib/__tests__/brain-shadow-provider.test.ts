// app/lib/__tests__/brain-shadow-provider.test.ts — 影の比べを DeepSeek で回す（BRAIN_SHADOW_PROVIDER）の決まりと伏せ方（2026-12-06 作業員A）
//   実行: npx tsx app/lib/__tests__/brain-shadow-provider.test.ts
//   伏せ方のテストは本番の通の形（申込フォーム・携帯・メール・現住所の欄・敬称つきの名前・審査の事情）をそのまま使う。値は作り物（実在の人の値は使わない）
import assert from "node:assert/strict";
import { shadowVerdictOf, claudeConfirmStateOf, claudeConfirmPick, shadowMorningLine, providerOfRow } from "../brain-shadow";
import { shadowDsMaskBody, shadowDsBodyText, shadowConversationStopWhy, shadowPartyNames } from "../brain-shadow-pii";
import { runWithSwitchStage, brainShadowDeepseekNow, type SwitchStageCtx } from "../switch-stage";
import { willRouteAlt } from "../llm-alt-provider";
import { piiValueSignal } from "../test-pii-guard";
import { altPiiSignal } from "../alt-pii-gate";

let pass = 0;
const t = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { pass++; console.log(`  OK  ${name}`); });
const now = Date.parse("2026-12-10T00:00:00Z");
const at = "2026-12-08T00:00:00Z";
const ctx = (shadow: unknown): SwitchStageCtx => ({ conversationId: "c1", overrides: [], loadedAt: 0, fellBack: false, shadow } as unknown as SwitchStageCtx);
const body = (user: string, system = "あなたは不動産の仲介のブレインです。") => ({ model: "claude-sonnet-5-5", max_tokens: 2000, system: [{ type: "text", text: system }], messages: [{ role: "user", content: [{ type: "text", text: user }] }] });

(async () => {
  await t("数えは直しと provider の組ごと（古い行は claude）", () => {
    const r = (provider: string | null, outcome: string) => ({ switch_name: "A", provider, differs: true, outcome, created_at: at });
    const v = shadowVerdictOf([r("deepseek", "closer"), r("deepseek", "closer"), r("deepseek", "closer"), r(null, "farther"), r("claude", "farther")], now);
    assert.equal(v.length, 2);
    const ds = v.find((x) => x.provider === "deepseek")!, cl = v.find((x) => x.provider === "claude")!;
    assert.equal(ds.verdict, "promote"); assert.equal(cl.verdict, "stop"); assert.equal(cl.farther, 2);
    assert.equal(providerOfRow("DeepSeek"), "deepseek"); assert.equal(providerOfRow(undefined), "claude");
  });
  await t("Claude の確かめ: DeepSeek の段上げの候補だけ待ち・積んだ・通過・外れ", () => {
    const p = { verdict: "promote" as const, provider: "deepseek" as const };
    assert.equal(claudeConfirmStateOf(p, null), "wait");
    assert.equal(claudeConfirmStateOf(p, "pending"), "queued");
    assert.equal(claudeConfirmStateOf(p, "pass"), "pass");
    assert.equal(claudeConfirmStateOf(p, "FAIL"), "fail");
    assert.equal(claudeConfirmStateOf({ verdict: "promote", provider: "claude" }, null), "none");
    assert.equal(claudeConfirmStateOf({ verdict: "split", provider: "deepseek" }, null), "none");
  });
  await t("確かめに使う問題: 違った番の question_id・近づいた番を先に・最大2つ・Claude の影の行は使わない", () => {
    const rows = [
      { switch_name: "A", provider: "deepseek", differs: true, outcome: "farther", question_id: "q9", created_at: at },
      { switch_name: "A", provider: "deepseek", differs: true, outcome: "closer", question_id: "q1", created_at: at },
      { switch_name: "A", provider: "deepseek", differs: true, outcome: "closer", question_id: null, created_at: at },
      { switch_name: "A", provider: "deepseek", differs: false, outcome: "same", question_id: "q5", created_at: at },
      { switch_name: "A", provider: "claude", differs: true, outcome: "closer", question_id: "q7", created_at: at },
      { switch_name: "A", provider: "deepseek", differs: true, outcome: "same", question_id: "q2", created_at: at },
    ];
    assert.deepEqual(claudeConfirmPick(rows, "A"), ["q1", "q2"]);
    assert.deepEqual(claudeConfirmPick(rows, "B"), []);
  });
  await t("朝の1行: 確かめ待ちを出す", () => {
    const v = shadowVerdictOf([1, 2, 3].map(() => ({ switch_name: "APPLY_ROUTE_BACKPLAN", provider: "deepseek", differs: true, outcome: "closer", created_at: at })), now)[0];
    assert.match(shadowMorningLine(v, null), /Claude の確かめ待ち/);
    assert.match(shadowMorningLine(v, "pass"), /通過/);
    assert.match(shadowMorningLine(v, null), /DeepSeek で off と on/);
    assert.match(shadowMorningLine(v, null), new RegExp("違った " + v.differs + "・同じ " + v.same + "）"));
  });
  await t("入れ物: provider=deepseek の影だけ DeepSeek の流れ（willRouteAlt も true）・それ以外は今まで通り", () => {
    assert.equal(brainShadowDeepseekNow(), null);
    assert.equal(runWithSwitchStage(ctx({ readOnly: true, preflight: false }), () => brainShadowDeepseekNow()), null);
    const note = runWithSwitchStage(ctx({ readOnly: true, preflight: false, provider: "deepseek" }), () => brainShadowDeepseekNow());
    assert.deepEqual(note, { routed: 0, usd: 0, stops: [], errors: [], names: [] });
    const g = (globalThis as { __brainShadowDeepseek?: () => unknown }).__brainShadowDeepseek!;
    assert.ok(runWithSwitchStage(ctx({ readOnly: true, preflight: true, provider: "deepseek" }), () => g()));
    assert.equal(runWithSwitchStage(ctx({ readOnly: true, preflight: true, provider: "deepseek" }), () => willRouteAlt("brain_full", {}, {})), true);
    assert.equal(runWithSwitchStage(ctx({ readOnly: true, preflight: true, provider: "deepseek" }), () => willRouteAlt("brain_full", { postApply: true }, {})), false);
    assert.equal(willRouteAlt("brain_full", {}, {}), false); // 影でない・設定なし＝今まで通り
  });
  await t("伏せ方: 携帯・メール・郵便番号・現住所の欄・敬称つきの名前が消え、網に当たらない", () => {
    const user = [
      "【会話】",
      "[お客様] 山本様からの紹介で連絡しました。山本です。",
      "[お客様] 携帯 090-1234-5678 です。メールは yamamoto.test@example.com でお願いします",
      "[お客様] 現住所 大阪府大阪市北区梅田9丁目9-9 〒530-0001",
      "[スタッフ] ありがとうございます。内覧は12月14日 14時でいかがでしょうか",
    ].join("\n");
    const r = shadowDsMaskBody(body(user));
    assert.equal(r.stop, null, `止まった: ${r.stop}`);
    const sent = shadowDsBodyText(r.body);
    assert.ok(!/090-1234-5678|yamamoto\.test@example\.com|530-0001|梅田9丁目/.test(sent), sent);
    assert.ok(!sent.includes("山本様"), sent);
    assert.equal(piiValueSignal(sent), null); assert.equal(altPiiSignal(sent), null);
    assert.ok(sent.includes("12月14日"), "日付は残す（内覧・入居の日が比べに要る）");
    assert.equal(r.changed, true);
  });
  await t("伏せ方: 記入済みの申込フォームは送らない（伏せきれない値・個人の値のどちらか）か、送るなら値が残らない", () => {
    const form = [
      "【お申込者様記入欄】",
      "・氏名、フリガナ 山本 花子、ヤマモトハナコ",
      "・生年月日 1995年4月1日",
      "・携帯番号 080-9876-5432",
      "・勤務先 株式会社テスト商事",
      "・年収 420万円",
    ].join("\n");
    const r = shadowDsMaskBody(body(form));
    if (!r.stop) {
      const sent = shadowDsBodyText(r.body);
      assert.ok(!/080-9876-5432|1995年4月1日|420万|テスト商事|ヤマモトハナコ/.test(sent), sent);
    }
  });
  await t("伏せ方: 当事者の表示名・呼び名を system と messages の両方で伏せる", () => {
    const r = shadowDsMaskBody(body("[お客様] まりりん です。たかこさんの紹介です", "お客様名: まりりん"), ["まりりん", "たかこ"]);
    const sent = shadowDsBodyText(r.body);
    assert.ok(!sent.includes("まりりん") && !sent.includes("たかこ"), sent);
  });
  await t("伏せ方（12/06 40会話の残り1件の形）: ひらがなの表示名が漢字の後ろに続いても伏せる・駅名と同じ名前は外す・2字に満たない名前は回さない", () => {
    // 実物の形: ひらがな4字の表示名が、日付と漢字の後ろに付き、ひらがな＋漢字が続く（「12月中旬ゆいまる希望」の形）
    const pn = shadowPartyNames(["ゆいまる", "梅田"], (n) => n === "梅田");
    assert.equal(pn.stop, null); assert.deepEqual(pn.mask, ["ゆいまる"]);
    const r = shadowDsMaskBody(body("[スタッフ] 12月中旬ゆいまるさまの希望ですね\n[お客様] 入居は12月中旬ゆいまるの名義で梅田駅の近く"), pn.mask);
    const sent = shadowDsBodyText(r.body);
    assert.equal(r.stop, null, String(r.stop));
    assert.ok(!sent.includes("ゆいまる"), sent);
    assert.ok(sent.includes("梅田駅"), "駅名は残す");
    assert.equal(shadowPartyNames(["R"], () => false).stop, "当事者の名前が2字に満たず伏せきれない");
    assert.equal(shadowPartyNames(["🎀🎀"], () => false).stop, null, "名前の字の無い表示名は伏せない（個人情報でない）");
  });
  await t("止める: 審査の事情（messages）・伏せても値が残る形", () => {
    assert.match(shadowDsMaskBody(body("[お客様] 実は過去に家賃の滞納があって審査が不安です")).stop ?? "", /審査の事情/);
    const sp = shadowDsMaskBody(body("[お客様] 090 1111 2222 に電話ください ちなみに test2222@ex.co"));
    if (!sp.stop) assert.ok(!/090 1111 2222|test2222@ex.co/.test(shadowDsBodyText(sp.body)), "空白区切りの携帯・メールは伏せるか止める");
  });
  await t("止めない: system の指示文の語（本人確認書類・審査）だけでは止めない", () => {
    const r = shadowDsMaskBody(body("[お客様] 梅田の1Kを探しています", "申込では本人確認書類（運転免許証・パスポート）と収入の書類をお願いします。審査の事情は聞かない。"));
    assert.equal(r.stop, null);
  });
  await t("会話の線: 申込の書類・個人の値の通が1通でもあれば回さない", () => {
    assert.equal(shadowConversationStopWhy([{ text: "梅田で1K探しています" }, { text: "内覧したいです" }]), null);
    assert.match(shadowConversationStopWhy([{ text: "梅田で1K探しています" }, { text: "【お申込者様記入欄】\n・氏名 山本 花子" }]) ?? "", /申込フォームの欄|個人/);
    assert.ok(shadowConversationStopWhy([{ text: "連絡先は 090-1234-5678 です" }]));
  });
  console.log(`\n${pass} 件 OK`);
})().catch((e) => { console.error(e); process.exit(1); });
