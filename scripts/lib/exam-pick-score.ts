// scripts/lib/exam-pick-score.ts — 試験のブレインの予想の朝の答え合わせ（控え exam-brain/score-<晩>.json・次の晩の「必ず読む物」の当たり外れの段）と、
//   quality_daily exit_chain:brain_used・brain_hit・brain_build の3行（数えは純関数・ファイルを読む／書くのは下の「置き場」の4つだけ・LLM 0・DB 0）
//
// 2027-01-02 作業員W2（台帳 #2233・#2253・統括役 01/02 17時と17時台の頼み・竹内さん 01/02 17時台の決め KB 56470b45・cb9a0410「試験用のブレインをちゃんと使うっていうのがもう絶対」）。
//   なぜ: 試験のブレイン（scripts/lib/exam-pick.ts）は毎晩「この外れはこの off を on にすれば直る（見込み p）」と予想する。予想が当たったかを数えて次の晩に戻さないと、
//     当てずっぽうの高い見込みが試験のお金を使い続け、外れから学ぶ輪が閉じない。
// 理解の書面（決まり8）:
//   ①形: 順に行う手（予想を（スイッチ×問題）の組に開く → その晩の1本だけの組の控えで同じスイッチ・同じ問題の動きを引く → 比べられる物だけで数える → 当たり外れの行 → 控え）。
//     組ごとの分かれ道は「比べられた（良くなった／同じ／悪くなった）」か「比べられない（訳6つ）」の2つだけで、どちらも数の表に合流する。
//   ②前提: 入口＝前の晩の控え pick-<晩>.json（PickFile）と one-only の控え（OneResult[]）。使うのは night が控えと同じ晩の組だけ＝引き継いだ予想（carried）も、
//     聞いた晩でなく試した晩（控えの晩）の結果で数える。出口＝score-<晩>.json（lines は次の晩の先頭の calib にそのまま入る）と quality_daily の3行（exit-plan.ts --write が朝に書く）。
//     例外: 控えが無い・壊れている（数えは空）・見込み p が 0〜1 でない・そのスイッチの組が無い（積まれなかった）・組の答えが判定に使えない（ok=false）・組にその問題が無い・
//     答えが比べられない・動いたが確かめ直せていない（oneTallyOf と同じく確かな動きだけ数える）。
//   ③入れ物: quality_daily の1行は value/n と detail＝brain_hit は value=直った組・n=比べた組、割合と brier と base は detail。次の晩の先頭は字の並び（8本・1本120字まで）＝
//     時刻と費用を入れない（毎晩変わる字はキャッシュに当たらない）・お客様の文を入れない（問題の番号・スイッチの名・数・層の札だけ）。作る案の中身（build.what）は
//     quality_daily に入れない（言葉を LLM が書く＝物件の名や会話の字が混ざりうる）＝場所の札と番号だけ。中身は控え（手元）にだけ残る。
//   ④言い直し:「ブレインが『これを on にすればこの外れが直る』と言った組のうち、1本だけ on で確かに直った割合を、何でもない問題が直る割合（base）と比べ、見込みの付け方が
//     高すぎたか低すぎたかを次の晩のブレインに一番先に読ませる。比べられなかった組は数に入れず、訳ごとの数だけ出す」。
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { buildsOf, PICK_DIR, pickFileOf, type MissPick, type PickFile } from "./exam-pick";
import { mergeOneResults, oneLabelOf, type OneResult } from "./one-only";

/** 組ごとの訳（比べられた3つ＋比べられない6つ） */
export type PickRowWhy = "良くなった" | "同じ" | "悪くなった" | "組が無い" | "組の答えが使えない" | "組に問題が無い" | "答えが比べられない" | "確かめ直せていない" | "見込みが読めない";
export const PICK_NOT_COMPARED: readonly PickRowWhy[] = ["組が無い", "組の答えが使えない", "組に問題が無い", "答えが比べられない", "確かめ直せていない", "見込みが読めない"];
export type PickScoreRow = { sw: string; id: string; p: number | null; /** true＝確かに良くなった・false＝同じか悪くなった・null＝比べられない */ moved: boolean | null; why: PickRowWhy; carried?: string; layer?: string };
export type PickScore = {
  night: string | null;
  /** 比べられた組（スイッチ×問題）の数 */ n: number;
  /** そのうち確かに良くなった組 */ hit: number;
  /** そのうち悪くなった組（直ると読んだのに壊した） */ worse: number;
  /** 比べられた組の見込みの平均 */ pMean: number | null;
  /** hit / n */ rateMoved: number | null;
  /** 比べられた組の (p − 直った?1:0)² の平均（0 が一番よい・いつも 0.5 と言うと 0.25） */ brier: number | null;
  /** その晩の全部の1本だけの組の全部の問題（比べられた物）で良くなった割合 */ base: number | null; baseN: number;
  /** 引き継いだ予想のうち比べられた組 */ carried: number;
  /** 比べられない組（n に入れない）と訳ごとの数 */ notCompared: number; notComparedBy: Partial<Record<PickRowWhy, number>>;
  rows: PickScoreRow[];
};
const r3 = (x: number): number => Math.round(x * 1000) / 1000;
const meanOf = (xs: readonly number[]): number | null => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const clip = (s: unknown, n: number): string => { const t = String(s ?? "").replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

/** 答え合わせ（純関数）。同じ問題×同じスイッチの予想は1つ（先の番の物）。1本だけの組は控えと同じ晩の物だけ・同じスイッチの何回分かは mergeOneResults の決まりで1つに */
export function scorePicks(pick: PickFile | null | undefined, ones: readonly OneResult[]): PickScore {
  const night = pick?.night ?? null;
  const same = night ? ones.filter((r) => r?.v === 1 && r.night === night) : [];
  const merged = mergeOneResults(same);
  const rows: PickScoreRow[] = [], seen = new Set<string>();
  for (const m of pick?.misses ?? []) for (const x of m?.picks ?? []) {
    const id = String(m?.id ?? "").trim(), sw = String(x?.sw ?? "").trim(), k = `${id}\u0000${sw}`;
    if (!id || !sw || seen.has(k)) continue;
    seen.add(k);
    const p = typeof x.p === "number" && Number.isFinite(x.p) && x.p >= 0 && x.p <= 1 ? x.p : null;
    const g = merged.get(sw), q = g?.problems.find((y) => y.id === id);
    const why: PickRowWhy = !g ? (same.some((r) => r.switch === sw) ? "組の答えが使えない" : "組が無い")
      : !q ? "組に問題が無い" : q.move === "比べられない" ? "答えが比べられない" : q.move !== "同じ" && !q.sure ? "確かめ直せていない" : p === null ? "見込みが読めない" : q.move;
    rows.push({ sw, id, p, moved: why === "良くなった" ? true : why === "同じ" || why === "悪くなった" ? false : null, why, ...(m.carried ? { carried: m.carried } : {}), ...(m.layer ? { layer: clip(m.layer, 20) } : {}) });
  }
  const cmp = rows.filter((r): r is PickScoreRow & { p: number; moved: boolean } => r.moved !== null && r.p !== null);
  let baseN = 0, baseUp = 0;
  for (const g of merged.values()) for (const q of g.problems) { if (q.move === "比べられない" || (q.move !== "同じ" && !q.sure)) continue; baseN++; if (q.move === "良くなった") baseUp++; }
  const hit = cmp.filter((r) => r.moved).length, pm = meanOf(cmp.map((r) => r.p)), br = meanOf(cmp.map((r) => (r.p - (r.moved ? 1 : 0)) ** 2));
  const notComparedBy: Partial<Record<PickRowWhy, number>> = {};
  for (const r of rows) if (r.moved === null) notComparedBy[r.why] = (notComparedBy[r.why] ?? 0) + 1;
  return {
    night, n: cmp.length, hit, worse: cmp.filter((r) => r.why === "悪くなった").length,
    pMean: pm == null ? null : r3(pm), rateMoved: cmp.length ? r3(hit / cmp.length) : null, brier: br == null ? null : r3(br),
    base: baseN ? r3(baseUp / baseN) : null, baseN, carried: cmp.filter((r) => r.carried).length,
    notCompared: rows.length - cmp.length, notComparedBy, rows,
  };
}

// ─── 次の晩の先頭（必ず読む物の「前の晩までのあなたの予想の当たり外れ」） ───
export const PICK_SCORE_LINES_MAX = 8;
export const PICK_SCORE_LINE_MAX = 120;
/** 見込みの段。段ごとの当たりの割合を段の見込みの平均と比べ、差が PICK_SCORE_CALIB_GAP より大きい時だけ付けすぎ／低すぎと言う（2組より少ない段は言わない） */
const P_BANDS = [{ lo: 0.5, hi: 1.01, ja: "0.5 以上" }, { lo: 0.2, hi: 0.5, ja: "0.2〜0.5" }, { lo: 0, hi: 0.2, ja: "0.2 未満" }] as const;
export const PICK_SCORE_CALIB_GAP = 0.15;
const pS = (p: number | null): string => (p == null ? "？" : String(Math.round(p * 100) / 100));
const pct = (x: number | null): string => (x == null ? "？" : `${Math.round(x * 100)}%`);
const cut = (s: string): string => (s.length > PICK_SCORE_LINE_MAX ? `${s.slice(0, PICK_SCORE_LINE_MAX - 1)}…` : s);
/** 見込みの高い順・同じなら問題の番号・スイッチの名の順（毎朝同じ字になる） */
const byP = (a: { p: number; id: string; sw: string }, b: { p: number; id: string; sw: string }): number => b.p - a.p || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0) || (a.sw < b.sw ? -1 : a.sw > b.sw ? 1 : 0);

/** 当たり外れの行（純関数・8本まで・1本120字まで・時刻と費用とお客様の文を入れない）。並び: 全体 → 見込みの段 → 悪くなった → 同じ層で直らない → 高い見込みの外れ → 直った */
export function pickScoreLines(s: PickScore): string[] {
  if (!s.rows.length) return [];
  if (!s.n) {
    const top = Object.entries(s.notComparedBy).sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0)).slice(0, 3).map(([k, v]) => `${k} ${v}`).join("・");
    return [cut(`前の晩の予想 ${s.rows.length}組は1組も比べられなかった（${top}）＝当たり外れはまだ分からない。見込みは控えめに付ける`)];
  }
  const out: string[] = [], cmp = s.rows.filter((r): r is PickScoreRow & { p: number; moved: boolean } => r.moved !== null && r.p !== null);
  const lift = s.rateMoved != null && s.base != null ? s.rateMoved - s.base : null;
  out.push(`全体: 予想した ${s.n}組のうち直った ${s.hit}組（${pct(s.rateMoved)}・見込みの平均 ${pS(s.pMean)}）${s.base != null ? `・何でもない問題が直る割合 ${pct(s.base)}` : ""}${lift == null ? "" : lift > 0.05 ? "＝予想は効いている" : lift < -0.05 ? "＝予想の方が低い（狙いがずれている）" : "＝差が無い（当てずっぽうに近い）"}`);
  for (const b of P_BANDS) {
    const xs = cmp.filter((r) => r.p >= b.lo && r.p < b.hi);
    if (xs.length < 2) continue;
    const h = xs.filter((r) => r.moved).length, rate = h / xs.length, pm = meanOf(xs.map((r) => r.p)) ?? 0;
    out.push(rate < pm - PICK_SCORE_CALIB_GAP ? `見込み ${b.ja}は ${xs.length}組中${h}組しか当たらなかった（付けすぎ）` : rate > pm + PICK_SCORE_CALIB_GAP ? `見込み ${b.ja}は ${xs.length}組中${h}組当たった（低すぎ＝もっと高く付けてよい）` : `見込み ${b.ja}は ${xs.length}組中${h}組当たった（合っている）`);
  }
  for (const r of cmp.filter((x) => x.why === "悪くなった").sort(byP).slice(0, 2)) out.push(`${r.id}: ${r.sw} ${pS(r.p)} → 悪くなった（直ると読んだ番を壊した＝このスイッチの説明を読み直す）`);
  const byLayer = new Map<string, typeof cmp>();
  for (const r of cmp) if (r.layer) byLayer.set(r.layer, [...(byLayer.get(r.layer) ?? []), r]);
  for (const [layer, xs] of [...byLayer].sort((a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1))) {
    const ids = [...new Set(xs.map((r) => r.id))];
    if (ids.length >= 2 && xs.length >= 3 && !xs.some((r) => r.moved)) out.push(`層「${layer}」の ${ids.slice(0, 4).join("・")}${ids.length > 4 ? ` ほか${ids.length - 4}` : ""} は ${xs.length}組試して0組＝候補に直す物が無い（build に根を書く）`);
  }
  for (const r of cmp.filter((x) => x.why === "同じ" && x.p >= 0.5).sort(byP).slice(0, 2)) out.push(`${r.id}: ${r.sw} ${pS(r.p)} → 直らなかった（見込みが高すぎた）`);
  for (const r of cmp.filter((x) => x.moved).sort(byP).slice(0, 3)) out.push(`${r.id}: ${r.sw} ${pS(r.p)} → 直った`);
  return out.slice(0, PICK_SCORE_LINES_MAX).map(cut);
}

export type PickScoreFile = {
  v: 1; night: string; n: number; hit: number; pMean: number | null; rateMoved: number | null; brier: number | null; base: number | null;
  rows: Array<{ sw: string; id: string; p: number | null; moved: boolean | null; why: string }>; lines: string[];
};
/** 控えの形（純関数）。晩の分からない数え（控えが無い）は null＝書かない */
export function pickScoreFileOf(s: PickScore): PickScoreFile | null {
  if (!s.night) return null;
  return { v: 1, night: s.night, n: s.n, hit: s.hit, pMean: s.pMean, rateMoved: s.rateMoved, brier: s.brier, base: s.base, rows: s.rows.map(({ sw, id, p, moved, why }) => ({ sw, id, p, moved, why })), lines: pickScoreLines(s) };
}

// ─── quality_daily exit_chain:brain_*（exit-plan.ts --write が朝に書く・1日の上書き） ───
// 表の決まり quality_daily_scope_chk は scope が takeuchi・all・draft・employee だけ（app/lib/quality-daily-scope の QD_SCOPES）＝中身の名は物差しの名に入れ、scope は all
//   （統括役 01/02 の決め「案イ」と同じ形・qdScopeIntoMetric の後と同じ名前）
export type BrainQdKey = "brain_used" | "brain_hit" | "brain_build";
export const BRAIN_QD_KEYS: readonly BrainQdKey[] = ["brain_used", "brain_hit", "brain_build"];
export const BRAIN_QD_METRICS = BRAIN_QD_KEYS.map((k) => `exit_chain:${k}` as const);
export type BrainQdRow = { metric: `exit_chain:${BrainQdKey}`; scope: "all"; value: number; n: number; detail: Record<string, unknown>; day?: string; source?: string };
/**
 * 3行（純関数）。stackedLabels＝その晩に積んだ1本だけの組の名（oneLabelOf・出口の計画の控えの runs[].queued）。day と source を渡せばそのまま upsert できる形・渡さなければ呼ぶ側が足す。
 *   night＝積んだ晩（組の名の MMDD）。既定は控えの晩。計画が前の晩の控えで並べた時（今夜の控えが無い晩）は積んだ晩を渡す（渡さないと名が合わず 0 に見える）
 *   brain_used: value＝積んだ組のうち試験のブレインの並び（rank）にあるスイッチの組・n＝積んだ組（控えが無い晩は value 0 と訳）
 *   brain_hit: value＝予想した組のうち確かに直った組・n＝比べられた組（割合・brier・base・比べられない訳は detail）
 *   brain_build: value＝候補で直らない番の作る案の数（exam-pick.buildsOf）・n＝読んだ外れの番（作る案の中身は入れず、場所の札と番号だけ）
 */
export function brainQdRowsOf(pick: PickFile | null | undefined, stackedLabels: Iterable<string>, score: PickScore, o: { day?: string; source?: string; night?: string } = {}): BrainQdRow[] {
  const stacked = [...new Set([...stackedLabels].map(String))].sort();
  const stackNight = o.night ?? pick?.night ?? null, mmdd = stackNight ? stackNight.slice(5).replace("-", "") : "";
  const rankOf = new Map((pick?.rank ?? []).map((r) => [oneLabelOf(r.sw, mmdd), r] as const));
  const fromRank = stacked.filter((l) => rankOf.has(l)), builds = pick ? buildsOf(pick) : [];
  const where: Record<string, number> = {};
  for (const b of builds) { const k = clip(b.where, 40) || "（場所なし）"; where[k] = (where[k] ?? 0) + 1; }
  const at = { ...(o.day ? { day: o.day } : {}), ...(o.source ? { source: o.source } : {}), scope: "all" as const };
  const lift = score.rateMoved != null && score.base != null ? r3(score.rateMoved - score.base) : null;
  return [
    { ...at, metric: "exit_chain:brain_used", value: fromRank.length, n: stacked.length, detail: pick
      ? { night: pick.night, ...(stackNight && stackNight !== pick.night ? { stackNight } : {}), mode: pick.mode, basedOn: pick.basedOn, misses: pick.misses.length, carried: pick.misses.filter((m) => m.carried).length, failed: pick.failed.length,
          rank: pick.rank.slice(0, 8).map((r) => ({ sw: r.sw, score: r.score, ids: r.ids.length })), fromRank, notFromRank: stacked.filter((l) => !rankOf.has(l)),
          head: { chars: pick.head.chars, hash: pick.head.hash, sections: pick.head.sections.length }, usage: pick.usage }
      : { pick: false, why: "控えが無い（試験のブレインが流れていない・EXAM_PICK=off・控えが壊れている）", notFromRank: stacked } },
    { ...at, metric: "exit_chain:brain_hit", value: score.hit, n: score.n, detail: {
      night: score.night, pMean: score.pMean, rateMoved: score.rateMoved, brier: score.brier, base: score.base, baseN: score.baseN, lift, worse: score.worse, carried: score.carried,
      notCompared: score.notCompared, notComparedBy: score.notComparedBy, rows: score.rows.slice(0, 60).map(({ sw, id, p, moved, why }) => ({ sw, id, p, moved, why })) } },
    { ...at, metric: "exit_chain:brain_build", value: builds.length, n: pick?.misses.length ?? 0, detail: { night: pick?.night ?? null, byWhere: where, ids: builds.slice(0, 20).map((b) => b.id) } },
  ];
}

// ─── 置き場（ファイルを読む・書くのはここの4つだけ） ───
export const pickScorePathOf = (cacheRoot: string, night: string): string => join(cacheRoot, PICK_DIR, `score-${night}.json`);
const isNight = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
/** 控えの JSON を読む形にそろえる（純関数）。形が違えば null（書きかけ・古い版）。mode は on 以外を shadow（並べに使わない側）に寄せる */
export function pickOfJson(j: unknown): PickFile | null {
  const o = j as Partial<PickFile> | null;
  if (!o || typeof o !== "object" || o.v !== 1 || !isNight(o.night) || !Array.isArray(o.misses) || !Array.isArray(o.rank)) return null;
  const misses = (o.misses as unknown[]).filter((m): m is MissPick => !!m && typeof m === "object" && typeof (m as MissPick).id === "string")
    .map((m) => ({ ...m, picks: Array.isArray(m.picks) ? m.picks.filter((x) => !!x && typeof x.sw === "string") : [] }));
  const rank = (o.rank as unknown[]).filter((r): r is PickFile["rank"][number] => !!r && typeof r === "object" && typeof (r as { sw?: unknown }).sw === "string")
    .map((r) => ({ sw: r.sw, score: Number(r.score) || 0, ids: Array.isArray(r.ids) ? r.ids.map(String) : [] }));
  const h = (o.head ?? {}) as Partial<PickFile["head"]>, u = (o.usage ?? {}) as Partial<PickFile["usage"]>;
  return {
    v: 1, night: o.night, at: String(o.at ?? ""), basedOn: String(o.basedOn ?? ""), mode: o.mode === "on" ? "on" : "shadow",
    head: { chars: Number(h.chars) || 0, hash: String(h.hash ?? ""), sections: Array.isArray(h.sections) ? h.sections : [] },
    misses, failed: Array.isArray(o.failed) ? o.failed : [], rank, usage: { calls: Number(u.calls) || 0, usd: Number(u.usd) || 0, hit: Number(u.hit) || 0 },
  };
}
/** その晩の控え（pick-<晩>.json）。無い・読めない時は null */
export function readPickFile(cacheRoot: string, night: string): PickFile | null {
  try { return pickOfJson(JSON.parse(readFileSync(pickFileOf(cacheRoot, night), "utf8"))); } catch { return null; }
}
/** 答え合わせの控えを書く（書きかけを読ませない＝別の名に書いてから置き換える）。書いた場所を返す */
export function writePickScore(cacheRoot: string, f: PickScoreFile): string {
  const p = pickScorePathOf(cacheRoot, f.night), tmp = `${p}.tmp`;
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(tmp, JSON.stringify(f));
  renameSync(tmp, p);
  return p;
}
/**
 * 朝の答え合わせ（exit-plan.ts --write が呼ぶ）: その晩の控えを読み、1本だけの組の控えで数え、score-<晩>.json に書く（朝に2回流れたら後の回が上書き）。
 *   ones は readOneResults の全部でよい（判定に使えない組・ほかの晩の組はこの中で外す）。控えが無い晩は書かない（path null）
 */
export function morningPickCheck(cacheRoot: string, night: string, ones: readonly OneResult[]): { pick: PickFile | null; score: PickScore; file: PickScoreFile | null; path: string | null } {
  const pick = readPickFile(cacheRoot, night), score = scorePicks(pick, ones), file = pick ? pickScoreFileOf(score) : null;
  return { pick, score, file, path: file ? writePickScore(cacheRoot, file) : null };
}
/** 次の晩の先頭の当たり外れ（HeadInput.calib）: 今夜より前で一番新しい score-<晩>.json の lines（無ければ []・8本・1本120字まで） */
export function calibLinesOf(cacheRoot: string, night: string): { from: string | null; lines: string[] } {
  const dir = join(cacheRoot, PICK_DIR);
  if (!existsSync(dir)) return { from: null, lines: [] };
  const keys = readdirSync(dir).map((f) => f.match(/^score-(\d{4}-\d{2}-\d{2})\.json$/)?.[1]).filter((k): k is string => !!k && k < night).sort();
  for (const k of keys.reverse()) {
    try {
      const j = JSON.parse(readFileSync(join(dir, `score-${k}.json`), "utf8")) as Partial<PickScoreFile>;
      if (j?.v === 1 && Array.isArray(j.lines)) return { from: k, lines: j.lines.filter((x): x is string => typeof x === "string" && !!x.trim()).slice(0, PICK_SCORE_LINES_MAX).map(cut) };
    } catch { /* 書きかけ＝その前の晩を見る */ }
  }
  return { from: null, lines: [] };
}
