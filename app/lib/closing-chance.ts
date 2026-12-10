// app/lib/closing-chance.ts — 「決めに行く番」の見極めの物差し（純関数・DB/LLM なし・作業員P・2026-11-23・台帳 #658）
//
// 竹内さん 11/23（P0）「統括の部分の把握能力と、クロージングする際はちゃんと決めに行く、チャンス見極める能力もちゃんとあげるようにする、
//   そうすれば完全にまかせれるようになるから、人間を超えるように徹底的に強化する。徹底的におねがい、仕組化して強化していく」。
//   竹内さん本人が「決めに行った」番（申込の後押し・申込で抑える・審査の相談→電話）を拾い、送る直前のブレインもチャンスと見て決めに行ったかを並べる。
//     見逃し（missed）… 竹内さんは決めに行った・ブレインは待った
//     早すぎ（early） … ブレインは決めに行った・竹内さんは待った
//   決めに行った後に申込に届いたか（14日）と、決めに行く番で統括が持っていた材料（判断の記録 digest の欄）の欠けを並べる。
//   決まり: KB aef0a1df（訴求のタイミングは場面×反応×部屋の状況）・a92b6655（遠方・内覧まで期間がある時は申込で抑える）・701e2665（審査の相談は AIX【電話】）・
//          a9adff15（申込予測 apply-readiness・線 50）・2ac8d630（申込を決めたお客様に申込誘導の AIX を作らない）。
//   本文は出さない（印を見るだけ）。

/** 竹内さんの手打ちの「決めに行く」文の印（申込で抑える・申込を勧める・審査に出す）。お客様が既に決めた後の手順（申込書・フォーマット）は入れない */
// 2026-12-09 作業員L2: 竹内さんの申込の型「お申込しお部屋抑え」（し＋お部屋）も拾う（前は落ちていた・route:closing の数え方 v2）
export const CLOSE_TEXT_RE = /お申し?込み?し(?:て)?(?:お部屋)?(?:を)?(?:抑|押さ)え|(?:申込|申し込み|お申込み?)(?:で|を)?(?:お部屋を)?(?:抑え|押さえ|進め|されますか|いかがでしょう|どうでしょう|頂けますと|して頂けますと|いただけますと)|(?:先に|まず)(?:お部屋を)?(?:抑え|押さえ)|審査(?:に|を)?(?:出し|進め|お出し|通し)(?:て(?:み)?)?(?:ませんか|ましょう|ますか|ても)/;
/**
 * 2026-12-10 作業員L2（統括役の頼み・route:closing の数え方 v3・KB「添えの締めの一文は決めに行く判断ではない」）:
 *   「お気に召されましたらお申込しお部屋抑えさせて頂きます」は物件・見積の AIX に添える締めの一文（v2 で拾った見逃し8番は全部これ・ブレインは同じ AIX を5番で選んでいた）で、決めに行く判断ではない。
 *   「お送り頂き次第／お送り頂きますと お申込しお部屋抑え」は、お客様が決めた後の申込の手順。この2つの文は決めに行く文に数えない（問いの「？」がある文は誘いなので数える）。「お気に召されましたお申込し」（ら の抜け）も添えに入れる。
 *   「よろしければお申込しお部屋を抑えさせて頂きます」（お客様の問いへの答えの本体で勧める）は数える。
 */
export const ADDON_CLOSE_SENTENCE_RE = /(?:お気に召|気に入)[^。！!？?\n]{0,20}?(?:ました|ったら|たら)|お送り(?:頂|いただ)き(?:次第|ますと)/;
/** 返信の締めの型の「申込の誘い」（guide-measure.closeKindOf・reply-direction の網）。v3＝「お申込しお部屋抑え」なし／v4＝あり（12/09）／v5＝あり・添えの締めと申込の手順の文を除く（12/10） */
export function applyInviteOf(text: string, ver: "v3" | "v4" | "v5" = "v5"): boolean {
  const t = String(text ?? "").normalize("NFKC");
  if (/お申込み?(?:頂|いただ|下さ|ください|され)|お申込みで(?:お部屋を?)?(?:抑|押さ)え/.test(t)) return true;
  if (ver === "v3") return false;
  const hold = /お申し?込み?し(?:て)?(?:お部屋)?(?:を)?(?:抑|押さ)え/;
  return ver === "v4" ? hold.test(t) : closeSentencesOf(t).some((s) => hold.test(s) && !isAddonCloseSentence(s));
}
/** 同じ書き手の AIX の後、この時間の内の手打ちの通は AIX に添えた文（次のお客様の通より前に限る＝呼ぶ側が渡す prior で決まる） */
export const ADDON_AFTER_AIX_MS = 10 * 60_000;
/** 文に分ける（改行・。！？の後） */
export function closeSentencesOf(text: string): string[] {
  return String(text ?? "").normalize("NFKC").split(/\n|(?<=[。!?])(?![。!?])/).map((s) => s.trim()).filter(Boolean);
}
/** 添えの締め・申込の手順の文か（問いの文は外さない） */
export function isAddonCloseSentence(sentence: string): boolean {
  const s = String(sentence ?? "").normalize("NFKC");
  return ADDON_CLOSE_SENTENCE_RE.test(s) && !/[?？]/.test(s);
}
/** 決めに行く文（添えの締め・申込の手順の文を除く）の最初の1文。無ければ null */
export function closeSentenceOf(text: string, re: RegExp = CLOSE_TEXT_RE): string | null {
  return closeSentencesOf(text).find((s) => re.test(s) && !isAddonCloseSentence(s)) ?? null;
}
/** 手打ちの通が、同じ書き手の AIX の後 10分以内に添えた通か（prior＝同じ番の中で前に送った通・お客様の通を挟まない物だけ渡す） */
export function isAddonAfterAix(m: { at: number; writer: string | null; aix: boolean }, prior: ReadonlyArray<{ at: number; writer: string | null; aix: boolean }>): boolean {
  if (m.aix) return false;
  return prior.some((p) => p.aix && p.writer === m.writer && p.at <= m.at && m.at - p.at <= ADDON_AFTER_AIX_MS);
}
/** 決めに行く AIX の種類（申込の後押し・審査の相談の電話）。application_push/confirm・format はお客様が決めた後の手順＝入れない */
export function isClosingAix(aixType: string | null | undefined, customerText = ""): boolean {
  const t = String(aixType ?? "");
  // 11/23: staff_aix の aix_type には下の形が無い（application_push だけ）＝下の形が分かる時だけ push を決めに行くと数える（60日の申込の AIX は format 42・push 2＝下の形無しで数えると決めた後の申込書まで入る）
  if (t === "application_push/push") return true;
  if (/^phone_call/.test(t) && /審査/.test(customerText)) return true;
  return false;
}
/** ブレインの送る直前の一手が決めに行く一手か（application_push の後押し・審査の相談の電話） */
export function isBrainClosing(action: string | null | undefined, mode: string | null | undefined, customerText = ""): boolean {
  if (mode !== "aix") return false;
  // ブレインの判断の記録には申込の AIX の下の形が無い（application_push だけ）。監査は申込以降の番を外すので、申込の前の application_push は後押し（決めに行く）と見る
  if (action === "application_push") return true;
  return isClosingAix(action, customerText);
}

export type ClosingVerdict = "both" | "missed" | "early" | "neither";
export function closingVerdictOf(takeuchiClose: boolean, brainClose: boolean): ClosingVerdict {
  return takeuchiClose && brainClose ? "both" : takeuchiClose ? "missed" : brainClose ? "early" : "neither";
}

/** 決めに行く番で統括が持っていた材料（digest の欄）の欠け（純関数）。欄が無い・空なら欠け */
export const CLOSING_GRASP_FIELDS: Array<{ key: string; label: string }> = [
  { key: "emo", label: "お客様の気持ち" }, { key: "sig", label: "購買の合図" }, { key: "timeline", label: "入居時期" }, { key: "prop", label: "物件" },
  { key: "concern", label: "不安" }, { key: "cp", label: "申込までの段" }, { key: "op", label: "開いている約束" }, { key: "intent", label: "お客様の意図" },
];
export function graspGapsOf(digest: Record<string, unknown> | null | undefined): string[] {
  const d = digest ?? {};
  return CLOSING_GRASP_FIELDS.filter((f) => { const v = d[f.key]; return v == null || v === "" || (Array.isArray(v) && !v.length); }).map((f) => f.key);
}

/** 監査の1行（scripts/audit-closing-takeuchi.ts の json） */
export type ClosingRow = {
  id: number; conv: string; at: string; takeuchiClose: boolean; closeHow: string | null; brainClose: boolean; brainAct: string | null;
  readiness: number | null; level: string | null; verdict: ClosingVerdict; applied14: boolean | null; gaps: string[];
  /** 7日の窓の外（8〜28日前）にだけある申込予測の合図の鍵 */
  wideHits?: string[];
  /** 2026-11-30 作業員L（#505 土台×場面の表・決めに行くの物差しを場面ごとに）: お客様の番の文の場面（resolveReplyScene） */
  scene?: string | null;
};
/** 決めに行った（または行くべきだった）番の数え（純関数） */
export function closingSummaryOf(rows: readonly ClosingRow[]) {
  const c = (v: ClosingVerdict) => rows.filter((r) => r.verdict === v).length;
  const tk = rows.filter((r) => r.takeuchiClose), br = rows.filter((r) => r.brainClose);
  const reached = (xs: readonly ClosingRow[]) => { const k = xs.filter((r) => r.applied14 != null); return { n: k.length, applied: k.filter((r) => r.applied14).length }; };
  const gapCount: Record<string, number> = {};
  for (const r of tk) for (const g of r.gaps) gapCount[g] = (gapCount[g] ?? 0) + 1;
  return {
    n: rows.length, both: c("both"), missed: c("missed"), early: c("early"), neither: c("neither"),
    takeuchiClose: tk.length, brainClose: br.length,
    /** 主: 決めに行くべき番（竹内さんが決めに行った番）でブレインも決めに行った割合 */
    closeRate: tk.length ? Math.round((c("both") / tk.length) * 1000) / 10 : null,
    /** ブレインが決めに行った番で竹内さんも決めに行った割合（早すぎの裏） */
    brainPrecision: br.length ? Math.round((c("both") / br.length) * 1000) / 10 : null,
    afterTakeuchiClose: reached(tk), afterBrainEarly: reached(rows.filter((r) => r.verdict === "early")),
    gapCount,
  };
}
/** 2026-11-30 作業員L（#505）: 返信の場面ごとの決めに行くの数（作業員A の scripts/lib/closing-by-scene.ts＝地図の場面ごと とは別の軸・両方残す）（純関数）。n＝竹内さん本人の番・closeRate＝竹内さんが決めに行った番でブレインも決めに行った割合 */
export function closingByReplySceneOf(rows: readonly ClosingRow[]): Array<{ scene: string; n: number; takeuchiClose: number; both: number; missed: number; early: number; closeRate: number | null }> {
  const by = new Map<string, ClosingRow[]>();
  for (const r of rows) { const k = r.scene || "(場面なし)"; by.set(k, [...(by.get(k) ?? []), r]); }
  return [...by].map(([scene, xs]) => {
    const s = closingSummaryOf(xs);
    return { scene, n: s.n, takeuchiClose: s.takeuchiClose, both: s.both, missed: s.missed, early: s.early, closeRate: s.closeRate };
  }).sort((a, b) => b.n - a.n || a.scene.localeCompare(b.scene));
}
