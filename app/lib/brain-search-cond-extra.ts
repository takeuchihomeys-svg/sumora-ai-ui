// app/lib/brain-search-cond-extra.ts — ブレインの材料に、列にあるのに渡っていなかった条件（NG・階の下限 floor_min）を足す（純関数）
//
// 2026-12-11 作業員F（統括役 12/11・竹内さん「他のも読みとりが弱い部分把握する ちゃんとブレインによる把握ができているのかもあわせて 徹底的に分析する」）:
//   45日の条件の層の数え（scripts/audit-condition-layers.ts・物件の客に紐付く会話 154・申込の前 110）:
//     ng_points がある人 43（前 32）→ ブレインの「物件検索統括」の検索条件の欄に NG の行が無い（顧客条件の行にはある）
//     floor_min がある人 16（前 13）→ ブレインの材料のどこにも無い（顧客条件にも検索条件にも無い・brain-core の select にも無い）
//   BRAIN_SEARCH_COND_EXTRA（段・既定 off）が on の時:
//     顧客条件: 「NG条件: …」（今と同じ）の後に「階: N階以上」
//     検索条件: 「その他要望」の後に「NG: …」「階: N階以上」（無ければ「未設定」）
//   off の時は今と同じ（顧客条件は NG だけ・検索条件は足さない）。
//   brain-core は既存の行の中身だけを替える（NG の行・「その他要望」の行・select の列・PC の型）。condition-change-scope から再輸出して既存の import の行で読む。
import { stagedOnGlobal } from "./staged-global";

type Env = Record<string, string | undefined>;
export const brainSearchCondExtraOn = (env?: Env) => stagedOnGlobal("BRAIN_SEARCH_COND_EXTRA", env);

type PcLike = { ng_points?: string | null; floor_min?: number | null } | null | undefined;
const floorText = (n: number | null | undefined) => (n != null && Number(n) > 1 ? `${Number(n)}階以上` : null);

/** 「顧客条件」の NG と階（今の NG の行の置き換え。off は NG だけ＝今と同じ） */
export function condNgFloorParts(pc: PcLike, on: boolean = brainSearchCondExtraOn()): string[] {
  const out: string[] = [];
  if (pc?.ng_points) out.push(`NG条件: ${pc.ng_points}`);
  if (on) { const f = floorText(pc?.floor_min); if (f) out.push(`階: ${f}`); }
  return out;
}

/** 2027-01-02 作業員W2（#2253 の5歩目・#1360・on にする前の関所 ①）: この番の条件に NG か階の下限（2階以上）の値がある＝on で材料の値が変わる番の試験の印。
 *  on を除いた条件で立てる（off でも on でも同じ番）・記録だけ（材料の字は変えない）。値の無い番（on は「未設定」を足すだけ）は印にしない */
export function searchCondExtraMark(pc: unknown): Record<string, number> {
  const p = (pc ?? null) as { ng_points?: string | null; floor_min?: number | null } | null;
  return p && (floorText(p.floor_min) || (typeof p.ng_points === "string" && p.ng_points.trim())) ? { search_cond_extra: 1 } : {};
}

/** 「検索条件」の欄の末尾に足す行（改行で始まる・off は空） */
export function searchCondExtraLines(pc: PcLike, on: boolean = brainSearchCondExtraOn()): string {
  if (!on || !pc) return "";
  return `\n  NG: ${pc.ng_points?.trim() ? pc.ng_points.trim() : "未設定"}\n  階: ${floorText(pc.floor_min) ?? "未設定"}`;
}
