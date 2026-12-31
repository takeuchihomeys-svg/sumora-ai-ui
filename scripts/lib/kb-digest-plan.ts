// scripts/lib/kb-digest-plan.ts — 分野の「今の決まり」のまとめ（design_rules_digest）を memory/rules_digest_<分野>.md に写す時の決め（台帳 #1701・LLM なし・DB に書かない）
//
// 2026-12-25 作業員W1（台帳 #1701・統括役 12/25 09:30 の頼み・本番 DB で確かめた事実から）:
//   ① 本番の design_rules_digest は17行。日本語の分野9行（generated_at 12/20 19:43 UTC）と英語の分野8行（aix・brain・cost・estimate・extension・reply・search・viewing・
//      11/13 15:50 UTC・中身は「この分野の現行 0行」の空の版）。scripts/kb-digest.ts の writeDigestFiles は両方を同じ memory/rules_digest_<x>.md に書き
//      （AREA_FILE に無い英語の名もそのままファイル名）、読みの並びで後に来た行が勝っていた → cost・estimate・extension・viewing の4ファイルが 11/13 の空の版（3.6KB）の
//      まま 11/14 からコミットされていた（作業の前に読む「今の決まり」が空）。
//      → 書く先のファイルごとに generated_at が一番新しい行だけ使う（pickDigestRows・同じ時刻は AREA_FILE の日本語の分野を先・読みの並びに依らない）。
//        DB の古い行は消さない（竹内さんなしで消さない）＝コードで無視し、無視した行は画面に出す。
//   ② まとめは週1回（vercel.json "40 19 * * 0"＝月曜 04:40 JST の /api/cron/design-knowledge）だけ作られる＝その後の P0/P1 の決めは次の月曜まで、どの分野のまとめにも
//      入らない（根本①「決めたのに届いていない」・12/21 04:43 より後の 12/24・12/25 の竹内さんの決めの全部）。
//      → --write の時、分野のファイルの終わりに「まだ週のまとめに入っていない新しい決まり」の塊を足す（pendingBlock）。読みは is_current かつ priority<=1 かつ
//        created_at > その分野の generated_at だけ（readPendingRules・昼でも軽い読み・全件は読まない）。分野は buildDigest と同じ AREAS（areasOf）、
//        P0（札「絶対・最優先」の段）は buildDigest の★と同じく全部の分野に出す、行は buildDigest と同じ digestLine。分野の外（要確認・英語の名）には足さない。
//   ③ 古さの1行: 流れの点検の行 kb_digest_fresh（kbDigestFacts → kbDigestVerdict）。赤の線は KB_DIGEST_STALE_DAYS の注。
//   (i) 2026-12-25 統括役 10:07: どの分野にも当たらない P1（横断の決まり・isCrossRule）は P0 と同じく全部の分野に出す（週の cron の buildDigest にも同じ節）。
//      前は「分野に当たらない P1」として数だけ出し、どのファイルにも入らなかった（12/21 より後 37本・現行 267本）
// テスト: scripts/lib/__tests__/kb-digest-plan.test.ts
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AREAS, areasOf, digestLine, isCrossRule, CROSS_HEADING, type KbRow } from "../../app/lib/design-knowledge-curation";

/** 分野 → ファイルの名（memory/rules_digest_<名>.md）。2026-12-25 #1701 で scripts/kb-digest.ts から移した（kb-digest.ts は同じ物を出し直す） */
export const AREA_FILE: Record<string, string> = {
  返信: "reply", AIX: "aix", ブレイン: "brain", 物件検索: "search", 拡張: "extension", 見積書: "estimate", 内覧: "viewing", 費用: "cost", 要確認: "review",
};
export const digestFileName = (area: string): string => `rules_digest_${AREA_FILE[area] ?? area}.md`;

/** 2026-10-07 要確認の file に scripts/kb-priority.ts --review が書いた「段の要確認」の塊があれば残す（週の整理が上書きしても消えない）。12/25 #1701 で kb-digest.ts から移した */
export function keepPriorityBlock(file: string, next: string): string {
  if (!existsSync(file)) return next;
  const m = readFileSync(file, "utf8").match(/<!-- kb-priority:start -->[\s\S]*<!-- kb-priority:end -->\n?/);
  return m && !next.includes("<!-- kb-priority:start -->") ? `${next.replace(/\n*$/, "\n\n")}${m[0]}` : next;
}

export type DigestRow = { area: string; markdown?: string | null; generated_at?: string | null };
export type DigestPick = {
  file: string;
  area: string;
  generatedAt: string | null;
  markdown: string;
  /** 同じファイルに当たって使わなかった行（古い・同じ時刻で日本語の分野でない） */
  ignored: Array<{ area: string; generatedAt: string | null }>;
};
const msOf = (iso: string | null | undefined): number => { const ms = Date.parse(String(iso ?? "")); return Number.isFinite(ms) ? ms : Number.NEGATIVE_INFINITY; };
const isCanonical = (area: string) => Object.prototype.hasOwnProperty.call(AREA_FILE, area);
const isRuleArea = (area: string) => AREAS.some((a) => a.area === area);

/** 書く先のファイルごとに1行（generated_at が一番新しい行・同じ時刻は AREA_FILE の日本語の分野を先・なお同じなら分野の名の順）。読みの並びに依らない */
export function pickDigestRows(rows: ReadonlyArray<DigestRow>): DigestPick[] {
  const byFile = new Map<string, DigestRow[]>();
  for (const r of rows) {
    if (!r || typeof r.area !== "string" || !r.area.trim()) continue;
    const f = digestFileName(r.area);
    byFile.set(f, [...(byFile.get(f) ?? []), r]);
  }
  const out: DigestPick[] = [];
  for (const [file, rs] of byFile) {
    // 作った日の無い行どうしは -Infinity の差が NaN になる＝次の比べ（日本語の分野か）に進む
    const sorted = [...rs].sort((a, b) => (msOf(b.generated_at) - msOf(a.generated_at)) || (Number(isCanonical(b.area)) - Number(isCanonical(a.area))) || a.area.localeCompare(b.area));
    const [top, ...rest] = sorted;
    out.push({
      file,
      area: top.area,
      generatedAt: Number.isFinite(msOf(top.generated_at)) ? String(top.generated_at) : null,
      markdown: String(top.markdown ?? ""),
      ignored: rest.map((r) => ({ area: r.area, generatedAt: Number.isFinite(msOf(r.generated_at)) ? String(r.generated_at) : null })),
    });
  }
  return out.sort((a, b) => a.file.localeCompare(b.file));
}

export type PendingRule = { id: string; title: string; tags?: string[] | null; priority?: number | null; created_at: string; is_current?: boolean | null };
const asKb = (r: PendingRule): KbRow => ({ id: r.id, title: r.title, tags: r.tags ?? [], insight: "", is_current: true, created_at: r.created_at, priority: r.priority ?? null });
const isP01 = (r: PendingRule | null | undefined): r is PendingRule => !!r && r.is_current !== false && (r.priority === 0 || r.priority === 1) && typeof r.title === "string" && typeof r.id === "string";

/**
 * その分野の「まだ週のまとめに入っていない新しい決まり」（P0 と横断の P1＝どの分野にも当たらない P1 は全部の分野・P1 は areasOf が当たる分野だけ・新しい順）。
 *   分野が AREAS の外（要確認・英語の名）は null＝塊を足さない。作った日が無い時は数えない（空・流れの点検が赤にする）
 */
export function pendingForArea(area: string, generatedAt: string | null, rows: ReadonlyArray<PendingRule>): { p0: PendingRule[]; cross: PendingRule[]; p1: PendingRule[] } | null {
  if (!isRuleArea(area)) return null;
  const since = msOf(generatedAt);
  if (!Number.isFinite(since)) return { p0: [], cross: [], p1: [] };
  const fresh = rows.filter(isP01).filter((r) => msOf(r.created_at) > since).sort((a, b) => msOf(b.created_at) - msOf(a.created_at));
  return {
    p0: fresh.filter((r) => r.priority === 0),
    cross: fresh.filter((r) => r.priority === 1 && isCrossRule(asKb(r))),
    p1: fresh.filter((r) => r.priority === 1 && areasOf(asKb(r)).includes(area)),
  };
}

export const PENDING_START = "<!-- kb-digest-pending:start -->";
export const PENDING_END = "<!-- kb-digest-pending:end -->";
const jst = (iso: string | null): string => { const ms = msOf(iso); return Number.isFinite(ms) ? `${new Date(ms + 9 * 3_600_000).toISOString().slice(0, 16).replace("T", " ")} JST` : "（作った日が無い）"; };

/** ファイルの終わりに足す塊（印 PENDING_START〜PENDING_END）。分野が AREAS の外は "" */
export function pendingBlock(area: string, generatedAt: string | null, rows: ReadonlyArray<PendingRule>, nowIso: string, o: { truncated?: boolean } = {}): string {
  const p = pendingForArea(area, generatedAt, rows);
  if (!p) return "";
  const lines = [
    PENDING_START,
    `## まだ週のまとめに入っていない新しい決まり（P0/P1・上のまとめを作った ${jst(generatedAt)} より後）`,
    `> 週の整理（毎週月曜 04:40 JST の /api/cron/design-knowledge）が次にまとめを作り直すまでの分。scripts/kb-digest.ts --write が ${jst(nowIso)} に DB から読んだ（is_current かつ P0/P1 だけ）。全文は \`npx tsx --env-file=.env.local scripts/kb.ts --id=<id8>\`。上の行と食い違えば ★P0 → 新しい P1 → 古い行 の順に従う。`,
    "",
  ];
  if (!Number.isFinite(msOf(generatedAt))) lines.push("- （このまとめの作った日が無いので数えていない）");
  else if (!p.p0.length && !p.cross.length && !p.p1.length) lines.push("- （なし）");
  else {
    // 並びは週のまとめと同じ（★P0 → 横断の決まり → その分野の P1）・節の間は空行1つ
    const secs: string[][] = [];
    if (p.p0.length) secs.push(["### ★ 絶対・最優先（P0・全部の分野で先に守る）", ...p.p0.map(digestLine)]);
    if (p.cross.length) secs.push([`#${CROSS_HEADING}`, ...p.cross.map(digestLine)]);
    if (p.p1.length) secs.push(["### 今の決まり（P1・新しい順）", ...p.p1.map(digestLine)]);
    secs.forEach((s, i) => { if (i) lines.push(""); lines.push(...s); });
  }
  if (o.truncated) lines.push("", "- （読みの上限で切った・残りは `scripts/kb.ts --max-p=1` で引く）");
  lines.push(PENDING_END);
  return lines.join("\n") + "\n";
}

/** 1つのファイルの中身（まとめ＋新しい決まりの塊）。塊が無い分野はまとめだけ */
export function digestFileContent(p: DigestPick, pending: ReadonlyArray<PendingRule>, nowIso: string, o: { truncated?: boolean } = {}): string {
  const md = p.markdown.endsWith("\n") ? p.markdown : `${p.markdown}\n`;
  const block = pendingBlock(p.area, p.generatedAt, pending, nowIso, o);
  return block ? `${md.replace(/\n*$/, "\n\n")}${block}` : md;
}

/** 写す（ファイルに書くだけ・DB は触らない）。kb-priority の塊は keepPriorityBlock で残す */
export function writeDigestFilesWith(dir: string, picks: ReadonlyArray<DigestPick>, pending: ReadonlyArray<PendingRule>, nowIso: string, o: { truncated?: boolean } = {}): string[] {
  const out: string[] = [];
  for (const p of picks) {
    const f = join(dir, p.file);
    writeFileSync(f, keepPriorityBlock(f, digestFileContent(p, pending, nowIso, o)));
    out.push(f);
  }
  return out;
}

// ─── 読み（DB は読むだけ） ────────────────────────────────────────────────────────

type Sb = { from: (t: string) => any }; // eslint-disable-line @typescript-eslint/no-explicit-any
/** まとめの行は17行（12/25）。上限は名簿の見張り（supabase-limit-guard）のため */
export const DIGEST_READ_MAX = 200;
/** 新しい決まりの読みの上限（PostgREST の1回の上限）。超えたら塊に「切った」を出す */
export const PENDING_READ_MAX = 1000;

export async function readDigestRows(sb: Sb, withMarkdown: boolean): Promise<DigestRow[]> {
  const { data, error } = await sb.from("design_rules_digest").select(withMarkdown ? "area, markdown, generated_at" : "area, generated_at").limit(DIGEST_READ_MAX);
  if (error) throw new Error(`design_rules_digest: ${error.message}`);
  return (data ?? []) as DigestRow[];
}

/** 新しい決まりの読み（is_current かつ priority<=1 かつ created_at > 分野のまとめの一番古い generated_at・新しい順）。作った日がどの分野にも無ければ読まない */
export async function readPendingRules(sb: Sb, picks: ReadonlyArray<Pick<DigestPick, "area" | "generatedAt">>): Promise<{ rows: PendingRule[]; since: string | null; truncated: boolean }> {
  const times = picks.filter((p) => isRuleArea(p.area)).map((p) => msOf(p.generatedAt)).filter((ms) => Number.isFinite(ms));
  if (!times.length) return { rows: [], since: null, truncated: false };
  const since = new Date(Math.min(...times)).toISOString();
  const { data, error } = await sb.from("system_design_thinking").select("id, title, tags, priority, created_at, is_current")
    .eq("is_current", true).lte("priority", 1).gt("created_at", since).order("created_at", { ascending: false }).limit(PENDING_READ_MAX);
  if (error) throw new Error(`system_design_thinking: ${error.message}`);
  const rows = (data ?? []) as PendingRule[];
  return { rows, since, truncated: rows.length >= PENDING_READ_MAX };
}

// ─── 流れの点検の1行（kb_digest_fresh） ────────────────────────────────────────────

export type KbDigestFact = {
  /** 書く先のファイルごとに使う行（分野・作った日） */
  files: Array<{ file: string; area: string; generatedAt: string | null }>;
  /** 同じファイルに当たって使わない古い行の数（英語の分野 等・DB には残す） */
  ignored: number;
  /** AREAS の分野でまとめの行が無い物 */
  missingAreas: string[];
  /** AREAS の分野で作った日が無い物 */
  badGeneratedAt: string[];
  /** 週のまとめに入っていない P0/P1（次の週の整理で入る物＝P0・横断の P1・分野に当たる P1・1本1回）。入るはずの分野のまとめがその行より新しければ数えない */
  pending: number;
  pendingP0: number;
  /** その中の横断の P1（どの分野にも当たらない・#1701 (i) から全部のファイルに出す） */
  crossP1: number;
  /** その中で一番古い created_at */
  oldestPendingAt: string | null;
  truncated: boolean;
};

export function kbDigestFactsOf(digest: ReadonlyArray<DigestRow>, pending: ReadonlyArray<PendingRule>, truncated = false): KbDigestFact {
  const picks = pickDigestRows(digest);
  const areaPicks = AREAS.map((a) => ({ area: a.area, pick: picks.find((p) => p.area === a.area) ?? null }));
  const timed = areaPicks.filter((x) => x.pick && Number.isFinite(msOf(x.pick.generatedAt))).map((x) => ({ area: x.area, since: msOf(x.pick!.generatedAt) }));
  const seen = new Set<string>();
  let n = 0, p0 = 0, cross = 0, oldest = Number.POSITIVE_INFINITY;
  for (const r of pending) {
    if (!isP01(r) || seen.has(r.id)) continue;
    seen.add(r.id);
    const ms = msOf(r.created_at);
    const isCross = r.priority === 1 && isCrossRule(asKb(r));
    // その行が入るはずの分野（P0 と横断は全部・ほかの P1 は当たる分野）のうち、まとめがその行より古い分野。無ければもう入っている
    const targets = r.priority === 0 || isCross ? timed.map((t) => t.area) : areasOf(asKb(r));
    if (!timed.some((t) => targets.includes(t.area) && ms > t.since)) continue;
    n++; if (r.priority === 0) p0++; if (isCross) cross++;
    oldest = Math.min(oldest, ms);
  }
  return {
    files: picks.map((p) => ({ file: p.file, area: p.area, generatedAt: p.generatedAt })),
    ignored: picks.reduce((s, p) => s + p.ignored.length, 0),
    missingAreas: areaPicks.filter((x) => !x.pick).map((x) => x.area),
    badGeneratedAt: areaPicks.filter((x) => x.pick && !Number.isFinite(msOf(x.pick.generatedAt))).map((x) => x.area),
    pending: n, pendingP0: p0, crossP1: cross,
    oldestPendingAt: Number.isFinite(oldest) ? new Date(oldest).toISOString() : null,
    truncated,
  };
}

export async function kbDigestFacts(sb: Sb): Promise<KbDigestFact> {
  const digest = await readDigestRows(sb, false);
  const { rows, truncated } = await readPendingRules(sb, pickDigestRows(digest));
  return kbDigestFactsOf(digest, rows, truncated);
}

/**
 * 赤の線（2026-12-25 作業員W1・#1701 ③）:
 *   ① まとめに入っていない P0/P1（次の週の整理で入る物）の一番古い行が KB_DIGEST_STALE_DAYS（8）日を超えた
 *      ＝月曜 04:40 の週の整理が1回抜けた（動いていれば遅くとも7日で入る・1日の遅れは許す）。本数は赤にしない（決めの多い週は正しく多い）。
 *   ② AREAS の分野のまとめの行が無い・作った日が無い（その分野のファイルが作れない／新しい決まりを数えられない）。
 *   横断の P1（どの分野にも当たらない）は #1701 (i) から週の整理の buildDigest も全部の分野に出す＝P0 と同じく①に数える（前は入らないので数だけ出していた）。
 */
export const KB_DIGEST_STALE_DAYS = 8;
export function kbDigestVerdict(f: KbDigestFact | null | undefined, nowMs: number): { state: "ok" | "bad" | "unknown"; why: string } {
  if (f === undefined) return { state: "unknown", why: "読んでいない" };
  if (f === null) return { state: "unknown", why: "design_rules_digest か system_design_thinking を読めなかった（分野のまとめの古さの読み）" };
  const md = (iso: string) => new Date(Date.parse(iso) + 9 * 3_600_000).toISOString().slice(5, 10).replace("-", "/");
  const gens = f.files.filter((x) => isRuleArea(x.area) && x.generatedAt).map((x) => x.generatedAt as string).sort();
  const age = f.oldestPendingAt ? (nowMs - Date.parse(f.oldestPendingAt)) / 86_400_000 : 0;
  const base = [
    `週のまとめに入っていない P0/P1 ${f.pending}本（P0 ${f.pendingP0}・横断 ${f.crossP1}）${f.oldestPendingAt ? `・一番古い ${md(f.oldestPendingAt)}（${age.toFixed(1)}日）` : ""}`,
    `まとめ ${gens.length ? md(gens[gens.length - 1]) : "？"}`,
    ...(f.ignored ? [`同じファイルの古い行 ${f.ignored} は使わない`] : []),
    ...(f.truncated ? ["読みの上限で切った"] : []),
  ].join("・");
  const bad: string[] = [];
  if (f.missingAreas.length) bad.push(`まとめの行が無い分野: ${f.missingAreas.join("・")}`);
  if (f.badGeneratedAt.length) bad.push(`作った日が無い分野: ${f.badGeneratedAt.join("・")}`);
  if (age > KB_DIGEST_STALE_DAYS) bad.push(`一番古い行が ${KB_DIGEST_STALE_DAYS}日を超えた＝月曜 04:40 の週の整理（/api/cron/design-knowledge）が1回抜けた`);
  return bad.length ? { state: "bad", why: `${bad.join("／")}（${base}）` } : { state: "ok", why: base };
}
