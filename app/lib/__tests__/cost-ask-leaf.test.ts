// npx tsx app/lib/__tests__/cost-ask-leaf.test.ts — 費用の問いの葉（純関数）。文は実物の言い回しを写した作り物（お客様の字は倉庫に入れない）
import { costLeafOf, sameCostLeaf, COST_LEAF_MOVE } from "../cost-ask-leaf";
import { asksMapOf, asksMapTally, topicJa } from "../../../scripts/lib/asks-map";

let pass = 0, fail = 0;
const t = (name: string, cond: boolean, extra?: unknown) => { if (cond) { pass++; console.log("  OK  " + name); } else { fail++; console.log("  NG  " + name + (extra !== undefined ? "  " + JSON.stringify(extra).slice(0, 300) : "")); } };
const is = (q: string, leaf: string) => t(`${leaf}: ${q}`, costLeafOf(q) === leaf, costLeafOf(q));

is("ここ初期費用いくらですか？", "金額を聞く（初期費用・見積）");
is("これの初期費用お願いします。", "金額を聞く（初期費用・見積）");
is("もう少し初期費用安くできたりしませんか?", "値下げ・割引の交渉");
is("ここは初期費用5万円以内にすることは無理ですか?", "値下げ・割引の交渉");
is("送ってくれた中で初期費用5万以内のはあれだけですか?", "費用の条件で探す");
is("初期費用15万くらいないですかね。", "費用の条件で探す");
is("家賃8万くらいで初期費用5万くらいの物件あったりしますか", "費用の条件で探す");
is("こちらは何日入居での初期費用ですか？", "日割・入居日で変わる");
is("合計から3万円足されてるのがよく分からないです。", "内訳・項目の説明");
is("初期費用の支払いはいつですか？", "支払いの時期・方法");
is("別の仲介会社だと初期費用50超えるらしくて", "他社との比べ");
is("管理費込みで月額いくらですか？", "月額（家賃・管理費）");
is("礼金が高いと初期費用もかなりかかりますね", "費用の不安・高い");
is("お見積もりまだですか？", "見積の催促");
t("同じ葉: 金額と金額", sameCostLeaf("初期費用いくらですか", "ここの初期費用教えてください"));
t("違う葉: 金額と交渉", !sameCostLeaf("初期費用いくらですか", "もう少し安くできませんか"));
t("葉ごとの一手の表が全部の葉にある", Object.keys(COST_LEAF_MOVE).length === 10);
t("交渉は人だけが知る（AIX の番）", COST_LEAF_MOVE["値下げ・割引の交渉"].staffOnly && !COST_LEAF_MOVE["支払いの時期・方法"].staffOnly);

// 頼み事の地図: 金額を聞いて答えた後の「同じ物件の交渉」は、葉を分けると聞き返しにならない
{
  const at = (h: number) => new Date(Date.UTC(2026, 10, 1, h)).toISOString();
  const msgs = [
    { sender: "customer", text: "サンプル荘101の初期費用いくらですか？", at: at(1) },
    { sender: "staff", text: "サンプル荘101の最大限割引した御見積書です！！初期費用は12万円となります！！", at: at(2) },
    { sender: "customer", text: "サンプル荘101もう少し初期費用安くできたりしませんか？", at: at(3) },
    { sender: "staff", text: "代表に確認させて頂きます！！", at: at(4) },
    { sender: "customer", text: "ありがとうございます", at: at(5) },
    { sender: "staff", text: "よろしくお願い致します！！", at: at(6) },
  ];
  const aix = [{ aix_type: "estimate_sheet", at: at(2) }];
  const off = asksMapOf({ msgs, aix, nowMs: Date.parse(at(7)) });
  const on = asksMapOf({ msgs, aix, nowMs: Date.parse(at(7)), costLeaf: true });
  const offRe = off.filter((l) => l.topic === "cost" && l.reAsked).length, onRe = on.filter((l) => l.topic === "cost" && l.reAsked).length;
  t("地図 off: 交渉を聞き返しに数える（今まで）", offRe === 1, off.map((l) => [l.topic, l.reAsked]));
  t("地図 on: 違う葉なので聞き返しにしない", onRe === 0, on.map((l) => [l.topic, l.costLeaf, l.reAsked]));
  const tally = asksMapTally([on]);
  t("地図 on: 数えは 費用・<葉> に分かれる", Object.keys(tally.byTopic).some((k) => k === "cost:値下げ・割引の交渉"), Object.keys(tally.byTopic));
  t("名前: 費用・値下げ・割引の交渉", /費用/.test(topicJa("cost:値下げ・割引の交渉")) && topicJa("cost:値下げ・割引の交渉").endsWith("値下げ・割引の交渉"), topicJa("cost:値下げ・割引の交渉"));
  t("地図 off: costLeaf の欄は付かない", off.every((l) => l.costLeaf === undefined));
}

// 2026-12-12 作業員R1（strict＝ASKS_REASK_STRICT の時だけ）: 無料・費用の条件で探す頼み（作り物の言い回し）
{
  const S = (q: string) => costLeafOf(q, { strict: true });
  t("strict: 初期費用無料で…の物件などは条件で探す", S("すぐ入れて初期費用無料で家賃8万までの1LDKの物件など") === "費用の条件で探す", S("すぐ入れて初期費用無料で家賃8万までの1LDKの物件など"));
  t("strict: 初期費用無料のところはあるかは条件で探す", S("初期費用無料のところもあるって見たんですがそんな物件ありますか?") === "費用の条件で探す");
  t("strict: ここの初期費用はいくらは金額のまま", S("ここの初期費用はいくらですか") === "金額を聞く（初期費用・見積）");
  t("strict: 交渉が当たる時は交渉のまま（無料にできないか）", S("礼金を無料にできないか交渉できますか") === "値下げ・割引の交渉", S("礼金を無料にできないか交渉できますか"));
  t("既定（strict なし）は今まで通り", costLeafOf("すぐ入れて初期費用無料で家賃8万までの1LDKの物件など") === "金額を聞く（初期費用・見積）");
  t("sameCostLeaf strict", sameCostLeaf("初期費用無料の部屋ありますか", "初期費用かからないところ探してほしいです", { strict: true }) === true);
}

console.log(`\n${pass} OK / ${fail} NG`);
if (fail) process.exit(1);
