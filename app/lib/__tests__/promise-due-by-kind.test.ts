// 2026-11-25 作業員L（台帳 #664 の②）: 期限の言葉が無い約束の期限を種類ごとに（PROMISE_DUE_BY_KIND）
// 2026-12-02 作業員L 2代目: 退役（竹内さんの決め 12/02 #75「日付の言葉が無い約束は今のまま 72時間」）＝env を on にしても種類ごとに短くしない
import assert from "node:assert/strict";
import { promiseDeadlineMs, promiseDueByKindOn } from "../promise-drop-watch";

const at = Date.parse("2026-11-20T03:00:00Z"), H = 3_600_000;
const on = { PROMISE_DUE_BY_KIND: "on" };
assert.equal(promiseDueByKindOn({}), false, "既定 off");
assert.equal(promiseDueByKindOn(on), false, "退役＝on にしても off のまま");
assert.equal(promiseDeadlineMs("確認させて頂きます", at, "check", on).ms, at + 72 * H, "確認も72時間のまま");
assert.equal(promiseDeadlineMs("ピックアップさせて頂きます", at, "pickup", on).ms, at + 72 * H, "ピックアップも72時間のまま");
assert.equal(promiseDeadlineMs("明日確認させて頂きます", at, "check", on).by, "words", "期限の言葉があれば今まで通り");
console.log("promise-due-by-kind: ok（退役）");
