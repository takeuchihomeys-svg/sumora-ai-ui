// 実行: npx tsx app/lib/__tests__/viewing-add-sent.test.ts
// 2026-12-15 作業員W4: 決まった内覧に送った物件を足したい番は「一緒にご案内」と即答（竹内さんの決め b1aa3683→12/24 c51dda3e の②・VIEWING_ADD_SENT_DIRECT 既定 off）
//   お客様の文・物件の名前は本番の実物（2cc8695b 12/09・line_watch_turns #21697・台帳の確認の結果 11/17・物件送付 11/20）
// 2026-12-24 作業員W1（竹内さんの決め ba80c252・台帳 #1626）: 即答はその日に空きが分かる部屋（その日に送った・その日に確かめて募集中）だけ。
//   それ以外は話題・turn_contract を触らず、部屋ごとの事実と但し書き（ブレインの材料も）。どちらも当たった名前は NG の名簿から外す。
//   ba80c252 の分かれ道を見る試験は、物件の名前も文も合成（サンプルハイツ北堀江・モデルコート西長堀）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  viewingAddSentOn, viewingAddSentTurn, viewingAddSentForWriter, dropAddedFromNg, viewingAddSentBrainLine, sentOrReportedNames, sentOrReportedInfo,
  roomKnownToday, roomFactText, VIEWING_ADD_SENT_HEAD, type SentRoomInfo,
} from "../viewing-add-sent";
import type { ContractAsk } from "../turn-contract";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, note = "") { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${note}`); } }
const ON = { VIEWING_ADD_SENT_DIRECT: "on" };
// 2cc8695b の台帳: 確かめて結果を送った物件（AIX【物件確認した】11/17）・送った物件（11/20）。お客様の番は 12/09
const SENT = ["サムティ西長堀リバーフロント 1403号室", "スプランディッド難波WEST 303号室"];
const REPORTED = ["プレサンス南堀江ザ・センス 209号室"];
const LEDGER = { facts: { propertiesSentNames: SENT }, entries: [
  { kind: "confirmation_reported", status: "done", at: "2026-11-17T05:00:00.000Z", detail: { propertyNames: REPORTED, propStatuses: ["available"] } },
  { kind: "properties_sent", status: "done", at: "2026-11-20T05:00:00.000Z", detail: { propertyNames: SENT } },
] };
const NAMES = sentOrReportedNames(LEDGER);
const INFO = sentOrReportedInfo(LEDGER);
const REAL = "プレサンスとlideaの物件も見に行けたら行きたいです🙇‍♂️";
const REAL_AT = "2026-12-09T10:00:00.000Z"; // 12/09 19:00（日本時間）

console.log("スイッチ");
t("既定 off", viewingAddSentOn({}) === false);
t("=on で on", viewingAddSentOn(ON) === true);
t("off はブレインの材料が空", viewingAddSentBrainLine({ customerText: REAL, sentNames: NAMES, viewingConfirmed: true }, null, {}) === "");
t("off は書き手の話題をそのまま", (() => { const r = viewingAddSentForWriter({ on: false, topics: ["a"], turnContract: null, input: { customerText: REAL, sentNames: NAMES, viewingConfirmed: true } }); return r.topics.length === 1 && r.topics[0] === "a" && r.note === null && r.direct === false; })());

console.log("台帳の名前");
t("送った物件＋確かめて結果を送った物件", NAMES.includes(REPORTED[0]) && NAMES.includes(SENT[0]) && NAMES.length === 3, JSON.stringify(NAMES));
t("部屋ごとの事実も同じ名前・同じ順", JSON.stringify(INFO.map((x) => x.name)) === JSON.stringify(NAMES), JSON.stringify(INFO.map((x) => x.name)));
{
  const p = INFO.find((x) => x.name === REPORTED[0]);
  const s = INFO.find((x) => x.name === SENT[0]);
  t("確かめた部屋: 確かめた時刻と結果（propStatuses の同じ順）", p?.confirmedAt === "2026-11-17T05:00:00.000Z" && p?.confirmedStatus === "available" && p?.sentAt === null, JSON.stringify(p));
  t("送った部屋: 送った時刻・確かめた記録なし", s?.sentAt === "2026-11-20T05:00:00.000Z" && s?.confirmedAt === null, JSON.stringify(s));
}

console.log("部屋ごとの事実の作り（合成）");
{
  const A = "サンプルハイツ北堀江 101号室", B = "モデルコート西長堀 202号室";
  const led = { facts: { propertiesSentNames: [A] }, entries: [
    { kind: "properties_sent", status: "done", at: "2026-12-01T03:00:00.000Z", detail: { propertyNames: [A] } },
    { kind: "properties_sent", status: "done", at: "2026-12-05T03:00:00.000Z", detail: { propertyNames: [A] } },
    { kind: "properties_sent", status: "promised", at: "2026-12-08T03:00:00.000Z", detail: { propertyNames: [A] } },
    { kind: "confirmation_reported", status: "done", at: "2026-12-06T03:00:00.000Z", detail: { propertyNames: [B], checkPattern: "unavailable" } },
    { kind: "confirmation_reported", status: "done", at: "2026-12-07T03:00:00.000Z", detail: { propertyNames: [A, B], propStatuses: ["available"] } },
    { kind: "confirmation_reported", status: "done", at: null, detail: { propertyNames: [B], propStatuses: ["taken"] } },
  ] };
  const info = sentOrReportedInfo(led);
  const a = info.find((x) => x.name === A), b = info.find((x) => x.name === B);
  t("送った時刻は一番新しい done（promised は数えない）", a?.sentAt === "2026-12-05T03:00:00.000Z", JSON.stringify(a));
  t("確かめた時刻と結果は一番新しい確かめ（同じ順の結果）", a?.confirmedAt === "2026-12-07T03:00:00.000Z" && a?.confirmedStatus === "available", JSON.stringify(a));
  t("複数の部屋で結果が足りない部屋は結果の記録なし（check_pattern は1部屋の時だけ）", b?.confirmedAt === "2026-12-07T03:00:00.000Z" && b?.confirmedStatus === null, JSON.stringify(b));
  t("時刻の無い確かめは使わない", b?.confirmedStatus !== "taken");
  const one = sentOrReportedInfo({ facts: { propertiesSentNames: [] }, entries: [{ kind: "confirmation_reported", status: "done", at: "2026-12-07T03:00:00.000Z", detail: { propertyNames: [B], checkPattern: "available" } }] });
  t("1部屋の確かめは check_pattern を結果に", one[0]?.confirmedStatus === "available", JSON.stringify(one));
  const gen = sentOrReportedInfo({ facts: { propertiesSentNames: [] }, entries: [{ kind: "confirmation_reported", status: "done", at: "2026-12-07T03:00:00.000Z", detail: { propertyNames: [B], checkPattern: "mgmt_availability" } }] });
  t("「募集状況」（確かめた事柄）は結果に数えない", gen[0]?.confirmedStatus === null, JSON.stringify(gen));
}

console.log("今日の空きが分かるか（ba80c252・日本の暦日・日数で分けない）");
{
  const R: SentRoomInfo = { name: "サンプルハイツ北堀江 101号室", sentAt: null, confirmedAt: null, confirmedStatus: null };
  const REF = "2026-12-10T05:00:00.000Z"; // 12/10 14:00
  t("今日送った → 分かる", roomKnownToday({ ...R, sentAt: "2026-12-10T01:00:00.000Z" }, REF) === "sent_today");
  t("今日確かめて募集中 → 分かる", roomKnownToday({ ...R, sentAt: "2026-11-01T01:00:00.000Z", confirmedAt: "2026-12-10T02:00:00.000Z", confirmedStatus: "available" }, REF) === "confirmed_available_today");
  t("今日確かめて募集終了 → 分からない側", roomKnownToday({ ...R, confirmedAt: "2026-12-10T02:00:00.000Z", confirmedStatus: "unavailable" }, REF) === "confirmed_other_today");
  t("今日確かめたが結果の記録なし → 分からない側", roomKnownToday({ ...R, confirmedAt: "2026-12-10T02:00:00.000Z", confirmedStatus: null }, REF) === "confirmed_other_today");
  t("昨日送った → 分からない側（1日でも）", roomKnownToday({ ...R, sentAt: "2026-12-09T05:00:00.000Z" }, REF) === "not_today");
  t("一番新しい出来事を見る: 今日送った後に今日確かめて申込あり → 分からない側", roomKnownToday({ ...R, sentAt: "2026-12-10T01:00:00.000Z", confirmedAt: "2026-12-10T03:00:00.000Z", confirmedStatus: "taken" }, REF) === "confirmed_other_today");
  t("一番新しい出来事を見る: 3日前に確かめて募集中・今日送り直した → 分かる", roomKnownToday({ ...R, sentAt: "2026-12-10T01:00:00.000Z", confirmedAt: "2026-12-07T03:00:00.000Z", confirmedStatus: "available" }, REF) === "sent_today");
  // 日本時間の日付の境目: 番は 12/10 00:30（日本時間）
  const MID = "2026-12-09T15:30:00.000Z";
  t("境目: 前の日の 23:00 に送った → 今日でない", roomKnownToday({ ...R, sentAt: "2026-12-09T14:00:00.000Z" }, MID) === "not_today");
  t("境目: 同じ日の 00:10 に送った → 今日", roomKnownToday({ ...R, sentAt: "2026-12-09T15:10:00.000Z" }, MID) === "sent_today");
  t("番の時刻が無い → 日時が読めない側", roomKnownToday({ ...R, sentAt: "2026-12-10T01:00:00.000Z" }, null) === "no_time");
  t("部屋の時刻が無い → 日時が読めない側", roomKnownToday(R, REF) === "no_time" && roomKnownToday(null, REF) === "no_time");
}

console.log("当たる番（実物 2cc8695b）");
{
  const v = viewingAddSentTurn({ customerText: REAL, sentNames: NAMES, viewingConfirmed: true, sent: INFO, refAt: REAL_AT });
  t("決まった内覧＋送った物件も見に → 当たる", v.hit, JSON.stringify(v));
  t("略した名前（プレサンス）から正式な名前", v.names.length === 1 && v.names[0] === REPORTED[0], JSON.stringify(v.names));
  t("確かめたのは 11/17（約22日前）＝今日の空きが分からない → 即答しない（ba80c252）", v.direct === false && v.rooms[0]?.today === "not_today", JSON.stringify(v.rooms));
  t("部屋ごとの事実の文: 確かめた日・結果・分からない", /11\/17/.test(roomFactText(v.rooms[0])) && roomFactText(v.rooms[0]).includes("募集中") && roomFactText(v.rooms[0]).includes("今の空きは分からない"), roomFactText(v.rooms[0]));
  const noInfo = viewingAddSentTurn({ customerText: REAL, sentNames: NAMES, viewingConfirmed: true });
  t("部屋ごとの事実を渡さない呼び方は即答しない（倒す側）", noInfo.hit && noInfo.direct === false && noInfo.rooms[0]?.today === "no_time", JSON.stringify(noInfo.rooms));
}
t("段階 date_agreed も決まった扱い", viewingAddSentTurn({ customerText: REAL, sentNames: NAMES, viewingConfirmed: false, viewingStage: "date_agreed" }).hit);
t("英字の略（lidea）も台帳にあれば当たる", viewingAddSentTurn({ customerText: REAL, sentNames: [...NAMES, "L-IDEA MINAMIHORIE 302号室"], viewingConfirmed: true }).names.includes("L-IDEA MINAMIHORIE 302号室"));

console.log("書き手: 今日の空きが分からない部屋（実物 2cc8695b の話題・本番の materials.reply.spec.filterTopics）");
{
  const asks = [{ quote: REAL, topic: "viewing", kind: "request", route: "promise", answer: "プレサンス南堀江の追加内覧が可能か確認する", basis: "judgement", aixKey: null }] as unknown as ContractAsk[];
  const tc = { asks };
  const topics = ["聞かれた事への答え（無ければその事の確認の約束）", "12/10（木）16:00の追加内覧の調整"];
  const r = viewingAddSentForWriter({ on: true, topics, turnContract: tc, input: { customerText: REAL, sentNames: NAMES, viewingConfirmed: true, sent: INFO, refAt: REAL_AT } });
  t("話題はそのまま（決め打ちしない＝ブレインの判断のまま）", JSON.stringify(r.topics) === JSON.stringify(topics), JSON.stringify(r.topics));
  t("turn_contract の確認の約束もそのまま", tc.asks[0].route === "promise", JSON.stringify(tc.asks[0]));
  t("但し書き: 部屋ごとの事実・言い切らない・AIX【物件確認した】・決めの id・聞き返さない",
    !!r.note && r.note.includes(REPORTED[0]) && /11\/17/.test(r.note) && r.note.includes("言い切らない") && r.note.includes("AIX【物件確認した】") && r.note.includes("ba80c252") && r.note.includes("聞き返し"), String(r.note));
  t("分かる部屋が無い時は「そのまま一緒にご案内してよい」を書かない", !!r.note && !r.note.includes("そのまま一緒にご案内してよい"));
  t("NG から外す名前は返す（略した名前で聞かれた当の物件）", r.names.length === 1 && r.names[0] === REPORTED[0] && r.direct === false);
}

console.log("書き手: 今日の空きが分かる部屋（合成）");
{
  const A = "サンプルハイツ北堀江 101号室";
  const led = { facts: { propertiesSentNames: [A] }, entries: [{ kind: "properties_sent", status: "done", at: "2026-12-10T01:00:00.000Z", detail: { propertyNames: [A] } }] };
  const input = { customerText: "サンプルハイツも一緒に見に行きたいです", sentNames: sentOrReportedNames(led), viewingConfirmed: true, sent: sentOrReportedInfo(led), refAt: "2026-12-10T05:00:00.000Z" };
  const asks = [{ quote: input.customerText, topic: "viewing", kind: "request", route: "promise", answer: "サンプルハイツの追加内覧が可能か確認する", basis: "judgement", aixKey: null }] as unknown as ContractAsk[];
  const tc = { asks };
  const r = viewingAddSentForWriter({ on: true, topics: ["聞かれた事への答え（無ければその事の確認の約束）", "12/11（金）16:00の追加内覧の調整"], turnContract: tc, input });
  t("今日送った部屋 → 即答（direct）", r.direct === true);
  t("確認の約束・内覧の調整の話題を外す", r.topics.length === 1 && r.topics[0].includes("一緒にご案内"), JSON.stringify(r.topics));
  t("話題に物件の正式な名前と決めの id", r.topics[0].includes(A) && r.topics[0].includes("ba80c252") && r.topics[0].includes("c51dda3e"));
  t("但し書き（確認の約束・聞き返しをしない）", !!r.note && r.note.includes("確認の約束") && r.note.includes("聞き返し") && r.note.includes("ba80c252"));
  t("本質の確認の約束を返信の答えに戻す", tc.asks[0].route === "reply" && String(tc.asks[0].answer).includes("一緒にご案内"), JSON.stringify(tc.asks[0]));
  t("NG から外す名前を返す", r.names[0] === A);
  const asks2 = [{ quote: "初期費用はいくらですか", topic: "cost", kind: "question", route: "promise", answer: "御見積書を作成しお送り", basis: "judgement", aixKey: null }] as unknown as ContractAsk[];
  const tc2 = { asks: asks2 };
  viewingAddSentForWriter({ on: true, topics: [], turnContract: tc2, input });
  t("同じ番の別の依頼（見積の約束）は触らない", tc2.asks[0].route === "promise");
}

console.log("書き手: 分かる部屋と分からない部屋が混ざる（合成）");
{
  const A = "サンプルハイツ北堀江 101号室", B = "モデルコート西長堀 202号室";
  const led = { facts: { propertiesSentNames: [A, B] }, entries: [
    { kind: "properties_sent", status: "done", at: "2026-12-02T01:00:00.000Z", detail: { propertyNames: [B] } },
    { kind: "properties_sent", status: "done", at: "2026-12-10T01:00:00.000Z", detail: { propertyNames: [A] } },
  ] };
  const input = { customerText: "サンプルハイツとモデルコートも一緒に見に行きたいです", sentNames: sentOrReportedNames(led), viewingConfirmed: true, sent: sentOrReportedInfo(led), refAt: "2026-12-10T05:00:00.000Z" };
  const v = viewingAddSentTurn(input);
  t("2部屋とも当たる", v.hit && v.names.length === 2, JSON.stringify(v.names));
  t("1部屋でも分からない → 即答しない", v.direct === false && v.rooms.find((x) => x.name === A)?.known === true && v.rooms.find((x) => x.name === B)?.known === false, JSON.stringify(v.rooms));
  const r = viewingAddSentForWriter({ on: true, topics: ["x"], turnContract: null, input });
  t("話題はそのまま・但し書きに両方の事実と「分かる部屋はそのまま一緒にご案内してよい」", r.topics.length === 1 && r.topics[0] === "x" && !!r.note && r.note.includes(A) && r.note.includes(B) && /12\/2/.test(r.note) && r.note.includes("そのまま一緒にご案内してよい"), String(r.note));
  t("NG から外す名前は2部屋とも", r.names.length === 2);
}

console.log("NG の名簿");
{
  const ng = ["プレサンス南堀江ザ・センス 209号室", "サムティ西長堀リバーフロント 1403号室"];
  const out = dropAddedFromNg(ng, [REPORTED[0]]);
  t("当たった物件だけ外す", out.length === 1 && out[0] === "サムティ西長堀リバーフロント 1403号室", JSON.stringify(out));
  t("名前が無ければそのまま", dropAddedFromNg(ng, []).length === 2);
  t("「名前 号室」と「名前」の形の違いも外す", dropAddedFromNg(["プレサンス南堀江ザ・センス"], [REPORTED[0]]).length === 0);
}

console.log("ブレインの材料");
{
  const marks: Record<string, number> = {};
  const s = viewingAddSentBrainLine({ customerText: REAL, sentNames: NAMES, viewingConfirmed: true, sent: INFO, refAt: REAL_AT }, marks, ON);
  t("分からない部屋: 見出し・部屋ごとの事実・決め ba80c252・AIX【物件確認した】", s.includes(VIEWING_ADD_SENT_HEAD) && /11\/17/.test(s) && s.includes("今の空きは分からない") && s.includes("ba80c252") && s.includes("AIX【物件確認した】"), s);
  t("分からない部屋: 即答の決め打ちをしない・候補日の打診にしない・聞き返さない", !s.includes("即答する番として読む") && s.includes("viewing_invite") && s.includes("聞き返さない"), s);
  t("印 viewing_add_sent", (marks.viewing_add_sent ?? 0) === s.length);
  t("改行で始まる", s.startsWith("\n"));
  const A = "サンプルハイツ北堀江 101号室";
  const led = { facts: { propertiesSentNames: [A] }, entries: [{ kind: "properties_sent", status: "done", at: "2026-12-10T01:00:00.000Z", detail: { propertyNames: [A] } }] };
  const d = viewingAddSentBrainLine({ customerText: "サンプルハイツも一緒に見に行きたいです", sentNames: sentOrReportedNames(led), viewingConfirmed: true, sent: sentOrReportedInfo(led), refAt: "2026-12-10T05:00:00.000Z" }, null, ON);
  t("分かる部屋: 即答の番・viewing_invite と確認の約束にしない・決めの id", d.includes(VIEWING_ADD_SENT_HEAD) && d.includes("即答する番として読む") && d.includes("viewing_invite") && d.includes("確認の約束") && d.includes("ba80c252") && d.includes("c51dda3e") && d.includes("今日お送りした"), d);
}

console.log("当てない番（守り）");
t("内覧が決まっていない（候補日のやり取り中）", viewingAddSentTurn({ customerText: REAL, sentNames: NAMES, viewingConfirmed: false, viewingStage: "proposing" }).why === "no_viewing");
t("申込以降", viewingAddSentTurn({ customerText: REAL, sentNames: NAMES, viewingConfirmed: true, postApply: true }).why === "post_apply");
// viewing-flow の実物（候補日を頼んだ＝内覧調整のまま）
t("候補日を頼んだ（内見行ける候補日教えてください）", viewingAddSentTurn({ customerText: "プレサンスも内見行ける候補日教えてください", sentNames: NAMES, viewingConfirmed: true }).why === "candidate_ask");
t("取りやめ", viewingAddSentTurn({ customerText: "プレサンスも見に行こうと思いましたがキャンセルでお願いします", sentNames: NAMES, viewingConfirmed: true }).why === "cancel");
// a3cc571e 12/09 実物: 持ち込みの URL で「明日内覧できるならしたい」（送っていない物件・足す語なし）
t("持ち込み（URL・送っていない物件）", !viewingAddSentTurn({ customerText: "https://suumo.jp/chintai/bc_100541134837/\n夜分遅くにすいません\nこの部屋が空いてて\n明日内覧できるならしたいです\n不可なら大丈夫です！", sentNames: NAMES, viewingConfirmed: true }).hit);
// viewing-flow の実物「彼氏も一緒に」は追加の物件ではない
t("同行者（彼氏も一緒に）は物件でない", !viewingAddSentTurn({ customerText: "内覧に彼氏も一緒に行っても大丈夫ですか？", sentNames: NAMES, viewingConfirmed: true }).hit);
t("ここも（名前なし）は当てない（当日の追加は VIEWING_SAME_DAY_ADD_ON）", !viewingAddSentTurn({ customerText: "時間あったら今日ここも内見させて", sentNames: NAMES, viewingConfirmed: true }).hit);
t("台帳に無い名前は当てない", viewingAddSentTurn({ customerText: "エスリード難波も見に行けたら行きたいです", sentNames: NAMES, viewingConfirmed: true }).why === "no_sent_match");
t("あいまい（1つの語が3件以上）は使わない", viewingAddSentTurn({ customerText: "エスリードも見に行きたいです", sentNames: ["エスリード難波AGREA", "エスリード難波ザ・アーク 1117", "エスリード難波ザ・ゲート 510"], viewingConfirmed: true }).why === "no_sent_match");
t("見に行く語が無い（費用の問い）", viewingAddSentTurn({ customerText: "プレサンスも初期費用知りたいです", sentNames: NAMES, viewingConfirmed: true }).why === "not_add");

console.log("構造");
{
  const src = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8").split(/\r?\n/);
  const hit = src.filter((l) => l.includes("viewing-add-sent"));
  t("brain-core の呼び口は1か所・既存の行（prefMapMarkInto）の末尾", hit.length === 1 && hit[0].includes("prefMapMarkInto(materialMarks, condText);"));
  t("brain-core: 部屋ごとの事実（sentOrReportedInfo）とお客様の番の時刻を渡す", hit.length === 1 && hit[0].includes("sent: va.sentOrReportedInfo(brainLedger)") && /refAt: typedMessages\.find\(\(m\) => m\.sender === "customer"\)\?\.created_at \?\? null/.test(hit[0]));
  const ss = readFileSync(join(__dirname, "..", "switch-stage.ts"), "utf8");
  t("スイッチの名簿に既定 off", /name: "VIEWING_ADD_SENT_DIRECT", defaultStage: \{ kind: "off" \}/.test(ss));
  const gr = readFileSync(join(__dirname, "..", "..", "api", "generate-reply", "route.ts"), "utf8");
  t("書き手: 話題・但し書き・NG の2か所につながる", gr.includes("viewingAddSentForWriter(") && gr.includes("viewAdd.note") && (gr.match(/dropAddedFromNg\(/g) ?? []).length === 2);
  t("書き手: 部屋ごとの事実（sentOrReportedInfo）とお客様の番の時刻を渡す", gr.includes("sent: sentOrReportedInfo(ledger), refAt: lastCustomerMsgAt"));
}

console.log(`\n${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
