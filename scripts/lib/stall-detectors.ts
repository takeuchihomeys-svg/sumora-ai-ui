// scripts/lib/stall-detectors.ts — 型で数える止まりの見張り（純関数・LLM なし）
//
// 2026-12-23 14時 竹内さんの決め（KB ec8cb2ad「作業が止まった事・ボトルネックを見逃さない」・c6a9eb08「作業の完了はマスト・投げ出した作業は後で分かる形で残し拾い直す」）:
//   改善の流れの詰まりの正本（improve-flow-bottlenecks.ts）の決まった行だけでは、新しい形の止まりを見逃す。
//   台帳の作業・work_log の作業・作業員・物差し（quality_daily）・繰り返す仕事（cron_run_logs）を「いつもの間隔より止まっている」で数える。
//   12/23 の実物: 台帳の building・testing・blocked 102行のうち96行が3日以上動かず（持ち主の作業員A・L 等はもういない）、
//   work_log は 762作業のうち約660が閉じていない、quality_daily の行は 12/11 の1,598行から 12/14〜21 は毎日39行に落ちていた（8日誰も気づかなかった）。

import { pairPartnerLabels } from "./exam-worktree-sync"; // 2027-01-01 作業員W2（#2196）: 対の名は係と同じ1つ（列の頭の追い越しの数え）
import { THIN_DAY_FAMILIES, THIN_DAY_MAX_DAYS } from "../../app/lib/quality-thin-day"; // 2027-01-02 作業員W2（#2255）: 材料の足りない日の行（<族>:_thin）・別の1行
import { normalizeActor, ownerParts } from "./owner-request-managed"; // 2026-12-25 作業員W1（#1701 (ii)）: 名の表記ゆれは竹内さんの頼みの見張りと同じ1つ

const H = 3_600_000;
const D = 24 * H;

export type LedgerRow = { id: number; stage: string; priority: number | null; owner: string | null; updatedAt: string; title: string };
export type ThreadLast = { task: string; status: string; at: string; actor: string | null };
export type CronRun = { at: string; ok: boolean; /** 2026-12-31 統括役（#2165・cron_near_limit）: 終わった回のかかった秒（終わりの無い回は null・前の読みは無し） */ sec?: number | null };
export type CronState = "ok" | "stale" | "failing" | "few" | "retired";

/** 柱の頭の行（題が【絶対・柱N】で始まる）。段は決まりで building のまま（scripts/lib/next-work.ts の isPillarTitle と同じ形） */
const PILLAR_HEAD_RE = /^【絶対・柱\d+】/;

/** 投げ出しの候補: building・testing は3日、blocked は7日動いていない行（持ち主がいても・いなくても）。優先の小さい順・古い順。
 *  2026-12-29 統括役（15:42 の流れの点検で柱7 の頭 #1782 が「投げ出しの候補」に出た）: 柱の頭の行は数えない。
 *  頭の行は決まりで building のまま置く傘で、止まりは子の「今」で見る（must-do-pillars の stale_active・now_mismatch）。頭を数えると、
 *  子が動いていても頭の updated_at が古いだけで赤になり、印を押し直すだけの偽の直しを呼ぶ */
export function abandonedLedger(rows: ReadonlyArray<LedgerRow>, nowMs: number): LedgerRow[] {
  return rows
    .filter((r) => {
      if (PILLAR_HEAD_RE.test(String(r.title ?? ""))) return false;
      const age = nowMs - Date.parse(r.updatedAt);
      if (r.stage === "building" || r.stage === "testing") return age > 3 * D;
      if (r.stage === "blocked") return age > 7 * D;
      return false;
    })
    .sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99) || a.updatedAt.localeCompare(b.updatedAt));
}

/** work_log の作業ごとの最後の行（新しい順の行から作業名ごとに最初の1行） */
export function lastLineByTask(rows: ReadonlyArray<{ task: string; status: string; created_at: string; actor?: string | null }>): ThreadLast[] {
  const seen = new Map<string, ThreadLast>();
  for (const r of rows) {
    const cur = seen.get(r.task);
    if (!cur || r.created_at > cur.at) seen.set(r.task, { task: r.task, status: r.status, at: r.created_at, actor: r.actor ?? null });
  }
  return [...seen.values()];
}

/** 黙って止まった作業: 最後の行が途中（progress・started）のまま3日を超えた物（待ち waiting_owner・blocked は理由つきの止めなので数えない）。古い順 */
export function silentThreads(threads: ReadonlyArray<ThreadLast>, nowMs: number): ThreadLast[] {
  return threads.filter((t) => (t.status === "progress" || t.status === "started") && nowMs - Date.parse(t.at) > 3 * D).sort((a, b) => a.at.localeCompare(b.at));
}

/**
 * 2027-01-02 統括役（流れの点検 work_log_unclosed・01/02 00:38 の赤 576）: 作業名の「#番号」＝台帳の行（2〜5桁・重ねない・#L-W 等の字は数えない）。
 *   本番の実物: 途中のまま3日を超えた 576作業のうち、台帳の work_log_task で結べたのは 1作業だけで、368作業は作業名に台帳の番号が1つある
 *   （閉じた行 50・開いた行 318）。work_log_task だけで結ぶと、台帳が持っている作業も台帳が閉じた作業も「黙って止まった」に数えていた。
 */
export function taskLedgerIds(task: string | null | undefined): number[] {
  return [...new Set([...String(task ?? "").matchAll(/#(\d{2,5})(?!\d)/g)].map((m) => Number(m[1])))];
}

/** 台帳の閉じた段（整理 work-log-sweep と同じ） */
export const THREAD_LEDGER_CLOSED: ReadonlySet<string> = new Set(["on", "done", "dropped"]);

/**
 * 途中の作業を台帳との結びで分ける（純関数・stageById＝作業名の番号の行の段・読めた物だけ）:
 *   closed＝作業名の番号の行が全部台帳にあり全部閉じた（整理 work-log-sweep --apply で閉じる）／
 *   held＝番号の行のどれかが開いている（台帳の側の見張り＝投げ出し・todo のまま・柱の外で数える）／
 *   loose＝番号が無い・番号の行が台帳に無い（誰も持っていない＝赤にする）
 */
export function threadHoldOf(task: string, stageById: ReadonlyMap<number, string>): "closed" | "held" | "loose" {
  const ids = taskLedgerIds(task);
  const stages = ids.map((id) => stageById.get(id)).filter((s): s is string => typeof s === "string");
  if (!stages.length) return "loose";
  if (stages.some((s) => !THREAD_LEDGER_CLOSED.has(s))) return "held";
  return stages.length === ids.length ? "closed" : "loose";
}

/** 物差しの流れ: 昨日（days[0]）の行の数を、その前の14日の3番目に多い日（1〜2日の入れ直しの山に引っ張られない）と比べる */
export function metricsFlow(days: ReadonlyArray<{ day: string; rows: number }>): { lastDay: string; last: number; baseDay: string | null; base: number; pct: number } | null {
  if (days.length < 8) return null;
  const [lastD, ...prev] = days;
  const sorted = [...prev.slice(0, 14)].sort((a, b) => b.rows - a.rows);
  const baseRow = sorted[Math.min(2, sorted.length - 1)];
  const base = baseRow?.rows ?? 0;
  return { lastDay: lastD.day, last: lastD.rows, baseDay: baseRow?.day ?? null, base, pct: base > 0 ? Math.round((lastD.rows / base) * 100) : 0 };
}

/** 2026-12-24 作業員W1（#1600・統括役の決め 12/24 17時台「朝の報告の竹内さんの番の物差しが、n<10 の日が3日続いたら赤」）:
 *  朝の報告の竹内さんの番の物差しの組（quality_daily の scope=takeuchi の metric）。組の中は同じ物を見る1日の値と14日の窓で、どれかが読めればその日は読める。
 *  12/24 の実物: 文の1日の値 reply_match（竹内さん）は 12/10〜23 の14日のうち7日が0番・ほかも1〜7番（10番以上は 12/10 の13番だけ）。窓は一手（growth:combo）にしか無かった */
export const OWNER_TURN_MEASURES: Readonly<Record<string, ReadonlyArray<string>>> = {
  文: ["reply_match", "owner_model:takeuchi_turn:text"],
  一手: ["aix_first_match", "growth:combo:本当の一致", "owner_model:takeuchi_turn:move"],
  両方: ["owner_model:takeuchi_turn"],
};
/** 読めない数が続いた組: days は日ごと（JST の主の日）の metric → n。物差しのある新しい streak 日（朝の報告の新しい回・暦で飛んでいてもよい）が
 *  全部 min 未満の組を返す（行が無い組は 0 として数える）。日が streak に足りなければ null */
export function lowNStreak(
  days: ReadonlyArray<{ day: string; n: Readonly<Record<string, number | null>> }>,
  measures: Readonly<Record<string, ReadonlyArray<string>>> = OWNER_TURN_MEASURES,
  o: { min?: number; streak?: number } = {},
): { days: string[]; best: Record<string, number[]>; low: Array<{ measure: string; best: number[] }> } | null {
  const min = o.min ?? 10, streak = o.streak ?? 3;
  const ds = [...days].sort((a, b) => b.day.localeCompare(a.day)).slice(0, streak);
  if (ds.length < streak) return null;
  const best: Record<string, number[]> = {};
  for (const [m, names] of Object.entries(measures)) best[m] = ds.map((d) => Math.max(0, ...names.map((x) => Number(d.n[x] ?? 0) || 0)));
  return { days: ds.map((d) => d.day), best, low: Object.entries(best).filter(([, b]) => b.every((x) => x < min)).map(([measure, b]) => ({ measure, best: b })) };
}

/** 物差しの種類（metric の「:」の前） */
export const metricFamily = (metric: string) => metric.split(":")[0];

// ── 物差しの族ごとの黙った止まり（2026-12-24 作業員W2・統括役 12/24 10:50・KB 9e0ef8e5「ボトルネックは見つけ次第埋める」）──
//   12/24 の実物: D の brain_dir_loss:*（ブレインの手が文で消える型）は 04599a2b1（12/10）で「毎晩の仕組みに」としたのに晩の一覧
//   （scripts/lib/exam-night-jobs.ts）に入らず、quality_daily には 12/10 に手で流した1回しか無かった。毎朝の self-improve は 12/10 の数を読み続けた。
//   上の metricsFlow は行の数の合計しか見ないので、族が1つ黙っても気づかない。族（metric の「:」の前）ごとに「いつもの間隔」を超えた物を数える。
//   同じ日の同じ形: D が 12/10 に作った「毎晩」の数え（aix_root・aix_match・aix_retire・aix_text_weak・fc_health・opener）も一覧に無く 12/10 の1回だけ。
//   毎朝の cost:*（self-improve の API の使用額）は 11/25〜12/07 は毎日・12/11 で止まった（try の中で落ちて「読めない」を出すだけ）
/** 族 → 書かれた日（quality_daily.day・YYYY-MM-DD） */
export type FamilyDays = Record<string, string[]>;
/** 書き手の台本がどこから流れるか: night＝係の晩の一覧・runner＝朝の自己改善・係の台本の中・cron＝vercel.json の cron・none＝どこにも無い・unknown＝分からない */
export type WriterWhere = "night" | "runner" | "cron" | "none" | "unknown";
export type FamilyWriter = { source: string | null; where: WriterWhere };
/** ok・stalled＝続けて書かれていたのに止まった・once_unscheduled＝1〜2日だけ書かれて止まり、書き手がどこからも流れない・once＝1〜2日だけ（書き手は流れている／分からない）・
 *  retired＝退いた（30日より前に止まった・わざと止めた）。書く物が無い日は書かない族は、待つ日数を超えるまで ok */
export type FamilyStallState = "ok" | "stalled" | "once_unscheduled" | "once" | "retired";
export type FamilyStall = { family: string; state: FamilyStallState; lastDay: string; gapDays: number; writtenDays: number; everyDays: number | null; writer: FamilyWriter | null; note: string | null;
  /** 2027-01-02 作業員W2（#2255）: 材料の足りない日の行（<族>:_thin）のある族だけ。thinDays＝最後に本物の行を書いた日より後の材料の足りない日の数・lastRan＝書き手が動いた最後の日（本物の行か _thin）・
   *  stallKind＝止まりの訳（writer＝_thin も止まった＝書き手が止まった・material＝書き手は動いているが材料の足りない日が待つ日数を超えた） */
  thinDays?: number; lastRan?: string; stallKind?: "writer" | "material" };

/** 直近で書かれていない日の数がこれ以上で止まりの候補（毎日の族は3日＝昨日・おととい・その前） */
export const FAMILY_STALL_MIN_GAP = 3;
/** 最後に書かれてからこの日数を超えた族は退いた扱い（赤にしない・cron の行と同じ考え） */
export const FAMILY_RETIRE_DAYS = 30;
/** 「続けて書かれていた」とみなす書かれた日の数（これより少ない族は once） */
export const FAMILY_MIN_RUN = 3;
/** 控え（exam-cache/metric-family-days.json）に残す日数 */
export const FAMILY_KEEP_DAYS = 45;
/** わざと止めた族（退いた）: 族 → 理由と日付（止めた事を設計知見にも残す）。足す時は理由を必ず書く */
export const RETIRED_METRIC_FAMILIES: Readonly<Record<string, string>> = {
  // 2026-12-29 統括役（13時の見回り・流れの点検の赤「root_layer_past 最後 12-25・止まった」の実物）: scripts/root-cause-diff.ts --backfill は 30日ずつ過去へ読み、
  //   12/25 に 2026-05-01 まで読み切った（12/26・12/28 の晩の出力「遡り: 全期間を読み切っています（2026-05-01 まで）」・晩の一覧で毎晩流れている）＝書く物が無くなって止まるのが正しい
  root_layer_past: "遡りを全期間読み切った（2026-05-01 まで・12/25 に済み・root-cause-diff --backfill は毎晩流れて『読み切っています』と出す）・2026-12-29 統括役",
};
/** 書く物が無い日は書かない族: 待つ日数（これを超えたら止まり）と理由。
 *  2027-01-02 夜 作業員W2（#2255 の次）: 4族とも書き手が材料の足りない日の行（<族>:_thin・app/lib/quality-thin-day.ts の THIN_DAY_FAMILIES・同じ日数）を書く。
 *  この表は _thin の行がまだ無い間（出した直後・45日の控えに1つも無い族）だけ効く。来た後は familyStalls が _thin の道で「書き手の止まり」と「材料の元の止まり」を分けて見る。
 *  新しく足す時は、先に書き手で thinDayRowsFor を書き THIN_DAY_FAMILIES に同じ日数で足す（試験 quality-thin-day が、ここにあって THIN_DAY_FAMILIES に無い族・日数の食い違いを止める） */
export const CONDITIONAL_METRIC_FAMILIES: Readonly<Record<string, { maxGapDays: number; why: string }>> = {
  // app/lib/search-miss-daily-server.ts（cron search-audit-daily・前の日の検索の回が0なら書かない）。12/18・19・21・22 は検索0回
  pro_search_miss: { maxGapDays: 7, why: "前の日の物件検索が0回なら書かない（cron search-audit-daily）" },
  pro_search_miss_weakest: { maxGapDays: 7, why: "前の日の物件検索が0回なら書かない（cron search-audit-daily）" },
  // 2026-12-27 統括役（#1888）: scripts/audit-domain-close-metrics.ts（晩の一覧）の estimate:property_match は、audit-property-map --prod の窓（14日）に
  //   竹内さんが物件を押した見積書の AIX が無いと書かない（12/26 の晩は押した物件の AIX が 2つ・見積 0）。合っている日が抜けていた方は audit-property-map で直した
  estimate: { maxGapDays: 14, why: "竹内さんが物件を押した見積書の AIX が14日の窓に0なら書かない（audit-property-map --prod → audit-domain-close-metrics）" },
  // 2027-01-01 統括役（#2190 ③・#2187 の偽の赤）: scripts/audit-ext-speed-daily.ts（毎朝の自己改善）の ext:judge_srv_ms・_p90 は、その日（JST）の search_audits の steps に
  //   拡張の送信の秒（dl:one_send_ms）が無いと書かない（extSpeedRows の judge.n > 0）。本番の数（12/20〜12/31・送信の秒のある検索の回）: 12/20 3・12/23 3・12/26 0・12/27 2・
  //   12/28 1・12/29 検索0・12/30 0・12/31 1＝行は 12/23・12/27・12/28 だけで、12/31 の朝に「12/28 から3日止まった」と赤になった（書き手は毎朝動いていた）
  ext: { maxGapDays: 7, why: "その日に拡張の送信の秒（search_audits の dl:one_send_ms）が0なら書かない（audit-ext-speed-daily・毎朝の自己改善）" },
};

const dayNum = (d: string) => Math.round(Date.parse(`${d}T00:00:00Z`) / D);
const dayOfNum = (n: number) => new Date(n * D).toISOString().slice(0, 10);

/** 控えと今回の読みを合わせる（日は重ねない・refDay から keepDays より前は捨てる） */
export function mergeFamilyDays(prev: FamilyDays | null | undefined, fresh: FamilyDays, refDay: string, keepDays = FAMILY_KEEP_DAYS): FamilyDays {
  const floor = dayOfNum(dayNum(refDay) - keepDays);
  const out: FamilyDays = {};
  for (const src of [prev ?? {}, fresh]) for (const [f, ds] of Object.entries(src)) {
    const keep = (ds ?? []).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= floor);
    if (!keep.length) continue;
    out[f] = [...new Set([...(out[f] ?? []), ...keep])].sort();
  }
  return out;
}

/** quality_daily の source（「scripts/x.ts（説明）」「cron/x」「app/api/cron/x」等）から、書き手がどこから流れるかを決める。
 *  night＝晩の一覧の台本の道（nightPaths）・runner＝朝の自己改善・係の台本の文に引用符つきで道がある（コメントの言及は数えない）・cron＝vercel.json の cron の最後の区切り。
 *  scripts/ の直下の台本でどこにも無い物だけ none（それ以外の形は unknown） */
export function writerWhereOf(source: string | null | undefined, runners: { nightPaths: ReadonlyArray<string>; runnerSrc: string; cronNames: ReadonlyArray<string> }): FamilyWriter {
  const s = String(source ?? "").trim();
  if (!s) return { source: null, where: "unknown" };
  const path = s.match(/^((?:scripts|app)\/[\w./-]+?\.ts)/)?.[1] ?? null;
  if (path) {
    if (runners.nightPaths.includes(path)) return { source: s, where: "night" };
    if (path === "scripts/self-improve.ts" || new RegExp(`["'\`]${path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["'\`]`).test(runners.runnerSrc)) return { source: s, where: "runner" };
    if (/^scripts\/[\w.-]+\.ts$/.test(path)) return { source: s, where: "none" };
    return { source: s, where: "unknown" };
  }
  const name = s.match(/(?:^|\/)cron\/([\w-]+)/)?.[1] ?? (/^[\w-]+$/.test(s) ? s : null);
  if (name && runners.cronNames.includes(name)) return { source: s, where: "cron" };
  return { source: s, where: "unknown" };
}

/**
 * 族ごとの止まり（純関数）。refDay＝見る日（JST の昨日・今日の分は「書かれた」には数えるが、まだ書かれていない事は数えない）。
 *   書かれた日が FAMILY_MIN_RUN 以上: 間の中央値 g 日で、最後から max(3, 2g+1) 日以上書かれていなければ止まり（毎日なら3日・2日ごとなら5日・毎週なら15日）
 *   それより少ない: 書き手がどこからも流れない（none）なら once_unscheduled（12/24 の brain_dir_loss と同じ形）・他は once（赤にしない）
 *   30日より前に止まった族・RETIRED_METRIC_FAMILIES の族は退いた扱い。CONDITIONAL_METRIC_FAMILIES は待つ日数を超えるまで ok
 *   opts.thin＝材料の足りない日の行（<族>:_thin・quality-thin-day）の日。ある族は「書き手が動いた日」と「材料のあった日」を分けて見る（2027-01-02 作業員W2・#2255）
 */
export function familyStalls(days: FamilyDays, refDay: string, opts: { writers?: Readonly<Record<string, FamilyWriter>>; retired?: Readonly<Record<string, string>>; conditional?: Readonly<Record<string, { maxGapDays: number; why: string }>>; minGap?: number; retireDays?: number; minRun?: number; thin?: FamilyDays | null; thinMaxDays?: Readonly<Record<string, number>> } = {}): FamilyStall[] {
  const retired = opts.retired ?? RETIRED_METRIC_FAMILIES, conditional = opts.conditional ?? CONDITIONAL_METRIC_FAMILIES;
  const minGap = opts.minGap ?? FAMILY_STALL_MIN_GAP, retireDays = opts.retireDays ?? FAMILY_RETIRE_DAYS, minRun = opts.minRun ?? FAMILY_MIN_RUN;
  const ref = dayNum(refDay);
  const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };
  const everyOf = (ds: readonly string[]) => { const nums = ds.map(dayNum); return nums.length >= 2 ? median(nums.slice(1).map((n, i) => n - nums[i])) : null; };
  const thin = opts.thin ?? {};
  const out: FamilyStall[] = [];
  for (const family of [...new Set([...Object.keys(days), ...Object.keys(thin)])]) {
    const ds = [...new Set(days[family] ?? [])].sort();
    const real = new Set(ds);
    const th = [...new Set(thin[family] ?? [])].filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !real.has(d)).sort();
    if (!ds.length && !th.length) continue;
    const writer = opts.writers?.[family] ?? null;
    const cond = conditional[family];
    if (th.length) {
      // 2027-01-02 作業員W2（#2255・quality-thin-day）: 材料の足りない日の行のある族は、書き手が動いた日（本物の行＋_thin）と材料のあった日（本物の行）を分けて見る。
      //   書き手が止まった＝両方が止まった（動いた日のいつもの間隔で見る）／材料の元が止まった＝動いているのに本物の行の無い日が待つ日数（族ごと・既定7日・条件つきの表の日数と大きい方）を超えた
      const all = [...ds, ...th].sort();
      const lastRan = all[all.length - 1], ranGap = ref - dayNum(lastRan), ranEvery = everyOf(all);
      const lastReal = ds.length ? ds[ds.length - 1] : null;
      const thinDays = lastReal ? th.filter((d) => d > lastReal).length : th.length;
      const waited = lastReal ? ref - dayNum(lastReal) : ref - dayNum(th[0]) + 1;
      const limit = Math.max(opts.thinMaxDays?.[family] ?? THIN_DAY_FAMILIES[family]?.maxThinDays ?? THIN_DAY_MAX_DAYS, cond?.maxGapDays ?? 0);
      const base = { family, lastDay: lastReal ?? lastRan, gapDays: waited, writtenDays: ds.length, everyDays: everyOf(ds), writer, thinDays, lastRan };
      let state: FamilyStallState, note: string, stallKind: FamilyStall["stallKind"];
      if (retired[family]) { state = "retired"; note = retired[family]; }
      else if (ranGap > retireDays) { state = "retired"; note = `${retireDays}日より前に止まった（材料の足りない日の行も）`; }
      else if (ranGap >= minGap && all.length < minRun) { state = writer?.where === "none" ? "once_unscheduled" : "once"; note = `材料の足りない日の行 ${th.length}・最後 ${lastRan}`; }
      else if (all.length >= minRun && ranGap >= Math.max(minGap, 2 * (ranEvery ?? 1) + 1)) { state = "stalled"; stallKind = "writer"; note = `書き手が止まった（材料の足りない日の行も ${lastRan} が最後）`; }
      else if (waited > limit) { state = "stalled"; stallKind = "material"; note = `書き手は動いているが材料の足りない日が ${thinDays}日続く（最後に書いた ${lastReal ?? "—"}・${limit}日を超えた＝材料の元が止まっていないか）`; }
      else { state = "ok"; note = `材料の足りない日 ${thinDays}（最後に書いた ${lastReal ?? "—"}・${limit}日まで待つ）`; }
      out.push({ ...base, state, note, ...(stallKind ? { stallKind } : {}) });
      continue;
    }
    const lastDay = ds[ds.length - 1];
    const gapDays = ref - dayNum(lastDay);
    const everyDays = everyOf(ds);
    const base = { family, lastDay, gapDays, writtenDays: ds.length, everyDays, writer };
    let state: FamilyStallState, note: string | null = null;
    if (retired[family]) { state = "retired"; note = retired[family]; }
    else if (gapDays > retireDays) { state = "retired"; note = `${retireDays}日より前に止まった`; }
    else if (cond) { state = gapDays > cond.maxGapDays ? "stalled" : "ok"; note = `${cond.why}・${cond.maxGapDays}日まで待つ`; }
    else if (gapDays < minGap) state = "ok";
    else if (ds.length >= minRun) state = gapDays >= Math.max(minGap, 2 * (everyDays ?? 1) + 1) ? "stalled" : "ok";
    else state = writer?.where === "none" ? "once_unscheduled" : "once";
    out.push({ ...base, state, note });
  }
  const rank: Record<FamilyStallState, number> = { stalled: 0, once_unscheduled: 1, once: 2, ok: 3, retired: 4 };
  return out.sort((a, b) => rank[a.state] - rank[b.state] || b.gapDays - a.gapDays || a.family.localeCompare(b.family));
}

/**
 * 繰り返す仕事のいつもの間隔と今の止まり。runs は新しい順（最大60回くらい）。
 *   回の間の中央値 M が2時間以内で、ほぼ毎日回る仕事（回のあった日が間の日の6割以上・または60回が1日に収まる）: 最後から max(3M, 60分) を超え、かつ「今の時間帯にいつも回っている」時に止まり
 *     （前の日の同じ時刻か1時間前に回っていた・または60回が20時間に収まる＝一日中回る）。夜だけ・昼だけ回る仕事を外の時間帯で赤にしない。
 *     その時間帯で無くても、最後から26時間を超えたら止まり。
 *   それより少ない仕事は日で見る: 新しい8日の、回のあった日（JST）の間の中央値 G 日で、最後から 24×max(2G, G+1) 時間を超えたら止まり
 *     （毎日なら48時間・4日ごとなら8日・毎週なら14日。途中で間隔を変えた仕事は新しい間隔で見る＝12/23 の migrate-schema は毎日→4日ごと）。
 *   新しい方から3回続けて失敗（日で見る仕事は2回）なら落ち続けている。30日より前で止まっている物は退いた扱い（赤にしない）。
 */
/**
 * 2026-12-25 統括役（流れの点検の誤った赤）: 新しい60回が20時間に収まる仕事は「一日中回る」とみなしていたが、込む時だけ記録する仕事
 *   （keep-warm: 昼だけ10分ごとに記録・夜は記録せずに返す＝60回が昼の10時間）は夜に毎晩「止まっている」と赤になった（12/25 01時・本番では10分ごとに動いていた）。
 *   その仕事だけ、前の days 日の同じ時刻（手前1時間）に回っていたかを読む所で数える（索引 (cron_name, started_at) の1行の読み × days）。
 * 2026-12-26 統括役（同じ型の取りこぼし）: 窓を ±1時間にしていたので、昼の始まりの手前（12/26 08:27・keep-warm は毎日 9:00〜21:30）は
 *   前の日の 9:00〜9:20 の回が窓の後ろ半分に入り「一日中回る」とみなして朝に赤になった。今より後の時刻は「今の時間帯に回っているか」の答えにならない
 *   ＝窓は前の日の同じ時刻の手前1時間だけ（cronCadence の「同じ時刻か1時間前」と同じ向き）。
 *   同じ日に見つけた逆の見落とし: 新しい60回が20時間を少し超える形（keep-warm の昼: 今日の 9:00〜 と前の日の夕方〜21:30）は窓を読まず、
 *   新しい60回の中に前の日の同じ時刻の回も無いので、昼に止まっても26時間まで赤にならなかった。「今の時刻にいつも回っているか」は
 *   新しい60回ではなく前の日の同じ時刻で答える＝回の間が2時間以内の仕事は全部、窓を読む（読む所は1仕事あたり1行×3）。
 */
export function needsSameHourProbe(runs: ReadonlyArray<CronRun>): boolean {
  if (runs.length < 3) return false;
  const ts = runs.map((r) => Date.parse(r.at)).sort((a, b) => b - a);
  const gaps = ts.slice(1).map((t, i) => ts[i] - t).sort((a, b) => a - b);
  return (gaps[Math.floor((gaps.length - 1) / 2)] ?? Infinity) <= 2 * H;
}
/** 前の days 日の、今と同じ時刻の手前1時間の窓（新しい日から・12/26 に ±1時間から変えた＝今より後の時刻は入れない） */
export function sameHourProbeWindows(nowMs: number, days = 3): Array<{ from: string; to: string }> {
  return Array.from({ length: days }, (_, i) => ({ from: new Date(nowMs - (i + 1) * D - H).toISOString(), to: new Date(nowMs - (i + 1) * D).toISOString() }));
}
/** 窓ごとに、その窓の中に回のあった日の数（読む所の数え方と同じ・試験と実物の照らし用の純関数） */
export function sameHourDaysIn(runAts: ReadonlyArray<string>, windows: ReadonlyArray<{ from: string; to: string }>): number {
  const ts = runAts.map((a) => Date.parse(a));
  return windows.filter((w) => { const f = Date.parse(w.from), t = Date.parse(w.to); return ts.some((x) => x >= f && x <= t); }).length;
}

export function cronCadence(runs: ReadonlyArray<CronRun>, nowMs: number, o: { sameHourDays?: number | null } = {}): { state: CronState; ageH: number; everyText: string; failStreak: number; lastAt: string | null } {
  const rs = [...runs].sort((a, b) => b.at.localeCompare(a.at));
  if (rs.length < 3) return { state: "few", ageH: rs[0] ? Math.round((nowMs - Date.parse(rs[0].at)) / H) : 0, everyText: "", failStreak: 0, lastAt: rs[0]?.at ?? null };
  const lastMs = Date.parse(rs[0].at);
  const ageMs = nowMs - lastMs;
  let failStreak = 0;
  for (const r of rs) { if (r.ok) break; failStreak++; }
  const spanMs = lastMs - Date.parse(rs[rs.length - 1].at);
  const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : 0; };
  const gaps = rs.slice(1).map((r, i) => Date.parse(rs[i].at) - Date.parse(r.at));
  const m = median(gaps);
  // 回の間が短くても、まとめて回る週の仕事（12/23 の weekly-learning: 日曜に30分おきに4回）は日で見る＝回のあった日が、間の日の6割以上ある物だけ
  const activeDays = new Set(rs.map((r) => new Date(Date.parse(r.at) + 9 * H).toISOString().slice(0, 10))).size;
  const frequent = m <= 2 * H && (spanMs < D || activeDays / (Math.ceil(spanMs / D) + 1) >= 0.6);
  const ageH = Math.round(ageMs / H);
  const out = (state: CronState, everyText: string) => ({ state, ageH, everyText, failStreak, lastAt: rs[0].at });
  if (frequent) {
    const everyText = m >= H ? `${Math.round(m / H)}時間ごと` : `${Math.max(1, Math.round(m / 60_000))}分ごと`;
    if (ageMs > 30 * D) return out("retired", everyText);
    if (failStreak >= 3) return out("failing", everyText);
    // 2026-12-26 10時台 統括役（流れの点検の誤った赤・同じ型の3つ目）: 前は「前の日の同じ時（何時）か1時間前の時」に回っていたかで見ていた＝
    //   時の中の今より後の分も入った。staff-todo-list（毎日 10:30〜20:30 JST に1時間ごと・vercel.json "30 1-11 * * *"）は 12/26 10:15 に
    //   前の日の 10:31 の回が「同じ時」に当たり、今日の最初の回（10:30）の前なのに「止まっている」と赤になった。
    //   今は時刻（分まで）で、今から2時間前までの回だけを見る（今より後の時刻は入れない＝sameHourProbeWindows と同じ向き・手前の幅は前の「同じ時か1時間前」と同じ最大2時間）
    const jstMinOfDay = (ms: number) => { const d = new Date(ms + 9 * H); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
    const nowMin = jstMinOfDay(nowMs);
    const minutesBeforeNow = (ms: number) => (nowMin - jstMinOfDay(ms) + 1440) % 1440;
    // 前の3日の同じ時刻（手前1時間）に回っていた日が2日以上なら「今の時刻にいつも回っている」（keep-warm・needsSameHourProbe の上）。
    //   数えていない時（null・undefined）は今まで通り、60回が20時間に収まれば一日中回る扱い＝本当の止まりを見逃さない側。
    //   12/26: 数えた時は60回の幅に関わらずその数で答える（幅が20時間を超える昼の止まりを26時間まで見逃していた）
    const usualByProbe = o.sameHourDays != null ? o.sameHourDays >= 2 : spanMs < 20 * H;
    // 2026-12-26 22時台 統括役（流れの点検の誤った赤・同じ型の4つ目）: viewing-morning-greeting（毎日 06:00〜20:30 JST に30分ごと・vercel.json "0,30 0-11,21-23 * * *"）が
    //   22:02 に「止まっている」と赤になった。前の日の 20:30 の回が「今から2時間前までの時刻」に当たったため（その時刻は今日の最後の回と同じ＝今日もそこまでは回っている）。
    //   前の日に「今日の最後の回の時刻より後〜今の時刻」の間に回があった時だけ「今の時間帯にいつも回っている」とする＝その日の窓が閉じた仕事を夜に赤にしない
    //   （一日中回る仕事・窓の途中で止まった仕事は、前の日のその間に回があるので今まで通り止まりになる）
    const lastMin = jstMinOfDay(lastMs);
    const sinceLastMin = (nowMin - lastMin + 1440) % 1440;
    const afterLastClock = (ms: number) => { const d = (jstMinOfDay(ms) - lastMin + 1440) % 1440; return d > 0 && d <= sinceLastMin; };
    const usualNow = usualByProbe || rs.some((r) => { const t = Date.parse(r.at); return nowMs - t > 20 * H && minutesBeforeNow(t) <= 120 && afterLastClock(t); });
    // 昼の間の長い方（6時間未満の間の95番目）×1.5 も待つ＝込む時だけ記録する仕事（12/23 の keep-warm: 込まない時は記録せずに返す・昼の間が最大2時間）を静かな時間で赤にしない
    const intra = gaps.filter((x) => x < 6 * H).sort((a, b) => a - b);
    const p95 = intra.length ? intra[Math.min(intra.length - 1, Math.floor(intra.length * 0.95))] : 0;
    const stale = (ageMs > Math.max(3 * m, 60 * 60_000, 1.5 * p95) && usualNow) || ageMs > 26 * H;
    return out(stale ? "stale" : "ok", everyText);
  }
  const days = [...new Set(rs.map((r) => new Date(Date.parse(r.at) + 9 * H).toISOString().slice(0, 10)))].sort().reverse().slice(0, 8);
  const dayGaps = days.slice(1).map((d, i) => Math.round((Date.parse(`${days[i]}T00:00:00Z`) - Date.parse(`${d}T00:00:00Z`)) / D));
  const g = Math.max(1, median(dayGaps));
  const everyText = g === 1 ? "毎日" : `${g}日ごと`;
  if (ageMs > 30 * D) return out("retired", everyText);
  if (failStreak >= 2) return out("failing", everyText);
  return out(ageMs > 24 * H * Math.max(2 * g, g + 1) ? "stale" : "ok", everyText);
}

/** 2026-12-31 統括役（#2165・流れの点検の赤 recurring_jobs_running を追って見つけた同じ型）: 上限の秒の手前で走る cron。
 *  12/31 の実物: auto-property-search（上限 60）は 14日28回が 45〜57秒で、4回 Vercel に止められた（Task timed out・終わりの記録なし・積む途中で切れた）。
 *  月曜の朝の週の仕事は毎週伸び、12/28 に design-knowledge・kb-eval が 300 で止められ、property-search-knowledge 287.5・scoring-pref-learning 288.5 は上限の 96%。
 *  cronCadence は「新しい方から続けて落ちる」しか見ない＝週1の仕事が1回止められても・上限の 96% でも赤にならなかった。
 *  名前ごとに、直近14日の終わった回の一番長い秒が上限の pct% 以上か、直近7日に止められた回（ok でなく秒も無い回＝cronRunsOf が
 *  終わりの無いまま30分を超えた回を落ちた扱いにした物）があれば拾う。上限の分からない名前（route の無い手元の台本・係の晩の仕事）は見ない。
 *  fixedAt（名前→直し済みの印の時刻）より前に止められた回は数えない（直した後の回で見る・stall-types の「直し済み:」） */
export const CRON_NEAR_LIMIT_PCT = 85;
export type CronNearLimit = { name: string; limitSec: number; longestSec: number | null; pct: number | null; killed7d: number; lastKilledAt: string | null };
export function cronNearLimit(
  jobs: ReadonlyArray<{ name: string; runs: ReadonlyArray<CronRun> }>,
  limits: Readonly<Record<string, number>>,
  nowMs: number,
  o: { pct?: number; fixedAt?: Readonly<Record<string, number>> } = {},
): CronNearLimit[] {
  const line = o.pct ?? CRON_NEAR_LIMIT_PCT;
  const out: CronNearLimit[] = [];
  for (const j of jobs) {
    const limitSec = limits[j.name];
    if (!(typeof limitSec === "number" && limitSec > 0)) continue;
    const age = (r: CronRun) => nowMs - Date.parse(r.at);
    const secs = j.runs.filter((r) => age(r) <= 14 * D && typeof r.sec === "number" && Number.isFinite(r.sec)).map((r) => r.sec as number);
    const longestSec = secs.length ? Math.max(...secs) : null;
    const pct = longestSec == null ? null : Math.round((longestSec / limitSec) * 100);
    const fixedAt = o.fixedAt?.[j.name] ?? -Infinity;
    // 止められた回＝ok でなく秒が null（終わりの記録が無い）。秒の欄が無い前の読み（undefined）は分からないので数えない
    const killed = j.runs.filter((r) => !r.ok && r.sec === null && age(r) >= 0 && age(r) <= 7 * D && Date.parse(r.at) >= fixedAt).map((r) => r.at).sort();
    if ((pct != null && pct >= line) || killed.length) out.push({ name: j.name, limitSec, longestSec, pct, killed7d: killed.length, lastKilledAt: killed.length ? killed[killed.length - 1] : null });
  }
  return out.sort((a, b) => b.killed7d - a.killed7d || (b.pct ?? 0) - (a.pct ?? 0) || a.name.localeCompare(b.name));
}

/** vercel.json の cron のうち、cron_run_logs に名前が無い物（止まっても見えない仕事）。名前は path の最後の区切り */
export function unloggedCrons(cronPaths: ReadonlyArray<string>, names: ReadonlyArray<string>): string[] {
  const have = new Set(names);
  return [...new Set(cronPaths.map((p) => p.split("?")[0]))].filter((p) => !have.has(p.split("/").filter(Boolean).pop() ?? "")).sort();
}

/**
 * route の文から、cron_run_logs に書く名前と GET の有無を読む（純関数・2026-12-23 作業員W1・台帳 #1458）。
 *   名前の形: withCronLog("x", …)・startCronLog("x")／startCronLog(c ? "x" : "y")・insert の cron_name: "x"（staff-todo-list）
 *   GET の形: export const GET／export (async) function GET／export { … GET … }。Vercel の cron は GET で呼ぶ＝GET が無い route は 405 で記録も残らない
 */
export function cronLogOfRoute(src: string): { names: string[]; hasGet: boolean } {
  const names: string[] = [];
  for (const m of src.matchAll(/\b(?:withCronLog|startCronLog)\(([^)]*)\)/g)) for (const q of m[1].matchAll(/["'`]([^"'`]+)["'`]/g)) names.push(q[1]);
  for (const m of src.matchAll(/\bcron_name:\s*["'`]([^"'`]+)["'`]/g)) names.push(m[1]);
  const hasGet = /export\s+(?:const\s+GET\b|async\s+function\s+GET\b|function\s+GET\b|\{[^}]*\bGET\b[^}]*\})/.test(src);
  return { names: [...new Set(names)], hasGet };
}

export type UnloggedCronSplit = {
  /** route が cron の名前（path の最後の区切り）で記録していない＝包む仕事 */
  notWrapped: string[];
  /** GET が無い（POST だけ）＝Vercel の cron は 405。包まず「動かすか外すか」を竹内さんに聞く（#1463・#553 と同じ扱い） */
  noGet: string[];
  /** コードは包んである・まだ記録が無い（本番に出る前・出てから次の回がまだ・名前の控え1日）。回れば消える */
  wrappedNotRun: string[];
  /** route の文を読めなかった */
  unread: string[];
};
/** 記録の無い vercel.json の cron を、コードで分ける（routeSrcOf は path → route の文・無ければ null） */
export function splitUnloggedCrons(unlogged: ReadonlyArray<string>, routeSrcOf: (path: string) => string | null): UnloggedCronSplit {
  const out: UnloggedCronSplit = { notWrapped: [], noGet: [], wrappedNotRun: [], unread: [] };
  for (const p of unlogged) {
    const src = routeSrcOf(p);
    if (src == null) { out.unread.push(p); continue; }
    const { names, hasGet } = cronLogOfRoute(src);
    if (!hasGet) out.noGet.push(p);
    else if (names.includes(p.split("?")[0].split("/").filter(Boolean).pop() ?? "")) out.wrappedNotRun.push(p);
    else out.notWrapped.push(p);
  }
  return out;
}

/** 理由の無い dropped: blocker が空で、next_step にも「やらない理由・置き換えた先」が無い行（12/23 の #1433: 外れの型17番の直しが、次の一手の文を残したまま理由なしで dropped） */
export const DROP_REASON_RE = /理由|置き換|重な|退役|やらない|不要|要らない|代わり|吸収|まとめ|統合|済み|終わ|done|→\s*#\d+|#\d{2,}\s*(?:に|へ|で)|KB\s*[0-9a-f]{8}/i;
export function droppedWithoutReason<T extends { blocker: string | null; next_step: string | null }>(rows: ReadonlyArray<T>): T[] {
  // 竹内さんの答え（確認事項の id）で閉じた物は理由がある扱い（OWNER_CONFIRM_RE は下）
  return rows.filter((r) => !(r.blocker ?? "").trim() && !DROP_REASON_RE.test(r.next_step ?? "") && !OWNER_CONFIRM_RE.test(r.next_step ?? ""));
}

/**
 * 竹内さんの頼みの行（origin が owner_request・meeting か、題に「竹内さん」）を、竹内さんの確認なしで dropped にした行（KB e5927f92
 * 「台帳の止まった仕事の退役など、竹内さんの決定に関わる確認事項は、作業員や統括役が決めずに…竹内さんに確認する」）。
 * 12/23 の実物: 棚卸し #1446 で、竹内さんの頼み17行を作業員の判断で dropped にした（後の決めで置き換わった・他の行が持つ、と読んだ）。
 * 確認の印は「竹内さんの答え・承認・了承・OK」「竹内さんに確認した」か、確認事項（owner_questions）の id。
 * 後の竹内さんの決定を理由に書いただけ（「a42e7458（竹内さんの決定）で置き換わった」）は確認ではない＝閉じてよいかは竹内さんが決める
 */
export const OWNER_CONFIRM_RE = /竹内さん(?:の|が|から)?(?:答え|承認|了承|OK|ＯＫ|閉じてよい)|竹内さんに確認(?:済み|した|して)|確認事項\s*[0-9a-f]{8}|owner_questions\s*[0-9a-f]{8}|竹内さん「[^」]{0,60}(?:大丈夫|でよい|でいい|OK|ＯＫ|やめた扱い|やめて|要らない)[^」]{0,40}」|(?:決定|決め)\s*(?:No\.?\s*\d+\s*)?を取りやめ/;
// 題の「竹内さん」は頼みの印の形だけ（竹内さん「…」・竹内さんの指示／頼み／決定／決め／承認／訂正・【…竹内さん…】・（竹内さん 11/15））。
//   「竹内さんの番 680」「竹内さんが 91%残し」のような数の話は頼みでない（作ったスイッチの題に多い）
export const OWNER_TITLE_RE = /竹内さん(?:「|の(?:指示|頼み|決定|決め|承認|訂正))|【[^】]*竹内さん[^】]*】|[（(]竹内さん\s*\d{1,2}\/\d{1,2}/;
export const isOwnerRequestRow = (r: { origin?: string | null; title?: string | null }) => r.origin === "owner_request" || r.origin === "meeting" || OWNER_TITLE_RE.test(r.title ?? "");
export function ownerDroppedUnconfirmed<T extends { origin?: string | null; title?: string | null; blocker: string | null; next_step: string | null }>(rows: ReadonlyArray<T>): T[] {
  return rows.filter((r) => isOwnerRequestRow(r) && !OWNER_CONFIRM_RE.test(`${r.blocker ?? ""} ${r.next_step ?? ""}`));
}

/** 持ち主ごとの数（多い順・上位 n） */
export function countByOwner(rows: ReadonlyArray<LedgerRow>, n = 4): string {
  const m = new Map<string, number>();
  for (const r of rows) m.set(r.owner ?? "（なし）", (m.get(r.owner ?? "（なし）") ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([o, c]) => `${o} ${c}`).join("・");
}

// ── 毎朝の自己改善の節の落ち（2026-12-24 作業員W2・台帳 #1625・統括役 12/24「self-improve の節が catch→console.warn で黙って落ちる」・KB 9e0ef8e5 の手順4）──
//   毎朝の1枚（scripts/self-improve.ts）は節ごとに try/catch で続ける。落ちた節は「- 名前: 失敗（…）」「- 名前: 読めない（…）」「- 名前: 止まった（…）」
//   「### 芯: 名前（止まった: …）」の1行を出すか、console.warn だけ（画面にも記録にも出ない）だった。全体は成功（cron_run_logs の ok=true）のまま。
//   12/12・12/22・12/23 の1枚は「### API の使用額」の節が3回続けて無かった（console.warn の側か、読めずに黙って飛ばす側＝誰も気づかなかった）。
//   落ちた節の名前をその回の記録（cron_run_logs の result_json.sectionFails・quality_daily の self_improve:section_fail）に残し、2回続けて落ちた節を
//   流れの点検（improve-flow-bottlenecks の self_improve_sections）で赤にする
export const SECTION_FAIL_LINE_RE = /^\s*-\s*(?:🔴\s*)?(.{1,60}?):\s*(?:失敗|読めない|止まった)[（(]/;
export const SECTION_FAIL_HEAD_RE = /^#{2,4}\s*芯:\s*(.{1,40}?)[（(]止まった/;
/** 1枚の行から落ちた節の名前を拾う（純関数・重ねない・出た順） */
export function sectionFailsOfLines(lines: ReadonlyArray<string>): string[] {
  const out: string[] = [];
  for (const l of lines) {
    const m = SECTION_FAIL_HEAD_RE.exec(l) ?? SECTION_FAIL_LINE_RE.exec(l);
    const name = m?.[1]?.trim();
    if (name && !out.includes(name)) out.push(name);
  }
  return out;
}
/** 自己改善の回 → 新しい n 回の全部で落ちた節（純関数）。fails が null の回（12/24 より前の、残していない回）は数えない。measured が n に足りなければ names は空 */
export function sectionFailStreak(runs: ReadonlyArray<{ at: string; fails: ReadonlyArray<string> | null }>, n = 2): { names: string[]; measured: number; lastAt: string | null; lastFails: number | null } {
  const xs = runs.filter((r) => Array.isArray(r.fails)).slice().sort((a, b) => b.at.localeCompare(a.at)).slice(0, n);
  const last = xs[0] ?? null;
  if (xs.length < n) return { names: [], measured: xs.length, lastAt: last?.at ?? null, lastFails: last ? (last.fails ?? []).length : null };
  return { names: (last!.fails ?? []).filter((name) => xs.every((r) => (r.fails ?? []).includes(name))), measured: xs.length, lastAt: last!.at, lastFails: (last!.fails ?? []).length };
}

/**
 * 今の作業員と最後の動き（流れの点検の workers_moving の事実・check-improve-flow の workerFacts の中身）。
 * 2026-12-25 作業員W1（台帳 #1701 (ii)・統括役 12/25 10:07「並びを付けて fetchAllRowsResult で頁読み、名は normalizeActor を使い回す」）:
 *   今いる＝recent（直近3日の work_log の actor と時刻・読みは頁読み）に出た名。台帳の持ち主と work_log の名は normalizeActor で1つにして比べる
 *   （前は完全一致＝台帳の「W1」と work_log の「作業員W1」・「統括役（棚卸し）」が別の人に見えた）。持ち主の欄に名が2つ以上の時は1人ずつ（ownerParts）。
 *   統括役は数えない（前と同じ・前は欄に統括役があると行ごと外した＝今は統括役だけ外し、もう1人の作業員の行には数える）。
 *   最後の動き＝その名の recent の一番新しい時刻と、その名の building・testing の行の更新の新しい方（前は名ごとに work_log を1回ずつ読んだ＝今いる名なら
 *   3日の中の一番新しい行と同じ値・読みが名の数だけ減る）。台帳の更新だけでは今の作業員に数えない（12/23: もういない作業員A が「3時間前に動いた」に見えた）
 */
export type WorkerMove = { name: string; building: number; lastMoveAt: string | null };
export function workersOf(recent: ReadonlyArray<{ actor: string | null; created_at: string | null }>, ledger: ReadonlyArray<LedgerRow>): WorkerMove[] {
  const msOf = (s: string | null | undefined) => { const ms = Date.parse(String(s ?? "")); return Number.isFinite(ms) ? ms : Number.NEGATIVE_INFINITY; };
  const newest = (xs: ReadonlyArray<string | null | undefined>): string | null => {
    let best: string | null = null;
    for (const x of xs) if (x && Number.isFinite(msOf(x)) && (best === null || msOf(x) > msOf(best))) best = x;
    return best;
  };
  const logs = new Map<string, Array<string | null>>();
  for (const r of recent) {
    const n = normalizeActor(r.actor);
    if (n) logs.set(n, [...(logs.get(n) ?? []), r.created_at]);
  }
  const own = new Map<string, LedgerRow[]>();
  for (const r of ledger) {
    if (r.stage !== "building" && r.stage !== "testing") continue;
    for (const p of ownerParts(r.owner)) if (!/統括役/.test(p) && logs.has(p)) own.set(p, [...(own.get(p) ?? []), r]);
  }
  return [...own.keys()].sort().map((name) => {
    const rows = own.get(name)!;
    return { name, building: rows.length, lastMoveAt: newest([newest(logs.get(name) ?? []), newest(rows.map((r) => r.updatedAt))]) };
  });
}

/**
 * 2026-12-27 統括役（台帳 #1939・作業員W2 の見つけ）: 試験の作業ツリー（exam-night）が、そこで試験を流している最中に動いた回を数える（純関数）。
 *   12/27 の実物: タスクスケジューラ SumoraExamNight の run.cmd が30分ごと（毎時 :29／:59）に checkout --detach origin/main をし、
 *   pfn-on-1227（14:59:05）と pfn20-off-1227（15:59:03）の流れている最中に exam-night を動かした＝1回の試験の中で前と今のコードの版が混ざる。
 *   流している間＝係の conductor.log の「流す: <名>（…・<作業ツリー>）」から「済み: <名>」か「⏹ <名>: 固まり…」まで（どちらも無ければ同じ作業ツリーの次の「流す:」か RUN_SPAN_CAP_MS まで）。
 *   係の早送り（syncExamWorktree）は「流す:」の前に動くので数えない。動き＝reflog の checkout・merge・reset・rebase・pull（その作業ツリーで作った commit は数えない）
 */
export type ExamRunSpan = { label: string; startMs: number; endMs: number; cwd: string };
export type WorktreeMove = { atMs: number; what: string };
export const RUN_SPAN_CAP_MS = 6 * H;
const worktreeBase = (p: string) => p.replace(/[\\/]+$/, "").split(/[\\/]/).pop() ?? "";
export function examRunSpans(lines: ReadonlyArray<string>, nowMs: number, capMs = RUN_SPAN_CAP_MS): ExamRunSpan[] {
  const open = new Map<string, { startMs: number; cwd: string }>();
  const out: ExamRunSpan[] = [];
  const close = (label: string, endMs: number) => { const o = open.get(label); if (!o) return; out.push({ label, startMs: o.startMs, endMs: Math.min(endMs, o.startMs + capMs), cwd: o.cwd }); open.delete(label); };
  for (const raw of lines) {
    const l = raw.replace(/\r$/, "");
    const ts = Date.parse(l.slice(0, 24));
    if (!Number.isFinite(ts)) continue;
    const st = l.match(/^\S+ 流す: ([^（\s]+)（(.*)）\s*$/);
    if (st) {
      const cwd = [...st[2].split("・")].reverse().find((x) => /^[A-Za-z]:[\\/]/.test(x.trim()))?.trim() ?? "";
      if (!cwd) continue;
      for (const [label, o] of [...open]) if (worktreeBase(o.cwd) === worktreeBase(cwd)) close(label, ts); // 同じ作業ツリーの次の回が始まった＝前の回は終わった
      open.set(st[1], { startMs: ts, cwd });
      continue;
    }
    const en = l.match(/^\S+\s+済み: (\S+) →/);
    if (en) { close(en[1], ts); continue; }
    const stop = l.match(/^\S+\s+⏹ ([^\s:：]+): /); // 固まりで係が済みに移した回（12/26 night-oa-2026-12-26）も終わり
    if (stop) close(stop[1], ts);
  }
  for (const label of [...open.keys()]) close(label, nowMs);
  return out;
}
/** git reflog --date=iso-strict --format=%gd%x09%gs の行 → 作業ツリーの動き */
export function reflogMoves(lines: ReadonlyArray<string>): WorktreeMove[] {
  const out: WorktreeMove[] = [];
  for (const raw of lines) {
    const m = raw.replace(/\r$/, "").match(/@\{([^}]+)\}\t(.*)$/);
    if (!m) continue;
    const atMs = Date.parse(m[1]);
    const what = m[2].trim();
    if (!Number.isFinite(atMs) || !/^(checkout|merge|reset|rebase|pull)\b/.test(what)) continue;
    out.push({ atMs, what });
  }
  return out;
}
/** 流している間（始めと終わりの間・端は含まない）に動いた回。worktree は作業ツリーの名（既定 exam-night） */
export function movesDuringRuns(moves: ReadonlyArray<WorktreeMove>, spans: ReadonlyArray<ExamRunSpan>, worktree = "exam-night"): Array<WorktreeMove & { label: string }> {
  const mine = spans.filter((s) => worktreeBase(s.cwd) === worktree);
  const out: Array<WorktreeMove & { label: string }> = [];
  for (const mv of moves) { const s = mine.find((x) => mv.atMs > x.startMs && mv.atMs < x.endMs); if (s) out.push({ ...mv, label: s.label }); }
  return out.sort((a, b) => a.atMs - b.atMs);
}

/** 2026-12-27 統括役（#1951）: 晩（依頼の名の日）ごとの夜の基準と2つ目の目（OpenAI）の「積んだ」「流す:」の回数 */
export type NightBaseOnceNight = { day: string; baseQueued: number; oaQueued: number; baseRan: number; oaRan: number };
/**
 * 係の conductor.log の行から、直近 days 晩（JST の今日を入れて）の夜の基準と2つ目の目を積んだ回数と流した回数を数える（純・DB を読まない）。
 *   12/27 の晩は 21:00:11 に main の係と remote-1 の係が2本ずつ積んだ（同じ名・同じ中身・上限 各 $12）。CRLF の行も同じに数える
 */
export function nightBaseOnceOf(lines: ReadonlyArray<string>, nowMs: number, days = 3): NightBaseOnceNight[] {
  const by = new Map<string, NightBaseOnceNight>();
  const get = (d: string): NightBaseOnceNight => { let x = by.get(d); if (!x) { x = { day: d, baseQueued: 0, oaQueued: 0, baseRan: 0, oaRan: 0 }; by.set(d, x); } return x; };
  for (const raw of lines) {
    const l = raw.replace(/\r$/, "");
    let m = l.match(/夜の基準の依頼を積んだ: night-base-(\d{4}-\d{2}-\d{2})/);
    if (m) { get(m[1]).baseQueued++; continue; }
    m = l.match(/夜の2つ目の目（OpenAI）を積んだ: night-oa-(\d{4}-\d{2}-\d{2})/);
    if (m) { get(m[1]).oaQueued++; continue; }
    m = l.match(/流す: night-base-(\d{4}-\d{2}-\d{2})（/);
    if (m) { get(m[1]).baseRan++; continue; }
    m = l.match(/流す: night-oa-(\d{4}-\d{2}-\d{2})（/);
    if (m) get(m[1]).oaRan++;
  }
  const J = 9 * 3_600_000;
  const today = new Date(nowMs + J).toISOString().slice(0, 10);
  const from = new Date(nowMs + J - (Math.max(1, days) - 1) * 86_400_000).toISOString().slice(0, 10);
  return [...by.values()].filter((x) => x.day >= from && x.day <= today).sort((a, b) => a.day.localeCompare(b.day));
}

// ── 統括役の OK 待ちの止まり（2027-01-01 統括役・台帳 #2190 ②・KB 0145d1dc「外れと弱い所は手で気づくのを待たず仕組みが…やり切る」）──
//   01/01 の実物: #2002 は 12/30 01:13 に作業員W2 が「LLM の見込み（…統括役の OK 待ち）。待つ物: …・② の OK（統括役）」と書いて止まり、
//   統括役が答えたのは 01/01 01:55（約49時間後・竹内さんへの答えを書く途中で統括役が自分で見つけた）。行は testing で進みの印も新しく、
//   投げ出しの見張り（3日）にも出なかった。同じ日の開いた行 813本では、統括役を待つ言葉が 26本・39か所にあった（#1652 は 12/28 01:10 から統括役の行が無い）。
//   読み方（決まり8 の書面の ①形＝分かれ道: 行ごとに「待ち」「答え」「どちらでもない」）:
//   - next_step の時刻付きの行（[MM/DD HH:MM 名] …・[MM/DD H時台 名]・【MM/DD H時 名】）だけを時刻で比べる。行の並びは新しい順とは限らない（#104）。
//   - 時刻の無い行は読まない（古い文が途中に残った物。前の時刻付きの行の続きと見ると、昔の「統括役に聞く」を新しい行の物と取り違える・#104 の3行目）。
//   - 1つの行の中では、待つ言葉と答えの言葉のうち後で終わる方で決める（「統括役の答え（12/31）: ア。次の②は統括役の OK 待ち」＝待ち）。
//   - 統括役・竹内さんの行は、最後に待つ言葉が来ない限り答え（統括役が自分の判断を待つと書いた行は待ち・#1995）。作業員の行は答えの言葉が最後の時だけ答え。
//   - 一番新しい待ちの行が一番新しい答えの行より新しく、12時間を越えたら止まり（竹内さん待ちは waiting_owner で別の見張り）。
export const CONDUCTOR_WAIT_HOURS = 12;
/** 見る段（閉じた行・竹内さん待ちの行は見ない） */
export const CONDUCTOR_WAIT_STAGES: ReadonlyArray<string> = ["todo", "building", "testing", "blocked", "built_off"];
/** 作業員の行の、統括役の OK・答え・判断を待つ言葉（後ろ向きの「待ちだった・待ちで止めていた・待ちに答える」は待ちにしない。
 *  「束は統括役が決める」のような流れの説明は待ちにしない＝「〜か（どうか）は・〜方は …統括役が決める」だけ・#2090） */
export const CONDUCTOR_WAIT_RE = /統括役(?:の|へ(?:の)?)\s*(?:OK|ＯＫ|判断|答え|返事|確認|決め|承認)\s*待ち(?!\s*(?:で(?!す)|だった|でした|の見落とし|を解|に答え|への答え))|統括役の\s*(?:OK|ＯＫ|判断|答え|返事)\s*を\s*(?:待つ|待って|もらって|もらいたい|ください)|(?:OK|ＯＫ)\s*[（(]\s*統括役\s*[）)]|統括役に(?:聞く|聞きます|聞いて(?:から|いる|います)|確かめる|確かめます|確かめて(?:から|もらう)|確認(?:する|します|中|したい)|OK\s*を(?:もら|くださ))|統括役へ(?:送った|送りました|出した|上げた)[^\n]{0,24}?(?:OK|ＯＫ|待ち|判断|答え)|(?:か|方)\s*(?:どうか\s*)?は[^。\n]{0,16}統括役が(?:決める|選ぶ)/g;
/** 統括役の行の、自分の判断の先送り（「直すかどうかは統括役の判断待ち」・#1995）。統括役の行は他の言葉（「番に答える時」「#2002 が OK 待ちで2日止まった」）では待ちにしない */
export const CONDUCTOR_SELF_DEFER_RE = /(?:か|方)\s*(?:どうか\s*)?は[^。\n]{0,16}統括役(?:の\s*(?:判断|決め|OK|ＯＫ)\s*待ち(?!\s*(?:で(?!す)|だった|でした))|が(?:決める|選ぶ))/g;
/** 統括役（か竹内さん）の答えを受けた言葉。「統括役 12/30 の決め (B)」「統括役 19:31 の頼み」のように日付・時刻で統括役の言葉を引いた行も答え（#1943） */
export const CONDUCTOR_ANSWER_RE = /統括役(?:の|から(?:の)?)\s*(?:答え|返事|指示|決め|OK|ＯＫ|承認)\s*(?:[:：（(「]|を(?:受け|もら|得)|が(?:来|出|あっ)|あり|済み|どおり|通り|に沿)|統括役\s*\d{1,2}\/\d{1,2}|統括役\s*\d{1,2}[:：]\d{2}\s*の|(?:OK|ＯＫ)\s*(?:を|が)\s*(?:受けた|受けて|もらった|もらえた|出た|来た|得た)|(?:OK|ＯＫ)\s*を\s*出(?:す|した)|(?:OK|ＯＫ)\s*済み|答え\s*[:：]|への答え|待たずに|聞かずに|統括役の\s*(?:OK|ＯＫ|判断|答え|返事)\s*待ち\s*(?:で(?!す)|だった|でした|を解)/g;
/** 待ちの行の後、この時間より後に書かれた待ちでない行があれば、作業員は進めた（答えを受けた・待つのをやめた）と見る（#2081: OK の後に「③ を作った」と書いていた）。
 *  待ちと同じ書き込みの続き（同じ時刻の数行・#1639 の 01:40〜01:41）は進めた事にしない */
export const CONDUCTOR_MOVED_AFTER_MIN = 60;
const STAMP_RE = /^\s*[\[【](\d{1,2})\/(\d{1,2})\s+(?:(\d{1,2})[:：](\d{2})|(\d{1,2})時(台|半)?)\s*([^\]】]*)[\]】]/;
export type StampedLine = { atMs: number; actor: string; text: string };
/** next_step を時刻付きの行に分ける（年は今に近い方・2日より先の日付は前の年・時刻の無い行は捨てる）。「\\n」の2字で2つの行がくっついた物も分ける（#2002 の8行目） */
export function stampedLines(nextStep: string | null | undefined, nowMs: number): StampedLine[] {
  const year = new Date(nowMs + 9 * H).getUTCFullYear();
  const out: StampedLine[] = [];
  for (const raw of String(nextStep ?? "").split(/\r?\n|\\n(?=\s*[\[【]\d{1,2}\/\d{1,2}\s)/)) {
    const m = raw.match(STAMP_RE);
    if (!m) continue;
    const mo = Number(m[1]), d = Number(m[2]);
    const hh = m[3] != null ? Number(m[3]) : Number(m[5]);
    const mi = m[3] != null ? Number(m[4]) : m[6] ? 30 : 0;
    if (!(mo >= 1 && mo <= 12 && d >= 1 && d <= 31 && hh >= 0 && hh <= 23 && mi >= 0 && mi <= 59)) continue;
    let atMs = Date.UTC(year, mo - 1, d, hh, mi) - 9 * H;
    if (atMs > nowMs + 2 * D) atMs = Date.UTC(year - 1, mo - 1, d, hh, mi) - 9 * H;
    out.push({ atMs, actor: m[7].trim(), text: raw });
  }
  return out;
}
const lastMatch = (re: RegExp, s: string): RegExpMatchArray | null => { let x: RegExpMatchArray | null = null; for (const m of s.matchAll(re)) x = m; return x; };
const endOf = (m: RegExpMatchArray | null) => (m ? (m.index ?? 0) + m[0].length : -1);
const isBossActor = (actor: string) => /^(?:統括役|竹内)/.test(actor);
/** 「…」の中を同じ字数の□に替える（統括役の行で人の言葉を引いた所を先送りと読まない・字の位置は変えない） */
const maskQuotes = (s: string) => s.replace(/「[^」\n]*」/g, (m) => "□".repeat(m.length));
/** 1つの時刻付きの行の最後の待つ言葉（統括役・竹内さんの行は自分の先送りの形だけ・「」の引用は読まない＝01/01 02:40 の #1839 の答えの行が
 *  作業員の言葉「直し方は明日の昼に統括役が決める」を引いて待ちに見えた） */
export function conductorWaitMatch(l: Pick<StampedLine, "actor" | "text">): RegExpMatchArray | null {
  return isBossActor(l.actor) ? lastMatch(CONDUCTOR_SELF_DEFER_RE, maskQuotes(l.text)) : lastMatch(CONDUCTOR_WAIT_RE, l.text);
}
/** 1つの時刻付きの行が「待ち」か「答え」か（どちらでもなければ null）。1行の中では後で終わる方。統括役・竹内さんの行は先送りの形が最後に来ない限り答え */
export function conductorLineKind(l: Pick<StampedLine, "actor" | "text">): "wait" | "answer" | null {
  const w = endOf(conductorWaitMatch(l)), a = endOf(lastMatch(CONDUCTOR_ANSWER_RE, l.text));
  if (w > a) return "wait";
  if (a >= 0 || isBossActor(l.actor)) return "answer";
  return null;
}
export type ConductorWait = { id: number; owner: string | null; stage: string; title: string; waitAt: string; waitBy: string; hours: number; text: string };
/** 統括役の答えを hours 時間を越えて待っている開いた行（待ちの古い順）。一番新しい待ちの行の後に答えの行が無く、待ちから CONDUCTOR_MOVED_AFTER_MIN 分より後に
 *  待ちでない行も無い物。text は最後の待つ言葉と前の24字 */
export function conductorWaits(rows: ReadonlyArray<{ id: number; stage: string; owner: string | null; title?: string | null; next_step?: string | null }>, nowMs: number, hours = CONDUCTOR_WAIT_HOURS): ConductorWait[] {
  const out: ConductorWait[] = [];
  for (const r of rows) {
    if (!CONDUCTOR_WAIT_STAGES.includes(r.stage)) continue;
    const ls = stampedLines(r.next_step, nowMs).map((l) => ({ ...l, kind: conductorLineKind(l) }));
    const wait = ls.filter((l) => l.kind === "wait").sort((a, b) => b.atMs - a.atMs)[0];
    if (!wait) continue;
    if (ls.some((l) => l.kind === "answer" && l.atMs >= wait.atMs)) continue;
    if (ls.some((l) => l.kind !== "wait" && l.atMs > wait.atMs + CONDUCTOR_MOVED_AFTER_MIN * 60_000)) continue;
    const ageH = (nowMs - wait.atMs) / H;
    if (ageH <= hours) continue;
    const lm = conductorWaitMatch(wait);
    const i = lm?.index ?? 0;
    out.push({
      id: Number(r.id), owner: r.owner ?? null, stage: r.stage, title: String(r.title ?? ""), waitAt: new Date(wait.atMs).toISOString(),
      waitBy: wait.actor.match(/^[^（(・\s]+/)?.[0] ?? wait.actor, hours: Math.round(ageH),
      text: wait.text.slice(Math.max(0, i - 24), i + (lm?.[0].length ?? 0)).replace(/\s+/g, " ").trim(),
    });
  }
  return out.sort((a, b) => b.hours - a.hours || a.id - b.id);
}

// ── 列の頭の追い越し（2027-01-01 作業員W2・台帳 #2196＝#2117 の子・統括役 01/01 5時台の決め・KB 9e0ef8e5）──
//   01/01 04:28 の実物: 並びの頭の rsn2-probe-on-1231（対の後ろ・夜だけ・notBefore）の関所が PC 全体の理由で1回落ち、取りの輪が印の形のせいで後ろを止めず、
//   rt-main-1231 が越えて流れた（流す前の早送りで exam-night が da09e0a1a に進み、probe の組は前の組と同じ版で比べられなくなった）。
//   別の道（穴ア）: 毎朝の1枚・本物の外れの表の関所の前の早送りは対の守り（decidePairPin）を見ていなかった。12/28 の rt-on-1228 は守りの前の早送りで版を失った。
//   別の道（統括役 01/01 06:25）: 空きメモリの線の前で頭が待つ間に、1回りの測りが割れて線を越えた後ろの依頼が先に流れる（06:23 の rt-on-1231 の前・822／821／771MB）。
//     数え方は同じ（後ろの組より先に流れた試験＝追い越し・取りの輪の「追い越し:」の行で理由が PC 全体）。
//   読み方（決まり8 の書面の ①形＝対ごとの分かれ道: 続けて同じ版／追い越された／版を失った／まだ待つ）:
//   - 対＝名の塊の on と off／main を入れ替えた2つ（exam-worktree-sync の pairPartnerLabels と同じ）。先に「流す:」が出た方が前の組。
//   - 追い越し＝前の組の「済み」と後ろの組を「足した」時の遅い方から、後ろの組の「流す:」（まだなら今）までに始まった試験の「流す:」（tsc は数えない）。
//   - 版を失った＝前の組の「流す:」から後ろの組の「流す:」までの、その作業ツリーの早送り（依頼の前・毎朝の1枚・表の関所）か「⚠ 対の前の組」の行。
//   - 列から消えた（gone）＝後ろの組が流れず、前の組の済みの後に120秒の係の「順番待ちは空」が出た（60秒の係＝tsc と読むだけの空の行は数えない）。
//   - 長く待つ＝tries 0 のまま、時刻の関所（保留・notBefore・夜だけ・昼・混雑）が開いていた時間が QUEUE_WAIT_RED_HOURS を越えた依頼（埋め草の priority 6 以上は外す）。
//   - 2027-01-01 #2199: 取りの輪の「残高切れで待つ前の依頼」＝理由 ds（DeepSeek の残高切れで DeepSeek を使う後ろの組が待つ間に、OpenAI だけの依頼が流れた＝統括役
//     「OpenAI だけの依頼は流す」の形）。版が同じなら赤にしない（判定 queueHeadOrderVerdict）。版を失ったら赤のまま。
export const QUEUE_WAIT_RED_HOURS = 6;
/** exam-night の早送りの1回（path＝依頼の前〔runJob〕・毎朝の1枚・表の関所〔本物の外れの表を積む前〕・label/cwd＝依頼の前ならその後の「流す:」の名と場所） */
export type QueueFf = { atMs: number; path: "依頼の前" | "毎朝の1枚" | "表の関所"; label: string; cwd: string; to: string };
export type QueuePairCase = {
  first: string; second: string; cwd: string; firstRunAt: string; firstDoneAt: string | null; secondRunAt: string | null;
  /** 後ろの組より先に流れた試験の名（前の組の済み・後ろの組を足した時の遅い方から） */
  by: string[];
  ffBetween: QueueFf[]; warned: boolean; versionLost: boolean; gone: boolean;
  /** 越えた訳（取りの輪の「追い越し:」＝pc・「残高切れで待つ前の依頼」＝ds〔#2199〕・「飛ばした前の依頼」＝job・行が無い＝unknown・越えられていない＝null） */
  reason: "pc" | "ds" | "job" | "unknown" | null;
  /** まだ決まらない（前の組が流れている・後ろの組が待つ間に何も流れていない） */
  pending: boolean;
};
const hasOnChunk = (label: string) => label.split("-").includes("on");
/** 係の conductor.log の行から、直近 days 日に前の組が流れた対を分ける（純・DB を読まない・CRLF の行も同じに読む） */
export function queueHeadOrderOf(lines: ReadonlyArray<string>, nowMs: number, days = 3): { cases: QueuePairCase[]; overtakeLines: string[] } {
  type Run = { atMs: number; cwd: string; tsc: boolean; label: string };
  const added = new Map<string, number>();
  const firstRun = new Map<string, Run>();
  const doneAt = new Map<string, number>();
  const runs: Run[] = [];
  const ffs: QueueFf[] = [];
  const warns: Array<{ atMs: number; first: string }> = [];
  const notes: Array<{ atMs: number; kind: "pc" | "ds" | "job"; text: string }> = [];
  const overtakes: Array<{ atMs: number; text: string }> = [];
  const emptyMain: number[] = [];
  let waitingFf: QueueFf[] = [];
  let prev = "";
  for (const raw of lines) {
    const l = raw.replace(/\r$/, "");
    const ts = Date.parse(l.slice(0, 24));
    if (!Number.isFinite(ts)) continue;
    const before = prev;
    prev = l;
    const st = l.match(/^\S+ 流す: ([^（\s]+)（(.*)）\s*$/);
    if (st) {
      const inner = st[2];
      const cwd = [...inner.split("・")].reverse().find((x) => /^[A-Za-z]:[\\/]/.test(x.trim()))?.trim() ?? "";
      const r: Run = { atMs: ts, cwd, tsc: /・tsc(?:-gh|-remote)?・/.test(`・${inner}・`), label: st[1] };
      runs.push(r);
      if (!firstRun.has(r.label)) firstRun.set(r.label, r);
      if (!r.tsc) { for (const f of waitingFf) { f.label = r.label; f.cwd = cwd; } waitingFf = []; } // 依頼の前の早送りは、その後の試験の「流す:」の依頼の物
      continue;
    }
    const en = l.match(/^\S+\s+済み: (\S+) →/) ?? l.match(/^\S+\s+⏹ ([^\s:：]+): /);
    if (en) { const r = firstRun.get(en[1]); if (r && !doneAt.has(en[1]) && ts >= r.atMs) doneAt.set(en[1], ts); continue; }
    const ad = l.match(/^\S+ 足した: ([^（\s]+)（/);
    if (ad) { if (!added.has(ad[1])) added.set(ad[1], ts); continue; }
    const ff = l.match(/作業ツリーを origin\/main に合わせた（\d+個進めて ([0-9a-f]+)/);
    if (ff) {
      const path: QueueFf["path"] = /毎朝の1枚の前:/.test(l) ? "毎朝の1枚" : /本物の外れの表（#1707）: .*の晩の関所を流す/.test(before) ? "表の関所" : "依頼の前";
      const f: QueueFf = { atMs: ts, path, label: "", cwd: path === "依頼の前" ? "" : "exam-night", to: ff[1] };
      ffs.push(f);
      if (path === "依頼の前") waitingFf.push(f);
      continue;
    }
    const wn = l.match(/⚠ 対の前の組 (\S+) は版/);
    if (wn) { warns.push({ atMs: ts, first: wn[1] }); continue; }
    if (/^\S+\s+追い越し: /.test(l)) { notes.push({ atMs: ts, kind: "pc", text: l }); overtakes.push({ atMs: ts, text: l }); continue; }
    if (/^\S+\s+飛ばした前の依頼（依頼だけの理由/.test(l)) { notes.push({ atMs: ts, kind: "job", text: l }); continue; }
    if (/^\S+\s+残高切れで待つ前の依頼（/.test(l)) { notes.push({ atMs: ts, kind: "ds", text: l }); continue; } // 2027-01-01 W2（#2199）
    if (/順番待ちは空 → 待ち続ける（120秒ごとに見る）/.test(l)) emptyMain.push(ts); // 60秒の係（tsc と読むだけ）の空の行は数えない
  }
  const seen = new Set<string>([...added.keys(), ...firstRun.keys()]);
  const from = nowMs - Math.max(1, days) * D;
  const cases: QueuePairCase[] = [];
  for (const on of [...seen].filter(hasOnChunk)) {
    for (const partner of pairPartnerLabels(on)) {
      if (!seen.has(partner)) continue;
      const rp = firstRun.get(partner), ro = firstRun.get(on);
      let r1: Run, first: string, second: string;
      if (rp && (!ro || rp.atMs <= ro.atMs)) { r1 = rp; first = partner; second = on; }
      else if (ro) { r1 = ro; first = on; second = partner; }
      else continue;
      if (r1.atMs < from || r1.atMs > nowMs) continue;
      const d1 = doneAt.get(first) ?? null;
      const r2 = firstRun.get(second) ?? null;
      const a2 = added.get(second) ?? null;
      const end = r2 ? r2.atMs : nowMs;
      const start = Math.max(d1 ?? Infinity, a2 ?? -Infinity);
      const by = runs.filter((x) => !x.tsc && x.label !== first && x.label !== second && x.atMs >= start && x.atMs < end).map((x) => x.label);
      const base = worktreeBase(r1.cwd);
      const ffBetween = ffs.filter((f) => f.atMs > r1.atMs && f.atMs < end && (!f.cwd || worktreeBase(f.cwd) === base));
      const warned = warns.some((w) => w.first === first && w.atMs > r1.atMs && w.atMs <= end);
      const versionLost = ffBetween.length > 0 || warned;
      let gone = false;
      if (!r2 && d1 != null) { const after = Math.max(d1, a2 ?? -Infinity); gone = emptyMain.some((x) => x > after); }
      const hit = notes.filter((x) => x.atMs >= start && x.atMs <= end && x.text.includes(`${second}: `));
      const reason: QueuePairCase["reason"] = !by.length ? null : hit.some((x) => x.kind === "pc") ? "pc" : hit.some((x) => x.kind === "ds") ? "ds" : hit.some((x) => x.kind === "job") ? "job" : "unknown";
      cases.push({
        first, second, cwd: r1.cwd, firstRunAt: new Date(r1.atMs).toISOString(), firstDoneAt: d1 == null ? null : new Date(d1).toISOString(), secondRunAt: r2 ? new Date(r2.atMs).toISOString() : null,
        by, ffBetween, warned, versionLost, gone, reason, pending: !r2 && !by.length && !versionLost && !gone,
      });
    }
  }
  cases.sort((a, b) => a.firstRunAt.localeCompare(b.firstRunAt) || a.second.localeCompare(b.second));
  return { cases, overtakeLines: overtakes.filter((x) => x.atMs >= from).map((x) => x.text) };
}

/** 列の依頼（exam-queue の *.json の形のうち長く待つの数えに使う所だけ） */
export type QueueWaitJob = { label: string; createdAt: string; tries?: number; priority?: number; runner?: string; readOnly?: boolean; hold?: unknown; notBefore?: string; nightOnly?: boolean; dayOk?: boolean; urgent?: boolean; env?: Record<string, string> };
export type QueueLongWait = { label: string; openHours: number; since: string };
/** 列で tries 0 のまま、時刻の関所が開いていた時間（積んだ時と notBefore の遅い方から・stepMs の区切りごとに isOpenAt で見る）が hours を越えた依頼（純）。
 *  isOpenAt は係の時刻の関所（exam-conductor-core の timeGatesOpenAt）を渡す。保留・tsc・読むだけ・埋め草（priority 6 以上＝夜の基準 9・2つ目の目 8）は数えない */
export function queueLongWaitsOf(jobs: ReadonlyArray<QueueWaitJob>, nowMs: number, isOpenAt: (j: QueueWaitJob, d: Date) => boolean, hours = QUEUE_WAIT_RED_HOURS, stepMs = 10 * 60_000): QueueLongWait[] {
  const out: QueueLongWait[] = [];
  const step = Math.max(60_000, stepMs);
  for (const j of jobs) {
    if (!j || !j.label || !j.createdAt) continue;
    if ((j.tries ?? 0) > 0 || j.hold) continue;
    if (j.runner === "tsc" || j.runner === "tsc-remote" || (j.runner === "cmd" && j.readOnly)) continue;
    if ((j.priority ?? 5) > 5) continue; // 列が空いた時の埋め草（流れたかは night_base_once が見る）
    const c = Date.parse(j.createdAt);
    if (!Number.isFinite(c)) continue;
    const nb = j.notBefore ? Date.parse(j.notBefore) : NaN;
    const since = Number.isFinite(nb) ? Math.max(c, nb) : c;
    let open = 0;
    for (let x = since; x < nowMs; ) { const e = Math.min(nowMs, Math.floor(x / step) * step + step); if (isOpenAt(j, new Date(x))) open += e - x; x = e; }
    if (open >= hours * H) out.push({ label: j.label, openHours: Math.round((open / H) * 10) / 10, since: new Date(since).toISOString() });
  }
  return out.sort((a, b) => b.openHours - a.openHours || a.label.localeCompare(b.label));
}
