// scripts/lib/merge-wait.ts — 作業員が work_log に sha で報告した直しが main に入ったか（合流待ち）の事実と、流れの点検 worker_merge_wait の判定（LLM なし・DB は work_log の軽い読み・git は手元の読みだけ）
//
// 2026-12-25 作業員W2（竹内さん 12/24「ちゃんと本番に反映されるっていうつなぐ部分。ここもちょっと重点的に」KB 4a34cb19【決定】P1・
//   作業の完了はマスト KB c6a9eb08「黙って残さず…やらない（dropped＋理由）」）:
//   本番までの道（作った→合流→試験に積んだ→…）の最初のつなぎ「作業員が sha で報告した → 統括役が main に合流した／入れないと決めた」を sha で見る物が無かった。
//   台帳（work_items）は作業の段を見るが sha を見ない。W1 の本番までの道の地図（#1641 road-to-prod）はスイッチのある台帳の行を「main のコードにスイッチの名があるか」で見る
//   ＝スイッチの無い直し（見張り・読みの直し・台本・試験の問題）は見ない。
//   12/25 18時に数えた実物: 7日で作業員が報告した sha 114 のうち main に入った 60（報告から push まで 中央 1.9時間・9割 8.0時間・一番長い 17.5時間＝origin/main の reflog）・
//   入っていない 54（12/24 に報告した 15本が 23〜38時間・統括役の行で「入れない」と書いたのは 7c2bd73ad の1本だけ＝代わりの cd9a1481d は入った）。
//   その前の 12/07〜12/15 に報告した 30本は全部 main に入っていた＝12/24 から作業員2人で1日40本ほど報告するようになって、合流の列からこぼれ始めた形。
//   線 MERGE_WAIT_HOURS=30: 夜の合流は1日1回（0時すぎ）＝合流の直後に報告した sha は 24時間ほど待つ。30時間＝夜の合流を1回逃した＋余裕。
//   数えから外す物（分かれ道のもう1本の出口＝待ちではない）: main の祖先／同じ題のコミットが main にある（cherry-pick・作り直し）／合流の枝の merge で親が全部 main にある／
//   題が wip／統括役の行で sha のすぐ後（同じ句の16字まで・次の sha の手前まで）か前（6字まで）に 入れない・見送り・保留・取り下げ・やめる・代わり・作り直し・合流しない と書いた sha。
//   手元に無い sha（他の PC・打ち間違い）は数だけ出す（確かめられない＝赤にしない）。git か work_log を読めなければ null＝？
//   読み: work_log の14日の commit_ref の行（3つの欄だけ）と、待ちの sha がある時だけ統括役の行（一番古い待ちの報告の6時間前から）。
//   git は6回まで（rev-parse・main の log 5,000本・合流の枝の頭・push 前の合流の枝の rev-list・cat-file --batch-check・main に無い sha の log）＝sha ごとには呼ばない。
//   待ちのうち統括役の合流の枝（tmp-merge-*）にある物は「合流の枝で push 待ち」と分けて出す（12/25 12:06 の tmp-merge-1225m に 390d3f819 ほか＝列に無い物と直す手が違う）
//
// 2026-12-27 統括役（見回りの詰まりの点検・KB 9e0ef8e5・作業の完了はマスト c6a9eb08）: 緑のまま作業員の直しが2本 main から抜けていた（12/24〜25 の報告・3日）。
//   ① 作り直しの新しい版を「入れない」と読んでいた: 統括役 12/25 21:44「ea587c295 は e399ccffe に作り直し」の e399ccffe の後ろに「作り直」があり入れない決めに数えた
//      （前の版 ea587c295 は 21:27「作り直し（e399ccffe）」で外れ、新しい版 e399ccffe も外れ＝仕事ごと消えた）。
//      作り直しは仕事を消さない: 「A は作り直し（B）」「A は作り直しの B」＝A を外す／「A は B に作り直し」「A は B（作り直し）」＝A を外し B は待ちに残す／
//      新しい版の名が同じ句に無い（「A は W2 が作り直し中」）＝A も外さない（新しい版の sha を書くまで待ち）。新しい版が報告に無ければ待ちに足す（統括役の行の時刻から）。
//   ② commit_ref を空にして本文だけに sha を書いた報告を見ていなかった: W1 12/24 01:45「edece3067（枝 w1-nup-newcond-1224・…」＝14日に作業員の本文だけの sha 47本・main に無い 4本。
//      作業員の行の本文の「<sha>（枝 w1-…」「<sha>（w2-…」（自分の枝の頭の書き方）も報告に数える（読みは本文にその形がある行だけ・DB の正規表現で絞る）。
import { execFileSync } from "node:child_process";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllRowsResult } from "./fetch-all-rows";
import { normalizeActor } from "./owner-request-managed";

/** 報告から合流までの線（時間）。夜の合流を1回逃した＋余裕 */
export const MERGE_WAIT_HOURS = 30;
/** 報告を読む窓（日）。12/07〜12/15 の報告は全部 main に入っている＝古い枝の雑音は無い */
export const MERGE_WAIT_WINDOW_DAYS = 14;
/** main の log を読む本数（12/25 で 10/23 まで届く＝2か月） */
export const MERGE_WAIT_MAIN_LOG = 5000;
/** 統括役の行の名（normalizeActor の後・「統括役（棚卸し）」も統括役）。session＝統括役のセッションが書く行 */
export const MERGE_WAIT_COORDINATORS: ReadonlySet<string> = new Set(["統括役", "session"]);
/** 入れない決め（sha の後ろの同じ句）。「入れないと」「見送るか」のような条件・問いは数えない */
export const MERGE_DECLINE_AFTER_RE = /(入れない(?![とでか])|合流しない(?![とでか])|見送(?:り(?!か)|る(?!か)|った)|保留|取り下げ|やめ(?:る(?!か)|た|て)|代わり|作り直)/;
/** sha の前に書く形（「見送り: 7c2bd73ad」「保留 3b7536423」） */
export const MERGE_DECLINE_BEFORE_RE = /(入れない|見送り|保留|取り下げ)[\s:：]{0,2}$/;
/** 作り直しの新しい版の側（「B に作り直し」「B へ作り直した」「B として作り直し」）＝ B は外さない */
export const MERGE_REMAKE_INTO_RE = /^\s*(?:に|へ|として)\s*作り直/;
/** 前の版と新しい版のつなぎ（「A は B」「A を B」「A→B」「A が B」）。「A と B」「A・B」は並び＝つながない */
export const MERGE_REMAKE_LINK_RE = /^\s*(?:は|を|が|→|->)\s*$/;
/** 作業員が本文だけに書いた自分のコミット（「edece3067（枝 w1-nup-newcond-1224・…」「65c559bad（w2-1624-legs-1227）」） */
export const MERGE_TEXT_SHA_RE = /\b([0-9a-f]{7,40})（(?:枝\s*)?w\d+-[0-9a-z]/gi;
/** 上と同じ形を DB で絞る正規表現（PostgREST の imatch＝Postgres の ~*・JS の方より狭くしない） */
export const MERGE_TEXT_SHA_SQL = "[0-9a-f]{7,40}（(枝[[:space:]]*)?w[0-9]+-";
const SHA_RE = /\b[0-9a-f]{7,40}\b/gi;
const CLAUSE_RE = /[。\n；;・]/;
const WIP_RE = /^\s*wip(?:[\s(（:：]|$)/i;
const H = 3_600_000;
const D = 24 * H;

export type MergeWaitReport = { sha: string; actor: string; at: string };
export type MergeShaState = "in" | "subject" | "absorbed" | "wip" | "missing" | "out";
/** 手元の git の読み（readMergeGit）。mainShas・mainSubjects は origin/main の新しい MERGE_WAIT_MAIN_LOG 本 */
export type MergeWaitGit = {
  mainHead: string;
  mainShas: ReadonlySet<string>;
  mainSubjects: ReadonlySet<string>;
  /** 報告の sha → 手元の full sha（無い・曖昧・コミットでない時は null） */
  resolved: ReadonlyMap<string, string | null>;
  /** main に無い sha の親と題 */
  commits: ReadonlyMap<string, { parents: string[]; subject: string }>;
  /** 合流の枝（MERGE_QUEUE_REF_GLOB）にあって main に無いコミット＝統括役が合流の枝に入れて push 待ち（読めなければ空） */
  queued?: ReadonlySet<string>;
};
/** 流れの点検の事実。waiting は報告の古い順・sha は頭9字・queued＝合流の枝にある（push 待ち） */
export type MergeWaitFact = {
  mainHead: string; reports: number; inMain: number; sameSubject: number; absorbed: number; wip: number; missing: number;
  declined: Array<{ sha: string; at: string }>;
  waiting: Array<{ sha: string; actor: string; at: string; queued?: boolean }>;
};
/** 統括役の合流の枝（12/24〜25 の実物: tmp-merge-1225a〜m・合流して試験と tsc の後に push する） */
export const MERGE_QUEUE_REF_GLOB = "refs/heads/tmp-merge-*";
export type GitRun = (args: string[], input?: string) => string;

/** commit_ref の欄の sha（7〜40字の16進・小文字・重ねない） */
export function shasOfRef(ref: string | null | undefined): string[] {
  return [...new Set([...String(ref ?? "").matchAll(SHA_RE)].map((m) => m[0].toLowerCase()))];
}

/** 作業員（normalizeActor が「作業員…」）の報告を sha ごとに1つ（一番早い行の時刻と名・sha は見た中で一番長い形・頭7字で重ねる） */
export function reportsOf(rows: ReadonlyArray<{ actor: string | null; created_at: string | null; commit_ref: string | null }>): MergeWaitReport[] {
  const by = new Map<string, MergeWaitReport>();
  for (const r of rows) {
    const actor = normalizeActor(r.actor);
    if (!actor.startsWith("作業員")) continue;
    const at = String(r.created_at ?? "");
    if (!Number.isFinite(Date.parse(at))) continue;
    for (const sha of shasOfRef(r.commit_ref)) {
      const k = sha.slice(0, 7), prev = by.get(k);
      if (!prev) { by.set(k, { sha, actor, at }); continue; }
      const longer = sha.length > prev.sha.length ? sha : prev.sha;
      by.set(k, Date.parse(at) < Date.parse(prev.at) ? { sha: longer, actor, at } : { ...prev, sha: longer });
    }
  }
  return [...by.values()].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

/** 本文だけに sha を書いた行（commit_ref が空）を reportsOf に渡す形にする（本文の MERGE_TEXT_SHA_RE の sha だけ・無ければ commit_ref も空） */
export function textReportRows(rows: ReadonlyArray<{ actor: string | null; created_at: string | null; summary: string | null }>): Array<{ actor: string | null; created_at: string | null; commit_ref: string | null }> {
  return rows.map((r) => ({ actor: r.actor, created_at: r.created_at, commit_ref: [...String(r.summary ?? "").matchAll(MERGE_TEXT_SHA_RE)].map((m) => m[1]).join(" ") || null }));
}

/** 1つの sha が main に入ったか（入った・同じ題・合流の枝で入った・wip・手元に無い・待ち） */
export function shaState(sha: string, g: MergeWaitGit): MergeShaState {
  const full = g.resolved.get(sha) ?? null;
  if (!full) return "missing";
  if (g.mainShas.has(full)) return "in";
  const c = g.commits.get(full);
  if (!c) return "out";
  if (WIP_RE.test(c.subject)) return "wip";
  if (c.subject && g.mainSubjects.has(c.subject)) return "subject";
  if (c.parents.length > 1 && c.parents.every((p) => g.mainShas.has(p))) return "absorbed";
  return "out";
}

/** 統括役の行で入れないと書いた sha（頭7字 → 一番早い決めの時刻）。sha の後ろは同じ句の16字まで（次の sha の手前で切る）・前は6字まで。
 *  「A と B は入れない」は B だけを読む（A は待ちのまま＝赤に倒す・統括役は1本ずつ書く）。並べた sha に同じ決めを広げると「A と B を同じ回に入れない」（どちらも入れる）を取り違える。
 *  作り直し（12/27）は前の版だけ外す: 「A は作り直し（B）」「A は作り直しの B」→ A／「A は B に作り直し」「A は B（作り直し）」→ A（B は待ちに残す）／
 *  新しい版の名が同じ句に無い「A は作り直し中」→ 何も外さない。successors を渡すと「新しい版の頭7字 → sha・決めの時刻・前の版の頭7字」を入れる（前の版が待ちでなくても入れる） */
export function declinesOf(
  lines: ReadonlyArray<{ actor: string | null; created_at: string | null; text: string | null }>,
  shas: ReadonlyArray<string>,
  successors?: Map<string, { sha: string; at: string; of: string }>,
): Map<string, string> {
  const out = new Map<string, string>();
  const keys = new Set(shas.map((s) => s.slice(0, 7).toLowerCase()));
  const key = (s: string) => s.slice(0, 7).toLowerCase();
  const earliest = (m: Map<string, string>, k: string, at: string) => { const p = m.get(k); if (!p || Date.parse(at) < Date.parse(p)) m.set(k, at); };
  const mark = (k: string, at: string) => { if (keys.has(k)) earliest(out, k, at); };
  const link = (newSha: string, oldKey: string, at: string) => {
    if (!successors || key(newSha) === oldKey) return;
    const p = successors.get(key(newSha));
    if (!p || Date.parse(at) < Date.parse(p.at)) successors.set(key(newSha), { sha: newSha.toLowerCase(), at, of: oldKey });
  };
  for (const l of lines) {
    if (!MERGE_WAIT_COORDINATORS.has(normalizeActor(l.actor))) continue;
    const at = String(l.created_at ?? "");
    const text = String(l.text ?? "");
    const toks = [...text.matchAll(SHA_RE)];
    toks.forEach((m, i) => {
      const k = key(m[0]);
      const start = m.index ?? 0, end = start + m[0].length;
      const nextStart = i + 1 < toks.length ? toks[i + 1].index ?? text.length : text.length;
      const tail = text.slice(end, Math.min(nextStart, end + 16)).split(CLAUSE_RE)[0];
      const prevEnd = i > 0 ? (toks[i - 1].index ?? 0) + toks[i - 1][0].length : 0;
      const before = text.slice(Math.max(prevEnd, start - 6), start).split(CLAUSE_RE).pop() ?? "";
      const hit = MERGE_DECLINE_AFTER_RE.exec(tail);
      if (MERGE_DECLINE_BEFORE_RE.test(before) || (hit && !hit[1].startsWith("作り直"))) { mark(k, at); return; }
      if (!hit) return;
      // 作り直し: 新しい版の名が後ろの同じ句（16字まで）にあれば、この sha が前の版
      const next = i + 1 < toks.length && nextStart - end <= 16 && !CLAUSE_RE.test(text.slice(end, nextStart)) ? toks[i + 1][0] : null;
      if (next && !MERGE_REMAKE_INTO_RE.test(tail)) { mark(k, at); link(next, k, at); return; }
      // 「A は B に作り直し」「A は B（作り直し）」: この sha が新しい版＝外さない。すぐ前に つなぎ で並ぶ sha が前の版
      const prev = i > 0 && MERGE_REMAKE_LINK_RE.test(text.slice(prevEnd, start)) ? toks[i - 1][0] : null;
      if (prev && key(prev) !== k) { mark(key(prev), at); link(m[0], key(prev), at); }
    });
  }
  return out;
}

/** 報告と git の読みと入れない決めから事実を作る（純） */
export function planMergeWait(reports: ReadonlyArray<MergeWaitReport>, g: MergeWaitGit, declines: ReadonlyMap<string, string>): MergeWaitFact {
  const f: MergeWaitFact = { mainHead: g.mainHead.slice(0, 9), reports: reports.length, inMain: 0, sameSubject: 0, absorbed: 0, wip: 0, missing: 0, declined: [], waiting: [] };
  for (const r of reports) {
    const s = shaState(r.sha, g);
    if (s === "in") f.inMain++;
    else if (s === "subject") f.sameSubject++;
    else if (s === "absorbed") f.absorbed++;
    else if (s === "wip") f.wip++;
    else if (s === "missing") f.missing++;
    else {
      const d = declines.get(r.sha.slice(0, 7));
      const full = g.resolved.get(r.sha);
      if (d) f.declined.push({ sha: r.sha.slice(0, 9), at: d });
      else f.waiting.push({ sha: r.sha.slice(0, 9), actor: r.actor, at: r.at, ...(full && g.queued?.has(full) ? { queued: true } : {}) });
    }
  }
  f.waiting.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  return f;
}

/** 手元の git を読む（origin/main が無い・読めなければ null）。sha ごとに git を呼ばない（cat-file --batch-check と log --no-walk で1回ずつ）。合流の枝が読めない時は queued が空 */
export function readMergeGit(run: GitRun, shas: ReadonlyArray<string>): MergeWaitGit | null {
  let head: string;
  try { head = run(["rev-parse", "--verify", "origin/main^{commit}"]).trim(); } catch { return null; }
  if (!/^[0-9a-f]{40}$/.test(head)) return null;
  const mainShas = new Set<string>(), mainSubjects = new Set<string>();
  try {
    for (const l of run(["log", `--max-count=${MERGE_WAIT_MAIN_LOG}`, "--format=%H%x09%s", "origin/main"]).split(/\r?\n/)) {
      if (!/^[0-9a-f]{40}\t/.test(l)) continue;
      mainShas.add(l.slice(0, 40));
      const s = l.slice(41).trim();
      if (s) mainSubjects.add(s);
    }
  } catch { return null; }
  if (!mainShas.has(head)) return null;
  // 合流の枝にあって main に無いコミット（push 待ち）。main に入った古い枝の頭は外す＝rev-list は push 前の枝だけ。読めなくても待ちの数は出す（印だけ無し）
  const queued = new Set<string>();
  try {
    const tips = run(["for-each-ref", "--format=%(objectname)", MERGE_QUEUE_REF_GLOB]).split(/\r?\n/).map((x) => x.trim()).filter((x) => /^[0-9a-f]{40}$/.test(x) && !mainShas.has(x));
    if (tips.length) for (const l of run(["rev-list", ...tips, "--not", "origin/main"]).split(/\r?\n/)) { const x = l.trim(); if (/^[0-9a-f]{40}$/.test(x)) queued.add(x); }
  } catch { queued.clear(); }
  const want = shas.filter((s) => /^[0-9a-f]{7,40}$/.test(s));
  const resolved = new Map<string, string | null>();
  if (want.length) {
    let lines: string[];
    try { lines = run(["cat-file", "--batch-check"], `${want.join("\n")}\n`).split(/\r?\n/).filter((x) => x.trim()); } catch { return null; }
    if (lines.length !== want.length) return null;
    want.forEach((s, i) => { const m = /^([0-9a-f]{40}) commit\b/.exec(lines[i]); resolved.set(s, m ? m[1] : null); });
  }
  const outs = [...new Set([...resolved.values()].filter((x): x is string => !!x && !mainShas.has(x)))].slice(0, 500);
  const commits = new Map<string, { parents: string[]; subject: string }>();
  if (outs.length) {
    try {
      for (const l of run(["log", "--no-walk=unsorted", "--format=%H%x09%P%x09%s", ...outs]).split(/\r?\n/)) {
        const [h, p, ...s] = l.split("\t");
        if (!/^[0-9a-f]{40}$/.test(h ?? "")) continue;
        commits.set(h, { parents: String(p ?? "").split(" ").filter(Boolean), subject: s.join("\t").trim() });
      }
    } catch { return null; }
  }
  return { mainHead: head, mainShas, mainSubjects, resolved, commits, queued };
}

/** 事実を集める（work_log の14日の commit_ref と本文だけの sha・手元の git・待ちがある時だけ統括役の行）。どれかが読めなければ null＝？ */
export async function mergeWaitFacts(sb: SupabaseClient, nowMs: number, o: { git?: GitRun; cwd?: string } = {}): Promise<MergeWaitFact | null> {
  const run: GitRun = o.git ?? ((args, input) => execFileSync("git", args, {
    cwd: o.cwd ?? process.cwd(), encoding: "utf8", input, stdio: [input == null ? "ignore" : "pipe", "pipe", "ignore"], timeout: 60_000, maxBuffer: 32 * 1024 * 1024,
  }));
  const since = new Date(nowMs - MERGE_WAIT_WINDOW_DAYS * D).toISOString();
  const { data, error } = await fetchAllRowsResult((from, to) => sb.from("work_log").select("actor, created_at, commit_ref").gte("created_at", since).not("commit_ref", "is", null).order("id").range(from, to), { max: 20_000, label: "work_log（14日の sha）" });
  if (error) return null;
  const { data: textRows, error: te } = await fetchAllRowsResult((from, to) => sb.from("work_log").select("actor, created_at, summary").gte("created_at", since).is("commit_ref", null).filter("summary", "imatch", MERGE_TEXT_SHA_SQL).order("id").range(from, to), { max: 5_000, label: "work_log（14日・本文だけの sha）" });
  if (te) return null;
  const reports = reportsOf([
    ...((data ?? []) as Array<{ actor: string | null; created_at: string | null; commit_ref: string | null }>),
    ...textReportRows((textRows ?? []) as Array<{ actor: string | null; created_at: string | null; summary: string | null }>),
  ]);
  const g = readMergeGit(run, reports.map((r) => r.sha));
  if (!g) return null;
  const outs = reports.filter((r) => shaState(r.sha, g) === "out");
  if (!outs.length) return planMergeWait(reports, g, new Map());
  const from = new Date(Math.max(Date.parse(since), Math.min(...outs.map((r) => Date.parse(r.at))) - 6 * H)).toISOString();
  const { data: lines, error: le } = await fetchAllRowsResult((a, b) => sb.from("work_log").select("actor, created_at, task, summary, next_step").gte("created_at", from).or("actor.eq.session,actor.like.統括役*").order("id").range(a, b), { max: 20_000, label: "work_log（統括役の行）" });
  if (le) return null;
  const texts = ((lines ?? []) as Array<{ actor: string | null; created_at: string | null; task: string | null; summary: string | null; next_step: string | null }>)
    .map((l) => ({ actor: l.actor, created_at: l.created_at, text: [l.task, l.summary, l.next_step].filter(Boolean).join("\n") }));
  const successors = new Map<string, { sha: string; at: string; of: string }>();
  const declines = declinesOf(texts, outs.map((r) => r.sha), successors);
  // 外した前の版の新しい版が報告に無い（作業員が sha を書かずに作り直した）→ 統括役の行の時刻から待ちに足す＝作り直しで仕事を消さない
  const known = new Set(reports.map((r) => r.sha.slice(0, 7)));
  const extra = [...successors.values()].filter((s) => declines.has(s.of) && !known.has(s.sha.slice(0, 7)))
    .map((s) => ({ sha: s.sha, actor: reports.find((r) => r.sha.startsWith(s.of))?.actor ?? "作業員", at: s.at }));
  if (!extra.length) return planMergeWait(reports, g, declines);
  const all = [...reports, ...extra].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const g2 = readMergeGit(run, all.map((r) => r.sha));
  if (!g2) return null;
  return planMergeWait(all, g2, declinesOf(texts, all.filter((r) => shaState(r.sha, g2) === "out").map((r) => r.sha)));
}

const jstMdHm = (iso: string) => new Date(Date.parse(iso) + 9 * H).toISOString().slice(5, 16).replace("T", " ");
const headList = (xs: string[], n: number) => (xs.length > n ? `${xs.slice(0, n).join("・")} ほか${xs.length - n}本` : xs.join("・"));

/** 流れの点検 worker_merge_wait: 読んでいない・読めない＝？・報告から MERGE_WAIT_HOURS 時間を超えて待ちの sha が1本でもあれば赤（古い順に6本）・ほかは緑（数と一番古い待ち） */
export function mergeWaitVerdict(f: MergeWaitFact | null | undefined, nowMs: number): { state: "ok" | "bad" | "unknown"; why: string } {
  if (f === undefined) return { state: "unknown", why: "読んでいない" };
  if (!f) return { state: "unknown", why: "work_log の sha か手元の git（origin/main）を読めなかった" };
  const ageH = (at: string) => (nowMs - Date.parse(at)) / H;
  const part = (label: string, n: number) => (n ? `・${label} ${n}` : "");
  const queued = f.waiting.filter((w) => w.queued).length;
  const base = `${MERGE_WAIT_WINDOW_DAYS}日に作業員が報告した sha ${f.reports}: main に入った ${f.inMain}${part("同じ題で入った", f.sameSubject)}${part("合流の枝の merge で入った", f.absorbed)}・統括役が入れない ${f.declined.length}・待ち ${f.waiting.length}${queued ? `（合流の枝にあって push 待ち ${queued}）` : ""}${part("手元に無い", f.missing)}${part("wip", f.wip)}（origin/main ${f.mainHead}）`;
  const late = f.waiting.filter((w) => ageH(w.at) > MERGE_WAIT_HOURS);
  if (late.length) {
    const list = late.map((w) => `${w.sha}（${w.actor.replace(/^作業員/, "")} ${jstMdHm(w.at)}・${Math.floor(ageH(w.at))}時間${w.queued ? "・合流の枝で push 待ち" : ""}）`);
    return { state: "bad", why: `報告から ${MERGE_WAIT_HOURS}時間を超えて main に入っていない sha ${late.length}（${headList(list, 6)}）・${base}` };
  }
  const oldest = f.waiting[0];
  return { state: "ok", why: `${base}${oldest ? `・一番古い待ち ${oldest.sha} ${Math.floor(ageH(oldest.at))}時間` : ""}` };
}
