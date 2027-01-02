// scripts/kb-sit-tag.ts — 札の無い決めに毎晩 状況の札を付け、決めがブレインの番に届く数を毎日出す（台帳 #2304・晩の鎖 exam-night-jobs の1段）
//   なぜ・理解の書面は scripts/lib/kb-sit-tag.ts の頭。費用: 1晩 上限 $0.5（初めの晩 約570行で 約$0.2・後は新しい決めの数本＝$0.01 まで）
// 使い方:
//   晩（係）: npx tsx --env-file=.env.local scripts/kb-sit-tag.ts --llm --write [--max-usd=0.5] [--budget-min=6] [--limit=行]
//   数だけ（LLM なし・昼も可）: npx tsx scripts/kb-sit-tag.ts --kb=<今の P0/P1 の写し json>（cwd＝問題の表のある場所。別の写しのコードで回す時は TSX_TSCONFIG_PATH を渡す）
//   昼の束: npx tsx scripts/kb-sit-tag.ts --fold（貯めた札を app/lib/kb-situations.json へ。表は cwd の物・DB も LLM も使わない）→ コミット
// 止める: KB_SIT_TAG=off（札付けだけ止まる・数は出る）
import "./lib/script-deepseek-gate"; // 申込の門（申込の線より後の会話の画像は DeepSeek に送らない・竹内さんの決まり 9/26）。この台本が送るのは設計知見の文だけだが、DeepSeek を呼ぶ台本は必ず通す
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { isReplyP1Decision, loadSitRows } from "../app/lib/brain-priority-server";
import { FACT_TOPICS, normalizeKbSituation, type KbSituation } from "../app/lib/brain-kb-situation";
import type { RagRow } from "../app/lib/design-knowledge-rag";
import { altUsageUsd } from "../app/lib/llm-price";
import { KB_SIT_SYSTEM, nameLeftForStructure, rowText, type KbRow } from "./kb-situation";
import { sitProblemsOf, sitRowsOf } from "./kb-sit-score";
import { loadExamProblems } from "./lib/exam-brain-io";
import { summarizeSitScore, sitPct } from "./lib/kb-sit-score";
import { emptyOverlay, foldOverlay, gateSitTags, kbSitNight, kbSitQdRows, kbSitRefuse, KB_SIT_TAG_EXTRA, KB_SIT_TRY_MAX, oldestWaitDays, parseSitAnswer, readOverlay, untaggedOf, type SitOverlay } from "./lib/kb-sit-tag";
import { examCacheRoot } from "./lib/llm-cassette";
import { qdWriteOk, upsertQdGroups } from "./lib/quality-daily-write";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const flag = (k: string) => process.argv.includes(`--${k}`);
const SIT_FILE = "app/lib/kb-situations.json", BATCH = 8;
const overlayPath = () => arg("overlay") ?? join(examCacheRoot(), "kb-sit", "overlay.json");
const readOv = (p: string): SitOverlay => (existsSync(p) ? readOverlay(JSON.parse(readFileSync(p, "utf8"))) : emptyOverlay());
const writeOv = (p: string, o: SitOverlay) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, JSON.stringify({ ...o, updatedAt: new Date().toISOString() }, null, 1), "utf8"); };
type Raw = RagRow & KbRow;

function fold() {
  const p = overlayPath(), ov = readOv(p), raw = readFileSync(SIT_FILE, "utf8"), nl = raw.includes("\r\n") ? "\r\n" : "\n", j = JSON.parse(raw) as { items: KbSituation[] };
  const r = foldOverlay(j.items, ov);
  if (!r.added.length) { console.log(`${ov.hold ? "止め（入れると前より悪くなる）＝入れない" : "入れる札が無い"}（貯めた札 ${ov.items.length}・見直し ${ov.review.length}）`); return; }
  writeFileSync(SIT_FILE, (JSON.stringify({ ...j, builtAt: new Date().toISOString(), items: r.items }, null, 1) + "\n").replace(/\n/g, nl), "utf8");
  writeOv(p, r.left);
  console.log(`表に入れた札 ${r.added.length}（${j.items.length} → ${r.items.length}行）・見直し ${ov.review.length}本は入れない。次: 試験 brain-kb-situation → コミット`);
}

/** 札を付ける（決めた数ずつ・同時に par 本・時間か費用の上限で止める） */
async function tagRows(todo: Raw[], o: { maxUsd: number; untilMs: number; par: number }): Promise<{ items: KbSituation[]; failed: string[]; usd: number; asked: number }> {
  const { callDeepSeekRead } = await import("../app/lib/vision-alt-provider");
  const system = KB_SIT_SYSTEM + KB_SIT_TAG_EXTRA(FACT_TOPICS.map(([k]) => k)), batches: Raw[][] = [], out = { items: [] as KbSituation[], failed: [] as string[], usd: 0, asked: 0 };
  for (let i = 0; i < todo.length; i += BATCH) batches.push(todo.slice(i, i + BATCH));
  const work = async () => {
    for (let b = batches.shift(); b; b = batches.shift()) {
      if (out.usd >= o.maxUsd || Date.now() >= o.untilMs) return;
      const batch = b; out.asked += batch.length;
      const r = await callDeepSeekRead(system, batch.map(rowText).join("\n\n---\n\n"), { model: "deepseek-flash", maxTokens: 4_000, timeoutMs: 90_000, action: "kb_sit_tag" }, (t) => parseSitAnswer(t, batch), { retryIf: () => Date.now() < o.untilMs });
      for (const a of r.attempts) if (a.res) out.usd += altUsageUsd({ model: a.res.model, input_uncached: a.res.usage.cacheMiss, cache_read: a.res.usage.cacheHit, output_tokens: a.res.usage.output } as never);
      if (r.value) { out.items.push(...r.value.items); out.failed.push(...r.value.missing); } else out.failed.push(...batch.map((x) => x.id));
    }
  };
  await Promise.all(Array.from({ length: o.par }, work));
  return out;
}

async function main() {
  if (flag("fold")) return fold();
  const nowMs = Date.now(), nowIso = new Date(nowMs).toISOString(), write = flag("write"), kb = arg("kb");
  const llm = flag("llm") && !/^(off|0|false|no)$/i.test(String(process.env.KB_SIT_TAG ?? "").trim());
  const no = kbSitRefuse(new Date(nowMs + 9 * 3_600_000).getUTCHours(), { llm, write, db: !kb });
  if (no) { console.error(no); process.exitCode = 2; return; }
  const table = new Map<string, KbSituation>();
  for (const s of (JSON.parse(readFileSync(arg("sit") ?? SIT_FILE, "utf8")) as { items: Array<{ id: string }> }).items) { const n = normalizeKbSituation(s.id, s); if (n) table.set(s.id, n); }
  let rows: Raw[], sits: ReadonlyMap<string, KbSituation> = table, sb: import("@supabase/supabase-js").SupabaseClient | null = null;
  if (kb) rows = (JSON.parse(readFileSync(kb, "utf8")) as Raw[]).map((r) => ({ ...r, is_current: true }));
  else {
    const { createClient } = await import("@supabase/supabase-js");
    const { loadRagRows } = await import("../app/lib/design-knowledge-rag-server");
    sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
    rows = (await loadRagRows(sb)) as unknown as Raw[];
    sits = (await loadSitRows(sb)).sits; // 表＋退役した行からの引き継ぎ＝本番が引く形
  }
  const decisions = rows.filter((r) => isReplyP1Decision(r)), ovFile = overlayPath(), ov = readOv(ovFile);
  ov.items = ov.items.filter((s) => !sits.has(s.id) && decisions.some((r) => r.id === s.id)); // 表に入った物・退役した決めの札は貯めた札から外す
  const todo0 = untaggedOf(decisions, sits, new Set(ov.items.map((s) => s.id)), new Set(ov.review.map((r) => r.id)));
  // 伏せ残りのある行は外に送らない（見直しへ）
  const todo = todo0.filter((r) => { const why = nameLeftForStructure(rowText(r)); if (why && llm) ov.review.push({ id: r.id, why: `送らない（${why}）`, at: nowIso }); return !why; }).slice(0, Number(arg("limit") ?? "100000"));
  let usd = 0, tagged = 0;
  if (llm && todo.length) {
    const t = await tagRows(todo, { maxUsd: Number(arg("max-usd") ?? "0.5"), untilMs: nowMs + Number(arg("budget-min") ?? "6") * 60_000, par: Number(arg("par") ?? "6") });
    usd = t.usd; tagged = t.items.length;
    for (const s of t.items) { ov.items.push({ ...s, at: nowIso }); delete ov.tries[s.id]; }
    for (const id of t.failed) { ov.tries[id] = (ov.tries[id] ?? 0) + 1; if (ov.tries[id] >= KB_SIT_TRY_MAX) { ov.review.push({ id, why: `札の答えが ${KB_SIT_TRY_MAX}回読めない`, at: nowIso }); delete ov.tries[id]; } }
    console.log(`札付け: 札の無い決め ${todo0.length} のうち 聞いた ${t.asked}・付いた ${tagged}・読めない ${t.failed.length}・$${usd.toFixed(3)}`);
  }
  // 物差し（試験の問題・LLM なし）: 本番が今引く形 → 貯めた札を足した形（関所つき）
  const ps = sitProblemsOf(loadExamProblems(".").full, rows), scoreOf = (m: ReadonlyMap<string, KbSituation>) => summarizeSitScore(sitRowsOf(ps, rows, m)), base = scoreOf(sits);
  const g = ov.items.length ? gateSitTags({ base, newIds: ov.items.map((s) => s.id), scoreWithout: (drop) => scoreOf(new Map([...sits, ...ov.items.filter((s) => !drop.has(s.id)).map((s) => [s.id, s] as const)])) }) : null;
  if (g) { const by = new Map(ov.items.map((s) => [s.id, s])); for (const [id, why] of g.drop) { const { at: _at, ...sit } = by.get(id)!; void _at; ov.review.push({ id, why, at: nowIso, sit }); } ov.items = ov.items.filter((s) => !g.drop.has(s.id)); }
  ov.hold = !!g?.hold;
  const left = untaggedOf(decisions, sits, new Set(ov.items.map((s) => s.id)), new Set(ov.review.map((r) => r.id))), waitIds = new Set(ov.items.map((s) => s.id));
  const qd = kbSitQdRows(kbSitNight(nowMs), base, {
    decisions: decisions.length, untagged: left.length, waiting: ov.items.length, review: ov.review.length, oldestDays: oldestWaitDays([...left, ...decisions.filter((r) => waitIds.has(r.id))], nowMs), tagged, usd: Math.round(usd * 1000) / 1000,
    withOverlay: g ? { reach: sitPct(g.after.reach, g.after.made), fit: sitPct(g.after.fits, g.after.pulled) } : null, worst: base.worst.slice(0, 12).map((w) => ({ id8: w.id.slice(0, 8), n: w.n, ok: w.ok })), hold: !!g?.hold,
  });
  console.log(`今の形: ${base.line}`);
  if (g) console.log(`貯めた札 ${ov.items.length} を入れると: ${g.after.line}${g.hold ? "（前より悪い＝入れない・止め）" : ""}・関所で外した ${g.drop.size}`);
  if (flag("show")) for (const r of left.slice(0, 20)) console.log(`  札なし ${r.id.slice(0, 8)} ${String(r.created_at).slice(0, 10)} ${String(r.title).slice(0, 80)}`);
  if (write && sb) {
    writeOv(ovFile, ov);
    const rs = await upsertQdGroups(sb, [{ label: "決めの札", rows: qd.map((r) => ({ ...r, source: "scripts/kb-sit-tag.ts" })) }]);
    if (!qdWriteOk(rs)) process.exitCode = 1;
  }
  console.log(`決めの札（#2304）: 決めを生んだ番に届く ${qd[0].value}%・向きが合う ${qd[1].value}%・札の無い決め ${left.length}/${decisions.length}・貯めた札 ${ov.items.length}${g?.hold ? "（止め）" : ""}・見直し ${ov.review.length}・今夜付けた ${tagged}（$${usd.toFixed(3)}）${write ? "" : "・書いていない"}`);
}
if (/kb-sit-tag\.ts$/.test(process.argv[1] ?? "")) main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
