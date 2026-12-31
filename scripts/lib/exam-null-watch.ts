// scripts/lib/exam-null-watch.ts — 晩の試験で「ブレインが null」になった回を組ごとに数え、毎朝の1行にする（記録だけ・LLM なし・DB なし）
//
// 2026-12-12 作業員R3（統括役の頼み）: 狙いの問題の null が何晩も「比べた問題が少ない」で流れ、誰も止めなかった（W18・q175 等の網の止まり）。
//   晩の結果（exam-queue/results/<label>.out.log）の行から、組ごとに
//     ・null の回数（「✕ qNNN#k … 失敗: ブレインが null」）
//     ・そのうち網の止まり（同じレーンで直前に「[llm-alt] 本文に審査の事情」の brain_full／brain_fresh の行があった回＝exam-preflight と同じ結び方）と当たった語（at.word・無ければ区分）
//     ・網でない null の理由の名前（直前の「⛔ DeepSeek が失敗（名札）」の失敗の種類・「⛔ … 止めました（名札: X・理由: Y）」）
//   を数える。null が回の2割を超えたら赤。
//   スイッチ: EXAM_NULL_WATCH（既定 on・=off で止まる）。記録だけの物差し（試験の判断・費用は変えない）。
//   2026-12-29 作業員W2（台帳 #2036 ①・統括役 12/28「① exam-null-watch に、この止まり（brain-core の通が0）の理由の名前を足す」）:
//     brain-core が null を返す前に出す「analyzeConversation abort: …」の3つの形に名前を付けた（brainAbortOf）。旧は名前が無く、
//     14日で 7回・53回・14問の null が「理由の行なし」に沈んでいた（訳は app/lib/test-replay-floor の線の控えの古さ・0767edbe6）。
//     回ごとの「写した通」の行（scripts/lib/exam-copy-line・brain-exam が書く）があれば、通が0の止まりを写す側／読む側・線のずれに分ける（copyReasonOf）。
//   2026-12-30 作業員W2（台帳 #2122）: 組の口の置き場（nullGroupsOf）＝結果の置き場→係の置き場の順で読む（比べが係で流した組の口を読めず網の止まりが空だった）
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { auxSectionOf, parseRowMark, screenRouteOf } from "./exam-preflight";
import { nightKeyOf } from "./exam-night-jobs";
import { parseExamCopyLine, type ParsedCopyLine } from "./exam-copy-line";

type Env = Record<string, string | undefined>;
export function examNullWatchOn(env: Env = process.env): boolean {
  return String(env.EXAM_NULL_WATCH ?? "").trim().toLowerCase() !== "off";
}
/** 赤にする null の割合（回のうち） */
export const EXAM_NULL_RED_RATIO = 0.2;

/** cats＝網の止まりの区分（2026-12-25 W2 #1669 ②・語でなく区分だけ・exam-net-gate の前の回の止まりの控えに使う） */
export type NullRow = { id: string; pass: boolean; brainNull: boolean; screenStop: boolean; words: string[]; reason: string | null; cats?: string[] };

/** 網の行（[llm-alt] 本文に審査の事情 …）の当たった語（at.word・無ければ区分）。読めなければ "（語なし）" */
export function screenWordOf(line: string): string {
  const w = line.match(/"word":"([^"]{1,30})"/)?.[1];
  if (w) return w;
  const c = line.match(/"category":"([^"]{1,40})"/)?.[1];
  return c ? `区分:${c}` : "（語なし）";
}
/** ⛔ の行から網でない null の理由の名前（読めなければ null） */
export function stopReasonOf(line: string): string | null {
  if (!line.includes("⛔")) return null;
  const fail = line.match(/DeepSeek が失敗（([^）]{1,40})）/);
  if (fail) {
    const kind = (line.includes("cassette_miss") ? "cassette_miss" : null) ?? line.match(/deepseek (\d{3})/)?.[1] ?? "不明";
    return `DeepSeek の失敗（${fail[1]}・${kind}）`;
  }
  const stop = line.match(/止めました（名札: ([^・）]{1,40})・理由: ([^（）]{1,30})/);
  if (stop) return `Claude 行きを止めた（${stop[1]}・${stop[2]}）`;
  return null;
}
/** 「[brain-core] Haiku analysis failed: conv=<id> <理由>」の行（会話 id 付き＝レーンに結べる）→ { conv8, 理由の名前 }。合わない行は null */
export function brainCallFailOf(line: string): { conv: string; reason: string } | null {
  const m = line.match(/\[brain-core\] Haiku analysis failed: conv=([0-9a-f]{8})\S* (.*)$/);
  if (!m) return null;
  const rest = m[2];
  const kind = rest.includes("cassette_miss") ? "cassette_miss（写しの外れ）"
    : /Connection error/i.test(rest) ? "接続の失敗"
    : /timeout|timed out|時間切れ/i.test(rest) ? "時間切れ"
    : rest.match(/^(\d{3})\b/)?.[1] ?? rest.slice(0, 30);
  return { conv: m[1], reason: `ブレインの呼び出し失敗（${kind}）` };
}

/** 名前の無い null の理由（朝の点検 exam-null-named が数える印） */
export const NULL_REASON_NONE = "理由の行なし";
/** brain-core の読みが通ったのに通が0行（誤り none）＝12/27〜28 の 53回の形 */
export const BRAIN_MSGS_EMPTY = "ブレインの通が0（誤り none）";
/** 「Claude returned no parsable JSON」の abort の名前の頭＝ブレインが呼ばれて答えが返ったのに読めない（網で止まった番ではない・01/01 統括役 #2194） */
export const BRAIN_ANSWER_UNREADABLE = "ブレインの答えが読めない";
/**
 * 「[brain-core] analyzeConversation abort: <種類> <会話 id> …」の行（brain-core が null を返す前の3つ）→ { conv8, 理由の名前 }。合わない行は null
 *   msgs fetch failed or empty … error: none → ブレインの通が0（誤り none）／error: <誤り> → ブレインの通が読めない（誤りの頭 30字）
 *   all messages have no text → ブレインの通に文が無い／Claude returned no parsable JSON … stop_reason: X → ブレインの答えが読めない（stop_reason X）
 */
export function brainAbortOf(line: string): { conv: string; reason: string } | null {
  const m = line.match(/\[brain-core\] analyzeConversation abort: (.+?) ([0-9a-f]{8})-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(.*)$/);
  if (!m) return null;
  const kind = m[1].trim(), rest = m[3];
  if (kind === "msgs fetch failed or empty") {
    const err = rest.match(/error:\s*(.*)$/)?.[1]?.trim() ?? "";
    return { conv: m[2], reason: !err || err === "none" ? BRAIN_MSGS_EMPTY : `ブレインの通が読めない（${err.slice(0, 30)}）` };
  }
  if (kind === "all messages have no text") return { conv: m[2], reason: "ブレインの通に文が無い（画像だけ）" };
  if (kind === "Claude returned no parsable JSON") return { conv: m[2], reason: `${BRAIN_ANSWER_UNREADABLE}（stop_reason ${rest.match(/stop_reason:\s*(\S+)/)?.[1] ?? "不明"}）` };
  return { conv: m[2], reason: `ブレインの止まり（${kind.slice(0, 30)}）` };
}
/**
 * 回ごとの「写した通」の行で、その回の止まりの名前を分ける（純関数）。変えない時は null。
 *   線のずれ（app の線が同じ会話で書いた線と違う）→ 読む側の線の古さ／写した通が0 → 写す側／通が0の止まりで写した通がある → 読む側
 */
export function copyReasonOf(cp: ParsedCopyLine, cur: string | undefined): string | null {
  if (cp.drift) return "線のずれ（app の線が書いた線と違う・読む側）";
  if (cp.copied === 0) return "写した通が0（写す側）";
  if (cur === BRAIN_MSGS_EMPTY) return `${BRAIN_MSGS_EMPTY}・写した通あり（読む側）`;
  return null;
}

/**
 * 2026-12-29 作業員W2（台帳 #2036 ③）: 回の行（○/✕）。exam-preflight.parseRowMark は q326 の形しか読まず、全部の記録の解き直し（#1835・--problems）の
 *   fr-261227-009 の形の回は null の見張りに1回も入っていなかった（12/26・12/27 の frs の null 6回＝名前があっても無くても数えられない）。
 *   共有の parseRowMark（前の手の点検も使う）は変えず、この見張りだけ fr の形も読む
 */
export function nullRowMarkOf(line: string): { id: string; pass: boolean; brainNull: boolean } | null {
  const r = parseRowMark(line);
  if (r) return r;
  const m = line.match(/^(?:\[[^\]]{1,20}\] )?([○✕]) (fr-\d+-\d+)#\d+[ 【]/);
  if (!m) return null;
  return { id: m[2], pass: m[1] === "○", brainNull: m[1] === "✕" && /失敗: ブレインが null/.test(line) };
}

/**
 * 口の全文を読み、回ごとに null・網の止まり・語・理由を付ける（純関数）。
 *   レーンは「レーン（…）: … YUMA2（d040f80a・…」の行で会話の頭8文字と名を結ぶ（レーン1本の口は名なしの1本）。「=== テスト「」で組み直す。
 *   網でない理由: ブレインの呼び出し失敗の行（会話 id 付き）はそのレーンに結ぶ。⛔ の行はレーンが書かれないので、どのレーンでも次に出た null の回に付ける（近似・名前を見るため）。
 *   2026-12-30 W2（#1918 (a)・統括役 12/30 13時台「null と取り違えの数えは下ごしらえを外して m・a・g だけ」）: 比べる脚でない回（下ごしらえ・入力の下見＝わざと LLM を呼ばない回）の
 *   行は数えない（exam-preflight.auxSectionOf・parseRowMarksText と同じ）。数えなかった行の数は stats.aux に足す（黙って外さない）
 */
export function parseNullRows(text: string, routes?: readonly string[], stats?: { aux: number }): NullRow[] {
  const laneOf = new Map<string, string>();
  const screen = new Map<string, string[]>(); // レーン → 当たった語
  const screenCats = new Map<string, string[]>(); // レーン → 当たった区分（語は残さない）
  const laneFail = new Map<string, string>(); // レーン → ブレインの呼び出し失敗の理由
  let laneFresh = false;
  let other: string | null = null;
  let aux = false;
  const out: NullRow[] = [];
  for (const l of text.split(/\r?\n/)) {
    const ax = auxSectionOf(l);
    if (ax !== null) aux = ax;
    // 「レーン（…）」の行は「=== テスト「」の行より前に出る（実物の口）＝区切りでは名の表を消さず、待ちの語と理由だけ消す。名の表は「レーン（」の行ごとに作り直す
    //   レーンの行の無い区切り（1本の口）では前の名の表を消す（exam-preflight.parseRowMarksText と同じ形）
    if (l.startsWith("=== テスト「")) { if (!laneFresh) laneOf.clear(); laneFresh = false; screen.clear(); screenCats.clear(); laneFail.clear(); other = null; continue; }
    const bf = brainCallFailOf(l) ?? brainAbortOf(l);
    if (bf) { laneFail.set(laneOf.size ? (laneOf.get(bf.conv) ?? "") : "", bf.reason); continue; }
    const cp = parseExamCopyLine(l);
    if (cp) {
      const lane = laneOf.size ? (laneOf.get(cp.conv) ?? "") : "";
      const why = copyReasonOf(cp, laneFail.get(lane));
      if (why) laneFail.set(lane, why);
      continue;
    }
    if (l.startsWith("レーン（")) { laneOf.clear(); screen.clear(); screenCats.clear(); laneFail.clear(); laneFresh = true; for (const m of l.matchAll(/(YUMA\d*)（([0-9a-f]{8})/g)) laneOf.set(m[2], m[1]); continue; }
    if (l.includes("本文に審査の事情") && screenRouteOf(l, routes)) {
      const c = l.match(/"conversationId":"([0-9a-f]{8})/)?.[1] ?? "";
      const lane = laneOf.size ? (laneOf.get(c) ?? "") : "";
      screen.set(lane, [...(screen.get(lane) ?? []), screenWordOf(l)]);
      const cat = l.match(/"category":"([^"]{1,40})"/)?.[1];
      if (cat) screenCats.set(lane, [...(screenCats.get(lane) ?? []), cat]);
      continue;
    }
    const why = stopReasonOf(l);
    if (why && !/本文に審査の事情/.test(l)) { other = why; continue; }
    const r = nullRowMarkOf(l);
    if (!r) continue;
    if (aux) { if (stats) stats.aux++; continue; } // 比べる脚でない回の行（名の表・待ちの語と理由は回の頭で組み直す）
    const lane = laneOf.size ? (l.match(/^\[([^\]]{1,20})\] /)?.[1] ?? "") : "";
    const words = screen.get(lane) ?? [];
    // 01/01 統括役（#2194）: 同じレーンに審査の語の行があっても、ブレインが呼ばれて答えが返った（答えが読めない abort の）番は網の止まりでない。
    //   se1964-on の q353 は審査の語 1・読めない 2・送り直し 2 で、off では同じ語の行があっても答えが読めた＝網でなく JSON の崩れ（#2191・#2193）。
    //   網が先だと JSON の崩れの null が「網」に沈み、名前の無い null の見張りにも出ない。ほかの止まり（402・写しの外れ 等）は網と見分けがつかないので今まで通り網を先にする
    const answered = (laneFail.get(lane) ?? "").startsWith(BRAIN_ANSWER_UNREADABLE);
    const screenStop = r.brainNull && words.length > 0 && !answered;
    out.push({ ...r, screenStop, words: screenStop ? [...new Set(words)] : [], reason: r.brainNull && !screenStop ? (laneFail.get(lane) ?? other ?? NULL_REASON_NONE) : null, cats: screenStop ? [...new Set(screenCats.get(lane) ?? [])] : [] });
    screen.delete(lane);
    screenCats.delete(lane);
    laneFail.delete(lane);
    if (r.brainNull && !screenStop) other = null;
  }
  return out;
}

/**
 * 組の口（<label>.out.log）の置き場（2026-12-30 作業員W2・台帳 #2122・#1918 の子・統括役 12/30 14時台「RESULTS_DIR を先に読み、無ければ係の置き場・両方と、どちらにも無い時を試験で止める」）。
 *   ①形: 置き場を順に見る手（結果の置き場→係の置き場）＋どこに口があるかの分かれ道（結果の置き場／係の置き場／どちらにも無い）。置き場の中は組の口→回ごとの -m・-a・-g・-x の順
 *   ②前提: 係（exam-conductor）は口を係の置き場（exam-cache/exam-queue/results）に書き、答案（.jsonl 等）は試験の結果の置き場（<cwd>/scripts/brain-exam/results）に書く。
 *     比べ（realmiss-table-run の compareAndPrint）は結果の置き場の口だけを読んでいた＝係で流した rt-* の 13脚（12/23〜12/29）が全部読めず、網の止まり（netStop）が空のまま比べ、
 *     網の止まりの控え（exam-net-stops.json）も 0問で書かれていた。手で流した組（係を通さない）は結果の置き場に口がある事がある＝結果の置き場が先（先に見つかった置き場だけ読む＝重ねて数えない）。
 *     例外: 空の口（0字）と読めない口は無い扱い（次の置き場へ）・どちらにも無い組は []（網の止まりを数えない＝比べの頭の1行に ⚠）
 *   ③入れ物: 組の口の行（NullRow の配列）に読んだ置き場の名（from）を足すだけ（列・ファイルは足さない）
 *   ④私の要約: 結果の置き場を先に読み、無い時だけ係の置き場を読む。どちらにも無い時は数えない事を1行で見せ、試験で止める
 */
export type NullLogDir = "results" | "queue";
export const NULL_LOG_DIRS: readonly NullLogDir[] = ["results", "queue"];
export const NULL_LOG_DIR_NAME: Readonly<Record<NullLogDir, string>> = { results: "結果の置き場", queue: "係の置き場" };
export type NullGroup = { label: string; rows: NullRow[]; from: NullLogDir };
const NULL_LOG_PARTS = ["m", "a", "g", "x"] as const;
/** 組の口を読む（純関数・読み手を差し込む＝readLog は置き場と口の名から全文・無ければ null）。先に口が見つかった置き場だけ（組の口があればそれだけ・無ければ回ごとの口）。どちらにも無い＝[] */
export function nullGroupsOf(label: string, readLog: (dir: NullLogDir, lb: string) => string | null): NullGroup[] {
  for (const dir of NULL_LOG_DIRS) {
    const read = (lb: string): NullGroup | null => {
      let text: string | null;
      try { text = readLog(dir, lb); } catch { return null; }
      if (!text) return null;
      try { return { label: lb, rows: parseNullRows(text), from: dir }; } catch { return null; }
    };
    const whole = read(label);
    if (whole) return [whole];
    const parts = NULL_LOG_PARTS.map((k) => read(`${label}-${k}`)).filter((x): x is NullGroup => !!x);
    if (parts.length) return parts;
  }
  return [];
}
/** 比べの頭の1行（#2122）: 組ごとに読んだ置き場の名・口の数・網の止まりの問題の数。どちらの置き場にも無い組は ⚠（網の止まりを数えない） */
export function nullGroupsSourceLine(gs: { main: ReadonlyArray<NullGroup>; on: ReadonlyArray<NullGroup> }): string {
  const one = (name: string, g: ReadonlyArray<NullGroup>) => {
    if (!g.length) return `${name} ⚠ 口がどちらの置き場にも無い（網の止まりを数えない）`;
    const dirs = [...new Set(g.map((x) => NULL_LOG_DIR_NAME[x.from]))].join("・");
    const net = new Set(g.flatMap((x) => x.rows.filter((r) => r.screenStop).map((r) => r.id))).size;
    return `${name} ${dirs}（口 ${g.length}・網の止まり ${net}問）`;
  };
  return `  網の止まりの口（#2122）: ${one("main", gs.main)}／${one("全部 on", gs.on)}`;
}

/** aux（2026-12-30 W2・#1918 (a)）: 比べる脚でない回（下ごしらえ・入力の下見）の行＝数えなかった行の数（無ければ付けない） */
export type NullLabelSum = { label: string; rows: number; nulls: number; screen: number; words: Record<string, number>; reasons: Record<string, number>; aux?: number };
export type NullNightSum = { night: string; labels: NullLabelSum[]; rows: number; nulls: number; screen: number; words: Record<string, number>; reasons: Record<string, number>; aux?: number };

const add = (m: Record<string, number>, k: string, n = 1) => { m[k] = (m[k] ?? 0) + n; };
export function summarizeNullRows(label: string, rows: ReadonlyArray<NullRow>): NullLabelSum {
  const s: NullLabelSum = { label, rows: rows.length, nulls: 0, screen: 0, words: {}, reasons: {} };
  for (const r of rows) {
    if (!r.brainNull) continue;
    s.nulls++;
    if (r.screenStop) { s.screen++; for (const w of r.words) add(s.words, w); } else add(s.reasons, r.reason ?? NULL_REASON_NONE);
  }
  return s;
}
export function summarizeNight(night: string, labels: ReadonlyArray<NullLabelSum>): NullNightSum {
  const t: NullNightSum = { night, labels: [...labels], rows: 0, nulls: 0, screen: 0, words: {}, reasons: {} };
  for (const l of labels) {
    t.rows += l.rows; t.nulls += l.nulls; t.screen += l.screen;
    if (l.aux) t.aux = (t.aux ?? 0) + l.aux;
    for (const [k, v] of Object.entries(l.words)) add(t.words, k, v);
    for (const [k, v] of Object.entries(l.reasons)) add(t.reasons, k, v);
  }
  return t;
}
const top = (m: Record<string, number>, n: number) => Object.entries(m).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n).map(([k, v]) => `${k} ${v}`);

/** 毎朝の1行（2割を超えたら 🔴・null の多い組を上位3つ） */
export function nullWatchLine(s: NullNightSum): string {
  // 2026-12-30 W2（#1918 (a)）: 数えなかった回（下ごしらえ・入力の下見）の行がある時だけ数を出す（無い晩は前の字のまま）
  const auxNote = s.aux ? `｜数えない回（下ごしらえ・入力の下見）の行 ${s.aux}` : "";
  if (!s.rows) return `- 試験の null（${s.night} の晩）: 回した回なし${auxNote}`;
  const pct = Math.round((s.nulls / s.rows) * 1000) / 10;
  const red = s.nulls / s.rows > EXAM_NULL_RED_RATIO;
  const words = top(s.words, 3);
  const reasons = top(s.reasons, 3);
  const worst = s.labels.filter((l) => l.nulls > 0).sort((a, b) => b.nulls / b.rows - a.nulls / a.rows || b.nulls - a.nulls).slice(0, 3)
    .map((l) => `${l.label} ${l.nulls}/${l.rows}${l.screen ? `（網 ${l.screen}）` : ""}`);
  return `- ${red ? "🔴 " : ""}試験の null ${s.nulls}回／${s.rows}回（${pct}%・${s.night} の晩）（うち網の止まり ${s.screen}${words.length ? `・語: ${words.join("・")}` : ""}）`
    + `${reasons.length ? `｜網でない理由: ${reasons.join("・")}` : ""}${worst.length ? `｜多い組: ${worst.join("・")}` : ""}${red ? `（2割超え・比べた問題が少ない で流さない）` : ""}${auxNote}`;
}

/** 晩の結果を読む（results/<label>.json の at がその晩・tsc と依頼者採点でない brain-exam の口だけ）→ 1行。
 *  minMtimeMs（2026-12-29 W2 #2036 ③）: これより古いファイルは開かない（3時間ごとの点検で 4,500本の json を毎回開かない・無ければ今まで通り全部） */
export function runExamNullWatch(resultsDir: string, night: string, opts: { minMtimeMs?: number } = {}): { sum: NullNightSum; line: string } {
  const labels: NullLabelSum[] = [];
  for (const f of existsSync(resultsDir) ? readdirSync(resultsDir) : []) {
    if (!f.endsWith(".json") || f.endsWith(".reps.json") || f.endsWith(".underlay.json")) continue;
    if (opts.minMtimeMs !== undefined) { try { if (statSync(join(resultsDir, f)).mtimeMs < opts.minMtimeMs) continue; } catch { continue; } }
    let j: { label?: string; at?: string; verdict?: string; runner?: string };
    try { j = JSON.parse(readFileSync(join(resultsDir, f), "utf8")); } catch { continue; }
    if (!j.label || !j.at || nightKeyOf(Date.parse(j.at)) !== night) continue;
    if (/^tsc/.test(String(j.verdict ?? "")) || /^tsc/.test(String(j.runner ?? ""))) continue;
    const log = join(resultsDir, `${j.label}.out.log`);
    if (!existsSync(log)) continue;
    const st = { aux: 0 };
    const rows = parseNullRows(readFileSync(log, "utf8"), undefined, st);
    if (rows.length || st.aux) labels.push({ ...summarizeNullRows(j.label, rows), ...(st.aux ? { aux: st.aux } : {}) });
  }
  const sum = summarizeNight(night, labels);
  return { sum, line: nullWatchLine(sum) };
}
