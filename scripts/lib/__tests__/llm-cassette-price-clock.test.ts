// 2026-12-29 作業員W2（#2037 (A)）: 録音の「新しく呼んだ $」は本当の今で額を出す（試験の時計＝仮の今で DeepSeek の混雑2倍を決めない）
// 実行: npx tsx scripts/lib/__tests__/llm-cassette-price-clock.test.ts（自己完結・LLM も DB も使わない。全 PASS で exit 0）
//   実物の形: 12/28 の rs1893 の子（本当の時刻は月曜 UTC 10:13〜10:35＝混雑でない）で、仮の今（元の番の平日の混雑の時刻）で2倍にした
//   brain_full $0.1390 対 記録 $0.0874（1.59倍）。DeepSeek は本当の時刻で2倍を取る（12/29 10:11 の4回で残高 −$0.07・記録の2倍ありが $0.0732）
import { mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeCassetteFetch, flushCassette, type CassetteStats, type CassetteMode } from "../llm-cassette";
import { installExamClock, setExamClockSigned, realNow } from "../exam-clock";
import { altUsageUsd, isDeepseekPeakAt } from "../../../app/lib/llm-price";

let fail = 0, pass = 0;
function ok(name: string, cond: boolean, detail = "") { if (cond) { pass++; console.log(`✓ ${name}`); } else { fail++; console.error(`✗ ${name}${detail ? `\n   ${detail}` : ""}`); } }

const dir = mkdtempSync(join(tmpdir(), "cassette-price-clock-"));
const newStats = (mode: CassetteMode): CassetteStats => ({ mode, dir, total: { real: 0, realUsd: 0, replayed: 0, replayUsd: 0, missed: 0, unrecordable: 0 }, byAction: new Map(), byTag: new Map(), misses: [] });
const USAGE = { prompt_cache_miss_tokens: 10_000, prompt_cache_hit_tokens: 2_000, completion_tokens: 1_000 };
let innerCalls = 0;
const inner = async () => {
  innerCalls++;
  return new Response(JSON.stringify({ id: `ds-${innerCalls}`, model: "deepseek-v4-pro", choices: [{ message: { content: "{}" } }], usage: USAGE }), { status: 200, headers: { "content-type": "application/json" } });
};
const URL_DS = "https://api.deepseek.com/chat/completions";
const req = (content: string) => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ model: "deepseek-v4-pro", messages: [{ role: "user", content }] }) });
const quiet = () => {};
const entryFiles = (): string[] => {
  const out: string[] = [];
  for (const d of readdirSync(dir)) { const p = join(dir, d); if (!statSync(p).isDirectory() || d.startsWith("_")) continue; for (const f of readdirSync(p)) if (f.endsWith(".json")) out.push(join(p, f)); }
  return out;
};

(async () => {
  // 本当の今と、混雑かどうかが逆になる仮の今（2週間の中で1時間ずつ戻って探す）
  const realMs = realNow();
  const realPeak = isDeepseekPeakAt(realMs);
  let fakeMs = NaN;
  for (let t = Math.floor(realMs / 3_600_000) * 3_600_000 - 30 * 60_000; t > realMs - 14 * 86_400_000; t -= 3_600_000) if (isDeepseekPeakAt(t) !== realPeak) { fakeMs = t; break; }
  ok("下ごしらえ: 混雑かどうかが本当の今と逆の仮の今がある", Number.isFinite(fakeMs));
  const base = altUsageUsd({ model: "deepseek-v4-pro", input_uncached: USAGE.prompt_cache_miss_tokens, cache_read: USAGE.prompt_cache_hit_tokens, output_tokens: USAGE.completion_tokens, created_at: null });
  const realUsd = base * (realPeak ? 2 : 1), fakeUsd = base * (realPeak ? 1 : 2);
  ok("下ごしらえ: 2つの額は違う", Math.abs(realUsd - fakeUsd) > 1e-9, `${realUsd} ${fakeUsd}`);

  // ① 試験の時計を入れて仮の今にする（brain-exam の FROZEN の回と同じ: Date.now()／new Date() だけ戻る）
  installExamClock();
  setExamClockSigned(realNow() - fakeMs);
  ok("下ごしらえ: Date.now() は仮の今", Math.abs(Date.now() - fakeMs) < 5_000, `${new Date(Date.now()).toISOString()} 対 ${new Date(fakeMs).toISOString()}`);

  const sRec = newStats("record");
  const fRec = makeCassetteFetch(inner, { mode: "record", dir, stats: sRec, env: {}, log: quiet, transportFp: "" });
  const r1 = await fRec(URL_DS, req("判定の問い 1"));
  await r1.text();
  await flushCassette();
  ok("録った: 本当に呼んだのは1回", innerCalls === 1 && sRec.total.real === 1, `inner=${innerCalls} real=${sRec.total.real}`);
  ok("★ 新しく呼んだ $ は本当の今の額（仮の今の混雑で2倍・半分にしない）", Math.abs(sRec.total.realUsd - realUsd) < 1e-9, `realUsd=${sRec.total.realUsd} 本当の今=${realUsd} 仮の今=${fakeUsd}`);
  ok("★ 仮の今の額ではない", Math.abs(sRec.total.realUsd - fakeUsd) > 1e-9);

  const files = entryFiles();
  ok("録音は1つ", files.length === 1, String(files.length));
  const e = files.length ? JSON.parse(readFileSync(files[0], "utf8")) as { firstAt: string; responses: Array<{ at: string; usd: number }> } : null;
  ok("録音の usd も本当の今の額（再生の「呼んでいたら幾ら」に使う）", !!e && Math.abs(e.responses[0].usd - realUsd) < 1e-9, JSON.stringify(e?.responses[0]?.usd));
  ok("録った時刻の控え（at・firstAt）は今のまま＝試験の時計の仮の今", !!e && Math.abs(Date.parse(e.responses[0].at) - fakeMs) < 60_000 && Math.abs(Date.parse(e.firstAt) - fakeMs) < 60_000, `${e?.responses[0]?.at} ${e?.firstAt}`);

  // ② 再生は呼ばない・「呼んでいたら幾ら」は録った額
  const sRep = newStats("replay");
  const fRep = makeCassetteFetch(inner, { mode: "replay", dir, stats: sRep, env: {}, log: quiet, transportFp: "" });
  const r2 = await fRep(URL_DS, req("判定の問い 1"));
  await r2.text();
  ok("再生: 呼ばない", innerCalls === 1 && sRep.total.replayed === 1 && sRep.total.real === 0, `inner=${innerCalls} replayed=${sRep.total.replayed}`);
  ok("再生: 呼んでいたら幾ら＝本当の今で録った額", Math.abs(sRep.total.replayUsd - realUsd) < 1e-9, String(sRep.total.replayUsd));

  // ③ 試験の時計を戻した時（ずらし 0）も同じ額の出し方（本当の今）
  setExamClockSigned(0);
  const sRec2 = newStats("record");
  const fRec2 = makeCassetteFetch(inner, { mode: "record", dir, stats: sRec2, env: {}, log: quiet, transportFp: "" });
  const r3 = await fRec2(URL_DS, req("判定の問い 2"));
  await r3.text();
  await flushCassette();
  const realUsd2 = base * (isDeepseekPeakAt(realNow()) ? 2 : 1);
  ok("ずらし 0: 本当の今の額", Math.abs(sRec2.total.realUsd - realUsd2) < 1e-9, `${sRec2.total.realUsd} ${realUsd2}`);

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
