// npx tsx app/lib/__tests__/second-rank-decline-continue.test.ts
// 台帳 #1464（作業員W2・12/23）: 2番手で申込中のお客様が別の物件を見送って「引き続きよろしく」と言った番の読みと1行の試験。
// 実物 見張り 25581（会話 a3cc571e・12/19 UTC・名前は〇〇に伏せた）をそのまま使う。竹内さんの決め 46571924（12/23 19:40）で decided-turn-close ④ につないだ（既定 off）。
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  secondRankDeclineContinueTurn, declineContinueTurnText, secondRankDeclineContinueText, SECOND_RANK_DECLINE_HEAD,
} from "../second-rank-decline-continue";
import { secondRankWaitTurn, decidedTurnCloseLine, SECOND_RANK_HEAD, type CloseMsg } from "../decided-turn-close";
import { STAGED_SWITCHES } from "../switch-stage";
import { CUST_WITHDRAWAL_RE } from "../reply-context";

let pass = 0, fail = 0;
function t(name: string, fn: () => void) {
  try { fn(); pass++; console.log(`ok - ${name}`); } catch (e) { fail++; console.log(`NG - ${name}: ${e instanceof Error ? e.message : e}`); }
}
function eq<T>(a: T, b: T, msg = "") { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${msg} got ${JSON.stringify(a)} want ${JSON.stringify(b)}`); }

// ── 実物 25581（a3cc571e・新しい順・12/19 04:07:49 UTC のお客様の番まで） ──
const NOW = Date.parse("2026-12-19T04:08:00Z");
const m25581: CloseMsg[] = [
  { sender: "customer", text: "わかりました！\nついてれば魅力的だと思ったんですが\n少し遠いのでやめときます\n引き続きよろしくお願いします", created_at: "2026-12-19T04:07:49.761Z" },
  { sender: "staff", text: "管理会社に確認させていただき、分譲のマンションとなりますのでお部屋によってはついている可能性がございますが、904号室は備わっておりませんとのご回答でした！！", created_at: "2026-12-19T02:15:27.788Z" },
  { sender: "customer", text: "ありがとうございます\nこの物件はサイトによってお風呂の追い焚きあるって書いてたりなかったりなんですが実際にはついていないが正ですか？", created_at: "2026-12-19T02:02:33.308Z" },
  { sender: "staff", text: "〇〇さん確認させていただきました！！\n\nソルテラスNAMBAフロント 別のお部屋ですが現在募集中となります！！\n初期費用御見積書同封させて頂きました！！\n\nお手隙の際にご査収ください！！", created_at: "2026-12-19T01:46:41.436Z" },
  { sender: "staff", text: "【ソルテラスNAMBAフロント 904号室】\n\n初期費用：235,790円\n\nイエヤスなら一般的な不動産業者より75,900円節約出来ます！！\n\n※ご入居日によって日割家賃が発生致します。", created_at: "2026-12-19T01:46:39.305Z" },
  { sender: "staff", text: "[画像]", created_at: "2026-12-19T01:46:38.588Z" },
  { sender: "staff", text: "[画像]", created_at: "2026-12-19T01:46:38.300Z" },
  { sender: "staff", text: "〇〇さんお世話になっております！！\n物件情報をお送り頂きありがとうございます😊\nお送り頂きましたお部屋の最新の募集状況を管理会社に確認させて頂きます！！\n確認出来次第ご連絡いたします！！", created_at: "2026-12-19T01:03:59.614Z" },
  { sender: "customer", text: "ここはあいてますか？", created_at: "2026-12-18T16:15:15.198Z" },
  { sender: "customer", text: "ソルテラスNAMBAフロント 15階\nhttps://suumo.jp/chintai/bc_100540618277/\nby SUUMO", created_at: "2026-12-18T16:13:51.141Z" },
  { sender: "staff", text: "〇〇さん\nお世話になっております！！\nかしこまりました！！\nスプランディッド難波は2番手のままお申し込みを進めさせて頂きます！！\n\nスプランディッド難波の空き状況は毎日確認させていただきますので、申し込み中のお部屋以外で募集出ましたらすぐにご連絡させていただきます！！", created_at: "2026-12-14T09:23:49.697Z" },
  { sender: "customer", text: "お疲れ様です\nちょっと盲点だったんですが\nKDXに引っ越すと今会社からもらってる桜川からの交通費七千円強がもらえなくなるので\n\nスプランディットと比べると実質月1万円くらい差が出る状況です\nなのでスプランディットは2番手のまま申し込みで問題ないんですが\n\nKDXにこのまま申し込むか\n最悪の場合時期後ろに伸ばして\nスプランディット空き待ちするか\nその場合ラムール空いてれば内覧するかなど検討します。\n\n上記理由により\nいったんスプランディットダメな場合KDX見送る可能性あるので\nKDX申し込む場合はまたお伝えします", created_at: "2026-12-14T08:53:25.198Z" },
  { sender: "staff", text: "〇〇さん\nお世話になっております！！\n\nかしこまりました！！\nスプランディッド難波2番手にてお申し込みさせていただきます！！\n\nＫＤＸレジデンス難波はただいま706号室と802号室の2部屋が募集中となります！！", created_at: "2026-12-12T07:22:08.624Z" },
  { sender: "staff", text: "[画像]", created_at: "2026-12-12T07:22:07.624Z" },
  { sender: "customer", text: "KDXはもう少し後でも間に合うとのことだったので\n\nスプランディット2番手で申し込みだけお願いしたいです", created_at: "2026-12-12T05:02:44.825Z" },
];
/** スタッフの実送信（12/19 06:49 UTC）＝この番の正解の締め */
const STAFF_SENT = "かしこまりました！！\n引き続きスプランディッド難波の2番手ご連絡と他空き部屋の再募集、毎日確認しておりますので進捗あり次第ご連絡させていただきます！！";

// ═══ 根の確かめ（今の読みでは届かない＝根本①） ═══
t("根: 25581 は場面の断りの読み（CUST_WITHDRAWAL_RE）に当たる＝「返信:断り・キャンセル」の型に入った", () => {
  eq(CUST_WITHDRAWAL_RE.test(m25581[0].text!.normalize("NFKC")), true);
});
t("根: 今の SECOND_RANK_WAIT_CLOSE の読み（secondRankWaitTurn）は 25581 に当たらない＝fa3c2889 が届かない", () => {
  eq(secondRankWaitTurn({ messages: m25581, nowMs: NOW }).hit, false);
});

// ═══ 当たる ═══
t("実物 25581: 2番手で申込中（スプランディッド難波）＋別の物件の見送り＋引き続き で当たる", () => {
  eq(secondRankDeclineContinueTurn({ messages: m25581, nowMs: NOW }), { hit: true, room: "スプランディッド難波" });
});
t("1行: 頭・お部屋の名前・毎日確認・進捗あり次第ご連絡・ピックアップの約束を付けない（スタッフの実送信の約束の芯と同じ）", () => {
  const s = secondRankDeclineContinueText("スプランディッド難波");
  eq(s.includes(SECOND_RANK_DECLINE_HEAD), true, "頭");
  eq(s.includes("「スプランディッド難波」"), true, "お部屋");
  eq(s.includes("毎日確認"), true, "毎日確認");
  eq(s.includes("進捗あり次第ご連絡"), true, "進捗あり次第");
  eq(s.includes("ピックアップしてお送りする約束を付けない"), true, "ピックアップの約束を付けない");
  eq(s.includes("ec4d5990"), true, "並行の探しを止める指示ではない");
  for (const k of ["毎日確認", "進捗あり次第ご連絡", "2番手", "再募集"]) eq(STAFF_SENT.includes(k) && s.includes(k), true, `実送信の芯「${k}」`);
  eq(s.includes(SECOND_RANK_HEAD), false, "② の頭（fa3c2889 の本体）とは別の頭");
  eq(secondRankDeclineContinueText(null).includes("申込中のお部屋"), true, "名前が取れない時");
});

// ═══ 当たらない（番の形） ═══
t("12/14 の「検討します」の番は ② が持つ（この読みは当たらない）", () => {
  const at1214 = m25581.slice(m25581.findIndex((m) => m.created_at.startsWith("2026-12-14T08:53")));
  eq(secondRankDeclineContinueTurn({ messages: at1214, nowMs: Date.parse("2026-12-14T08:54:00Z") }).hit, false);
});
t("文の門: 見送りだけ・引き続きだけ・申込中のお部屋・申込の話・探す依頼・②の検討・探すのを止める は当たらない", () => {
  eq(declineContinueTurnText("少し遠いのでやめときます", "スプランディッド難波"), false, "引き続きが無い");
  eq(declineContinueTurnText("引き続きよろしくお願いします", "スプランディッド難波"), false, "見送りが無い");
  eq(declineContinueTurnText("スプランディットはやめときます。引き続きよろしくお願いします", "スプランディッド難波"), false, "申込中のお部屋そのもの（書きの揺れ）");
  eq(declineContinueTurnText("2番手の申込はキャンセルします。引き続きよろしくお願いします", "スプランディッド難波"), false, "申込の取り下げ");
  eq(declineContinueTurnText("ここはやめときます。引き続きよろしくお願いします、他にもあれば送ってください", "スプランディッド難波"), false, "探す依頼＝ピックアップの約束が頼まれている");
  eq(declineContinueTurnText("ここはやめときます。空き待ちにするか別の物件にするか検討します。引き続きよろしく", "スプランディッド難波"), false, "② の番");
  eq(declineContinueTurnText("他社で決めたのでやめときます。引き続きよろしくお願いします", null), false, "探すのを止める");
  eq(declineContinueTurnText("今回は見送ります。また宜しくお願いします", "スプランディッド難波"), true, "見送ります＋また宜しく");
});
t("申込中でない会話（番手の文が無い・案内だけ・終わった）は当たらない", () => {
  const noRank = m25581.filter((m) => !/番手/.test(m.text ?? ""));
  eq(secondRankDeclineContinueTurn({ messages: noRank, nowMs: NOW }).hit, false, "番手の文が無い");
  const offered: CloseMsg[] = [m25581[0], { sender: "staff", text: "確認させて頂きましたところ先に申込が入っておりますが、2番手でのお申込みが可能です！！", created_at: "2026-12-18T07:22:08Z" }];
  eq(secondRankDeclineContinueTurn({ messages: offered, nowMs: NOW }).hit, false, "案内だけ");
  const ended: CloseMsg[] = [m25581[0], { sender: "staff", text: "1番手の方が審査通過となりましたので、2番手のお申込みはキャンセルとなっております！！", created_at: "2026-12-18T07:22:08Z" }, ...m25581.slice(1)];
  eq(secondRankDeclineContinueTurn({ messages: ended, nowMs: NOW }).hit, false, "番手が終わった");
});
t("60日より前の番手の文は数えない・画像の番は当たらない", () => {
  eq(secondRankDeclineContinueTurn({ messages: m25581, nowMs: NOW + 61 * 86_400_000 }).hit, false, "61日後");
  eq(secondRankDeclineContinueTurn({ messages: m25581, nowMs: NOW, hasImage: true }).hit, false, "画像");
});

// ═══ つなぎ（decided-turn-close ④・既定 off・brain-core は今の1行のまま） ═══
const OLD_ON = { CHECK_PARTIAL_ACK_CLOSE: "on", SECOND_RANK_WAIT_CLOSE: "on", HOLD_NEW_ARRIVAL_PIERCE: "on" };
const ALL_ON = { ...OLD_ON, SECOND_RANK_DECLINE_CONTINUE: "on" };
const ONLY_NEW = { SECOND_RANK_DECLINE_CONTINUE: "on" };
const at1214 = m25581.slice(m25581.findIndex((m) => m.created_at.startsWith("2026-12-14T08:53")));
const NOW1214 = Date.parse("2026-12-14T08:54:00Z");
const turnOf = (text: string): CloseMsg[] => [{ sender: "customer", text, created_at: "2026-12-19T04:07:49Z" }, ...m25581.slice(1)];

t("off は空（25581 は前からの3本を on にしても空＝根本①の形・印も書かない）", () => {
  const marks: Record<string, number> = {};
  eq(decidedTurnCloseLine({ messages: m25581, nowMs: NOW }, marks, {}), "", "全部 off");
  eq(decidedTurnCloseLine({ messages: m25581, nowMs: NOW }, marks, OLD_ON), "", "①②③ だけ on（④ off）");
  eq(Object.keys(marks), []);
});
t("on: 25581 に ④ の1行だけ（①②③ の文は出ない）・印 second_rank_decline_continue＝字数", () => {
  const marks: Record<string, number> = {};
  const s = decidedTurnCloseLine({ messages: m25581, nowMs: NOW }, marks, ALL_ON);
  eq(s, secondRankDeclineContinueText("スプランディッド難波"));
  eq(marks, { second_rank_decline_continue: s.length });
  eq(decidedTurnCloseLine({ messages: m25581, nowMs: NOW }, null, ONLY_NEW), s, "④ だけ on でも同じ");
});
t("申込の段の会話（postApply）でも当たる＝② と同じ（2番手で申込中は申込の段のことがある）", () => {
  eq(decidedTurnCloseLine({ messages: m25581, nowMs: NOW, postApply: true }, null, ONLY_NEW).includes(SECOND_RANK_DECLINE_HEAD), true);
});

// ═══ fa3c2889（② 検討します）の番が悪くならない ═══
t("② の番（12/14 の検討します）: ④ を on にしても ② の1行のまま（1文字も変わらない・④ の頭は出ない）", () => {
  const before = decidedTurnCloseLine({ messages: at1214, nowMs: NOW1214 }, null, OLD_ON);
  const after = decidedTurnCloseLine({ messages: at1214, nowMs: NOW1214 }, null, ALL_ON);
  eq(before.includes(SECOND_RANK_HEAD), true, "② が当たる");
  eq(after, before, "④ を on にしても同じ");
  eq(after.includes(SECOND_RANK_DECLINE_HEAD), false);
});
t("見送り＋引き続き＋検討します の番は ② だけ（同じ番に2行を出さない）", () => {
  const msgs = turnOf("ここはやめときます。空き待ちするか別の物件にするか検討します。引き続きよろしくお願いします");
  const s = decidedTurnCloseLine({ messages: msgs, nowMs: NOW }, null, ALL_ON);
  eq(s.includes(SECOND_RANK_HEAD), true, "② の頭");
  eq(s.includes(SECOND_RANK_DECLINE_HEAD), false, "④ の頭は無い");
});

// ═══ 5e6912d4・ec4d5990（それ以外の2番手は並行で別の物件も探す）を止めない ═══
t("それ以外の2番手の番（探す依頼・お礼と引き続き・物件の問い・見送りだけ）には何も足さない＝並行の探しはそのまま", () => {
  for (const text of ["他にも良いお部屋あれば送ってください", "ありがとうございます！引き続きよろしくお願いします", "ここはあいてますか？", "少し遠いのでやめときます", "ここは見送ります。引き続き探してください"]) {
    eq(decidedTurnCloseLine({ messages: turnOf(text), nowMs: NOW }, null, ALL_ON), "", text);
  }
});
t("1行は「この番の返信」だけを決める（並行の探しを止める指示ではない・申込を迫らない）", () => {
  const s = secondRankDeclineContinueText("スプランディッド難波");
  eq(s.includes("この番の返信では"), true);
  eq(s.includes("2番手の並行の探し（ec4d5990）を止める指示ではない"), true);
  eq(s.includes("申込を迫らない"), true);
});

// ═══ 名簿・つなぎの形 ═══
t("名簿: SECOND_RANK_DECLINE_CONTINUE は既定 off で載っている", () => {
  const row = STAGED_SWITCHES.find((x) => x.name === "SECOND_RANK_DECLINE_CONTINUE");
  eq(row?.defaultStage, { kind: "off" });
});
t("つなぎ: brain-core は触らない（decidedTurnCloseLine の既存の1行）・decided-turn-close では ② → ④ → ③ の順", () => {
  const lib = join(__dirname, "..");
  const core = readFileSync(join(lib, "brain-core.ts"), "utf8");
  eq(/second-rank-decline-continue|secondRankDeclineContinue/.test(core), false, "brain-core に名前が無い");
  eq((core.match(/decidedTurnCloseLine\(/g) ?? []).length, 1, "呼び出しは1つ");
  const dtc = readFileSync(join(lib, "decided-turn-close.ts"), "utf8");
  const a = dtc.indexOf("marks.second_rank_wait_close ="), b = dtc.indexOf("marks.second_rank_decline_continue ="), c = dtc.indexOf("marks.hold_new_arrival =");
  eq(a > 0 && b > a && c > b, true, "② → ④ → ③");
});

console.log(`\n${pass} OK / ${fail} NG`);
if (fail) process.exit(1);
