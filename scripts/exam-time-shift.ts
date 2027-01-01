// scripts/exam-time-shift.ts — 試験の正解の時点のずれを、今使っている問題の組ごとに数える（書かない・LLM 0・DB は messages の送り手・時刻・書き手だけ読む）
//
// 2027-01-02 作業員W2（台帳 #2254・統括役 01/02 00時台・KB f1083025・76e13454・84c4a643）:
//   ① 組ごとにずれの数を出す。決め方は scripts/lib/exam-time-shift.ts（純関数・no_burst は #2247 の solveBurstFirstOf と同じ意味）。
//   組:
//     problems   試験の問題集（scripts/brain-exam/problems.json）の全部。正解の時点＝切れの後の最初のこちらの通（brain-exam-add.buildProblem の staffText の始め）
//       ├ rt      本物の外れの表（scripts/brain-exam/realmiss-table.json の行の id）＝毎晩の rt-main／rt-on の組
//       ├ owner   正解の元が竹内さんの基準（writer-labels.json の answerFrom が 竹内さんの送信／竹内さんの決め・印が今の問題と合う札だけ）＝夜の判定の良くなった・悪くなったの組
//       └ st2     書き手の札が竹内さん（第2の竹内の当ての金の組・st2-move-predict と同じ validLabelOf）。こちらだけ「切れの後の最初のこちらの通が竹内さん以外の書き手」も数える
//     thought    考えの試験の組（<exam-cache>/thought-exam/*/problems.json）。形は problems と同じ
//     frs        全部の記録の解き直し（<exam-cache>/full-record-solve*/run-*.json の items）。正解の時点＝竹内さんの番の送信（items の at）・切れ＝お客様の最後の通（custAt）
//                 ここだけ burstFirstOf（＝solveBurstFirstOf）でも数え、no_burst の種類と食い違う数を出す（0 でなければ定義が割れている）
//     turns      全部の記録の番の表（<exam-cache>/full-record/turns.jsonl・DB を読まない）＝解き直しの番を選ぶ元。joined（first／after_other／followup）を数える
//   ② 作る所の地図は scripts/lib/exam-time-shift-map.ts（台本ごとの正解の時点の決め方と、どこで弾けば全部の組にかかるか）
//   ③ 弾く切り替え EXAM_TIME_SHIFT_DROP（既定 off＝数えるだけ）。on の時だけ brain-exam-add.buildProblem が作らない（この台本は何も書かない）
//
// 実行（夜だけ全部・昼は --sample=5 まで・DB を読まないのは --no-db）:
//   npx tsx --env-file=.env.local scripts/exam-time-shift.ts [--exam-dir=<作業ツリー>] [--cache=<exam-cache>] [--sample=5] [--no-db] [--ids] [--recut] [--json=<書き出すファイル>]
//   --recut＝切り直しの下見（書かない）: ずれた問題を recutPlanOf の切れ（お客様の後→正解の直前のお客様の通／no_burst→正解の直前のこちらの通＋afterOurs）で
//     buildProblem に通し、作れる数・正解の文が入る数・作れない訳を数える（DB を読む量が増える＝夜だけ）
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { validLabelOf, isOwnerStandard, type ExamWriterLabelsFile } from "./lib/exam-writer-labels";
import {
  EXAM_TIME_SHIFT_VERSION, NO_BURST_KINDS, SHIFTED_KINDS, TIME_SHIFT_KINDS, burstFirstOf, problemTimeShiftOf, recutPlanOf, tallyTimeShift, timeShiftLine, timeShiftOf,
  type ShiftMsg, type TimeShiftKind,
} from "./lib/exam-time-shift";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => argv.includes(`--${k}`);
const jstHour = (ms: number) => new Date(ms + 9 * 3_600_000).getUTCHours();
/** 1問ごとに読む通の数（切れの後／送信の前）。届かなければ too_far */
const READ_N = 13;
const SAMPLE_MAX = 5;

type Prob = { id: string; conv?: string | null; at?: string | null } & Record<string, unknown>;
type RunItem = { id: string; conv: string; at: string; custAt: string };
type SetOut = { set: string; n: number; tally: ReturnType<typeof tallyTimeShift>; ids: Partial<Record<TimeShiftKind, string[]>>; extra?: Record<string, number> };

function readJson<T>(f: string): T | null { try { return JSON.parse(readFileSync(f, "utf8")) as T; } catch { return null; } }

async function pool<T, R>(items: ReadonlyArray<T>, n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { for (;;) { const i = next++; if (i >= items.length) return; out[i] = await fn(items[i]); } }));
  return out;
}

async function readAfter(sb: SupabaseClient, conv: string, cutAt: string): Promise<ShiftMsg[]> {
  const { data, error } = await sb.from("messages").select("sender, created_at, staff_writer").eq("conversation_id", conv).gt("created_at", cutAt).order("created_at", { ascending: true }).limit(READ_N);
  if (error) throw new Error(`messages: ${error.message}`);
  return (data ?? []) as ShiftMsg[];
}
async function readPrev(sb: SupabaseClient, conv: string, sendAt: string): Promise<ShiftMsg[]> {
  const { data, error } = await sb.from("messages").select("sender, created_at, staff_writer").eq("conversation_id", conv).lt("created_at", sendAt).order("created_at", { ascending: false }).limit(READ_N);
  if (error) throw new Error(`messages: ${error.message}`);
  return (data ?? []) as ShiftMsg[];
}

/** 切れと送信の間（解き直しの読み直し・古い順・BETWEEN_N 通まで） */
const BETWEEN_N = 200;
async function readBetween(sb: SupabaseClient, conv: string, cutAt: string, sendAt: string): Promise<ShiftMsg[]> {
  const { data, error } = await sb.from("messages").select("sender, created_at, staff_writer").eq("conversation_id", conv).gt("created_at", cutAt).lt("created_at", sendAt).order("created_at", { ascending: true }).limit(BETWEEN_N);
  if (error) throw new Error(`messages: ${error.message}`);
  return (data ?? []) as ShiftMsg[];
}

function setOf(set: string, rows: ReadonlyArray<{ id: string; kind: TimeShiftKind }>, extra?: Record<string, number>): SetOut {
  const ids: Partial<Record<TimeShiftKind, string[]>> = {};
  for (const r of rows) if (r.kind !== "aligned") (ids[r.kind] ??= []).push(r.id);
  return { set, n: rows.length, tally: tallyTimeShift(rows.map((r) => r.kind)), ids, ...(extra ? { extra } : {}) };
}

async function main() {
  const examDir = resolve(arg("exam-dir", "."));
  const cache = resolve(arg("cache", examCacheRoot()));
  const noDb = flag("no-db");
  const sample = Number(arg("sample", "0")) || 0;
  const h = jstHour(Date.now());
  if (!noDb && h >= 9 && h < 22 && (!sample || sample > SAMPLE_MAX)) throw new Error(`昼（JST 9〜22時）は --sample=${SAMPLE_MAX} までか --no-db（営業時間に全部を読まない）`);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!noDb && (!url || !key)) throw new Error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY が要る（--env-file=.env.local）");
  const sb = noDb ? null : createClient(url!, key!, { auth: { persistSession: false } });
  const cap = <T,>(xs: T[]) => (sample ? xs.slice(0, sample) : xs);
  const outs: SetOut[] = [];
  const notes: string[] = [];

  // ── problems（と部分の組）・thought
  const problems = readJson<Prob[]>(join(examDir, "scripts/brain-exam/problems.json")) ?? [];
  const labels = readJson<ExamWriterLabelsFile>(join(examDir, "scripts/brain-exam/writer-labels.json"));
  const table = readJson<{ windows?: Record<string, { rows?: Array<{ id?: string }> }> }>(join(examDir, "scripts/brain-exam/realmiss-table.json"));
  const rtIds = new Set(Object.values(table?.windows ?? {}).flatMap((w) => (w.rows ?? []).map((r) => String(r.id ?? ""))).filter(Boolean));
  const thoughtDir = join(cache, "thought-exam");
  const thoughtSets = existsSync(thoughtDir) ? readdirSync(thoughtDir).filter((d) => existsSync(join(thoughtDir, d, "problems.json"))) : [];
  type Shifted = { kind: TimeShiftKind; otherFirst: boolean; goldAt: string | null; msgs: ShiftMsg[] };
  const shiftCache = new Map<string, Shifted>();
  async function probShift(p: Prob): Promise<Shifted> {
    const conv = String(p.conv ?? ""), at = String(p.at ?? "");
    const k = `${conv}|${at}`;
    const hit = shiftCache.get(k); if (hit) return hit;
    if (!conv || !Number.isFinite(Date.parse(at)) || !sb) { const r: Shifted = { kind: "no_gold", otherFirst: false, goldAt: null, msgs: [] }; shiftCache.set(k, r); return r; }
    const after = await readAfter(sb, conv, new Date(Date.parse(at)).toISOString());
    const s = problemTimeShiftOf(at, after, { limit: READ_N });
    const first = after.find((m) => m.sender !== "customer");
    const r: Shifted = { kind: s.kind, otherFirst: !!first && !!first.staff_writer && first.staff_writer !== "takeuchi", goldAt: s.goldAt, msgs: after };
    shiftCache.set(k, r); return r;
  }
  if (!noDb) {
    const ps = cap(problems);
    const rows = await pool(ps, 3, async (p) => ({ p, ...(await probShift(p)) }));
    outs.push(setOf("problems（試験の問題集）", rows.map((r) => ({ id: r.p.id, kind: r.kind }))));
    outs.push(setOf("└ rt（本物の外れの表）", rows.filter((r) => rtIds.has(r.p.id)).map((r) => ({ id: r.p.id, kind: r.kind }))));
    const lab = (p: Prob) => validLabelOf(labels, p);
    outs.push(setOf("└ owner（竹内さんの基準の正解）", rows.filter((r) => isOwnerStandard(lab(r.p))).map((r) => ({ id: r.p.id, kind: r.kind }))));
    const st2 = rows.filter((r) => lab(r.p)?.writer === "takeuchi");
    outs.push(setOf("└ st2（書き手の札が竹内さん＝第2の竹内の金）", st2.map((r) => ({ id: r.p.id, kind: r.kind })), { 切れの後の最初のこちらの通が竹内さん以外: st2.filter((r) => r.otherFirst).length }));
    const noLabel = rows.filter((r) => !lab(r.p)).length;
    if (noLabel) notes.push(`problems のうち札が今の問題と合わない（無い・印が違う）${noLabel}問は owner／st2 に数えていない`);
    for (const d of thoughtSets) {
      const tp = cap(readJson<Prob[]>(join(thoughtDir, d, "problems.json")) ?? []);
      const tr = await pool(tp, 3, async (p) => ({ id: p.id, kind: (await probShift(p)).kind }));
      outs.push(setOf(`thought（考えの試験 ${d}）`, tr));
    }
  }

  // ── frs（全部の記録の解き直し）
  const frsFiles: Array<{ dir: string; file: string }> = [];
  for (const dir of ["full-record-solve", "full-record-solve-openai"]) {
    const d = join(cache, dir);
    if (existsSync(d)) for (const f of readdirSync(d).filter((f) => /^run-.*\.json$/.test(f)).sort()) frsFiles.push({ dir, file: f });
  }
  type RecutIn = { prob: Prob; goldAt: string; cutAt: string; kind: TimeShiftKind; msgs: ShiftMsg[] };
  const frsProbs = new Map<string, Prob>(), recutFrs = new Map<string, RecutIn>();
  if (!noDb && sb) {
    const frsCache = new Map<string, { kind: TimeShiftKind; burstNull: boolean; msgs: ShiftMsg[] }>();
    let disagree = 0; const disagreeIds: string[] = [];
    const allRows: Array<{ id: string; kind: TimeShiftKind }> = [];
    for (const { dir, file } of frsFiles) {
      const run = readJson<{ items?: RunItem[]; problemsFile?: string; provider?: string; copiedFrom?: { provider?: string; label?: string } | null }>(join(cache, dir, file));
      const items = cap(run?.items ?? []);
      const probsFile = run?.problemsFile && existsSync(run.problemsFile) ? run.problemsFile : join(cache, dir, file.replace(/^run-/, "problems-"));
      const fp = readJson<Prob[]>(probsFile) ?? [];
      const full = new Map(fp.map((p) => [p.id, String(p.conv ?? "")]));
      for (const p of fp) if (!frsProbs.has(p.id)) frsProbs.set(p.id, p);
      const rows = await pool(items, 3, async (it) => {
        const conv = full.get(it.id) ?? "";
        const k = `${conv}|${it.at}|${it.custAt}`;
        let r = frsCache.get(k);
        if (!r) {
          if (!conv) r = { kind: "no_gold", burstNull: false, msgs: [] };
          else {
            const sendIso = new Date(Date.parse(it.at)).toISOString();
            const prev = await readPrev(sb, conv, sendIso);
            const cut = Date.parse(it.custAt);
            let msgs = prev, truncated = prev.length >= READ_N && prev.every((m) => Date.parse(m.created_at) > cut);
            // 間の通が読んだ数より多い番は、切れから送信までを読み直す（間は全部こちらの通＝no_burst は決まっている・追客か他の人の後かを決めるため）
            if (truncated) { msgs = await readBetween(sb, conv, new Date(cut).toISOString(), sendIso); truncated = msgs.length >= BETWEEN_N; }
            const s = timeShiftOf({ cutAt: it.custAt, goldAt: it.at, msgs, truncated });
            r = { kind: s.kind, burstNull: burstFirstOf(prev) === null, msgs };
          }
          frsCache.set(k, r);
        }
        if ((r.kind === "aligned" || r.kind === "cust_after" || NO_BURST_KINDS.has(r.kind)) && r.burstNull !== NO_BURST_KINDS.has(r.kind)) { disagree++; disagreeIds.push(it.id); }
        if (SHIFTED_KINDS.has(r.kind) && conv) { const pr = frsProbs.get(it.id); if (pr && !recutFrs.has(it.id)) recutFrs.set(it.id, { prob: pr, goldAt: it.at, cutAt: it.custAt, kind: r.kind, msgs: r.msgs }); }
        return { id: it.id, kind: r.kind };
      });
      allRows.push(...rows);
      const who = run?.provider ?? (dir.endsWith("openai") ? "openai" : "deepseek");
      outs.push(setOf(`frs（${dir}/${file}・${who}${run?.copiedFrom ? `・写し元 ${run.copiedFrom.label ?? ""}` : ""}）`, rows));
    }
    const uniq = new Map(allRows.map((r) => [r.id, r]));
    outs.push(setOf("frs の全部（問題の id で重ねない）", [...uniq.values()], { "burstFirstOf と種類が食い違う": disagree }));
    if (disagree) notes.push(`frs で burstFirstOf（＝#2247 solveBurstFirstOf）と種類が食い違う ${disagree}問: ${disagreeIds.slice(0, 10).join(",")}`);
  }

  // ── turns（番の表・DB を読まない）
  const turnsFile = join(cache, "full-record/turns.jsonl");
  const turnJoined: Record<string, number> = {};
  if (existsSync(turnsFile)) {
    for (const line of readFileSync(turnsFile, "utf8").split("\n")) {
      if (!line.trim()) continue;
      try { const j = (JSON.parse(line) as { joined?: string }).joined ?? "?"; turnJoined[j] = (turnJoined[j] ?? 0) + 1; } catch { turnJoined["読めない"] = (turnJoined["読めない"] ?? 0) + 1; }
    }
  }

  // ── 切り直しの下見（--recut・書かない）: ずれた問題を recutPlanOf の切れで buildProblem に通し、作れるか・正解の文が入るかだけ数える
  const recutLines: string[] = [];
  const recutOut: Record<string, { n: number; ok: number; okWithGold: number; why: Record<string, number>; ids: { ok: string[]; ng: string[] } }> = {};
  if (flag("recut") && !noDb) {
    const { buildProblem } = await import("./brain-exam-add"); // 台本の入口（require.main）は走らない＝問題を作る部品だけ
    const specs = new Map((readJson<Array<{ id: string } & Record<string, unknown>>>(join(examDir, "scripts/brain-exam/spec.json")) ?? []).map((x) => [x.id, x]));
    const probIn: RecutIn[] = [];
    for (const p of problems) {
      const sh = shiftCache.get(`${String(p.conv ?? "")}|${String(p.at ?? "")}`);
      if (sh && SHIFTED_KINDS.has(sh.kind) && sh.goldAt) probIn.push({ prob: (specs.get(p.id) as Prob | undefined) ?? p, goldAt: sh.goldAt, cutAt: String(p.at), kind: sh.kind, msgs: sh.msgs });
    }
    for (const [name, ins] of [["problems（試験の問題集）", probIn], ["frs（解き直し・id で重ねない）", [...recutFrs.values()]]] as const) {
      const o = { n: ins.length, ok: 0, okWithGold: 0, why: {} as Record<string, number>, ids: { ok: [] as string[], ng: [] as string[] } };
      for (const x of ins) {
        const plan = recutPlanOf({ cutAt: x.cutAt, goldAt: x.goldAt, msgs: x.msgs, kind: x.kind });
        if (!plan) { o.why["切り直しの案が無い"] = (o.why["切り直しの案が無い"] ?? 0) + 1; o.ids.ng.push(x.prob.id); continue; }
        const { afterOurs: _drop, ...base } = x.prob as Record<string, unknown>;
        const spec = { ...base, at: plan.at, ...(plan.afterOurs ? { afterOurs: true } : {}) };
        const b = await buildProblem(spec as never, { goldAt: x.goldAt });
        if (typeof b === "string") { const w = b.startsWith("申込の門") ? "申込の門" : b.slice(0, 24); o.why[w] = (o.why[w] ?? 0) + 1; o.ids.ng.push(x.prob.id); continue; }
        o.ok++; o.ids.ok.push(x.prob.id);
        if (String((b as { staffText?: string }).staffText ?? "").trim()) o.okWithGold++;
      }
      recutOut[name] = o;
      recutLines.push(`切り直しの下見 ${name}: ${o.n}問 → 作れる ${o.ok}（正解の文が入る ${o.okWithGold}）・作れない ${o.n - o.ok}${Object.keys(o.why).length ? `（${Object.entries(o.why).map(([k, v]) => `${k} ${v}`).join("・")}）` : ""}`);
    }
  }

  // ── 出力
  console.log(`■ 試験の正解の時点のずれ（版 ${EXAM_TIME_SHIFT_VERSION}・切れの後 ${READ_N}通まで読む${sample ? `・試しに各組 ${sample}問` : ""}${noDb ? "・DB を読まない" : ""}）`);
  for (const o of outs) {
    console.log(`  ${timeShiftLine(o.set, o.tally)}${o.extra ? `｜${Object.entries(o.extra).map(([k, v]) => `${k} ${v}`).join("・")}` : ""}`);
    if (flag("ids")) for (const k of TIME_SHIFT_KINDS) if (k !== "aligned" && o.ids[k]?.length && (SHIFTED_KINDS.has(k) || k === "too_far")) console.log(`      ${k}: ${o.ids[k]!.join(",")}`);
  }
  const tn = Object.values(turnJoined).reduce((a, b) => a + b, 0);
  if (tn) console.log(`  turns（番の表 ${tn}番・DB なし）: ${Object.entries(turnJoined).map(([k, v]) => `${k} ${v}`).join("・")}（no_burst＝after_other＋followup ${(turnJoined.after_other ?? 0) + (turnJoined.followup ?? 0)}）`);
  for (const l of recutLines) console.log(`  ${l}`);
  for (const n of notes) console.log(`  注: ${n}`);
  const out = arg("json");
  if (out) { writeFileSync(out, JSON.stringify({ v: EXAM_TIME_SHIFT_VERSION, at: new Date().toISOString(), readN: READ_N, sample, sets: outs, turns: turnJoined, recut: recutOut, notes }, null, 1)); console.log(`  書いた: ${out}`); }
}

main().catch((e) => { console.error(String(e)); process.exit(1); });
