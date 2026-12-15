"use client";
// 売上サポ「ピックアップ」: LINE の一覧と同じ形でお客様を並べ、タップすると会話風に開く。
//   左＝ブレイン（拡張が送った1回分の物件と判断・🌟オススメ）／右＝スタッフ（送った・見送り・メモ）
// 2026-09-24 竹内「紐づいているお客さんで LINE のチャット一覧のような UI。判断したのが LINE の会話風に送られる形。
//   DeepSeek 側は左・スタッフの会話は右。スタッフは確認してお客さんに送るだけ」
import { DETAIL_FIRST_HOURS } from "@/app/lib/pickup-detail-window";
import { loadPickupList, cachedPickupList, PICKUP_LIST_DAYS, PICKUP_LIST_FIRST_DAYS } from "@/app/lib/pickup-list-load";
import { cacheGet } from "@/app/lib/page-cache";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type React from "react";
import { bestPointLabel, roundBestId, bestBasisFor, type CustomerBest } from "@/app/lib/pickup-best";
import type { StarSituation } from "@/app/lib/recommend-star-rank";
// 2026-09-27 竹内「画像で分析の部分も上の部分にまとめる」「物件名に号室もいれる」「AD は物件名の横にもスタンプで」（純関数・import なし）
import { nameWithRoom, cardRoom, splitAdStamp, imageChipOf, roundImageLine, pointsLabel, type ImageChip } from "@/app/lib/pickup-listing-text";
import { needsTrimBeforeAnalysis, pickSaveImageUrl, saveImageFileName } from "@/app/lib/pickup-image-url";
import { sortForReview, buildReasonView, formatScoreBreakdown, pickTopForAix, defaultAixChecks, pickQualityTop, qualityPickLabel, qualityPickMessage, dealConfirmMessage, underReviewBlockMessage, adUnder1ConfirmMessage, sentBeforeIds, sentConfirmMessage, type SentHistLite } from "@/app/lib/pickup-review-order";
import { isFirstProposalRound } from "@/app/lib/pickup-ad-priority";
import { isStaleForAdUnder1 } from "@/app/lib/ad-under1-policy";
// 2026-09-27 竹内「ここは合わせる」: 画像の点を判定の点に足す（画像の加点・判定と同じ希望は数えない・純関数）
import { imageBonusOf, signedPoints, IMAGE_BONUS_MAX, IMAGE_BONUS_MIN, type ImageAnalysisForBonus } from "@/app/lib/pickup-image-bonus";
import { floorLabel, NOT_NEEDED_CLAUSE_RE, type PickupEquipment } from "@/app/lib/pickup-equipment";
import type { PickupTerms } from "@/app/lib/pickup-terms";
import { PICKUP_EXPIRED_LABEL, PICKUP_EXPIRED_ACTION_NOTE } from "@/app/lib/pickup-retention";
import { buildPickupCardView, groupPickupRounds, mergeRoundItems, roundSiteSummary, siteLabel, verdictCounts, type CardMark, type CellTone } from "@/app/lib/pickup-card-view";
import { sameDaySendRound, sameDayConfirmLine, otherDayStopLine } from "@/app/lib/pickup-same-day"; // 2026-11-24 作業員A（竹内さん「同じ日ならまたいで送れるように」・PICKUP_SEND_SAME_DAY・既定 on）
import { sortByNewArrivals } from "@/app/lib/new-arrivals";
import { summarizeWebBrainProgress, webBrainBlockReason, type WebBrainSite, type WebBrainProgress, type CommandLite } from "@/app/lib/web-brain-search";
// 2026-09-25 検索の点検: 回の見出しに「この回の検索: 駅 3/4・東三国が入っていない」（純関数だけ・サーバーの物は import しない）
import { pickAuditForRound } from "@/app/lib/search-audit-check";
// 2026-09-25 竹内「複数選択なら AIX 物件ピックアップ・1件なら AIX 物件オススメ（一番オススメだから）」
import { multiAccountConfirmMessage } from "@/app/lib/send-account";
import { pickupCardWarn, singleRecommendConfirm } from "@/app/lib/pickup-card-warn";
import { buildOpenAixHref } from "@/app/lib/aix-open-link";
import { pickupTargetConversation, buildPickupAixHref, PICKUP_AIX_MAX, chunkTrimImages, TRIM_POST_BUDGET_CHARS, planPickupAixSelection, pickupAixSelectionLabel, isPickupCheckable } from "@/app/lib/pickup-aix-handoff";
// 2026-09-27 竹内「ピックアップや物件オススメで送った物件は、送ったのが分かるバッジ」（純関数・サーバーの物は import しない）
import { sentBadgesFor } from "@/app/lib/pickup-sent-badge";
// 2026-09-27 竹内「メモ欄に条件を送ったら、それに連動して検索」: メモの検索の指示 → 一時調整の要約 → 確かめて［実行］（軽い物だけ import）
import { looksLikeSearchInstruction, overrideLine, overrideJudgeLine, overrideRulerKey, type SearchOverride, type RegisteredConditions, type OverrideSite } from "@/app/lib/search-override";
// 2026-09-27 竹内「まずピンポイント検索して、なければ広げて検索する形。ピンポイント検索で行ったか広げて検索を行ったかもちゃんと分かるように」（純関数だけ）
import { normalizeSearchMode, roundSearchModeLine, type ChainNote } from "@/app/lib/search-widen-chain";
// 2026-09-30 竹内「ここにも分かりやすいようにお客さんの条件を入れておく」: 会話の一番上に常に出す「🔎 お客様の条件」（純関数と画面の部品だけ）
import PickupConditionsBar from "@/app/components/PickupConditionsBar";
import PickupEstimateButton from "@/app/components/PickupEstimateButton";
import SendbackRoomsBar from "@/app/components/SendbackRoomsBar";
import PickupTalkPane from "@/app/components/PickupTalkPane"; // 2026-12-16 作業員W4（竹内さん「一番左側にそのお客さんとのラインのトーク」）
import { talkNameKey, type TalkName } from "@/app/lib/talk-property-marks";
import { latestOverrideLabel } from "@/app/lib/customer-condition-view";
// 2026-10-06 ⑰: 物件オススメ＝送った束の中から1件（AIX の判定と同じ時間の線・recommendation-frame は純関数で画面から読める）
import { BUNDLE_COMPARE_WINDOW_HOURS } from "@/app/lib/recommendation-frame";
import { canonicalRoomNo } from "@/app/lib/room-no";

const INTERNAL_AUTH_HEADER = { Authorization: `Bearer ${process.env.NEXT_PUBLIC_INTERNAL_API_SECRET ?? ""}` };

type Item = {
  id: number; rank: number; property_name: string; room_no: string | null; summary_text: string;
  pdf_blob_url: string | null; pdf_has_text: boolean; verdict: string | null; score: number | null;
  reasons_ja: string[] | null; reason_codes?: string[] | null; ad_yen: number | null; profit_yen: number | null; recommended: number; status: string; sent_at: string | null;
  page_image_url: string | null; agent_image_url?: string | null; trim_image_url?: string | null; image_lines: string[] | null; image_facts: Record<string, boolean | null> | null;
  image_analysis?: { match?: number | null; [k: string]: unknown } | null;
  equipment?: PickupEquipment | null;
  /** 2026-09-25 資料の表の募集の条件（敷礼・築年・入居時期・契約・更新料）と希望の照合 */
  terms?: PickupTerms | null;
  /** 2026-09-25 物件の場所と希望のエリア・通勤の照合（area-want.ts の PickupLocation・画面は line と area.code だけ読む） */
  location?: { line?: string; area?: { code?: string; why?: string } | null; ward?: string | null; stations?: Array<{ station?: string | null; line?: string | null; walk?: number | null }> | null } | null;
  /** 2026-09-25 画像・資料の保存期間（届いてから 72時間・pickup-retention.ts）。切れた行は URL が空で来る */
  expired?: boolean; expiry_hours_left?: number | null; expiry_warn?: boolean;
  /** 元の回（まとめた回の中でどの回・どのサイトから来たか） */
  batch_id?: string; site?: string | null;
  /** 2026-09-27 案A: その回をメモの上書きで判定した印（search-override.ts の PickupSearchOverride）。無い行＝登録の条件 */
  search_override?: unknown;
  /** 2026-09-27 その回を見つけた検索の種類（pinpoint｜widen・無い行＝分からない） */
  search_mode?: string | null;
  /** 2026-09-27 資料の文字のまま: AD の欄（「A D 2ヶ月（税込）（-1万）」）と号室名（「0808」）。詳細 API が pdf_text から読む（無ければ null） */
  ad_text?: string | null; room_text?: string | null;
  /** 2026-09-28 資料の現況の申込の状況（審査中・商談中）。詳細 API が読む（無ければ null・画面は terms からも読む） */
  deal_status?: string | null;
};

/** 2026-09-27 カードの検索の種類の印（🎯 ピンポイント／🔎 広げて）。分からない行は出さない */
function SearchModeChip({ mode }: { mode: string | null | undefined }) {
  const m = normalizeSearchMode(mode);
  if (!m) return null;
  return m === "pinpoint"
    ? <span className="text-[9px] font-bold whitespace-nowrap px-1 py-[2px] rounded" style={{ background: "#e8f5e9", color: "#1b5e20" }} title="条件ぴったりの検索で見つかった物件（+10点）">🎯 ピンポイント</span>
    : <span className="text-[9px] font-bold whitespace-nowrap px-1 py-[2px] rounded" style={{ background: "#fff3e0", color: "#e65100" }} title="家賃・エリア・広さを少し広げた検索で見つかった物件（加点なし）">🔎 広げて</span>;
}

/**
 * 2026-09-27 案A: 回（まとめた回）の中で「メモの条件で判定した」旨の1行。登録の条件と違う点が付く理由をカードの上に出す。
 *   混ざった回（上書きの回と登録の条件の回）は、👑 が一番新しい回の条件の物件から選ばれることも書く（pickup-best.sameRulerCandidates）
 */
function roundOverrideNote(items: ReadonlyArray<Pick<Item, "search_override">>): { line: string; mixed: boolean } | null {
  const lines = [...new Set(items.map((x) => overrideJudgeLine(x.search_override)).filter(Boolean))];
  if (!lines.length) return null;
  const mixed = new Set(items.map((x) => overrideRulerKey(x.search_override))).size > 1;
  return { line: lines.join("／"), mixed };
}
/**
 * 1回分。2026-09-25 竹内「まとめられていない」: 画面では短い間に届いた回（リアプロ・itandi）を1つにまとめた回（pickup-card-view.groupPickupRounds）で扱う。
 *   まとめた回は batch_id＝元の回を「,」でつないだ物（/send もこの形を受ける）・parts＝元の回
 */
type Batch = { batch_id: string; created_at: string; site: string | null; conversation_id: string | null; items: Item[]; round_id?: string | null; parts?: Batch[]; last_at?: string };
type Note = { id: number; created_at: string; batch_id: string | null; text: string; author: string | null };
type LineLite = { profile_image_url: string | null; updated_at: string | null; account: string | null; status: string | null; last_sender: string | null };
type SentHist = { id: string; property_name: string; room_no: string | null; channel: string | null; delivery: string | null; source: string | null; sent_at: string; image_url: string | null; pickup_id: number | null };
type Customer = { key: string; property_customer_id: string | null; conversation_id: string | null; customer_name: string | null; batches: Batch[]; notes: Note[]; pending: number; last_at: string; line?: LineLite | null; last_pickup_at?: string; order_at?: string; sent_history?: SentHist[]; sent_room_history?: SentHistLite[] | null; has_more_batches?: boolean;
  /** 2026-09-24 回をまたいだ一番（画像で分析の点）と、画像で確かめる希望の有無（詳細だけ） */
  best?: (CustomerBest & { from?: "complete" | "window"; image_url?: string | null; status?: string | null; room_text?: string | null; ad_text?: string | null }) | null;
  /** 2026-10-06 👑 の決め方（サーバーの STAR_RANK_MODE・fit＝🌟の並べ方／legacy＝合計の1位）。無い時（古い API）は fit */
  star_rank_mode?: "fit" | "legacy" | null;
  /** 2026-10-06b お客様の状況（条件欄の敷礼0・2階以上・サーバーが決めた値。画面は条件を読み直さない） */
  star_situation?: StarSituation | null;
  image_need?: { level: "recommended" | "optional" | "none"; labels: string[]; topics: string[]; from?: string } | null;
  /** 2026-09-25 条件の要約（決定論＋DeepSeek で読めない節だけ）と照らせない条件。スタッフ向け（お客様には出さない） */
  condition_summary?: { line: string; uncheckable: string[]; ai: boolean } | null;
  /** 2026-09-30 お客様の物件探しの条件（property_customers の列そのまま・会話の一番上の「🔎 お客様の条件」の材料） */
  customer_conditions?: Record<string, unknown> | null;
  /** 2026-09-27 自動で広げた回の説明（サイトごと・詳細だけ） */
  widen_chain?: Array<ChainNote & { at: string | null }>;
  /** 2026-09-28 一番最初に物件をお送りした時刻（null＝まだ＝新規のお客様・項目なし＝分からない→今まで通りの選び方） */
  first_proposal_sent_at?: string | null;
  /** 2026-09-30 お客様へ届けた一番最近のご提案の送付（項目なし＝分からない→AD1未満は「他に無い時だけ」）。AD1未満の穴埋めの「しばらく新着を送れていない」 */
  last_proposal_sent_at?: string | null;
  /** 2026-10-20（P1 f9d261d4）会話 id → アカウント（回の会話・このお客様に結んだ会話）。送る回の会話のアカウントで送り、2つ以上のアカウントなら確かめる */
  line_accounts?: Record<string, string | null>;
  /** 2026-12-16 W4（KB ad4efacc 案2）保存済みのお客様の要約（LLM はここでは呼ばない） */
  ai_summary?: string | null; ai_summary_at?: string | null };
/** 一覧の行（軽い要約だけ。画像・本文は開いた時に読む） */
type ListCustomer = {
  key: string; property_customer_id: string | null; conversation_id: string | null; customer_name: string | null;
  pending: number; last_pickup_at: string | null; batch_count: number; last_batch: { batch_id: string; count: number; rec_name: string | null } | null;
  sent: { pickup: number; recommendation: number; other: number; last_at: string | null }; line: LineLite | null; last_at: string; order_at: string;
  /** 2026-09-25 新着物件（通す・未送信・未読・72時間以内・送った建物に当たらない＝new-arrivals.ts）の数・一番新しい時刻・2行目の文 */
  new_count?: number; new_at?: string | null; new_line?: string | null;
};
/** 送った経路の表示（sent_properties.channel・無ければ source から） */
function channelLabel(h: { channel: string | null; delivery: string | null; source: string | null }): { label: string; color: string; bg: string } {
  const shared = h.delivery === "shared" || (h.delivery == null && h.source === "line_group");
  if (shared) return { label: "⚪ グループ共有のみ", color: "#607d8b", bg: "#eceff1" };
  const ch = h.channel ?? (h.source === "aix:property_send" ? "pickup" : h.source === "aix:property_recommendation" ? "recommendation" : h.source === "aix:property_check_result" ? "check" : h.source === "aix:estimate_sheet" ? "estimate" : h.source === "staff_image" ? "staff_image" : null);
  if (ch === "pickup") return { label: "🟢 ピックアップで送信", color: "#1b5e20", bg: "#e8f5e9" };
  if (ch === "recommendation") return { label: "🔵 オススメで送信", color: "#0d47a1", bg: "#e3f2fd" };
  if (ch === "check") return { label: "物件確認で送信", color: "#4a148c", bg: "#f3e5f5" };
  if (ch === "estimate") return { label: "見積書で送信", color: "#e65100", bg: "#fff3e0" };
  if (ch === "staff_image") return { label: "手で送信", color: "#37474f", bg: "#eceff1" };
  return { label: "送信（経路不明）", color: "#546e7a", bg: "#f5f5f5" };
}

/** LINE の一覧と同じアカウントの札（app/page.tsx の ACCOUNT_LIST と同じ表示名） */
const ACCOUNT_LABEL: Record<string, string> = { sumora: "スモラ", ieyasu: "イエヤス", giga: "ギガ賃貸", hasu: "ハス" };
function accountLabel(account: string | null | undefined): string { return ACCOUNT_LABEL[account ?? ""] ?? "スモラ"; }
function getInitial(name: string | null | undefined): string { const s = (name ?? "").trim(); return s ? Array.from(s)[0] : "？"; }
/** 日時（届いた日時をいつでも分かるように。今日は HH:MM・それ以外は M/D HH:MM） */
function fmtDateTime(iso: string): string {
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** 左の吹き出しの横の丸いアイコン（起きた事の種類） */
function Icon({ bg, children }: { bg: string; children: React.ReactNode }) {
  return <div className="w-8 h-8 rounded-full flex items-center justify-center text-base shrink-0" style={{ background: bg, color: "#fff" }}>{children}</div>;
}
/** パソコン幅（md 以上）か。画像の開き方（新しいタブ／ライトボックス）と全画面の切替に使う */
function isDesktop(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(min-width: 768px)").matches;
}
/** 吹き出しの時刻（buildBubbles は並びのために末尾へ「~」を付けるので外す） */
function bubbleDate(at: string): Date { return new Date(at.replace(/~+$/u, "")); }
/** 日付の区切り（LINE のトーク画面と同じ ja-JP の年月日） */
function dayLabel(at: string): string { return bubbleDate(at).toLocaleDateString("ja-JP", { year: "numeric", month: "long", day: "numeric" }); }
/** 吹き出しの外に出す時刻（HH:MM。日付は区切りで出す） */
function hm(at: string): string { const d = bubbleDate(at); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; }

function fmtWhen(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  return sameDay ? hm : `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}

/** 会話の1つ（左＝ブレイン／右＝スタッフ） */
type Bubble =
  | { kind: "brain"; at: string; batch: Batch }
  | { kind: "trim"; at: string; batch: Batch; items: Item[] }
  | { kind: "staff"; at: string; text: string; sub?: string }
  | { kind: "history"; at: string; items: SentHist[] }
  | { kind: "best"; at: string; best: NonNullable<Customer["best"]> };

/** 点数の丸い札の色（○ 通す＝緑・△ 保留＝橙・× 外す候補＝赤） */
const MARK_STYLE: Record<CardMark["tone"], { color: string; bg: string }> = {
  pass: { color: "#2e7d32", bg: "#f1f8e9" }, hold: { color: "#e65100", bg: "#fff3e0" },
  drop: { color: "#c62828", bg: "#ffebee" }, none: { color: "#90a4ae", bg: "#f5f5f5" },
};
/**
 * 項目の色（2026-09-25 竹内「カードの項目もお客さんの理想の条件に合わせて表示する」）: 合う＝緑・合わない＝赤・要確認＝灰・幅の中＝薄い緑・書いていない／事実＝白。
 *   見出しは お客様が書いた条件＝茶色（リアプロの見出し帯）／それ以外＝薄い茶色
 */
const CELL_TONE: Record<CellTone, { bg: string; pts: string }> = {
  ok: { bg: "#f1f8e9", pts: "#2e7d32" }, wide: { bg: "#f9fbe7", pts: "#689f38" }, ng: { bg: "#ffebee", pts: "#c62828" },
  unread: { bg: "#f5f5f5", pts: "#90a4ae" }, info: { bg: "#ffffff", pts: "#5d4037" },
};
/** 畳んだ時の1行の色 */
const HEADLINE_COLOR: Record<"drop" | "minus" | "plus" | "info", string> = { drop: "#c62828", minus: "#e65100", plus: "#2e7d32", info: "#78909c" };

/** 理由の札の色（外す理由＝赤・減点＝橙・加点＝緑・知らせ＝灰） */
const CHIP_STYLE: Record<string, { bg: string; color: string }> = {
  drop: { bg: "#ffebee", color: "#b71c1c" }, minus: { bg: "#fff3e0", color: "#e65100" },
  plus: { bg: "#e8f5e9", color: "#2e7d32" }, info: { bg: "#eceff1", color: "#607d8b" },
};

/**
 * 点の横の理由の札。2026-09-24 竹内「今回なんで外されているのか理由が分かれば大きい」:
 *   外す・減点の理由（何点）を先に、読めなかった材料（点が動かない理由）を灰色で、加点は後ろに。「内訳」で 基準50 からの足し引きを出す
 */
function ReasonChips({ it, open, onToggle }: { it: Item; open: boolean; onToggle: () => void }) {
  const v = buildReasonView(it);
  const chips = [...v.minus, ...v.plus.slice(0, it.verdict === "pass" ? 3 : 2)];
  const breakdown = formatScoreBreakdown(v, it.score);
  // 2026-09-27 竹内「AD はこっち側で自由に変えられるものやから（割引との比べは）影響しない」: 利益目安（AD − 見積書の割引）の札は出さない
  if (chips.length === 0 && v.missing.length === 0 && v.notes.length === 0) return null;
  return (
    <div className="mt-1">
      <div className="flex flex-wrap items-center gap-1">
        {chips.map((c) => {
          const st = CHIP_STYLE[c.tone];
          return <span key={c.code} className="text-[10px] leading-none px-1.5 py-1 rounded-full font-bold" style={{ background: st.bg, color: st.color }}>
            {c.tone === "drop" ? "✕ " : ""}{c.label}{c.points !== 0 ? ` ${c.points > 0 ? "+" : "−"}${Math.abs(c.points)}` : ""}</span>;
        })}
        {v.missing.length > 0 && <span className="text-[10px] leading-none px-1.5 py-1 rounded-full" style={CHIP_STYLE.info}>材料なし: {v.missing.join("・")}</span>}
        {breakdown && (
          <button type="button" onClick={(e) => { e.preventDefault(); e.stopPropagation(); onToggle(); }}
            className="leading-none px-1.5 py-1 rounded-full font-bold" style={{ color: "#1565C0", background: "#e3f2fd", fontSize: 10 }}>{open ? "内訳を閉じる" : "点の内訳"}</button>
        )}
      </div>
      {open && breakdown && <div className="text-[10px] mt-1 leading-snug break-words" style={{ color: "#546e7a" }}>{breakdown}</div>}
      {v.notes.length > 0 && <div className="text-[10px] text-[#78909c] mt-0.5">{v.notes.join("・")}</div>}
    </div>
  );
}

/** 設備の印の色（○ 緑・× 赤・－ 灰・△ 橙） */
const equipMarkColor = (result: string, mark: string) =>
  result === "ng" ? "#c62828" : result === "unlisted" ? "#90a4ae" : mark === "△" ? "#ef6c00" : "#2e7d32";

/**
 * 資料の設備欄 × お客様の条件の1行。2026-09-24 竹内「宅配BOX付きなども条件なのに入れていない」「設備欄を見る」「202号室なら2階」:
 *   「条件: 2階以上○ エレベーター○〔建〕 宅配ボックス－」（× 赤・－ 灰・○ 緑）。印をタップすると根拠（資料の文字）を出す。
 *   所在階は「9階（所在階）」「5階（号室から推定）」。どの設備にも当たらない条件は「照らせない条件」で1行
 */
function EquipmentLine({ eq }: { eq: PickupEquipment | null | undefined }) {
  const [open, setOpen] = useState<number | null>(null);
  if (!eq) return null;
  const fl = floorLabel(eq);
  const match = eq.match ?? [];
  // 喫煙・家具家電は不要（竹内 2026-09-25）。保存済みの古い行にも効くよう表示でも外す
  const uncovered = (eq.uncovered ?? []).filter((t) => !NOT_NEEDED_CLAUSE_RE.test(t));
  if (!match.length && !fl && !uncovered.length) return null;
  const stop = (e: React.MouseEvent) => { e.preventDefault(); e.stopPropagation(); };
  const sel = open != null ? match[open] ?? null : null;
  return (
    <div className="mt-1 text-[10px] leading-snug">
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
        {fl && <span style={{ color: "#37474f" }}>🏢 {fl}</span>}
        {match.length > 0 && <span style={{ color: "#546e7a" }}>条件:</span>}
        {match.map((m, k) => (
          <button key={`${m.key}-${m.mode}-${k}`} type="button" onClick={(e) => { stop(e); setOpen(open === k ? null : k); }}
            className="font-bold" style={{ color: equipMarkColor(m.result, m.mark), textDecoration: open === k ? "underline" : "none" }}
            title={m.why}>{m.label}{m.strong ? "（必須）" : ""}{m.mark}</button>
        ))}
      </div>
      {sel && <div className="mt-0.5 break-words" style={{ color: "#546e7a" }}>
        {sel.label}: {sel.result === "unlisted" ? `資料に記載なし（無いとは限らない）${sel.why && sel.why !== "資料に記載なし" ? `・${sel.why}` : ""}` : sel.why}</div>}
      {uncovered.length > 0 && <div className="mt-0.5 break-words" style={{ color: "#78909c" }}>照らせない条件: {uncovered.join("・")}</div>}
    </div>
  );
}

/**
 * 資料の表の募集の条件の1行と、希望との照合の札。2026-09-25 竹内「敷金礼金と入居時期、組み込みたい」:
 *   「💴 敷0/礼1ヶ月 築8年 入居:11月上旬 普通2年 更新1ヶ月」＋「入居○（希望 11月上旬まで）」「楽器不可」（× 赤・△/－ 灰・○ 緑）。
 *   書いていない条件は「要確認」（不可とは限らない）
 */
function TermsLine({ t }: { t: PickupTerms | null | undefined }) {
  if (!t) return null;
  const mi = t.want?.moveIn ?? null;
  const conds = t.want?.conditions ?? [];
  if (!t.line && !mi && !conds.length) return null;
  const miChip = mi ? (mi.result === "ok" ? { text: "入居○", color: "#2e7d32" } : mi.result === "late" ? { text: "入居×（希望より遅い）", color: "#c62828" } : { text: "入居 要確認", color: "#90a4ae" }) : null;
  return (
    <div className="mt-1 text-[10px] leading-snug">
      {t.line && <div className="break-words" style={{ color: "#37474f" }}>{t.line}{t.filled?.length ? <span style={{ color: "#90a4ae" }}>（資料の表から）</span> : null}</div>}
      {(miChip || conds.length > 0) && (
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 mt-0.5">
          <span style={{ color: "#546e7a" }}>希望:</span>
          {miChip && mi && <span className="font-bold" style={{ color: miChip.color }} title={mi.wantBy ? `希望 ${mi.wantBy} まで` : undefined}>{miChip.text}{mi.label ? `（希望 ${mi.label}）` : ""}</span>}
          {conds.map((c) => (
            <span key={c.key} className="font-bold" style={{ color: c.status === "ng" ? "#c62828" : c.status === "ok" ? "#2e7d32" : c.status === "consult" ? "#ef6c00" : "#90a4ae" }}>
              {c.label}{c.status === "ng" ? "不可" : c.status === "ok" ? "○" : c.status === "consult" ? "相談" : "－"}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 画像を手元に保存（別ドメインの画像は download 属性が効かないので、取ってきて Blob の URL で落とす。取れなければ新しいタブで開く） */
async function saveImage(url: string, name: string) {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(String(res.status));
    const blob = await res.blob();
    // スマホは共有シート（「画像を保存」で写真に入る）。a[download] だと iPhone は「ファイル」に落ちる
    const file = new File([blob], name, { type: blob.type || "image/jpeg" });
    if (!isDesktop() && typeof navigator.canShare === "function" && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return; } catch (e) { if ((e as { name?: string })?.name === "AbortError") return; }
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  } catch {
    window.open(url, "_blank", "noopener");
  }
}

/** 2026-09-25 竹内「保存期間が終了しましたと出る感じで（実際の LINE のように）」: 画像のかわりに出す灰色の枠 */
function ExpiredImage({ width, height }: { width?: number; height?: number }) {
  return (
    <div className="shrink-0 rounded-md flex flex-col items-center justify-center text-center leading-tight"
      style={{ width: width ?? "100%", height: height ?? undefined, aspectRatio: height ? undefined : "1.41", background: "#eceff1", border: "1px solid #cfd8dc", color: "#90a4ae" }}>
      <span className="text-[14px]">🔒</span>
      <span className="text-[9px] font-bold px-1">{PICKUP_EXPIRED_LABEL}</span>
    </div>
  );
}

/** 回の画像・資料の保存期間が切れたか（同じ回の行は同じ時刻に届くので、全部が切れていれば切れた回） */
function batchExpired(b: Batch): boolean {
  return b.items.length > 0 && b.items.every((x) => x.expired);
}

/**
 * 2026-09-25 竹内「まとめられていない。スタッフモードで送った時は完了ボタンでリアプロと itandi の全部を分析」:
 *   同じお客様に短い間（前の回から30分以内・拡張の「完了」の印 round_id があればそれ）に届いた回を1つの吹き出しにまとめる。
 *   物件は 👑 → 点の高い順（同点は🌟★／🌟・サイトが混ざってもよい・カードにサイトの小さな札）
 */
function toRounds(batches: Batch[]): Batch[] {
  return groupPickupRounds(batches).map((r) => {
    if (r.batches.length === 1) return { ...r.batches[0], parts: r.batches, last_at: r.last_at };
    const sites = [...new Set(r.batches.map((b) => b.site ?? "-"))];
    return {
      batch_id: r.key, created_at: r.created_at, last_at: r.last_at, round_id: r.round_id,
      site: sites.length === 1 ? sites[0] : "mixed",
      conversation_id: r.batches.find((b) => b.conversation_id)?.conversation_id ?? null,
      // 元の回とサイトを物件に残す（カードの札・送る時の回）
      items: mergeRoundItems(r.batches.map((b) => ({ items: b.items.map((it) => ({ ...it, batch_id: it.batch_id ?? b.batch_id, site: it.site ?? b.site })) }))),
      parts: r.batches,
    };
  });
}

/** 物件名＋号室（号室は資料の文字のまま「ラ・フォーレ東天満 703」・2026-09-27 竹内「物件名に号室もいれる」） */
function itemTitle(it: Pick<Item, "property_name" | "room_no" | "room_text">): string {
  return nameWithRoom(it.property_name, cardRoom(it.room_no, it.room_text));
}

/** 2026-09-27 竹内「AD の項目は重要なので物件名の横にもスタンプでいれる」: 資料の文字のままの AD の札（芯＋付け足し。無ければ出さない） */
function AdStamp({ text }: { text: string | null | undefined }) {
  if (!text) return null;
  const { core, rest } = splitAdStamp(text);
  return (
    <span className="inline-flex max-w-full items-baseline gap-0.5 rounded px-1.5 py-[2px] align-middle text-[10px] font-bold leading-tight break-words"
      style={{ background: "#fff3e0", color: "#bf360c", border: "1px solid #ffcc80" }} title={/^AD \d+%（[^）]+）$/.test(text) ? `資料に AD の記載なし・元付業者の決まりで ${text} とみなした（2026-09-27 竹内さん）` : `資料の AD の欄: ${text}`}>
      <span className="whitespace-nowrap">{core}</span>{rest && <span className="font-normal" style={{ color: "#8d6e63" }}>{rest}</span>}
    </span>
  );
}

/** 画像で分析の札の色 */
const IMAGE_CHIP_STYLE: Record<ImageChip["kind"], { bg: string; color: string }> = {
  scored: { bg: "#e0f2f1", color: "#00695c" }, needs_check: { bg: "#fff3e0", color: "#e65100" },
  unscored: { bg: "#f5f5f5", color: "#78909c" }, waiting: { bg: "#f5f5f5", color: "#90a4ae" },
};

function buildBubbles(c: Customer): Bubble[] {
  const out: Bubble[] = [];
  for (const b of toRounds(c.batches)) {
    out.push({ kind: "brain", at: b.created_at, batch: b });
    // 2026-09-24 竹内「トリミングした画像はピックアップの画面内に送られて、そのままスタッフが保存して使えるように」
    const trimmed = b.items.filter((it) => it.trim_image_url);
    if (trimmed.length) out.push({ kind: "trim", at: b.created_at + "~", batch: b, items: trimmed });
    // 2026-09-27 竹内「画像で分析の部分も上の部分にまとめる。まとめたうえで結果をだす。点数のと画像で分析がわかれていたらみにくい」:
    //   「🔍 画像で分析しました」の別の吹き出し（別の一番・別の並び）はやめ、物件カード（🧠 の吹き出し）の中に画像の点・内訳・🌟 を入れた。
    //   一番（👑）と並びは合計（判定の点＋画像の加点）の1本（pickup-best.compareOverall・2026-09-27 版 b）
    const sent = b.items.filter((it) => it.status === "sent");
    const skipped = b.items.filter((it) => it.status === "skipped");
    if (sent.length) {
      const at = sent.map((it) => it.sent_at ?? b.created_at).sort().slice(-1)[0];
      out.push({ kind: "staff", at, text: `${sent.length}件をお客様に送りました`, sub: sent.map((it) => `【${it.rank}】${itemTitle(it)}`).join("・") });
    }
    if (skipped.length) out.push({ kind: "staff", at: b.created_at, text: `${skipped.length}件を見送り`, sub: skipped.map((it) => `【${it.rank}】${itemTitle(it)}`).join("・") });
  }
  for (const n of c.notes) out.push({ kind: "staff", at: n.created_at, text: n.text });
  // 2026-09-24 夜: 送った物件の履歴は上のカードではなく、起きた事として左の吹き出しに（一番新しく送った時刻の位置）
  const hist = c.sent_history ?? [];
  if (hist.length > 0) out.push({ kind: "history", at: hist.map((h) => h.sent_at).sort().slice(-1)[0] + "~~~", items: hist });
  const sorted = out.sort((a, z) => a.at.localeCompare(z.at));
  // 2026-09-24 竹内「1番オススメの物件全体の中で」: 回をまたいだ一番は一番下（最新の位置）に1つだけ
  if (c.best && sorted.length > 0) sorted.push({ kind: "best", at: sorted[sorted.length - 1].at + "~", best: c.best });
  return sorted;
}

/**
 * focusKey: 一覧の「🧠 物件 N件」から来た時に、そのお客様（property_customer_id）の会話風画面を最初から開く。onChange: 送った・見送り・既読の後に親の件数を更新
 * mode（2026-09-25 竹内「右の一覧の項目を新着物件に名前変更」）:
 *   "pickup" … ピックアップのタブ（今まで通り・並びは LINE の順）
 *   "new"    … 新着物件のタブ。新着のあるお客様を新着の新しい順に上・丸は新着の数・2行目に「🆕 新着2件・〇〇 7.2万」。
 *              各行にチェック → 下の「🧠 一括検索」（ピンポイント／広げて × リアプロ／itandi／レインズ）＝拡張のブレインの PC が検索
 */
export default function PickupReview({ focusKey = null, focusBatch = null, onChange, mode = "pickup", onEditConditions, conditionsVersion = 0 }: {
  focusKey?: string | null; focusBatch?: string | null; onChange?: () => void; mode?: "pickup" | "new";
  /** 2026-09-30 「🔎 お客様の条件」の ✏️ 条件編集（親の既存の編集を開く）。無ければボタンを出さない */
  onEditConditions?: (pcid: string) => void;
  /** 2026-09-30 親で条件を保存したら増える数。変わったら開いている会話の条件を読み直す */
  conditionsVersion?: number;
} = {}) {
  const isNewMode = mode === "new";
  // 2026-09-24 竹内「開くとき重いのは画像を全部読み取っているから。お客さんの詳細を開いた時に読み込まれるように。
  //   全て読み込むと重いから限定して読み込む。並びは LINE の一覧と連動して変わる。UI の幅も LINE の一覧と同じ」:
  //   一覧は要約だけ（view=list・30秒ごと＋画面に戻った時に取り直す＝LINE の並びに追従）。
  //   開いたお客様だけ詳細（view=detail・直近3回分＋送った履歴）。画像は loading=lazy・小さく出し、押すと原寸
  // 2026-10-06 ⑫: 戻った時は控え（pickup-list-load）をすぐ出す
  const [list, setList] = useState<ListCustomer[]>(() => ((cachedPickupList()?.customers ?? []) as unknown as ListCustomer[]));
  const [detail, setDetail] = useState<Customer | null>(null);
  // 検索の点検（ブレインモードの検索の1回ずつ・/api/search-audits?view=runs）。回の見出しの札に使う
  const [auditRuns, setAuditRuns] = useState<Array<{ run_id: string; site: string | null; created_at: string; severity: string | null; headline: string | null; status: string }>>([]);
  const [openKey, setOpenKey] = useState<string | null>(focusKey);
  const [nBatches, setNBatches] = useState(3);
  const [checked, setChecked] = useState<Record<number, boolean>>({});
  // 2026-11-24 作業員A: スタッフが手で付け外ししたチェック（回ごとの既定のチェックと分ける＝同じ日のほかの回から足すのは手で付けた物だけ・pickup-same-day.ts）
  const [manualChecked, setManualChecked] = useState<Record<number, boolean>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string>("");
  const [note, setNote] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [q, setQ] = useState("");
  /** 点の内訳を開いている物件 */
  const [openBreakdown, setOpenBreakdown] = useState<Record<number, boolean>>({});
  /** 2026-09-25 物件カードの「詳細 ▾」を開いている物件（既定は畳む） */
  const [openCard, setOpenCard] = useState<Record<number, boolean>>({});
  /** iPhone で共有シートを開けなかった時（画像の用意に時間がかかり、押した操作の有効期限が切れた）の「もう一度押す」用 */
  const [shareReady, setShareReady] = useState<File[] | null>(null);
  const openRef = useRef<{ key: string; pcid: string | null; conv: string | null } | null>(null);
  /** 2026-12-16 作業員W4（竹内さん「押してから反映をよみこむまでかなり時間かかってしまう」「固まらないように」）: 開いた直後に一覧の行で持っている名前・会話 id・写真で
   *  頭とトークを先に出す（詳細の API の 2〜4秒を待たない）。詳細が来たら詳細の値に替わる */
  const [openLite, setOpenLite] = useState<{ key: string; name: string | null; conv: string | null; img: string | null } | null>(null);
  /** 別のお客様を開いたら前のお客様の詳細の読みを捨てる（AbortController）・読み込み中の印は一番新しい読みだけが消す */
  const detailAbortRef = useRef<{ key: string; ctrl: AbortController } | null>(null);
  const detailSeqRef = useRef(0);
  const nBatchesRef = useRef(3);
  /** 2026-10-06 ⑫ 詳細を直近何時間の回から読むか（開いた時 24・もっと前を見たら null） */
  const detailHoursRef = useRef<number | null>(DETAIL_FIRST_HOURS);
  const historyPushedRef = useRef(false);

  const loadList = useCallback(async (quiet = false) => {
    // 2026-10-06 ⑫ 竹内「限定（今日の分）したら読み込み早くなって」: 控えがあれば読み込み中にしない（控えを出したまま裏で新しくする）。
    //   控えが無い最初の1回は、今日の分（days=1・約1.5秒）を先に出してから30日分（約3.7秒）に差し替える。親のタブの数と同じ読み込みを共有する
    const cached = cachedPickupList();
    if (!quiet && !cached) setLoading(true);
    try {
      if (!cached) {
        void loadPickupList(PICKUP_LIST_FIRST_DAYS, { freshMs: 20_000 }).then((first) => {
          if (first.ok && !cachedPickupList30()) setList((first.customers ?? []) as unknown as ListCustomer[]);
          setLoading(false);
        }).catch(() => { /* 30日分を待つ */ });
      }
      const json = await loadPickupList(PICKUP_LIST_DAYS, { freshMs: quiet ? 0 : 20_000, force: quiet }) as { ok: boolean; customers?: ListCustomer[]; error?: string };
      if (!json.ok) throw new Error(json.error || "取得に失敗");
      setList(json.customers ?? []);
    } catch (e) {
      if (!quiet) setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      if (!quiet) setLoading(false);
    }
  }, []);
  const cachedPickupList30 = () => cacheGet(`pickups:list:${PICKUP_LIST_DAYS}`, 10 * 60_000);

  const loadDetail = useCallback(async (target: { key: string; pcid: string | null; conv: string | null }, n: number, resetChecks: boolean): Promise<Customer | null> => {
    const seq = ++detailSeqRef.current;
    setDetailLoading(true);
    if (detailAbortRef.current && detailAbortRef.current.key !== target.key) detailAbortRef.current.ctrl.abort();
    const ctrl = detailAbortRef.current?.key === target.key ? detailAbortRef.current.ctrl : new AbortController();
    detailAbortRef.current = { key: target.key, ctrl };
    try {
      // 2026-12-16 作業員W4（竹内さん「たまにお客さん紐づけなしとエラー」）: pcid と一緒に一覧の会話 id も送る（ピックアップの行が無いお客様でも会話が分かる）
      const qs = target.pcid ? `pcid=${encodeURIComponent(target.pcid)}${target.conv ? `&conv=${encodeURIComponent(target.conv)}` : ""}` : `conv=${encodeURIComponent(target.conv ?? "")}`;
      // 2026-10-06 ⑫ 竹内「詳細で開くときは24時間以内に限定して最初読み取る」: 開いた時は直近24時間の回だけ（無ければ一番新しい1回）。
      //   「▲ もっと前のピックアップを見る」を押したら今まで通り回の数で読む（detailHoursRef を外す）
      const hoursQ = detailHoursRef.current ? `&hours=${detailHoursRef.current}` : "";
      const res = await fetch(`/api/property-pickups?view=detail&${qs}&batches=${n}${hoursQ}`, { cache: "no-store", signal: ctrl.signal });
      const json = await res.json() as { ok: boolean; customer?: Customer; error?: string };
      if (!json.ok || !json.customer) throw new Error(json.error || "取得に失敗");
      if (openRef.current?.key !== target.key) return null;   // 読み込み中に別のお客様を開いた
      setDetail({ ...json.customer, key: target.key, conversation_id: json.customer.conversation_id ?? target.conv ?? null });
      if (resetChecks) {
        // 既定のチェック: 未確認のうち「外す候補」以外を、まとめの回ごとに点の高い順（👑 を先頭）で AIX に渡せる10件まで
        // 2026-09-26 竹内のスクショ「AIX物件ピックアップ（20件）」: 旧は外す候補以外を全部チェック＝20件で、押すと「10件までに」で止まっていた
        // 2026-09-28 審査中・商談中は付けない・新規のお客様の回は AD の高い物件を優先（pickup-review-order・pickup-ad-priority）
        // 2026-09-30 v2.5.42 送付済みの部屋（別の回で届けた同じ部屋・建物名＋号室の完全一致）は既定のチェックに入れない
        setManualChecked({}); // 2026-11-24 作業員A: お客様を開き直したら手のチェックの印も消す
        setChecked(defaultAixChecks(toRounds(json.customer.batches), json.customer.best?.id ?? null, PICKUP_AIX_MAX, { firstProposalSentAt: json.customer.first_proposal_sent_at, sentHistory: json.customer.sent_room_history ?? json.customer.sent_history ?? null, lastProposalSentAt: json.customer.last_proposal_sent_at }));
      }
      return json.customer;
    } catch (e) {
      if (ctrl.signal.aborted || openRef.current?.key !== target.key) return null;   // 別のお客様を開いて捨てた読み（エラーにしない）
      setMsg(e instanceof Error ? e.message : String(e));
      return null;
    } finally {
      if (seq === detailSeqRef.current) setDetailLoading(false);
    }
  }, []);

  /** 操作の後に一覧と開いている詳細を取り直す（旧 load と同じ呼び方） */
  const load = useCallback(async () => {
    await Promise.all([
      loadList(true),
      openRef.current ? loadDetail(openRef.current, nBatchesRef.current, false) : Promise.resolve(null),
    ]);
  }, [loadList, loadDetail]);

  useEffect(() => { void loadList(); }, [loadList]);
  // 2026-09-30 親（売上サポ）で ✏️ 条件編集を保存した → 開いている会話の「🔎 お客様の条件」を読み直す（最初の 0 では読まない）
  useEffect(() => {
    if (!conditionsVersion || !openRef.current) return;
    void loadDetail(openRef.current, nBatchesRef.current, false);
  }, [conditionsVersion, loadDetail]);
  // 2026-09-27 竹内「画像をそのままの蓮産業の画像で保存していたらそのまま使える」: パソコン（MS ゴシックあり）で開いた時、
  //   送る画像がまだ無い行（7日以内・pending）を裏で元の資料の1ページ目のまま画像にして保存しておく（スマホはそれを使う）。
  //   主の道は拡張の裏の画面（/pickup-prerender）。ここは予備。書体の無い端末（iPhone 等）では回さない。1回開いた時に1回だけ
  const prerenderedRef = useRef(false);
  useEffect(() => {
    const t = setTimeout(() => {
      if (prerenderedRef.current) return;
      prerenderedRef.current = true;
      void (async () => {
        try {
          const { prerenderPickupImages, deviceHasRealproFont } = await import("@/app/lib/pickup-prerender-browser");
          if (!deviceHasRealproFont()) return;
          const r = await prerenderPickupImages({ authHeader: INTERNAL_AUTH_HEADER });
          if (r.made > 0) { console.log("[pickup] 送る画像を先に作った:", r.message); void load(); }
        } catch (e) { console.warn("[pickup] 送る画像を先に作れない（押した時に作る）:", e); }
      })();
    }, 4000);
    return () => clearTimeout(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const pcid = detail?.property_customer_id;
    if (!pcid) { setAuditRuns([]); return; }
    let alive = true;
    fetch(`/api/search-audits?view=runs&days=14&limit=60&customer_id=${encodeURIComponent(pcid)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j: { ok?: boolean; runs?: Array<{ run_id: string; site: string | null; created_at: string; severity: string | null; headline: string | null; status: string }> }) => { if (alive) setAuditRuns(j.ok ? j.runs ?? [] : []); })
      .catch(() => { if (alive) setAuditRuns([]); });
    return () => { alive = false; };
  }, [detail?.property_customer_id]);
  // LINE の一覧の並びに追従（30秒ごと・画面に戻った時）
  // 2026-09-24 竹内「画像で分析」がスマホで「Load failed」: 待っている間に画面が裏に回ると fetch が切れるが、サーバーは結果を保存している。
  //   → 分析中（と切れた後しばらく）は開いている詳細も取り直し、画面に戻った時も詳細を読み直す（保存済みの結果と 👑 が出る）
  const analyzingRef = useRef(false);
  const refreshUntilRef = useRef(0);
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState !== "visible") return;
      void loadList(true);
      if (openRef.current && (analyzingRef.current || Date.now() < refreshUntilRef.current)) void loadDetail(openRef.current, nBatchesRef.current, false);
    };
    const onBack = () => {
      if (document.visibilityState !== "visible") return;
      void loadList(true);
      if (openRef.current) void loadDetail(openRef.current, nBatchesRef.current, false);
    };
    const id = window.setInterval(tick, 30_000);
    window.addEventListener("focus", onBack);
    document.addEventListener("visibilitychange", onBack);
    return () => { window.clearInterval(id); window.removeEventListener("focus", onBack); document.removeEventListener("visibilitychange", onBack); };
  }, [loadList, loadDetail]);

  const openCustomer = (c: { key: string; property_customer_id: string | null; conversation_id: string | null }) => {
    const target = { key: c.key, pcid: c.property_customer_id, conv: c.conversation_id };
    openRef.current = target;
    stickBottomRef.current = true;   // 開いたら一番下（最新）から（LINE のトーク画面と同じ）
    nBatchesRef.current = 3;
    detailHoursRef.current = DETAIL_FIRST_HOURS;
    setNBatches(3);
    setOpenKey(c.key);
    setDetail(null);
    { const row = list.find((x) => x.key === c.key); setOpenLite({ key: c.key, name: row?.customer_name ?? null, conv: c.conversation_id ?? row?.conversation_id ?? null, img: row?.line?.profile_image_url ?? null }); }
    setChecked({});
    setMsg("");
    setListCollapsed(true); setMobileTalk(false); setTalkMentioned(new Set()); setTalkFocus(null); // 2026-12-16 作業員W4: 開いたらトーク｜詳細（一覧は畳む）
    void loadDetail(target, 3, true);
    // 2026-09-25 新着物件の既読（スタッフ全員で共有）: 開いたお客様のまだ読んでいない「通す」にまとめて入れる。
    //   先に画面の丸を消し（LINE と同じ）、書けたら一覧と親のタブの数を取り直す。書けなくても開くのは止めない
    const row = list.find((x) => x.key === c.key);
    if ((row?.new_count ?? 0) > 0 && (target.pcid || target.conv)) {
      setList((prev) => prev.map((x) => x.key === c.key ? { ...x, new_count: 0, new_at: null, new_line: null } : x));
      void fetch("/api/property-pickups/seen", {
        method: "POST", headers: { "Content-Type": "application/json", ...INTERNAL_AUTH_HEADER },
        body: JSON.stringify({ property_customer_id: target.pcid, conversation_id: target.pcid ? null : target.conv }),
      }).then(() => { void loadList(true); onChange?.(); }).catch(() => { /* 次の取り直しで戻る */ });
    }
    // スマホ: 端末の「戻る」で一覧に戻れるよう履歴を1つ積む（LINE のトーク画面と同じ操作）。Next の状態は引き継ぐ
    if (!isDesktop() && !historyPushedRef.current) {
      try { window.history.pushState({ ...(window.history.state ?? {}), pickupDetail: true }, ""); historyPushedRef.current = true; } catch { /* 積めなくても閉じるボタンで戻れる */ }
    }
  };
  const clearDetail = () => { openRef.current = null; detailAbortRef.current?.ctrl.abort(); detailAbortRef.current = null; setOpenKey(null); setDetail(null); setOpenLite(null); setLightbox(null); };
  const closeDetail = () => {
    if (historyPushedRef.current) {
      // 積んだ履歴を戻す → popstate で clearDetail（二重に戻らない）
      historyPushedRef.current = false;
      clearDetail();
      try { window.history.back(); } catch { /* noop */ }
      return;
    }
    clearDetail();
  };
  useEffect(() => {
    const onPop = () => {
      if (!historyPushedRef.current) return;
      // 2026-09-24 点検: 画像を大きく開いている時の「戻る」は画像だけ閉じる（LINE と同じ）。会話まで閉じない → 履歴を積み直す
      if (lightboxRef.current) {
        setLightbox(null);
        try { window.history.pushState({ ...(window.history.state ?? {}), pickupDetail: true }, ""); } catch { historyPushedRef.current = false; }
        return;
      }
      historyPushedRef.current = false;
      clearDetail();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // 2026-09-24 夜 竹内「スマホの場合下側に資料一枚分の余白が出る」: スマホで開いた会話は LINE のトーク画面と同じく全画面（fixed）。
  //   高さは visualViewport（キーボード・アドレスバーに追従）、取れなければ 100dvh（app/page.tsx 3213 と同じ型）
  const [desk, setDesk] = useState(false);
  // kb: キーボードが出ているか（LINE の page.tsx 3218 と同じ求め方: innerHeight − visualViewport.height > 100）
  const [vp, setVp] = useState<{ h: number | null; top: number; kb: boolean }>({ h: null, top: 0, kb: false });
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    const onMq = () => setDesk(mq.matches);
    onMq();
    mq.addEventListener?.("change", onMq);
    return () => mq.removeEventListener?.("change", onMq);
  }, []);
  useEffect(() => {
    if (desk || !openKey) return;
    const vv = window.visualViewport;
    if (!vv) return;
    const h = () => setVp({ h: vv.height, top: vv.offsetTop, kb: window.innerHeight - vv.height > 100 });
    h();
    vv.addEventListener("resize", h);
    vv.addEventListener("scroll", h);
    return () => { vv.removeEventListener("resize", h); vv.removeEventListener("scroll", h); };
  }, [desk, openKey]);

  // 右スワイプで一覧へ戻る（LINE の page.tsx 6416-6447 と同じ: 90px 超・入力欄の上から始めたタッチは追わない）
  const detailRef = useRef<HTMLDivElement | null>(null);
  const swipeRef = useRef<{ x: number; y: number; dx: number; on: boolean } | null>(null);
  const onSwipeStart = (e: React.TouchEvent) => {
    if (desk) return;
    const tg = e.target as HTMLElement;
    // label は除かない（物件カードが丸ごと <label> で、画面の大半でスワイプが効かなくなる）。
    //   代わりにスワイプと認めた後の合成クリックを 500ms 止め、チェックが切り替わらないようにする（page.tsx の swipeBlockClickRef と同じ）
    if (tg.closest("input, textarea, button, a")) { swipeRef.current = null; return; }
    const t0 = e.touches[0];
    swipeRef.current = { x: t0.clientX, y: t0.clientY, dx: 0, on: false };
  };
  const onSwipeMove = (e: React.TouchEvent) => {
    const s = swipeRef.current;
    if (!s) return;
    const t0 = e.touches[0];
    const dx = t0.clientX - s.x, dy = t0.clientY - s.y;
    if (!s.on) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      if (dx <= 0 || Math.abs(dy) > Math.abs(dx)) { swipeRef.current = null; return; }
      s.on = true;
    }
    s.dx = Math.max(0, dx);
    if (detailRef.current) { detailRef.current.style.transition = "none"; detailRef.current.style.transform = `translateX(${Math.min(s.dx * 0.7, 200)}px)`; }
  };
  const onSwipeEnd = () => {
    const s = swipeRef.current;
    swipeRef.current = null;
    const el = detailRef.current;
    if (el) { el.style.transition = "transform 0.25s cubic-bezier(0.25,0.46,0.45,0.94)"; el.style.transform = ""; }
    if (s?.on) {
      swipeBlockClickRef.current = true;
      window.setTimeout(() => { swipeBlockClickRef.current = false; }, 500);
    }
    if (s?.on && s.dx > 90) closeDetail();
  };
  const swipeBlockClickRef = useRef(false);
  const onDetailClickCapture = (e: React.MouseEvent) => {
    if (!swipeBlockClickRef.current) return;
    e.preventDefault();   // label の既定動作（チェックの切り替え）も止まる
    e.stopPropagation();
  };

  // 画像を開く: パソコンは今のまま新しいタブ（余白が出ない）。スマホは LINE と同じライトボックス（縦持ちで A4 横の資料の下に空きが出ない）
  //   noSave: 元付業者の資料（2ページ目・AD の記載あり）は見るだけで 💾 保存を出さない（写真に入るとお客様に送る事故になる）
  const [lightbox, setLightbox] = useState<{ url: string; name: string; noSave?: boolean } | null>(null);
  const lightboxRef = useRef(lightbox);
  lightboxRef.current = lightbox;

  // 2026-09-24 点検: 会話は古い順（上に「もっと前を見る」）なのに、開いた時に一番上（古い方）から出ていた。
  //   LINE と同じく開いた時・メモを残した後・キーボードが出た時は一番下（最新と入力欄の上）を見せる。
  //   画像は遅れて読み込まれて高さが伸びるので、少し後にもう一度合わせる
  const scrollBoxRef = useRef<HTMLDivElement | null>(null);
  const stickBottomRef = useRef(false);
  const scrollToBottom = () => {
    const go = () => { const el = scrollBoxRef.current; if (el) el.scrollTop = el.scrollHeight; };
    requestAnimationFrame(go);
    window.setTimeout(go, 350);
  };
  // 2026-09-27 LINE のトーク画面の「新着物件カード」から来た時（focusBatch）: 開いた時はその回の吹き出しへ移る（見つからなければ一番下）
  const focusBatchDone = useRef(false);
  useEffect(() => {
    if (!detail || !stickBottomRef.current) return;
    stickBottomRef.current = false;
    if (focusBatch && !focusBatchDone.current && (detail.batches ?? []).some((b) => b.batch_id === focusBatch)) {
      focusBatchDone.current = true;
      const go = () => {
        const box = scrollBoxRef.current;
        const el = box ? [...box.querySelectorAll<HTMLElement>("[data-batch-ids]")].find((x) => (x.dataset.batchIds ?? "").split(",").includes(focusBatch)) : null;
        if (el) el.scrollIntoView({ block: "start" });
      };
      requestAnimationFrame(go);
      window.setTimeout(go, 350);
      return;
    }
    scrollToBottom();
  }, [detail]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (vp.kb) scrollToBottom(); }, [vp.kb]);
  const openImage = (e: React.MouseEvent, url: string | null | undefined, name: string, opts?: { noSave?: boolean }) => {
    e.stopPropagation();
    if (!url || isDesktop()) return;   // パソコンは <a target=_blank> のまま
    e.preventDefault();
    setLightbox({ url, name, noSave: !!opts?.noSave });
  };
  const loadMoreBatches = () => {
    if (!openRef.current) return;
    const n = nBatchesRef.current + 5;
    detailHoursRef.current = null;
    nBatchesRef.current = n;
    setNBatches(n);
    void loadDetail(openRef.current, n, false);
  };

  // 一覧から来た時（アナウンス／一覧の「🧠 物件 N件」）: 一覧が読めたらそのお客様を開く
  const focusDone = useRef(false);
  useEffect(() => {
    if (!focusKey || focusDone.current) return;
    const c = list.find((x) => x.key === focusKey || x.property_customer_id === focusKey);
    if (!c) return;
    focusDone.current = true;
    openCustomer(c);
  }, [focusKey, list]); // eslint-disable-line react-hooks/exhaustive-deps

  const open = detail;
  // 2026-12-16 作業員W4（竹内さん「ここ一番左側にそのお客さんとのラインのトークの部分でるようにして…AIXツールとラインてらしあわせるひつようがあるので
  //   かなりつかいにくい」）: 開いたお客様の LINE のトークを一番左に（読むだけ・PickupTalkPane）。PC は開いたら一覧を畳んで「トーク｜詳細」（xl 以上は一覧も出す・
  //   「👥 一覧」で戻す）。スマホは詳細の上の「💬 トーク」で切り替え。トークの物件名の印 ⇔ カードの「💬 トークで話題」でつなぐ（talk-property-marks.ts）
  const [listCollapsed, setListCollapsed] = useState(true);
  const [mobileTalk, setMobileTalk] = useState(false);
  const [talkFocus, setTalkFocus] = useState<{ key: string; n: number } | null>(null);
  const [talkMentioned, setTalkMentioned] = useState<ReadonlySet<string>>(new Set());
  const [talkRefresh, setTalkRefresh] = useState(0);
  const [flashCardKey, setFlashCardKey] = useState<string | null>(null);
  /** 2026-12-16 作業員W4（竹内さん KB ad4efacc 案3）: このお客様に送付済みの部屋（別の回で届けた同じ部屋・sentBeforeIds と同じ線）。カードの「送付済み」の札に使う */
  const sentBeforeSet = useMemo<ReadonlySet<number>>(() => {
    if (!open) return new Set();
    return sentBeforeIds(open.batches.flatMap((b) => b.items), open.sent_room_history ?? open.sent_history ?? null);
  }, [open]);
  /** 2026-12-16 作業員W4: トークは詳細を待たずに一覧の行の会話 id で読み始める（詳細が来たら詳細の会話 id） */
  const lite = openLite && openLite.key === openKey ? openLite : null;
  const talkConv = open?.conversation_id ?? lite?.conv ?? null;
  // 2026-12-16 作業員W4（竹内さん「AIX物件確認したまでおこなう」KB ad4efacc 案1）: お客様の持ち込み物件（確認の結果まだ・ブレインの台帳）を
  //   /api/aix/brought-properties（読むだけ・LLM なし・4秒で打ち切り）で読み、トークの印を別の色に。押すと AIX【物件確認した】を開く
  const [brought, setBrought] = useState<{ conv: string; names: string[]; count: number } | null>(null);
  useEffect(() => {
    if (!talkConv) return;
    let cancelled = false;
    fetch(`/api/aix/brought-properties?conversation_id=${encodeURIComponent(talkConv)}`, { cache: "no-store", headers: { ...INTERNAL_AUTH_HEADER } })
      .then((r) => r.json())
      .then((j: { ok?: boolean; rooms?: Array<{ name: string | null }>; count?: number }) => {
        if (cancelled || !j.ok) return;
        setBrought({ conv: talkConv, names: (j.rooms ?? []).map((x) => x.name ?? "").filter(Boolean), count: Math.max(j.count ?? 0, (j.rooms ?? []).length) });
      })
      .catch(() => { /* 読めなければ印を付けないだけ */ });
    return () => { cancelled = true; };
  }, [talkConv, talkRefresh]);
  const broughtNow = brought && brought.conv === talkConv ? brought : null;
  // 2026-12-16 作業員W4（KB ad4efacc 案2）: トークの上に「次にやること」（約束の続き /api/promise-queue・読むだけ・LLM なし）と保存済みの要約の1〜2行
  const [promiseQ, setPromiseQ] = useState<{ conv: string; next: string | null; rest: string[] } | null>(null);
  const [summaryOpen, setSummaryOpen] = useState(false);
  useEffect(() => {
    if (!talkConv) return;
    let cancelled = false;
    fetch(`/api/promise-queue?conversation_id=${encodeURIComponent(talkConv)}`, { cache: "no-store", headers: { ...INTERNAL_AUTH_HEADER } })
      .then((r) => r.json())
      .then((j: { ok?: boolean; next?: string | null; rest?: string[] }) => { if (!cancelled && j.ok) setPromiseQ({ conv: talkConv, next: j.next ?? null, rest: j.rest ?? [] }); })
      .catch(() => { /* 読めなければ出さないだけ */ });
    return () => { cancelled = true; };
  }, [talkConv, talkRefresh]);
  const promiseNow = promiseQ && promiseQ.conv === talkConv ? promiseQ : null;
  const aiSummary = (open?.ai_summary ?? "").trim();
  const talkStatus = (promiseNow?.next || aiSummary) ? (
    <div className="shrink-0 space-y-0.5 border-b border-[#e9edef] bg-[#f5faff] px-3 py-1.5 text-[11px] leading-snug">
      {promiseNow?.next && (
        <div className="text-[#0d47a1]" title={promiseNow.rest.length ? `残りの約束: ${promiseNow.rest.join(" / ")}` : "約束の続き"}>
          <span className="font-bold">▶ 次: </span>{promiseNow.next}{promiseNow.rest.length ? <span className="text-[#78909c]">（残り{promiseNow.rest.length}: {promiseNow.rest.join("・")}）</span> : null}
        </div>
      )}
      {aiSummary && (
        <button type="button" onClick={() => setSummaryOpen((x) => !x)} title={open?.ai_summary_at ? `要約の作成: ${new Date(open.ai_summary_at).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" })}` : "保存済みの要約"}
          className={`block w-full text-left text-[#37474f] ${summaryOpen ? "whitespace-pre-wrap" : "line-clamp-2"}`}>
          <span className="font-bold text-[#546e7a]">📝 状況: </span>{aiSummary}
        </button>
      )}
    </div>
  ) : null;
  const pickBrought = () => {
    const href = buildOpenAixHref(talkConv, "property_check_result");
    if (href) leaveTo(href);
  };
  const talkNames = useMemo<TalkName[]>(() => {
    const out: TalkName[] = [];
    for (const n of broughtNow?.names ?? []) out.push({ name: n, sent: false, brought: true });
    if (!open) return out;
    for (const b of open.batches) for (const it of b.items) out.push({ name: it.property_name, sent: it.status === "sent" });
    for (const h of open.sent_history ?? []) out.push({ name: h.property_name, sent: true });
    return out;
  }, [open, broughtNow]);
  /** トークの印を押した時: その物件のカードへ動かして光らせる（スマホはトークを閉じてから）。カードが無い（送った履歴だけ）時は何もしない */
  const pickTalkName = (key: string) => {
    setMobileTalk(false);
    requestAnimationFrame(() => {
      const el = scrollBoxRef.current?.querySelector(`[data-talk-key="${CSS.escape(key)}"]`) as HTMLElement | null;
      if (!el) return;
      el.scrollIntoView({ block: "center", behavior: "smooth" });
      setFlashCardKey(key);
      setTimeout(() => setFlashCardKey((x) => (x === key ? null : x)), 1800);
    });
  };
  // 2026-12-10 作業員L2（竹内さん 19:40・提案 96dcbb67・AIX_CHOICE_SENDBACK_MARK 既定 off）: お客様が送り返した部屋の売上サポの行（札をピンクの枠で囲む）
  const [sendbackIds, setSendbackIds] = useState<ReadonlySet<number>>(new Set());
  // 新着物件のタブは新着のあるお客様を新着の新しい順に上（new-arrivals.sortByNewArrivals）。ピックアップのタブは LINE の順のまま
  const filtered = useMemo(() => {
    const hit = list.filter((c) => !q || (c.customer_name ?? "").includes(q));
    return isNewMode ? sortByNewArrivals(hit) : hit;
  }, [list, q, isNewMode]);

  // ── 2026-09-25 AIXツールの一括検索（新着物件のタブ）──────────────────────────────
  // 竹内「チェックボックスを付ける。拡張ツールのように、下にピンポイントか広げて検索、そしてリアプロか itandi で選択。
  //   チェックした物の一括検索。拡張ツールでブレインモードに選択していたら連動して検索。ブレインモードのみで連動」
  //   押すと /api/automation/trigger（brain:true・1人1コマンド・更新日はお客様ごと）に積み、拡張に「すぐ拾って」（poll-now）を送る。
  //   拾うのはブレインが ON の PC だけ（🧠×スタッフは拾わない）。進み具合は /api/automation/status?ids= を5秒ごとに見る
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [bulkWide, setBulkWide] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkMsg, setBulkMsg] = useState("");
  const [bulkRun, setBulkRun] = useState<{ ids: string[]; sinceMs: number } | null>(null);
  const [bulkProgress, setBulkProgress] = useState<WebBrainProgress | null>(null);
  const pickedIds = useMemo(() => Object.keys(picked).filter((k) => picked[k]), [picked]);
  const togglePicked = (pcid: string) => setPicked((p) => ({ ...p, [pcid]: !p[pcid] }));
  // 2026-09-30 v2.5.42 竹内「リアプロと itandi、お客さんそれぞれ同時に完了するようにする」: 「リアプロ＋itandi」は1人1コマンドに両方（拡張が1人ずつ両サイトを終えてから次の人へ）
  const startBulk = async (siteArg: WebBrainSite | WebBrainSite[]) => {
    const sites = Array.isArray(siteArg) ? siteArg : [siteArg];
    const site = sites[0];
    const block = webBrainBlockReason(pickedIds.length, sites);
    if (block) { setBulkMsg(`⚠️ ${block}`); return; }
    setBulkBusy(true);
    setBulkMsg("");
    try {
      const res = await fetch("/api/automation/trigger", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customer_ids: pickedIds, sites, is_wide: bulkWide, brain: true }),
      });
      const json = await res.json() as { ok?: boolean; error?: string; queued?: number; already?: number; missing?: number; commandIds?: string[] };
      if (!res.ok || !json.ok) throw new Error(json.error || `HTTP ${res.status}`);
      // 拡張（このパソコンがブレインなら）に「すぐ拾って」。ほかのブレインの PC は30秒ごとの見回りで拾う
      try { window.postMessage({ from: "aixlinx-webapp-poll-now" }, "*"); } catch { /* 拡張が無い端末（スマホ）は見回りに任せる */ }
      const siteJa = sites.length > 1 ? "リアプロ＋itandi（1人ずつ両方を終えてから次の人へ）" : site === "itandi" ? "itandi" : site === "reins" ? "レインズ（条件を入れるだけ）" : "リアプロ";
      setBulkMsg(`🧠 ${siteJa}・${bulkWide ? "広げて" : "ピンポイント"}で ${json.queued ?? 0}人を積みました${json.already ? `（${json.already}人はもう積んであります）` : ""}${json.missing ? `（${json.missing}人は見つかりません）` : ""}`);
      setPicked({});
      if (json.commandIds?.length) setBulkRun({ ids: json.commandIds, sinceMs: Date.now() });
    } catch (e) {
      setBulkMsg(`⚠️ 積めませんでした: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBulkBusy(false);
    }
  };
  useEffect(() => {
    if (!bulkRun) return;
    let stop = false;
    const tick = async () => {
      try {
        const res = await fetch(`/api/automation/status?ids=${encodeURIComponent(bulkRun.ids.join(","))}`, { cache: "no-store" });
        const json = await res.json() as { commands?: CommandLite[] };
        if (stop) return;
        const p = summarizeWebBrainProgress(json.commands ?? [], { sinceMs: bulkRun.sinceMs });
        setBulkProgress(p);
        if (p.finished) { stop = true; void loadList(true); onChange?.(); }
      } catch { /* 次の回で */ }
    };
    void tick();
    const id = window.setInterval(() => { if (!stop) void tick(); }, 5000);
    return () => { stop = true; window.clearInterval(id); };
  }, [bulkRun]); // eslint-disable-line react-hooks/exhaustive-deps

  // 2026-09-24 夜: お客様への送信は「📤 AIXで送る」だけ（/send の直接送信はサーバーで止めた・説明文の AD・🌟 が届いたため）。ここは見送りだけ
  const act = async (b: Batch, action: "skip") => {
    const ids = b.items.filter((it) => checked[it.id] && it.status === "pending").map((it) => it.id);
    if (ids.length === 0) { setMsg("見送る物件にチェックを入れてください"); return; }
    setBusy(b.batch_id);
    try {
      const res = await fetch("/api/property-pickups/send", {
        method: "POST", headers: { "Content-Type": "application/json", ...INTERNAL_AUTH_HEADER },
        body: JSON.stringify({ batch_id: b.batch_id, item_ids: ids, action }),
      });
      const json = await res.json() as { ok: boolean; error?: string; skipped?: number };
      if (!json.ok) throw new Error(json.error || "失敗");
      setMsg(`${json.skipped}件 見送りにしました`);
      await load();
      onChange?.();
    } catch (e) {
      setMsg(`⚠️ ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(null);
    }
  };

  // 2026-09-24 竹内「画像トリミングボタンを付ける。押すと選択している物件の PDF 1枚目（弊社帯替え分）がトリミングされて画像となって送られる」
  //   ここでは切るだけ（切った画像が吹き出しに出る）。送るのは「確認してお客様に送る」（送信は必ずスタッフが確認してから）
  const trim = async (b: Batch, only?: Item[]): Promise<boolean> => {
    const targets = only ?? b.items.filter((it) => checked[it.id] && it.status === "pending");
    const ids = targets.map((it) => it.id);
    if (ids.length === 0) { setMsg("トリミングする物件にチェックを入れてください"); return false; }
    setBusy(`trim:${b.batch_id}`);
    setMsg("✂️ 物件資料を画像にしています…（1件 数秒）");
    try {
      // 2026-09-24 竹内「元の物件資料をトリミングすれば良いだけ」: 元の資料をこのパソコンで描く（いつも見ている資料と同じ見た目）。
      //   画面側で描けなかった物件だけ、サーバー側で描く予備に回す
      // 2026-09-27 竹内「そのままの画像つかったら大丈夫」: 切り取らず・書体を差し替えずに描く（renderOriginalPageInBrowser）。
      //   端末に資料の書体が無い時（iPhone 等）はサーバーの予備に回し、サーバーも書体のまま描けない資料（リアプロ）は作らずに理由を出す
      const { renderOriginalPageInBrowser, blobToBase64 } = await import("@/app/lib/pdf-trim-browser");
      const images: Array<{ id: number; jpeg_base64: string }> = [];
      const fallbackIds: number[] = [];
      const reasons: string[] = [];
      for (const it of targets) {
        if (!it.pdf_blob_url) { fallbackIds.push(it.id); continue; }
        try {
          const jpeg = await renderOriginalPageInBrowser(it.pdf_blob_url);
          images.push({ id: it.id, jpeg_base64: await blobToBase64(jpeg) });
        } catch (e) {
          console.warn("[pickup] 画面で描けない → サーバーに回す:", it.id, e);
          if (e instanceof Error && e.name === "OriginalFontMissingError") reasons.push(e.message);
          fallbackIds.push(it.id);
        }
      }
      const post = (payload: object) => fetch("/api/property-pickups/trim", {
        method: "POST", headers: { "Content-Type": "application/json", ...INTERNAL_AUTH_HEADER },
        body: JSON.stringify(payload),
      });
      type TrimJson = { ok: boolean; trimmed?: number; items?: Array<{ id: number; error?: string }>; error?: string };
      const readJson = async (res: Response): Promise<TrimJson> => {
        // 2026-09-27: 送る量が大きすぎると Vercel が JSON でない 413 を返す（res.json() が読めず理由が分からなかった）
        if (res.status === 413) return { ok: false, error: "画像が大きすぎて送れませんでした（HTTP 413）" };
        return await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` })) as TrimJson;
      };
      // 2026-09-27: 予備の結果を読む（旧は読まずに捨てていた＝作れなかった物件が黙って AIX から落ちていた）
      const fallbackJson = images.length > 0 && fallbackIds.length > 0 ? await readJson(await post({ item_ids: fallbackIds, force: true })) : null;
      let json: TrimJson;
      if (images.length > 0) {
        // 2026-09-27 YUMA の E2E: 10件の画像を1回で送ると本文が Vercel の上限（約4.5MB）を超えて 413 → AIX物件ピックアップに移れなかった
        //   （3件では通っていた）。送る量が約3MB を超えないように分けて送る（1枚が大きくても1枚ずつは必ず送る）。
        const chunks = chunkTrimImages(images, TRIM_POST_BUDGET_CHARS);
        const parts: TrimJson[] = [];
        for (const chunk of chunks) parts.push(await readJson(await post({ images: chunk })));
        const trimmed = parts.reduce((a, p) => a + (p.trimmed ?? 0), 0);
        json = { ok: parts.some((p) => p.ok), trimmed, items: parts.flatMap((p) => p.items ?? []), error: parts.find((p) => !p.ok)?.error };
      } else {
        json = await readJson(await post({ item_ids: fallbackIds, force: true }));   // 押すたびに作り直す
      }
      if (fallbackJson) json = { ok: json.ok || fallbackJson.ok, trimmed: (json.trimmed ?? 0) + (fallbackJson.trimmed ?? 0), items: [...(json.items ?? []), ...(fallbackJson.items ?? [])], error: json.error ?? fallbackJson.error };
      const failedIds = new Set((json.items ?? []).filter((x) => x.error).map((x) => x.id));
      const failedNames = targets.filter((it) => failedIds.has(it.id)).map((it) => it.property_name);
      if (!json.ok || failedNames.length > 0) {
        await load();
        const why = reasons[0] ?? json.items?.find((x) => x.error)?.error ?? json.error ?? "失敗";
        throw new Error(failedNames.length > 0 ? `${failedNames.length}件（${failedNames.slice(0, 3).join("・")}${failedNames.length > 3 ? " 等" : ""}）を元の資料の画像にできませんでした: ${why}` : why);
      }
      setMsg(`📄 ${json.trimmed}件の物件資料を元のまま画像にしました。下の画像は「💾 保存」で手元に落とせます。「AIX物件ピックアップ（1件なら物件オススメ）」で送れます`);
      await load();
      onChange?.();
      return true;
    } catch (e) {
      setMsg(`⚠️ ${e instanceof Error ? e.message : String(e)}`);
      return false;
    } finally {
      setBusy(null);
    }
  };

  // 2026-09-24 竹内「画像トリミングボタンを画像保存にして、押したら選択しているのが一括で携帯に保存される形にする」:
  //   保存するのはお客様に送る1ページ目（トリミング → 文字のある page_image_url）だけ。元付の資料（2ページ目）は絶対に使わない（pickSaveImageUrl）。
  //   送る形の画像が無い物件は先にトリミングしてから保存する。
  //   スマホ（iPhone Safari）: navigator.share({ files }) で複数枚を共有シートへ →「N枚の画像を保存」で写真に入る。
  //     画像の取得に時間がかかると押した操作の有効期限が切れて share が NotAllowedError になる → 「📲 写真に保存」をもう一度押してもらう
  //   パソコン（または share で画像を渡せない端末）: 1枚ずつダウンロード（少し間を空ける＝ブラウザが複数のダウンロードを止めにくい）
  //   画像は Vercel Blob（公開・Access-Control-Allow-Origin: *）なので、そのまま fetch できる（2026-09-24 実測）
  const openShareSheet = async (files: File[]): Promise<void> => {
    try {
      await navigator.share({ files });
      setShareReady(null);
      setMsg(`💾 ${files.length}枚を共有シートに渡しました（「画像を保存」で写真に入ります）`);
    } catch (e) {
      const name = (e as { name?: string })?.name;
      if (name === "AbortError") { setShareReady(null); setMsg("保存を取りやめました"); return; }
      // 押した操作の有効期限切れ（NotAllowedError）→ もう一度押してもらう。
      //   それ以外（DataError・TypeError＝この端末では画像を渡せない）はもう一度押しても同じなので、ダウンロードに回す（押す→失敗の繰り返しを防ぐ）
      if (name === "NotAllowedError") {
        setShareReady(files);
        setMsg(`💾 ${files.length}枚の画像を用意しました。下の「📲 写真に保存」を押してください`);
        return;
      }
      setShareReady(null);
      await downloadFiles(files);
      setMsg(`💾 ${files.length}枚をダウンロードしました（共有シートが使えませんでした）`);
    }
  };
  /** パソコン（または共有シートで渡せない端末）: 1枚ずつダウンロード（少し間を空ける＝ブラウザが複数のダウンロードを止めにくい） */
  async function downloadFiles(files: File[]): Promise<void> {
    for (const f of files) {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(f);
      a.download = f.name;
      document.body.appendChild(a); a.click();
      const href = a.href;
      setTimeout(() => { URL.revokeObjectURL(href); a.remove(); }, 2000);
      await sleep(400);
    }
  }
  const saveImages = async (b: Batch | null, targetsIn?: Item[]) => {
    const targets = targetsIn ?? (b ? b.items.filter((it) => checked[it.id]) : []);
    if (targets.length === 0) { setMsg("保存する物件にチェックを入れてください"); return; }
    if (targets.some((it) => it.expired)) { setMsg(`🔒 ${PICKUP_EXPIRED_ACTION_NOTE}`); return; }
    let list = targets;
    const needTrim = targets.filter((it) => !pickSaveImageUrl(it));
    if (needTrim.length > 0 && b) {
      if (!(await trim(b, needTrim.filter((it) => b.items.some((x) => x.id === it.id))))) return;
      const fresh = openRef.current ? await loadDetail(openRef.current, nBatchesRef.current, false) : null;
      const byId = new Map((fresh?.batches ?? []).flatMap((x) => x.items).map((x) => [x.id, x] as const));
      list = targets.map((t) => byId.get(t.id) ?? t);
    }
    const pairs = list.map((it) => ({ it, url: pickSaveImageUrl(it) })).filter((x): x is { it: Item; url: string } => !!x.url);
    const noImage = list.length - pairs.length;
    if (pairs.length === 0) { setMsg("保存できる画像がありません（資料の PDF が無い物件です）"); return; }
    setBusy(`save:${b?.batch_id ?? "best"}`);
    setShareReady(null);
    try {
      const files: File[] = [];
      const failed: string[] = [];
      for (const { it, url } of pairs) {
        setMsg(`💾 画像を用意しています… ${files.length + failed.length}/${pairs.length}`);
        try {
          const res = await fetch(url, { cache: "no-store" });
          if (!res.ok) throw new Error(String(res.status));
          const blob = await res.blob();
          const name = saveImageFileName(it, url);
          files.push(new File([blob], name, { type: blob.type || (name.endsWith(".png") ? "image/png" : "image/jpeg") }));
        } catch {
          failed.push(`【${it.rank}】`);
        }
      }
      if (files.length === 0) throw new Error("画像を取得できませんでした");
      const tail = [noImage ? `画像の無い ${noImage}件は除きました` : "", failed.length ? `取れなかった: ${failed.join("")}` : ""].filter(Boolean).join("・");
      const canShareFiles = !isDesktop() && typeof navigator.share === "function" && typeof navigator.canShare === "function" && navigator.canShare({ files });
      if (canShareFiles) {
        await openShareSheet(files);
        if (tail) setMsg((m) => `${m}（${tail}）`);
        return;
      }
      await downloadFiles(files);
      setMsg(`💾 ${files.length}枚をダウンロードしました${tail ? `（${tail}）` : ""}`);
    } catch (e) {
      setMsg(`⚠️ ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(null);
    }
  };

  // 2026-09-24 竹内「画像で分析ボタンを付ける。お客さんの要望【水回り・キッチン・リビングと洋室の位置関係・収納（WIC 等）】を判断できる。
  //   トリミングした画像の中で一番条件に合った物件がわかる」→ 画像が無い物件は先に画像にしてから DeepSeek が読む
  // 2026-09-24 竹内「文字が反映されていないバグ」: 文字のある画像が無い物件（トリミングが無く、サーバーの画像が文字抜けの頃の物）は
  //   先に画面でトリミングしてから読む（以前は page_image_url があるとトリミングせず、文字の無い画像のまま DeepSeek に渡っていた）
  // 2026-09-24 スマホで「Load failed」: 10件を1回のリクエストで待つと 33〜60秒かかり、その間に画面が裏に回ると fetch が切れる
  //   （サーバーは 200 で結果を保存済み）→ 1件ずつ・同時3件で送り、1件終わるごとに詳細を取り直して結果を出す。
  //   切れた物件は再送しない（二重に費用がかかる）。保存済みの結果を読み直し、その後もしばらく 30秒ごとに読み直す
  const ANALYZE_CONCURRENCY = 3;
  const analyze = async (b: Batch) => {
    const targets = b.items.filter((it) => checked[it.id] && it.status === "pending");
    if (targets.length === 0) { setMsg("分析する物件にチェックを入れてください"); return; }
    if (targets.some((it) => it.expired)) { setMsg(`🔒 ${PICKUP_EXPIRED_ACTION_NOTE}`); return; }
    const needTrim = targets.filter((it) => needsTrimBeforeAnalysis(it));
    if (needTrim.length > 0 && !(await trim(b, needTrim))) return;
    setBusy(`analyze:${b.batch_id}`);
    analyzingRef.current = true;
    const startedAt = new Date().toISOString();
    let done = 0, ok = 0;
    const cut: number[] = [];
    const failed: string[] = [];
    // 2026-09-24 間取り図だけを切り出して推論なしで読む形にした（1件 数秒・2回目以降は保存した読み取りで画像を読まない）
    const progress = () => setMsg(`🔍 画像で分析しています… ${done}/${targets.length}件（1件 数秒〜20秒・同時${ANALYZE_CONCURRENCY}件。画面を切り替えても結果は保存されます）`);
    progress();
    const queue = targets.slice();
    const worker = async () => {
      for (let it = queue.shift(); it; it = queue.shift()) {
        const item = it;
        try {
          const res = await fetch("/api/property-pickups/analyze", {
            method: "POST", headers: { "Content-Type": "application/json", ...INTERNAL_AUTH_HEADER },
            body: JSON.stringify({ item_ids: [item.id] }),
          });
          const json = await res.json() as { ok: boolean; items?: Array<{ id: number; error?: string }>; error?: string };
          if (json.ok) ok++; else failed.push(`【${item.rank}】${json.items?.[0]?.error ?? json.error ?? "読めなかった"}`);
        } catch {
          cut.push(item.id);   // 通信が切れた（サーバーは続けて保存しているかもしれない）
        }
        done++;
        progress();
        if (openRef.current) void loadDetail(openRef.current, nBatchesRef.current, false);   // 1件ずつ結果を出す
      }
    };
    try {
      await Promise.all(Array.from({ length: Math.min(ANALYZE_CONCURRENCY, targets.length) }, worker));
      const fresh = openRef.current ? await loadDetail(openRef.current, nBatchesRef.current, false) : null;
      // 切れた物件のうち、保存済みの結果が読めた件数
      const saved = fresh ? fresh.batches.flatMap((x) => x.items).filter((x) => cut.includes(x.id) && String((x.image_analysis as { analyzed_at?: string } | null)?.analyzed_at ?? "") >= startedAt).length : 0;
      if (cut.length > saved) refreshUntilRef.current = Date.now() + 150_000;   // サーバーはまだ読んでいるかもしれない → 2分半は読み直す
      const best = fresh?.best;
      const parts = [
        `🔍 ${ok + saved}/${targets.length}件を分析しました`,
        best ? `👑 一番オススメ（全体）は【${best.rank}】${nameWithRoom(best.property_name, cardRoom(best.room_no, best.room_text))}（${bestPointLabel(best)}）` : "",
        cut.length > saved ? `通信が切れた ${cut.length - saved}件は結果が保存され次第ここに出ます` : "",
        failed.length ? `⚠ 読めなかった: ${failed.join("・")}` : "",
      ].filter(Boolean);
      setMsg(parts.join("。"));
      void loadList(true);
    } catch (e) {
      setMsg(`⚠️ ${e instanceof Error ? e.message : String(e)}（保存済みの結果を読み直します）`);
      refreshUntilRef.current = Date.now() + 150_000;
      void load();
    } finally {
      analyzingRef.current = false;
      setBusy(null);
    }
  };

  // 2026-09-24 竹内「確認してお客様に送るの部分を AIX で送るにして。押したら AIX の物件ピックアップに選択した画像がセットされた状態にする
  //   （トリミングされた画像＝PDF 1枚目の弊社帯替え用が送られる形）。元付業者の資料は送られないようにする」
  //   → 画像が無い物件は先に画像にし、LINE の会話画面を AIX【物件ピックアップした】に画像をセットして開く（/?conv=…&aix=property_send&pickup=ids）
  const sendViaAix = async (c: Customer, bIn: Batch, only?: Item[]) => {
    // 2026-11-24 作業員A（竹内さん 11/24・PICKUP_SEND_SAME_DAY・既定 on）: 同じ JST の日のほかの回で手でチェックした物件も、この回に足して1回で送る。
    //   束ね方は30分以内にまとまった回と同じ（batch_id を「,」・parts・物件に元の回）＝この後の送る道（/send・AIX・送った印・sent_facts／sent_properties）は今のまとまった回と同じ。
    //   ほかの回に手のチェックが無ければ bIn のまま（今と1字も変わらない）。別の日の回に手のチェックがあれば止める
    let b = bIn;
    if (!only) {
      const plan = sameDaySendRound(bIn, toRounds(c.batches), checked, { manual: manualChecked });
      const stop = otherDayStopLine(plan);
      if (stop) { setMsg(stop); return; }
      const conf = sameDayConfirmLine(plan);
      if (conf && typeof window !== "undefined" && !window.confirm(conf)) return;
      b = plan.round;
    }
    // only: 👑 全体で一番の吹き出しから、その1件だけを送る時（2026-09-24 竹内「1番オススメの物件全体の中で送る」）
    // 2026-09-27 竹内（確認済み）: 送信済みも1件だけ選んで物件オススメで送り直せる。ピックアップ（複数件）には送信済みを混ぜない（pickup-aix-handoff.planPickupAixSelection）
    const sel = only ? null : planPickupAixSelection(b.items, checked);
    if (sel?.kind === "too_many_sent") { setMsg(`送信済みの物件を物件オススメで送る時は1件だけ選んでください（今 ${sel.sent}件）。ピックアップには送信済みを混ぜません`); return; }
    const targets = only ?? (sel?.kind === "send" ? b.items.filter((it) => sel.ids.includes(it.id)) : sel?.kind === "resend_recommendation" ? b.items.filter((it) => it.id === sel.id) : []);
    if (targets.length === 0) { setMsg("送る物件にチェックを入れてください"); return; }
    // 2026-09-26: 10件を超えていたら、止めずに点の高い10件（👑 を先頭・画面の並びと同じ）にチェックを絞る。もう一度押すと送る
    if (targets.length > PICKUP_AIX_MAX) {
      const ids = targets.map((it) => it.id);
      const top = new Set(pickTopForAix(targets, c.best?.id ?? null));
      setChecked((p) => { const n = { ...p }; for (const id of ids) n[id] = top.has(id); return n; });
      setMsg(`${targets.length}件にチェックがあったので、点の高い${top.size}件に絞りました（AIX は${PICKUP_AIX_MAX}件まで）。確かめてもう一度押すと AIX に移ります`);
      return;
    }
    if (targets.some((it) => it.expired)) { setMsg(`🔒 ${PICKUP_EXPIRED_ACTION_NOTE}`); return; }
    // 2026-09-25 反証: AIX に渡せるのは1回10件まで（GET ?ids が10件で切る）。回をまとめてチェックが増えると、
    //   届かない11件目以降にも送り終えた印（mark_sent は渡した id 全部）が付いてしまう → 10件を超えたら止める
    if (targets.length > PICKUP_AIX_MAX) { setMsg(`AIX で一度に送れるのは${PICKUP_AIX_MAX}件までです（今 ${targets.length}件にチェック。${PICKUP_AIX_MAX}件以下にしてください）`); return; }
    // 2026-10-20 竹内さん（P1 f9d261d4）「ギガ賃貸のアカウントの AIX ツールから送る場合はギガ賃貸に飛ぶようにする」:
    //   送り先は回（この物件を拾った回）の会話。旧は一覧の会話（一番新しい行の会話）を先に使い、同じ人の別のアカウントに送ることがあった
    const target = pickupTargetConversation({ batchConversationIds: (b.parts ?? [b]).map((x) => x.conversation_id), customerConversationId: c.conversation_id });
    if (target.mixed) { setMsg("この回の物件は2つの会話（アカウント）にまたがっています。別のアカウントに送らないよう止めました（回ごとに送ってください）"); return; }
    const convId = target.conv;
    if (!convId) { setMsg("このお客様は LINE の会話に紐付いていません（お客さん画面で紐付けてから）"); return; }
    const convAccount = c.line_accounts?.[convId] ?? (convId === c.conversation_id ? c.line?.account ?? null : null);
    // 2026-09-28 竹内「審査中と出ているのは物件ピックアップのチェックのところに入れない」: 既定・質の高い10件では選ばない。
    //   手で選んだ時（👑 の1件送りも）は渡せる（番手の申込で良いと確かめた等）が、AIX に渡す前に確かめる
    //   2026-09-29 反証: 前は「💾 画像保存」の方に付いていて、AIX に渡すボタンでは確かめていなかった
    // 2026-09-30 竹内「審査中の物件送らない」: 審査中は確認でなく送れない（商談中は今まで通り確認）
    const reviewBlock = underReviewBlockMessage(targets);
    if (reviewBlock) { setMsg(reviewBlock); return; }
    const dealMsg = dealConfirmMessage(targets);
    if (dealMsg && typeof window !== "undefined" && !window.confirm(dealMsg)) return;
    // 2026-09-30 竹内「AD1未満の物件は基本的に送らない」: 手で選んだ AD1ヶ月未満の物件（1K・売上5万円未満・AD なし・売上5万円以上の穴埋め用）は審査中・商談中と同じ形で確かめる（OK なら送れる）
    const adLowMsg = adUnder1ConfirmMessage(targets);
    if (adLowMsg && typeof window !== "undefined" && !window.confirm(adLowMsg)) return;
    // 2026-09-30 v2.5.42 竹内「一度送った物件はお客さんごとに再度送らないようにする」: 送付済みの部屋（完全一致）・送信済みの印の行を手で選んだ時は確かめる（OK なら意図した送り直し）
    const sentMsg = sentConfirmMessage(targets, c.sent_room_history ?? c.sent_history ?? null);
    if (sentMsg && typeof window !== "undefined" && !window.confirm(sentMsg)) return;
    const noImage = targets.filter((it) => !it.trim_image_url);
    if (noImage.length > 0 && !(await trim(b, noImage))) return;
    // 2026-09-25: 1件＝AIX【物件オススメ】（資料をセット）・2件以上＝AIX【物件ピックアップした】（画像を並べてセット）
    // 2026-10-01 竹内「送った資料の1枚目が一番オススメの物件にする形 1枚目の👑」: 送る並び＝この回の画面の並び（👑 が先頭・次に点の順）。
    //   旧は ids を DB の並びで渡し、トーク側の GET が rank（拡張の検索順）に並べ直していた＝1枚目が 👑 でない回があった（sent-image-order.ts）
    const atOf = new Map((b.parts ?? [b]).map((x) => [x.batch_id, x.created_at] as const));
    const rb = roundBestId(b.items.map((x) => ({ ...x, batch_id: x.batch_id ?? b.batch_id, created_at: atOf.get(x.batch_id ?? "") ?? b.created_at })), bestBasisFor(c.image_need), c.best?.id ?? null, c.star_rank_mode ?? undefined, c.star_situation ?? null);
    // 2026-10-20（P1 f9d261d4）同じお客様が2つ以上のアカウントにいる時は、どのアカウントに送るかを確かめる（OK で送る）
    const multiMsg = multiAccountConfirmMessage(convAccount, Object.values(c.line_accounts ?? {}));
    if (multiMsg && typeof window !== "undefined" && !window.confirm(multiMsg)) return;
    const href = buildPickupAixHref({ conversationId: convId, pickupIds: sortForReview(targets, rb).map((it) => it.id), batchId: b.batch_id, account: convAccount });
    if (!href) { setMsg("AIX に渡せませんでした（チェックと会話の紐付けを確かめてください）"); return; }
    leaveTo(href);
  };
  /** 別のページへ移る。スマホで開いた時に積んだ履歴があれば、それを置き換えて移る（戻った時に中身の無い履歴が1つ残り「戻る」が空振りしない） */
  const leaveTo = (href: string) => {
    if (historyPushedRef.current) { historyPushedRef.current = false; window.location.replace(href); return; }
    window.location.href = href;
  };

  const addNote = async (c: Customer) => {
    const text = note.trim();
    if (!text || !c.property_customer_id) return;
    setBusy("note");
    try {
      const res = await fetch("/api/property-pickups/notes", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ property_customer_id: c.property_customer_id, batch_id: c.batches.slice(-1)[0]?.batch_id ?? null, text }),
      });
      const json = await res.json() as { ok: boolean; error?: string };
      if (!json.ok) throw new Error(json.error || "失敗");
      setNote("");
      stickBottomRef.current = true;   // 残したメモ（右の吹き出し）が見えるように
      await load();
      // 2026-09-27 メモが検索の指示なら、一時調整の要約を下に出す（ふつうのメモは何もしない）
      void readMemoSearch(c, text);
    } catch (e) {
      setMsg(`⚠️ ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(null);
    }
  };

  // ── 2026-09-27 メモ欄の検索の指示 → 拡張の一時調整（この回だけ）──────────────────────────────
  // 竹内「ここに条件を送ったら、それに連動して検索されるようにする。例えば『大正駅で検索する』なら駅は大正駅だけで検索、
  //   『1LDKで検索する』なら1LDKで検索。これは拡張ツールの一時調整の部分で合わせる形。こちらからの文を DeepSeek の物件検索 AI が要約して、拡張ツールに渡す形」
  //   メモはいつも通り右に残す。きっかけ語がある時だけ /api/search-override（DeepSeek）で要約 → 下に1行で確かめる → ［実行］で
  //   /api/automation/trigger（brain:true・1人1コマンド・payload.search_override）に積む。同じ回が走っていれば積まない（trigger の既存の決まり）
  type MemoSearch = { key: string; pcid: string; text: string; override: SearchOverride | null; registered: RegisteredConditions | null; unclear: string[]; site: OverrideSite; isWide: boolean; state: "ready" | "busy" | "queued" | "error"; msg: string; ids?: string[]; sinceMs?: number };
  const [memoSearch, setMemoSearch] = useState<MemoSearch | null>(null);
  const [memoProgress, setMemoProgress] = useState<WebBrainProgress | null>(null);
  const readMemoSearch = async (c: Customer, text: string) => {
    if (!c.property_customer_id || !looksLikeSearchInstruction(text)) return;
    const key = c.key, pcid = c.property_customer_id;
    setMemoProgress(null);
    setMemoSearch({ key, pcid, text, override: null, registered: null, unclear: [], site: "realnetpro", isWide: false, state: "busy", msg: "🔍 検索の指示を読んでいます…" });
    try {
      const res = await fetch("/api/search-override", {
        method: "POST", headers: { "Content-Type": "application/json", ...INTERNAL_AUTH_HEADER },
        body: JSON.stringify({ text, property_customer_id: pcid }),
      });
      const j = await res.json() as { ok?: boolean; error?: string; is_search?: boolean; override?: SearchOverride | null; unclear?: string[]; dropped?: string[]; registered?: RegisteredConditions | null };
      if (!res.ok || !j.ok) throw new Error(j.error || `HTTP ${res.status}`);
      if (!j.is_search) { setMemoSearch(null); return; }   // ふつうのメモ（何も出さない）
      const ov = j.override ?? null;
      setMemoSearch({ key, pcid, text, override: ov, registered: j.registered ?? null, unclear: [...(j.unclear ?? []), ...(j.dropped ?? [])].slice(0, 8), site: ov?.site ?? "realnetpro", isWide: ov?.is_wide ?? false, state: "ready", msg: "" });
    } catch (e) {
      setMemoSearch({ key, pcid, text, override: null, registered: null, unclear: [], site: "realnetpro", isWide: false, state: "error", msg: `⚠️ 検索の指示を読めませんでした: ${e instanceof Error ? e.message : String(e)}` });
    }
  };
  const runMemoSearch = async () => {
    const m = memoSearch;
    if (!m || m.state !== "ready") return;
    setMemoSearch({ ...m, state: "busy", msg: "" });
    try {
      const res = await fetch("/api/automation/trigger", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customer_ids: [m.pcid], sites: [m.site], is_wide: m.isWide, brain: true, ...(m.override ? { search_override: m.override } : {}) }),
      });
      const j = await res.json() as { ok?: boolean; error?: string; queued?: number; already?: number; missing?: number; commandIds?: string[] };
      if (!res.ok || !j.ok) throw new Error(j.error || `HTTP ${res.status}`);
      // 拡張（このパソコンがブレインなら）に「すぐ拾って」。ほかのブレインの PC は30秒ごとの見回りで拾う
      try { window.postMessage({ from: "aixlinx-webapp-poll-now" }, "*"); } catch { /* 拡張が無い端末（スマホ）は見回りに任せる */ }
      const msg = j.queued ? "🧠 積みました（ブレインモードの PC が拾って検索します・結果はここに届きます）"
        : j.already ? "🧠 同じお客様・同じサイトの検索がまだ終わっていないので積みませんでした（終わってからもう一度）"
        : j.missing ? "⚠️ お客様の条件が見つかりません" : "積めませんでした";
      setMemoSearch({ ...m, state: j.queued ? "queued" : "error", msg, ids: j.commandIds ?? [], sinceMs: Date.now() });
    } catch (e) {
      setMemoSearch({ ...m, state: "ready", msg: `⚠️ 積めませんでした: ${e instanceof Error ? e.message : String(e)}` });
    }
  };
  useEffect(() => {
    const ids = memoSearch?.state === "queued" ? memoSearch.ids ?? [] : [];
    const sinceMs = memoSearch?.sinceMs ?? Date.now();
    if (ids.length === 0) return;
    let stop = false;
    const tick = async () => {
      try {
        const res = await fetch(`/api/automation/status?ids=${encodeURIComponent(ids.join(","))}`, { cache: "no-store" });
        const json = await res.json() as { commands?: CommandLite[] };
        if (stop) return;
        const p = summarizeWebBrainProgress(json.commands ?? [], { sinceMs });
        setMemoProgress(p);
        if (p.finished) { stop = true; void load(); onChange?.(); }
      } catch { /* 次の回で */ }
    };
    void tick();
    const id = window.setInterval(() => { if (!stop) void tick(); }, 5000);
    return () => { stop = true; window.clearInterval(id); };
  }, [memoSearch?.state, memoSearch?.ids?.join(",")]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── 会話画面（右の列。開いたお客様1人分だけ） ──
  // 2026-09-24 夜 竹内「スマホ用で使えるように。見た目は LINE トーク詳細と同じ UI。左が起きた事項、右はこちらからの指示」:
  //   スマホ（md 未満）は LINE のトーク画面（app/page.tsx 7050〜9491）と同じ形: 全画面・‹ 戻る／名前のヘッダー・水色の背景・
  //   左の白い吹き出し＝起きた事（🧠ピックアップ・✂️画像・🔍分析・📦送った履歴）／右の緑の吹き出し＝こちら（メモ・送った・見送り）・時刻は吹き出しの外・下に入力欄。
  //   パソコン（md 以上）はヘッダーと背景だけ今のまま（2列はそのまま）
  const LEFT_BUBBLE = "min-w-0 max-w-[86%] md:max-w-[92%] rounded-2xl rounded-bl-md bg-white text-[#3d4a52] shadow-sm px-3 py-2.5";

  /**
   * 物件カード（1件）。2026-09-25 竹内「リアプロの物件一覧と同じ見た目にして、図面だけ今と同じようにして、図面の下にリアプロの物件一覧の項目の表記で。
   *   点数の項目も入れて。内訳や分析した内容等は折りたたんで詳細押したら出る。スマホでより使いやすく」:
   *   建物の段＝チェック・図面（今のサムネイル・タップで拡大）・物件名・住所・沿線と徒歩・点数の丸い札（○通す／△保留／×外す候補）
   *   部屋の段＝茶色の見出し帯・白い値の段（部屋/階・状態/入居・間取り/㎡・賃料/管理費・敷金/礼金・保証金/償却・AD・築年・点数）。スマホは3列の格子
   *   畳んだ時は一番大事な1行だけ。「詳細 ▾」で理由の札・点の内訳・設備・募集の条件・場所・画像の読み取り・画像で分析・資料
   */
  // 2026-09-25 一番オススメ（👑）は1つ: 全体の 👑（詳細 API の best）か、同じ決まり（pickCustomerBest）でその回の一番。
  //   DeepSeek の🌟★／🌟 は「🌟 候補」として小さく残す（点が並んだ時の順番にだけ使う・pickup-best.roundBestId）
  //   反証レビュー 2026-09-25: 全体の 👑 が別の回にある時、この回の一番まで「👑 一番オススメ」と出すと 👑 が2つに割れる → 「この回で一番」（色を弱める）
  // 2026-09-27 showImageWaiting: 画像で確かめる希望があるお客様・この回で1件でも分析した時は、まだの物件に「🔍 画像の分析待ち」
  const renderCard = (it: Item, b: Batch, bestId: number | null = null, bestIsGlobal = true, showImageWaiting = false) => {
    const cv = buildPickupCardView(it);
    const isBest = bestId != null && it.id === bestId;
    const crown = isBest && bestIsGlobal;
    const pending = it.status === "pending";
    const sentBadges = sentBadgesFor(it, open?.sent_history);
    const warn = pickupCardWarn(it, sentBeforeSet);
    const img = it.trim_image_url ?? it.page_image_url ?? null;
    const opened = !!openCard[it.id];
    const ms = MARK_STYLE[cv.mark.tone];
    const hl = cv.headline;
    const site = it.site ?? b.site;
    const a = it.image_analysis as { match?: number | null; water?: string; kitchen?: string; layout?: string; storage?: string; good?: string[]; concern?: string[];
      checks?: Array<{ id: string; result: string; why: string }>; wants?: Array<{ id: string; source: string; text: string; ng: boolean; must: boolean }> | string;
      review?: { status?: string; reasons?: string[] }; sheet?: { type?: string; crop_mode?: string | null; crop_basis?: string | null; crop_reason?: string | null; source?: string } } | null;
    const stop = (e: React.MouseEvent) => { e.preventDefault(); e.stopPropagation(); };
    // 2026-09-27 竹内「画像で分析の部分も上の部分にまとめる」: 画像の点・◎× の数・要確認・分析待ちを建物の段の札に
    //   「分析待ち」は未送信の物だけ（送信済み・見送りはもう分析しない）
    const imgChip = imageChipOf(it.image_analysis as Parameters<typeof imageChipOf>[0], showImageWaiting && it.status === "pending", it.reason_codes ?? null);
    // 2026-09-27 竹内「ここは合わせる」: 丸い札は合計（判定の点＋画像の加点）。加点なし（分析待ち・要確認）は判定の点のまま
    const bonus = imageBonusOf({ reason_codes: it.reason_codes ?? null, image_analysis: it.image_analysis as ImageAnalysisForBonus });
    const bonusLines = new Map((bonus?.lines ?? []).map((l) => [l.id, l] as const));
    const total = cv.mark.score != null && bonus ? cv.mark.score + bonus.points : null;
    // 2026-09-27 竹内「物件名に号室もいれる」（号室は資料の文字のまま・0 を落とさない）
    const room = cardRoom(cv.room, it.room_text);
    // 建物の段の文字（物件名・号室・AD の札・住所・沿線と徒歩）
    const nameBlock = (
      <>
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
          <span className="text-[13px] font-bold leading-snug break-words" style={{ color: cv.name ? "#3e2723" : "#90a4ae" }}>{cv.name ? nameWithRoom(cv.name, room) : `物件名なし${room ? ` ${room}` : ""}`}</span>
          {/* 2026-09-27 竹内「AD の項目は重要なので物件名の横にもスタンプでいれる」（資料の文字のまま・無ければ出さない） */}
          <AdStamp text={it.ad_text} />
        </div>
        {(cv.address || cv.access) && (
          <div className="text-[10px] leading-snug break-words">
            {cv.address && <span className="text-[#6d4c41]">{cv.address}</span>}
            {cv.address && cv.access && <span className="text-[#bcaaa4]">　</span>}
            {cv.access && <span className="text-[#37474f]">{cv.access}</span>}
          </div>
        )}
      </>
    );
    return (
      <div key={it.id} className={`rounded-xl overflow-hidden bg-white ${flashCardKey === talkNameKey(it.property_name) ? "ring-4 ring-[#ffb300]" : ""}`} data-talk-key={talkNameKey(it.property_name)} data-sendback={sendbackIds.has(it.id) ? "1" : undefined} style={{ border: sendbackIds.has(it.id) ? "3px solid #e91e63" : crown ? "2px solid #f9a825" : "1px solid #d7ccc8", opacity: pending || sendbackIds.has(it.id) ? 1 : it.status === "sent" ? 0.9 : 0.6 }}>
        {/* 建物の段（リアプロの写真の位置に図面） */}
        <div className="flex gap-2 p-2 items-start" style={{ background: crown ? "#fff8e1" : "#fffdfb" }}>
          <label className="shrink-0 -m-1.5 p-1.5 flex items-start" aria-label={`【${it.rank}】を選ぶ`}>
            <input type="checkbox" className="mt-1 h-4 w-4" disabled={!isPickupCheckable(it.status)} checked={!!checked[it.id]} onChange={(e) => { const v = e.target.checked; setChecked((p) => ({ ...p, [it.id]: v })); setManualChecked((p) => ({ ...p, [it.id]: true })); }} />
          </label>
          {it.expired && <ExpiredImage width={88} height={62} />}
          {img && (
            <a href={img} target="_blank" rel="noreferrer" className="shrink-0 relative" onClick={(e) => openImage(e, img, `${it.property_name}${it.room_no ? `_${it.room_no}` : ""}.jpg`)}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={img} alt="" loading="lazy" decoding="async" className="rounded-md object-cover" style={{ width: 88, height: 62, border: "1px solid #e0e0e0", background: "#fff" }} />
              {it.trim_image_url && <span className="absolute -top-1 -left-1 text-[9px] font-bold px-1 rounded" style={{ background: "#6a1b9a", color: "#fff" }}>📄 送る資料</span>}
            </a>
          )}
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1 flex-wrap leading-none mb-0.5">
              <span className="text-[9px] font-bold px-1 py-[2px] rounded" style={site === "itandi" ? { background: "#fff3e0", color: "#e65100" } : { background: "#e3f2fd", color: "#1565C0" }}>{siteLabel(site)}</span>
              <span className="text-[10px] text-[#8d6e63] font-bold">【{it.rank}】</span>
              {/* 2026-09-27 竹内「ピンポイント検索で行ったか広げて検索を行ったかもちゃんと分かるようにする」 */}
              <SearchModeChip mode={it.search_mode} />
              {isBest && (bestIsGlobal
                ? <span className="text-[10px] font-bold whitespace-nowrap px-1 rounded" style={{ color: "#fff", background: "#f9a825" }}>👑 一番オススメ</span>
                : <span className="text-[10px] font-bold whitespace-nowrap px-1 rounded" style={{ color: "#78909c", background: "#eceff1" }}>この回で一番</span>)}
              {!isBest && it.recommended > 0 && <span className="text-[10px] whitespace-nowrap" style={{ color: "#bf8f00" }} title="DeepSeek が選んだ候補（点が並んだ時の順番に使う）">🌟 候補</span>}
              {imgChip && <span className="text-[10px] font-bold whitespace-nowrap px-1 py-[1px] rounded" style={IMAGE_CHIP_STYLE[imgChip.kind]}
                title={imgChip.kind === "scored" ? (imgChip.bonus != null ? `判定の点に足した画像の点（判定に入っている希望${imgChip.covered ? ` ${imgChip.covered}件` : ""}は二重に数えない・○ +3／必須 +5・× −5／必須 −10・${IMAGE_BONUS_MIN}〜+${IMAGE_BONUS_MAX}）。画像で分析 ${imgChip.match}点。内訳は「詳細 ▾」` : `画像で分析 ${imgChip.match}点（古い形で判定の点には足していない）`) : imgChip.kind === "needs_check" ? "物件と資料が一致しない（点は出さない）" : imgChip.kind === "waiting" ? "まだ画像で分析していません（下の「🔍 画像で分析」）" : "資料から読めず点が付かなかった"}>{imgChip.text}</span>}
              {/* 2026-09-27 竹内「ピックアップや物件オススメで送った物件は、送ったのが分かるバッジ」: どの AIX で・いつ（両方なら両方）。出所は sent_properties（pickup-sent-badge.ts） */}
              {talkMentioned.has(talkNameKey(it.property_name)) && <button type="button" onClick={(e) => { stop(e); setTalkFocus({ key: talkNameKey(it.property_name), n: Date.now() }); if (!desk) setMobileTalk(true); }} title="この物件が LINE のトークで最後に出た所へ" className="text-[10px] font-bold whitespace-nowrap px-1.5 py-[2px] rounded-full" style={{ background: "#fff8e1", color: "#e65100", border: "1px solid #ffcc80" }}>💬 トークで話題</button>}
              {sentBadges.map((sb) => <span key={sb.kind} className="text-[10px] font-bold whitespace-nowrap px-1.5 py-[2px] rounded-full" style={{ background: sb.bg, color: sb.color, border: `1px solid ${sb.border}` }}>{sb.label}</span>)}
              {/* 2026-12-16 作業員W4（KB ad4efacc 案3）: 送付済み（送った印の札が無い時だけ・別の回で同じ部屋）と NG 条件の理由（保存済みの判定・LLM なし） */}
              {warn.sent && sentBadges.length === 0 && <span className="text-[10px] font-bold whitespace-nowrap px-1.5 py-[2px] rounded-full" style={{ background: "#eceff1", color: "#455a64", border: "1px solid #b0bec5" }} title="このお客様に同じ部屋（建物名＋号室）を送付済み">✓ 送付済み</span>}
              {warn.ng.length > 0 && <span className="text-[10px] font-bold px-1.5 py-[2px] rounded-full" style={{ background: "#ffebee", color: "#b71c1c", border: "1px solid #ef9a9a" }} title="お客様の NG 条件に当たる理由（保存済みの判定）">⚠ NG: {warn.ng.join("・")}{warn.ngMore ? ` ほか${warn.ngMore}` : ""}</span>}
              {it.status === "skipped" && <span className="text-[10px] text-[#90a4ae]">見送り</span>}
              {/* 2026-09-27 案A: 条件の違う回が混ざった時だけ、メモの条件で判定した物件に印（点の物差しが違う） */}
              {roundOverrideNote(b.items)?.mixed && overrideJudgeLine(it.search_override) && <span className="text-[9px] font-bold whitespace-nowrap px-1 rounded" style={{ background: "#ede7f6", color: "#4527a0" }}>📝 メモの条件で判定</span>}
            </div>
            {/* パソコンは図面の横・スマホは図面の下の全幅（360px でも物件名が1〜2行に収まる） */}
            <div className="hidden md:block">{nameBlock}</div>
          </div>
          {/* 点数の丸い札（リアプロの「○75点」） */}
          <div className="shrink-0 flex h-[46px] w-[46px] flex-col items-center justify-center rounded-full leading-none" style={{ border: `2px solid ${ms.color}`, background: ms.bg, color: ms.color }}
            title={total != null && bonus ? `合計 ${total}点＝判定 ${cv.mark.score}点＋画像 ${signedPoints(bonus.points)}点（並び・👑 はこの合計）` : cv.mark.label}>
            <span className="text-[13px] font-bold">{cv.mark.symbol}</span>
            <span className="text-[11px] font-bold tabular-nums mt-0.5">{total != null ? `${total}点` : cv.mark.score != null ? `${cv.mark.score}点` : "－"}</span>
            {total != null && bonus && <span className="text-[8px] tabular-nums mt-0.5 opacity-80">{cv.mark.score}{signedPoints(bonus.points)}</span>}
          </div>
        </div>
        <div className="md:hidden px-2 pb-2 -mt-0.5" style={{ background: crown ? "#fff8e1" : "#fffdfb" }}>{nameBlock}</div>
        {/* 部屋の段（茶色の見出し帯・値の段）。2026-09-25 竹内「カードの項目もお客さんの理想の条件に合わせて表示する。AD。各項目の点数」:
            お客様が書いた条件の項目が先（茶色の見出し）→ 全部合う → AD → 書いていない条件 → 事実。項目ごとに点（＋20）と「初期費用を抑えたい・一致」。
            合う＝緑・合わない＝赤・要確認＝灰。スマホは3列の格子で横に流れない・パソコンは6列 */}
        <div className="grid grid-cols-3 md:grid-cols-6 gap-px" style={{ background: "#d7ccc8", borderTop: "1px solid #d7ccc8" }}>
          {cv.cells.map((c0) => {
            // 2026-09-27 画像を足した時、点数のマスは「判定の点」（丸い札の合計と見分ける）
            const c = c0.key === "score" && total != null ? { ...c0, head: "判定の点" } : c0;
            const tone = c.tone ? CELL_TONE[c.tone] : null;
            return (
              <div key={c.key} className="flex min-w-0 flex-col" style={{ background: tone?.bg ?? "#fff" }} title={c.codes?.length ? c.codes.join(" ") : undefined}>
                <div className="px-0.5 py-[3px] text-center text-[9px] font-bold leading-none text-white whitespace-nowrap overflow-hidden text-ellipsis" style={{ background: c.written ? "#8d6e63" : c.key === "score" ? "#6d4c41" : "#bcaaa4" }}>{c.written ? "★" : ""}{c.head}</div>
                <div className="flex flex-1 flex-col items-center justify-center px-1 py-1 text-center leading-tight">
                  <span className="text-[11px] font-bold break-all" style={{ color: c.key === "score" ? ms.color : c.value === "－" ? "#bcaaa4" : "#3e2723" }}>{c.value}</span>
                  {c.sub != null && <span className="text-[10px] break-all" style={{ color: c.sub === "－" ? "#bcaaa4" : "#6d4c41" }}>{c.sub}</span>}
                  {c.points != null && (
                    <span className="text-[10px] font-bold tabular-nums leading-tight" style={{ color: tone?.pts ?? "#5d4037" }}>
                      {c.points > 0 ? `+${c.points}` : c.points < 0 ? `−${Math.abs(c.points)}` : "±0"}
                    </span>
                  )}
                  {c.note && <span className="text-[9px] leading-tight break-all" style={{ color: tone?.pts ?? "#8d6e63" }}>{c.note}</span>}
                </div>
              </div>
            );
          })}
        </div>
        {/* 畳んだ時の1行と「詳細 ▾」 */}
        <div className="flex items-center gap-2 px-2 py-1.5" style={{ borderTop: "1px solid #efebe9" }}>
          <div className="flex-1 min-w-0 text-[10px] font-bold leading-snug break-words" style={{ color: hl ? HEADLINE_COLOR[hl.tone] : "#bcaaa4" }}>
            {hl ? hl.text : "理由の記録なし"}
          </div>
          {/* 2026-10-06 竹内「AIXツール 物件ごとに見積書作成のボタン」: この行のお部屋で見積書作成を開く（PickupEstimateButton） */}
          <PickupEstimateButton conversationId={b.conversation_id ?? open?.conversation_id ?? null} pickupId={it.id} onGo={leaveTo} />
          {/* 2026-12-16 作業員W4（竹内さん「カードそれぞれに単体でおくることができるように 物件オススメのボタン」KB ad4efacc）:
              この1件だけを今の送る道（sendViaAix の only＝👑 の1件送りと同じ・審査中/商談中/AD1未満/送付済み/アカウントの確かめ→AIX【物件オススメ】）で。押した時に1回確かめる */}
          {open && (it.status === "pending" || it.status === "sent") && !it.expired && (
            <button type="button" disabled={!!busy} onClick={(e) => { stop(e); if (!window.confirm(singleRecommendConfirm(nameWithRoom(cv.name || it.property_name, room), warn))) return; void sendViaAix(open, b, [it]); }}
              title="この物件1件だけを AIX【物件オススメ】で送る（トーク画面の AIX に資料をセットして開く）"
              className="shrink-0 rounded-full px-2.5 py-1 font-bold leading-none disabled:opacity-50" style={{ background: "#fff3e0", color: "#e65100", border: "1px solid #ffb74d", fontSize: 11 }}>物件オススメ</button>
          )}
          <button type="button" onClick={(e) => { stop(e); setOpenCard((p) => ({ ...p, [it.id]: !p[it.id] })); }} aria-expanded={opened}
            className="shrink-0 rounded-full px-2.5 py-1 font-bold leading-none" style={{ background: "#efebe9", color: "#5d4037", fontSize: 11 /* globals.css の button { font: inherit } が text-[11px] に勝つため */ }}>{opened ? "詳細 ▴" : "詳細 ▾"}</button>
        </div>
        {opened && (
          <div className="px-2 pb-2 pt-1" style={{ background: "#fafafa", borderTop: "1px dashed #d7ccc8" }}>
            <ReasonChips it={it} open={openBreakdown[it.id] ?? true} onToggle={() => setOpenBreakdown((p) => ({ ...p, [it.id]: !(p[it.id] ?? true) }))} />
            <EquipmentLine eq={it.equipment} />
            <TermsLine t={it.terms} />
            {it.location?.line && (
              <div className="text-[10px] mt-1 break-words" style={{ color: it.location.area?.code === "AREA_EXCLUDED" ? "#c62828" : it.location.area?.code === "AREA_FAR" ? "#ef6c00" : "#37474f" }}>{it.location.line}</div>
            )}
            {it.image_lines && it.image_lines.length > 0 && (
              <div className="text-[10px] mt-1 break-words" style={{ color: "#37474f" }}>📷 {it.image_lines.slice(0, 8).join("／")}</div>
            )}
            {/* 2026-09-27 竹内「画像で分析の部分も上の部分にまとめる」: 旧「🔍 画像で分析しました」の吹き出しの中身（読み取り・希望1つずつの ◎×？・要確認の理由）をカードの詳細に */}
            {a && (() => {
              const needCheck = a.review?.status === "要確認";
              const TYPE_JA: Record<string, string> = { realpro: "リアプロ", itandi: "itandi", unknown: "型不明" };
              const CROP_JA: Record<string, string> = { floor: "間取り図を切り出し", image_area: "画像の範囲を切り出し", page: "1ページ全体" };
              const SRC_JA: Record<string, string> = { read: "今回読んだ", saved_row: "保存した読み取り", saved_unit: "保存した読み取り（同じ部屋）", saved_fp: "保存した読み取り（同じ図）", none: "文字層だけ" };
              const sheetNote = a.sheet ? [TYPE_JA[a.sheet.type ?? ""] ?? a.sheet.type, a.sheet.crop_mode ? CROP_JA[a.sheet.crop_mode] ?? a.sheet.crop_mode : null, a.sheet.source ? SRC_JA[a.sheet.source] ?? a.sheet.source : null].filter(Boolean).join("・") : "";
              const wantList = Array.isArray(a.wants) ? a.wants : [];
              const MARK: Record<string, string> = { ok: "◎", ng: "×", unknown: "？" };
              return (
                <div className="text-[10px] mt-1 leading-relaxed" style={{ color: "#37474f" }}>
                  <div className="font-bold" style={{ color: needCheck ? "#e65100" : "#00695c" }}>{imgChip?.text ?? "🔍 画像で分析"}（水回り・キッチン・リビングと洋室・収納）</div>
                  {needCheck && (a.review?.reasons ?? []).length > 0 && (
                    <div className="leading-snug" style={{ color: "#e65100" }}>{(a.review?.reasons ?? []).slice(0, 3).map((x, k) => <div key={k}>・{x}</div>)}<div style={{ color: "#90a4ae" }}>（点は出しません。資料が正しい物件か確かめてください）</div></div>
                  )}
                  {sheetNote && <div className="text-[9px]" style={{ color: "#b0bec5" }}>📐 {sheetNote}{a.sheet?.crop_reason ? `（${a.sheet.crop_reason}）` : ""}</div>}
                  {a.water && <div>🚿 水回り: {a.water}</div>}
                  {a.kitchen && <div>🍳 キッチン: {a.kitchen}</div>}
                  {a.layout && <div>🛋️ リビングと洋室: {a.layout}</div>}
                  {a.storage && <div>🧥 収納: {a.storage}</div>}
                  {a.good && a.good.length > 0 && <div style={{ color: "#2e7d32" }}>◎ {a.good.join("／")}</div>}
                  {a.concern && a.concern.length > 0 && <div style={{ color: "#c62828" }}>△ {a.concern.join("／")}</div>}
                  {/* 希望1つずつの判定（出どころ＝条件欄・会話・訴求） */}
                  {wantList.length > 0 && a.checks && a.checks.length > 0 && (
                    <div className="mt-1 pt-1 flex flex-col gap-0.5" style={{ borderTop: "1px dashed #cfd8dc" }}>
                      {wantList.map((w) => {
                        const c = a.checks!.find((x) => x.id === w.id);
                        const r = c?.result ?? "unknown";
                        return (
                          <div key={w.id} className="leading-snug" style={{ color: r === "ok" ? "#2e7d32" : r === "ng" ? "#c62828" : "#90a4ae" }}>
                            {MARK[r] ?? "？"} <span className="font-bold">{w.text}</span>
                            <span className="ml-1 text-[9px]" style={{ color: "#90a4ae" }}>（{w.source}{w.ng ? "・NG" : ""}{w.must ? "・必須" : ""}）</span>
                            {c?.why && r !== "unknown" && <span className="ml-1" style={{ color: "#607d8b" }}>— {c.why}</span>}
                            {/* 2026-09-27 竹内「ここは合わせる」: 判定の点に足した点／判定に入っている希望（二重に数えない） */}
                            {(() => { const l = bonusLines.get(w.id); if (!l || l.result === "unknown") return null;
                              return l.covered
                                ? <span className="ml-1 text-[9px]" style={{ color: "#90a4ae" }}>（判定に入っている・足さない）</span>
                                : <span className="ml-1 text-[9px] font-bold tabular-nums">{signedPoints(l.points)}</span>; })()}
                          </div>
                        );
                      })}
                      {bonus && <div className="text-[9px] mt-0.5" style={{ color: "#607d8b" }}>判定の点に足した画像の点: {signedPoints(bonus.points)}{bonus.raw !== bonus.points ? `（${signedPoints(bonus.raw)} を ${IMAGE_BONUS_MIN}〜+${IMAGE_BONUS_MAX} に）` : ""}{bonus.covered ? `・判定に入っている希望 ${bonus.covered}件は二重に数えない` : ""}</div>}
                    </div>
                  )}
                </div>
              );
            })()}
            <div className="flex gap-3 flex-wrap mt-1.5">
              {it.pdf_blob_url && <a href={it.pdf_blob_url} target="_blank" rel="noreferrer" className="text-[11px] font-bold" style={{ color: "#1565C0" }}>📄 資料を見る{!it.pdf_has_text ? "（文字層なし）" : ""}</a>}
              {/* 偶数ページ＝元付業者の資料（AD の記載・ブレインが読んだ側）。お客様には送らない・見るだけ（保存を出さない） */}
              {it.agent_image_url && <a href={it.agent_image_url} target="_blank" rel="noreferrer" className="text-[11px] font-bold" style={{ color: "#6a1b9a" }}
                onClick={(e) => openImage(e, it.agent_image_url, `${it.property_name}_元付.png`, { noSave: true })}>🏢 元付の資料（見るだけ）</a>}
            </div>
          </div>
        )}
      </div>
    );
  };
  const TIME = "mb-0.5 shrink-0 text-[10px] leading-none text-[#667781]";
  const detailView = open ? (() => {
    const bubbles = buildBubbles(open);
    // 2026-09-24 竹内「画像で分析が推奨される条件のお客さん（WIC 等）は画像読み取りを推奨なので、画像読み取りボタンをだす」:
    //   判定は詳細 API の image_need（条件欄 or 分析済みの希望から決定論・DeepSeek は呼ばない）。
    //   none でもボタンは消さない（スタッフのメモで希望を足すことがある）→ 灰色で小さく
    const needRecommended = open.image_need?.level === "recommended";
    const needNone = open.image_need?.level === "none";
    const needLabels = (open.image_need?.labels ?? []).join("・");
    const lineHref = open.conversation_id ? `/?conv=${encodeURIComponent(open.conversation_id)}` : null;
    let lastDay = "";
    return (
      <div className="flex flex-col h-full min-h-0 bg-[linear-gradient(180deg,#e8f4fd_0%,#f0f8ff_50%,#f8fbff_100%)] md:bg-none md:bg-[#eef3f7]">
        {/* スマホのヘッダー（LINE と同じ: 左 ‹・中央に名前とアカウント・右に札） */}
        <div className="md:hidden shrink-0 border-b border-[#e9edef] px-3 pb-3 pt-[max(14px,env(safe-area-inset-top))] backdrop-blur-md" style={{ background: "rgba(218,238,253,0.88)" }}>
          <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1.5">
            <button onClick={closeDetail} aria-label="一覧に戻る" className="flex items-center gap-1.5 shrink-0 justify-self-start">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#111b21" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6" /></svg>
              {open.pending > 0 && <span className="flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#06C755] px-1 text-[11px] font-bold text-white leading-none">{open.pending}</span>}
            </button>
            <div className="flex min-w-0 max-w-[52vw] flex-col items-center justify-center">
              <span className="block w-full truncate text-[15px] font-semibold text-[#111b21] text-center leading-tight">{open.customer_name ?? "（名前なし）"}</span>
              <span className="text-[8px] text-[#999] leading-none mt-0.5">{accountLabel(open.line?.account)}{open.conversation_id ? "" : "・LINE 未紐付け"}</span>
            </div>
            <div className="flex shrink-0 items-center justify-self-end gap-0.5">
              {open.conversation_id && <button onClick={() => setMobileTalk(true)} className="whitespace-nowrap rounded-full border px-1 py-[2px] text-[9px] font-bold leading-none border-[#90caf9] bg-[#e3f2fd] text-[#0d47a1]">💬 トーク</button>}
              {lineHref && <a href={lineHref} onClick={(e) => { if (historyPushedRef.current) { e.preventDefault(); leaveTo(lineHref); } }} className="whitespace-nowrap rounded-full border px-1 py-[2px] text-[9px] font-bold leading-none bg-[#06C755] border-[#06C755] text-white">LINE</a>}
              <button onClick={() => { void load(); setTalkRefresh((x) => x + 1); }} className="whitespace-nowrap rounded-full border px-1 py-[2px] text-[9px] font-bold leading-none border-[#d1d7db] bg-white text-[#8696a0]">{detailLoading ? "…" : "更新"}</button>
            </div>
          </div>
        </div>
        {/* パソコンのヘッダー（今のまま） */}
        <div className="hidden md:flex items-center gap-2 px-3 py-2 bg-white shrink-0" style={{ borderBottom: "1px solid #e0e0e0" }}>
          {open.line?.profile_image_url
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={open.line.profile_image_url} alt="" loading="lazy" className="h-9 w-9 rounded-full object-cover shrink-0" />
            : <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#d9fdd3] text-sm font-bold text-[#0f8f44] shrink-0">{getInitial(open.customer_name)}</div>}
          <div className="flex-1 min-w-0">
            <div className="font-bold text-sm truncate">{open.customer_name ?? "（名前なし）"}さん</div>
            <div className="text-[10px] text-[#78909c]">{open.conversation_id ? "LINE 紐付け済み" : "LINE 未紐付け（送れません）"}</div>
          </div>
          {lineHref && <a href={lineHref} className="text-xs text-[#06C755] font-bold">LINE を開く</a>}
          <button onClick={() => { void load(); setTalkRefresh((x) => x + 1); }} className="text-xs text-[#1565C0] font-bold">{detailLoading ? "…" : "更新"}</button>
        </div>
        {/* 2026-09-30 竹内「ここにも分かりやすいようにお客さんの条件を入れておく。スタッフが見れるのと、AIXツールの画面を監視するようになった際も分かりやすい」:
            ヘッダーのすぐ下（スクロールの外＝いつでも見える）に物件探しの条件。畳んで2〜3行・タップで全部。今回だけの一時調整は一番新しい回の印（紫） */}
        <PickupConditionsBar conditions={open.customer_conditions ?? null} pcid={open.property_customer_id}
          overrideLabel={latestOverrideLabel(open.batches.length ? open.batches[open.batches.length - 1].items : [])}
          summary={open.condition_summary ?? null} onEdit={onEditConditions} />
        <SendbackRoomsBar key={open.conversation_id ?? "none"} conversationId={open.conversation_id} onIds={setSendbackIds} onGo={leaveTo} />
        {msg && <div className="mx-3 mt-2 text-xs px-3 py-2 rounded-lg shrink-0" style={{ background: "#e3f2fd", color: "#0d47a1" }}>{msg}</div>}
        <div ref={scrollBoxRef} className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 py-4 md:py-3">
          <div className="mx-auto flex w-full max-w-4xl flex-col gap-3.5">
          {open.has_more_batches && (
            <button onClick={loadMoreBatches} disabled={detailLoading} className="self-center text-[11px] font-bold px-3 py-1 rounded-full bg-white" style={{ color: "#1565C0", border: "1px solid #cfd8dc" }}>
              {detailLoading ? "読み込み中…" : "▲ もっと前のピックアップを見る"}
            </button>
          )}
          {bubbles.map((bb, i) => {
            const day = dayLabel(bb.at);
            const divider = day !== lastDay ? (
              <div key={`d${i}`} className="flex items-center gap-3 py-2">
                <div className="h-px flex-1 bg-[#e9edef]" />
                <span className="rounded-full bg-[#e9edef] px-3 py-1 text-[11px] text-[#8696a0]">{day}</span>
                <div className="h-px flex-1 bg-[#e9edef]" />
              </div>
            ) : null;
            lastDay = day;
            let row: React.ReactNode;
            if (bb.kind === "brain") row = (
            <div key={`b${i}`} className="flex items-end gap-1.5" data-batch-ids={bb.batch.batch_id}>
              <Icon bg="#1565C0">🧠</Icon>
              {/* 2026-09-25 物件カードに幅を使う（スマホ 360〜420px で表が3列に収まるよう、吹き出しは残りの幅いっぱい） */}
              <div className={`${LEFT_BUBBLE} flex-1 !max-w-full md:!max-w-[92%]`}>
                {/* 2026-09-24 竹内「ブレインモードで売上サポに送った日時も出るようにする」
                    2026-09-25 竹内「まとめられていない」: 短い間に届いた回（リアプロ・itandi）は1つにまとめ、サイトごとの件数と届いた時刻の幅を出す */}
                <div className="text-xs font-bold mb-0.5">ピックアップ {bb.batch.items.length}件（{roundSiteSummary(bb.batch.parts ?? [bb.batch])}）を確認しました</div>
                <div className="text-[10px] text-[#78909c] mb-1">
                  🧠 ブレインモードで {fmtDateTime(bb.batch.created_at)}{bb.batch.last_at && bb.batch.last_at.slice(0, 16) !== bb.batch.created_at.slice(0, 16) ? `〜${hm(bb.batch.last_at)}` : ""} に届きました
                  {(bb.batch.parts?.length ?? 1) > 1 ? `（${bb.batch.parts!.length}回分をまとめて表示）` : ""}
                </div>
                {/* 2026-09-25 検索の点検: この回に当たる検索（サイトごとに一番近い1回）の見出し。点検していない回（ブレイン OFF・古い版）は出さない */}
                {pickAuditForRound(auditRuns, { sites: (bb.batch.parts ?? [bb.batch]).map((x) => x.site), from: bb.batch.created_at, to: bb.batch.last_at ?? null })
                  .filter((a) => a.headline).map((a) => (
                    <div key={a.run_id} className="text-[10px] mb-1 px-2 py-0.5 rounded-lg leading-snug"
                      style={a.severity === "bad" ? { background: "#ffebee", color: "#c62828" } : a.severity === "warn" ? { background: "#fff8e1", color: "#8d6e00" } : { background: "#e8f5e9", color: "#2e7d32" }}
                      title="AIXツール上の「🔍 検索の点検」で原因ごとに見られます">
                      🔍 {siteLabel(a.site)}: {a.headline}
                    </div>
                  ))}
                {verdictCounts(bb.batch.items) && <div className="text-[11px] font-bold mb-1.5" style={{ color: "#5d4037" }}>{verdictCounts(bb.batch.items)}</div>}
                {/* 2026-09-27 竹内「検索結果はピンポイント検索で行ったか広げて検索を行ったかもちゃんと分かるようにする（ブレインモードの場合）」:
                    回（まとめ）の検索の種類。両方ある時は件数を並べ、カードの印（🎯／🔎）で見分ける */}
                {(() => {
                  const m = roundSearchModeLine(bb.batch.items);
                  if (!m) return null;
                  return <div className="text-[11px] font-bold mb-1.5 px-2 py-1 rounded-lg leading-snug" style={m.mixed ? { background: "#fffde7", color: "#6d4c41" } : m.pinpoint ? { background: "#e8f5e9", color: "#1b5e20" } : { background: "#fff3e0", color: "#e65100" }}>
                    {m.line}{m.mixed ? "（ピンポイントの物件は +10点・カードの印で見分けます）" : m.pinpoint ? "（条件ぴったりの検索・+10点）" : "（家賃・エリア・広さを少し広げた検索）"}</div>;
                })()}
                {/* 2026-09-27 竹内「案Aでおこなう」: メモの上書き（大正駅だけ・1LDK）で検索した回は、判定もその条件（登録の条件と違う点が付く理由） */}
                {(() => {
                  const n = roundOverrideNote(bb.batch.items);
                  if (!n) return null;
                  return <div className="text-[11px] font-bold mb-1.5 px-2 py-1 rounded-lg leading-snug break-words" style={{ background: "#ede7f6", color: "#4527a0" }}>
                    📝 {n.line}{n.mixed ? "（登録の条件で判定した回と混ざっています・👑 は一番新しい回の条件の物件から選びます）" : ""}</div>;
                })()}
                {/* 2026-09-24 竹内「画像で分析が推奨される条件のお客さん（WIC 等）は画像読み取りを推奨」 */}
                {needRecommended && (
                  <div className="text-[11px] font-bold mb-1.5 px-2 py-1 rounded-lg" style={{ background: "#e0f2f1", color: "#00695c" }}>🔍 画像で確かめたい希望: {needLabels}</div>
                )}
                {/* 2026-09-25 竹内「売上サポに送られたら、条件指定あれば間取り図とか設備も自動的に読み取る」: 届いた時に自動で読んだ件数
                    2026-09-27 竹内「画像で分析の部分も上の部分にまとめる」: 画像で分析の件数（分析待ち・要確認）をこの1行に。点・内訳は各カード */}
                {(() => {
                  const line = roundImageLine(bb.batch.items as Parameters<typeof roundImageLine>[0]);
                  const autos = bb.batch.items.filter((x) => (x.image_analysis as { auto?: unknown } | null)?.auto);
                  if (!line && !autos.length) return null;
                  const lab = autos.length ? ((autos[0].image_analysis as { auto?: { labels?: string[] } }).auto?.labels ?? []).join("・") : "";
                  return <div className="text-[11px] font-bold mb-1.5 px-2 py-1 rounded-lg" style={{ background: "#e0f2f1", color: "#00695c" }}>
                    {line ?? "🔍 画像で分析"}{autos.length ? `・自動で読みました ${autos.length}件${lab ? `（推奨: ${lab}）` : ""}` : ""}</div>;
                })()}
                {/* 2026-09-25 竹内「文章の部分も要約できるように」: 条件の要約と、資料で照らせない条件（スタッフ向け）。
                    2026-09-30 会話の一番上の「🔎 お客様の条件」（PickupConditionsBar）を開いた中へ移した（回ごとに同じ物を畳んで繰り返さない） */}
                {(() => {
                  // 2026-09-24 竹内「並び順は物件オススメが一番上でスコアリング順にする」
                  // 2026-09-25 竹内「お客さんにベストな物件が一番オススメ」（野口さんの回: 162点に🌟★・164点に🌟）:
                  //   一番オススメ（👑）は点の1位（画像で分析が要るお客様は画像の点）＝全体の 👑 と同じ決まり。並びは 👑 → 点の高い順（同点は🌟）
                  const at = new Map((bb.batch.parts ?? [bb.batch]).map((x) => [x.batch_id, x.created_at] as const));
                  const rb = roundBestId(bb.batch.items.map((x) => ({ ...x, batch_id: x.batch_id ?? bb.batch.batch_id, created_at: at.get(x.batch_id ?? "") ?? bb.batch.created_at })), bestBasisFor(open.image_need), open.best?.id ?? null, open.star_rank_mode ?? undefined, open.star_situation ?? null);
                  const bi = rb != null ? bb.batch.items.find((x) => x.id === rb) ?? null : null;
                  const basisImage = bestBasisFor(open.image_need) === "image" && typeof (bi?.image_analysis as { match?: unknown } | null)?.match === "number";
                  // 全体の 👑（open.best）がこの回に無い時は、この回の一番は「この回で一番」（👑 は全体で1つ）
                  const rbGlobal = !open.best || open.best.id === rb;
                  // 2026-09-27 竹内「画像で分析の部分も上の部分にまとめる。まとめたうえで結果をだす」: 画像で分析もこの回のカードに入れ、
                  //   👑 と並びは 判定の点 → 同じ点なら画像で分析の点 → 🌟 の1本（pickup-best.compareOverall）。分析待ちがあれば一言
                  const showWaiting = open.image_need?.level === "recommended" || bb.batch.items.some((x) => !!x.image_analysis);
                  const waiting = bb.batch.items.filter((x) => x.status === "pending" && !x.image_analysis).length;
                  return (
                    <>
                      {bi && <div className="text-[11px] font-bold mb-1.5 px-2 py-1 rounded-lg" style={rbGlobal ? { background: "#fff8e1", color: "#8d6e00" } : { background: "#f5f5f5", color: "#78909c" }}>
                        {rbGlobal ? "👑 一番オススメ" : "この回で一番（全体の👑は別の回）"}: 【{bi.rank}】{itemTitle(bi)}（{basisImage ? `画像の点 ${(bi.image_analysis as { match: number }).match}点` : pointsLabel(bi.score, bi.image_analysis as Parameters<typeof pointsLabel>[1], bi.reason_codes ?? null)}）
                        <div className="text-[10px] font-normal mt-0.5" style={{ color: "#8d6e63" }}>
                          並び: 合計（判定の点＋画像の点）→ 同じ点なら判定の点 → 🌟{showWaiting && waiting > 0 ? `（画像の分析待ち ${waiting}件は判定の点だけで並べています・分析すると順位が変わることがあります）` : ""}</div>
                      </div>}
                      <div className="flex flex-col gap-2.5">
                        {sortForReview(bb.batch.items, rb).map((it) => renderCard(it, bb.batch, rb, rbGlobal, showWaiting))}
                      </div>
                    </>
                  );
                })()}
                {/* 2026-09-25 竹内「保存期間が終了しましたと出る感じで（実際の LINE のように）」: 切れた回は理由を1行・切れる前 12時間は残りを小さく */}
                {batchExpired(bb.batch)
                  ? <div className="text-[10px] mt-1.5 px-2 py-1 rounded-lg leading-snug" style={{ background: "#eceff1", color: "#78909c" }}>🔒 {PICKUP_EXPIRED_ACTION_NOTE}</div>
                  : (() => { const w = bb.batch.items.find((x) => x.expiry_warn); return w ? <div className="text-[10px] mt-1 text-[#ef6c00]">⏳ あと{w.expiry_hours_left}時間で画像・資料の保存期間が終了します（届いてから3日）</div> : null; })()}
                {bb.batch.items.some((it) => it.status === "pending") && (
                  <div className="flex flex-col gap-2 mt-2">
                    {/* 推奨のお客様: 画像で分析を先頭・全幅・濃い色で（ラベルに確かめたい希望） */}
                    {needRecommended && (
                      <button disabled={!!busy || batchExpired(bb.batch)} onClick={() => void analyze(bb.batch)}
                        title="お客様の希望に、間取り図で確かめるのが確実な物（WIC・キッチン・水回り・部屋の配置）があります"
                        className="w-full px-3 py-2.5 rounded-lg text-xs font-bold text-white" style={{ background: "#00796b", opacity: busy || batchExpired(bb.batch) ? 0.4 : 1 }}>
                        {busy === `analyze:${bb.batch.batch_id}` ? "🔍 分析中…" : `🔍 画像で分析（推奨: ${needLabels}）`}
                      </button>
                    )}
                    <div className="flex gap-2">
                      {/* 2026-09-24 竹内「画像トリミングボタンを画像保存にして、押したら選択しているのが一括で携帯に保存される形にする」 */}
                      <button disabled={!!busy || batchExpired(bb.batch)} onClick={() => void saveImages(bb.batch)}
                        title="選んだ物件の資料画像（PDF 1ページ目・弊社帯替え）をまとめて保存する（元付業者の資料は保存しない）"
                        className="flex-1 px-3 py-2 rounded-lg text-xs font-bold" style={{ background: "#f3e5f5", color: "#6a1b9a", opacity: busy || batchExpired(bb.batch) ? 0.4 : 1 }}>
                        {busy === `trim:${bb.batch.batch_id}` || busy === `save:${bb.batch.batch_id}` ? "💾 …" : "💾 画像保存"}
                      </button>
                      {!needRecommended && (
                        <button disabled={!!busy || batchExpired(bb.batch)} onClick={() => void analyze(bb.batch)}
                          title="選んだ物件の資料画像を DeepSeek が読み、水回り・キッチン・リビングと洋室の位置関係・収納をお客様の希望に照らして判断"
                          className={`flex-1 px-3 py-2 rounded-lg font-bold ${needNone ? "text-[10px]" : "text-xs"}`}
                          style={needNone ? { background: "#f5f5f5", color: "#9e9e9e", opacity: busy || batchExpired(bb.batch) ? 0.4 : 1 } : { background: "#e0f2f1", color: "#00695c", opacity: busy || batchExpired(bb.batch) ? 0.4 : 1 }}>
                          {busy === `analyze:${bb.batch.batch_id}` ? "🔍 分析中…" : needNone ? "🔍 画像で分析（画像で確かめる希望なし）" : "🔍 画像で分析"}
                        </button>
                      )}
                    </div>
                    {/* 2026-09-27 竹内「物件ピックアップの場合、質の高い10件のボタン、3件ではない10件で行う」
                        ＋「質の高い物件は NG 条件の物件が入ってたら10件にならなくても入れない」: 未送信・NG／保留なし・合計の高い順に10件まで（pickQualityTop）。
                        選んだ物件はこの下の「AIX物件ピックアップ」でそのまま AIX に渡る（pickup-aix-handoff・10件まで） */}
                    {(() => {
                      const bid = open.best && bb.batch.items.some((x) => x.id === open.best?.id) ? open.best.id : null;
                      // 2026-09-28 新規のお客様の回（まだ物件をお送りしていない）は AD の高い物件を優先・審査中/商談中は選ばない
                      const q = pickQualityTop(bb.batch.items, bid, PICKUP_AIX_MAX, { firstProposal: isFirstProposalRound(bb.batch.created_at, open.first_proposal_sent_at), sentBefore: sentBeforeIds(bb.batch.items, open.sent_room_history ?? open.sent_history ?? null), staleSinceLastSend: isStaleForAdUnder1(bb.batch.created_at, open.last_proposal_sent_at) });
                      const sel = bb.batch.items.filter((it) => checked[it.id] && isPickupCheckable(it.status)).length;
                      return (
                        // 2026-10-06 ⑰ 竹内さんのスクショ（あかりさん）: 文の列が1文字ずつ縦に潰れていた＝flex の子の最小幅が1文字（日本語は1字ごとに折れる）。
                        //   文に最小幅を持たせ、狭い時はボタンを次の行へ回す（flex-wrap）
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[10px] text-[#607d8b] leading-snug flex-1 min-w-[10rem]">{sel}件を選択中{q.ngExcluded ? `・NG 条件・保留の物件 ${q.ngExcluded}件は選びません` : ""}{q.dealExcluded ? `・審査中/商談中 ${q.dealExcluded}件は選びません` : ""}{q.firstProposal ? `・新規のお客様: AD2以上を優先${q.adExcluded ? `（AD1 など ${q.adExcluded}件を外す）` : ""}` : ""}{q.adUnder1Excluded ? `・AD1ヶ月未満 ${q.adUnder1Excluded}件は選びません` : ""}{q.adUnder1Filled ? `・AD1ヶ月未満（売上5万円以上）${q.adUnder1Filled}件を入れました（${q.adUnder1FillWhy === "stale" ? "しばらく新着を送れていないため" : "ほかに選べる物件が無いため"}）` : ""}</span>
                          <button type="button" disabled={!!busy || q.ids.length === 0 || batchExpired(bb.batch)}
                            title="未送信で NG 条件（保留・外す候補の理由）に当たらない物件を、合計（判定の点＋画像の点）の高い順に10件まで選ぶ。10件に足りなくても NG の物件では埋めない。資料の現況が審査中・商談中の部屋は選ばない。新規のお客様（まだ物件をお送りしていない）は AD2以上 → AD1.5 → （AD2以上が8件未満の時だけ）AD1 の順"
                            onClick={() => { const pick = new Set(q.ids); setChecked((p) => { const n = { ...p }; for (const it of bb.batch.items) n[it.id] = pick.has(it.id); return n; }); setMsg(qualityPickMessage(q.ids.length, q.ngExcluded, PICKUP_AIX_MAX, { dealExcluded: q.dealExcluded, adExcluded: q.adExcluded, sentExcluded: q.sentExcluded, adUnder1Excluded: q.adUnder1Excluded, adUnder1Filled: q.adUnder1Filled, adUnder1FillWhy: q.adUnder1FillWhy })); }}
                            className="shrink-0 text-[11px] font-bold px-3 py-1.5 rounded-full" style={{ background: "#ede7f6", color: "#4527a0", opacity: busy || q.ids.length === 0 || batchExpired(bb.batch) ? 0.4 : 1 }}>
                            {q.ids.length ? qualityPickLabel(q.ids.length) : "✨ 質の高い物件なし（NG 条件）"}</button>
                        </div>
                      );
                    })()}
                    <div className="flex gap-2">
                      <button disabled={!!busy || batchExpired(bb.batch)} onClick={() => void sendViaAix(open, bb.batch)}
                        title="LINE の会話画面で AIX を開き、選んだ物件の資料画像（1ページ目）をセットする（1件＝物件オススメ・2件以上＝物件ピックアップした）"
                        className="flex-1 py-2 rounded-lg text-xs font-bold text-white" style={{ background: "#7C3AED", opacity: busy || batchExpired(bb.batch) ? 0.4 : 1 }}>
                        {pickupAixSelectionLabel(planPickupAixSelection(sameDaySendRound(bb.batch, toRounds(open.batches), checked, { manual: manualChecked }).round.items, checked))}
                      </button>
                      <button disabled={!!busy} onClick={() => void act(bb.batch, "skip")}
                        className="px-3 py-2 rounded-lg text-xs font-bold" style={{ background: "#eceff1", color: "#546e7a" }}>見送り</button>
                    </div>
                  </div>
                )}
              </div>
              <span className={TIME}>{hm(bb.at)}</span>
            </div>
            );
            else if (bb.kind === "trim") row = (
            <div key={`t${i}`} className="flex items-end gap-1.5">
              <Icon bg="#6a1b9a">✂️</Icon>
              <div className={LEFT_BUBBLE}>
                <div className="text-xs font-bold mb-1">✂️ お客様に送る物件資料の画像 {bb.items.length}枚（PDF 1ページ目・弊社帯替え）</div>
                {/* 重くならないよう小さく並べ、押すと原寸（パソコンは新しいタブ・スマホはライトボックス）。画像は見えた時だけ読む（lazy） */}
                <div className="grid grid-cols-2 gap-2" style={{ maxWidth: 520 }}>
                  {sortForReview(bb.items).map((it) => {
                    const name = `${it.property_name}${it.room_no ? `_${it.room_no}` : ""}.jpg`;
                    return (
                    <div key={`ti${it.id}`} className="rounded-xl overflow-hidden" style={{ border: "1px solid #e0e0e0" }}>
                      <a href={it.trim_image_url ?? undefined} target="_blank" rel="noreferrer" onClick={(e) => openImage(e, it.trim_image_url, name)}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={it.trim_image_url ?? undefined} alt={it.property_name} loading="lazy" decoding="async" className="w-full block" style={{ aspectRatio: "1.41", objectFit: "cover", objectPosition: "top", background: "#fff" }} />
                      </a>
                      <div className="flex items-center justify-between gap-1 px-2 py-1.5" style={{ background: "#f7f9fb" }}>
                        <span className="text-[11px] font-bold truncate min-w-0">【{it.rank}】{it.property_name}{it.room_no ? ` ${canonicalRoomNo(it.room_no)}号室` : ""}</span>
                        <button onClick={() => void saveImage(it.trim_image_url as string, name)}
                          className="text-[11px] font-bold px-2 py-1 rounded-lg shrink-0" style={{ background: "#6a1b9a", color: "#fff" }}>💾 保存</button>
                      </div>
                    </div>
                    );
                  })}
                </div>
                <div className="flex items-center justify-between gap-2 mt-1.5">
                  <button disabled={!!busy} onClick={() => void saveImages(bb.batch, bb.items)}
                    className="text-[11px] font-bold px-2.5 py-1 rounded-lg" style={{ background: "#f3e5f5", color: "#6a1b9a", opacity: busy ? 0.6 : 1 }}>💾 {bb.items.length}枚まとめて保存</button>
                  <span className="text-[10px] text-[#b0bec5] text-right">「AIX物件ピックアップ／物件オススメ」はこの画像をセットします</span>
                </div>
              </div>
              <span className={TIME}>{hm(bb.at)}</span>
            </div>
            );
            else if (bb.kind === "best") {
              // 2026-09-24 竹内「1番オススメの物件全体の中で送る。今回は物件数多かったからか出ていなかった」:
              //   直近の回（6時間以内）をまたいで一番条件に合う物件を1つ。押すとその1件だけ AIX で送る
              const bst = bb.best;
              const bBatch = open.batches.find((x) => x.batch_id === bst.batch_id) ?? null;
              const bItem = bBatch?.items.find((x) => x.id === bst.id) ?? null;
              row = (
            <div key={`w${i}`} className="flex items-end gap-1.5">
              <Icon bg="#f9a825">👑</Icon>
              <div className={LEFT_BUBBLE}>
                {/* 2026-09-25 竹内「画像で分析必要なお客さんなら画像で分析の点、不要なお客さんは判定した点」: 何で決めたか（basis）と、まとめた回か直近の回かを出す */}
                {/* 2026-09-27 竹内「まとめたうえで結果をだす」: 判定の点 → 同じ点なら画像で分析の点（1本の並び）で決めた一番。物件名は号室つき・AD の札も */}
                <div className="text-xs font-bold mb-1">👑 一番オススメ（全体・{bst.from === "complete" ? "まとめた" : "直近 "}{bst.batches}回分・{bst.basis === "image" ? "画像で分析の点" : bst.star_mode === "fit" && bst.star_score != null ? "オススメの点＝合い方＋AD1.5の線＋状況・一番高い物" : "合計＝判定の点＋画像の点"}）</div>
                <div className="text-[13px] font-bold px-2 py-1.5 rounded-lg" style={{ background: "#fff8e1", color: "#e65100" }}>
                  【{bst.rank}】{nameWithRoom(bst.property_name, cardRoom(bst.room_no, bst.room_text))}（{bestPointLabel(bst)}）
                  {bst.ad_text && <div className="mt-0.5"><AdStamp text={bst.ad_text} /></div>}
                </div>
                {/* 2026-09-24 竹内「全体で一番条件に合うのところも画像表示する」: お客様に送る1ページ目（元付の資料は出さない）。押すと原寸 */}
                {(() => {
                  const bImg = (bItem ? pickSaveImageUrl(bItem) : null) ?? bst.image_url ?? null;
                  if (!bImg) return null;
                  const bName = saveImageFileName(bst, bImg);
                  return (
                    <div className="mt-1.5 rounded-xl overflow-hidden" style={{ border: "1px solid #e0e0e0", maxWidth: 360 }}>
                      <a href={bImg} target="_blank" rel="noreferrer" onClick={(e) => openImage(e, bImg, bName)}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={bImg} alt={bst.property_name} loading="lazy" decoding="async" className="w-full block" style={{ aspectRatio: "1.41", objectFit: "cover", objectPosition: "top", background: "#fff" }} />
                      </a>
                      <div className="flex justify-end px-2 py-1.5" style={{ background: "#f7f9fb" }}>
                        <button onClick={() => void saveImage(bImg, bName)} className="text-[11px] font-bold px-2 py-1 rounded-lg" style={{ background: "#6a1b9a", color: "#fff" }}>💾 保存</button>
                      </div>
                    </div>
                  );
                })()}
                <div className="text-[10px] text-[#607d8b] mt-1 leading-relaxed">
                  {bst.tied_names.length > 0 && <div>同点: {bst.tied_names.join("・")}</div>}
                  {bst.unscored > 0 && <div style={{ color: "#e65100" }}>⚠ {bst.unscored}件は資料から読めず未判定</div>}
                  {(bst.needs_check ?? 0) > 0 && <div style={{ color: "#e65100" }}>⚠ {bst.needs_check}件は要確認（物件と資料が一致しない・点なし）</div>}
                  {bst.not_analyzed > 0 && <div>{bst.not_analyzed}件は画像の分析待ち（判定の点だけで並べています・分析すると順位や👑が変わることがあります）</div>}
                </div>
                {bBatch && bItem && (bItem.status === "pending" || bItem.status === "sent") && (
                  <button disabled={!!busy} onClick={() => void sendViaAix(open, bBatch, [bItem])}
                    className="mt-2 w-full py-2 rounded-lg text-xs font-bold text-white" style={{ background: "#7C3AED", opacity: busy ? 0.6 : 1 }}>
                    🏠 この物件を AIX物件オススメで送る
                  </button>
                )}
                {/* 2026-10-06 ⑰ 竹内「物件オススメは ピックアップで送った物件の中で オススメと言う知識もいれておく ここのAIXツールに」:
                    AIX 側の判定（recommendation-frame.bundleCompareOk・同じ時間の線 BUNDLE_COMPARE_WINDOW_HOURS）と同じ考え方を画面にも出す */}
                {bBatch && bItem && (bItem.status === "pending" || bItem.status === "sent") && (
                  <div className="mt-1 text-[10px] leading-snug text-[#7e57c2]">
                    {bItem.status === "sent"
                      ? `物件オススメ＝ピックアップで送った物件の中から特に推す1件。送ってから${BUNDLE_COMPARE_WINDOW_HOURS}時間以内なら「お送りさせて頂きましたお部屋の中でも〜特にオススメ」の形で作ります`
                      : "物件オススメ＝ピックアップで送った物件の中から特に推す1件。まだ送っていない部屋は、送った束の中ではない1件（新着・単独）として作ります"}
                  </div>
                )}
              </div>
              <span className={TIME}>{hm(bb.at)}</span>
            </div>
              );
            } else if (bb.kind === "history") {
              // 2026-09-24 竹内「開くと履歴が見れる」: このお客様に送った物件（物件送った表・経路つき）。吹き出しの中で開閉
              const histCustomer = bb.items.filter((h) => !(h.delivery === "shared" || (h.delivery == null && h.source === "line_group")));
              const histShared = bb.items.length - histCustomer.length;
              row = (
            <div key={`h${i}`} className="flex items-end gap-1.5">
              <Icon bg="#455a64">📦</Icon>
              <div className={LEFT_BUBBLE}>
                <details>
                  <summary className="text-xs font-bold cursor-pointer">📦 送った物件の履歴　お客様に送付 {histCustomer.length}件{histShared ? `・グループ共有のみ ${histShared}件` : ""}（直近40件）</summary>
                  <div className="mt-2 flex flex-col gap-1.5">
                    {bb.items.map((h) => {
                      const ch = channelLabel(h);
                      return (
                        <div key={h.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
                          <span className="text-[#90a4ae] shrink-0 tabular-nums">{fmtDateTime(h.sent_at)}</span>
                          <span className="truncate flex-1 min-w-[40%]">{h.property_name}{h.room_no ? ` ${h.room_no}` : ""}</span>
                          <span className="shrink-0 px-1.5 py-0.5 rounded-full text-[10px] font-bold" style={{ background: ch.bg, color: ch.color }}>{ch.label}</span>
                        </div>
                      );
                    })}
                  </div>
                </details>
              </div>
              <span className={TIME}>{hm(bb.at)}</span>
            </div>
              );
            } else row = (
            <div key={`s${i}`} className="flex items-end justify-end gap-1">
              <span className={TIME}>{hm(bb.at)}</span>
              <div className="min-w-0 max-w-[86%] md:max-w-[80%] rounded-2xl rounded-br-md px-4 py-2.5 text-[#3d4a52] shadow-sm" style={{ backgroundColor: "rgba(220,248,198,0.55)" }}>
                <div className="whitespace-pre-wrap break-words text-[14px] leading-6">{bb.text}</div>
                {bb.sub && <div className="text-[11px] text-[#667781] mt-0.5 break-words">{bb.sub}</div>}
              </div>
            </div>
            );
            return <div key={`r${i}`} className="contents">{divider}{row}</div>;
          })}
          {/* 2026-09-27 竹内「まずピンポイント検索して、なければ広げて検索する形」: 自動で広げた（広げても足りなければ止めた）説明 */}
          {(open.widen_chain ?? []).map((n) => (
            <div key={`wc-${n.site}`} className="flex justify-center">
              <div className="max-w-[92%] rounded-lg px-3 py-1.5 text-[11px] font-bold leading-snug break-words"
                style={n.tone === "stop" ? { background: "#ffebee", color: "#b71c1c" } : n.tone === "warn" ? { background: "#fff8e1", color: "#8d6e00" } : { background: "#e3f2fd", color: "#0d47a1" }}>
                {n.line}{n.at ? `（${hm(n.at)}）` : ""}</div>
            </div>
          ))}
          {bubbles.length === 0 && <div className="text-sm text-[#90a4ae] text-center py-10">まだ何もありません</div>}
          </div>
        </div>
        {/* 下の入力欄（LINE と同じ形）。メモは右の吹き出しに残る（社内の記録だけ・お客様には届かない） */}
        <div className="shrink-0 border-t border-[#e9edef] bg-white px-2 pt-1.5 md:px-3" style={{ paddingBottom: !desk && vp.kb ? "4px" : "max(10px, env(safe-area-inset-bottom))" }}>
          {memoSearch && memoSearch.key === open.key && (
            // 2026-09-27 メモの検索の指示の要約（検索する前に確かめる）。［実行］で拡張のブレインの PC がこの回だけ一時調整を当てて検索
            <div className="mb-1.5 rounded-xl border border-[#b3e5fc] bg-[#f1f9fe] px-3 py-2 text-[12px] leading-5 text-[#0d47a1]">
              {memoSearch.state === "busy" && !memoSearch.override ? (
                <div>{memoSearch.msg}</div>
              ) : memoSearch.state === "error" && !memoSearch.ids ? (
                <div className="flex items-center gap-2"><span className="flex-1">{memoSearch.msg}</span><button onClick={() => setMemoSearch(null)} className="shrink-0 text-[#607d8b] font-bold">閉じる</button></div>
              ) : (
                <>
                  <div className="font-bold break-words">{overrideLine(memoSearch.override, memoSearch.registered, { site: memoSearch.site, isWide: memoSearch.isWide })}</div>
                  {memoSearch.unclear.length > 0 && <div className="mt-0.5 text-[11px] text-[#b26a00] break-words">⚠ 入れなかった所: {memoSearch.unclear.join("／")}</div>}
                  {(memoSearch.state === "ready" || (memoSearch.state === "busy" && !!memoSearch.override)) && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      {(["realnetpro", "itandi", "reins"] as const).map((s) => (
                        <button key={s} onClick={() => setMemoSearch({ ...memoSearch, site: s })}
                          className="rounded-full px-2 py-0.5 text-[11px] font-bold whitespace-nowrap"
                          style={memoSearch.site === s ? { background: "#1565C0", color: "#fff" } : { background: "#e3f2fd", color: "#1565C0" }}>
                          {s === "itandi" ? "📋 itandi" : s === "reins" ? "🔍 レインズ" : "🏠 リアプロ"}
                        </button>
                      ))}
                      {([false, true] as const).map((w) => (
                        <button key={String(w)} onClick={() => setMemoSearch({ ...memoSearch, isWide: w })}
                          className="rounded-full px-2 py-0.5 text-[11px] font-bold whitespace-nowrap"
                          style={memoSearch.isWide === w ? { background: "#00897b", color: "#fff" } : { background: "#e0f2f1", color: "#00796b" }}>
                          {w ? "🔎 広げて" : "🎯 ピンポイント"}
                        </button>
                      ))}
                      <span className="flex-1" />
                      <button disabled={memoSearch.state !== "ready"} onClick={() => void runMemoSearch()}
                        className="rounded-full bg-[#29B6F6] px-3 py-1 text-[12px] font-bold text-white whitespace-nowrap disabled:opacity-50">
                        {memoSearch.state === "busy" ? "…" : "実行"}
                      </button>
                      <button onClick={() => setMemoSearch(null)} className="rounded-full bg-[#eceff1] px-3 py-1 text-[12px] font-bold text-[#546e7a] whitespace-nowrap">やめる</button>
                    </div>
                  )}
                  {memoSearch.msg && <div className="mt-1 text-[11px] break-words">{memoSearch.msg}</div>}
                  {memoSearch.state === "queued" && memoProgress && <div className="mt-0.5 text-[11px] break-words">{memoProgress.line}</div>}
                  {memoSearch.state !== "ready" && memoSearch.state !== "busy" && (
                    <div className="mt-1 text-right"><button onClick={() => { setMemoSearch(null); setMemoProgress(null); }} className="text-[11px] font-bold text-[#607d8b]">閉じる</button></div>
                  )}
                </>
              )}
            </div>
          )}
          <div className="flex items-center gap-2">
            <div className="flex flex-1 min-w-0 items-center rounded-[24px] bg-[#f0f2f5] px-4 py-2">
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="メモ（右側に残ります・お客様には届きません）"
                className="min-h-[22px] w-full bg-transparent text-[14px] leading-6 text-[#111b21] outline-none placeholder:text-[#aaa]"
                // 日本語の変換を確定しただけの Enter ではメモを送らない
                onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229) { e.preventDefault(); void addNote(open); } }} />
            </div>
            <button disabled={busy === "note" || !note.trim()} onClick={() => void addNote(open)} aria-label="メモを残す"
              className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#29B6F6] text-white shadow-sm disabled:opacity-50">
              {busy === "note" ? <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /> : (
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="22" y1="2" x2="11" y2="13" /><polygon points="22 2 15 22 11 13 2 9 22 2" />
                </svg>
              )}
            </button>
          </div>
        </div>
      </div>
    );
  })() : null;

  // ── 一覧（左の列・LINE の一覧と同じ形と幅 390px） ──
  const listView = (
    <div className="flex flex-col h-full bg-white">
      <div className="px-4 pt-3 pb-2 bg-white flex items-center gap-2 shrink-0" style={{ borderBottom: "1px solid #e9edef" }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="名前で検索..." className="flex-1 text-sm px-3 py-2 rounded-lg" style={{ background: "#f0f2f5", border: "none" }} />
        <button onClick={() => void loadList()} className="text-xs text-[#1565C0] font-bold">{loading ? "…" : "更新"}</button>
      </div>
      {!open && msg && <div className="mx-4 mt-2 text-xs px-3 py-2 rounded-lg" style={{ background: "#e3f2fd", color: "#0d47a1" }}>{msg}</div>}
      <div className="flex-1 overflow-y-auto">
      {filtered.length === 0 && !loading && (
        <div className="text-sm text-[#90a4ae] py-10 text-center px-4">まだありません（拡張ツールのブレインモードで「売上番長に送る」をするか、AIX で物件を送ると並びます）</div>
      )}
      {isNewMode && filtered.length > 0 && !filtered.some((c) => (c.new_count ?? 0) > 0) && !q && (
        <div className="text-[12px] text-[#90a4ae] py-2 text-center px-4" style={{ background: "#fafafa", borderBottom: "1px solid #f0f2f5" }}>
          今は新着物件がありません（チェックして下の「🧠 一括検索」をすると、ブレインが通した物件がここに届きます）
        </div>
      )}
      {/* 2026-09-24 竹内「ピックアップの一覧は LINE と同じ UI にする（アイコンも付ける）。順番も LINE と同じに連動」:
          行の形は app/page.tsx の LINE 一覧（アイコン・名前＋アカウント札・1行目のプレビュー・右に時刻と緑の件数）と同じ。並びは API が LINE の updated_at 順で返す */}
      {filtered.map((c) => {
        const lb = c.last_batch;
        const sentParts = [c.sent.pickup ? `🟢${c.sent.pickup}` : "", c.sent.recommendation ? `🔵${c.sent.recommendation}` : "", c.sent.other ? `送${c.sent.other}` : ""].filter(Boolean).join(" ");
        const preview = lb ? `🧠 ${lb.count}件${lb.rec_name ? `・👑${lb.rec_name}` : ""}` : sentParts ? `📦 送った物件 ${sentParts}` : "";
        const img = c.line?.profile_image_url ?? null;
        const active = c.key === openKey;
        // 新着物件のタブ: 丸＝新着の数・時刻＝一番新しい新着・2行目＝「🆕 新着2件・〇〇 7.2万」（LINE の一覧の未読と同じ形）
        const newCount = c.new_count ?? 0;
        const badge = isNewMode ? newCount : c.pending;
        const at = isNewMode && newCount > 0 && c.new_at ? c.new_at : (c.line?.updated_at ?? c.last_at);
        const pcid = c.property_customer_id;
        const rowTone = active ? "border-[#1565C0] bg-[#f0f2f5]"
          : isNewMode ? (newCount > 0 ? "border-[#06C755] bg-[#f1fbf4] hover:bg-[#e6f7ec]" : "border-transparent bg-white hover:bg-[#f5f6f6]")
          : c.pending > 0 ? "border-orange-400 bg-orange-50 hover:bg-orange-100" : "border-transparent bg-white hover:bg-[#f5f6f6]";
        return (
          <div key={c.key} className="flex w-full items-stretch" style={{ borderBottom: "1px solid #f0f2f5" }}>
          {isNewMode && (
            // チェックはボタンの外（ボタンの中に input を入れない・押しても会話は開かない）
            <label className={`flex shrink-0 items-center pl-3 pr-1 ${pcid ? "cursor-pointer" : "opacity-30"}`} title={pcid ? "一括検索に入れる" : "お客様の条件と紐付いていないため検索できません"}>
              <input type="checkbox" className="h-4 w-4 accent-[#1565C0]" disabled={!pcid} checked={!!(pcid && picked[pcid])}
                onChange={() => { if (pcid) togglePicked(pcid); }} aria-label={`${c.customer_name ?? "お客様"}を一括検索に入れる`} />
            </label>
          )}
          <button onClick={() => openCustomer(c)}
            className={`flex min-w-0 flex-1 items-center gap-3 ${isNewMode ? "pl-2" : "pl-4"} pr-4 py-[16px] text-left transition border-l-[3px] ${rowTone}`}>
            <div className="relative shrink-0">
              {img ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={img} alt="" loading="lazy" decoding="async" className="h-12 w-12 rounded-full object-cover" />
              ) : (
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#d9fdd3] text-base font-bold text-[#0f8f44]">{getInitial(c.customer_name)}</div>
              )}
              {c.batch_count > 0 && <span className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full border-2 border-white text-[11px]" style={{ background: "#1565C0" }}>🧠</span>}
            </div>
            <div className="relative min-w-0 flex-1 pr-12">
              <div className="absolute right-0 top-0 flex flex-col items-end gap-1">
                <span className="text-[11px] text-[#667781]" title={isNewMode && newCount > 0 ? "一番新しい新着物件が届いた時刻（並び順）" : "LINE の最終更新（並び順）"}>{at ? fmtWhen(at) : ""}</span>
                {badge > 0 && (
                  <span className="flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#06C755] px-1 text-[11px] font-bold text-white leading-none">{badge}</span>
                )}
              </div>
              <div className="mb-0.5 flex h-5 min-w-0 items-center gap-1.5 overflow-hidden">
                <span className="truncate text-[14px] font-medium text-[#111b21]">{c.customer_name ?? "（名前なし）"}</span>
                <span className="shrink-0 rounded-full bg-gray-100 px-1.5 py-0.5 text-[9px] font-bold text-gray-400">{accountLabel(c.line?.account)}</span>
                {!isNewMode && c.pending > 0 && <span className="shrink-0 rounded-full bg-orange-100 px-1.5 py-0.5 text-[10px] font-bold text-orange-600">未確認</span>}
                {isNewMode && newCount > 0 && <span className="shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold" style={{ background: "#e8f5e9", color: "#1b5e20" }}>新着</span>}
                {!c.conversation_id && <span className="shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold" style={{ background: "#ffebee", color: "#b71c1c" }}>LINE未紐付け</span>}
              </div>
              <div className={`truncate text-[13px] ${isNewMode && newCount > 0 ? "font-bold text-[#1b5e20]" : "text-[#667781]"}`}>
                {isNewMode && newCount > 0 && c.new_line ? c.new_line : (
                  <>
                    {preview}
                    {lb && sentParts && <span className="ml-1 text-[11px]">📦{sentParts}</span>}
                    {c.last_pickup_at && <span className="ml-1 text-[11px] text-[#b0bec5]">（{fmtDateTime(c.last_pickup_at)} ブレインモード）</span>}
                  </>
                )}
              </div>
            </div>
          </button>
          </div>
        );
      })}
      </div>
      {/* 2026-09-25 AIXツールの一括検索（新着物件のタブ）: 拡張の一括検索ツールバーと同じ並び（モードの2択 → サイトのボタン） */}
      {isNewMode && (pickedIds.length > 0 || bulkMsg || (bulkProgress && !bulkProgress.finished)) && (
        <div className="shrink-0 bg-white px-3 pt-2 pb-2" style={{ borderTop: "1px solid #e9edef", boxShadow: "0 -2px 8px rgba(0,0,0,0.05)" }}>
          {pickedIds.length > 0 && (
            <>
              {/* 2026-09-25 画面の確かめ（390px・PC の左の一覧も同じ幅）: 「解／除」「ピンポイ／ント」と1字ずつ折り返していた → 折り返さない（人数の文だけ縮める） */}
              <div className="flex items-center gap-2">
                <span className="min-w-0 whitespace-nowrap text-[12px] font-bold text-[#111b21]" title="🧠 一括検索（ブレインのパソコンが検索します）">🧠 {pickedIds.length}人選択中</span>
                <button type="button" onClick={() => setPicked({})} className="shrink-0 whitespace-nowrap text-[11px] text-[#607d8b] underline">解除</button>
                <div className="ml-auto flex shrink-0 overflow-hidden rounded-full" style={{ border: "1px solid #cfd8dc" }}>
                  {([false, true] as const).map((w) => (
                    <button key={String(w)} type="button" onClick={() => setBulkWide(w)}
                      className="whitespace-nowrap px-2.5 py-1 text-[11px] font-bold" style={{ background: bulkWide === w ? "#1565C0" : "#fff", color: bulkWide === w ? "#fff" : "#546e7a" }}>
                      {w ? "🔎 広げて" : "🎯 ピンポイント"}
                    </button>
                  ))}
                </div>
              </div>
              {(() => {
                const both: WebBrainSite[] = ["realnetpro", "itandi"];
                const blockBoth = webBrainBlockReason(pickedIds.length, both);
                return (
                  <button type="button" disabled={bulkBusy || !!blockBoth} onClick={() => void startBulk(both)} title={blockBoth ?? "1人ずつ リアプロ → itandi を終えてから次のお客様へ（分析もお客様ごとに1回）"}
                    className="mt-2 w-full rounded-lg py-2 text-[12px] font-bold text-white disabled:opacity-40" style={{ background: "linear-gradient(90deg,#1565C0,#00897b)" }}>
                    {bulkBusy ? "…" : "🏠📋 リアプロ＋itandi"}<span className="block text-[9px] font-normal leading-tight">1人ずつ両方を終えてから次のお客様へ</span>
                  </button>
                );
              })()}
              <div className="mt-1.5 flex gap-1.5">
                {([["realnetpro", "🏠 リアプロ"], ["itandi", "📋 itandi"], ["reins", "🔍 レインズ"]] as const).map(([site, label]) => {
                  const block = webBrainBlockReason(pickedIds.length, site);
                  return (
                    <button key={site} type="button" disabled={bulkBusy || !!block} onClick={() => void startBulk(site)} title={block ?? undefined}
                      className="flex-1 rounded-lg py-2 text-[12px] font-bold text-white disabled:opacity-40"
                      style={{ background: site === "reins" ? "#546e7a" : site === "itandi" ? "#00897b" : "#1565C0" }}>
                      {bulkBusy ? "…" : label}{site === "reins" ? <span className="block text-[9px] font-normal leading-tight">条件を入れるだけ</span> : null}
                    </button>
                  );
                })}
              </div>
              <div className="mt-1 text-[10px] leading-snug text-[#90a4ae]">拡張の 🧠 ブレインが ON のパソコン（スタッフモード以外）が検索します。更新日はお客様ごと（拡張と同じ）</div>
            </>
          )}
          {bulkMsg && <div className="mt-1 text-[11px] leading-snug break-words" style={{ color: bulkMsg.startsWith("⚠️") ? "#b71c1c" : "#0d47a1" }}>{bulkMsg}</div>}
          {bulkProgress && <div className="mt-1 text-[11px] leading-snug break-words" style={{ color: bulkProgress.waitingForBrainPc ? "#e65100" : "#1b5e20" }}>{bulkProgress.line}</div>}
          {!pickedIds.length && bulkMsg && (bulkProgress?.finished ?? true) && (
            <button type="button" onClick={() => { setBulkMsg(""); setBulkProgress(null); setBulkRun(null); }} className="mt-1 text-[11px] text-[#607d8b] underline">閉じる</button>
          )}
        </div>
      )}
    </div>
  );

  // LINE と同じ形: パソコンは左に一覧（390px）・右に会話。スマホは一覧 → 開くと会話が全画面（LINE のトーク画面と同じ）
  // 2026-09-24 夜 竹内「スマホの場合下側に資料一枚分の余白が出る」— 原因（実物のコード）:
  //   ①外枠が height: calc(100vh - 230px)・minHeight 480 の PC 向けの決め打ち（iOS の 100vh はアドレスバーが隠れた時の大きい高さ・親は 100svh）
  //   ②親（conditions/page.tsx）の pb-16 が内外で二重（128px の空白）③スマホで開いた会話がページの流れの中（ヘッダー＋タブの下）
  //   ④画像を <a target=_blank> で直接開き、縦持ちで A4 横の資料の下が空く
  //   → スマホの一覧は親（conditions/page.tsx の 100svh の flex-col）の残りを h-full で取る（ヘッダーの高さを決め打ちしない＝ノッチの PWA でもずれない）。
  //     開いた会話は fixed の全画面（visualViewport か 100dvh・下ナビより上の z-[60]）、画像はライトボックス
  const mobileOpen = !!openKey && !desk;
  return (
    <>
    <div className="bg-white h-full md:flex md:h-[calc(100vh-230px)] md:min-h-[480px]">
      {/* 一覧はスマホで会話を開いている間も下に残す（戻った時にスクロール位置が変わらない） */}
      <div className={`flex h-full w-full flex-col md:w-[390px] md:min-w-[390px] md:border-r md:border-[#dfe5e7] ${openKey && listCollapsed ? "md:hidden xl:flex xl:w-[320px] xl:min-w-[320px]" : ""}`}>
        {listView}
      </div>
      {/* 2026-12-16 作業員W4（竹内さん「一番左側にそのお客さんとのラインのトーク」）: PC は開いたお客様のトークを詳細の左に（読むだけ） */}
      {desk && openKey && (
        <div className="hidden md:flex md:h-full md:w-[360px] md:min-w-[320px] lg:w-[400px] shrink-0 flex-col border-r border-[#dfe5e7]">
          {talkConv ? (
            <PickupTalkPane key={talkConv} conversationId={talkConv} names={talkNames} focus={talkFocus} onPickName={pickTalkName} onPickBrought={pickBrought} broughtCount={broughtNow?.count ?? 0} status={talkStatus} onMentions={setTalkMentioned} refreshKey={talkRefresh}
              header={<button onClick={() => setListCollapsed((x) => !x)} title={listCollapsed ? "お客様の一覧を出す" : "お客様の一覧を畳む"} className="shrink-0 rounded-full border border-[#cfd8dc] bg-white px-2 py-0.5 text-[11px] font-bold text-[#1565C0] xl:hidden">{listCollapsed ? "‹ 👥 一覧" : "« 畳む"}</button>} />
          ) : (
            <div className="flex h-full flex-col">
              <div className="flex shrink-0 items-center gap-2 border-b border-[#dfe5e7] bg-white px-3 py-2">
                <button onClick={() => setListCollapsed((x) => !x)} className="shrink-0 rounded-full border border-[#cfd8dc] bg-white px-2 py-0.5 text-[11px] font-bold text-[#1565C0] xl:hidden">{listCollapsed ? "‹ 👥 一覧" : "« 畳む"}</button>
                <div className="text-[13px] font-bold text-[#111b21]">💬 LINE のトーク</div>
              </div>
              <div className="flex flex-1 items-center justify-center px-6 text-center text-xs text-[#90a4ae]">{!open ? (detailLoading ? "読み込み中…" : "") : "LINE に紐付いていないお客様です（トークはありません）"}</div>
            </div>
          )}
        </div>
      )}
      <div ref={detailRef}
        className={`${openKey ? "fixed inset-0 z-[60] flex" : "hidden"} md:static md:inset-auto md:z-auto md:flex md:h-full flex-1 min-w-0 flex-col`}
        style={mobileOpen ? { top: vp.top, bottom: "auto", height: vp.h != null ? `${vp.h}px` : "100dvh", touchAction: "pan-y" } : undefined}
        onTouchStart={onSwipeStart} onTouchMove={onSwipeMove} onTouchEnd={onSwipeEnd} onTouchCancel={onSwipeEnd} onClickCapture={onDetailClickCapture}>
        {detailView ?? (
          <div className="flex h-full flex-col bg-[linear-gradient(180deg,#e8f4fd_0%,#f0f8ff_50%,#f8fbff_100%)] md:bg-none md:bg-[#eef3f7]">
            {openKey && (
              <div className="md:hidden shrink-0 border-b border-[#e9edef] px-3 pb-3 pt-[max(14px,env(safe-area-inset-top))]" style={{ background: "rgba(218,238,253,0.88)" }}>
                <div className="flex items-center gap-2">
                  <button onClick={closeDetail} aria-label="一覧に戻る" className="flex items-center">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#111b21" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6" /></svg>
                  </button>
                  {lite && <span className="min-w-0 flex-1 truncate text-center text-[15px] font-semibold text-[#111b21]">{lite.name ?? ""}</span>}
                  {lite?.conv && <button onClick={() => setMobileTalk(true)} className="whitespace-nowrap rounded-full border px-1 py-[2px] text-[9px] font-bold leading-none border-[#90caf9] bg-[#e3f2fd] text-[#0d47a1]">💬 トーク</button>}
                </div>
              </div>
            )}
            {/* 2026-12-16 作業員W4: 詳細を読んでいる間も一覧の行の名前を頭に出す（「未紐付け」とは決めない） */}
            {openKey && lite && (
              <div className="hidden md:flex items-center gap-2 px-3 py-2 bg-white shrink-0" style={{ borderBottom: "1px solid #e0e0e0" }}>
                {lite.img
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={lite.img} alt="" loading="lazy" className="h-9 w-9 rounded-full object-cover shrink-0" />
                  : <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#d9fdd3] text-sm font-bold text-[#0f8f44] shrink-0">{getInitial(lite.name)}</div>}
                <div className="flex-1 min-w-0">
                  <div className="font-bold text-sm truncate">{lite.name ? `${lite.name}さん` : ""}</div>
                  <div className="text-[10px] text-[#78909c]">{detailLoading ? "詳細を読み込み中…" : ""}</div>
                </div>
              </div>
            )}
            <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-sm text-[#90a4ae]">
              {openKey && detailLoading ? "読み込み中…" : openKey ? (
                // 読み込みに失敗した時（スマホでは一覧が全画面の下に隠れて msg が見えない）→ ここに理由と再読み込みを出す
                msg ? (
                  <>
                    <div className="text-xs px-3 py-2 rounded-lg text-center break-words" style={{ background: "#e3f2fd", color: "#0d47a1" }}>{msg}</div>
                    <button onClick={() => { if (openRef.current) { setMsg(""); void loadDetail(openRef.current, nBatchesRef.current, true); } }}
                      className="text-xs font-bold px-4 py-1.5 rounded-full bg-white" style={{ color: "#1565C0", border: "1px solid #cfd8dc" }}>再読み込み</button>
                  </>
                ) : ""
              ) : "左の一覧からお客様を選んでください"}
            </div>
          </div>
        )}
      </div>
    </div>
    {/* 2026-12-16 作業員W4: スマホは詳細の上の「💬 トーク」で全画面のトーク（‹ で AIX に戻る・印を押すとカードへ） */}
    {!desk && mobileTalk && openKey && talkConv && (
      <div className="fixed inset-0 z-[70] flex flex-col bg-white" style={{ top: vp.top, height: vp.h != null ? `${vp.h}px` : "100dvh", paddingTop: "env(safe-area-inset-top)" }}>
        <PickupTalkPane key={talkConv} conversationId={talkConv} names={talkNames} focus={talkFocus} onPickName={pickTalkName} onPickBrought={pickBrought} broughtCount={broughtNow?.count ?? 0} status={talkStatus} onMentions={setTalkMentioned} refreshKey={talkRefresh}
          header={<button onClick={() => setMobileTalk(false)} aria-label="AIX に戻る" className="shrink-0 rounded-full border border-[#cfd8dc] bg-white px-2 py-0.5 text-[11px] font-bold text-[#1565C0]">‹ AIX</button>} />
      </div>
    )}
    {/* 画像を用意した後に共有シートを開けなかった時（iPhone で押した操作の有効期限切れ）: もう一度押して写真に保存 */}
    {shareReady && (
      <div className="fixed inset-x-0 bottom-0 z-[110] flex items-center gap-2 px-3 pt-3 bg-white shadow-[0_-4px_16px_rgba(0,0,0,0.12)]" style={{ paddingBottom: "max(12px, env(safe-area-inset-bottom))" }}>
        <button onClick={() => void openShareSheet(shareReady)} className="flex-1 py-3 rounded-xl text-sm font-bold text-white" style={{ background: "#6a1b9a" }}>
          📲 写真に保存（{shareReady.length}枚）
        </button>
        <button onClick={() => setShareReady(null)} aria-label="閉じる" className="h-11 w-11 shrink-0 rounded-xl text-[#607d8b]" style={{ background: "#eceff1" }}>✕</button>
      </div>
    )}
    {/* 画像のライトボックス（スマホ・LINE の page.tsx 14701 と同じ形: 黒い背景・中央・object-contain） */}
    {lightbox && (
      <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/90" onClick={() => setLightbox(null)}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={lightbox.url} alt="" className="max-h-[90svh] max-w-[96vw] rounded-xl object-contain shadow-2xl" onClick={(e) => e.stopPropagation()} />
        <button onClick={() => setLightbox(null)} aria-label="閉じる"
          className="absolute right-4 top-[max(16px,env(safe-area-inset-top))] flex h-9 w-9 items-center justify-center rounded-full bg-white/20 text-lg text-white">✕</button>
        {!lightbox.noSave && <button onClick={(e) => { e.stopPropagation(); void saveImage(lightbox.url, lightbox.name); }}
          className="absolute bottom-[max(20px,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 rounded-full bg-white/20 px-4 py-2 text-sm font-bold text-white">💾 保存</button>}
      </div>
    )}
    </>
  );
}
