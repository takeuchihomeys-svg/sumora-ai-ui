// app/lib/brain-pickup-tiers.ts — 物件出しの番のブレインに、条件の段（第一・第二・エリアの駅の一覧・要確認）を1行で渡す部品
//
// 2026-12-02 作業員A（竹内さん「今から優先しておこなう」・統括役の頼み）:
//   作業員D の condition-tiers（app/lib/condition-tiers.ts・condition-tiers-server.ts）は API と拡張の検索には届いていたが、
//   ブレインの物件検索統括の材料には届いていなかった。その1行（conditionTiersLine・事実だけ・お客様への文ではない）を物件検索統括の下に足す。
//   ■ スイッチは D と同じ PROPERTY_CONDITION_TIERS（既定 off）。別の名前にしない理由: ブレインが見る段と拡張が実際に検索する段がずれないように
//     （片方だけ on だと「第二で探す」とブレインが読んでも検索は1段のまま、になる）。off の間は loadConditionTiers が null を返し、ここは "" を返す。
//   ■ 印 material_marks.condition_tiers＝渡した1行の字数（渡した番だけ）。
//   ■ brain-core には呼び出しの1行だけ（制御の流れの上限・if/try はここに置く）。読みは会話1つ＋お客様の発言 最新40通（loadConditionTiers の軽い読み）。
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ConditionTiers } from "./condition-tiers";

export type TiersMarks = Record<string, number> | ((k: string, n: number) => void);

/** 材料の1行（先頭の改行つき）。段が無い・空の時は "" */
export function pickupTiersMaterialText(line: string): string {
  const s = (line ?? "").trim();
  return s ? `\n【物件出しの条件の段（お客様の答えから・事実だけ。第一で探し、第一で少ない時は第二の段で広げる。要確認は決めつけずに確かめる）】\n${s}` : "";
}

function putMark(marks: TiersMarks | undefined, n: number) {
  if (!marks || n <= 0) return;
  if (typeof marks === "function") marks("condition_tiers", n);
  else marks.condition_tiers = n;
}

/**
 * 1人のお客様の段を読んで材料の1行を返す（スイッチ off・お客様の行が無い・失敗は ""）。
 * row は brain-core の property_customers の行（id は無いので customerId と合わせる）。
 */
export async function brainPickupTiersMaterial(
  sb: SupabaseClient,
  customerId: string | null | undefined,
  row: Record<string, unknown> | null | undefined,
  marks?: TiersMarks,
  conversationId?: string,
  deps?: { load?: (sb: SupabaseClient, row: never) => Promise<ConditionTiers | null>; lineOf?: (t: ConditionTiers | null) => string },
): Promise<string> {
  if (!customerId || !row) return "";
  try {
    const load = deps?.load ?? (await import("./condition-tiers-server")).loadConditionTiers;
    const lineOf = deps?.lineOf ?? (await import("./condition-tiers")).conditionTiersLine;
    const t = await load(sb, { ...row, id: customerId } as never);
    const text = pickupTiersMaterialText(lineOf(t));
    if (text) {
      putMark(marks, text.length);
      console.log(JSON.stringify({ tag: "brain:condition-tiers", conversationId: conversationId ?? null, tiers: t?.tiers?.length ?? 0, unsure: t?.unsure?.length ?? 0, source: t?.source ?? null }));
    }
    return text;
  } catch (e) {
    console.warn("[brain-pickup-tiers] 段を読めなかった（無しで続ける）:", e instanceof Error ? e.message : String(e));
    return "";
  }
}
