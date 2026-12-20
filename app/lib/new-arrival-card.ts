// app/lib/new-arrival-card.ts
// LINE のトーク画面（スタッフだけ）に出す「新着物件カード」の中身を作る純関数（DB・画面の依存なし＝画面からも使える）。
//
// 2026-09-27 竹内「ブレインの検索 → AIXツール（売上サポ・PickupReview）で採点された新着物件を、LINE のトーク画面に折りたたみで出す。
//   中身は拡張で検索した条件＋物件の件数（通す・保留）・新規／新着／広げて等の種類。押したら AIXツールのそのグループへ。
//   確認した（AIXツールで開いた・送った）かが分かるように（漏れ防止）。AIXツールでの分析結果の部分と結びつけるだけ」
//
// 材料は AIXツールと同じ物だけ（新しい判定を作らない）:
//   property_pickups の行（verdict・status・seen_at・search_mode・search_override）→ 回は AIXツールと同じ groupPickupRounds でまとめる
//   search_audits（拡張が入れようとした条件 intended・検索を始めた時のお客様の写し customer_snapshot・is_wide）→ 条件の1行と種類
// 確認済みの決まり（既存の列だけ）:
//   通す（verdict=pass）の全部が「送った／見送った（status≠pending）」か「AIXツールで開いた（seen_at）」→ 確認済み。1件でも残れば未確認。
//   seen_at は AIXツールでお客様を開いた時に /api/property-pickups/seen が入れる（スタッフ全員で共有）。
// お客様に出ない: この中身は messages に入れない・LINE へ送らない・下書き・ブレインの材料に渡さない（トーク画面の表示だけ）。
import { groupPickupRounds, siteLabel } from "./pickup-card-view";
import { aixTypeForPickupCount } from "./pickup-aix-handoff";
import { pickSendImageUrl } from "./pickup-send-image";
import { WARD_CODE_NAMES } from "./search-condition-drift";
import { listingDealStatus } from "./listing-deal-status";
import { imageBonusOf, type ImageAnalysisForBonus } from "./pickup-image-bonus";
import { IMAGE_BATCH_MAX } from "./line-image-batch";

export type NacPickupRow = {
  id: number;
  created_at: string;
  batch_id: string;
  site: string | null;
  verdict: string | null;
  status: string | null;
  seen_at?: string | null;
  sent_at?: string | null;
  search_mode?: string | null;
  search_override?: unknown;
  complete_group_id?: string | null;
  property_name?: string | null;
  room_no?: string | null;
  trim_image_url?: string | null;
  /** 2026-12-10 送る順の点（判定の点・判定の札・画像の分析＝AIXツールの合計と同じ材料）。無い返しは今の行の順 */
  score?: number | null;
  reason_codes?: string[] | null;
  image_analysis?: ImageAnalysisForBonus;
  /** 2026-10-01 資料の表（現況＝商談中・審査中は送れない「通す」として目安の数に入れない） */
  terms?: { evidence?: { moveIn?: string | null } | null } | null;
};

export type NacAudit = {
  created_at: string;
  site: string | null;
  is_wide?: boolean | null;
  intended?: Record<string, unknown> | null;
  customer_snapshot?: Record<string, unknown> | null;
};

export type NacConfirm =
  | { state: "unconfirmed"; left: number }
  | { state: "opened"; at: string | null }
  | { state: "sent"; at: string | null; sent: number }
  | { state: "none" };

export type NewArrivalCard = {
  /** AIXツールの回の鍵（元の batch_id を「,」でつないだ物） */
  key: string;
  /** トークの時系列に置く時刻（その回ができた時刻＝最初の行） */
  at: string;
  last_at: string;
  /** 「リアプロ 9・itandi 3」 */
  sites: string;
  total: number;
  pass: number;
  hold: number;
  drop: number;
  /** 種類の札（新規／新着／追加／🎯 ピンポイント／🔎 広げて／📝 メモの条件） */
  kinds: string[];
  /** 拡張で検索した条件の1行（点検の intended から。無ければ null） */
  condition: string | null;
  confirm: NacConfirm;
  /** 物件オススメの回（1件を推す形）の時だけ、その物件（資料の画像つき）。物件ピックアップ（複数件）の回は null＝件数だけ */
  recommend: NacRecommend | null;
  /** 2026-10-01 回の種類（新規＝初回／新着／追加）。見出しと目安件数に使う。分からなければ null */
  kind?: RoundKind | null;
  /** 2026-10-01 サイトごとに ピンポイント／広げて を行ったか（閉じたままでも見える印） */
  stamps?: SiteStamp[];
  /** 2026-10-01 目安件数（初回＝10件・新着＝1件）と通すの数・足りない数 */
  target?: RoundTarget | null;
  /** 2026-12-08 竹内さん（カードから送る）: 送れる「通す」の行 ID（商談中・審査中と見送った行を除く・target の数え方と同じ）。古い返しは無い */
  sendIds?: number[];
};

// ── 2026-12-08 竹内さん「新着物件のカードから物件を送る」（統括役の頼み）────────────────────────
//   カードの「AIXツールで開く ↗」の右に送るボタン。通す物件が1件→「物件オススメで送る」／複数→「物件ピックアップで送る」と「物件オススメで送る」。
//   押すと今の AIX の送る画面（売上サポの handoff と同じ流れ）をその物件を入れて開くだけ＝送るのは必ずスタッフ（自動では送らない）。
/** 2026-12-10 竹内さん「おくれるの１０件までなので１０件こえていれば上位１０件」: 物件ピックアップで送るに入れる上限（LINE の画像まとめ送りの上限と同じ数） */
export const PICKUP_SEND_MAX = IMAGE_BATCH_MAX;
/**
 * 並べる点＝AIXツール（売上サポ）の丸い札と同じ「合計」（判定の点 score＋画像の加点 imageBonusOf。加点が無い行は判定の点のまま）。
 * 点が無い行は null（後ろへ）。PickupReview の「並び・👑 はこの合計」と同じ数を使う（新しい点を作らない）
 */
export function pickupSendScore(r: Pick<NacPickupRow, "score" | "reason_codes" | "image_analysis">): number | null {
  if (typeof r.score !== "number" || !Number.isFinite(r.score)) return null;
  const b = imageBonusOf({ reason_codes: r.reason_codes ?? null, image_analysis: r.image_analysis });
  return r.score + (b?.points ?? 0);
}
/**
 * 送れる「通す」の行（商談中・審査中は送れない＝target の dealPass と同じ線・見送った／外した行も入れない）。
 * 2026-12-10 竹内さん「物件ピックアップで送るは点数高い順にセット・通過したののみ・上位１０件」: 点の高い順（同点・点なしは今の行の順のまま＝安定）で上位 PICKUP_SEND_MAX 件
 */
export function sendablePickupIds(rows: ReadonlyArray<NacPickupRow>, max: number = PICKUP_SEND_MAX): number[] {
  return rows
    .filter((r) => r.verdict === "pass" && r.status !== "skipped" && r.status !== "dropped"
      && listingDealStatus({ evidenceMoveIn: r.terms?.evidence?.moveIn ?? null }) == null)
    .map((r, i) => ({ id: r.id, i, s: pickupSendScore(r) }))
    .sort((a, b) => (a.s == null ? (b.s == null ? a.i - b.i : 1) : b.s == null ? -1 : b.s - a.s || a.i - b.i))
    .slice(0, Math.max(0, max))
    .map((x) => x.id);
}
export type CardSendAction = { aix: "property_send" | "property_recommendation"; label: string; ids: number[] };
/** カードの送るボタン（0件＝出さない・1件＝物件オススメ・複数＝物件ピックアップ（全部）と物件オススメ（推す1件＝カードの物件オススメの行か先頭）） */
export function cardSendActions(sendIds: ReadonlyArray<number> | null | undefined, recommendId?: number | null): CardSendAction[] {
  const ids = [...new Set(sendIds ?? [])];
  if (ids.length === 0) return [];
  if (ids.length === 1) return [{ aix: "property_recommendation", label: "物件オススメで送る", ids }];
  const one = recommendId != null && ids.includes(recommendId) ? recommendId : ids[0];
  return [
    { aix: "property_send", label: "物件ピックアップで送る", ids },
    { aix: "property_recommendation", label: "物件オススメで送る", ids: [one] },
  ];
}

// ── 2026-10-01 竹内（チンシャン・初回で通す1件・ITANDI 未検索）──────────────────────────
//   「LINE に表示されるここの部分で、検索結果はリアプロ・ITANDI をやったのか出すのと、ピンポイント検索と広げて検索をそれぞれ行ったのか、
//    見やすいようにスタンプ式で」「初回の物件ピックアップは10件送るのが目安（1件かなりオススメ＋残り9件）。10件ないなら広げて検索。
//    新着物件等は1件で大丈夫（1件の方がオススメしてる新着物件と分かりやすくて刺さりやすい）」
export type RoundKind = "新規" | "新着" | "追加";
export type SiteStamp = { site: "realpro" | "itandi"; label: string; pinpoint: boolean; widen: boolean };
export type RoundTarget = { need: number; pass: number; short: number; label: string; deal?: number };
const STAMP_SITES: ReadonlyArray<{ site: "realpro" | "itandi"; label: string }> = [{ site: "realpro", label: "リアプロ" }, { site: "itandi", label: "ITANDI" }];

/**
 * サイトごとにピンポイント／広げての検索をしたか（点検の記録 search_audits から）。
 * 見る幅: 回の最初の行の NAC_AUDIT_LOOKBACK_MS 前 〜 回の最後の行の1分後（広げての検索は回の途中で走る）
 */
export function siteStamps(audits: ReadonlyArray<NacAudit>, roundAt: string, lastAt: string): SiteStamp[] {
  const from = ms(roundAt) - NAC_AUDIT_LOOKBACK_MS, to = ms(lastAt) + 60_000;
  return STAMP_SITES.map(({ site, label }) => {
    const mine = audits.filter((a) => siteKey(a.site) === site && ms(a.created_at) >= from && ms(a.created_at) <= to);
    return { site, label, pinpoint: mine.some((a) => a.is_wide === false), widen: mine.some((a) => a.is_wide === true) };
  });
}

/** 印の1行「リアプロ 🎯✅ 🔎✅ ｜ ITANDI 🎯➖ 🔎➖」（画面は札で出す・ログやテスト用） */
export function stampLine(stamps: ReadonlyArray<SiteStamp>): string {
  return stamps.map((s) => `${s.label} 🎯${s.pinpoint ? "✅" : "➖"} 🔎${s.widen ? "✅" : "➖"}`).join(" ｜ ");
}

function withDeal(t: RoundTarget | null, deal: number): RoundTarget | null {
  return t && deal > 0 ? { ...t, deal } : t;
}
/** 初回の目安（search-widen-chain の NEW_CUSTOMER_MIN_PASS と同じ 10件）・新着は1件 */
export const FIRST_ROUND_TARGET = 10;
export const NEW_ARRIVAL_TARGET = 1;
export function roundTarget(kind: RoundKind | null, pass: number): RoundTarget | null {
  if (kind === "新規") return { need: FIRST_ROUND_TARGET, pass, short: Math.max(0, FIRST_ROUND_TARGET - pass), label: "初回の目安10件（かなりオススメ1件＋9件）" };
  if (kind === "新着") return { need: NEW_ARRIVAL_TARGET, pass, short: Math.max(0, NEW_ARRIVAL_TARGET - pass), label: "新着は1件で良い（1件の方がオススメと伝わる）" };
  return null;
}

export type NacRecommend = { id: number; name: string; room_no: string | null; image: string | null };

/**
 * その回が「物件オススメ」（1件を推す形）か。2026-09-27 竹内「新着物件もオススメだけは資料も表示／物件ピックアップは件数が表示されていればよい」
 * 決まり（AIXツールと同じ件数の決まり aixTypeForPickupCount: 1件＝物件オススメ・2件以上＝物件ピックアップ）:
 *   ・送った行（status=sent）がある回 → 送った件数で決める（1件だけ送った＝物件オススメで送った）
 *   ・まだ送っていない回 → 通す（verdict=pass）の件数で決める（通すが1件＝その1件を推す）
 * 画像は送る画像と同じ pickSendImageUrl（trim_image_url＝元の資料の1ページ目そのまま）。無ければ null（画面は物件名だけ）
 */
export function roundRecommend(rows: ReadonlyArray<NacPickupRow>): NacRecommend | null {
  const sent = rows.filter((r) => r.status === "sent");
  const base = sent.length > 0 ? sent : rows.filter((r) => r.verdict === "pass");
  if (aixTypeForPickupCount(base.length) !== "property_recommendation") return null;
  const r = base[0];
  return { id: r.id, name: String(r.property_name ?? "").trim() || "（物件名なし）", room_no: r.room_no ?? null, image: pickSendImageUrl(r) };
}

const ms = (s: string | null | undefined) => { const v = Date.parse(String(s ?? "")); return Number.isFinite(v) ? v : NaN; };
/** 点検のサイト名とピックアップのサイト名をそろえる（realpro / realnetpro → realpro） */
function siteKey(s: string | null | undefined): string {
  const v = String(s ?? "").toLowerCase();
  if (v.includes("real")) return "realpro";
  if (v.includes("itandi")) return "itandi";
  if (v.includes("reins")) return "reins";
  return v;
}
/** 回の直前の点検として認める幅（検索を始めてから結果が届くまで） */
export const NAC_AUDIT_LOOKBACK_MS = 3 * 60 * 60 * 1000;

/** その回を見つけた検索（同じサイト・回より前で一番新しい・3時間以内） */
export function auditForRound(audits: ReadonlyArray<NacAudit>, site: string | null, roundAt: string): NacAudit | null {
  const at = ms(roundAt);
  const sk = siteKey(site);
  let best: NacAudit | null = null;
  for (const a of audits) {
    const t = ms(a.created_at);
    if (!Number.isFinite(t) || !Number.isFinite(at)) continue;
    if (siteKey(a.site) !== sk) continue;
    if (t > at + 60_000 || at - t > NAC_AUDIT_LOOKBACK_MS) continue;
    if (!best || t > ms(best.created_at)) best = a;
  }
  return best;
}

function num(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
}
function manYen(yen: number): string { return `${String(Math.round(yen / 100) / 100)}万`; }

/** 拡張が入れようとした条件（search_audits.intended）→「北区・福島区／〜9万／1K・1LDK／30㎡〜／築25年／徒歩10分」 */
export function conditionLine(intended: Record<string, unknown> | null | undefined): string | null {
  if (!intended || typeof intended !== "object") return null;
  const parts: string[] = [];
  const codes = Array.isArray(intended.city_codes) ? (intended.city_codes as unknown[]).map(String) : [];
  const wards = codes.map((c) => (WARD_CODE_NAMES[c] ?? "").replace(/^大阪市/, "")).filter(Boolean);
  const stations = Array.isArray(intended.station_names) ? (intended.station_names as unknown[]).map(String).filter(Boolean) : [];
  if (stations.length) parts.push(stations.length > 4 ? `${stations.slice(0, 4).join("・")} ほか${stations.length - 4}駅` : stations.join("・"));
  else if (wards.length) parts.push(wards.join("・"));
  const rmin = num(intended.rent_min), rmax = num(intended.rent_max);
  if (rmin || rmax) parts.push(`${rmin ? manYen(rmin) : ""}〜${rmax ? manYen(rmax) : ""}`);
  const plan = typeof intended.floor_plan === "string" ? intended.floor_plan.replace(/[、,]\s*/g, "・").trim() : "";
  if (plan) parts.push(plan);
  const amin = num(intended.area_min);
  if (amin) parts.push(`${amin}㎡〜`);
  const age = num(intended.building_age);
  if (age) parts.push(`築${age}年`);
  const walk = num(intended.walk_minutes);
  if (walk) parts.push(`徒歩${walk}分`);
  const upd = num(intended.rp_update_days);
  if (upd) parts.push(`更新${upd}日以内`);
  return parts.length ? parts.join("／") : null;
}

/**
 * 種類: 新着＝更新日で絞った回（rp_update_days）／新規＝物件を出したことが無い時の回（検索を始めた時の写しに送った・内覧の日が無い）／追加＝それ以外。
 *   分からない（点検が無い）時は出さない。ピンポイント／広げては行の search_mode と点検の is_wide
 */
export function roundKinds(rows: ReadonlyArray<NacPickupRow>, audit: NacAudit | null): string[] {
  const out: string[] = [];
  if (audit) {
    const upd = num(audit.intended?.rp_update_days);
    const snap = audit.customer_snapshot;
    const had = !!snap && typeof snap === "object" && ["last_property_sent_at", "property_viewed_at"].some((k) => Number.isFinite(ms(snap[k] as string)));
    out.push(upd ? "新着" : snap ? (had ? "追加" : "新規") : "追加");
  }
  const modes = new Set(rows.map((r) => String(r.search_mode ?? "")));
  if (modes.has("pinpoint")) out.push("🎯 ピンポイント");
  if (modes.has("widen") || audit?.is_wide === true) out.push("🔎 広げて");
  if (rows.some((r) => r.search_override != null)) out.push("📝 メモの条件");
  return out;
}

/** 確認済みか（通すの全部が 送った・見送った か AIXツールで開いた） */
export function roundConfirm(rows: ReadonlyArray<NacPickupRow>): NacConfirm {
  const pass = rows.filter((r) => r.verdict === "pass");
  if (pass.length === 0) return { state: "none" };
  const left = pass.filter((r) => r.status === "pending" && !r.seen_at).length;
  if (left > 0) return { state: "unconfirmed", left };
  const sent = rows.filter((r) => r.status === "sent");
  if (sent.length > 0) {
    const at = sent.map((r) => r.sent_at ?? "").filter(Boolean).sort().slice(-1)[0] ?? null;
    return { state: "sent", at, sent: sent.length };
  }
  const at = pass.map((r) => r.seen_at ?? "").filter(Boolean).sort().slice(-1)[0] ?? null;
  return { state: "opened", at };
}

/** お客様1人分の行と点検 → トークに出すカード（古い順） */
export function buildNewArrivalCards(rows: ReadonlyArray<NacPickupRow>, audits: ReadonlyArray<NacAudit>): NewArrivalCard[] {
  const byBatch = new Map<string, { batch_id: string; created_at: string; site: string | null; round_id: string | null; rows: NacPickupRow[] }>();
  for (const r of rows) {
    const b = byBatch.get(r.batch_id) ?? { batch_id: r.batch_id, created_at: r.created_at, site: r.site, round_id: r.complete_group_id ?? null, rows: [] };
    if (r.created_at < b.created_at) b.created_at = r.created_at;
    if (!b.round_id && r.complete_group_id) b.round_id = r.complete_group_id;
    b.rows.push(r);
    byBatch.set(r.batch_id, b);
  }
  return groupPickupRounds([...byBatch.values()]).map((round) => {
    const items = round.batches.flatMap((b) => b.rows);
    const siteCount = new Map<string, number>();
    for (const b of round.batches) siteCount.set(siteLabel(b.site), (siteCount.get(siteLabel(b.site)) ?? 0) + b.rows.length);
    // 条件: サイトごとに回の直前の点検（同じ条件なら1つにまとめる）
    const siteList = [...new Set(round.batches.map((b) => b.site))];
    const audits1 = siteList.map((s) => auditForRound(audits, s, round.created_at)).filter((a): a is NacAudit => !!a);
    const conds = [...new Set(audits1.map((a) => conditionLine(a.intended)).filter((v): v is string => !!v))];
    const kinds = [...new Set(audits1.length ? audits1.flatMap((a) => roundKinds(items, a)) : roundKinds(items, null))];
    const n = { pass: 0, hold: 0, drop: 0 };
    for (const it of items) if (it.verdict === "pass" || it.verdict === "hold" || it.verdict === "drop") n[it.verdict]++;
    // 2026-10-01 資料の現況が商談中・審査中の「通す」は送れない（チンシャン: 通す1件が商談中）→ 目安の数から除く
    const dealPass = items.filter((it) => it.verdict === "pass" && listingDealStatus({ evidenceMoveIn: it.terms?.evidence?.moveIn ?? null }) != null).length;
    // 種類は回の最初の検索（一番古い点検）で決める（広げての回は「新規の続き」なので最初の種類に従う）
    const firstAudit = [...audits1].sort((a, b) => ms(a.created_at) - ms(b.created_at))[0] ?? null;
    const kind = (firstAudit ? roundKinds(items, firstAudit)[0] : null) as RoundKind | null;
    return {
      kind: kind === "新規" || kind === "新着" || kind === "追加" ? kind : null,
      stamps: siteStamps(audits, round.created_at, round.last_at),
      target: withDeal(roundTarget(kind === "新規" || kind === "新着" ? kind : null, n.pass - dealPass), dealPass),
      key: round.key,
      at: round.created_at,
      last_at: round.last_at,
      sites: [...siteCount.entries()].map(([k, c]) => `${k} ${c}`).join("・"),
      total: items.length,
      ...n,
      kinds,
      condition: conds.length ? conds.join(" ／ ") : null,
      confirm: roundConfirm(items),
      recommend: roundRecommend(items),
      sendIds: sendablePickupIds(items),
    };
  });
}

/** トークの時系列のどこに置くか: 前の吹き出し（prevAt）より後で、この吹き出し（curAt）以前のカード。最後の吹き出しの後ろは curAt=null */
export function cardsBetween<T extends { at: string }>(cards: ReadonlyArray<T>, prevAt: string | null | undefined, curAt: string | null | undefined): T[] {
  const lo = prevAt ? ms(prevAt) : -Infinity;
  const hi = curAt ? ms(curAt) : Infinity;
  return cards.filter((c) => { const t = ms(c.at); return Number.isFinite(t) && t > (Number.isFinite(lo) ? lo : -Infinity) && t <= (Number.isFinite(hi) ? hi : Infinity); });
}

/** AIXツールのそのお客様・その回を開く URL（/conditions?pickup=<お客様の鍵>&batch=<回の最初の batch_id>） */
export function pickupReviewHref(focus: string, roundKey: string): string {
  const first = roundKey.split(",")[0] ?? "";
  return `/conditions?pickup=${encodeURIComponent(focus)}&batch=${encodeURIComponent(first)}`;
}

/**
 * カードの見出し（折りたたんだ時の1行）「🏠 新着物件 通す3・保留6（リアプロ 10）」。
 * 2026-10-01 竹内（チンシャン）: 初回の回まで「新着物件」と出ていた → 種類で出し分ける（新規＝初回の物件・追加＝追加の物件・分からない時は今まで通り）
 */
export function cardHeadline(c: Pick<NewArrivalCard, "pass" | "hold" | "drop" | "sites"> & { kind?: RoundKind | null }): string {
  const v = [`通す ${c.pass}`, c.hold ? `保留 ${c.hold}` : "", c.drop ? `外す候補 ${c.drop}` : ""].filter(Boolean).join("・");
  const title = c.kind === "新規" ? "初回の物件" : c.kind === "追加" ? "追加の物件" : "新着物件";
  return `🏠 ${title} ${v}${c.sites ? `（${c.sites}）` : ""}`;
}

/** 確認の札 */
export function confirmLabel(c: NacConfirm, fmt: (iso: string) => string = (s) => s): { text: string; tone: "warn" | "ok" | "muted" } {
  if (c.state === "unconfirmed") return { text: `未確認（通す ${c.left}件）`, tone: "warn" };
  if (c.state === "sent") return { text: `✅ 送った ${c.sent}件${c.at ? `・${fmt(c.at)}` : ""}`, tone: "ok" };
  if (c.state === "opened") return { text: `✅ AIXツールで確認済み${c.at ? `・${fmt(c.at)}` : ""}`, tone: "ok" };
  return { text: "通す 0件", tone: "muted" };
}
