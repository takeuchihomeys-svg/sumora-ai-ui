// 実行: npx tsx app/lib/__tests__/relation-meters-more.test.ts
// 2026-12-15 作業員W4（台帳 #878）: 関係の地図の ①進み ③温度 ⑤見込み（RELATION_MORE_LINE 既定 off・まだ配線しない）
//   お客様の文は本番の実物（会話 id の頭8字・名前の入っていない文だけ）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { progressMeterOf, temperatureMeterOf, prospectMeterOf, relationMoreLine, relationMoreWireOf, relationMoreOn, relationMoreFromTurn, RELATION_MORE_MARK } from "../relation-meters-more";
import { readCustomerMind } from "../customer-reaction-predict";
import { MAIN_ROUTE } from "../apply-route-map";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, note = "") { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${note}`); } }

console.log("スイッチ");
t("既定 off", relationMoreOn({}) === false);
t("=on で on", relationMoreOn({ RELATION_MORE_LINE: "on" }) === true);
t("off は数えもしない＝空・印なし", (() => { const m: Record<string, number> = {}; const s = relationMoreWireOf({ on: false, progress: { node: "viewed" }, temperature: { applyLevel: "hot" }, prospect: { target: { tier: "viewed", reason: "内覧済み" } } }, m); return s === "" && !(RELATION_MORE_MARK in m); })());

console.log("①進み");
{
  const p = progressMeterOf({ node: "viewed" })!;
  t("内覧済みは本線 9/11 駅・申込まで残り2駅", p.step === 9 && p.total === 11 && p.remaining === 2, JSON.stringify(p));
  t("申込の手続き中は残り0", progressMeterOf({ node: "applying" })!.remaining === 0);
  t("問い合わせは1駅目", progressMeterOf({ node: "inquiry" })!.step === 1);
  t("本線の外（成約）は step なし", progressMeterOf({ node: "won" })!.step === null);
  t("分かれ道の名前を添える", progressMeterOf({ node: "proposing", branch: "brought_property" })!.branch?.name === "他社物件の持ち込み");
  t("駅が無ければ null", progressMeterOf({ node: null }) === null);
  t("本線の駅の数は地図の MAIN_ROUTE から（手で書かない）", MAIN_ROUTE.indexOf("applying") + 1 === progressMeterOf({ node: "hearing" })!.total);
}

console.log("③温度");
{
  // 実物 2cc8695b（内覧の予定に物件を足したい番）
  const msgs = [
    { sender: "staff", text: "12/10（木）16:00でご案内させて頂きます！！", createdAt: "2026-12-08T09:00:00Z" },
    { sender: "customer", text: "プレサンスとlideaの物件も見に行けたら行きたいです🙇‍♂️", createdAt: "2026-12-09T03:00:00Z" },
  ];
  const mind = readCustomerMind(msgs);
  const tm = temperatureMeterOf({ mind, applyLevel: "warm", flowKinds: ["sent_reacted"] })!;
  t("readCustomerMind の温度をそのまま使う", !!mind && tm.temperature === mind.temperature, JSON.stringify(tm));
  t("申込の近さ・流れの合図を日本語で並べる", tm.applyLevel === "warm" && tm.signals[0] === "送った物件に反応あり");
  t("材料が1つも無ければ null", temperatureMeterOf({ mind: null, applyLevel: null, flowKinds: [] }) === null);
  t("合図の重なりは1つ", temperatureMeterOf({ flowKinds: ["slower", "slower"] })!.signals.length === 1);
}

console.log("⑤見込み");
t("🌟の段（内覧済み＝最優先 1）", (() => { const s = prospectMeterOf({ target: { tier: "viewed", reason: "内覧済み（12/10）" } })!; return s.label === "内覧済み" && s.rank === 1; })());
t("外す合図（追客3回無視）を添える", prospectMeterOf({ target: { tier: "engaged", reason: "物件検索中" }, hotDrop: { drop: true, reason: "追客3回無視" } })!.drop?.reason === "追客3回無視");
t("外さない合図は出さない", prospectMeterOf({ target: { tier: "new", reason: "新規" }, hotDrop: { drop: false, reason: null } })!.drop === null);
t("段も外す合図も無ければ null", prospectMeterOf({ target: null, hotDrop: null }) === null);

console.log("事実の1行");
{
  const m: Record<string, number> = {};
  const line = relationMoreWireOf({ on: true, progress: { node: "viewed" }, temperature: { mind: { temperature: "高", tempWhy: ["内覧の希望"] }, applyLevel: "hot", flowKinds: [] }, prospect: { target: { tier: "viewed", reason: "内覧済み" } } }, m);
  t("3つが1行に並ぶ", line.startsWith("【関係の地図（事実だけ）】") && line.includes("進み: 内覧後") && line.includes("申込まで残り2駅") && line.includes("申込の近さ 高") && line.includes("🌟内覧済み"), line);
  t("何をせよとは書かない（命令・誘いの語が無い）", !/してください|すべき|しましょう|誘う|送る事/.test(line), line);
  t("印は行の字数", m[RELATION_MORE_MARK] === line.length);
  t("どれも無ければ空", relationMoreLine(null, null, null) === "");
  t("1つだけでも出す（見込みだけ）", relationMoreLine(null, null, prospectMeterOf({ hotDrop: { drop: true, reason: "30日無言" } })) === "【関係の地図（事実だけ）】見込み: 🌟の段なし・外す合図 30日無言");
}

console.log("番ごとの組み立て");
{
  const now = Date.parse("2026-12-12T03:00:00Z");
  const msgs = [
    { sender: "staff", text: "12/10（木）16:00でご案内させて頂きます！！", createdAt: "2026-12-08T09:00:00Z" },
    { sender: "customer", text: "プレサンスとlideaの物件も見に行けたら行きたいです🙇‍♂️", createdAt: "2026-12-09T03:00:00Z" },
    { sender: "staff", text: "本日はご内覧頂きありがとうございました！！", createdAt: "2026-12-10T09:00:00Z" },
    { sender: "customer", text: "ありがとうございました！前向きに考えます", createdAt: "2026-12-11T03:00:00Z" },
  ];
  const m: Record<string, number> = {};
  const line = relationMoreFromTurn({ node: "viewed", msgs, applyLevel: "warm", viewedAt: "2026-12-10T09:00:00Z", aixLogs: [], status: "property_search", nowMs: now }, m);
  t("内覧後のお礼があれば見込みは🌟内覧済み", line.includes("🌟内覧済み"), line);
  t("進み・温度も並ぶ・印", line.includes("進み: 内覧後") && line.includes("申込の近さ 中") && m[RELATION_MORE_MARK] === line.length, line);
  const ign = relationMoreFromTurn({ node: "proposing", msgs: msgs.slice(0, 2), applyLevel: null, viewedAt: null, status: "property_search", nowMs: now,
    aixLogs: [{ aix_type: "property_send", sent_at: "2026-12-09T10:00:00Z" }, { aix_type: "property_recommendation", sent_at: "2026-12-10T10:00:00Z" }, { aix_type: "property_send", sent_at: "2026-12-11T10:00:00Z" }, { aix_type: "estimate_sheet", sent_at: "2026-12-11T11:00:00Z" }] }, null);
  t("最後の追客から3日たっていなければ外す合図は出ない", !ign.includes("外す合図") , ign);
  const ign2 = relationMoreFromTurn({ node: "proposing", msgs: msgs.slice(0, 2), applyLevel: null, viewedAt: null, status: "property_search", nowMs: Date.parse("2026-12-16T03:00:00Z"),
    aixLogs: [{ aix_type: "property_send", sent_at: "2026-12-09T10:00:00Z" }, { aix_type: "property_recommendation", sent_at: "2026-12-10T10:00:00Z" }, { aix_type: "property_send", sent_at: "2026-12-11T10:00:00Z" }] }, null);
  t("最後の追客から3日たてば外す合図が出る", ign2.includes("外す合図 追客"), ign2);
  t("内覧の記録が無ければ🌟の段は作らない（新規・物件検索中は朝の計算に任せる）", !ign2.includes("🌟新規") && !ign2.includes("🌟物件検索中"), ign2);
}

console.log("構造");
{
  const ss = readFileSync(join(__dirname, "..", "switch-stage.ts"), "utf8");
  t("スイッチの名簿に既定 off", /name: "RELATION_MORE_LINE", defaultStage: \{ kind: "off" \}/.test(ss));
  const bc = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8");
  const hit = bc.split(/\r?\n/).filter((l) => l.includes("relation-meters-more"));
  t("brain-core は relation-wire の呼び出しの中の既存の2行だけ（行は増やさない）", hit.length === 2 && hit.some((l) => l.includes("if (!want.length && !moreOn) return null;")) && hit.some((l) => l.includes("w.focusLine = [w.focusLine, ml]")));
  t("off の時は計算しない（moreOn の時だけ呼ぶ）", hit.some((l) => /if \(moreOn\) \{ const ml = /.test(l)));
}

console.log(`\n${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
