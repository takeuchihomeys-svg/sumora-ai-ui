// scripts/exam-lessons-shadow.ts — 試験の確かな悪化を統括の学びの下書きにして conductor_lessons に shadow で書く（LLM なし・作業員L・竹内さん 11/29）
//   読む物: 係の済んだ依頼と結果（exam-queue/done・results・既定 7日）・試験の辞書の場面（exam-dictionary.json）。
//   書く物: <exam-cache>/exam-lessons-shadow.json（下書きの一覧・試験の土台の表が読む）。
//   --write かつ CONDUCTOR_LESSONS_FROM_EXAM=on（既定 off）の時だけ conductor_lessons に is_current=false（本番は読まない）で書く（dedupe_key が同じ行は書かない）
//   2027-01-02 W2（台帳 #1661 C2）: 本物の外れの表の比べ（scripts/brain-exam/results/<rt-on-MMDD>.realmiss-compare.json・既定 7日）の「悪くなった」と
//     「両脚とも外れの同じ」も入口にする（scripts/lib/realmiss-lessons.ts・問×外れの段で1本・晩ごとの台帳 <exam-cache>/exam-lessons-realmiss.json・
//     1回に新しく下書きにするのは20本まで・入らない物は数だけ）。止める NIGHT_LESSONS_REALMISS=off。
//     書く時は埋め込みを付ける（表の embedding は NOT NULL＝前の upsert は埋め込みなしで、on にしても「書けない」で0行だった）。同じ鍵の行は hits だけ上げる（is_current は変えない）
// 実行: npx tsx --env-file=.env.local scripts/exam-lessons-shadow.ts [--days=7] [--write]
import { createClient } from "@supabase/supabase-js";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { shadowLessonsOf, lessonsFromExamOn, lessonBackOf, type ExamResultLite, type RouteSkip, type ShadowLesson } from "./lib/exam-lessons-shadow";
import { lessonRowProblems, lessonWriteKeyProblem } from "./lib/conductor-lessons-write";
import { admitRealmissNew, mergeRealmissNight, realmissCandsOf, realmissDraftOf, realmissLedgerStats, realmissLessonsOn, type RealmissCompareLite, type RealmissLedger, type RealmissOwner, type RealmissRow, type RealmissSkip } from "./lib/realmiss-lessons";
import type { SpecLite } from "./lib/realmiss-compare";
import { ownerStandardIndex, ownerStandardOn } from "./lib/exam-owner-standard";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const readJson = <T>(f: string, d: T): T => { try { return JSON.parse(readFileSync(f, "utf8")) as T; } catch { return d; } };
const OFF = /^(?:off|0|false|)$/i;

(async () => {
  const root = examCacheRoot(), Q = join(root, "exam-queue");
  const days = Number(arg("days", "7")) || 7;
  const cut = new Date(Date.now() - days * 86_400_000).toISOString().replace(/:/g, "-").slice(0, 19);
  const dict = readJson<{ problems?: Record<string, { scene?: string }> } | null>(join(root, "exam-dictionary.json"), null);
  const results: ExamResultLite[] = [];
  for (const f of existsSync(join(Q, "done")) ? readdirSync(join(Q, "done")) : []) {
    if (!f.endsWith(".json") || f.slice(0, 19) < cut) continue;
    const j = readJson<{ label?: string; runner?: string; env?: Record<string, string>; createdAt?: string } | null>(join(Q, "done", f), null);
    if (!j?.label || j.runner !== "brain-exam") continue;
    const r = readJson<{ worseSure?: Array<{ id: string; why?: string }>; missStages?: ExamResultLite["missStages"] } | null>(join(Q, "results", `${j.label}.json`), null);
    if (!r?.worseSure?.length) continue;
    results.push({ label: j.label, at: j.createdAt ?? f.slice(0, 19), switches: Object.entries(j.env ?? {}).filter(([, v]) => !OFF.test(String(v ?? "").trim())).map(([k]) => k), worseSure: r.worseSure, missStages: r.missStages ?? [] });
  }
  // 2026-11-29 作業員L（作業員A と分担・⑥学ぶ→②気づく）: --from=<作業員A の audit-night-results --lessons-out の json>（{ v:1, night, results: ExamResultLite[] }）も読む。
  //   同じ印の組は上の読みと重ねない。場面は missStages[].scene があれば辞書より先
  const fromFiles = arg("from", "").split(",").filter(Boolean);
  const sceneOfMiss = new Map<string, string>();
  for (const ff of fromFiles) {
    const j = readJson<{ v?: number; results?: Array<ExamResultLite & { missStages: Array<ExamResultLite["missStages"][number] & { scene?: string }> }> } | null>(ff, null);
    for (const r of j?.results ?? []) {
      if (!r?.label || !r.worseSure?.length || results.some((x) => x.label === r.label)) continue;
      for (const m of r.missStages ?? []) if (m.scene) sceneOfMiss.set(`${r.label}|${m.id}`, m.scene);
      results.push({ label: r.label, at: r.at, switches: r.switches ?? [], worseSure: r.worseSure, missStages: r.missStages ?? [] });
    }
  }
  // 2027-01-02 W2（#1661 B）: 正解の道は問題の accept（試験の採点の正解・scripts/brain-exam/spec.json）。読めない問題は下書きにしない（訳 accept で数える）
  const spec = readJson<Array<{ id?: string; accept?: string[]; mustNot?: string[] }> | null>(join("scripts", "brain-exam", "spec.json"), null);
  const acceptById = new Map((Array.isArray(spec) ? spec : []).filter((p) => p?.id && Array.isArray(p.accept)).map((p) => [p.id!, p.accept!]));
  const drafts: ShadowLesson[] = []; const seen = new Set<string>(); const skipped: Partial<Record<RouteSkip, number>> = {};
  for (const r of results) for (const d of shadowLessonsOf(r, (id) => sceneOfMiss.get(`${r.label}|${id}`) ?? dict?.problems?.[id]?.scene ?? null, (id) => acceptById.get(id) ?? null, skipped)) { if (seen.has(d.dedupe_key) || lessonRowProblems(d as never).length) continue; seen.add(d.dedupe_key); drafts.push(d); }
  // 2027-01-02 W2（#1661 C2）: 本物の外れの表の比べ（悪くなった・両脚とも外れの同じ）。窓の中の晩を古い順に台帳へ数え、この回に数えた晩から上限まで下書きにする
  // 表の比べと同じ物差し（accept と mustNot）で外れを読む
  const specById = new Map((Array.isArray(spec) ? spec : []).filter((p) => p?.id && Array.isArray(p.accept)).map((p) => [p.id!, { id: p.id!, accept: p.accept!, mustNot: Array.isArray(p.mustNot) ? p.mustNot : [] }]));
  const realmiss = realmissLessonsOn() ? realmissLessons(root, days, specById) : null;
  for (const d of realmiss?.drafts ?? []) { if (seen.has(d.dedupe_key) || lessonRowProblems(d as never).length) continue; seen.add(d.dedupe_key); drafts.push(d); }
  // 2027-01-02 W2（#1661・統括役 01/02 12時台「書く口が空のまま回っていた＝動いているかの見張りの穴」）: 確かな悪化の数・作業員の対から来た組・書かなかった訳も残す（見張りが「下書き 0」の訳を読む）
  const worse = results.reduce((a, r) => a + r.worseSure.length, 0);
  const fromPairs = results.filter((r) => /-pair$/.test(r.label)).length;
  writeFileSync(join(root, "exam-lessons-shadow.json"), JSON.stringify({ at: new Date().toISOString(), days, results: results.length, worse, fromPairs, skipped, specRead: acceptById.size, realmiss: realmiss ? realmiss.summary : { off: true }, drafts, back: lessonBackOf(results, new Set(drafts.map((d) => d.dedupe_key))) }, null, 1));
  const sk = Object.entries(skipped).filter(([, n]) => (n ?? 0) > 0).map(([k, n]) => `${({ route: "答えの道が読めない", accept: "正解が分からない", pathOk: "道は正解（文の外れ）", noMiss: "外れの段の記録が無い" } as Record<string, string>)[k] ?? k} ${n}`).join("・");
  console.log(`試験の外れ→学びの下書き: 確かな悪化のあった依頼 ${results.length}（うち作業員の対 ${fromPairs}）・確かな悪化 ${worse}・下書き ${drafts.length}${sk ? `・書かなかった ${sk}` : ""}（${days}日・正解の表 ${acceptById.size}問）`);
  console.log(realmiss ? `  ${realmiss.line}` : "  本物の外れの表は入口にしない（NIGHT_LESSONS_REALMISS=off）");
  if (!argv.includes("--write")) return;
  if (!lessonsFromExamOn()) { console.log("  conductor_lessons には書かない（CONDUCTOR_LESSONS_FROM_EXAM は既定 off）"); return; }
  if (!drafts.length) return;
  const keyProblem = lessonWriteKeyProblem(process.env);
  if (keyProblem) { console.log(`  書けない: ${keyProblem}`); return; }
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
  const { embedTexts } = await import("../app/lib/design-knowledge-rag-server");
  let ins = 0, upd = 0; const bad: string[] = [];
  for (const d of drafts) {
    const { data: cur, error: e1 } = await sb.from("conductor_lessons").select("id, hits").eq("dedupe_key", d.dedupe_key).maybeSingle();
    if (e1) { bad.push(`${d.dedupe_key}: ${e1.message}`); continue; }
    const hits = Math.max(1, Number((d as { hits?: number }).hits) || 1);
    if (cur) {
      if (hits > (Number((cur as { hits?: number }).hits) || 1)) { const { error } = await sb.from("conductor_lessons").update({ hits, updated_at: new Date().toISOString() }).eq("id", (cur as { id: string }).id); if (error) bad.push(`${d.dedupe_key}: ${error.message}`); else upd++; }
      continue;
    }
    const emb = (await embedTexts([d.situation_text])).vectors[0];
    if (!emb) { bad.push(`${d.dedupe_key}: 埋め込みが作れない`); continue; }
    const { error } = await sb.from("conductor_lessons").insert({ ...d, hits, is_current: false, embedding: JSON.stringify(emb) });
    if (error) bad.push(`${d.dedupe_key}: ${error.message}`); else ins++;
  }
  console.log(`  conductor_lessons に shadow（is_current=false）で 足した ${ins}行・数を上げた ${upd}行${bad.length ? `・書けない ${bad.length}（${bad.slice(0, 3).join("｜")}）` : ""}`);
})().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });

/** 本物の外れの表の下書き（台帳を読み・数え・書く。比べと答えの行は試験の結果の置き場・竹内さんの番は札の表） */
function realmissLessons(root: string, days: number, specById: ReadonlyMap<string, SpecLite>) {
  const RES = join("scripts", "brain-exam", "results");
  const ledgerFile = join(root, "exam-lessons-realmiss.json");
  const cutIso = new Date(Date.now() - days * 86_400_000).toISOString();
  const cmps = (existsSync(RES) ? readdirSync(RES) : []).filter((f) => f.endsWith(".realmiss-compare.json"))
    .map((f) => readJson<RealmissCompareLite | null>(join(RES, f), null)).filter((c): c is RealmissCompareLite => !!c?.at && !!c.on && !!c.main && c.at >= cutIso)
    .sort((a, b) => a.at!.localeCompare(b.at!));
  let ownerOf: ((id: string) => RealmissOwner) | null = null;
  if (ownerStandardOn()) {
    try {
      const labels = readJson<unknown>(join("scripts", "brain-exam", "writer-labels.json"), null);
      const ix = labels ? ownerStandardIndex(labels, readJson<Array<{ id: string } & Record<string, unknown>>>(join("scripts", "brain-exam", "problems.json"), [])) : null;
      if (ix?.readable) ownerOf = (id) => ix.of(id);
    } catch { ownerOf = null; }
  }
  const rowsMemo = new Map<string, RealmissRow[]>();
  const rowsOfLabel = (label: string): RealmissRow[] => {
    const hit = rowsMemo.get(label); if (hit) return hit;
    const out: RealmissRow[] = [];
    for (const lb of [label, ...["m", "a", "g", "x"].map((k) => `${label}-${k}`)]) {
      const f = join(RES, `${lb}.jsonl`); if (!existsSync(f)) continue;
      for (const l of readFileSync(f, "utf8").split(/\r?\n/)) { if (!l.trim()) continue; try { out.push(JSON.parse(l) as RealmissRow); } catch { /* 途中の行 */ } }
    }
    rowsMemo.set(label, out); return out;
  };
  let ledger = readJson<RealmissLedger | null>(ledgerFile, null) ?? { v: 1 as const, nights: [], entries: {} };
  const tally: Partial<Record<RealmissSkip, number>> = {};
  const newNights: string[] = []; let cands = 0, worse = 0, bothFail = 0;
  for (const c of cmps) {
    if (ledger.nights.some((x) => x.night === c.on)) continue; // 数えた晩は読み直さない（訳も2回数えない）
    const cs = realmissCandsOf({ cmp: c, rowsOf: (side, id) => rowsOfLabel(side === "on" ? c.on! : c.main!).filter((r) => r.id === id), specOf: (id) => specById.get(id) ?? null, ownerOf, tally });
    const m = mergeRealmissNight(ledger, { night: c.on!, at: c.at! }, cs);
    if (m.already) continue;
    ledger = m.ledger; newNights.push(c.on!); cands += cs.length; worse += cs.filter((x) => x.kind === "worse").length; bothFail += cs.filter((x) => x.kind === "bothFail").length;
  }
  const ad = admitRealmissNew(ledger, new Set(newNights));
  ledger = ad.ledger;
  writeFileSync(ledgerFile, JSON.stringify(ledger, null, 1));
  const inWin = new Set(ledger.nights.filter((x) => x.at >= cutIso).map((x) => x.night));
  const winEntries = Object.values(ledger.entries).filter((e) => e.nights.some((n) => inWin.has(n)));
  const drafts = winEntries.filter((e) => e.drafted).map(realmissDraftOf);
  // 窓の中に数えた物（見張り exam_lessons_back が「7日で外れの入口が 0」を読む・この回に新しく数えた晩の数とは別）
  const window = { nights: inWin.size, entries: winEntries.length, worse: winEntries.filter((e) => e.kind === "worse").length, bothFail: winEntries.filter((e) => e.kind === "bothFail").length, waiting: winEntries.filter((e) => !e.drafted).length };
  const st = realmissLedgerStats(ledger);
  const skipJa = Object.entries(tally).filter(([, n]) => (n ?? 0) > 0).map(([k, n]) => `${({ route: "答えの道が読めない", accept: "正解が分からない", noMiss: "比べの物差しで外れた回が無い", noRows: "答えの行が無い" } as Record<string, string>)[k] ?? k} ${n}`).join("・");
  const summary = { nightsRead: cmps.map((c) => c.on), nightsNew: newNights, cands, worse, bothFail, added: ad.added.length, leftover: ad.leftover.length, skipped: tally, owner: !!ownerOf, drafts: drafts.length, window, ledger: st };
  const line = `本物の外れの表（#1661 C2）: 窓の晩 ${cmps.length}（新しく数えた ${newNights.length}）・候補 ${cands}（悪くなった ${worse}・両脚とも外れ ${bothFail}）・新しい下書き ${ad.added.length}${ad.leftover.length ? `（上限で数だけ ${ad.leftover.length}）` : ""}${skipJa ? `・書かなかった ${skipJa}` : ""}・台帳 ${st.entries}本（下書き ${st.drafted}・数だけ ${st.waiting}・3晩以上 ${st.gateReady}・竹内さんの番 ${st.byOwner.owner}）${ownerOf ? "" : "・札の表が読めない＝竹内さんの番を先にできない"}`;
  return { drafts, summary, line };
}
