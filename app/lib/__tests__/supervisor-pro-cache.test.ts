// 2026-12-20 W2: 統括 Pro の並び替え・材料の hash・前の答えの使い回し（supervisor-pro-cache.ts）
import assert from "node:assert/strict";
import { orderProPayload, proUserContent, proMaterialHash, pickReusable, memoGet, memoPut, __memoClearForTest, PRO_REUSE_MAX_AGE_MS } from "../supervisor-pro-cache";

let n = 0;
const payload: Record<string, unknown> = { verdict: "v", headline: "h", block: "b", self_check: [], score: 3, kb_hits: [{ id8: "a" }], kb_query: "q", log_memory: [{ at: "x" }], axes: { a: 1 }, meet: [], meet_notes: [], vision_link: null, weak_atoms: [], today: [], agenda: [], tasks: [], questions: [], extra: 1 };
const keys = Object.keys(orderProPayload(payload));
assert.deepEqual(keys.slice(0, 3), ["kb_query", "kb_hits", "axes"], "変わりにくい物が先"); n++;
assert.deepEqual(keys.slice(-6), ["verdict", "headline", "block", "self_check", "score", "log_memory"], "変わる物が後ろ・log_memory が最後"); n++;
assert.equal(keys.length, Object.keys(payload).length, "キーは落とさない"); n++;
assert.ok(keys.includes("extra"), "知らないキーも残す"); n++;
assert.deepEqual(JSON.parse(JSON.stringify(orderProPayload(payload))), JSON.parse(JSON.stringify(payload)), "中身は同じ"); n++;

// 本文: off は今まで通り lead が先・on は JSON が先
const lead = "LEAD\n";
assert.equal(proUserContent(lead, payload, false), lead + JSON.stringify(payload)); n++;
const on = proUserContent(lead, payload, true);
assert.ok(on.startsWith('{"kb_query":"q"'), "on は JSON の頭が kb_query"); n++;
assert.ok(on.trimEnd().endsWith("LEAD"), "lead は後ろ"); n++;
const common = (a: string, b: string) => { let i = 0; while (i < a.length && a[i] === b[i]) i++; return i; };
const on2 = proUserContent(lead, { ...payload, verdict: "w", score: 9, log_memory: [{ at: "y" }] }, true);
assert.ok(common(on, on2) >= on.indexOf('"verdict"'), "変わる物の手前まで同じ頭（キャッシュに当たる）"); n++;
const off1 = proUserContent(lead, payload, false), off2 = proUserContent(lead, { ...payload, verdict: "w" }, false);
assert.ok(common(off1, off2) < 20, "今の並びは頭のすぐで違う（当たらない）"); n++;

// hash: 並び・log_memory・ISO の時刻だけ違う物は同じ。中身が違えば違う
const h = (p: Record<string, unknown>, model = "m") => proMaterialHash({ model, system: "S", lead, payload: p });
assert.equal(h(payload), h(orderProPayload(payload)), "並びでは変わらない"); n++;
assert.equal(h(payload), h({ ...payload, log_memory: [{ at: "z" }] }), "log_memory では変わらない"); n++;
assert.equal(h({ ...payload, headline: "at 2026-12-19T12:07:08.168Z" }), h({ ...payload, headline: "at 2026-12-20T01:00:00Z" }), "時刻だけでは変わらない"); n++;
assert.notEqual(h(payload), h({ ...payload, score: 4 }), "中身が違えば変わる"); n++;
assert.notEqual(h(payload), h(payload, "m2"), "model が違えば変わる"); n++;

// 使い回しの選び方
const now = Date.parse("2026-12-20T00:00:00Z");
const e = { hash: "H", model: "m", at: new Date(now - 3600_000).toISOString(), enrich: { x: 1 } };
assert.deepEqual(pickReusable([null, e], "H", "m", now), e); n++;
assert.equal(pickReusable([e], "H2", "m", now), null, "hash 違い"); n++;
assert.equal(pickReusable([e], "H", "m2", now), null, "model 違い"); n++;
assert.equal(pickReusable([{ ...e, at: new Date(now - PRO_REUSE_MAX_AGE_MS - 1).toISOString() }], "H", "m", now), null, "12時間を過ぎた"); n++;
assert.equal(pickReusable([{ ...e, enrich: undefined }], "H", "m", now), null, "答えが無い"); n++;
__memoClearForTest();
assert.equal(memoGet("H", "m", now), null); n++;
memoPut(e);
assert.deepEqual(memoGet("H", "m", now), e); n++;
for (let i = 0; i < 25; i++) memoPut({ ...e, hash: "K" + i });
assert.equal(memoGet("H", "m", now), null, "控えは20件まで（古い物から落ちる）"); n++;
console.log(`supervisor-pro-cache: ${n} 通り OK`);
