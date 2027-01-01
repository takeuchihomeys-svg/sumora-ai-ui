// scripts/backlog-st2.ts — 放置の地図の「第2の竹内の見立て係」を本番の台帳に当てて計画（plan.json）を出す（#2233 の子・KB 09fb006e・読むだけ・DB に書かない・LLM 0・埋め込み 0）
//
// 2027-01-01 作業員W1（統括役の頼み・竹内さん 01/01「第2の竹内とも協力してやっていくようにちゃんと仕組みとして土台強化しておいて。」）:
//   止まった行（一度も進んでいない未着手 14日・竹内さんの頼みを除く）ごとに、第2の竹内が 残す／束ねる（先 #id）／やめる（訳）／分からない を決定論の証拠で見立て、
//   確かさ（分かる／仮説／分からない）と統括役が動ける範囲（backlog-queues の closeAuthority）を付ける。問いは owner_questions の形の下書きだけ（書かない）。
//   純関数は scripts/lib/backlog-st2.ts（証拠の順と確かさの付け方はそちらの頭に書いた）。
// 読む物（軽い列だけ・全部で約 8,000行＝9〜22時は回さない・夜に回す）:
//   work_items（全部の行・題・段・親・kb_ids・日時・次の一手の1行目）／system_design_thinking（id・段・現行・退役の先・題＝pillar-rank の決めの重さ）／
//   takeuchi_records（決め・答え・指示・退役していない物・quote と kb_ids）／takeuchi_thoughts（退役していない・埋め込みは読まない）／
//   owner_questions（採点のある物＝当たり・外れ:*）／brain_weaknesses（開いた物の key・出た回数）／quality_daily（最新の日の root_layer と aix_root の scope=all の鍵と件数）・work_items.root_keys（列があれば列で外れを数える）。
//   スイッチ名がコードにあるかは git grep（app/）
// 並び（名簿 ledger の quality.order）: pillar-rank の rankScore ＋ その行の根が説明する外れの件数（題か次の一手に弱い所の key・外れの根の鍵がある物）
// 出す物: 行ごとの見立て（題は書かない＝id と証拠の型と先の #id だけ）・見立て×確かさ×動ける範囲の数・問いの下書き・見つけた穴
// 使い方: npx tsx --env-file=.env.local scripts/backlog-st2.ts --queue=ledger --out=<plan.json> [--days=14] [--max=20] [--no-records（昼の下見）] [--hold-act]
//   --hold-act: 一人で動ける見立て（act・reversible_only）も選択式の下書きにする（動ける範囲の答え待ちの時だけ）。
//   既定は外す＝動かす側（竹内さん 01/01 20時台「おすすめですすめていって」＝09fb006e のア・統括役の知らせ）
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { st2LedgerPlan, id8Of, ST2_UNTOUCHED_DAYS, type St2Kb, type St2LedgerRow, type St2Record, type St2Thought, type St2Track, type St2PlanRow } from "./lib/backlog-st2";
import { thoughtEmbedText } from "./lib/second-takeuchi-thoughts";
import { rankScore, rankCtxOf } from "./lib/pillar-rank";
import { rootCountsOf, missOfRow } from "./lib/root-keys";
import { fetchAllRows } from "./lib/fetch-all-rows";

const arg = (k: string, d = "") => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const QUEUE = arg("queue", "ledger");
const OUT = arg("out");
const DAYS = Math.max(1, Number(arg("days", String(ST2_UNTOUCHED_DAYS))) || ST2_UNTOUCHED_DAYS);
const MAX = Math.max(1, Math.min(40, Number(arg("max", "20")) || 20));
/** 竹内さんの言葉（約 2,000行の本文）を読まない（昼の下見用・言葉の重なりの証拠が出ない） */
const NO_RECORDS = process.argv.includes("--no-records");
/** 一人で動ける見立ても選択式の下書きにするか（既定＝外す・--hold-act の時だけ止める。--release-act は前の名残で外すのと同じ） */
const HOLD_ACT = process.argv.includes("--hold-act") && !process.argv.includes("--release-act");

async function readAll<T>(sb: SupabaseClient, table: string, cols: string, build?: (q: any) => any): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    let q: any = sb.from(table).select(cols);
    if (build) q = build(q);
    q = q.order("id").range(from, from + 999);
    const { data, error } = await q;
    if (error) throw new Error(`${table}: ${error.message}`);
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}

function switchInCodeOf(): (name: string) => boolean {
  const memo = new Map<string, boolean>();
  return (name: string) => {
    if (!/^[A-Z][A-Z0-9_]+$/.test(name)) return true;
    if (!memo.has(name)) {
      let hit = false;
      try { hit = execFileSync("git", ["grep", "-l", "-w", name, "HEAD", "--", "app"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim().length > 0; } catch { hit = false; }
      memo.set(name, hit);
    }
    return memo.get(name)!;
  };
}

async function main() {
  if (QUEUE !== "ledger") throw new Error(`--queue=${QUEUE} はまだ無い（今は ledger だけ・ほかの行列は名簿 BACKLOG_QUEUES の st2 の役目を見て足す）`);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY が要る（--env-file=.env.local）");
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const nowMs = Date.now();
  const day = new Date(nowMs + 9 * 3_600_000).toISOString().slice(0, 10);

  type WiRow = St2LedgerRow & { next_step: string | null };
  const wi = (await readAll<WiRow>(sb, "work_items", "id, title, stage, origin, owner, parent_id, switch_name, kb_ids, root_keys, created_at, done_at, updated_at, progress_at, next_step, blocker"))
    .map((r) => ({ ...r, id: Number(r.id), parent_id: r.parent_id != null ? Number(r.parent_id) : null, next_step: (r.next_step ?? "").split("\n")[0].slice(0, 300) }));
  const kbRows = await readAll<{ id: string; priority: number | null; is_current: boolean | null; retired_by: string | null; superseded_by: string | null; title: string | null }>(sb, "system_design_thinking", "id, priority, is_current, retired_by, superseded_by, title");
  const kb = new Map<string, St2Kb>(kbRows.map((k) => [id8Of(k.id), { id8: id8Of(k.id), priority: k.priority, current: k.is_current !== false, retiredBy: k.retired_by ?? k.superseded_by ?? null }]));
  const records = NO_RECORDS ? [] : (await readAll<{ id: string; kind: string; quote: string | null; kb_ids: string[] | null }>(sb, "takeuchi_records", "id, kind, quote, kb_ids", (q) => q.in("kind", ["decision", "answer", "instruction"]).is("retired_at", null)))
    .map((r): St2Record => ({ id: String(r.id), kind: r.kind, quote: r.quote ?? "", kb_ids: r.kb_ids ?? [] }));
  const thoughts = (await readAll<{ id: string; name: string; statement: string; when_yes: string | null; when_no: string | null; scenes: string[] | null; status: string; hit_n: number | null; miss_n: number | null }>(sb, "takeuchi_thoughts", "id, name, statement, when_yes, when_no, scenes, status, hit_n, miss_n", (q) => q.is("retired_by", null)))
    .map((t): St2Thought => ({ id: String(t.id), scenes: t.scenes ?? [], status: t.status, hit_n: t.hit_n, miss_n: t.miss_n, text: thoughtEmbedText(t) }));
  const track = (await readAll<{ id: string; topic: string | null; question: string | null; owner_verdict: string | null }>(sb, "owner_questions", "id, topic, question, owner_verdict", (q) => q.or("owner_verdict.eq.当たり,owner_verdict.like.外れ*")))
    .map((o): St2Track => ({ id: String(o.id), text: `${o.topic ?? ""} ${o.question ?? ""}`, hit: o.owner_verdict === "当たり" }));

  const weak = await readAll<{ id: string; key: string | null; status: string; occurrences: number | null }>(sb, "brain_weaknesses", "id, key, status, occurrences", (q) => q.in("status", ["open", "in_progress"]));
  const lastDay = await sb.from("quality_daily").select("day").like("metric", "root_layer:%").order("day", { ascending: false }).limit(1);
  if (lastDay.error) throw new Error(`quality_daily: ${lastDay.error.message}`);
  const rootRows = lastDay.data?.[0]?.day
    ? await fetchAllRows<{ metric: string; value: number | string | null; detail: { ledger?: string | null } | null }>((a, b) => sb.from("quality_daily").select("metric, value, detail").eq("day", lastDay.data[0].day).eq("scope", "all").like("metric", "root_layer:%").order("metric").range(a, b), { label: "quality_daily root_layer", enabled: true })
    : [];
  // 外れの根の鍵ごとの件数（scripts/lib/root-keys.ts＝行を作る道具が書く鍵と同じ形: det:<検出器>・root:<層>:<型>・weak:<弱い所の key>）。
  // 2027-01-01 作業員W1（#2235 問1）: work_items.root_keys の列が入るまでは、題と次の一手の語で当てる（missOfRow が列を先に読む）。
  //   scope=all だけを数える（takeuchi の行を足すと同じ外れを二重に数える）
  // AIX の外れの根（aix_root の最新の日・scope=all）も同じ鍵で数える（検出器は返信と同じ det に寄せて足す）
  const aixDay = await sb.from("quality_daily").select("day").like("metric", "aix_root:%").order("day", { ascending: false }).limit(1);
  const aixRows = aixDay.data?.[0]?.day
    ? await fetchAllRows<{ metric: string; value: number | string | null; detail: { ledger?: string | null } | null }>((a, b) => sb.from("quality_daily").select("metric, value, detail").eq("day", aixDay.data[0].day).eq("scope", "all").like("metric", "aix_root:%").order("metric").range(a, b), { label: "quality_daily aix_root", enabled: true })
    : [];
  const rootCounts = rootCountsOf([...rootRows, ...aixRows] as Array<{ metric: string; value: number | string | null; detail: { ledger?: string | null } | null }>, weak);
  const missOf = (r: St2LedgerRow) => { const m = missOfRow(r, rootCounts); return { n: m.n, refs: m.refs }; };
  const rankCtx = rankCtxOf(wi, kbRows.map((k) => ({ id: k.id, priority: k.priority, title: k.title })));
  const rankOf = (r: St2LedgerRow) => rankScore({ title: r.title ?? "", origin: r.origin, created_at: r.created_at, stage: r.stage, kb_ids: r.kb_ids ?? [] }, nowMs, rankCtx);

  const plan = st2LedgerPlan({ rows: wi, kb, records, thoughts, track, switchInCode: switchInCodeOf(), rankOf, missOf, nowMs }, { day, days: DAYS, max: MAX, holdAct: HOLD_ACT });
  const byId = new Map(wi.map((r) => [r.id, r]));

  // 見つけた穴（数えて1行ずつ・題は書かない）
  const gaps: string[] = [];
  const inBundle = plan.rows.filter((r) => r.basis === "bundle_parent");
  const bundleIds = [...new Set(inBundle.map((r) => r.target!))];
  const bundleStalled = bundleIds.filter((b) => { const x = byId.get(b); return x && x.stage === "todo" && !x.progress_at; });
  if (inBundle.length) gaps.push(`束の中の行 ${inBundle.length} 本（束 ${bundleIds.length} 本）が「一度も進んでいない未着手」に数えられている。束 ${bundleStalled.length} 本も一度も進んでいない（#${bundleStalled.slice(0, 8).join("・#")}）＝数える単位を束にするか、束を進める`);
  const redetect = plan.rows.filter((r) => r.basis === "redetect_done");
  if (redetect.length) gaps.push(`済んだ行と同じ題の出し直し ${redetect.length} 本（#${redetect.map((r) => r.id).join("・#")}）＝行を作る道具が済んだ行（と済みの決め）を読まずに同じ題を作り直している`);
  const doneNoAt = wi.filter((r) => r.stage === "done" && !r.done_at).length;
  if (doneNoAt) gaps.push(`済みなのに done_at が空の行 ${doneNoAt} 本（閉じた時刻を updated_at で代わりに読んでいる）`);
  const titleOwner = plan.rows.filter((r) => r.ownerRequest);
  if (titleOwner.length) gaps.push(`題に竹内さんの印があるのに origin が owner_request でない行 ${titleOwner.length} 本（#${titleOwner.map((r) => r.id).join("・#")}）＝閉じるのは竹内さん（owner_confirm にした）`);
  const absent = plan.rows.filter((r) => r.basis === "switch_absent");
  if (absent.length) gaps.push(`題のスイッチ名がコード（app/）にも台帳にも無い行 ${absent.length} 本（#${absent.map((r) => r.id).join("・#")}）＝作業場所の枝に残ったままか・名前が変わった`);
  const dropNoWhy = plan.rows.filter((r) => r.basis === "switch_dropped" && r.reason.includes("訳なし"));
  if (dropNoWhy.length) gaps.push(`やめた訳の無いスイッチの行を指す行 ${dropNoWhy.length} 本（#${dropNoWhy.map((r) => r.id).join("・#")}）`);
  const none = plan.rows.filter((r) => r.basis === "none").length;
  if (NO_RECORDS) gaps.push("（下見: --no-records で竹内さんの言葉を読んでいない＝言葉の重なりの証拠は出ていない）");
  const sureThoughts = thoughts.filter((t) => t.status === "confirmed").length;
  gaps.push(`第2の竹内の材料: 考え ${thoughts.length} 本（確かめ済み ${sureThoughts}・採点のある物 ${thoughts.filter((t) => (t.hit_n ?? 0) + (t.miss_n ?? 0) > 0).length}）・採点のある問い ${track.length}・竹内さんの言葉 ${records.length}。材料なしで「分からない」の行 ${none} 本`);
  const kbMixed = wi.filter((r) => (r.kb_ids ?? []).some((k) => k.length > 8)).length;
  if (kbMixed) gaps.push(`kb_ids に 8字と36字の id が混ざる（36字の行 ${kbMixed} 本・id8 にそろえて読んだ）`);

  const slim = (r: St2PlanRow) => ({ id: r.id, parent_id: r.parent_id, ageDays: r.ageDays, order: r.order, rank: r.rank, miss: r.miss, action: r.action, target: r.target, basis: r.basis, reason: r.reason, certainty: r.certainty, confidence: r.confidence, authority: r.authority, already: r.already ?? false, held: r.held ?? false, ownerRequest: r.ownerRequest, evidence: r.evidence });
  const withMiss = plan.rows.filter((r) => r.miss > 0).length;
  gaps.push(`質への効き目の順: 外れの件数（弱い所の表・外れの根）につながる行 ${withMiss}/${plan.rows.length} 本（台帳の行に弱い所や外れの根への印の欄が無く、題の語でしか当てられない）`);
  const out = { generatedAt: new Date(nowMs).toISOString(), queue: QUEUE, days: DAYS, readRows: { work_items: wi.length, kb: kbRows.length, records: records.length, thoughts: thoughts.length, track: track.length, weaknesses: weak.length, rootKeys: rootCounts.size }, ownerRequestExcluded: plan.ownerRequestExcluded, counts: plan.counts, rows: plan.rows.map(slim), questions: plan.questions, gaps };
  if (OUT) writeFileSync(OUT, JSON.stringify(out, null, 2), "utf8");

  console.log(`台帳の止まった行（一度も進まない未着手 ${DAYS}日・竹内さんの頼み ${plan.ownerRequestExcluded} 本を除く）: ${plan.counts.total} 本`);
  console.log(`見立て: ${Object.entries(plan.counts.byAction).map(([k, v]) => `${k} ${v}`).join("・")}（束の中 ${plan.counts.already}）`);
  console.log(`確かさ: ${Object.entries(plan.counts.byCertainty).map(([k, v]) => `${k} ${v}`).join("・")}／動ける範囲: ${Object.entries(plan.counts.byAuthority).map(([k, v]) => `${k} ${v}`).join("・")}`);
  console.log(`証拠の型: ${Object.entries(plan.counts.byBasis).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join("・")}`);
  console.log("見立て×確かさ×動ける範囲:");
  for (const [k, v] of Object.entries(plan.counts.cross).sort((a, b) => b[1] - a[1])) console.log(`  ${k}: ${v}`);
  console.log("質への効き目の順（上から10本）:");
  for (const r of plan.rows.slice(0, 10)) console.log(`  #${r.id} 点 ${r.order}（柱の列 ${r.rank}・外れ ${r.miss}） ${r.action}${r.target != null ? `→#${r.target}` : ""} ${r.certainty} ${r.authority}｜${r.basis}`);
  console.log(`問いの下書き ${plan.questions.length} 問（週1の選択式 ${plan.questions.filter((q) => q.lane === "ask_batch").length}・抜き取り ${plan.questions.filter((q) => q.lane === "audit").length}・竹内さんの頼み ${plan.questions.filter((q) => q.lane === "owner_confirm").length}）＋答え待ちで止めた一人で動ける見立て ${plan.questions.filter((q) => q.lane === "held_act").length} 問（${plan.counts.held} 本・週の上限の外）`);
  console.log("見つけた穴:");
  for (const g of gaps) console.log(`  ・${g}`);
  if (OUT) console.log(`計画: ${OUT}`);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
