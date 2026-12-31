// npx tsx scripts/lib/__tests__/exam-frozen-later.test.ts
// 2026-12-30 20時台 作業員W1（台帳 #2003 L2 の3段目・統括役 12/30 20時台の答え「later を残してよいです」の4つの条件）: 試験の控えの近い番の次の駅の札
//   （scripts/lib/exam-frozen-input.ts の keyedLaterOf・reduceKeyedBody・keyedLaterCutBody・控えを返す包み）。DB・LLM には繋がない・fetch は偽物・値は作り物だけ。
//   構造を見る:
//     ① 形: [{ n, d }] だけ・3つまで・n は駅の id か end:id・d は有限で 0 以上・br は残さない・形に合わない札でそこから後ろを切る（頭がずれない）
//     ② 絞り: 読みの行に later がある時だけ足す・later の無い読みの控えは1字も変えない（W2 の 12/28 の route_node と同じ扱い）
//     ③ 型 T14: 控えを返す時、元の番の時刻（問題の turn.at）より後（ちょうども）に分かった札を切る・時刻の読めない行・元の番の分からない問題は全部切る・
//        later の無い控えは同じ文字列のまま・ほかの読み（近い番の RPC）は切らない
//     ④ on と off は同じ控え（URL が同じ＝同じ鍵）を読む
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { KEYED_LATER_MAX, installDbSnapshot, keyedKey, keyedLaterCutBody, keyedLaterOf, reduceKeyedBody, snapshotDay } from "../exam-frozen-input";

const DAY = 86_400_000;

async function main() {
  // ── ① 形 ──
  assert.equal(KEYED_LATER_MAX, 3, "3つまで（laterStationsOf の max と同じ）");
  assert.deepEqual(keyedLaterOf([{ n: "estimate", d: 2, br: 1 }, { n: "end:lost", d: 0 }, { n: "applying", d: 4.5 }, { n: "viewing_arrange", d: 6 }]),
    [{ n: "estimate", d: 2 }, { n: "end:lost", d: 0 }, { n: "applying", d: 4.5 }], "[{ n, d }] だけ・br は残さない・3つまで・end:id と 0 日は残す");
  for (const bad of [null, undefined, "estimate", 3, {}, { n: "estimate", d: 1 }]) assert.deepEqual(keyedLaterOf(bad), [], "配列でない物は空");
  const cut = (x: unknown) => keyedLaterOf([{ n: "proposing", d: 1 }, x, { n: "applying", d: 3 }]);
  for (const x of [{ n: "見積", d: 2 }, { n: "Estimate", d: 2 }, { n: "end:", d: 2 }, { n: "x".repeat(41), d: 2 }, { n: "estimate" }, { n: "estimate", d: -1 },
    { n: "estimate", d: Number.NaN }, { n: "estimate", d: Number.POSITIVE_INFINITY }, { n: "estimate", d: "2" }, null, 5]) {
    assert.deepEqual(cut(x), [{ n: "proposing", d: 1 }], `形に合わない札（${JSON.stringify(x)}）でそこから後ろを切る（後ろの札を前に詰めない）`);
  }
  assert.deepEqual(keyedLaterOf([{ n: "estimate" }, { n: "applying", d: 3 }]), [], "1つ目の札の時刻が分からない時は全部切る（2つ目が頭にならない）");

  // ── ② 絞り ──
  const at1 = "2026-12-01T00:00:00.000Z";
  const plainIn = JSON.stringify([{ source_key: "msg:a", turn_at: at1, route_node: "pickup", route_substate: null, situation: "場面: 作り文" }]);
  assert.equal(reduceKeyedBody("conductor_turn_vectors", plainIn), JSON.stringify([{ source_key: "msg:a", turn_at: at1, route_node: "pickup", route_substate: null, situation: null }]),
    "later の無い読みの控えは今の形のまま（1字も変えない・状況の文は残さない）");
  const laterIn = JSON.stringify([
    { source_key: "msg:a", turn_at: at1, route_node: "pickup", route_substate: null, situation: "場面: 作り文", later: [{ n: "estimate", d: 2, br: 0 }, { n: "applying", d: 9 }, { n: "end:lost", d: 10 }, { n: "hearing", d: 11 }] },
    { source_key: "msg:b", turn_at: at1, route_node: "estimate", route_substate: null, situation: null, later: null },
  ]);
  assert.equal(reduceKeyedBody("conductor_turn_vectors", laterIn), JSON.stringify([
    { source_key: "msg:a", turn_at: at1, route_node: "pickup", route_substate: null, later: [{ n: "estimate", d: 2 }, { n: "applying", d: 9 }, { n: "end:lost", d: 10 }], situation: null },
    { source_key: "msg:b", turn_at: at1, route_node: "estimate", route_substate: null, later: [], situation: null },
  ]), "later がある読みは keyedLaterOf の形で足す（null は空の配列）");
  assert.equal(reduceKeyedBody("match_conductor_focus", JSON.stringify([{ source_key: "msg:a", later: [{ n: "estimate", d: 2 }] }])).includes("later"), false, "近い番の RPC には足さない");

  // ── ③ 型 T14: 返す時に元の番の時刻より後に分かった札を切る ──
  const now = "2026-12-20T10:00:00.000Z", nowMs = Date.parse(now);
  const rowsIn = [
    { source_key: "msg:a", turn_at: "2026-12-10T10:00:00.000Z", route_node: "pickup", route_substate: null, later: [{ n: "estimate", d: 2 }, { n: "applying", d: 10 }, { n: "end:lost", d: 12 }], situation: null }, // 2つ目がちょうど・3つ目が後
    { source_key: "msg:b", turn_at: "2026-12-19T00:00:00.000Z", route_node: "pickup", route_substate: null, later: [{ n: "proposing", d: 2 }], situation: null }, // 1つ目が後
    { source_key: "msg:c", turn_at: null, route_node: "pickup", route_substate: null, later: [{ n: "estimate", d: 1 }], situation: null }, // 時刻の読めない行
    { source_key: "msg:d", turn_at: "2026-12-01T00:00:00.000Z", route_node: "estimate", route_substate: null, situation: null }, // later の無い行
  ];
  const body = JSON.stringify(rowsIn);
  const out = JSON.parse(keyedLaterCutBody(body, now)) as Array<{ source_key: string; later?: unknown }>;
  assert.deepEqual(out.map((r) => r.later), [[{ n: "estimate", d: 2 }], [], [], undefined], "元の番の時刻より前に分かった札だけ残す（ちょうども切る・時刻の読めない行は全部切る・later の無い行は足さない）");
  assert.deepEqual(out.map((r) => r.source_key), ["msg:a", "msg:b", "msg:c", "msg:d"], "行は全部残す（札だけ切る）");
  assert.ok(Date.parse("2026-12-10T10:00:00.000Z") + 10 * DAY === nowMs, "作り物の前提: msg:a の2つ目の札はちょうど元の番の時刻");
  assert.deepEqual((JSON.parse(keyedLaterCutBody(body, null)) as Array<{ later?: unknown }>).map((r) => r.later), [[], [], [], undefined], "元の番の分からない問題は札を全部切る");
  const unordered = JSON.stringify([{ source_key: "msg:e", turn_at: "2026-12-10T10:00:00.000Z", later: [{ n: "applying", d: 12 }, { n: "estimate", d: 1 }] }]);
  assert.deepEqual((JSON.parse(keyedLaterCutBody(unordered, now)) as Array<{ later?: unknown }>)[0].later, [], "札の順が崩れていても、切った札より後ろは残さない（後ろの札が頭にならない）");
  const spaced = '[ { "source_key": "msg:d", "turn_at": null } ]';
  assert.equal(keyedLaterCutBody(spaced, now), spaced, "later の無い控えは同じ文字列のまま");
  assert.equal(keyedLaterCutBody("読めない", now), "読めない", "読めない控えはそのまま");
  assert.equal(keyedLaterCutBody('{"later":[{"n":"estimate","d":1}]}', now), '{"later":[{"n":"estimate","d":1}]}', "配列でない控えはそのまま");

  // ── ③ と ④ を控えを返す包みで（作り物の置き場・偽物の fetch） ──
  const dir = mkdtempSync(join(tmpdir(), "exam-later-"));
  const orig = globalThis.fetch;
  const envKeep = { day: process.env.EXAM_DB_SNAPSHOT_DAY, free: process.env.EXAM_KEYED_LANE_FREE };
  delete process.env.EXAM_DB_SNAPSHOT_DAY; delete process.env.EXAM_KEYED_LANE_FREE; // 置き場の日と鍵の形は既定で
  let net = 0;
  globalThis.fetch = (async () => { net++; return new Response('{"code":"42501"}', { status: 401 }); }) as typeof fetch;
  try {
    const realNow = Date.parse("2026-12-30T12:00:00.000Z");
    const day = snapshotDay(realNow);
    const ids = ["lane-conv"], pid = "q001";
    installDbSnapshot({ dir, excludeIds: () => ids, nowMs: () => realNow, keyHint: () => pid, problemTurn: () => ({ conv: "orig-conv", at: now }) });
    const base = "https://x.supabase.co/rest/v1/conductor_turn_vectors";
    const keys = "source_key=in.(msg:a,msg:b,msg:c,msg:d)";
    const urlLater = `${base}?select=source_key,route_node,route_substate,situation,turn_at,later:direction_detail->later&${keys}`;
    const urlPlain = `${base}?select=source_key,route_node,route_substate,situation&${keys}`;
    mkdirSync(join(dir, day), { recursive: true });
    const put = (url: string, b: string) => writeFileSync(join(dir, day, `k-${keyedKey(url, "GET", "", ids, pid)}.json`), JSON.stringify({ status: 200, contentType: "application/json", contentRange: null, body: b, at: "x", table: "conductor_turn_vectors" }));
    const laterBody = reduceKeyedBody("conductor_turn_vectors", JSON.stringify(rowsIn));
    const plainBody = reduceKeyedBody("conductor_turn_vectors", JSON.stringify(rowsIn.map(({ later: _l, turn_at: _t, ...r }) => r)));
    put(urlLater, laterBody); put(urlPlain, plainBody);
    const got = await (await fetch(urlLater)).text();
    assert.equal(got, keyedLaterCutBody(laterBody, now), "包み: 近い番の列の控えは元の番の時刻で札を切って返す");
    assert.deepEqual((JSON.parse(got) as Array<{ later?: unknown }>).map((r) => r.later), [[{ n: "estimate", d: 2 }], [], [], undefined],
      "包み: 今の番より後に変わった駅は似た番の値に入らない・前に変わった駅は入る");
    assert.ok(!got.includes("applying") && !got.includes("proposing"), "包み: 後から分かった駅の名は控えの答えのどこにも出ない");
    assert.equal(await (await fetch(urlPlain)).text(), plainBody, "包み: later の無い控えは1字も変えずに返す");
    assert.equal(net, 0, "包み: 控えに当たった読みは網に出ない");
    // ④ 鍵は URL 丸ごと（select も入る）＝on と off が同じ控えを読むには、読みの select が同じであること（入口の意見の列の読みは地図の段で常に later つき・brain-route-similar-store.test ③）
    assert.notEqual(keyedKey(urlLater, "GET", "", ids, pid), keyedKey(urlPlain, "GET", "", ids, pid), "select が違えば鍵が違う");
    const rpcUrl = "https://x.supabase.co/rest/v1/rpc/match_conductor_focus";
    const rpcBody = JSON.stringify({ query_embedding: "[0.1]", p_before: now, p_exclude_conv: "lane-conv", match_count: 80 });
    const rpcSnap = JSON.stringify([{ source_key: "msg:a", later: [{ n: "applying", d: 99 }] }]);
    writeFileSync(join(dir, day, `k-${keyedKey(rpcUrl, "POST", JSON.stringify({ ...JSON.parse(rpcBody), p_exclude_conv: "orig-conv" }), ids, pid)}.json`), JSON.stringify({ status: 200, contentType: "application/json", contentRange: null, body: rpcSnap, at: "x", table: "match_conductor_focus" }));
    assert.equal(await (await fetch(rpcUrl, { method: "POST", body: rpcBody })).text(), rpcSnap, "包み: 近い番の RPC の控えは切らない（列の読みだけ）");
    const missUrl = `${base}?select=source_key,route_node,route_substate,situation,turn_at,later:direction_detail->later&source_key=in.(msg:z)`;
    const miss = await fetch(missUrl);
    assert.ok(miss.status === 401 && (net as number) === 1, "包み: 控えの無い読みは今まで通り公開キーの答え（試験の中では 42501＝誤り＝入口の意見は later 無しで読み直す）");
    assert.ok(existsSync(join(dir, day, "pending", `k-${keyedKey(missUrl, "GET", "", ids, pid)}.json`)), "包み: 控えの無い later つきの読みは頼みに残る（夜の解きが鍵で読んで控えを書く）");
  } finally {
    globalThis.fetch = orig; rmSync(dir, { recursive: true, force: true });
    if (envKeep.day === undefined) delete process.env.EXAM_DB_SNAPSHOT_DAY; else process.env.EXAM_DB_SNAPSHOT_DAY = envKeep.day;
    if (envKeep.free === undefined) delete process.env.EXAM_KEYED_LANE_FREE; else process.env.EXAM_KEYED_LANE_FREE = envKeep.free;
  }

  console.log("exam-frozen-later: ok");
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
