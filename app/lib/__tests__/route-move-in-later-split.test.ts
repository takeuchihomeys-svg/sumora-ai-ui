// app/lib/__tests__/route-move-in-later-split.test.ts — #737 入居時期が先の次の一手を入居までの日数で2つに（竹内さんの決定 11/28・110日）
import assert from "node:assert/strict";
import { withMoveInLaterSplit, routeMoveInLaterSplitOn, moveInLaterNextOf, MOVE_IN_SEARCH_NOW_NEXT, MOVE_IN_TELL_WHEN_NEXT } from "../route-move-in-later-split";
import { MOVE_IN_SEARCH_NOW_DAYS } from "../time-map";
import { buildApplyRouteBrainText, type ApplyRouteLocation } from "../apply-route-map";

let pass = 0, fail = 0;
const t = (name: string, fn: () => void) => { try { fn(); pass++; console.log("  OK  " + name); } catch (e) { fail++; console.log("  NG  " + name + "\n      " + (e as Error).message); } };
const loc: ApplyRouteLocation = { node: "hearing", branch: "move_in_later", next: { label: "申込の時期を逆算して伝え、再開の時期を約束する", aix: [] } as ApplyRouteLocation["next"], wayBack: null, aim: ["関係をつなぐ"], evidence: [] } as ApplyRouteLocation;
const ar = { text: buildApplyRouteBrainText(loc), loc };

t("線は1か所（110日）", () => assert.equal(MOVE_IN_SEARCH_NOW_DAYS, 110));
t("既定 off", () => { assert.equal(routeMoveInLaterSplitOn({}), false); assert.equal(routeMoveInLaterSplitOn({ ROUTE_MOVE_IN_LATER_SPLIT: "on" }), true); });
t("off は同じ物", () => { const r = withMoveInLaterSplit(ar, false, 40); assert.equal(r.mark, 0); assert.equal(r.text, ar.text); });
t("竹内さんの番の日数で: 34〜108日は今から探す・112〜157日は時期の約束・分からないは今から探す", () => {
  for (const d of [34, 38, 41, 57, 61, 108, 110]) assert.equal(moveInLaterNextOf(d), MOVE_IN_SEARCH_NOW_NEXT, String(d));
  for (const d of [111, 112, 113, 157]) assert.equal(moveInLaterNextOf(d), MOVE_IN_TELL_WHEN_NEXT, String(d));
  assert.equal(moveInLaterNextOf(null), MOVE_IN_SEARCH_NOW_NEXT);
});
t("on: 今から探すは物件ピックアップした・時期の約束は AIX なし・印 1/2", () => {
  const a = withMoveInLaterSplit(ar, true, 40); assert.equal(a.mark, 1); assert.deepEqual(a.loc!.next!.aix, ["property_send"]); assert.match(a.text, /今から探してお送りする約束/);
  const b = withMoveInLaterSplit(ar, true, 150); assert.equal(b.mark, 2); assert.deepEqual(b.loc!.next!.aix, []); assert.match(b.text, /探し始める時期を約束/);
});
t("分かれ道が move_in_later でない時は替えない", () => {
  assert.equal(withMoveInLaterSplit({ text: "x", loc: { ...loc, branch: null } }, true, 40).mark, 0);
  assert.equal(withMoveInLaterSplit({ text: "", loc: null }, true, 40).mark, 0);
});
// 2026-12-15 作業員W1（#737 の穴・竹内さんの決め 12/07 9e1690b14）: 良い物件があれば早まってもよい→約110日より先でも今から探す／〇月までには期限＝今から探す
//   brain-core の呼び出しと同じ読み（resolveConditionMoveIn で日数・moveInEarlyOk で早まってもよい）を通す
import("../contact-promise").then(({ resolveConditionMoveIn, moveInEarlyOk, ymdStr }) => {
  const nowIso = "2026-12-15T03:00:00Z";
  const pick = (turn: string, field: string | null = null) => {
    const mvT = resolveConditionMoveIn(turn, { nowIso, setAtIso: nowIso }); const mv = mvT.kind === "future" ? mvT : resolveConditionMoveIn(field, { nowIso });
    const days = mv.kind === "future" ? Math.round((Date.parse(`${ymdStr(mv.start.ymd)}T00:00:00+09:00`) - Date.parse(nowIso)) / 86_400_000) : null;
    const early = moveInEarlyOk(turn) || moveInEarlyOk(field, { field: true });
    return { days, early, r: withMoveInLaterSplit(ar, true, days, early) };
  };
  t("「5月頃 良い物件があれば早めでも」: 約110日より先でも今から探す（印 1）", () => { const x = pick("5月頃 良い物件があれば早めでも"); assert.ok(x.days != null && x.days > MOVE_IN_SEARCH_NOW_DAYS, String(x.days)); assert.equal(x.early, true); assert.equal(x.r.mark, 1); assert.match(x.r.text, /今から探してお送りする約束/); });
  t("条件の欄「来年の4月ごろ、良いところが見つかり次第早まっても大丈夫」も今から探す", () => { const x = pick("よろしくお願いします", "来年の4月ごろ、良いところが見つかり次第早まっても大丈夫"); assert.equal(x.early, true); assert.equal(x.r.mark, 1); });
  t("「①【ご入居の時期】⇒2月までに」（12/07 の実物）: 期限＝日が分からない扱いで今から探す", () => { const x = pick("①【ご入居の時期】⇒2月までに"); assert.equal(x.days, null); assert.equal(x.r.mark, 1); });
  t("「5月までに」: 期限＝今から探す", () => { const x = pick("5月までに"); assert.equal(x.days, null); assert.equal(x.r.mark, 1); });
  t("早まってもよい旨の無い「5月頃」は今まで通り時期の約束（印 2）", () => { const x = pick("5月頃"); assert.equal(x.early, false); assert.equal(x.r.mark, 2); });
  t("「いい物件があれば教えて」（紹介の頼み・時期の語なし）は早まってもよいにしない（a3cc571e の誤りの型）", () => { assert.equal(moveInEarlyOk("いい物件があれば教えてください"), false); });
  t("既定の引数（earlyOk を渡さない）は今と同じ", () => { assert.equal(withMoveInLaterSplit(ar, true, 150).mark, 2); assert.equal(moveInLaterNextOf(150), MOVE_IN_TELL_WHEN_NEXT); assert.equal(moveInLaterNextOf(150, true), MOVE_IN_SEARCH_NOW_NEXT); });
  t("brain-core は行を足さず、既存の呼び出しに moveInEarlyOk を渡す", () => { const src = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "brain-core.ts"), "utf8"); assert.match(src, /ml\.withMoveInLaterSplit\(ar1, true, days, moveInEarlyOk\(unrepliedTurn\.text/); });
  console.log(`\n合計: ${pass}/${pass + fail}`); if (fail) process.exit(1);
});
