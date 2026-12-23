// 2026-12-23 W2（台帳 #1481）: 拡張の判定のサーバーの秒・近い番の意見の時間切れの日ごとの数え（ext-speed-daily.ts）
import assert from "node:assert/strict";
import { judgeSrvFromOneSend, judgeSrvFromApiWait, judgeSrvDaily, nearOpinionTimeoutDaily, extSpeedRows, extSpeedMorningLine } from "../ext-speed-daily";

let n = 0;
// 拡張 bulk-dl.js の実の形: "判定" + judgeMs + "s" + "(srv" + judgeSrvMs + "s)" + " 送り" …
assert.equal(judgeSrvFromOneSend("判定6.2s(srv5.6s) 送り1.0s"), 5600); n++;
assert.equal(judgeSrvFromOneSend("判定6.2s 送り1.0s"), null, "srv の無い古い版・失敗は数えない"); n++;
assert.equal(judgeSrvFromOneSend(null), null); n++;
// background.js の _apiWaitLine の実の形: name + " " + 秒 + "s " + 結果 + (srv ? " srv" + 秒 + "s" : "")・" | " でつなぐ
assert.deepEqual(judgeSrvFromApiWait("judge 6.2s ok srv5.6s | pending 3.1s ok | judge 9.0s timeout"), [5600], "時間切れの judge（srv 無し）と他の API は数えない"); n++;
assert.deepEqual(judgeSrvFromApiWait("customer 2.4s ok"), []); n++;

const rows = [
  { steps: [{ k: "dl:one_send_ms", d: "判定6.2s(srv5.0s) 送り1.0s" }, { k: "dl:one_send_ms", d: "判定7.0s(srv6.0s) 送り1.0s" }, { k: "dl:api_wait", d: "judge 7.1s ok srv6.0s" }] },
  { steps: [{ k: "dl:one_send_ms", d: "判定9.0s(srv8.0s) 送り1.0s" }, { k: "begin", d: "判定(srv99.0s)" }] },
  { steps: null },
];
const j = judgeSrvDaily(rows);
assert.equal(j.n, 3, "dl:one_send_ms の srv だけ（他の手の字は数えない）"); n++;
assert.equal(j.p50, 6000); n++;
assert.equal(j.max, 8000); n++;
assert.ok(j.p90 != null && j.p90 > 6000 && j.p90 <= 8000, "上位1割"); n++;
assert.equal(j.apiWaitN, 1); n++;

const near = nearOpinionTimeoutDaily(["timeout", "返信/promise_make:30:0.93|true", "-", null, undefined, "", "timeout"]);
assert.deepEqual(near, { total: 4, timeout: 2, share: 50 }, "nop の無い番は数えない・'-'（意見なし）は分母に入る"); n++;
assert.deepEqual(nearOpinionTimeoutDaily([]), { total: 0, timeout: 0, share: null }); n++;

const out = extSpeedRows(j, near);
assert.deepEqual(out.map((r) => r.metric), ["ext:judge_srv_ms", "ext:judge_srv_ms_p90", "brain:material_timeout:near_opinion"]); n++;
assert.equal(out[0].value, 6000); assert.equal(out[0].n, 3); assert.equal(out[2].value, 50); n++;
assert.deepEqual(extSpeedRows(judgeSrvDaily([]), nearOpinionTimeoutDaily([])), [], "数が無い日は行を作らない（0 と数えていないを混ぜない）"); n++;

const line = extSpeedMorningLine("2026-12-22", j, near, { judgeP50: 7000, nearShare: 20.6 });
assert.ok(line.includes("中央 6.0秒") && line.includes("前の日 7.0秒") && line.includes("50%") && line.includes("前の日 20.6%"), line); n++;
console.log(`ext-speed-daily: ${n} 通り OK`);
