// scripts/audit-final-check-health.ts — 最終チェックの健康の数え（毎晩・読むだけ・LLM なし）
//
// 2026-12-10 作業員D（統括役の頼み・竹内さん 12/10 夕「最終チェックの部分もボトルネックにならないようにちゃんと改善されていくように仕組化」）。
//   材料: C の aya ae321772（書き直しがブレインの決めと正しい生成を消した・誤った指摘・書き直しの後の新しい違反で戻さない）・F の held の目読み・F の gate の調べ。
//   送った例（ai_reply_examples.reply_context_snapshot＝生成の時の tpo_debug）を読み、次を出す:
//   ① 指摘の種類ごとの数と「外れ率」＝スタッフが指摘どおりに直さなかった割合
//        書き直しで消えた文をスタッフが送った文に残していた（Dice 0.6 以上）→ 外れ／消えた文を送らなかった → 当たり
//        書き直しが無く指摘が残った番: スタッフが下書きをほぼそのまま送った（近さ 0.9 以上）→ 外れ／直して送った → 当たり
//        （1つの番の指摘は同じ判定を受ける近似。数は目で読む前提・--list）
//   ② 書き直しがブレインの方針（brainReplyDirection）の要の語を消した数（final-check-brain-keep.revisionLostBrainKeys）と、そのうちスタッフが要の語を送った数
//   ③ 書き直しの後に新しい違反が出た数（code＋中身の頭・古い記録は code だけ）
//   ④ held の枝ごとの数（finalCheckGate.revisionHeld "CODE:理由[:枝]"・F の記録）
//   ⑤ gate の省いた率（run=skip の割合・実際に省いた applied）と最終チェックの費用（llm_usage_logs・本番）
//   ⑥ 出口の守り FC_REVISION_KEEP_BRAIN_KEY を当てたら戻す番と、そのうちスタッフの送った文が書き直しの後に近い番（＝誤って戻す候補・目で読む）
//   ⑦ 外れ率が線（--miss-line=0.30・指摘 5件以上）を超えた指摘 → 要確認の一覧と試験の問いの候補（C の spec の案）を exam-cache/fc-health/ に書く
// 出す: 画面・--write で quality_daily（metric fc_health:*・day＝JST の日・scope は CHECK で all だけ＝指摘の種類は metric fc_health:code_miss:<CODE>）・毎朝の self-improve が前の日との差を出す
// 実行（夜 22〜8時 JST だけ・--force で外す）:
//   npx tsx --env-file=.env.local scripts/audit-final-check-health.ts [--day=2026-12-10] [--days=7] [--write] [--list] [--miss-line=0.30]
import { createClient } from "@supabase/supabase-js";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { claudeUsageUsd } from "../app/lib/llm-price";
import { revisionLostBrainKeys, revisionNewViolations, keepBrainKey } from "../app/lib/final-check-brain-keep";
import { examCacheRoot } from "./lib/llm-cassette";

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const arg = (k: string, d = "") => (process.argv.find((a) => a.startsWith(`--${k}=`)) ?? `--${k}=${d}`).split("=").slice(1).join("=");
const flag = (k: string) => process.argv.includes(`--${k}`);
const TEST_IDS = new Set(["dd34f5b0-03bf-4dfb-a598-a4d18ebb8df7"]);
const jstDay = (ms: number) => new Date(ms + 9 * 3600_000).toISOString().slice(0, 10);

// ─── 純関数（試験は app/lib/__tests__ でなく下の selfTest・--self-test） ───
const grams = (s: string) => { const t = String(s ?? "").normalize("NFKC").replace(/[\s！!。、？?😊😌🌟✨]/g, ""); return new Set(Array.from({ length: Math.max(t.length - 1, 0) }, (_, i) => t.slice(i, i + 2))); };
export function dice(a: string, b: string): number { const g = grams(a), h = grams(b); if (!g.size || !h.size) return 0; let hit = 0; for (const x of g) if (h.has(x)) hit++; return (2 * hit) / (g.size + h.size); }
/** 消えた文がスタッフの送った文のどれかの文に近いか（Dice 0.6 以上・短すぎる文は数えない） */
export function keptByStaff(removed: string, sent: string): boolean {
  if (grams(removed).size < 4) return false;
  return String(sent ?? "").split(/\n|(?<=[。！!？?])/).some((s) => dice(removed, s) >= 0.6);
}
const codeOf = (c: string) => String(c ?? "").replace(/^surface:/, "").split(":")[0];

export type RowVerdict = {
  id: string; conv: string; at: string;
  pre: string[]; post: string[]; revised: boolean;
  /** 指摘の判定: miss＝スタッフが指摘どおりに直さなかった／hit＝直した／null＝分からない */
  verdict: "miss" | "hit" | null;
  lost: string[]; lostStaffSent: string[];
  newViol: string[];
  held: string[];
  gateRun: string | null; gateApplied: boolean;
  wouldRevert: string | null; revertWrong: boolean | null;
  removed: string[]; added: string[]; sent: string; draftIn: string;
};

/** 送った例の1行 → 判定（純関数） */
export function verdictOfRow(r: Row): RowVerdict | null {
  const s: Row = r.snap ?? {};
  const pre: string[] = Array.isArray(s.preRevisionCodes) ? s.preRevisionCodes : [];
  const post: string[] = Array.isArray(s.finalCheckCodes) ? s.finalCheckCodes : [];
  const gate: Row = s.finalCheckGate ?? {};
  if (!pre.length && !post.length && !s.finalCheckGate) return null;
  const sent = String(r.sent_reply ?? "");
  const draft = String(r.ai_draft ?? "");
  const edits: Row[] = Array.isArray(s.postprocess?.exitEdits) ? s.postprocess.exitEdits : [];
  const rev = edits.filter((e) => e && (e.exit === "final_check_revision" || e.exit === "final_check_regen"));
  const removed = rev.flatMap((e) => (Array.isArray(e.removed) ? e.removed : []) as string[]);
  const added = rev.flatMap((e) => (Array.isArray(e.added) ? e.added : []) as string[]);
  const draftIn = String(gate.draftIn ?? "");
  const revised = removed.length > 0 || added.length > 0;

  let verdict: RowVerdict["verdict"] = null;
  if (pre.length && removed.length) verdict = removed.some((x) => keptByStaff(x, sent)) ? "miss" : "hit";
  else if (post.length && draft && sent) verdict = dice(draft, sent) >= 0.9 ? "miss" : "hit";

  // 書き直しの後の本文の近似: 下書き（300字で切れていなければ）／書き直しの前の本文から消えた文を除き足された文を足した物
  const afterApprox = draft && draft.length < 300 ? draft : `${removed.reduce((t, x) => t.split(x).join(""), draftIn)}\n${added.join("\n")}`;
  const dir = s.brainReplyDirection ?? null;
  const lost = draftIn && revised ? revisionLostBrainKeys(draftIn, afterApprox, dir) : [];
  const lostStaffSent = lost.filter((k) => sent.normalize("NFKC").replace(/\s/g, "").includes(k));
  const preHeads: string[] = Array.isArray(s.preRevisionHeads) ? s.preRevisionHeads : pre;
  const postHeads: string[] = Array.isArray(s.finalCheckHeads) ? s.finalCheckHeads : post;
  const newViol = revised ? revisionNewViolations(preHeads, postHeads) : [];
  const postBlock = post.filter((c) => /:block$/.test(c)).map(codeOf);
  let wouldRevert: string | null = null; let revertWrong: boolean | null = null;
  if (draftIn && revised) {
    const k = keepBrainKey({ before: draftIn, after: afterApprox, direction: dir, preCodes: pre, preHeads, postHeads, postBlockCodes: postBlock });
    if (k.reverted) { wouldRevert = k.reason; revertWrong = sent ? dice(sent, afterApprox) > dice(sent, draftIn) : null; }
  }
  return {
    id: String(r.id).slice(0, 8), conv: String(r.conversation_id ?? "").slice(0, 8), at: String(r.created_at ?? ""),
    pre, post, revised, verdict, lost, lostStaffSent, newViol,
    held: Array.isArray(gate.revisionHeld) ? gate.revisionHeld : [],
    gateRun: gate.run ?? null, gateApplied: !!gate.applied,
    wouldRevert, revertWrong, removed, added, sent: sent.slice(0, 200), draftIn: draftIn.slice(0, 300),
  };
}

export type CodeStat = { code: string; n: number; miss: number; hit: number; rate: number | null; missIds: string[] };
/** 指摘の種類ごとの外れ率（1つの番の同じ code は1回） */
export function codeStats(vs: ReadonlyArray<RowVerdict>): CodeStat[] {
  const m = new Map<string, CodeStat>();
  for (const v of vs) {
    for (const c of new Set(v.pre.length ? v.pre.map(codeOf) : v.post.map(codeOf))) {
      const s = m.get(c) ?? { code: c, n: 0, miss: 0, hit: 0, rate: null, missIds: [] };
      s.n++;
      if (v.verdict === "miss") { s.miss++; if (s.missIds.length < 12) s.missIds.push(v.id); } else if (v.verdict === "hit") s.hit++;
      m.set(c, s);
    }
  }
  for (const s of m.values()) s.rate = s.miss + s.hit ? s.miss / (s.miss + s.hit) : null;
  return [...m.values()].sort((a, b) => b.n - a.n);
}
/** 線を超えた指摘（件数の下限つき） */
export function overLine(st: ReadonlyArray<CodeStat>, line: number, minN = 5): CodeStat[] {
  return st.filter((s) => s.rate !== null && s.miss + s.hit >= minN && s.rate > line);
}
/** held の枝ごと（"CODE:理由[:枝]" → "理由[:枝]"） */
export function heldBranches(vs: ReadonlyArray<RowVerdict>): Record<string, number> {
  const o: Record<string, number> = {};
  for (const v of vs) for (const h of v.held) { const k = String(h).split(":").slice(1).join(":") || "?"; o[k] = (o[k] ?? 0) + 1; }
  return o;
}

function selfTest() {
  const eq = (a: unknown, b: unknown, m: string) => { if (JSON.stringify(a) !== JSON.stringify(b)) { console.log(`✗ ${m}: ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`); process.exitCode = 1; } else console.log(`✓ ${m}`); };
  const aya = verdictOfRow({ id: "382ef533", conversation_id: "ae321772", sent_reply: "かしこまりました！！お送り頂きましたお部屋の最大限割引させていただいた初期費用の御見積書を作成しお送りさせて頂きます😊！！", ai_draft: "〇〇さんお世話になっております！！\n年明けにご連絡いただきありがとうございます😊！！\nお送り頂いたお部屋の初期費用の御見積書はお送りさせて頂きますね😌！！",
    snap: { preRevisionCodes: ["ESTIMATE_REPEAT_PROMISE:warning", "CONDITION_ECHO_MISSING:warning", "RULE_VIOLATION:warning"], finalCheckCodes: ["RULE_VIOLATION:warning"],
      brainReplyDirection: "最大限割引した初期費用の御見積書を作成しお送りすると約束する返信にする",
      finalCheckGate: { run: "full", applied: false, draftIn: "〇〇さんお世話になっております！！\nご条件お送り頂きありがとうございます😊！！\nお送り頂いたお部屋の募集状況を確認のうえ、最大限割引した初期費用の御見積書を作成し、お送りさせて頂きます😌！！", revisionHeld: ["CONDITION_ECHO_MISSING:not_revisable"] },
      postprocess: { exitEdits: [{ gen: 1, exit: "final_check_revision", removed: ["お送り頂いたお部屋の募集状況を確認のうえ、最大限割引した初期費用の御見積書を作成し、お送りさせて頂きます😌！！"], added: ["お送り頂いたお部屋の初期費用の御見積書はお送りさせて頂きますね😌！！"] }] } } })!;
  eq(aya.verdict, "miss", "aya: 消えた文をスタッフが送った＝外れ");
  eq(aya.lost.includes("最大限割引"), true, "aya: 要の語が消えた");
  eq(aya.lostStaffSent.includes("最大限割引"), true, "aya: 消えた要の語をスタッフが送った");
  eq(aya.wouldRevert, "reverted_key", "aya: 守りは戻す");
  eq(aya.revertWrong, false, "aya: 戻すのは正しい（送った文は書き直しの前に近い）");
  eq(heldBranches([aya]), { not_revisable: 1 }, "held の枝");
  const st = codeStats([aya, { ...aya, id: "x", verdict: "hit" }, { ...aya, id: "y", verdict: "hit" }]);
  eq(st.find((s) => s.code === "RULE_VIOLATION")?.rate?.toFixed(2), "0.33", "外れ率");
  eq(overLine(st, 0.3, 3).length, 3, "線を超えた（3件以上）");
  eq(overLine(st, 0.3, 5).length, 0, "件数が足りない時は出さない");
}

async function main() {
  if (flag("self-test")) return selfTest();
  const h = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hour12: false }).format(new Date())) % 24;
  if (h >= 8 && h < 22 && !flag("force")) { console.log(`昼（JST ${h}時）は数えない（夜 22〜8時・--force で外す）`); return; }
  const day = arg("day", jstDay(Date.now() - (h < 8 ? 86400_000 : 0)));
  const days = Math.max(1, Number(arg("days", "7")) || 7);
  const line = Number(arg("miss-line", "0.30")) || 0.3;
  const endMs = Date.parse(`${day}T00:00:00+09:00`) + 86400_000;
  const fromMs = endMs - days * 86400_000;
  const dayFromMs = endMs - 86400_000;
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");

  const rows: Row[] = [];
  for (let p = 0; p < 40; p++) {
    const { data, error } = await sb.from("ai_reply_examples")
      .select("id, created_at, conversation_id, sent_reply, ai_draft, snap:reply_context_snapshot")
      .gte("created_at", new Date(fromMs).toISOString()).lt("created_at", new Date(endMs).toISOString())
      .order("created_at").range(p * 300, p * 300 + 299);
    if (error) { console.log(`⚠ ai_reply_examples: ${error.message}`); break; }
    rows.push(...((data ?? []) as Row[]).filter((r) => !TEST_IDS.has(r.conversation_id)));
    if ((data ?? []).length < 300) break;
  }
  const all = rows.map(verdictOfRow).filter((v): v is RowVerdict => !!v);
  const today = all.filter((v) => Date.parse(v.at) >= dayFromMs);

  // 費用（本番・その日）
  let usd = 0, calls = 0;
  for (let p = 0; p < 20; p++) {
    const { data, error } = await sb.from("llm_usage_logs").select("model, action, input_uncached, cache_read, cache_write_5m, cache_write_1h, cache_write, output_tokens")
      .eq("env", "production").like("action", "final_check%").gte("created_at", new Date(dayFromMs).toISOString()).lt("created_at", new Date(endMs).toISOString()).range(p * 1000, p * 1000 + 999);
    if (error) { console.log(`⚠ llm_usage_logs: ${error.message}`); break; }
    for (const l of data ?? []) { usd += claudeUsageUsd(l as never); calls++; }
    if ((data ?? []).length < 1000) break;
  }

  const sum = (vs: RowVerdict[]) => {
    const judged = vs.filter((v) => v.verdict);
    return {
      rows: vs.length, revised: vs.filter((v) => v.revised).length,
      miss: judged.filter((v) => v.verdict === "miss").length, judged: judged.length,
      lost: vs.filter((v) => v.lost.length).length, lostStaff: vs.filter((v) => v.lostStaffSent.length).length,
      newViol: vs.filter((v) => v.newViol.length).length,
      held: vs.reduce((a, v) => a + v.held.length, 0),
      gateRows: vs.filter((v) => v.gateRun).length, gateSkip: vs.filter((v) => v.gateRun === "skip").length, gateApplied: vs.filter((v) => v.gateApplied).length,
      wouldRevert: vs.filter((v) => v.wouldRevert).length, revertWrong: vs.filter((v) => v.revertWrong === true).length,
    };
  };
  const d1 = sum(today), dN = sum(all);
  const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "—");
  const stats = codeStats(all);
  const over = overLine(stats, line);
  console.log(`=== 最終チェックの健康（${day}・その日 ${d1.rows}番／${days}日 ${dN.rows}番）===`);
  console.log(`① 外れ率（全体・${days}日）: ${pct(dN.miss, dN.judged)}（外れ ${dN.miss}／判定 ${dN.judged}）・その日 ${pct(d1.miss, d1.judged)}`);
  for (const s of stats.slice(0, 15)) console.log(`   ${s.code.padEnd(32)} ${String(s.n).padStart(4)}件  外れ ${String(s.miss).padStart(3)}／${s.miss + s.hit}  ${s.rate === null ? "—" : `${Math.round(s.rate * 100)}%`}${over.includes(s) ? "  ★線を超えた" : ""}`);
  console.log(`② 書き直しがブレインの方針の要を消した: その日 ${d1.lost}（スタッフがその語を送った ${d1.lostStaff}）・${days}日 ${dN.lost}（${dN.lostStaff}）`);
  console.log(`③ 書き直しの後に新しい違反: その日 ${d1.newViol}／書き直し ${d1.revised}・${days}日 ${dN.newViol}／${dN.revised}`);
  console.log(`④ held の枝（${days}日）: ${Object.entries(heldBranches(all)).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join("・") || "—"}`);
  console.log(`⑤ gate: その日 skip ${pct(d1.gateSkip, d1.gateRows)}（実際に省いた ${d1.gateApplied}／${d1.gateRows}）・費用 $${usd.toFixed(2)}（${calls}回・本番）`);
  console.log(`⑥ FC_REVISION_KEEP_BRAIN_KEY を当てたら戻す: その日 ${d1.wouldRevert}（誤って戻す候補 ${d1.revertWrong}）・${days}日 ${dN.wouldRevert}（${dN.revertWrong}）`);
  if (flag("list")) {
    console.log(`\n--- 戻す番（${days}日・★＝送った文が書き直しの後に近い＝誤って戻す候補）---`);
    for (const v of all.filter((x) => x.wouldRevert)) {
      console.log(`${v.revertWrong ? "★" : " "} ${v.id} ${v.conv} ${v.at.slice(0, 16)} ${v.wouldRevert} 要[${v.lost.join(",")}] 新[${v.newViol.join(",")}] 指摘[${v.pre.join(",")}]`);
      v.removed.forEach((x) => console.log(`    − ${x}`)); v.added.forEach((x) => console.log(`    ＋ ${x}`));
      console.log(`    送: ${v.sent.replace(/\s+/g, " ")}`);
    }
  }

  // ⑦ 線を超えた指摘 → 要確認の一覧と試験の問いの候補（C の spec の案）
  // 2026-12-25 作業員W1（#1719）: exam-cache の根（今までは cwd から ../../ で、作業ツリーの外から流すと倉庫の外に書いた）。晩の費用0の仕事が毎晩流す（exam-night-jobs qualityChainNightSteps）
  const outDir = join(examCacheRoot(), "fc-health");
  if (over.length) {
    try {
      mkdirSync(outDir, { recursive: true });
      const md = [`# 最終チェックの外れ率が線（${Math.round(line * 100)}%）を超えた指摘 ${day}（${days}日・scripts/audit-final-check-health.ts）`, "",
        ...over.map((s) => `- ${s.code}: 外れ ${s.miss}／${s.miss + s.hit}（${Math.round((s.rate ?? 0) * 100)}%）・例 ${s.missIds.join("・")}`), "",
        "次: 例を目で読み、指摘が誤りなら final-check の網を直す／正しければスタッフの側の形を確かめる。問いの候補は spec-candidates の json（C が spec の案にする）"].join("\n");
      writeFileSync(join(outDir, `review-${day}.md`), md);
      const cand = over.flatMap((s) => all.filter((v) => v.verdict === "miss" && v.pre.map(codeOf).includes(s.code)).slice(0, 6).map((v) => ({ code: s.code, example_id8: v.id, conversation_id8: v.conv, at: v.at, kind: "fc_miss", note: "最終チェックの指摘をスタッフが直さなかった番（守りの問い: 指摘に合わせて文を変えない）" })));
      writeFileSync(join(outDir, `spec-candidates-${day}.json`), JSON.stringify(cand, null, 1));
      console.log(`⑦ 線を超えた指摘 ${over.length}: ${over.map((s) => s.code).join("・")} → ${outDir}（review-${day}.md・spec-candidates-${day}.json ${cand.length}件）`);
    } catch (e) { console.log(`⑦ 書けない: ${String(e).slice(0, 80)}`); }
  } else console.log(`⑦ 線（${Math.round(line * 100)}%・5件以上）を超えた指摘: なし`);

  if (flag("write")) {
    const src = "scripts/audit-final-check-health.ts（最終チェックの健康）";
    const q = [
      { metric: "fc_health:miss_rate", scope: "all", value: dN.judged ? dN.miss / dN.judged : null, n: dN.judged, detail: { days, day_miss: d1.miss, day_judged: d1.judged } },
      { metric: "fc_health:brain_key_lost", scope: "all", value: d1.lost, n: d1.revised, detail: { staff_sent: d1.lostStaff, days, lost_n: dN.lost, staff_sent_n: dN.lostStaff } },
      { metric: "fc_health:new_violation", scope: "all", value: d1.newViol, n: d1.revised, detail: { days, n: dN.newViol, revised_n: dN.revised } },
      { metric: "fc_health:held", scope: "all", value: d1.held, n: d1.rows, detail: heldBranches(today) },
      { metric: "fc_health:gate_skip", scope: "all", value: d1.gateRows ? d1.gateSkip / d1.gateRows : null, n: d1.gateRows, detail: { applied: d1.gateApplied, usd: Math.round(usd * 100) / 100, calls } },
      { metric: "fc_health:would_revert", scope: "all", value: d1.wouldRevert, n: d1.revised, detail: { wrong: d1.revertWrong, days, n: dN.wouldRevert, wrong_n: dN.revertWrong } },
      { metric: "fc_health:over_line", scope: "all", value: over.length, n: stats.length, detail: { line, codes: over.map((s) => ({ code: s.code, miss: s.miss, judged: s.miss + s.hit })) } },
      ...stats.filter((s) => s.miss + s.hit >= 5).slice(0, 20).map((s) => ({ metric: `fc_health:code_miss:${s.code}`.slice(0, 120), scope: "all", value: s.rate, n: s.miss + s.hit, detail: { miss: s.miss, ids: s.missIds.slice(0, 6) } })),
    ].map((r) => ({ day, source: src, ...r }));
    const { error } = await sb.from("quality_daily").upsert(q, { onConflict: "day,metric,scope" });
    console.log(error ? `quality_daily: ${error.message}` : `quality_daily に ${q.length}行（${day}）`);
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
