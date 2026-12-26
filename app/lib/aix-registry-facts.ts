// app/lib/aix-registry-facts.ts — AIX をデータベースで管理する表（aix_registry）の事実を、ブレインの AIX の一覧のボタンの行の下に1行ずつ足す（純関数・DB なし）
//
// 2026-12-27 作業員W1（台帳 #1771・柱6・竹内さん d9c1b1f7「抜けないないようにちゃんと実行と反映していくように」・統括役 12/27 6時台「読む所の配線を進めて OK・
//   表が使えない時にも落ちない形」）: スイッチ BRAIN_AIX_REGISTRY_FACTS（段で読む・既定 off）。
//   ①形＝順に行う手（一覧の文を作る → ボタンの行ごとに表の事実を探す → あれば行の下に1行）。分かれ道は「表の事実が無い・読めない・少ない」の時に何も足さないだけ
//   ②前提＝前: 表は scripts/aix-registry-build.ts が作る（竹内さんの押した番が基準）。読むのは aix-registry-facts-server.ts（サーバーで6時間ごと・読めない時は1時間あけて読み直す）。
//      後: 足した行の数は印 material_marks.aix_registry_facts（aix-catalog-map.catalogMapMarkInto から立てる）＝届いた番が数えられる
//   ③入れ物＝一覧の文（catalogBlockForBrain → catalogBlockWithPickerMap）。ボタンの行「- <aix>【<ボタン名>】」の下に「    ・竹内さんの番（事実）: …」。
//      表の行のボタン名が一覧の行に無い（ボタンだけの行の合わせた名前・審査についての名前の付け替え）時は、その種類の最初の行に足す
//   ④竹内さんの言葉の言い直し: 「なぜここで押すのかを理解できていない」→ ボタンごとに、竹内さんが押した番の数と、その時のブレインの判断が同じボタンだったか・
//      違った時に何と言っていたかを、規則でなく事実としてブレインが読めるようにする（決めるのはブレイン）
//   off（既定）は一覧と1文字も変わらない。表が無い・空・読めない時も一覧のまま。
import { stagedOnGlobal } from "./staged-global";

type Env = Record<string, string | undefined>;
export const AIX_REGISTRY_FACTS_SWITCH = "BRAIN_AIX_REGISTRY_FACTS";
/** 足す行の頭（印の数え・試験で使う） */
export const AIX_REGISTRY_FACTS_HEAD = "・竹内さんの番（事実）: ";
/** 竹内さんの押した番がこれより少ないボタンには足さない・ブレインの当たりはブレインの判断がある番がこれ以上の時だけ書く */
export const AIX_REGISTRY_FACTS_MIN = { owner: 3, brain: 5 } as const;
/** 足す行の合計の上限（字）。プロンプトを膨らませすぎない */
export const AIX_REGISTRY_FACTS_MAX_CHARS = 1200;

export function aixRegistryFactsOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  return stagedOnGlobal(AIX_REGISTRY_FACTS_SWITCH, env);
}

/** 表の1行のうち一覧に使う所（aix_registry の is_current の行） */
export type RegistryFactRow = { aixType: string; button: string; ownerN: number; brainN: number; typeHit: number; miss: Record<string, number> };

const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);
/** DB の行（aix_type, button, owner_n, brain_n, brain_type_hit, miss_brain_top）から一覧に使う形へ（形の合わない行は捨てる） */
export function registryFactRowsFrom(rows: ReadonlyArray<Record<string, unknown>>): RegistryFactRow[] {
  const out: RegistryFactRow[] = [];
  for (const r of rows) {
    const aixType = typeof r.aix_type === "string" ? r.aix_type.trim() : "";
    if (!aixType) continue;
    const m = r.miss_brain_top && typeof r.miss_brain_top === "object" && !Array.isArray(r.miss_brain_top) ? (r.miss_brain_top as Record<string, unknown>) : {};
    const miss: Record<string, number> = {};
    for (const [k, v] of Object.entries(m)) { const n = num(v); if (k && n > 0) miss[k] = n; }
    out.push({ aixType, button: typeof r.button === "string" ? r.button : "", ownerN: num(r.owner_n), brainN: num(r.brain_n), typeHit: num(r.brain_type_hit), miss });
  }
  return out;
}

type Agg = { ownerN: number; brainN: number; typeHit: number; miss: Map<string, number> };
const emptyAgg = (): Agg => ({ ownerN: 0, brainN: 0, typeHit: 0, miss: new Map<string, number>() });
const addRow = (a: Agg, r: RegistryFactRow) => {
  a.ownerN += r.ownerN; a.brainN += r.brainN; a.typeHit += r.typeHit;
  // 外れた時の判断はボタンの種類にまとめる（ピッカーの鍵は「種類/値」・返信は「返信」）
  for (const [k, n] of Object.entries(r.miss)) { const b = k.split("/")[0]; a.miss.set(b, (a.miss.get(b) ?? 0) + n); }
};

/** 1つのボタンの行の下に足す1行（竹内さんの番が少ない時は空） */
export function registryFactLine(a: { ownerN: number; brainN: number; typeHit: number; miss: ReadonlyMap<string, number> }): string {
  if (a.ownerN < AIX_REGISTRY_FACTS_MIN.owner) return "";
  const parts = [`このボタンを押した ${a.ownerN}番`];
  if (a.brainN >= AIX_REGISTRY_FACTS_MIN.brain) {
    parts.push(`その時あなたの判断があった ${a.brainN}番で同じボタン ${a.typeHit}（${Math.round((a.typeHit / a.brainN) * 100)}%）`);
    const miss = [...a.miss.entries()].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])).slice(0, 3);
    if (miss.length) parts.push(`違った時のあなたの判断: ${miss.map(([k, n]) => `${k} ${n}`).join("／")}`);
  }
  return `    ${AIX_REGISTRY_FACTS_HEAD}${parts.join("・")}`;
}

const BUTTON_LINE = /^- ([a-z_]+)【([^】]*)】/;
/**
 * 一覧の文のボタンの行の下に表の事実を1行ずつ足す。facts が無い・空・足す行が無い時は block をそのまま返す。
 *   表の行のボタン名が一覧の行に無い時は、その種類の最初の行にまとめる（同じ種類の行が複数ある 物件確認した 等）
 */
export function appendRegistryFacts(block: string, facts: ReadonlyArray<RegistryFactRow> | null | undefined): string {
  if (!block || !facts || !facts.length) return block;
  const lines = block.split("\n");
  const shown = new Map<string, string[]>(); // 種類 → 一覧に出ているボタン名（出た順）
  for (const l of lines) { const m = BUTTON_LINE.exec(l); if (m) shown.set(m[1], [...(shown.get(m[1]) ?? []), m[2]]); }
  if (!shown.size) return block;
  const agg = new Map<string, Agg>(); // "種類|ボタン名"
  for (const r of facts) {
    const btns = shown.get(r.aixType);
    if (!btns) continue;
    const k = `${r.aixType}|${btns.includes(r.button) ? r.button : btns[0]}`;
    const a = agg.get(k) ?? emptyAgg();
    addRow(a, r);
    agg.set(k, a);
  }
  const out: string[] = [];
  const done = new Set<string>();
  let used = 0, added = 0;
  for (const l of lines) {
    out.push(l);
    const m = BUTTON_LINE.exec(l);
    if (!m) continue;
    const k = `${m[1]}|${m[2]}`;
    if (done.has(k)) continue;
    done.add(k);
    const a = agg.get(k);
    const fl = a ? registryFactLine(a) : "";
    if (!fl || used + fl.length > AIX_REGISTRY_FACTS_MAX_CHARS) continue;
    out.push(fl); used += fl.length + 1; added++;
  }
  return added ? out.join("\n") : block;
}

/** 印: 一覧に足した事実の行の数（無ければ立てない） */
export function registryFactsMarkInto(marks: Record<string, number>, catalogText: string): void {
  const n = String(catalogText ?? "").split(AIX_REGISTRY_FACTS_HEAD).length - 1;
  if (n > 0) marks.aix_registry_facts = n;
}

// ─── サーバーで読んだ事実の置き場（globalThis・読むのは aix-registry-facts-server.ts） ──────────────────────────
export type RegistryFactsCache = { at: number; rows: RegistryFactRow[]; failedAt?: number };
type G = { __aixRegistryFacts?: RegistryFactsCache | null };
export function registryFactsCache(): RegistryFactsCache | null {
  return (globalThis as G).__aixRegistryFacts ?? null;
}
export function setRegistryFactsCache(c: RegistryFactsCache | null): void {
  (globalThis as G).__aixRegistryFacts = c;
}
