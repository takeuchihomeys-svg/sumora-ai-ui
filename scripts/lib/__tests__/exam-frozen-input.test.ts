// 試験の入力の固定（scripts/lib/exam-frozen-input.ts）の単体テスト（LLM も DB も使わない・fetch は偽物）
// 実行: npx tsx scripts/lib/__tests__/exam-frozen-input.test.ts（全 PASS で exit 0）
import { mkdtempSync, rmSync, readdirSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { frozenSceneNow, examClockAnchorOn, CLOCK_ANCHOR_LAG_MS, snapshotDay, snapshotTarget, snapshotKey, installDbSnapshot, keyedTarget, keyedKey, reduceKeyedBody, nearestSummaryOf, afterCutoff, leakSafeKeyedBody, keyedKeyCandidates, keyedLaneFreeOn, keyedLookupDays, keyedPrevDaysOf, KEYED_PREV_DAYS_DEFAULT } from "../exam-frozen-input";
import { existsSync, writeFileSync, readFileSync } from "node:fs";
import { maskVolatile } from "../llm-cassette";

let fail = 0, pass = 0;
function ok(name: string, cond: boolean, detail = "") { if (cond) pass++; else { fail++; console.error(`✗ ${name}${detail ? `\n   ${detail}` : ""}`); } }
const DAY = 86_400_000;

// ─── 時計 ───
// 2026-11-25 作業員A（#683）: ブレインを呼ぶ直前に時計を合わせ直す（既定 on）・最後の通（仮の今＋2分）より後
ok("時計の合わせ直しは既定 on・=off で止まる", examClockAnchorOn({}) && !examClockAnchorOn({ EXAM_CLOCK_ANCHOR: "off" }));
ok("合わせ直す時刻は最後の通（仮の今＋2分）より後", CLOCK_ANCHOR_LAG_MS > 2 * 60_000);
{
  const at = Date.parse("2026-10-21T13:05:00Z"); // 水曜 22:05 JST
  const r1 = frozenSceneNow(at, Date.parse("2026-11-05T03:00:00Z")); // 木曜の昼
  ok("時計: 7日の倍数", r1.shiftDays === 14 && r1.nowMs === at + 14 * DAY, JSON.stringify(r1));
  ok("時計: 曜日と時刻が元と同じ", new Date(r1.nowMs).getUTCDay() === new Date(at).getUTCDay() && new Date(r1.nowMs).getUTCHours() === 13);
  ok("時計: 今より後にならない", r1.nowMs <= Date.parse("2026-11-05T03:00:00Z"));
  const r2 = frozenSceneNow(at, Date.parse("2026-11-06T03:00:00Z"));
  ok("時計: 次の日に走らせても同じ（入力が毎日変わらない）", r2.nowMs === r1.nowMs);
  const r3 = frozenSceneNow(at, at - 1000);
  ok("時計: 元が未来なら動かさない", r3.shiftDays === 0 && r3.nowMs === at);
}

// ─── 写しの日・対象・鍵 ───
ok("日: JST 4時で区切る（3:59 は前の日）", snapshotDay(Date.parse("2026-11-04T18:59:00Z")) === "2026-11-04" && snapshotDay(Date.parse("2026-11-04T19:01:00Z")) === "2026-11-05");
const base = "https://x.supabase.co/rest/v1/";
const conv = "d040f80a-4fae-4fd0-abca-66eb2630906f";
ok("対象: 学習の表の GET", snapshotTarget(base + "ai_reply_examples?select=*&order=won_count.desc", "GET", "", [conv]) === "ai_reply_examples");
ok("対象: 会話の表は控えない", snapshotTarget(base + "messages?conversation_id=eq." + conv, "GET", "", [conv]) === null);
ok("対象: 会話の id を含む問い合わせは控えない", snapshotTarget(base + "line_watch_turns?conversation_id=eq." + conv, "GET", "", [conv]) === null);
ok("対象: 書き込みは控えない", snapshotTarget(base + "ai_reply_examples", "POST", "{}", []) === null);
ok("対象: RAG の rpc", snapshotTarget(base + "rpc/match_reply_knowledge", "POST", "{\"q\":1}", [conv]) === "match_reply_knowledge");
ok("対象: 知らない rpc は控えない", snapshotTarget(base + "rpc/other_fn", "POST", "{}", []) === null);
ok("鍵: 同じ日の時刻の違いは同じ鍵",
  snapshotKey(base + "aix_transition_stats?created_at=gte.2026-10-06T03:12:44.123Z", "GET", "") === snapshotKey(base + "aix_transition_stats?created_at=gte.2026-10-06T09:59:01.000Z", "GET", ""));
ok("鍵: 別の日は別の鍵",
  snapshotKey(base + "aix_transition_stats?created_at=gte.2026-10-06T03:12:44Z", "GET", "") !== snapshotKey(base + "aix_transition_stats?created_at=gte.2026-10-07T03:12:44Z", "GET", ""));
ok("鍵: 中身が違えば別の鍵", snapshotKey(base + "rpc/match_templates", "POST", "{\"a\":1}") !== snapshotKey(base + "rpc/match_templates", "POST", "{\"a\":2}"));

// ─── 録音の鍵の時差の伏せ（llm-cassette の maskVolatile・11/05 q179 の帳面） ───
ok("鍵の伏せ: +00 と +0 と +00:00 が同じ", maskVolatile("estimate_sheet@2026-11-05T03:57:06.12345+00）", {}) === maskVolatile("estimate_sheet@2026-11-05T03:57:06.1234+0）", {})
  && maskVolatile("a 2026-11-05 03:57:06+00:00 b", {}) === "a <ts> b");
ok("鍵の伏せ: 時刻の後の金額は伏せない", maskVolatile("2026-11-05T03:57 -5万", {}).endsWith(" -5万"));

// ─── ③ 鍵が要る読みの欄の絞り（本文・要約を残さない） ───
ok("鍵の要る読みの対象", keyedTarget(base + "rpc/match_conductor_focus", "POST") === "match_conductor_focus" && keyedTarget(base + "takeuchi_compose_examples?select=message_id", "GET") === "takeuchi_compose_examples" && keyedTarget(base + "rpc/match_templates", "POST") === null && keyedTarget(base + "messages?x=1", "GET") === null);
{
  const red = JSON.parse(reduceKeyedBody("match_conductor_focus", JSON.stringify([{ source_key: "msg:1", scene: "S1", focus: "answer", distance: 0.12, turn_at: "2026-10-01T00:00:00Z", actual: { aix: "property_check_result", route: "aix", shape: "x", picker: "空いてる", text: "本文" }, situation: "お客様: 本文" }, { source_key: "msg:2", actual: { picker: "mgmt_equipment" } }])));
  ok("近い番: 決めた欄だけ（本文・要約を落とす・ピッカーは決まった名前だけ）", red.length === 2 && red[0].source_key === "msg:1" && red[0].actual.aix === "property_check_result" && !("situation" in red[0]) && red[0].actual.picker === null && red[1].actual.picker === "mgmt_equipment" && !("text" in red[0].actual));
  const k2 = JSON.parse(reduceKeyedBody("takeuchi_compose_examples", JSON.stringify([{ message_id: "m1", keep: true, anatomy: { body: "本文" } }, { message_id: "m2", keep: "x" }])));
  ok("keep: 真偽だけ（分からないは null）", k2[0].keep === true && k2[1].keep === null && !("anatomy" in k2[0]));
  const v = JSON.parse(reduceKeyedBody("conductor_turn_vectors", JSON.stringify([{ source_key: "msg:1", turn_at: "t", situation: "お客様: 本文" }])));
  ok("番のベクトルの表: 要約を落とす（渡されない番）", v[0].source_key === "msg:1" && v[0].situation === null);
  const v2 = JSON.parse(reduceKeyedBody("conductor_turn_vectors", JSON.stringify([{ source_key: "msg:1", situation: "x" }, { source_key: "msg:2", situation: "y" }]), { "msg:1": "伏せた要約" }));
  ok("番のベクトルの表: 台本が渡した番（一番近い番）だけ要約を残す", v2[0].situation === "伏せた要約" && v2[1].situation === null);
  ok("分からない形は空", reduceKeyedBody("match_conductor_focus", "not json") === "[]");
  // 一番近い番の要約: お客様の行だけ・60字まで・PII の伏せ・申込の書類以降は入れない
  const sum = nearestSummaryOf("場面: S1\n段階: x\n直前のこちら: なし\nお客様: 090-1234-5678 に電話ください" + "あ".repeat(80));
  ok("要約: お客様の行・電話番号を伏せる・60字まで", !!sum && !sum.includes("090-1234-5678") && sum.length <= 60 && !sum.includes("場面"), String(sum));
  ok("要約: お客様の行が無ければ入れない", nearestSummaryOf("場面: S1") === null && nearestSummaryOf(null) === null);
  ok("申込の書類以降は入れない（線が読めない時も入れない・申込の記録が無ければ入れる）", afterCutoff("2026-11-02T00:00:00Z", "2026-11-01T00:00:00Z") && !afterCutoff("2026-10-30T00:00:00Z", "2026-11-01T00:00:00Z") && afterCutoff("2026-10-30T00:00:00Z", null) && !afterCutoff("2026-10-30T00:00:00Z", Number.NEGATIVE_INFINITY));
}

// ─── 包み（偽物の fetch） ───
(async () => {
  const dir = mkdtempSync(join(tmpdir(), "exam-snap-"));
  const orig = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async (input: RequestInfo | URL) => { calls++; return new Response(JSON.stringify([{ n: calls, u: String(input) }]), { status: 200, headers: { "content-type": "application/json" } }); }) as typeof fetch;
  try {
    const now = Date.parse("2026-11-05T03:00:00Z");
    const st = installDbSnapshot({ dir, excludeIds: () => [conv], nowMs: () => now });
    const a = await (await fetch(base + "ai_reply_examples?select=*")).json() as Array<{ n: number }>;
    const b = await (await fetch(base + "ai_reply_examples?select=*")).json() as Array<{ n: number }>;
    ok("包み: 2回目は控えを返す（呼ばない）", a[0].n === 1 && b[0].n === 1 && calls === 1 && st.hit === 1 && st.miss === 1, JSON.stringify({ a, b, calls, st }));
    await fetch(base + "messages?conversation_id=eq." + conv); await fetch(base + "messages?conversation_id=eq." + conv);
    ok("包み: 会話の表は毎回呼ぶ", calls === 3);
    ok("包み: 日ごとの置き場", readdirSync(dir).join(",") === "2026-11-05");
    // ③ 鍵が要る読み（11/07 統括役の決め B）: 試験では控えず頼みを残す・夜の台本が絞って書いた控えを返す・レーンの会話 id は鍵で伏せる
    const before = calls;
    const body1 = JSON.stringify({ query_embedding: "[0.1,0.2]", p_exclude_conv: conv, match_count: 30 });
    const r1 = await fetch(base + "rpc/match_conductor_focus", { method: "POST", body: body1 });
    ok("鍵の要る読み: 控えが無い時は公開キーの答えをそのまま返し・頼みを残す", r1.ok && calls === before + 1 && existsSync(join(dir, "2026-11-05", "pending", `k-${keyedKey(base + "rpc/match_conductor_focus", "POST", body1, [conv])}.json`)));
    const k = keyedKey(base + "rpc/match_conductor_focus", "POST", body1, [conv]);
    writeFileSync(join(dir, "2026-11-05", `k-${k}.json`), JSON.stringify({ status: 200, contentType: "application/json", contentRange: null, body: JSON.stringify([{ source_key: "msg:1", focus: "answer", distance: 0.1 }]), at: "x", table: "match_conductor_focus" }));
    const r2 = await (await fetch(base + "rpc/match_conductor_focus", { method: "POST", body: body1 })).json() as Array<{ source_key: string }>;
    ok("鍵の要る読み: 夜の台本の控えを返す（呼ばない）", r2[0].source_key === "msg:1" && calls === before + 1);
    ok("鍵の要る読み: 問題が分かれば埋め込み・今の時刻が違っても同じ鍵（11/07 nop2-on）", keyedKey(base + "rpc/match_conductor_focus", "POST", JSON.stringify({ query_embedding: "[0.1]", p_before: "2026-11-06T18:37:54Z", match_count: 30 }), [], "q010") === keyedKey(base + "rpc/match_conductor_focus", "POST", JSON.stringify({ query_embedding: "[0.2]", p_before: "2026-11-06T19:01:00Z", match_count: 30 }), [], "q010") && keyedKey(base + "rpc/match_conductor_focus", "POST", JSON.stringify({ query_embedding: "[0.1]", match_count: 30 }), [], "q010") !== keyedKey(base + "rpc/match_conductor_focus", "POST", JSON.stringify({ query_embedding: "[0.1]", match_count: 30 }), [], "q011"));
    ok("鍵の要る読み: 別のレーンの会話 id でも同じ鍵", keyedKey(base + "rpc/match_conductor_focus", "POST", body1.replace(conv, "other-lane"), ["other-lane"]) === k);
  } finally { globalThis.fetch = orig; rmSync(dir, { recursive: true, force: true }); }

  // 2026-11-10 作業員4: 近い番の読みから答えの番を外す（試験の時計で p_before が未来・p_exclude_conv が YUMA だった＝q371 の元の番が距離 0.001 で返っていた）
  {
    const turn = { conv: "a8c55dde-orig", at: "2026-11-03T10:35:50.983+00:00" };
    const fb = JSON.stringify({ query_embedding: "[0.1]", p_before: "2026-11-10T10:35:50.983Z", p_exclude_conv: "yuma3", p_exclude_pc: "pc-yuma", match_count: 40, max_distance: 0.2, p_writer: "takeuchi" });
    const out = JSON.parse(leakSafeKeyedBody("match_conductor_focus", fb, turn)) as Record<string, unknown>;
    ok("答えの漏れ: focus は元の会話を外す", out.p_exclude_conv === turn.conv);
    ok("答えの漏れ: focus は元の番より前だけ（未来の p_before を元の番に）", out.p_before === turn.at);
    ok("答えの漏れ: 他の欄はそのまま", out.query_embedding === "[0.1]" && out.match_count === 40 && out.p_exclude_pc === "pc-yuma" && out.p_writer === "takeuchi");
    const early = JSON.parse(leakSafeKeyedBody("match_conductor_focus", fb.replace("2026-11-10T10:35:50.983Z", "2026-10-01T00:00:00Z"), turn)) as Record<string, unknown>;
    ok("答えの漏れ: p_before が元の番より前ならそのまま", early.p_before === "2026-10-01T00:00:00Z");
    const tb = JSON.stringify({ query_embedding: "[0.1]", p_exclude_conv: "yuma3", p_exclude_pc: null, match_count: 40 });
    const ot = JSON.parse(leakSafeKeyedBody("match_conductor_turns", tb, turn)) as Record<string, unknown>;
    ok("答えの漏れ: turns は元の会話を外し p_before を足さない", ot.p_exclude_conv === turn.conv && !("p_before" in ot));
    ok("答えの漏れ: 問題が分からない・別の読み・読めない body はそのまま", leakSafeKeyedBody("match_conductor_focus", fb, null) === fb && leakSafeKeyedBody("conductor_turn_vectors", fb, turn) === fb && leakSafeKeyedBody("match_conductor_focus", "not-json", turn) === "not-json");
    // 配線: installDbSnapshot が頼み（pending）に外した形で残し、問題ごとに同じ鍵
    const dir2 = mkdtempSync(join(tmpdir(), "efi-leak-"));
    const orig2 = globalThis.fetch;
    globalThis.fetch = (async () => new Response("[]", { status: 401 })) as typeof fetch;
    try {
      installDbSnapshot({ dir: dir2, excludeIds: () => ["yuma3", "pc-yuma"], nowMs: () => Date.parse("2026-11-10T12:00:00Z"), keyHint: () => "q371", problemTurn: () => turn });
      await fetch("https://x.supabase.co/rest/v1/rpc/match_conductor_focus", { method: "POST", body: fb });
      const pdir = join(dir2, snapshotDay(Date.parse("2026-11-10T12:00:00Z")), "pending");
      const files = readdirSync(pdir);
      const pend = JSON.parse(readFileSync(join(pdir, files[0]), "utf8")) as { body: string };
      const pb = JSON.parse(pend.body) as Record<string, unknown>;
      ok("配線: 頼みは元の会話を外し元の番より前で残る（夜の台本はこの形で読む）", files.length === 1 && pb.p_exclude_conv === turn.conv && pb.p_before === turn.at);
      // 2026-12-25 作業員W2（#1698 ②）: 既定はレーンに依らない鍵（候補の先頭）。外した形の鍵であること（外す前の古い控えには当たらない）は同じ
      const k1 = keyedKeyCandidates("https://x.supabase.co/rest/v1/rpc/match_conductor_focus", "POST", leakSafeKeyedBody("match_conductor_focus", fb, turn), ["yuma3", "pc-yuma"], "q371")[0];
      ok("配線: 頼みのファイル名は外した形の鍵（外す前の古い控えには当たらない）", files[0] === `k-${k1}.json` && k1 !== keyedKeyCandidates("https://x.supabase.co/rest/v1/rpc/match_conductor_focus", "POST", fb, ["yuma3", "pc-yuma"], "q371")[0] && k1 !== keyedKey("https://x.supabase.co/rest/v1/rpc/match_conductor_focus", "POST", fb, ["yuma3", "pc-yuma"], "q371"));
    } finally { globalThis.fetch = orig2; rmSync(dir2, { recursive: true, force: true }); }
  }
  // 2026-11-27 前の包みの印を写す（写さないと別クラウドの包みが一番外に包み直し、録音の名札が付かなくなる）
  {
    const dir3 = mkdtempSync(join(tmpdir(), "exam-snap3-"));
    const orig3 = globalThis.fetch;
    const prev = (async () => new Response("[]", { status: 200 })) as unknown as typeof fetch & Record<string | symbol, unknown>;
    const box = Symbol.for("sumora.altInnerBox");
    prev.__sumoraAltProvider = true; prev[box] = { fn: prev };
    globalThis.fetch = prev;
    try {
      installDbSnapshot({ dir: dir3, excludeIds: () => [] });
      const top = globalThis.fetch as unknown as Record<string | symbol, unknown>;
      ok("包みの印を写す（別クラウドの印・内側の箱）", top !== (prev as unknown) && top.__sumoraAltProvider === true && top[box] === prev[box]);
    } finally { globalThis.fetch = orig3; rmSync(dir3, { recursive: true, force: true }); }
  }
  // 2026-12-09 作業員L2代目（統括役 13:12 ②）: 問題の鍵がレーンの条件の行 id で割れていた（probe は YUMA4・本番は YUMA2 で同じ問題を解いて当たらない）
  {
    const u = "https://x.supabase.co/rest/v1/rpc/match_conductor_focus";
    const ids = ["conv2", "pc2", "conv4", "pc4"];
    const bodyOf = (pc: string | null) => JSON.stringify({ query_embedding: "[0.1]", p_before: "2026-11-06T18:37:54Z", p_exclude_conv: "orig", p_exclude_pc: pc, match_count: 30, max_distance: 0.3, p_writer: "takeuchi" });
    ok("レーン: 今までの鍵は条件の行 id で割れる（直す前の形・控えの名前の逆算と同じ）", keyedKey(u, "POST", bodyOf("pc2"), ids, "q097") !== keyedKey(u, "POST", bodyOf("pc4"), ids, "q097"));
    const c2 = keyedKeyCandidates(u, "POST", bodyOf("pc2"), ids, "q097"), c4 = keyedKeyCandidates(u, "POST", bodyOf("pc4"), ids, "q097");
    ok("レーン: 先頭の鍵はレーンに依らない", c2[0] === c4[0]);
    ok("レーン: 候補の2番目は今のレーンの今までの鍵", c2[1] === keyedKey(u, "POST", bodyOf("pc2"), ids, "q097"));
    ok("レーン: 他のレーンの今までの鍵も候補に入る（YUMA4 で書いた控えを YUMA2 で読める）", c2.includes(keyedKey(u, "POST", bodyOf("pc4"), ids, "q097")));
    ok("レーン: 問題が違えば先頭の鍵も違う", c2[0] !== keyedKeyCandidates(u, "POST", bodyOf("pc2"), ids, "q098")[0]);
    ok("レーン: 問題が分からない時は今まで通りの1つだけ", JSON.stringify(keyedKeyCandidates(u, "POST", bodyOf("pc2"), ids, null)) === JSON.stringify([keyedKey(u, "POST", bodyOf("pc2"), ids, null)]));
    ok("レーン: 条件の行が無い（null）時は伏せる物が無く候補は2つ以内", keyedKeyCandidates(u, "POST", bodyOf(null), ids, "q097").length <= 2);
    // 2026-12-25 作業員W2（#1698 ②）: 既定 on（止める =off）
    ok("レーン: スイッチは既定 on・=off で止まる", keyedLaneFreeOn({}) && keyedLaneFreeOn({ EXAM_KEYED_LANE_FREE: "on" }) && !keyedLaneFreeOn({ EXAM_KEYED_LANE_FREE: "off" }) && !keyedLaneFreeOn({ EXAM_KEYED_LANE_FREE: " OFF " }));
    // 配線: on の時、別のレーンで書いた今までの控えに当たり、頼みは残さない。無い時の頼みの名前はレーンに依らない鍵
    const dir4 = mkdtempSync(join(tmpdir(), "exam-snap4-"));
    const orig4 = globalThis.fetch; const prevEnv = process.env.EXAM_KEYED_LANE_FREE;
    let net = 0;
    globalThis.fetch = (async () => { net++; return new Response("[]", { status: 401 }); }) as typeof fetch;
    try {
      delete process.env.EXAM_KEYED_LANE_FREE; // 2026-12-25 作業員W2（#1698 ②）: 既定（env なし）で別のレーンの控えに当たる
      const now = Date.parse("2026-11-10T12:00:00Z"); const day = snapshotDay(now);
      mkdirSync(join(dir4, day), { recursive: true });
      writeFileSync(join(dir4, day, `k-${keyedKey(u, "POST", bodyOf("pc4"), ids, "q097")}.json`), JSON.stringify({ status: 200, contentType: "application/json", contentRange: null, body: "[{\"source_key\":\"msg:a\"}]", at: "x", table: "match_conductor_focus" }));
      let pid = "q097";
      installDbSnapshot({ dir: dir4, excludeIds: () => ids, nowMs: () => now, keyHint: () => pid });
      const r = await fetch(u, { method: "POST", body: bodyOf("pc2") });
      const t = await r.text();
      ok("配線（既定）: 別のレーンの控えに当たる・網に出ない", t.includes("msg:a") && net === 0 && !existsSync(join(dir4, day, "pending")));
      pid = "q150";
      await fetch(u, { method: "POST", body: bodyOf("pc2") });
      const pf = readdirSync(join(dir4, day, "pending"));
      ok("配線（既定）: 無い時の頼みの名前はレーンに依らない鍵", pf.length === 1 && pf[0] === `k-${keyedKeyCandidates(u, "POST", bodyOf("pc4"), ids, "q150")[0]}.json`);
      // 2026-12-25 作業員W2（#1698 ④）: 頼みの名前（レーンに依らない鍵）で書いた控えには、別のレーン（pc4）でも当たる＝解きが頼みの名前のまま書けば次はどのレーンでも当たる
      writeFileSync(join(dir4, day, pf[0]), JSON.stringify({ status: 200, contentType: "application/json", contentRange: null, body: "[{\"source_key\":\"msg:b\"}]", at: "x", table: "match_conductor_focus" }));
      net = 0;
      const t2 = await (await fetch(u, { method: "POST", body: bodyOf("pc4") })).text();
      ok("配線（既定）: 頼みの名前で解いた控えに別のレーンでも当たる", t2.includes("msg:b") && net === 0);
      process.env.EXAM_KEYED_LANE_FREE = "off";
      pid = "q097"; net = 0;
      await fetch(u, { method: "POST", body: bodyOf("pc2") });
      ok("配線（off）: 今まで通り別のレーンの控えには当たらない", net === 1);
    } finally { globalThis.fetch = orig4; if (prevEnv === undefined) delete process.env.EXAM_KEYED_LANE_FREE; else process.env.EXAM_KEYED_LANE_FREE = prevEnv; rmSync(dir4, { recursive: true, force: true }); }
  }
  // 2027-01-02 統括役（#1698 (B)）: 今日の控えが無い時だけ前の日の同じ鍵の控えを読む（材料で消えた問を次の晩に比べられるように）
  {
    ok("前の日: 日の順は今日から古い方へ", JSON.stringify(keyedLookupDays("2027-01-02", 3)) === JSON.stringify(["2027-01-02", "2027-01-01", "2026-12-31", "2026-12-30"]));
    ok("前の日: 0 以下・読めない日・無い日付は今日だけ", JSON.stringify(keyedLookupDays("2027-01-02", 0)) === "[\"2027-01-02\"]" && JSON.stringify(keyedLookupDays("x", 3)) === "[\"x\"]" && JSON.stringify(keyedLookupDays("2026-02-30", 3)) === "[\"2026-02-30\"]");
    ok("前の日: スイッチは既定 7・off と 0 で今日だけ・上は 30 まで・読めない値は既定", keyedPrevDaysOf({}) === KEYED_PREV_DAYS_DEFAULT && KEYED_PREV_DAYS_DEFAULT === 7 && keyedPrevDaysOf({ EXAM_KEYED_PREV_DAYS: "off" }) === 0 && keyedPrevDaysOf({ EXAM_KEYED_PREV_DAYS: "0" }) === 0 && keyedPrevDaysOf({ EXAM_KEYED_PREV_DAYS: "99" }) === 30 && keyedPrevDaysOf({ EXAM_KEYED_PREV_DAYS: "abc" }) === 7);
    const u = "https://x.supabase.co/rest/v1/rpc/match_conductor_focus";
    const ids = ["conv2", "pc2"];
    const body = JSON.stringify({ query_embedding: "[0.1]", p_before: "2026-11-06T18:37:54Z", p_exclude_conv: "orig", p_exclude_pc: "pc2", match_count: 30, max_distance: 0.3, p_writer: "takeuchi" });
    const dir5 = mkdtempSync(join(tmpdir(), "exam-snap5-"));
    const orig5 = globalThis.fetch; const prevDays = process.env.EXAM_KEYED_PREV_DAYS, prevSnapDay = process.env.EXAM_DB_SNAPSHOT_DAY;
    let net = 0;
    globalThis.fetch = (async () => { net++; return new Response("[]", { status: 401 }); }) as typeof fetch;
    const snapOf = (src: string) => JSON.stringify({ status: 200, contentType: "application/json", contentRange: null, body: `[{"source_key":"${src}"}]`, at: "x", table: "match_conductor_focus" });
    try {
      delete process.env.EXAM_KEYED_PREV_DAYS; process.env.EXAM_DB_SNAPSHOT_DAY = "2027-01-02";
      const k = keyedKeyCandidates(u, "POST", body, ids, "q637")[0];
      mkdirSync(join(dir5, "2026-12-30"), { recursive: true });
      writeFileSync(join(dir5, "2026-12-30", `k-${k}.json`), snapOf("msg:old"));
      const st = installDbSnapshot({ dir: dir5, excludeIds: () => ids, keyHint: () => "q637" });
      const t1 = await (await fetch(u, { method: "POST", body })).text();
      ok("前の日（配線）: 今日の控えが無い時は前の日の同じ鍵に当たる・網に出ない・頼みを残さない・数える", t1.includes("msg:old") && net === 0 && !existsSync(join(dir5, "2027-01-02", "pending")) && st.hitPrevDay === 1 && st.hit === 1 && !st.skip);
      mkdirSync(join(dir5, "2027-01-01"), { recursive: true });
      writeFileSync(join(dir5, "2027-01-01", `k-${k}.json`), snapOf("msg:newer"));
      const t2 = await (await fetch(u, { method: "POST", body })).text();
      ok("前の日（配線）: 前の日が複数あれば新しい日から", t2.includes("msg:newer") && st.hitPrevDay === 2);
      mkdirSync(join(dir5, "2027-01-02"), { recursive: true });
      writeFileSync(join(dir5, "2027-01-02", `k-${k}.json`), snapOf("msg:today"));
      const t3 = await (await fetch(u, { method: "POST", body })).text();
      ok("前の日（配線）: 今日の控えがあれば今日（前の日の数は増えない）", t3.includes("msg:today") && st.hitPrevDay === 2 && st.hit === 3);
      // 壊す試し: 問題が違えば前の日の控えにも当たらない（別の問題の材料を使わない）・窓の外の日は読まない・off で今日だけ
      net = 0;
      const stB = st.skip;
      await fetch(u, { method: "POST", body: body.replace("\"match_count\":30", "\"match_count\":40") });
      ok("前の日（壊す試し）: 引数が違う読みは前の日の控えに当たらず、今まで通り頼みを今日に残す", net === 1 && st.skip === stB + 1 && readdirSync(join(dir5, "2027-01-02", "pending")).length === 1);
      rmSync(join(dir5, "2027-01-02", `k-${k}.json`)); rmSync(join(dir5, "2027-01-01", `k-${k}.json`));
      process.env.EXAM_KEYED_PREV_DAYS = "2"; net = 0;
      await fetch(u, { method: "POST", body });
      ok("前の日（壊す試し）: 窓（2日）の外の控え（3日前）は読まない", net === 1);
      writeFileSync(join(dir5, "2027-01-01", `k-${k}.json`), snapOf("msg:newer"));
      process.env.EXAM_KEYED_PREV_DAYS = "off"; net = 0;
      await fetch(u, { method: "POST", body });
      ok("前の日（off）: 今まで通り今日だけ（前の日の控えがあっても網に出る）", net === 1);
    } finally {
      globalThis.fetch = orig5;
      if (prevDays === undefined) delete process.env.EXAM_KEYED_PREV_DAYS; else process.env.EXAM_KEYED_PREV_DAYS = prevDays;
      if (prevSnapDay === undefined) delete process.env.EXAM_DB_SNAPSHOT_DAY; else process.env.EXAM_DB_SNAPSHOT_DAY = prevSnapDay;
      rmSync(dir5, { recursive: true, force: true });
    }
  }
  console.log(`${pass} pass / ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
