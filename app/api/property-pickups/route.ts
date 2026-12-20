// GET /api/property-pickups?days=30
// 「売上サポ」のピックアップ: お客様ごとに、ブレインの判断（batch）とスタッフの発言（送った・見送り・メモ）を時系列で返す。
// 画面は LINE の一覧と同じ形（お客様の行 → タップで会話風。左＝ブレイン、右＝スタッフ）。
// 2026-09-24 竹内「紐づいているお客さんで LINE のチャット一覧のような UI。判断したのが会話風に送られる形。DeepSeek 側は左・スタッフは右」
import { chooseDetailRowIds, type LightPickupRow } from "@/app/lib/pickup-detail-window";
import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/app/lib/supabase-server";
import { toPickupHandoffItem } from "@/app/lib/property-pickups";
import { orderByRequestedIds } from "@/app/lib/sent-image-order";
import { waitUntil } from "@vercel/functions";
import { reactionsLinkEnabled, reactionRowAdjust } from "@/app/lib/reaction-negatives";
import { propKeyOf } from "@/app/lib/reaction-negatives-server";
import { floorFromRoom } from "@/app/lib/listing-equipment";
import { pickCustomerBest, bestBasisFor, bestRuleTag, customerImageNeed, type BestCandidateRow } from "@/app/lib/pickup-best";
import { starRankMode, type StarSituation } from "@/app/lib/recommend-star-rank";
import { starSituationFromConditions, STAR_SITUATION_COLUMNS } from "@/app/lib/star-rank-pickup";
import { COMPLETE_BEST_WINDOW_HOURS } from "@/app/lib/pickup-complete";
import { claimIdleComplete } from "@/app/lib/pickup-complete-server";
import { sortForReview, sentBeforeIds, type SentHistLite } from "@/app/lib/pickup-review-order";
import { pickSaveImageUrl } from "@/app/lib/pickup-image-url";
import { pickupListOrderAt, pickupOrderAnalyzedFirstEnabled } from "@/app/lib/pickup-list-order";
import { readRowsUpTo } from "@/app/lib/read-all-rows";
import { withPickupRetention } from "@/app/lib/pickup-retention";
import { loadConditionSummary } from "@/app/lib/condition-summary-server";
import { groupPickupRounds } from "@/app/lib/pickup-card-view";
import { listingAdStamp, listingRoomText, nameWithRoom } from "@/app/lib/pickup-listing-text";
// 2026-09-28 竹内「審査中と出ているのは物件ピックアップのチェックに入れない」「新規のお客さんは AD の高い物件を優先」（純関数）
import { pickupDealStatus } from "@/app/lib/listing-deal-status";
import { firstProposalSentAt, lastProposalSentAt, type SentLite as ProposalSentLite } from "@/app/lib/pickup-ad-priority";
import { dropDiscountFromRow, isDiscountCompareCode, parsePropertyFacts } from "@/app/lib/property-brain";
import { widenChainNotes, type ChainCommandLite, type PickupLite } from "@/app/lib/search-widen-chain";
import { WEB_BRAIN_SOURCE } from "@/app/lib/web-brain-search";
import { summarizeNewArrivals, newArrivalLine, NEW_ARRIVAL_WINDOW_HOURS, type NewArrivalRow, type NewArrivalSummary, type SentBuilding } from "@/app/lib/new-arrivals";

export const dynamic = "force-dynamic";
// 2026-09-25 反証: 詳細を開いた時の10分の自動まとめは、自動の読み取り（最長 約200秒で新しい物件を始めない）を waitUntil で後ろに回す。
//   関数の上限が短いと読み取りの途中で切れ、まとめが running のまま 15分後の Cron のやり直しまで残る → complete と同じ 300秒
export const maxDuration = 300;
// 2026-10-29 竹内「AIX ツールから物件ひらくときこんなに重いのか」: DB（Supabase）はシンガポール（ap-southeast-1）。
//   画面からの読みは大阪（kix1）で動き、1回の詳細で DB を8回ほど往復していた → この口だけ DB の隣（sin1）で動かす
export const preferredRegion = "sin1";

type Row = {
  id: number; created_at: string; batch_id: string; property_customer_id: string | null; conversation_id: string | null;
  customer_name: string | null; site: string | null; rank: number; property_name: string; room_no: string | null;
  summary_text: string; pdf_url: string | null; pdf_blob_url: string | null; pdf_has_text: boolean;
  verdict: string | null; score: number | null; reasons_ja: string[] | null; reason_codes?: string[] | null; ad_yen: number | null; profit_yen: number | null;
  recommended: number; status: string; sent_at: string | null;
  page_image_url: string | null; agent_image_url: string | null; trim_image_url: string | null; image_lines: string[] | null; image_facts: Record<string, boolean | null> | null;
  image_analysis: Record<string, unknown> | null;
  /** 2026-09-27 案A: その回をメモの上書きで判定した印（search-override.ts の PickupSearchOverride）。無い行＝登録の条件 */
  search_override?: Record<string, unknown> | null;
  /** 2026-09-27 その回を見つけた検索の種類（pinpoint｜widen・無い行＝分からない） */
  search_mode?: string | null;
  /** 2026-09-24 資料の設備欄 × お客様の条件の照合（pickup-equipment.ts の PickupEquipment） */
  equipment?: Record<string, unknown> | null;
  /** 2026-09-25 資料の表の募集の条件と希望の照合（pickup-terms.ts の PickupTerms） */
  terms?: Record<string, unknown> | null;
  /** 2026-09-25 物件の場所と希望のエリア・通勤の照合（area-want.ts の PickupLocation） */
  location?: Record<string, unknown> | null;
  /** 2026-09-25 画像・資料を消した時刻（/api/cron/pickup-retention） */
  expired_at?: string | null;
};
type Note = { id: number; created_at: string; property_customer_id: string; batch_id: string | null; text: string; author: string | null };

export async function GET(req: NextRequest) {
  // ?ids=1,2,3 → AIX【物件ピックアップした】に渡す画像（お客様に送る1ページ目だけ。元付＝agent_image_url は返さない）
  //   2026-09-24 竹内「AIX で送るにして、押したら AIX の物件ピックアップに選択した画像がセットされた状態に」
  const idsParam = req.nextUrl.searchParams.get("ids");
  if (idsParam) {
    const ids = idsParam.split(",").map((s) => Number(s)).filter((n) => Number.isFinite(n)).slice(0, 10);
    //   2026-09-24 夜: 説明文（summary_text＝AD・🌟 入り）は返さない（AIX の入力欄に流れる入口を作らない・お客様に届く道を塞ぐ）
    const { data, error } = await supabase.from("property_pickups").select("id, created_at, expired_at, rank, property_name, room_no, conversation_id, trim_image_url, page_image_url").in("id", ids);
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    // 2026-09-25 保存期間（届いてから 72時間）が切れた物件は画像を渡さない（image_url: null・AIX には載らない）
    const nowMs = Date.now();
    // 2026-10-01 竹内「送った資料の1枚目が一番オススメの物件にする形 1枚目の👑」: 頼まれた ids の順（売上サポの画面の並び＝👑 が先頭・次に点の順）で返す。
    //   旧は rank（拡張の検索順）で並べ直していて、1枚目が 👑 でない回があった（sent-image-order.ts の説明）。
    //   送った印の記録（pickup-sent-plan）は rank 順で URL と結ぶので、画面が URL を rank 順に並べ直して渡す（imageUrlsInRankOrder）
    const items = orderByRequestedIds((data ?? []) as Array<{ id: number; created_at: string; expired_at: string | null; rank: number; property_name: string; room_no: string | null; conversation_id: string | null; trim_image_url: string | null; page_image_url: string | null }>, ids)
      .map((r) => toPickupHandoffItem(withPickupRetention(r, nowMs)));
    return NextResponse.json({ ok: true, items });
  }
  // 2026-10-18 竹内さん 10/16「物件ピックアップの画像を、売上サポの物件一覧から選んで足せるようにする（1通目で束がそろわない時の入口）」:
  //   ?view=handoff&conv=<会話> → その会話の売上サポの物件（保存期間の内・画像のある物だけ・新しい回から）を ids と同じ形で返す（説明文・AD は返さない）
  if (req.nextUrl.searchParams.get("view") === "handoff") {
    const conv = req.nextUrl.searchParams.get("conv");
    if (!conv) return NextResponse.json({ ok: false, error: "conv が要ります" }, { status: 400 });
    const sinceH = new Date(Date.now() - 7 * 86400_000).toISOString();
    const { data, error } = await supabase.from("property_pickups").select("id, created_at, expired_at, rank, property_name, room_no, conversation_id, trim_image_url, page_image_url, sent_at")
      .eq("conversation_id", conv).gte("created_at", sinceH).order("created_at", { ascending: false }).order("rank", { ascending: true }).limit(40);
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    const nowMs = Date.now();
    const items = ((data ?? []) as Array<{ id: number; created_at: string; expired_at: string | null; rank: number; property_name: string; room_no: string | null; conversation_id: string | null; trim_image_url: string | null; page_image_url: string | null; sent_at: string | null }>)
      .map((r) => ({ ...toPickupHandoffItem(withPickupRetention(r, nowMs)), created_at: r.created_at, sent_at: r.sent_at }))
      .filter((it) => !!it.image_url);
    return NextResponse.json({ ok: true, items });
  }
  const days = Math.min(90, Math.max(1, Number(req.nextUrl.searchParams.get("days") ?? "30")));
  const since = new Date(Date.now() - days * 86400_000).toISOString();

  // 2026-09-24 竹内「開くとき重いのは画像を全部読み取っているから。お客さんの詳細を開いた時に読み込まれるように。全て読み込むと重い」:
  //   一覧（view=list）は行の要約だけ（画像・本文・分析は返さない）。詳細（view=detail）は開いたお客様1人分・直近 N 回分だけ
  const view = req.nextUrl.searchParams.get("view");
  if (view === "list") return NextResponse.json(await buildList(since));
  if (view === "detail") {
    const pcid = req.nextUrl.searchParams.get("pcid");
    const conv = req.nextUrl.searchParams.get("conv");
    const nBatches = Math.min(30, Math.max(1, Number(req.nextUrl.searchParams.get("batches") ?? "3")));
    // 2026-10-06 ⑫ 竹内「詳細で開くときは24時間以内に限定して最初読み取る」: hours があれば直近 hours 時間の回だけ重い列を読む（pickup-detail-window）
    const hoursRaw = Number(req.nextUrl.searchParams.get("hours") ?? "");
    const hours = Number.isFinite(hoursRaw) && hoursRaw > 0 ? Math.min(24 * 30, hoursRaw) : null;
    if (!pcid && !conv) return NextResponse.json({ ok: false, error: "pcid か conv が要ります" }, { status: 400 });
    // 2026-11-21 作業員K2（台帳 #476・PICKUP_REJUDGE_ON_COND=on の時だけ・既定 off）: お客様の条件（設備の希望）が判定の後に変わっていたら、
    //   送る前の候補だけ設備の照合を付け直してから詳細を返す（app/lib/pickup-rejudge-equipment.ts・決定論・送った行は触らない）
    if (pcid) {
      const rj = await import("@/app/lib/pickup-rejudge-equipment");
      // 2026-11-21: カウンターキッチンの画像の読みを受ける時（COUNTER_KITCHEN_IMAGE_JUDGE=on）も同じ付け直しを通す
      const ckj = await import("@/app/lib/counter-kitchen-image-judge");
      if (rj.pickupRejudgeOn() || ckj.counterKitchenImageJudgeOn()) await rj.rejudgePendingEquipment(supabase, pcid);
    }
    // 2026-12-08 作業員A（統括役・C の点検の穴）: 1人の詳細はその会話の入れ物で作る（PROPERTY_CONDITION_TIERS 等の段がその会話で効く）。
    //   会話が分からない時（pcid だけ）は今まで通り env だけ。表の読みは 300ms で打ち切り
    const { withConversationStage } = await import("@/app/lib/staged-conv-server");
    // 2026-12-16 作業員W4（竹内さん「たまにお客さん紐づけなしとエラー」）: 画面は pcid と一緒に一覧の会話 id も送る（convHint）。
    //   段の入れ物は今まで通り pcid が無い時だけ conv で作る（pcid の詳細の判定の動きは変えない）
    const convHint = pcid && conv && /^[0-9a-f-]{36}$/i.test(conv) ? conv : null;
    return NextResponse.json(await withConversationStage(pcid ? null : conv, () => buildDetail(pcid, pcid ? null : conv, nBatches, hours, convHint)));
  }

  const [{ data, error }, notesRes] = await Promise.all([
    supabase.from("property_pickups")
      .select("id, created_at, batch_id, property_customer_id, conversation_id, customer_name, site, rank, property_name, room_no, summary_text, pdf_url, pdf_blob_url, pdf_has_text, verdict, score, reasons_ja, ad_yen, profit_yen, recommended, status, sent_at, page_image_url, agent_image_url, trim_image_url, image_lines, image_facts, image_analysis, equipment, terms, expired_at")
      .gte("created_at", since).order("created_at", { ascending: false }).order("rank", { ascending: true }).limit(3000),
    supabase.from("property_pickup_notes").select("id, created_at, property_customer_id, batch_id, text, author").gte("created_at", since).order("created_at", { ascending: true }).limit(2000),
  ]);
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  const nowMs = Date.now();
  const rows = ((data ?? []) as Row[]).map((r) => withPickupRetention(r, nowMs));
  const notes = (notesRes.data ?? []) as Note[];

  type Batch = { batch_id: string; created_at: string; site: string | null; conversation_id: string | null; items: Row[] };
  type Customer = { key: string; property_customer_id: string | null; conversation_id: string | null; customer_name: string | null; batches: Batch[]; notes: Note[]; pending: number; last_at: string };
  const customers = new Map<string, Customer>();
  const batchIndex = new Map<string, Batch>();
  for (const r of rows) {
    const key = r.property_customer_id ?? `conv:${r.conversation_id ?? r.batch_id}`;
    const c = customers.get(key) ?? { key, property_customer_id: r.property_customer_id, conversation_id: r.conversation_id, customer_name: r.customer_name, batches: [], notes: [], pending: 0, last_at: r.created_at };
    if (!c.conversation_id && r.conversation_id) c.conversation_id = r.conversation_id;
    let b = batchIndex.get(r.batch_id);
    if (!b) { b = { batch_id: r.batch_id, created_at: r.created_at, site: r.site, conversation_id: r.conversation_id, items: [] }; batchIndex.set(r.batch_id, b); c.batches.push(b); }
    b.items.push(r);
    if (r.status === "pending") c.pending++;
    if (r.created_at > c.last_at) c.last_at = r.created_at;
    if (r.sent_at && r.sent_at > c.last_at) c.last_at = r.sent_at;
    customers.set(key, c);
  }
  for (const n of notes) {
    const c = customers.get(n.property_customer_id);
    if (!c) continue;
    c.notes.push(n);
    if (n.created_at > c.last_at) c.last_at = n.created_at;
  }
  // 2026-09-24 竹内「順番も LINE と同じに連動させる。一覧は LINE と同じ UI（アイコンも付ける）」:
  //   紐付いている LINE の会話（アイコン・アカウント・最終更新）を付けて、LINE の一覧と同じ順（updated_at 降順）に並べる
  const convIds = [...new Set([...customers.values()].map((c) => c.conversation_id).filter((v): v is string => !!v))];
  type ConvLite = { id: string; profile_image_url: string | null; updated_at: string | null; account: string | null; status: string | null; last_sender: string | null };
  const convMap = new Map<string, ConvLite>();
  if (convIds.length > 0) {
    const { data: convs } = await supabase.from("conversations").select("id, profile_image_url, updated_at, account, status, last_sender").in("id", convIds);
    for (const cv of (convs ?? []) as ConvLite[]) convMap.set(cv.id, cv);
  }
  const list = [...customers.values()]
    .map((c) => {
      const cv = c.conversation_id ? convMap.get(c.conversation_id) ?? null : null;
      const lastPickupAt = c.batches.map((b) => b.created_at).sort().slice(-1)[0] ?? c.last_at;
      return {
        ...c,
        batches: c.batches.map((b) => ({ ...b, items: b.items.sort((a, z) => a.rank - z.rank) })).sort((a, z) => a.created_at.localeCompare(z.created_at)),
        line: cv ? { profile_image_url: cv.profile_image_url, updated_at: cv.updated_at, account: cv.account, status: cv.status, last_sender: cv.last_sender } : null,
        last_pickup_at: lastPickupAt,
        // LINE の一覧の並び＝会話の updated_at。紐付いていなければピックアップの時刻
        // 2026-10-28 PICKUP_ORDER_ANALYZED_FIRST=on: 解析（ピックアップの回）の方が新しければその時刻で上へ（pickup-list-order）
        order_at: pickupListOrderAt({ convUpdatedAt: cv?.updated_at ?? null, lastPickupAt, fallback: c.last_at }, pickupOrderAnalyzedFirstEnabled()),
      };
    })
    .sort((a, z) => z.order_at.localeCompare(a.order_at));
  return NextResponse.json({ ok: true, customers: list });
}

// ── 一覧（軽い要約） ─────────────────────────────────────────────────────────────
// 2026-09-24 竹内「ここに一覧が出るように、開くと履歴が見れる。並びは LINE の一覧と連動」:
//   ピックアップのあるお客様に加えて、直近にお客様へ物件を送った（sent_properties・delivery=customer）お客様も並べる。
//   並びは LINE の一覧と同じ＝会話の updated_at 降順
type SentLite = { conversation_id: string | null; property_customer_id: string | null; channel: string | null; delivery: string | null; source: string | null; sent_at: string | null; property_name?: string | null; room_no?: string | null };
/** 2026-10-06 ⑫ PostgREST の1回の上限（max_rows 1000）を越えて読む（最大 max 行）。最初の失敗はそのまま返す */
async function readAllPages<T>(mk: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>, max = 6000): Promise<{ data: T[]; error: { message: string } | null }> {
  const out: T[] = [];
  for (let from = 0; from < max; from += 1000) {
    const { data, error } = await mk(from, Math.min(from + 999, max - 1));
    if (error) return { data: out, error };
    if (!data?.length) break;
    out.push(...data);
    if (data.length < 1000) break;
  }
  return { data: out, error: null };
}

async function buildList(since: string) {
  const nowMs = Date.now();
  // 2026-10-29 段ごとの時間をログに（property-pickups:list-ms）
  const ms: Record<string, number> = {}; const mark = (k: string) => { ms[k] = Date.now() - nowMs; };
  const [pk, sp, roundOf, na] = await Promise.all([
    // 2026-09-27 一覧の 👑 も詳細と同じ1本の並び（判定の点 → 画像の点）: 画像で分析の点だけ JSON から引く（分析の全文は返さない）・号室も
    // 2026-10-06 ⑫: 旧は limit(3000) でも DB の max_rows で 1000行（30日 2,528行のうち新しい側だけ）しか来ていなかった → 1000行ずつ読む（readAllPages）
    readAllPages((a, b) => supabase.from("property_pickups").select("id, created_at, batch_id, property_customer_id, conversation_id, customer_name, rank, property_name, room_no, recommended, status, sent_at, score, verdict, reason_codes, search_override, ad_yen, eq_facts:equipment->facts, eq_match:equipment->match, eq_floor:equipment->floor, tm_age:terms->buildingAge, tm_dep:terms->deposit, tm_key:terms->keyMoney, tm_area:terms->evidence->>area, ia_match:image_analysis->match, ia_raw:image_analysis->match_raw, ia_ok:image_analysis->ok_count, ia_review:image_analysis->review->>status, ia_wants:image_analysis->wants, ia_checks:image_analysis->checks")
      .gte("created_at", since).order("created_at", { ascending: false }).order("id", { ascending: false }).range(a, b)),
    readAllPages((a, b) => supabase.from("sent_properties").select("conversation_id, property_customer_id, channel, delivery, source, sent_at, property_name, room_no")
      .gte("sent_at", since).not("conversation_id", "is", null).or("delivery.eq.customer,and(delivery.is.null,source.neq.line_group)").order("sent_at", { ascending: false }).order("id", { ascending: false }).range(a, b)),
    readRoundIds({ since }),
    readNewArrivalCandidates(nowMs),
  ]);
  mark("main");
  if (pk.error) return { ok: false, error: pk.error.message };
  type L = {
    key: string; property_customer_id: string | null; conversation_id: string | null; customer_name: string | null;
    pending: number; last_pickup_at: string | null; batch_count: number; last_batch: { batch_id: string; count: number; rec_name: string | null } | null;
    sent: { pickup: number; recommendation: number; other: number; last_at: string | null };
  };
  const byKey = new Map<string, L>();
  const convToKey = new Map<string, string>();
  const sentNamesByKey = new Map<string, SentBuilding[]>();
  // 2026-09-25 竹内「まとめられていない」: 一覧の「🧠 N件」も、短い間に届いた回（リアプロ・itandi）をまとめた1回分で数える
  // 2026-09-25 一覧の「🧠 N件・👑名前」: 一番オススメは DeepSeek の🌟★ ではなく 👑（まとめの best_id → 無ければ判定の点の1位・同点は🌟）
  type BestLite = { id: number; created_at: string; batch_id: string; rank: number; status: string; recommended: number; property_name: string; room_no?: string | null; score: number | null; verdict: string | null; search_override?: unknown;
    reason_codes?: string[] | null;
    ad_yen?: number | null; equipment?: BestCandidateRow["equipment"]; terms?: BestCandidateRow["terms"];
    image_analysis?: { match?: unknown; match_raw?: unknown; ok_count?: unknown; review?: { status?: unknown }; wants?: unknown; checks?: unknown } | null };
  type BestLiteDb = BestLite & { eq_facts?: unknown; eq_match?: unknown; eq_floor?: unknown; tm_age?: unknown; tm_dep?: unknown; tm_key?: unknown; tm_area?: unknown; ia_match?: unknown; ia_raw?: unknown; ia_ok?: unknown; ia_review?: unknown; ia_wants?: unknown; ia_checks?: unknown };
  type BatchSum = { batch_id: string; created_at: string; site: string | null; round_id: string | null; count: number; rows: BestLite[] };
  const batchesSeen = new Map<string, Map<string, BatchSum>>();
  // 2026-09-27 付け直し（backfill-drop-discount-codes --apply）の前の行も、割引と AD の比べの札を外した点・判定で 👑 を決める（詳細と同じ）。
  //   札のある行だけ説明文（AD の月数を読むため）を別に読む
  type ListDb = BestLiteDb & { property_customer_id: string | null; conversation_id: string | null; customer_name: string | null; reason_codes?: string[] | null };
  const listRows = (pk.data ?? []) as ListDb[];
  const discIds = listRows.filter((r) => (r.reason_codes ?? []).some(isDiscountCompareCode)).map((r) => r.id);
  const summaryOf = new Map<number, string | null>();
  for (let i = 0; i < discIds.length; i += 200) {
    const { data: st, error: stErr } = await supabase.from("property_pickups").select("id, summary_text").in("id", discIds.slice(i, i + 200));
    if (stErr) break;
    for (const t of (st ?? []) as Array<{ id: number; summary_text: string | null }>) summaryOf.set(t.id, t.summary_text);
  }
  // 2026-09-29 お客様ごとのこだわりの倍率（判定に渡した物と同じ・表が空なら null＝今まで通り）。お客様ごとに1回だけ引く
  const { prefWeightForCustomer } = await import("@/app/lib/customer-pref-learning-server");
  const prefWOf = new Map<string, ((code: string) => number) | null>();
  for (const pcId of new Set(listRows.filter((r) => (r.reason_codes ?? []).some(isDiscountCompareCode)).map((r) => r.property_customer_id).filter((x): x is string => !!x))) prefWOf.set(pcId, await prefWeightForCustomer(supabase, pcId));
  mark("pref");
  for (const rx of listRows) {
    const d = (rx.reason_codes ?? []).some(isDiscountCompareCode) ? dropDiscountFromRow({ ...rx, summary_text: summaryOf.get(rx.id) ?? "" }, rx.property_customer_id ? prefWOf.get(rx.property_customer_id) ?? null : null) : null;
    // 2026-09-27 版 b: 👑 は合計（判定の点＋画像の加点）。加点は判定の札と画像の希望・答えから（pickup-image-bonus・詳細と同じ）
    const r0 = d ? { ...rx, score: d.score, verdict: d.verdict, reason_codes: d.reason_codes } : rx;
    const { ia_match, ia_raw, ia_ok, ia_review, ia_wants, ia_checks, eq_facts, eq_match, eq_floor, tm_age, tm_dep, tm_key, tm_area, ...rest } = r0;
    // 2026-10-06 🌟の並べ方（合い方）の材料: 設備欄（構造・設備の数・希望の設備）・築年・広さ（資料の表の根拠）。説明文は読める行だけ（summaryOf）
    const star = {
      equipment: eq_facts || eq_match ? { facts: (eq_facts ?? null) as NonNullable<BestCandidateRow["equipment"]>["facts"], match: (Array.isArray(eq_match) ? eq_match : null) as NonNullable<BestCandidateRow["equipment"]>["match"], floor: typeof eq_floor === "number" ? eq_floor : null } : null,
      terms: { buildingAge: typeof tm_age === "number" ? tm_age : null, deposit: typeof tm_dep === "number" ? tm_dep : null, keyMoney: typeof tm_key === "number" ? tm_key : null, evidence: { area: typeof tm_area === "string" ? tm_area : null } },
      summary_text: summaryOf.get(rx.id) ?? null,
    };
    const r = { ...rest, ...star, image_analysis: ia_match === undefined && ia_review === undefined ? null : { match: ia_match, match_raw: ia_raw, ok_count: ia_ok, review: ia_review ? { status: ia_review } : undefined, wants: ia_wants, checks: ia_checks } };
    const key = r.property_customer_id ?? `conv:${r.conversation_id ?? r.batch_id}`;
    const c = byKey.get(key) ?? { key, property_customer_id: r.property_customer_id, conversation_id: r.conversation_id, customer_name: r.customer_name, pending: 0, last_pickup_at: null, batch_count: 0, last_batch: null, sent: { pickup: 0, recommendation: 0, other: 0, last_at: null } };
    if (!c.conversation_id && r.conversation_id) c.conversation_id = r.conversation_id;
    if (r.status === "pending") c.pending++;
    if (!c.last_pickup_at || r.created_at > c.last_pickup_at) c.last_pickup_at = r.created_at;
    const seen = batchesSeen.get(key) ?? new Map<string, BatchSum>();
    const bs = seen.get(r.batch_id) ?? { batch_id: r.batch_id, created_at: r.created_at, site: null, round_id: roundOf.get(r.batch_id) ?? null, count: 0, rows: [] };
    bs.count++;
    if (r.created_at < bs.created_at) bs.created_at = r.created_at;
    bs.rows.push(r);
    seen.set(r.batch_id, bs);
    batchesSeen.set(key, seen);
    byKey.set(key, c);
    if (c.conversation_id) convToKey.set(c.conversation_id, key);
  }
  const lastRounds: Array<{ c: L; key: string; round_id: string | null; rows: BestLite[] }> = [];
  for (const [key, seen] of batchesSeen) {
    const c = byKey.get(key);
    if (!c) continue;
    const rounds = groupPickupRounds([...seen.values()]);
    c.batch_count = rounds.length;
    const last = rounds[rounds.length - 1];
    if (last) {
      c.last_batch = { batch_id: last.key, count: last.batches.reduce((n, b) => n + b.count, 0), rec_name: null };
      lastRounds.push({ c, key: last.key, round_id: last.round_id, rows: last.batches.flatMap((b) => b.rows) });
    }
  }
  // まとめてある回は best_id（画面の 👑 と同じ決まり）。無い回・読めない時・前の決まりのまとめは判定の点の1位（外す候補は除く・同点は画像の点）
  // 2026-10-06 竹内さん（A）: 👑 は🌟の並べ方（合い方が主軸）。STAR_RANK_MODE=off で今までの決め方
  const listStarMode = starRankMode(process.env.STAR_RANK_MODE);
  const gids = [...new Set(lastRounds.map((x) => x.round_id).filter((v): v is string => !!v))];
  const bestOf = new Map<string, number>();
  for (let i = 0; i < gids.length; i += 200) {
    const { data } = await supabase.from("property_pickup_completions").select("group_id, best_id, rule:result->>basis_rule").in("group_id", gids.slice(i, i + 200));
    for (const r of (data ?? []) as Array<{ group_id: string; best_id: number | null; rule?: string | null }>) if (r.best_id != null && r.rule === bestRuleTag("score", listStarMode)) bestOf.set(r.group_id, Number(r.best_id));
  }
  // 2026-10-06b まとめの best_id が無い回は並べ直す。お客様の状況（条件欄・詳細とまとめと同じ列と関数）を、並べ直すお客様だけ1回で引く
  const needSit = [...new Set(lastRounds.filter((x) => !(x.round_id && bestOf.has(x.round_id))).map((x) => x.c.property_customer_id).filter((v): v is string => !!v))];
  const sitOf = new Map<string, StarSituation | null>();
  for (let i = 0; i < needSit.length; i += 200) {
    const { data, error } = await supabase.from("property_customers").select(`id, ${STAR_SITUATION_COLUMNS}`).in("id", needSit.slice(i, i + 200));
    if (error) break;
    for (const r of (data ?? []) as unknown as Array<{ id: string } & NonNullable<Parameters<typeof starSituationFromConditions>[0]>>) sitOf.set(r.id, starSituationFromConditions(r));
  }
  const crowns: Array<{ c: L; b: BestLite }> = [];
  for (const x of lastRounds) {
    const pre = x.round_id ? bestOf.get(x.round_id) : undefined;
    const hit = pre != null ? x.rows.find((r) => r.id === pre && r.status === "pending") : undefined;
    const situation = x.c.property_customer_id ? sitOf.get(x.c.property_customer_id) ?? null : null;
    const b = hit ?? (() => { const p = pickCustomerBest(x.rows, { basis: "score", windowHours: 24 * 365, starMode: listStarMode, situation }); return p ? x.rows.find((r) => r.id === p.id) : undefined; })();
    if (x.c.last_batch) x.c.last_batch.rec_name = b ? nameWithRoom(b.property_name, b.room_no ?? null) : null;
    if (b && x.c.last_batch) crowns.push({ c: x.c, b });
  }
  // 2026-09-27 竹内「物件名に号室もいれる」（号室は資料の文字のまま・0 を落とさない＝詳細のカードと同じ）:
  //   👑 の1件だけ資料の文字（pdf_text）を読んで号室名を取る（2.5.31 より前の行は room_no の頭の 0 が落ちている）。読めない時は room_no
  mark("best");
  const crownIds = crowns.map((x) => x.b.id);
  for (let i = 0; i < crownIds.length; i += 100) {
    const { data: tx, error: txErr } = await supabase.from("property_pickups").select("id, pdf_text").in("id", crownIds.slice(i, i + 100));
    if (txErr) break;
    const roomOf = new Map(((tx ?? []) as Array<{ id: number; pdf_text: string | null }>).map((t) => [t.id, listingRoomText(t.pdf_text)]));
    for (const x of crowns) {
      const rt = roomOf.get(x.b.id);
      if (rt && x.c.last_batch) x.c.last_batch.rec_name = nameWithRoom(x.b.property_name, rt);
    }
  }
  for (const s of (sp.data ?? []) as SentLite[]) {
    if (!s.conversation_id) continue;
    const key = convToKey.get(s.conversation_id) ?? (s.property_customer_id && byKey.has(s.property_customer_id) ? s.property_customer_id : null) ?? s.property_customer_id ?? `conv:${s.conversation_id}`;
    const c = byKey.get(key) ?? { key, property_customer_id: s.property_customer_id, conversation_id: s.conversation_id, customer_name: null, pending: 0, last_pickup_at: null, batch_count: 0, last_batch: null, sent: { pickup: 0, recommendation: 0, other: 0, last_at: null } };
    if (!c.conversation_id) c.conversation_id = s.conversation_id;
    if (!c.property_customer_id && s.property_customer_id) c.property_customer_id = s.property_customer_id;
    const ch = s.channel ?? (s.source === "aix:property_send" ? "pickup" : s.source === "aix:property_recommendation" ? "recommendation" : null);
    if (ch === "pickup") c.sent.pickup++; else if (ch === "recommendation") c.sent.recommendation++; else c.sent.other++;
    if (s.sent_at && (!c.sent.last_at || s.sent_at > c.sent.last_at)) c.sent.last_at = s.sent_at;
    byKey.set(key, c);
    convToKey.set(s.conversation_id, key);
    const names = sentNamesByKey.get(key) ?? [];
    // 2026-12-06 ⑤' NEW_ARRIVAL_SENT_ROOM_ONLY: 号室・届け方も渡す（off の時は使わない）
    names.push({ property_name: s.property_name ?? null, room_no: s.room_no ?? null, channel: s.channel, source: s.source });
    sentNamesByKey.set(key, names);
  }
  // 2026-09-25 竹内「右の一覧の項目を新着物件に。ブレインの基準をクリアした物件があれば LINE 一覧と同じ UI で 1・2 や文字が出る」:
  //   お客様ごとの新着（通す・未送信・未読・72時間以内・送った建物に当たらない＝new-arrivals.ts）。数・一番新しい時刻・2行目の文
  const newBy = new Map<string, NewArrivalSummary>();
  if (na.rows.length > 0) {
    const rowsByKey = new Map<string, Array<NewArrivalRow>>();
    for (const r of na.rows) {
      const key = (r.conversation_id ? convToKey.get(r.conversation_id) : undefined) ?? r.property_customer_id ?? `conv:${r.conversation_id ?? r.batch_id}`;
      const arr = rowsByKey.get(key) ?? [];
      arr.push(r);
      rowsByKey.set(key, arr);
    }
    // 2026-12-08 作業員A（統括役・C の点検の穴）: 一覧は会話をまたぐので入れ物の外 → 表を1回だけ読み（300ms で打ち切り・失敗は env だけ）、
    //   お客様ごとにその会話の入れ物で数える（NEW_ARRIVAL_SENT_ROOM_ONLY の yuma・pct がその会話で効く・STAFF_TODO_SILENT_FOLLOWUP と同じ形）
    const ss = await import("@/app/lib/switch-stage");
    const ov = (await ss.loadOverridesSafe()).rows;
    for (const [key, rows] of rowsByKey) {
      const cid = byKey.get(key)?.conversation_id ?? ((rows as Array<{ conversation_id?: string | null }>).find((r) => r.conversation_id)?.conversation_id ?? null);
      const sum = ss.runWithSwitchStage({ conversationId: cid, overrides: ov, loadedAt: 0, fellBack: false }, () => summarizeNewArrivals(rows, sentNamesByKey.get(key) ?? [], nowMs));
      if (sum.count > 0) newBy.set(key, sum);
    }
  }
  const convIds = [...new Set([...byKey.values()].map((c) => c.conversation_id).filter((v): v is string => !!v))];
  type ConvLite = { id: string; customer_name: string | null; profile_image_url: string | null; updated_at: string | null; account: string | null; status: string | null; last_sender: string | null };
  const convMap = new Map<string, ConvLite>();
  for (let i = 0; i < convIds.length; i += 200) {
    const { data: convs } = await supabase.from("conversations").select("id, customer_name, profile_image_url, updated_at, account, status, last_sender").in("id", convIds.slice(i, i + 200));
    for (const cv of (convs ?? []) as ConvLite[]) convMap.set(cv.id, cv);
  }
  mark("conv");
  console.log(JSON.stringify({ tag: "property-pickups:list-ms", rows: listRows.length, sent: (sp.data ?? []).length, prefCustomers: prefWOf.size, ms }));
  const customers = [...byKey.values()].map((c) => {
    const cv = c.conversation_id ? convMap.get(c.conversation_id) ?? null : null;
    const last = [c.last_pickup_at, c.sent.last_at].filter((v): v is string => !!v).sort().slice(-1)[0] ?? "";
    const nw = newBy.get(c.key) ?? null;
    return {
      ...c,
      customer_name: c.customer_name ?? cv?.customer_name ?? null,
      line: cv ? { profile_image_url: cv.profile_image_url, updated_at: cv.updated_at, account: cv.account, status: cv.status, last_sender: cv.last_sender } : null,
      last_at: last,
      order_at: pickupListOrderAt({ convUpdatedAt: cv?.updated_at ?? null, lastPickupAt: c.last_pickup_at ?? null, fallback: last }, pickupOrderAnalyzedFirstEnabled()),
      new_count: nw?.count ?? 0,
      new_at: nw?.at ?? null,
      new_line: nw ? newArrivalLine(nw) : null,
    };
  // 並びは今まで通り LINE の順。新着のあるお客様は 200人の枠から落とさない（新着物件のタブは画面で新着の順に並べ直す）
  }).sort((a, z) => ((z.new_count > 0 ? 1 : 0) - (a.new_count > 0 ? 1 : 0)) || (z.order_at ?? "").localeCompare(a.order_at ?? "")).slice(0, 200)
    .sort((a, z) => (z.order_at ?? "").localeCompare(a.order_at ?? ""));
  const newTotal = customers.reduce((n, c) => n + (c.new_count ?? 0), 0);
  return { ok: true, customers, new_total: newTotal, new_error: na.error };
}

/**
 * 新着物件の候補（通す・未送信・未読・画像が残っている・72時間以内）。summary_text は2行目の家賃に使う。
 * seen_at の列がまだ無い（本番に入る前）・読めない時は空＋理由（一覧は出す＝新着だけ出ない）
 */
type NewArrivalDbRow = NewArrivalRow & { property_customer_id: string | null; conversation_id: string | null; batch_id: string };
async function readNewArrivalCandidates(nowMs: number): Promise<{ rows: NewArrivalDbRow[]; error: string | null }> {
  try {
    const since = new Date(nowMs - NEW_ARRIVAL_WINDOW_HOURS * 3600_000).toISOString();
    const { data, error } = await supabase.from("property_pickups")
      .select("id, created_at, batch_id, property_customer_id, conversation_id, property_name, room_no, summary_text, verdict, status, expired_at, seen_at, score, recommended, rank")
      .eq("verdict", "pass").eq("status", "pending").is("seen_at", null).is("expired_at", null)
      .gte("created_at", since).order("created_at", { ascending: false }).limit(2000);
    if (error) { console.warn("[property-pickups] 新着を読めない:", error.message); return { rows: [], error: error.message }; }
    return { rows: (data ?? []) as NewArrivalDbRow[], error: null };
  } catch (e) {
    return { rows: [], error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * 2026-09-30 詳細で読むお客様の条件の列。画像で確かめる希望（customerImageNeed）の4列に、会話の一番上の「🔎 お客様の条件」の列を足した物
 *   （トーク画面の顧客カード app/page.tsx と同じ property_customers が出所）
 */
const CUSTOMER_CONDITION_COLUMNS = "preferences, ng_points, other_requests, additional_conditions, desired_area, area, floor_plan, layout, rent_min, rent_max, max_rent, walk_minutes, building_age, move_in_time, initial_cost_limit, floor_area_min, floor_area_max, pet, commute_station, commute_minutes, exclusion_areas, structure_types, created_at";

// ── 詳細（開いたお客様1人分・直近 N 回分＋送った履歴） ─────────────────────────────
async function buildDetail(pcid: string | null, conv: string | null, nBatches: number, hours: number | null = null, convHint: string | null = null) {
  // 2026-10-29 竹内「AIX ツールから物件ひらくときこんなに重いのか」: 段ごとの時間をログに（property-pickups:detail-ms）
  const t0 = Date.now(); const ms: Record<string, number> = {}; const mark = (k: string) => { ms[k] = Date.now() - t0; };
  // 2026-09-25 竹内「10分たてば自動的に送られた物件まとめて」: 開いた時に、最後に届いた行から10分を過ぎたまとめ前の回があればその場でまとめる
  //   （Cron・拡張の alarm と同じ判定・同じまとめ ID＝冪等）。まとめ ID を付けるだけ先に待ち（数百ms）、読み取り・順位・👑 は後ろ
  // 2026-12-16 作業員W4（竹内さん「押してから反映をよみこむまでかなり時間かかってしまう」）: 本番の detail-ms は 2.1〜4.1秒で、
  //   まとめ（claim）と回の窓（window）を待ってから条件・メモ・要約・こだわりの読みを始めていた。まとめ・窓に関わらない読み（こだわりの倍率も）はその前に始める（中身は同じ・待ち方だけ）
  const pcResEarly = pcid ? Promise.resolve(supabase.from("property_customers").select(CUSTOMER_CONDITION_COLUMNS).eq("id", pcid).maybeSingle()) : null;
  const notesEarly = pcid ? Promise.resolve(supabase.from("property_pickup_notes").select("id, created_at, property_customer_id, batch_id, text, author").eq("property_customer_id", pcid).order("created_at", { ascending: true }).limit(200)) : null;
  const sumEarly = pcid ? loadConditionSummary(pcid, { allowLlm: false }).catch(() => null) : null;
  // 2026-12-16 作業員W4（KB ad4efacc 案2）: 保存済みのお客様の要約（customer-summary が作って置いた物・ここでは LLM を呼ばない）。トークの上の1〜2行に
  const aiSumEarly: Promise<{ ai_summary: string | null; ai_summary_at: string | null } | null> = pcid
    ? Promise.resolve(supabase.from("property_customers").select("ai_summary, ai_summary_at").eq("id", pcid).maybeSingle())
        .then((r) => (r.error ? null : (r.data as { ai_summary: string | null; ai_summary_at: string | null } | null)), () => null)
    : Promise.resolve(null);
  // 2026-12-16 作業員W4（竹内さん「たまにお客さん紐づけなし」）: ピックアップの行が無いお客様（送った履歴だけで一覧に出る・本番 25b79048）は
  //   行から会話 id も名前も取れず「（名前なし）さん / LINE 未紐付け」と出ていた。お客様に結んだ会話を同時に読み、行・画面の会話 id が無い時だけ使う
  const convOfPcidP: Promise<string | null> = pcid
    ? Promise.resolve(supabase.from("conversations").select("id").eq("property_customer_id", pcid).order("updated_at", { ascending: false }).limit(1))
        .then((r) => ((r.data ?? [])[0] as { id?: string } | undefined)?.id ?? null, () => null)
    : Promise.resolve(null);
  const { prefWeightForCustomer } = await import("@/app/lib/customer-pref-learning-server");
  const prefEarly = pcid ? prefWeightForCustomer(supabase, pcid) : null;
  if (pcid) {
    try {
      const idle = await claimIdleComplete(pcid, "screen");
      if (idle.job) { try { waitUntil(idle.job); } catch { /* ローカル: 待たずに走らせる */ } }
    } catch { /* まとめられなくても詳細は出す */ }
  }
  mark("claim");
  let q = supabase.from("property_pickups")
    .select("id, created_at, batch_id, property_customer_id, conversation_id, customer_name, site, rank, property_name, room_no, summary_text, pdf_url, pdf_blob_url, pdf_has_text, verdict, score, reasons_ja, reason_codes, ad_yen, profit_yen, recommended, status, sent_at, page_image_url, agent_image_url, trim_image_url, image_lines, image_facts, image_analysis, equipment, terms, location, search_override, search_mode, expired_at")
    .order("created_at", { ascending: false }).limit(300);
  // 2026-10-06 ⑫ 直近 hours 時間の回だけ重い列を読む: 先に軽い列で出す回を決める（未確認の数・もっと前の回があるかは全部の行で）
  let windowPick: { ids: number[]; hasMore: boolean; pending: number } | null = null;
  let roundOfWindow: Map<string, string> | null = null;   // 2026-12-16 作業員W4: 窓で読んだまとめ ID を下でもう一度読まない
  if (hours) {
    let lq = supabase.from("property_pickups").select("id, created_at, batch_id, status, site").order("created_at", { ascending: false }).limit(300);
    lq = pcid ? lq.eq("property_customer_id", pcid) : lq.eq("conversation_id", conv as string);
    const [{ data: light }, roundOfLight] = await Promise.all([lq, readRoundIds(pcid ? { pcid } : { conv: conv as string })]);
    windowPick = chooseDetailRowIds((light ?? []) as LightPickupRow[], roundOfLight, { hours, maxRounds: nBatches });
    roundOfWindow = roundOfLight;
  }
  mark("window");
  q = windowPick ? q.in("id", windowPick.ids.length ? windowPick.ids : [-1]) : pcid ? q.eq("property_customer_id", pcid) : q.eq("conversation_id", conv as string);
  // 2026-09-24 竹内「画像で分析が推奨される条件のお客さん（WIC 等）は画像読み取りを推奨」: 条件欄だけの軽い判定（会話・訴求は引かない・DeepSeek も呼ばない）
  const pcRes = pcResEarly ?? Promise.resolve({ data: null });
  // 2026-09-25 竹内「文章の部分も要約できるように」: 条件の要約（決定論＋保存済みの DeepSeek の要約・ここでは DeepSeek を呼ばない）と照らせない条件
  const sumRes = sumEarly ?? Promise.resolve(null);
  // 2026-09-25 竹内「まとめられていない」: 拡張の「完了」でまとめた1回分の印（complete_group_id）。列がまだ無い時は読めない（error）→ 届いた時刻で寄せる
  const roundRes = roundOfWindow ? Promise.resolve(roundOfWindow) : readRoundIds(pcid ? { pcid } : { conv: conv as string });
  // 2026-09-27 竹内「まずピンポイント検索して、なければ広げて検索する形」: 自動で広げたコマンド（payload.chain）と、広げても足りなかった時の「ここで止めます」
  const chainRes: Promise<ChainCommandLite[]> = pcid
    ? Promise.resolve(supabase.from("automation_commands").select("id, created_at, status, sites, customer_ids, payload")
        .contains("customer_ids", [pcid]).eq("payload->>source", WEB_BRAIN_SOURCE).not("payload->chain", "is", null)
        .gte("created_at", new Date(Date.now() - 24 * 3600_000).toISOString()).order("created_at", { ascending: false }).limit(10))
        .then((r) => (r.error ? [] : (r.data ?? []) as ChainCommandLite[]), () => [])
    : Promise.resolve([]);
  // 2026-10-29 竹内「AIX ツールから物件ひらくときこんなに重いのか」: 実測（detail-ms）で DB の読みを1つずつ待っていた（4〜5秒）。
  //   お客様が分かっている時は、こだわりの倍率を本体の読みと同時に始める（中身は同じ・待ち方だけ）
  const [pk, notesRes, condRes, sum, roundOf, chainCmds] = await Promise.all([
    q,
    notesEarly ?? Promise.resolve({ data: [] }),
    pcRes,
    sumRes,
    roundRes,
    chainRes,
  ]);
  mark("main");
  if (pk.error) return { ok: false, error: pk.error.message };
  // 2026-09-25 竹内「3日前の画像は消される・保存期間が終了しましたと出る（LINE のように）」: 届いてから 72時間を過ぎた行は
  //   画像・資料の URL を空にして expired を付ける（消す処理は毎日1回の cron。間の数時間も画面は 72時間ちょうどでそろえる）
  const nowMs = Date.now();
  // 2026-09-27 竹内「AD はこっち側で自由に変えられる」: 付け直し（backfill-drop-discount-codes --apply）の前の行も、
  //   割引と AD の比べの札を外した点・判定・理由で出す（札・保留・👑 の並びが、付け直した後と同じになる）
  // 2026-09-29 お客様ごとのこだわりの倍率（判定に渡した物と同じ・表が空なら null＝今まで通り）
  const prefW = await (prefEarly ?? prefWeightForCustomer(supabase, ((pk.data ?? []) as Row[]).find((r) => r.property_customer_id)?.property_customer_id ?? null));
  mark("pref");
  const rows = ((pk.data ?? []) as Row[]).map((r) => {
    const d = dropDiscountFromRow(r, prefW);
    const r2 = d ? { ...r, score: d.score, verdict: d.verdict, reason_codes: d.reason_codes, reasons_ja: d.reasons_ja } : r;
    return withPickupRetention(r2, nowMs);
  });
  const order: string[] = [];
  const byBatch = new Map<string, { batch_id: string; created_at: string; site: string | null; conversation_id: string | null; items: Row[] }>();
  for (const r of rows) {
    let b = byBatch.get(r.batch_id);
    if (!b) { b = { batch_id: r.batch_id, created_at: r.created_at, site: r.site, conversation_id: r.conversation_id, items: [] }; byBatch.set(r.batch_id, b); order.push(r.batch_id); }
    b.items.push(r);
  }
  // 2026-09-25 竹内「まとめられていない」: 直近 N 回は「まとめの回」（短い間に届いたリアプロ・itandi の回を1つ）で数える。
  //   回の途中で切ると、画面で1つにまとめる回の片方だけが出る → まとめの回ごと返す（画面も同じ関数で寄せる）
  const rounds = groupPickupRounds(order.map((id) => ({ ...byBatch.get(id)!, round_id: roundOf.get(id) ?? null })));
  // 2026-09-24 竹内「並び順は物件オススメが一番上でスコアリング順にする」→ 2026-09-25 点の高い順（同点は🌟★／🌟 → 元の順位）。
  //   一番オススメ（👑）の先頭寄せは画面（pickup-best.roundBestId → sortForReview の bestId）。画面も同じ関数で並べ直す
  const batches0 = rounds.slice(-nBatches).flatMap((r) => r.batches).map((b) => ({ ...b, items: sortForReview(b.items) })).sort((a, z) => a.created_at.localeCompare(z.created_at));
  // 2026-09-27 竹内「物件名に号室もいれる」「AD の項目は重要なので物件名の横にもスタンプでいれる」: 資料の文字（pdf_text）から
  //   号室名と AD の欄を資料の文字のまま読んで行に付ける（pickup-listing-text.ts）。資料の全文は画面に返さない（出す行の分だけ別に読む）
  const shownIds = batches0.flatMap((b) => b.items.map((it) => it.id));
  const listingOf = new Map<number, { ad_text: string | null; room_text: string | null; deal_status: string | null }>();
  const termsOf = new Map(rows.map((r) => [r.id, (r as { terms?: { evidence?: { moveIn?: string | null } | null } | null }).terms ?? null]));
  // 2026-10-29 資料の文字の読みは待たずに始め、下の送った履歴・反応・まとめの読みと同時に待つ（listingOf を使うのは待った後だけ）
  const listingP = (async () => {
    // 100件ずつの読みも同時に（行の数は回の分だけ）
    const chunks: number[][] = [];
    for (let i = 0; i < shownIds.length; i += 100) chunks.push(shownIds.slice(i, i + 100));
    const results = await Promise.all(chunks.map((ids) => supabase.from("property_pickups").select("id, pdf_text").in("id", ids)));
    for (const { data: tx, error: txErr } of results) {
      if (txErr) { console.warn("[property-pickups] 資料の文字を読めない（号室・AD の札なし）:", txErr.message); break; }
      for (const t of (tx ?? []) as Array<{ id: number; pdf_text: string | null }>) listingOf.set(t.id, { ad_text: listingAdStamp(t.pdf_text), room_text: listingRoomText(t.pdf_text),
        // 2026-09-28 資料の現況の申込の状況（審査中・商談中）。表の照合の根拠（terms.evidence.moveIn）→ 資料の文字の「現況/入居時期」の順
        deal_status: pickupDealStatus({ terms: termsOf.get(t.id) ?? null, pdf_text: t.pdf_text }) });
    }
  })();
  const withListing = <T extends { id: number }>(it: T) => ({ ...it, ad_text: listingOf.get(it.id)?.ad_text ?? null, room_text: listingOf.get(it.id)?.room_text ?? null, deal_status: listingOf.get(it.id)?.deal_status ?? null });
  const first = rows[0] ?? null;
  const convId = conv ?? first?.conversation_id ?? convHint ?? (await convOfPcidP) ?? null;
  // 2026-09-28 新規のお客様か（まだ物件を直接お送りしていない）: 一番古いお送りの行（sent_history は新しい40件だけなので別に読む）
  //   2026-09-29 反証: 会話IDだけで読むと、別の会話で送り済みのお客様（652d039f: 9/16 に別の会話で10件）を新規と扱う
  //   → sent-image-record.knownPropertyNames と同じく「会話 or お客様」で読む。delivery（お客様に届けた送付）は読んだ後に絞る（.or を2つ重ねない）
  const custId = pcid ?? (first as { property_customer_id?: string | null } | null)?.property_customer_id ?? null;
  const firstSentQ = (() => {
    if (!convId && !custId) return Promise.resolve<string | null | undefined>(undefined);
    let q = supabase.from("sent_properties").select("sent_at, channel, delivery, source");
    q = convId && custId ? q.or(`conversation_id.eq.${convId},property_customer_id.eq.${custId}`) : convId ? q.eq("conversation_id", convId) : q.eq("property_customer_id", custId as string);
    return Promise.resolve(q.order("sent_at", { ascending: true }).limit(300))
      .then((r) => (r.error ? undefined : firstProposalSentAt(((r.data ?? []) as ProposalSentLite[]).filter((x) => x.delivery == null || x.delivery === "customer"))), () => undefined);
  })();
  // 2026-09-30 YUMA の送付テスト: 送付済みの部屋の照合（売上サポの確かめ・既定のチェック・👑）が sent_history（新しい40行）だけを見ていて、
  //   41行目より前に送った部屋（YUMA: 9/27 に送ったパークサイド岡山 301）を別の回から選んでも「送付済み」の確かめが出なかった。
  //   照合用に建物名と号室だけを会話 or お客様で広く読む（拡張の /api/automation/sent-rooms と同じ広さ・表示用の sent_history は40行のまま）
  const roomHistQ: Promise<SentHistLite[] | null> = (() => {
    if (!convId && !custId) return Promise.resolve(null);
    // 2026-10-06 ⑫: 表示用の送った履歴（直近40件）もこの1回で読む（id・画像・ピックアップの id も・旧は40件を別に読んでいた）
    let q = supabase.from("sent_properties").select("id, property_name, room_no, delivery, source, channel, sent_at, image_url, pickup_id");
    q = convId && custId ? q.or(`conversation_id.eq.${convId},property_customer_id.eq.${custId}`) : convId ? q.eq("conversation_id", convId) : q.eq("property_customer_id", custId as string);
    return Promise.resolve(q.order("sent_at", { ascending: false }).limit(1000))
      .then((r) => (r.error ? null : ((r.data ?? []) as SentHistLite[])), () => null);
  })();
  // 2026-10-20 竹内さん（P1 f9d261d4・アカウントの取り違え）: 回ごとの会話のアカウントと、このお客様に結んだ会話（アカウントの一覧）。
  //   画面（AIX ツール）は回の会話のアカウントで送り、2つ以上のアカウントにまたがる時は送る前に確かめる（send-account.multiAccountConfirmMessage）
  const rowConvIds = [...new Set(rows.map((r) => r.conversation_id).filter((v): v is string => !!v && /^[0-9a-f-]{36}$/i.test(v)))];
  const lineConvsQ: Promise<Array<{ id: string; account: string | null }>> = (() => {
    if (!rowConvIds.length && !custId) return Promise.resolve([]);
    let q = supabase.from("conversations").select("id, account");
    q = rowConvIds.length && custId ? q.or(`id.in.(${rowConvIds.join(",")}),property_customer_id.eq.${custId}`) : rowConvIds.length ? q.in("id", rowConvIds) : q.eq("property_customer_id", custId as string);
    return Promise.resolve(q.limit(20)).then((r) => (r.error ? [] : ((r.data ?? []) as Array<{ id: string; account: string | null }>)), () => []);
  })();
  // 2026-10-29 反応（AIX_REACTIONS_LINK）とまとめの 👑（property_pickup_completions）の読みも、ここで同時に始める（使い方は下のまま）
  const rxP = reactionsLinkEnabled() && custId ? import("@/app/lib/reaction-negatives-server").then((m) => m.loadReactionState(supabase, custId)) : Promise.resolve(null);
  const latestGid = rows[0] ? roundOf.get(rows[0].batch_id) ?? null : null;
  const compP = latestGid
    ? Promise.resolve(supabase.from("property_pickup_completions").select("status, best_id, finished_at, result").eq("group_id", latestGid).maybeSingle()).then((r) => r.data ?? null, () => null)
    : Promise.resolve(null);
  const [{ data: cv }, firstSent, roomHist, lineConvs, aiSum] = await Promise.all([
    convId ? supabase.from("conversations").select("customer_name, profile_image_url, updated_at, account, status, last_sender").eq("id", convId).maybeSingle() : Promise.resolve({ data: null }),
    firstSentQ,
    roomHistQ,
    lineConvsQ,
    aiSumEarly,
  ]);
  await listingP;
  mark("sent");
  const batches = batches0.map((b) => ({ ...b, items: b.items.map(withListing) }));
  // 👑 に送付済みの部屋（別の回で届けた同じ部屋・完全一致）を選ばない（既定のチェックと同じ線・sent-room-match）
  const sentBeforeSet = sentBeforeIds(rows.map((r) => ({ id: r.id, status: r.status, property_name: r.property_name, room_no: r.room_no, room_text: listingOf.get(r.id)?.room_text ?? null })), roomHist ?? []);
  const notSentBefore = <T extends { id: number }>(xs: T[]): T[] => (sentBeforeSet.size ? xs.filter((x) => !sentBeforeSet.has(x.id)) : xs);
  const c = cv as { customer_name: string | null; profile_image_url: string | null; updated_at: string | null; account: string | null; status: string | null; last_sender: string | null } | null;
  // 画像で確かめる希望: 分析済みの回に保存した希望（会話・訴求込み）があればそれ、無ければ条件欄だけで軽く判定（pickup-best.customerImageNeed）
  const cond = (condRes.data ?? null) as { preferences?: string | null; ng_points?: string | null; other_requests?: string | null; additional_conditions?: string | null } | null;
  const imageNeed = customerImageNeed(rows, cond);
  // 2026-09-25 竹内「画像で分析必要なお客さんなら画像で分析の点、画像で分析不要なお客さんは判定した点」: 👑 の決め方はお客様ごと（決まりの表は pickup-best.ts）
  const basis = bestBasisFor(imageNeed);
  // 2026-09-24 竹内「1番オススメの物件全体の中で」: 回をまたいだ一番（最新の回から 6時間以内の未送信）。
  // 2026-09-25 一番新しい回が「完了」／10分の自動まとめでまとめてあれば、そのまとめの 👑（property_pickup_completions.best_id）を読む。
  //   同じ純関数（pickCustomerBest）・同じ basis をまとめた行に当て、best_id が今も候補なら（未送信・まとめの後に分析し直していない・決まりが同じ）それを一番に
  // 2026-10-06 竹内さん（A: 今切り替える）: 👑 は🌟の並べ方（recommend-star-rank・合い方が主軸・AD は線）。STAR_RANK_MODE=off で今までの決め方（合計の1位）。
  //   画面も同じ値で回ごとの一番を出す（customer.star_rank_mode・画面は環境変数を読まない）
  const starMode = starRankMode(process.env.STAR_RANK_MODE);
  // 2026-10-06b お客様の状況（条件欄の敷礼0・2階以上）で🌟の並べ方に足し点。まとめ（pickup-complete-server）・一覧と同じ関数・同じ列。画面へも値で渡す
  const situation = starSituationFromConditions((condRes.data ?? null) as Parameters<typeof starSituationFromConditions>[0]);
  // 2026-10-20 竹内（P1 1a57c6db・6a5413e5）: 送った後に来たお客様の反応・メモ（上過ぎる・狭い・高い／この物件が良い・見送り）を 👑 の並びに入れる。
  //   保存した点は送る前の判定なので、ここで付け直す（reaction-negatives.reactionRowAdjust・画面に返す行は変えない）。
  //   候補が全部「一回送った物件」だけの時は、送った物件の中から 👑 を選ぶ（from_sent・反応の良い物件が上・見送った物件は保留）。AIX_REACTIONS_LINK=on の時だけ
  const rx = await rxP;
  const rxRows = <T extends BestCandidateRow>(xs: T[]): T[] => {
    if (!rx) return xs;
    return xs.map((r) => {
      try {
        const f = parsePropertyFacts(r.summary_text ?? "");
        const k = propKeyOf(r.property_name, r.room_no ?? null);
        const a = reactionRowAdjust(r, { floor: floorFromRoom(k.room || f.roomNo || null), rentTotal: f.rentYen != null ? f.rentYen + (f.adminFeeYen ?? 0) : null, areaSqm: f.areaSqm ?? null, walk: f.walkMinutes, age: f.buildingAge }, k.key, rx);
        return { ...r, score: a.score, verdict: a.verdict, reason_codes: a.reason_codes };
      } catch { return r; } // 読めない行は保存した点のまま（👑・画面を止めない）
    });
  };
  let fromSent = false;
  const bestPool = <T extends BestCandidateRow>(xs: T[]): T[] => {
    const open = notSentBefore(xs);
    if (!rx || open.some((r) => r.status === "pending")) return rxRows(open);
    // 未送信の候補が無い: 送った物件（この回で送った status=sent・別の回で届けた同じ部屋）を候補に戻す（pickCustomerBest は pending だけを見る）
    const sentPool = xs.filter((r) => r.status === "pending" || r.status === "sent").map((r) => ({ ...r, status: "pending" }));
    fromSent = sentPool.length > 0;
    return rxRows(sentPool);
  };
  let bestFrom: "complete" | "window" = "window";
  let bestRaw = null as ReturnType<typeof pickCustomerBest>;
  if (latestGid) {
    const groupRows = rows.filter((r) => roundOf.get(r.batch_id) === latestGid);
    const comp = await compP;
    const cp = comp as { status: string | null; best_id: number | null; finished_at: string | null; result: { basis_rule?: string } | null } | null;
    // 反証（2026-09-25）: 時刻は文字の比べ方だと「…Z」と「…+00:00」・小数の桁で食い違う → Date.parse で比べる。
    //   決まり（basis_rule）が無い前の版のまとめは、決まりが同じか分からないので best_id を使わない（同じ関数で並べ直す）
    const finMs = cp?.finished_at ? Date.parse(cp.finished_at) : NaN;
    const reanalyzed = Number.isFinite(finMs) && groupRows.some((r) => {
      const at = Date.parse(String((r.image_analysis as { analyzed_at?: unknown } | null)?.analyzed_at ?? ""));
      return Number.isFinite(at) && at > finMs;
    });
    // 2026-09-27 決まりの名前に版を付けた（bestRuleTag・判定の点 → 画像の点の1本の並び）。前の版のまとめは best_id を使わず並べ直す
    const preferId = cp?.status === "done" && cp.best_id != null && !reanalyzed && cp.result?.basis_rule === bestRuleTag(basis, starMode) ? Number(cp.best_id) : null;
    bestRaw = pickCustomerBest(bestPool(groupRows), { windowHours: COMPLETE_BEST_WINDOW_HOURS, basis, preferId: rx ? null : preferId, starMode, situation });
    bestFrom = "complete";
  } else {
    bestRaw = pickCustomerBest(bestPool(rows), { basis, starMode, situation });
  }
  // 2026-09-24 竹内「全体で一番条件に合うのところも画像表示する」: 一番の物件の画像（お客様に送る1ページ目だけ・元付は返さない）
  const bestRow = bestRaw ? rows.find((r) => r.id === bestRaw.id) ?? null : null;
  const best = bestRaw ? { ...bestRaw, from: bestFrom, ...(fromSent ? { from_sent: true } : {}), image_url: bestRow ? pickSaveImageUrl(bestRow) : null, status: bestRow?.status ?? null,
    room_text: listingOf.get(bestRaw.id)?.room_text ?? null, ad_text: listingOf.get(bestRaw.id)?.ad_text ?? null } : null;
  mark("best");
  console.log(JSON.stringify({ tag: "property-pickups:detail-ms", pcid: pcid?.slice(0, 8) ?? null, rows: rows.length, shown: shownIds.length, ms }));
  return {
    ok: true,
    customer: {
      key: pcid ?? `conv:${convId}`,
      property_customer_id: pcid ?? first?.property_customer_id ?? null,
      conversation_id: convId,
      customer_name: first?.customer_name ?? c?.customer_name ?? null,
      batches,
      notes: (notesRes.data ?? []) as Note[],
      pending: windowPick ? windowPick.pending : rows.filter((r) => r.status === "pending").length,
      last_at: rows[0]?.created_at ?? "",
      line: c ? { profile_image_url: c.profile_image_url, updated_at: c.updated_at, account: c.account, status: c.status, last_sender: c.last_sender } : null,
      // 2026-10-20（P1 f9d261d4）会話 id → アカウント（回の会話・このお客様に結んだ会話）
      line_accounts: Object.fromEntries(lineConvs.map((x) => [String(x.id), x.account ?? null])) as Record<string, string | null>,
      // 表示用の送った履歴（直近40件）＝照合用の読み（会話 or お客様）の頭40行
      sent_history: ((roomHist ?? []) as unknown[]).slice(0, 40) as Array<{ id: string; property_name: string; room_no: string | null; channel: string | null; delivery: string | null; source: string | null; sent_at: string; image_url: string | null; pickup_id: number | null }>,
      // 2026-09-30 送付済みの部屋の照合用（建物名・号室・届け先だけ・最大1000行）。画面の確かめ・既定のチェックは sent_history（40行）より先にこちらを使う
      ...(roomHist ? { sent_room_history: roomHist } : {}),
      has_more_batches: windowPick ? windowPick.hasMore : rounds.length > nBatches,
      // 2026-09-28 一番最初に物件をお送りした時刻（null＝まだ・読めない時は項目なし＝画面は今まで通りの選び方）
      ...(firstSent !== undefined ? { first_proposal_sent_at: firstSent } : {}),
      // 2026-09-30 お客様へ届けた一番最近のご提案の送付（AD1未満の穴埋め「しばらく新着を送れていない」の材料・読めない時は項目なし＝「他に無い時だけ」）
      ...(roomHist ? { last_proposal_sent_at: lastProposalSentAt(roomHist.filter((x) => x.delivery == null || x.delivery === "customer") as ProposalSentLite[]) } : {}),
      best,
      // 2026-10-06 👑 の決め方（fit＝🌟の並べ方・legacy＝今までの合計の1位）。画面の回ごとの一番（roundBestId）も同じ値で
      star_rank_mode: starMode,
      star_situation: situation,
      image_need: imageNeed,
      condition_summary: sum ? { line: sum.line, uncheckable: sum.uncheckable, ai: sum.ai.length > 0 } : null,
      // 2026-09-30 竹内「一番上にお客さんの物件探している条件を入れておく」: 会話の一番上の「🔎 お客様の条件」の材料
      //   （property_customers の列そのまま・整形は画面の customer-condition-view.ts）
      customer_conditions: condRes.data ?? null,
      ai_summary: aiSum?.ai_summary ?? null,
      ai_summary_at: aiSum?.ai_summary_at ?? null,
      // 2026-09-27 自動で広げた回の説明（サイトごと・24時間以内）。画面は回の見出しの下に出す
      widen_chain: widenChainNotes(chainCmds, rows.map((r) => ({ id: r.id, created_at: r.created_at, site: r.site, verdict: r.verdict, search_mode: r.search_mode ?? null })) as PickupLite[], nowMs)
        .map((n) => ({ ...n, at: chainCmds.find((c) => (c.payload?.chain?.site ?? "") === n.site)?.created_at ?? null })),
    },
  };
}

/**
 * まとめの回の印（拡張の「完了」でまとめた1回分）を batch_id ごとに読む。
 * 列の名前は property_pickups.complete_group_id（/api/property-pickups/complete・pickup-complete-server が付ける）。画面と関数の中では round_id と呼ぶ。
 *   ※ 最初は round_id という列を読んでいた → 本番の列は complete_group_id で、error を握りつぶして時刻でしか寄せていなかった（反証レビューで直した）
 * 列がまだ無い・読めない時は空（届いた時刻で寄せる）。詳細の本体の問い合わせを落とさないよう別に読む
 */
async function readRoundIds(by: { pcid: string } | { conv: string } | { since: string }): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  try {
    // 2026-10-28 一覧（since・30日）は 2,700行あり 1回 1000行で切れていた（古い回のまとめ ID が抜けて別の回に数える）→ READ_ALL_ROWS=on の時だけ回して読む
    const { data, error } = await readRowsUpTo((a, b, paged) => {
      let q = supabase.from("property_pickups").select("batch_id, complete_group_id").not("complete_group_id", "is", null).order("created_at", { ascending: false });
      q = "pcid" in by ? q.eq("property_customer_id", by.pcid) : "conv" in by ? q.eq("conversation_id", by.conv) : q.gte("created_at", by.since);
      return (paged ? q.order("id", { ascending: false }) : q).range(a, b);
    }, 3000);
    if (error) { console.warn("[property-pickups] まとめ ID を読めない（時刻で寄せる）:", error.message); return out; }
    for (const r of (data ?? []) as Array<{ batch_id: string; complete_group_id: string | null }>) if (r.complete_group_id && !out.has(r.batch_id)) out.set(r.batch_id, r.complete_group_id);
  } catch { /* 読めなければ時刻で寄せる */ }
  return out;
}
