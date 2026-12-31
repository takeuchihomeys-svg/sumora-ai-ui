import { serverSupabaseKey } from "@/app/lib/supabase-server-key";
import { manYen } from "@/app/lib/man-yen";
import { runBrainWithFollowups } from "@/app/lib/brain-attention-server";
import { NextRequest, NextResponse, after } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { sumoraLlmMarks } from "@/app/lib/llm-usage-recorder";
import { RESET_ON_CONDITION_CHANGE } from "@/app/lib/search-update-days";
import { runBrainAndNotify, type BrainGateSnapshot } from "@/app/lib/brain-core";
// 2026-09-24 竹内「22時〜9時のお客さんは分析せずに9時から」: 夜の見送りの判定（純関数・入口で止める）
import { decideNightDeferNow } from "@/app/lib/brain-night-defer";
import { newerCustomerMessageAfter, revertDraftIfSupersededAfterSave, SUPERSEDED_DRAFT_UPDATE } from "@/app/lib/draft-supersede";
import { brainMissedCustomerMessage } from "@/app/lib/brain-meta-restore";
import { BG_ASYNC_SKIP_STATUSES, AIX_SKIP_TYPES, firstReplyStateOrNull, staffHasEngaged } from "@/app/lib/conversation-status";
// 2026-09-23 竹内「申込中は…ここ文生成しなくて大丈夫」: 申込以降の判定は status だけでなく記録（申込へ押下・本人確認書類・戻し）で
import { loadPostApplyFacts, resolvePostApply, postApplyDraftSkip, parallelSecondActive, statusBeforeDocsForDraft } from "@/app/lib/post-apply";
import { PARALLEL_STATUSES, parallelSecondEnabled, effectiveStatusForParallel } from "@/app/lib/parallel-second";
// 2026-09-09 Fable5: 複数通の結合は "\n" ではなく MSG_SEP（1通内の改行を「N通」に分割しない）
import { MSG_SEP } from "@/app/lib/reply-context";
// 2026-09-21 竹内「文締めることなくて完全にしまってたら返信しなくて大丈夫」
import { shouldSkipDraftAfterClosing } from "@/app/lib/previous-send-note";
import { decideClosedDraftSkip, type BrainDraftMeta } from "@/app/lib/brain-draft-skip";
import { DRAFT_SENTINEL_NO_REPLY, stripStreamTrailers } from "@/app/lib/draft-text";
import { waitingOnCustomerInfo } from "@/app/lib/waiting-customer-info";
import { applyConditionGuards, withRentOrder } from "@/app/lib/rent-raise";
// 2026-09-30 入口の見分け（お客様の条件か・物件の問い合わせか）と、条件の履歴の根拠の発言
import { classifyConditionTurn, gateExtractedConditions, mergeAreaForBrainBridge } from "@/app/lib/condition-source-gate";
import { classifyByKeywords } from "@/app/lib/condition-intent";
import { FREE_TEXT_CONDITION_FIELDS, mergeFreeTextClauses } from "@/app/lib/condition-merge";
import { recordConditionHistory, conditionSourceTag } from "@/app/lib/condition-history";
import { applyConditionWriteArbiter } from "@/app/lib/condition-write-arbiter-server";
import { resolveScopeForBundle } from "@/app/lib/condition-change-scope";
import { detectConditionRevert } from "@/app/lib/condition-restore";
import { secondaryNeedOf } from "@/app/lib/condition-reading";
import { readClosingGaps } from "@/app/lib/closing-target";
import { jstParts } from "@/app/lib/jst-date";
import { storeDesiredAreaStationsFor } from "@/app/lib/desired-area-stations-server";
import { loadSwitchStageCtx, enterSwitchStage } from "@/app/lib/switch-stage"; // 2026-12-23 作業員W1（統括役の決め A・#1473 の続き・station-map bdeab349c／W2 9f8253d59 と同じ型）
import { guardCommuteMode } from "@/app/lib/commute-mode-guard"; // 2026-12-11 作業員C（自転車・徒歩の分を通勤の欄に入れない）

export const maxDuration = 300;

function getDb() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    serverSupabaseKey()!,
  );
}

// スキップ対象ステータスは conversation-status.ts に集約（BG_ASYNC_SKIP_STATUSES を import）
// 自動の作り直しを止める失敗回数（cron generate-pending-drafts の「5回で諦める」と同じ）
const BG_ASYNC_FAIL_LIMIT = 5;

// ── 脳-DBブリッジ: condition_change_type 検出後にHaikuで条件を抽出しDB更新 ──────────────
// brain が suggested_aix_meta に condition_change_type を書き込んだ後、
// generate-reply のプロンプト注入だけでなく property_customers の実際のフィールドも更新する。
// P4 / autoParseFormat が既にバナーエントリを追加済みの場合は重複追加しない。

// 条件抽出用の静的システムメッセージ（全 condition_change_type 共通のルール部分）。
// 動的な focus.prompt・targetMessage は userメッセージ側に置く。
// 注意: Haiku 4.5 の最小キャッシュプレフィックスは4096トークン。本プロンプトは約2,200トークンで
// 下回るため cache_control を付けてもサイレントに無効（毎回フル価格）→ 付与しないこと（2026-09）。
const CONDITION_EXTRACT_SYSTEM = `【条件カテゴリ定義】
rent_max: 月々の家賃・賃料の上限（例：「8万円以内」「月10万まで」→ 80000, 100000）
rent_min: 家賃の下限・最低希望額（「7万以上」→ 70000）
initial_cost_limit: 初期費用（敷金・礼金・仲介手数料等の合計）の上限（「初期費用30万以内」→ 300000）
desired_area: 希望エリア・地域・最寄り駅名（「渋谷区」「新宿から近い」「池袋駅」等）
floor_plan: 間取り（「1LDK」「2DK以上」「ワンルーム」等。複数の可能性は最も条件の緩いものを採用）
walk_minutes: 最寄り駅からの徒歩分数の上限（「駅から10分以内」→ 10）
commute_station: 通勤・通学先の最寄り駅名（「渋谷まで電車で行きたい」→「渋谷駅」）
commute_minutes: 通勤先まで電車での所要時間の上限（「30分以内で通える場所」→ 30）
move_in_time: 入居希望時期・開始日（「来月から」「3月入居」「すぐ」「〇月〇日から」等の文字列）
building_age: 築年数の上限（「築20年以内」→ 20。「新築」→ 1）
preferences: こだわり条件・設備要望（オートロック、浴室乾燥機、角部屋、ペット可、宅配ボックス等）
ng_points: NG条件・除外条件（「1階は嫌」「ガスコンロのみNG」「バストイレ同室NG」等）
other_requests: 上記カテゴリに属さないその他要望（駐車場付き、即入居可、フリーレント等）

【金額の文脈判断ルール】
金額のみ（「〇万円以内」等）で何の費用か不明な場合:
・「家賃/賃料/月々」に関する文脈 → rent_max
・「初期費用/敷金/礼金」に関する文脈 → initial_cost_limit
・文脈不明: 〜19万円→rent_max、20万円以上→initial_cost_limit
金額はすべて円単位整数（「8万」→80000）。

【徒歩 vs 通勤の区別】
「最寄り駅まで徒歩○分」→ walk_minutes
「○○駅まで電車で○分」「○○まで○分で行きたい」→ commute_station + commute_minutes

【条件変更検出：正例（条件変更と判断する）】
- 「家賃を8万以内に下げてほしい」→ rent_max: 80000
- 「渋谷エリアで探してください」→ desired_area: "渋谷"
- 「2LDKに変更します」→ floor_plan: "2LDK"
- 「エアコン必須で条件に追加してください」→ preferences に "エアコン" を追加
- 「駅から5分以内でお願いします」→ walk_minutes: 5
- 「来月から入居できる物件を」→ move_in_time: "来月"
- 「駐車場付きも含めてほしい」→ other_requests に "駐車場付き" を追加
- 「予算を少し上げて12万まで」→ rent_max: 120000

【条件変更検出：負例（条件変更と判断しない → 抽出不要・JSONは{}を返す）】
- 「いつ空きますか」→ 入居可能日の問い合わせ（条件変更なし）
- 「この物件の詳細を教えてください」→ 特定物件への質問（条件変更なし）
- 「ありがとうございます」→ 感謝・相槌（条件変更なし）
- 「内見したいです」→ 内見依頼（条件変更なし）
- 「申込書を送ります」→ 申込手続き（条件変更なし）
- 「今の物件に駐車場はありますか」→ 現物件設備確認（条件変更なし）

【出力JSONスキーマ仕様】
- 型: {"desired_area":"文字列","floor_plan":"文字列","rent_max":円整数,"rent_min":円整数,"walk_minutes":分数整数,"commute_station":"文字列","commute_minutes":分数整数,"move_in_time":"文字列","building_age":年数整数,"initial_cost_limit":円整数,"preferences":"こだわり条件の文字列","ng_points":"NG条件の文字列","other_requests":"その他要望の文字列"}
- 不明・言及なし項目は省略（nullではなく省略すること）
- 推測禁止: 明示された条件のみ。推測や補完は含めない
- preferences・ng_points・other_requests は既存値に追記する形（上書き禁止）
- JSONのみで返してください（前後に余分なテキスト・コードブロック記号不要）`;

const BRAIN_CONDITION_FOCUS: Record<string, { fields: string[]; prompt: string; pattern: "add" | "change" }> = {
  area_change:      { fields: ["desired_area"], prompt: "エリア・地域・最寄り駅の変更", pattern: "change" },
  rent_change:      { fields: ["rent_min", "rent_max"], prompt: "家賃・予算の変更（万円単位に注意）", pattern: "change" },
  layout_change:    { fields: ["floor_plan"], prompt: "間取りの変更", pattern: "change" },
  equip_add:        { fields: ["preferences"], prompt: "設備・こだわり条件の追加", pattern: "add" },
  ng_add:           { fields: ["ng_points"], prompt: "NG条件・除外条件の追加", pattern: "add" },
  move_in_change:   { fields: ["move_in_time"], prompt: "入居時期・入居希望時期の変更", pattern: "change" },
  cost_change:      { fields: ["initial_cost_limit"], prompt: "初期費用上限の変更（万円単位に注意）", pattern: "change" },
  commute_change:   { fields: ["commute_station", "commute_minutes"], prompt: "通勤先駅・電車での通勤時間の変更（例: 難波まで30分以内）", pattern: "change" },
  condition_relax:  { fields: ["desired_area", "rent_max", "walk_minutes", "commute_minutes", "building_age"], prompt: "条件の緩和・選択肢の拡大", pattern: "change" },
  pickup_request:   { fields: ["desired_area", "floor_plan", "rent_max"], prompt: "物件ピックアップ依頼の条件確認", pattern: "change" },
  multi:            { fields: ["desired_area", "floor_plan", "rent_max", "rent_min", "walk_minutes", "commute_station", "commute_minutes", "move_in_time", "building_age", "preferences", "ng_points", "other_requests"], prompt: "複数条件の変更・追加", pattern: "change" },
};
const BRAIN_COND_LABELS: Record<string, string> = {
  desired_area: "エリア", floor_plan: "間取り", rent_max: "家賃上限", rent_min: "家賃下限",
  walk_minutes: "徒歩分数", commute_station: "通勤先駅", commute_minutes: "通勤時間",
  move_in_time: "入居時期", building_age: "築年数",
  initial_cost_limit: "初期費用上限", preferences: "こだわり", ng_points: "NG条件", other_requests: "その他",
};
const BRAIN_NUMERIC = new Set(["rent_min", "rent_max", "initial_cost_limit", "walk_minutes", "commute_minutes", "building_age"]);

async function applyBrainConditionChange(
  db: ReturnType<typeof getDb>,
  pcId: string,
  convId: string,
  targetMessage: string,
  conditionChangeType: string,
): Promise<void> {
  const focus = BRAIN_CONDITION_FOCUS[conditionChangeType];
  if (!focus) return;
  // 2026-09-30 竹内（黒明様の事例）「お客さんの条件か、ただ物件 SUUMO 等のサイト送ってきているだけか」: 入口の見分け（condition-source-gate）。
  //   連投（MSG_SEP つなぎ・画像の書き起こしを含む）のうち、物件の問い合わせ・物件ページのスクショ・書類を外し、条件の部分だけを読む。
  //   旧はここに見分けが一切無く、物件情報の貼り付け（旭区・住吉区）・物件のスクショ（桜川）で希望エリアを丸ごと上書きし、履歴も残していなかった
  const turn = classifyConditionTurn(targetMessage);
  if (!turn.conditionText) {
    console.log(JSON.stringify({ tag: "bg-async:bridge-skip-property-inquiry", convId, kind: turn.kind, dropped: turn.dropped.map((d) => d.reason).slice(0, 4) }));
    return;
  }
  targetMessage = turn.conditionText;
  // 2026-10-06 ⑫（R）: 「やっぱり元々の条件で」は webhook が履歴から戻す（condition-restore-server）。ここで読み直して上書きしない
  if (detectConditionRevert(targetMessage)) { console.log(JSON.stringify({ tag: "bg-async:bridge-skip-revert", convId })); return; }
  // 2026-10-06 ⑫（ゆいと）: 別の種類の探し物（物置・店舗…）は webhook が子の行に書く。住まいの条件に書かない
  if (secondaryNeedOf(targetMessage)) { console.log(JSON.stringify({ tag: "bg-async:bridge-skip-secondary", convId })); return; }

  const { data: pc } = await db.from("property_customers")
    .select("additional_conditions, desired_area, floor_plan, rent_max, rent_min, walk_minutes, commute_station, commute_minutes, move_in_time, building_age, initial_cost_limit, preferences, ng_points, other_requests")
    .eq("id", pcId).maybeSingle();

  // 静的ルール（CONDITION_EXTRACT_SYSTEM）を system に分離し、動的な focus.prompt・targetMessage のみ user に残す。
  // ※cache_control なし: Haiku 4.5 の最小キャッシュプレフィックスは4096トークンで、
  //   本プロンプト（約2,200トークン）ではサイレントに無効（毎回フル価格）になるため付与しない。
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    // 2026-09-29 API 費用の調査: 名札だけ付ける（動きは変えない）
    headers: { "Content-Type": "application/json", "x-api-key": process.env.ANTHROPIC_API_KEY ?? "", "anthropic-version": "2023-06-01", ...sumoraLlmMarks("condition_category_parse") },
    body: JSON.stringify({
      model: "claude-haiku-4-5-20251001",
      max_tokens: 300,
      system: [{ type: "text", text: CONDITION_EXTRACT_SYSTEM }],
      messages: [{ role: "user", content: `お客さんのメッセージから「${focus.prompt}」に関する条件を抽出してください。\n\n【お客さんのメッセージ】\n${targetMessage.slice(0, 400)}` }],
    }),
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) return;

  const d = await res.json() as { content?: Array<{ type: string; text?: string }> };
  const raw = (d.content?.find((b): b is typeof b & { text: string } => b.type === "text")?.text?.trim() ?? "")
    .replace(/```json?\s*/gi, "").replace(/```\s*/g, "").trim();
  const m = raw.match(/\{[\s\S]*\}/);
  if (!m) return;
  let extracted: Record<string, unknown>;
  try { extracted = JSON.parse(m[0]) as Record<string, unknown>; } catch { return; }
  // 2026-10-07 ⑫（ゆいと 10/5「カウンターキッチンのとこは少ないですかね？」）: ブレインは equip_add・permanent と決めたが、
  //   Haiku が質問の形を条件ではないと読んで {} を返し（llm_usage_logs condition_category_parse 出力4トークン）、こだわりの欄に何も入らなかった。
  //   設備の型は決め手の条件（closing-target.readClosingGaps・誤り0に寄せた決定論の線）でも読み、Haiku が空の時だけ足す（登録してよい型＝設備）
  if (conditionChangeType === "equip_add" && !(typeof extracted.preferences === "string" && extracted.preferences.trim())) {
    const eq = readClosingGaps(targetMessage).find((g) => g.kind === "equipment");
    const labels = (eq?.equipment ?? []).map((e) => (e.key === "counter_kitchen" ? "カウンターキッチン" : e.label));
    if (labels.length) {
      extracted.preferences = labels.join("、");
      console.log(JSON.stringify({ tag: "bg-async:bridge-equip-fallback", convId, labels }));
    }
  }

  // 家賃バリデーション（万円単位誤り自動修正）
  for (const f of ["rent_min", "rent_max", "initial_cost_limit"]) {
    const v = extracted[f];
    if (typeof v === "number" && v > 0) {
      if (v <= 300) extracted[f] = v * 10000;
      else if (v > 500000 && f !== "initial_cost_limit") extracted[f] = v / 10;
    }
  }

  // 2026-09-27 家賃の決まり（rent-raise.ts・follow）: 下限はお客様が言った時だけ・「家賃を上げて」の相対の上げは P4 が済ませている＝ここでは家賃に触らない（二重に上げない）
  {
    const g = applyConditionGuards(targetMessage, pc as { rent_max?: number | null; rent_min?: number | null; floor_area_min?: number | null } | null, extracted, "follow");
    extracted = g.extracted;
    if (g.notes.length) console.log(JSON.stringify({ tag: "bg-async:condition-guards", convId, notes: g.notes }));
  }

  // 2026-12-11 作業員C（COMMUTE_MODE_GUARD・既定 on）: 発言の自転車・徒歩の起点と同じ駅は、通勤の欄（電車の分）に書かない（app/lib/commute-mode-guard.ts）
  {
    const cmg = guardCommuteMode(extracted, targetMessage);
    if (cmg.dropped) {
      delete extracted.commute_station; delete extracted.commute_minutes;
      console.log(JSON.stringify({ tag: "commute_mode_dropped", path: "bg-async", convId, mode: cmg.mode, station: cmg.station }));
    }
  }
  // 2026-09-30 入口の関所: 新しく足す値のうち地名でない語・条件の部分に根拠の無い語・物件の話にだけある値を落とす（今ある値は消さない）
  {
    const gg = gateExtractedConditions(extracted, turn, pc as Record<string, unknown> | null);
    if (gg.dropped.length) console.log(JSON.stringify({ tag: "bg-async:bridge-source-gate", convId, dropped: gg.dropped }));
    extracted = gg.extracted;
  }
  // 2026-09-30: 希望エリアは「差し替え」の言葉（〜じゃなくて・〜に変えて・やっぱり）がある時だけ置き換え、それ以外は今のエリアに足す（mergeAreaForBrainBridge）。
  //   旧は常に丸ごと上書きで、YUMA の確認（本番の旧コード・9/30 00:46 JST）でも「エリアを西中島南方にも広げたい」の連投から
  //   「西本町、西中島南方、天満橋、北浜」に上書きし、登録の「大阪市北区・大阪市福島区」を消した（西本町は物件の問い合わせの建物名・履歴なし）。
  //   除外（「〇〇は無しで」）はここでは書かない（P4／カジュアル更新の除外の処理に任せる）
  {
    const curArea = String((pc as Record<string, unknown> | null)?.desired_area ?? "");
    const newArea = typeof extracted.desired_area === "string" ? extracted.desired_area : "";
    const merged = mergeAreaForBrainBridge({ current: curArea, extracted: newArea, conditionText: targetMessage, conditionChangeType, intent: classifyByKeywords(targetMessage, curArea)?.intent ?? null });
    if (merged === null) delete extracted.desired_area;
    else if (newArea) extracted.desired_area = merged;
  }

  const updates: Record<string, unknown> = {};
  const changedFields: Record<string, unknown> = {};
  for (const f of focus.fields) {
    const v = extracted[f];
    if (v === null || v === undefined || v === "") continue;
    if (BRAIN_NUMERIC.has(f) && typeof v !== "number") continue;
    const existing = (pc as Record<string, unknown> | null)?.[f];
    // 2026-09-30（YUMA の入口テスト）: 自由文の欄は丸ごと上書きせず節ごとに足す。旧は equip_add の橋が P4 の書いた
    //   「バストイレ別、独立洗面台、2階以上・11階以上[必須]」を「11階以上、眺めがいい部屋」に置き換えていた（condition-merge.mergeFreeTextClauses）
    if ((FREE_TEXT_CONDITION_FIELDS as readonly string[]).includes(f)) {
      const merged = mergeFreeTextClauses(typeof existing === "string" ? existing : null, String(v));
      if (merged == null || merged === existing) continue;
      updates[f] = merged;
      changedFields[f] = merged;
      continue;
    }
    updates[f] = v;
    if (existing !== v) changedFields[f] = v;
  }
  if (Object.keys(updates).length === 0) return;
  // 2026-10-02 ⑫: 家賃の下限＞上限の行を作らない（rent-raise.withRentOrder）
  { const ro = withRentOrder(pc as { rent_max?: number | null; rent_min?: number | null } | null, updates); if (ro.note) { Object.assign(updates, ro.updates); console.log(JSON.stringify({ tag: "bg-async:rent-order", convId, note: ro.note })); } }
  // 2026-11-15 作業員K: 自動の書き手どうしの取り合い（別の書き手が直前に書いた欄を、同じ発言から前の値に戻す）を止める
  //   （condition-write-arbiter.ts・CONDITION_WRITE_ARBITER 既定 off／shadow はログだけ）。根拠の発言はこの番のお客様の最後の発言
  const { data: lastCust } = await db.from("messages").select("id").eq("conversation_id", convId).eq("sender", "customer")
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  {
    const kept = await applyConditionWriteArbiter(db, { customerId: pcId, writer: "brain_bridge", messageId: (lastCust?.id as string | undefined) ?? null, current: pc as Record<string, unknown> | null, updates, convId });
    for (const f of Object.keys(updates)) if (!(f in kept)) { delete updates[f]; delete changedFields[f]; }
    // 2026-12-12 作業員S2（AREA_LIST_LOOKBACK 既定 off）: 関所が希望エリアを前の通の駅の列に書き直した時はその値で書く（関所で値を変えるのはこの1つだけ）
    if (typeof kept.desired_area === "string" && "desired_area" in updates && kept.desired_area !== updates.desired_area) { updates.desired_area = kept.desired_area; changedFields.desired_area = kept.desired_area; }
    if (Object.keys(updates).length === 0) return;
  }

  // 2026-12-08 作業員D（竹内さんの依頼 12/08・DESIRED_AREA_STATIONS_STORE 既定 off）: 言い方のエリアは駅名の列挙で書く（関所 applyConditionWriteArbiter の後＝お客様の言葉との照らしは元の言い方で済ませてから）
  { const ds = await storeDesiredAreaStationsFor(db, "brain_bridge", updates, pc as { other_requests?: unknown } | null, { conversationId: convId, customerId: pcId }); if (ds.changed) { Object.assign(updates, ds.updates); if (ds.kind !== "town_pending") { changedFields.desired_area = ds.to; changedFields.other_requests = ds.updates.other_requests; } } }
  const conditionActuallyChanged = Object.keys(changedFields).length > 0;
  await db.from("property_customers")
    .update({ ...updates, updated_at: new Date().toISOString(), ...(conditionActuallyChanged ? { ...RESET_ON_CONDITION_CHANGE } : {}) })
    .eq("id", pcId);
  // 2026-09-30: ブレインの橋も条件の履歴に残す（旧は残していなかった）。根拠の発言は今回のお客様の最後の発言
  {
    void recordConditionHistory(db, pcId, pc as Record<string, unknown> | null, updates, conditionSourceTag("brain_bridge", (lastCust?.id as string | undefined) ?? null))
      .catch((e) => console.warn("[condition-history] brain-bridge:", e));
  }

  // 条件が実際に変わった場合は会話を要対応にセット（スタッフが未読のまま解除していても再フラグ）
  if (conditionActuallyChanged) {
    await db.from("conversations").update({ is_flagged: true }).eq("id", convId);
  }
  console.log(`[bg-async] brain-condition-bridge: pcId=${pcId} convId=${convId} type=${conditionChangeType} fields=${Object.keys(updates).join(",")}`);

  // 既存pendingバナーエントリがない場合のみ追加（P4/autoParseFormat との重複防止）
  const hasPending = ((pc?.additional_conditions as string | null) ?? "")
    .split("\n").some(l => l.trim() && !l.startsWith("【"));
  if (!hasPending && Object.keys(changedFields).length > 0) {
    // 2026-09-12 方針D: +9h した Date にローカル getter を使うとローカル実行で +18h になる → jstParts（+9h→getUTC*）に統一
    const jst = jstParts();
    const ts = `${String(jst.m).padStart(2, "0")}/${String(jst.d).padStart(2, "0")} ${String(jst.hour).padStart(2, "0")}:${String(jst.minute).padStart(2, "0")}`;
    const note = Object.entries(changedFields).map(([k, v]) => `${BRAIN_COND_LABELS[k] ?? k}: ${v}`).join("、");
    const pendingEntry = `[${ts}|auto] ${note}`;
    const { data: latest } = await db.from("property_customers")
      .select("additional_conditions").eq("id", pcId).maybeSingle();
    const prev = (latest?.additional_conditions as string | null) ?? "";
    await db.from("property_customers")
      .update({ additional_conditions: prev ? `${prev}\n${pendingEntry}` : pendingEntry })
      .eq("id", pcId);
  }
}

function getBaseUrl(): string {
  // 優先順位: 手動設定 > 本番URL > デプロイURL > ローカル
  if (process.env.NEXT_PUBLIC_SITE_URL) return process.env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "");
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return "http://localhost:3000";
}

export async function POST(req: NextRequest) {
  const body = await req.json() as { conversation_id?: string; memo?: string; source?: "direct" | "ui" };
  const convId = body.conversation_id;
  const memo = body.memo || "";
  const source = body.source;
  if (!convId) return NextResponse.json({ ok: false }, { status: 400 });

  const db = getDb();
  // 2026-10-18 竹内さん「質を落とさずに API を減らす」: 止まった理由をログに残す（旧は already_has_draft 等が黙って 200 を返し、
  //   ブレインが本当に要る番なのに動かなかった取りこぼしの原因を追えなかった）。BG_ASYNC_SKIP_LOG=off で出さない
  const logSkip = (reason: string, extra?: Record<string, unknown>) => {
    if ((process.env.BG_ASYNC_SKIP_LOG ?? "").trim().toLowerCase() === "off") return;
    console.log(JSON.stringify({ tag: "bg-async:skip", conversationId: convId, source: source ?? null, reason, ...(extra ?? {}) }));
  };

  // ── 同期プリチェック ──
  // スキップ理由をレスポンスの skipped フィールドで返し、UI側が「準備中...」を即座に解除できるようにする
  // （旧実装は全スキップがサイレント200で、UIが60秒待ちぼうけになるバグの原因だった）
  // 2026-12-23 作業員W1（統括役の決め A・#1473 の続き・station-map bdeab349c／W2 9f8253d59 と同じ型）:
  //   この後の読み（AUTO_CUSTOMER_FROM_ANSWER・APPLICATION_LINE_DOCS_ONLY ほか）は入れ物の外だった＝冷えた実体・5分空いた実体は env だけ＝表の all が off に倒れていた
  //   （本番ログ 12/23: AUTO_CUSTOMER_FROM_ANSWER が 2/約40 で off）。会話の最初の読みと並べて段の表を読み、入れ物に入ってから段を読む（待ちは増えない・会話 id を渡す＝pct・yuma も効く）
  const [stageCtx, { data: conv, error: convErr }] = await Promise.all([
    loadSwitchStageCtx(convId),
    db
      .from("conversations")
      .select("status, property_customer_id, ai_draft, last_sender, customer_name, draft_fail_count")
      .eq("id", convId)
      .single(),
  ]);
  enterSwitchStage(stageCtx);

  if (convErr || !conv) {
    console.error("[bg-async] conv fetch error:", convErr?.message ?? "not found", "convId:", convId);
    logSkip("not_found");
    return NextResponse.json({ ok: true, skipped: "not_found" });
  }
  if (conv.last_sender !== "customer") { logSkip("not_customer_turn"); return NextResponse.json({ ok: true, skipped: "not_customer_turn" }); }
  // 2026-12-10 作業員F（統括役の頼み 1・line-webhook-text は触らない約束のまま webhook の外で埋める）: 見出しの無い条件の答えが届き会話に行が無い時、行を作って結ぶ
  //   （AUTO_CUSTOMER_FROM_ANSWER・既定 off・決定論で LLM なし・夜も動く・失敗しても下書きは止めない）
  if (!conv.property_customer_id) {
    const made = await (await import("@/app/lib/customer-from-answer")).ensureCustomerFromAnswer(db, convId);
    if (made.customerId) Object.assign(conv, { property_customer_id: made.customerId });
  }
  // 2026-12-10 作業員L2（統括役の頼み・516631e4）: 送る前の自由文で「エリアか駅」と「間取りか家賃」がお客様の言葉で揃い、まだ行が無い時に作る（AUTO_CUSTOMER_FROM_FREETEXT・既定 off・customer-from-freetext）
  if (!conv.property_customer_id) {
    const made = await (await import("@/app/lib/customer-from-freetext")).ensureCustomerFromFreetext(db, convId);
    if (made.customerId) Object.assign(conv, { property_customer_id: made.customerId });
  }
  // 2026-09-24 竹内「22時〜9時のお客さんは分析せずに9時から分析するように仕組化したら他での浪費も防げるのでは？」:
  //   夜（JST 22〜9）はお客様起点（webhook の direct）と画面の自動起動（先回り・開いた時＝source なし）の下書きを作らない（ブレインも返信生成も）。
  //   brain-core だけで止めると T3（判断なし）の下書きを夜に作って generate-reply（冷えた書き直し ≈$0.7）が走り逆効果なので、入口で止める。
  //   claim（draft_attempted_at）も draft_pending_at も触らない → 朝は cron の orphaned / sweep がそのまま拾う（新カラム不要）。
  //   スタッフの明示操作は再生成ボタン（generate-reply 手動）で夜も動く（page.tsx は night_defer で再生成ボタンを出す）
  const brainOrigin = source === "direct" ? "customer_message" : "ui";
  const nightDefer = decideNightDeferNow(brainOrigin, undefined, undefined, convId);
  if (nightDefer.defer) {
    const until = new Date(nightDefer.until!).toISOString();
    console.log(JSON.stringify({ tag: "brain:night-defer", stage: "bg-async", conversationId: convId, source: source ?? null, until }));
    return NextResponse.json({ ok: true, skipped: "night_defer", until });
  }
  // "[AIX誘導中]" センチネルは初回バグで貼られた可能性があるため通過させて再生成を試みる
  // 2026-09-21: "[返信不要]" も同じ扱い（新しいお客様の発言が来たら作り直せるようにする。貼ったまま固まらせない）
  if (conv.ai_draft && conv.ai_draft !== "[AIX誘導中]" && conv.ai_draft !== DRAFT_SENTINEL_NO_REPLY) {
    // 2026-10-18: お客様の新しい発言（direct）なのに下書きが残っている＝webhook が「生成中（draft_attempted_at が5分以内）」と見て前の下書きを残した番。
    //   この時ブレインは新しい発言を一度も見ていない（webhook が判断を消した後、誰も回さない → sweep が3〜10分後に拾うまで AIX の判断が空）。
    //   下書きはそのまま（触らない）、ブレインだけ今回す＝分析が早くなる（sweep の後の1回と同じ回数・費用は増えない）。戻す BG_ASYNC_DRAFT_PRESENT_BRAIN=off
    let brainMissed: boolean | null = null;
    let draftAttemptedAgoSec: number | null = null;
    try {
      const [{ data: seen }, { data: lastCust }] = await Promise.all([
        db.from("conversations").select("draft_attempted_at, s_ts:suggested_aix_meta->>analyzed_msg_ts, l_ts:last_brain_meta->>analyzed_msg_ts").eq("id", convId).maybeSingle(),
        db.from("messages").select("created_at").eq("conversation_id", convId).eq("sender", "customer").order("created_at", { ascending: false }).limit(1).maybeSingle(),
      ]);
      const row = (seen ?? null) as Record<string, string | null> | null;
      const vals = [row?.s_ts ?? null, row?.l_ts ?? null];
      brainMissed = brainMissedCustomerMessage(lastCust?.created_at as string | undefined, vals);
      const att = row?.draft_attempted_at ? Date.parse(row.draft_attempted_at) : NaN;
      draftAttemptedAgoSec = Number.isFinite(att) ? Math.round((Date.now() - att) / 1000) : null;
    } catch (e) {
      console.warn("[bg-async] already_has_draft の読み取り失敗:", e instanceof Error ? e.message : String(e));
    }
    // 2026-12-30 統括役（#1516・KB 701730c4・d4a60edf）: 【申込へ】の押下だけで書類がまだ無い会話（APPLICATION_LINE_STATUS_NEEDS_DOCS・既定 off）は、
    //   受け口（line-webhook-text.ts・Cursor が直す）がブレインを直接回さずここへ渡すので、申込前の会話と同じくここで回す。
    //   status が申込中／審査中でない時・スイッチ off の時は DB を読まない（statusBeforeDocsForDraft）＝今まで通り
    const catchUp = source === "direct" && brainMissed === true && (process.env.BG_ASYNC_DRAFT_PRESENT_BRAIN ?? "").trim().toLowerCase() !== "off"
      && (!BG_ASYNC_SKIP_STATUSES.has(conv.status as string) || !!(await statusBeforeDocsForDraft(db, convId, conv.status as string)));
    logSkip("already_has_draft", { draftLen: String(conv.ai_draft).length, draftIsShown: conv.ai_draft === "__SHOWN__", draftAttemptedAgoSec, brainMissed, brainCatchUp: catchUp });
    if (catchUp) {
      // 申込以降・夜の見送りはブレイン本体の関所が止める（origin を渡す）
      after(async () => {
        await runBrainWithFollowups(convId, undefined, { origin: "customer_message" })
          .catch((e) => console.warn("[bg-async] already_has_draft の後のブレイン失敗:", convId, String(e)));
      });
    }
    return NextResponse.json({ ok: true, skipped: "already_has_draft" });
  }
  // 2026-10-21 竹内さんの決定（ec4d5990）: 2番手で申込中（並行で探す）と明示的に決まった会話だけは status が申込中でも止めず、物件提案中として作る
  //   （申込中の他の会話は今まで通り止める・読めなければ止める・parallel-second.ts）。戻す REAPPLY_PARALLEL_2ND=off
  let parallelState: string | null = null;
  if (BG_ASYNC_SKIP_STATUSES.has(conv.status as string)) {
    let par = false;
    if (PARALLEL_STATUSES.has(conv.status as string) && parallelSecondEnabled()) {
      try { par = parallelSecondActive(await loadPostApplyFacts(db, convId)); } catch { par = false; }
    }
    // 2026-12-24 作業員W2（KB 701730c4・APPLICATION_LINE_STATUS_NEEDS_DOCS・既定 off）: status を付けたのが【申込へ】の押下だけで書類がまだ無い会話は、押下の前の status として作る（読めなければ止める）
    const beforeDocs = par ? null : await statusBeforeDocsForDraft(db, convId, conv.status as string);
    if (!par && !beforeDocs) { logSkip("status", { status: conv.status }); return NextResponse.json({ ok: true, skipped: "status" }); }
    parallelState = beforeDocs ?? effectiveStatusForParallel(conv.status as string, true);
    console.log(JSON.stringify({ tag: beforeDocs ? "bg-async:status-needs-docs" : "bg-async:parallel-2nd", conversationId: convId, status: conv.status, ...(beforeDocs ? { as: beforeDocs } : {}) }));
  }
  // 2026-09-23 竹内「申込中は別のツールで文生成しているので、ここ文生成しなくて大丈夫なところとなる」:
  //   status は27.4%の会話で遅れるので、申込へ押下・本人確認書類・スタッフの印も見る（否決で戻したら時間順で解く。app/lib/post-apply.ts）。
  //   記録が読めなければ止めない（status の判定は上で済んでいる）
  try {
    const paFacts = await loadPostApplyFacts(db, convId);
    const pa = resolvePostApply(paFacts);
    // 2026-10-21 印だけ残って戻した会話は止めない（Claude で作る・post-apply.ts badgeOnlyMovedBack）
    if (pa.postApply && postApplyDraftSkip(paFacts)) { logSkip("post_apply", { why: pa.reason, status: conv.status }); return NextResponse.json({ ok: true, skipped: "post_apply", reason: pa.reason }); }
  } catch (e) {
    console.warn("[bg-async] post-apply の記録が読めない → status の判定のまま続行:", e instanceof Error ? e.message : String(e));
  }
  // 2026-09-14 API の漏れ調査: 下書きの生成に5回続けて失敗した会話は、新しいお客様の発言（line-webhook の direct）以外では自動で作り直さない。
  //   旧: cron（generate-pending-drafts）は5回で諦めるが、画面の先回り生成・会話を開いた時の起動は失敗回数を見ず、
  //   失敗の DB 書き込み → realtime → 先回り生成、の輪で開いている端末の数だけ5分ごとにブレイン＋返信生成を繰り返し得た。
  //   スタッフの「再生成」ボタンは generate-reply を直接呼ぶのでここは通らない（画面は fail_limit で再生成の案内を出す）
  if ((conv.draft_fail_count ?? 0) >= BG_ASYNC_FAIL_LIMIT && source !== "direct") {
    logSkip("fail_limit", { failCount: conv.draft_fail_count });
    return NextResponse.json({ ok: true, skipped: "fail_limit" });
  }

  let { data: msgs, error: msgsErr } = await db.from("messages")
    .select("sender, text, image_url, created_at, is_aix_generated").eq("conversation_id", convId)
    .order("created_at", { ascending: false }).limit(20);

  if (msgsErr) {
    console.error("[bg-async] msgs fetch error:", msgsErr.message);
    logSkip("msgs_fetch_error");
    return NextResponse.json({ ok: true, skipped: "msgs_fetch_error" });
  }

  type MsgRow = { sender: string; text: string | null; image_url: string | null; created_at?: string; is_aix_generated: boolean | null };
  let recentMsgs = ((msgs || []) as MsgRow[])
    .reverse()
    .map((m) => ({
      sender: m.sender,
      text: m.text || (m.image_url ? "[画像]" : ""),
      imageUrl: m.image_url ?? undefined,
      createdAt: m.created_at,
      isAix: m.is_aix_generated ?? false,
    }));

  // targetMessage は元のrecentMsgs（注入なし）から計算
  // ※旧3件上限 → 10件に拡張（物件5件+条件メッセージ等を切り落とさないため）
  const lastStaffIdx = recentMsgs.map((m, i) => m.sender === "staff" ? i : -1).filter((i) => i >= 0).at(-1);
  const msgsAfterStaff = lastStaffIdx !== undefined ? recentMsgs.slice(lastStaffIdx + 1) : recentMsgs;
  const unreplied = msgsAfterStaff
    .filter((m) => m.sender === "customer" && m.text && m.text !== "[画像]" && m.text !== "[動画]")
    .slice(-10);
  let targetMessage = unreplied.map((m) => m.text).join(MSG_SEP);

  if (!targetMessage.trim()) {
    // 画像・動画のみで返信対象テキストなし → 生成不能。
    // draft_pending_at を残すとcronが永久リトライするためクリアして終了
    await db.from("conversations").update({ draft_pending_at: null }).eq("id", convId);
    logSkip("no_text_message");
    return NextResponse.json({ ok: true, skipped: "no_text_message" });
  }

  // Atomic claim: 並列bg-asyncが同じ会話を重複生成するのを防ぐ
  // draft_attempted_atが5分以内に設定済みの場合はスキップ（別プロセスが生成中の可能性が高い）
  // 注: .or()を2回チェーンするとPostgRESTのURLに?or=...&or=...が生成され、
  // パーサー実装によっては最後のorパラメータのみが有効になるリスクがある。
  // 単一の.or()に全条件をANDを分配した形で展開することで確実なANDセマンティクスを保証する。
  // 条件: (ai_draft IS NULL OR ai_draft='[AIX誘導中]') AND (draft_attempted_at IS NULL OR draft_attempted_at < 5min前)
  // ↓ AND分配展開 ↓
  // (ai_draft IS NULL AND draft_attempted_at IS NULL)
  // OR (ai_draft IS NULL AND draft_attempted_at < 5min前)
  // OR (ai_draft='[AIX誘導中]' AND draft_attempted_at IS NULL)
  // OR (ai_draft='[AIX誘導中]' AND draft_attempted_at < 5min前)
  // 2026-09-21: '[返信不要]' も同じ4通りを足す（貼ったまま作り直せなくならないように）
  const fiveMinAgo = new Date(Date.now() - 5 * 60 * 1000).toISOString();
  // この実行が立てた印（AIX の判断で下書きを作らずに終える時、自分の印だけを外すために覚えておく）
  const claimedAt = new Date().toISOString();
  const { data: claimed, error: claimErr } = await db.from("conversations")
    .update({ draft_attempted_at: claimedAt })
    .eq("id", convId)
    .or(
      `and(ai_draft.is.null,draft_attempted_at.is.null),` +
      `and(ai_draft.is.null,draft_attempted_at.lt.${fiveMinAgo}),` +
      `and(ai_draft.eq."[AIX誘導中]",draft_attempted_at.is.null),` +
      `and(ai_draft.eq."[AIX誘導中]",draft_attempted_at.lt.${fiveMinAgo}),` +
      `and(ai_draft.eq."${DRAFT_SENTINEL_NO_REPLY}",draft_attempted_at.is.null),` +
      `and(ai_draft.eq."${DRAFT_SENTINEL_NO_REPLY}",draft_attempted_at.lt.${fiveMinAgo})`
    )
    .select("id");
  if (claimErr) {
    // DB障害を「別プロセスが生成中」と誤判定するとサイレント未生成になるため区別する
    console.error("[bg-async] claim UPDATE error:", claimErr.message, "convId:", convId);
    logSkip("claim_db_error");
    return NextResponse.json({ ok: false, skipped: "claim_db_error" }, { status: 200 });
  }
  if (!claimed?.length) {
    logSkip("in_progress");
    return NextResponse.json({ ok: true, skipped: "in_progress" });
  }

  // ── ここから重い処理は after() でバックグラウンド実行（Realtimeで通知） ──
  after(async () => {
    // A-9（2026-09-08）: バースト再実行の残予算判定用（maxDuration=300s）
    const bgStartedAt = Date.now();
    // 2026-09-24 反証: after() の途中で 22:00 を跨いだ時の見送り（同期部の判定と同じ origin・自分の claim だけ外す）
    const abortIfNightDefer = async (stage: string): Promise<boolean> => {
      const nd = decideNightDeferNow(brainOrigin, undefined, undefined, convId);
      if (!nd.defer) return false;
      console.log(JSON.stringify({ tag: "brain:night-defer", stage: `bg-async:${stage}`, conversationId: convId, source: source ?? null, until: new Date(nd.until!).toISOString() }));
      await db.from("conversations").update({ draft_attempted_at: null }).eq("id", convId).eq("draft_attempted_at", claimedAt);
      return true;
    };
    try {
      // ── バーストメッセージ対策（LINEからの直接トリガー時のみ）────────────────
      // LINEバースト送信（複数メッセージの短時間連続送信）では、2通目以降が
      // atomic claim でブロックされて skip される。8s sleep の間にバーストメッセージが
      // 全て DB に保存されるため、brain に全メッセージを渡せる（脳の入力精度向上）。
      // claim は sleep 前の同期処理で完了済みのため、atomic claim 整合性は変わらない。
      if (source === "direct") {
        // 2026-11-27 作業員L（統括役の案 2・BRAIN_MATERIAL_PARALLEL・既定 off・段階で読む）: 待ちの長さと待ちの後の判断は変えない。待ちの間に、新しい発言に依らない
        //   材料の読み（会話の id だけで決まる・ブレインの登録と同じ関数）を先に始める。待ちの間に新しい通が来たら、ブレインが受け取らずに読み直す（material-prefetch.adoptEarly）
        try {
          if (await (await import("@/app/lib/rollout")).stageOnNow("BRAIN_MATERIAL_PARALLEL", convId)) {
            const { data: latest } = await db.from("messages").select("created_at").eq("conversation_id", convId).order("created_at", { ascending: false }).limit(1).maybeSingle();
            const [mp, mps, { isPostApplyStatus }, { overrideDemoted }, { factLedgerMode, factLedgerThreeOn }] = await Promise.all([
              import("@/app/lib/material-prefetch"), import("@/app/lib/material-prefetch-server"), import("@/app/lib/llm-alt-provider"), import("@/app/lib/override-demote"), import("@/app/lib/customer-fact-ledger"),
            ]);
            const jobs = mps.materialEarlyJobs((await import("@/app/lib/supabase-server")).supabase, convId); // ブレインと同じ DB の口（同じ鍵）
            const notPostApply = !isPostApplyStatus(conv.status as string | null);
            const pick: Record<string, () => Promise<unknown>> = { ptNote: jobs.ptNote };
            if (notPostApply) { pick.offline = jobs.offline; pick.reapply = jobs.reapply; } // ブレインの置き場と同じ条件
            if (overrideDemoted("two_stage_promise") && notPostApply) pick.pendNow = jobs.pendNow;
            if (factLedgerMode() !== "off" && notPostApply && factLedgerThreeOn()) pick.dealOutcomes = jobs.dealOutcomes;
            const keys = mp.earlyStart(convId, (latest?.created_at as string | undefined) ?? null, pick, mp.materialParallelMax());
            console.log(JSON.stringify({ tag: "brain:material-early", conversationId: convId, keys }));
          }
        } catch (e) { console.warn("[bg-async] 待ちの間の先読みを始められない（今まで通り）:", e instanceof Error ? e.message : String(e)); }
        await new Promise<void>((resolve) => setTimeout(resolve, 8000));
        try {
          const { data: burstMsgsData } = await db.from("messages")
            .select("sender, text, image_url, created_at, is_aix_generated")
            .eq("conversation_id", convId)
            .order("created_at", { ascending: false })
            .limit(20);
          if (burstMsgsData && burstMsgsData.length > 0) {
            type BurstMsgRow = { sender: string; text: string | null; image_url: string | null; created_at?: string; is_aix_generated: boolean | null };
            const burstList = (burstMsgsData as BurstMsgRow[]).reverse().map((m) => ({
              sender: m.sender,
              text: m.text || (m.image_url ? "[画像]" : ""),
              imageUrl: m.image_url ?? undefined,
              createdAt: m.created_at,
              isAix: m.is_aix_generated ?? false,
            }));
            const burstStaffIdx = burstList.map((m, i) => m.sender === "staff" ? i : -1).filter((i) => i >= 0).at(-1);
            const burstAfterStaff = burstStaffIdx !== undefined ? burstList.slice(burstStaffIdx + 1) : burstList;
            const burstUnreplied = burstAfterStaff
              .filter((m) => m.sender === "customer" && m.text && m.text !== "[画像]" && m.text !== "[動画]")
              .slice(-10);
            const burstTarget = burstUnreplied.map((m) => m.text).join(MSG_SEP);
            if (burstTarget.trim()) {
              if (burstTarget !== targetMessage) {
                console.log("[bg-async] バースト再フェッチ: 追加メッセージ検出 convId:", convId,
                  "元:", JSON.stringify(targetMessage.slice(0, 80)),
                  "最新:", JSON.stringify(burstTarget.slice(0, 80)));
              }
              recentMsgs = burstList;
              targetMessage = burstTarget;
            }
          }
        } catch (burstErr) {
          console.warn("[bg-async] バースト再フェッチエラー（初期targetMessageで続行）:", burstErr);
        }
      }

      // ── 画像の読み取り待ち（2026-09-13）─────────────────────────────────
      // 画像の連投の7割は文字も一緒に届き、その時のブレインはこの経路で動く。LINE の画像は webhook が取得して
      // Vision で書き起こし（[画像] <内容>）と種類（見積書・間取り図…）を後から埋めるので、読み取り前にブレインを
      // 動かすと中身を見ずに判断する。直近3分の未読み取りの画像（text='[画像]' かつ image_url なし）が無くなるまで待つ
      // （上限 IMAGE_READ_WAIT_MS。予算: 8s + 12s + brain 90s + 生成 180s < 300s）。brain 後の DB 再取得で本文生成にも中身が入る
      {
        const IMAGE_READ_WAIT_MS = 12_000;
        const waitStartedAt = Date.now();
        let waited = false;
        while (Date.now() - waitStartedAt < IMAGE_READ_WAIT_MS) {
          const { data: pendingImgs } = await db.from("messages").select("id")
            .eq("conversation_id", convId).eq("sender", "customer").eq("text", "[画像]").is("image_url", null)
            .gt("created_at", new Date(Date.now() - 3 * 60 * 1000).toISOString()).limit(1);
          if (!pendingImgs?.length) break;
          waited = true;
          await new Promise<void>((resolve) => setTimeout(resolve, 1500));
        }
        if (waited) console.log(JSON.stringify({ tag: "brain:image-read-wait", conversationId: convId, waitedMs: Date.now() - waitStartedAt }));
      }

      // ── 引用先の画像の読み取り（2026-09-21 竹内「引用とあれば引用先の画像を読み取れるように」）──
      // こちらが送った画像への引用返信なら、その資料に書いてある条件（駐車場・ペット・保証会社・設備）を
      // 生成の材料にする。読み取りは 20〜30秒かかるので **ブレインと並べて**動かし、
      // ブレインが終わった所で短く待つだけにする（送った時に読めていれば表を見るだけで即終わる）。
      // 失敗しても生成は止めない（材料が無いだけ＝今までと同じ文になる）。
      const quotedDetailPromise = (async () => {
        try {
          const { ensureQuotedImageDetail } = await import("@/app/lib/quoted-context");
          return await ensureQuotedImageDetail(convId);
        } catch (e) {
          console.warn("[bg-async] 引用画像の読み取り失敗:", e instanceof Error ? e.message : e);
          return false;
        }
      })();

      // ── brain直列実行（入り口・2026-08直列アーキテクチャ）─────────────────
      // 旧構成: webhookが brain を fire-and-forget 起動 + bg-async が draft 生成
      //   → 完了順序が保証されず suggested_aix_meta の書き込み競合が構造的に存在した。
      // 新構成: ここで brain を await してから draft 生成へ進む（brain完了→draft生成の直列保証）。
      //   成功時はスナップショットを generate-reply の brainMetaDirect へ直接渡し、
      //   generate-reply 側の DB フェッチ（チェックポイントA/B）をスキップさせる。
      //   required 通知も runBrainAndNotify 内で送信される（旧webhook brain after()から移設）。
      // 失敗（null）時は brainMetaDirect を渡さず従来どおり generate-reply 側 DB フェッチに
      // フォールバックする（生成自体は止めない）。
      // ※ cron fallback（generate-pending-drafts）は本ルートを経由せず generate-reply を直接叩く。
      //   そのため cron 側にも同じ brain 直列実行を実装済み（brain_analyzed_at の staleチェック付き
      //   = bg-async で実行済みの会話では再実行せず required 通知の重複を防ぐ）。
      // 2026-09-24 反証: 夜の判定は同期部（受理時）だけだと、21:5x に受理された要求の after()（バースト 8s・画像の待ち 12s）が 22:00 を跨いだ時に
      //   brain-core の保険が false を返し、それを「ブレインが判断を返さなかった」（T3）と読んで generate-reply（冷えた書き直し ≈$0.7）を呼んでいた。
      //   ブレインの直前でもう一度判定し、夜なら自分の claim だけ外して下書きを作らずに終える（draft_pending_at は残す＝朝は cron の orphaned / sweep が拾う）
      if (await abortIfNightDefer("before-brain")) return;
      let brainGateDirect: BrainGateSnapshot | null = null;
      try {
        // 2026-09-13 監査: 旧は null の理由に関係なく brain_race_timeout_90s と記録していた（分析の省略・分析中の新着・書き込み見送り・失敗も
        //   「打ち切り」に数えられ、原因を分けられなかった）。打ち切りとブレインが判断を返さなかった場合を分けて記録する
        const BRAIN_TIMEOUT = Symbol("brain_timeout");
        const raced = await Promise.race([
          runBrainWithFollowups(convId, targetMessage, { origin: brainOrigin }),
          // FIX(post-Fable5): 旧値 60_000ms は extended thinking の最悪ケース（最大60s）と同値の境界で、
          // brain 完了と同時にタイムアウトが勝つと T3 フォールバックに落ちていた。
          // 90s に延ばすことで境界衝突を解消（90+180+α < maxDuration=300s で収支は安全）。
          new Promise<typeof BRAIN_TIMEOUT>((resolve) => setTimeout(() => resolve(BRAIN_TIMEOUT), 90_000)),
        ]);
        brainGateDirect = raced === BRAIN_TIMEOUT ? null : raced;
        console.log("[bg-async] brain serial done, convId:", convId, "gate:", brainGateDirect ? "fresh" : "null(fallback to DB fetch)");
        if (!brainGateDirect) {
          const timedOut = raced === BRAIN_TIMEOUT;
          console.log(JSON.stringify({tag:"degradation:T3",stage:timedOut ? "brain-gate-timeout" : "brain-gate-null",conversationId:convId,reason:timedOut ? "brain_race_timeout_90s" : "brain_returned_null",staleAgeMs:null}));
        }
      } catch (brainErr) {
        console.warn("[bg-async] brain serial failed（従来フォールバックで続行）:", String(brainErr), "convId:", convId);
        console.log(JSON.stringify({tag:"degradation:T3",stage:"brain-gate-error",conversationId:convId,reason:"brain_exception",staleAgeMs:null,error:String(brainErr).slice(0,200)}));
      }

      // 引用先の画像の読み取りを短く待つ（ブレインの間に終わっている事が多い。残っていても15秒で諦める）
      {
        const waitStartedAt = Date.now();
        const done = await Promise.race([
          quotedDetailPromise,
          new Promise<"timeout">((resolve) => setTimeout(() => resolve("timeout"), 15_000)),
        ]);
        if (done !== false) {
          console.log(JSON.stringify({ tag: "quoted:image-detail-wait", conversationId: convId, waitedMs: Date.now() - waitStartedAt, result: String(done) }));
        }
      }

      // ── brain完了後: 短時間複数メッセージ対策（DB再取得でtargetMessageを更新）──
      // brainは30-90秒かかるため、その間に届いた追加メッセージをDB再取得で取り込む
      // （例: メッセージ1のbg-asyncがatomic claimでロック中にメッセージ2が届いた場合）
      let effectiveTargetMessage = targetMessage;
      let effectiveRecentMsgs = recentMsgs;
      try {
        const { data: latestMsgsData } = await db.from("messages")
          .select("sender, text, image_url, created_at, is_aix_generated")
          .eq("conversation_id", convId)
          .order("created_at", { ascending: false }).limit(20);
        if (latestMsgsData && latestMsgsData.length > 0) {
          type MsgRow = { sender: string; text: string | null; image_url: string | null; created_at?: string; is_aix_generated: boolean | null };
          const latestList = (latestMsgsData as MsgRow[]).reverse().map((m) => ({
            sender: m.sender,
            text: m.text || (m.image_url ? "[画像]" : ""),
            imageUrl: m.image_url ?? undefined,
            createdAt: m.created_at,
            isAix: m.is_aix_generated ?? false,
          }));
          const latestStaffIdx = latestList.map((m, i) => m.sender === "staff" ? i : -1).filter((i) => i >= 0).at(-1);
          const latestAfterStaff = latestStaffIdx !== undefined ? latestList.slice(latestStaffIdx + 1) : latestList;
          const latestUnreplied = latestAfterStaff
            .filter((m) => m.sender === "customer" && m.text && m.text !== "[画像]" && m.text !== "[動画]")
            .slice(-10);
          const latestTarget = latestUnreplied.map((m) => m.text).join(MSG_SEP);
          if (latestTarget.trim()) {
            if (latestTarget !== targetMessage) {
              console.log("[bg-async] brain後DB再取得: 追加メッセージ検出 convId:", convId,
                "元:", JSON.stringify(targetMessage.slice(0, 80)),
                "最新:", JSON.stringify(latestTarget.slice(0, 80)));
              // A-9: brain は元 targetMessage を見て message-local フィールド（action/reply_direction/key_topics 等）を
              //      書いているため、2通目到着後にそのまま渡すと「前メッセージ向けの誤誘導」になる。
              //      残予算が十分（generate-reply 180s + 再brain 45s を 300s 内に収める）なら brain を1回だけ再実行し、
              //      再実行できない／失敗した場合は brainGateDirect を渡さず generate-reply 側の DB フェッチ＋鮮度判定（T2）に委ねる
              const elapsedMs = Date.now() - bgStartedAt;
              // 2026-11-05 作業員5（KB ea2a9405②・#8）: CONDUCTOR_REPLAN=on の時だけ、後から来た通がスタッフ・お礼・了承だけなら（conductor-replan.replanCandidate=keep）
              //   ブレインを再実行せず、前の通のブレインの判断（AIX も含めて・KB 2d0f33cf）をそのまま使う。前の判断が無い（stale-snapshot の null）時は今まで通り再実行
              //   竹内さんの番 227 の数え（11/05）: keep は 3番（お願いします）で誤り0。11/06 既定 on（CONDUCTOR_REPLAN=off で止める）
              const { conductorReplanOn, replanCandidate, replanDigest } = await import("@/app/lib/conductor-replan");
              const addedTexts = latestUnreplied.map((m) => m.text).filter((t) => !targetMessage.includes(String(t ?? "")));
              const rp = conductorReplanOn() && brainGateDirect ? replanCandidate({ newTexts: addedTexts, prevAix: (brainGateDirect as { action?: string | null }).action ?? null }) : null;
              if (rp?.kind === "keep") {
                const rpd = replanDigest({ kind: "keep", why: rp.why });
                console.log(JSON.stringify({ tag: "conductor:replan", conversationId: convId, rp: rpd, keepAix: rp.keepAix, elapsedMs }));
                // 2026-11-06 統括役: 毎日の拾い上げで数えられるように、前の判断の記録（brain_decision_logs の同じ analyzed_msg_ts の行）の digest に rp を足す
                void (await import("@/app/lib/conductor-replan-server")).markReplanDigest(convId, (brainGateDirect as { analyzed_msg_ts?: string | null }).analyzed_msg_ts ?? null, rpd).catch(() => {});
              } else {
              if (rp) console.log(JSON.stringify({ tag: "conductor:replan", conversationId: convId, rp: replanDigest({ kind: "reread", why: rp.why }), elapsedMs }));
              // 2026-09-13（名無しの権兵衛事例の YUMA 再現で判明）: 分析中に2通目が届くと、ブレインは「古い発言への判断」として
              //   スナップショットを返さない（null・brain:stale-snapshot）。旧はスナップショットがある時だけ再実行していたため、
              //   2通目を見たブレインが動かないまま生成に進んでいた → 新しい発言がある時はスナップショットの有無に関係なく1回だけ再実行する
              if (elapsedMs < 75_000) {
                try {
                  const rerun = await Promise.race([
                    runBrainWithFollowups(convId, latestTarget, { origin: brainOrigin }),
                    new Promise<null>((resolve) => setTimeout(() => resolve(null), 45_000)),
                  ]);
                  console.log("[bg-async] burst brain rerun:", convId, rerun ? "fresh" : "null(T2 fallback)", "elapsedMs:", elapsedMs);
                  brainGateDirect = rerun;
                } catch (rerunErr) {
                  console.warn("[bg-async] burst brain rerun failed（brainMetaDirect を渡さず T2 に委ねる）:", convId, String(rerunErr));
                  brainGateDirect = null;
                }
              } else if (brainGateDirect) {
                console.log("[bg-async] burst detected but budget exhausted → brainMetaDirect を渡さず T2 に委ねる:", convId, "elapsedMs:", elapsedMs);
                brainGateDirect = null;
              }
              }
            }
            effectiveTargetMessage = latestTarget;
            effectiveRecentMsgs = latestList;
          }
        }
      } catch (refreshErr) {
        console.warn("[bg-async] brain後DB再取得エラー（初期targetMessageで続行）:", refreshErr);
      }

      // 脳-DBブリッジ: 条件変更検出 → DB自動更新（返信プロンプト注入だけでなくDB側にも反映）
      // 2026-09-27 ブレインが「今回だけ」（temporary）・「条件の話でない」（none）と決めた番は登録の条件を書かない
      //   （その回だけの上書きは brain-core が AIX の検索に載せる・condition-change-scope.ts）
      // 2026-09-30 判断は発言ごと（未返信の束の先の「今回だけ」で後の切り替えの発言まで止めない・橋には今回だけの発言を渡さない）
      const bridgeBundle = brainGateDirect?.meta?.condition_change_type
        ? resolveScopeForBundle({ text: effectiveTargetMessage, brainScope: brainGateDirect.meta.condition_change_scope, brainFirst: (await import("@/app/lib/cond-scope-brain")).condScopeBrainFirstOn() }) // 2026-12-09 作業員E ④（BRAIN_COND_SCOPE_FIRST 既定 off）
        : null;
      const bridgeScope = bridgeBundle?.decision ?? null;
      if (bridgeScope && bridgeScope.scope !== "permanent") console.log(JSON.stringify({ tag: "bg-async:bridge-skip-scope", convId, ...bridgeScope }));
      if (brainGateDirect?.meta?.condition_change_type && conv.property_customer_id && bridgeScope?.scope === "permanent") {
        void applyBrainConditionChange(
          db,
          conv.property_customer_id as string,
          convId,
          bridgeBundle?.permanentText ?? effectiveTargetMessage,
          brainGateDirect.meta.condition_change_type as string,
        ).catch((e) => console.warn("[bg-async] brain-condition-bridge error:", e));
      }

      const { data: pc } = conv.property_customer_id
        ? await db.from("property_customers")
          .select("customer_name, desired_area, floor_plan, rent_min, rent_max, ai_summary, preferences, ng_points, walk_minutes, move_in_time, building_age, other_requests, additional_conditions, initial_cost_limit")
          .eq("id", conv.property_customer_id).single()
        : { data: null };

      // 直近20件に非AIXスタッフ返信があるか確認（brain-coreと同じ判定: AIX自動返信は除外）
      const hasStaffInLast20 = recentMsgs.some((m) => m.sender === "staff" && !m.isAix);

      // 直近20件にスタッフ返信がない場合: 全履歴から最新非AIXスタッフ返信を取得してコンテキストに注入
      // - hasAnyStaffMsg: 過去に返信済みか（effectiveState=first_reply 判定精度向上）
      // - 見つかれば先頭追加（generateReplyの inject last staff ロジックと統一）
      let hasAnyStaffMsg = hasStaffInLast20;
      let recentMsgsForGen = recentMsgs;
      // brain後再取得（effectiveRecentMsgs採用）時にも再注入できるよう外側スコープに保持
      let staffEntry: { sender: string; text: string; imageUrl: string | undefined; createdAt: string | undefined; isAix: boolean } | null = null;
      if (!hasStaffInLast20) {
        const { data: lastStaffData } = await db.from("messages")
          .select("sender, text, created_at")
          .eq("conversation_id", convId)
          .eq("sender", "staff")
          .eq("is_aix_generated", false)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (lastStaffData) {
          hasAnyStaffMsg = true;
          staffEntry = { sender: "staff", text: (lastStaffData.text as string) || "", imageUrl: undefined as string | undefined, createdAt: lastStaffData.created_at as string | undefined, isAix: false };
          recentMsgsForGen = [staffEntry, ...recentMsgs];
        }
      }

      // 初回対応かどうか（conversation-status.firstReplyStateOrNull・bg-async/cron/画面で同じ関数）:
      //   こちらが何も送っていない（AIX も含む・画像だけは除く）なら status が proposing（条件フォームで自動で上がる）でも初回（朱莉事例）
      let staffEngaged = hasAnyStaffMsg || staffHasEngaged(recentMsgs);
      if (!staffEngaged) {
        const { data: anyStaff } = await db.from("messages").select("text")
          .eq("conversation_id", convId).eq("sender", "staff").not("text", "is", null).limit(20);
        staffEngaged = staffHasEngaged(((anyStaff ?? []) as Array<{ text: string | null }>).map((m) => ({ sender: "staff", text: m.text })));
      }
      const baseState = parallelState ?? (conv.status as string);
      const effectiveState = firstReplyStateOrNull(baseState, staffEngaged) ?? baseState;

      type PC = { customer_name?: string; desired_area?: string; floor_plan?: string; rent_min?: number; rent_max?: number; ai_summary?: string; preferences?: string; ng_points?: string; walk_minutes?: number; move_in_time?: string; building_age?: number; other_requests?: string; additional_conditions?: string; initial_cost_limit?: number } | null;
      const pcData = pc as PC;
      // page.tsxのCustomerStructuredForGenと同じ構造（missingConditionsNote注入に必要）
      const customerStructured = pcData
        ? {
            move_in_time: pcData.move_in_time ?? null,
            rent_max: pcData.rent_max ?? null,
            desired_area: pcData.desired_area ?? null,
            walk_minutes: pcData.walk_minutes ?? null,
            floor_plan: pcData.floor_plan ?? null,
            initial_cost_limit: pcData.initial_cost_limit ?? null,
            building_age: pcData.building_age ?? null,
            other_requests: pcData.other_requests ?? null,
          }
        : null;
      // formatConditions と同じロジックで全フィールドを統一フォーマット
      const dbConditions = [
        pcData?.desired_area && `エリア: ${pcData.desired_area}`,
        pcData?.floor_plan && `間取り: ${pcData.floor_plan}`,
        (pcData?.rent_min || pcData?.rent_max) && `家賃: ${[pcData.rent_min ? manYen(pcData.rent_min) + "万円〜" : "", pcData.rent_max ? manYen(pcData.rent_max) + "万円以内" : ""].join("")}`,
        pcData?.walk_minutes && `駅徒歩: ${pcData.walk_minutes}分以内`,
        pcData?.move_in_time && `入居: ${pcData.move_in_time}`,
        pcData?.building_age && `築年数: ${pcData.building_age}年以内`,
        pcData?.preferences && `希望: ${pcData.preferences}`,
        pcData?.ng_points && `NG: ${pcData.ng_points}`,
        pcData?.other_requests && `その他: ${pcData.other_requests}`,
        pcData?.additional_conditions && (() => {
          const clean = pcData.additional_conditions!.split("\n").map((l) => l.replace(/^【[^】]*】/, "").trim()).filter(Boolean).join("、");
          return clean ? `追加条件: ${clean}` : null;
        })(),
      ].filter(Boolean).join("\n");
      const customerConditions = dbConditions || memo;

      // お客様メッセージから返信ヒントを自動抽出
      // ※ effectiveTargetMessage を使う（brain後DB再取得で追加メッセージが含まれている可能性がある）
      const msgLines = effectiveTargetMessage.split(MSG_SEP).join("\n").split("\n").map((l) => l.trim()).filter(Boolean);

      // ① 箇条書き条件（3行以上の短い行）
      const shortLines = msgLines.filter((l) => l.length <= 25);
      const isBulletConditions = shortLines.length >= 3;

      // ② 条件変更・緩和キーワード（1〜2行でも発火）
      const COND_RE = /[0-9０-９]+万|[0-9０-９]+LDK|[0-9０-９]+[KDk]|エリア|区|駅|間取り|家賃|広さ|㎡|ペット|駐車場|築/;
      const ACT_RE = /含めて|を外|に変え|以上|以下|でも可|気にしな|上げて|下げて|緩め|広げ|に絞|でお願い|から探|も探/;
      const PICKUP_RE = /ありませんか|ありますか|送って|ピックアップ|おすすめ|オススメ|出てます|教えて/;
      const hasConditionChange = msgLines.some((l) => COND_RE.test(l) && ACT_RE.test(l));
      const hasPickupRequest = msgLines.some((l) => PICKUP_RE.test(l));

      // ③ スタッフが申込フォーム説明を送った直後のお客様の短い確認質問
      // 例：「住居年数・勤務先名・携帯番号…」→「今の就職先ですか？？」
      // → フォームはまだ記入していない段階。送付催促は絶対NG。質問に端的に答えるだけ。
      const APPLY_FORM_RE = /住居年数|携帯番号|続柄|勤務先名|勤務先所在地|現住所|本人確認書類|運転免許証|マイナンバー|お申込|申込フォーム|入居審査|緊急連絡先|保証人/;
      const lastStaffMsgText = effectiveRecentMsgs.filter((m) => m.sender === "staff" && !m.isAix).at(-1)?.text ?? "";
      const staffJustSentFormInfo = APPLY_FORM_RE.test(lastStaffMsgText);
      const isShortClarifyingQ = effectiveTargetMessage.trim().length < 40 && /[？?]|ですか|でしょうか|でいい|でもいい/.test(effectiveTargetMessage);

      let replyHint = "";
      // first_reply は phase_guide の パターンA が最適対応（挨拶+条件復唱+ピックアップ宣言）
      // replyHint を渡すと指定生成モード「2〜3行制限」が発動してパターンAが潰されるため除外
      if (effectiveState !== "first_reply") {
        if (staffJustSentFormInfo && isShortClarifyingQ) {
          // ③ 申込説明直後の確認質問：送付催促・フォーム記入促進は絶対に書かない
          replyHint = `【⚠️ 申込フォーム説明への確認質問】スタッフが直前に申込必要書類を案内済み。お客様はフォームをまだ記入していない段階での確認質問。「記入完了したら送ってください」「お送りください」等の送付催促は絶対に書かない。質問に端的に答えるだけでよい。`;
        } else if (isBulletConditions) {
          replyHint = `【お客様が列挙した条件・要望（返信で具体的に言及すること）】${shortLines.slice(0, 8).join("・")}`;
        } else if (hasConditionChange || hasPickupRequest) {
          replyHint = `【条件変更/ピックアップ依頼（追加質問禁止・変更内容を具体的に言葉にして即行動宣言）】${msgLines.join("・")}`;
        }
      }

      const baseUrl = getBaseUrl();
      console.log("[bg-async] calling generate-reply at:", baseUrl, "convId:", convId, "state:", effectiveState);

      // 2026-09-13 竹内（名無しの権兵衛事例）: AIX の判断で下書きを作らずに終える時（下の2か所）も「生成中」の印を外す。
      //   旧: 印（draft_attempted_at）が5分残り、その間に届いたお客様の2通目（「内見は9/14の12:00からでお願いしたいです！」）の
      //   bg-async は「生成中」でスキップ → 2通目を見たブレインが一度も動かず、1通目（4件を内見したい）だけを見た 内覧日調整 のままだった
      //   （スタッフは待ち合わせ場所を押した）。印を外した後、保存済みの判断がまだ見ていないお客様の発言があればブレインをもう一度動かす
      //   （印で弾かれた2通目の救済）。2通目まで見れば今のブレインは 待ち合わせ場所 を選ぶ（01:38 で切った試し実行 4/4）
      const finishWithoutDraft = async () => {
        await db.from("conversations").update({ draft_attempted_at: null }).eq("id", convId).eq("draft_attempted_at", claimedAt);
        try {
          const [{ data: seen }, { data: lastCust }] = await Promise.all([
            db.from("conversations").select("suggested_aix_meta, last_brain_meta").eq("id", convId).maybeSingle(),
            db.from("messages").select("created_at").eq("conversation_id", convId).eq("sender", "customer")
              .order("created_at", { ascending: false }).limit(1).maybeSingle(),
          ]);
          const ts = (m: unknown) => (m as { analyzed_msg_ts?: string | null } | null)?.analyzed_msg_ts ?? null;
          if (brainMissedCustomerMessage(lastCust?.created_at as string | undefined, [ts(seen?.suggested_aix_meta), ts(seen?.last_brain_meta)])) {
            console.log(JSON.stringify({ tag: "brain:catch-up", conversationId: convId, latestCustomerAt: lastCust?.created_at ?? null }));
            await runBrainWithFollowups(convId, undefined, { origin: brainOrigin });
          }
        } catch (catchUpErr) {
          console.warn("[bg-async] catch-up brain failed:", convId, String(catchUpErr));
        }
      };

      // 2026-10-08 竹内さんの決定（ブレインに一本化）: 下書きを止めるかは reply_mode（ブレイン）だけで決める（下の reply_mode=aix の分岐）。
      //   旧はやること（line_tasks の property_send・estimate_sheet・24時間以内）があると、ブレインが返信と判断していても [AIX誘導中] で止めていた
      //   （語で作られた やること・6月の自由文の残り）。戻す: DRAFT_BLOCK_BY_TASK=on
      const { data: pendingTasks } = process.env.DRAFT_BLOCK_BY_TASK === "on"
        ? await db.from("line_tasks")
          .select("task_type, created_at")
          .eq("conversation_id", convId)
          .eq("status", "pending")
        : { data: [] as Array<{ task_type: string; created_at: string | null }> };
      // 2026-09-12 竹内（名無しの権兵衛事例）: 24時間以上前のやること（誤作成・放置）は下書きを止めない。
      //   旧: 「スタック救済」は ai_draft が既に [AIX誘導中] の時だけで、顧客の新着ごとに ai_draft が空に戻るため永久に救済されず、
      //   9/10 の誤作成タスクで 9/12 の「初期費用教えて下さい」に下書きが出なかった（残っていた物件ピックアップのやること 29件）
      const AIX_TASK_FRESH_MS = 24 * 60 * 60 * 1000;
      const freshPendingTasks = (pendingTasks ?? []).filter((t: { created_at: string | null }) =>
        !!t.created_at && Date.now() - Date.parse(t.created_at) < AIX_TASK_FRESH_MS);
      const activeTaskTypes = freshPendingTasks.map((t: { task_type: string }) => t.task_type);

      // AIX誘導タスクがある場合はdraft生成をスキップ（property_checkは短い返しを生成するため除外）
      if (activeTaskTypes.some((t: string) => AIX_SKIP_TYPES.has(t))) {
        // 既に[AIX誘導中]かつタスクが2時間以上前に作成 → スタック判定・テキストドラフト生成に進む
        // （staff がAIXモーダルをキャンセルした等でタスクが放置されたケースの救済）
        const AIX_STUCK_MS = 2 * 60 * 60 * 1000;
        const isAlreadySentinel = conv.ai_draft === "[AIX誘導中]";
        const oldestAixMs = Math.min(...freshPendingTasks
          .filter((t: { task_type: string }) => AIX_SKIP_TYPES.has(t.task_type))
          .map((t: { created_at: string | null }) => t.created_at ? Date.parse(t.created_at) : Infinity));
        const isStuck = isAlreadySentinel && isFinite(oldestAixMs) && (Date.now() - oldestAixMs) > AIX_STUCK_MS;
        if (!isStuck) {
          await db.from("conversations")
            .update({ ai_draft: "[AIX誘導中]", draft_pending_at: null })
            .eq("id", convId)
            .is("ai_draft", null);
          console.log("[bg-async] AIXタスク進行中のためdraft生成スキップ:", convId, activeTaskTypes);
          await finishWithoutDraft();
          return;
        }
        console.log("[bg-async] AIXタスク2時間以上スタック・テキストドラフト生成試行:", convId, activeTaskTypes);
      }

      // brain が AIX を指示している場合は下書き生成をスキップ（line_tasks有無に関わらず）
      if (brainGateDirect?.meta?.reply_mode === "aix") {
        console.log("[bg-async] brain reply_mode=aix → draft skip, convId:", convId);
        await db.from("conversations")
          .update({ ai_draft: "[AIX誘導中]", draft_pending_at: null })
          .eq("id", convId)
          .is("ai_draft", null);
        await finishWithoutDraft();
        return;
      }

      // ─── 2026-09-21 竹内「文締めることなくて完全にしまってたら返信しなくて大丈夫」───
      //   直前の送信が締めで終わっていて、お客様も短いお礼・了承だけなら**下書きを作らない**。
      //   作ると、書く材料が無いので直前と同じ締めをなぞる（竹内さんのスクショの形）。
      //
      //   ⚠ ここはブレインの後に置く。ブレインが AIX を選ぶ場面は上の reply_mode=aix で先に抜けるので、
      //     AIX の提案を落とさずに「下書きだけ作らない」にできる。
      //   実測（scripts/audit-skip-draft.ts・直近180日・申込以降を除く）:
      //     止まるのは お客様の発言 3,017回中 32回（1.1%）。
      //     そのうち3時間以内にスタッフが実際に返信していたのは 20回（62.5%）＝その分は手で書くことになる。
      //     返信していなかったのは 12回（37.5%）。過半数の線は引けないので、竹内さんの判断で「作らない」に倒した。
      //   止めるのは**下書きを作ること**だけなので、外してもお客様に変な文は飛ばない（入口を閉じるだけ）。
      //   戻す時は SKIP_CLOSED_DRAFT=off
      if (process.env.SKIP_CLOSED_DRAFT !== "off") {
        const staffIdx = recentMsgs.map((m, i) => (m.sender === "staff" ? i : -1)).filter((i) => i >= 0);
        const lastIdx = staffIdx.at(-1);
        const prevStaffText = lastIdx === undefined ? "" : (() => {
          // スプリット送信（3分以内の連投）は1通として結合する
          const parts: string[] = [];
          for (let i = lastIdx; i >= 0 && recentMsgs[i].sender === "staff"; i--) {
            const cur = recentMsgs[i].createdAt ? Date.parse(recentMsgs[i].createdAt as string) : NaN;
            const nxt = recentMsgs[i + 1]?.createdAt ? Date.parse(recentMsgs[i + 1].createdAt as string) : NaN;
            if (parts.length > 0 && Number.isFinite(cur) && Number.isFinite(nxt) && nxt - cur >= 180_000) break;
            parts.unshift(recentMsgs[i].text ?? "");
          }
          return parts.join("\n");
        })();
        // 2026-10-06 ⑫（末桜「移動の連絡まち」）: こちらが「分かりましたら（決まりましたら）お知らせください」とお客様の連絡待ちにした後のお礼・お詫びだけも作らない
        //   （本番 365日でスタッフが返したのは 0/1・waiting-customer-info.ts。「すみません」は isShortAckOnly のお礼の語に無いので別に見る）
        const waitingInfo = waitingOnCustomerInfo(recentMsgs.map((m) => ({ sender: m.sender, text: m.text })));
        const ruleVerdict = waitingInfo.waiting ? { skip: true, reason: `お客様の連絡待ち（${(waitingInfo.evidence ?? "").slice(0, 30)}）` } : shouldSkipDraftAfterClosing({ prevStaffText, customerText: targetMessage });
        // 2026-10-14 竹内さん「返信なのに下書きが無い番をブレイン基準に」: ブレインの判断がある時はブレインで決める（「返信不要」と言った時だけ止める）。
        //   ブレインの判断が無い（T3）時は旧の規則のまま。戻す BRAIN_DRAFT_SKIP=off（app/lib/brain-draft-skip.ts）
        const verdict = decideClosedDraftSkip({ brainMeta: brainGateDirect?.meta as BrainDraftMeta, rule: ruleVerdict });
        if (ruleVerdict.skip && !verdict.skip) console.log(JSON.stringify({ tag: "bg-async:closed-skip-overridden-by-brain", conversationId: convId, rule: ruleVerdict.reason }));
        if (verdict.skip) {
          console.log(JSON.stringify({ tag: "bg-async:no-reply-needed", conversationId: convId, reason: verdict.reason }));
          await db.from("conversations")
            .update({ ai_draft: DRAFT_SENTINEL_NO_REPLY, draft_pending_at: null })
            .eq("id", convId)
            .is("ai_draft", null);
          await finishWithoutDraft();
          return;
        }
      }

      // 2026-09-24 反証: ブレインの間（最大90s）に 22:00 を跨いだ時、バースト再実行の null（T2）で冷えた返信生成に進まないよう、生成の直前でも判定する
      if (await abortIfNightDefer("before-generate")) return;

      // 180秒タイムアウト: generate-replyはStep1(最大45s)+Step2(最大45s)+余裕=最大90s超。
      // 40秒では重い会話で構造的に常にタイムアウトするため150秒に引き上げ、
      // さらに brain直列実行（最大30s）が先行するようになった分を考慮して180秒へ拡大
      // （brain 30s + fetch 180s + 前後DB操作でも after() maxDuration=300s 内に収まる）
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 180000);

      // brain後DB再取得で effectiveRecentMsgs が採用される場合、L44x で先頭注入した
      // 「最新の非AIXスタッフ返信」（staffEntry）が破棄され「初めまして」誤生成の原因になる。
      // 採用が確定したこのタイミングでスタッフ文脈を再注入する
      let recentMessagesForReply = effectiveRecentMsgs !== recentMsgs ? effectiveRecentMsgs : recentMsgsForGen;
      if (
        staffEntry &&
        !recentMessagesForReply.some(
          (m: { sender: string; isAix?: boolean }) => m.sender === "staff" && !m.isAix
        )
      ) {
        recentMessagesForReply = [staffEntry, ...recentMessagesForReply];
      }

      // この生成が答える最新のお客様発言の時刻（保存直前に「これより新しい発言が届いていないか」を確かめる）
      const answeredCustomerAt = [...effectiveRecentMsgs].reverse().find((m) => m.sender === "customer")?.createdAt ?? null;
      let draftRes: Response;
      try {
        draftRes = await fetch(`${baseUrl}/api/generate-reply`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            message: effectiveTargetMessage,
            // 2026-09-09 Fable5: 通単位の配列（generate-reply の splitMessageUnits が優先して使う）
            customerMessages: effectiveTargetMessage.split(MSG_SEP).map((s) => s.trim()).filter(Boolean),
            state: effectiveState,
            // 紐付き顧客名 → なければ conversationsの表示名（LINEの名前）をフォールバック
            customerName: pcData?.customer_name || (conv.customer_name as string) || "",
            // brain後DB再取得で追加メッセージが取り込まれている場合は effectiveRecentMsgs を優先
            // （スタッフ文脈が必要な場合は staffEntry 再注入済みの recentMessagesForReply を使用）
            recentMessages: recentMessagesForReply,
            customerConditions,
            customerSummary: pcData?.ai_summary || "",
            // 条件ヒアリング状況（missingConditionsNote注入のために必要）
            ...(customerStructured ? { customerStructured } : {}),
            replyHint,
            // 2026-10-15 #7: お客様の文の語から作った自動の手がかり（本質がブレインの番は generate-reply が材料の注記に下げる・REPLY_HINT_BRAIN=off で旧）
            replyHintAuto: !!replyHint,
            activeTaskTypes,
            // RLHF断絶修正: conversationId を渡して generate-reply 側の logKnowledgeApply を発火させる
            // （knowledge_apply_log 記録 → text_retention / deal_outcome フィードバック対象化）
            // ※ generate-reply 側も ai_draft を保存するが同一内容の冪等上書きのため二重化の実害なし
            conversationId: convId,
            // reply_modeゲート有効化（brain判定がaixなら自動ドラフトを生成しない）
            enforceReplyModeGate: true,
            // S-4: 初回判定を履歴窓（20件）ではなく全履歴の事実で渡す（初回挨拶の強制／免除を生成・検査で一致させる）
            hasStaffReplied: hasAnyStaffMsg,
            // brain直列実行の結果を直接渡す（generate-reply側のDBフェッチをスキップ）。
            // 直前に自分で書いた値なので鮮度保証あり。null時は渡さず従来のDBフェッチに任せる
            ...(brainGateDirect ? { brainMetaDirect: brainGateDirect } : {}),
          }),
        });
        clearTimeout(timeoutId);
      } catch (fetchErr) {
        clearTimeout(timeoutId);
        const isTimeout = fetchErr instanceof Error && fetchErr.name === "AbortError";
        const errMsg = isTimeout ? "timeout (180s)" : String(fetchErr);
        console.error("[bg-async] fetch error:", errMsg, "baseUrl:", baseUrl, "convId:", convId);
        // 3回失敗までは draft_attempted_at をクリアして即リトライ可能にする
        // （残すとUIの再トリガー・cronが5分バックオフでサイレントスキップされ「準備中...」のまま止まる。
        //   UIのポーリングは draft_attempted_at=null を「生成失敗」として検知し再生成ボタンに切替える）
        const failCount = (conv.draft_fail_count ?? 0) + 1;
        await db.from("conversations").update({
          draft_fail_count: failCount,
          draft_last_error: errMsg.slice(0, 500),
          ...(failCount < 3 ? { draft_attempted_at: null } : {}),
        }).eq("id", convId);
        return;
      }

      if (!draftRes.ok || !draftRes.body) {
        const errMsg = `generate-reply non-ok: ${draftRes.status} ${draftRes.statusText}`;
        console.error("[bg-async]", errMsg, "convId:", convId);
        // 3回失敗までは draft_attempted_at をクリア（上のfetch errorと同じ理由）
        const failCount = (conv.draft_fail_count ?? 0) + 1;
        await db.from("conversations").update({
          draft_fail_count: failCount,
          draft_last_error: errMsg,
          ...(failCount < 3 ? { draft_attempted_at: null } : {}),
        }).eq("id", convId);
        return;
      }

      const reader = draftRes.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "", metaDone = false, fullText = "";
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          const chunk = decoder.decode(value, { stream: true });
          if (!metaDone) {
            buffer += chunk;
            const nl = buffer.indexOf("\n");
            if (nl >= 0) {
              try {
                const meta = JSON.parse(buffer.slice(0, nl)) as { ok: boolean; reason?: string };
                if (!meta.ok) {
                  if (meta.reason === "aix_required") {
                    // ゲート側で ai_draft="[AIX誘導中]" + draft_pending_at=null 保存・スタッフ通知済み
                    console.log("[bg-async] reply_mode=aix のため自動ドラフトスキップ, convId:", convId);
                  } else if (meta.reason === "post_apply_status") {
                    // 2026-09-20 竹内「ステータス申込以降は別の管理ツールで LINE しているので返信生成しなくて良い」
                    //   失敗ではなく仕様どおりのスキップ（エラーログにしない）
                    console.log("[bg-async] 申込以降のため自動ドラフトスキップ, convId:", convId);
                  } else {
                    console.error("[bg-async] generate-reply meta.ok=false, convId:", convId);
                  }
                  return;
                }
              } catch (parseErr) {
                console.error("[bg-async] meta parse error:", String(parseErr), "buffer:", buffer.slice(0, 100), "convId:", convId);
                return;
              }
              metaDone = true;
              fullText = buffer.slice(nl + 1);
            }
          } else {
            fullText += chunk;
          }
        }
      } catch (streamErr) {
        console.error("[bg-async] stream read error:", String(streamErr), "convId:", convId, "partial text length:", fullText.length);
        // 部分テキストがあれば保存を試みる（内部タグは除去のみ。suggested_aix_meta は brain（runBrainAndNotify）が書き込み済みのため触らない）
        const partialDraft = stripStreamTrailers(fullText
          .replace(/\n?<<<SUGGESTED_AIX:[\s\S]*?>>>/g, "")
          .replace(/\n?<<<STOP_REASON:[\w-]*>>>/g, ""));
        if (partialDraft.length > 20 && await newerCustomerMessageAfter(convId, answeredCustomerAt)) {
          console.log(JSON.stringify({ tag: "draft:superseded", conversationId: convId, answeredAt: answeredCustomerAt, caller: "bg-async:partial" }));
          await db.from("conversations").update(SUPERSEDED_DRAFT_UPDATE).eq("id", convId);
        } else if (partialDraft.length > 20) {
          await db.from("conversations").update({ ai_draft: partialDraft, draft_pending_at: null, draft_attempted_at: null }).eq("id", convId).is("ai_draft", null);
          console.log("[bg-async] saved partial draft:", partialDraft.length, "chars, convId:", convId);
        }
        return;
      }

      // 内部タグ（<<<SUGGESTED_AIX:{...}>>> / <<<STOP_REASON:xxx>>>）を本文から除去してから保存
      // （未除去のまま保存すると内部指示が顧客に届く事故になるため防御的に除去。
      //   suggested_aix_meta は brain（runBrainAndNotify）が draft 生成前に書き込み済みのため、ここでは書かない）
      // 2026-12-10 作業員D: FINAL_CHECK 等も含めて内部の印を全部外す（印だけの下書きを保存しない・draft-text.stripStreamTrailers）
      const finalDraft = stripStreamTrailers(fullText
        .replace(/\n?<<<SUGGESTED_AIX:[\s\S]*?>>>/g, "")
        .replace(/\n?<<<STOP_REASON:[\w-]*>>>/g, ""));
      // 2026-09-13 監査 抜け2: 生成中にお客様の新しい発言が届いていたら、この（前の発言向けの）下書きは保存しない
      //   （生成中の印だけ外して draft_pending_at を残す → cron が新しい発言まで含めて作り直す。判定は draft-supersede.ts）
      const supersededBy = finalDraft ? await newerCustomerMessageAfter(convId, answeredCustomerAt) : null;
      if (supersededBy) {
        console.log(JSON.stringify({ tag: "draft:superseded", conversationId: convId, answeredAt: answeredCustomerAt, newerAt: supersededBy, caller: "bg-async" }));
        await db.from("conversations").update(SUPERSEDED_DRAFT_UPDATE).eq("id", convId);
      } else if (finalDraft) {
        // ai_draft IS NULL ガード: 人間が編集中の場合は上書きしない
        const { error: saveErr } = await db.from("conversations")
          // draft_attempted_at: null でロック解放 → 次メッセージ到着時に after()B が即再claimできる
          .update({ ai_draft: finalDraft, draft_pending_at: null, draft_fail_count: 0, draft_attempted_at: null })
          .eq("id", convId)
          .is("ai_draft", null);
        if (saveErr) {
          console.error("[bg-async] save error:", saveErr.message, "convId:", convId);
        } else {
          console.log("[bg-async] draft saved OK, length:", finalDraft.length, "convId:", convId);
          // 2026-10-20 すれ違い（P1 54ec8c71）: 判定と保存の間に届いたお客様の発言を保存の後にもう一度見る（draft-supersede）
          await revertDraftIfSupersededAfterSave(convId, answeredCustomerAt, finalDraft, "bg-async");
        }
      } else {
        // 空ドラフト（ストリーム正常終了だが出力なし）も失敗として扱う。
        // fail_count加算＋3回未満は draft_attempted_at をクリアしないと
        // UIが「準備中...」のまま固まり、cronも5分バックオフでサイレントスキップされる
        console.warn("[bg-async] empty draft, convId:", convId, "targetMessage:", targetMessage.slice(0, 50));
        const failCount = (conv.draft_fail_count ?? 0) + 1;
        await db.from("conversations").update({
          draft_fail_count: failCount,
          draft_last_error: "empty draft (stream ended with no output)",
          ...(failCount < 3 ? { draft_attempted_at: null } : {}),
        }).eq("id", convId);
      }
    } catch (err) {
      console.error("[bg-async] unhandled error:", String(err), "convId:", convId);
    }
  });

  return NextResponse.json({ ok: true, started: true });
}
