// scripts/lib/ask-second-takeuchi.ts — 竹内さんの指示から「最善の方法」を考える材料を引く時の純関数（台帳 #1827・KB f0245bdf・LLM も DB も使わない）
//
// 2026-12-26 統括役（竹内さん 12/26 11時「設計知見と第二の竹内協力してさ、指示とかあったらそこ最善の方法を考えて俺に言ってもらったら一番いい」）:
//   台本 scripts/ask-second-takeuchi.ts が、竹内さんの言葉から語を取り、第2の竹内の記録・統括役の予想の外れ・台帳の行を語の重なりで並べる。
//   語の取り方: 漢字・カタカナ・英数字の2字以上の続き（ひらがなで切る）。どの行にも出る語（竹内・第2 など）は数えない。

/** どの記録にも出るので並べに効かない語（引く語から外す） */
export const ASK_STOPWORDS: ReadonlySet<string> = new Set([
  "竹内", "竹内さん", "第2", "第二", "お願い", "部分", "感じ", "形", "今", "今後", "全部", "ちゃんと", "そこ", "ここ", "これ", "それ",
  "最善", "方法", "指示", "設計", "知見", "協力", "連携", "全然", "同様",
]);

/**
 * 竹内さんの言葉から引く語（出た順・同じ語は1つ・最大 max 個）。
 *   漢字の続きは2字ずつに分ける（「土台整えたら」の「土台整」→「土台」・「内覧挨拶」→「内覧」「挨拶」＝送り仮名の前の字で語が切れないため）。
 *   カタカナと英数字の続きはそのまま（ボタン・ピッカー・AIX）
 */
export function askKeywordsOf(q: string, max = 10): string[] {
  const runs = q.normalize("NFKC").match(/[一-龯々〆ヵヶ]{2,}|[ァ-ヴー]{2,}|[A-Za-z][A-Za-z0-9_]{1,}|[0-9]+[A-Za-z]+/g) ?? [];
  const words = runs.flatMap((r) => (/^[一-龯々〆ヵヶ]+$/.test(r) && r.length >= 3 ? Array.from({ length: Math.floor(r.length / 2) }, (_, i) => r.slice(2 * i, 2 * i + 2)) : [r]));
  const out: string[] = [];
  for (const w of words) {
    if (ASK_STOPWORDS.has(w) || out.includes(w)) continue;
    out.push(w);
    if (out.length >= max) break;
  }
  return out;
}

/** 文に入っている語の重み（3字以上は 1.5・英字は大小を問わない） */
export function overlapScore(text: string, kws: ReadonlyArray<string>): { score: number; hit: string[] } {
  const t = (text ?? "").normalize("NFKC").toLowerCase();
  const hit = kws.filter((k) => t.includes(k.toLowerCase()));
  return { score: hit.reduce((s, k) => s + (k.length >= 3 ? 1.5 : 1), 0), hit };
}

/** 重なりで並べる（0 は落とす・同点は新しい順） */
export function rankByOverlap<T>(rows: ReadonlyArray<T>, textOf: (r: T) => string, atOf: (r: T) => string | null | undefined, kws: ReadonlyArray<string>, k: number): Array<{ row: T; score: number; hit: string[] }> {
  return rows
    .map((row) => ({ row, ...overlapScore(textOf(row), kws) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || Date.parse(atOf(b.row) ?? "") - Date.parse(atOf(a.row) ?? "") || 0)
    .slice(0, k);
}

/** PostgREST の or= に入れる ilike の並び（語に , ( ) が無い物だけ・最大 max） */
export function ilikeOrOf(col: string | string[], kws: ReadonlyArray<string>, max = 8): string {
  const cols = Array.isArray(col) ? col : [col];
  const safe = kws.filter((k) => !/[,()*%\\]/.test(k)).slice(0, max);
  return safe.flatMap((k) => cols.map((c) => `${c}.ilike.*${k}*`)).join(",");
}

/** 並べる考え（scenes に work＝仕事の進め方・text＝thoughtEmbedText・vec＝埋め込み） */
export type AskThought = { id: string; scenes?: ReadonlyArray<string> | null; text: string; vec: number[] | null };
export type AskThoughtRank<T> = { row: T; sim: number | null; overlap: number; hit: string[] };
/**
 * 第2の竹内の考えを、仕事の進め方（場面 work）とお客様の番に分けて近い順に k 本ずつ（台帳 #1827）。
 *   問いの埋め込みがあり、全部の考えに埋め込みがある時だけ近さで並べる（by: embedding）。1本でも欠けたら全部を語の重なりで並べる（by: overlap）
 *   ＝近さと語の重なりを混ぜない（尺度が違う・2026-12-26 に埋め込みが全部空のまま近さで並べ、並びが表の順のままだった穴）。同点は id の順
 */
export function rankThoughts<T extends AskThought>(rows: ReadonlyArray<T>, qv: number[] | null, kws: ReadonlyArray<string>, k: { work: number; other: number }, cos: (a: number[], b: number[]) => number): { work: AskThoughtRank<T>[]; other: AskThoughtRank<T>[]; by: "embedding" | "overlap" } {
  const by: "embedding" | "overlap" = qv && rows.length && rows.every((r) => Array.isArray(r.vec) && r.vec.length === qv.length) ? "embedding" : "overlap";
  const scored = rows.map((row) => {
    const ov = overlapScore(row.text, kws);
    return { row, sim: by === "embedding" ? cos(qv as number[], row.vec as number[]) : null, overlap: ov.score, hit: ov.hit };
  });
  const key = (x: AskThoughtRank<T>) => (by === "embedding" ? x.sim ?? -1 : x.overlap);
  const sorted = [...scored].sort((a, b) => key(b) - key(a) || a.row.id.localeCompare(b.row.id));
  const isWork = (r: T) => (r.scenes ?? []).includes("work");
  const pick = (want: boolean, n: number) => sorted.filter((x) => isWork(x.row) === want && (by === "embedding" || x.overlap > 0)).slice(0, Math.max(0, n));
  return { work: pick(true, k.work), other: pick(false, k.other), by };
}

/** 1行に収める（改行を空白に・頭 n 字） */
export function oneLine(s: string | null | undefined, n = 90): string {
  const t = (s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n)}…` : t;
}

/** 竹内さんに伝える「最善の方法」の見出し（KB f0245bdf ⑤⑥） */
export const BEST_WAY_HEADINGS: ReadonlyArray<string> = [
  "今ある物と重なり（設計知見と台帳の id）",
  "新しく足す所（言葉のうち、今ある物で足りない所）",
  "一番効く順（土台→細分化→重要・根本から）",
  "やらない事（重ねて作る・決めとぶつかる・費用が見合わない）",
  "食い違い（決めどうし・統括の言葉はそのまま見せる）",
  "見込み（物差し・今の数・幅・日数）",
  "聞く1つと予想（無ければ聞かない・予想は ai_verdict に）",
];
