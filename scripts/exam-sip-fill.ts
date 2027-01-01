// scripts/exam-sip-fill.ts — 今ある試験の問題に「送った資料の読み」（sent_image_properties）の行だけを足した写しを、この作業ツリーの手元に作る（LLM 0・DB は夜に読むだけ）
//
// 2027-01-02 作業員W1（台帳 #2256・統括役 01/02 03時台・KB f1083025・8e23e1eb）:
//   --rebuild は資料の読み以外（会話の写し・切れ・伏せ字）も変わる恐れ＝足す形にする。決め方は scripts/lib/exam-sip-fill.ts（純関数）
//   読む: 抜けの一覧（scripts/exam-sip-coverage.ts --json の gaps）・<exam-dir>/scripts/brain-exam/problems.json・<exam-cache>/full-record-solve*/problems-*.json（読むだけ）
//   書く（この作業ツリーの手元だけ・コミットに入らない・共有の置き場には置かない）:
//     <out-dir>/scripts/brain-exam/problems.json（問題集の全問の写し・抜けの問題だけ資料の読みを足す）
//     <out-dir>/scripts/.out/sip-fill/<置き場>/<problems-*.json>（解き直しの問題の写し・抜けの問題だけ足す）
//     <out-dir>/scripts/.out/sip-fill/report.json（問題ごとの数・自己点検・比べの依頼の問題）と request-sip-compare.txt（比べの依頼の形・係の列には置かない）
//   自己点検（sipFillCheck）が1問でも合わなければ写しを書かない。DB は JST 9〜22時に読まない（始めない・途中で 9時を過ぎたら止めて、済んだ所までを書く）
// 使い方: npx tsx --env-file=.env.local scripts/exam-sip-fill.ts --coverage=<sip-coverage.json> [--exam-dir=] [--cache=] [--out-dir=] [--exclude=aix_log] [--max=N]
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { goldAtOf, sceneOf, type SipProblemLite } from "./lib/exam-sip-coverage";
import {
  sipFillRowsOf, withSipLedger, sipFillCheck, sipFillCheckOk, pickSipCompare, sipCompareCost, SIP_FILL_DEFAULT_EXCLUDE, SIP_FILL_TABLE,
  type SipFillCheck, type SipFillStats, type SipLedgerRow,
} from "./lib/exam-sip-fill";
import { sipExcludePrefixes } from "./lib/exam-ledger-sip";
import { addressNamesOf, maskExamText } from "./lib/brain-exam-mask";
import { applicationMaterialReason } from "../app/lib/test-pii-guard";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const readJson = <T,>(f: string): T | null => { try { return JSON.parse(readFileSync(f, "utf8")) as T; } catch { return null; } };
const jstHour = () => new Date(Date.now() + 9 * 3_600_000).getUTCHours();
const daytime = () => { const h = jstHour(); return h >= 9 && h < 22; };

type Prob = SipProblemLite & { id: string; conv?: string; at: string; ledger?: Record<string, unknown> | null } & Record<string, unknown>;
type Target = { set: "problems" | "frs"; file: string; idx: number; p: Prob; goldAt: number };
type Done = { set: string; id: string; file: string; scene: string; stats: SipFillStats };

async function main() {
  const examDir = resolve(arg("exam-dir", resolve(__dirname, "../../exam-night")));
  const cache = resolve(arg("cache", examCacheRoot()));
  const outDir = resolve(arg("out-dir", resolve(__dirname, "..")));
  const covF = arg("coverage");
  const exclude = arg("exclude") ? sipExcludePrefixes(arg("exclude")) : process.env.EXAM_LEDGER_SIP_EXCLUDE ? sipExcludePrefixes(process.env.EXAM_LEDGER_SIP_EXCLUDE) : SIP_FILL_DEFAULT_EXCLUDE;
  const max = Number(arg("max", "0")) || Infinity;
  if (!covF || !existsSync(covF)) throw new Error("--coverage=<scripts/exam-sip-coverage.ts --json の出力> が要る");
  if (outDir === examDir || (outDir + sep).startsWith(cache + sep)) throw new Error(`書く所（${outDir}）が読む置き場（exam-night・exam-cache）と同じ＝書かない`);
  if (daytime()) throw new Error("昼（JST 9〜22時）は本番の表を読まない（夜に回す）");

  const cov = readJson<{ gaps?: Array<{ set: string; id: string }> }>(covF);
  const gapProblems = new Set((cov?.gaps ?? []).filter((g) => g.set.startsWith("problems")).map((g) => g.id));
  const gapFrs = new Set((cov?.gaps ?? []).filter((g) => g.set.startsWith("frs")).map((g) => g.id));

  // 読む（写しの元）
  const probF = join(examDir, "scripts/brain-exam/problems.json");
  const problems = readJson<Prob[]>(probF) ?? [];
  const files = new Map<string, Prob[]>([[probF, problems]]);
  const targets: Target[] = [];
  problems.forEach((p, idx) => { if (gapProblems.has(p.id)) targets.push({ set: "problems", file: probF, idx, p, goldAt: goldAtOf(p) }); });
  for (const dir of ["full-record-solve", "full-record-solve-openai"]) {
    const dd = join(cache, dir);
    if (!existsSync(dd)) continue;
    for (const f of readdirSync(dd).filter((x) => /^run-.*\.json$/.test(x)).sort()) {
      const run = readJson<{ items?: Array<{ id: string; at: string }>; problemsFile?: string }>(join(dd, f));
      const pf = resolve(run?.problemsFile && existsSync(run.problemsFile) ? run.problemsFile : join(dd, f.replace(/^run-/, "problems-")));
      if (!files.has(pf)) files.set(pf, readJson<Prob[]>(pf) ?? []);
      const list = files.get(pf)!;
      for (const it of run?.items ?? []) {
        if (!gapFrs.has(it.id)) continue;
        const idx = list.findIndex((p) => p.id === it.id);
        if (idx < 0 || targets.some((x) => x.file === pf && x.idx === idx)) continue;
        targets.push({ set: "frs", file: pf, idx, p: list[idx], goldAt: goldAtOf(list[idx], it.at) });
      }
    }
  }
  console.log(`[資料の読みだけを足す]（#2256・LLM 0）抜けの問題 問題集 ${gapProblems.size}・解き直し ${gapFrs.size}（写しの数 ${targets.length}）・除く source の頭 ${exclude.join(",") || "なし"}`);

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY が要る（--env-file=.env.local）");
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const { fetchAllRowsResult } = await import("./lib/fetch-all-rows");
  const convName = new Map<string, string | null>(), convSip = new Map<string, Array<Record<string, unknown>>>();
  const loadConv = async (c: string, s: SupabaseClient) => {
    if (convSip.has(c)) return;
    const { data: cv, error: e1 } = await s.from("conversations").select("customer_name").eq("id", c).maybeSingle();
    if (e1) throw new Error(`conversations: ${e1.message}`);
    const { data, error } = await fetchAllRowsResult<Record<string, unknown>>((a, b) => s.from(SIP_FILL_TABLE).select("*").eq("conversation_id", c).order("created_at").order("image_url").range(a, b), { max: 5000 });
    if (error) throw new Error(`${SIP_FILL_TABLE}: ${error.message}`);
    convName.set(c, ((cv as { customer_name?: string | null } | null)?.customer_name) ?? null);
    convSip.set(c, data ?? []);
  };
  // 伏せの呼び名は buildProblem と同じ（番の前の 60通＋後の 12通のこちらの文）
  const namesOf = async (c: string, at: string): Promise<string[]> => {
    const { data: bef, error: e1 } = await sb.from("messages").select("sender, text").eq("conversation_id", c).lte("created_at", at).order("created_at", { ascending: false }).limit(60);
    const { data: aft, error: e2 } = await sb.from("messages").select("sender, text").eq("conversation_id", c).gt("created_at", at).order("created_at").limit(12);
    if (e1 || e2) throw new Error(`messages: ${(e1 ?? e2)!.message}`);
    return addressNamesOf([...(bef ?? []), ...(aft ?? [])].filter((m) => m.sender !== "customer").map((m) => String(m.text ?? "")));
  };

  const done: Done[] = [];
  const filled = new Map<string, Map<number, SipLedgerRow[]>>();
  let stopped: string | null = null;
  const t0 = Date.now();
  for (const tg of targets) {
    if (done.length >= max) { stopped = `--max=${max} で止めた`; break; }
    if (daytime()) { stopped = `JST ${jstHour()}時を過ぎたので止めた（済み ${done.length}/${targets.length}）`; break; }
    const c = String(tg.p.conv ?? "");
    if (!c) continue;
    await loadConv(c, sb);
    const names = await namesOf(c, tg.p.at);
    const name = convName.get(c) ?? null;
    const r = sipFillRowsOf(convSip.get(c) ?? [], { at: tg.p.at, goldAt: tg.goldAt, exclude, mask: (s) => maskExamText(s, name, names), dropRow: (j) => !!applicationMaterialReason(j) });
    if (!filled.has(tg.file)) filled.set(tg.file, new Map());
    filled.get(tg.file)!.set(tg.idx, r.rows);
    done.push({ set: tg.set, id: tg.p.id, file: tg.file, scene: sceneOf(tg.p), stats: r.stats });
  }

  // 写しを作って自己点検（1つでも合わなければ書かない）
  const checks: Array<{ file: string; check: SipFillCheck; ok: boolean }> = [];
  const outs: Array<{ src: string; dst: string; after: Prob[] }> = [];
  const sipOut = join(outDir, "scripts/.out/sip-fill");
  for (const [src, m] of filled) {
    const before = files.get(src) ?? [];
    const after = before.map((p, i) => (m.has(i) ? withSipLedger(p, m.get(i)!) : p));
    const ids = new Set(before.filter((_, i) => m.has(i)).map((p) => p.id));
    const check = sipFillCheck(before, after, ids);
    checks.push({ file: src, check, ok: sipFillCheckOk(check) });
    const dst = src === probF ? join(outDir, "scripts/brain-exam/problems.json") : join(sipOut, basename(dirname(src)), basename(src));
    outs.push({ src, dst, after });
  }
  const allOk = checks.every((c) => c.ok);
  if (allOk) for (const o of outs) { mkdirSync(dirname(o.dst), { recursive: true }); writeFileSync(o.dst, JSON.stringify(o.after, null, 1)); }

  // 数える
  const sum = (set: string, k: keyof SipFillStats) => done.filter((d) => d.set === set).reduce((a, d) => a + d.stats[k], 0);
  const cnt = (set: string, f: (d: Done) => boolean) => done.filter((d) => d.set === set && f(d)).length;
  const lines: string[] = [];
  for (const set of ["problems", "frs"]) {
    const n = cnt(set, () => true);
    if (!n) continue;
    lines.push(`■ ${set === "problems" ? "問題集" : "解き直し"}: 足した ${n}問（行あり ${cnt(set, (d) => d.stats.rows > 0)}・読みのある行あり ${cnt(set, (d) => d.stats.withFacts > 0)}・行なし ${cnt(set, (d) => d.stats.rows === 0)}）`
      + `・行 ${sum(set, "rows")}（読みあり ${sum(set, "withFacts")}・正解より後の読みを空に ${sum(set, "factsHidden")}）`
      + `・入れなかった行: 番より後 ${sum(set, "afterAt")}・後から足した ${sum(set, "excluded")}・後で埋めてまだ無い ${sum(set, "lateNotYet")}・40行の外 ${sum(set, "overLimit")}・申込の書類 ${sum(set, "appDropped")}`);
  }
  for (const c of checks) {
    const k = c.check;
    lines.push(`■ 自己点検 ${c.file === probF ? "問題集" : basename(c.file)}: ${c.ok ? "OK" : "NG（写しを書かない）"}・${k.n}問のうち資料の読みを除いた hash が同じ ${k.sipFreeSame}・足した ${k.filled}・足さない問題が変わった ${k.untouchedChanged.length}・hash が違う ${k.sipFreeChanged.length}${k.sipFreeChanged.length ? `（${k.sipFreeChanged.slice(0, 8).join(",")}）` : ""}・抜けた ${k.missingAfter.length}・並びが変わった ${k.orderChanged ? "はい" : "いいえ"}`);
  }

  // 比べの問題（問題集の中から・spec がこの作業ツリーと exam-night で同じ・申込の門で外した問題は除く）
  const specHere = new Map((readJson<Array<Record<string, unknown>>>(join(outDir, "scripts/brain-exam/spec.json")) ?? []).map((s) => [String(s.id), JSON.stringify(s)]));
  const specThere = new Map((readJson<Array<Record<string, unknown>>>(join(examDir, "scripts/brain-exam/spec.json")) ?? []).map((s) => [String(s.id), JSON.stringify(s)]));
  const gateEx = new Set((readJson<{ excluded?: Array<{ id: string }> }>(join(examDir, "scripts/brain-exam/gate-excluded.json"))?.excluded ?? []).map((x) => x.id));
  const cands = done.filter((d) => d.set === "problems" && specHere.has(d.id) && specHere.get(d.id) === specThere.get(d.id) && !gateEx.has(d.id)).map((d) => ({ id: d.id, scene: d.scene, withFacts: d.stats.withFacts }));
  const pick = pickSipCompare(cands, 30);
  const cost = sipCompareCost(pick.length);
  const byScene = pick.reduce<Record<string, number>>((a, id) => { const s = cands.find((c) => c.id === id)!.scene; a[s] = (a[s] ?? 0) + 1; return a; }, {});
  lines.push(`■ 比べの問題 ${pick.length}（${Object.entries(byScene).map(([s, n]) => `${s} ${n}`).join("・")}・候補 ${cands.length}）・OpenAI の見込み 1回 約 $${cost.perRun}×off/on＝約 $${cost.total}（上限 各 $${cost.capEach}）`);
  lines.push(`  ${stopped ?? `全部済んだ（${done.length}/${targets.length}・${Math.round((Date.now() - t0) / 1000)}秒）`}${allOk ? "" : "・⚠ 自己点検が合わないので写しを書いていない"}`);
  for (const l of lines) console.log(l);

  mkdirSync(sipOut, { recursive: true });
  const wt = outDir.replace(/\\/g, "/");
  const only = pick.join(",");
  const env = "LLM_TEST_MODE=deepseek-all,EXAM_BRAIN_PROVIDER=openai,EXAM_WRITER_PROVIDER=openai,EXAM_OPENAI_SPARE=off,EXAM_PROVIDER_AUTO=off,EXAM_SHARED_PROBLEMS=off,EXAM_LEDGER_SIP_EXCLUDE=aix_log";
  const req = [
    `# #2256 資料の読み（sent_image_properties）を足した写しで EXAM_LEDGER_SIP の off と on の対（OpenAI・係の列には置いていない・LLM の費用はこの対だけ）`,
    `# 問題 ${pick.length}: ${Object.entries(byScene).map(([s, n]) => `${s} ${n}`).join("・")}（資料の読みが効く場面・写しに読みのある行がある問題だけ）`,
    `# 問題は作業ツリー ${wt} の手元の problems.json（exam-night の写しに資料の読みの行だけを足した物・ほかの欄は hash で同じと確かめた）。--cwd はこの作業ツリー`,
    `# EXAM_SHARED_PROBLEMS=off（共有の置き場から写しを取らない・置かない）・EXAM_LEDGER_SIP_EXCLUDE=aix_log（後から足した行は写しに無いが念のため）`,
    `# 見込み: OpenAI のブレインの段 1問1回 約 $0.12（12/31 se1964oa-on 8問 $0.94）× ${pick.length}問 × 2回 ＝ 約 $${cost.total}。上限 各 $${cost.capEach}`,
    `# 順: off を先に、終わってから on（on の --baseline=sip2256oa-off で悪くなった問題が出る）`,
    ``,
    `# 1) off（今の試験と同じ＝写しに行があっても借りた会話に入れない）`,
    `npx tsx --env-file=.env.local scripts/exam-conductor.ts --add --label=sip2256oa-off --owner=作業員W1 --switch=EXAM_LEDGER_SIP --env-off-ok --cwd="${wt}" --runner=cmd --cap-usd=${cost.capEach} --env=${env},EXAM_LEDGER_SIP=off --cmd="scripts/brain-exam.ts --label=sip2256oa-off --conv=auto --repeat=1 --stage=brain --order=as-is --include-employee --only=${only}"`,
    ``,
    `# 2) on（写しの資料の読みを借りた会話に入れる）`,
    `npx tsx --env-file=.env.local scripts/exam-conductor.ts --add --label=sip2256oa-on --owner=作業員W1 --switch=EXAM_LEDGER_SIP --cwd="${wt}" --runner=cmd --cap-usd=${cost.capEach} --env=${env},EXAM_LEDGER_SIP=on --cmd="scripts/brain-exam.ts --label=sip2256oa-on --conv=auto --repeat=1 --stage=brain --order=as-is --include-employee --only=${only} --baseline=sip2256oa-off"`,
  ].join("\n");
  writeFileSync(join(sipOut, "request-sip-compare.txt"), req + "\n");
  writeFileSync(join(sipOut, "report.json"), JSON.stringify({
    builtAt: new Date().toISOString(), examDir, cache, outDir, exclude, stopped, allOk,
    checks: checks.map((c) => ({ file: c.file, ok: c.ok, ...c.check })),
    outputs: allOk ? outs.map((o) => o.dst) : [],
    done: done.map((d) => ({ set: d.set, id: d.id, file: d.file, scene: d.scene, ...d.stats })),
    compare: { ids: pick, byScene, cost, candidates: cands.length },
  }, null, 1));
  console.log(`書いた: ${join(sipOut, "report.json")}・${join(sipOut, "request-sip-compare.txt")}${allOk ? `・写し ${outs.length}` : ""}`);
}

if (require.main === module) main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
