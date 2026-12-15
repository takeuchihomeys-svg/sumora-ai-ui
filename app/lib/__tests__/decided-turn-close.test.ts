// npx tsx app/lib/__tests__/decided-turn-close.test.ts
// 竹内さんの決め 12/15 の2つ（216ef0bb・fa3c2889）を材料の1行にする部品の試験。実物（58ae93f3・a3cc571e・名前は伏せた）をそのまま使う。
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  decidedTurnCloseLine, checkPartialAckTurn, partialVacancyReportOf, secondRankWaitTurn, secondRankConsiderTurnText,
  appliedRoomNameOf, splitTurn, PARTIAL_ACK_HEAD, SECOND_RANK_HEAD, allUnavailableReportOf, type CloseMsg,
} from "../decided-turn-close";
import {
  unavailableAckClose, decidedAckKeepsSentence, DECIDED_ACK_CHECK_LINE, DECIDED_ACK_PICKUP_LINE,
  UNAVAILABLE_ACK_WEDO, UNAVAILABLE_ACK_DIRECTION, UNAVAILABLE_ACK_FORBID,
} from "../unavailable-ack";

let pass = 0, fail = 0;
function t(name: string, fn: () => void) {
  try { fn(); pass++; console.log(`ok - ${name}`); } catch (e) { fail++; console.log(`NG - ${name}: ${e instanceof Error ? e.message : e}`); }
}
function eq<T>(a: T, b: T, msg = "") { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${msg} got ${JSON.stringify(a)} want ${JSON.stringify(b)}`); }
const ON = { CHECK_PARTIAL_ACK_CLOSE: "on", SECOND_RANK_WAIT_CLOSE: "on" };
const OFF = {};

// ── 実物 58ae93f3（12/09 UTC・新しい順） ──
const NOW1 = Date.parse("2026-12-09T04:23:30Z");
const c58: CloseMsg[] = [
  { sender: "customer", text: "ありがとうございます😭", created_at: "2026-12-09T04:23:04Z" },
  { sender: "staff", text: "〇〇さん お送り頂きましたエステムプラザ梅田・中崎町IIIツインマークスサウスレジデンス確認させていただきましたが、現在1Kのお部屋のみ募集中となります！！", created_at: "2026-12-09T04:18:29Z" },
  { sender: "customer", text: "サウスのほうのリビング8畳の部屋で", created_at: "2026-12-09T03:56:41Z" },
  { sender: "customer", text: "これも空いてないですかね😭", created_at: "2026-12-09T03:56:03Z" },
  { sender: "staff", text: "〇〇さんお送り頂きましたシティエール東梅田につきまして募集状況確認させて頂きましたところ、現在募集に出ていないお部屋となっております！！", created_at: "2026-12-09T03:24:48Z" },
];
// ── 実物 a3cc571e（12/14 UTC・新しい順） ──
const NOW2 = Date.parse("2026-12-14T08:54:00Z");
const a3c: CloseMsg[] = [
  { sender: "customer", text: "お疲れ様です ちょっと盲点だったんですが KDXに引っ越すと今会社からもらってる桜川からの交通費七千円強がもらえなくなるので スプランディットと比べると実質月1万円くらい差が出る状況です なのでスプランディットは2番手のまま申し込みで問題ないんですが KDXにこのまま申し込むか 最悪の場合時期後ろに伸ばして スプランディット空き待ちするか その場合ラムール空いてれば内覧するかなど検討します。 上記理由により いったんスプランディットダメな場合KDX見送る可能性あるので KDX申し込む場合はまたお伝えします", created_at: "2026-12-14T08:53:25Z" },
  { sender: "staff", text: "〇〇さん お世話になっております！！ かしこまりました！！ スプランディッド難波2番手にてお申し込みさせていただきます！！ ＫＤＸレジデンス難波はただいま706号室と802号室の2部屋が募集中となります！！", created_at: "2026-12-12T07:22:08Z" },
  { sender: "staff", text: "[画像]", created_at: "2026-12-12T07:22:07Z" },
  { sender: "customer", text: "KDXはもう少し後でも間に合うとのことだったので スプランディット2番手で申し込みだけお願いしたいです", created_at: "2026-12-12T05:02:44Z" },
];

// ═══ off は空（1文字も変わらない） ═══
t("off: 2つとも空・印も書かない", () => {
  const marks: Record<string, number> = {};
  eq(decidedTurnCloseLine({ messages: c58, nowMs: NOW1 }, marks, OFF), "");
  eq(decidedTurnCloseLine({ messages: a3c, nowMs: NOW2 }, marks, OFF), "");
  eq(Object.keys(marks).length, 0);
});

// ═══ ① 58ae93f3 ═══
t("① 実物 58ae93f3: 一部募集中の報告の後のお礼で1行（都度確認＋引き続きピックアップ・新着の約束だけにしない）", () => {
  const marks: Record<string, number> = {};
  const s = decidedTurnCloseLine({ messages: c58, nowMs: NOW1 }, marks, ON);
  if (!s.includes(PARTIAL_ACK_HEAD)) throw new Error(s);
  if (!/都度確認/.test(s) || !/引き続き[^。]*ピックアップ/.test(s)) throw new Error("締めの2つが無い");
  if (!/新着でお送り」の約束だけ/.test(s)) throw new Error("禁止の形が無い");
  if (!/「新着が出次第お送り」の約束も締めに足さない/.test(s)) throw new Error("新着の約束を足す形の禁止が無い（12/16 q637）");
  if (s.includes(SECOND_RANK_HEAD)) throw new Error("②が混ざった");
  if (!marks.check_partial_ack_close) throw new Error("印が無い");
});
t("① 全部募集なし（シティエールの報告だけ）の後のお礼も当てる（12/15 夕 竹内さんの答え 357b2fb6）", () => {
  eq(partialVacancyReportOf(c58[4].text), false);
  eq(allUnavailableReportOf(c58[4].text), true);
  const msgs: CloseMsg[] = [{ sender: "customer", text: "ありがとうございます", created_at: "2026-12-09T03:30:00Z" }, c58[4]];
  eq(checkPartialAckTurn({ messages: msgs, nowMs: NOW1 }), true);
});
t("① 確認の報告の形でない『募集終了』（物件の紹介の中の一言）は当てない", () => {
  eq(allUnavailableReportOf("こちらのお部屋は募集終了となりました"), false);
});
t("① 1つの声: on では書き手の側（unavailableAckClose）とブレインの1行が同じ締めで、10/16 の『受け＋何卒で閉じる・新着の約束の言い直し禁止』を出さない", () => {
  const on = unavailableAckClose(ON), off = unavailableAckClose(OFF);
  eq(on.decided, true); eq(off.decided, false);
  for (const x of [on.direction, on.weDo, on.followUp]) {
    if (!x.includes("都度確認") || !/引き続き[^。]*ピックアップ/.test(x)) throw new Error("締めの2つが無い: " + x);
  }
  for (const x of [on.direction, on.forbid, on.followUp]) {
    if (/何卒で(?:短く)?閉じる|新着の約束の言い直し|確認の約束・結果の繰り返しを書かず/.test(x)) throw new Error("10/16 の指示が残った: " + x);
  }
  if (!on.vacancyBanTail.includes(DECIDED_ACK_CHECK_LINE) || !on.pickupBanTail.includes(DECIDED_ACK_PICKUP_LINE)) throw new Error("再宣言の禁止の但し書きが無い");
  const brain = decidedTurnCloseLine({ messages: c58, nowMs: NOW1 }, null, ON);
  if (!brain.includes(DECIDED_ACK_CHECK_LINE) || !brain.includes(DECIDED_ACK_PICKUP_LINE)) throw new Error("ブレインの1行が書き手と違う");
});
t("① off は 10/16 の形のまま（今の定数と1文字も変わらない）", () => {
  const off = unavailableAckClose(OFF);
  eq(off.weDo, UNAVAILABLE_ACK_WEDO); eq(off.direction, UNAVAILABLE_ACK_DIRECTION); eq(off.forbid, UNAVAILABLE_ACK_FORBID);
  eq(off.vacancyBanTail + off.pickupBanTail, "");
});
t("① 出口の門: 決めの締めの文だけを守る（ほかの確認の宣言は守らない）", () => {
  eq(decidedAckKeepsSentence("お送り頂きましたお部屋の募集状況は都度確認させて頂きます！！"), true);
  eq(decidedAckKeepsSentence("引き続き〇〇さんにオススメできるお部屋もピックアップさせて頂きます！！"), true);
  eq(decidedAckKeepsSentence("改めて募集状況を確認しご連絡させて頂きます！！"), false);
});
t("構造: generate-reply はこの番の指示を unavailableAckClose() だけから出す（10/16 の定数を直に使わない・出口の守りもつないだ）", () => {
  const src = readFileSync(join(__dirname, "..", "..", "api", "generate-reply", "route.ts"), "utf8");
  if (/UNAVAILABLE_ACK_(?:WEDO|DIRECTION|FORBID)\b/.test(src)) throw new Error("10/16 の定数を直に使っている");
  const n = (src.match(/unavailableAckClose\(\)/g) ?? []).length;
  if (n < 7) throw new Error("unavailableAckClose() の呼び出しが " + n);
  if (!/decidedAckKeepsSentence\(s\) && isAckOnlyTurn\(customerMsgUnits\)/.test(src)) throw new Error("出口の守りが無い");
});
t("① 一部募集中の言い方の幅（〜だけ空き・別の間取りは募集中）", () => {
  eq(partialVacancyReportOf("確認させて頂きましたところ、ご希望の2階は埋まっており、5階のお部屋だけ空きがございます！！"), true);
  eq(partialVacancyReportOf("管理会社に確認致しました。お送り頂いたお部屋は申込が入っておりますが、別の間取りは募集中となります！！"), true);
  eq(partialVacancyReportOf("1Kのお部屋のみ募集中です"), false, "確認の報告でない（物件の紹介）");
  eq(partialVacancyReportOf("確認させて頂きましたところ、現在募集中となります！！"), false, "空いている報告");
});
t("① お礼だけでない番（問い・条件）は当てない", () => {
  const ask: CloseMsg[] = [{ sender: "customer", text: "1Kのお部屋の家賃はいくらですか？", created_at: "2026-12-09T04:23:04Z" }, ...c58.slice(1)];
  eq(checkPartialAckTurn({ messages: ask, nowMs: NOW1 }), false);
});
t("① 報告と今の番の間にこちらの別の中身があれば当てない（直前の報告ではない）", () => {
  const mid: CloseMsg[] = [c58[0], { sender: "staff", text: "🌟プレジオ難波 1204号室 1件新着で募集に出ました！！", created_at: "2026-12-09T04:20:00Z" }, ...c58.slice(1)];
  eq(checkPartialAckTurn({ messages: mid, nowMs: NOW1 }), false);
});
t("① 画像だけの通は飛ばして直前の報告を読む", () => {
  const img: CloseMsg[] = [c58[0], { sender: "staff", text: "[画像]", created_at: "2026-12-09T04:19:00Z" }, ...c58.slice(1)];
  eq(checkPartialAckTurn({ messages: img, nowMs: NOW1 }), true);
});
t("① 72時間を過ぎた報告・申込以降・画像の番は当てない", () => {
  eq(checkPartialAckTurn({ messages: c58, nowMs: NOW1 + 73 * 3600_000 }), false);
  eq(checkPartialAckTurn({ messages: c58, nowMs: NOW1, postApply: true }), false);
  eq(checkPartialAckTurn({ messages: c58, nowMs: NOW1, hasImage: true }), false);
});

// ═══ ② a3cc571e ═══
t("② 実物 a3cc571e: 2番手で申込中の「検討します」で1行（毎日確認＋すぐ連絡・ピックアップの約束を付けない）", () => {
  const marks: Record<string, number> = {};
  const s = decidedTurnCloseLine({ messages: a3c, nowMs: NOW2 }, marks, ON);
  if (!s.includes(SECOND_RANK_HEAD)) throw new Error(s);
  if (!s.includes("「スプランディッド難波」")) throw new Error("申込中のお部屋の名前が無い: " + s);
  if (!/毎日確認/.test(s) || !/すぐにご連絡/.test(s)) throw new Error("約束が無い");
  if (!/ピックアップしてお送りする約束を付けない/.test(s)) throw new Error("ピックアップを外す指示が無い");
  if (!/ec4d5990/.test(s)) throw new Error("古い決め（並行の探し）を読める形にしていない");
  if (s.includes(PARTIAL_ACK_HEAD)) throw new Error("①が混ざった");
  if (!marks.second_rank_wait_close) throw new Error("印が無い");
});
t("② 番手の案内だけ（まだ申込んでいない）は当てない", () => {
  const offered: CloseMsg[] = [a3c[0], { sender: "staff", text: "確認させて頂きましたところ先に申込が入っておりますが、2番手でのお申込みが可能です！！", created_at: "2026-12-12T07:22:08Z" }];
  eq(secondRankWaitTurn({ messages: offered, nowMs: NOW2 }).hit, false);
});
t("② 繰り上がった・取れた（終わり）の後は当てない", () => {
  const ended: CloseMsg[] = [a3c[0], { sender: "staff", text: "1番手の方が審査通過となりましたので、2番手のお申込みはキャンセルとなっております！！", created_at: "2026-12-13T07:22:08Z" }, ...a3c.slice(1)];
  eq(secondRankWaitTurn({ messages: ended, nowMs: NOW2 }).hit, false);
});
t("② お客様の発言の見分け（検討＋空き待ち・別の物件／探す依頼・取り下げは外す）", () => {
  eq(secondRankConsiderTurnText("空き待ちするか別の物件にするか検討します"), true);
  eq(secondRankConsiderTurnText("時期を後ろにずらすか少し考えます"), true);
  eq(secondRankConsiderTurnText("検討します"), false, "分かれ道の語が無い");
  eq(secondRankConsiderTurnText("別の物件も検討したいので探してください"), false, "探す依頼");
  eq(secondRankConsiderTurnText("2番手の申込はキャンセルして別の物件にするか検討します"), false, "取り下げ");
});
t("② 60日より前の番手の文は読まない", () => {
  eq(secondRankWaitTurn({ messages: a3c, nowMs: NOW2 + 61 * 86_400_000 }).hit, false);
});
t("② 申込中のお部屋の名前（取れなければ null）", () => {
  eq(appliedRoomNameOf(a3c[1].text), "スプランディッド難波");
  eq(appliedRoomNameOf("2番手にてお申し込みさせていただきます！！"), null);
});

// ═══ 構造 ═══
t("splitTurn: 先頭の連続するお客様の通だけが今の番・こちらの通は画像を飛ばして新しい順", () => {
  const r = splitTurn(a3c);
  eq(r.customerText.startsWith("お疲れ様です"), true);
  eq(r.staffBefore.length, 1);
});
t("switch-stage の名簿に2つとも既定 off で載っている", () => {
  const src = readFileSync(join(__dirname, "..", "switch-stage.ts"), "utf8");
  for (const n of ["CHECK_PARTIAL_ACK_CLOSE", "SECOND_RANK_WAIT_CLOSE"]) {
    if (!new RegExp(`name: "${n}", defaultStage: \\{ kind: "off" \\}`).test(src)) throw new Error(`${n} が名簿に無い`);
  }
});
t("brain-core: 行を足さず既存の1行の末尾につないでいる（呼ぶのは1か所・customerStateBlockText に足す）", () => {
  const src = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8");
  const lines = src.split("\n").filter((l) => l.includes("decided-turn-close"));
  eq(lines.length, 1, "呼ぶ行の数");
  if (!/customerStateBlockText \+= \(await import\("@\/app\/lib\/decided-turn-close"\)\)\.decidedTurnCloseLine\(/.test(lines[0])) throw new Error(lines[0].slice(0, 200));
  if (!lines[0].trimStart().startsWith("await (async () => { if (!brainLedger.facts.estimatePromisedUnfulfilled)")) throw new Error("既存の行の末尾でない");
});
t("自己点検: 悪い入力（お礼でなく報告もない・空の会話）は空", () => {
  eq(decidedTurnCloseLine({ messages: [] }, null, ON), "");
  eq(decidedTurnCloseLine({ messages: [{ sender: "staff", text: "[画像]", created_at: "2026-12-09T00:00:00Z" }] }, null, ON), "");
});

console.log(`\n${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
