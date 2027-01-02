// scripts/exam-pick.ts — 試験のブレイン: 竹内さんとの外れを1番ずつ読み、off のスイッチのどれを on にすれば直るかを予想して、今夜の試験の順と問題を決める（2027-01-02 統括役・台帳 #2233・KB 56470b45・cb9a0410）
//   決まりと理解の書面は scripts/lib/exam-pick.ts。使うのは scripts/exit-plan.ts（applyPicks で計画を並べ替える）。翌朝の答え合わせは scripts/lib/exam-pick-score.ts（次の晩の「必ず読む物」に戻る）。
//   必ず読む物（先頭・1晩同じ文＝DeepSeek のキャッシュで前と同じ所は約30分の1）: 役目・P0 の決め全部・第2の竹内の考え全部・AIX-META の表全部・off のスイッチ全部と前の結果・前の晩までの当たり外れ。
//   近い物だけ引く（RAG・1番ごと）: 近い決めと知見（exam_problem_kb_links）・竹内さん本人の似た番と近い考え（scripts/lib/pick-st2.ts）・AIX の行・効きそうなスイッチ（印が立った珍しい物＋説明が近い物）・似た問題の今の状態。
//   実行（cwd＝係の場所・npx tsx --env-file=.env.local の後ろ）:
//     scripts/exam-pick.ts [--show=q580] [--all]          見るだけ（LLM 0・書かない）
//     scripts/exam-pick.ts --llm --write [--max-usd=0.6] [--budget-min=9] [--only=q580,q672]   晩の段（DeepSeek は 22〜8時だけ）
//   止める: EXAM_PICK=off（選ばない＝計画は数の順）・shadow（選んで控えるが並べには使わない）
import "./lib/script-deepseek-gate"; // 申込の門（DeepSeek を呼ぶ台本は必ず通す・竹内さんの決まり 9/26）。送るのは伏せた試験の問題と決めの文だけ
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { embedTexts } from "../app/lib/design-knowledge-rag-server";
import { altUsageUsd } from "../app/lib/llm-price";
import { recordAltUsageAuto } from "../app/lib/llm-usage-recorder";
import { callDeepSeek } from "../app/lib/vision-alt-provider";
import { askOrderOf, askPick, blockedPicksOf, buildHead, buildsOf, buildTail, carryOf, cosine, HEAD_JA, parsePick, PICK_DIR, PICK_LIMITS, pickFileOf, pickKeyOf, pickMode, rankPicks, sha12, vecOf, type AiSide, type PickUse, type MissPick, type PickFile, type SwitchCard, type TailInput } from "./lib/exam-pick";
import { calibLinesOf } from "./lib/exam-pick-score"; // 2027-01-02 作業員W2（#2233）: 前の晩の答え合わせ（score-<晩>.json の lines・8本・1本120字まで）
import { EXIT_JA, EXIT_PLAN_DIR, type ExitCode } from "./lib/exit-plan";
import { EXIT_DAY_FROM, EXIT_DAY_TO } from "./lib/exit-plan-auto";
import { ownerStandardIndex } from "./lib/exam-owner-standard";
import { cardEmbeddingInput, cardOfProblem } from "./lib/exam-rag";
import { fetchAllRowsResult } from "./lib/fetch-all-rows";
import { maskFn } from "./lib/exam-rag-run";
import { matchKb } from "./lib/exam-rag-store";
import { loadPickSt2Detailed, pickSt2StatLine } from "./lib/pick-st2";
import { examCacheRoot } from "./lib/llm-cassette";
import { COVER_JA, COVER_NIGHTS, examStateOf, type CoverState, type NightCell } from "./lib/miss-cover";
import { linkBaseOf, linkTurnOf, readWatchRows, runMissCover, type CoverMissIn } from "./lib/miss-cover-run"; // 2027-01-02 統括役（外れの問題集・KB b3532808）
import { fitsTurn, problemsOfTurn } from "./lib/miss-turn-link";
import { ST2_NOT_WORK_CS } from "./lib/second-takeuchi-thoughts"; // 働き方の考え（場面 work）はお客様の番の試験に混ぜない
import { fillProblemsFromShared } from "./lib/exam-problems-store";
import { missBreakJaOf, type MissBreak } from "../app/lib/miss-layer";
import { isNoLineTestConversation, isTestConversation } from "../app/lib/test-conversations";
import { finalRouteOf, tallyRows, type ExamRowLite, type SpecLite } from "./lib/realmiss-compare";
import { st2TextBlockReason } from "./lib/st2-send-gate";
import { groupRowsOf, nightKeyOfMs } from "./lib/switch-effect-files";

const args = process.argv.slice(2);
const arg = (k: string, d = "") => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => args.includes(`--${k}`);
const readJson = <T,>(f: string): T | null => { try { return JSON.parse(readFileSync(f, "utf8")) as T; } catch { return null; } };
const ls = (d: string) => { try { return readdirSync(d); } catch { return [] as string[]; } };
const MODEL = "deepseek-v4-pro", ACTION = "exam_pick";
type PlanRow = { sw: string; id: number | null; code: ExitCode; why: string; score: number | null; ids?: string[] };
type IdxRow = { id: string; type: string | null; sub: string | null; words: string | null; answer: string | null; accept: string[] | null; embedding: unknown };
type KbRow = { id: string; title: string; insight: string; priority: number | null };
type Spec = SpecLite & { accept?: string[]; mustNot?: string[]; decisions?: Array<{ kb: string }> };
type Row = ExamRowLite & { raw?: unknown; brain?: Record<string, unknown> | null; path?: { code?: string } | null; draft?: { text?: string | null } | null };
const chunk = <T,>(xs: readonly T[], n: number): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));
const S1 = (v: unknown, n: number) => { const s = String(v ?? "").replace(/\s+/g, " ").trim(); return s.length > n ? `${s.slice(0, n)}…` : s; };

/** 名簿の注（app/lib/switch-stage.ts の行の終わり）＝スイッチが何をする物かの説明 */
function stagedNotes(file: string): Map<string, string> {
  const m = new Map<string, string>();
  for (const l of (existsSync(file) ? readFileSync(file, "utf8") : "").split(/\r?\n/)) { const at = l.indexOf("//"), note = at > 0 ? l.slice(at + 2).trim() : ""; if (note) for (const x of l.slice(0, at).matchAll(/name: "([A-Z0-9_]+)"/g)) m.set(x[1], note); }
  return m;
}
/** 名簿に注が無く台帳の行も無いスイッチの説明: コードの注（名のある行か、すぐ上の注）から取る。試験のファイルは見ない */
function codeNotes(root: string, names: ReadonlySet<string>): Map<string, string> {
  const m = new Map<string, string>(), word = /[A-Z][A-Z0-9_]{4,}/g;
  if (!names.size) return m;
  for (const d of [join(root, "app", "lib"), join(root, "app", "api", "generate-reply")]) for (const f of ls(d).filter((x) => x.endsWith(".ts"))) {
    const text = readFileSync(join(d, f), "utf8"), hit = new Set((text.match(word) ?? []).filter((w) => names.has(w) && !m.has(w)));
    if (!hit.size) continue;
    const L = text.split(/\r?\n/);
    for (const w of hit) for (let i = 0; i < L.length; i++) {
      if (!L[i].includes(w)) continue;
      const own = /(?:\/\/|\/\*\*?|^\s*\*)\s*(.+?)(?:\*\/)?\s*$/.exec(L[i])?.[1] ?? "", up = [L[i - 1], L[i - 2]].map((x) => /^\s*(?:\/\/|\/\*\*?|\*)\s*(.+?)(?:\*\/)?\s*$/.exec(x ?? "")?.[1] ?? "").filter(Boolean), note = own.length >= 20 ? own : up[0] ?? "";
      if (note.length >= 20) { m.set(w, `${note}（${f}）`); break; }
    }
  }
  return m;
}
/** 1つの答えの行を「判断の言葉・最後の答え・AI の読み」に */
function aiSideOf(r: Row | undefined): AiSide {
  if (!r?.brain) return null;
  const raw = (typeof r.raw === "string" ? (() => { try { return JSON.parse(r.raw as string) as Record<string, unknown>; } catch { return {}; } })() : (r.raw ?? {})) as Record<string, unknown>, b = r.brain, tc = (b.turn_contract ?? {}) as Record<string, unknown>;
  const one = (x: Record<string, unknown>) => [x.reply_mode === "aix" ? `AIX ${S1(x.action, 60)}${x.check_pattern ? `/${S1(x.check_pattern, 30)}` : ""}` : "返信", S1(x.reply_direction, 130), Array.isArray(x.key_topics) && x.key_topics.length ? `話題: ${S1((x.key_topics as unknown[]).slice(0, 5).join("・"), 90)}` : ""].filter(Boolean).join("・");
  return { first: [S1(raw.action, 80), S1(raw.reply_direction, 110), raw.reason ? `訳: ${S1(raw.reason, 70)}` : ""].filter(Boolean).join("・") || "記録なし", last: `${one(b)}${r.draft?.text ? `／書いた文: ${S1(r.draft.text, 260)}` : ""}`, code: String(r.path?.code ?? "?"), judged: finalRouteOf(r)?.code.label, read: S1(tc.situation, 200) };
}

/** 外れの問題集の回に渡す物。読みや LLM が途中で落ちても、ここまで出来ていれば最後に必ず回す */
let coverJob: ((builds: ReadonlyMap<number, string>) => Promise<unknown>) | null = null;
let coverBuilds = new Map<number, string>();
const isTest = (c: string) => isTestConversation(c) || isNoLineTestConversation(c);

async function main(): Promise<void> {
  const t0 = Date.now(), cache = examCacheRoot(), root = arg("root", process.cwd()), RESULTS = join(root, "scripts", "brain-exam", "results"), night = nightKeyOfMs(t0), mode = pickMode(process.env), llm = flag("llm");
  const say = (s: string) => console.log(s), lap = (s: string) => { if (flag("time")) say(`  [${Math.round((Date.now() - t0) / 100) / 10}秒] ${s}`); };
  const hour = new Date(t0 + 9 * 3_600_000).getUTCHours();
  if (llm && hour >= EXIT_DAY_FROM && hour < EXIT_DAY_TO) { say(`試験のブレイン: 今は ${hour}時＝DeepSeek は夜（22〜8時）だけ。--llm を外せば中身だけ見られる`); process.exitCode = 1; return; }
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "", { auth: { persistSession: false } });

  // ─── 晩ごとの答え（main と全部 on） ───
  type Note = { at?: string; endedAt?: string; parts?: Array<{ key: string; ids: string[] }> };
  const nights = ls(RESULTS).flatMap((f) => { const m = /^rt-main-(\d{4})\.realmiss\.json$/.exec(f); const n = m ? readJson<Note>(join(RESULTS, f)) : null; return m && n?.endedAt && n.at ? [{ mmdd: m[1], at: n.at, note: n, onEnded: !!readJson<Note>(join(RESULTS, `rt-on-${m[1]}.realmiss.json`))?.endedAt }] : []; }).sort((a, b) => a.at.localeCompare(b.at)).slice(-COVER_NIGHTS - 2);
  if (!nights.length) throw new Error(`本物の外れの main の組が1つも無い（${RESULTS}）`);
  const specs = new Map((readJson<Spec[]>(join(root, "scripts", "brain-exam", "spec.json")) ?? []).map((s) => [(s as { id: string }).id, s]));
  const cells = new Map<string, NightCell[]>(), lastMain = new Map<string, Row>(), lastOn = new Map<string, Row>(), put = (id: string, at: string, k: "main" | "on", v: boolean) => { const night = at.slice(0, 10), xs = cells.get(id) ?? [], c = xs.find((x) => x.night === night); if (c) c[k] = v; else xs.push({ night, at, main: k === "main" ? v : null, on: k === "on" ? v : null }); cells.set(id, xs); };
  for (const n of nights) for (const k of ["main", "on"] as const) {
    if (k === "on" && !n.onEnded) continue;
    const rows = groupRowsOf(RESULTS, `rt-${k}-${n.mmdd}`) as unknown as Row[];
    for (const [id, t] of tallyRows(rows, specs)) if (t.n) put(id, n.at, k, t.pass * 2 > t.n);
    for (const r of rows) if (r.brain) (k === "main" ? lastMain : lastOn).set(r.id, r);
  }
  const basedOn = `rt-main-${nights[nights.length - 1].mmdd}`, ids = [...new Set(nights.flatMap((n) => (n.note.parts ?? []).filter((p) => p.key !== "g").flatMap((p) => p.ids)))].filter((id) => cells.has(id));
  lap(`晩 ${nights.map((n) => n.mmdd).join("・")}・問題 ${ids.length}`);

  // ─── 番と重さ（竹内さんとの一致の外れ3・竹内さん本人の問題2・従業員1・参考は聞かない） ───
  const base = linkBaseOf(root, cache), turnOf = new Map(base.spec.flatMap((s) => (s.watch ? [[s.id, s.watch] as const] : [])));
  type LayerRow = { id: number | string; ok: boolean; layer: string | null; flags?: string[]; brk?: MissBreak | null; notes?: string[] };
  const layerFile = ls(join(cache, "miss-layer")).filter((f) => /^\d{4}-\d\d-\d\d\.json$/.test(f)).sort().pop(), layerJson = readJson<{ prod?: { rows?: LayerRow[] }; exam?: { rows?: LayerRow[] } }>(join(cache, "miss-layer", layerFile ?? "none")), layers = new Map((layerJson?.prod?.rows ?? []).filter((r) => !r.ok).map((r) => [Number(r.id), r] as const));
  // 番の字の無い手作りの問題も、会話と時刻で外れの番に結ぶ（読めなければ印のある物だけで続ける）
  const missTurns = await readWatchRows(sb, [...layers.keys()]).then((rs) => rs.flatMap((r) => { const t = linkTurnOf(r, isTest); return t ? [t] : []; })).catch((e) => { say(`  ⚠ 外れの番の行が読めない（${e instanceof Error ? e.message.slice(0, 100) : e}）`); return []; });
  for (const t of missTurns) for (const p of problemsOfTurn(t, base.spec)) if (fitsTurn(p, t.staff) && (!turnOf.has(p.id) || p.watch === t.id)) turnOf.set(p.id, t.id);
  const examLink = new Map((layerJson?.exam?.rows ?? []).flatMap((r) => (!r.ok && r.brk ? [[String(r.id), missBreakJaOf(r.brk)] as const] : [])));
  coverJob = (builds) => runMissCover(sb, { root, cacheRoot: cache, night, misses: [...layers.values()].map((r): CoverMissIn => ({ id: Number(r.id), layer: r.layer, flags: r.flags, brk: r.brk ?? null, notes: r.notes })), cellsOf: (p) => cells.get(p) ?? [], examLink, builds, nowMs: t0, write: flag("write"), say, isTest });
  if (mode === "off") { say("試験のブレイン: EXAM_PICK=off＝選ばない（計画は数の順）。外れの問題集だけ回す"); return; }
  // 手元に無い問題は共有の置き場から足して読む（ほかの作業の場所で足した問題・書かない）
  const problems = fillProblemsFromShared([...specs.values()] as unknown as Array<Record<string, unknown>>, (readJson<Array<{ id: string } & Record<string, unknown>>>(join(root, "scripts", "brain-exam", "problems.json")) ?? []), { addMissing: () => true }).problems as Array<{ id: string } & Record<string, unknown>>, owner = ownerStandardIndex(readJson(join(root, "scripts", "brain-exam", "writer-labels.json")), problems);
  const who = (id: string) => (owner.readable ? owner.of(id) : "none");
  const all = ids.map((id) => { const turn = turnOf.get(id) ?? null, lay = turn ? layers.get(turn) : undefined, s = examStateOf(cells.get(id) ?? []); return { id, turn, lay, weight: lay ? 3 : who(id) === "owner" ? 2 : who(id) === "ref" ? 0 : 1, state: (lay?.layer === "set_aside" ? "ask" : s.state) as CoverState, cells: s.why, main: s.main, on: s.on }; });
  const only = arg("only").split(",").filter(Boolean), pool = all.filter((x) => x.weight > 0 && (!only.length || only.includes(x.id))), ask = askOrderOf(pool, only.length || PICK_LIMITS.maxAsk), allOf = new Map(all.map((x) => [x.id, x]));
  say(`試験のブレイン ${night}（${mode}・元 ${basedOn}・晩 ${nights.length}）: 問題 ${ids.length}（竹内さんとの外れの番 ${all.filter((x) => x.weight === 3).length}・竹内さん本人 ${all.filter((x) => x.weight === 2).length}・従業員 ${all.filter((x) => x.weight === 1).length}・参考 ${all.filter((x) => !x.weight).length}）→ 聞く番 ${ask.length}`);

  // ─── 候補（出口の計画の一番新しい控え。main が新しくなっていれば先に見るだけの計画を作る） ───
  const planDir = join(cache, EXIT_PLAN_DIR), mmddLast = nights[nights.length - 1].mmdd, viewFile = arg("plan") || join(planDir, `view-${mmddLast}.json`);
  type PlanFile = { runs: Array<{ at: string; main: string }>; rows: PlanRow[] };
  const freshPlan = () => { const f = readJson<PlanFile>(viewFile), at = f?.runs[f.runs.length - 1]?.at; return f && at && (arg("plan") || t0 - Date.parse(at) < 8 * 3_600_000) ? f : null; };
  let plan = freshPlan();
  if (!plan) { const r = spawnSync("npx", ["tsx", "--env-file=.env.local", "scripts/exit-plan.ts", `--night=${mmddLast}`, "--any-head"], { cwd: process.cwd(), encoding: "utf8", shell: true, timeout: 240_000 }); if (r.status !== 0) say(`  計画を作り直せない（終わり ${r.status}）＝前の控えで読む: ${S1(r.stderr || r.stdout, 200)}`); plan = readJson<PlanFile>(viewFile) ?? (() => { const f = ls(planDir).filter((x) => /^(view-\d{4}|\d{4}-\d\d-\d\d)\.json$/.test(x)).map((x) => ({ x, p: readJson<PlanFile>(join(planDir, x)) })).filter((x) => x.p?.rows.length).sort((a, b) => String(a.p!.runs.at(-1)?.at).localeCompare(String(b.p!.runs.at(-1)?.at))).pop(); return f?.p ?? null; })(); }
  if (!plan?.rows.length) throw new Error("出口の計画の控えが無い＝候補が読めない");
  const off = plan.rows.filter((r) => r.code !== "live"), notes = stagedNotes(join(root, "app", "lib", "switch-stage.ts"));
  type Led = { id: number; switch_name: string | null; title: string | null; done_definition: string | null; next_step: string | null };
  const led = new Map<number, Led>();
  for (const c of chunk([...new Set(off.map((r) => r.id).filter((x): x is number => !!x))], 200)) { const { data, error } = await sb.from("work_items").select("id, switch_name, title, done_definition, next_step").in("id", c); if (error) throw new Error(`台帳が読めない（${error.message}）`); for (const r of (data ?? []) as Led[]) led.set(r.id, r); }
  // 台帳の題は「名: 中身」の形が多い・名簿の注と同じ中身なら1回だけ書く。次の手は【線】と最初の記録だけ（持ち主の付け替え・柱の移動の記録は説明でない）
  const bare = (s: string | null | undefined, sw: string) => String(s ?? "").replace(new RegExp(`^${sw}\\s*[:：（(]?\\s*`), "").trim(), nextOf = (s: string | null | undefined) => String(s ?? "").split(/\n?\[\d\d\/\d\d /)[0].replace(/^【12\/10 夜の一括で足した[^】]*】?/, "").trim();
  const TONIGHT = new Set<ExitCode>(["stack", "stacked", "no_problem"]), fromCode = codeNotes(root, new Set(off.filter((r) => !notes.get(r.sw) && (bare(led.get(r.id ?? -1)?.title, r.sw).length < 4)).map((r) => r.sw)));
  const cards: SwitchCard[] = off.map((r) => {
    const l = r.id ? led.get(r.id) : undefined, note = notes.get(r.sw) ?? "", title = bare(l?.title, r.sw), same = (a: string, b: string) => a.length >= 12 && b.replace(/\s/g, "").includes(a.replace(/\s/g, "").slice(0, 18)), body = [note, title.length >= 4 && !same(title, note) && !same(note, title) ? title : ""].filter(Boolean).join("／") || fromCode.get(r.sw) || "説明の記録が無い", nx = nextOf(l?.next_step);
    return { sw: r.sw, ledgerId: r.id, desc: body, detail: [body, nx.length > 12 ? `記録: ${S1(nx, 200)}` : ""].filter(Boolean).join("／"), result: r.code === "stack" ? r.why : `${EXIT_JA[r.code]}・${r.why}`, stop: TONIGHT.has(r.code) ? null : `${EXIT_JA[r.code]}: ${r.why}` };
  });
  lap(`候補 ${cards.length}（今夜試せる ${cards.filter((c) => !c.stop).length}・説明の無い ${cards.filter((c) => c.desc === "説明の記録が無い").length}）`);

  // ─── 必ず読む物 ───
  const [p0, th, ax, idx, links] = await Promise.all([
    sb.from("system_design_thinking").select("id, title, insight").eq("is_current", true).eq("priority", 0).limit(200),
    sb.from("takeuchi_thoughts").select("id, name, statement, when_yes, when_no, hit_n, miss_n").not("scenes", "cs", ST2_NOT_WORK_CS).is("retired_by", null).limit(500),
    sb.from("aix_registry").select("key, button, picker_label, meaning, when_use, boundary").eq("is_current", true).limit(500),
    fetchAllRowsResult<IdxRow>((a, b) => sb.from("exam_problem_index").select("id, type, sub, words, answer, accept, embedding").in("id", ids).order("id").range(a, b), { label: "exam_problem_index" }),
    fetchAllRowsResult<{ problem_id: string; kb_id: string; score: number }>((a, b) => sb.from("exam_problem_kb_links").select("problem_id, kb_id, score").in("problem_id", ask.map((x) => x.id)).order("problem_id").order("kb_id").range(a, b), { label: "exam_problem_kb_links" })]);
  for (const [n, r] of [["P0", p0], ["考え", th], ["AIX-META", ax], ["問題の索引", idx], ["近い決め", links]] as const) if (r.error) throw new Error(`${n}が読めない（${r.error.message}）`);
  // 送る文は1つずつ関所を見て、当たる物だけを外す（先頭の1つの行のせいで全部を止めない・外した名は出す）
  const dropped: string[] = [], pass = <T,>(kind: string, xs: readonly T[], idOf: (x: T) => string, text: (x: T) => string): T[] => xs.filter((x) => { const w = st2TextBlockReason(text(x), "deepseek"); if (w) dropped.push(`${kind} ${idOf(x)}（${w}）`); return !w; });
  const P0 = pass("P0", (p0.data ?? []) as Array<{ id: string; title: string; insight: string }>, (x) => x.id.slice(0, 8), (x) => `${x.title} ${x.insight}`), TH = pass("考え", (th.data ?? []) as Array<{ id: string; name: string; statement: string; when_yes: string | null; when_no: string | null; hit_n: number | null; miss_n: number | null }>, (x) => x.id, (x) => `${x.name} ${x.statement} ${x.when_yes ?? ""} ${x.when_no ?? ""}`);
  const AX = pass("AIX", (ax.data ?? []) as Array<{ key: string; button: string | null; picker_label: string | null; meaning: string | null; when_use: string | null; boundary: string | null }>, (x) => x.key, (x) => `${x.meaning ?? ""} ${x.when_use ?? ""} ${x.boundary ?? ""}`), CARDS = pass("スイッチ", cards, (x) => x.sw, (x) => `${x.desc} ${x.detail ?? ""} ${x.result}`);
  // 当たり外れ（必ず読む物の calib）: 今夜より前で一番新しい朝の答え合わせ（exit-plan.ts --write の morningPickCheck が書く score-<晩>.json・壊れた控えは飛ばしてその前の晩）
  const calib = calibLinesOf(cache, night).lines;
  const head = buildHead({ p0: P0, thoughts: TH, aix: AX, cards: CARDS, calib, ...(flag("long") ? { digest: ["brain", "aix", "reply"].map((a) => { const f = join(root, "memory", `rules_digest_${a}.md`); return existsSync(f) ? readFileSync(f, "utf8") : ""; }).join("\n\n") } : {}) });
  say(`  必ず読む物 ${head.text.length.toLocaleString()}字（${head.sections.filter((s) => s.chars).map((s) => `${HEAD_JA[s.key].split("（")[0].split(":")[0].slice(0, 16)} ${s.n}・${s.chars.toLocaleString()}字`).join("／")}）・印 ${head.hash}${dropped.length ? `・関所で外した ${dropped.length}: ${dropped.slice(0, 8).join("・")}` : ""}`);
  if (head.missing.length) throw new Error(`必ず読む物が欠けている（${head.missing.map((k) => HEAD_JA[k]).join("・")}）＝選ばせない`);
  const headWhy = st2TextBlockReason(head.text, "deepseek");
  if (headWhy) throw new Error(`必ず読む物が関所に当たる（${headWhy}）`);

  // ─── 近い物を引く（RAG） ───
  const IDX = new Map(((idx.data ?? []) as IdxRow[]).map((r) => [r.id, { ...r, vec: vecOf(r.embedding) }]));
  // 目録にまだ無い番（その日に足した問題・目録の書き込みの落ち）はその場で札にする＝新しい外れほど聞きたいのに「目録に無い」で飛ばさない（01/02: 12/26 より後の問題が全部抜けていた）
  const fresh = new Map<string, string>(), probBy = new Map(problems.map((p) => [p.id, p]));
  if (ask.some((x) => !IDX.has(x.id))) {
    const mask = await maskFn();
    for (const x of ask.filter((x) => !IDX.has(x.id) && Array.isArray(probBy.get(x.id)?.context))) { const c = cardOfProblem(probBy.get(x.id) as never, { specHash: "", stage: "brain", mask, files: [] }); IDX.set(x.id, { id: x.id, type: c.type, sub: c.sub, words: c.words, answer: c.answer, accept: c.accept, embedding: null, vec: null }); fresh.set(x.id, cardEmbeddingInput(c)); }
  }
  const embFile = join(cache, PICK_DIR, "card-emb.json"), emb = readJson<Record<string, number[]>>(embFile) ?? {}, askText = (x: (typeof ask)[number]) => { const q = IDX.get(x.id), m = aiSideOf(lastMain.get(x.id)); return `場面 ${q?.sub ?? q?.type ?? ""}。正しい一手 ${(q?.accept ?? []).join("・")}。AI の答え ${m?.code ?? ""}（${S1(m?.last, 160)}）。お客様 ${S1(q?.words, 260)}`; };
  const need = [...CARDS.map((c) => `${c.sw}: ${c.desc}`.slice(0, 900)), ...ask.map(askText), ...fresh.values()].filter((t) => !emb[sha12(t)]);
  if (need.length) { for (const c of chunk(need, 90)) { const { vectors } = await embedTexts(c); c.forEach((t, i) => { const v = vectors[i]; if (v) emb[sha12(t)] = v.map((n) => Math.round(n * 1e5) / 1e5); }); } mkdirSync(join(cache, PICK_DIR), { recursive: true }); writeFileSync(embFile, JSON.stringify(emb)); }
  for (const [id, t] of fresh) { const q = IDX.get(id)!; q.vec = emb[sha12(t)] ?? null; }
  lap(`埋め込み ${need.length}本を足した・目録に無くその場で札にした ${fresh.size}`);
  const cardOf = new Map(CARDS.map((c) => [c.sw, c])), vecCard = CARDS.map((c) => ({ c, v: emb[sha12(`${c.sw}: ${c.desc}`.slice(0, 900))] }));
  // この番で印が立ったスイッチ（全部 on の晩・新しい晩から）。かっこの数＝その晩に印が立った問題の数
  const effects = nights.filter((n) => n.onEnded).map((n) => readJson<{ problems: Array<{ id: string; sw?: string[] }> }>(join(cache, "switch-effect", `rt-on-${n.mmdd}.json`))).filter((x): x is { problems: Array<{ id: string; sw?: string[] }> } => !!x).reverse();
  const firedOf = (id: string) => { for (const e of effects) { const p = e.problems.find((x) => x.id === id); if (!p?.sw?.length) continue; const n = new Map<string, number>(); for (const x of e.problems) for (const s of x.sw ?? []) n.set(s, (n.get(s) ?? 0) + 1); return p.sw.filter((s) => cardOf.has(s)).map((sw) => ({ sw, of: n.get(sw) ?? 0 })).sort((a, b) => a.of - b.of || (a.sw < b.sw ? -1 : 1)); } return []; };
  const linkOf = new Map<string, Array<{ id: string; score: number }>>();
  for (const l of (links.data ?? []) as Array<{ problem_id: string; kb_id: string; score: number }>) linkOf.set(l.problem_id, [...(linkOf.get(l.problem_id) ?? []), { id: l.kb_id, score: Number(l.score) || 0 }]);
  for (const id of fresh.keys()) { const v = IDX.get(id)?.vec; if (v) linkOf.set(id, (await matchKb(sb, v, 8).catch(() => [])).filter((h) => h.similarity >= 0.3).map((h) => ({ id: h.id, score: h.similarity }))); }
  const kbIds = [...new Set([...linkOf.values()].flatMap((xs) => xs.sort((a, b) => b.score - a.score).slice(0, 8).map((x) => x.id)))], kb = new Map<string, KbRow>();
  for (const c of chunk(kbIds, 150)) { const { data } = await sb.from("system_design_thinking").select("id, title, insight, priority").in("id", c).eq("is_current", true); for (const r of pass("決め", (data ?? []) as KbRow[], (x) => x.id.slice(0, 8), (x) => `${x.title} ${x.insight}`)) kb.set(r.id, r); }
  // 第2の竹内（竹内さん本人の似た番・近い考え）。読めなくても選びは止めない（無しで聞く・1行出す）
  const st2 = await loadPickSt2Detailed(sb, ask.flatMap((x) => { const q = IDX.get(x.id); return q?.vec ? [{ id: x.id, embedding: q.vec, scene: q.sub ?? "", selfTurn: x.turn ? String(x.turn) : null, conv: (specs.get(x.id) as { conv?: string } | undefined)?.conv ?? null }] : []; })).then((r) => { say(`  ${pickSt2StatLine(r.stat)}`); return r.picks; }).catch((e) => { say(`  ⚠ 第2の竹内の材料が読めない（${e instanceof Error ? e.message.slice(0, 120) : e}）＝無しで続ける`); return new Map() as Awaited<ReturnType<typeof loadPickSt2Detailed>>["picks"]; });
  const aixKeysOf = (txt: string): string[] => { const out = new Set<string>(), has = (k: string) => AX.some((a) => a.key === k); for (const m of txt.matchAll(/AIX:([a-z_]+)(?:\/([\w:]+))?/g)) { if (has(m[1])) out.add(m[1]); if (m[2] && has(`${m[1]}/${m[2]}`)) out.add(`${m[1]}/${m[2]}`); } for (const [k, v] of [["check", "property_check_result"], ["pickup", "property_send"], ["estimate", "estimate_sheet"]] as const) if (txt.includes(`2段:${k}`) && has(v)) out.add(v); return [...out]; };
  const tailOf = (x: (typeof ask)[number]): { input: TailInput; near: string[] } => {
    const q = IDX.get(x.id), sp = specs.get(x.id), m = aiSideOf(lastMain.get(x.id)), v = emb[sha12(askText(x))], fired = firedOf(x.id), nearSim = vecCard.map(({ c, v: w }) => ({ card: c, sim: cosine(v, w) })).sort((a, b) => b.sim - a.sim);
    const rare = fired.filter((f) => f.of <= 12).slice(0, 7).map((f) => ({ card: cardOf.get(f.sw)!, sim: nearSim.find((n) => n.card.sw === f.sw)?.sim ?? 0 })), near = [...rare, ...nearSim.filter((n) => !rare.some((r) => r.card.sw === n.card.sw)).slice(0, 8)];
    const like = [...IDX.values()].filter((p) => p.id !== x.id && allOf.has(p.id)).map((p) => ({ p, sim: cosine(q?.vec, p.vec) })).sort((a, b) => b.sim - a.sim).slice(0, 4).map(({ p }) => { const a = allOf.get(p.id)!; return { id: p.id, scene: p.sub ?? p.type ?? "?", cells: `${COVER_JA[a.state].split("＝")[0]}・今の形 ${a.main}・全部 on ${a.on}`, accept: p.accept ?? [] }; });
    const input: TailInput = { problem: { id: x.id, scene: q?.sub ?? q?.type ?? "?", customer: q?.words ?? "", gold: q?.answer ?? "", accept: q?.accept ?? sp?.accept ?? [], mustNot: sp?.mustNot, decisions: sp?.decisions?.map((d) => d.kb) }, turn: x.turn ? String(x.turn) : null, state: COVER_JA[x.state], cells: x.cells, layer: x.lay ? `${x.lay.layer ?? "分からない"}${x.lay.flags?.length ? `（${x.lay.flags.slice(0, 4).join("・")}）` : ""}` : null,
      ai: m, onAi: x.state === "fixed_off" || x.state === "flaky" || x.state === "no_fix" ? aiSideOf(lastOn.get(x.id)) : null, fired, near, kb: (linkOf.get(x.id) ?? []).map((l) => kb.get(l.id)).filter((k): k is KbRow => !!k).slice(0, 7), st2: st2.get(x.id) ?? null, aixKeys: aixKeysOf([...(q?.accept ?? []), m?.code ?? ""].join(" ")), like };
    return { input, near: nearSim.slice(0, 5).map((n) => n.card.sw) };
  };
  lap(`近い決め ${kb.size}・第2の竹内 ${st2.size}番`);

  // ─── 引き継ぎと、聞く番 ───
  const prev = ls(join(cache, PICK_DIR)).filter((f) => /^pick-\d{4}-\d\d-\d\d\.json$/.test(f)).map((f) => readJson<PickFile>(join(cache, PICK_DIR, f))).filter((f): f is PickFile => f?.v === 1);
  const allowed = new Set(CARDS.map((c) => c.sw)), misses: MissPick[] = [], failed: PickFile["failed"] = [], todo: Array<{ x: (typeof ask)[number]; tail: { text: string; refs: Set<string> }; key: string }> = [];
  for (const x of ask) {
    const { input, near } = tailOf(x), key = pickKeyOf({ state: x.state, code: input.ai?.code ?? "", accept: input.problem.accept, near }), c = carryOf(prev, x.id, key, allowed), tail = buildTail(input), why = st2TextBlockReason(tail.text, "deepseek");
    if (arg("show") === x.id) say(`\n────── ${x.id} に足す物（${tail.text.length}字・${why ? `関所: ${why}` : "関所を通る"}${c ? "・前の晩の答えを引き継ぐ" : ""}） ──────\n${tail.text}\n──────`);
    if (c) { misses.push({ ...c, weight: x.weight, turn: x.turn ? String(x.turn) : null, state: x.state }); continue; }
    if (!input.problem.customer || !input.problem.accept.length) { failed.push({ id: x.id, why: "問題の索引に文か正解が無い" }); continue; }
    if (why) { failed.push({ id: x.id, why: `関所: ${why}` }); continue; }
    todo.push({ x, tail, key });
  }
  say(`  引き継ぎ ${misses.length}・新しく聞く ${todo.length}（後ろは平均 ${todo.length ? Math.round(todo.reduce((a, t) => a + t.tail.text.length, 0) / todo.length).toLocaleString() : 0}字）・聞けない ${failed.length}${failed.length ? `（${failed.slice(0, 5).map((f) => `${f.id} ${f.why}`).join("・")}）` : ""}`);
  if (flag("all")) for (const x of ask) say(`   ${x.id}${x.turn ? `（番 ${x.turn}）` : ""} 重さ${x.weight} ${COVER_JA[x.state]}｜${x.cells}`);
  if (!llm) { say(`  見るだけ（LLM 0・書かない・${Math.round((Date.now() - t0) / 1000)}秒）。先頭を見るには --head`); if (flag("head")) say(head.text); return; }

  // ─── 聞く（1番目で先頭を温めてから並べて・上限の額と時間で止める） ───
  const maxUsd = Math.min(Number(arg("max-usd", "0.6")) || 0.6, Number(process.env.EXAM_MAX_USD) > 0 ? Number(process.env.EXAM_MAX_USD) : Infinity), endAt = t0 + (Number(arg("budget-min", "9")) || 9) * 60_000, use: PickUse = { calls: 0, usd: 0, hit: 0, miss: 0, empty: 0 };
  const one = async (j: (typeof todo)[number]): Promise<void> => {
    // 使った数は中の記録の口（onAutoUsage）から＝本文が空の回も額に入る。口を渡すと callDeepSeek は自分では残さないので、ここで1回ずつ残す
    const r = await askPick(async (effort, onUsage) => (await callDeepSeek(head.text, j.tail.text, { model: MODEL, effort, maxTokens: 9000, timeoutMs: Math.max(20_000, Math.min(240_000, endAt - Date.now() + 30_000)), action: ACTION,
      onAutoUsage: (x) => { onUsage(x.usage); try { recordAltUsageAuto(x); } catch { /* 記録の失敗で止めない */ } } }))?.text ?? null,
    (text) => parsePick(text, { allowed, refs: j.tail.refs, stuck: j.x.state === "no_fix" }),
    { use, maxUsd, endAt, usdOf: (u) => altUsageUsd({ model: MODEL, input_uncached: u.input_tokens, cache_read: u.cache_read_input_tokens, output_tokens: u.output_tokens }) });
    if ("value" in r) misses.push({ id: j.x.id, turn: j.x.turn ? String(j.x.turn) : null, weight: j.x.weight, state: j.x.state, ...r.value, key: j.key });
    else failed.push({ id: j.x.id, why: r.why });
  };
  if (todo.length) { await one(todo[0]); const rest = todo.slice(1); await Promise.all(Array.from({ length: 5 }, async () => { for (let j = rest.shift(); j; j = rest.shift()) await one(j); })); }

  // ─── 控え ───
  const file: PickFile = { v: 1, night, at: new Date().toISOString(), basedOn, mode: mode === "shadow" ? "shadow" : "on", head: { chars: head.text.length, hash: head.hash, sections: head.sections }, misses: misses.sort((a, b) => b.weight - a.weight || (a.id < b.id ? -1 : 1)), failed, rank: rankPicks(misses), usage: { calls: use.calls, usd: Math.round(use.usd * 1e4) / 1e4, hit: use.hit + use.miss ? Math.round((use.hit / (use.hit + use.miss)) * 1000) / 1000 : 0 } };
  const out = pickFileOf(cache, night), stopOf = (sw: string) => cardOf.get(sw)?.stop ?? null;
  if (flag("write")) { mkdirSync(join(cache, PICK_DIR), { recursive: true }); writeFileSync(out, JSON.stringify(file)); }
  say(`  聞いた ${use.calls}回${use.empty ? `（本文が空 ${use.empty}回も額に入れた）` : ""}・$${file.usage.usd}・キャッシュの当たり ${Math.round(file.usage.hit * 100)}%・読めた ${misses.length}番・聞けない ${failed.length}番`);
  for (const r of file.rank.slice(0, 15)) say(`   点 ${r.score} ${r.sw}（${r.ids.join("・")}）${stopOf(r.sw) ? `✕ ${stopOf(r.sw)}` : ""}`);
  const blocked = blockedPicksOf(file, stopOf), builds = buildsOf(file);
  coverBuilds = new Map(builds.flatMap((b) => (b.turn ? [[Number(b.turn), `${b.what}［${b.where}］`] as const] : [])));
  if (blocked.length) say(`  直ると読んだのに止まっている ${blocked.length}本: ${blocked.slice(0, 6).map((b) => `${b.sw}（点 ${b.score}・${b.stop}）`).join("／")}`);
  for (const b of builds.slice(0, 12)) say(`   作る案 ${b.id}${b.turn ? `（番 ${b.turn}）` : ""}: ${b.what}［${b.where}］`);
  say(`  ${flag("write") ? `控え: ${out}` : "書いていない（--write で控える）"}（${Math.round((Date.now() - t0) / 1000)}秒）`);
  if (!misses.length) { say("  1番も読めなかった＝計画は数の順のまま（見張りが赤にする）"); process.exitCode = 1; }
}

/** 外れの問題集の回（--write の晩と、見るだけの --cover）。試験のブレインの側が落ちても回す・こちらが落ちたら終わり1 */
async function coverPass(): Promise<void> {
  if (!coverJob || !(flag("write") || flag("cover"))) return;
  try { await coverJob(coverBuilds); } catch (e) { console.error(`外れの問題集の回が落ちた: ${e instanceof Error ? e.message : e}`); process.exitCode = 1; }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; }).finally(coverPass);
