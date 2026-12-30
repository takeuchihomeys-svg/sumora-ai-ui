// scripts/precog-rate.ts — 第2の竹内の先回りの率（台帳 #2094・柱7）。既定は読むだけ・LLM 0・--write の時だけ quality_daily に1行
//   npx tsx --env-file=.env.local scripts/precog-rate.ts [--days=30] [--tau=0.3] [--samples=20] [--write]
//     [--embed [--tau-embed=0.5]]（v1.2 ②: 埋め込みの近さ・OpenAI text-embedding-3-small・約 $0.003／回・費用は llm_usage_logs に1回ずつ）
//     [--use=v11|v12p|v12e|v12pe]（見本と --write に使う数え方・既定は --embed なら v12pe・無ければ v12p）
// 2026-12-30 統括役（竹内さん 12/29 23時台・12/30 0時台・KB 36f1b051・74acc18d）: 決めと形は scripts/lib/precog-rate.ts の頭の注。
//   読む: owner_pointers（指摘・days 日）・work_items（題だけ・found_gap と流れの点検の行・days＋30 日）・brain_weaknesses（題と症状・同じ日数）。
//   台帳の行は題だけ見る（next_step は後から書き足されるので、指摘の後の言葉で当たりにしない）。
//   --samples=<N>: τ を決める見本（線のすぐ上の当たり N 本・すぐ下の外れ N 本）を印字する（画面だけ・どこにも書かない）
// 2026-12-30 統括役（v1.2・#2094 の手①②）: 4通りの数え方を並べて出す（v1.1＝字の組・分母 弱い型／v1.2 ①＝分母 指摘の言葉だけ／
//   ②＝埋め込みの近さ／①②）。近さの分かれ方（分母の指摘ごとの一番近い行の近さの 25・50・75・90%）も出す＝τ を見本で決める材料
// 2026-12-30 統括役（v1.3・#2094）: v1.2 の見本で近さの線1本では同じ型かを分けられなかった（線の上に別の型・線の下に同じ型）→
//   --judge（--embed が要る）: 分母の指摘ごとに近さで候補 k 本に絞り、同じ弱い所を先に書いていたかを DeepSeek に聞く。
//   渡すのは指摘の言葉と行の題だけ（弱い所の表も題だけ・症状は渡さない）・maskForEmbedding で伏せてから piiValueSignal の網（当たれば送らない）。
//   DeepSeek は夜だけ（JST 22〜8時・昼は止める）。費用は1回ごとに llm_usage_logs（action precog_judge）。
//   --judge-dry: 候補と問いを作って網まで通し、DeepSeek は呼ばない（昼も可・見本の問いを2つ出す）
//   [--k=3] [--floor=0.4] [--judge-max=N]（頭の N 本だけ）[--labels=<file>]（目で読んだ組 [{p, src, id, same}] と判定の一致・候補に入ったか）
//   --write に --judge を付けると v1.3 の数を書く
import { createClient } from "@supabase/supabase-js";
import { fetchAllRows } from "./lib/fetch-all-rows";
import { PRECOG_LOOKBACK_DAYS, PRECOG_METRIC, PRECOG_TAU, precogCosine, precogRateOf, precogUnitsOf, type PrecogPointer, type PrecogPrior, type PrecogRate, type PrecogSimOf } from "./lib/precog-rate";
import { PRECOG_JUDGE_FLOOR, PRECOG_JUDGE_K, PRECOG_JUDGE_SYSTEM, PRECOG_JUDGE_VERSION, parsePrecogJudge, precogCandidatesOf, precogCounted, precogJudgeUser, precogJudgedRateOf, type PrecogJudged, type PrecogUnit } from "./lib/precog-rate";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => process.argv.includes(`--${k}`);
const D = 86_400_000;
const FLOW_PREFIX = "改善の流れの詰まり: ";
const EMBED_CHARS = 600;
const jstDay = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);
const head = (s: string | null | undefined, n: number) => [...String(s ?? "").replace(/\s+/g, " ")].slice(0, n).join("");

/** 文ごとの埋め込み（64 文ずつ・1回ごとに費用を llm_usage_logs に1行） */
async function embedAll(texts: string[]): Promise<Map<string, number[]>> {
  const { embedTexts } = await import("../app/lib/design-knowledge-rag-server");
  const { recordAltUsageChecked } = await import("../app/lib/llm-usage-recorder");
  const out = new Map<string, number[]>();
  let tokens = 0, calls = 0, wrote = 0;
  for (let i = 0; i < texts.length; i += 64) {
    const part = texts.slice(i, i + 64);
    const t0 = Date.now();
    const e = await embedTexts(part.map((t) => t.slice(0, EMBED_CHARS)));
    calls++;
    tokens += e.tokens;
    part.forEach((t, j) => { const v = e.vectors[j]; if (v) out.set(t, v); });
    const ok = await recordAltUsageChecked({ model: "text-embedding-3-small", action: "precog_rate_embed", conversationId: null,
      usage: { input_tokens: e.tokens, output_tokens: 0, cache_read_input_tokens: 0 }, status: 200, errorType: null,
      durationMs: Date.now() - t0, sysHead: "【先回りの率の埋め込み】precog-rate #2094", sysKeyFull: null, maxTokens: null });
    if (ok) wrote++;
  }
  console.log(`  埋め込み: ${out.size}/${texts.length} 文・${calls} 回・${tokens} トークン（約 $${((tokens / 1e6) * 0.02).toFixed(4)}）・費用の記録 ${wrote}/${calls} 行`);
  return out;
}

type Label = { p: number; src: PrecogPrior["src"]; id: number; same: boolean };
const JUDGE_MAX_TOKENS = 80;

/** 頭から順に n 本ずつ並べて回す（結果は元の並び） */
async function pool<T>(xs: T[], n: number, fn: (x: T, i: number) => Promise<void>): Promise<void> {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, xs.length) }, async () => { while (i < xs.length) { const j = i++; await fn(xs[j], j); } }));
}

/** v1.3 の判定（dry は DeepSeek を呼ばない）。1回ごとに費用を llm_usage_logs に1行・読めない答えは同じ問いで1回だけ読み直す */
async function judgeAll(units: PrecogUnit[], priors: PrecogPrior[], simOf: PrecogSimOf, judgeTextOf: Map<string, string>, o: { k: number; floor: number; dry: boolean }) {
  const { callDeepSeek, VISION_ALT_MODEL_DEFAULT } = await import("../app/lib/vision-alt-provider");
  const { recordAltUsageChecked } = await import("../app/lib/llm-usage-recorder");
  const { maskForEmbedding } = await import("../app/lib/pii-mask");
  const { piiValueSignal, testPiiRefusal } = await import("../app/lib/test-pii-guard");
  const rows: PrecogJudged[] = new Array(units.length);
  const prompts: string[] = [];
  let stopped = 0, calls = 0, wrote = 0, tin = 0, thit = 0, tout = 0;
  await pool(units, 4, async (u, j) => {
    const cands = precogCandidatesOf(u, priors, { simOf, k: o.k, floor: o.floor });
    const base = { ids: u.ids, said_at: u.said_at, kinds: u.kinds, cands };
    if (!cands.length) { rows[j] = { ...base, same: null, why: "候補なし" }; return; }
    const user = maskForEmbedding(precogJudgeUser(u.quote, cands.map((c) => ({ text: judgeTextOf.get(`${c.src}:${c.id}`) ?? c.text }))));
    const sig = piiValueSignal(user) ?? testPiiRefusal(process.env, user, "先回りの率の判定");
    if (sig) { stopped++; rows[j] = { ...base, same: undefined, why: "網で止めた" }; return; }
    if (o.dry) { if (prompts.length < 2) prompts.push(user); rows[j] = { ...base, same: undefined, why: "dry" }; return; }
    let parsed: ReturnType<typeof parsePrecogJudge>;
    for (let attempt = 0; attempt < 2 && parsed === undefined; attempt++) {
      const t0 = Date.now();
      const res = await callDeepSeek(PRECOG_JUDGE_SYSTEM, user, { thinking: false, temperature: 0, maxTokens: JUDGE_MAX_TOKENS, timeoutMs: 30_000, record: false });
      calls++;
      const us = res?.usage;
      const inMiss = us ? (us.cacheMiss || Math.max(0, us.input - us.cacheHit)) : 0;
      tin += inMiss; thit += us?.cacheHit ?? 0; tout += us?.output ?? 0;
      const ok = await recordAltUsageChecked({ model: res?.model ?? (process.env.VISION_ALT_MODEL || VISION_ALT_MODEL_DEFAULT), action: "precog_judge", conversationId: null,
        usage: { input_tokens: inMiss, output_tokens: us?.output ?? 0, cache_read_input_tokens: us?.cacheHit ?? 0 }, status: res ? 200 : 0, errorType: res ? null : "no_response",
        durationMs: Date.now() - t0, sysHead: PRECOG_JUDGE_SYSTEM.slice(0, 400), sysKeyFull: null, maxTokens: JUDGE_MAX_TOKENS });
      if (ok) wrote++;
      parsed = parsePrecogJudge(res?.text, cands.length);
    }
    rows[j] = { ...base, same: parsed === undefined ? undefined : parsed.same, broad: parsed?.broad, why: parsed?.why ?? "読めない" };
  });
  return { rows, prompts, stopped, calls, wrote, tokens: { in: tin, hit: thit, out: tout } };
}

/** 目で読んだ組と判定の一致（候補に入らなかった組は数えず、候補の段の取りこぼしとして別に出す） */
function labelReport(rows: PrecogJudged[], labels: Label[], dry: boolean): { line: string; lines: string[]; agree: number; n: number } {
  let notUnit = 0, notCand = 0, inCand = 0, sameIn = 0, sameAll = 0, unread = 0, broadL = 0, n = 0, agree = 0, sameN = 0, sameOk = 0, diffN = 0, diffOk = 0;
  const lines: string[] = [];
  for (const l of labels) {
    if (l.same) sameAll++;
    const row = rows.find((r) => r.ids.includes(l.p));
    if (!row) { notUnit++; lines.push(`- P${l.p}: 分母に無い（束ねの頭・指摘の言葉の門）`); continue; }
    const ci = row.cands.findIndex((c) => c.src === l.src && c.id === l.id);
    if (ci < 0) { notCand++; lines.push(`- P${l.p}⇔${l.src} #${l.id}（目は${l.same ? "同じ" : "違う"}）: 候補に入らなかった（候補 ${row.cands.map((c) => `${c.src} #${c.id} ${c.sim.toFixed(2)}`).join("・") || "なし"}）`); continue; }
    inCand++; if (l.same) sameIn++;
    if (dry) continue;
    if (row.same === undefined) { unread++; continue; }
    if (row.broad) broadL++; // 広いと言った＝同じと言っていない（下で「違う」と同じに数える）
    const said = row.same === ci + 1;
    n++;
    if (l.same) { sameN++; if (said) sameOk++; } else { diffN++; if (!said) diffOk++; }
    if (said === l.same) agree++;
    else lines.push(`- P${l.p}⇔${l.src} #${l.id}: 目は${l.same ? "同じ" : "違う"}・判定は${said ? "同じ" : "違う"}（${row.why}）`);
    if (!l.same && row.same && row.same !== ci + 1) { const o = row.cands[row.same - 1]; lines.push(`- P${l.p}: 判定は別の候補 ${o.src} #${o.id} を同じと言った（${row.why}）＝目で読む`); }
  }
  const top = `目で読んだ組 ${labels.length}（同じ ${sameAll}）: 候補に入った ${inCand}（同じの組 ${sameIn}/${sameAll}）・候補に入らない ${notCand}・分母に無い ${notUnit}`;
  const line = dry ? top : `${top}｜判定の一致 ${agree}/${n}（同じの組 ${sameOk}/${sameN}・違うの組 ${diffOk}/${diffN}・うち広いと言った ${broadL}）・読めない ${unread}`;
  return { line, lines, agree, n };
}

/** 分母の指摘ごとの一番近い行の近さの分かれ方（25・50・75・90%） */
function quantilesOf(r: PrecogRate): string {
  const xs = [...r.hitList.map((h) => h.best.sim), ...r.missList.map((m) => m.best?.sim ?? 0)].sort((a, b) => a - b);
  if (!xs.length) return "-";
  const q = (p: number) => xs[Math.min(xs.length - 1, Math.floor(p * xs.length))].toFixed(2);
  return `25% ${q(0.25)}・50% ${q(0.5)}・75% ${q(0.75)}・90% ${q(0.9)}`;
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY が要る（--env-file=.env.local）");
  // v1.3: DeepSeek の判定は夜だけ（dry は呼ばないので昼も可）。重い読みの前に止める
  const dry = flag("judge-dry"), judgeOn = flag("judge") || dry;
  const jstHour = new Date(Date.now() + 9 * 3_600_000).getUTCHours();
  if (judgeOn && !dry && jstHour >= 8 && jstHour < 22) throw new Error(`--judge は DeepSeek を呼ぶので夜だけ（JST 22〜8時）。今は ${jstHour}時＝--judge-dry なら呼ばずに候補と問いまで`);
  if (judgeOn && !flag("embed")) throw new Error("--judge と --judge-dry は --embed と一緒に（候補を埋め込みの近さで絞る）");
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const days = Number(arg("days", "30")) || 30, tau = arg("tau") ? Number(arg("tau")) : PRECOG_TAU, nowMs = Date.now();
  const tauE = arg("tau-embed") ? Number(arg("tau-embed")) : 0.5;
  const since = new Date(nowMs - days * D).toISOString(), priorSince = new Date(nowMs - (days + PRECOG_LOOKBACK_DAYS) * D).toISOString();
  const pointers = await fetchAllRows<PrecogPointer & { quote: string | null }>((a, b) => sb.from("owner_pointers").select("id,said_at,quote,kinds,areas,work_item_ids").gte("said_at", since).order("id").range(a, b), { label: "owner_pointers" });
  type WI = { id: number; title: string | null; origin: string | null; created_at: string };
  const wis = await fetchAllRows<WI>((a, b) => sb.from("work_items").select("id,title,origin,created_at").gte("created_at", priorSince).order("id").range(a, b), { label: "work_items" });
  type BW = { id: number; title: string | null; symptom: string | null; first_seen: string | null; created_at: string };
  const bws = await fetchAllRows<BW>((a, b) => sb.from("brain_weaknesses").select("id,title,symptom,first_seen,created_at").gte("created_at", priorSince).order("id").range(a, b), { label: "brain_weaknesses" });
  const priors: PrecogPrior[] = [
    ...wis.filter((w) => String(w.title ?? "").startsWith(FLOW_PREFIX)).map((w): PrecogPrior => ({ src: "flow_red", id: w.id, at: w.created_at, text: String(w.title) })),
    ...wis.filter((w) => w.origin === "found_gap" && !String(w.title ?? "").startsWith(FLOW_PREFIX)).map((w): PrecogPrior => ({ src: "found_gap", id: w.id, at: w.created_at, text: String(w.title ?? "") })),
    ...bws.map((w): PrecogPrior => ({ src: "weakness", id: w.id, at: w.first_seen ?? w.created_at, text: `${w.title ?? ""} ${w.symptom ?? ""}` })),
  ];
  // v1.3 の判定に渡す題（弱い所の表は題だけ・症状は渡さない＝お客様の言葉が混ざる欄を DeepSeek に出さない）
  const judgeTextOf = new Map<string, string>([
    ...priors.filter((p) => p.src !== "weakness").map((p): [string, string] => [`${p.src}:${p.id}`, p.text]),
    ...bws.map((w): [string, string] => [`weakness:${w.id}`, String(w.title ?? "")]),
  ]);
  console.log(`読んだ: 指摘 ${pointers.length}本（束ねて ${precogUnitsOf(pointers).length}）・照らす行 台帳の弱い所 ${priors.filter((p) => p.src === "found_gap").length}・弱い所の表 ${bws.length}・流れの行 ${priors.filter((p) => p.src === "flow_red").length}`);
  type Variant = { key: string; label: string; opt: Parameters<typeof precogRateOf>[2] };
  const variants: Variant[] = [
    { key: "v11", label: `v1.1（字の組・分母 弱い型・τ ${tau}）`, opt: { tau } },
    { key: "v12p", label: `v1.2 ①（字の組・分母 指摘の言葉だけ・τ ${tau}）`, opt: { tau, pointerOnly: true } },
  ];
  let simOfE: PrecogSimOf | null = null;
  if (flag("embed")) {
    const units = precogUnitsOf(pointers);
    const texts = [...new Set([...units.map((u) => u.quote), ...priors.map((p) => p.text)].filter((t) => t.trim()))];
    const vec = await embedAll(texts);
    const simOf: PrecogSimOf = (u, r) => precogCosine(vec.get(u.quote), vec.get(r.text));
    simOfE = simOf;
    variants.push(
      { key: "v12e", label: `v1.2 ②（埋め込み・分母 弱い型・τ ${tauE}）`, opt: { tau: tauE, simOf } },
      { key: "v12pe", label: `v1.2 ①②（埋め込み・分母 指摘の言葉だけ・τ ${tauE}）`, opt: { tau: tauE, pointerOnly: true, simOf } },
    );
  }
  const results = variants.map((v) => ({ ...v, r: precogRateOf(pointers, priors, v.opt) }));
  console.log("\n■ 4通りの数え方");
  for (const x of results) console.log(`- ${x.label}: ${x.r.pct ?? "-"}%（当たり ${x.r.hits}／分母 ${x.r.n}）・出どころ 台帳の弱い所 ${x.r.bySrc.found_gap}・弱い所の表 ${x.r.bySrc.weakness}・流れの赤 ${x.r.bySrc.flow_red}｜一番近い行の近さ ${quantilesOf(x.r)}`);
  const useKey = arg("use") || (flag("embed") ? "v12pe" : "v12p");
  const pick = results.find((x) => x.key === useKey);
  if (!pick) throw new Error(`--use=${useKey} の数え方が無い（${results.map((x) => x.key).join("・")}）`);
  const r = pick.r;
  const missKinds = new Map<string, number>();
  for (const m of r.missList) for (const k of m.kinds) missKinds.set(k, (missKinds.get(k) ?? 0) + 1);
  console.log(`\n見本と書き込みに使う数え方: ${pick.label}｜外れの型: ${[...missKinds].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join("・") || "なし"}`);
  const nSample = Number(arg("samples", "0")) || 0;
  const quoteOf = new Map(pointers.map((p) => [p.id, p.quote]));
  const textOf = new Map(priors.map((p) => [`${p.src}:${p.id}`, p.text]));
  if (nSample > 0) {
    console.log(`\n■ 線のすぐ上の当たり（低い順 ${nSample}本）`);
    for (const h of [...r.hitList].sort((a, b) => a.best.sim - b.best.sim).slice(0, nSample)) console.log(`- P${h.ids[0]}（${h.best.sim.toFixed(2)}・${h.best.src} #${h.best.id}）「${head(quoteOf.get(h.ids[0]), 60)}」⇔「${head(textOf.get(`${h.best.src}:${h.best.id}`), 60)}」`);
    console.log(`\n■ 線のすぐ下の外れ（高い順 ${nSample}本）`);
    for (const m of [...r.missList].filter((x) => x.best).sort((a, b) => (b.best?.sim ?? 0) - (a.best?.sim ?? 0)).slice(0, nSample)) console.log(`- P${m.ids[0]}（${m.best!.sim.toFixed(2)}・${m.best!.src} #${m.best!.id}）「${head(quoteOf.get(m.ids[0]), 60)}」⇔「${head(textOf.get(`${m.best!.src}:${m.best!.id}`), 60)}」`);
  }
  // ── v1.3 の判定（--judge／--judge-dry）──
  let v13: { rate: ReturnType<typeof precogJudgedRateOf>; k: number; floor: number; rows: PrecogJudged[]; stopped: number; labels: { agree: number; n: number } | null } | null = null;
  if (judgeOn) {
    if (!simOfE) throw new Error("--judge は --embed と一緒に");
    const k = Number(arg("k", String(PRECOG_JUDGE_K))) || PRECOG_JUDGE_K, floor = arg("floor") ? Number(arg("floor")) : PRECOG_JUDGE_FLOOR;
    const max = Number(arg("judge-max", "0")) || 0;
    const counted = precogUnitsOf(pointers).filter((u) => precogCounted(u, { pointerOnly: pick.opt?.pointerOnly }));
    const target = max > 0 ? counted.slice(0, max) : counted;
    const j = await judgeAll(target, priors, simOfE, judgeTextOf, { k, floor, dry });
    const rate = precogJudgedRateOf(j.rows);
    const withCand = j.rows.filter((x) => x.cands.length).length;
    const avgCand = withCand ? (j.rows.reduce((s, x) => s + x.cands.length, 0) / withCand).toFixed(1) : "0";
    console.log(`\n■ v1.3 判定（問いの版 v${PRECOG_JUDGE_VERSION}・候補 ${k} 本まで・近さ ${floor} 以上・分母は ${pick.label} の門・${target.length}/${counted.length} 本）${dry ? "＝dry（DeepSeek を呼ばない）" : ""}`);
    console.log(`  候補のある指摘 ${withCand}/${target.length}（平均 ${avgCand} 本）・候補なし ${rate.noCand}・網で止めた ${j.stopped}`);
    if (dry) {
      for (const p of j.prompts) console.log(`\n  ── 問いの見本 ──\n${p.split("\n").map((s) => `  ${s}`).join("\n")}`);
    } else {
      console.log(`  率 ${rate.pct ?? "-"}%（当たり ${rate.hits}／分母 ${rate.n}・名指しの指摘だけ）・広い指摘（分母の外）${rate.broad}・読めない ${rate.unread}（うち網で止めた ${j.stopped}）・出どころ 台帳の弱い所 ${rate.bySrc.found_gap}・弱い所の表 ${rate.bySrc.weakness}・流れの赤 ${rate.bySrc.flow_red}`);
      console.log(`  DeepSeek ${j.calls} 回・入力 ${j.tokens.in}（キャッシュ ${j.tokens.hit}）・出力 ${j.tokens.out} トークン・費用の記録 ${j.wrote}/${j.calls} 行`);
      const ttl = (c: { src: string; id: number }) => head(judgeTextOf.get(`${c.src}:${c.id}`) ?? textOf.get(`${c.src}:${c.id}`), 60);
      console.log(`\n■ v1.3 の当たり（全部・目で読む）`);
      for (const x of j.rows.filter((y) => y.same)) { const c = x.cands[x.same! - 1]; console.log(`- P${x.ids[0]}（${c.sim.toFixed(2)}・${c.src} #${c.id}）「${head(quoteOf.get(x.ids[0]), 60)}」⇔「${ttl(c)}」｜${x.why}`); }
      console.log(`\n■ v1.3 の外れ（候補のある物・一番近い候補・頭 15本）`);
      for (const x of j.rows.filter((y) => y.same === null && !y.broad && y.cands.length).slice(0, 15)) { const c = x.cands[0]; console.log(`- P${x.ids[0]}（${c.sim.toFixed(2)}・${c.src} #${c.id}）「${head(quoteOf.get(x.ids[0]), 60)}」⇔「${ttl(c)}」｜${x.why}`); }
      console.log(`\n■ v1.3 で広いと言った指摘（頭 10本・分母の外にしてよいか目で読む）`);
      for (const x of j.rows.filter((y) => y.broad).slice(0, 10)) console.log(`- P${x.ids[0]}「${head(quoteOf.get(x.ids[0]), 70)}」｜${x.why}`);
    }
    let lab: { agree: number; n: number } | null = null;
    if (arg("labels")) {
      const { readFileSync } = await import("node:fs");
      const labels = JSON.parse(readFileSync(arg("labels"), "utf8")) as Label[];
      const rep = labelReport(j.rows, labels, dry);
      console.log(`\n■ ${rep.line}`);
      for (const s of rep.lines) console.log(s);
      lab = dry ? null : { agree: rep.agree, n: rep.n };
    }
    v13 = { rate, k, floor, rows: j.rows, stopped: j.stopped, labels: lab };
  }
  if (!flag("write")) { console.log("\n（読むだけ・--write で quality_daily に1行）"); return; }
  if (v13 && !dry) {
    if (v13.rate.pct === null) { console.log("v1.3 の分母 0＝書かない"); return; }
    const row13 = {
      day: jstDay(nowMs), metric: PRECOG_METRIC, scope: "all", value: v13.rate.pct, n: v13.rate.n, source: "scripts/precog-rate.ts",
      detail: { v: 1.3, judgeV: PRECOG_JUDGE_VERSION, variant: "v13", base: pick.key, k: v13.k, floor: v13.floor, days, hits: v13.rate.hits, broad: v13.rate.broad, unread: v13.rate.unread, stopped: v13.stopped, noCand: v13.rate.noCand, bySrc: v13.rate.bySrc, labels: v13.labels,
        hitIds: v13.rows.filter((x) => x.same).slice(0, 40).map((x) => x.ids[0]) },
    };
    const { error } = await sb.from("quality_daily").upsert(row13, { onConflict: "day,metric,scope" });
    if (error) throw new Error(error.message);
    console.log(`quality_daily に書いた: ${row13.day} ${PRECOG_METRIC} ${v13.rate.pct}%（n ${v13.rate.n}・v1.3）`);
    return;
  }
  if (r.pct === null) { console.log("分母 0＝書かない"); return; }
  const row = {
    day: jstDay(nowMs), metric: PRECOG_METRIC, scope: "all", value: r.pct, n: r.n, source: "scripts/precog-rate.ts",
    detail: { v: pick.key === "v11" ? 1 : 1.2, variant: pick.key, tau: pick.opt?.tau ?? tau, days, units: r.units, hits: r.hits, bySrc: r.bySrc, missKinds: Object.fromEntries(missKinds), hitIds: r.hitList.slice(0, 40).map((h) => h.ids[0]), missIds: r.missList.slice(0, 60).map((m) => m.ids[0]) },
  };
  const { error } = await sb.from("quality_daily").upsert(row, { onConflict: "day,metric,scope" });
  if (error) throw new Error(error.message);
  console.log(`quality_daily に書いた: ${row.day} ${PRECOG_METRIC} ${r.pct}%（n ${r.n}・${pick.key}）`);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
