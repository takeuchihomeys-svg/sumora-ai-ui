// app/lib/__tests__/cond-scope-brain.test.ts
// 2026-12-09 作業員E ④（竹内さんの決定 12/09 f77f229c・BRAIN_COND_SCOPE_FIRST 既定 off）。文は本番のお客様の実物（condition_scope_decisions 30日・名前なし）。
// 実行: npx tsx app/lib/__tests__/cond-scope-brain.test.ts（全 PASS で exit 0）
import { resolveConditionChangeScope, resolveScopeForBundle, scopeCuesOf, BUNDLE_SEP } from "../condition-change-scope";
import {
  condScopeMaterialText, condScopeMaterialLine, condScopeCallField, condScopeTurnHit, condScopeItemsOf, normalizeCondScopeItems,
  condScopeDisagreeEvidence, unrepliedCustomerTexts, condScopeBrainFirstOn,
} from "../cond-scope-brain";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, extra = "") {
  if (cond) { pass++; console.log(`  OK  ${name}`); }
  else { fail++; console.log(`  NG  ${name}${extra ? ` -- ${extra}` : ""}`); }
}
const eq = (name: string, a: unknown, b: unknown) => t(name, JSON.stringify(a) === JSON.stringify(b), `got ${JSON.stringify(a)} want ${JSON.stringify(b)}`);
const ON = { BRAIN_COND_SCOPE_FIRST: "on" };
const OFF = {};

console.log("■ off は今まで通り（文の語がブレインより強い）");
{
  const txt = "また、東大阪ではなく、阪急京都線付近で同じような物件はありますか";
  const d = resolveConditionChangeScope({ text: txt, brainScope: "temporary" });
  eq("off: 切り替えの語が勝つ", [d.scope, d.by], ["permanent", "text_permanent"]);
  t("off: det は付かない", d.det === undefined && d.disagree === undefined);
  const d2 = resolveConditionChangeScope({ text: "上本町の方もあればお願いします！", brainScope: "temporary" });
  eq("off: エリアの追加の依頼が勝つ", [d2.scope, d2.by], ["permanent", "text_permanent_area_ask"]);
}

console.log("■ brainFirst: ブレインが決め、食い違いを残す");
{
  const txt = "また、東大阪ではなく、阪急京都線付近で同じような物件はありますか";
  const d = resolveConditionChangeScope({ text: txt, brainScope: "temporary", brainFirst: true });
  eq("ブレインの temporary を採る", [d.scope, d.by], ["temporary", "brain"]);
  eq("決定論の読みを残す", [d.det?.scope, d.det?.by], ["permanent", "text_permanent"]);
  t("食い違い", d.disagree === true);
  const same = resolveConditionChangeScope({ text: txt, brainScope: "permanent", brainFirst: true });
  t("一致は食い違いでない", same.by === "brain" && same.disagree === false);
  const plain = resolveConditionChangeScope({ text: "もう少し駅から近い物件ないでしょうか", brainScope: "temporary", brainFirst: true });
  t("語が無い番（det=default）は食い違いに数えない", plain.by === "brain" && plain.disagree === false && plain.det?.by === "default");
  const none = resolveConditionChangeScope({ text: "上本町の方もあればお願いします！", brainScope: "none", brainFirst: true });
  eq("none も採る", [none.scope, none.by, none.disagree], ["none", "brain", true]);
}

console.log("■ brainFirst でも強い「今回だけ」の語は安全側に先（今のまま）");
{
  const d = resolveConditionChangeScope({ text: "今回だけ1階も見たいです", brainScope: "permanent", brainFirst: true });
  eq("今回だけ", [d.scope, d.by], ["temporary", "text_temporary"]);
  // 本番 7d5c6008 の実物「参考までに送りました」（資料を送った文）。強い語の誤当たりは今のまま（入口の側に倒す＝害が小さい）。読みの直しは別に
  const d2 = resolveConditionChangeScope({ text: "こちらは、あまり気にしなくて\n良いですが、参考までに送りました。", brainScope: "permanent", brainFirst: true });
  eq("参考までに送 は今のまま text_temporary", d2.by, "text_temporary");
}

console.log("■ brainFirst でブレインの欄が無い時は今まで通りの順");
{
  const d = resolveConditionChangeScope({ text: "やっぱり1Kに変えてください", brainScope: null, brainFirst: true });
  eq("切り替えの語", [d.scope, d.by], ["permanent", "text_permanent"]);
  const d2 = resolveConditionChangeScope({ text: "1Kで探してます", brainScope: "garbage", brainFirst: true });
  eq("形の違う欄は無いのと同じ", d2.by, "text_permanent");
}

console.log("■ 束（未返信の発言）でも最後の発言にだけブレインを当てる");
{
  const b = resolveScopeForBundle({ text: ["今回だけ1階も見たいです", "やっぱり1Kに変えてください"].join(BUNDLE_SEP), brainScope: "temporary", brainFirst: true });
  eq("最後の発言はブレイン", [b.decision.scope, b.decision.by, b.decision.disagree], ["temporary", "brain", true]);
  t("前の今回だけは上書きの元に残る", (b.temporaryText ?? "").includes("今回だけ1階も"));
}

console.log("■ 読みを全部並べる");
{
  const c = scopeCuesOf("とりあえず今後は東大阪ではなく上本町の方もあればお願いします");
  t("弱い語", c.weak === "とりあえず");
  t("これから", !!c.future);
  t("切り替え", c.permanent === "ではなく");
  t("エリアの追加の依頼", !!c.areaAsk);
  eq("何も無い", scopeCuesOf("ありがとうございます"), { temporary: null, weak: null, future: null, permanent: null, areaAsk: null });
}

console.log("■ 材料の1行・欄（off は空）");
{
  const msgs = [
    { sender: "customer", text: "1Kで探してます" },
    { sender: "staff", text: "かしこまりました" },
    { sender: "customer", text: "上本町の方もあればお願いします！" },
    { sender: "customer", text: "とりあえず" },
  ];
  eq("未返信だけ", unrepliedCustomerTexts(msgs), ["上本町の方もあればお願いします！", "とりあえず"]);
  t("off は空", condScopeMaterialLine(msgs, OFF) === "" && condScopeCallField(msgs, OFF) === "");
  t("off の判定", condScopeBrainFirstOn(OFF) === false && condScopeBrainFirstOn(ON) === true);
  const line = condScopeMaterialLine(msgs, ON);
  t("on は材料", line.includes("条件の言い直しの読み") && line.includes("エリアの追加の依頼") && line.includes("弱い今回だけの語「とりあえず」"), line);
  t("前の発言（返信済み）の語は入れない", !line.includes("で探して"));
  t("語が無ければ空", condScopeMaterialText(["もう少し駅から近い物件ないでしょうか"]) === "");
  t("on は欄", condScopeCallField(msgs, ON).includes("condition_change_items") && condScopeCallField(msgs, ON).includes("op add"));
  // 2026-12-09 統括役の決め: 言葉の当たらない番は on でも欄も材料も空＝off とプロンプトが1文字も変わらない（on1b の q545・q106 の実物の文）
  for (const [id, txt] of [["q545", "ありがとうございます。\nよろしくお願い致します🙇"], ["q106", "ありがとうございます！\n他社より安いため契約させて頂きたいのですが、審査など詳細お聞きしてもよろしいでしょうか？"]] as const) {
    const m = [{ sender: "staff", text: "ご確認ください" }, { sender: "customer", text: txt }];
    t(`${id}: on でも当たらない`, condScopeTurnHit(m) === false);
    t(`${id}: on でも欄と材料は off と同じ（空）`, condScopeCallField(m, ON) + condScopeMaterialLine(m, ON) === condScopeCallField(m, OFF) + condScopeMaterialLine(m, OFF) && condScopeCallField(m, ON) === "");
  }
  for (const txt of ["なるほど、広めのワンルームや1kとかならどうですか？", "八戸ノ里まで広げると出ますかね", "家賃7万までなら大丈夫です", "今回だけ梅田で探してください", "２ＬＤＫも見たいです"]) {
    t(`当たる: ${txt.slice(0, 12)}`, condScopeTurnHit([{ sender: "customer", text: txt }]) && condScopeCallField([{ sender: "customer", text: txt }], ON).includes("condition_change_items"));
  }
  t("返信済みの発言だけ条件の語＝当たらない", condScopeTurnHit([{ sender: "customer", text: "1Kで探してます" }, { sender: "staff", text: "承知しました" }, { sender: "customer", text: "よろしくお願いします" }]) === false);
}

console.log("■ 項目の欄の受け取り");
{
  const raw = [{ item: "floor_plan", op: "add", quote: "広めのワンルームや1kとかならどうですか？" }, { item: "nope", op: "add" }, { item: "area", op: "ADD" }, { item: "rent", op: "maybe" }];
  eq("形の違う物は捨てる", normalizeCondScopeItems(raw), [{ item: "floor_plan", op: "add", quote: "広めのワンルームや1kとかならどうですか？" }, { item: "area", op: "add", quote: null }]);
  t("配列でない", normalizeCondScopeItems("x") === null && normalizeCondScopeItems([]) === null);
  t("off は undefined", condScopeItemsOf({ condition_change_items: raw }, "layout_change", OFF) === undefined);
  t("条件の言い直しでない番は undefined", condScopeItemsOf({ condition_change_items: raw }, null, ON) === undefined);
  t("on は読む", (condScopeItemsOf({ condition_change_items: raw }, "layout_change", ON) ?? []).length === 2);
}

console.log("■ 記録の evidence");
{
  const d = resolveConditionChangeScope({ text: "東大阪ではなく、阪急京都線付近で", brainScope: "temporary", brainFirst: true });
  const ev = condScopeDisagreeEvidence(d, [{ item: "area", op: "replace", quote: null }]);
  t("食い違いの形", ev === "決定論 text_permanent「ではなく」→permanent／ブレイン temporary 項目 area:replace", String(ev));
  const off = resolveConditionChangeScope({ text: "やっぱり1Kに変えて", brainScope: "temporary" });
  eq("off は今まで通り", condScopeDisagreeEvidence(off, undefined), off.evidence);
  const agree = resolveConditionChangeScope({ text: "広めのワンルームや1kとかならどうですか？", brainScope: "permanent", brainFirst: true });
  eq("一致でも項目は残す", condScopeDisagreeEvidence(agree, [{ item: "floor_plan", op: "add", quote: null }]), "項目 floor_plan:add");
  eq("一致・項目なしは null", condScopeDisagreeEvidence(agree, null), null);
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
