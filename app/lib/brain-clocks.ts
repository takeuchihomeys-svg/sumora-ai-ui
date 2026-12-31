// app/lib/brain-clocks.ts — ブレインの道の時計の正本（1行＝1つの時計: 何を待つか・何秒・どこ・切れたら何を失うか・毎日の物差し・直しのスイッチと段）と、
//   朝の赤の判定・時計の見落としを止める読み（純関数・LLM なし・DB なし・ファイルは呼ぶ側が渡す）
//
// 2026-12-26 作業員W2（台帳 #1834・KB 194847ce【決定】P1・統括役の頼み ②③）:
//   竹内さん 12/26 14時台「時間切れって原因ないなんか、もっとタイムオーバーになるところをちょっと時間増やしたらいいんじゃない？
//     時間切れにならへんようにさ、そこもちゃんと改善したらいいんじゃない？時間切れのままそのまま OK にしてるんか。」
//   見つけた形: 物差し（brain:material_timeout:*）はあったのに赤と台帳につながっていなかった（近い番の意見 12/25 88.9% を放っておいた）。
//     しかも物差しがあるのは 3つの時計だけ。12/26 の正本はブレインの道の時計 45（受け口 10・待ち 5・材料 14・入口 7・本体 4・書き手 5）で、
//     待つだけの2つを除く 40 は時間切れを数えていない（下の meter: null＝穴）。ブレインの前（材料と入口）の 21 のうち物差しは 3。
//   この正本でやる事:
//     ① 時計を全部ここに1行で持つ（行番号は動くので使わない・ファイルの一節 anchor で場所を持つ）
//     ② 時計の見落としを止める: BRAIN_CLOCK_FILES の setTimeout( と AbortSignal.timeout( は、どれもここの行の anchor の近く（上 CLOCK_ANCHOR_WINDOW 行）に
//        無いといけない・数も合わないといけない（試験 app/lib/__tests__/brain-clocks.test.ts）＝時計を足したらここに1行足さないと試験が止める
//     ③ 毎朝: 物差しのある時計の時間切れが CLOCK_RED_PCT % を超えた・物差しが止まった → 流れの点検（scripts/check-improve-flow.ts）の
//        brain_clock_timeout の行が赤 → 台帳に priority 0 の1行（scripts/lib/improve-flow-bottlenecks.ts）
//   12/26 15時の本番の数（読むだけ・私の数え）:
//     材料を組み終えた秒（digest.itm の2つ目・ブレインの関数の始めから）7日 211番 平均 19.0秒（中央 18.5・p90 23.6・最大 35.9）／入口を始めた秒 平均 16.2秒
//     → 入口の答え（conductor_intake・gpt 平均 4.4秒）が材料の締めに間に合った番 0/211（itm の3つ目）
//     ブレインの 90秒（degradation:T3 brain_race_timeout_90s）3日 0本（T3 の 11本は全部 brain_returned_null）・直接の起動 3秒の切れ 3日 2本（どちらも Vercel のログだけ）
//     DB の読み1本: iad1 平均 358ms・sin1 50ms（KB 6535a5b5）＝ブレインの道の口は全部 iad1（vercel.json に regions なし）
//   ★ 時計を足す・秒を変える・物差しを足したら、ここの1行も直す（試験が数の食い違いで止める）。待ちを延ばす前に、遅い元（距離・順番の読み・同じ読みの重なり）を数える。

/** どの段の時計か: entry＝LINE の受け口／wait＝ブレインの前の待ち／material＝ブレインの材料／intake＝統括の入口／brain＝ブレインの本体／reply＝返信の書き手の材料 */
export type ClockLayer = "entry" | "wait" | "material" | "intake" | "brain" | "reply";
/** race＝Promise.race で先に終えた方／abort＝fetch を中断／sleep＝決まった秒だけ待つ（切れて失う物は無い）／budget・within・client＝呼ぶ関数に秒を渡す（setTimeout はその中） */
export type ClockKind = "race" | "abort" | "sleep" | "budget" | "within" | "client";
/** 毎日の物差し（quality_daily・scope=all）。timeout_pct＝値が時間切れの割合／in_time_pct＝値が間に合った割合（時間切れ＝100−値） */
/** gate＝行が出るのはこのスイッチが本番でお客様の番に効いている（all・pct の一部）時だけの物差し（2026-12-29 作業員W1・#1964 ①）。
 *  効いていない（off・yuma・記録だけ）間は行が無くて当たり前＝赤にしない（clockReadings の "off"）。段は流れの点検が BrainClockFacts.gateLive で渡す */
export type ClockMeter = { metric: string; sense: "timeout_pct" | "in_time_pct"; gate?: string };
export type BrainClock = {
  id: string;
  /** 何を待つか */
  ja: string;
  /** 待つ ms（スイッチで変わる物は今の既定・msNote に出所） */
  ms: number;
  msNote?: string;
  file: string;
  /** ファイルの中の一節（時計の行か、その上 CLOCK_ANCHOR_WINDOW 行の中）。ちょうど sites 回出る */
  anchor: string;
  /** anchor の近くの時計の数（既定 1）。同じ時計を2か所で使う時だけ 2 */
  sites?: number;
  layer: ClockLayer;
  kind: ClockKind;
  /** 切れたら何を失うか（sleep は「失う物なし・この秒は必ずかかる」） */
  loses: string;
  /** 毎日の時間切れの物差し。null＝数えていない（穴） */
  meter: ClockMeter | null;
  /** 物差しは無いが印が残る所（日の数にする道の候補） */
  trace?: string;
  /** 直しのスイッチと段（12/26 15時に読んだ物。env は読んでいない＝暗号を解かない） */
  fix?: string;
};

/** 時計の見落としを読むファイル（ブレインの道: LINE の受け口 → 下書きの口 → ブレイン → 返信の書き手） */
export const BRAIN_CLOCK_FILES: ReadonlyArray<string> = [
  "app/api/line-webhook/route.ts",
  "app/lib/line-webhook-text.ts",
  "app/api/generate-draft-bg-async/route.ts",
  "app/lib/material-prefetch-server.ts",
  "app/lib/station-expect-server.ts", // 2026-12-28 作業員W1（#1964）: 駅の想定の表の読み（材料の先読みが始め、地図の文の所で待つ）
  "app/lib/map-tree-server.ts", // 2026-12-28 作業員W1（#2004 ④）: 地図の木の読み（同じ形・材料の先読みが始め、地図の文の所で待つ）
  "app/lib/conductor-intake-server.ts",
  "app/lib/brain-core.ts",
  "app/lib/brain-read-first.ts", // 2026-12-29 作業員W1（#2064 3案・既定 off）: ② の読みを待つ時計（callBrain の入れ物の中）
  "app/api/generate-reply/route.ts",
];
/** 時計の行から上に何行までを anchor の近くとみるか */
export const CLOCK_ANCHOR_WINDOW = 8;
/** 赤の線（時間切れの割合 %・これを超えたら赤） */
export const CLOCK_RED_PCT = 10;
/** 日の番がこれ未満なら赤にしない（少ない日の揺れ） */
export const CLOCK_MIN_N = 10;
/** 物差しの一番新しい日が今日（JST）からこの日数より古ければ「止まった」＝赤 */
export const CLOCK_METER_STALE_DAYS = 2;

const LW = "app/api/line-webhook/route.ts";
const LWT = "app/lib/line-webhook-text.ts";
const BG = "app/api/generate-draft-bg-async/route.ts";
const MPS = "app/lib/material-prefetch-server.ts";
const SXS = "app/lib/station-expect-server.ts";
const MTS = "app/lib/map-tree-server.ts";
const CI = "app/lib/conductor-intake-server.ts";
const BC = "app/lib/brain-core.ts";
const BRF = "app/lib/brain-read-first.ts";
const GR = "app/api/generate-reply/route.ts";

/** ブレインの道の時計（流れの順） */
export const BRAIN_CLOCKS: ReadonlyArray<BrainClock> = [
  // ── LINE の受け口（line-webhook・iad1）──
  { id: "lw_group_summary", ja: "LINE の群れの名前と絵の読み", ms: 5_000, file: LW, anchor: "fetch(`https://api.line.me/v2/bot/group/${groupId}/summary`", layer: "entry", kind: "abort", loses: "群れの名前と絵（画面の表示だけ・ブレインの材料ではない）", meter: null },
  { id: "lw_member_profile", ja: "群れの中の人の名前の読み", ms: 5_000, file: LW, anchor: "async function fetchMemberProfile(", layer: "entry", kind: "abort", loses: "話した人の名前（画面の表示・スタッフかの見分けは別の道）", meter: null },
  { id: "lw_member_count", ja: "群れの人数の読み", ms: 5_000, file: LW, anchor: "async function fetchMemberCount(", layer: "entry", kind: "abort", loses: "群れの人数（画面の表示だけ）", meter: null },
  { id: "lw_file_fetch", ja: "LINE のファイルの本体の取り出し", ms: 15_000, file: LW, anchor: "AbortSignal.timeout(15_000)", layer: "entry", kind: "abort", loses: "お客様が送ったファイル（PDF 等）の保存＝ブレインと書き手が中身を読めない", meter: null, trace: "Vercel のログだけ" },
  { id: "lw_image_vision", ja: "画像の読み取り（Vision で書き起こしと種類）", ms: 12_000, file: LW, anchor: "AbortSignal.timeout(12_000)", layer: "entry", kind: "abort", loses: "画像の中身（[画像] のまま）＝ブレインが中身を見ずに判断する", meter: null, trace: "messages.text が [画像] のまま残る" },
  { id: "lw_image_fetch", ja: "LINE の画像の本体の取り出し", ms: 10_000, file: LW, anchor: "AbortSignal.timeout(10_000)", layer: "entry", kind: "abort", loses: "画像の保存（image_url が空のまま）＝読み取りもされない", meter: null },
  { id: "lw_image_read_wait", ja: "画像の読み取りを待ってからブレインを動かす（画像の通の後）", ms: 25_000, msNote: "IMAGE_READ_WAIT_MS", file: LW, anchor: "setTimeout(resolve, IMAGE_READ_WAIT_MS)", sites: 2, layer: "wait", kind: "race", loses: "読み取りが終わる前にブレインが動く（画像の中身を見ない判断）", meter: null },
  { id: "lwt_profile", ja: "お客様の LINE の名前の読み", ms: 5_000, file: LWT, anchor: "fetch(`https://api.line.me/v2/bot/profile/${userId}`", layer: "entry", kind: "abort", loses: "お客様の表示名（新しい会話の名前）", meter: null },
  { id: "lwt_bg_trigger", ja: "下書きの口（generate-draft-bg-async）を直接起こす", ms: 3_000, file: LWT, anchor: "await fetch(`${baseUrl}/api/generate-draft-bg-async`", layer: "entry", kind: "abort", loses: "直接の起動（届かなければ cron generate-pending-drafts の拾いまでブレインが動かない）", meter: null, trace: "Vercel のログ [line-webhook] direct bg-async trigger failed（12/23〜26 の3日 2本）" },
  { id: "lwt_line_push", ja: "LINE へ送る（受け取りの知らせ・作業の自動の知らせ・エリアの変わりの知らせ）", ms: 10_000, file: LWT, anchor: "fetch(\"https://api.line.me/v2/bot/message/push\"", sites: 3, layer: "entry", kind: "abort", loses: "知らせの1通（ブレインの材料ではない）", meter: null },
  { id: "lwt_resolve_area", ja: "エリアの読み（resolve-area・sin1 の口を iad1 から呼ぶ）", ms: 15_000, file: LWT, anchor: "await fetch(`${baseUrl}/api/resolve-area`", layer: "entry", kind: "abort", loses: "希望エリアの変わりの知らせ", meter: null },
  // ── 下書きの口（generate-draft-bg-async・iad1）──
  { id: "bg_cond_extract", ja: "お客様の条件の抜き出し（Haiku）", ms: 12_000, file: BG, anchor: "signal: AbortSignal.timeout(12_000)", layer: "wait", kind: "abort", loses: "条件の欄の自動の書き足し", meter: null },
  { id: "bg_burst_wait", ja: "続けて届く通をまとめるための待ち（直接の起動の時だけ）", ms: 8_000, file: BG, anchor: "await new Promise<void>((resolve) => setTimeout(resolve, 8000));", layer: "wait", kind: "sleep", loses: "失う物なし・この 8秒は毎回かかる（BRAIN_MATERIAL_PARALLEL が on なら待ちの間に材料を先に読む・既定 off）", meter: null, fix: "BRAIN_MATERIAL_PARALLEL（段の表に行なし＝既定 off・#1831 W1）" },
  { id: "bg_image_wait_poll", ja: "画像の読み取りの終わりを 1.5秒ごとに見る（上限 12秒）", ms: 1_500, msNote: "上限 IMAGE_READ_WAIT_MS 12秒（下書きの口の中の値）", file: BG, anchor: "await new Promise<void>((resolve) => setTimeout(resolve, 1500));", layer: "wait", kind: "sleep", loses: "上限を過ぎると読み取りの前にブレインが動く", meter: null, trace: "Vercel のログ brain:image-read-wait の waitedMs" },
  { id: "bg_brain_90s", ja: "ブレイン全体（runBrainWithFollowups）", ms: 90_000, file: BG, anchor: "setTimeout(() => resolve(BRAIN_TIMEOUT), 90_000)", layer: "brain", kind: "race", loses: "ブレインの判断（T3＝ブレインなしの下書き）", meter: null, trace: "Vercel のログ degradation:T3 brain_race_timeout_90s（12/23〜26 の3日 0本）" },
  { id: "bg_quoted_image", ja: "引用された画像の読み取りの待ち", ms: 15_000, file: BG, anchor: "quotedDetailPromise,", layer: "wait", kind: "race", loses: "引用先の画像の中身（書き手が見ない）", meter: null, trace: "Vercel のログ quoted:image-detail-wait" },
  { id: "bg_burst_rerun", ja: "分析中に届いた通でのブレインの読み直し", ms: 45_000, file: BG, anchor: "runBrainWithFollowups(convId, latestTarget, { origin: brainOrigin })", layer: "brain", kind: "race", loses: "新しい通を見たブレインの判断（T2＝古い判断のまま）", meter: null, trace: "Vercel のログ [bg-async] burst brain rerun: null(T2 fallback)" },
  { id: "bg_reply_fetch", ja: "返信の書き手（generate-reply）を呼ぶ", ms: 180_000, file: BG, anchor: "setTimeout(() => controller.abort(), 180000)", layer: "reply", kind: "abort", loses: "下書き（出ない）", meter: null },
  // ── ブレインの材料（brain-core・先読み material-prefetch-server）──
  { id: "brain_llm_client", ja: "ブレインの Claude の1回の呼び出し（共有の client）", ms: 60_000, file: BC, anchor: "const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, timeout: 60_000", layer: "brain", kind: "client", loses: "その呼び出しの答え（maxRetries 0＝やり直さない）", meter: null },
  // 2026-12-29 作業員W1（台帳 #2064 の3案・既定 off）: ② の読みを待つ（切れたら今の1回＝off と同じ送る文・ブレインの 90秒 T3 の内）。秒の数は digest.rft・切れは digest.rfs の 2:read_timeout／2:intake_timeout（scripts/audit-read-step.ts が案ごとに数える）
  { id: "brain_read_first_wait", ja: "② の読みを待つ（案2＝1回目のブレインの答え・案1＝入口の統括の答え・BRAIN_READ_FIRST／BRAIN_READ_INTAKE が on の番だけ）", ms: 20_000, msNote: "案2 READ_FIRST_READ_MS 20_000（1回目の呼び出しから）・案1 READ_INTAKE_WAIT_MS 8_000（ブレインの呼び出しの時から）・どちらも既定 off", file: BRF, anchor: "const withTimeout = <T,>(p: PromiseLike<T>, ms: number)", layer: "brain", kind: "race", loses: "② の読み（今の1回に合流＝off と同じ送る文・判断は今のまま）", meter: null, trace: "digest.rfs の 2:read_timeout／2:intake_timeout と digest.rft（ms）" },
  { id: "mat_near_opinion", ja: "近い番の意見（竹内さんの似た番の RAG）", ms: 5_000, msNote: "nearOpinionWaitMs()＝NEAR_OPINION_WAIT on 5秒／off 2秒", file: BC, anchor: "mpf.register(\"nearOpinion\"", layer: "material", kind: "race", loses: "似た番で竹内さんが選んだ一手の割合（入口とブレインが知らずに判断）", meter: { metric: "brain:material_timeout:near_opinion", sense: "timeout_pct" }, trace: "digest.nop=timeout・digest.noe（clock／timeout）", fix: "NEAR_OPINION_WAIT・NEAR_OPINION_TOP2（段の表 all・12/26 14:51 統括役）" },
  { id: "mat_sent_bundles", ja: "送った物件の束の読み", ms: 4_000, file: BC, anchor: "mpf.register(\"sentBundles\"", layer: "material", kind: "race", loses: "送った物件の束（何をいつ送ったか）", meter: null },
  { id: "mat_customer_memo", ja: "お客様のメモ（場面で要る種類・伝えた事・気持ちの流れ）", ms: 5_000, file: BC, anchor: "mpf.register(\"customerMemo\"", layer: "material", kind: "race", loses: "お客様のメモの1行", meter: null },
  { id: "mat_pt_note", ja: "物件ごとの状況の台帳の要約（先読み）", ms: 8_000, file: MPS, anchor: "ptNote: async () =>", layer: "material", kind: "race", loses: "物件ごとの今の状況の行", meter: null },
  { id: "mat_reapply", ja: "申込から戻ったお客様の行（先読み）", ms: 4_000, file: MPS, anchor: "reapply: async () =>", layer: "material", kind: "race", loses: "前の申込の結末の行", meter: null },
  { id: "mat_offline", ja: "電話・来店の結果の行（先読み）", ms: 5_000, file: MPS, anchor: "loadOfflineResultLineWithin(5_000", layer: "material", kind: "within", loses: "電話や来店で分かった事（KB の根本②「電話の結果が見えない」）", meter: null },
  // 2026-12-28 作業員W1（#1964・統括役 12/28 11時台「正本に1行・meter は今は null（trace 付き）で OK・on にする時に名前を入れる」）:
  //   meter が null だったのは、既定 off で行が出ない間に物差しを付けると clockTimeoutVerdict が「物差しが無い」で毎朝赤にするため
  // 2026-12-29 作業員W1（#1964 ①・統括役 12/29 12時台「on の前の2つを済ませる: 時計の行 mat_station_expect にメーターの名前を入れ…3→4」）:
  //   物差しを入れ、gate に STATION_EXPECT_LINE を持つ＝本番で効いていない間は行が無くても赤にしない（効いたら行が無い・止まった＝赤）
  { id: "mat_station_expect", ja: "駅の想定の表の読み（quality_daily route:station_expect の1行・先読みで始めて地図の文の所で待つ）", ms: 1_500, msNote: "STATION_EXPECT_TIMEOUT_MS（読みの始めから数える・読めた答えは30分置く）", file: SXS, anchor: "timer.h = setTimeout(() => res(timedOut())", layer: "material", kind: "race", loses: "駅の想定の1行（地図の文は今のまま・判断は変えない）", meter: { metric: "brain:material_timeout:station_expect", sense: "timeout_pct", gate: "STATION_EXPECT_LINE" }, trace: "digest.sxt（読みの ms|ok）と mtk の station_expect_timeout（朝の数 brain:material_timeout:station_expect は scripts/lib/ext-speed-daily.ts が sxt のある日だけ書く）", fix: "STATION_EXPECT_LINE 既定 off（#1964）" },
  // 2026-12-28 作業員W1（#2004 ④・統括役 12/28 13時台の OK「#1964 と同じ 1.5秒と置き時間」）: mat_station_expect と同じ形・meter は on にする時に名前を入れる（off の間は行が出ない）
  { id: "mat_map_tree", ja: "地図の木の読み（quality_daily route:map_tree の1行・先読みで始めて地図の文の所で待つ）", ms: 1_500, msNote: "MAP_TREE_TIMEOUT_MS（読みの始めから数える・読めた答えは30分置く）", file: MTS, anchor: "timer.h = setTimeout(() => res(timedOut())", layer: "material", kind: "race", loses: "木の節の1行（地図の文は今のまま・判断は変えない）", meter: null, trace: "digest.mtt（読みの ms|ok）と mtk の map_tree_timeout（朝の数 brain:material_timeout:map_tree は scripts/lib/ext-speed-daily.ts が mtt のある日だけ書く）", fix: "MAP_TREE_LINE 既定 off（#2004）" },
  // 2026-12-28 作業員W1（#2003・竹内さんの OK 問い 5a11a98c「足す（オススメ）」・KB 008d55cd）: 木の読みの残りの時間で表 map_tree_nodes の列 by_conv を読む（木の1行に印 byConvIn がある晩だけ・mat_map_tree の 1.5秒の内）
  { id: "mat_map_tree_by_conv", ja: "地図の木の会話で数えた申込の列の読み（表 map_tree_nodes の by_conv・木の1行に印 byConvIn がある晩だけ）", ms: 1_350, msNote: "MAP_TREE_TIMEOUT_MS − 木の1行の読みにかかった ms − MAP_TREE_BY_CONV_MARGIN_MS 150（mat_map_tree の内・残りが無ければ読まない）", file: MTS, anchor: "timer.h = setTimeout(() => res(null), ms)", layer: "material", kind: "race", loses: "逆算の道の「申込まで N会話」（番の数に戻る・木の1行と道は出る）", meter: null, trace: "Vercel のログ map-tree:by-conv-missing（why 時間切れ）・読みの答えの byConv none は5分だけ置く", fix: "MAP_TREE_ROUTES_LINE 既定 off（#2003）" },
  { id: "mat_property_threads", ja: "物件ごとの状況の台帳（指す物を解く・文書の要点の対象選び）", ms: 6_000, file: BC, anchor: "const loadPtOnce = () =>", layer: "material", kind: "race", loses: "お客様の言葉が指す物件と、資料の要点の対象", meter: null },
  { id: "mat_contract_doc", ja: "対象のお部屋の資料（契約の条件）の読み", ms: 6_000, file: BC, anchor: "loadContractMaterial({ conversationId, name: fr.name", layer: "material", kind: "race", loses: "資料の要点の1行（駐車場・契約の条件）", meter: null, trace: "ログ brain:focus-doc-digest skipped: timeout" },
  { id: "mat_vague_ref", ja: "あいまいな指し（「あの物件」）の調べ", ms: 8_000, msNote: "budgetMs（関数の中で切る）", file: BC, anchor: "budgetMs: 8_000", layer: "material", kind: "budget", loses: "指す物の見当", meter: null },
  { id: "mat_apply_reach", ja: "この場面で申込まで届いた割合", ms: 5_000, file: BC, anchor: "loadReachNote(resolveReplyScene(", layer: "material", kind: "race", loses: "申込まで届いた割合の行", meter: null },
  { id: "mat_owner_book", ja: "竹内さんの考え方の本（ブレイン）", ms: 2_500, file: BC, anchor: "ownerBookForTurn(supabase, { scene: sceneNow", layer: "material", kind: "race", loses: "考え方のカード（最大3枚）", meter: null, trace: "line_watch_turns.materials の brain.ownerBook.timeout" },
  { id: "mat_room_photo_threads", ja: "お部屋の写真の手元の確かめ（台帳・依頼の時点）", ms: 8_000, file: BC, anchor: "loadPropertyThreads(conversationId, { asOf: reqAt })", layer: "material", kind: "race", loses: "写真が手元にあるかの見分け（確かめの AIX に倒れる）", meter: null },
  { id: "mat_threads_8s", ja: "物件ごとの状況の台帳（後ろの読み）", ms: 8_000, file: BC, anchor: "await Promise.race([loadPropertyThreads(conversationId), new Promise<null>((r) => setTimeout(() => r(null), 8_000))])", layer: "material", kind: "race", loses: "物件ごとの状況（後ろの判断の材料）", meter: null },
  { id: "mat_room_material", ja: "対象のお部屋の資料の行", ms: 6_000, file: BC, anchor: "loadRoomMaterialLines({ conversationId, name: focusRoomForMaterial.name", layer: "material", kind: "race", loses: "お部屋の資料の行", meter: null },
  // ── 統括の入口（conductor_intake）──
  { id: "intake_llm", ja: "統括の入口の LLM の呼び出し", ms: 8_000, msNote: "o.timeoutMs ?? 8_000（ブレインは渡していない）・2026-12-29 作業員W1（#2064 案1）: BRAIN_READ_INTAKE（既定 off）が on の時だけ READ_INTAKE_TIMEOUT_MS 12_000（欄 read の字数の分・DeepSeek の比べの道も同じ秒）", file: CI, anchor: "signal: AbortSignal.timeout(timeoutMs)", layer: "intake", kind: "abort", loses: "入口の重点と確かめる順", meter: null },
  { id: "intake_done_wait", ja: "入口の答えを待つ共有の時計（最初に呼んだ所から 4秒）", ms: 4_000, msNote: "MATERIAL_PRIORITY が on の時だけ待つ（既定 shadow＝下の 0秒）", file: BC, anchor: "const intakeDoneGet = () =>", layer: "intake", kind: "race", loses: "入口の重点（材料の並べ替えと統括の重点）", meter: null, fix: "MATERIAL_PRIORITY（段の表に行なし＝既定 shadow）" },
  { id: "intake_near_turns", ja: "入口に渡す近い番（liveNearTurns）", ms: 1_500, file: BC, anchor: "await Promise.race([liveNearTurns(supabase", layer: "intake", kind: "race", loses: "入口の近い番の重点", meter: null },
  { id: "intake_estimate", ja: "入口に渡す一番新しい見積の1行", ms: 1_500, file: BC, anchor: "erb.conductorIntakeEstimateOn()", layer: "intake", kind: "race", loses: "見積の送った日・合計・反応の1行", meter: null, fix: "CONDUCTOR_INTAKE_ESTIMATE（既定 off）" },
  { id: "intake_overdue", ja: "期日を過ぎた約束の読み（入口の統括）", ms: 1_500, msNote: "overdueReadClock＝OVERDUE_NOW_CLOCK on 4秒／off 1.5秒", file: BC, anchor: "co.overdueReadClock(", layer: "intake", kind: "race", loses: "期日を過ぎて果たしていないこちらの約束（入口が知らずに判断）", meter: { metric: "brain:material_timeout:overdue", sense: "timeout_pct" }, trace: "digest.mtk overdue_timeout", fix: "OVERDUE_NOW_CLOCK（段の表に行なし・11/25 から記録だけ）" },
  { id: "intake_take_now", ja: "材料の並べ替えの前に入口の答えを取る（待たない 0秒）", ms: 0, msNote: "MATERIAL_PRIORITY が on なら上の 4秒の時計", file: BC, anchor: "const run = mpMode === \"on\" ? await intakeDoneGet()", layer: "intake", kind: "race", loses: "入口の重点（その時に答えが無ければ材料は並べ替えない）", meter: null },
  { id: "intake_ready_check", ja: "材料を組み終えた時に入口の答えがあったか（待たない 0秒）", ms: 0, file: BC, anchor: "await Promise.race([intakeP.then((r) => !!r?.answer)", layer: "intake", kind: "race", loses: "入口の答え（ブレインの判断に間に合わない）", meter: { metric: "core:intake_reach:in_time", sense: "in_time_pct" }, trace: "digest.itm の3つ目（7日 0/211）" },
  { id: "jev_shadow", ja: "判断の点検（JEV・記録だけ）", ms: 5_000, file: BC, anchor: "materials, conversationId, timeoutMs: 5_000", layer: "brain", kind: "budget", loses: "点検の記録（判断は変えない）", meter: null },
  // ── 返信の書き手の材料（generate-reply）──
  { id: "gr_screenshot_vision", ja: "スクショの読み取り（Sonnet Vision）", ms: 30_000, file: GR, anchor: "signal: AbortSignal.timeout(30_000)", layer: "reply", kind: "abort", loses: "スクショの中身（手がかりに入らない）", meter: null },
  { id: "gr_customer_memo", ja: "お客様のメモ（書き手）", ms: 5_000, file: GR, anchor: "m.customerMemoReplyNoteFor(conversationId!", layer: "reply", kind: "race", loses: "書き手へのメモの1行", meter: null },
  { id: "gr_near_keep_share", ja: "近い番で継続の約束を添えた割合（了承・検討の番）", ms: 1_500, file: GR, anchor: "m.nearKeepShareFor(supabase, near.near.ids)", layer: "reply", kind: "race", loses: "継続の約束を添えるかの割合", meter: null },
  { id: "gr_owner_book", ja: "竹内さんの考え方の本（書き手）", ms: 2_500, file: GR, anchor: "ownerBookForTurn(supabase, { scene: replyScene", layer: "reply", kind: "race", loses: "書き手への考え方のカード", meter: null },
];

/** 見落としの読みで数える種類（setTimeout と AbortSignal.timeout が行に出る物）。budget・within・client は呼ぶ関数の中で切る＝この行には出ない */
const SCANNED_KINDS: ReadonlySet<ClockKind> = new Set(["race", "abort", "sleep"]);

/** ファイルの本文から時計の行（0 始まりの行の番号と、その行の時計の数） */
export function clockSiteLines(text: string): Array<{ line: number; count: number; text: string }> {
  const out: Array<{ line: number; count: number; text: string }> = [];
  const lines = String(text ?? "").split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const count = (lines[i].match(/setTimeout\(|AbortSignal\.timeout\(/g) ?? []).length;
    if (count) out.push({ line: i, count, text: lines[i].trim().slice(0, 160) });
  }
  return out;
}

const occurrences = (text: string, needle: string) => (needle ? String(text ?? "").split(needle).length - 1 : 0);

/**
 * 1つのファイルの時計の点検: ①正本に無い時計の行（上 CLOCK_ANCHOR_WINDOW 行の中にどの anchor も無い）②anchor の回数が sites と違う
 *   ③数の食い違い（ファイルの時計の数 ≠ 正本の数える種類の sites の合計）。どれも空なら正本とファイルが合っている
 */
export function clockFileProblems(file: string, text: string, clocks: ReadonlyArray<BrainClock> = BRAIN_CLOCKS): { unregistered: string[]; anchors: string[]; count: string | null } {
  const mine = clocks.filter((c) => c.file === file);
  const lines = String(text ?? "").split(/\r?\n/);
  const sites = clockSiteLines(text);
  const unregistered: string[] = [];
  for (const s of sites) {
    let covered = false;
    for (let j = Math.max(0, s.line - CLOCK_ANCHOR_WINDOW); j <= s.line && !covered; j++) covered = mine.some((c) => lines[j].includes(c.anchor));
    if (!covered) unregistered.push(`${file}:${s.line + 1} ${s.text}`);
  }
  const anchors = mine.filter((c) => occurrences(text, c.anchor) !== (c.sites ?? 1)).map((c) => `${c.id}: anchor が ${occurrences(text, c.anchor)} 回（正本は ${c.sites ?? 1}）`);
  const inFile = sites.reduce((a, s) => a + s.count, 0);
  const inCanon = mine.filter((c) => SCANNED_KINDS.has(c.kind)).reduce((a, c) => a + (c.sites ?? 1), 0);
  return { unregistered, anchors, count: inFile === inCanon ? null : `${file}: ファイルの時計 ${inFile}・正本 ${inCanon}` };
}

/** 正本の形の点検（id が重ならない・ファイルが読む名簿の中・秒が数・失う物が書いてある・物差しの名が重ならない） */
export function clockCanonProblems(clocks: ReadonlyArray<BrainClock> = BRAIN_CLOCKS): string[] {
  const out: string[] = [];
  const ids = new Set<string>();
  const metrics = new Set<string>();
  for (const c of clocks) {
    if (!c.id || ids.has(c.id)) out.push(`id が空か重なる: ${c.id}`);
    ids.add(c.id);
    if (!BRAIN_CLOCK_FILES.includes(c.file)) out.push(`${c.id}: 読む名簿に無いファイル ${c.file}`);
    if (!Number.isFinite(c.ms) || c.ms < 0) out.push(`${c.id}: 秒が数でない`);
    if (!c.ja?.trim() || !c.loses?.trim() || !c.anchor?.trim()) out.push(`${c.id}: 何を待つか・失う物・anchor のどれかが空`);
    if (c.sites != null && (!Number.isInteger(c.sites) || c.sites < 1)) out.push(`${c.id}: sites が 1 以上の整数でない`);
    if (c.meter) {
      if (!c.meter.metric.trim()) out.push(`${c.id}: 物差しの名が空`);
      if (metrics.has(c.meter.metric)) out.push(`${c.id}: 物差し ${c.meter.metric} を2つの時計で使っている（赤を2回数える）`);
      metrics.add(c.meter.metric);
      if (c.kind === "sleep") out.push(`${c.id}: sleep に時間切れの物差しは付けない（切れる物が無い）`);
      if (c.meter.gate !== undefined && !/^[A-Z][A-Z0-9_]*$/.test(c.meter.gate)) out.push(`${c.id}: gate はスイッチの名の形（大文字・数字・_）`);
    }
  }
  return out;
}

/** 物差しの名（毎朝読む quality_daily の metric） */
export const brainClockMetrics = (clocks: ReadonlyArray<BrainClock> = BRAIN_CLOCKS): string[] => [...new Set(clocks.map((c) => c.meter?.metric).filter((m): m is string => !!m))];

/** 2026-12-29 作業員W1（#1964 ①）: 物差しの gate のスイッチの名（流れの点検がこの名の本番の段を読んで BrainClockFacts.gateLive に渡す） */
export const brainClockGates = (clocks: ReadonlyArray<BrainClock> = BRAIN_CLOCKS): string[] => [...new Set(clocks.map((c) => c.meter?.gate).filter((g): g is string => !!g))].sort();

/** 物差しの無い時計（穴）。sleep は切れる物が無いので穴に数えない */
export const brainClockHoles = (clocks: ReadonlyArray<BrainClock> = BRAIN_CLOCKS): BrainClock[] => clocks.filter((c) => !c.meter && c.kind !== "sleep");

export type ClockMeterRow = { day: string; metric: string; value: number | null; n: number | null };
/** 流れの点検に渡す事実（check-improve-flow の brainClockFacts が集める）。today＝JST の今日。
 *  gateLive＝物差しの gate のスイッチごとに本番でお客様の番に効いているか（true＝all・pct の一部／false＝off・yuma・記録だけ）。名が無い・gateLive が無い＝段が分からない */
export type BrainClockFacts = { today: string; rows: ReadonlyArray<ClockMeterRow>; gateLive?: Readonly<Record<string, boolean>> | null };
/** off＝gate のスイッチが本番で効いていない（か段が分からず行も無い）ので数えない物差し（赤にしない）。それ以外は今まで通り */
export type ClockReading = { id: string; ja: string; metric: string; day: string | null; missPct: number | null; n: number | null; state: "red" | "ok" | "few" | "stale" | "none" | "off"; gate?: string };

const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000);

/** 物差しのある時計ごとの一番新しい日の時間切れの割合（in_time_pct は 100−値）と状態。
 *  2026-12-29 作業員W1（#1964 ①）: gate のある物差し（スイッチが本番で効いている時だけ行が出る）は、
 *    効いている（gateLive true）＝今まで通り（行が無い・止まった＝赤）／効いていない（false）＝新しい行があれば数え、無い・止まった行は off（赤にしない・戻した後も）／
 *    段が分からない＝新しい行・止まった行は今まで通り数え（流れていた物が止まった＝赤）、行が1本も無い時だけ off（始まっていない＝効く前。on なのに印が出ない形は
 *    印の置き場の見張り #1677 ③ が見る） */
export function clockReadings(f: BrainClockFacts, clocks: ReadonlyArray<BrainClock> = BRAIN_CLOCKS, o: { redPct?: number; minN?: number; staleDays?: number } = {}): ClockReading[] {
  const redPct = o.redPct ?? CLOCK_RED_PCT, minN = o.minN ?? CLOCK_MIN_N, staleDays = o.staleDays ?? CLOCK_METER_STALE_DAYS;
  const out: ClockReading[] = [];
  for (const c of clocks) {
    if (!c.meter) continue;
    const gate = c.meter.gate;
    const live = gate ? f.gateLive?.[gate] : undefined;
    const g = gate ? { gate } : {};
    const rows = f.rows.filter((r) => r.metric === c.meter!.metric && typeof r.day === "string" && r.day <= f.today && Number.isFinite(Date.parse(`${r.day}T00:00:00Z`))).sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
    const r = rows[0];
    if (!r) { out.push({ id: c.id, ja: c.ja, metric: c.meter.metric, day: null, missPct: null, n: null, state: gate && live !== true ? "off" : "none", ...g }); continue; }
    const v = typeof r.value === "number" && Number.isFinite(r.value) ? r.value : null;
    const missPct = v == null ? null : Math.round((c.meter.sense === "in_time_pct" ? 100 - v : v) * 10) / 10;
    const n = typeof r.n === "number" && Number.isFinite(r.n) ? r.n : null;
    const stale = dayDiff(f.today, r.day) > staleDays || missPct == null;
    const state: ClockReading["state"] = stale ? (gate && live === false ? "off" : "stale") : (n ?? 0) < minN ? "few" : missPct! > redPct ? "red" : "ok";
    out.push({ id: c.id, ja: c.ja, metric: c.meter.metric, day: r.day, missPct, n, state, ...g });
  }
  return out;
}

/** 流れの点検の判定（赤＝時間切れが線を超えた時計がある・物差しが止まった／無い。？＝集めていない・読めない） */
export function clockTimeoutVerdict(f: BrainClockFacts | null | undefined, clocks: ReadonlyArray<BrainClock> = BRAIN_CLOCKS): { state: "ok" | "bad" | "unknown"; why: string } {
  if (f === undefined) return { state: "unknown", why: "時計の物差しを集めていない" };
  if (f === null || typeof f.today !== "string" || !Array.isArray(f.rows)) return { state: "unknown", why: "時計の物差し（quality_daily）が読めない" };
  const all = clockReadings(f, clocks);
  const holes = brainClockHoles(clocks).length;
  const pct = (r: ClockReading) => `${r.ja} ${r.missPct}%（${r.n ?? "?"}番・${r.day}）`;
  // 2026-12-29 作業員W1（#1964 ①）: gate のスイッチが本番で効く前の物差しは数えない（赤にも「どれも 10% 以下」にも入れず、待ちとして名だけ出す）
  const off = all.filter((r) => r.state === "off");
  const rs = all.filter((r) => r.state !== "off");
  const red = rs.filter((r) => r.state === "red");
  const stale = rs.filter((r) => r.state === "stale" || r.state === "none");
  const few = rs.filter((r) => r.state === "few");
  const offNote = off.length ? `・スイッチが効く前で数えない物差し ${off.length}（${off.map((r) => `${r.ja}＝${r.gate}`).join("／")}）` : "";
  const tail = `${offNote}・物差しの無い時計 ${holes}（正本 app/lib/brain-clocks.ts の meter: null）`;
  if (!all.length) return { state: "bad", why: `物差しのある時計が 0${tail}` };
  if (!rs.length) return { state: "ok", why: `数える物差しが 0（どれもスイッチが効く前）${tail}` };
  const parts: string[] = [];
  if (red.length) parts.push(`時間切れ ${CLOCK_RED_PCT}% 超え ${red.length}: ${red.map(pct).join("／")}`);
  if (stale.length) parts.push(`物差しが止まった・無い ${stale.length}: ${stale.map((r) => `${r.ja}（${r.metric}・最後 ${r.day ?? "なし"}）`).join("／")}`);
  if (parts.length) return { state: "bad", why: `${parts.join("｜")}${few.length ? `｜番が少ない日 ${few.length}` : ""}${tail}` };
  return { state: "ok", why: `物差しのある時計 ${rs.length} がどれも ${CLOCK_RED_PCT}% 以下（${rs.map((r) => `${r.ja} ${r.missPct ?? "?"}%`).join("・")}）${few.length ? `・番が少ない日 ${few.length}` : ""}${tail}` };
}

/** 時計の表（報告・朝の1枚用・1行＝1つの時計） */
export function brainClockTableLines(clocks: ReadonlyArray<BrainClock> = BRAIN_CLOCKS, readings: ReadonlyArray<ClockReading> = []): string[] {
  const by = new Map(readings.map((r) => [r.id, r] as const));
  return clocks.map((c) => {
    const r = by.get(c.id);
    const gateNote = c.meter?.gate ? `（${c.meter.gate} が本番で効いている時だけ${r?.state === "off" ? "・今は数えない" : ""}）` : "";
    const meter = c.meter ? `${c.meter.metric}${gateNote}${r && r.missPct != null ? ` ${r.missPct}%（${r.n ?? "?"}番・${r.day}）` : ""}` : c.kind === "sleep" ? "（待つだけ）" : `穴${c.trace ? `（印: ${c.trace}）` : ""}`;
    return `${c.layer}｜${c.ja}｜${c.ms / 1000}秒${c.msNote ? `（${c.msNote}）` : ""}｜${c.file}｜切れたら: ${c.loses}｜物差し: ${meter}${c.fix ? `｜直し: ${c.fix}` : ""}`;
  });
}
