// 実行: npx tsx app/lib/__tests__/viewing-add-sent.test.ts
// 2026-12-15 作業員W4: 決まった内覧に送った物件を足したい番は「一緒にご案内」と即答（竹内さんの決め b1aa3683・VIEWING_ADD_SENT_DIRECT 既定 off）
//   お客様の文・物件の名前は本番の実物（2cc8695b 12/09・line_watch_turns #21697・台帳の確認の結果 11/17・物件送付 11/20）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { viewingAddSentOn, viewingAddSentTurn, viewingAddSentForWriter, dropAddedFromNg, viewingAddSentBrainLine, sentOrReportedNames, VIEWING_ADD_SENT_HEAD } from "../viewing-add-sent";
import type { ContractAsk } from "../turn-contract";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, note = "") { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${note}`); } }
const ON = { VIEWING_ADD_SENT_DIRECT: "on" };
// 2cc8695b の台帳: 確かめて結果を送った物件（AIX【物件確認した】11/17）・送った物件（11/20）
const SENT = ["サムティ西長堀リバーフロント 1403号室", "スプランディッド難波WEST 303号室"];
const REPORTED = ["プレサンス南堀江ザ・センス 209号室"];
const LEDGER = { facts: { propertiesSentNames: SENT }, entries: [{ kind: "confirmation_reported", detail: { propertyNames: REPORTED } }, { kind: "properties_sent", detail: { propertyNames: SENT } }] };
const NAMES = sentOrReportedNames(LEDGER);
const REAL = "プレサンスとlideaの物件も見に行けたら行きたいです🙇‍♂️";

console.log("スイッチ");
t("既定 off", viewingAddSentOn({}) === false);
t("=on で on", viewingAddSentOn(ON) === true);
t("off はブレインの材料が空", viewingAddSentBrainLine({ customerText: REAL, sentNames: NAMES, viewingConfirmed: true }, null, {}) === "");
t("off は書き手の話題をそのまま", (() => { const r = viewingAddSentForWriter({ on: false, topics: ["a"], turnContract: null, input: { customerText: REAL, sentNames: NAMES, viewingConfirmed: true } }); return r.topics.length === 1 && r.topics[0] === "a" && r.note === null; })());

console.log("台帳の名前");
t("送った物件＋確かめて結果を送った物件", NAMES.includes(REPORTED[0]) && NAMES.includes(SENT[0]) && NAMES.length === 3, JSON.stringify(NAMES));

console.log("当たる番（実物 2cc8695b）");
{
  const v = viewingAddSentTurn({ customerText: REAL, sentNames: NAMES, viewingConfirmed: true });
  t("決まった内覧＋送った物件も見に → 当たる", v.hit, JSON.stringify(v));
  t("略した名前（プレサンス）から正式な名前", v.names.length === 1 && v.names[0] === REPORTED[0], JSON.stringify(v.names));
}
t("段階 date_agreed も決まった扱い", viewingAddSentTurn({ customerText: REAL, sentNames: NAMES, viewingConfirmed: false, viewingStage: "date_agreed" }).hit);
t("英字の略（lidea）も台帳にあれば当たる", viewingAddSentTurn({ customerText: REAL, sentNames: [...NAMES, "L-IDEA MINAMIHORIE 302号室"], viewingConfirmed: true }).names.includes("L-IDEA MINAMIHORIE 302号室"));

console.log("書き手（実物の話題・本番の materials.reply.spec.filterTopics）");
{
  const asks = [{ quote: REAL, topic: "viewing", kind: "request", route: "promise", answer: "プレサンス南堀江の追加内覧が可能か確認する", basis: "judgement", aixKey: null }] as unknown as ContractAsk[];
  const tc = { asks };
  const r = viewingAddSentForWriter({ on: true, topics: ["聞かれた事への答え（無ければその事の確認の約束）", "12/10（木）16:00の追加内覧の調整"], turnContract: tc, input: { customerText: REAL, sentNames: NAMES, viewingConfirmed: true } });
  t("確認の約束・内覧の調整の話題を外す", r.topics.length === 1 && r.topics[0].includes("一緒にご案内"), JSON.stringify(r.topics));
  t("話題に物件の正式な名前と決めの id", r.topics[0].includes(REPORTED[0]) && r.topics[0].includes("b1aa3683"));
  t("但し書き（確認の約束・聞き返しをしない）", !!r.note && r.note.includes("確認の約束") && r.note.includes("聞き返し"));
  t("本質の確認の約束を返信の答えに戻す", tc.asks[0].route === "reply" && String(tc.asks[0].answer).includes("一緒にご案内"), JSON.stringify(tc.asks[0]));
  t("NG から外す名前を返す", r.names[0] === REPORTED[0]);
}
{
  const asks = [{ quote: "初期費用はいくらですか", topic: "cost", kind: "question", route: "promise", answer: "御見積書を作成しお送り", basis: "judgement", aixKey: null }] as unknown as ContractAsk[];
  const tc = { asks };
  viewingAddSentForWriter({ on: true, topics: [], turnContract: tc, input: { customerText: REAL, sentNames: NAMES, viewingConfirmed: true } });
  t("同じ番の別の依頼（見積の約束）は触らない", tc.asks[0].route === "promise");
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
  const s = viewingAddSentBrainLine({ customerText: REAL, sentNames: NAMES, viewingConfirmed: true }, marks, ON);
  t("1行が出る（見出し・viewing_invite と確認の約束にしない・決めの id）", s.includes(VIEWING_ADD_SENT_HEAD) && s.includes("viewing_invite") && s.includes("確認の約束") && s.includes("b1aa3683"), s);
  t("印 viewing_add_sent", (marks.viewing_add_sent ?? 0) === s.length);
  t("改行で始まる", s.startsWith("\n"));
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
  const ss = readFileSync(join(__dirname, "..", "switch-stage.ts"), "utf8");
  t("スイッチの名簿に既定 off", /name: "VIEWING_ADD_SENT_DIRECT", defaultStage: \{ kind: "off" \}/.test(ss));
  const gr = readFileSync(join(__dirname, "..", "..", "api", "generate-reply", "route.ts"), "utf8");
  t("書き手: 話題・但し書き・NG の2か所につながる", gr.includes("viewingAddSentForWriter(") && gr.includes("viewAdd.note") && (gr.match(/dropAddedFromNg\(/g) ?? []).length === 2);
}

console.log(`\n${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
