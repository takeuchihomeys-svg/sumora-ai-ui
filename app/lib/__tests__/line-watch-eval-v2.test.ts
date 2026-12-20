// 2026-12-13 作業員W2（統括役・竹内さんの決め 29aa8791）: 見張りの物差し V2（LINE_WATCH_EVAL_V2・既定 on・記録だけ）
// 実物の文（本番の line_watch_turns・お客様の名前は「〇〇さん」に伏せた）をそのまま使う。
// 実行: npx tsx app/lib/__tests__/line-watch-eval-v2.test.ts
import { judgeTurn, judgeActsOf, staffFactsOf, isAgree, type JudgeInput } from "../line-watch-judge";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra?: unknown) => { if (cond) pass++; else { fail++; console.error("✕", name, extra !== undefined ? JSON.stringify(extra) : ""); } };
const withV2 = <T>(v: "on" | "off", f: () => T): T => { const prev = process.env.LINE_WATCH_EVAL_V2; process.env.LINE_WATCH_EVAL_V2 = v; try { return f(); } finally { if (prev === undefined) delete process.env.LINE_WATCH_EVAL_V2; else process.env.LINE_WATCH_EVAL_V2 = prev; } };
const employee = { writer: "employee" as const, confidence: "sure" as const, source: "device" };
const win = (staff: string[], presses: Array<{ aix_type: string; burst?: boolean }> = []): JudgeInput["window"] => ({
  closed: true,
  texts: staff.map((t, k) => ({ at: `2026-12-04T07:${String(10 + k).padStart(2, "0")}:00.000Z`, text: t, burst: true })),
  presses: presses.map((p) => ({ aix_type: p.aix_type, check_pattern: null, at: "2026-12-04T07:09:00.000Z", burst: p.burst ?? true })),
  aixMessages: 0, aixMessagesBurst: 0, aixTexts: [],
});
const reply = (draft: string, staff: string[], ground: string, extra: Partial<JudgeInput> = {}): JudgeInput => ({ draft, brainAction: "", brainReplyMode: "auto_reply", hasBrain: true, window: win(staff), staffFactGround: ground, staffWriter: employee, ...extra });
const aix = (action: string, staff: string[], ground: string, presses: Array<{ aix_type: string; burst?: boolean }> = []): JudgeInput => ({ draft: null, brainAction: action, brainReplyMode: "aix", hasBrain: true, window: win(staff, presses), staffFactGround: ground, staffWriter: employee, aixMapping: true });
const both = (i: JudgeInput) => ({ off: withV2("off", () => judgeTurn(i)), on: withV2("on", () => judgeTurn(i)) });

// ── V2a 「探させていただきます」もピックアップの約束（58e0e507 12/04） ──
ok("V2a: 探させていただきます → pickup_promise", withV2("on", () => judgeActsOf("粉浜駅周辺全域から〇〇さんにオススメできるお部屋探させていただきます😊！！").has("pickup_promise")));
ok("V2a: 過去形の「探させていただきましたが」は約束にしない", !withV2("on", () => judgeActsOf("マンション、アパート、ハイツ、戸建て全てから探させていただきましたが家賃3.5万円では平屋、戸建ての募集はございませんでした！！").has("pickup_promise")));
ok("V2a off: 今まで通り数えない", !withV2("off", () => judgeActsOf("お部屋探させていただきます！！").has("pickup_promise")));
{
  const r = both(reply(
    "かしこまりました！！\n粉浜駅周辺全域から家賃6.5万円以内・1LDK以上・駅徒歩15分以内・バストイレ別・エレベーター付きで〇〇さんにオススメできるお部屋を新たにピックアップしてお送りさせて頂きます😊！！\n〇〇さんにご満足頂けるお部屋が見つかるまで全力でサポートさせて頂きます😌！！",
    ["かしこまりました！！\n粉浜駅周辺全域から家賃6.5万円以内・1LDK以上・駅徒歩15分以内・バストイレ別・エレベーター付きで〇〇さんにオススメできるお部屋探させていただきます😊！！"],
    "粉浜駅周辺で家賃6.5万円以内、1LDK以上、駅徒歩15分以内、バストイレ別、エレベーター付きでお願いします"));
  ok("58e0e507 off は一部違う（acts_extra）", r.off.verdict === "partial" && r.off.detail.reason === "acts_extra", r.off);
  ok("58e0e507 on は同じ意味", r.on.verdict === "same_meaning", r.on);
}
// 守り: 行為が「探させて」でそろっても、言い回しが遠い従業員の文は一致にしない（fff5b6a3 11/17・スタッフだけが知る見込みを答えた）
{
  const r = both(reply(
    "〇〇さん\nかしこまりました！！\n八戸ノ里まで含めて、河内永和・布施・河内小阪周辺で1LDK・広さも似たお部屋をお探しさせて頂きます😊！！\nお探しできましたらご連絡させて頂きます！！\n\n2番手での繰り上がりは1番手の方の審査結果次第となりますので、見込みについては現時点でお伝えできませんが、並行して探し続けさせて頂きます！",
    ["繰り上がりの可能性2~3割ほどとなります！！\nかしこまりました！！\n八戸ノ里方面までエリア広げさせていただき、大きめのお部屋探させていただきます！！"],
    "八戸ノ里の方まで広げてもらって大丈夫です。繰り上がりの可能性はどのくらいですか"));
  ok("fff5b6a3 on でも一致にしない", !isAgree(r.on.verdict), r.on);
}

// ── V2b 人だけが知る事の手打ち（返信の道は数えない・AIX の道は同じ系統なら一致） ──
{
  const r = both(reply(
    "かしこまりました！！\n平屋のご条件で〇〇さんにオススメ出来るお部屋新たにピックアップしてお送りさせて頂きます😌！！\n引き続き何卒よろしくお願い致します！！",
    ["マンション、アパート、ハイツ、戸建て全てから探させていただきましたが家賃3.5万円では平屋、戸建ての募集はございませんでした！！"],
    "家賃3.5万円で平屋はありますか"));
  ok("4af14d77 off は一部違う", r.off.verdict === "partial", r.off);
  ok("4af14d77 on は数えない（staff_only_turn）", r.on.verdict === "na" && r.on.detail.reason === "staff_only_turn", r.on);
}
{
  const r = both(reply(
    "こちらのお部屋は資料に所在階の記載がないため、1階かどうか管理会社に確認のうえご連絡いたします！！\n旭区の中でも都心寄りのエリア全域から、2階以上のお部屋をピックアップしてお送りさせて頂きます😌！！",
    ["One Shine SK 1C\n管理会社に確認させていただき、1階のお部屋との事です！！"],
    "このお部屋は1階ですか？"));
  ok("51bdf318 管理会社の答え（との事です）on は数えない", r.on.verdict === "na", r.on);
}
ok("との事ですので（お客様の言葉の受け）は人だけが知る事にしない", withV2("on", () => staffFactsOf("お急ぎとの事ですので、急ぎピックアップさせて頂きます！！", "急ぎで探しています")).every((f) => f.kind !== "mgmt_answer_v2"));
{
  // 材料（前に送った物件の資料）に「402号室 募集中」がある＝空きの事実は材料の内。人だけが知るのは「申込が入ってしまいました」
  const r = both(aix("property_check_result", ["〇〇さん\nお世話になっております！！\nKSレジデンス上新庄303号室はすでにお申し込みが入ってしまいましたが、同じ間取り同じ家賃で402号室が募集中となります！！\n402号室退去予定のお部屋となり、12/25日退去となりますがお気に召されましたら同じ間取りの303号室ご案内可能ですのでお部屋ご案内させていただきます！！"], "KSレジデンス上新庄303号室 募集中 402号室 募集中"));
  ok("b37b3859 off は別の事", r.off.verdict === "different", r.off);
  ok("b37b3859 on は同じ意味（手打ちの確認の結果）", r.on.verdict === "same_meaning" && r.on.detail.reason === "aix_by_text_staff_fact", r.on);
}

// ── V2c 見積の AIX を手打ちの見積書の宣言で（cc5c9d1e 12/11） ──
{
  const r = both(aix("estimate_sheet", ["ご査収いただきありがとうございます！！\nハイツウエストン302号室の最大限割引させていただいたお見積書お送りさせていただきます😊！！"], "302号室の初期費用はいくらですか"));
  ok("cc5c9d1e off は別の事", r.off.verdict === "different" && r.off.detail.reason === "aix_but_text", r.off);
  ok("cc5c9d1e on は同じ意味", r.on.verdict === "same_meaning" && r.on.detail.reason === "aix_estimate_by_text_v2", r.on);
  ok("cc5c9d1e 関所の aix_verdict は not_pressed のまま", r.on.detail.aix_verdict === "not_pressed");
}
ok("V2c: 見積の AIX でも見積と関係ない手打ちは一致にしない", !isAgree(withV2("on", () => judgeTurn(aix("estimate_sheet", ["かしこまりました！！\n\nお気に召されましたらお部屋のお申し込みさせて頂きますがいかがでしょうか😊！！"], "他社の見積書です"))).verdict));

// ── V2d 物件ピックアップ と 物件オススメ は同じ系統 ──
{
  const r = both(aix("property_send", [], "お願いします", [{ aix_type: "property_recommendation" }]));
  ok("51bdf318 off は別の事", r.off.verdict === "different", r.off);
  ok("51bdf318 on は同じ意味・関所は other のまま", r.on.verdict === "same_meaning" && r.on.detail.aix_verdict === "other", r.on);
}
ok("V2d: 別の系統（見積書 と 内覧調整）は今まで通り別の事", withV2("on", () => judgeTurn(aix("estimate_sheet", [], "気になります", [{ aix_type: "viewing_invite" }]))).verdict === "different");

// ── V2e 条件の言い直し（守り） ──
{
  // 3623ee42 12/01: スタッフは「よろしければ…」と確かめた・下書きは決め打ち＝言い回しが遠いので一致にしない
  const r = both(reply(
    "かしこまりました！！\nペット飼育可能のご条件を外して、桜川・谷町四丁目・谷町六丁目周辺全域から家賃9万円以内・1DK/1LDK・築20年以内で〇〇さんにオススメできるお部屋を新たにピックアップしてお送りさせて頂きます😊！！\n〇〇さんがご満足頂くお部屋が見つかるまでお部屋探し全力でサポートさせて頂きます😌！！",
    ["はい！！\nペットの飼育条件外されましたらお部屋のご紹介数増えます！！\nよろしければペット飼育できないお部屋もピックアップさせていただきます！！"],
    "家賃9万円以内で桜川・谷町四丁目・谷町六丁目、1DKか1LDK、築20年以内です。ペット不可にしたら増えますか？"));
  ok("3623ee42 on でも一致にしない", !isAgree(r.on.verdict), r.on);
}
{
  // 7822e109 11/16: 下書きだけが「2月14日頃から再開」の約束を足した（日時は外さない）
  const r = withV2("on", () => judgeTurn(reply(
    "かしこまりました！！全然大丈夫です😊！！\n\nご条件に合ったお部屋をピックアップしお送りさせて頂きます！！\n\nご入居が2027年4月とのことですので、2月14日頃から条件の確認とピックアップを再開してお送りさせて頂きます！！",
    ["〇〇さんお世話になっております！！\nかしこまりました！！\n全然大丈夫です😊！！\n\nご条件に合ったお部屋をピックアップしお送りさせて頂きます！！"],
    "入居は2027年4月です。2月14日頃にまた連絡します")));
  ok("7822e109 日時の片側は一致にしない", !isAgree(r.verdict), r);
}

// ── off は今までと1字も変わらない（V2 の理由が出ない） ──
ok("off で V2 の理由は出ない", [both(aix("estimate_sheet", ["お見積書お送りさせていただきます！！"], "")).off.detail.reason].every((x) => !/_v2$/.test(String(x))));

console.log(`line-watch-eval-v2: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
