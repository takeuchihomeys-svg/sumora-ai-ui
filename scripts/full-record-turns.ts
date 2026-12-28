// scripts/full-record-turns.ts — 全部の記録の物差し 段1（台帳 #1682・KB b8746c44・統括役 12/25 0時「作戦の表をめちゃくちゃ優先」KB 0769f158）
//   竹内さんの全部の番（5/30〜・送った文・押した AIX・直した下書き）を1番ずつ並べて exam-cache に書く。読むだけ・LLM 0・費用0・本文は出さない（会話 id は頭8字）
//   番ごと: ①お客様の発言の合図（語の決まり）②その時の駅（apply-route-map・locateAt＝audit-route-progress-takeuchi と同じ当て方）③竹内さんの一手（AIX の種類・手打ちの誘い）
//           ④次の番までの間 ⑤結末（deal_outcomes）と、その時の材料を作り直せるか（穴・材料の欠け）。会話ごと: 一手の並びと結末の1行。場面ごと（takeuchi_records.scene）の数
//           ⑥番の型 routeType と内覧までの日数 daysToViewing（2026-12-25 W2・W1 の頼み3・決まりは scripts/lib/full-record-turns.ts の頭の注）
//   W1 の #1681（作戦の表）がこの出力を読む（読み出しを2回しない）。段2（毎晩ずらして今のブレインに解かせる）は「作り直せる」番から選ぶ
// 出力: <exam-cache>/full-record/turns.jsonl・convs.jsonl・summary.json（と日付つきの写し turns-<日>.jsonl …）
// 2026-12-25 1時 W2（統括役の点検 7つ）: 押した AIX の二重を落とす・追客の番・吹き出し／番／会話の数・場面は答えから作らない・今の値を外して地図に当てる・主の物差しと見込みの欄
//   前の表と比べる: --compare=<前の turns-<日>.jsonl>（同じ番の前と後で悪くなった番・良くなった番を数える＝答え合わせ）
// 実行: npx tsx --env-file=.env.local scripts/full-record-turns.ts [--convs=<頭8字,…>] [--max-conv=N] [--out=<dir>] [--force] [--compare=<path>]
//   全部の会話を読む（会話ごとに messages・AIX・判断・結果・申込の門・お客様の状態の材料）。JST 9〜22時は流さない（--convs の時と --force は流す）
// 2026-12-28 W2（#1941 ⑦・統括役「⑦ のコードは OK…スイッチは既定 off」）: FULL_RECORD_FLOW_LINE=on で流れの線（app/lib/turn-flow-line.ts・申込・成約の記録だけ）の欄
//   flowLine・flowMark を足し、伏せの線（scope）で外した番に場所を付ける（記録の申込の後＝applying／成約の後＝won・まだ申込の前＝地図に当てる）。
//   scope・status・文（turnText）・候補・一致は変えない＝試験・解かせる番・LLM の材料の選びは伏せの線のまま。off は今までと同じ形（欄も読みも足さない）
import { createClient } from "@supabase/supabase-js";
import { mkdirSync, writeFileSync, copyFileSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { fetchAllRows } from "./lib/fetch-all-rows";
import { examCacheRoot } from "./lib/llm-cassette";
import { guideTurnsOf, outOfScopeAtOf, decisionOfDigest, type GMsg } from "./lib/guide-measure";
// 2026-12-25 作業員W2（#1682・統括役の決め1）: 地図の監査の番の数え方の切り替え（ROUTE_PROGRESS_FULL_TURNS・記録だけ・既定 off）
import { routeFullTurnsOn } from "./lib/route-full-turns";
import { routeAgreement } from "./lib/route-progress";
import { locateAt } from "./lib/route-locate-at";
import { fullTurnsOf, customerSignalsOf, aimOfAct, materialGapsAt, daysToViewingOf, daysToViewingBucket, convEndOf, nextMilestoneOf, assignRecords, compressSeq, dedupePressedAix, turnSceneOf, preTurnStateInput, yardOf, forecastFieldsOf, pairedAgreeDiff, unitCountsOf, turnGateMarksOf, turnWindowMarkOf, type FMsg, type DealLite, type PairRow } from "./lib/full-record-turns";
import { loadCustomerStateInput, CUSTOMER_STATE_MESSAGE_LIMIT } from "../app/lib/customer-state-server";
import type { CustomerStateInput, CustomerStateAixRow } from "../app/lib/customer-state";
import { ROUTE_NODES, ROUTE_BRANCHES, type RouteNodeId } from "../app/lib/apply-route-map";
import { currentMapVersion, mapDriftOf, type MapDrift, type MapTurnLike } from "./lib/route-map-version";
import { loadTurnApplicationRecords } from "../app/lib/turn-application-gate-server";
import { turnApplicationReason } from "../app/lib/turn-application-gate";
import { flowLineOn, flowLineRecordsOf, flowLineOf, flowLinePlaceOf, type FlowLine, type FlowMark } from "../app/lib/turn-flow-line";
import { TEST_CONVERSATION_IDS } from "../app/lib/test-conversations";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
const jstDay = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);
const r1 = (x: number) => Math.round(x * 10) / 10;
const inc = (m: Record<string, number>, k: string, v = 1) => { m[k] = (m[k] ?? 0) + v; };

type Rec = { kind: string; said_at: string; scene: string | null; scene_raw: string | null; source_table: string | null; conversation_id: string | null };
type MsgRow = FMsg & { line_message_id: string | null };
type TurnOut = Record<string, unknown> & { conv: string; status: string; scope: string; scene: string | null; signal: string[]; aim: string[]; end: string };

/** 材料の表ごとの最初の行の時刻（その前の番はその材料が無い） */
async function firstDates(): Promise<Record<string, string | null>> {
  const one = async (t: string, col: string, notNull?: string) => {
    let q = sb.from(t).select(col).order(col, { ascending: true }).limit(1);
    if (notNull) q = q.not(notNull, "is", null);
    const { data, error } = await q;
    if (error) throw new Error(`${t}: ${error.message}`);
    return ((data ?? [])[0] as unknown as Record<string, string> | undefined)?.[col] ?? null;
  };
  return {
    "AIX の記録": await one("aix_usage_logs", "created_at"),
    "内覧の記録": await one("viewing_history", "created_at"),
    "送った事実": await one("sent_facts", "sent_at"),
    "送った物件": await one("sent_properties", "sent_at", "conversation_id"),
    "前の判断（ブレインの記録）": await one("brain_decision_logs", "created_at"),
  };
}

async function main() {
  const h = (new Date().getUTCHours() + 9) % 24;
  const CONVS = arg("convs").split(",").map((x) => x.trim()).filter(Boolean);
  if (h >= 9 && h < 22 && !CONVS.length && !argv.includes("--force")) throw new Error("JST 9〜22時は全件を読まない（--convs=<頭8字> で数会話・--force で外す）");
  const t0 = Date.now();
  const skip = new Set<string>(TEST_CONVERSATION_IDS);
  const FLOW_LINE = flowLineOn(); // #1941 ⑦: 既定 off
  if (FLOW_LINE) console.log("流れの線: on（申込・成約の記録で、伏せの線の外の番に場所を付ける・scope と文の扱いは変えない）");
  const fd = await firstDates();
  // 竹内さんの記録（takeuchi_records の3種類）と、竹内さんの通がある会話
  const recsAll = await fetchAllRows<Rec>((a, b) => sb.from("takeuchi_records").select("kind, said_at, scene, scene_raw, source_table, conversation_id").in("kind", ["sent_line", "pressed_aix", "edited_draft"]).is("retired_at", null).order("id").range(a, b), { label: "takeuchi_records" });
  // 2026-12-25 W2（点検 1）: 押した AIX の二重（AIX の送信の2通目以降の aix_unknown）を落としてから番に入れる
  const dd = dedupePressedAix(recsAll);
  const recs = dd.kept;
  let convs: string[];
  if (CONVS.length) {
    convs = [];
    for (const p of CONVS) { const { data } = await sb.from("conversations").select("id").like("id", `${p}%`).limit(1); const id = (data?.[0] as { id?: string } | undefined)?.id; if (id && !skip.has(id)) convs.push(id); }
  } else {
    const tk = await fetchAllRows<{ conversation_id: string }>((a, b) => sb.from("messages").select("conversation_id").eq("sender", "staff").eq("staff_writer", "takeuchi").order("id").range(a, b), { label: "竹内さんの通" });
    convs = [...new Set([...tk.map((r) => r.conversation_id), ...recs.map((r) => r.conversation_id).filter((x): x is string => !!x)])].filter((c) => !skip.has(c));
  }
  const maxConv = Number(arg("max-conv", "0")) || 0;
  if (maxConv > 0) convs = convs.slice(0, maxConv);
  // #1975（2026-12-28 作業員W2・統括役の OK 案 A）: 会話の表（conversations）に行がある会話か＝作りの下見（fill-turn-table-gaps）の no_conv の門と同じ線。
  //   行の無い会話（消えた会話の通が残っている・12/28 の dry で 5/17〜5/21 の7会話）の番は印 convRow=false（流れの物差しで決まりで外す・表には作らない）。主キーで束ねて読む（軽い）
  const convRowIds = new Set<string>();
  for (let i = 0; i < convs.length; i += 100) {
    const { data, error } = await sb.from("conversations").select("id").in("id", convs.slice(i, i + 100));
    if (error) throw new Error(`conversations（会話の行）: ${error.message}`);
    for (const r of (data ?? []) as Array<{ id: string }>) convRowIds.add(r.id);
  }
  const recBy = new Map<string, Rec[]>(); for (const r of recs) if (r.conversation_id) (recBy.get(r.conversation_id) ?? recBy.set(r.conversation_id, []).get(r.conversation_id)!).push(r);
  console.log(`押した AIX の二重を落とした: ${dd.dupTyped}（同じ会話の ±10分に種類つきの行）＋${dd.sameRun}（3分以内の続き）・記録 ${recsAll.length} → ${recs.length}`);
  console.log(`会話 ${convs.length}・竹内さんの記録 ${recs.length}（${Object.entries(recs.reduce((m, r) => (inc(m, r.kind), m), {} as Record<string, number>)).map(([k, v]) => `${k} ${v}`).join("・")}）・材料の最初: ${Object.entries(fd).map(([k, v]) => `${k} ${v ? jstDay(Date.parse(v)) : "—"}`).join("・")}`);

  const turnsOut: TurnOut[] = [];
  const convsOut: Array<Record<string, unknown>> = [];
  const recStatus: Array<{ scene: string; kind: string; status: string }> = [];
  const unitRecs: Array<{ kind: string; conversation_id: string | null }> = []; const unitKeys: Array<string | null> = [];
  let failedConv = 0, unknownWriterTurns = 0, guideTurnsTotal = 0, guideFullTurnsTotal = 0, viewingNoDate = 0;
  const startedAt = Date.now();
  for (let ci = 0; ci < convs.length; ci++) {
    const c = convs[ci];
    if (ci && ci % 25 === 0) console.log(`  … ${ci}/${convs.length}（${Math.round((Date.now() - startedAt) / 1000)}秒）`);
    const [mR, aR, dR, dealR, evR] = await Promise.all([
      fetchAllRows<MsgRow>((a, b) => sb.from("messages").select("sender, text, created_at, staff_writer, staff_writer_confidence, staff_writer_source, is_aix_generated, line_message_id, image_url, image_expires_at").eq("conversation_id", c).order("created_at").range(a, b), { label: "messages" }),
      fetchAllRows<CustomerStateAixRow & { aix_type: string | null; sent_at: string | null; created_at: string }>((a, b) => sb.from("aix_usage_logs").select("aix_type, check_pattern, created_at, sent_at, line_message_id, generated_text, property_names, prop_statuses, estimate_sent, template_name").eq("conversation_id", c).not("sent_at", "is", null).order("created_at").range(a, b), { label: "aix_usage_logs" }),
      fetchAllRows<{ created_at: string; sg: string | null; cp: string | null }>((a, b) => sb.from("brain_decision_logs").select("created_at, sg:digest->>sg, cp:digest->>cp").eq("conversation_id", c).order("created_at").range(a, b), { label: "brain_decision_logs" }),
      sb.from("deal_outcomes").select("viewing_at, viewing_held_at, applied_at, screening_at, won_at, lost_at, result, lost_type").eq("conversation_id", c),
      // #1941 ⑦: 流れの線の記録（on の時だけ読む・申込と成約の出来事）
      FLOW_LINE ? sb.from("outcome_events").select("kind, at").eq("conversation_id", c).in("kind", ["applied", "won"]) : Promise.resolve({ data: [] as Array<{ kind: string | null; at: string | null }>, error: null }),
    ]);
    const msgs = mR, aix = aR;
    const deals = ((dealR.data ?? []) as DealLite[]);
    const flowRec = FLOW_LINE ? flowLineRecordsOf(deals, ((evR as { data?: unknown } | null)?.data ?? []) as Array<{ kind: string | null; at: string | null }>) : null;
    const end = convEndOf(deals);
    const turns = fullTurnsOf(msgs, aix);
    unknownWriterTurns += fullTurnsOf(msgs, aix, { writer: null }).length;
    // 地図の監査（guideTurnsOf）が数える番との差（最初の通が AIX の番を飛ばす）
    const gDs = dR.map((d) => decisionOfDigest(d.created_at, { sg: d.sg, cp: d.cp }));
    const gT = new Set(guideTurnsOf(c, msgs as unknown as GMsg[], aix, gDs, 48, {}).map((x) => x.at));
    guideTurnsTotal += gT.size;
    // 2026-12-25 2時 W2（統括役の決め1「guideTurnsOf を fullTurnsOf に揃える」）: 揃えた後の地図の監査（fullTurns）が数える番（数えないのは判断の記録で申込の駅の番だけのはず）
    const gTF = new Set(guideTurnsOf(c, msgs as unknown as GMsg[], aix, gDs, 48, { fullTurns: true }).map((x) => x.at));
    guideFullTurnsTotal += gTF.size;
    const myRecs = (recBy.get(c) ?? []).sort((a, b) => a.said_at.localeCompare(b.said_at));
    const recTurn = assignRecords(turns, myRecs.map((r) => r.said_at));
    if (!turns.length) { for (const r of myRecs) { recStatus.push({ scene: r.scene ?? "(なし)", kind: r.kind, status: "番に入らない" }); unitRecs.push(r); unitKeys.push(null); } continue; }
    // 申込以降（deal_outcomes の一番早い申込・申込の門・仮抑えの後）は対象外（audit-route-progress-takeuchi と同じ）
    const appliedAts = deals.map((d) => d.applied_at ?? d.screening_at).filter((x): x is string => !!x).map((x) => Date.parse(x)).sort((a, b) => a - b);
    const firstApplied = appliedAts[0] ?? Infinity;
    const outAt = outOfScopeAtOf(msgs as unknown as GMsg[]); const outMs = outAt ? Date.parse(outAt) : Infinity;
    let gateRec: Awaited<ReturnType<typeof loadTurnApplicationRecords>> | null = null;
    try { gateRec = await loadTurnApplicationRecords(sb as never, c); } catch { gateRec = null; }
    let input: CustomerStateInput | null = null;
    try { input = await loadCustomerStateInput(c); } catch { input = null; }
    if (!input) failedConv++;
    else {
      // 番の時点の材料は全部の通・全部の AIX から作る（読み込みの上限 600通・200行の外の古い番も地図に当てる）。上限の外の番は beyondLoader で数える
      // 2026-12-25 W2（点検 4）: 今の値（会話の状態・ブレインの段階 等）は外す＝番の時点の材料だけで地図に当てる
      input = preTurnStateInput({ ...input, messages: msgs.map((m) => ({ sender: m.sender, text: m.text, createdAt: m.created_at, isAix: !!m.is_aix_generated, lineMessageId: m.line_message_id })), aixRows: aix as CustomerStateAixRow[] });
    }
    const rowsHere: TurnOut[] = [];
    for (let k = 0; k < turns.length; k++) {
      const t = turns[k];
      const tAt = Date.parse(t.at);
      // 追客の番は、こちらの通の直前（最後の通がこちら＝本番の lastStaffAtIfStaffLast と同じ形で地図に当てる）。ほかはお客様の連投の最後＋1秒
      const followup = t.joined === "followup";
      const T = followup ? tAt - 1000 : Date.parse(t.lastCustAt) + 1000;
      const jd = (ms: number) => Math.floor((ms + 9 * 3_600_000) / 86_400_000);
      const scope = tAt >= firstApplied || tAt >= outMs || (gateRec && turnApplicationReason(gateRec, t.at)) ? "post_apply" : /greeting_viewing/.test(t.act) && jd(tAt) !== jd(Date.parse(t.lastCustAt)) ? "timed_greeting" : "in";
      let station: RouteNodeId | null = null, branch: string | null = null, mapNext: string[] = [], agree: string | null = null, hole: string | null = null, turnText: string | null = null;
      let routeType: string | null = null, daysToViewing: number | null = null;
      if (scope === "in") {
        if (!input) hole = "会話の材料を読めない";
        else if (t.burstImageLost) hole = "お客様の通が画像だけ（期限切れ・読みの文なし）";
        else {
          try { const r = locateAt(input, T, false, followup ? { lastStaffAt: t.prevOursAt } : {}); station = r.loc.node; branch = r.loc.branch ?? null; mapNext = r.loc.next?.aix ?? []; agree = routeAgreement(r.loc, t.act, t.handInvite); turnText = r.turnText;
            routeType = r.rt ?? null; daysToViewing = daysToViewingOf(r.upcoming?.ymd ?? null, T); if (r.upcoming && !r.upcoming.ymd) viewingNoDate++; }
          catch { hole = "地図に当てられない"; }
        }
      }
      // 2026-12-28 作業員W2（#1941 ⑦・FULL_RECORD_FLOW_LINE・既定 off）: 流れの線。伏せの線（scope）で外した番だけに場所を付ける:
      //   記録の申込の後＝applying／成約の後＝won（印 after）・記録ではまだ申込の前＝地図に当てる（印 between）。付けるのは駅と分かれ道だけで、
      //   文（turnText）・候補・一致・穴・型・内覧までの日数は付けない（scope は post_apply のまま＝試験・解かせる番・材料の選びは今まで通り外す）
      let flowLine: FlowLine | null = null, flowMark: FlowMark | null = null;
      if (flowRec) {
        flowLine = flowLineOf(tAt, flowRec);
        const fp = flowLinePlaceOf(scope, flowLine);
        flowMark = fp.mark;
        if (fp.station) { station = fp.station; branch = null; }
        else if (fp.locate && input && !t.burstImageLost) {
          try { const r = locateAt(input, T, false, followup ? { lastStaffAt: t.prevOursAt } : {}); station = r.loc.node; branch = r.loc.branch ?? null; } catch { station = null; branch = null; }
        }
      }
      const gaps = materialGapsAt(T, fd);
      const idxLast = msgs.findIndex((m) => m.created_at === t.lastCustAt);
      const beyondLoader = idxLast >= 0 && msgs.length - idxLast > CUSTOMER_STATE_MESSAGE_LIMIT;
      const status = scope === "post_apply" ? "対象外:申込以降" : scope === "timed_greeting" ? "対象外:時刻で送った挨拶" : hole ? `穴:${hole}` : gaps.length ? "作り直せる（材料の一部が無い）" : "作り直せる（材料そろう）";
      const mine = myRecs.filter((_, ri) => recTurn[ri] === k);
      const moves = { sent_line: 0, pressed_aix: 0, edited_draft: 0 } as Record<string, number>; for (const r of mine) inc(moves, r.kind);
      // 2026-12-25 W2（点検 3）: 場面は答え（押した AIX の種類）から作らず、お客様の束の文だけから
      const scene = turnSceneOf(t.burstRaw);
      const nextCust = msgs.find((m) => m.sender === "customer" && Date.parse(m.created_at) > tAt);
      const nm = nextMilestoneOf(tAt, end.at);
      rowsHere.push({
        conv: c.slice(0, 8), n: k + 1, at: t.at, writerSrc: t.writerSrc, firstIsAix: t.firstIsAix, joined: t.joined, inGuide: gT.has(t.at), inGuideFull: gTF.has(t.at),
        scope, status, hole, gaps, beyondLoader, scene, moves,
        signal: customerSignalsOf(followup ? t.burstText : (turnText ?? t.burstText), { atMs: T, silentH: t.silentH }), quietH: t.quietH, silentH: t.silentH,
        station, stationName: station ? ROUTE_NODES[station]?.name ?? station : null, branch, branchName: branch ? (ROUTE_BRANCHES as Record<string, { name: string }>)[branch]?.name ?? branch : null, mapNext, agree, routeType, daysToViewing,
        act: t.act, handInvite: t.handInvite, aim: aimOfAct(t.act, t.handInvite),
        nextCustH: nextCust ? r1((Date.parse(nextCust.created_at) - tAt) / 3_600_000) : null, nextTurnH: k + 1 < turns.length ? r1((Date.parse(turns[k + 1].at) - tAt) / 3_600_000) : null,
        next: nm, end: end.end,
        // #1966 ⓪-4（2026-12-28 作業員W2・統括役の OK）: 作り手の門の印（申込の書類の門 docsGate・送信の書き手の札 writerLabel）＝表の作り手と同じ関数（文は持たない）
        ...turnGateMarksOf(msgs, t.at),
        // #1975: 作り手の窓の印（直前の通が送信の前 30日より前＝正本 conductor-turn-vectors）・会話の表に行があるか（下見の no_conv と同じ線）
        ...turnWindowMarkOf(msgs, t.at), convRow: convRowIds.has(c),
        ...(flowRec ? { flowLine, flowMark } : {}), // #1941 ⑦（on の時だけ欄を足す＝off は今までと同じ形）
      });
    }
    myRecs.forEach((r, ri) => { recStatus.push({ scene: r.scene ?? "(なし)", kind: r.kind, status: recTurn[ri] < 0 ? "番に入らない" : rowsHere[recTurn[ri]].status }); unitRecs.push(r); unitKeys.push(recTurn[ri] < 0 ? null : `${c}|${recTurn[ri]}`); });
    turnsOut.push(...rowsHere);
    const inScope = rowsHere.filter((x) => x.scope === "in");
    const sig: Record<string, number> = {}; for (const x of inScope) for (const s of x.signal) inc(sig, s);
    convsOut.push({
      conv: c.slice(0, 8), turns: rowsHere.length, inScope: inScope.length, from: jstDay(Date.parse(turns[0].at)), to: jstDay(Date.parse(turns[turns.length - 1].at)),
      seq: compressSeq(inScope.map((x) => x.aim.join("+"))), stations: compressSeq(inScope.map((x) => String(x.stationName ?? "?"))), signals: sig,
      end: end.end, ledger: end.ledger, lostType: end.lostType, milestones: Object.fromEntries(Object.entries(end.at).map(([k, v]) => [k, v ? jstDay(Date.parse(v)) : null])),
      aixFirst: rowsHere.filter((x) => x.firstIsAix).length, afterOther: rowsHere.filter((x) => x.joined === "after_other").length, followup: rowsHere.filter((x) => x.joined === "followup").length, notInGuide: rowsHere.filter((x) => !x.inGuide).length, holes: rowsHere.filter((x) => String(x.status).startsWith("穴")).length,
    });
  }

  // 集計（本文なし）
  const by = (f: (x: TurnOut) => string | string[]) => { const m: Record<string, number> = {}; for (const x of turnsOut) { const v = f(x); for (const k of Array.isArray(v) ? v : [v]) inc(m, k); } return m; };
  const inS = turnsOut.filter((x) => x.scope === "in");
  if (FLOW_LINE) {
    const post = turnsOut.filter((x) => x.scope === "post_apply"), af = post.filter((x) => x.flowMark === "after"), bt = post.filter((x) => x.flowMark === "between");
    console.log(`流れの線（#1941 ⑦）: 伏せの線の外の番 ${post.length}・記録の申込の後 ${af.length}（applying ${af.filter((x) => x.station === "applying").length}・won ${af.filter((x) => x.station === "won").length}）・まだ申込の前 ${bt.length}（地図に当てた ${bt.filter((x) => !!x.station).length}）・段が分からない ${post.filter((x) => !x.flowMark).length}`);
  }
  // 2026-12-25 W2（点検 2・3）: 場面ごとの数は番と会話で（場面はお客様の束の文から＝答えから作らない）。記録の行の場面（takeuchi_records.scene）は押した AIX の種類から作る行があるので使わない
  const sceneStatus: Record<string, Record<string, number>> = {};
  for (const x of turnsOut) { const s = (sceneStatus[String(x.scene ?? "(なし)")] ??= {}); inc(s, x.status); }
  const sceneConvs: Record<string, number> = {};
  { const m = new Map<string, Set<string>>(); for (const x of inS) { const k = String(x.scene ?? "(なし)"); (m.get(k) ?? m.set(k, new Set()).get(k)!).add(x.conv); } for (const [k, v] of m) sceneConvs[k] = v.size; }
  const units = unitCountsOf(unitRecs, unitKeys);
  const pressedRaw = recsAll.filter((r) => r.kind === "pressed_aix").length;
  const yAll = yardOf(inS.map((x) => x.agree as string | null));
  const byJoined: Record<string, ReturnType<typeof yardOf>> = {}; for (const j of ["first", "after_other", "followup"]) byJoined[j] = yardOf(inS.filter((x) => x.joined === j).map((x) => x.agree as string | null));
  const byMonth: Record<string, ReturnType<typeof yardOf>> = {}; for (const mo of [...new Set(inS.map((x) => jstDay(Date.parse(String(x.at))).slice(0, 7)))].sort()) byMonth[mo] = yardOf(inS.filter((x) => jstDay(Date.parse(String(x.at))).slice(0, 7) === mo).map((x) => x.agree as string | null));
  const days = inS.map((x) => jstDay(Date.parse(String(x.at)))).sort();
  const cmpPath = arg("compare");
  let compare: (ReturnType<typeof pairedAgreeDiff> & { against: string; mapDrift: MapDrift }) | null = null;
  if (cmpPath && existsSync(cmpPath)) {
    const old = readFileSync(cmpPath, "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l) as PairRow & MapTurnLike & { scope?: string }).filter((x) => x.scope === "in");
    // 2026-12-25 W2（地図の版）: 同じ番の駅・分かれ道・候補の食い違い＝語が同じで当て方の関数だけ変わった地図の直しを晩ごとに見る（版の印には出ない変化）
    const now = inS.map((x) => ({ conv: x.conv, at: String(x.at), station: (x.station as string | null) ?? null, branch: (x.branch as string | null) ?? null, mapNext: (x.mapNext as string[] | null) ?? null }));
    compare = { ...pairedAgreeDiff(old, inS.map((x) => ({ conv: x.conv, at: String(x.at), agree: x.agree as string | null }))), against: cmpPath.split(/[\\/]/).pop() ?? cmpPath, mapDrift: mapDriftOf(old, now) };
  }
  const summary = {
    at: new Date().toISOString(), by: "scripts/full-record-turns.ts（作業員W2・#1682 段1）", convs: convs.length, failedConv, turns: turnsOut.length, inScope: inS.length,
    // 2026-12-25 W2（統括役 12時台「地図に版を付けて…版が変わったら表を版ごとに分けて出す」）: 表を作った時の地図の版の印（scripts/lib/route-map-version・語の指紋）
    mapVersion: currentMapVersion(),
    unknownWriterTurns, guideTurnsTotal, notInGuide: turnsOut.filter((x) => !x.inGuide).length,
    // 2026-12-25 2時 W2（決め1）: 揃えた後（fullTurns）の地図の監査が数えない番・その時の切り替えの状態（off＝主はまだ旧の番）
    guideFullTurnsTotal, notInGuideFull: turnsOut.filter((x) => !x.inGuideFull).length, guideFullOn: routeFullTurnsOn(), aixFirst: turnsOut.filter((x) => x.firstIsAix).length, afterOther: turnsOut.filter((x) => x.joined === "after_other").length,
    followup: turnsOut.filter((x) => x.joined === "followup").length,
    dedup: { pressedRecords: pressedRaw, dupTyped: dd.dupTyped, sameRun: dd.sameRun, pressedKept: pressedRaw - dd.dupTyped - dd.sameRun, rule: "messages 由来の aix_unknown は同じ会話の ±10分に種類つきの行があれば落とす・残りは3分以内の続きを1回に" },
    units, inScopeConvs: new Set(inS.map((x) => x.conv)).size,
    // #1966 ⓪-4: 作り手の門の印（対象の番）: 申込の書類の門に当たる番・送信の通が見つからない番・送信の書き手の札
    gateMarks: { docsGate: inS.filter((x) => x.docsGate === true).length, noSend: inS.filter((x) => x.docsGate == null).length, windowOut: inS.filter((x) => x.windowOut === true).length, noConv: inS.filter((x) => x.convRow === false).length, writerLabel: by((x) => (x.scope === "in" ? String(x.writerLabel ?? "（送信なし）") : [])) },
    yardstick: { main: yAll, byJoined, byMonth, note: "主の物差し＝全部の記録の作り直し（合う側 aix_match・promise_match・reply_match・reply_invite・穴は n に入れない・幅は Wilson 95%）。窓つきの数は見張りだけ" },
    forecastFields: forecastFieldsOf(yAll, { fromDay: days[0] ?? "?", toDay: days[days.length - 1] ?? "?" }), forecastCheck: { turnFields: ["nextCustH", "next", "end", "agree"], how: "見込みは同じ番の前と後で答え合わせ（--compare=<前の turns-<日>.jsonl>・悪くなった番の数）" }, compare,
    firstDates: fd, recordsRaw: recsAll.length, records: recs.length, recordsByStatus: recStatus.reduce((m, r) => (inc(m, r.status), m), {} as Record<string, number>), sceneStatus, sceneConvs,
    status: by((x) => x.status), gaps: by((x) => (x.scope !== "in" ? [] : (x.gaps as string[]).length ? (x.gaps as string[]) : ["（欠けなし）"])), beyondLoader: inS.filter((x) => x.beyondLoader).length,
    // 2026-12-25 W2（W1 の頼み3）: 番の型・内覧までの日数（対象の番・地図に当てられた番だけ値がある）
    routeType: by((x) => (x.scope === "in" ? String(x.routeType ?? "（なし）") : [])), daysToViewing: by((x) => (x.scope === "in" ? daysToViewingBucket((x.daysToViewing as number | null) ?? null) : [])), viewingNoDate,
    signal: by((x) => (x.scope === "in" ? x.signal : [])), station: by((x) => (x.scope === "in" ? String(x.stationName ?? "（穴）") : [])), aim: by((x) => (x.scope === "in" ? x.aim : [])),
    agree: by((x) => (x.scope === "in" ? String(x.agree ?? "（穴）") : [])), endConv: convsOut.reduce<Record<string, number>>((m, x) => (inc(m, String(x.end)), m), {}), // 2026-12-25 統括役（合流の tsc）: 型を先に渡す＝m が Record<string, unknown> にならない
    seconds: Math.round((Date.now() - t0) / 1000),
  };
  const dir = arg("out") || join(examCacheRoot(), "full-record");
  mkdirSync(dir, { recursive: true });
  const day = jstDay(Date.now()).replace(/-/g, "");
  const files: Array<[string, string]> = [["turns", turnsOut.map((x) => JSON.stringify(x)).join("\n") + "\n"], ["convs", convsOut.map((x) => JSON.stringify(x)).join("\n") + "\n"], ["summary", JSON.stringify(summary, null, 1)]];
  for (const [name, body] of files) {
    const ext = name === "summary" ? "json" : "jsonl";
    writeFileSync(join(dir, `${name}-${day}.${ext}`), body);
    if (!CONVS.length && !maxConv) copyFileSync(join(dir, `${name}-${day}.${ext}`), join(dir, `${name}.${ext}`));
  }
  const top = (m: Record<string, number>, n = 12) => Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${k} ${v}`).join("・");
  console.log(`\n■ 竹内さんの番 ${summary.turns}（会話 ${summary.convs}・読めない会話 ${failedConv}）・対象 ${summary.inScope}・書き手の分からない番 ${unknownWriterTurns}`);
  console.log(`  最初の通が AIX の番 ${summary.aixFirst}・従業員が先に返した並びで竹内さんが続けた番 ${summary.afterOther}・追客の番 ${summary.followup}・地図の監査（guideTurnsOf）が数えない番 ${summary.notInGuide}（guideTurnsOf の番 ${guideTurnsTotal}）`);
  console.log(`  揃えた後の地図の監査（fullTurns）が数えない番 ${summary.notInGuideFull}（fullTurns の番 ${guideFullTurnsTotal}）・切り替え ROUTE_PROGRESS_FULL_TURNS ${summary.guideFullOn ? "on（主は新の番）" : "off（記録だけ・主はまだ旧の番）"}`);
  console.log(`  押した AIX の二重: 行 ${pressedRaw} のうち落とした ${dd.dupTyped + dd.sameRun}（±10分に種類つき ${dd.dupTyped}・3分以内の続き ${dd.sameRun}）`);
  console.log(`  作り手の門の印（対象の番・#1966 ⓪-4）: 申込の書類の門 ${summary.gateMarks.docsGate}・送信の書き手の札 ${top(summary.gateMarks.writerLabel)}・送信の通が見つからない ${summary.gateMarks.noSend}・作り手の窓の外 ${summary.gateMarks.windowOut}・会話の表に行が無い ${summary.gateMarks.noConv}（#1975）`);
  console.log(`  吹き出し・番・会話: ${Object.entries(units).map(([k, v]) => `${k} 行 ${v.records}・番 ${v.turns}・会話 ${v.convs}（番に入らない ${v.outside}）`).join("／")}`);
  const yl = (y: ReturnType<typeof yardOf>) => y.pct == null ? "—" : `${y.k}/${y.n}＝${y.pct}%（${y.lo}〜${y.hi}・±${y.halfPt}）`;
  console.log(`  主の物差し（全部の記録・地図の次の一手と竹内さんの合う側）: ${yl(yAll)}・最初 ${yl(byJoined.first)}・従業員の後 ${yl(byJoined.after_other)}・追客 ${yl(byJoined.followup)}`);
  console.log(`    月ごと: ${Object.entries(byMonth).map(([k, v]) => `${k} ${v.pct ?? "—"}%（n ${v.n}）`).join("・")}`);
  if (compare) console.log(`  前の表（${compare.against}）との答え合わせ: 同じ番 ${compare.both}・良くなった ${compare.better}・悪くなった ${compare.worse}（前だけ ${compare.onlyBefore}・後だけ ${compare.onlyAfter}）`);
  const md = compare?.mapDrift;
  console.log(`  地図の版 ${summary.mapVersion}（表に印を押した・比べと当てはめの輪は表の版ごとに数える）${md ? `・前の表と同じ番 ${md.common} のうち地図の当て方が変わった番 ${md.changed}（駅 ${md.station}・分かれ道 ${md.branch}・候補 ${md.next}${md.moves.length ? `・${md.moves.map((x) => `${x.move} ${x.n}`).join("・")}` : ""}）` : ""}`);
  console.log(`  状態: ${top(summary.status)}`);
  console.log(`  材料の欠け（対象の番）: ${top(summary.gaps)}・今の読み込み（新しい ${CUSTOMER_STATE_MESSAGE_LIMIT}通）の外 ${summary.beyondLoader}`);
  console.log(`  記録 ${recs.length} の行き先: ${top(summary.recordsByStatus)}`);
  for (const [s, m] of Object.entries(sceneStatus).sort((a, b) => Object.values(b[1]).reduce((x, y) => x + y, 0) - Object.values(a[1]).reduce((x, y) => x + y, 0))) console.log(`    場面 ${s}: ${top(m, 8)}`);
  console.log(`  ①合図: ${top(summary.signal)}`);
  console.log(`  ⑥番の型: ${top(summary.routeType, 24)}`);
  console.log(`  ⑥内覧までの日数: ${top(summary.daysToViewing)}・これからの内覧はあるが日が分からない番 ${viewingNoDate}`);
  console.log(`  ②駅: ${top(summary.station, 16)}`);
  console.log(`  ③めがけた所: ${top(summary.aim)}`);
  console.log(`  地図の次の一手 vs 竹内さん: ${top(summary.agree)}`);
  console.log(`  ⑤結末（会話）: ${top(summary.endConv)}`);
  console.log(`\n書いた: ${dir}（turns・convs・summary${CONVS.length || maxConv ? "・試しの回なので日付つきだけ" : ""}）・${summary.seconds}秒`);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
