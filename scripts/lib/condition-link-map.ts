// scripts/lib/condition-link-map.ts — 物件出しの条件の連携の地図（作業員L 2代目・2026-12-02・統括役の頼み・純関数・LLM なし・DB なし）
//   竹内さん 12/02 午後「ここの連携の部分かなり重要なので細かく連携できるように、必要ならば土台や管轄をちゃんと連携させる」
//   ／「ここの連携ができれば AIX の文も竹内の文に近くなる・徹底的に強化」（段12）。
//   段ごとに 持ち主・土台（決まり・辞書・部品のファイル・KB）・次の段に届いた印（DB に残る所）・物差し を1つの表にし、
//   ①持ち主が空 ②土台が無い ③印が無い 段を穴として出す（地図の型の表と同じ見方）。段と段の間の届きの数の差（途切れ）は audit-condition-link が晩に数える。
//   各段の中身は持ち主（作業員D・A・Cursor）。ここは見張りの表だけ（作業員D と分けた）。分からない欄は推測で埋めず null（＝穴）にする。
import { gapKeyOf, type Gap } from "./gap-types";

export type LinkMark = {
  /** 届いた印が残る所（表.欄） */
  where: string;
  /** 晩に数える物（audit-condition-link の数え方の名前） */
  count: CountKey | null;
};
export type CountKey = "customers_with_area" | "searched_with_tiers" | "searched_with_area_stations" | "searched_customers" | "searched_with_stations" | "second_tier_searches" | "pickups_with_tier_codes" | "brain_condition_tiers" | "pickups_with_conditions" | "aix_pickup_snapshots";
export type LinkStage = {
  no: number; key: string; ja: string;
  owner: string | null;
  /** 決まり・辞書・部品のファイル・KB の id（無ければ []） */
  foundation: string[];
  /** 次の段に届いた印（無ければ null＝数えられない） */
  mark: LinkMark | null;
  /** 段の物差し（quality_daily の名前・無ければ null） */
  metric: string | null;
  /** 作り終えたか（設計中・作っていない） */
  state: "ある" | "設計中" | "無い";
  note?: string;
};

/** 段1〜12（統括役の案 12/02 午後・段12 は竹内さん 12/02 午後） */
export const CONDITION_LINK_STAGES: readonly LinkStage[] = [
  { no: 1, key: "input", ja: "お客様の文・フォーム・画像", owner: "作業員D・作業員A", foundation: ["app/lib/condition-format.ts"], mark: { where: "messages（お客様の発言）", count: null }, metric: null, state: "ある" },
  { no: 2, key: "parse", ja: "受信の要約 parse・form-area-raw", owner: "作業員D", foundation: ["app/lib/condition-format.ts", "app/lib/form-area-raw.ts", "property_condition_history（列が変わった時だけ）"], mark: { where: "property_customers.desired_area（FORM_AREA_RAW_KEEP=on でフォームの⑤の元の言葉）", count: "customers_with_area" }, metric: "condition_read:all", state: "ある" },
  { no: 3, key: "tiers", ja: "条件の段 condition-tiers（第一・第二）", owner: "作業員D", foundation: ["app/lib/condition-tiers.ts", "KB 3657fb25（段）", "KB d5d4dcd0（⑨〜⑫）", "KB 42c51b7b（階）"], mark: { where: "search_audits.intended.condition_tiers（作業員D 6ea8fd7f4・PROPERTY_CONDITION_TIERS=on の時だけ）", count: "searched_with_tiers" }, metric: "condition_read:all", state: "ある" },
  { no: 4, key: "area_stations", ja: "エリア → 駅・区（station-direct・area-want）", owner: "作業員L 2代目・作業員D", foundation: ["app/lib/station-direct.ts", "app/lib/direct-reach.ts", "app/lib/area-want.ts", "osaka-area-profile.RELATIVE_AREA_RULE（10/02 ⑯）", "KB 5e2c8b7f（行きやすい・和集合）", "KB 6ecd8a4d（エリアの言い方8つ）", "KB fefd15f4（キタ）"], mark: { where: "search_audits.intended.condition_tiers.area_stations", count: "searched_with_area_stations" }, metric: "condition_read:area", state: "ある" },
  { no: 5, key: "api", ja: "API の condition_tiers（property-customers・search-params）", owner: "作業員D", foundation: ["app/api/property-customers/route.ts", "app/api/property-brain/search-params/route.ts"], mark: { where: "search_audits.intended.condition_tiers（段3 と同じ記録）", count: null }, metric: null, state: "ある", note: "API の応答そのものは残らない＝段3 の記録（拡張が受け取って検索を始めた回）で見る" },
  { no: 6, key: "ext_search", ja: "拡張の検索・広げて検索", owner: "Cursor", foundation: ["chrome-extension（AUTO_MODE_HANDOFF.md 12章）"], mark: { where: "search_audits.intended（station_names 等）", count: "searched_customers" }, metric: null, state: "ある" },
  { no: 7, key: "second_search", ja: "第二の段での検索し直し", owner: "Cursor", foundation: ["AUTO_MODE_HANDOFF.md 12章の6（pass に段の番号 tier1／tier2）"], mark: { where: "search_audits.pass（tier2）", count: "second_tier_searches" }, metric: null, state: "設計中", note: "拡張（Cursor）が pass に段の番号を入れるまでは 0" },
  { no: 8, key: "scoring", ja: "物件の点数・間取り図の画像の判定", owner: "作業員D・作業員A", foundation: ["KB e69659d6（申込の間の画像は読まない）", "condition-tiers.tierFitOf（作業員D）", "app/lib/tier-fit-judge.ts（作業員C・点 第一0／第二−5／合わない−25／帖数は確認−2・帖の数字は出さない＝竹内さんの決め 38③）"], mark: { where: "property_pickups.reason_codes（TIER_1／TIER_2／TIER_NONE／JO_UNKNOWN・作業員C c-tierfit-1202 b31dc4f6e・property_brain_judgments にも・PROPERTY_CONDITION_TIERS=on の時だけ）", count: "pickups_with_tier_codes" }, metric: null, state: "設計中", note: "段に合うかの判定（tierFitOf）は案だけ・property_pickups.reason_codes に TIER_1/TIER_2/TIER_NONE/JO_UNKNOWN を足す案（作業員D 13章）・帖数の読みは IMAGE_READ_ROOMS（既定 off）" },
  { no: 9, key: "brain", ja: "ブレインの材料 condition_tiers", owner: "作業員A", foundation: ["app/lib/brain-pickup-tiers.ts"], mark: { where: "brain_decision_logs.digest.mtk（material_marks.condition_tiers）", count: "brain_condition_tiers" }, metric: null, state: "ある" },
  { no: 10, key: "aix_reason", ja: "AIX 2通目の段の理由 condition_tiers_reason", owner: "作業員A", foundation: ["app/lib/pickup-tiers-reason.ts"], mark: { where: "aix_generate_log.conditions_snapshot（物件ピックアップした）", count: "aix_pickup_snapshots" }, metric: null, state: "ある", note: "段の理由を使った印（tiers_reason）がまだ snapshot に無い＝今は物件ピックアップした の数だけ" },
  { no: 11, key: "sent_record", ja: "送った記録 search_conditions・search_audits", owner: "作業員A", foundation: ["property_pickups.search_conditions（拡張 search-stamp.js）"], mark: { where: "property_pickups.search_conditions", count: "pickups_with_conditions" }, metric: null, state: "ある" },
  { no: 12, key: "aix_text", ja: "AIX の文が竹内さんの文と合う（物件ピックアップした・物件オススメ）", owner: "作業員A・作業員C", foundation: [], mark: null, metric: "aix_text:pickup_match", state: "設計中", note: "物差しは A と C の文の束で出す値を読む（置き場だけ・12/02）" },
];

export type LinkHole = { no: number; key: string; ja: string; kind: "owner" | "foundation" | "mark" | "metric"; why: string };
/** 穴（純関数）: 持ち主が空・土台が無い・印が無い・物差しが無い（段1 は入口なので物差しは問わない） */
export function linkHolesOf(stages: readonly LinkStage[] = CONDITION_LINK_STAGES): LinkHole[] {
  const out: LinkHole[] = [];
  for (const s of stages) {
    if (!s.owner) out.push({ no: s.no, key: s.key, ja: s.ja, kind: "owner", why: "持ち主が空" });
    if (!s.foundation.length) out.push({ no: s.no, key: s.key, ja: s.ja, kind: "foundation", why: "土台（決まり・部品・KB）が無い" });
    if (!s.mark || !s.mark.count) out.push({ no: s.no, key: s.key, ja: s.ja, kind: "mark", why: s.mark ? `印はあるが数えられない（${s.mark.where}）` : `次の段に届いた印が無い${s.note ? `（${s.note}）` : ""}` });
    if (s.no > 1 && !s.metric) out.push({ no: s.no, key: s.key, ja: s.ja, kind: "metric", why: "段の物差しが無い" });
  }
  return out;
}

export type StageCount = { key: string; n: number | null; /** 数えた単位（お客様・回・番） */ unit: string };
export type LinkDrop = { from: string; to: string; fromN: number; toN: number; rate: number };
/** 同じ単位（お客様の数）の段どうしで、前の段から次の段へ届いた割合（純関数）。どちらかが数えられない段は飛ばして次の数えられる段と比べる */
export function linkDropsOf(counts: readonly StageCount[], o: { unit?: string } = {}): LinkDrop[] {
  const unit = o.unit ?? "お客様";
  const xs = counts.filter((c) => c.unit === unit && c.n != null) as Array<StageCount & { n: number }>;
  const out: LinkDrop[] = [];
  for (let i = 1; i < xs.length; i++) {
    const a = xs[i - 1], b = xs[i];
    out.push({ from: a.key, to: b.key, fromN: a.n, toN: b.n, rate: a.n ? Math.round((b.n / a.n) * 1000) / 1000 : 0 });
  }
  return out;
}
/** 穴と途切れを gap-intake の形に（途切れは届いた割合が line 未満の所） */
export function linkGapsOf(holes: readonly LinkHole[], drops: readonly LinkDrop[], day: string, o: { line?: number } = {}): Gap[] {
  const line = o.line ?? 0.8;
  const mk = (cause: Gap["cause"], what: string, count: number) => { const g = { source: "found_gap" as const, foundation: null, scene: null, station: null, cause, what: what.slice(0, 30), count, convs: [], examIds: [], firstSeen: day, lastSeen: day }; return { ...g, key: gapKeyOf(g) }; };
  return [
    ...holes.map((h) => mk(h.kind === "mark" ? "linkage" : "unknown", `条件の連携 段${h.no} ${h.why}`, 1)),
    ...drops.filter((d) => d.rate < line).map((d) => mk("linkage", `条件の連携 ${d.from}→${d.to} 途切れ`, d.fromN - d.toN)),
  ];
}
/** quality_daily の行（condition_link:* だけ） */
export function linkQualityRows(counts: readonly StageCount[], drops: readonly LinkDrop[], holes: readonly LinkHole[], day: string, source = "audit-condition-link") {
  return [
    ...counts.filter((c) => c.n != null).map((c) => ({ day, metric: `condition_link:reach:${c.key}`, scope: "all", value: c.n as number, n: c.n as number, detail: { unit: c.unit }, source })),
    ...drops.map((d) => ({ day, metric: `condition_link:rate:${d.from}>${d.to}`, scope: "all", value: d.rate, n: d.fromN, source })),
    { day, metric: "condition_link:holes", scope: "all", value: holes.length, n: CONDITION_LINK_STAGES.length, source },
  ];
}
export function linkMorningLine(counts: readonly StageCount[], drops: readonly LinkDrop[], holes: readonly LinkHole[]): string {
  const weak = [...drops].sort((a, b) => a.rate - b.rate)[0];
  const marks = holes.filter((h) => h.kind === "mark").map((h) => h.no);
  const known = counts.filter((c) => c.n != null).map((c) => `${c.key} ${c.n}`).join("・");
  return `- 条件の連携の地図（段${CONDITION_LINK_STAGES.length}）: 穴 ${holes.length}（印の無い段 ${marks.join(",") || "なし"}）${weak ? `・一番の途切れ ${weak.from}→${weak.to} ${Math.round(weak.rate * 100)}%` : ""}${known ? `・届き ${known}` : "・届きは晩に数える"}`;
}

/**
 * 2026-12-02 作業員L 2代目（作業員A の見つけ・竹内さん 12/02 午後「徹底的に強化」）: 段12（AIX の文が竹内さんの文と合う）の葉＝AIX の文の部品ごとに、使えるのに届いていない材料。
 *   部品: 物件ピックアップした＝pickup・expanded・appeal・closing／物件オススメ＝lead・caveat・appeal・fit・closing。
 *   届ける所（届いていない葉）は持ち主がスイッチ付き・既定 off で作る。言い回し・手本は提案タブ（aix_feature_suggestions）を通す。
 */
export type AixTextLeaf = { key: string; aix: "物件ピックアップした" | "物件オススメ"; part: string; material: string; from: string; to: string; reached: boolean; owner: string; /** 届けた口（スイッチ・記録）・待っている物 */ note?: string };
export const AIX_TEXT_LEAVES: readonly AixTextLeaf[] = [
  { key: "pickup.cond_words", aix: "物件ピックアップした", part: "pickup", material: "条件をお客様の元の字のまま（例「1DK（1Kは8畳以上）」）", from: "condition-tiers の parts（source=form）", to: "aix/action の pickupFactsNote", reached: true, owner: "作業員A・作業員D", note: "AIX_PICKUP_COND_WORDS（既定 off・PROPERTY_CONDITION_TIERS も on の時）・記録 conditions_snapshot.condition_tiers_reason.words（作業員A 8dba20c40）" },
  { key: "pickup.area_anchor", aix: "物件ピックアップした", part: "pickup", material: "エリアの基準の一言（「〇〇まで30分以内で通える地域全域」「〇〇線沿線全域」「京橋行きやすいエリア」）", from: "area-want の plan.summary（基準の駅・分）", to: "2通目の材料", reached: true, owner: "作業員A・作業員D", note: "AIX_PICKUP_AREA_ANCHOR（既定 off・PROPERTY_CONDITION_TIERS も on の時）・plan.summary の頭と plan.extra・記録 conditions_snapshot.condition_tiers_reason.anchor（作業員A 8dba20c40）" },
  { key: "pickup.area_extra_reason", aix: "物件ピックアップした", part: "expanded", material: "「〜も・なども」で足した場所を含めた理由", from: "area-want の plan.extra", to: "2通目の材料", reached: false, owner: "作業員A・作業員D" },
  { key: "recommend.rooms_jo", aix: "物件オススメ", part: "appeal・fit", material: "部屋ごとの帖数と㎡（「リビング8帖・洋室6帖×2部屋」）・第二の段の「洋室5帖以上」に合うか", from: "IMAGE_READ_ROOMS・IMAGE_ROOMS_TO_FACTS（既定 off）・D の場面C", to: "recommend-appeal-points の材料", reached: false, owner: "作業員A・作業員D", note: "部品はある（AIX_RECOMMEND_ROOMS_JO・既定 off・合う／合わない／帖数は確認だけ渡す＝竹内さんの答え 12/02 午後）。材料待ち＝property_pickups.image_facts.rooms が今 0 件（作業員D の tierFitOf）" },
  { key: "recommend.tier_fit", aix: "物件オススメ", part: "fit", material: "「第一には合わないが第二の条件に合う」", from: "condition-tiers の段", to: "オススメの fit", reached: false, owner: "作業員A・作業員D" },
  { key: "pickup.bundle_common", aix: "物件ピックアップした", part: "appeal", material: "束の共通の事実（全て敷金礼金なし）", from: "bundleCommonNote", to: "2通目の材料", reached: true, owner: "作業員A" },
  { key: "pickup.tier_reason", aix: "物件ピックアップした", part: "expanded", material: "第二の段で探した理由", from: "pickup-tiers-reason（3c4cc50b6・PROPERTY_CONDITION_TIERS）", to: "2通目の材料", reached: true, owner: "作業員A" },
  { key: "closing.fixed", aix: "物件ピックアップした", part: "closing", material: "締めの決まった形", from: "決まった形", to: "2通目", reached: true, owner: "作業員A" },
];
/** 届いていない葉を穴に（gap-intake・原因＝材料が届いていない） */
export function aixLeafGapsOf(day: string, leaves: readonly AixTextLeaf[] = AIX_TEXT_LEAVES): Gap[] {
  return leaves.filter((l) => !l.reached).map((l) => { const g = { source: "found_gap" as const, foundation: null, scene: null, station: null, cause: "material" as const, what: `AIX の文の材料が届かない ${l.key}`.slice(0, 30), count: 1, convs: [], examIds: [], firstSeen: day, lastSeen: day }; return { ...g, key: gapKeyOf(g) }; });
}
