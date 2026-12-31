// 台本の LLM の費用の記録の決まり（scripts/lib/script-usage-record.ts）と、手元の記録の読みの二重の外し方の単体テスト（LLM も DB も使わない）
// 実行: npx tsx scripts/lib/__tests__/script-usage-record.test.ts（全 PASS で exit 0）
// 2026-12-27 作業員W2（台帳 #600）。統括役 12/27 4時台の4つ（① DB に書けた時は手元に足さない ② 書けなかった時は手元に足す
//   ③ 手元の行を外すのは DB に対になる行が実際にある時だけ・時間の近さで外さない ④ 内訳）のうち ①〜③ をここで見せる（④ は DB の数え・報告に1行）
import { scriptNameOf, aixEvalActionOf, deepseekUsageInput, makeDbElseLocal, judgeCallId, judgeRouteCandidates, judgeDbKey, localJudgeKeys, judgePairer, JUDGE_LOCAL_TOOL, type JudgeDbRow } from "../script-usage-record";
import { readLocalSpendToday, appendLocalSpend } from "../brain-self-review-io";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

let fail = 0, pass = 0;
function ok(name: string, cond: boolean, detail = "") { if (cond) pass++; else { fail++; console.error(`✗ ${name}${detail ? `\n   ${detail}` : ""}`); } }

(async () => {
  // ─── 名札と1行の形 ───
  ok("scriptNameOf: Windows の道・.ts を外す", scriptNameOf("C:\\Users\\x\\repo\\scripts\\now-button-label.ts") === "now-button-label");
  ok("scriptNameOf: / の道・.mjs", scriptNameOf("/repo/scripts/aix-why-anatomy.mjs") === "aix-why-anatomy");
  ok("scriptNameOf: 読めない時は unknown（undefined・空・記号だけ）", scriptNameOf(undefined) === "unknown" && scriptNameOf("") === "unknown" && scriptNameOf("/x/日本語.ts") === "unknown");
  ok("scriptNameOf: 60字で切る", scriptNameOf(`/x/${"a".repeat(80)}.ts`).length === 60);
  ok("aixEvalActionOf: aix_eval:<台本>", aixEvalActionOf("C:\\r\\scripts\\nightly-learning.ts") === "aix_eval:nightly-learning");
  const base = { model: "deepseek-v4-flash", action: "aix_eval:now-button-label", status: 200, replay: false, durationMs: 1234.4, sys: "あ".repeat(120), maxTokens: 200 };
  const r1 = deepseekUsageInput({ ...base, usage: { prompt_cache_miss_tokens: 900, prompt_cache_hit_tokens: 128, completion_tokens: 40 } });
  ok("deepseekUsageInput: 当たらなかった入力＝input_tokens・当たった入力＝cache_read・出力", !!r1 && r1.usage.input_tokens === 900 && r1.usage.cache_read_input_tokens === 128 && r1.usage.output_tokens === 40, JSON.stringify(r1));
  ok("deepseekUsageInput: 秒は丸め・system の頭は 80字・会話は持たない", !!r1 && r1.durationMs === 1234 && r1.sysHead.length === 80 && r1.conversationId === null && r1.errorType === null && r1.maxTokens === 200);
  ok("deepseekUsageInput: usage が無い答えも1行（0で数える＝回数は残る）", JSON.stringify(deepseekUsageInput({ ...base, usage: null })?.usage) === JSON.stringify({ input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 0 }));
  ok("deepseekUsageInput: 録った答えの再生は書かない（払っていない）", deepseekUsageInput({ ...base, replay: true, usage: { completion_tokens: 5 } }) === null);
  ok("deepseekUsageInput: 2xx でない回は書かない（500・429・0）", [500, 429, 0, 302].every((s) => deepseekUsageInput({ ...base, status: s, usage: { completion_tokens: 5 } }) === null));
  ok("deepseekUsageInput: 負の数は 0 に", deepseekUsageInput({ ...base, usage: { prompt_cache_miss_tokens: -3, completion_tokens: -1 } })?.usage.input_tokens === 0);

  // ─── ①② 書く所: DB に書けた時は手元に足さない・書けなかった時は手元に足す ───
  {
    const run = async (writeDb: () => Promise<boolean>, dbOn = true, to = makeDbElseLocal()) => {
      let local = 0, dbCalls = 0;
      const where = await to({ dbOn, writeDb: () => { dbCalls++; return writeDb(); }, appendLocal: () => { local++; } });
      return { where, local, dbCalls };
    };
    const a = await run(async () => true);
    ok("① DB に書けた（true）＝手元に足さない（DB に1回・手元 0）", a.where === "db" && a.local === 0 && a.dbCalls === 1, JSON.stringify(a));
    const b = await run(async () => false);
    ok("② DB に書けなかった（false＝口が無い・断られた・待ちが切れた）＝手元に足す（1回）", b.where === "local" && b.local === 1 && b.dbCalls === 1, JSON.stringify(b));
    const c = await run(async () => { throw new Error("DB が落ちている"); });
    ok("② DB の書き込みが例外＝手元に足す", c.where === "local" && c.local === 1, JSON.stringify(c));
    const d = await run(async () => false, false);
    ok("② DB に書くのを止めている（EXAM_JUDGE_USAGE_LOG=off）＝DB を呼ばずに手元に足す", d.where === "local" && d.local === 1 && d.dbCalls === 0, JSON.stringify(d));
    const e = await run((async () => "ok") as unknown as () => Promise<boolean>);
    ok("悪い入力: true 以外の答え（文字の ok）は書けた扱いにしない＝手元に足す", e.where === "local" && e.local === 1, JSON.stringify(e));
    // 続けて3回書けなければ、残りは DB を待たずに手元へ（DB が落ちた晩に1回ごとの待ちで試験が延びない）。1回でも書ければ数え直し
    const to = makeDbElseLocal({ maxFails: 3 });
    const seq: string[] = []; let calls = 0, locals = 0;
    for (const res of [false, false, true, false, false, false, true, true]) {
      seq.push(await to({ dbOn: true, writeDb: async () => { calls++; return res; }, appendLocal: () => { locals++; } }));
    }
    ok("② 続けて3回書けない後は DB を呼ばずに手元（書けた回で数え直す）", seq.join(",") === "local,local,db,local,local,local,local,local" && calls === 6 && locals === 7, `${seq.join(",")} calls=${calls} locals=${locals}`);
    ok("判定の1回の印: ds:<DeepSeek の答えの id>（前後の空白を外す・120字まで）", judgeCallId("  abc-123 ", () => "x") === "ds:abc-123" && judgeCallId("i".repeat(200), () => "x").length === 120 && judgeCallId("i".repeat(200), () => "x").startsWith("ds:"));
    ok("判定の1回の印: id が無い・文字でない時は作る（ds:local-…）", judgeCallId(undefined, () => "u1") === "ds:local-u1" && judgeCallId(42, () => "u2") === "ds:local-u2" && judgeCallId("  ", () => "u3") === "ds:local-u3");
    ok("悪い入力: 印は Claude のバッチの頭（batch:・batchfb:）で始まらない（答えの id が batch: で始まっても ds: が先）", judgeCallId("batch:abc", () => "x") === "ds:batch:abc" && !judgeCallId("batchfb:x", () => "x").startsWith("batch"));
  }

  // ─── ③ 読む所: 手元の行を外すのは DB に対になる行が実際にある時だけ（1対1・時刻の近さは使わない） ───
  {
    const L = (o: Partial<{ label: string; model: string; cacheMiss: number; cacheHit: number; out: number; reqId: string; tool: string }> = {}) => ({ tool: JUDGE_LOCAL_TOOL, label: "shd1226-off", model: "deepseek-v4-flash", cacheMiss: 900, cacheHit: 128, out: 40, ...o });
    const D = (o: Partial<JudgeDbRow> = {}): JudgeDbRow => ({ route: "script:brain-exam-shd1226-off", action: "exam_judge", model: "deepseek-v4-flash", input_uncached: 900, cache_read: 128, output_tokens: 40, request_id: null, ...o });
    ok("judgeRouteCandidates: 本の回・jc・sel（60字で切る）", JSON.stringify(judgeRouteCandidates("x")) === JSON.stringify(["script:brain-exam-x", "script:brain-exam-jc-x", "script:brain-exam-sel-x"]));
    ok("judgeDbKey・localJudgeKeys: 同じ回は同じ鍵", localJudgeKeys(L()).includes(judgeDbKey(D()) ?? "-"));
    // 印のある行（12/27 からの書く所）
    let p = judgePairer([D({ request_id: "ds-1" })]);
    ok("③ 印のある手元の行は同じ request_id の DB の行がある時だけ外す（待ちが切れた後に DB に入った回）", p.skip(L({ reqId: "ds-1" })) === true && p.paired() === 1);
    ok("③ 同じ DB の行は2回使わない（同じ印の2行目は数える）", p.skip(L({ reqId: "ds-1" })) === false);
    p = judgePairer([D({ request_id: "ds-other" }), D()]);
    ok("③ 印のある手元の行は、中身（route・数）が同じでも印の違う DB の行・印の無い DB の行では外さない（書けなかった回を数え落とさない）", p.skip(L({ reqId: "ds-9" })) === false && p.paired() === 0);
    // 印の無い行（12/27 より前の書く所＝DB と手元の両方に書いた）
    p = judgePairer([D(), D()]);
    const three = [p.skip(L()), p.skip(L()), p.skip(L())];
    ok("③ 印の無い古い行は、同じ鍵の DB の行の数までだけ外す（DB 2・手元 3 → 外す 2・数える 1）", JSON.stringify(three) === "[true,true,false]" && p.paired() === 2, JSON.stringify(three));
    p = judgePairer([D({ request_id: "ds-new" })]);
    ok("③ 印のある DB の行（新しい書く所の DB だけの行）は、印の無い古い手元の行の対にしない", p.skip(L()) === false);
    p = judgePairer([D({ output_tokens: 41 })]);
    ok("③ 同じ名前・同じ時刻でも数が1つ違えば対にしない（時刻の近さでは外さない）", p.skip(L()) === false);
    p = judgePairer([D({ route: "script:brain-exam-jc-cmp1" }), D({ route: `script:${`brain-exam-${"L".repeat(70)}`.slice(0, 60)}` })]);
    ok("③ 判定の比べ（jc）・長い名前（route は 60字で切れる）も対になる", p.skip(L({ label: "cmp1" })) === true && p.skip(L({ label: "L".repeat(70) })) === true);
    // 悪い入力（外してはいけない行・使ってはいけない DB の行）
    p = judgePairer([D({ action: "brain_full" }), D({ route: "script:now-button-label" }), D({ route: null }), D({ model: null }), D({ output_tokens: null })]);
    ok("悪い入力: 判定でない名札・brain-exam の route でない・route やモデルや数が欠けた DB の行は対に使わない", p.skip(L()) === false);
    p = judgePairer([D()]);
    ok("悪い入力: 判定でない道具（ブレインの自己点検・係の読み手）は外さない", p.skip(L({ tool: "brain-self-review" })) === false && p.skip(L({ tool: "exam-conductor-diff-reader" })) === false);
    ok("悪い入力: 名前・モデル・数の欠けた手元の行は外さない", p.skip(L({ label: "" })) === false && p.skip({ tool: JUDGE_LOCAL_TOOL, label: "shd1226-off", model: "deepseek-v4-flash" }) === false && p.skip(L({ model: "" })) === false);
    ok("悪い入力: 名前の一部だけ同じは対にしない（shd1226 と shd1226-off）", p.skip(L({ label: "shd1226" })) === false);
    ok("悪い入力: DB の判定が0の晩は何も外さない", judgePairer([]).skip(L()) === false);
  }

  // ─── 手元の記録の読み（今日の分・対のある行だけ外す） ───
  {
    const dir = mkdtempSync(join(tmpdir(), "sur-")); const f = join(dir, "spend.jsonl");
    const now = new Date("2026-12-27T03:00:00Z"); // JST 12:00
    const at = "2026-12-27T01:00:00Z", old = "2026-12-25T01:00:00Z";
    const J = { tool: JUDGE_LOCAL_TOOL, calls: 1, model: "deepseek-v4-flash", label: "shd1226-off", cacheMiss: 900, cacheHit: 128 };
    // 本番の形（12/26）: shd1226-off は DB と手元に同じ判定が 31回（出力の数を変えて31の別の鍵）＝手元の分は外す
    const db: JudgeDbRow[] = [];
    appendLocalSpend({ ...J, at: old, usd: 5, out: 40 }, f);                                       // 昨日より前（数えない・先に置く＝今日の DB の行を使わせない確かめ）
    for (let i = 0; i < 31; i++) { appendLocalSpend({ ...J, at, usd: 0.002, out: 40 + i }, f); db.push({ route: "script:brain-exam-shd1226-off", action: "exam_judge", model: "deepseek-v4-flash", input_uncached: 900, cache_read: 128, output_tokens: 40 + i, request_id: null }); }
    appendLocalSpend({ ...J, at, usd: 0.01, out: 999, label: "own-only" }, f);                  // 古い書く所で DB に書けなかった回（対なし）
    appendLocalSpend({ ...J, at, usd: 0.004, out: 7, reqId: "ds-late" }, f);                      // 新しい書く所: 待ちが切れたが DB に入った回（対あり）
    db.push({ route: "script:brain-exam-shd1226-off", action: "exam_judge", model: "deepseek-v4-flash", input_uncached: 900, cache_read: 128, output_tokens: 7, request_id: "ds-late" });
    appendLocalSpend({ ...J, at, usd: 0.005, out: 8, reqId: "ds-failed" }, f);                    // 新しい書く所: DB に書けなかった回（対なし）
    db.push({ route: "script:brain-exam-shd1226-off", action: "exam_judge", model: "deepseek-v4-flash", input_uncached: 900, cache_read: 128, output_tokens: 8, request_id: "ds-ok-other" }); // 同じ中身の別の回（DB だけ）
    appendLocalSpend({ at, tool: "brain-self-review", usd: 0.03, calls: 1 }, f);                  // DB に書かない道具
    const plain = readLocalSpendToday(now, f);
    const pair = judgePairer(db);
    const dedup = readLocalSpendToday(now, f, { skip: pair.skip });
    ok("readLocalSpendToday: 外さない時は今まで通り（今日の分の和・skipped 0）", Math.abs(plain.usd - (0.062 + 0.01 + 0.004 + 0.005 + 0.03)) < 1e-9 && plain.skipped.n === 0, JSON.stringify(plain));
    ok("readLocalSpendToday: 対のある 32行（古い 31・待ち切れの 1）だけ外す・対の無い 2行（書けなかった回）と自己点検は数える", dedup.skipped.n === 32 && Math.abs(dedup.skipped.usd - 0.066) < 1e-9 && Math.abs(dedup.usd - (0.01 + 0.005 + 0.03)) < 1e-9, JSON.stringify(dedup));
    ok("readLocalSpendToday: 道具ごとの和にも外した分は入らない", Math.abs((dedup.byTool[JUDGE_LOCAL_TOOL] ?? 0) - 0.015) < 1e-9 && Math.abs((dedup.byTool["brain-self-review"] ?? 0) - 0.03) < 1e-9, JSON.stringify(dedup.byTool));
    ok("readLocalSpendToday: 昨日より前の行は対を使わない（先にある窓の外の行で今日の DB の行を使い切らない・外した額に $5 が入らない）", pair.paired() === 32 && dedup.skipped.usd < 1, `${pair.paired()} ${dedup.skipped.usd}`);
    rmSync(dir, { recursive: true, force: true });
  }

  console.log(`script-usage-record: ${pass} 通過 / ${fail} 失敗`);
  if (fail) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
