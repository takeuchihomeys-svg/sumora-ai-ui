// scripts/lib/full-record-solve.ts — 全部の記録の物差し 段2〜4（台帳 #1682 ②③④・KB b8746c44）の純関数と手元のファイルの読み（LLM 0・DB 0・本文は持たない＝札と数だけ）
//
// 2026-12-26 作業員W2（統括役の決め 12/26 10時台 ①〜⑤・竹内さん 12/24「なんでここ4週間っていう縛りが毎回出てくるんかな。ここがボトルネックやん」）:
//   形（理解の書面 ①）: 毎晩の繰り返し＝ 選ぶ（--plan）→［夜: 問題に作る → 今のブレイン（DeepSeek だけ）に解かせる → 札と数だけの行］→ 数える（--summarize）→ 朝の1行。
//     選ぶ所は分かれ道: まだ解いていない番 → ほかの版で解いた番（古い晩から）→ 今の版で解いた番（一回りした後だけ）。当たり外れは選びに使わない（下の取っておいた組）
//   前提（②）: 入口は全部の記録の表（<exam-cache>/full-record/turns.jsonl・晩の費用0の仕事 full-record-turns）。正解＝竹内さんの実際の一手（act＝押した AIX の種類／手打ちの返信の型）。
//     対象は 申込より前・作り直せる番（12/25 22:08 の表で 1,630番・340会話）。例外: 最初の晩（行が無い）／表の作り直し（鍵の変わった番は新しい番・表に無い鍵の行は orphan で数えない）／
//     晩の途中で選び直す（今夜の行がある番は選ばない・今夜の上限から引く）／ブレインの版が変わる（ほかの版の番として古い晩から解き直す）／解けなかった（brain が null＝一致の n に入れず別に数える）
//   入れ物（③）: 解いた行は「番×晩」の1行（solves.jsonl）＝版が増えても形は同じ。行には正解の写し（route/kind/aims）とブレインの道の札（brain-exam-score.brainPathCode の codes）だけ。
//     返信の型（replyKind＝下書きの closeKind）と文の判定（text: same/same_meaning/different/no_draft）は夜の回が下書きから札にして入れる（無い行は測れない＝null・0% と書かない）
//   言い直し（④）: 4週間に縛らず竹内さんの全部の記録で、今のブレインに昔の番を毎晩ずらして解かせ、返信か AIX か・種類・めがけた所・文を比べる。4週間の本番の一致（reply_match_28d）は見張りとして並べるだけ
//   取っておいた組（統括役の決め ⑤）: 会話の5つに1つ（fit-loop の groupOfConv と同じ線・組は行の札を信じず会話から毎回決め直す）。直しを入れた後の効き目を見るためだけに使う＝
//     選び（solvePlanOf）は結果を読まない／学びに渡す物（learnableRowsOf・外れの番 missKeys・悪くなった番 worseKeys）に入れない／朝の1行では別の数（効き目の見張り）
//   夜の回の決め（統括役の決め ②・12/26 21:5x の B で送り先を分けた＝下の「送り先」の注）: 1晩の番の上限（既定 120・FULL_RECORD_SOLVE_CAP）・既定は DeepSeek だけ（solveNightGuardOf・Claude はどちらでも断る・OpenAI は --provider=openai の時だけ）・
//     係の順番待ち（exam-conductor --add・札つき）で流し exam_runs に1行。--plan は晩の番の数と費用の見込み（1番あたりの過去の実額）を出す
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { wilson } from "./prod-yardstick";
import { aimOfAct, type Yard } from "./full-record-turns";
import { brainPathCode, codeMatches, type BrainExamOutput } from "./brain-exam-score";
import { groupOfConv } from "./fit-loop";

export const FULL_RECORD_SOLVE_VERSION = "frs-v1";
export const SOLVE_METRIC = "full_record:brain_route";
export const SOLVE_CAP_ENV = "FULL_RECORD_SOLVE_CAP";
export const SOLVE_CAP_DEFAULT = 120;
/** 上限の上限（env の書き間違いで1晩に全部を流さない） */
export const SOLVE_CAP_MAX = 400;
export const SOLVE_STALE_H = 48;
/** 外れの番・悪くなった番の名簿の長さ（学びに渡す側・当てる組だけ） */
export const SOLVE_KEYS_MAX = 40;
const H = 3_600_000;

// ─── 送り先（統括役 12/26 21:5x の B・竹内さんの決め a92080dd「試験も OpenAI を先に・余りが無い夜だけ DeepSeek」・KB 4b0a6d3c）──────────────
//   理解の書面（CLAUDE.md 8）:
//   ① 形: 分かれ道1つ（解く送り先＝DeepSeek か OpenAI か）を、選ぶ・作る・解く・行にする・数える の全部の手の入口で同じ1つの値として持つ（途中で替えない）。
//      合流は朝の1行だけ＝送り先ごとの1行を並べ、同じ番の比べ（返信か AIX か・種類）を別の1行に（1つの数に混ぜない）
//   ② 前提: 既定は DeepSeek（今の main の読み手・係の依頼の形はそのまま）。OpenAI は --provider=openai を付けた時だけ＝置き場を分ける（full-record-solve-openai）・
//      印を分ける（frs-oa-）・env を分ける（EXAM_BRAIN_PROVIDER／EXAM_WRITER_PROVIDER=openai・EXAM_PROVIDER_AUTO=on＝回の頭の余りの関所 exam-openai-spare を効かせる）。
//      例外: 同じ印の続きは前の送り先を継ぐ（brain-exam）＝送り先ごとに印を分ける・比べの回は --part=pair で別の印／行に送り先の札が無い（今までの行）＝DeepSeek
//   ③ 入れ物: 行・要約・費用の見込みは送り先の札で分ける（置き場が別・数える所でも札で2重に外す）。朝の流れの点検（owner_window_ahead・exam_from_all_records）は
//      物差しの送り先 SOLVE_MEASURE_PROVIDER の要約だけを読む（1つ）。替える時は同じ問題で両方を並べてから（統括役が決める）
//   ④ 言い直し: 物差しは今夜から OpenAI で解く。DeepSeek は今までの置き場のまま比べに残し、朝は両方を並べる。混ぜた数は作らない
export type SolveProvider = "deepseek" | "openai";
export const SOLVE_PROVIDERS: readonly SolveProvider[] = ["deepseek", "openai"];
/** 物差しの送り先（1つだけ・統括役 12/26 21:5x「物差しの送り先を OpenAI に替えます」）。替える時は同じ問題で両方を並べてから＝統括役が決める */
export const SOLVE_MEASURE_PROVIDER: SolveProvider = "openai";
export const SOLVE_PROVIDER_NOTE: Readonly<Record<SolveProvider, string>> = { deepseek: "DeepSeek", openai: "OpenAI" };
/** --provider= の読み（空＝DeepSeek・知らない値は null＝止める） */
export function solveProviderOf(raw: string | null | undefined): SolveProvider | null {
  const s = String(raw ?? "").trim().toLowerCase();
  return s === "" || s === "deepseek" ? "deepseek" : s === "openai" ? "openai" : null;
}
/** 行・番の表の送り先（札が無い＝今までの行＝DeepSeek） */
export const rowProviderOf = (r: { provider?: string | null } | null | undefined): SolveProvider => (r?.provider === "openai" ? "openai" : "deepseek");
export const SOLVE_DIR = (root: string, provider: SolveProvider = "deepseek") => join(root, provider === "openai" ? "full-record-solve-openai" : "full-record-solve");
export const SOLVES_FILE = (root: string, provider: SolveProvider = "deepseek") => join(SOLVE_DIR(root, provider), "solves.jsonl");
export const SOLVE_SUMMARY_FILE = (root: string, provider: SolveProvider = "deepseek") => join(SOLVE_DIR(root, provider), "summary.json");
/** 今夜の番の表（--plan --write の置き場）。part あり＝本の回の続き（plan-<晩>-<part>.json・2026-12-26 作業員W2）。part なし＝その晩の本の回（今まで通り） */
export const solvePlanFileOf = (root: string, night: string, provider: SolveProvider = "deepseek", part?: string | null) => join(SOLVE_DIR(root, provider), `plan-${night}${part ? `-${part}` : ""}.json`);

// ─── 回の分け（本の回の続き・2026-12-26 作業員W2・統括役 12/26 23:00 の頼み・竹内さんの許し KB 07d4d82a）────────────────
//   理解の書面: ①形＝同じ手（--plan → 作る → 積む → 行にする）の繰り返し（part ごと）。分かれ道ではない。
//   ②前提＝本の回（run-<晩>.json）が先・続き（run-<晩>-<part>.json）は後。続きは本の回とほかの回の番を選ばない（同じ番を2回払わない）。
//     同じ part の選び直しは同じ番を選ぶ（自分の表は数えない）。比べの回（pair・写した表）は今まで通り数える。読めない表は数えない。
//   ③入れ物＝番の表の置き場は晩に1つ（plan-<晩>.json）で続きを表せない→ part 付きの名を先に足した。問題の id（fr-<晩>-NNN）は
//     part ごとに 001 から振ると本の回とぶつかる→ 続きは同じ置き場の今夜のほかの表の一番大きい番号の後ろから振る（3桁 999 まで）。
//   ④統括役の言葉「110番の計画のうち、今夜の34番とペアの10番を除いた残り（76番前後）。1本か2本の依頼にします」＝本の回の続きを part で積む。
/** 回の分けの名（英小文字と数字 1〜12字）。空＝その晩の本の回。full-record-solve-night はこれを出し直す（--plan の読み込みを増やさないためここに置く） */
export const SOLVE_PART_RE = /^[a-z0-9]{1,12}$/;
export function solvePartOf(raw: string | null | undefined): { part: string | null; why: string | null } {
  const s = String(raw ?? "").trim();
  if (!s) return { part: null, why: null };
  return SOLVE_PART_RE.test(s) ? { part: s, why: null } : { part: null, why: `--part は英小文字と数字 1〜12字（${s}）` };
}
/** 置き場の今夜の番の表（本の回と回の分け）。copied＝比べの回（別の送り先から写した表） */
export type SolveTonightRun = { part: string | null; keys: string[]; ids: string[]; copied: boolean };
/** 置き場の今夜の番の表を全部読む（run-<晩>.json・run-<晩>-<part>.json・ほかの晩とほかの名は読まない・読めない表は数えない） */
export function readSolveTonightRuns(root: string, night: string, provider: SolveProvider = "deepseek"): SolveTonightRun[] {
  const dir = SOLVE_DIR(root, provider);
  if (!existsSync(dir)) return [];
  const out: SolveTonightRun[] = [];
  for (const f of readdirSync(dir).sort()) {
    const m = /^run-(\d{4}-\d{2}-\d{2})(?:-([a-z0-9]{1,12}))?\.json$/.exec(f);
    if (!m || m[1] !== night) continue;
    try {
      const r = JSON.parse(readFileSync(join(dir, f), "utf8")) as { items?: Array<{ key?: unknown; id?: unknown }>; copiedFrom?: unknown };
      const items = Array.isArray(r.items) ? r.items : [];
      out.push({ part: m[2] ?? null, keys: items.map((x) => x?.key).filter((k): k is string => typeof k === "string"), ids: items.map((x) => x?.id).filter((k): k is string => typeof k === "string"), copied: r.copiedFrom != null });
    } catch { /* 読めない表は数えない */ }
  }
  return out;
}
/** 今夜の番として選ばない番の鍵: 本の回（part なし）は回の分けの表だけ（本の回の選び直しは同じ番を選ぶ＝今まで通り）・続き（part あり）は本の回の表とほかの part の表（自分は数えない） */
export function solveTonightKeysOf(runs: ReadonlyArray<Pick<SolveTonightRun, "part" | "keys">>, part: string | null): string[] {
  const keys = new Set<string>();
  for (const r of runs) {
    if (part == null ? r.part == null : r.part === part) continue;
    for (const k of r.keys) keys.add(k);
  }
  return [...keys];
}
/**
 * 問題の id の始まり（今夜のほかの表の id の一番大きい番号・自分の表（同じ置き場の同じ part）は数えない）。
 *   2026-12-27 作業員W2（#1698・統括役 12/27 08:5x の決め ③「本の回の id は今夜のもう片方の送り先の表の続きから振る（pair は写した id のまま）」）:
 *   前は本の回が 0（001 から）で、12/26 の晩は DeepSeek・pair の fr-261226-001〜010 と OpenAI の本の回の 001〜010 が別の番なのに同じ id になった。
 *   写しの日の印（db-snapshot/<日>/near-ran/<問題>.json）と近い番の読みの鍵は問題の id で決まる＝下ごしらえが「もう流れた」と読んで飛ばす・別の番の控えを読むことがある。
 *   → 本の回も続きも、同じ置き場のほかの表と、もう片方の送り先の今夜の表（other）の続きから振る。ほかの表が無ければ 0（001 から）
 *   もう片方の送り先の写した表（copied＝こちらの表を写した比べの回 pair）は数えない＝こちらの表を作り直しても写した id とずれない（pair は写した id のまま）
 */
export function solveIdOffsetOf(runs: ReadonlyArray<Pick<SolveTonightRun, "part" | "ids">>, part: string | null, other: ReadonlyArray<Pick<SolveTonightRun, "ids" | "copied">> = []): number {
  let max = 0;
  const take = (ids: ReadonlyArray<string>) => { for (const id of ids) { const m = /^fr-\d{6}-(\d{3})$/.exec(id); if (m) max = Math.max(max, Number(m[1])); } };
  for (const r of runs) { if ((r.part ?? null) === part) continue; take(r.ids); }
  for (const r of other) if (!r.copied) take(r.ids);
  return max;
}
/** 問題の id の3桁に収まるか（fr-<晩>-NNN・999 まで） */
export const SOLVE_ID_MAX = 999;
/** 同じ名の表が別の種類（写した比べの回／本の回の続き）で今夜もう在るなら断る理由（上書きしない）。在らない・同じ種類（作り直し）は null */
export function solvePartClashOf(runs: ReadonlyArray<Pick<SolveTonightRun, "part" | "copied">>, part: string | null, copying: boolean): string | null {
  if (!part) return null;
  const same = runs.find((r) => r.part === part);
  if (!same || same.copied === copying) return null;
  return `--part=${part} の番の表はもう${same.copied ? "比べの回（写した表）" : "本の回の続き"}として在る＝別の名にする`;
}
export const FULL_RECORD_TURNS_FILE = (root: string) => join(root, "full-record", "turns.jsonl");
export const FULL_RECORD_SUMMARY_FILE = (root: string) => join(root, "full-record", "summary.json");

// ─── 番・正解・組 ───────────────────────────────────────────────────────────────
/** both: 竹内さんがこの番で返信（sent_line）と AIX（pressed_aix）の両方を送った番（2027-01-01 統括役・台帳 #2247・KB 6947f240＝返信＋AIX の組の評価で選ぶ） */
export type SolveTurnIn = { conv: string; at: string; n?: number | null; scope?: string | null; status?: string | null; scene?: string | null; act?: string | null; handInvite?: string | null; both?: boolean; /** 切れの始まり（full-record-turns の FTurn.joined: first＝お客様の束の直後・after_other・followup）。無い＝古い表 */ joined?: string | null };
/**
 * --plan --both の番（純関数・2027-01-02 作業員W2・#2247 統括役の答え イ「--plan --both から、送信の直前がお客様の通でない番（追客・他の人の後の切れ）を外す口を作る」）:
 *   返信＋AIX の番のうち、切れの始まり joined が followup（追客）・after_other（他の人の後）の番を外す。これらは 送信の直前がお客様の通でない＝表 conductor_turn_vectors に本線の行が作られず
 *   竹内さんの組の正解が無い・問題は最初の切れと同じお客様の通で切る（同じ時点の問題）。01/01 の晩の 219番で、joined が first でない番と 写しの台本の「送信の直前がお客様の通でない」は 54/54 で一致・first 165 は全部お客様の通の後（DB を読まずに表の欄で分けられる）。
 *   joined の無い番（古い表）は外さない（数えて出す）。keepFollowup で外さない（比べたい時だけ）
 */
export const SOLVE_BOTH_DROP_JA = "送信の直前がお客様の通でない（追客・他の人の後の切れ＝表に本線の行が作られない番・#2247 イ）";
export function solveBothTurnsOf(turns: ReadonlyArray<SolveTurnIn>, o: { keepFollowup?: boolean } = {}): { turns: SolveTurnIn[]; both: number; dropped: { followup: number; after_other: number }; noJoined: number } {
  const out: SolveTurnIn[] = []; const dropped = { followup: 0, after_other: 0 }; let both = 0, noJoined = 0;
  for (const t of turns) {
    if (!t.both) continue;
    both++;
    const j = t.joined ?? null;
    if (j !== "first" && j !== "followup" && j !== "after_other") noJoined++;
    if (!o.keepFollowup && (j === "followup" || j === "after_other")) { dropped[j]++; continue; }
    out.push(t);
  }
  return { turns: out, both, dropped, noJoined };
}
/** 表の行（turns.jsonl）の moves から「返信＋AIX の番」か（返信の送信と AIX の押しが両方 1 以上） */
export function isBothMoves(moves: unknown): boolean {
  const m = (moves ?? {}) as { sent_line?: unknown; pressed_aix?: unknown };
  return Number(m.sent_line) > 0 && Number(m.pressed_aix) > 0;
}
export const solveKeyOf = (t: { conv: string; at: string }) => `${t.conv}|${t.at}`;
/** 解かせる番: 申込より前（scope in）・作り直せる（材料そろう／一部が無い）・竹内さんの一手が分かる（aix:<種類> か reply:<型>） */
export function solveEligible(t: SolveTurnIn): boolean {
  return !!t.conv && !!t.at && t.scope === "in" && /^作り直せる/.test(String(t.status ?? "")) && /^(?:aix|reply):\S/.test(String(t.act ?? ""));
}
export type SolveGroup = "fit" | "hold";
/** 組は会話から毎回決め直す（行に書いた札は信じない＝取っておいた組が名前の書き違いで学びに混ざらない） */
export const solveGroupOf = (conv: string): SolveGroup => groupOfConv(conv);

export type SolveRoute = "aix" | "reply";
/** 正解: route（返信か AIX か）・kind（AIX の種類／返信の型・AIX の種類が分からない番は null）・aims（めがけた所 aimOfAct）・accept（brain-exam の正解の符号） */
/** 2027-01-02 作業員W2（#2247 ②）: shape・move＝竹内さんの組（表 conductor_turn_vectors の本線の行の actual.shape と act_kind・scripts/full-record-solve-shapes.ts がお客様の束の最初の通＝表の turn_at で結び、--collect が写す）。
 *   shapeWhy＝結べない訳（no_burst＝送信の直前がお客様の通でない・表に本線の行が作られない番）。shapeKey＝結んだ表の行の鍵（頭8字｜turn_at の ms・同じ表の行に結ぶ2つの解き直し＝追客の切れを見分ける）。欄が無い＝表と結ぶ前の行／null＝結んだが行・型が無い。数えは scripts/lib/full-record-solve-both.ts（--plan の選び・一致の数えは読まない） */
export type SolveGold = { route: SolveRoute; kind: string | null; aims: string[]; accept: string[]; shape?: string | null; move?: "reply" | "aix" | "both" | null; shapeKey?: string | null; shapeWhy?: "no_burst" | null };
export function solveGoldOf(t: Pick<SolveTurnIn, "act" | "handInvite">): SolveGold | null {
  const act = String(t.act ?? "").trim();
  const m = /^(aix|reply):(\S+)$/.exec(act);
  if (!m) return null;
  if (m[1] === "aix") {
    if (m[2] === "unknown") return { route: "aix", kind: null, aims: [], accept: ["AIX"] };
    return { route: "aix", kind: m[2], aims: aimOfAct(act, t.handInvite ?? null), accept: [`AIX:${m[2]}`] };
  }
  return { route: "reply", kind: m[2], aims: aimOfAct(act, t.handInvite ?? null), accept: m[2] === "promise" ? ["2段"] : ["返信"] };
}

// ─── ブレインの側（brain-exam の答案から道の札だけ）───────────────────────────────────
/** 2027-01-02 作業員W2（#2247 ②）: tm＝ブレインの組（答案の trace.two_message_plan_digest・「reply_first:R>A」の形）。欄が無い＝組を記録していない回の行／null＝記録した回で組なし */
export type SolveBrain = { codes: string[]; label: string; twoChoice: boolean; tm?: string | null };
/** ブレインの答案（brain-exam の結果の行の brain）を道の札に（null＝解けなかった） */
export function solveBrainOf(b: BrainExamOutput | null | undefined): SolveBrain | null {
  if (!b) return null;
  const pc = brainPathCode(b);
  return { codes: [...pc.codes], label: pc.label, twoChoice: !!b.two_choice_mode };
}
export function brainRoutesOf(codes: ReadonlyArray<string>): Set<SolveRoute | "none"> {
  const s = new Set<SolveRoute | "none">();
  for (const c of codes) { if (c.startsWith("AIX")) s.add("aix"); else if (c === "返信" || c.startsWith("2段")) s.add("reply"); else if (c === "なし") s.add("none"); }
  return s;
}
/** ブレインのめがけた所（AIX の種類と約束は札から・手打ちの返信は下書きの型 replyKind が無いと分からない＝unknownReply） */
export function brainAimsOf(brain: SolveBrain, replyKind?: string | null): { known: string[]; unknownReply: boolean } {
  const out = new Set<string>(); let unknownReply = false;
  for (const c of brain.codes) {
    if (c === "AIX:物件") out.add("物件を送る");
    else if (c.startsWith("AIX:") && c !== "AIX:左右") for (const x of aimOfAct(`aix:${c.slice(4).split("/")[0]}`)) out.add(x);
    else if (c.startsWith("2段")) for (const x of aimOfAct("reply:promise")) out.add(x);
    else if (c === "返信") { if (replyKind) for (const x of aimOfAct(`reply:${replyKind}`)) out.add(x); else unknownReply = true; }
  }
  return { known: [...out], unknownReply };
}

/**
 * 2027-01-02 作業員W2（#2247・決まり9 の外れの根本分け・KB 599027c6）: 本番の見張りの決まり two_stage_fulfilled（app/lib/line-watch-judge の「AI は返信」の v5・
 *   竹内さん 10/07「１それで大丈夫」）と同じ数え。ブレインが2段の約束（確認・見積・ピックアップ）を選び、竹内さんがその約束を果たす AIX を押した番は、返信か AIX か・種類とも合い。
 *   01/01 の返信＋AIX の回（OpenAI 66番）で、約束かその場かの外れ 24 のうち 18 がこの形だった（本番の見張りでは一致・解き直しの物差しだけが外れに数えていた＝物差しの食い違い）。
 *   対は本番と同じ3つ（変える時は line-watch-judge と一緒に・試験 full-record-solve-twostage が両方の字を比べて止める）。EXAM_SOLVE_TWO_STAGE=off で今までの数え
 */
export const SOLVE_TWO_STAGE_FULFILS: Readonly<Record<string, RegExp>> = {
  pickup: /^property_(send|recommendation|search)$/,
  check: /^(property_check_result|acknowledge_check)$/,
  estimate: /^estimate_sheet$/,
};
export const solveTwoStageOn = (env: Record<string, string | undefined> = process.env) => (env.EXAM_SOLVE_TWO_STAGE ?? "").trim().toLowerCase() !== "off";
/** ブレインの2段の約束（札 2段:<約束>）が、竹内さんの AIX の種類を果たすか */
export function solveTwoStageFulfilled(goldKind: string | null | undefined, codes: ReadonlyArray<string>): boolean {
  if (!goldKind) return false;
  return codes.some((c) => { if (!c.startsWith("2段:")) return false; const re = SOLVE_TWO_STAGE_FULFILS[c.slice(3).split("/")[0]]; return !!re && re.test(goldKind); });
}

/**
 * 2027-01-02 作業員W2（#2247・統括役 01/02 11時台「④は M8 と同じ条件の番だけ外す・それ以外は今のまま外れ・20分の線は作らない」）:
 *   本番の見張りの M8（app/lib/line-watch-judge の「AI は返信」の中・LINE_WATCH_MEASURE_V11・promise_fulfilment_only＝数えない na）と同じ条件の番は、解き直しでも数えない。
 *   理解の書面（CLAUDE.md 8）: ① 形＝分かれ道。本番の「AI は返信」の順（2段の約束を果たした two_stage_fulfilled が先 → M8 → 外れ）と同じ順で当てる。
 *   ② 前提＝本番の3つの条件: この番にスタッフの文が無い・押したのは結果の AIX だけ（RESULT_AIX_PROMISE の種類）・その約束が会話（番の4日前〜最後のお客様の発言）にある。
 *      解き直しの入口は問題の置き場の staffText（最初の送信から30分・AIX の文は頭に【AIX】）と context（番より前の通・ago は分）と customer。
 *      本番の返事のまとまり（10分の間・30分まで）と押した AIX の全部は問題に無い＝30分の窓と正解の AIX の種類1つで当てる（ずれは注のとおり）。
 *   ③ 入れ物＝行の欄 m8（true の時だけ持つ）。行にする所（--collect）が問題の置き場から付け、書いた行は印の付け直し（remarkSolveLines）で揃える。
 *   ④ 言い直し: 本番が数えない番は、解き直しでも数えない。M8 に当たらない番（前の約束が会話に無い押し・お礼の後に時間がたってからの押し）は外れのまま。
 *   字は本番と同じ（変える時は line-watch-judge と一緒に・試験 full-record-solve-m8 が字を比べて止める）。EXAM_SOLVE_M8=off で今までの数え
 */
export const SOLVE_M8_RESULT_AIX_PROMISE: Readonly<Record<string, RegExp>> = {
  property_check_result: /募集状況[^。\n！!]{0,12}確認させて|確認出来次第|確認でき次第/,
  estimate_sheet: /御?見積(?:書|り書)[^。\n！!]{0,20}(?:お送り|作成)/,
  property_send: /ピックアップ[^。\n！!]{0,12}(?:お送り|させて)/,
  property_recommendation: /ピックアップ[^。\n！!]{0,12}(?:お送り|させて)/,
};
export const solveM8On = (env: Record<string, string | undefined> = process.env) => (env.EXAM_SOLVE_M8 ?? "").trim().toLowerCase() !== "off";
/** 本番の窓（番の4日前から）と同じ長さ（分） */
export const SOLVE_M8_GROUND_MIN = 4 * 1440;
export type SolveM8Problem = { staffText?: string | null; context?: ReadonlyArray<{ t?: string | null; ago?: number | null }> | null; customer?: string | null };
/** 本番の M8 と同じ条件の番か（問題の置き場の1問と正解の AIX の種類から・純関数） */
export function solveM8Of(p: SolveM8Problem | null | undefined, goldKind: string | null | undefined): boolean {
  if (!p || !goldKind) return false;
  const re = SOLVE_M8_RESULT_AIX_PROMISE[goldKind];
  if (!re) return false;
  // この番にスタッフの文が無い（staffText の区切り「―」ごとに、AIX の文＝頭に【AIX】でない物が1つも無い）
  if (String(p.staffText ?? "").split("\n―\n").some((s) => s.trim() && !s.startsWith("【AIX】"))) return false;
  const ground = [...(p.context ?? []).filter((c) => Number(c.ago ?? 0) <= SOLVE_M8_GROUND_MIN).map((c) => String(c.t ?? "")), String(p.customer ?? "")].join("\n");
  return re.test(ground);
}

export type SolveItem = "route" | "kind" | "aim" | "text";
export const SOLVE_ITEMS: readonly SolveItem[] = ["route", "kind", "aim", "text"];
export const SOLVE_ITEM_NOTE: Readonly<Record<SolveItem, string>> = { route: "返信か AIX か", kind: "種類", aim: "めがけた所", text: "文" };
export type SolveAgree = Record<SolveItem, boolean | null>;
/**
 * 1番の一致（null＝測れない＝n に入れない）。route: ブレインの道に竹内さんの道があるか（2択はどちらかに入れば当たり＝brain-exam と同じ）／
 * kind: AIX は種類（物件の族は同じ扱い＝codeMatches）・約束は 2段・ほかの返信は下書きの型がある時だけ／aim: めがけた所が重なるか（手打ちの返信で型が無ければ測れない）／
 * text: 竹内さんが返信した番で、夜の回が文を判定した行だけ（same・same_meaning＝当たり・partial・different・no_draft＝外れ・判定は scripts/lib/full-record-solve-night.ts の solveTextOf）
 */
export function solveAgreeOf(gold: SolveGold, brain: SolveBrain | null, o: { replyKind?: string | null; text?: string | null; twoStage?: boolean } = {}): SolveAgree {
  if (!brain) return { route: null, kind: null, aim: null, text: null };
  const routes = brainRoutesOf(brain.codes);
  // 本番の見張りの two_stage_fulfilled（上の SOLVE_TWO_STAGE_FULFILS）: 竹内さんが AIX で、ブレインが同じ AIX を選ばず、その AIX を果たす2段の約束を選んだ番＝合い
  const fulfilled = gold.route === "aix" && !routes.has("aix") && (o.twoStage ?? solveTwoStageOn()) && solveTwoStageFulfilled(gold.kind, brain.codes);
  const route = routes.has(gold.route) || fulfilled;
  let kind: boolean | null = null;
  if (gold.route === "aix") kind = gold.kind ? fulfilled || codeMatches(`AIX:${gold.kind}`, brain.codes) : null;
  else if (gold.kind === "promise") kind = brain.codes.some((c) => c.startsWith("2段"));
  else if (o.replyKind) kind = routes.has("reply") && o.replyKind === gold.kind;
  let aim: boolean | null = null;
  if (gold.aims.length) {
    const ba = brainAimsOf(brain, o.replyKind);
    aim = ba.known.some((x) => gold.aims.includes(x)) ? true : ba.unknownReply ? null : false;
  }
  const tx = String(o.text ?? "").trim();
  // 2026-12-26 作業員W2（#1835 ①）: partial（一部だけ同じ）も外れ＝本番の見張りの一致（reply_match は same・same_meaning の割合・partial は外れ）と同じ数え方。前は partial を測れない（null）にして文の一致を高く見せる穴だった
  const text = gold.route !== "reply" || !tx ? null : tx === "same" || tx === "same_meaning" ? true : tx === "partial" || tx === "different" || tx === "no_draft" ? false : null;
  return { route, kind, aim, text };
}

// ─── 解いた行（番×晩）───────────────────────────────────────────────────────────
export type SolveRow = {
  v: string; key: string; conv: string; night: string; at: string; ref: string;
  scene?: string | null; gold: SolveGold; brain: SolveBrain | null;
  /** 2027-01-02 作業員W2（#2247）: 番の表の custAt（問題を切ったお客様の最後の通の時刻）。表 conductor_turn_vectors の turn_at（束の最初の通）とは連投の番で違う＝結びは gold.shapeKey。無い＝古い行 */
  custAt?: string | null;
  replyKind?: string | null; text?: string | null; err?: string | null; usd?: number | null; model?: string | null;
  /** 解いた送り先（無い＝今までの行＝DeepSeek・rowProviderOf） */
  provider?: SolveProvider | null;
  /** 2026-12-27 作業員W2（#1698・#1835・統括役 12/27 08:1x「--collect の前に、欠けた問題を数から外すか印を付けてください」）: 鍵が要る読み（近い竹内さんの番・番の形・書き方の例）が
   *  欠けた回（brain-exam の <label>.matmiss.json の byProblem）。0＝記録があって欠けなし・無い／null＝記録なし（12/27 より前の行・写しを使わない回）。
   *  1 以上の行は本番より材料が少ない答え＝一致・解けなかった・前の版との比べ・送り先の比べに数えず、--plan は解いていない番として次の晩に選び直す（solveRowMatMissed） */
  matMiss?: number | null;
  /** 2026-12-27（#1698・統括役 08:5x「書き方の例の 2〜6 は印で外す分として別に数える」）: 欠けた鍵が要る読みの名（matmiss.json の byProblemName・並べて重ねない）。無い／null＝名の記録なし */
  matMissNames?: string[] | null;
  /** 2026-12-27 作業員W2（#1835・統括役 12/27 08:5x の決め「止まった段に頼る物差しだけ数えから外す」）: 試験の歯止めで止めた呼び出しの名札（その問題で止まった物・並べて重ねない）。
   *  []＝記録があって止まりなし・無い／null＝記録なし（今までの行）。数えない物差しは solveBlockedItemsOf（ブレインの答えが出ている番は 返信か AIX か に数える） */
  blocked?: string[] | null;
  /** 2027-01-02 作業員W2（#2247）: 本番の見張りの M8 と同じ条件の番（solveM8Of・true の時だけ持つ）。ブレインが返信の道で外れた時は数えない（agreeOfRow） */
  m8?: boolean | null;
};
/** 材料が欠けた答えの行か（matMiss が 1 以上）。数でない・0 以下・無い＝欠けていない（記録なしも含む） */
export const solveRowMatMissed = (r: { matMiss?: unknown } | null | undefined): boolean => { const v = Number(r?.matMiss); return Number.isFinite(v) && v > 0; };
/** 書き方の例（下書きの道でしか作れない読み・LLM を呼ばない下ごしらえでは作り切れない）。欠けがこれだけの番は朝の数で別に数える（印では外す） */
export const SOLVE_COMPOSE_READ = "takeuchi_compose_examples";
/**
 * 止めた名札から、数えない物差し（純関数・統括役 12/27 08:5x の決め）: brain_*・conductor_*＝全部（ブレインの段そのもの）／aix_*（AIX の相談・指示）＝種類・めがけた所／
 *   final_check_*（最後の点検）・reply_*（返信の下書き）＝文／知らない名札＝返信か AIX か 以外（ブレインの答えが出ている番の道は数える）
 */
export function solveBlockedItemsOf(tags: ReadonlyArray<unknown> | null | undefined): Set<SolveItem> {
  const out = new Set<SolveItem>();
  for (const t0 of tags ?? []) {
    const t = String(t0 ?? "").trim();
    if (/^(brain|conductor)(_|$)/.test(t)) for (const it of SOLVE_ITEMS) out.add(it);
    else if (/^aix(_|$)/.test(t)) { out.add("kind"); out.add("aim"); }
    else if (/^(final_check|reply)(_|$)/.test(t)) out.add("text");
    else { out.add("kind"); out.add("aim"); out.add("text"); }
  }
  return out;
}
const NIGHT_RE = /^\d{4}-\d{2}-\d{2}$/;
/** solves.jsonl を読む（形の崩れた行は数えるだけで使わない） */
export function parseSolveLines(text: string): { rows: SolveRow[]; bad: number } {
  const rows: SolveRow[] = []; let bad = 0;
  for (const line of String(text ?? "").split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const r = JSON.parse(line) as SolveRow;
      const g = r?.gold;
      // 2027-01-02（#2247）: 組の欄（gold.shape・gold.move・brain.tm・custAt）は 無い・null・決まった形 だけ（ほかの形は組の数えを誤る＝使わない）
      const strOrNull = (v: unknown) => v === undefined || v === null || typeof v === "string";
      const okGold = !!g && (g.route === "aix" || g.route === "reply") && Array.isArray(g.aims) && Array.isArray(g.accept)
        && strOrNull(g.shape) && strOrNull(g.shapeKey) && (g.shapeWhy === undefined || g.shapeWhy === null || g.shapeWhy === "no_burst") && (g.move === undefined || g.move === null || g.move === "reply" || g.move === "aix" || g.move === "both");
      const okBrain = r?.brain === null || (!!r?.brain && Array.isArray(r.brain.codes) && r.brain.codes.every((c) => typeof c === "string") && strOrNull(r.brain.tm));
      const okCustAt = r?.custAt === undefined || r.custAt === null || (typeof r.custAt === "string" && Number.isFinite(Date.parse(r.custAt)));
      const okProvider = r?.provider == null || r.provider === "deepseek" || r.provider === "openai"; // 知らない送り先の行は使わない（混ぜない）
      // 2026-12-27（#1835・#1698）: 名札と欠けた読みの名は 無い・null・文字の並び だけ（ほかの形は数えの外し方を誤る＝使わない）
      const strList = (v: unknown) => v == null || (Array.isArray(v) && v.every((x) => typeof x === "string"));
      if (typeof r?.key !== "string" || !r.key.includes("|") || typeof r.conv !== "string" || !NIGHT_RE.test(String(r.night)) || !Number.isFinite(Date.parse(String(r.at))) || typeof r.ref !== "string" || !okGold || !okBrain || !okCustAt || !okProvider || !strList(r.blocked) || !strList(r.matMissNames)) { bad++; continue; }
      rows.push(r);
    } catch { bad++; }
  }
  return { rows, bad };
}
const byAt = (a: SolveRow, b: SolveRow) => a.at.localeCompare(b.at) || a.night.localeCompare(b.night);
/** 番ごとの一番新しい解けた行（brain が null の行は「解けなかった」で、一致に使わない・材料が欠けた答えの行（solveRowMatMissed）も使わない＝同じ番の前の欠けていない行があればそれ） */
export function latestSolvedOf(rows: ReadonlyArray<SolveRow>): Map<string, SolveRow> {
  const m = new Map<string, SolveRow>();
  for (const r of [...rows].sort(byAt)) if (r.brain && !solveRowMatMissed(r)) m.set(r.key, r);
  return m;
}
/** 行の一致（止めた名札があれば、止まった段に頼る物差しを null＝測れない にする・solveBlockedItemsOf） */
export const agreeOfRow = (r: SolveRow): SolveAgree => {
  const a = solveAgreeOf(r.gold, r.brain, { replyKind: r.replyKind, text: r.text });
  // 本番の「AI は返信」の順: 2段の約束を果たした番（solveAgreeOf の中で合い）→ M8 と同じ番は数えない（na）→ 外れ。ブレインが AIX の道なら route は合い（種類で比べる）＝M8 は当てない
  if (r.m8 === true && a.route === false && solveM8On()) return { route: null, kind: null, aim: null, text: null };
  if (!r.blocked?.length) return a;
  const ex = solveBlockedItemsOf(r.blocked);
  return { route: ex.has("route") ? null : a.route, kind: ex.has("kind") ? null : a.kind, aim: ex.has("aim") ? null : a.aim, text: ex.has("text") ? null : a.text };
};
/** 学びに渡してよい行（取っておいた組は外す・組は会話から決め直す）。外れの番・悪くなった番・試験の問題に足す候補はここを通す */
export function learnableRowsOf<T extends { conv: string }>(rows: ReadonlyArray<T>): T[] {
  return rows.filter((r) => solveGroupOf(r.conv) === "fit");
}

// ─── 選び（今夜の番）── 結果（当たり外れ）を読まない＝取っておいた組の結果が選びに混ざらない ─────────────
export type SolvePick = { key: string; conv: string; at: string; n: number | null; scene: string | null; group: SolveGroup; why: "new" | "other_ref" | "again"; gold: SolveGold };
export type SolvePlan = {
  v: string; night: string; ref: string; cap: number; doneTonight: number; picks: SolvePick[];
  stats: { cands: number; convs: number; never: number; otherRef: number; sameRef: number; holdCands: number; nightsToFirstCover: number | null; cycleNights: number | null; byScene: Record<string, { cands: number; picks: number }> };
};
/** FNV-1a（32bit・決まった並び） */
export function solveHash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}
type SolvedLite = Pick<SolveRow, "key" | "night" | "ref"> & { brain?: SolveBrain | null; matMiss?: number | null };
/**
 * 今夜の番（純関数）。順: まだ解いていない番（決まった並び）→ ほかの版でだけ解いた番（最後に解いた晩の古い順）→ 今の版で解いた番（同じ）。
 *   同じ段・同じ晩の束の中は場面の割合を表と揃えて混ぜる（場面ごとの決まった並びの (順位+0.5)/数・一回りする前の途中の数が場面の混ざりで揺れない）。
 *   今夜すでに行がある番（解けなかった行も）は選ばない＝選び直しても同じ番を2回流さない・今夜の上限から引く。
 *   読むのは「解いたか・どの版か・どの晩か」だけ（当たり外れ・組は読まない）。選んだ番は会話・時刻の順に並べ直す（同じ会話を続けて回す＝キャッシュ）
 */
export function solvePlanOf(turns: ReadonlyArray<SolveTurnIn>, solved: ReadonlyArray<SolvedLite>, o: { cap: number; ref: string; night: string; salt?: string }): SolvePlan {
  const salt = o.salt ?? FULL_RECORD_SOLVE_VERSION;
  const seen = new Set<string>();
  const cands: SolveTurnIn[] = [];
  for (const t of turns) { if (!solveEligible(t)) continue; const k = solveKeyOf(t); if (seen.has(k) || !solveGoldOf(t)) continue; seen.add(k); cands.push(t); }
  const tonight = new Set(solved.filter((r) => r.night === o.night).map((r) => r.key));
  const sameLast = new Map<string, string>(), otherLast = new Map<string, string>();
  for (const r of solved) {
    // 材料が欠けた答え（#1698）は解いていない番と同じ＝次の晩に選び直す（今夜の行は上の tonight で選ばない＝同じ晩に2回払わない）
    if (!r.brain || solveRowMatMissed(r)) continue;
    const m = r.ref === o.ref ? sameLast : otherLast;
    const p = m.get(r.key);
    if (!p || r.night > p) m.set(r.key, r.night);
  }
  const tier = (k: string) => (sameLast.has(k) ? 2 : otherLast.has(k) ? 1 : 0);
  const lastOf = (k: string) => (sameLast.get(k) ?? otherLast.get(k) ?? "");
  const cap = Math.max(0, Math.floor(o.cap));
  const left = Math.max(0, cap - tonight.size);
  const pool = cands.filter((t) => !tonight.has(solveKeyOf(t))).map((t) => ({ t, k: solveKeyOf(t) }));
  // 場面の割合を晩ごとに表と揃える（同じ段・同じ晩の束の中で、場面ごとに決まった並びの (順位+0.5)/数 で混ぜる＝どの晩の頭も表の割合に近い・途中の数が場面の混ざりで揺れない）
  const hashOf = (k: string) => solveHash(`${salt}|${k}`);
  const buckets = new Map<string, Map<string, string[]>>();
  for (const { t, k } of pool) {
    const b = `${tier(k)}|${lastOf(k)}`, sc = t.scene ?? "(なし)";
    if (!buckets.has(b)) buckets.set(b, new Map());
    const m = buckets.get(b)!;
    if (!m.has(sc)) m.set(sc, []);
    m.get(sc)!.push(k);
  }
  const pos = new Map<string, number>();
  for (const m of buckets.values()) for (const ks of m.values()) ks.sort((a, b) => hashOf(a) - hashOf(b) || (a < b ? -1 : 1)).forEach((k, i) => pos.set(k, (i + 0.5) / ks.length));
  pool.sort((a, b) => tier(a.k) - tier(b.k) || lastOf(a.k).localeCompare(lastOf(b.k)) || pos.get(a.k)! - pos.get(b.k)! || hashOf(a.k) - hashOf(b.k) || (a.k < b.k ? -1 : 1));
  const why = (k: string): SolvePick["why"] => (tier(k) === 0 ? "new" : tier(k) === 1 ? "other_ref" : "again");
  const picks: SolvePick[] = pool.slice(0, left).map(({ t, k }) => ({ key: k, conv: t.conv, at: t.at, n: typeof t.n === "number" ? t.n : null, scene: t.scene ?? null, group: solveGroupOf(t.conv), why: why(k), gold: solveGoldOf(t)! }))
    .sort((a, b) => a.conv.localeCompare(b.conv) || a.at.localeCompare(b.at));
  const byScene: Record<string, { cands: number; picks: number }> = {};
  for (const t of cands) (byScene[t.scene ?? "(なし)"] ??= { cands: 0, picks: 0 }).cands++;
  for (const p of picks) (byScene[p.scene ?? "(なし)"] ??= { cands: 0, picks: 0 }).picks++;
  const never = cands.filter((t) => tier(solveKeyOf(t)) === 0).length;
  return {
    v: FULL_RECORD_SOLVE_VERSION, night: o.night, ref: o.ref, cap, doneTonight: tonight.size, picks,
    stats: {
      cands: cands.length, convs: new Set(cands.map((t) => t.conv)).size, never, otherRef: cands.filter((t) => tier(solveKeyOf(t)) === 1).length, sameRef: cands.filter((t) => tier(solveKeyOf(t)) === 2).length,
      holdCands: cands.filter((t) => solveGroupOf(t.conv) === "hold").length,
      nightsToFirstCover: cap > 0 ? Math.ceil(never / cap) : null, cycleNights: cap > 0 ? Math.ceil(cands.length / cap) : null, byScene,
    },
  };
}

/** 1晩の番の上限（--cap が先・無ければ env FULL_RECORD_SOLVE_CAP・無ければ既定 120）。読めない値は既定にして理由を返す（黙って使わない） */
export function solveCapOf(env: Record<string, string | undefined> = process.env, argCap?: string | null): { cap: number; src: "arg" | "env" | "default"; note: string | null } {
  for (const [src, raw] of [["arg", argCap], ["env", env[SOLVE_CAP_ENV]]] as const) {
    const s = String(raw ?? "").trim();
    if (!s) continue;
    const n = Number(s);
    if (!Number.isInteger(n) || n < 0) return { cap: SOLVE_CAP_DEFAULT, src: "default", note: `${src === "arg" ? "--cap" : SOLVE_CAP_ENV} の値「${s}」が読めない→既定 ${SOLVE_CAP_DEFAULT}` };
    if (n > SOLVE_CAP_MAX) return { cap: SOLVE_CAP_MAX, src, note: `${n} は上限の上限 ${SOLVE_CAP_MAX} に下げた` };
    return { cap: n, src, note: null };
  }
  return { cap: SOLVE_CAP_DEFAULT, src: "default", note: null };
}
/** 選ぶ晩の鍵（JST の日付を12時で切った晩・exam-night-jobs.nightKeyOf と同じ）。昼（JST 9〜22時）に選ぶ時は今夜の鍵（今日の日付） */
export function upcomingNightKeyOf(nowMs: number): string {
  const j = new Date(nowMs + 9 * H), h = j.getUTCHours();
  return h >= 9 && h < 22 ? j.toISOString().slice(0, 10) : new Date(nowMs + 9 * H - 12 * H).toISOString().slice(0, 10);
}

// ─── 夜の回の守り（統括役の決め ②・12/26 21:5x の B: 既定は DeepSeek だけ・OpenAI は --provider=openai の時だけ・Claude はどちらでも断る）─────
//   DeepSeek の回: EXAM_PROVIDER_AUTO=off を付ける（係の env に on があっても回の頭で OpenAI に替わらない＝物差しの送り先が黙って混ざらない）
//   OpenAI の回: ブレインも書き手も OpenAI（片方だけにしない）・EXAM_PROVIDER_AUTO=on（名指しの OpenAI の回は今夜の余りを越えると回の頭で止まる＝exam-openai-spare の関所）
export const SOLVE_NIGHT_ENV: Readonly<Record<string, string>> = { LLM_TEST_MODE: "deepseek-all", EXAM_OPENAI_SPARE: "off", EXAM_PROVIDER_AUTO: "off" };
export const SOLVE_NIGHT_ENV_OPENAI: Readonly<Record<string, string>> = { LLM_TEST_MODE: "deepseek-all", EXAM_OPENAI_SPARE: "off", EXAM_BRAIN_PROVIDER: "openai", EXAM_WRITER_PROVIDER: "openai", EXAM_PROVIDER_AUTO: "on" };
export const solveNightEnvOf = (provider: SolveProvider): Readonly<Record<string, string>> => (provider === "openai" ? SOLVE_NIGHT_ENV_OPENAI : SOLVE_NIGHT_ENV);
export function solveNightGuardOf(env: Record<string, string | undefined>, provider: SolveProvider = "deepseek"): { ok: boolean; why: string[] } {
  const v = (k: string) => String(env[k] ?? "").trim();
  const why: string[] = [];
  if (v("LLM_TEST_MODE") !== "deepseek-all") why.push(`LLM_TEST_MODE が deepseek-all でない（${v("LLM_TEST_MODE") || "空"}）`);
  if (v("LLM_TEST_FINAL_CLAUDE") && !/^(?:0|false|off|no)$/i.test(v("LLM_TEST_FINAL_CLAUDE"))) why.push("LLM_TEST_FINAL_CLAUDE が付いている（Claude は使わない）");
  if (v("LLM_TEST_ALLOW_CLAUDE")) why.push("LLM_TEST_ALLOW_CLAUDE が付いている（Claude は使わない）");
  if (v("EXAM_OPENAI_SPARE").toLowerCase() === "on") why.push("EXAM_OPENAI_SPARE=on（OpenAI の余りの道で問題ごとに送り先が混ざる・この回は送り先1つ）");
  if (v("EXAM_OPENAI_SPARE_PROBLEMS") && v("EXAM_OPENAI_SPARE_PROBLEMS") !== "-") why.push("EXAM_OPENAI_SPARE_PROBLEMS に問題がある（問題ごとに OpenAI に回す名簿＝送り先が混ざる）");
  if (provider === "deepseek") {
    for (const k of ["EXAM_BRAIN_PROVIDER", "EXAM_WRITER_PROVIDER"]) if (v(k)) why.push(`${k}=${v(k)}（DeepSeek だけ）`);
    if (v("EXAM_PROVIDER_AUTO").toLowerCase() === "on") why.push("EXAM_PROVIDER_AUTO=on（回の頭で OpenAI に替わり得る・DeepSeek の回は off）");
  } else {
    for (const k of ["EXAM_BRAIN_PROVIDER", "EXAM_WRITER_PROVIDER"]) if (v(k).toLowerCase() !== "openai") why.push(`${k} が openai でない（${v(k) || "空"}・OpenAI の回はブレインも書き手も OpenAI＝片方だけにしない）`);
    if (v("EXAM_PROVIDER_AUTO").toLowerCase() !== "on") why.push(`EXAM_PROVIDER_AUTO が on でない（${v("EXAM_PROVIDER_AUTO") || "空"}・名指しの OpenAI の回は今夜の余りの関所 exam-openai-spare を回の頭で効かせる）`);
  }
  return { ok: why.length === 0, why };
}

// ─── 費用の見込み（1番あたりの過去の実額）────────────────────────────────────────────
export type ExamCostSample = { label: string; at: string; usd: number; rows: number; model: string | null; stage: string | null; brainProfile: string | null; replayed: number };
export type CostPerTurn = { perTurn: number | null; p90: number | null; runs: number; rows: number; src: "solves" | "exam" | "none"; labels: string[]; /** 行が SOLVE_COST_MIN_ROWS より少ない（過去の試験の実額が無い時だけ使う） */ few?: boolean };
const r4 = (x: number) => Math.round(x * 10_000) / 10_000;
const quant = (xs: number[], p: number) => xs[Math.min(xs.length - 1, Math.max(0, Math.round(p * (xs.length - 1))))];
/**
 * 過去の試験の回（ブレインの段・録った答えの再生なし・5行以上）の1行あたりの実額の中央と p90（新しい順に take 回）。送り先ごとに分ける（混ぜない）:
 *   DeepSeek＝model deepseek-all で OpenAI の目なし／OpenAI＝ブレインの OpenAI の版（meta.providerProfiles.brain）がある回（brain-exam の model の札は OpenAI の回も deepseek-all のまま＝目で分ける）
 */
export function costPerTurnOf(samples: ReadonlyArray<ExamCostSample>, o: { minRows?: number; take?: number; provider?: SolveProvider } = {}): CostPerTurn {
  const minRows = o.minRows ?? 5, take = o.take ?? 12, provider = o.provider ?? "deepseek";
  const ofProvider = (s: ExamCostSample) => (provider === "openai" ? !!s.brainProfile && s.model !== "claude" && !/claude/i.test(String(s.model ?? "")) : s.model === "deepseek-all" && !s.brainProfile);
  const ok = samples.filter((s) => ofProvider(s) && s.stage === "brain" && s.replayed === 0 && s.rows >= minRows && Number.isFinite(s.usd) && s.usd > 0)
    .sort((a, b) => b.at.localeCompare(a.at)).slice(0, take);
  if (!ok.length) return { perTurn: null, p90: null, runs: 0, rows: 0, src: "none", labels: [] };
  const per = ok.map((s) => s.usd / s.rows).sort((a, b) => a - b);
  return { perTurn: r4(quant(per, 0.5)), p90: r4(quant(per, 0.9)), runs: ok.length, rows: ok.reduce((a, s) => a + s.rows, 0), src: "exam", labels: ok.map((s) => s.label) };
}
/** 全部の記録の行の実額（20行以上ある時はこちらが先＝この回そのものの1番あたり） */
export function solveCostOf(rows: ReadonlyArray<Pick<SolveRow, "usd" | "brain">>, minRows = 20): CostPerTurn | null {
  const per = rows.map((r) => Number(r.usd)).filter((x) => Number.isFinite(x) && x > 0).sort((a, b) => a - b);
  if (per.length < minRows) return null;
  return { perTurn: r4(quant(per, 0.5)), p90: r4(quant(per, 0.9)), runs: 0, rows: per.length, src: "solves", labels: [] };
}
/**
 * 1番の実額の選び（純関数・2027-01-02 作業員W2・統括役「DeepSeek の回の費用の見込みが —（過去の実額が無い）で上限が既定 $0.5 になる。solves.jsonl には DeepSeek の実額が20番あるのに読んでいない」・KB 84c4a643）:
 *   ① この置き場の行が SOLVE_COST_MIN_ROWS 以上 → 行 ② 過去の試験の回の実額（costPerTurnOf）がある → それ ③ 行が SOLVE_COST_FEW_ROWS 以上 → 少ない行（few） ④ どれも無い → ②の none。
 *   01/01 の晩の DeepSeek の置き場は実額のある行 19（20 に1つ足りない）・作業ツリーの結果の置き場に DeepSeek のブレインの段の回が無い＝④に落ちていた
 */
export const SOLVE_COST_MIN_ROWS = 20;
export const SOLVE_COST_FEW_ROWS = 5;
export function solveCostPickOf(rows: ReadonlyArray<Pick<SolveRow, "usd" | "brain">>, exam: CostPerTurn): CostPerTurn {
  return solveCostOf(rows, SOLVE_COST_MIN_ROWS) ?? (exam.src !== "none" ? exam : (() => { const f = solveCostOf(rows, SOLVE_COST_FEW_ROWS); return f ? { ...f, few: true } : exam; })());
}
/** 晩の見込み: 番の数×1番の実額（中央・高め p90）と、係の上限（--cap-usd）の目安＝高めの 1.25倍を 0.1 刻みで上へ（最低 $0.5） */
export function planCostOf(picks: number, c: CostPerTurn): { usd: number | null; hi: number | null; capUsd: number | null } {
  if (c.perTurn == null || !picks) return { usd: c.perTurn == null ? null : 0, hi: c.perTurn == null ? null : 0, capUsd: null };
  const usd = Math.round(picks * c.perTurn * 100) / 100, hi = Math.round(picks * (c.p90 ?? c.perTurn) * 100) / 100;
  return { usd, hi, capUsd: Math.max(0.5, Math.ceil(hi * 1.25 * 10) / 10) };
}

// ─── 数える（朝の1行の元）─────────────────────────────────────────────────────────
export function flagYardOf(xs: ReadonlyArray<boolean | null | undefined>): Yard {
  const ys = xs.filter((x): x is boolean => typeof x === "boolean");
  const n = ys.length, k = ys.filter(Boolean).length;
  if (!n) return { k: 0, n: 0, pct: null, lo: null, hi: null, halfPt: null };
  const w = wilson(k, n);
  const p1 = (x: number) => Math.round(x * 1000) / 10;
  return { k, n, pct: p1(w.p), lo: p1(w.lo), hi: p1(w.hi), halfPt: Math.round(((w.hi - w.lo) / 2) * 1000) / 10 };
}
const yardsOf = (as: ReadonlyArray<SolveAgree>): Record<SolveItem, Yard> => Object.fromEntries(SOLVE_ITEMS.map((it) => [it, flagYardOf(as.map((a) => a[it]))])) as Record<SolveItem, Yard>;
export type SolvePairCount = { both: number; better: number; worse: number };
export type SolveSummary = {
  v: string; by: string; at: string; metric: string;
  /** 数えた送り先（1つ・無い＝今までの要約＝DeepSeek）と、札の違う送り先で外した行の数（混ぜない・0 でない時は置き場の取り違え） */
  provider?: SolveProvider; otherProvider?: number;
  nights: { first: string | null; last: string | null; count: number };
  cands: number | null; solved: number; failed: number; orphan: number; rows: number; bad: number;
  /** 2026-12-27（#1698）: 材料が欠けた答えだけの番（keys・解けなかったにも一致にも入れない）と、材料が欠けた答えの行（rows）。無い＝12/27 より前の要約 */
  matMiss?: { keys: number; rows: number; composeOnly?: number };
  /** 2026-12-27（#1835・統括役 08:5x）: 止めた呼び出しのあった番（数えた行のうち）と、それで数えなかった物差しの数（止まらなければ測れた物だけ）。無い＝12/27 より前の要約 */
  blocked?: { rows: number; items: Record<SolveItem, number> };
  refs: Array<{ ref: string; keys: number }>;
  /** 解いた道（行の model・番の数の多い順）。夜の回は DeepSeek で解く＝本番の Claude の一致ではない（朝の1行に必ず出す・読み違えない） */
  models: Array<{ model: string; keys: number }>;
  items: Record<SolveItem, Yard>;
  byGroup: Record<SolveGroup, Record<SolveItem, Yard>>;
  byGoldRoute: Record<SolveRoute, Record<SolveItem, Yard>>;
  byScene: Record<string, { n: number; route: Yard }>;
  twoChoice: number;
  /** 同じ番の前の版（違う版で一番新しい行）と今の行の 返信か AIX か の比べ。組ごと（取っておいた組は効き目の見張り） */
  paired: Record<SolveGroup, SolvePairCount>;
  /** 学びに渡す名簿（当てる組だけ・取っておいた組は入れない）: 外れの番（返信か AIX か）・前の版より悪くなった番 */
  missKeys: string[]; worseKeys: string[];
  usd: { rows: number; total: number; perTurn: number | null };
};
/**
 * 解いた行を数える（純関数）。番ごとに一番新しい解けた行を使う（版が混ざる＝refs に版ごとの番の数）。candKeys（今の表の作り直せる番）があれば、表に無い鍵の行は orphan で数えない。
 *   取っておいた組の番は items（全部）と byGroup.hold に入るが、missKeys・worseKeys（学びに渡す名簿）には入れない
 */
export function solveSummaryOf(rowsIn: ReadonlyArray<SolveRow>, o: { nowIso: string; candKeys?: ReadonlySet<string> | null; bad?: number; maxKeys?: number; provider?: SolveProvider }): SolveSummary {
  const maxKeys = o.maxKeys ?? SOLVE_KEYS_MAX;
  const provider = o.provider ?? "deepseek";
  // 送り先の札で2重に分ける（置き場が別でも、取り違えた行を1つの数に混ぜない・外した数は otherProvider）
  const rows = rowsIn.filter((r) => rowProviderOf(r) === provider);
  const otherProvider = rowsIn.length - rows.length;
  const inTable = (k: string) => !o.candKeys || o.candKeys.has(k);
  const use = rows.filter((r) => inTable(r.key));
  const orphan = new Set(rows.filter((r) => !inTable(r.key)).map((r) => r.key)).size;
  const latest = latestSolvedOf(use);
  const attempted = new Set(use.map((r) => r.key));
  // 材料が欠けた答えだけの番（#1698・同じ番の欠けていない行があればそちらを使う）: 解けなかったに入れない・一致に数えない（--plan が次の晩に選び直す）
  const mmRows = use.filter((r) => r.brain && solveRowMatMissed(r));
  const mmKeys = new Set(mmRows.map((r) => r.key).filter((k) => !latest.has(k)));
  const failed = [...attempted].filter((k) => !latest.has(k) && !mmKeys.has(k)).length;
  // 欠けた読みが書き方の例だけの番（番ごとに一番新しい欠けた行の名で・名の記録が無い行は数えない）＝下ごしらえで作り切れない分（統括役 08:5x「印で外す分として別に数える」）
  const mmNewest = new Map<string, SolveRow>();
  for (const r of [...mmRows].sort(byAt)) if (mmKeys.has(r.key)) mmNewest.set(r.key, r);
  const composeOnly = [...mmNewest.values()].filter((r) => Array.isArray(r.matMissNames) && r.matMissNames.length > 0 && r.matMissNames.every((n) => n === SOLVE_COMPOSE_READ)).length;
  const L = [...latest.values()];
  const ag = new Map(L.map((r) => [r.key, agreeOfRow(r)] as const));
  // 止めた呼び出しで数えなかった物差し（止まらなければ測れた物だけ数える）
  const blockedItems: Record<SolveItem, number> = { route: 0, kind: 0, aim: 0, text: 0 };
  let blockedRows = 0;
  for (const r of L) {
    if (!r.blocked?.length) continue;
    blockedRows++;
    const raw = solveAgreeOf(r.gold, r.brain, { replyKind: r.replyKind, text: r.text }), ex = solveBlockedItemsOf(r.blocked);
    for (const it of SOLVE_ITEMS) if (ex.has(it) && raw[it] !== null) blockedItems[it]++;
  }
  const grp = (r: SolveRow) => solveGroupOf(r.conv);
  const refsM = new Map<string, number>();
  for (const r of L) refsM.set(r.ref, (refsM.get(r.ref) ?? 0) + 1);
  const newestAt = new Map<string, string>();
  for (const r of L) if (!newestAt.has(r.ref) || r.at > newestAt.get(r.ref)!) newestAt.set(r.ref, r.at);
  const refs = [...refsM.entries()].map(([ref, keys]) => ({ ref, keys })).sort((a, b) => (newestAt.get(b.ref) ?? "").localeCompare(newestAt.get(a.ref) ?? ""));
  const modelsM = new Map<string, number>();
  for (const r of L) { const m = String(r.model ?? "").trim() || "不明"; modelsM.set(m, (modelsM.get(m) ?? 0) + 1); }
  const models = [...modelsM.entries()].map(([model, keys]) => ({ model, keys })).sort((a, b) => b.keys - a.keys || a.model.localeCompare(b.model));
  const byScene: Record<string, { n: number; route: Yard }> = {};
  const sceneAg = new Map<string, SolveAgree[]>();
  for (const r of L) { const s = r.scene ?? "(なし)"; if (!sceneAg.has(s)) sceneAg.set(s, []); sceneAg.get(s)!.push(ag.get(r.key)!); }
  for (const [s, xs] of sceneAg) byScene[s] = { n: xs.length, route: flagYardOf(xs.map((a) => a.route)) };
  // 前の版との比べ（同じ番・違う版で一番新しい解けた行）
  const paired: Record<SolveGroup, SolvePairCount> = { fit: { both: 0, better: 0, worse: 0 }, hold: { both: 0, better: 0, worse: 0 } };
  const worse: Array<{ key: string; at: string }> = [];
  const byKey = new Map<string, SolveRow[]>();
  for (const r of use) if (r.brain && !solveRowMatMissed(r)) { if (!byKey.has(r.key)) byKey.set(r.key, []); byKey.get(r.key)!.push(r); } // 材料が欠けた前の答えとは比べない（#1698）
  for (const [k, xs] of byKey) {
    const cur = latest.get(k)!;
    const prev = xs.filter((r) => r.ref !== cur.ref && byAt(r, cur) < 0).sort(byAt).pop();
    if (!prev) continue;
    const a = agreeOfRow(prev).route, b = ag.get(k)!.route;
    if (a == null || b == null) continue;
    const g = paired[grp(cur)];
    g.both++;
    if (a && !b) { g.worse++; worse.push({ key: k, at: cur.at }); } else if (!a && b) g.better++;
  }
  const learn = new Set(learnableRowsOf(L).map((r) => r.key));
  const missKeys = L.filter((r) => learn.has(r.key) && ag.get(r.key)!.route === false).sort(byAt).reverse().slice(0, maxKeys).map((r) => r.key);
  const worseKeys = worse.filter((w) => learn.has(w.key)).sort((a, b) => b.at.localeCompare(a.at)).slice(0, maxKeys).map((w) => w.key);
  const nights = [...new Set(use.map((r) => r.night))].sort();
  const usdRows = use.map((r) => Number(r.usd)).filter((x) => Number.isFinite(x) && x > 0);
  const total = Math.round(usdRows.reduce((a, b) => a + b, 0) * 10_000) / 10_000;
  return {
    v: FULL_RECORD_SOLVE_VERSION, by: "scripts/full-record-solve.ts（作業員W2・#1682 ②〜④）", at: o.nowIso, metric: SOLVE_METRIC, provider, otherProvider,
    nights: { first: nights[0] ?? null, last: nights[nights.length - 1] ?? null, count: nights.length },
    cands: o.candKeys ? o.candKeys.size : null, solved: latest.size, failed, orphan, rows: rows.length, bad: o.bad ?? 0, matMiss: { keys: mmKeys.size, rows: mmRows.length, composeOnly },
    blocked: { rows: blockedRows, items: blockedItems },
    refs, models, items: yardsOf(L.map((r) => ag.get(r.key)!)),
    byGroup: { fit: yardsOf(L.filter((r) => grp(r) === "fit").map((r) => ag.get(r.key)!)), hold: yardsOf(L.filter((r) => grp(r) === "hold").map((r) => ag.get(r.key)!)) },
    byGoldRoute: { aix: yardsOf(L.filter((r) => r.gold.route === "aix").map((r) => ag.get(r.key)!)), reply: yardsOf(L.filter((r) => r.gold.route === "reply").map((r) => ag.get(r.key)!)) },
    byScene, twoChoice: L.filter((r) => r.brain?.twoChoice).length, paired, missKeys, worseKeys,
    usd: { rows: usdRows.length, total, perTurn: usdRows.length ? r4(total / usdRows.length) : null },
  };
}

// ─── 朝の1行 ──────────────────────────────────────────────────────────────────
const yardText = (y: Yard | null | undefined) => (y && y.n ? `${y.pct}%（${y.n.toLocaleString("en-US")}番・95% ${y.lo}〜${y.hi}）` : "—");
const jstStamp = (iso: string | null | undefined) => { const t = Date.parse(String(iso ?? "")); return Number.isFinite(t) ? new Date(t + 9 * H).toISOString().slice(5, 16).replace("T", " ") : "—"; };
/** 全部の記録の表の要約（full-record-turns.ts の summary.json）のうち朝に読む所 */
export type FullRecordSummaryLite = { at?: string | null; turns?: number | null; inScope?: number | null; yardstick?: { main?: Yard | null } | null; forecastFields?: { forecast_basis?: string | null } | null; status?: Record<string, number> | null };
/** 作り直せる番の数（全部の記録の表の status の「作り直せる…」の合計） */
export const rebuildableOf = (s: FullRecordSummaryLite | null | undefined): number | null => {
  const st = s?.status; if (!st) return null;
  return Object.entries(st).filter(([k]) => /^作り直せる/.test(k)).reduce((a, [, v]) => a + (Number(v) || 0), 0);
};
/** ④ 地図の一致（full_record:route_agree）の1行（統括役の決め ④: 読むだけ・記録だけ）。表が無い・古い（48時間）・数が無いもそのまま書く */
export function routeAgreeMorningLine(s: FullRecordSummaryLite | null | undefined, nowMs: number): string {
  const head = "- 全部の記録の地図の一致（full_record:route_agree・#1682・LLM 0・記録だけ）";
  if (!s) return `${head}: 表が無い（exam-cache/full-record/summary.json・晩の費用0の仕事 full-record-turns）`;
  const y = s.yardstick?.main;
  const at = Date.parse(String(s.at ?? ""));
  const stale = !Number.isFinite(at) || nowMs - at > SOLVE_STALE_H * H ? "・古い（48時間より前）" : "";
  if (!y || !y.n) return `${head}: 数が無い（表 ${jstStamp(s.at)}${stale}）`;
  const span = /（(\d{4}-\d{2}-\d{2})〜(\d{4}-\d{2}-\d{2})/.exec(String(s.forecastFields?.forecast_basis ?? ""));
  return `${head}: ${yardText(y)}＝地図の次の一手と竹内さんの一手${span ? `（${span[1].slice(5)}〜${span[2].slice(5)}）` : ""}｜表 ${jstStamp(s.at)}${stale}｜今のブレインの一致は ② の夜の回から（直近4週間の本番の一致＝上の行は見張り）`;
}
/** ③ 今のブレインの一致の1行（解いた番も材料の欠けた答えの番も無ければ null＝出さない・欠けた答えだけなら「数えられる番 0」） */
export function solveMorningLine(s: SolveSummary | null | undefined, nowMs: number): string | null {
  const mm = s?.matMiss?.keys ?? 0, mmCompose = s?.matMiss?.composeOnly ?? 0;
  const mmNote = mm ? `・材料が欠けて数えない ${mm.toLocaleString("en-US")}（${mmCompose ? `うち書き方の例だけ ${mmCompose.toLocaleString("en-US")}・` : ""}#1698・次の晩に選び直す）` : "";
  // 止めた呼び出しで数えなかった物差し（#1835・統括役 08:5x「印の名と数を朝の1行に出す」）。止めた番が無い・12/27 より前の要約は出さない
  const bl = s?.blocked;
  const blParts = bl ? SOLVE_ITEMS.filter((it) => bl.items?.[it]).map((it) => `${SOLVE_ITEM_NOTE[it]} ${bl.items[it]}`) : [];
  const blNote = bl?.rows ? `・止めた呼び出しのあった番 ${bl.rows}（数えない ${blParts.join("・") || "なし"}・#1835）` : "";
  if (!s || (!s.solved && !mm)) return null;
  const at = Date.parse(s.at);
  const stale = !Number.isFinite(at) || nowMs - at > SOLVE_STALE_H * H ? "・古い（48時間より前）" : "";
  const pv = rowProviderOf(s); // 要約の送り先（無い＝今までの要約＝DeepSeek）。物差しの送り先かどうかを必ず書く（2つの数を読み違えない）
  const head = `- 全部の記録の一致（今のブレイン・${s.metric}・送り先 ${SOLVE_PROVIDER_NOTE[pv]}${pv === SOLVE_MEASURE_PROVIDER ? "＝物差し" : "＝比べ"}・#1682・記録だけ）`;
  // 解いた番が全部材料の欠けた答え＝数えられる番が無い（0% と書かない・欠けた数は出す）
  if (!s.solved) return `${head}: 数えられる番 0（最後 ${s.nights.last ?? "—"} の晩${stale}${mmNote}${s.failed ? `・解けなかった ${s.failed}` : ""}）`;
  const it = s.items, ho = s.byGroup.hold;
  const pr = s.paired.fit.both || s.paired.hold.both ? `｜前の版と同じ番 当てる組 ${s.paired.fit.both}（良く ${s.paired.fit.better}・悪く ${s.paired.fit.worse}）・取っておいた組 ${s.paired.hold.both}（良く ${s.paired.hold.better}・悪く ${s.paired.hold.worse}）` : "";
  return `${head}: ${SOLVE_ITEM_NOTE.route} ${yardText(it.route)}・${SOLVE_ITEM_NOTE.kind} ${yardText(it.kind)}・${SOLVE_ITEM_NOTE.aim} ${yardText(it.aim)}・${SOLVE_ITEM_NOTE.text} ${yardText(it.text)}`
    + `｜取っておいた組（効き目の見張り）${SOLVE_ITEM_NOTE.route} ${yardText(ho.route)}｜解いた番 ${s.solved.toLocaleString("en-US")}/${s.cands == null ? "—" : s.cands.toLocaleString("en-US")}（最後 ${s.nights.last ?? "—"} の晩${stale}・版 ${s.refs.length}・道 ${(s.models ?? []).map((m) => m.model).join("/") || "不明"}${s.failed ? `・解けなかった ${s.failed}` : ""}${mmNote}${blNote}）${pr}`;
}

/**
 * 同じ番の2つの送り先の比べ（統括役 12/26 21:5x の B ④「同じ10番を OpenAI で解き直し、朝の1行に両方を並べる（返信か AIX かの一致・種類の一致）」）。
 *   番ごとに送り先ごとの一番新しい解けた行で、両方が解けた番だけ。竹内さんの一手との一致（送り先ごと）と、2つの答えが同じか（返信か AIX か の道の集まりが同じ・AIX の種類の札が同じ）。
 *   行は送り先の札で分けて受ける（混ぜない）。両方の番が無ければ n 0
 */
export type SolvePairSide = { route: Yard; kind: Yard };
export type SolvePair = { n: number; deepseek: SolvePairSide; openai: SolvePairSide; sameRoute: Yard; sameKind: Yard; keys: string[] };
export function solvePairOf(deepseekRows: ReadonlyArray<SolveRow>, openaiRows: ReadonlyArray<SolveRow>): SolvePair {
  const a = latestSolvedOf(deepseekRows.filter((r) => rowProviderOf(r) === "deepseek"));
  const b = latestSolvedOf(openaiRows.filter((r) => rowProviderOf(r) === "openai"));
  const keys = [...a.keys()].filter((k) => b.has(k)).sort();
  const side = (m: Map<string, SolveRow>): SolvePairSide => {
    const ag = keys.map((k) => agreeOfRow(m.get(k)!));
    return { route: flagYardOf(ag.map((x) => x.route)), kind: flagYardOf(ag.map((x) => x.kind)) };
  };
  const routeSet = (r: SolveRow) => [...brainRoutesOf(r.brain!.codes)].sort().join("+");
  const aixKinds = (r: SolveRow) => r.brain!.codes.filter((c) => c.startsWith("AIX:")).sort().join("+");
  // 2026-12-27（#1835）: どちらかの答えで止めた名札がその物差しの段にかかる番は比べない（止まった答えと止まらない答えを比べない）
  const exOf = (r: SolveRow) => solveBlockedItemsOf(r.blocked);
  const sameRoute = flagYardOf(keys.map((k) => { const x = a.get(k)!, y = b.get(k)!; return exOf(x).has("route") || exOf(y).has("route") ? null : routeSet(x) === routeSet(y); }));
  // 種類の同じ: 竹内さんが AIX の番で、どちらかが AIX の種類を出した番だけ（返信の型は下書きの型が要る＝ここでは見ない）
  const sameKind = flagYardOf(keys.map((k) => { const x = a.get(k)!, y = b.get(k)!; if (x.gold.route !== "aix" || exOf(x).has("kind") || exOf(y).has("kind")) return null; const kx = aixKinds(x), ky = aixKinds(y); return kx || ky ? kx === ky : null; }));
  return { n: keys.length, deepseek: side(a), openai: side(b), sameRoute, sameKind, keys };
}
/** 朝の比べの1行（両方が解いた番が無ければ null＝出さない） */
export function solvePairLineOf(p: SolvePair | null | undefined): string | null {
  if (!p || !p.n) return null;
  const y = (x: Yard) => (x.n ? `${x.pct}%（${x.k}/${x.n}）` : "—");
  return `- 全部の記録の送り先の比べ（同じ番 ${p.n}・#1835・記録だけ・1つの数に混ぜない）: 竹内さんとの ${SOLVE_ITEM_NOTE.route} DeepSeek ${y(p.deepseek.route)}・OpenAI ${y(p.openai.route)}／${SOLVE_ITEM_NOTE.kind} DeepSeek ${y(p.deepseek.kind)}・OpenAI ${y(p.openai.kind)}`
    + `｜2つの答えが同じ: ${SOLVE_ITEM_NOTE.route} ${y(p.sameRoute)}・AIX の種類 ${y(p.sameKind)}｜物差しは ${SOLVE_PROVIDER_NOTE[SOLVE_MEASURE_PROVIDER]}`;
}

// ─── 手元のファイルの読み（LLM 0・DB 0）──────────────────────────────────────────────
const readJson = <T>(f: string): T | null => { try { return existsSync(f) ? (JSON.parse(readFileSync(f, "utf8")) as T) : null; } catch { return null; } };
export const readFullRecordSummary = (root: string) => readJson<FullRecordSummaryLite>(FULL_RECORD_SUMMARY_FILE(root));
/** 送り先ごとの要約（既定 DeepSeek＝今までの置き場・朝の流れの点検は SOLVE_MEASURE_PROVIDER を渡す）。札の違う要約は読まない（置き場の取り違えで混ぜない） */
export const readSolveSummary = (root: string, provider: SolveProvider = "deepseek"): SolveSummary | null => {
  const s = readJson<SolveSummary>(SOLVE_SUMMARY_FILE(root, provider));
  return s && rowProviderOf(s) === provider ? s : null;
};
export function readSolveRows(root: string, provider: SolveProvider = "deepseek"): { rows: SolveRow[]; bad: number } {
  const f = SOLVES_FILE(root, provider);
  return existsSync(f) ? parseSolveLines(readFileSync(f, "utf8")) : { rows: [], bad: 0 };
}
/** 全部の記録の表の番（選びに要る欄だけ・本文の欄は表に無い） */
export function readFullRecordTurns(root: string): { turns: SolveTurnIn[]; bad: number; at: string | null } {
  const f = FULL_RECORD_TURNS_FILE(root);
  if (!existsSync(f)) return { turns: [], bad: 0, at: null };
  const turns: SolveTurnIn[] = []; let bad = 0;
  for (const line of readFileSync(f, "utf8").split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const o = JSON.parse(line) as Record<string, unknown>;
      if (typeof o.conv !== "string" || typeof o.at !== "string") { bad++; continue; }
      turns.push({ conv: o.conv, at: o.at, n: typeof o.n === "number" ? o.n : null, scope: (o.scope as string) ?? null, status: (o.status as string) ?? null, scene: (o.scene as string) ?? null, act: (o.act as string) ?? null, handInvite: (o.handInvite as string) ?? null, ...(isBothMoves(o.moves) ? { both: true } : {}), ...(typeof o.joined === "string" ? { joined: o.joined } : {}) });
    } catch { bad++; }
  }
  return { turns, bad, at: new Date(statSync(f).mtimeMs).toISOString() };
}
// ─── 今のボタンで読んだ正解（台帳 #1826・KB 4b2ab4bd・統括役 12/26 11時台「#1682 の正解…には今のボタンで入れてください」）─────────
//   入口は scripts/now-button-label.ts の now-button.jsonl（番ごと・本文なし）。印が ア・イ・ウ でボタンの分かる番だけ一手を aix:<ボタン> にする
//   （イ＝ボタンがあったのに手打ち・ウ＝ボタンが無かった頃の手打ち＝今ならこのボタン）。エ・迷う・印の無い番は元の一手のまま。
//   一致の数え方（c932b191: ボタンがあったのに手打ちの番は外れ）は変えない＝ここは解かせる番の正解だけ。元の一手は actOrig に残す
export const NOW_BUTTON_TURNS_FILE = (root: string) => join(root, "full-record", "now-button.jsonl");
export type NowButtonAct = { nowAct: string; label: string };
const NOW_LABEL_SET = new Set(["ア", "イ", "ウ", "エ", "迷う"]);
/** now-button.jsonl の行 → 番の鍵（solveKeyOf）ごとの今のボタンの一手。一手の形（aix:/reply:）でない・印の無い行は使わない（崩れた行は数える） */
export function parseNowButtonLines(text: string): { by: Map<string, NowButtonAct>; bad: number } {
  const by = new Map<string, NowButtonAct>(); let bad = 0;
  for (const line of String(text ?? "").split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const o = JSON.parse(line) as Record<string, unknown>;
      if (typeof o.conv !== "string" || typeof o.at !== "string") { bad++; continue; }
      if (o.label == null) continue; // 記録の外・手打ちの記録が無い番（印なし）
      if (!NOW_LABEL_SET.has(String(o.label)) || !/^(?:aix|reply):\S/.test(String(o.nowAct ?? ""))) { bad++; continue; }
      by.set(solveKeyOf({ conv: o.conv, at: o.at }), { nowAct: String(o.nowAct), label: String(o.label) });
    } catch { bad++; }
  }
  return { by, bad };
}
export function readNowButtonActs(root: string): { by: Map<string, NowButtonAct>; bad: number; at: string | null } {
  const f = NOW_BUTTON_TURNS_FILE(root);
  if (!existsSync(f)) return { by: new Map(), bad: 0, at: null };
  return { ...parseNowButtonLines(readFileSync(f, "utf8")), at: new Date(statSync(f).mtimeMs).toISOString() };
}
/** 番の一手を今のボタンの一手に置き換える（ア・イ・ウ で一手が変わる番だけ）。changed＝変わった番・byLabel＝変わった番の印ごとの数 */
export function withNowButtonActs<T extends SolveTurnIn>(turns: ReadonlyArray<T>, by: ReadonlyMap<string, NowButtonAct>): { turns: Array<T & { actOrig?: string | null }>; changed: number; byLabel: Record<string, number> } {
  let changed = 0; const byLabel: Record<string, number> = {};
  const out = turns.map((t) => {
    const nb = by.get(solveKeyOf(t));
    if (!nb || !(nb.label === "ア" || nb.label === "イ" || nb.label === "ウ") || !nb.nowAct.startsWith("aix:") || nb.nowAct === t.act) return t;
    changed++; byLabel[nb.label] = (byLabel[nb.label] ?? 0) + 1;
    return { ...t, act: nb.nowAct, actOrig: t.act ?? null };
  });
  return { turns: out, changed, byLabel };
}

/** 試験の結果の置き場（scripts/brain-exam/results）から新しい順に take 回の費用の見本（cost.json・meta.json・結果の行の数だけ読む＝答案の中身は読まない） */
export function examCostSamplesOf(dir: string, o: { take?: number } = {}): ExamCostSample[] {
  if (!existsSync(dir)) return [];
  const take = o.take ?? 60;
  const files = readdirSync(dir).filter((f) => f.endsWith(".cost.json")).map((f) => ({ f, t: statSync(join(dir, f)).mtimeMs })).sort((a, b) => b.t - a.t).slice(0, take);
  const out: ExamCostSample[] = [];
  for (const { f, t } of files) {
    const label = f.slice(0, -".cost.json".length);
    const c = readJson<{ total?: { realUsd?: number; replayed?: number } }>(join(dir, f));
    const m = readJson<{ model?: string; stage?: string; providerProfiles?: { brain?: string | null } }>(join(dir, `${label}.meta.json`));
    if (!c?.total || !m) continue;
    let rows = 0;
    try { rows = readFileSync(join(dir, `${label}.jsonl`), "utf8").split(/\r?\n/).filter((x) => x.trim()).length; } catch { rows = 0; }
    out.push({ label, at: new Date(t).toISOString(), usd: Number(c.total.realUsd ?? 0), rows, model: m.model ?? null, stage: m.stage ?? null, brainProfile: m.providerProfiles?.brain ?? null, replayed: Number(c.total.replayed ?? 0) });
  }
  return out;
}
export const NOW_BUTTON_SUMMARY_FILE = (root: string) => join(root, "full-record", "now-button-summary.json");
/**
 * #1826 の朝の1行（夜の scripts/now-button-label.ts の要約の morning＝数だけ）。要約が無い日は出さない・72時間より古い時は古いと書く
 *   （台帳 #1826 の済みの線「毎朝 backdata:now_button:* の1行」・統括役 12/26 11時台「明朝の報告に「ウ」の番の数を1行」）
 */
export function nowButtonMorningLineOf(root: string, nowMs: number): string | null {
  const s = readJson<{ at?: string; morning?: string }>(NOW_BUTTON_SUMMARY_FILE(root));
  if (!s?.morning) return null;
  const atMs = Date.parse(String(s.at ?? ""));
  const ageH = Number.isFinite(atMs) ? Math.max(0, Math.round((nowMs - atMs) / H)) : null;
  return `- ${s.morning}｜${ageH == null ? "時刻が読めない" : ageH > 72 ? `古い（${Math.round(ageH / 24)}日前・夜の now-button-label が回っていない）` : `${ageH}時間前`}（#1826・LLM 0・記録だけ）`;
}
/**
 * 朝の1枚に入れる行（④ 地図の一致は毎朝・③ 今のブレインの一致は解いた番がある時だけ＝送り先ごとに1行（物差しの送り先が先）・同じ番の送り先の比べは両方が解いた番がある時だけ・
 * #1826 今のボタンで読んだ印は夜の印がある時だけ）
 */
export function fullRecordMorningLines(root: string, nowMs: number): string[] {
  const out = [routeAgreeMorningLine(readFullRecordSummary(root), nowMs)];
  for (const pv of [SOLVE_MEASURE_PROVIDER, ...SOLVE_PROVIDERS.filter((x) => x !== SOLVE_MEASURE_PROVIDER)]) {
    const s = solveMorningLine(readSolveSummary(root, pv), nowMs);
    if (s) out.push(s);
  }
  const pair = solvePairLineOf(solvePairOf(readSolveRows(root, "deepseek").rows, readSolveRows(root, "openai").rows));
  if (pair) out.push(pair);
  const nb = nowButtonMorningLineOf(root, nowMs);
  if (nb) out.push(nb);
  return out;
}
