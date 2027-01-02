// scripts/realmiss-add-watch.ts — 本物の外れの表の外にある見張りの番を試験の問題にし、今夜の「足した問題」の名簿に入れる（LLM なし・DB は読むだけ・本番に書かない）
//
// 2026-12-23 W2（統括役の頼み「竹内さんの決めが本番に届いていない番を、表に無ければ足した問題に入れる・道の採点でよい＝stage は brain・札 決め:<KB> を付ける」）:
//   表（realmiss-table-build）は本番の一致の物差し（reply-match-daily.classifyTurn）で外れを選ぶ。物差しは道を「返信／AIX」の2つでしか比べないので、
//   AI が AIX【見積書送る】・スタッフが AIX【物件確認した】のような AIX どうしの種類違いは「一致」に数えられ、表に入らない（例 #23143・#22444・#23460）。
//   ここでは見張りの id を名指しして、表と同じ正解の決まり（realmiss-table.missSpecOf＝まとまりの送信・果たす約束も正解・本番の AI の違う道は言ってはいけない）で問題にする。
//   作り方は表を作る台本の ⑤ と同じ（brain-exam-add.buildProblem＝申込の門・申込の書類の手前で切る・伏せる → 伏せた後に個人の値が残れば足さない → 番号の控え・共有の置き場）。
//   表の窓の札（realmiss-<窓>）と作り手の印は付けない＝表を作り直しても「表から外れた前の問題」として消されない。物差しで外れになる番（cause あり）は表を作る台本の物＝足さない。
//   手順書 memory/test_protocol_brain.md（申込の書類の手前で切る・伏せる・YUMA 以外の会話に書かない・LLM は使わない）
//
// 使い方（npx tsx --env-file=.env.local の後ろ）:
//   2026-12-24 W2（#1622）: 試す決めの欄（decisions）が要る。札「決め:<頭8字>」は決めの本文の一手が正解に当たれば欄にする・当たらない時は
//     --decision=<見張りの id>=<決めの頭8字>|<一手>|allow|forbid|<決めの言葉> で手で書く（欄が無い・正解と食い違う番は足さない・止める EXAM_ADD_DECISIONS=off）
//   下見（書かない）: scripts/realmiss-add-watch.ts --watch=23143,22444 --why="<足す訳>" [--tag=23143=決め:7b18f795 …]
//   足す:            … --apply   （spec.json・problems.json・番号の控え・共有の置き場・scripts/brain-exam/realmiss-added.json を書く）
//   2027-01-02 統括役（竹内さん「試験で外したことはさ…問題集のようにしてさ、ちゃんと改善できるまで」・KB b3532808）:
//     結ぶ:          scripts/realmiss-add-watch.ts --watch=<id,…> --link --why="<訳>" [--apply]
//       もう試験にある番を「もう試験にある」で飛ばさず、その問題を毎晩の組の名簿に入れる（番の符号も meta に）。正解がその番のスタッフの道を通す問題だけ（決まりは scripts/lib/miss-turn-link.ts）。
//       番ごとの行き先（もう居る／結ぶ／文の試験へ／正解を見直す／作る）を全部出す。書くのは realmiss-added.json だけ
//   2027-01-02 統括役（台帳 #2307・竹内さん「AIX セットして、で、他に LINE 来ても返信してない部分」）:
//     余計な返信:    scripts/realmiss-add-watch.ts --watch=<id,…> --ack-set --why="<訳>" [--apply]
//       約束の返信は済み・お客様はお礼だけの番に AI が返信を書いた番を問題にする。物差しは約束の返信を「果たした」と読む＝上の道では「同じ符号」「数えない番」で必ず落ちる。
//       正解は竹内さんの決め（返信せず約束を果たす AIX・scripts/lib/ack-set-gold.ts の ackSetSpecOf）。この型でない番は足さない
//     竹内さん本人の番で決めの欄が無い時は、2c377b1d（問題集は竹内さんが送った全部の記録から作る）を欄にする＝竹内さんの実際の一手を正解にする番を、決めの欄が無いだけで落とさない
import { createClient } from "@supabase/supabase-js";
import { readFileSync, writeFileSync } from "node:fs";
import { classifyTurn, type WatchTurn } from "./lib/reply-match-daily";
import { isNoLineTestConversation, isTestConversation } from "../app/lib/test-conversations";
import { addressNamesOf } from "../app/lib/text-mask-names";
import { burstRouteOf, missSpecOf, problemPiiLeft, tableTag, type RealmissRow, type TurnClassLite } from "./lib/realmiss-table";
import { DECISION_TAG_RE } from "./lib/realmiss-compare";
import { deriveDecisions, parseDecisionArg, type ProblemDecision } from "./lib/exam-problem-decisions";
import { decisionGateRefusal, kbSetsForIds } from "./lib/exam-problem-decisions-server";
import { loadStrategyIndex, strategyGateRefusal, withStrategyFields, STRATEGY_TURNS_FILE } from "./lib/exam-strategy-fields"; // 2026-12-25 W2（#1708 ②）: 作戦の欄の門
import { examCacheRoot as examCacheRootOf } from "./lib/llm-cassette";
import { PICK_DEFAULT_DECISION } from "./lib/exam-pick-turns";
import { ackSetSpecOf, settleNewProblem } from "./lib/ack-set-gold"; // 2027-01-02 統括役（#2307）
import { LINK_JA } from "./lib/miss-turn-link";
import { linkBaseOf, linkPlansOf, linkTurnOf } from "./lib/miss-cover-run";

const args = process.argv.slice(2);
const arg = (k: string, d = "") => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => args.includes(`--${k}`);
const allArgs = (k: string) => args.filter((a) => a.startsWith(`--${k}=`)).map((a) => a.slice(k.length + 3));
export const ADDED_FILE = "scripts/brain-exam/realmiss-added.json";
export const ADD_SOURCE = "本物の外れの表の外（line_watch_turns・scripts/realmiss-add-watch.ts）";
export const ADD_BY = "W2 realmiss-add-watch";
export const ADD_TAG = "realmiss-added";
const WINDOW_KEY = "add";
const ms = (x: string | null | undefined) => Date.parse(String(x ?? ""));
type AddedFile = { _note?: string; ids?: Record<string, string>; meta?: Record<string, { watch: number; scene: string; ai: string[]; staff: string[] }> };

async function main() {
  const ids = arg("watch").split(",").map((x) => Number(x.trim())).filter((n) => Number.isInteger(n) && n > 0);
  if (!ids.length) throw new Error("--watch=<見張りの id,…> が要る");
  const why = arg("why").trim();
  if (!why) throw new Error("--why=<足す訳> が要る（理由の無い足しは残さない）");
  const tagsOf = new Map<number, string[]>();
  for (const t of allArgs("tag")) {
    const i = t.indexOf("="), id = Number(t.slice(0, i)), tag = t.slice(i + 1).trim();
    if (i < 0 || !ids.includes(id) || !tag) throw new Error(`--tag は <--watch の id>=<札>（${t}）`);
    if (tag.startsWith("決め:") && !DECISION_TAG_RE.test(tag)) throw new Error(`決めの札は 決め:<KB の id 頭8字>（${tag}）`);
    tagsOf.set(id, [...(tagsOf.get(id) ?? []), tag]);
  }
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY が無い（見張りの表は公開キーでは読めない）");
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", key, { auth: { persistSession: false } });
  const { data, error } = await sb.from("line_watch_turns")
    .select("id, conversation_id, customer_turn_at, customer_last_at, conv_status, verdict, verdict_detail, brain_reply_mode, brain_action, scene_key, draft_last, staff_texts, staff_aix")
    .in("id", ids);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as RealmissRow[];
  if (flag("link")) { linkAdded(rows, ids, why); return; }
  // 表と同じ本番の一致の物差し（物差しの直し2つを on）
  process.env.REPLY_MATCH_AIX_BY_TEXT = "on"; process.env.REPLY_MATCH_LATER_AIX = "on"; process.env.REPLY_MATCH_AIX_BY_TEXT_KINDS ??= "off"; process.env.REPLY_MATCH_AIX_SAME_TEXT ??= "off"; /* 2026-12-24 W1 午後: 2本を既定 all にした（毎日の物差し）。この台本の数え方は前のまま（env で on にした時だけ数える）＝揃えるかは持ち主の決め */
  const isTest = (c: string) => isTestConversation(c) || isNoLineTestConversation(c);
  const { readSpec, readProblems, buildProblem, SPEC_FILE, PROBLEMS_FILE } = await import("./brain-exam-add");
  const spec = readSpec(), probs = readProblems();
  type AddSpec = { conv: string; at: string; watch: number; type: string; accept: string[]; mustNot: string[]; why: string; tags: string[]; stage: "brain"; source: string; addedBy: string; decisions?: ProblemDecision[] };
  type Item = { r: RealmissRow; spec: AddSpec; ai: string[]; staff: string[] };
  const haveOf = (r: RealmissRow) => { const ats = [r.customer_turn_at, r.customer_last_at ?? r.customer_turn_at].map(ms); return spec.find((s) => s.conv === r.conversation_id && ats.some((a) => Math.abs(ms(s.at) - a) <= 10 * 60_000)); };
  /** 2027-01-02（#2307）: 余計な返信の番（会話の終わりを読んで、この型の時だけ問題の形に） */
  const ackSetItemOf = async (r: RealmissRow): Promise<Item | { skip: string }> => {
    const at = r.customer_last_at ?? r.customer_turn_at, have = haveOf(r);
    if (have) return { skip: `もう試験にある（${have.id}）` };
    if (!String(r.draft_last ?? "").trim()) return { skip: "AI の返信の下書きが無い（余計な返信は出ていない）" };
    const m = await sb.from("messages").select("sender,text,created_at").eq("conversation_id", r.conversation_id).lte("created_at", new Date(ms(at) + 5000).toISOString()).order("created_at", { ascending: false }).limit(20);
    if (m.error) return { skip: `会話が読めない（${m.error.message.slice(0, 60)}）` };
    const g = ackSetSpecOf((m.data ?? []) as Array<{ sender: string; text: string | null }>);
    if ("skip" in g) return g;
    const staff = (Array.isArray(r.staff_aix) ? r.staff_aix : []).map((x) => `AIX:${String((x as { aix_type?: unknown })?.aix_type ?? "")}`).filter((x) => x !== "AIX:");
    return { r, ai: [...g.mustNot], staff: [...new Set(staff)], spec: { conv: r.conversation_id, at: String(at), watch: r.id, type: "本物の外れ", accept: g.accept, mustNot: g.mustNot, why: `表の外の外れ（見張り #${r.id}・${r.scene_key || "場面なし"}・余計な返信）: ${g.why}。足した訳: ${why}`, tags: [ADD_TAG, "足した:余計な返信", ...g.tags, ...(tagsOf.get(r.id) ?? [])], stage: "brain", source: ADD_SOURCE, addedBy: "統括役 realmiss-add-watch --ack-set", decisions: g.decisions } };
  };
  const items: Item[] = [], skips: string[] = [], ackSet = flag("ack-set");
  for (const id of ids) {
    const r = rows.find((x) => x.id === id);
    if (!r) { skips.push(`#${id}: 見張りの行が無い`); continue; }
    if (ackSet) {
      const it = isTest(r.conversation_id) ? { skip: "試しの会話" } : await ackSetItemOf(r);
      if ("skip" in it) skips.push(`#${id}: ${it.skip}`); else items.push(it);
      continue;
    }
    const c = classifyTurn(r as unknown as WatchTurn, isTest) as TurnClassLite;
    if (c.skip) { skips.push(`#${id}: 数えない番（${c.skip}）`); continue; }
    if (c.cause) { skips.push(`#${id}: 一致の物差しで外れ（${c.cause}）＝表を作る台本の番（realmiss-table-build）`); continue; }
    const staffRoute = burstRouteOf(r) ?? c.staffRoute;
    const kind = c.aiRoute === "aix" && staffRoute === "aix" ? "AIX の種類違い" : "物差しで一致";
    const o = missSpecOf(r, { ...c, cause: "aix_kind" }, "-", WINDOW_KEY, { includeM: true, tags: tagsOf.get(id) ?? [] });
    if ("skip" in o) { skips.push(`#${id}: ${o.skip}`); continue; }
    const ats = [r.customer_turn_at, r.customer_last_at ?? r.customer_turn_at].map(ms);
    const have = spec.find((s) => s.conv === r.conversation_id && ats.some((a) => Math.abs(ms(s.at) - a) <= 10 * 60_000));
    if (have) { skips.push(`#${id}: もう試験にある（${have.id}）＝名簿にその id を書く`); continue; }
    const tags = [...new Set([ADD_TAG, `足した:${kind}`, ...o.spec.tags.filter((t) => t !== tableTag("miss", WINDOW_KEY) && t !== "型:-")])];
    const whyText = `表の外の外れ（見張り #${r.id}・${r.scene_key || "場面なし"}・${kind}）: ${o.spec.why.replace(/^本物の外れ（[^）]*）: /, "")}。見張りの一致の物差し（classifyTurn）は道を返信／AIX でしか分けない＝表に入らなかった番。足した訳: ${why}`;
    items.push({ r, ai: o.meta.aiCodes, staff: o.meta.staffCodes, spec: { conv: r.conversation_id, at: o.spec.at, watch: r.id, type: "本物の外れ", accept: o.spec.accept, mustNot: o.spec.mustNot, why: whyText, tags, stage: "brain", source: ADD_SOURCE, addedBy: ADD_BY } });
  }
  // 2026-12-24 W2（#1622）: 試す決めの欄＝--decision=<見張りの id>=… と、札「決め:<頭8字>」の決めの本文の一手（正解に当たった物だけ）。欄が無い・門で断られた番は足さない
  const decArgs = new Map<number, ProblemDecision[]>();
  for (const t of allArgs("decision")) {
    const i = t.indexOf("="), id = Number(t.slice(0, i)), r = parseDecisionArg(t.slice(i + 1));
    if (i < 0 || !ids.includes(id)) throw new Error(`--decision は <--watch の id>=<決めの頭8字>|<一手>|allow|forbid|<決めの言葉>（${t}）`);
    if (typeof r === "string") throw new Error(`--decision の形が違う（${t}）: ${r}`);
    decArgs.set(id, [...(decArgs.get(id) ?? []), r]);
  }
  const tagKb = (t: string) => /^決め[:：]([0-9a-f]{8})/.exec(t)?.[1] ?? null;
  const tagKbs = [...new Set(items.flatMap((it) => it.spec.tags.map(tagKb).filter((x): x is string => !!x)))];
  const kbs = tagKbs.length ? await kbSetsForIds(sb, tagKbs) : null;
  const strategyLoaded = loadStrategyIndex(STRATEGY_TURNS_FILE(examCacheRootOf()));
  for (const it of [...items]) {
    const ds: ProblemDecision[] = [...(decArgs.get(it.r.id) ?? [])];
    for (const t of it.spec.tags) {
      const k = tagKb(t), d = k ? kbs?.byId8.get(k) : undefined;
      if (d) for (const e of deriveDecisions(it.spec, d).entries) if (!ds.some((x) => x.kb === e.kb && x.move === e.move && x.polarity === e.polarity)) ds.push(e);
    }
    // 竹内さん本人の番: 正解は竹内さんが実際にした一手（手で作らない・2c377b1d）
    if (!ds.length && classifyTurn(it.r as unknown as WatchTurn, isTest).writerTakeuchi && it.spec.accept.length) ds.push({ kb: PICK_DEFAULT_DECISION.kb, move: it.spec.accept[0], polarity: "allow", quote: PICK_DEFAULT_DECISION.quote });
    if (ds.length) it.spec.decisions = ds;
    const refusal = await decisionGateRefusal(sb, it.spec);
    if (refusal) { skips.push(`#${it.r.id}: ${refusal}`); items.splice(items.indexOf(it), 1); continue; }
    // 2026-12-25 W2（#1708 ②）: 作戦の欄の門（全部の記録の表にこの番の竹内さんの一手が無い番は足さない）。付けられる時は欄を付ける
    const sr = ackSet ? null : strategyGateRefusal(it.spec as never, strategyLoaded); // 余計な返信の番の正解は決めから（竹内さんの記録の一手が無くてもよい）
    if (sr) { skips.push(`#${it.r.id}: ${sr}`); items.splice(items.indexOf(it), 1); continue; }
    if (strategyLoaded.idx) Object.assign(it.spec, withStrategyFields(it.spec as unknown as Record<string, unknown>, strategyLoaded.idx).p);
  }
  console.log(`■ 見張りの番 ${ids.length}・足す ${items.length}・飛ばす ${skips.length}`);
  for (const s of skips) console.log(`  飛ばす ${s}`);
  for (const it of items) console.log(`  #${it.r.id} 会話 ${it.r.conversation_id.slice(0, 8)} ${it.r.scene_key} 正解=${it.spec.accept.join("|")} 言ってはいけない=${it.spec.mustNot.join("|") || "-"} 札=${it.spec.tags.join("・")}`);
  if (!flag("apply")) { console.log("\n（--apply で問題を作って spec.json と足した問題の名簿に足す。今は書かない）"); return; }

  const { ensureLedger, nextIdNumber, withSpec, writeLedger } = await import("./lib/exam-id-ledger");
  const { examCacheRoot } = await import("./lib/llm-cassette");
  const { publishProblems, sharedProblemsEnabled } = await import("./lib/exam-problems-store");
  let n = nextIdNumber(spec, (() => { try { return ensureLedger(examCacheRoot(), process.cwd(), spec); } catch { return null; } })()) - 1;
  const addedAt = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
  const built: Array<Record<string, unknown>> = [];
  const added: Array<{ id: string; it: Item }> = [];
  for (const it of items) {
    const s = { ...it.spec, id: `q${String(n + 1).padStart(3, "0")}`, addedAt };
    const b = await buildProblem(s as never);
    if (typeof b === "string") { console.log(`  作れなかった #${it.r.id}: ${b.startsWith("申込の門") ? "申込の門" : b.slice(0, 60)}`); continue; }
    const { data: conv } = await sb.from("conversations").select("customer_name").eq("id", it.r.conversation_id).maybeSingle();
    const raw = String((conv as { customer_name?: string | null } | null)?.customer_name ?? "");
    const names = [raw, ...raw.split(/[\s　]+/), ...addressNamesOf((Array.isArray(it.r.staff_texts) ? it.r.staff_texts : []).map((x) => (typeof x === "string" ? x : String((x as { text?: unknown })?.text ?? ""))))];
    const pii = problemPiiLeft(b as never, names);
    if (pii) { console.log(`  作れなかった #${it.r.id}: 伏せた後に個人の値が残った（${pii}）`); continue; }
    const settled = settleNewProblem(s as unknown as Record<string, unknown>, b as unknown as Record<string, unknown>); // 2027-01-02 統括役（#2307）: realmiss-table-build と同じ（お礼だけの番の正解を竹内さんの決めに）
    if (settled) console.log(`  正解をそろえた: ${s.id} ${settled}`);
    n++; spec.push(s as never); probs.push(b); built.push(b as unknown as Record<string, unknown>); added.push({ id: s.id, it });
    console.log(`  足した: ${s.id} #${it.r.id} 正解=${s.accept.join("|")} 言ってはいけない=${s.mustNot.join("|") || "-"}`);
  }
  if (!added.length) { console.log("足した問題なし（書かない）"); return; }
  writeFileSync(SPEC_FILE, JSON.stringify(spec, null, 1));
  try { writeLedger(examCacheRoot(), withSpec(ensureLedger(examCacheRoot(), process.cwd(), spec), spec)); } catch { /* 控えを書けなくても足す */ }
  writeFileSync(PROBLEMS_FILE, JSON.stringify(probs, null, 1));
  if (sharedProblemsEnabled()) { try { console.log(`共有の置き場に ${publishProblems(built)}問を置いた`); } catch (e) { console.warn("共有の置き場に置けない:", String(e)); } }
  const f = JSON.parse(readFileSync(ADDED_FILE, "utf8")) as AddedFile;
  f.ids = { ...(f.ids ?? {}) }; f.meta = { ...(f.meta ?? {}) };
  for (const a of added) { f.ids[a.id] = `${why}（見張り #${a.it.r.id}）`; f.meta[a.id] = { watch: a.it.r.id, scene: String(a.it.r.scene_key || "場面なし"), ai: a.it.ai, staff: a.it.staff }; }
  writeFileSync(ADDED_FILE, JSON.stringify(f, null, 1) + "\n");
  console.log(`\n足した ${added.length}（${added.map((a) => a.id).join(",")}）→ ${SPEC_FILE}・${ADDED_FILE}`);
}
/** もう試験にある番の問題を、毎晩の組の名簿（realmiss-added.json）に結ぶ。下見は行き先だけ出す */
function linkAdded(rows: readonly RealmissRow[], ids: readonly number[], why: string): void {
  const base = linkBaseOf(process.cwd()), isTest = (c: string) => isTestConversation(c) || isNoLineTestConversation(c);
  const turns = ids.flatMap((id) => { const r = rows.find((x) => x.id === id), t = r ? linkTurnOf(r, isTest) : null; if (!t) console.log(`  #${id}: ${r ? "数えない番（試しの会話）" : "見張りの行が無い"}`); return t ? [t] : []; });
  const plans = linkPlansOf(turns, base), f = JSON.parse(readFileSync(ADDED_FILE, "utf8")) as AddedFile, put: string[] = [];
  f.ids = { ...(f.ids ?? {}) }; f.meta = { ...(f.meta ?? {}) };
  for (const p of plans) {
    const t = turns.find((x) => x.id === p.turn)!, r = rows.find((x) => x.id === p.turn)!;
    console.log(`  #${p.turn} ${r.scene_key ?? "場面なし"}・本番の AI ${t.ai.join("・") || "—"}・スタッフ ${t.staff.join("・") || "—"} → ${LINK_JA[p.kind]}｜${p.why}${p.others.length ? `（ほかに ${p.others.join("・")}）` : ""}`);
    // 名簿に入れる: 結ぶ番と、もう居るが番の印（meta）が無い問題（表の行は表が番を持つ）
    if (!p.id || !(p.kind === "link" || (p.kind === "linked" && !base.inTable.has(p.id) && !f.meta[p.id]))) continue;
    if (!f.ids[p.id]) f.ids[p.id] = `${why}（見張り #${p.turn}・もうある問題を毎晩の組に）`;
    f.meta[p.id] = { watch: p.turn, scene: String(r.scene_key || "場面なし"), ai: [...t.ai], staff: [...t.staff] }; put.push(p.id);
  }
  if (!put.length) { console.log("名簿に足す問題なし（書かない）"); return; }
  if (!flag("apply")) { console.log(`\n（--apply で ${put.join("・")} を ${ADDED_FILE} に書く。今は書かない）`); return; }
  writeFileSync(ADDED_FILE, JSON.stringify(f, null, 1) + "\n");
  console.log(`\n名簿に結んだ ${put.length}（${put.join("・")}）→ ${ADDED_FILE}`);
}
if (require.main === module) main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
