// app/lib/__tests__/line-along-through-run.test.ts — 「〇〇線沿線」に直通の別の線の駅を入れない（竹内さんの決め 12/09・LINE_ALONG_NO_THROUGH_RUN・作業員D）
// 実行: npx tsx app/lib/__tests__/line-along-through-run.test.ts
import { alongLineNames, stationsAlongLine, lineAlongNoThroughRunOn, throughRunKeepHint } from "../station-direct";
import { readAreaPhrases } from "../area-phrases";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };
const names = (xs: Array<{ station: string }>) => new Set(xs.map((x) => x.station));
const phraseStations = (text: string) => new Set(readAreaPhrases(text).filter((h) => h.kind === "line").flatMap((h) => h.stations));
const TOZAI_ONLY = ["北新地", "加島", "御幣島", "海老江", "新福島", "大阪天満宮", "大阪城北詰"];
const KATAMACHI = ["京橋", "鴫野", "放出", "住道", "野崎", "四条畷", "忍ケ丘"];

t("既定 off", !lineAlongNoThroughRunOn({}));

// 純関数
t("off: 学研都市線は片町線＋JR東西線（今まで通り）", JSON.stringify(alongLineNames("学研都市線", { noThroughRun: false })) === '["片町線","JR東西線"]');
t("on: 学研都市線は片町線だけ", JSON.stringify(alongLineNames("学研都市線", { noThroughRun: true })) === '["片町線"]');
t("on: 片町線も片町線だけ", JSON.stringify(alongLineNames("片町線", { noThroughRun: true })) === '["片町線"]');
t("on: 東西線と書けば東西線", JSON.stringify(alongLineNames("東西線", { noThroughRun: true })) === '["JR東西線"]');
t("on: 両方書けば両方", JSON.stringify(alongLineNames("学研都市線か東西線", { noThroughRun: true })) === '["片町線","JR東西線"]');
// 竹内さんの決め（12/09 その2）: 御堂筋線沿線も北大阪急行は外す・江坂より北の手がかりがあれば入れる
t("on: 御堂筋線は御堂筋線だけ（北大阪急行は直通の別の線）", JSON.stringify(alongLineNames("御堂筋線", { noThroughRun: true })) === '["大阪市高速軌道御堂筋線"]');
t("on: 文に江坂より北があれば北大阪急行も", alongLineNames("御堂筋線", { noThroughRun: true, contextText: "御堂筋線で江坂より北" }).includes("北大阪急行南北線"));
t("手がかりの語", throughRunKeepHint("北大阪急行南北線", "千里中央の方") === "千里中央" && throughRunKeepHint("北大阪急行南北線", "御堂筋線沿線") === null && throughRunKeepHint("JR東西線", "江坂より北") === null);
t("on: 北急と書けば北急", alongLineNames("北急", { noThroughRun: true }).includes("北大阪急行南北線"));
t("on: 会社名だけ（京阪）は会社の線を全部のまま", alongLineNames("京阪", { noThroughRun: true }).length === 3);

const on = names(stationsAlongLine("片町線", { prefs: ["大阪府"], noThroughRun: true }));
const off = names(stationsAlongLine("片町線", { prefs: ["大阪府"], noThroughRun: false }));
t("on: 片町線の駅は全部（京橋も片町線の駅）", KATAMACHI.every((s) => on.has(s)), [...on]);
t("on: JR東西線だけの駅は入らない", TOZAI_ONLY.every((s) => !on.has(s)), [...on]);
t("off: 今まで通り混ざる", off.has("北新地"));

// 実物（51bdf318 の顧客 c5622599 の desired_area）を、第一の段の読み（readAreaPhrases）で
const REAL = "忍ケ丘駅周辺(片町線沿線付近)・忍ケ丘駅周辺(片町線沿線)・都島区・大阪市旭区";
const prev = process.env.LINE_ALONG_NO_THROUGH_RUN;
process.env.LINE_ALONG_NO_THROUGH_RUN = "off";
const realOff = phraseStations(REAL);
process.env.LINE_ALONG_NO_THROUGH_RUN = "on";
const realOn = phraseStations(REAL);
t("実物 off: 北新地 等が混ざっている（直す前）", realOff.has("北新地") && realOff.has("加島"), [...realOff]);
t("実物 on: 片町線の駅が入る", ["忍ケ丘", "野崎", "住道", "放出", "鴫野", "四条畷"].every((s) => realOn.has(s)), [...realOn]);
t("実物 on: JR東西線だけの駅は入らない", TOZAI_ONLY.every((s) => !realOn.has(s)), [...realOn]);
// 竹内さんの決め（12/09 その2）の3つの試験
const KITAKYU = ["千里中央", "桃山台", "緑地公園", "箕面萱野", "箕面船場阪大前"];
const mido = phraseStations("御堂筋線沿線");
t("「御堂筋線沿線」→ 北大阪急行なし", mido.has("本町") && mido.has("江坂") && KITAKYU.every((s) => !mido.has(s)), [...mido]);
const north = phraseStations("御堂筋線沿線で江坂より北");
t("「御堂筋線で江坂より北」→ 北大阪急行あり", KITAKYU.every((s) => north.has(s)), [...north]);
const senri = phraseStations("御堂筋線沿線か千里中央あたり");
t("「御堂筋線沿線か千里中央あたり」→ あり", KITAKYU.every((s) => senri.has(s)), [...senri]);
const both = phraseStations("学研都市線沿線か東西線沿線");
t("両方書いた文: 両方の線の駅", both.has("住道") && both.has("北新地") && both.has("加島"), [...both]);
const prevMore = process.env.AREA_PLAN_MORE_FORMS; process.env.AREA_PLAN_MORE_FORMS = "on";
const q3 = phraseStations("学研都市線付近");
if (prevMore === undefined) delete process.env.AREA_PLAN_MORE_FORMS; else process.env.AREA_PLAN_MORE_FORMS = prevMore;
t("「学研都市線付近」（Q3 の読み・AREA_PLAN_MORE_FORMS on）も東西線の駅を入れない", q3.has("住道") && !q3.has("北新地"), [...q3]);
if (prev === undefined) delete process.env.LINE_ALONG_NO_THROUGH_RUN; else process.env.LINE_ALONG_NO_THROUGH_RUN = prev;

console.log(`line-along-through-run: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);

// 読みの行（ブレインに渡す・SEARCH_MODE_AREA_READING と同じ形）にも手がかりを書く（竹内さんの決め 12/09 その2）
import("../search-mode-area-reading").then(({ readAreaWording, areaReadingLine }) => {
  let p2 = 0, f2 = 0;
  const t2 = (n: string, ok: boolean, info?: unknown) => { if (ok) p2++; else { f2++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };
  const prevTR = process.env.LINE_ALONG_NO_THROUGH_RUN;
  process.env.LINE_ALONG_NO_THROUGH_RUN = "on";
  const a = areaReadingLine(readAreaWording("御堂筋線沿線"));
  t2("読み: 御堂筋線沿線 → 北大阪急行を入れない", /北大阪急行[^・]*駅を入れない/.test(a), a);
  const b = areaReadingLine(readAreaWording("御堂筋線沿線で江坂より北"));
  t2("読み: 江坂より北 → 手がかりで北大阪急行も", /手がかり「江坂より北」/.test(b) && /北大阪急行[^・]*駅でも探す/.test(b), b);
  const c = areaReadingLine(readAreaWording("御堂筋線沿線", ["できれば千里中央の方がいいです"]));
  t2("読み: 会話にだけ手がかり → 会話で決める", /会話に手がかり「千里中央」/.test(c), c);
  const d = areaReadingLine(readAreaWording("片町線沿線"));
  t2("読み: 片町線 → JR東西線を入れない", /JR東西線の駅を入れない|東西線の駅を入れない/.test(d), d);
  process.env.LINE_ALONG_NO_THROUGH_RUN = "off";
  t2("読み: off なら何も足さない", !/直通/.test(areaReadingLine(readAreaWording("御堂筋線沿線"))));
  if (prevTR === undefined) delete process.env.LINE_ALONG_NO_THROUGH_RUN; else process.env.LINE_ALONG_NO_THROUGH_RUN = prevTR;
  console.log(`line-along-through-run（読みの行）: ${p2} pass / ${f2} fail`);
  if (f2) process.exit(1);
});
