// app/lib/conductor-near-opinion-server.ts — 入口の意見の材料を引く（CONDUCTOR_NEAR_OPINION=on の時だけ呼ぶ・既定 off）
//   2026-11-07 作業員5の指摘で v2 に: v1（match_conductor_turns）の行は穴 291（aix_unknown 152）・292（段階に後の status 292）が残り、
//   v1 の束は場面の値とほぼ同じ当たり（11/05 42%）。KB dc0d77cf の 0.8以上 83% は v2（その時点の進み・直前の要点・開いている約束・送った物）で測った物。
//   今の番の状況の文 v2 は liveNearTurns と同じ作り（conductor-focus-server.liveSituationV2）。引くのは match_conductor_focus
//   （サーバーの鍵だけ・v2 の行だけ・時間順で今の番より前・同じ会話とお客様を外す・竹内さんの番）。埋め込み1回（約 $0.00001）＋読み数回。
//   一番近い番の要約は conductor_turn_vectors.situation（伏せ済み）の「お客様:」の行。失敗・時間切れ・線に届かない時は null（ブレインは今まで通り）。
import type { SupabaseClient } from "@supabase/supabase-js";
import { generateEmbedding } from "@/app/lib/knowledge-utils";
import { maskContactBits, APPLY_DOCS_RE } from "@/app/lib/conductor-turn-vectors";
import { liveSituationV2 } from "@/app/lib/conductor-focus-server";
import { nearAnatomyOn, nearAnatomyMajority, nearAnatomyLine, turnAnatomyOf } from "@/app/lib/turn-anatomy-fields";
import { nearOpinion, nearOpinionLine, nearOpinionReadLine, isPromiseText, NEAR_OPINION_BAND, NEAR_OPINION_MIN_SHARE, type NearOpinion, type NearTurnRow } from "@/app/lib/conductor-near-opinion";
import { markNearOpinionEnd } from "@/app/lib/near-opinion-end";
// 2026-12-28 作業員W2（#1890 A・B）: 地図の鍵（引く数 80・線 0.3・行の駅と細かい状態の列・受け取りで並べ替え）と、今の番の細かい状態の速い読み手（裏で・記録だけ）
import { nearMapReadMode, nearTextHitsOf, NEAR_MAP_BAND, NEAR_MAP_FETCH, type NearMapHit, type NearMapMode, type NearMapPack } from "@/app/lib/near-map-key";
import { nearSubReadOn } from "@/app/lib/near-sub-read";
// 2026-12-30 作業員W1（#2003 L2 の3段目・BRAIN_ROUTE_FIT 既定 off・統括役 12/30 19時台の決め b1・20時台の答え）: 地図の段の番は、同じ列の読みに時刻と次の駅の札
//   （turn_at・later）を足す（BRAIN_ROUTE_FIT の on と off で同じ読み＝試験も同じ控え・off は later を使わないだけ）。on の番は似た番の行を地図の文の材料の置き場へ。
//   読みは1本のまま。later つきの読みが誤りで落ちた時だけ今の形で読み直し、その番に目印を置く（材料の印 near_map_cols_reread・地図の段の並べ替えを later に頼らせない）
//   2026-12-31 2時台（統括役の頼み）: 戻すスイッチ NEAR_MAP_COLS_LATER_READ（既定 on）。off の番は前の URL で読み、置き場に置かない（brain-route-similar-store）
import { brainRouteFitOn } from "@/app/lib/brain-route-fit";
import { brainRouteSimilarRowsOf, markBrainRouteSimilarReread, nearMapColsLaterReadOn, putBrainRouteSimilar } from "@/app/lib/brain-route-similar-store";
// 2026-12-26 作業員W1（#1765）: 待ちの秒（NEAR_OPINION_WAIT・段で読む・既定 off＝2秒）。brain-core はこの読みと同じ import の行で受け取る（上位2つ NEAR_OPINION_TOP2 は nearOpinion／nearOpinionLine の中だけ）
export { nearOpinionWaitMs } from "@/app/lib/conductor-near-opinion";
// 2026-12-26 作業員W1（#1789・記録だけ）: 読みと時計の先に終えた側（trace.end）。brain-core の時計も同じ import の行で受け取って clock を書く（言葉は app/lib/near-opinion-end.ts）
export { markNearOpinionEnd } from "@/app/lib/near-opinion-end";

/** map（#1890）: 地図の段（NEAR_MAP_KEY_RECORD／NEAR_MAP_KEY）の時だけ。受け取り（near-map-key.nearOpinionAtTake）が並べ替えに使う行と列（off は付けない＝今と同じ） */
export type NearOpinionResult = { op: NearOpinion | null; line: string; inBand: number; map?: NearMapPack };

/**
 * 2026-11-15 作業員H（統括役の頼み 5・nop9o-1 の時間切れ）: match_conductor_focus の RPC そのものは 18ms（1,150行・EXPLAIN）・手元から 130〜180ms。
 *   時間切れの元は RPC ではなく、2秒の中に読みが順番に 8回（状況の文の読み→埋め込み→RPC→状況の文→近い返信の文→手本の文→申込の線→表示名）並ぶ事。
 *   手元の実測（f6e1d308・11/14）: 冷えた1回目 状況 331・埋め込み 451・RPC 178・状況の文 144ms（ここまでで 1.1秒）、2回目以降 0.4秒。ブレインの他の読みと重なる本番・試験の初回で 2秒を越える。
 *   NEAR_OPINION_PARALLEL（11/18 から既定 on・止める =off）: 互いに待たない読みを同時に（状況の文と近い返信の文・申込の線と表示名）＝2往復減らす。読みの URL は変えない（試験の写しの台本が同じ URL で引くため）。
 *   trace を渡すと、どの段まで進んだか・段ごとの ms を書く（時間切れの時にブレインのログに出す）。
 */
// 11/18 統括役の決め: h1115-nopar-on-p1/p2（7問・brain）で悪化0 → 既定 on（止める NEAR_OPINION_PARALLEL=off）
export const nearOpinionParallelOn = (env: Record<string, string | undefined> = process.env): boolean => (env.NEAR_OPINION_PARALLEL ?? "").trim().toLowerCase() !== "off";
/** end（#1789）: 読みが終えた時に先に終えた側を書く（ok＝答えを返した・cut〜err＝空で返した理由）。時計は brain-core が clock を書く。先に書いた方が残る */
/** read（#1793）: 意見を返す時だけ、読む側の1行（conductor-near-opinion.nearOpinionReadLine）。brain-core が時計より先に終えた番だけ meta.near_opinion_line に写す（near-opinion-line.nearOpinionLineForMeta） */
/** mapMode・tookMs（#1890・記録だけ）: 地図の段（読みの初めに1回）と、読みが返すまでの ms（空・例外でも書く・時計の後に終えた時も書く）。受け取りのログの1行が読む */
export type NearOpinionTrace = { stage: string; ms: Record<string, number>; end?: string; read?: string; mapMode?: NearMapMode; tookMs?: number };

/** minShare: 既定 0.8（入口の意見の線）。作業員5の 294（予算と止め時）は 0.65 等を渡して使う
 *  2026-12-28 作業員W2（#1890）: 地図の段（near-map-key.nearMapReadMode）は初めに1回だけ読み trace.mapMode に・返すまでの ms は trace.tookMs に（答えは変えない） */
export async function nearOpinionForTurn(sb: SupabaseClient, o: {
  conversationId: string; propertyCustomerId: string | null; turnAt: string; scene: string; customerTurn: string; minShare?: number;
}, trace?: NearOpinionTrace): Promise<NearOpinionResult | null> {
  const t0 = Date.now();
  const mapMode: NearMapMode = (() => { try { return nearMapReadMode(); } catch { return "off"; } })();
  if (trace) trace.mapMode = mapMode;
  try { return await nearOpinionForTurnBody(sb, o, trace, mapMode, t0); } finally { if (trace) trace.tookMs = Date.now() - t0; }
}

async function nearOpinionForTurnBody(sb: SupabaseClient, o: Parameters<typeof nearOpinionForTurn>[1], trace: NearOpinionTrace | undefined, mapMode: NearMapMode, t0: number): Promise<NearOpinionResult | null> {
  let tMark = Date.now();
  const mark = (stage: string) => { if (!trace) return; const n = Date.now(); trace.ms[trace.stage] = n - tMark; trace.stage = stage; tMark = n; };
  if (trace) trace.stage = "situation";
  const parallel = nearOpinionParallelOn();
  try {
    // #1789: null の4か所と例外で、空で返した理由を trace.end に（先に時計が書いていれば残らない）。答えを返す所は ok
    const sitNote: { why?: "cut" | "sit" } = {};
    const situationV2 = await liveSituationV2(sb, { conversationId: o.conversationId, turnAt: o.turnAt, scene: o.scene, customerTurn: o.customerTurn }, sitNote);
    if (!situationV2) { markNearOpinionEnd(trace, sitNote.why ?? "sit"); return null; }
    // #1890 B（NEAR_SUB_READ・既定 off・記録だけ）: 今の番の細かい状態の速い読み手を裏で始める（待たない・この読みの答えと時間は変えない・決まりは near-sub-read.ts）
    try { if (nearSubReadOn()) void import("@/app/lib/near-sub-read-server").then((m) => m.startNearSubRead({ conversationId: o.conversationId, turnAt: o.turnAt, situationV2, customerTurn: o.customerTurn, startedAtMs: t0 })).catch(() => { /* 記録だけ */ }); } catch { /* 記録だけ */ }
    mark("embedding");
    const emb = await generateEmbedding(situationV2);
    if (!emb) { markNearOpinionEnd(trace, "emb"); return null; }
    mark("rpc");
    // #1890: 地図の段（記録だけ／使う）は 80件・線 0.3 で引く（文の側は線 0.2 の頭 40件＝今の答えと同じ・near-map-key.nearTextHitsOf）。off は今まで通り
    const { data, error } = await sb.rpc("match_conductor_focus", {
      query_embedding: JSON.stringify(emb), p_before: o.turnAt, p_exclude_conv: o.conversationId, p_exclude_pc: o.propertyCustomerId,
      match_count: mapMode === "off" ? 40 : NEAR_MAP_FETCH, max_distance: mapMode === "off" ? NEAR_OPINION_BAND : NEAR_MAP_BAND, p_writer: "takeuchi",
    });
    if (error || !data) { markNearOpinionEnd(trace, "rpc"); return null; }
    const hitsAll = data as Array<{ source_key: string; distance: number; turn_at?: string | null; focus?: string | null; actual: { route?: string; aix?: string | null; picker?: string | null } | null }>;
    const hits = mapMode === "off" ? hitsAll : nearTextHitsOf(hitsAll);
    const tNow = Date.parse(o.turnAt);
    // #1890: 地図の段だけ、線 0.3 の行の駅・細かい状態・状況の文を1回で読み始める（下の読みと同時・待つのは返す直前の done）
    const mapRows0 = mapMode === "off" ? [] : nearOpinionRows(hitsAll, tNow);
    // #2003 L2 の3段目: 地図の段の番は turn_at と later を足して読む（BRAIN_ROUTE_FIT の on と off で同じ URL＝試験も同じ控え）。fitSim は置くかだけを決める。
    //   colsGot.later＝later つきで読めた・colsGot.reread＝later つきの読みが誤りで落ちて今の形で読み直した（置かない・目印を置く）
    const fitSim = mapMode !== "off" && (() => { try { return brainRouteFitOn(); } catch { return false; } })();
    //   戻すスイッチ NEAR_MAP_COLS_LATER_READ（既定 on）: off の番は前の URL（later・turn_at なし）で読む＝colsGot.later が立たない＝置き場に置かない
    //   （BRAIN_ROUTE_FIT が on でも置かない・読み直しも目印も無い）。読めない時は既定の on
    const laterRead = mapMode !== "off" && (() => { try { return nearMapColsLaterReadOn(); } catch { return true; } })();
    const colsGot = { later: false, reread: false };
    const mapColsP = mapMode === "off" ? null : nearMapColsRead(sb, mapRows0.map((h) => h.source_key), { later: laterRead, got: colsGot });
    let textRows: NearTurnRow[] = [];
    let anatomyLine = "";
    let exemplarText: { key: string; text: string } | null = null;
    // off: 今まで通り ok を書いて返す。地図の段: 列の読みを待ち、行に駅と細かい状態を付けて map に入れてから ok（時計が先なら残らない＝受け取りは時間切れ）
    const withMap = async (res: NearOpinionResult): Promise<NearOpinionResult> => {
      let out: NearOpinionResult = res;
      try {
        mark("map_wait");
        const cols = await mapColsP;
        // #2003 L2 の3段目: 読み直した番は目印だけ（材料の印 near_map_cols_reread の元）。BRAIN_ROUTE_FIT が on で later つきで読めた番だけ、
        //   似た番の行（駅・次の駅・札の時刻）を置き場へ（同じ処理の中・会話と番の時刻で引く・2分）。置けなくても意見はそのまま
        if (colsGot.reread) { try { markBrainRouteSimilarReread(o.conversationId, o.turnAt); } catch { /* 目印だけ */ } }
        if (fitSim && cols && colsGot.later) { try { putBrainRouteSimilar(o.conversationId, o.turnAt, brainRouteSimilarRowsOf(mapRows0, cols)); } catch { /* 地図の文は木の頭だけ */ } }
        mark("done");
        const focusOf = new Map(textRows.map((r) => [r.key, r.focus ?? null] as const));
        const sitOfText = new Map(textRows.map((r) => [r.key, r.situation ?? null] as const));
        const mapHits: NearMapHit[] = mapRows0.map((h) => {
          const c = cols?.get(h.source_key);
          return {
            key: h.source_key, distance: h.distance, route: h.actual!.route as "aix" | "reply", aix: h.actual?.aix ?? null, picker: h.actual?.picker ?? null,
            situation: c?.situation ?? sitOfText.get(h.source_key) ?? null,
            focus: focusOf.has(h.source_key) ? focusOf.get(h.source_key) ?? null : h.focus ?? null, // 線 0.2 の番は約束の文の読みの後の重点
            node: c?.node ?? null, sub: c?.sub ?? null,
          };
        });
        const colsOk = !!cols && (mapRows0.length === 0 || cols.size > 0);
        out = { ...res, map: { mode: mapMode === "use" ? "use" : "record", hits: mapHits, colsOk, exemplarText, anatomyLine, minShare: o.minShare ?? NEAR_OPINION_MIN_SHARE } };
      } catch { out = res; }
      markNearOpinionEnd(trace, "ok");
      return out;
    };
    const done = (res: NearOpinionResult): NearOpinionResult | Promise<NearOpinionResult> => {
      if (!mapColsP) { markNearOpinionEnd(trace, "ok"); return res; }
      return withMap(res);
    };
    if (!hits.length) return done({ op: null, line: "", inBand: 0 });
    const rows0 = nearOpinionRows(hits, tNow);
    mark("meta");
    // NEAR_OPINION_PARALLEL=on: 近い返信の文の読み（下の replyIds と同じ物・同じ URL）を状況の文の読みと同時に始める
    const replyIdsOf = (rs: ReadonlyArray<{ key: string; route: string; distance: number }>) => rs.filter((r) => r.route === "reply" && r.distance <= NEAR_OPINION_BAND).map((r) => (r.key.startsWith("msg:") ? r.key.slice(4) : r.key)).slice(0, 30);
    const early = parallel ? replyIdsOf(rows0.map((h) => ({ key: h.source_key, route: String(h.actual?.route ?? ""), distance: h.distance }))) : [];
    const earlyTx = parallel && early.length ? Promise.resolve(sb.from("messages").select("id, text").in("id", early)).catch(() => ({ data: null })) : null;
    // 一番近い番の要約（伏せ済みの状況の文）。試験の写しは一番近い番の分だけ入っている（作業員8 82ecdb4e）
    const { data: meta } = rows0.length ? await turnMetaQuery(sb, rows0.slice(0, 5).map((h) => h.source_key)) : { data: [] };
    mark("reply_texts");
    const sitOf = new Map(((meta ?? []) as Array<{ source_key: string; situation: string | null }>).map((m) => [m.source_key, m.situation]));
    const rows: NearTurnRow[] = rows0.map((h) => ({ key: h.source_key, distance: h.distance, route: h.actual!.route as "aix" | "reply", aix: h.actual?.aix ?? null, picker: h.actual?.picker ?? null, situation: sitOf.get(h.source_key) ?? null, focus: h.focus ?? null }));
    textRows = rows; // #1890: 地図の段の行に重点（約束の文の読みの後）と状況の文を写す（同じ物を指す）
    // 2026-11-07 統括役の決め (a): 重点（focus）は「ピックアップしてお送り」の約束の文を propose に分けていた（nop4-on）。
    //   返信の番は、竹内さんの実際の最初の文が約束の形（探してお送り・確認させて頂きます・作成しお送り）なら約束（promise_make）として数える
    // 2026-11-12 作業員23（根C・CONDUCTOR_NEAR_ANATOMY=on の時だけ・既定 off）: 同じ近い返信の番の文から、誘導先・継続の約束・期日・締め・推す点の多数派（文は渡さない・種類と割合だけ）
    try {
      const replyIds = replyIdsOf(rows);
      if (replyIds.length) {
        const { data: tx } = earlyTx && replyIds.join(",") === early.join(",") ? await earlyTx : await sb.from("messages").select("id, text").in("id", replyIds);
        const promiseOf = new Map(((tx ?? []) as Array<{ id: string; text: string | null }>).map((m) => [m.id, isPromiseText(m.text ?? "")]));
        for (const r of rows) { const id = r.key.startsWith("msg:") ? r.key.slice(4) : r.key; if (r.route === "reply" && promiseOf.get(id)) r.focus = "promise_make"; }
        if (nearAnatomyOn()) {
          const textOf = new Map(((tx ?? []) as Array<{ id: string; text: string | null }>).map((m) => [m.id, m.text ?? ""]));
          const list = replyIds.map((id) => textOf.get(id) ?? "").filter((t) => t.trim() && !APPLY_DOCS_RE.test(t)).map(turnAnatomyOf);
          anatomyLine = nearAnatomyLine(nearAnatomyMajority(list));
        }
      }
    } catch { /* 読めなければ重点のまま */ }
    mark("exemplar");
    const op = nearOpinion(rows, { minShare: o.minShare ?? NEAR_OPINION_MIN_SHARE });
    if (!op) { mark("done"); return done({ op: null, line: "", inBand: rows.length }); }
    // 一番近い同じ一手の番の、竹内さんの実際の最初の文（伏せる: その会話の表示名・連絡先）
    let tText: string | null = null;
    try {
      const mid = op.exemplar.key.startsWith("msg:") ? op.exemplar.key.slice(4) : op.exemplar.key;
      const { data: msg } = await sb.from("messages").select("text, conversation_id, created_at").eq("id", mid).maybeSingle();
      const m = msg as { text: string | null; conversation_id: string; created_at: string } | null;
      // 2026-11-07 統括役の条件 ③: 申込の書類以降の番の文は渡さない（DeepSeek の線 loadDeepseekCutoff と同じ線・読めない時も渡さない）
      const { loadDeepseekCutoff, NO_CUTOFF } = await import("@/app/lib/post-apply");
      // NEAR_OPINION_PARALLEL=on: 表示名の読み（同じ URL）を申込の線の読みと同時に始める（使うのは線の内側の時だけ）
      const convEarly = parallel && m?.text ? Promise.resolve(sb.from("conversations").select("customer_name, call_name").eq("id", m.conversation_id).maybeSingle()).catch(() => ({ data: null })) : null;
      const cut = m ? await loadDeepseekCutoff(sb as unknown as Parameters<typeof loadDeepseekCutoff>[0], m.conversation_id) : null;
      const okByCut = cut === NO_CUTOFF || (typeof cut === "string" && !!m && Date.parse(m.created_at) > Date.parse(cut));
      if (m?.text && okByCut && !APPLY_DOCS_RE.test(m.text)) {
        const { data: conv } = convEarly ? await convEarly : await sb.from("conversations").select("customer_name, call_name").eq("id", m.conversation_id).maybeSingle();
        const { maskPII } = await import("@/app/lib/pii-mask");
        // 2026-12-27 統括役: 表示名だけでは竹内さんの文の頭の「〇〇さん」（呼び名・かな・英字）が残り、他のお客様の名前がブレインの材料に入り得た
        //   （頭の名前が表示名に無い竹内さんの送信 149通／71会話）。手本の表（11/04）と同じ伏せ＝compose-name-mask の1か所を通す
        const { otherCustomerNameTokens, maskOtherCustomerNames } = await import("@/app/lib/compose-name-mask");
        const cv = conv as { customer_name?: string | null; call_name?: string | null } | null;
        const tokens = otherCustomerNameTokens({ customerName: cv?.customer_name ?? null, callName: cv?.call_name ?? null, staffTexts: [m.text] });
        tText = maskContactBits(maskPII(maskOtherCustomerNames(m.text, tokens)));
        if (/^\s*\[(?:画像|スタンプ)\]\s*$/.test(tText)) tText = null;
      }
    } catch { tText = null; }
    mark("done");
    const line0 = nearOpinionLine(op, tText);
    const res: NearOpinionResult = { op, line: anatomyLine && op.move === "返信" && line0 ? `${line0}\n${anatomyLine}` : line0, inBand: rows.length };
    // #1793: 読む側の1行（他のお客様の言葉なし）を trace に。作れない時は諦める（ここで投げるとブレインの材料の1行まで落ちる）
    try { if (trace && res.line) trace.read = nearOpinionReadLine(op); } catch { /* 読む側の1行だけ無し */ }
    if (tText) exemplarText = { key: op.exemplar.key, text: tText }; // #1890: 並べ替えた手本が同じ番の時だけ受け取りが使う
    return done(res); // 返す値を作り終えてから ok（作る途中の例外は下の err）。地図の段は列の読みを待ってから ok
  } catch {
    markNearOpinionEnd(trace, "err");
    return null;
  }
}

/** 入口の意見で数える近い番（純関数・今の番より前・返信か AIX の番）。2026-11-07 作業員8: 試験の写しの台本が同じ関数で後ろの読みを先に控える */
export function nearOpinionRows<T extends { turn_at?: string | null; actual: { route?: string } | null }>(hits: ReadonlyArray<T>, tNow: number): T[] {
  return hits.filter((h) => (h.actual?.route === "aix" || h.actual?.route === "reply") && (!h.turn_at || Date.parse(h.turn_at) < tNow));
}
/** 近い番の状況の文の読み（問い合わせの形を1か所に・台本と同じ URL になる） */
export function turnMetaQuery(sb: SupabaseClient, keys: ReadonlyArray<string>) {
  return sb.from("conductor_turn_vectors").select("source_key, situation").in("source_key", [...keys]);
}
/** #1890 地図の鍵の列（今の形・off の URL） */
export const NEAR_MAP_COLS = "source_key, route_node, route_substate, situation";
/** #2003 L2 の3段目: 行の時刻と次の駅の札（direction_detail の later＝[{ n 駅, d 日 }]・木の作りと同じ道）を足した列（地図の段の番は on と off の両方でこの形）。
 *  時刻は試験の控えで、今の番より後に分かった札を切るのに使う（exam-frozen-input の keyedLaterCutBody） */
export const NEAR_MAP_COLS_LATER = `${NEAR_MAP_COLS}, turn_at, later:direction_detail->later`;
/** #1890 地図の鍵の列の読み（線 0.3 の行の駅・細かい状態・状況の文・80件まで1回）。形は1か所（試験の写しの台本 exam-near-followups が同じ URL で先に控える）。
 *  2026-12-30 #2003 L2: later＝次の駅の札も同じ読みで（読みは1本のまま・既定は今の URL） */
export function nearMapColsQuery(sb: SupabaseClient, keys: ReadonlyArray<string>, o: { later?: boolean } = {}) {
  return sb.from("conductor_turn_vectors").select(o.later ? NEAR_MAP_COLS_LATER : NEAR_MAP_COLS).in("source_key", [...keys]);
}
/** 列の読みの行 → 鍵ごとの列（純関数・later は later つきで読んだ時だけ持つ） */
export type NearMapCol = { node: string | null; sub: string | null; situation: string | null; later?: unknown };
export function nearMapColsOf(data: ReadonlyArray<{ source_key: string; route_node?: string | null; route_substate?: string | null; situation?: string | null; later?: unknown }>, withLater: boolean): Map<string, NearMapCol> {
  return new Map(data.map((r) => [r.source_key, withLater ? { node: r.route_node ?? null, sub: r.route_substate ?? null, situation: r.situation ?? null, later: r.later ?? null } : { node: r.route_node ?? null, sub: r.route_substate ?? null, situation: r.situation ?? null }]));
}
/** 列を鍵で（読めない・誤りは null＝受け取りは今の答えのまま・投げない）。
 *  2026-12-30 #2003 L2: o.later の時は later つきで読み、誤りで落ちた時だけ今の形で読み直す（o.got.later＝later つきで読めた・o.got.reread＝読み直した）。
 *  0行で返った時は読み直さない（今の形でも同じ0行＝読みを増やすだけ・統括役 12/30 20時台） */
async function nearMapColsRead(sb: SupabaseClient, keys: ReadonlyArray<string>, o: { later?: boolean; got?: { later: boolean; reread?: boolean } } = {}): Promise<Map<string, NearMapCol> | null> {
  if (!keys.length) return new Map();
  const read = async (later: boolean): Promise<Map<string, NearMapCol> | null> => {
    try {
      const { data, error } = await nearMapColsQuery(sb, keys, { later });
      if (error || !data) return null;
      // 2026-12-31 統括役（tsc-bundle-1231a）: select の字（later:direction_detail->later）は型の読み手が読めず ParserError の型になる＝unknown を挟んで受ける（型だけ・動きは同じ）
      return nearMapColsOf(data as unknown as Array<{ source_key: string; route_node: string | null; route_substate: string | null; situation: string | null; later?: unknown }>, later);
    } catch { return null; }
  };
  if (o.later) {
    const m = await read(true);
    if (m) { if (o.got) o.got.later = true; return m; }
    if (o.got) o.got.reread = true;
  }
  return read(false);
}
