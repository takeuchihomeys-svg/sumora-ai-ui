// scripts/shadow-exam-intake.ts — 影の比べで「違った番」を試験の問題にする入口（LLM を呼ばない・2026-12-07 作業員D）
//
// 竹内さんの追加（12/06 夕）・統括役の決め（12/06 夜）。決まりは scripts/lib/shadow-exam-intake.ts の先頭。
//   ・使う行: shadow_brain_runs の error なし・marked・differs・question_id がまだ無い行（直近 --days 日）
//   ・正解は竹内さんが実際に打った一手（line_watch_turns）。竹内さんでない人・申込以降・人が直した番は落とす。迷う物は足さずに作業員C へ（一覧のファイル）
//   ・問題の写しは brain-exam-add.ts --add-batch で作る（申込の書類の手前で切る・名前と番号を伏せる・申込の門・prodBrain＝本番の判断は材料だけ）
//   ・足した問題（もう同じ番の問題があればその id）を shadow_brain_runs.question_id に行の id で書き戻す（claudeConfirmPick が読む）
// 使い方:
//   見る（既定・DB に書かない・spec.json を変えない）:
//     npx tsx --env-file=.env.local scripts/shadow-exam-intake.ts [--days=7] [--limit=500]
//   足して書き戻す（試験の問題を置く作業ツリーで）:
//     npx tsx --env-file=.env.local scripts/shadow-exam-intake.ts --apply [--days=7]
//   鍵（統括役の決め 12/07）: shadow_brain_runs は RLS が有効＝service の鍵が要る。鍵は写さず、試験の係と同じ exam-night の作業ツリーの .env.local を
//     --env-file に渡す（倉庫の根の .env.local には無い）。積む前の影の関所（exam-conductor --add）も同じ env-file で積めば読める（無ければ「読めない」の1行で積む）
//   読みは軽い（影の行と、その会話の見張りの番だけ）。迷う物の一覧: <exam-cache>/shadow-intake/doubt-<日付>.json（会話の id と理由だけ・本文なし）
//   回の記録（2026-12-31 統括役・#1922）: 見る回も足す回も <exam-cache>/shadow-intake/runs.jsonl に1行（数だけ・失敗も）。晩の鎖は見るだけで回し、
//     足すのは朝の段上げの手順5（--apply）。流れの点検の行 shadow_split_to_exam が読む（決まりは scripts/lib/shadow-exam-intake.ts の「回の記録」）
//   試す決めの欄（2026-12-31 統括役・#1922）: 足す番には試す決めの欄が要る（brain-exam-add の門 #1622・12/24 から）。見る回も足す回も同じ門を先に当て、
//     断られる番は「門で止まる: <番の鍵>」に出して足す数に入れない（回の記録の gate）。決めを本文で確かめてから、その鍵で
//     --decision=<番の鍵>=<決めの頭8字>|<一手>|allow|forbid|<決めの言葉> を付けて回す（何本でも・会話に足す番が1つだけなら鍵は会話の頭8字でもよい）
import { createClient } from "@supabase/supabase-js";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { serviceKeyFrom } from "./lib/exam-conductor-core";
import { spawnSync } from "node:child_process";
import { isTestConversation } from "../app/lib/test-conversations";
import { examCacheRoot } from "./lib/llm-cassette";
import { groupByTurn, intakeOf, existingQuestionOf, turnKeyOf, turnShortKeyOf, decisionArgsOf, matchWatch, INTAKE_RUNS_FILE, type ShadowRunRow, type WatchRow, type IntakeSpec, type IntakeRun } from "./lib/shadow-exam-intake";
import { deriveDecisions, type ProblemDecision } from "./lib/exam-problem-decisions";
import { decisionGateRefusal, kbSetsForIds } from "./lib/exam-problem-decisions-server";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => process.argv.includes(`--${k}`);
const SPEC_FILE = "scripts/brain-exam/spec.json";
const readSpec = () => (existsSync(SPEC_FILE) ? JSON.parse(readFileSync(SPEC_FILE, "utf8")) as Array<{ id: string; conv: string; at: string }> : []);
const id8 = (s: string) => s.slice(0, 8);
// 回の記録（数だけ）。main の中で数が出るたびに埋め、終わりか失敗の時に1行書く
const RUN: IntakeRun = { at: new Date().toISOString(), mode: process.argv.includes("--apply") ? "apply" : "see", days: 0, groups: 0, add: 0, have: 0, doubt: 0, drop: 0, wrote: null, error: null, gate: 0, skip: 0 };
function writeRun(): void {
  try {
    const f = join(examCacheRoot(), INTAKE_RUNS_FILE); mkdirSync(dirname(f), { recursive: true });
    appendFileSync(f, JSON.stringify(RUN) + "\n");
  } catch (e) { console.warn(`  回の記録を書けない: ${e instanceof Error ? e.message : e}`); }
}

async function main() {
  // 書き戻しは service の鍵が要る（.env.local に無い時は exam-conductor と同じく .env.prod から・作業ツリーでは本体の .env.prod）
  const readProd = () => { for (const p of [".env.prod", join(dirname(dirname(examCacheRoot())), ".env.prod")]) { try { return readFileSync(p, "utf8"); } catch { /* 次 */ } } return null; };
  const key = serviceKeyFrom(process.env, readProd);
  // shadow_brain_runs は RLS が有効で公開キーの道（policy）が無い＝公開キーでは 0行に見える（黙って 0 と言わない）
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY が無い（.env.local か .env.prod）。shadow_brain_runs は RLS が有効で公開キーでは読めない＝鍵を置くか、読む道（policy か本番の口）を決めてから回す");
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", key, { auth: { persistSession: false } });
  const days = Math.min(30, Math.max(1, Number(arg("days", "7")) || 7)), limit = Math.min(2000, Math.max(1, Number(arg("limit", "500")) || 500));
  RUN.days = days;
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const { data, error } = await sb.from("shadow_brain_runs")
    .select("id, created_at, conversation_id, analyzed_msg_ts, switch_name, provider, marked, differs, error, outcome, staff_actions, question_id")
    .gte("created_at", since).eq("marked", true).eq("differs", true).is("error", null).is("question_id", null)
    .order("created_at", { ascending: false }).limit(limit);
  if (error) throw new Error(error.message);
  const groups = groupByTurn((data ?? []) as ShadowRunRow[]);
  if (!groups.length) { console.log(`影で違った番で、まだ問題の無い物は 0（直近 ${days}日）`); return; }
  const convs = [...new Set(groups.map((g) => g[0].conversation_id))];
  const { data: wd, error: we } = await sb.from("line_watch_turns")
    .select("conversation_id, customer_turn_at, customer_last_at, brain_analyzed_msg_ts, staff_aix, staff_texts, verdict_detail")
    .in("conversation_id", convs).gte("customer_turn_at", new Date(Date.parse(since) - 2 * 86_400_000).toISOString()).limit(5000);
  if (we) throw new Error(we.message);
  const watches = (wd ?? []) as WatchRow[];

  const spec = readSpec();
  const reuse: Array<{ qid: string; rowIds: number[]; key: string }> = [];
  const adds: Array<{ spec: IntakeSpec; rowIds: number[]; key: string }> = [];
  const doubts: Array<{ conv: string; at: string; why: string; rowIds: number[] }> = [];
  const drops = new Map<string, number>();
  for (const g of groups) {
    const r0 = g[0];
    const have = existingQuestionOf(spec, r0.conversation_id, String(r0.analyzed_msg_ts));
    if (have) { reuse.push({ qid: have, rowIds: g.map((r) => r.id), key: turnKeyOf(r0.conversation_id, r0.analyzed_msg_ts) }); continue; }
    const res = intakeOf(g, matchWatch(r0, watches), { isTest: isTestConversation });
    if (res.kind === "add") adds.push({ spec: res.spec, rowIds: res.rowIds, key: res.turnKey });
    else if (res.kind === "doubt") doubts.push({ conv: res.conv, at: res.at, why: res.why, rowIds: res.rowIds });
    else drops.set(res.why, (drops.get(res.why) ?? 0) + 1);
  }
  // 2026-12-31 統括役（#1922）: 試す決めの欄（#1622・12/24 から brain-exam-add の門）を足す前に付けて同じ門を当てる。欄＝--decision=<番の鍵>=…（手で・決めは本文で確かめる）
  //   ＋札「決め:<頭8字>」の決めの本文の一手（正解に当たった物だけ・realmiss-add-watch と同じ）。断られる番は「門で止まる」に分け、足す数に入れない（見る回も足す回も同じ）
  const decArgs = decisionArgsOf(process.argv, adds.map((a) => a.spec));
  const tagKb = (t: string) => /^決め[:：]([0-9a-f]{8})/.exec(t)?.[1] ?? null;
  const tagKbs = [...new Set(adds.flatMap((a) => a.spec.tags.map(tagKb).filter((x): x is string => !!x)))];
  const kbs = tagKbs.length ? await kbSetsForIds(sb, tagKbs) : null;
  const gated: Array<{ key: string; spec: IntakeSpec; why: string }> = [];
  for (const a of [...adds]) {
    const key = turnShortKeyOf(a.spec.conv, a.spec.at);
    const ds: ProblemDecision[] = [...(decArgs.get(key) ?? [])];
    for (const t of a.spec.tags) {
      const k = tagKb(t), d = k ? kbs?.byId8.get(k) : undefined;
      if (d) for (const e of deriveDecisions(a.spec, d).entries) if (!ds.some((x) => x.kb === e.kb && x.move === e.move && x.polarity === e.polarity)) ds.push(e);
    }
    if (ds.length) a.spec.decisions = ds;
    const refusal = await decisionGateRefusal(sb, a.spec);
    if (refusal) { gated.push({ key, spec: a.spec, why: refusal }); adds.splice(adds.indexOf(a), 1); }
  }
  Object.assign(RUN, { groups: groups.length, add: adds.length, have: reuse.length, doubt: doubts.length, drop: [...drops.values()].reduce((s, n) => s + n, 0), gate: gated.length });
  console.log(`影で違った番 ${groups.length}（直近 ${days}日）: 足す ${adds.length}・門で止まる ${gated.length}・もう問題がある ${reuse.length}・迷う（C へ） ${doubts.length}・落とす ${[...drops.values()].reduce((s, n) => s + n, 0)}`);
  for (const a of adds) console.log(`  足す: ${turnShortKeyOf(a.spec.conv, a.spec.at)} 正解=${a.spec.accept.join("|")}（${a.spec.tags.slice(1).join("・")}）${a.spec.decisions?.length ? `・決め ${a.spec.decisions.map((d) => `${d.kb}|${d.move}|${d.polarity}`).join("・")}` : ""}`);
  for (const g of gated) console.log(`  門で止まる: ${g.key} 正解=${g.spec.accept.join("|")}（${g.spec.tags.slice(1).join("・")}）: ${g.why.slice(0, 200)}`);
  if (gated.length) console.log(`  → 決めを本文で確かめて --decision=<番の鍵>=<決めの頭8字>|<一手>|allow|forbid|<決めの言葉（決めの本文から・160字まで）> を付けて回す（番の鍵は上の「門で止まる:」の次の字）`);
  for (const r of reuse) console.log(`  もう問題がある: ${r.qid}（行 ${r.rowIds.join(",")}）`);
  for (const d of doubts) console.log(`  迷う: ${id8(d.conv)} ${d.at.slice(0, 16)} ${d.why}`);
  for (const [why, n] of drops) console.log(`  落とす: ${why} ${n}`);
  if (doubts.length) {
    const dir = join(examCacheRoot(), "shadow-intake"); mkdirSync(dir, { recursive: true });
    const f = join(dir, `doubt-${new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10)}.json`);
    writeFileSync(f, JSON.stringify(doubts, null, 1));
    console.log(`  迷う物の一覧（作業員C へ）: ${f}`);
  }
  if (!flag("apply")) { console.log("（見るだけ。足して書き戻すのは --apply）"); return; }

  if (adds.length) {
    const dir = join(examCacheRoot(), "shadow-intake"); mkdirSync(dir, { recursive: true });
    const batch = join(dir, `batch-${Date.now()}.json`);
    writeFileSync(batch, JSON.stringify(adds.map((a) => a.spec), null, 1));
    // 道は引用符で包む（2026-12-31 統括役・#1592）: shell: true は引数を引用符なしで空白で繋ぐ＝道に空白（ユーザーの名前の間）があると
    //   `--add-batch=C:\Users\<名> <名>\…` が2つに切れて ENOENT で止まり、書き戻しも 0 になっていた（影の違った番が問題にならない・12/31 朝に見つけた）
    const r = spawnSync("npx", ["tsx", "--env-file=.env.local", "scripts/brain-exam-add.ts", `"--add-batch=${batch}"`], { stdio: "inherit", shell: true });
    if (r.status !== 0) throw new Error(`brain-exam-add --add-batch が失敗（${r.status}）＝書き戻さない`);
  }
  const after = readSpec();
  const writes = [
    ...reuse.map((r) => ({ qid: r.qid, rowIds: r.rowIds })),
    ...adds.map((a) => ({ qid: existingQuestionOf(after, a.spec.conv, a.spec.at), rowIds: a.rowIds })).filter((w): w is { qid: string; rowIds: number[] } => !!w.qid),
  ];
  let n = 0;
  for (const w of writes) {
    const { data: up, error: ue } = await sb.from("shadow_brain_runs").update({ question_id: w.qid }).in("id", w.rowIds).is("question_id", null).select("id");
    if (ue) { console.warn(`  書き戻し失敗 ${w.qid}: ${ue.message}`); continue; }
    n += (up ?? []).length;
  }
  RUN.wrote = writes.length;
  const missed = adds.length - writes.length + reuse.length;
  // 2026-12-31 統括役（#1922）: 門を通ったのに問題にならなかった番（brain-exam-add の別の門など）を skip に＝足した事にしない（流れの点検が読む）
  RUN.skip = Math.max(0, missed);
  console.log(`書き戻した: 問題 ${writes.length}・行 ${n}${missed > 0 ? `（問題にできなかった番 ${missed}＝brain-exam-add の飛ばした理由を見る）` : ""}${gated.length ? `・門で止まった番 ${gated.length}（--decision が要る＝足していない）` : ""}`);
}
main().then(writeRun, (e) => { RUN.error = String(e instanceof Error ? e.message : e).slice(0, 200); writeRun(); console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
