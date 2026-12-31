// app/lib/__tests__/viewing-other-application.test.ts — 2026-12-23 作業員W1（台帳 #1432・竹内さんの決め b474e476・見張り 25033・試験 q671）
//   他の方の申込が入っている部屋の内覧の依頼は、案内の前に確認（実行: npx tsx app/lib/__tests__/viewing-other-application.test.ts）
import { viewingOtherApplicationFor, otherApplicationMention, viewingOtherApplicationDirection, type ViewingOtherApplicationInput } from "../viewing-other-application";
import { resolveViewingFlow } from "../viewing-flow";
import { resolveTwoStage } from "../two-stage";
let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`); } };
const ON = { VIEWING_CHECK_OTHER_APPLICATION: "on" };

// ── 実物: 見張り 25033（会話 907950f1・12/18 14:23 JST・試験 q671）の番の手前（名前は伏せた形） ──
const AT = "2026-12-18T05:23:33.964Z";
const ago = (min: number, sec = 0) => new Date(Date.parse(AT) - min * 60_000 - sec * 1000).toISOString();
const real25033 = [
  { sender: "customer", text: "お世話になっております。\n承知しました。\n\nありがとうございます！", created_at: ago(1295) },
  { sender: "staff", text: "はい！！\nフォーマットのご入力、お手隙の際で大丈夫ですので、お送り頂けましたらYUMAさんにオススメできるお部屋ピックアップしてお送りさせて頂きます！！\n何卒よろしくお願い致します！！", created_at: ago(79) },
  { sender: "customer", text: "他社に聞いたところ募集中とお伺いしましたが、本当に募集されていないのでしょうか？", created_at: ago(44) },
  { sender: "staff", text: "[画像]", created_at: ago(31, 2) },
  { sender: "staff", text: "YUMAさん\n失礼いたしました！！\n\n積水シャーメゾンに確認させていただき、現在お申し込みが一件入っておりますが、募集中との事です！！\n\n初期費用お見積書お送りさせていただきました！！\nお手隙の際にご査収ください！！", created_at: ago(31, 1) },
  { sender: "customer", text: "ありがとうございます！\n内覧も可能でしょうか？", created_at: AT },
];
const STAFF_SENT = "かしこまりました！！\n1番手でのお申し込みが入っておりますので、内覧可否含め確認させていただきます！！";
// 本物の台帳の内覧の流れ（viewing-flow をこの会話で回す＝本番と同じ読み）
const flow25033 = resolveViewingFlow({ messages: real25033.map((m) => ({ sender: m.sender, text: m.text, createdAt: m.created_at })), nowMs: Date.parse(AT) });
t("実物 25033: 台帳の流れは wished・今回の希望・日時の返事は day_only（「可能でしょうか」を日の返事と読む＝今の確認の門が外れる理由）", flow25033.stage === "wished" && flow25033.currentWish && flow25033.currentReply === "day_only");
const in25033: ViewingOtherApplicationInput = { finalAix: "viewing_invite", dateAnswer: false, flow: flow25033, vacating: false, turnText: "ありがとうございます！\n内覧も可能でしょうか？", messagesOldestFirst: real25033 };

// ── off は今と1文字も変わらない ──
const marksOff: Record<string, number> = {};
t("off（env なし）: null・印なし", viewingOtherApplicationFor(in25033, marksOff, {}) === null && Object.keys(marksOff).length === 0);
const baseTs = { finalAix: "viewing_invite", decisionSource: "llm", pickupReady: false, postApply: false, viewingCheckFirst: false, viewingCheckVacating: false } as const;
t("off: two-stage は今と同じ（viewing_invite のまま＝null）", JSON.stringify(resolveTwoStage({ ...baseTs })) === JSON.stringify(resolveTwoStage({ ...baseTs, viewingOtherApplication: null })) && resolveTwoStage({ ...baseTs, viewingOtherApplication: null }) === null);
t("off: 退去予定の道（viewingCheckFirst=true・vacating=true）の文も今と同じ", JSON.stringify(resolveTwoStage({ ...baseTs, viewingCheckFirst: true, viewingCheckVacating: true })) === JSON.stringify(resolveTwoStage({ ...baseTs, viewingCheckFirst: true, viewingCheckVacating: true, viewingOtherApplication: null })));

// ── on: 実物 25033 は確認の約束（スタッフの実送信と同じ道） ──
const marksOn: Record<string, number> = {};
const v = viewingOtherApplicationFor(in25033, marksOn, ON);
t("on 実物 25033: 申込が入っている（一件＝1番手）", v?.phrase === "1番手でのお申し込みが入っております");
t("on 実物 25033: 印 viewing_other_application", marksOn.viewing_other_application === 1);
const ts = resolveTwoStage({ ...baseTs, viewingOtherApplication: v });
t("on 実物 25033: two-stage は2段の確認の約束（kind check・出所は今と同じ viewing_check）", ts?.kind === "check" && ts?.source === "rule:two_stage_promise(viewing_check)");
t("on 実物 25033: 方向に実送信の形（1番手でのお申し込みが入っておりますので、内覧可否含め確認）", (ts?.direction ?? "").includes("1番手でのお申し込みが入っておりますので、内覧可否含め確認させていただきます") && STAFF_SENT.includes("1番手でのお申し込みが入っておりますので、内覧可否含め確認させていただきます"));
t("on 実物 25033: 方向は候補日を書かない", /候補日・日時は書かない/.test(viewingOtherApplicationDirection(v ?? { phrase: "" })));

// ── 守る線（当てない番） ──
const withStaff = (text: string, minAgo = 30) => [...real25033.slice(0, 3), { sender: "staff", text, created_at: ago(minAgo) }, real25033[5]];
const run = (patch: Partial<ViewingOtherApplicationInput>, env: Record<string, string> = ON) => viewingOtherApplicationFor({ ...in25033, ...patch }, null, env);
t("否定「現在お申込は入っておりません」→ 当てない", run({ messagesOldestFirst: withStaff("確認させていただきました！！\n現在お申込は入っておりませんので募集中となります！！") }) === null);
t("否定「お申し込み入っていないとのことです」→ 当てない", run({ messagesOldestFirst: withStaff("お申し込み入っていないとのことです！！") }) === null);
t("仮定「お申込みが入り次第ご連絡」→ 当てない", run({ messagesOldestFirst: withStaff("お申込みが入り次第ご連絡させて頂きます！！") }) === null);
t("こちらの申込の進み「2番手にてお申し込みさせていただきます」→ 当てない", run({ messagesOldestFirst: withStaff("かしこまりました！！\nスプランディッド難波2番手にてお申し込みさせていただきます！！") }) === null);
t("保証会社の「2番手保証会社」→ 当てない", otherApplicationMention("エイト保証での審査否決具合により管理会社が2番手保証会社での審査を行うか判断する形となります！！") === null);
t("「1番手でのお申込みとなります」（前に誰もいない）→ 当てない", otherApplicationMention("今お申込み頂ければ1番手でのお申込みとなります！！") === null);
t("物件を並べた一覧の「※ お申込みが入っております」→ 当てない（どの部屋か文で決まらない）", run({ messagesOldestFirst: withStaff("お送り頂きました物件の中で\n・ル・パピヨン2 0201号室\n※ お申込みが入っております\n・フジパレスなんばWEST 202号室\nこちら1件現在募集中となります！！") }) === null);
t("72時間より前の申込の話 → 当てない", run({ messagesOldestFirst: withStaff("現在お申し込みが一件入っておりますが、募集中との事です！！", 73 * 60) }) === null);
t("申込の話の後に「ご内覧可能です」→ 当てない", run({ messagesOldestFirst: [...withStaff("現在お申し込みが一件入っておりますが、募集中との事です！！", 60).slice(0, 4), { sender: "staff", text: "管理会社に確認し、ご内覧可能です！！", created_at: ago(20) }, real25033[5]] }) === null);
// ── 日時を言った依頼（竹内さんの決め 12/23 20:10・6e51c279「両方それでお願い」）: 申込が入っている部屋は日時があっても確認を挟む ──
const withTurn = (text: string) => [...real25033.slice(0, 5), { sender: "customer", text, created_at: AT }];
const flowOf = (msgs: typeof real25033) => resolveViewingFlow({ messages: msgs.map((m) => ({ sender: m.sender, text: m.text, createdAt: m.created_at })), nowMs: Date.parse(AT) });
const dateCases = ["ありがとうございます！\n8日って行けますか？", "ありがとうございます！\n内覧8日に行けますか？", "ありがとうございます！\n12/20の14時に内覧できますか？", "ありがとうございます！\n今週の土曜日に内覧したいです"];
for (const text of dateCases) {
  const msgs = withTurn(text), flow = flowOf(msgs);
  const d = viewingOtherApplicationFor({ ...in25033, turnText: text, flow, messagesOldestFirst: msgs }, null, ON);
  const ds = resolveTwoStage({ ...baseTs, viewingOtherApplication: d });
  t(`6e51c279 日時あり「${text.split("\n")[1]}」（台帳 ${flow.stage}/${flow.currentReply}）→ 確認の約束（日時の文）`, d?.dateAsked === true && ds?.kind === "check" && ds?.source === "rule:two_stage_promise(viewing_check)" && /ご希望の日時も含めて内覧できるか/.test(ds?.direction ?? "") && (ds?.direction ?? "").includes("1番手でのお申し込みが入っておりますので、内覧可否含め確認させていただきます"));
  // 守り: 申込の話が無い部屋（スタッフの文を募集中だけにした同じ会話）は今まで通り（null＝AIX【内覧調整】のまま）
  const plain = [...real25033.slice(0, 4), { ...real25033[4], text: "YUMAさん\n失礼いたしました！！\n\n積水シャーメゾンに確認させていただき、募集中との事です！！\n\n初期費用お見積書お送りさせていただきました！！" }, { sender: "customer", text, created_at: AT }];
  const g = viewingOtherApplicationFor({ ...in25033, turnText: text, flow: flowOf(plain), messagesOldestFirst: plain }, null, ON);
  t(`守り: 申込の話が無い部屋の「${text.split("\n")[1]}」→ 今まで通り（null・two-stage も viewing_invite のまま）`, g === null && resolveTwoStage({ ...baseTs, viewingOtherApplication: g }) === null);
}
t("日時の返事の形（day_only を当てた「8日って厳しいですか？」）→ 申込が入っていれば挟む", run({ turnText: "8日って厳しいですか？", flow: { ...flow25033, currentReply: "day_only" } })?.dateAsked === true);
t("「今日って行けたりしますか？」→ 申込が入っていれば挟む（日時あり）", run({ turnText: "すみません、今日って行けたりしますか？", flow: { ...flow25033, currentReply: "none", currentWish: false } })?.dateAsked === true);
t("日時＋時刻（date_time）→ 申込が入っていれば挟む", run({ flow: { ...flow25033, currentReply: "date_time" } })?.dateAsked === true);
t("日時の語だけで行く・見るの語も希望も無い（「8日って厳しいですか？」・台帳 none）→ 内覧の依頼と読まない", run({ turnText: "8日って厳しいですか？", flow: { stage: "none", currentReply: "none", currentWish: false } }) === null);
t("日時の無い依頼（25033 そのもの）は日時の文にしない", v?.dateAsked === false && !/ご希望の日時も含めて/.test(ts?.direction ?? ""));
t("退去予定のお部屋（vacating=true）→ 今までの退去予定の道のまま", run({ vacating: true }) === null);
t("brain-core が渡す形（viewingRoomVacating の答え）: 退去予定 → 当てない・退去予定でない → 当てる", run({ vacating: { vacating: true } }) === null && run({ vacating: { vacating: false } })?.phrase === "1番手でのお申し込みが入っております" && run({ vacating: null })?.phrase === "1番手でのお申し込みが入っております");
t("brain-core が渡す形: 退去予定日の答え（物）がある → 当てない", run({ dateAnswer: { sentence: "6月30日退去予定のため、7月1日以降にご内覧可能です！！", viewableYmd: "2027-07-01", from: "資料" } }) === null);
t("退去予定日の直接の答えがある → 当てない", run({ dateAnswer: true }) === null);
t("AIX が内覧調整でない → 当てない", run({ finalAix: "property_check_result" }) === null);
t("候補日を出した後（proposing）→ 当てない", run({ flow: { ...flow25033, stage: "proposing" } }) === null);
t("今回の希望でない・日時の返事でもない・日時の語も無い → 当てない", run({ turnText: "ありがとうございます！", flow: { ...flow25033, currentWish: false, currentReply: "none" } }) === null);
t("VIEWING_CHECK_FIRST=off → 当てない", run({}, { ...ON, VIEWING_CHECK_FIRST: "off" }) === null);
t("日時の語が無い「内覧したいです」（none）→ 当てる", run({ turnText: "内覧したいです", flow: { ...flow25033, currentReply: "none" } })?.phrase === "1番手でのお申し込みが入っております");

// ── 実物の守り: q569（会話 b37b3859・12/08・スタッフは AIX【内覧調整】）＝申込の話と同じ通で「ご案内可能です」・後でキャンセル ──
const AT569 = "2026-12-08T09:18:00.252Z";
const ago569 = (min: number) => new Date(Date.parse(AT569) - min * 60_000).toISOString();
const real569 = [
  { sender: "staff", text: "YUMAさん\nお世話になっております！！\n\nKSレジデンス上新庄303号室はすでにお申し込みが入ってしまいましたが、同じ間取り同じ家賃で402号室が募集中となります！！\n\n402号室退去予定のお部屋となり、12/25日退去となりますがお気に召されましたら同じ間取りの303号室ご案内可能ですのでお部屋ご案内させていただきます！！", created_at: ago569(134) },
  { sender: "staff", text: "YUMAさん\nKSレジデンス上新庄 管理会社より303号室が先ほどキャンセルとなりましたので再度募集にでます。とのご連絡がございました！！\n\nお申し込み再度入る可能性も十分にございますのでお気に召されましたら、お部屋お申し込みいただき、お部屋抑えた状態でご内覧いただくのをお勧めいたします😊！！\n\nご内覧前ですが、先にお部屋のお申込いかがでしょうか！！", created_at: ago569(85) },
  { sender: "customer", text: "内覧するとして、一番早い日でいつ可能でしょうか？", created_at: AT569 },
];
t("実物の守り q569: 申込の話の通そのものが「ご案内可能です」・後でキャンセル → 当てない", run({ messagesOldestFirst: real569, turnText: real569[2].text, flow: { stage: "wished", currentReply: "day_only", currentWish: true } }) === null);
t("実物の守り q569: 最初の通だけでも同じ通の「ご案内可能です」で当てない", run({ messagesOldestFirst: [real569[0], real569[2]], turnText: real569[2].text, flow: { stage: "wished", currentReply: "day_only", currentWish: true } }) === null);

// ── 申込の数の言い方（書き手に渡す形） ──
t("「2番手でのお申込み可能状況」（このお客様が2番手）→ 1番手が入っている", otherApplicationMention("スプランディッド難波がお申込みが入ってしまい2番手でのお申込み可能状況となります！！")?.phrase === "1番手でのお申し込みが入っております");
t("「現在2番手までお申込みが入っている為、3番手以降」→ 2番手まで", otherApplicationMention("第二福井マンション 203号室募集中となります！！\n現在2番手までお申込みが入っている為、3番手以降でのお申込となります！！")?.phrase === "2番手までお申し込みが入っております");
t("「1番手でお申込みが入りましたので2番手」→ 1番手", otherApplicationMention("1番手でお申込みが入りましたので2番手でのお申込みとなります！！")?.phrase === "1番手でのお申し込みが入っております");
t("「他の方のお申込みが入っており」→ 他の方の", otherApplicationMention("他の方のお申込みが入っており、審査結果待ちとなります！！")?.phrase === "他の方のお申し込みが入っております");

console.log(`\n合計: ${pass}/${pass + fail}`); if (fail) process.exit(1);
