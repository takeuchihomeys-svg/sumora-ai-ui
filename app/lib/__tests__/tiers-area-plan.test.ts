// app/lib/__tests__/tiers-area-plan.test.ts
// 2026-12-05 作業員D: 条件の段の area.plan を search-params の area_plan に届ける（TIERS_AREA_PLAN・既定 off）。
//   実物（名前は伏せる）: フォーム「京橋行きやすいエリア、東淀川なども」→ 列の要約「京橋行きやすいエリア・東淀川」では area_plan が作れない。
import { validTiersPlan, tiersPlanBody, tiersAreaPlanOn } from "../tiers-area-plan";
import { readArea } from "../condition-tiers";
import { customerAreaPlan } from "../area-want";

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
//   ② 範囲そのもの（御堂筋線の駅だけか、梅田へ乗り換えなし15分の駅を全部の線でか）は割れている:
//      12/05 の正解の束 ap05/ap28（作業員C が決め26「行きやすい＝乗り換え無し15分」を当てた読み・status ok で竹内さんには聞いていない・竹内さんの答え Q9 は ap27 の「出来れば〜も」だけ）は全部の線（福島・塚本・京橋も）。
//      12/07 の Cursor の試験（relative-area「括弧形15分＝駅を1つずつ・御堂筋系だけ」）は御堂筋だけ。KB fbedd55b（10/02 竹内さん「分数もしていあればその駅を選択できる」）も
//      9ab19261（12/09 竹内さんの決定「〇〇線沿線」は北大阪急行の緑地公園などを入れない）もこの形を名指ししない。
//   → 竹内さんの決め待ち（統括役へ 12/25）。下の［決め待ち］の2本は答えが出るまで落ちたままにする（推測で埋めない）。答えが (御堂筋だけ) なら試験を直し、括弧なしの読み（on）を線に絞る。
//      (全部の線) なら LINE_HUB_PAREN_RE の線の絞りを外す（本番の答えが変わる＝決めがあるので入れてよい）。どちらでも「括弧なしの形も同じ」は残す
console.log("■ AREA_PLAN_MORE_FORMS（竹内さんの答え Q9＝ap27 の「出来れば〜も」・正解の束 ap05/ap28 は作業員C の読み）");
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
  t("off: 括弧の形は 12/07 の読み（スイッチなし）で作る＝梅田から15分・御堂筋の駅は入り、あびこ・高槻市は入らない",
    has(off5, SAME) && hasNone(off5, NEVER) && !!off5?.anchors.some((a) => a.station === "梅田"), off5?.stations.length);
  t("off: 括弧なしの形は今まで通り作らない（AREA_PLAN_MORE_FORMS の off）", readArea(AP05_NOPAREN, ON).plan === null);
  t("off: 地名＋も は今まで通り作らない", readArea(AP27, ON).plan === null);
  process.env.AREA_PLAN_MORE_FORMS = "on";
  const p5 = readArea(AP05, ON).plan;
  t("on: 括弧の形も同じになる所（御堂筋の駅が入り、あびこ・高槻市は入らない）", has(p5, SAME) && hasNone(p5, NEVER), p5?.stations.length);
  t("［決め待ち］on: 梅田へ乗り換えなし15分（御堂筋に絞らない・12/05 の正解の束 ap05）", has(p5, ["中津", "新大阪", "淀屋橋", "本町", "福島", "塚本", "京橋"]) && !has(p5, ["あびこ"]) && !has(p5, ["高槻市"]), p5?.stations.length);
  t("［決め待ち］on: 括弧なしの形も同じ", (readArea(AP05_NOPAREN, ON).plan?.stations.length ?? 0) === (p5?.stations.length ?? -1),
    { 括弧あり: p5?.stations.length, 括弧なし: readArea(AP05_NOPAREN, ON).plan?.stations.length });
  const p27 = readArea(AP27, ON).plan;
  t("on: 北新地（梅田）へ15分＋ミナミの駅", has(p27, ["北新地", "大阪", "西九条", "京橋", "なんば", "心斎橋", "本町"]) && !has(p27, ["高槻市"]), p27?.stations.length);
  t("on: 足す言い方でない地名は今まで通り作らない", readArea("北新地にアクセスがいい・ミナミ", ON).plan === null);
  if (prev === undefined) delete process.env.AREA_PLAN_MORE_FORMS; else process.env.AREA_PLAN_MORE_FORMS = prev;
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
