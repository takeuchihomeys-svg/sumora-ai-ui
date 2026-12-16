// 実行: npx tsx app/lib/__tests__/aix-tool-facts.test.ts
// 2026-12-16 W4（KB 1a4792c2）: AIX ツールの物件の事実の口（AIX_TOOL_FACTS_TO_REC）と、2通目のずれを先に（AIX_SECOND_WISH_GAP_FIRST）。行は本番の形（建物名は架空）
import { factsFromPickupRow, aixToolFactsNote, sizeWordsOfLayoutLine, aixToolFactsOn } from "../aix-tool-facts";
import { formHintOf, wishGapFirstOn } from "../aix-brain";
import { pickThirdLine } from "../aix-second-brain-plan";
import { recommendSecondWishNgEnabled } from "../second-message-scene";

let pass = 0, fail = 0;
function t(name: string, cond: boolean) { if (cond) pass++; else { fail++; console.error("FAIL:", name); } }

t("広さ: 括弧の中", JSON.stringify(sizeWordsOfLayoutLine("間取り: 2LDK[洋6.5 x 洋6 x LDK14.5]")) === JSON.stringify(["洋室6.5帖", "洋室6帖", "LDK14.5帖"]));
t("広さ: 括弧なし", sizeWordsOfLayoutLine("間取り: ワンルーム").length === 0);

const row = {
  property_name: "サンプル南堀江", room_no: "502", verdict: "pass",
  image_lines: ["間取り: 1LDK[洋4 x LDK8]", "構造: 鉄筋コンクリート造", "設備: 角部屋・独立洗面台・浴室乾燥機・インターネット無料", "備考: 現在1部屋のみの募集"],
  equipment: { match: [{ label: "独立洗面台", result: "ok" }, { label: "ペット可", result: "ng" }, { label: "宅配ボックス", result: "unlisted" }], facts: { separate_washstand: { s: "ok", ev: "独立洗面台" }, pet: { s: "ng", ev: "ペット不可" } } },
  location: { area: { code: "MATCH_WARD", why: "西区" } },
};
const f = factsFromPickupRow(row);
t("label", f?.label === "サンプル南堀江 502");
t("段", f?.tier === "first" && factsFromPickupRow({ ...row, verdict: "hold" })?.tier === "second" && factsFromPickupRow({ ...row, verdict: "drop" })?.tier === null);
t("広さ", !!f && f.sizeWords.includes("LDK8帖") && f.sizeWords.includes("洋室4帖"));
t("設備: 画像の読み＋資料の ok だけ", !!f && f.equipment.includes("角部屋") && f.equipment.includes("インターネット無料") && !f.equipment.includes("ペット不可"));
t("合う所: ok とエリア", !!f && f.matched.includes("独立洗面台") && f.matched.includes("西区") && !f.matched.includes("宅配ボックス"));
t("ずれ: ng だけ", !!f && f.gaps.length === 1 && f.gaps[0].text === "ペット可");
t("唯一: 字のまま", !!f?.onlyOne && /1部屋のみ/.test(f.onlyOne));
t("新着: 1通目に無ければ null", f?.newArrival === null && factsFromPickupRow(row, { firstMessage: "1件新着で…" })?.newArrival === true);
t("行が無ければ null", factsFromPickupRow(null) === null && factsFromPickupRow({ property_name: "" }) === null);
const bare = factsFromPickupRow({ property_name: "サンプル" });
t("拾えない欄は空", !!bare && bare.sizeWords.length === 0 && bare.equipment.length === 0 && bare.onlyOne === null && bare.tier === null);
const note = aixToolFactsNote({ property: f, aiSummary: null, nextTodo: null });
t("注記: 事実の見出し", /【AIX ツールの物件の事実/.test(note) && /LDK8帖/.test(note) && /合わない所/.test(note));
t("注記: 拾えない時は空", aixToolFactsNote({ property: bare, aiSummary: null, nextTodo: null }) === "" && aixToolFactsNote(null) === "");
t("3行目: 口の注記から広さと唯一を拾える", (() => { const p = pickThirdLine({ firstMessage: "🌟サンプル南堀江 502号室", materialNote: note, wishText: "独立洗面台" }); return p.size.includes("LDK8帖") && !!p.onlyOne && p.wishHits.includes("独立洗面台"); })());

t("スイッチ既定 off", !aixToolFactsOn({}) && aixToolFactsOn({ AIX_TOOL_FACTS_TO_REC: "on" }) && !wishGapFirstOn({}) && wishGapFirstOn({ AIX_SECOND_WISH_GAP_FIRST: "on" }));
const offHint = formHintOf("property_recommendation", null, "second", {});
const onHint = formHintOf("property_recommendation", null, "second", { AIX_SECOND_WISH_GAP_FIRST: "on" });
t("hint off: 旧のまま", /聞かれていない説明（希望とのずれ等）は書かない/.test(offHint));
t("hint on: ずれを先に", /そのずれを1文目で先に一言/.test(onHint) && !/希望とのずれ等）は書かない/.test(onHint));
t("hint on: 1通目は変えない", formHintOf("property_recommendation", null, "first", { AIX_SECOND_WISH_GAP_FIRST: "on" }) === formHintOf("property_recommendation", null, "first", {}));
t("合わない点の材料: ずれを先にが on なら出す", !recommendSecondWishNgEnabled({}) && recommendSecondWishNgEnabled({ AIX_SECOND_WISH_GAP_FIRST: "on" }) && recommendSecondWishNgEnabled({ RECOMMEND_SECOND_WISH_NG: "on" }));

console.log(`aix-tool-facts: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
