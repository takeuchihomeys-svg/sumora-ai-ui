// scripts/lib/__tests__/rag-quality-night.test.ts — #1889 晩の鎖の純関数と台本の字の点検（DB/LLM なし）
// 2026-12-30 作業員W1（台帳 #1889・統括役 12/30 の決め: 置き場は鎖の終わり・費用の記録は recordAltUsageChecked で1回ごとに1行・終わりに「書けた N/M 回・$x」・
//   止める RAG_QUALITY_NIGHT=off・空きメモリの線は同じ埋め込みの段と同じ 500MB 待ち10分（案A）・飛ばした晩は「飛ばした: メモリ」と見える形・
//   段階の絞りは本番のスイッチの記録 brain_switch_versions から同じ値を読む・本番との重なりは行の detail に毎晩残し、下がったら見える形）。
//   見る物: ①費用の記録の1行の形（単価の表にある model）②HTTP の番号と訳 ③重なりの下がり ④終わりの1行（160字の内・大事な順）⑤飛ばした1行（関所の本物の文で）
//   ⑥台本の字（記録は埋め込みの1回ごと・関所・本番のスイッチの記録の2つの名だけ・終わりは exitCode・重なりの見張りは行を作る前に detail へ）
// 実行: npx tsx scripts/lib/__tests__/rag-quality-night.test.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  RAG_EMBED_ACTION, RAG_EMBED_MODEL, RAG_EMBED_SYS_HEAD, RAG_MIRROR_DROP_PT, RAG_MIRROR_MIN_RATE, RAG_NIGHT_TAIL_MAX,
  ragEmbedStatusOf, ragEmbedUsageOf, ragMirrorDropOf, ragNightSkipLineOf, ragNightTailOf,
} from "../rag-quality";
import { altPriceOf } from "../../../app/lib/llm-price";
import { requireFreeMemMb } from "../free-mem-guard";

let n = 0, ng = 0;
const ok = (c: boolean, what: string, d?: unknown) => { n++; if (!c) { ng++; console.log(`  NG  ${what}${d !== undefined ? `  ${JSON.stringify(d)}` : ""}`); } };

// ① 費用の記録の1行（recordAltUsageChecked に渡す形）
{
  const u = ragEmbedUsageOf({ tokens: 6789.4, status: 200, errorType: null, durationMs: 812.6 });
  ok(u.model === "text-embedding-3-small" && u.model === RAG_EMBED_MODEL && u.action === "audit_rag_quality_embed" && u.action === RAG_EMBED_ACTION, "model と action の名札", u);
  ok(u.conversationId === null && u.sysKeyFull === null && u.maxTokens === null, "会話・鍵・上限は持たない");
  ok(u.usage.input_tokens === 6789 && u.usage.output_tokens === 0 && u.usage.cache_read_input_tokens === 0, "トークンは入力だけ（整数）", u.usage);
  ok(u.status === 200 && u.errorType === null && u.durationMs === 813, "status・訳・時間（整数）");
  ok(u.sysHead === RAG_EMBED_SYS_HEAD && /^【RAG の効きの数の埋め込み】/.test(String(u.sysHead)), "sys_head で経路が読める");
  ok(!("requestId" in u) && !("stream" in u), "要らない欄は足さない");
  const z = ragEmbedUsageOf({ tokens: Number.NaN, status: 0, errorType: "timeout", durationMs: -3 });
  ok(z.usage.input_tokens === 0 && z.durationMs === 0 && z.status === 0 && z.errorType === "timeout", "数でない・負は 0", z);
  ok(ragEmbedUsageOf({ tokens: -5, status: 429, errorType: "http_429", durationMs: 10 }).usage.input_tokens === 0, "負のトークンは 0");
  const p = altPriceOf(RAG_EMBED_MODEL);
  ok(!!p && p.in === 0.02 && p.out === 0, "model は単価の表にある（費用の記録で数えられる・0.02/M）", p);
}
// ② HTTP の番号と訳
{
  const S = ragEmbedStatusOf;
  ok(JSON.stringify(S({ ok: true, vectors: [[1], [2]] })) === JSON.stringify({ status: 200, errorType: null }), "返った＝200");
  ok(JSON.stringify(S({ ok: true, vectors: [null, [1]] })) === JSON.stringify({ status: 200, errorType: null }), "一部だけ返っても 200");
  ok(JSON.stringify(S({ ok: true, vectors: [null, null] })) === JSON.stringify({ status: 0, errorType: "no_vector" }), "1つも無い（鍵なしの空の戻り）＝0 no_vector");
  ok(JSON.stringify(S({ ok: true, vectors: [] })) === JSON.stringify({ status: 0, errorType: "no_vector" }), "空の戻り＝0 no_vector");
  ok(JSON.stringify(S({ ok: false, error: new Error("OpenAI embeddings HTTP 429: rate limit") })) === JSON.stringify({ status: 429, errorType: "http_429" }), "HTTP 429 はその番号");
  ok(JSON.stringify(S({ ok: false, error: new Error("OpenAI embeddings HTTP 500: ") })) === JSON.stringify({ status: 500, errorType: "http_500" }), "HTTP 500 はその番号");
  ok(S({ ok: false, error: new Error("OpenAI embeddings HTTP 4290") }).errorType === "error", "3桁でない番号は拾わない");
  const te = new Error("The operation was aborted due to timeout"); te.name = "TimeoutError";
  ok(JSON.stringify(S({ ok: false, error: te })) === JSON.stringify({ status: 0, errorType: "timeout" }), "時間切れ＝0 timeout");
  if (typeof DOMException !== "undefined") ok(S({ ok: false, error: new DOMException("The operation was aborted due to timeout", "TimeoutError") }).errorType === "timeout", "AbortSignal.timeout の例外（DOMException）も timeout");
  ok(JSON.stringify(S({ ok: false, error: new TypeError("fetch failed") })) === JSON.stringify({ status: 0, errorType: "error" }), "網の失敗＝0 error");
  ok(S({ ok: false, error: "x" }).errorType === "error" && S({ ok: false, error: null }).errorType === "error", "文字や null でも落ちない");
}
// ③ 本番との重なりの下がり
{
  ok(RAG_MIRROR_MIN_RATE === 0.75 && RAG_MIRROR_DROP_PT === 0.05, "線 75%・下がり 5点");
  const a = ragMirrorDropOf(0.826, null);
  ok(a.warn === null && a.now === 0.826 && a.prev === null && a.prevDay === null && a.drop === null, "前の晩なし・線の上＝見張りの文なし", a);
  const b = ragMirrorDropOf(0.7, null);
  ok(!!b.warn && b.warn.startsWith("⚠ 本番との重なり 70%") && b.warn.includes("線 75% の下"), "線の下は ⚠", b.warn);
  const c = ragMirrorDropOf(0.78, { day: "2026-12-30", rate: 0.83 });
  ok(c.drop === 0.05 && !!c.warn && c.warn.includes("前の晩（2026-12-30）の 83% から 5点下がった") && c.prevDay === "2026-12-30", "5点の下がりは ⚠（小数のずれで落とさない）", c);
  ok(ragMirrorDropOf(0.79, { day: "2026-12-30", rate: 0.83 }).warn === null, "4点の下がりは見張りの文なし");
  const d = ragMirrorDropOf(0.86, { day: "2026-12-30", rate: 0.83 });
  ok(d.warn === null && d.drop === -0.03, "上がった時は文なし（drop は負）", d);
  const e = ragMirrorDropOf(0.7, { day: "2026-12-30", rate: 0.8 });
  ok(!!e.warn && e.warn.includes("線 75% の下・前の晩"), "線の下と下がりの両方は並べる", e.warn);
  const f = ragMirrorDropOf(null, { day: "2026-12-30", rate: 0.83 });
  ok(f.now === null && f.drop === null && f.warn === null && f.prev === 0.83, "今が数えられない晩は文なし（前の晩は残す）", f);
  ok(ragMirrorDropOf(Number.NaN, null).now === null && ragMirrorDropOf(0.8, { day: "x", rate: Number.NaN }).prev === null, "数でない値は null");
  ok(!!ragMirrorDropOf(0.8, { day: "2026-12-30", rate: 0.83 }, { dropPt: 0.03 }).warn, "線と下がりは引数で変えられる");
}
// ④ 終わりの1行
{
  const base = { day: "2026-12-30", write: true, wrote: 3, why: null, rates: { knowledge: 0.153, reply_examples: 0.278, aix_examples: 0.192 }, mirror: { now: 0.826, prev: null, warn: null }, usage: { ok: 278, calls: 278, usd: 0.0375 } };
  const s = ragNightTailOf(base);
  ok(s === "RAG の効きの数 2026-12-30: 書いた 3行・費用の記録 書けた 278/278 回・$0.0375・重なり 83%（前の晩 -）・ナレッジ 15%・返信の手本 28%・AIX の手本 19%", "ふつうの晩の1行", s);
  ok(s.length <= RAG_NIGHT_TAIL_MAX && RAG_NIGHT_TAIL_MAX === 160, "160字の内（係が切る長さ）", s.length);
  const w = ragNightTailOf({ ...base, mirror: { now: 0.7, prev: 0.83, warn: "⚠ …" } });
  ok(w.includes("重なり 70%（前の晩 83%）⚠"), "下がった晩は ⚠", w);
  ok(ragNightTailOf({ ...base, write: false }).startsWith("RAG の効きの数 2026-12-30: 書かない（--write なし）"), "--write なし");
  const long = ragNightTailOf({ ...base, wrote: 0, why: `quality_daily: ${"x".repeat(300)}`, usage: { ok: 9999, calls: 10000, usd: 12.3456 }, rates: { knowledge: 1, reply_examples: 1, aix_examples: 1 }, mirror: { now: 1, prev: 1, warn: "⚠" } });
  ok(long.length <= 160 && long.includes("書けた 9999/10000 回・$12.3456") && long.startsWith("RAG の効きの数 2026-12-30: 書かない（quality_daily: xxx"), "長い訳でも費用の記録は切れない", long);
  const nul = ragNightTailOf({ ...base, rates: {}, mirror: { now: null, prev: null, warn: null }, usage: { ok: 0, calls: 0, usd: Number.NaN } });
  ok(nul.includes("書けた 0/0 回・$0.0000") && nul.includes("重なり -（前の晩 -）") && nul.includes("ナレッジ -"), "数が無い時は -", nul);
}
// ⑤ 飛ばした1行（関所の本物の文で）
void (async () => {
  let msg = "";
  try { await requireFreeMemMb(500, { read: () => 432, waitMin: 0, label: "#1889 RAG の効きの数" }); } catch (e) { msg = e instanceof Error ? e.message : String(e); }
  const l = ragNightSkipLineOf("2026-12-30", msg, { minFree: 500, waitMin: 10 });
  ok(msg.includes("流さない") && l === "飛ばした: メモリ（RAG の効きの数 2026-12-30・空き 432MB・線 500MB・待ち 10分＝quality_daily rag:* は書いていない）", "関所の文から空きを読む", { msg, l });
  ok(l.startsWith("飛ばした: メモリ") && l.length <= 160, "頭は「飛ばした: メモリ」・160字の内");
  ok(ragNightSkipLineOf("2026-12-30", "何か別の例外", { minFree: 500, waitMin: 10 }).includes("空き ?MB"), "空きが読めない時は ?");

  // ⑥ 台本の字（scripts/audit-rag-quality.ts）
  const ROOT = join(__dirname, "..", "..", "..");
  const src = readFileSync(join(ROOT, "scripts/audit-rag-quality.ts"), "utf8").replace(/\r\n/g, "\n");
  ok(/import \{ recordAltUsageChecked, setScriptRouteLabel \} from "\.\.\/app\/lib\/llm-usage-recorder";/.test(src) && src.includes('setScriptRouteLabel("script:audit-rag-quality");'), "費用の記録の口と route の名");
  ok((src.match(/embedTexts\(/g) ?? []).length === 1 && (src.match(/await recordEmbed\(/g) ?? []).length === 1, "埋め込みを呼ぶ所は1か所・記録も1か所", { e: (src.match(/embedTexts\(/g) ?? []).length, r: (src.match(/await recordEmbed\(/g) ?? []).length });
  ok(/for \(let attempt = 0; attempt < 2 && !res; attempt\+\+\) \{\n\s+const ta = Date\.now\(\);\n\s+let err: unknown = null;\n\s+try \{ res = await embedTexts\(chunk\); \} catch \(e\) \{ err = e; \}\n(?:\s+\/\/[^\n]*\n)?\s+await recordEmbed\(/.test(src), "記録は1回ごと（やり直しの回も・成功も失敗も同じ1行）");
  ok(src.includes("recordAltUsageChecked(ragEmbedUsageOf({ tokens, ...st, durationMs }), 15_000)") && src.includes("usageRec.calls++;"), "書けたかを数える（回数と書けた数）");
  ok(/await requireFreeMemMb\(MIN_FREE_MB, \{ waitMin: WAIT_MIN, label: "#1889 RAG の効きの数" \}\); \}\n\s+catch \(e\) \{ console\.log\(ragNightSkipLineOf\(DAY, [^\n]*\); process\.exitCode = 3; return; \}/.test(src), "関所で流さない晩は飛ばした1行・終わりの番号 3（process.exit にしない）");
  ok(/const MIN_FREE_MB = Math\.max\(0, Number\(arg\("min-free", ""\)\) \|\| 500\);/.test(src) && /const WAIT_MIN = Math\.max\(0, Number\(arg\("wait-min", "0"\)\) \|\| 0\);/.test(src), "線の既定 500MB・待ちは引数で");
  const iGate = src.indexOf("await requireFreeMemMb("), iRead = src.indexOf('sb.from("rollout_overrides")');
  ok(iGate > 0 && iRead > iGate, "関所は DB を読む前");
  ok(src.includes('sb.from("brain_switch_versions").select("hash, switches, last_seen_at").order("last_seen_at", { ascending: false }).limit(1)'), "本番のスイッチの記録は最新の1行だけ読む");
  ok((src.match(/\.switches\b/g) ?? []).length === 1 && src.includes("parseSwitchText(String(row.switches"), "スイッチの記録の文は parseSwitchText に渡すだけ（出力しない）");
  ok(src.includes("for (const k of [STATE_FILTER_SWITCH, `${STATE_FILTER_SWITCH}_STAGE`]) if (sw[k] !== undefined) prodSw[k] = sw[k];"), "取るのは段階の絞りの2つの名（引く数のスイッチの2つの名は下の行・ほかの名は取らない）");
  ok(src.includes("stageOn(STATE_FILTER_SWITCH, conv, prodSw, overrides, STATE_FILTER_DEFAULT)"), "段は本番と同じ順（表の行 → 記録の値 → コードの既定）");
  // 2026-12-31 7時台 W1（台帳 #2092 ②）: 引く数のスイッチ（表の行と本番の記録は今ある1回ずつの読みに足すだけ・番ごとの読みは増やさない・off の間は今と1字も同じ）
  ok((src.match(/sb\.from\("rollout_overrides"\)/g) ?? []).length === 1 && src.includes('.in("switch_name", [STATE_FILTER_SWITCH, FETCH60_SWITCH]).limit(10);')
    && (src.match(/sb\.from\("brain_switch_versions"\)/g) ?? []).length === 1, "表と本番の記録の読みは1回ずつのまま（引く数の名は同じ読みに足す）");
  ok(src.includes("for (const k of [FETCH60_SWITCH, `${FETCH60_SWITCH}_STAGE`]) if (sw[k] !== undefined) prodSw[k] = sw[k];") && (src.match(/prodSw\[k\] = sw\[k\]/g) ?? []).length === 2, "記録から取るのは絞りと引く数の2つずつの名だけ");
  ok(src.includes('const FETCH60_SWITCH = "BRAIN_RAG_KNOWLEDGE_FETCH60";') && src.includes('const FETCH60_DEFAULT: Stage = { kind: "off" };')
    && readFileSync(join(ROOT, "app/lib/brain-rag-state-filter.ts"), "utf8").includes('return stagedOn("BRAIN_RAG_KNOWLEDGE_FETCH60", env, STAGE_OFF);'), "引く数のスイッチの名と既定 off（本番の stagedOn と同じ）");
  ok(src.includes('const fetch60Of = (conv: string) => STATE_FILTER_ARG === "auto" && stageOn(FETCH60_SWITCH, conv, prodSw, overrides, FETCH60_DEFAULT);'), "引く数の段も本番と同じ順・手の数え（--state-filter=on|off）は off");
  ok(src.includes("const sf = ((data ?? []) as RolloutOverride[]).filter((o) => o.switch_name === STATE_FILTER_SWITCH);") && src.includes("if (sf.length) filterSrc = `表の段 ${sf.map((o) => o.stage).join(\"・\")}`;")
    && src.includes("const eff = overrides.some((o) => o.switch_name === STATE_FILTER_SWITCH) ? null"), "絞りの訳は絞りの行だけで作る（引く数の行が無い間は今と同じ字）");
  ok(src.includes("match_count: ragKnowledgeMirrorFetchOf(spK.fetch, j.filterOn, j.fetch60),") && src.includes("ragWatchKnOf(j.watchLayer, j.watchN, ragKnowledgeMirrorFetchOf(spK.fetch, j.filterOn, j.fetch60))")
    && src.includes("prodRows: ragWatchRowsOf(ragAtTimeOf(kp, j.sendAtMs), j.watchN),") && !src.includes("match_count: spK.fetch,"), "RPC と見張りの写しは同じ引く数（見張りの番は本番がその番で引いた数まで）");
  ok((src.match(/await rpc<KnRow>\(/g) ?? []).length === 2, "ナレッジの RPC は番ごとに2回のまま（本番の問い・正解の文）");
  ok(src.includes("state_filter: ragStateFilterDetailOf({") && src.includes("const f60 = ragFetch60LineOf(side.fetch60Turns, fetch60Src); if (f60) console.log(f60);")
    && src.includes("if (filterOn) { side.filterOnTurns++; if (fetch60) side.fetch60Turns++; } else side.filterOffTurns++;"), "on の番が 0 の晩は detail も出力も前と同じ（数えるのは絞り on の番だけ）");
  const iWatch = src.indexOf("kn.extra.mirror_watch = {"), iRows = src.indexOf("const rows = ragQualityRowsOf(DAY, per);");
  ok(iWatch > 0 && iRows > iWatch && src.includes('select("day, metric, value, mr:detail->extra->mirror->>rate")'), "重なりの見張りは行を作る前に detail へ（前の晩の重なりを読む）");
  const iTail = src.indexOf("console.log(ragNightTailOf("), iEnd = src.lastIndexOf("})().catch(");
  const after = src.slice(iTail + 1, iEnd);
  ok(iTail > 0 && !after.includes("console.log(") && after.includes("process.exitCode = why || usageRec.ok < usageRec.calls ? 1 : 0;"), "終わりの1行が stdout の最後・終わりは exitCode（書けない回があれば 1）");
  const iife = src.slice(src.indexOf("(async () => {"), iEnd);
  ok(!/process\.exit\(/.test(iife), "主の中に process.exit が無い（書いた後の口の閉じる途中の落ちを避ける）");
  ok(!/console\.(log|warn|error)\([^\n]*\b(prodSw|sw)\b/.test(src), "スイッチの値は出力しない（段の訳の文だけ）");

  console.log(`rag-quality-night: ${n - ng} OK / ${ng} NG`);
  if (ng) process.exitCode = 1;
})();
