// app/lib/__tests__/tiers-area-plan.test.ts
// 2026-12-05 作業員D: 条件の段の area.plan を search-params の area_plan に届ける（TIERS_AREA_PLAN・既定 off）。
//   実物（名前は伏せる）: フォーム「京橋行きやすいエリア、東淀川なども」→ 列の要約「京橋行きやすいエリア・東淀川」では area_plan が作れない。
import { validTiersPlan, tiersPlanBody, tiersAreaPlanOn } from "../tiers-area-plan";
import { readArea } from "../condition-tiers";
import { customerAreaPlan } from "../area-want";
import { readRideAsks } from "../osaka-area-profile";

let passed = 0, failed = 0;
function t(name: string, ok: boolean, info?: unknown) {
  if (ok) { passed++; console.log("  ✓ " + name); } else { failed++; console.log("  ✗ " + name + (info !== undefined ? "  " + JSON.stringify(info).slice(0, 300) : "")); }
}

const ON = { PROPERTY_CONDITION_TIERS: "on" };
const FORM = "京橋行きやすいエリア、東淀川なども";
const COLUMN = "京橋行きやすいエリア・東淀川";

console.log("■ 実物: 段は読めて、列の言葉では作れない");
const tiers = readArea(FORM, ON);
t("段の plan がある（京橋へ15分・乗り換えなし＋東淀川区）", !!tiers.plan && tiers.plan.stations.length > 52 && tiers.plan.anchors.some((a) => a.station === "京橋"), tiers.plan?.stations.length);
t("段の plan に東淀川区の駅が入る", !!tiers.plan && ["上新庄", "淡路"].every((s) => tiers.plan!.stations.some((x) => x.station === s)));
t("列の言葉では area_plan が作れない（今の落ちる所）", customerAreaPlan(COLUMN, "", ON) === null);

console.log("■ 形の確かめ");
const roundTrip = JSON.parse(JSON.stringify(tiers.plan));
const v = validTiersPlan(roundTrip);
t("JSON を通った段の plan は使える", !!v && v.stations.length === tiers.plan!.stations.length && v.mode === "stations");
t("空・壊れた物は捨てる", validTiersPlan(null) === null && validTiersPlan({}) === null && validTiersPlan({ mode: "stations", stations: [], anchors: [] }) === null
  && validTiersPlan({ mode: "x", stations: [{ station: "京橋" }], anchors: [] }) === null && validTiersPlan({ mode: "stations", stations: [{ station: 1 }], anchors: [] }) === null);
t("大きすぎる物は捨てる", validTiersPlan({ mode: "stations", stations: Array.from({ length: 401 }, (_, i) => ({ station: "駅" + i })), anchors: [] }) === null);
t("lines の形は lines が要る", validTiersPlan({ mode: "lines", stations: [{ station: "梅田" }], anchors: [] }) === null
  && !!validTiersPlan({ mode: "lines", stations: [{ station: "梅田" }], anchors: [], lines: ["御堂筋線"] }));

console.log("■ search-params の本文の足し分");
const ct = { area: { raw: FORM, plan: roundTrip } };
t("off は何も足さない（今まで通り）", JSON.stringify(tiersPlanBody(ct, false)) === "{}");
const on = tiersPlanBody(ct, true);
t("on は段の plan と元の言葉を渡す", !!on.tiers_plan && on.tiers_area_raw === FORM);
t("段に plan が無ければ足さない", JSON.stringify(tiersPlanBody({ area: { raw: "梅田", plan: null } }, true)) === "{}" && JSON.stringify(tiersPlanBody(null, true)) === "{}");

console.log("■ スイッチ（既定 off）");
t("既定 off", tiersAreaPlanOn({}) === false);
t("on で on", tiersAreaPlanOn({ TIERS_AREA_PLAN: "on" }) === true);

// 2026-12-25 作業員W2（統括役 12/25 07:40「main で3本落ちている」・git bisect で落ち始めを特定・LLM 0・DB 0）:
//   落ち始めは 12/07 の 2d558917c（拡張 2.8.333・Cursor の側。竹内さんの依頼「お客さんから条件送られて整理するところで、駅一覧をまとめてDBに載せ、拡張はその整理済みから検索する（ずれ最少）」
//   ＝memory/brief_condition_area_stations_for_claude.md）。osaka-area-profile.readRideAsks の LINE_HUB_PAREN_RE が括弧の形をスイッチなしで先に読む
//   （線＝御堂筋線＋北大阪急行南北線・梅田から15分・17駅）。12/07 から本番はこの読み。
//   ① 「off は作らない」の前提は古い（12/07 から本番で読む）→ 12/05 の読みと 12/07 の読みが同じになる所（御堂筋の駅が入る・あびこ・高槻市は入らない）だけを off で確かめる。
//   ② 範囲そのもの（御堂筋線の駅だけか、梅田へ乗り換えなし15分の駅を全部の線でか）は割れていた:
//      12/05 の正解の束 ap05/ap28（作業員C が決め26「行きやすい＝乗り換え無し15分」を当てた読み・status ok で竹内さんには聞いていない・竹内さんの答え Q9 は ap27 の「出来れば〜も」だけ）は全部の線（福島・塚本・京橋も）。
//      12/07 の Cursor の試験（relative-area「括弧形15分＝駅を1つずつ・御堂筋系だけ」）は御堂筋だけ。→ 竹内さんに聞いた（下の答え）。
// 2026-12-25 竹内さんの答え（統括役の問い 73108794・08:25 ごろ「御堂筋線だけ・緑地公園も入れる」・KB 314dcf52）:
//   線を名指しした「（梅田乗り換えなし）の駅（15分前後まで）」はその線の駅だけ（北急の緑地公園も入れる・今の本番の17駅のまま・JR の福島・塚本・京橋には広げない）。
//   → 括弧なしの書き方（ap05/ap28 の実物「大阪駅、御堂筋梅田乗り換えなしの駅15分前後まで」）も同じ17駅にした（osaka-area-profile の namedLineBefore・作業員W2）。
//     12/05 の「御堂筋に絞らない」は作業員C の読みで竹内さんに聞いていなかった→この答えで上書き（正解の束 ap05/ap28 も直した）。名指しが無い・会社名＋駅名は今まで通り全部の線。
//   注（統括役の受け取り・竹内さんの言葉ではない）: 9ab19261（12/09「〇〇線沿線」は北大阪急行の緑地公園などを入れない）との違いは「乗り換えなし・◯分」の言い方で、
//     北急は御堂筋線に直通する（乗り換えが要らない）から入る、という読み。違うと分かれば直す。「沿線」の読みはこの直しで変えていない（RIDE_RE に当たらない）。
console.log("■ AREA_PLAN_MORE_FORMS と名指しした線（竹内さん 12/25・KB 314dcf52／竹内さんの答え Q9＝ap27 の「出来れば〜も」）");
{
  const AP05 = "大阪駅、御堂筋線（梅田乗り換えなし）の駅（15分前後まで）";
  const AP05_NOPAREN = "大阪駅、御堂筋梅田乗り換えなしの駅15分前後まで";
  const AP27 = "北新地にアクセスがいい（出来ればミナミも）";
  const prev = process.env.AREA_PLAN_MORE_FORMS;
  delete process.env.AREA_PLAN_MORE_FORMS;
  const off5 = readArea(AP05, ON).plan;
  const has = (p: typeof off5, xs: string[]) => !!p && xs.every((x) => p.stations.some((s) => s.station === x));
  const hasNone = (p: typeof off5, xs: string[]) => !!p && xs.every((x) => !p.stations.some((s) => s.station === x));
  const SAME = ["中津", "新大阪", "淀屋橋", "本町"], NEVER = ["あびこ", "高槻市"];
  const names = (p: typeof off5) => (p?.stations ?? []).map((s) => s.station).sort().join(" ");
  // 竹内さん 12/25（KB 314dcf52）: 御堂筋線の駅＋北急の緑地公園（今の本番の17駅）・ほかの線の乗り換えなしの駅（JR の福島・塚本・京橋）は入れない
  const MIDOSUJI = ["中津", "新大阪", "淀屋橋", "本町", "心斎橋", "なんば", "天王寺", "江坂", "緑地公園"], OTHER_LINES = ["福島", "塚本", "京橋", "あびこ", "高槻市"];
  t("off: 括弧の形は 12/07 の読み（スイッチなし）で作る＝梅田から15分・御堂筋の駅は入り、あびこ・高槻市は入らない",
    has(off5, SAME) && hasNone(off5, NEVER) && !!off5?.anchors.some((a) => a.station === "梅田"), off5?.stations.length);
  t("off: 括弧なしの形は今まで通り作らない（AREA_PLAN_MORE_FORMS の off）", readArea(AP05_NOPAREN, ON).plan === null);
  t("off: 地名＋も は今まで通り作らない", readArea(AP27, ON).plan === null);
  process.env.AREA_PLAN_MORE_FORMS = "on";
  const p5 = readArea(AP05, ON).plan;
  t("on: 括弧の形も同じになる所（御堂筋の駅が入り、あびこ・高槻市は入らない）", has(p5, SAME) && hasNone(p5, NEVER), p5?.stations.length);
  t("on: 竹内さん 12/25＝御堂筋線の駅だけ・北急の緑地公園も入る・今の本番の17駅（福島・塚本・京橋は入らない）・off の括弧の形と同じ",
    p5?.stations.length === 17 && has(p5, MIDOSUJI) && hasNone(p5, OTHER_LINES) && names(p5) === names(off5), p5?.stations.length);
  const np5 = readArea(AP05_NOPAREN, ON).plan;
  t("on: 括弧なしの形も同じ17駅（名指しした「御堂筋」に絞る＝正解の束 ap05/ap28 の実物）", !!np5 && names(np5) === names(p5),
    { 括弧あり: p5?.stations.length, 括弧なし: np5?.stations.length });
  for (const v of ["大阪駅、御堂筋線梅田乗り換えなしの駅15分前後まで", "御堂筋 梅田乗り換えなし 15分", "御堂筋線で梅田乗り換えなし15分"]) {
    t(`on: 線の書き方が違っても同じ17駅（${v}）`, names(readArea(v, ON).plan) === names(p5), readArea(v, ON).plan?.stations.length);
  }
  // この直しで変えない形（名指しが無い・会社名＋駅名・駅名の終わりに「線」を足さない）
  const noLine = readArea("梅田乗り換えなしの駅15分前後まで", ON).plan;
  t("on: 線の名指しが無い「梅田乗り換えなし」は今まで通り全部の線（福島・塚本・京橋も入る）",
    has(noLine, ["福島", "塚本", "京橋", "中津", "緑地公園"]) && (noLine?.stations.length ?? 0) > 17, noLine?.stations.length);
  t("on: 会社名＋駅名（「阪急梅田」）は線の名指しにしない＝今まで通り全部の線", !!noLine && names(readArea("阪急梅田乗り換えなし15分", ON).plan) === names(noLine));
  t("on: 駅名の終わり（「千里中央」の中央）に「線」を足して線にしない", readRideAsks("千里中央梅田乗り換えなし15分").anchors.every((a) => !a.lines));
  const p27 = readArea(AP27, ON).plan;
  t("on: 北新地（梅田）へ15分＋ミナミの駅", has(p27, ["北新地", "大阪", "西九条", "京橋", "なんば", "心斎橋", "本町"]) && !has(p27, ["高槻市"]), p27?.stations.length);
  t("on: 足す言い方でない地名は今まで通り作らない", readArea("北新地にアクセスがいい・ミナミ", ON).plan === null);
  if (prev === undefined) delete process.env.AREA_PLAN_MORE_FORMS; else process.env.AREA_PLAN_MORE_FORMS = prev;
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
