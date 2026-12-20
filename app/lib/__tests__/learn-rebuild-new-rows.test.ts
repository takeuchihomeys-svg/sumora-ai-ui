// 2026-12-20 W2: 学びの束を新しい材料がある時だけ作り直す（learn-rebuild-new-rows.ts）
import assert from "node:assert/strict";
import { newRowsSinceIso, skipRebuildNoNewRows, supervisorThinkBundleUrl } from "../learn-rebuild-new-rows";
import { shouldPreserveLongCronBundle } from "../human-learn-profile-guard";

let n = 0;
// 基準の時刻: source_to が先・無ければ created_at
assert.equal(newRowsSinceIso({ source_to: "2026-12-18 04:51:53.106+00", created_at: "2026-12-18T15:00:00Z" }), "2026-12-18T04:51:53.106Z"); n++;
assert.equal(newRowsSinceIso({ source_to: null, created_at: "2026-12-18T15:00:00Z" }), "2026-12-18T15:00:00.000Z"); n++;
assert.equal(newRowsSinceIso(null), null); n++;
assert.equal(newRowsSinceIso({}), null); n++;

const base = { on: true, timeStale: true, hasBundle: true, forceFresh: false, newMotion: false, newAudit: false };
// 本番の実測の型（312行が9回）: 新しい行が無い → 作らない
assert.equal(skipRebuildNoNewRows(base), true); n++;
assert.equal(skipRebuildNoNewRows({ ...base, newMotion: true }), false, "動きの記録が増えたら作る"); n++;
assert.equal(skipRebuildNoNewRows({ ...base, newAudit: true }), false, "監査が増えたら作る"); n++;
assert.equal(skipRebuildNoNewRows({ ...base, on: false }), false, "off は今まで通り"); n++;
assert.equal(skipRebuildNoNewRows({ ...base, forceFresh: true }), false, "fresh=1 は作る"); n++;
assert.equal(skipRebuildNoNewRows({ ...base, hasBundle: false }), false, "束が無ければ作る"); n++;
assert.equal(skipRebuildNoNewRows({ ...base, timeStale: false }), false, "古くなければ関係しない"); n++;
assert.equal(skipRebuildNoNewRows({ ...base, newMotion: null }), false, "読めない時は今まで通り作る"); n++;
assert.equal(skipRebuildNoNewRows({ ...base, newAudit: null }), false); n++;

// supervisor-think の URL
assert.equal(supervisorThinkBundleUrl("https://x", "realpro", false), "https://x/api/human-learn-profile?scope=realpro&fresh=1"); n++;
assert.equal(supervisorThinkBundleUrl("https://x", "realpro", true), "https://x/api/human-learn-profile?scope=realpro"); n++;

// 原因の再現（12/19 本番の行）: 22:23 の cron の束（30日）は守られる → fresh=1 が越える → 狭い束（3日）は守られない＝30分ごとの作り直しへ
const now = Date.parse("2026-12-19T13:51:00Z");
assert.equal(shouldPreserveLongCronBundle({ createdAt: "2026-12-19T13:23:38Z", sourceFrom: "2026-11-20T03:23:25Z", sourceTo: "2026-12-19T12:07:08Z", nowMs: now, env: {} }), true, "cron の束は12時間守られる"); n++;
assert.equal(shouldPreserveLongCronBundle({ createdAt: "2026-12-19T13:23:38Z", sourceFrom: "2026-11-20T03:23:25Z", sourceTo: "2026-12-19T12:07:08Z", forceFresh: true, nowMs: now, env: {} }), false, "fresh=1（supervisor-think）は守りを越える＝上書きの元"); n++;
assert.equal(shouldPreserveLongCronBundle({ createdAt: "2026-12-19T13:51:02Z", sourceFrom: "2026-12-16T15:16:29Z", sourceTo: "2026-12-19T12:07:08Z", nowMs: now + 3600_000, env: {} }), false, "狭い束は守られない"); n++;
console.log(`learn-rebuild-new-rows: ${n} 通り OK`);
