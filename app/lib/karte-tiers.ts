// app/lib/karte-tiers.ts — 台帳 #806 お客様のカルテ × 条件の段（condition-tiers の第一・第二・必須・NG・要確認）をカルテの欄につなぐ部品（純関数・DB/LLM なし・既定 off）
//
// 2026-12-02 夜 作業員L 2代目（統括役の頼み 21:57「今日の condition_tiers の第一/第二と『譲れない線』をカルテの欄にどうつなぐかの設計と部品・スイッチ付き既定 off」）:
//   ■ 何をつなぐか（欄 ← 段の部品の強さ）
//       優先する条件（第一）  ← strength=first（お客様の言葉のまま・項目の順はエリア→家賃→間取り→広さ→…）
//       第二でもよい          ← strength=second と ⑫「それ以外でも〜」（relax）
//       譲れない線（必須・NG）← strength=must・ng（フォームの「和室NG」・列 ng_points も ng になる＝condition-tiers の読み）
//       確かめる条件（要確認）← strength=unsure（決めつけない・聞き直す物）
//   ■ 新しい読みは作らない: 段の読み（condition-tiers.buildConditionTiers）をそのまま使う。カルテは並べるだけ（段と検索とカルテで強さがずれないように）
//   ■ 材料: 会話の通（brain-core が既にカルテに渡している typedMessages）から、お客様の一番新しい埋まったフォームと最近の発言を拾う
//       ＝ condition-tiers-server.latestCustomerMaterial と同じ選び方を純関数で（DB の読みを足さない）。画像の書き起こしは使わない（申込の間の守りを持たないため）。
//       フォームが窓の外の時は登録の列（property_customers）から作る（buildConditionTiers の columns）。
//   ■ スイッチ CUSTOMER_KARTE_TIERS（既定 off・CUSTOMER_KARTE も on の時だけ効く）。off の時はカルテは今まで通り（登録の列の1行）。
//     PROPERTY_CONDITION_TIERS とは別にする理由: あちらは検索とブレインの物件出しの段（拡張の検索が変わる）・こちらはカルテの表示だけ。
//     エリアの駅の和集合（area plan）は PROPERTY_CONDITION_TIERS の env に従う＝カルテは言葉だけ使うので和集合は要らない。
//   ■ 印: カルテの欄の名前に「（第一）」が付く＝段から作った番（material_blocks の customer_karte の本文で数えられる・brain-core は触らない＝制御の流れの上限）
import { analyzeSumoraForm } from "./condition-format";
import { buildConditionTiers, formValuesForTiers, ITEM_JA, type CondItem, type CondPart, type ConditionTiers, type TierInput } from "./condition-tiers";
import { stagedOn, STAGE_OFF } from "./switch-stage";
import { screeningSensitiveSignal } from "./screening-sensitive";

type Env = Record<string, string | undefined>;
export const karteTiersOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("CUSTOMER_KARTE_TIERS", env, STAGE_OFF);

/** 並べる順（物件出しで先に見る物から） */
export const KARTE_ITEM_ORDER: ReadonlyArray<CondItem> = ["area", "rent", "floor_plan", "floor_area", "building_age", "walk", "floor_level", "equipment", "move_in", "initial_cost"];
/** latestCustomerMaterial と同じ窓（お客様の発言 最新40通・フォームでない発言 20通まで） */
export const KARTE_FORM_LOOKBACK = 40;

/** 会話の通から、お客様の一番新しい埋まったフォームと最近の発言（純関数・画像は使わない） */
export function karteTierMaterial(msgs: ReadonlyArray<{ sender: string; text: string | null; created_at: string }>): { form: Record<string, string> | null; texts: string[] } {
  const cust = msgs.filter((m) => m.sender === "customer" && String(m.text ?? "").trim()).sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, KARTE_FORM_LOOKBACK);
  let form: Record<string, string> | null = null;
  const texts: string[] = [];
  for (const m of cust) {
    const t = String(m.text);
    if (/^\[画像\]/.test(t)) continue;
    const fv = formValuesForTiers(analyzeSumoraForm(t));
    if (fv) { if (!form) form = fv; }
    else if (texts.length < 20) texts.push(t);
  }
  return { form, texts };
}

export type KarteTierFields = { first: string | null; second: string | null; noGo: string | null; unsure: string | null; source: ConditionTiers["source"]; counts: { first: number; second: number; must: number; ng: number; unsure: number; screening: number; colNgOff: number } };

const clipW = (s: string, n: number) => { const t = s.replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n)}…` : t; };
/** 項目ごとに「項目「言葉」」で並べる（同じ言葉は1回・1項目 2つまで） */
function rowOf(parts: ReadonlyArray<CondPart>, mark?: (p: CondPart) => string): string | null {
  const out: string[] = [];
  for (const item of KARTE_ITEM_ORDER) {
    const ps = parts.filter((p) => p.item === item);
    const seen = new Set<string>(); const words: string[] = [];
    for (const p of ps) { const w = clipW(p.text, 30); if (!w || seen.has(w)) continue; seen.add(w); words.push(`「${w}」${mark ? mark(p) : ""}`); if (words.length >= 2) break; }
    if (words.length) out.push(`${ITEM_JA[item]}${words.join("")}`);
  }
  return out.length ? out.join("・") : null;
}

/** NG の言葉の芯（「1階NG(2階以上希望)」→「1階」・「木造NG（アパート指定）」→「木造」）。お客様の言葉に芯があるかを見るため */
export function ngCoreOf(text: string): string {
  const t = text.normalize("NFKC").replace(/[（(][^）)]*[）)]/g, "").replace(/一階/g, "1階");
  return t.replace(/\s|NG|ng|不可|無し|なし|ダメ|だめ|駄目|嫌|避けたい|以外|[、。,.・!！]/g, "").trim();
}
/**
 * 段から欄を作る（純関数）。段が無い・部品が無い時は null。
 * customerTexts: お客様の発言・colNgPoints: 登録の列 ng_points（そこから来た NG をお客様の言葉で確かめる）
 */
export function karteTierFields(t: ConditionTiers | null, customerTexts: ReadonlyArray<string> = [], colNgPoints: string | null = null): KarteTierFields | null {
  if (!t || !t.parts.length) return null;
  // 審査の事情に当たる部品は1つずつ外す（欄ごと落とすと「ブラック夜職の為…」の1節で第一の全部が消える＝実物 cr016）
  // 登録の列 ng_points から来た NG（段が列から作られ、部品の言葉が ng_points の中にある物）は、お客様の発言に芯の言葉がある時だけ譲れない線に入れる。
  //   列は LLM の要約で「2階以上でお願いします（第一）」が「1階不可」・言っていない「ワンルーム」が NG になっていた（正解の束 cr026・cr029・cr034・cr037 の誤り5）。
  //   譲れない線はお客様の言葉で言われた強さだけ（強さを盛らない）。外した数は counts.colNgOff
  const said = customerTexts.join("\n").normalize("NFKC").replace(/一階/g, "1階");
  const fromCol = (p: CondPart) => t.source === "columns" && !!colNgPoints && colNgPoints.normalize("NFKC").replace(/\s/g, "").includes(p.text.normalize("NFKC").replace(/\s/g, ""));
  const colNgOk = (p: CondPart) => (p.strength !== "ng" && p.strength !== "must") || !fromCol(p) || (() => { const c = ngCoreOf(p.text); return c.length >= 2 && said.includes(c); })();
  const noScreen = t.parts.filter((p) => !screeningSensitiveSignal(p.text));
  const okParts = noScreen.filter(colNgOk);
  const by = (s: CondPart["strength"]) => okParts.filter((p) => p.strength === s);
  const first0 = by("first"), second = by("second"), must = by("must"), ng = by("ng"), unsure = by("unsure");
  // 2026-12-03 作業員L 2代目（YUMA で確かめた・統括役の頼み）: エリアの第一は段の部品だと言い方の一部が落ちる（「難波駅・梅田駅まで電車で30分以内で行ける距離」→ 部品は「梅田駅まで電車で30分以内」だけ）。
  //   カルテはお客様の言葉を並べる所＝エリアの第一は元の言葉（area.raw）を1つで出す（審査の事情に当たる時は部品のまま）。検索の段（condition-tiers）はここでは変えない
  const raw = t.area?.raw?.trim();
  const first = raw && first0.some((p) => p.item === "area") && !screeningSensitiveSignal(raw)
    ? [{ item: "area" as const, strength: "first" as const, text: raw, why: "エリアの元の言葉" }, ...first0.filter((p) => p.item !== "area")]
    : first0;
  const secondRow = [rowOf(second), ...t.relax.map((r) => `「${clipW(r.text, 30)}」も別に探す`)].filter(Boolean).join("・") || null;
  return {
    first: rowOf(first), second: secondRow,
    noGo: rowOf([...must, ...ng], (p) => (p.strength === "ng" ? "（NG）" : "（必須）")),
    unsure: rowOf(unsure), source: t.source,
    counts: { first: first0.length, second: second.length, must: must.length, ng: ng.length, unsure: unsure.length, screening: t.parts.length - noScreen.length, colNgOff: noScreen.length - okParts.length },
  };
}

/** カルテの1人分: 会話の通と登録の列から段を作って欄にする（スイッチは呼ぶ側で見る） */
export function karteTiersOf(i: { columns: TierInput["columns"]; msgs: ReadonlyArray<{ sender: string; text: string | null; created_at: string }>; env?: Env }): KarteTierFields | null {
  try {
    const { form, texts } = karteTierMaterial(i.msgs);
    const said = i.msgs.filter((m) => m.sender === "customer" && m.text && !/^\[画像\]/.test(m.text)).map((m) => String(m.text));
    return karteTierFields(buildConditionTiers({ form, columns: i.columns ?? null, texts, env: i.env }), said, i.columns?.ng_points ?? null);
  } catch { return null; }
}
