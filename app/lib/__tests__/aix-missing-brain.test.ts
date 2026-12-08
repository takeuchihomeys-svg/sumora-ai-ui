// app/lib/__tests__/aix-missing-brain.test.ts — ブレインの「合う AIX が無い」の欄（作業員D・2026-12-09）
import { aixMissingCueOf, withAixMissingCue, acceptAixMissing, aixMissingRawOf, aixMissingCueText } from "../aix-missing-brain";
import { brainDecisionDigestExtra } from "../brain-decision-ledger";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };
const ON = { AIX_MISSING_BRAIN: "on" }, OFF = {};
// 頼む番（よくある言い方・実物ではない）
t("床材の色の確かめ", aixMissingCueOf("床の色ってどんな感じですか？")?.topic === "interior_color", aixMissingCueOf("床の色ってどんな感じですか？"));
t("ペット可の確かめ", aixMissingCueOf("猫飼えますか")?.topic === "pet");
t("騒音の確かめ", aixMissingCueOf("上の階の方の音とか気になりませんか？")?.topic === "noise");
// 頼まない番
t("話題の語だけ（確かめでない）", aixMissingCueOf("猫は飼っていません") === null);
t("お礼だけ", aixMissingCueOf("ありがとうございます！") === null);
t("話題が無い質問", aixMissingCueOf("今日は何時まで営業ですか？") === null);
t("空", aixMissingCueOf(null) === null);
// 最後の別ブロック（キャッシュの外）・off は同じ配列
const base = [{ type: "text" as const, text: "材料" }];
t("off は同じ配列", withAixMissingCue(base, "猫飼えますか", OFF) === base);
t("話題なしは同じ配列", withAixMissingCue(base, "ありがとうございます", ON) === base);
const w = withAixMissingCue(base, "猫飼えますか", ON);
t("on は最後に1ブロック・前は同じ物", w.length === 2 && w[0] === base[0] && w[1].text.includes("aix_missing") && !("cache_control" in w[1]), w);
t("頼みの文に話題の名前", aixMissingCueText({ topic: "pet", label: "ペット" }).includes("「ペット」"));
// 受け取り
t("返信を選んで want あり", JSON.stringify(acceptAixMissing({ aix: null, aix_missing: { want: "床材の色を写真で送る AIX", why: "物件確認した に色の細目が無い" } }, "床の色ってどんな感じですか？")) === JSON.stringify({ want: "床材の色を写真で送る AIX", why: "物件確認した に色の細目が無い", topic: "interior_color" }));
t("AIX を選んだ番は残さない", acceptAixMissing({ aix: "property_check_result", aix_missing: { want: "x" } }) === null);
t("null は残さない", acceptAixMissing({ aix: null, aix_missing: null }) === null);
t("want が空は残さない", acceptAixMissing({ aix: null, aix_missing: { want: " ", why: "y" } }) === null);
t("字数を切る", (acceptAixMissing({ aix: null, aix_missing: { want: "あ".repeat(100), why: "い".repeat(100) } })?.want.length ?? 0) === 40);
t("off の受け取りは undefined", aixMissingRawOf({ aix: null, aix_missing: { want: "x" } }, null, OFF) === undefined);
// digest.am
const dg = brainDecisionDigestExtra({ aix_missing: { want: "w", why: null, topic: "pet" } }, {}) as Record<string, unknown>;
t("digest.am に残る", JSON.stringify(dg.am) === JSON.stringify({ want: "w", why: null, topic: "pet" }), dg);
t("無い時は am なし", !("am" in (brainDecisionDigestExtra({}, {}) as Record<string, unknown>)));
console.log(`aix-missing-brain: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
