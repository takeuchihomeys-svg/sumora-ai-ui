// scripts/audit-aix-takeuchi-root.ts — 毎晩、竹内さんが押した AIX・ピッカーとブレインの予測を並べ、ずれを根本の層に分ける（夜だけ・読む＋quality_daily・LLM なし・費用0）
//
// 2026-12-10 作業員D（統括役・竹内さん 12/10 17:50 KB 8f01c623・基準 KB 76c249e0【決定・絶対】お手本は竹内さん本人）。分け方は scripts/lib/aix-root-layer.ts。
//   竹内さんと他のスタッフは分けて数える（押した時の staff_aix.by → 無ければ見張りの staff_writer）。お手本・退役の案・つなぎ戻しは竹内さんの番だけ。
//   書く物（quality_daily・晩の鍵 nightKeyOf・scope は takeuchi／employee／all）:
//     aix_root:<層>:<鍵>（層＝read／material／override／old_data／screen／staff_only・detail {layer,key,examples,ledger,total}）・aix_root:<層>（層の合計）
//     aix_match:all（value＝一致率%・n＝番・detail {hit, picker_rate, picker_n}）
//     aix_retire:count（scope all・退役の案の件数・detail.list＝出所の行と外れ／合った数・例）＝消さない・竹内さんの判断の後
//     aix_root:progress（scope all・遡りの印 {oldest,newest,done,windows,totals(takeuchi)}）
//   書く物（exam-cache/aix-root/）: reconnect-<day>.json（① 読み違いの竹内さんの番＝手本へつなぎ戻す候補）・retire-<day>.json（退役の案）
//   --ledger: 竹内さんの番で30日5件以上の鍵（staff_only・read 以外の層）を work_items「AIX の根本: <鍵>」に足す（同じ題は足さない）
// まだ見ていない出所（次の版）: ai_prompt_rules BOUNDARY・ai_reply_knowledge の原則・winning_patterns（埋め込みで引く＝番ごとの当て直しができない）・
//   行動台帳・aix の古い提案や地図の行・退役していない古い KB の決まり。手本の当て直しは手本の作成日（JUDGE_EXAMPLES_BUILT_AT）より後の番だけ。
// 2026-12-25 作業員W1（台帳 #1719・統括役 12/25 08:05「作ったまま止まる形」KB b8320f9a）: 晩の費用0の仕事に入れた（scripts/lib/exam-night-jobs.ts qualityChainNightSteps）。足した物:
//   ・台帳の口「AIX の根本: <鍵>」は1晩 --ledger-max 行まで（既定 QUALITY_CHAIN_LEDGER_MAX・件数の多い順・止まっていた間の分を一度に足さない・残りは次の晩）・
//     持ち主 --ledger-owner（既定 統括役・作業員D はもういない）・台帳を読めない晩は足さない（空の台帳と取り違えて同じ題を2行にしない）
//   ・遡りの印を読めない晩は印を書かない（「初めての夜」と取り違えて全期間の数を消さない）
//   ・aix_match:all の detail に button_miss（ボタンが違う番）・picker_miss（ボタンは合いピッカーが違う番）＝切れ目の物差し（scripts/lib/link-break-metrics.ts）
//   ・控えの置き場は exam-cache の根（examCacheRoot・今までは cwd から ../../ で、作業ツリーの外から流すと倉庫の外に書いた）
// 2026-12-25 作業員W1（#1727・統括役「aix-miss-layer と aix-root-layer を1つにする」）: --json=<path> で番ごとの層の印を1行ずつ（見張りの行 id・会話の頭8字・時刻・書き手・採点・
//   分母の内か・合うか・ピッカー・層・鍵だけ・本文なし）。scripts/aix-layer-cross.ts が aix-miss-layers.ts --json の H の網と行 id で突き合わせる。書く物（quality_daily・台帳）は変えない
// 2026-12-30 作業員W1（台帳 #598 (1)・統括役 12/30 13時台「物差しを見張りに揃える」）: 判定は scripts/lib/aix-root-layer.ts の物差しの版 v2（AIX_ROOT_DEF）。
//   見張りが「合う」と言った2段を果たした押し（two_stage_fulfilled・ブレインに check_pattern が無い）と「数えない」と言った前の約束を果たすだけの押し
//   （promise_fulfilment_only）を外れに数えない。物差しの意味が変わるので、古い数え方 v1 を同じ名前の行の detail.v1 に並べる
//   （aix_match:all は {n, value, hit, button_miss, picker_miss}・aix_root:<層> と aix_root:<層>:<鍵> は {n, value}・detail.def＝"v2"・名前は増やさない）。
//   並べるのは AIX_ROOT_V1_KEEP_UNTIL の晩まで（少なくとも7日）。v2 で数が 0 になった鍵も、v1 の上位40に入る間は value 0 の行で書く（v1 の数を残す）。
//   朝の行（scripts/lib/aix-root-block.ts・scripts/lib/link-break-metrics.ts）は「物差しを見張りに揃えた（中身の改善ではない）」と v1・v2 の両方を出し、前日比は同じ物差しどうし。
//   遡りの全期間の数（aix_root:progress の totals）は v2 で足す（v2_from に v2 で足し始めた時刻）
// 実行（22時以降）: npx tsx --env-file=.env.local scripts/audit-aix-takeuchi-root.ts [--days=30] [--write] [--backfill] [--ledger [--ledger-max=5] [--ledger-owner=統括役]] [--list] [--self-test]
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isTestConversation } from "../app/lib/test-conversations";
import { JUDGE_EXAMPLES, JUDGE_EXAMPLES_BUILT_AT } from "../app/lib/brain-judge-examples-data";
import { pickJudgeExamples, judgeExamplesEnabled } from "../app/lib/brain-judge-examples";
import {
  judgeAixTurn, retireCandidates, matchRate, matchMisses, groupsOf, reconnectCandidates, btn, AIX_LAYERS, AIX_ROOT_DEF, AIX_ROOT_V1_KEEP_UNTIL,
  type AixTurn, type AixVerdict, type OldCtx, type FeedbackRow, type Writer,
} from "./lib/aix-root-layer";
import { rootKeysMerge, aixKeyOf } from "./lib/root-keys"; // 2027-01-01 作業員W1（#2235・竹内さん 01/01「おすすめですすめていって」＝問1 ア・列 work_items.root_keys）
import { OVERRIDE_LEDGER } from "./lib/brain-override-ledger";
import { examCacheRoot } from "./lib/llm-cassette";
import { planLedgerAdds, ledgerMaxArg, QUALITY_CHAIN_LEDGER_OWNER } from "./lib/quality-chain-health";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => process.argv.includes(`--${k}`);
const DAY_MS = 86_400_000;
const LEDGER_HEAD = "AIX の根本: ";
const ACK_ONLY = /^(?:[\s　]*(?:ありがと(?:う|ございます|ございました)?|了解(?:です|しました)?|わかりました|分かりました|承知(?:しました|致しました|いたしました)?|かしこまりました|よろしく(?:お願い(?:します|いたします|致します))?|宜しくお願い(?:します|致します|いたします)|お願いします|お願いいたします|はい|つきました|着きました|到着しました|今向かってます|向かいます|\[スタンプ\]|[！!。、～ー〜…😊🙇‍♀️♂️🙏✨]+)[\s　]*)+$/u;

type WRow = {
  id: number; conversation_id: string; customer_turn_at: string; customer_last_at: string | null;
  brain_action: string | null; brain_check_pattern: string | null; brain_reply_mode: string | null; brain_at: string | null; brain_analyzed_msg_ts: string | null;
  staff_aix: Array<{ at: string; aix_type: string; burst?: boolean; by?: string; sub?: string | null }> | null;
  decision_id: string | null; verdict_detail: Record<string, unknown> | null; scene_evidence: { scene?: string } | null;
};
type Cursor = { oldest: string; newest: string; done: boolean; windows: number; totals: Record<string, number>; v2_from?: string };

async function paged<T>(q: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>, max = 60): Promise<T[]> {
  const out: T[] = [];
  for (let p = 0; p < max; p++) {
    let r: { data: unknown; error: { message: string } | null } | null = null;
    for (let t = 0; t < 3; t++) { r = await q(p * 1000, p * 1000 + 999); if (!r.error) break; await new Promise((s) => setTimeout(s, 2000)); }
    if (r?.error) throw new Error(r.error.message);
    const xs = (r?.data ?? []) as T[];
    out.push(...xs);
    if (xs.length < 1000) break;
  }
  return out;
}
const chunks = <T,>(xs: T[], n: number) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

/** 窓 [from, to) の番を読んで採点（重い読み・夜だけ） */
async function judgeWindow(sb: SupabaseClient, fromIso: string, toIso: string, ctx: OldCtx): Promise<Array<{ t: AixTurn; v: AixVerdict; v1: AixVerdict }>> {
  const rows = (await paged<WRow>((a, b) => sb.from("line_watch_turns")
    .select("id, conversation_id, customer_turn_at, customer_last_at, brain_action, brain_check_pattern, brain_reply_mode, brain_at, brain_analyzed_msg_ts, staff_aix, decision_id, verdict_detail, scene_evidence")
    .gte("customer_turn_at", fromIso).lt("customer_turn_at", toIso).order("id").range(a, b))).filter((r) => !isTestConversation(r.conversation_id));
  // 判断の記録（勝った決まり・読めなかった材料）
  const dec = new Map<string, { ds: string | null; mx: string[] }>();
  for (const ids of chunks([...new Set(rows.map((r) => r.decision_id).filter((x): x is string => !!x))], 150)) {
    // 2026-12-25 作業員W1（#1719）: 読めない時に黙って空（勝った決まり・読めなかった材料が無い）で層を決めない＝落として書かない（晩の段は終わりの番号 1・朝の ① が赤）
    const { data, error } = await sb.from("brain_decision_logs").select("id, decision_source, mx:digest->mx").in("id", ids);
    if (error) throw new Error(`brain_decision_logs: ${error.message}`);
    for (const d of (data ?? []) as Array<{ id: string; decision_source: string | null; mx: unknown }>) dec.set(d.id, { ds: d.decision_source, mx: Array.isArray(d.mx) ? d.mx.map(String) : [] });
  }
  // 会話ごと: お客様の発言（お礼だけか・手本の当て直し）と送った AIX（直前の AIX）
  const convs = [...new Set(rows.map((r) => r.conversation_id))];
  const lo = new Date(Date.parse(fromIso) - 30 * DAY_MS).toISOString();
  const cust = new Map<string, Array<{ at: number; text: string }>>();
  const aixs = new Map<string, Array<{ at: number; type: string; ps: unknown }>>();
  for (const cs of chunks(convs, 40)) {
    const [m, a] = await Promise.all([
      paged<{ conversation_id: string; created_at: string; text: string | null }>((x, y) => sb.from("messages").select("conversation_id, created_at, text").in("conversation_id", cs).eq("sender", "customer").gte("created_at", lo).lt("created_at", toIso).order("created_at").range(x, y), 20),
      paged<{ conversation_id: string; aix_type: string | null; sent_at: string | null; created_at: string; ps: unknown }>((x, y) => sb.from("aix_usage_logs").select("conversation_id, aix_type, sent_at, created_at, ps:prefill->picker_suggest").in("conversation_id", cs).gte("created_at", lo).lt("created_at", toIso).order("created_at").range(x, y), 20),
    ]);
    for (const r of m) cust.set(r.conversation_id, [...(cust.get(r.conversation_id) ?? []), { at: Date.parse(r.created_at), text: r.text ?? "" }]);
    for (const r of a) if (r.aix_type) aixs.set(r.conversation_id, [...(aixs.get(r.conversation_id) ?? []), { at: Date.parse(r.sent_at ?? r.created_at), type: r.aix_type, ps: r.ps }]);
  }
  const jeOn = judgeExamplesEnabled();
  const jeFrom = Date.parse(JUDGE_EXAMPLES_BUILT_AT);
  const out: Array<{ t: AixTurn; v: AixVerdict; v1: AixVerdict }> = [];
  for (const r of rows) {
    const vd = r.verdict_detail ?? {};
    const press = (r.staff_aix ?? []).find((x) => x.burst) ?? null;
    const w0 = String(press?.by ?? vd.staff_writer ?? "");
    const writer: Writer = w0 === "takeuchi" || w0 === "employee" ? w0 : "unknown";
    const turnAt = Date.parse(r.customer_turn_at), lastAt = Date.parse(r.customer_last_at ?? r.customer_turn_at);
    const cs = cust.get(r.conversation_id) ?? [];
    const turnText = cs.filter((m) => m.at >= turnAt - 1000 && m.at <= lastAt + 1000).map((m) => m.text).join("\n");
    const lagMin = press ? (Date.parse(press.at) - lastAt) / 60000 : 0;
    const read = r.brain_analyzed_msg_ts ? Date.parse(r.brain_analyzed_msg_ts) >= lastAt - 1000 : !!r.brain_at && Date.parse(r.brain_at) >= lastAt;
    const d = r.decision_id ? dec.get(r.decision_id) : undefined;
    const prev = (aixs.get(r.conversation_id) ?? []).filter((x) => x.at < turnAt).pop()?.type ?? null;
    const picked = jeOn && turnAt >= jeFrom && turnText.trim()
      ? pickJudgeExamples(JUDGE_EXAMPLES, { customerText: turnText, conversationId: r.conversation_id, historyCustomerTexts: cs.filter((m) => m.at < turnAt).map((m) => m.text) }).map((e) => ({ conv: e.conv, at: e.at, writer: e.writer, actual: e.actual }))
      : [];
    const pressAt = press ? Date.parse(press.at) : NaN;
    const sentLog = press ? (aixs.get(r.conversation_id) ?? []).filter((x) => x.type === press.aix_type && Math.abs(x.at - pressAt) <= 3 * 60000).sort((a, b) => Math.abs(a.at - pressAt) - Math.abs(b.at - pressAt))[0] : undefined;
    const pickerLog = Array.isArray(sentLog?.ps) ? (sentLog!.ps as Array<{ picker: string; key: string | null; chosen: string | null; hit: boolean | null }>) : undefined;
    const t: AixTurn = {
      id: r.id, conv: r.conversation_id, at: r.customer_turn_at, writer, av: (vd.aix_verdict as string | undefined) ?? null, reason: (vd.reason as string | undefined) ?? null,
      staffRaw: press?.aix_type ?? null, staffSub: press?.sub ?? null,
      brainRaw: r.brain_reply_mode === "aix" ? r.brain_action : null, brainCp: r.brain_check_pattern,
      read: !!r.brain_reply_mode && read, ds: d?.ds ?? null, mx: d?.mx ?? [],
      ackLate: ACK_ONLY.test(turnText.trim() || "x") && lagMin >= 20, prevAix: prev, scene: r.scene_evidence?.scene ?? null, picked, pickerLog,
    };
    out.push({ t, v: judgeAixTurn(t, ctx), v1: judgeAixTurn(t, ctx, "v1") }); // v＝今の物差し（v2）・v1＝12/30 より前の数え方（同じ番）
  }
  return out;
}

function selfTest() {
  let bad = 0;
  const ok = (c: boolean, m: string) => { console.log(`${c ? "✓" : "✗"} ${m}`); if (!c) bad++; };
  const base: AixTurn = { id: 1, conv: "54f412ce-0000", at: "2026-12-09T05:00:00Z", writer: "takeuchi", av: "other", reason: "aix_other", staffRaw: "property_check_result", staffSub: "available",
    brainRaw: "estimate_sheet", brainCp: null, read: true, ds: "llm", mx: [], ackLate: false, prevAix: null, scene: "S1_vacancy", picked: [] };
  const ctx: OldCtx = { feedback: [{ key: "S1_vacancy:estimate_sheet", scene: "S1_vacancy", action: "estimate_sheet", n: 10, pressed: 6, matched: 2 }], transTop: new Map([["viewing_invite", { to: "meeting_place", count: 5, total: 8 }]]) };
  const j = (p: Partial<AixTurn>, c: OldCtx = { feedback: [], transTop: new Map() }) => judgeAixTurn({ ...base, ...p }, c);
  ok(j({}).layer === "read" && j({}).key === "read:estimate_sheet-to-property_check_result", "種類違い・決まりも古い行も無い＝① 読み違い");
  ok(j({ read: false }).key === "material:no_read", "読んでいない＝② 材料");
  ok(j({ mx: ["sent_properties"] }).key === "material:sent_properties", "読めなかった材料＝② 材料:<鍵>");
  const ov = j({ ds: "llm+guard:viewing" });
  ok(ov.layer === "override" && ov.key === "B07", `勝った決まり guard:viewing＝③ 台帳 B07（${ov.key}）`);
  const nr = j({ ds: "rule:some_new_rule" });
  ok(nr.layer === "override" && nr.key === "brain-core:rule:some_new_rule", `台帳に無い決まり＝③ brain-core:<決まり>（${nr.key}）`);
  const od = j({}, ctx);
  ok(od.layer === "old_data" && od.key === "old:brain_aix_feedback:S1_vacancy:estimate_sheet", `場面×AIX の数が同じ向き＝④（${od.key}）`);
  const je = j({ picked: [{ conv: "36bb96d9-99ef", at: "2026-11-21T07:30:42Z", writer: "unknown", actual: "AIX【estimate_sheet】" }] });
  ok(je.layer === "old_data" && je.key === "old:judge_example:36bb96d9-2026-11-21", `竹内さん以外の手本が同じ向き＝④ 手本の行（${je.key}）`);
  ok(j({ picked: [{ conv: "36bb96d9-99ef", at: "2026-11-21T07:30:42Z", writer: "takeuchi", actual: "AIX【estimate_sheet】" }] }).layer === "read", "竹内さんの手本は④にしない");
  ok(j({ brainRaw: "viewing_invite", staffRaw: "meeting_place", prevAix: "viewing_invite" }, ctx).layer === "read", "遷移の向きがブレインと違えば④にしない");
  ok(j({ brainRaw: "meeting_place", staffRaw: "viewing_invite", prevAix: "viewing_invite" }, ctx).key === "old:aix_transition_stats:viewing_invite-meeting_place", "直前→次の数が同じ向き＝④ 遷移の行");
  const sc = j({ av: "same", reason: "aix_same", brainRaw: "property_check_result", brainCp: null, staffSub: "move_in_date" });
  ok(sc.match === true && sc.pickerMatch === false && sc.layer === "screen", `ボタンは合いピッカーが違いおすすめ無し＝⑤ 画面（${sc.key}）`);
  ok(j({ av: "same", reason: "aix_same", brainRaw: "property_check_result", brainCp: "available", staffSub: "unavailable" }).layer === null, "募集中と募集終了は同じ話題＝合う");
  ok(j({ av: "unexpected", brainRaw: null, ackLate: true }).layer === "staff_only", "お礼だけ→20分後に押した＝スタッフだけが知る事");
  ok(!j({ reason: "out_of_scope" }).inScope && !j({ reason: "staff_only_turn", av: null }).inScope, "申込以降・スタッフだけの番は分母の外");
  ok(j({ av: "by_text", brainRaw: "estimate_sheet", staffRaw: null }).match === true, "AIX の中身を手打ち＝合う");
  ok(btn("property_recommendation") === btn("property_send"), "物件の束は同じボタン");
  // 退役の案・一致率
  const rows = [
    { t: { ...base }, v: j({}, ctx) }, { t: { ...base, id: 2 }, v: j({ id: 2 }, ctx) },
    { t: { ...base, id: 3, writer: "employee" as Writer }, v: j({ id: 3 }, ctx) },
    { t: { ...base, id: 4, av: "same", staffRaw: "estimate_sheet" }, v: j({ id: 4, av: "same", reason: "aix_same", staffRaw: "estimate_sheet" }, ctx) },
  ];
  const rc = retireCandidates(rows);
  ok(rc.length === 0, `外れ2・合った1＝割合0.67は退役の案にしない（${JSON.stringify(rc)}）`);
  const rc2 = retireCandidates(rows.slice(0, 3));
  ok(rc2.length === 1 && rc2[0].miss === 2 && rc2[0].agree === 0, "竹内さんの外れ2・合った0＝退役の案（他のスタッフの番は数えない）");
  const mr = matchRate(rows, "takeuchi");
  ok(mr.n === 3 && mr.hit === 1 && mr.rate === 33.3, `竹内さんの一致率 1/3（${JSON.stringify(mr)}）`);
  ok(groupsOf(rows, "takeuchi")[0]?.n === 2 && groupsOf(rows, "all")[0]?.n === 3, "層・鍵の数は書き手で分ける");
  ok(rows.every(({ v }) => !v.key || /^[A-Za-z0-9:_-]+$/.test(v.key)), "鍵は英数字と : _ - だけ");
  const rc0 = reconnectCandidates([{ t: base, v: j({}) }])[0];
  ok(rc0?.actual === "AIX【property_check_result】" && rc0.conv === "54f412ce" && rc0.part === "button" && rc0.layer === "read", "① の竹内さんの番はつなぎ戻しの候補（F と同じ形・conv は id8）");
  const pl = j({ av: "same", reason: "aix_same", staffRaw: "viewing_invite", brainRaw: "viewing_invite", pickerLog: [{ picker: "viewing", key: "通常", chosen: "日程変更", hit: false }] });
  ok(pl.pickerMatch === false && pl.key === "read:picker:viewing", `おすすめの記録があれば hit を優先（${pl.key}）`);
  ok(j({ av: "same", reason: "aix_same", staffRaw: "estimate_sheet", brainRaw: "estimate_sheet", pickerLog: [{ picker: "estimate", key: "single", chosen: "single", hit: true }] }).pickerMatch === true, "hit=true はピッカーも合う");
  ok(OVERRIDE_LEDGER.some((x) => x.id === "B07"), "F の台帳を読める");
  // 2026-12-30 #598 (1): 物差しの版 v2（見張りの「合う」「数えない」に揃えた）・v1 は今までの数え方
  const tsf: Partial<AixTurn> = { av: "same", reason: "two_stage_fulfilled", brainRaw: null, brainCp: null, staffRaw: "property_check_result", staffSub: "available", ds: "no_aix:rule:two_stage_promise(brought_both)" };
  ok(j(tsf).inScope && j(tsf).match === true && j(tsf).pickerMatch === null && j(tsf).layer === null, "v2: 2段を同じまとまりで果たした押しでブレインに check_pattern が無い＝ピッカーは分からない・合う");
  ok(judgeAixTurn({ ...base, ...tsf }, { feedback: [], transTop: new Map() }, "v1").layer === "override", "v1: 同じ番を ③ 台帳 B21（ピッカー外れ）に数えていた");
  ok(!j({ av: "unexpected", reason: "promise_fulfilment_only", brainRaw: null }).inScope && judgeAixTurn({ ...base, av: "unexpected", reason: "promise_fulfilment_only", brainRaw: null }, { feedback: [], transTop: new Map() }, "v1").inScope, "v2: 前の約束を果たすだけの押しは分母の外（v1 は数えていた）");
  ok(AIX_ROOT_DEF === "v2" && AIX_ROOT_V1_KEEP_UNTIL >= "2027-01-06", `v1 を並べるのは少なくとも7日（${AIX_ROOT_V1_KEEP_UNTIL} の晩まで）`);
  console.log(bad ? `✗ ${bad}件` : "✓ 全部");
  if (bad) process.exit(1);
}

async function main() {
  if (flag("self-test")) return selfTest();
  const h = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hour12: false }).format(new Date())) % 24;
  if (h >= 8 && h < 22 && !flag("force")) { console.log(`昼（JST ${h}時）は数えない（夜 22〜8時・--force で外す）`); return; }
  const days = Math.max(1, Number(arg("days", "30")) || 30);
  const nowMs = Date.now(), nowIso = new Date(nowMs).toISOString();
  const day = new Date(nowMs + 9 * 3600_000 - 12 * 3600_000).toISOString().slice(0, 10); // 晩の鍵（F と同じ）
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");

  // 古い行（今ブレインに渡っている物）
  const [{ data: fb }, { data: ts }] = await Promise.all([
    sb.from("brain_aix_feedback").select("key, scene, action, n, pressed, matched").limit(500),
    sb.from("aix_transition_stats").select("from_aix_type, to_aix_type, count").limit(1000),
  ]);
  const transTop = new Map<string, { to: string; count: number; total: number }>();
  for (const r of (ts ?? []) as Array<{ from_aix_type: string; to_aix_type: string; count: number }>) {
    const cur = transTop.get(r.from_aix_type);
    const total = (cur?.total ?? 0) + (r.count ?? 0);
    transTop.set(r.from_aix_type, !cur || r.count > cur.count ? { to: r.to_aix_type, count: r.count, total } : { ...cur, total });
  }
  const ctx: OldCtx = { feedback: (fb ?? []) as FeedbackRow[], transTop };

  const rows = await judgeWindow(sb, new Date(nowMs - days * DAY_MS).toISOString(), nowIso, ctx);
  const rows1 = rows.map((x) => ({ t: x.t, v: x.v1 })); // 2026-12-30 #598 (1): 古い数え方 v1（同じ番）
  const keepV1 = day <= AIX_ROOT_V1_KEEP_UNTIL;
  const jsonOut = arg("json");
  if (jsonOut) {
    writeFileSync(jsonOut, rows.map(({ t, v }) => JSON.stringify({ id: t.id, conv: t.conv.slice(0, 8), at: t.at, writer: t.writer, av: t.av, inScope: v.inScope, match: v.match, pickerMatch: v.pickerMatch, layer: v.layer, key: v.key })).join("\n") + (rows.length ? "\n" : ""));
    console.log(`番ごとの層の印 ${rows.length}行 → ${jsonOut}`);
  }
  const W: Array<Writer | "all"> = ["takeuchi", "employee", "all"];
  console.log(`=== AIX のボタン・ピッカー: 押した物 vs ブレインの予測（直近 ${days}日・見張りの番 ${rows.length}・分母 ${rows.filter((x) => x.v.inScope).length}）===`);
  for (const w of W) {
    const m = matchRate(rows, w), m1 = matchRate(rows1, w);
    const so = rows.filter((x) => x.v.layer === "staff_only" && (w === "all" || x.t.writer === w)).length;
    console.log(`${w.padEnd(9)} 一致 ${m.rate ?? "—"}%（${m.hit}/${m.n}）・ピッカー ${m.pickerRate ?? "—"}%（${m.pickerN}）・スタッフだけが知る番 ${so}〔物差し ${AIX_ROOT_DEF}・古い数え方 v1 は 一致 ${m1.rate ?? "—"}%（${m1.hit}/${m1.n}）〕`);
  }
  const gT = groupsOf(rows, "takeuchi"), gE = groupsOf(rows, "employee"), gA = groupsOf(rows, "all");
  const layerSum = (g: typeof gT) => AIX_LAYERS.map((l) => `${l} ${g.filter((x) => x.layer === l).reduce((a, b) => a + b.n, 0)}`).join("・");
  console.log(`\n層（竹内さん）: ${layerSum(gT)}\n層（他のスタッフ）: ${layerSum(gE)}`);
  console.log("\n--- 竹内さんの番: 根本の層・鍵（上位20）---");
  for (const g of gT.slice(0, 20)) console.log(`  ${g.layer.padEnd(10)} ${g.key.padEnd(48)} ${String(g.n).padStart(3)}  例 ${g.examples}`);
  console.log("\n--- 他のスタッフの番（参考・お手本にしない）上位8 ---");
  for (const g of gE.slice(0, 8)) console.log(`  ${g.layer.padEnd(10)} ${g.key.padEnd(48)} ${String(g.n).padStart(3)}`);
  const retire = retireCandidates(rows);
  console.log(`\n--- 退役の案（竹内さんの番で外れ2件以上・外れの割合0.7以上・消さない）: ${retire.length}件 ---`);
  for (const c of retire.slice(0, 20)) console.log(`  ${c.ref}  外れ ${c.miss}・合った ${c.agree}  例 ${c.examples.join("・")}`);
  const recon = reconnectCandidates(rows);
  console.log(`\n① 読み違いの竹内さんの番（手本へつなぎ戻す候補）: ${recon.length}`);
  if (flag("list")) for (const { t, v } of rows.filter((x) => x.v.layer && x.t.writer === "takeuchi")) {
    console.log(`  #${t.id} ${t.conv.slice(0, 8)} ${t.at.slice(5, 16)} ${v.layer} ${v.key} ブレイン=${t.brainRaw ?? "返信"}/${t.brainCp ?? "-"} 竹内さん=${t.staffRaw ?? "返信"}/${t.staffSub ?? "-"} ds=${t.ds ?? "-"} 古い行=${v.old.join(",") || "-"}`);
  }
  const dir = join(examCacheRoot(), "aix-root");
  try { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, `reconnect-${day}.json`), JSON.stringify(recon, null, 1)); writeFileSync(join(dir, `retire-${day}.json`), JSON.stringify(retire, null, 1)); console.log(`控え: ${dir}`); } catch (e) { console.log(`控えを書けない: ${(e as Error).message}`); }

  // 遡り（竹内さんの鍵の全期間）
  let cursor: Cursor | null = null;
  const addTotals = (c: Cursor, xs: Array<{ t: AixTurn; v: AixVerdict }>) => { const tt = { ...c.totals }; for (const g of groupsOf(xs, "takeuchi")) tt[`${g.layer}:${g.key}`] = (tt[`${g.layer}:${g.key}`] ?? 0) + g.n; return tt; };
  if (flag("backfill")) {
    const { data: cq, error: cqE } = await sb.from("quality_daily").select("detail").eq("metric", "aix_root:progress").eq("scope", "all").order("day", { ascending: false }).limit(1);
    const prev = ((cq ?? [])[0]?.detail ?? null) as Cursor | null;
    if (cqE) { console.log(`\n⚠ 遡りの印を読めない（${cqE.message}）＝遡りは進めない・印は書かない`); process.exitCode = 1; }
    else if (!prev) { cursor = { oldest: new Date(nowMs - days * DAY_MS).toISOString(), newest: nowIso, done: false, windows: 1, totals: {}, v2_from: nowIso }; cursor.totals = addTotals(cursor, rows); console.log("\n遡り: 初めての夜＝直近の窓を始まりにした"); }
    else {
      const fwd = await judgeWindow(sb, prev.newest, nowIso, ctx);
      cursor = { ...prev, newest: nowIso, totals: addTotals(prev, fwd), v2_from: prev.v2_from ?? nowIso }; // v2_from＝全期間の数を v2 で足し始めた時刻（前は v1）
      if (!prev.done) {
        const older = new Date(Date.parse(prev.oldest) - days * DAY_MS).toISOString();
        const back = await judgeWindow(sb, older, prev.oldest, ctx);
        cursor = { ...cursor, oldest: older, windows: prev.windows + 1, done: back.length === 0, totals: addTotals(cursor, back) };
        console.log(`\n遡り: 前へ ${fwd.length}番・後ろへ ${older.slice(0, 10)}〜${prev.oldest.slice(0, 10)} ${back.length}番${back.length ? "" : "（ここで終わり）"}`);
      }
    }
  }

  if (flag("write")) {
    const q: Array<Record<string, unknown>> = [];
    for (const w of W) {
      const g = w === "takeuchi" ? gT : w === "employee" ? gE : gA;
      const m = matchRate(rows, w);
      const mm = matchMisses(rows, w);
      // 2026-12-30 #598 (1): 古い数え方 v1 を同じ名前の detail.v1 に並べる（AIX_ROOT_V1_KEEP_UNTIL の晩まで・名前は増やさない）
      const g1 = groupsOf(rows1, w), m1 = matchRate(rows1, w), mm1 = matchMisses(rows1, w);
      const v1 = (o: Record<string, unknown>) => (keepV1 ? { v1: o } : {});
      q.push({ metric: "aix_match:all", scope: w, value: m.rate, n: m.n, detail: { hit: m.hit, picker_rate: m.pickerRate, picker_n: m.pickerN, button_miss: mm.buttonMiss, picker_miss: mm.pickerMiss, def: AIX_ROOT_DEF, ...v1({ n: m1.n, value: m1.rate, hit: m1.hit, button_miss: mm1.buttonMiss, picker_miss: mm1.pickerMiss }) } });
      for (const l of AIX_LAYERS) q.push({ metric: `aix_root:${l}`, scope: w, value: g.filter((x) => x.layer === l).reduce((a, b) => a + b.n, 0), n: m.n, detail: { days, def: AIX_ROOT_DEF, ...v1({ n: m1.n, value: g1.filter((x) => x.layer === l).reduce((a, b) => a + b.n, 0) }) } });
      // v2 で数が 0 になった鍵も、v1 の上位40に入る間は value 0 の行で書く（v1 の数を残す）
      const keys = [...g.slice(0, 40), ...(keepV1 ? g1.slice(0, 40).filter((x) => !g.some((y) => y.layer === x.layer && y.key === x.key)).map((x) => ({ ...x, n: 0, examples: "" })) : [])];
      for (const x of keys) q.push({ metric: `aix_root:${x.layer}:${x.key}`.slice(0, 120), scope: w, value: x.n, n: m.n, detail: { layer: x.layer, key: x.key, examples: x.examples, ledger: x.layer === "override" ? x.key : null, total: w === "takeuchi" && cursor ? cursor.totals[`${x.layer}:${x.key}`] ?? null : null, def: AIX_ROOT_DEF, ...v1({ n: m1.n, value: g1.find((y) => y.layer === x.layer && y.key === x.key)?.n ?? 0 }) } });
    }
    q.push({ metric: "aix_retire:count", scope: "all", value: retire.length, n: rows.filter((x) => x.t.writer === "takeuchi" && x.v.inScope).length, detail: { list: retire.slice(0, 30) } });
    if (cursor) q.push({ metric: "aix_root:progress", scope: "all", value: Math.round((nowMs - Date.parse(cursor.oldest)) / DAY_MS), n: cursor.windows, detail: cursor });
    const { error } = await sb.from("quality_daily").upsert(q.map((r) => ({ day, source: "scripts/audit-aix-takeuchi-root.ts", ...r })), { onConflict: "day,metric,scope" });
    console.log(error ? `quality_daily: ${error.message}` : `quality_daily に ${q.length}行（${day}）`);
  }

  if (flag("ledger")) {
    const { data: led, error: ledE } = await sb.from("work_items").select("title").like("title", `${LEDGER_HEAD}%`).limit(500);
    if (ledE) { console.log(`台帳を読めない（${ledE.message}）＝足さない（同じ題を2行にしない）`); process.exitCode = 1; return; }
    const have = new Set(((led ?? []) as Array<{ title: string }>).map((r) => r.title.slice(LEDGER_HEAD.length).split("（")[0]));
    const max = ledgerMaxArg(arg("ledger-max", ""));
    const owner = arg("ledger-owner", "").trim() || QUALITY_CHAIN_LEDGER_OWNER;
    // AIX の鍵は同じ鍵の行だけが受け持つ（W 行の往復の型の受け持ちは材料に下げるの口だけ）
    const plan = planLedgerAdds(gT.filter((x) => x.n >= 5 && x.layer !== "staff_only" && x.layer !== "read"), have, max, (h, k) => h.has(k));
    let added = 0;
    for (const g of plan.add) {
      const next = g.layer === "old_data" ? "退役の案の一覧に出す（消さない）→竹内さんの判断" : g.layer === "override" ? "材料に下げる案（既定 off・夜の試験→段上げ）" : g.layer === "material" ? "材料を届ける直し（既定 off）" : "画面・ピッカーの並びの直しの案";
      // 2027-01-01 作業員W1（#2235・竹内さん 01/01「おすすめですすめていって」＝問1 ア・列 work_items.root_keys）: 行の根の鍵＝AIX の根（aix_root の層と型・検出器なら det）
      const rootKeys = rootKeysMerge([], [aixKeyOf(g.layer, g.key)]);
      const { data, error } = await sb.from("work_items").insert({ title: `${LEDGER_HEAD}${g.key}（${g.layer}）`, area: "AIX", origin: "found_gap", stage: "todo", owner, next_step: next, requested_at: new Date().toISOString(), ...(rootKeys.length ? { root_keys: rootKeys } : {}) }).select("id").single();
      if (error) { console.log(`台帳 ${g.key}: ${error.message}`); continue; }
      await sb.from("work_item_events").insert({ item_id: data.id, from_stage: null, to_stage: "todo", actor: "晩の仕事（audit-aix-takeuchi-root）", note: `audit-aix-takeuchi-root の自動の足し（竹内さんの番 ${days}日 ${g.n}件・例 ${g.examples}・持ち主 ${owner}）` });
      added++;
    }
    console.log(`台帳の足し: ${added}・行がある鍵 ${plan.covered.length}・次の晩へ ${plan.deferred.length}${plan.deferred.length ? `（${plan.deferred.map((g) => `${g.key} ${g.n}`).join("・")}）` : ""}（竹内さんの番で5件以上・read と staff_only は除く・1晩 ${max}行まで・持ち主 ${owner}）`);
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
