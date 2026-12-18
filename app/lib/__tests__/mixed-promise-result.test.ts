// app/lib/__tests__/mixed-promise-result.test.ts — 2026-12-18 作業員W1 MIXED_PROMISE_RESULT_SPLIT（竹内さんの決め「中身で分ける」）
//   実行: npx tsx app/lib/__tests__/mixed-promise-result.test.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { splitMixedPromiseResult, reportHeadName, mixedPromiseResultSplitOn } from "../mixed-promise-result";
import { staffTextFulfillsAixItem } from "../aix-item-cleanup";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`); } };
const ON = { MIXED_PROMISE_RESULT_SPLIT: "on" }, OFF = {};
const item = { action: "property_check_result" };

t("既定 off", mixedPromiseResultSplitOn({}) === false);
t("env on で on", mixedPromiseResultSplitOn(ON) === true);
t("名簿にある（既定 off）", /name: "MIXED_PROMISE_RESULT_SPLIT", defaultStage: \{ kind: "off" \}/.test(readFileSync(join(__dirname, "..", "switch-stage.ts"), "utf8")));

// 7f73dc32 11/24 10:52 の形（名前は伏せた）: 約束＝お送り頂いたお部屋／結果＝前に申し込んだ別の物件 → 残す（同じ日に【物件確認した】を押した）
const MIXED = [
  "〇〇さん",
  "お世話になっております！！",
  "お送り頂きましたお部屋の募集状況確認させて頂きます！！",
  "確認出来次第、最大限割引させて頂いた御見積書を作成しお送りさせて頂きます！！",
  "",
  "アーバンテスト堺筋本町は管理会社の社内稟議により、お申込みをお受けできない状況となっておりご入居者様が変わらない場合申し込みお受付できないとのご返答でした。",
].join("\n");
t("off では今まで通り済み", staffTextFulfillsAixItem(item, MIXED, OFF).done === true);
t("on では別の物件なので済みにしない", staffTextFulfillsAixItem(item, MIXED, ON).done === false);
const sp = splitMixedPromiseResult(MIXED, "アーバンテスト堺筋本町は管理会社の社内稟議により、お申込みをお受けできない状況となっておりご入居者様が変わらない場合申し");
t("分け方: 名前のある結果と お送り頂いたお部屋 の約束", sp.mixed && !sp.same && sp.why === "named_result_vs_other_rooms" && sp.reportName === "アーバンテスト堺筋本町");
t("条件付き（確認出来次第）の文は約束に数えない", !/次第/.test(sp.promise ?? ""));

// 同じ物件: 約束と結果が同じ名前 → 済み（今まで通り）
const SAME = "テストハイツ梅田の駐車場の空き確認させて頂きます！！\nテストハイツ梅田は管理会社に確認させて頂きましたが募集終了とのご返答でした。";
t("同じ物件は on でも済み", staffTextFulfillsAixItem(item, SAME, ON).done === true);
// 結果だけの通（約束なし）→ 済み（今まで通り）
const ONLY = "管理会社に確認させて頂きましたが、テストコート難波は募集終了となっておりました。";
t("約束の無い結果だけの通は済み", staffTextFulfillsAixItem(item, ONLY, ON).done === true);
// 別の名前 → 残す
const DIFF = "テストレジデンス本町は申込が入っており募集終了となっておりました。\nテストタワー心斎橋の募集状況確認させて頂きます！！";
t("約束と結果の名前が別なら残す", staffTextFulfillsAixItem(item, DIFF, ON).done === false && splitMixedPromiseResult(DIFF, "テストレジデンス本町は申込が入っており募集終了となっておりました。").why === "different_names");
// 名前の無い結果＋「他のお部屋も確認」→ 残す
const OTHER = "こちらのお部屋は募集終了となっておりました。\n他のお部屋も確認させて頂きます！！";
t("名前の無い結果＋他のお部屋の約束は残す", staffTextFulfillsAixItem(item, OTHER, ON).done === false);
// 名前がどちらにも無く印も無い → 分からないので済み（今の形を守る）
const UNCLEAR = "管理会社に確認させて頂きましたが募集終了とのご返答でした。\n念のため管理会社にも確認させて頂きます！！";
t("分からない時は今まで通り済み", staffTextFulfillsAixItem(item, UNCLEAR, ON).done === true);
// 探し続ける宣言は約束に数えない
const WATCH = "テストコート難波は管理会社に確認させて頂きましたが募集終了とのご返答でした。\n引き続き〇〇さんにオススメできるお部屋の募集確認させて頂きます！！";
t("探し続ける宣言は約束に数えない（済み）", staffTextFulfillsAixItem(item, WATCH, ON).done === true);

t("主語の名前: 一般語は名前にしない", reportHeadName("こちらのお部屋は募集終了となっておりました。") === null && reportHeadName("お送り頂きましたお部屋は募集終了です") === null);
t("主語の名前: 号室を外す", reportHeadName("テストハイツ梅田 301号室は募集終了となっておりました。") === "テストハイツ梅田");

// ほかの要対応の種類は触らない
t("確認します（acknowledge_check）は今まで通り約束で済み", staffTextFulfillsAixItem({ action: "acknowledge_check" }, MIXED, ON).done === true);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
