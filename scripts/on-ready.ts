// scripts/on-ready.ts — 作ったまま off（台帳 built_off）の行ごとに、on にする前の6つの点検のどれが欠けているかを数える（読むだけ・LLM 0・DB に書かない）
//
// 2027-01-02 作業員W2（台帳 #2253・KB daf81c77・09fb006e）。決め方は scripts/lib/on-ready.ts（純関数）。すぐ本番の門には入れない＝数えるだけ。
//   読む物（今ある部品をつなぐだけ・新しい読みは正解の時点のずれの messages だけ）:
//     台帳の分け …… scripts/off-backlog.ts の runOffBacklog（work_items built_off・rollout_overrides・コード・試験の置き場）
//     スイッチの一生 … <exam-cache>/switch-life.json（code・reachedN・mark）
//     全部 on の効き … <exam-cache>/switch-effect-verdict.json（効きあり／効きの外れ／どちらとも／まだ少ない／寄せられない）
//     正解の元 …… <exam-dir>/writer-labels.json と problems.json（answerFrom＝竹内さんの送信・決め）
//     段が効かない名 … scripts/lib/stage-up-candidates-load.ts の stageUpHold（pct:10 で見る）
//     本番の影の負け … 同じく shadowGateOf（shadow_brain_runs・直近30日）
//     確認待ち …… work_items の owner_question_id／owner_question_uuid のあるスイッチ（audit-night-results の pending と同じ読み）
//     第2の竹内 …… --st2=<file>（W1 の見立て係 scripts/lib/backlog-st2.ts の st2LedgerPlanRow を built_off に当てた行・{rows:[{id,action,certainty,basis,target}]}）
//       （01/02 は W1 の枝 w1-2235-st2-0101 の部品を作業員の控えで当てた。当てる前に親を st2ParentFor で付け替える＝作ったまま off を集めただけの束を
//        「束ねる」と読まない。#2235 が main に入ったら、この台本から st2LedgerPlanRow を直に呼ぶ形にする・--st2 が無い時は ⑥ を全部「分からない」に数える）
//     正解の時点 …… --timing の時だけ messages（竹内さんの正解の効く問題ごとに、お客様の番の後・最初のスタッフの通の前のお客様の通を数える）
// 実行: npx tsx --env-file=.env.local scripts/on-ready.ts [--exam-dir=<scripts/brain-exam の場所>] [--st2=<file>] [--timing] [--json=<出力>]
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runOffBacklog, type OffBacklog } from "./off-backlog";
import { materialLackLine } from "./lib/off-backlog";
import { examCacheRoot } from "./lib/llm-cassette";
import { STAGED_SWITCHES } from "../app/lib/switch-stage";
import { stageUpHold, loadShadowHitRows, shadowGateOf } from "./lib/stage-up-candidates-load";
import { isOwnerStandard, validLabelOf, type ExamWriterLabelsFile } from "./lib/exam-writer-labels";
import { offSwitchesInDir } from "./lib/switch-mark-coverage";
import { loadAllAllowlists, coveredSwitches, MARK_EXEMPT } from "./audit-switch-marks";
import { aggregateSwitchEffect } from "./lib/switch-effect";
import { readNightEffects } from "./lib/switch-effect-files";
import { effectSourceCounts, EFFECT_TARGET_SOURCES, EFFECT_TARGET_SOURCE_JA } from "./lib/effect-targets";
import { dutyTableCounts, DUTY_TABLE_KIND_JA } from "./lib/duty-table-of";
import { SWITCH_WRITER_MARK } from "./lib/writer-marks-table";
import { aixTextEffectOf, aixTextRunOf, AIX_TEXT_EFFECT_WINDOW_DAYS, AIX_TEXT_ID_PREFIX, type AixTextEffect, type AixTextRunLite } from "./lib/aix-text-effect";
import { onReadyOf, onReadyBreakdown, onReadyLines, readyExceptOf, isExamToolExempt, goldShiftOf, markGuardOf, effectVerdictOf, pairEffectsOf, mergePairEffect, pairEffectOn, type PairGroupLite, type PairEffect, ON_GATE_MAP, ON_CHECK_MARK, MARK_GUARD_JA, type MarkGuard, type OnReadyFacts, type St2View, type SwitchEffectV } from "./lib/on-ready";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => argv.includes(`--${k}`);
const readJson = <T>(p: string): T | null => { try { return existsSync(p) ? (JSON.parse(readFileSync(p, "utf8")) as T) : null; } catch { return null; } };

type LifeRowLite = { sw: string; code: string | null; seen?: string; mark: string | null; reachedN: number | null };
type Problem = { id: string; conv?: string | null; at?: string | null; staffDelayMin?: number | null } & Record<string, unknown>;

/** app の下の .ts/.tsx の中身（印が無い訳の分け: 段で読む名・app に出る名） */
function appCode(dir = "app"): string {
  const out: string[] = [];
  const walk = (d: string) => { for (const f of readdirSync(d)) { if (f === "__tests__" || f === "node_modules") continue; const p = join(d, f); let st; try { st = statSync(p); } catch { continue; } if (st.isDirectory()) walk(p); else if (/\.tsx?$/.test(f)) { try { out.push(readFileSync(p, "utf8")); } catch { /* 読めない */ } } } };
  try { walk(dir); } catch { /* 無い */ }
  return out.join("\n");
}

/**
 * ① の off/on の対の組（2027-01-02 作業員W2・#2253 Q1 の前・決まりは lib/on-ready.pairEffectsOf）: 前の晩の結果の読み（晩の初めと朝の回）が書く json の groups を、
 *   全部 on の組と同じ 14晩の窓で読む（ファイル名の晩の日で選ぶ・1晩2つ＝晩の初めと朝）。読めない・無い時は空＝今まで通り全部 on の組だけ
 */
export const PAIR_EFFECT_FILE_RE = /^route-progress-60d-(\d{4}-\d{2}-\d{2})-night-results(?:-morning)?\.json$/;
export function readPairEffects(cache: string, now: number, windowDays = 14): Map<string, PairEffect> {
  const dir = join(cache, "conductor-marks");
  if (!existsSync(dir)) return new Map();
  const since = new Date(now + 9 * 3600_000 - windowDays * 86_400_000).toISOString().slice(0, 10);
  const groups: PairGroupLite[] = [];
  for (const f of readdirSync(dir)) {
    const m = PAIR_EFFECT_FILE_RE.exec(f);
    if (!m || m[1] < since) continue;
    const j = readJson<{ groups?: PairGroupLite[] }>(join(dir, f));
    for (const g of j?.groups ?? []) groups.push(g);
  }
  return pairEffectsOf(groups);
}

/**
 * ① の AIX の文の試験（2027-01-02 作業員W2・#2253 の6歩目 Q3・決まりは lib/aix-text-effect.ts）: AIX の道の書き手の部品（writer-marks-table の path "aix"）は
 *   ブレインの試験で文を作らない＝当て先も効きも AIX の文の試験の結果から。結果の置き場の窓（14日）の中の回だけ読む（ファイルの時刻で先に絞る＝毎朝の1枚でも軽い）。
 *   止める: ON_READY_AIX_TEXT=off（今まで通りブレインの試験だけ）
 */
export const aixTextOnReadyOn = (env: Readonly<Record<string, string | undefined>>) => String(env.ON_READY_AIX_TEXT ?? "").trim().toLowerCase() !== "off";
export function readAixTextRuns(cache: string, now: number, windowDays = AIX_TEXT_EFFECT_WINDOW_DAYS): AixTextRunLite[] {
  const dir = join(cache, "aix-text-exam", "results");
  if (!existsSync(dir)) return [];
  const since = now - windowDays * 86_400_000;
  const out: AixTextRunLite[] = [];
  for (const f of readdirSync(dir)) {
    if (!f.endsWith(".json")) continue;
    try { if (statSync(join(dir, f)).mtimeMs < since) continue; } catch { continue; }
    const r = aixTextRunOf(f.replace(/\.json$/, ""), readJson<unknown>(join(dir, f)));
    if (r) out.push(r);
  }
  return out;
}
export function aixTextEffects(runs: readonly AixTextRunLite[], now: number): Map<string, AixTextEffect> {
  return new Map(Object.entries(SWITCH_WRITER_MARK).filter(([, w]) => w.path === "aix").map(([sw, w]) => [sw, aixTextEffectOf(runs, sw, w.mark, { nowMs: now })] as const));
}

/** 正解の時点のずれ（竹内さんの正解の効く問題だけ・1問1回の軽い読み） */
async function goldShifts(sb: SupabaseClient, ps: readonly Problem[]): Promise<Map<string, number | null>> {
  const out = new Map<string, number | null>();
  const todo = ps.filter((p) => p.conv && p.at && Number.isFinite(Date.parse(String(p.at))));
  for (let i = 0; i < todo.length; i += 8) {
    await Promise.all(todo.slice(i, i + 8).map(async (p) => {
      const t = Date.parse(String(p.at));
      const d = typeof p.staffDelayMin === "number" && p.staffDelayMin >= 0 ? p.staffDelayMin : 48 * 60;
      const { data, error } = await sb.from("messages").select("sender, created_at").eq("conversation_id", String(p.conv))
        .gt("created_at", new Date(t).toISOString()).lte("created_at", new Date(t + (d + 2) * 60_000).toISOString()).order("created_at").limit(30);
      out.set(p.id, error ? null : goldShiftOf((data ?? []) as Array<{ sender: string | null; created_at: string }>));
    }));
  }
  return out;
}

/**
 * 6つの点検を数える（読むだけ・LLM 0・DB に書かない）。台本の main と朝の1枚（self-improve の節・#2253 の4歩目）が同じ道を通る。
 *   off＝off の棚卸しを使い回す時（self-improve の offBl.r）・st2File＝⑥ の元（無ければ ⑥ は全部「分からない」）・timing＝① の正解の時点を読む
 */
export type RunOnReadyOpts = { now?: number; off?: OffBacklog; examDir?: string; st2File?: string | null; timing?: boolean };
export async function runOnReady(sb: SupabaseClient, o: RunOnReadyOpts = {}) {
  const now = o.now ?? Date.now();
  const cache = examCacheRoot();
  const examDir = o.examDir ?? "scripts/brain-exam";

  const off = o.off ?? await runOffBacklog(sb, { now });
  const life = new Map(((readJson<{ rows: LifeRowLite[] }>(join(cache, "switch-life.json"))?.rows) ?? []).map((r) => [r.sw, r]));
  const eff = new Map(((readJson<{ rows: Array<{ sw: string; verdict: SwitchEffectV }> }>(join(cache, "switch-effect-verdict.json"))?.rows) ?? []).map((r) => [r.sw, r.verdict]));
  // 2027-01-02 作業員W2（#2253 の2歩目）: 控えに無いスイッチの効きは晩の組を寄せた行で補う（届いていない が落ちていた・lib/on-ready.effectVerdictOf）
  const aggRows = (() => { try { return new Map(aggregateSwitchEffect(readNightEffects(cache, now)).rows.map((r) => [r.sw, { verdict: r.verdict as SwitchEffectV, touched: r.touched }] as const)); } catch { return new Map<string, { verdict: SwitchEffectV; touched: number }>(); } })();
  const pairEff = pairEffectOn(process.env) ? readPairEffects(cache, now) : new Map<string, PairEffect>();
  const aixText = aixTextOnReadyOn(process.env) ? aixTextEffects(readAixTextRuns(cache, now), now) : new Map<string, AixTextEffect>();
  const labels = readJson<ExamWriterLabelsFile>(join(examDir, "writer-labels.json"));
  const problems = readJson<Problem[]>(join(examDir, "problems.json"));
  const probById = new Map((problems ?? []).map((p) => [p.id, p]));
  const st2File = o.st2File ? readJson<{ rows: Array<St2View & { id: number }> }>(o.st2File) : null;
  const st2 = new Map((st2File?.rows ?? []).map((r) => [r.id, { action: r.action, certainty: r.certainty, basis: r.basis, target: r.target ?? null } as St2View]));
  const { data: pq } = await sb.from("work_items").select("switch_name").not("switch_name", "is", null).or("owner_question_id.not.is.null,owner_question_uuid.not.is.null");
  const pending = new Set(((pq ?? []) as Array<{ switch_name: string }>).map((x) => String(x.switch_name).trim()));
  const { data: ov } = await sb.from("rollout_overrides").select("switch_name, stage, reason, set_by, updated_at");
  const shadow = shadowGateOf((ov ?? []) as never, await loadShadowHitRows(sb), now).blocks;
  const staged = new Set(STAGED_SWITCHES.map((s) => s.name));
  const names = [...new Set(off.verdicts.map((v) => (v.row.switch_name ?? "").trim()).filter(Boolean))];
  const hold = stageUpHold(names.map((n) => ({ switch_name: n, stage: "pct:10" }) as never));

  const ownerGoldOf = (ids: readonly string[]): string[] | null => {
    if (!labels || !problems) return null;
    return ids.filter((id) => { const p = probById.get(id); return !!p && isOwnerStandard(validLabelOf(labels, p)); });
  };
  const goldIds = [...new Set(off.verdicts.flatMap((v) => ownerGoldOf(v.eff) ?? []))];
  const shifts = o.timing ? await goldShifts(sb, goldIds.map((id) => probById.get(id)!).filter(Boolean)) : null;

  const facts: OnReadyFacts[] = off.verdicts.map((v) => {
    const sw = (v.row.switch_name ?? "").trim() || null;
    const l = sw ? life.get(sw) : undefined;
    const gold = ownerGoldOf(v.eff);
    const timed = gold && shifts ? gold.filter((id) => shifts.get(id) != null) : null;
    const mark = v.mark ?? l?.mark ?? null;
    // AIX の文の試験の当て先（印が立った問題）は正解が竹内さんの送った AIX の通・押した時の文＝時点のずれ 0（lib/aix-text-effect の③）
    const ax = sw ? aixText.get(sw) : undefined;
    const axIds = (ax?.touched ?? []).map((id) => AIX_TEXT_ID_PREFIX + id);
    //   ブレインの側の正解が読めない（null）・時点を読んでいない時は、AIX の文の問題を足しても「分からない」を消さない（ブレインの側に竹内さんの正解が無い時だけ AIX の文の問題で決める）
    const brainGoldN = gold?.length ?? 0;
    const axOnly = axIds.length > 0 && brainGoldN === 0 && !(gold == null && v.eff.length > 0);
    return {
      id: v.row.id, switchName: sw, offKind: v.kind,
      effectIds: [...v.eff, ...axIds],
      ownerGoldIds: !axIds.length ? gold : gold == null ? (v.eff.length ? null : axIds) : [...gold, ...axIds],
      goldShiftIds: timed ? timed.filter((id) => (shifts!.get(id) ?? 0) > 0) : axOnly ? [] : null,
      goldTimedN: timed ? timed.length + axIds.length : axOnly ? axIds.length : null,
      effect: sw ? mergePairEffect(mergePairEffect(effectVerdictOf({ fromFile: eff.get(sw), agg: aggRows.get(sw), mark }), pairEff.get(sw)?.verdict), ax?.verdict) : null,
      inCode: !l ? null : l.code === "absent" ? false : l.code ? true : l.seen === "app" ? true : l.seen === "none" ? false : null,
      materialLack: materialLackLine(`${v.row.blocker ?? ""} ${v.row.exam_result ?? ""} ${(v.row.next_step ?? "").split("\n")[0]}`),
      inDutyTable: v.inTable, dutyWhy: sw && !v.inTable ? (() => { const d = off.duty.get(sw); return d ? DUTY_TABLE_KIND_JA[d.kind] : null; })() : null,
      reachHold: sw ? hold.get(sw) ?? null : null,
      reachedN: l?.reachedN ?? null,
      staged: !!sw && staged.has(sw), ownerPending: !!sw && pending.has(sw),
      mark, shadowLost: sw ? shadow.get(sw) ?? null : null,
      st2: st2.get(v.row.id) ?? null,
      examTool: !!sw && isExamToolExempt(MARK_EXEMPT[sw]),
    };
  });
  const rs = facts.map(onReadyOf);
  const b = onReadyBreakdown(rs);
  return { off, facts, rs, b, day: off.day, readyExceptSt2: readyExceptOf(rs, "st2"), st2Rows: st2.size, timing: !!o.timing, life, eff, pairEff, aixText, labels, problems, st2, pending, shadow, hold, shifts, goldIds };
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY が要る（--env-file=.env.local）");
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const now = Date.now();
  const { off, facts, rs, b, readyExceptSt2, life, eff, pairEff, aixText, labels, problems, st2, pending, shadow, hold, shifts, goldIds } = await runOnReady(sb, { now, examDir: arg("exam-dir", "scripts/brain-exam"), st2File: arg("st2") || null, timing: flag("timing") });
  console.log(onReadyLines(b).join("\n"));
  console.log(`  ⑥ を除く5つが通った ${readyExceptSt2}${st2.size ? "" : "（--st2 が無い＝⑥ は全部「分からない」）"}`);
  // 効く問題の当て先の出どころ（候補だけ・行ごとの一番目・off-backlog の effSrc）
  const effSrc = (i: number) => (facts[i].switchName ? off.effSrc.get(facts[i].switchName!) : undefined);
  const firstSrc = (i: number) => { const e = effSrc(i); return e?.ids.length ? e.from[e.ids[0]] : null; };
  const es = effectSourceCounts(rs.map((r, i) => (r.candidate ? effSrc(i) : undefined)).filter((x): x is NonNullable<typeof x> => !!x));
  // 受け持ち表に行が無い訳（候補だけ・種類ごと・#2253 の3歩目）
  const dutyLack = dutyTableCounts(rs.map((r, i) => (r.candidate && facts[i].switchName ? off.duty.get(facts[i].switchName!) : undefined)).filter((x): x is NonNullable<typeof x> => !!x));
  console.log(`  候補の受け持ち表に行が無い訳: ${dutyLack.map((x) => `${DUTY_TABLE_KIND_JA[x.kind]} ${x.n}`).join("・") || "なし"}`);
  console.log(`  候補の効く問題の当て先の出どころ: ${EFFECT_TARGET_SOURCES.map((k) => `${EFFECT_TARGET_SOURCE_JA[k]} ${es[k]}`).join("・")}・無い ${es.none}`);
  // 印が無い訳（根の分け）: 11/27 の印の点検（env で読む形だけ）の外に、段で読む既定 off がある
  const code = appCode();
  const stagedRead = new Set([...code.matchAll(/\b[a-zA-Z]*[Ss]taged\w*\(\s*"([A-Z][A-Z0-9_]+)"/g)].map((m) => m[1]));
  const envChecked = new Set(offSwitchesInDir(join("app", "lib")));
  const allow = loadAllAllowlists(); // 2027-01-02 作業員W2（問1＝ア）: 許しは2枚（11/27 の env で読む形・01/02 の段で読む既定 off）
  const markless = rs.filter((r, i) => r.candidate && !facts[i].mark && r.switchName);
  const inApp = new Set(markless.map((r) => r.switchName!).filter((n) => new RegExp(`(?<![A-Z0-9_])${n}(?![A-Z0-9_])`).test(code)));
  const covered = coveredSwitches();
  const guards = new Map<MarkGuard, number>();
  for (const r of markless) { const g = markGuardOf(r.switchName!, { allow, envChecked, stagedRead, inApp, covered }); guards.set(g, (guards.get(g) ?? 0) + 1); }
  console.log(`  候補の印なし ${markless.length} の訳: ${[...guards].sort((a, c) => c[1] - a[1]).map(([g, n]) => `${MARK_GUARD_JA[g]} ${n}`).join("・")}`);
  console.log(`  ① の off/on の対の組（前の晩の結果の読み・14晩）: ${pairEff.size} 本${pairEff.size ? `（${[...pairEff].slice(0, 8).map(([sw, p]) => `${sw} ${p.verdict}（${p.label}）`).join("・")}${pairEff.size > 8 ? ` ほか ${pairEff.size - 8}` : ""}）` : ""}${pairEffectOn(process.env) ? "" : "（ON_READY_PAIR_EFFECT=off＝読まない）"}`);
  { const xs = [...aixText.values()]; const vs = new Map<string, number>(); for (const x of xs) vs.set(x.verdict ?? "判定なし", (vs.get(x.verdict ?? "判定なし") ?? 0) + 1);
    console.log(`  ① の AIX の文の試験（aix の道の書き手 ${xs.length} 本・${AIX_TEXT_EFFECT_WINDOW_DAYS}日）: 当て先あり ${xs.filter((x) => x.touched.length).length}・組あり ${xs.filter((x) => x.pairs).length}・${[...vs].map(([k, n]) => `${k} ${n}`).join("・")}${aixTextOnReadyOn(process.env) ? "" : "（ON_READY_AIX_TEXT=off＝読まない）"}`); }
  console.log(`  材料: switch-life ${life.size}・効きの判定 ${eff.size}・正解の札 ${labels ? Object.keys(labels.labels ?? {}).length : "読めない"}・問題 ${problems?.length ?? "読めない"}・第2の竹内の見立て ${st2.size}・確認待ちのスイッチ ${pending.size}・影で負け ${shadow.size}・段が効かない ${hold.size}・正解の時点 ${shifts ? `読んだ ${[...shifts.values()].filter((x) => x != null).length}/${goldIds.length}（ずれ ${[...shifts.values()].filter((x) => (x ?? 0) > 0).length}）` : "読んでいない（--timing）"}`);
  console.log(`  今の門が見ている点検: ${ON_GATE_MAP.map((g) => `${g.id}=${[...g.sees.map((c) => ON_CHECK_MARK[c]), ...g.partial.map((c) => `(${ON_CHECK_MARK[c]})`)].join("") || "なし"}`).join("・")}`);
  if (arg("json")) writeFileSync(arg("json"), JSON.stringify({ at: new Date(now).toISOString(), breakdown: b, rows: rs.map((r, i) => ({ ...r, facts: { ...facts[i], effectIds: facts[i].effectIds.length, effectFrom: firstSrc(i), dutyKind: facts[i].switchName ? off.duty.get(facts[i].switchName!)?.kind ?? null : null, ownerGoldIds: facts[i].ownerGoldIds?.length ?? null, goldShiftIds: facts[i].goldShiftIds?.length ?? null } })) }, null, 1));
}
if (process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/on-ready.ts")) main().catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); });
