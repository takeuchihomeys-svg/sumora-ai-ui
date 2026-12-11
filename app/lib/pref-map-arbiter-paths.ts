// app/lib/pref-map-arbiter-paths.ts — 関所（PREF_MAP_WRITE_ARBITER）を通らずに条件を書いていた道を、同じ判定に通す（作業員C・2026-12-09 統括役の頼み）
//
// 関所 applyConditionWriteArbiter → applyPrefMapWriteArbiter を通っていたのは、ブレインの橋（brain_bridge・generate-draft-bg-async）と
// 条件ブレイン（condition_brain・property-brain-core）の2つだけだった。地図の決まり（pref-map-write-arbiter.ts）は5つの自動の書き手
// （format・p4・brain_bridge・condition_brain・path_c）を数えているのに、次の道は判定に1度も来ていなかった:
//   format … line-webhook-text.ts autoParseFormat の3か所（正式フォームの上書き・カジュアル更新・紐付け済みのカジュアル更新）
//   p4     … line-webhook-text.ts の P4 条件抽出（1か所）・household-change-server.ts（世帯の変化で間取り・広さを直す）
//   path_c … line-webhook-text.ts の経路C（希望エリアの足し・入れ替え）
// 通さない道（訳）:
//   secondary-profile-server（p4 の印）… 別の探し物の子の行。子の地図は親と別で、作る時は前の値が無い
//   condition-restore（restore・undo）・condition-scope（今回だけの戻し）・scope-add-repair … 決まった戻し・直し（地図の決まり 1「自動の書き手でない」）
//   screen_edit・backfill-conditions … 人の直し
//   image_taste … 地図の決まりの書き手でない（写真の好みの足し）
//   sync-from-screening … 空の時だけ埋める（狭めない）
//
// スイッチ PREF_MAP_ARBITER_PATHS（段の表で読む・既定 off）。off の時はお客様の行も発言も読まず、今の動きのまま（読むのは段の表だけ・控えあり）。
//   on でも、中の判定は PREF_MAP_WRITE_ARBITER の段に従う（2つとも on の時だけ止める）。
//   Webhook は入れ物（ALS）の外で動くので、会話の id で段の表を読んでから判定する（yuma・pct が効くように）。
//   止めた欄は pref-map-write-arbiter-server の印（line_watch_turns.materials.brain.arbiter_skip_<書き手>）とログ condition:pref-map-arbiter:skip に残る。
import type { SupabaseClient } from "@supabase/supabase-js";
import { stagedOn, STAGE_OFF } from "./switch-stage";

type Env = Record<string, string | undefined>;
export const PREF_MAP_ARBITER_PATH_WRITERS = ["format", "p4", "path_c"] as const;
export type PrefMapPathWriter = (typeof PREF_MAP_ARBITER_PATH_WRITERS)[number];

export const prefMapArbiterPathsOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("PREF_MAP_ARBITER_PATHS", env, STAGE_OFF);

/** 純関数: 関所が残した条件の欄（kept）に合わせて、書く行から止めた欄を外す（条件の欄でない物＝名前・帯・時刻はそのまま） */
export function withoutDropped<T extends Record<string, unknown>>(row: T, conds: Record<string, unknown>, kept: Record<string, unknown>): { row: T; dropped: string[] } {
  const dropped = Object.keys(conds).filter((k) => !(k in kept));
  if (!dropped.length) return { row, dropped };
  const out = { ...row } as Record<string, unknown>;
  for (const k of dropped) delete out[k];
  return { row: out as T, dropped };
}

/** 欄に連れ添う列: 主の欄を止めたら一緒に外す（希望エリアを止めて、その言い方の注記・範囲の型だけ書くと食い違う） */
export const PREF_MAP_PATH_COMPANIONS: Readonly<Record<string, readonly string[]>> = {
  desired_area: ["desired_area_note", "desired_area_note_fp", "area_mode"],
  // 2026-12-11 作業員F（Q5）: 家賃の上限を止めたら、その言い方（管理費込みか）も書かない
  rent_max: ["rent_max_includes_mgmt"],
};

/** 純関数: 関所の答え（kept）から、止めた主の欄に連れ添う列も外す */
export function withCompanionsDropped(conds: Record<string, unknown>, kept: Record<string, unknown>): Record<string, unknown> {
  const out = { ...kept };
  for (const [main, comps] of Object.entries(PREF_MAP_PATH_COMPANIONS)) {
    if (main in conds && !(main in kept)) for (const c of comps) delete out[c];
  }
  return out;
}

/**
 * 関所に通す。返すのは書いてよい条件の欄（止めた欄を外した物）。スイッチが off・判定の失敗の時は conds をそのまま返す。
 * conds は条件の欄だけを渡す（名前・帯・リセットの列は渡さない）。
 */
export async function gatePrefMapPath(
  db: SupabaseClient,
  args: { customerId: string | null | undefined; writer: PrefMapPathWriter; messageId?: string | null; current: Record<string, unknown> | null; conds: Record<string, unknown>; convId?: string | null },
): Promise<Record<string, unknown>> {
  if (!args.customerId || Object.keys(args.conds).length === 0) return args.conds;
  try {
    const ss = await import("./switch-stage");
    const ctx = await ss.loadSwitchStageCtx(args.convId ?? null);
    return await ss.runWithSwitchStage(ctx, async () => {
      // 2026-12-09 作業員F（COND_TEXT_NUMERIC_FILL 既定 off）: この書き込みで新しく足された文字（築浅・〇万以内・〇㎡以上）から数の列を一緒に書く（cond-text-numeric.ts）。
      //   format・p4 の書き込みは全部ここを通る（line-webhook-text.ts の LLM の読みが数を文字の列にだけ入れる番の入口の直し）。関所の判定より前＝作った数の列も関所に通る
      args = { ...args, conds: (await import("./cond-text-numeric")).withTextNumericFill(args.conds, args.current, { convId: args.convId ?? null, writer: args.writer }) };
      // 2026-12-10 作業員L2（ZERO_INITIAL_COST_COND 既定 off・KB 0dfb586e）: 言い切りの「初期費用ゼロ」が新しく足されたら preferences に「敷金礼金なし（初期費用ゼロ）」を足す（拡張の敷礼なしの網に当たる形・zero-initial-cost.ts）
      args = { ...args, conds: (await import("./zero-initial-cost")).withZeroInitialFill(args.conds, args.current, (await import("./cond-text-numeric")).addedText, { convId: args.convId ?? null, writer: args.writer }) };
      // 2026-12-10 作業員L2（EXT_COND_WORDS_FILL 既定 off）: 拡張の網に当たらない言い方（敷金礼金無し・トイレ風呂別・ペット可の文で列 pet が false）を網の語・列に寄せる（ext-cond-words.ts）
      args = { ...args, conds: (await import("./ext-cond-words")).withExtCondFill(args.conds, args.current, (await import("./cond-text-numeric")).addedText, { convId: args.convId ?? null, writer: args.writer }) };
      // 2026-12-10 作業員L2（EXT_COND_COLUMN_FILL 既定 off）: 文にだけある構造（鉄骨造・鉄筋造・木造NG）を列 structure_types へ（自動・一括の検索は列だけ読む・ext-cond-columns.ts）。広さは F の COND_TEXT_NUMERIC_FILL が上で書く
      args = { ...args, conds: (await import("./ext-cond-columns")).withExtCondColumnFill(args.conds, args.current, (await import("./cond-text-numeric")).addedText, { convId: args.convId ?? null, writer: args.writer }) };
      // 2026-12-11 作業員F（RENT_MAX_MGMT_FLAG_STORE 既定 off・竹内さんの答え Q5・KB 8f6b32df）: 「管理費込みで〇万／管理費別」を列 rent_max_includes_mgmt へ（rent-mgmt-flag.ts）
      args = { ...args, conds: (await import("./rent-mgmt-flag")).withRentMgmtFlagFill(args.conds, args.current, (await import("./cond-text-numeric")).addedText, { convId: args.convId ?? null, writer: args.writer }) };
      if (!prefMapArbiterPathsOn()) return args.conds;
      const { applyPrefMapWriteArbiter } = await import("./pref-map-write-arbiter-server");
      const kept = withCompanionsDropped(args.conds, await applyPrefMapWriteArbiter(db, {
        customerId: String(args.customerId), writer: args.writer, messageId: args.messageId ?? null,
        current: args.current, updates: args.conds, convId: args.convId ?? null,
      }));
      const dropped = Object.keys(args.conds).filter((k) => !(k in kept));
      console.log(JSON.stringify({ tag: "condition:pref-map-arbiter-paths", convId: args.convId ?? null, writer: args.writer, fields: Object.keys(args.conds).length, dropped }));
      return kept;
    });
  } catch (e) {
    console.warn("[pref-map-arbiter-paths]", e instanceof Error ? e.message : e);
    return args.conds;
  }
}
