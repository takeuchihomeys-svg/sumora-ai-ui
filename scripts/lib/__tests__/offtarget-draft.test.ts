// scripts/lib/__tests__/offtarget-draft.test.ts — 的外れの下書きの判定（純関数）
// 実行: npx tsx scripts/lib/__tests__/offtarget-draft.test.ts
import { dirKind, isDirectionMismatch, unanchoredStations, isOverridden, isFixFail, judgeOfftarget, stripSelfIntro } from "../offtarget-draft";

let passed = 0, failed = 0;
function t(name: string, ok: boolean, extra?: unknown) {
  if (ok) { passed++; console.log(`  OK  ${name}`); } else { failed++; console.log(`  NG  ${name}${extra !== undefined ? `\n      ${JSON.stringify(extra).slice(0, 400)}` : ""}`); }
}

// 元の1通（3bc32fb5 12/08 18:40 の形・名前なし・駅名は伏せた形に置き換え）
const brainDir = "送った7件の資料で温水洗浄便座が付いているかを確かめて、ある物をお答えする";
const effectiveDir = "【往復の型 PS_CONDITION_CHANGE】新しいご条件で探すと伝える／brain方向性（参考）: " + brainDir;
const draft = "温水洗浄便座付きのご条件で、西梅田駅周辺全域から新たにピックアップしてお送り致します！！";
const customer = "ピックアップされてるとこから温水洗浄便座付きの部屋ありますか？";

console.log("\n■ 方向の種類");
t("ブレインの方向は確かめる", dirKind(brainDir) === "check");
t("下書きは探す", dirKind(draft) === "search");
t("どちらでもない文は other", dirKind("ありがとうございます！！") === "other");
t("探すと確かめるが両方ある文は探す（探すが先）", dirKind("確認して、新たにピックアップしてお送り致します") === "search");

console.log("\n■ ① 方向の食い違い");
t("確かめる→探す は食い違い", isDirectionMismatch(brainDir, draft));
t("確かめる→確かめる は食い違いでない", !isDirectionMismatch(brainDir, "資料で確認させて頂きます！！"));
t("探す→確かめる は食い違い", isDirectionMismatch("新たにお部屋をお探しして送る", "資料で確認させて頂きます！！"));
t("探す→探す は食い違いでない", !isDirectionMismatch("新たにお部屋をお探しして送る", draft));

console.log("\n② 材料に無い駅の語");
t("お客様の発言にも方向にも無い駅は拾う", JSON.stringify(unanchoredStations(draft, [customer, brainDir, effectiveDir].join("\n"))) === JSON.stringify(["西梅田"]));
t("発言にある駅は拾わない", unanchoredStations("本町駅周辺でお探し致します", "本町駅の近くがいいです").length === 0);
t("1字の語は拾わない", unanchoredStations("新駅から", "").length === 0);

console.log("\n■ 上書き");
t("渡した方向の先頭が型ならば上書き", isOverridden(brainDir, effectiveDir));
t("ブレインの方向が先頭なら上書きでない", !isOverridden(brainDir, brainDir + "／型の文"));
t("どちらか空なら上書きでない", !isOverridden("", effectiveDir) && !isOverridden(brainDir, ""));

console.log("\n■ ④ 直しが効かない");
t("前の warning が後にも残る", isFixFail("ok", ["X:warning"], ["X:warning"]));
t("warn だけは数えない", !isFixFail("ok", ["X:warn"], ["X:warn"]));
t("使い切りは効かない", isFixFail("exhausted", [], []));
t("直った（前にあって後に無い）", !isFixFail("ok", ["X:block"], []));

console.log("\n■ 1通の原因（上から先に当たった1つ）");
const a = judgeOfftarget({ brainDir, effectiveDir, draft, anchorText: [customer, brainDir, effectiveDir].join("\n"), turnPair: { ruleId: "PS_CONDITION_CHANGE", precedence: "override_wait", customer: "condition_change" }, rewrote: true });
t("元の1通は A 往復の型が上書き", a.cause === "A 往復の型が上書き", a);
t("型は①②③と⑤", ["①方向の食い違い", "②材料に無い語", "③分類と方向の食い違い", "⑤スタッフが書き直し"].every((f) => a.flags.includes(f)), a.flags);
const b = judgeOfftarget({ brainDir, effectiveDir, draft, anchorText: "西梅田", turnPair: { precedence: "after_wait" } });
t("override_wait でない上書きは B", b.cause === "B 場面の型が上書き", b);
const g = judgeOfftarget({ brainDir, effectiveDir: brainDir, draft, anchorText: "西梅田" });
t("上書きなしの食い違いは G", g.cause === "G ブレインの方向どおりでない（型の上書きなし）", g);
const c = judgeOfftarget({ brainDir, effectiveDir: brainDir, draft: "資料で確認させて頂きます！！", anchorText: "", revisionOutcome: "exhausted" });
t("直しが効かないだけは C", c.cause === "C 最終チェックの直しが効かない", c);
const e = judgeOfftarget({ brainDir, effectiveDir: brainDir, draft: "梅田駅で確認させて頂きます", anchorText: "" });
t("材料に無い語だけは E", e.cause === "E 材料に無い語", e);
const n = judgeOfftarget({ brainDir, effectiveDir: brainDir, draft: "資料で確認させて頂きます！！", anchorText: "", rewrote: true });
t("どれにも当たらない番は拾わない（書き直しだけでは拾わない）", n.cause === null && n.flags.length === 0, n);

console.log("\n■ 2026-12-21 自己紹介を外す・希望エリアを材料に（本番30日の誤検出）");
const intro = "〇〇さん、はじめまして😊！！この度ご連絡頂きありがとうございます！！お部屋探しを担当させて頂きます〇〇と申します！！\n\nお送り頂きました物件の募集状況確認させて頂きます！！確認出来次第、最大限割引させていただいた初期費用の御見積書を作成しご連絡させて頂きます！！";
t("自己紹介の「お部屋探しを担当」は探すにしない（確かめる）", dirKind(intro) === "check", dirKind(intro));
t("自己紹介だけ外れる（本文は残る）", !/お部屋探しを担当/.test(stripSelfIntro(intro)) && /募集状況確認/.test(stripSelfIntro(intro)));
t("自己紹介＋確かめるは食い違いでない", !isDirectionMismatch("物件の募集状況を確認し、御見積書と両方お送りすると約束する", intro));
t("自己紹介の後に本物の「新たにピックアップ」があれば探す", dirKind(intro + "\n並行して〇〇周辺全域から新たにピックアップしてお送りさせて頂きます！！") === "search");
const areaDraft = "かしこまりました！！ 上新庄周辺全域から、家賃を抑えたお部屋を改めてピックアップしてお送りさせて頂きます！！";
t("登録の希望エリアにある駅は拾わない", unanchoredStations(areaDraft, ["りょうかいです", "上新庄、淡路"].join("\n")).length === 0);
t("希望エリアに無ければ今まで通り拾う", JSON.stringify(unanchoredStations(areaDraft, "りょうかいです")) === JSON.stringify(["上新庄"]));

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
