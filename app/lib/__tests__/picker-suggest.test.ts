// 2026-12-10 作業員L2代目（54f412ce・竹内さん 14:13）: ピッカーの【おすすめ】（picker-suggest.ts）の試験。お名前・物件名は入れない
// 実行: npx tsx app/lib/__tests__/picker-suggest.test.ts
import { suggestMgmtCheck, suggestCostOrOther, suggestKoshoParent, suggestViewing, suggestPropertySend, suggestEstimate, suggestApplication, suggestGreeting, checkTopicsOf, pickerMaterialFromMeta, type PickerMaterial } from "../picker-suggest";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra?: unknown) => { if (cond) pass++; else { fail++; console.error("✕", name, extra !== undefined ? JSON.stringify(extra) : ""); } };
const M = (customerTurn: string, o: Partial<PickerMaterial> = {}): PickerMaterial => ({ customerTurn, ...o });

// ── 54f412ce の形: こちらの見積の文は材料にしない・今の問いは入居日 ──
const meta = {
  check_tag: null,
  customer_questions: ["見本館 902号室の最短の入居はいつか"],
  turn_contract: { asks: [{ about: "property_equipment", quote: "こちら最短の入居はいつが可能でしょうか？", parts: [{ part: "入居可能時期" }] }] },
};
const mat = { ...M("こちら\n最短の入居はいつが可能でしょうか？"), ...pickerMaterialFromMeta(meta) };
const r = suggestMgmtCheck(mat);
ok("54f412ce: 入居日について（ブレインの読み）", r.key === "mgmt_move_in" && r.from === "brain", r);
ok("54f412ce: ブレイン無しでもお客様の言葉で入居日", suggestMgmtCheck(M("こちら\n最短の入居はいつが可能でしょうか？")).key === "mgmt_move_in");

// ── 入居日の網の穴 ──
for (const t of ["最短の入居はいつですか", "いつ入居できますか", "入居は来月から可能ですか", "いつから住めますか", "何日から入れますか", "入居可能時期を教えてください", "即入居できますか"]) {
  ok(`入居日: ${t}`, checkTopicsOf(t).join() === "mgmt_move_in", checkTopicsOf(t));
}
ok("費用の問いは初期費用", checkTopicsOf("初期費用はいくらですか").join() === "mgmt_initial_cost");
ok("敷礼の問いは初期費用", checkTopicsOf("両方とも敷礼ともに0円で募集かかってると思うのですが？").join() === "mgmt_initial_cost");
ok("入居日と費用の両方は割れる→おすすめなし", suggestMgmtCheck(M("入居はいつからで、初期費用はいくらですか")).key === null);

// ── 層の順: 約束 → ブレイン → お客様 ──
ok("開いている約束（ペット）が先", suggestMgmtCheck(M("いつ入居できますか", { checkObject: "ペット" })).key === "mgmt_pet");
ok("約束が割れたら付けない（次の層に進まない）", suggestMgmtCheck(M("いつ入居できますか", { checkObject: "ペット・駐車場" })).key === null);
ok("根拠なし→おすすめなし（一番上を決め打ちしない）", suggestMgmtCheck(M("かしこまりました")).key === null);
const closed = pickerMaterialFromMeta({ check_tag: { s: "closed", o: "初期費用" } });
ok("閉じた約束は材料にしない", closed.checkObject === null);
const open = pickerMaterialFromMeta({ check_tag: { s: "open", o: "退去予定日" } });
ok("開いた約束は材料にする", open.checkObject === "退去予定日" && suggestMgmtCheck(M("", open)).key === "vacate_date");

// ── 代表・オーナー・確認した親 ──
ok("代表: 費用の問い→初期費用", suggestCostOrOther(M("もう少し初期費用安くなりませんか")).key === "initial_cost");
ok("代表: 根拠なし→付けない", suggestCostOrOther(M("よろしくお願いします")).key === null);
ok("代表: ペットの問い→その他", suggestCostOrOther(M("ペットは飼えますか")).key === "other");
ok("確認した親: 大家さん→オーナー", suggestKoshoParent(M("大家さんに聞いてもらえますか")).key === "owner");
ok("確認した親: 根拠なし→付けない", suggestKoshoParent(M("お願いします")).key === null);

// ── 内覧・物件・見積・申込・挨拶 ──
ok("内覧: 日程の変更", suggestViewing(M("日程変更できますか")).key === "日程変更");
ok("内覧: こちらの文の退去予定は見ない", suggestViewing(M("内覧したいです", { messages: [{ sender: "staff", text: "12月31日退去予定のため1月以降にご内覧可能です" }, { sender: "customer", text: "内覧したいです" }] })).key === null);
ok("内覧: 根拠なし→付けない", suggestViewing(M("内覧したいです")).key === null);
ok("物件: 他の物件→代替", suggestPropertySend(M("他の物件もありますか")).key === "alternative");
ok("物件: 根拠なし→付けない", suggestPropertySend(M("お願いします")).key === null);
ok("見積: 4つ→複数", suggestEstimate(M("ここの4つ気になってます")).key === "multi");
ok("見積: 根拠なし→付けない", suggestEstimate(M("見積もりください")).key === null);
ok("申込: 「お願いします」だけは付けない", suggestApplication(M("よろしくお願いします")).key === null);
ok("申込: 申込したい→format（申込フォーマット送る）", suggestApplication(M("こちらで申込したいです")).key === "format");
ok("挨拶: ブレインの rule:viewing_day_ack→after", suggestGreeting(M("", { decisionSource: "rule:viewing_day_ack" })).key === "after");
ok("挨拶: 内覧の後のお礼→after", suggestGreeting(M("本日はありがとうございました")).key === "after");
ok("挨拶: 根拠なし→付けない", suggestGreeting(M("了解です")).key === null);

// 2026-12-10 作業員D: 同じ1回の読みからブレインの今の物件も返す（AIX の対象の物件・二重に読まない）
{
  const bp = pickerMaterialFromMeta({ current_property: "見本館 902号室", current_properties: ["見本館 902号室", 3, ""], analyzed_msg_ts: "2026-12-09T09:54:00Z" }).brainPick;
  ok("今の物件: 3つを DB の鍵のまま返す", JSON.stringify(bp) === JSON.stringify({ current_property: "見本館 902号室", current_properties: ["見本館 902号室"], analyzed_msg_ts: "2026-12-09T09:54:00Z" }), bp);
  ok("今の物件: 判断の時刻が無い物は返さない", pickerMaterialFromMeta({ current_property: "見本館" }).brainPick === null);
  ok("今の物件: meta が無い→null", pickerMaterialFromMeta(null).brainPick === null);
}

console.log(`picker-suggest: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);

