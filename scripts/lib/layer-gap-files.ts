// scripts/lib/layer-gap-files.ts — 層 writer（返信の組み立て・AIX の文の2通目）と層 aix_link（AIX の連携の地図）の穴を、gap-intake が読む形のファイルにそろえる
//   （純関数＋読むだけ・2026-12-01 作業員A・統括役の頼み: merge-1130 の gap-intake へ明日つなぐ下準備）
//   gap-intake（merge-1130）は exam-cache の直下の { gaps: Gap[] } のファイルを読んで parts に足す（exam-miss-layer.json と同じ口）。
//   明日つなぐ時は gap-intake の parts に `...readLayerGapFiles(C)` の1行を足すだけ（ファイルが無い晩は空＝今まで通り）。
//   書く側: audit-reply-assembly --write・audit-aix-second-assembly --write・audit-aix-linkage --write（どれも晩の費用0の仕事に足せる・DB/LLM なし。reply-assembly の --src=db だけ 22〜8時）
//   cause: 書き手の穴は "writer"（L の 8d6e3c027 で GapCause に足した層）。今の main の GapCause に無い間は、ファイルの中だけの値（読む側は型を広げて受ける）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gapKeyOf, type Gap } from "./gap-types";

export const LAYER_GAP_FILES = { replyAssembly: "reply-assembly.json", aixSecond: "aix-second-assembly.json", aixLink: "aix-linkage.json" } as const;
type GapLike = Omit<Gap, "key" | "cause"> & { cause: string; key?: string; layer?: string };
/** 鍵を付けて gap-intake の形に（what は30字まで） */
export function toIntakeGaps(items: ReadonlyArray<GapLike>): GapLike[] {
  return items.map((g) => { const what = String(g.what ?? "").slice(0, 30); const k = { ...g, what }; return { ...k, key: gapKeyOf(k as unknown as Gap) }; });
}
/** ファイル1つの穴（{gaps} か配列のどちらでも・読めなければ空） */
export function gapsOfFileText(text: string | null): GapLike[] {
  if (!text) return [];
  try { const j = JSON.parse(text) as unknown; const a = Array.isArray(j) ? j : (j as { gaps?: unknown }).gaps; return Array.isArray(a) ? toIntakeGaps(a as GapLike[]) : []; } catch { return []; }
}
/** exam-cache の直下の3つのファイルの穴（gap-intake の parts に足す） */
export function readLayerGapFiles(root: string): GapLike[] {
  const rd = (f: string) => { try { return readFileSync(join(root, f), "utf8"); } catch { return null; } };
  return Object.values(LAYER_GAP_FILES).flatMap((f) => gapsOfFileText(rd(f)));
}
