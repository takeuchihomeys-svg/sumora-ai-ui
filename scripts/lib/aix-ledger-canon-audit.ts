// scripts/lib/aix-ledger-canon-audit.ts — 台帳 #2223 の物差し aix_ledger:reuse／aix_ledger:conflict を数える（純関数・DB/LLM なし）
//
// 2027-01-01 作業員W2（竹内さん 01/01「AIX ツール通ってる資料やったら、そこに聞いたら分かる」・KB 9eb64800・c3be4761）:
//   1枚＝こちらが送った画像1枚（sent_image_properties の1行）。AIX の読み（台帳）が送る前にあった画像について、
//   ① reuse: 送った後の読み口が台帳を引いたか（詳しい読み image_details＝model が ledger:／売上サポの行 pickup_* は行が正本なので引いた側に数える・
//      物件名と値 sent_image_properties.facts＝read_from が ledger）。線は 90% 以上
//   ② conflict: 台帳の読み（items[0] を送った後の記録と同じ factsFromImageRead にかけた物）と、別に読み直した値（facts）の食い違い。
//      両方に値がある欄だけ比べる。値は出さず、欄の名前と数だけ。線は 0
//   台帳が無い画像（AIX を通らない・スタッフが手で送った等）は数えない（読み直すのが正しい）。
// 台本: scripts/audit-aix-ledger-canon.ts（22時〜翌8時だけ・--write で quality_daily）。試験: scripts/lib/__tests__/aix-ledger-canon-audit.test.ts

export type DetailSrc = "ledger" | "pickup" | "reread" | "role" | "none";
/** image_details.model の頭から出所を決める（detailModelLabel・/api/aix/action の ledger: 写し・estimate-image-role の role:） */
export function detailSrcOf(model: string | null | undefined): DetailSrc {
  const m = String(model ?? "").trim();
  if (!m) return "none";
  const head = m.split(":")[0];
  if (head === "ledger") return "ledger";
  if (head === "pickup_lines" || head === "pickup_text") return "pickup";
  if (head === "role") return "role";
  return "reread";
}

/** 比べる欄（送った後の記録 facts と同じ名前） */
export const CONFLICT_FIELDS = ["rent", "admin_fee_yen", "floor_plan", "area_sqm", "station", "walk_minutes", "built_ym", "status", "vacancy_date"] as const;
export type ConflictField = (typeof CONFLICT_FIELDS)[number];

const nk = (v: unknown) => String(v ?? "").normalize("NFKC").replace(/\s+/g, "").replace(/駅$/, "").toUpperCase();
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() && Number.isFinite(Number(v)) ? Number(v) : null);
const empty = (v: unknown) => v == null || (typeof v === "string" && v.trim() === "");

/** 2つの値の表で、両方に値がある欄のうち違う欄（片方が無ければ null＝比べていない） */
export function factDiffFields(a: Record<string, unknown> | null | undefined, b: Record<string, unknown> | null | undefined): ConflictField[] | null {
  if (!a || !b) return null;
  const out: ConflictField[] = [];
  let compared = 0;
  for (const f of CONFLICT_FIELDS) {
    const x = a[f], y = b[f];
    if (empty(x) || empty(y)) continue;
    compared++;
    if (f === "area_sqm") { const p = num(x), q = num(y); if (p == null || q == null ? nk(x) !== nk(y) : Math.abs(p - q) > 0.05) out.push(f); continue; }
    if (f === "rent" || f === "admin_fee_yen" || f === "walk_minutes") { const p = num(x), q = num(y); if (p == null || q == null ? nk(x) !== nk(y) : p !== q) out.push(f); continue; }
    if (nk(x) !== nk(y)) out.push(f);
  }
  return compared === 0 ? null : out;
}

export type CanonImage = {
  /** 送る前に AIX の読み（表・生成ログ）があった */
  ledgerBefore: boolean;
  detailSrc: DetailSrc;
  /** facts がある・台帳の印（read_from=ledger）がある */
  factsPresent: boolean;
  factsFromLedger: boolean;
  /** 台帳の読み（factsFromImageRead にかけた物）と facts の違う欄。比べていない時は null */
  diff: ConflictField[] | null;
};

export type CanonAudit = {
  images: number;
  withLedger: number;
  detail: Record<DetailSrc, number>;
  /** 台帳があった画像のうち、詳しい読みが台帳か売上サポの行だった割合（%・小数1桁） */
  reuseDetailPct: number | null;
  factsPresent: number;
  factsFromLedger: number;
  reuseFactsPct: number | null;
  /** 両方とも台帳から（詳しい読み・facts） */
  reuseBoth: number;
  reuseAllPct: number | null;
  /** 別に読み直した facts と台帳の比べ */
  compared: number;
  anyDiff: number;
  byField: Partial<Record<ConflictField, number>>;
};

const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);

export function canonAuditOf(images: readonly CanonImage[]): CanonAudit {
  const detail: Record<DetailSrc, number> = { ledger: 0, pickup: 0, reread: 0, role: 0, none: 0 };
  let withLedger = 0, detailReuse = 0, factsPresent = 0, factsFromLedger = 0, reuseBoth = 0, compared = 0, anyDiff = 0;
  const byField: Partial<Record<ConflictField, number>> = {};
  for (const im of images) {
    if (!im.ledgerBefore) continue;
    withLedger++;
    detail[im.detailSrc]++;
    const dOk = im.detailSrc === "ledger" || im.detailSrc === "pickup";
    if (dOk) detailReuse++;
    if (im.factsPresent) factsPresent++;
    if (im.factsPresent && im.factsFromLedger) factsFromLedger++;
    if (dOk && (!im.factsPresent || im.factsFromLedger)) reuseBoth++;
    // 食い違いは「別に読み直した facts」だけ（台帳から来た facts は同じ読み）
    if (im.factsPresent && !im.factsFromLedger && im.diff) {
      compared++;
      if (im.diff.length) anyDiff++;
      for (const f of im.diff) byField[f] = (byField[f] ?? 0) + 1;
    }
  }
  return {
    images: images.length, withLedger, detail,
    reuseDetailPct: pct(detailReuse, withLedger), factsPresent, factsFromLedger, reuseFactsPct: pct(factsFromLedger, factsPresent),
    reuseBoth, reuseAllPct: pct(reuseBoth, withLedger), compared, anyDiff, byField,
  };
}

export const CANON_REUSE_LINE = 90;
export const CANON_CONFLICT_LINE = 0;

/** quality_daily の行（day・source は呼ぶ側） */
export function canonQualityRows(a: CanonAudit, days: number): Array<{ metric: string; scope: string; value: number; n: number; detail: Record<string, unknown> }> {
  const d = { days, with_ledger: a.withLedger, detail: a.detail, line: { reuse: CANON_REUSE_LINE, conflict: CANON_CONFLICT_LINE } };
  const rows: Array<{ metric: string; scope: string; value: number; n: number; detail: Record<string, unknown> }> = [];
  if (a.reuseAllPct != null) rows.push({ metric: "aix_ledger:reuse", scope: "all", value: a.reuseAllPct, n: a.withLedger, detail: d });
  if (a.reuseDetailPct != null) rows.push({ metric: "aix_ledger:reuse", scope: "detail", value: a.reuseDetailPct, n: a.withLedger, detail: d });
  if (a.reuseFactsPct != null) rows.push({ metric: "aix_ledger:reuse", scope: "facts", value: a.reuseFactsPct, n: a.factsPresent, detail: d });
  rows.push({ metric: "aix_ledger:conflict", scope: "all", value: a.anyDiff, n: a.compared, detail: { days, by_field: a.byField, line: CANON_CONFLICT_LINE } });
  return rows;
}

/** 台帳 #2223 に貼る1行（数だけ） */
export function canonLineOf(a: CanonAudit, days: number): string {
  const f = (v: number | null) => (v == null ? "—" : `${v}%`);
  const fields = Object.entries(a.byField).sort((x, y) => (y[1] ?? 0) - (x[1] ?? 0)).map(([k, v]) => `${k} ${v}`).join("・") || "なし";
  return `【数】${days}日・送った画像 ${a.images}枚・台帳あり ${a.withLedger}｜reuse 全部 ${f(a.reuseAllPct)}（線 ${CANON_REUSE_LINE}%）・詳しい読み ${f(a.reuseDetailPct)}`
    + `（台帳 ${a.detail.ledger}・売上サポ ${a.detail.pickup}・読み直し ${a.detail.reread}・無し ${a.detail.none}）・facts ${f(a.reuseFactsPct)}（${a.factsFromLedger}/${a.factsPresent}）`
    + `｜conflict ${a.anyDiff}/${a.compared}（線 ${CANON_CONFLICT_LINE}・欄: ${fields}）`;
}
