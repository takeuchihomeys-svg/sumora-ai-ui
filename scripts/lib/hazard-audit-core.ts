// scripts/lib/hazard-audit-core.ts — 危ない所の見張り（scripts/hazard-audit.ts）の見つけ方の純関数（ファイル・DB・網を触らない）
// テスト: scripts/lib/__tests__/hazard-audit-core.test.ts
export type SrcFile = { file: string; text: string };
export type OffSwitch = { name: string; where: string; decided: boolean; why: string };

const DECISION_RE = /KB\s*[0-9a-f]{8}|竹内さんの決定|竹内さん[^\n]{0,20}(?:承認|指示|了承)|竹内（[^）]{0,20}）/;
const ON_COMPARE_RE = /===\s*["'](?:on|1|true)["']/;

/** (a) env を読み、読めない時に off になる比べ（=== "on" 等）のスイッチ。前6行と同じ行に竹内さんの決定（KB id・決定の言葉）があれば decided */
export function findOffSwitches(files: ReadonlyArray<SrcFile>): OffSwitch[] {
  const by = new Map<string, OffSwitch>();
  for (const f of files) {
    if (/__tests__/.test(f.file)) continue;
    const lines = f.text.split(/\r?\n/);
    lines.forEach((l, i) => {
      if (!ON_COMPARE_RE.test(l) || /!==\s*["']off["']/.test(l)) return;
      const names = [...l.matchAll(/env\??\.([A-Z][A-Z0-9_]{3,})/g)].map((m) => m[1]);
      if (!names.length) return;
      const ctx = lines.slice(Math.max(0, i - 6), i + 1).join("\n");
      const dm = ctx.match(DECISION_RE);
      for (const name of names) {
        const cur = by.get(name);
        const decided = !!dm || !!cur?.decided;
        by.set(name, { name, where: cur?.where ?? `${f.file}:${i + 1}`, decided, why: cur?.decided ? cur.why : dm ? dm[0].slice(0, 30) : "" });
      }
    });
  }
  return [...by.values()].sort((a, b) => a.name.localeCompare(b.name));
}

// (b) 1,000行切れの読み: 12/24 から数え方と1行は関所（scripts/lib/supabase-limit-scan.ts の limitGuardCheck）。ここには置かない
//   （この部品は Vercel の cron hazard-audit-db も読むので、git や node:fs を使う関所を混ぜない）

/** (e) LP の「◯月実績」: HTML の控えの月と、配っている lp-evidence.js が今描く月が今月か（日本時間） */
export function lpMonthOk(html: string, js: string, now: Date): { ok: boolean; why: string } {
  const month = new Date(now.getTime() + 9 * 3600_000).getUTCMonth() + 1;
  const stat = Number((html.match(/data-lp="month"[^>]*>\s*([0-9]{1,2})月実績/) ?? [])[1] ?? NaN);
  let drawn = NaN;
  try {
    const mod: { exports: Record<string, unknown> } = { exports: {} };
    new Function("module", "self", "document", js)(mod, undefined, undefined);
    const ev = (mod.exports as { evidenceFor?: (d: Date) => { month: number } }).evidenceFor;
    drawn = ev ? ev(now).month : NaN;
  } catch { drawn = NaN; }
  const callsRenderBare = /addEventListener\(\s*["']DOMContentLoaded["']\s*,\s*function\s*\(\)\s*\{\s*api\.render\(\)/.test(js) || !/addEventListener\(\s*["']DOMContentLoaded["']\s*,\s*api\.render\s*\)/.test(js);
  const ok = drawn === month && callsRenderBare;
  return { ok, why: `今月 ${month}・JS が描く ${Number.isNaN(drawn) ? "?" : drawn}・HTML の控え ${Number.isNaN(stat) ? "?" : stat}${callsRenderBare ? "" : "・render を Event で呼ぶ形（落ちる）"}${stat !== month ? "（控えは JS が落ちた時に出る）" : ""}` };
}

/** (f) .ts を変えたコミットの前6時間に tsc-remote 0 が無い物（tscAt は results.md の UTC "YYYY-MM-DDTHH:MM"） */
export function commitsWithoutTsc<T extends { at: string; subject: string }>(commits: ReadonlyArray<T>, tscAt: ReadonlyArray<string>): T[] {
  const ts = tscAt.map((s) => Date.parse(`${s.trim()}:00Z`)).filter(Number.isFinite);
  return commits.filter((c) => {
    if (/^Merge /.test(c.subject)) return false;
    const t = Date.parse(c.at);
    return !ts.some((x) => x <= t + 60_000 && x >= t - 6 * 3600_000);
  });
}

/** (d) publication の行の条件（rowfilter）の列のうち、replica identity に無い列（f＝全部の列なら無し）。UPDATE・DELETE で条件の列が identity に無いと本番が断る */
export function rowFilterMissingCols(rowfilter: string, replident: string, idcols: ReadonlyArray<string>): string[] {
  if (replident === "f") return [];
  const kw = new Set(["and", "or", "not", "all", "any", "array", "in", "is", "null", "true", "false", "text", "uuid", "integer", "bigint", "boolean", "timestamptz", "like", "ilike", "between"]);
  const cols = new Set<string>();
  const s = String(rowfilter ?? "").replace(/'(?:[^']|'')*'/g, "''");   // 文字の値は外す
  for (const m of s.matchAll(/(?<![:.\w])([a-z_][a-z0-9_]*)(?=\s*(?:<>|!=|=|<|>|\s+(?:IN|NOT|IS|LIKE|ILIKE|BETWEEN)\b))/gi)) {
    const c = m[1].toLowerCase();
    if (!kw.has(c)) cols.add(c);
  }
  const have = new Set(idcols.map((c) => c.toLowerCase()));
  return [...cols].filter((c) => !have.has(c));
}

/** (g) 2026-11-04 作業員1（つなぎの芯・統括役の頼み）: 試験の結果が「悪化0」なのに、前（main）と両方で解いた問題が予定より少ない（0 を含む）物。
 *  時間の上限で止まり基準の回が書かれない・node_modules が空で落ちた等で、比べていないのに悪化0と出ていた（cbp1・grp-reply-tag）。
 *  both は brain-exam の集計の「両方で解いた N 問」（読めなければ null＝比べた証拠が無いので拾う） */
export function hollowNoWorse<T extends { verdict: string; planned: number; both: number | null }>(rows: ReadonlyArray<T>): T[] {
  return rows.filter((r) => /悪化0/.test(r.verdict) && r.planned > 0 && (r.both == null || r.both < r.planned));
}

/** (h) 2026-11-05 作業員1（KB 3892c30c・統括役）: 分からない事の3つの表の開いている数と24時間で新しく増えた数（夜の cron link-brain-watch の結果から）。
 *  表は RLS で手元の公開キーでは読めない＝cron がサーバーの鍵で数えて cron_run_logs に残した物を読む。古い（36時間超）・無い時は null */
export type UnknownsOpen = { weak_open: number; weak_new24h: number; unknown_rows: number; unknown_new24h: number; owner_open: number; weak_tier_guess?: number; weak_no_next?: number; weak_tier_check?: number };
export function unknownsOpenLine(o: UnknownsOpen | null | undefined, at: string | null, nowMs: number): { ok: boolean | null; line: string } {
  if (!o || !at) return { ok: null, line: "分からない事の3つの表: 不明（夜の link-brain-watch の数が無い）" };
  const ageH = (nowMs - Date.parse(at)) / 3_600_000;
  if (!(ageH <= 36)) return { ok: null, line: `分からない事の3つの表: 不明（数が ${Math.round(ageH)}時間前で古い）` };
  return { ok: true, line: `分からない事の3つの表: 弱い所 開いている ${o.weak_open}（新+${o.weak_new24h}）・分からない事 ${o.unknown_rows}行（新+${o.unknown_new24h}）・竹内さんへの確認 開いている ${o.owner_open}${o.weak_tier_guess != null ? `・弱い所の印 推定のまま ${o.weak_tier_guess}・次の一手が空 ${o.weak_no_next ?? 0}・要確認 ${o.weak_tier_check ?? 0}` : ""}` };
}

/** (i) 2026-11-05 作業員1（点検表 10〜12）: 試験の係の記録（conductor.log）から、24時間の
 *   ①止める印から猶予の内に止まらず殺した回（前を取り置けない）②古い作業ツリーの印（止める印・レーンの直しが無い）を数える */
export function conductorLogHazards(logText: string, sinceIso: string): { stopKilled: string[]; oldWorktree: string[] } {
  const stopKilled: string[] = [], oldWorktree: string[] = [];
  for (const l of logText.split(/\r?\n/)) {
    const at = l.slice(0, 24);
    if (!/^\d{4}-\d\d-\d\dT/.test(at) || at < sinceIso) continue;
    const m1 = l.match(/止める印から \d+分で止まらない → 止める（([^）]+)）/); if (m1) stopKilled.push(m1[1]);
    const m2 = /⚠ 古い brain-exam/.test(l) ? l.match(/（([^（・）]+)・[^（）]*）\s*$/) : null; if (m2) oldWorktree.push(m2[1]);
  }
  return { stopKilled: [...new Set(stopKilled)], oldWorktree: [...new Set(oldWorktree)] };
}
/** (j) 試験の出力の「レーン（EXAM_CONCURRENCY=N）: N本 YUMA2（…）・YUMA2（…）」で同じ会話を2本以上が取った行 */
export function laneDupConvs(line: string): string[] {
  if (!/レーン（EXAM_CONCURRENCY=/.test(line)) return [];
  const names = [...line.matchAll(/(YUMA\d+)（/g)].map((m) => m[1]);
  return [...new Set(names.filter((n, i) => names.indexOf(n) !== i))];
}

/** (k) 2026-11-05 作業員1（点検表 13）: 作業ツリーの手元の problems.json に同じ id が2つ以上ある（同じ問題を2回ずつ回し費用が倍になる） */
export function dupProblemIds(problems: ReadonlyArray<{ id?: unknown }>): string[] {
  const seen = new Set<string>(), dup = new Set<string>();
  for (const p of problems) { const id = String(p.id ?? ""); if (!id) continue; if (seen.has(id)) dup.add(id); seen.add(id); }
  return [...dup];
}

/** (l) 2026-11-05 作業員1（作業員4の気付き）: 手元の problems.json の問題と、main の spec の同じ id の正解の中身（specHash）が違う物（id のぶつかり＝取り置き・揺れの記録の取り違えのおそれ） */
export function idContentClashes(local: ReadonlyArray<Record<string, unknown>>, mainSpec: ReadonlyArray<Record<string, unknown>>, hashOf: (o: Record<string, unknown>) => string): string[] {
  const main = new Map(mainSpec.map((s) => [String(s.id), hashOf(s)]));
  return local.filter((p) => main.has(String(p.id)) && main.get(String(p.id)) !== hashOf(p)).map((p) => String(p.id));
}

/**
 * (n) 2026-11-05 作業員1（DeepSeek の残高切れ・11/05 11:40〜 JST に 402 が105回・本番の資料の読み取りが失敗して送った物件の記録が抜けた）:
 *   24時間の llm_usage_logs の DeepSeek の失敗（402＝残高切れ／alt_failed＝別クラウドに回して失敗）を、本番と試験に分けて1行に。
 *   402 が1回でもあれば印（ok=false）。alt_failed だけは時間切れ等でも出るので、本番で10回以上の時だけ印。
 */
export type DsFailCounts = { prod402: number; prodAltFailed: number; test402: number; testAltFailed: number };
export function deepseekFailLine(c: DsFailCounts): { ok: boolean; line: string } {
  const ok = c.prod402 === 0 && c.test402 === 0 && c.prodAltFailed < 10;
  const line = `DeepSeek の失敗 24時間: 本番 402 ${c.prod402}・失敗 ${c.prodAltFailed}／試験 402 ${c.test402}・失敗 ${c.testAltFailed}${c.prod402 + c.test402 > 0 ? "（残高切れの疑い・入金と資料の読み直し待ちを確かめる）" : ""}`;
  return { ok, line };
}

/**
 * (o) 2026-11-05 作業員1（読み直しの dry-read の台本が申込の線を見ずに約50枚を DeepSeek に送った・竹内さんの決まり 9/26「申込の間の部分は DeepSeek に渡さず」）:
 *   scripts/ の台本で DeepSeek を直接呼ぶ口（画像の読み・DeepSeek の endpoint）を使うのに、申込の線（loadDeepseekCutoff・isAfterCutoff・
 *   deepseekSafeCutoff・cutBeforeApplicationMaterial・LLM_TEST の写し）を通していないファイル。注記の行は見ない。
 */
const DS_CALL_RE = /\b(?:sharedPropertyImageRead|readPropertyImage(?:Detail)?|callDeepSeekRead|readPropertyImageDetailByTranscript)\s*\(|api\.deepseek\.com/;
// 2027-01-01 作業員W2（台帳 #1639・統括役 01/01 5時台「DS_GUARD_RE が関所の呼び出し gateSt2Job( を守りとして読むようにする」）:
//   第2の竹内の関所の呼び出し（scripts/lib/st2-send-gate.gateSt2Job）も守りと読む。読んでよい訳:
//   問題は buildProblem（scripts/brain-exam-add.ts・申込の門 examTurnApplicationReason と cutBeforeApplicationMaterial）を通った物だけ。
//   送る時は gateSt2Job が番ごと（この番と手本の1つずつ）に st2TurnBlockReason を当て、applicationMaterialReason（同じ見つけ方）と個人の値を見る。
//   DeepSeek 行きは審査の事情（solveScreeningSkipOf）も外す。最後に st2TextBlockReason が送る文（system と user）そのものを見る。
//   数えるのは括弧つきの呼び出しだけ＝import だけ・注記の行（下の deepseekWithoutCutoff が外す）は守りにならない。
//   DS_GATE_ALLOW には入れない（あの一覧は「会話の材料を DeepSeek に送らない台本」の誤検知のため。st2 は伏せた会話の文を送るので当たらない）
const DS_GUARD_RE = /\b(?:loadDeepseekCutoff|isAfterCutoff|deepseekSafeCutoff|cutBeforeApplicationMaterial|findRereadTargets|runSentImageReread|setupLlmTest)\b|script-deepseek-gate|\bgateSt2Job\s*\(/;
/**
 * (o) の許可の一覧（2026-11-13 作業員8b・統括役）: 会話の材料を DeepSeek に送らない台本（見張りの誤検知）。足す時は理由を必ず書く。
 *   会話の画像を読む台本は許可せず、scripts/lib/script-deepseek-gate を import する（fetch の出口の申込の門）
 */
export const DS_GATE_ALLOW: Readonly<Record<string, string>> = {
  "scripts/audit-image-read-grounding.ts": "物件ピックアップ（property_pickups＝検索で取った物件の資料）だけ読む・会話の画像を送らない",
  "scripts/debug-detail-read.ts": "物件ピックアップの資料だけ読む（readPropertyImageDetail が空になる理由の確かめ）",
  "scripts/yuma-pickup-deepseek-test.ts": "テスト用の会話 YUMA の物件ピックアップの資料だけ",
  "scripts/verify-sheet-vacancy-read.ts": "手元の物件の資料の画像 12枚だけ（DB を読まない・個人情報なし）",
  "scripts/weak-scene-learn.ts": "リアプロの検索画面（拡張の通常録画の写真）の欄の種類・位置だけ読む・お客様の会話の画像と個人情報は送らない（2026-11-19 統合で追加）",
  "scripts/outcome-loss-reason.ts": "conversations.deepseek_cutoff_at の線より前のお客様の発言だけを maskPII して送る（台本の中で線を見ている）",
  // 2026-12-25 W1（統括役の頼み・main で落ちていた）: DeepSeek の URL はスタブの fetch に渡すだけ（本番の fetch の包みが宛先に届ける本文を写して見る）。
  //   setupLlmTest は本物の LLM を呼ぶ試験の入口なので当てない（呼んでいないのに試験の印が付く）
  "scripts/audit-alt-birthdate.ts": "作り物の値だけ・fetch はスタブで宛先に出ない・DB を読まない（ALT_BIRTHDATE_MASK の伏せの監査・2026-12-24 W1）",
  // 2027-01-01 作業員W2（台帳 #2199・統括役 01/01「残高の口を読む作りは lib に1つだけ置き、係と cost-record-watch の両方がそれを使う。その lib を DS_GATE_ALLOW に
  //   理由つきで足す」）: 宛先は残高の口（GET /user/balance）だけ＝LLM の呼び出しでない。12/29 の scripts/cost-record-watch.ts の許可は、口を lib に移したので外した
  //   （台本は口を持たない＝許可の一覧に残すと、台本に後から DeepSeek の呼び出しを足しても見張りが見ない）
  "scripts/lib/ds-balance-read.ts": "残高の口だけ・トークンも会話の材料も送らない（DeepSeek の GET /user/balance を10分に1回まで読む・係の関所と費用の見張り cost-record-watch が使う・#2199 2027-01-01 W2）",
};
export function deepseekWithoutCutoff(src: string, file?: string): boolean {
  if (file && DS_GATE_ALLOW[file.replace(/\\/g, "/")]) return false;
  const code = src.replace(/\/\*[\s\S]*?\*\//g, "").split(/\r?\n/).map((l) => l.replace(/(^|[^:])\/\/.*$/, "$1")).join("\n");
  return DS_CALL_RE.test(code) && !DS_GUARD_RE.test(code);
}

/**
 * (p) 2026-11-05 作業員1（案A・相場の観測に試験の会話を入れない歯止め）: DB の is_exam_conversation（YUMA＋印 test_no_line／TEST-NOLINE-）が
 *   app/lib/test-conversations.ts の一覧（YUMA＋NO_LINE_TEST_CONVERSATIONS）と同じ会話を指すか。食い違えば試験の行が相場に入る・本番の行が落ちる。
 */
/** 2026-12-24 W1（KB 4dfe36db）: exec_sql は RETURNS void（EXECUTE するだけ）で select の行を返さない＝data はいつも null。
 *  配列でない時は「読めていない」の null（(d) が「0表」で緑・(p) が TS の全部と食い違いで × を出していた）。呼ぶ側は null を「不明」にする。
 *  行を返す読み専用の関数を作るのは DDL（竹内さんの OK が要る）なので作らない */
export function execSqlRows<T>(data: unknown): T[] | null {
  return Array.isArray(data) ? (data as T[]) : null;
}
export const EXEC_SQL_VOID_NOTE = "exec_sql は行を返さない（RETURNS void）";

export function examConvMismatch(tsIds: ReadonlyArray<string>, dbIds: ReadonlyArray<string>): { missingInDb: string[]; extraInDb: string[] } {
  const t = new Set(tsIds), d = new Set(dbIds);
  return { missingInDb: [...t].filter((x) => !d.has(x)), extraInDb: [...d].filter((x) => !t.has(x)) };
}

/**
 * (q) 2026-11-05 作業員4（点検表 19）: 試験の係の cmd の依頼で、引数が空白のあるパスを割られて落ちる形（ci-v1L・ci-v3L が ENOENT・LLM 0回で「失敗あり」）。
 *   係は cmd を /"[^"]*"|\S+/g で割る＝ `--qfile="C:/Users/竹内 悠馬/…"` のように = の後ろの引用符は1つの引数にならない。割った後に引用符が片方だけ残る引数がある cmd を返す。
 */
export function cmdSplitHazards(cmds: ReadonlyArray<string>): string[] {
  const out: string[] = [];
  for (const c of cmds) {
    const parts = c.match(/"[^"]*"|\S+/g) ?? [];
    if (parts.some((p) => ((p.match(/"/g) ?? []).length % 2 === 1))) out.push(c);
  }
  return out;
}

// ─── (r) 2026-11-10 作業員8（強化の一覧 D4）: 弱い所の表の「回数×新しさ」の上位で、持ち主の無い行を毎朝知らせる ─────────────
//   表に持ち主の列は無い。持ち主あり＝in_progress で直近 OWNED_FRESH_DAYS 日に更新がある行（11/04 から in_progress のまま動かない行は持ち主なしに数える）。
//   点＝回数 ×（最後に見た日からの日数で半分になる重み・半減 7日）。上位 TOP_N のうち持ち主なしを並べる
export type WeaknessLite = { key: string; title?: string | null; area?: string | null; status: string; occurrences?: number | null; last_seen?: string | null; updated_at?: string | null };
export const WEAK_TOP_N = 5, OWNED_FRESH_DAYS = 3, WEAK_HALF_LIFE_DAYS = 7;
export function weaknessScore(w: WeaknessLite, nowMs: number): number {
  const last = Date.parse(String(w.last_seen ?? w.updated_at ?? ""));
  const days = Number.isFinite(last) ? Math.max(0, (nowMs - last) / 86_400_000) : 60;
  return Math.max(1, Number(w.occurrences ?? 1) || 1) * Math.pow(0.5, days / WEAK_HALF_LIFE_DAYS);
}
export function weaknessOwned(w: WeaknessLite, nowMs: number): boolean {
  const u = Date.parse(String(w.updated_at ?? ""));
  return w.status === "in_progress" && Number.isFinite(u) && nowMs - u <= OWNED_FRESH_DAYS * 86_400_000;
}
export function unownedTopWeaknesses(rows: readonly WeaknessLite[], nowMs: number, n = WEAK_TOP_N): { top: Array<WeaknessLite & { score: number; owned: boolean }>; unowned: Array<WeaknessLite & { score: number }> } {
  const top = rows.filter((w) => w.status === "open" || w.status === "in_progress")
    .map((w) => ({ ...w, score: weaknessScore(w, nowMs), owned: weaknessOwned(w, nowMs) }))
    .sort((a, b) => b.score - a.score).slice(0, n);
  return { top, unowned: top.filter((w) => !w.owned) };
}
