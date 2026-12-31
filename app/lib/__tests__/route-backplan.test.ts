// app/lib/__tests__/route-backplan.test.ts — 申込から逆算した計画（2026-11-25 作業員A・#745）
//   実行: npx tsx app/lib/__tests__/route-backplan.test.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { backplanOf, backplanLine, applyRouteBackplanOn, backplanRecOf, backplanWriterNote, backplanToWriterOn, backplanNextStoneOn, backplanNextStoneTail, type BackplanFacts } from "../route-backplan";
import { aheadOf, backplanPaceOf, goalNodeOf, pathToApplyOf, BACKPLAN_OUTLOOKS, BACKPLAN_VIEWING_WISH_RE, GOAL_PLANT } from "../route-backplan";
import { MAIN_ROUTE, type RouteNodeId } from "../apply-route-map";
import { STAY_MEDIAN_WON } from "../route-station-state";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`); } };
const base: BackplanFacts = { node: "proposing", focus: false, propertiesSent: 5, estimateSent: false, viewingScheduled: false, viewingDone: false, viewingWish: false, applyIntent: false, screeningConcern: false, moveInYmd: null, todayYmd: "2026-11-25" };
const p1 = backplanOf(base)!;
t("提案中・決め手なし: 太い道（気に入ったを飛ばして見積→内覧）", p1.path === "内覧あり" && p1.ahead.length === 3 && p1.ahead[0] === "estimate" && p1.ahead[1] === "viewing_arrange");
t("2手先へ仕込む一言（内覧）とゴール側の一言（見積か申込）", !!p1.plant && p1.plant.includes("内覧") && !!p1.goalPlant);
t("入居の時期が分からない時は聞く事に", p1.asks.some((a) => a.includes("入居の時期")) && p1.dates.length === 0);
const p2 = backplanOf({ ...base, node: "estimate", estimateSent: true, applyIntent: true })!;
t("見積・申込の意思・内覧の希望なし: 内覧なしの道は内覧の駅を飛ばす・ゴール側は申込の型", p2.path === "内覧なし" && !p2.ahead.some((n) => n.startsWith("viewing")) && p2.ahead[0] === "apply_prep" && !!p2.goalPlant && p2.goalPlant.includes("お申込"));
const p3 = backplanOf({ ...base, node: "estimate", estimateSent: true, applyIntent: true, viewingWish: true })!;
t("申込の意思でも内覧の希望があれば内覧あり", p3.path === "内覧あり");
const p4 = backplanOf({ ...base, moveInYmd: "2026-12-31" })!;
t("申込の目安: 入居の約1ヶ月前〜審査の2週間前の幅（KB 9b8dbfca・5bd1480b）", p4.applyBy === "2026-12-01〜2026-12-17" && backplanLine(p4).includes("目安"));
t("日付の目安: 申込・内覧・物件出し・解約の予告は聞く事", p4.dates.some((d) => d.startsWith("申込の目安")) && p4.dates.some((d) => d.startsWith("内覧の目安")) && p4.asks.some((a) => a.includes("解約の予告")));
t("申込以降・駅なしは null", backplanOf({ ...base, node: "applying" }) === null && backplanOf({ ...base, node: null }) === null);
const ln = backplanLine(p1);
t("1行: 道・要る物・この先・道はあなたが決める", ln.includes("道: 内覧あり") && ln.includes("物件が決まる") && ln.includes("この先") && ln.includes("あなたが決める") && backplanLine(null) === "");
t("既定 off", !applyRouteBackplanOn({}) && applyRouteBackplanOn({ APPLY_ROUTE_BACKPLAN: "on" }));
const rec = backplanRecOf(p4);
t("書き手への1行: 言い回しの型と期日の目安・押し付けない", backplanWriterNote(rec).includes("言い回しの型") && backplanWriterNote(rec).includes("期日の目安") && backplanWriterNote(rec).includes("押し付けない") && backplanWriterNote(null) === "");
t("書き手への渡しは既定 off", !backplanToWriterOn({}) && backplanToWriterOn({ BACKPLAN_TO_WRITER: "on" }));
const bc = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8");
t("配線: on の時だけ地図の文の後ろに・控えの行に登録", bc.includes("bl && bp.applyRouteBackplanOn()") && bc.includes("materialMarks.route_backplan") && bc.includes('key: "route_backplan"'));
const gr = readFileSync(join(__dirname, "..", "..", "api", "generate-reply", "route.ts"), "utf8");
t("配線: 書き手は BACKPLAN_TO_WRITER=on の時だけ", gr.includes("backplanToWriterOn() ? backplanWriterNote("));
t("次の石を束ねる: 既定 off・ラベルがあれば末尾の1つ・無ければ空", !backplanNextStoneOn({}) && backplanNextStoneOn({ BACKPLAN_NEXT_STONE: "on" }) && backplanNextStoneTail("初期費用の見積書・内覧の誘い").includes("次の石") && backplanNextStoneTail(null) === "");
{ const bc = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8"); t("配線: on の時だけ・印 backplan_next_stone・書き手へ渡した印 backplan_to_writer", bc.includes("bp.backplanNextStoneOn()") && bc.includes("materialMarks.backplan_next_stone = 1") && bc.includes("materialMarks.backplan_to_writer = 1")); }

// ─── 2026-12-26 作業員W2（#745）: 間に合い方（駅の日数）・ゴール側の駅の関数・内覧の希望の語。材料の1行は変えない ───
{
  const eq = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, k) => x === b[k]);
  t("申込準備までの太い道: 提案中・内覧あり＝見積→内覧の調整→内覧の予定→内覧済み→申込準備／内覧なし＝見積→申込準備",
    eq(pathToApplyOf("proposing", "内覧あり"), ["estimate", "viewing_arrange", "viewing_scheduled", "viewed", "apply_prep"]) && eq(pathToApplyOf("proposing", "内覧なし"), ["estimate", "apply_prep"]));
  // 構造: 申込準備の手前の本線の駅は、どちらの道でも同じ駅を2回通らずに申込準備で終わる（太い道の表が輪になったら止まる）
  const pre = MAIN_ROUTE.slice(0, MAIN_ROUTE.indexOf("apply_prep"));
  const bad: string[] = [];
  for (const n of pre) for (const p of ["内覧あり", "内覧なし"] as const) {
    const r = pathToApplyOf(n, p);
    if (!r.length || r[r.length - 1] !== "apply_prep" || new Set(r).size !== r.length || r.includes(n) || r.length > MAIN_ROUTE.length) bad.push(`${n}/${p}:${r.join(">")}`);
    if (r[0] !== aheadOf(n, p)[0]) bad.push(`${n}/${p}: 1手目が aheadOf と違う`);
  }
  t(`全部の駅×道で申込準備に届く・同じ駅を2回通らない・1手目は材料の この先 と同じ（${bad.join("／") || "なし"}）`, bad.length === 0);
  t("申込準備・申込・駅の外は道なし（悪い入力で回り続けない）", eq(pathToApplyOf("apply_prep", "内覧あり"), ["applying"]) && pathToApplyOf("applying", "内覧あり").length === 0 && pathToApplyOf("no_such" as RouteNodeId, "内覧あり").length === 0);

  // 駅の日数: 通る駅（今の駅を含む・申込準備は含まない）の STAY_MEDIAN_WON の中央を足す・表に無い駅は数だけ
  const legsA: RouteNodeId[] = ["proposing", "estimate", "viewing_arrange", "viewing_scheduled", "viewed"];
  const sumOf = (xs: RouteNodeId[]) => Math.round(xs.reduce((s, n) => s + (STAY_MEDIAN_WON[n]?.median ?? 0), 0) * 10) / 10;
  const pa = backplanPaceOf({ node: "proposing", path: "内覧あり", daysToMoveIn: null });
  t(`駅の日数: 提案中・内覧あり＝${legsA.join("→")} の中央の合計 ${sumOf(legsA)} 日・表に無い駅（内覧の調整）1つ`,
    eq(pa.legs, legsA) && pa.pathDays === sumOf(legsA) && pa.unknownLegs === legsA.filter((n) => !STAY_MEDIAN_WON[n]).length && pa.unknownLegs === 1);
  t("12/26 の表の値: 提案中・内覧あり 17.2 日（4＋8.2＋0.3＋4.7）・内覧なし 12.2 日（表が変わったらこの行を直す）", pa.pathDays === 17.2 && backplanPaceOf({ node: "proposing", path: "内覧なし", daysToMoveIn: null }).pathDays === 12.2);
  // 間に合い方の境目（P＝道の日数から作る・入居の30〜14日前が申込の幅）
  const P = pa.pathDays;
  const at = (d: number | null) => backplanPaceOf({ node: "proposing", path: "内覧あり", daysToMoveIn: d });
  t("期限なし: 入居の日が分からない（申込の幅も無い）", at(null).outlook === "期限なし" && at(null).applyIn === null);
  t("審査の内: 入居まで14日より短い（13日）・14日は審査の内ではない", at(13).outlook === "審査の内" && at(10).outlook === "審査の内" && at(14).outlook !== "審査の内");
  t("急ぐ: ふつうの進み方だと申込の幅の終わり（入居の14日前）より後", at(14 + Math.ceil(P) - 1).outlook === "急ぐ" && at(30).outlook === "急ぐ");
  t("ちょうど: 道の日数が申込の幅の中（終わりちょうど・始まりちょうど）", at(14 + Math.ceil(P)).outlook === "ちょうど" && at(30 + Math.floor(P)).outlook === "ちょうど" && at(45).outlook === "ちょうど");
  t("余裕: 道の日数が申込の幅の始まり（入居の30日前）より前", at(30 + Math.floor(P) + 1).outlook === "余裕" && at(90).outlook === "余裕");
  t("申込の幅: 入居の30〜14日前（今日から何日後）", at(45).applyIn?.from === 15 && at(45).applyIn?.to === 31);
  t("悪い入力: 負の日数・NaN は期限なし（審査の内と取り違えない）", at(-5).outlook === "期限なし" && at(-5).applyIn === null && at(Number.NaN).outlook === "期限なし");
  const outs = new Set<string>();
  for (const n of pre) for (const p of ["内覧あり", "内覧なし"] as const) for (const d of [null, 0, 13, 14, 20, 31, 45, 60, 120]) outs.add(backplanPaceOf({ node: n, path: p, daysToMoveIn: d }).outlook);
  t(`札は5つの内だけ（出た札: ${[...outs].join("・")}）`, [...outs].every((o) => (BACKPLAN_OUTLOOKS as readonly string[]).includes(o)) && outs.size === BACKPLAN_OUTLOOKS.length);

  // ゴール側の駅を関数に出しても backplanOf の動きは同じ（全部の駅×道の決め手で goalPlant が goalNodeOf の駅の型）
  const diffs: string[] = [];
  for (const n of MAIN_ROUTE) for (const applyIntent of [false, true]) for (const viewingWish of [false, true]) {
    const p = backplanOf({ ...base, node: n, applyIntent, viewingWish });
    if (!p) continue;
    const g = goalNodeOf(n, p.ahead);
    if ((g ? GOAL_PLANT[g] ?? null : null) !== p.goalPlant) diffs.push(`${n}/${p.path}`);
  }
  t(`ゴール側の駅: backplanOf の goalPlant と同じ選び方（違い: ${diffs.join("・") || "なし"}）`, diffs.length === 0);
  t("ゴール側の駅: 提案中・内覧あり＝見積／見積・内覧なし＝申込準備／問い合わせ（この先に無い）＝申込準備／申込＝なし",
    goalNodeOf("proposing", ["estimate", "viewing_arrange", "viewing_scheduled"]) === "estimate" && goalNodeOf("estimate", ["apply_prep"]) === "apply_prep" && goalNodeOf("inquiry", ["hearing", "pickup", "proposing"]) === "apply_prep" && goalNodeOf("applying", []) === null);

  // 内覧の希望の語は brain-core の配線と同じ（食い違ったら表の計画と材料の道がずれる）
  const m = bc.match(/viewingWish: custTexts\.some\(\(x\) => \/([^/]+)\/\.test\(x\)\)/);
  t(`内覧の希望の語: brain-core の逆算の配線と同じ（brain-core: ${m?.[1] ?? "見つからない"}）`, !!m && m[1] === BACKPLAN_VIEWING_WISH_RE.source && BACKPLAN_VIEWING_WISH_RE.test("内見できますか") && !BACKPLAN_VIEWING_WISH_RE.test("家賃はいくらですか"));

  // 材料の1行・書き手への1行・計画の欄は変えない（ブレインに渡る文は1文字も変わらない・q406 の前例: 出力の欄を足さない）
  const p4b = backplanOf({ ...base, moveInYmd: "2026-12-31" })!;
  const texts = [backplanLine(p1), backplanLine(p4b), backplanWriterNote(backplanRecOf(p4b))];
  t("材料と書き手の1行に間に合い方の札・駅の日数は入らない", texts.every((s) => !BACKPLAN_OUTLOOKS.some((o) => s.includes(o)) && !s.includes("駅の日数")));
  t("計画の欄は今までの9つのまま", eq(Object.keys(p1), ["path", "why", "needs", "ahead", "plant", "applyBy", "goalPlant", "dates", "asks"]));
  const gr2 = readFileSync(join(__dirname, "..", "..", "api", "generate-reply", "route.ts"), "utf8");
  t("配線: 間に合い方（backplanPaceOf）と表の組み直し（turn-backplan）は brain-core・書き手に入っていない（表の向きの欄だけ）",
    !bc.includes("backplanPaceOf") && !bc.includes("turn-backplan") && !gr2.includes("backplanPaceOf") && !gr2.includes("turn-backplan"));
}

console.log(`route-backplan: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
