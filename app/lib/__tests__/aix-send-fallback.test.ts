// 2026-12-03 作業員A: AIX の文が空の時の出口の守り（aix-send-fallback）と手本の名前の伏せ（example-name-mask）の試験
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { stripMaterialLines, valuesInOrder, sendTextFallback, aixSendEmptyFallbackOn } from "../aix-send-fallback";
import { maskExampleForPrompt, aixExampleNameMaskOn } from "../example-name-mask";

let ok = 0, ng = 0;
async function t(name: string, f: () => unknown | Promise<unknown>) { try { const r = await f(); if (r === false) throw new Error("false"); ok++; } catch (e) { ng++; console.log("NG", name, e instanceof Error ? e.message : e); } }
const ORDER = ["intro", "pickup", "expanded", "closing"];
const ON = { AIX_SEND_EMPTY_FALLBACK: "on" };
// D の見つけと同じ形: 決まりに無い鍵の JSON（名前は作った物）
const BAD = '{"greeting":"テストさん夜分遅くに失礼致します！！","condition_line":"難波周辺全域からオススメできるお部屋ピックアップさせて頂きました😊！！","closing":"お手隙の際にご査収ください😌！！"}';
const GOOD = '{"intro":"YUMAさんお世話になっております！！","pickup":"難波周辺全域からオススメできるお部屋ピックアップさせて頂きました😊！！","closing":"お手隙の際にご査収ください😌！！"}';

(async () => {
  await t("段の材料の行を指示から外す", () => stripMaterialLines("A\n【条件の段】X\nB", ["【条件の段】X"]) === "A\n\nB" && stripMaterialLines("A", ["", null]) === "A");
  await t("値を順に: 鍵が決まりに無くても文を拾う", () => { const v = valuesInOrder(BAD); return v.includes("ピックアップさせて頂きました") && v.startsWith("テストさん"); });
  await t("値を順に: JSON でない・形が残る物は空", () => valuesInOrder("ふつうの文") === "" && valuesInOrder('{"a":"{\\"x\\":1}"}') === "");
  await t("off は何もしない（今まで通り空）", async () => (await sendTextFallback({ raw: BAD, user: "U【段】", order: ORDER, materialLines: ["【段】"], call: async () => GOOD, env: {} })).how === "none" && !aixSendEmptyFallbackOn({}));
  await t("on: 段の材料を外して作り直し・決まりの鍵で拾えればそれ", async () => {
    let seen = "";
    const r = await sendTextFallback({ raw: BAD, user: "U【段】", order: ORDER, materialLines: ["【段】"], call: async (u) => { seen = u; return GOOD; }, env: ON });
    return r.how === "rebuilt" && r.text.startsWith("YUMAさん") && seen === "U" && !!r.parts?.pickup;
  });
  await t("on: 作り直しも拾えなければ最初の答えの値を順に", async () => { const r = await sendTextFallback({ raw: BAD, user: "U【段】", order: ORDER, materialLines: ["【段】"], call: async () => BAD, env: ON }); return r.how === "values" && r.text.includes("ピックアップ"); });
  await t("on: 段の材料が無ければ作り直さず値を順に", async () => { let n = 0; const r = await sendTextFallback({ raw: BAD, user: "U", order: ORDER, materialLines: ["【段】"], call: async () => { n++; return GOOD; }, env: ON }); return n === 0 && r.how === "values"; });
  await t("on: 作り直しが落ちても値を順に", async () => (await sendTextFallback({ raw: BAD, user: "U【段】", order: ORDER, materialLines: ["【段】"], call: async () => { throw new Error("x"); }, env: ON })).how === "values");

  // 手本の名前の伏せ
  await t("手本の伏せ: off はそのまま・on は敬称の名前と電話を伏せる・日付は残す", () => {
    const ex = "テスト太郎さん夜分遅くに失礼致します！！\n11月末退去予定となります！！\n090-1234-5678";
    const off = maskExampleForPrompt(ex, {}), on = maskExampleForPrompt(ex, { AIX_EXAMPLE_NAME_MASK: "on" });
    return off === ex && !on.includes("テスト太郎") && !on.includes("090-1234-5678") && on.includes("11月末退去予定") && !aixExampleNameMaskOn({});
  });
  const route = readFileSync(join(__dirname, "..", "..", "api", "aix", "action", "route.ts"), "utf8");
  await t("配線: 手本の本文とお客様の発言は全部伏せてから載せる", () => !/neutralizeWaitedInExample\((?:r|e)\.sent_reply\)/.test(route) && !route.includes("${r.customer_message}") && route.includes("maskExampleForPrompt(e.customer_message)"));
  await t("配線: スタッフが直した AIX の実例・学習ルールも伏せてから載せる（D の2回目の確かめで名前が残った道）", () => route.includes("safeSlice(maskExampleForPrompt(r.template_text), 250)") && route.includes("${maskExampleForPrompt(r.rule_text)}") && !/\$\{r\.rule_text\}/.test(route));
  await t("配線: ナレッジ（ai_reply_knowledge・10/09 以降の行は伏せていない）も伏せてから載せる", () => !route.includes("neutralizeWaitedInExample(r.content)") && route.includes("neutralizeWaitedInExample(maskExampleForPrompt(r.content))"));
  // 2026-12-25 W1（統括役の頼み・main で落ちていた）: 12/09 1abc95747（PREF_MAP_AIX_PICKUP）で fit と guidance の間に tiersReason.pref が入った＝並びの字の一致でなく、
  //   出口の守りに渡す材料の行に6つが順に全部あるか（間に足した行はよい）を見る
  const sfbMaterial = (route.match(/sendTextFallback\(\{[^\n]*?materialLines: \[([^\]]*)\]/)?.[1] ?? "").split(",").map((s) => s.trim());
  const inOrder = (xs: string[], want: string[]) => { let k = 0; for (const x of xs) if (x === want[k]) k++; return k === want.length; };
  await t("配線: 物件ピックアップした の JSON が空の時だけ出口の守り", () => route.includes("const sfb = !message_text.trim() ? await")
    && inOrder(sfbMaterial, ["tiersReason.note", "tiersReason.words", "tiersReason.anchor", "tiersReason.extra", "tiersReason.fit", "tiersReason.guidance"]));
  await t("並びの見方: 抜けた行は止める・間に足した行は通す（自己点検）", () => !inOrder(["a", "c"], ["a", "b", "c"]) && inOrder(["a", "x", "b", "c"], ["a", "b", "c"]) && !inOrder(["b", "a", "c"], ["a", "b", "c"]));

  console.log(`aix-send-fallback: ${ok} OK / ${ng} NG`);
  if (ng) process.exit(1);
})();
