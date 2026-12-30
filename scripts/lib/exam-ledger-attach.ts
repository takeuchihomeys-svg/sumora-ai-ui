// scripts/lib/exam-ledger-attach.ts — 係（exam-conductor）の1本の結果を、試したスイッチの名と一緒に exam_runs と台帳（work_items の exam_labels・exam_result）へ結ぶ
//
// 2026-12-24 作業員W2（台帳 #1589 p0・統括役の頼み・竹内さんの頼み KB 4a34cb19「試験してから本番まで反映するのもかなり遅い…つなぐ部分を重点的に」）:
//   ① 係が回ごとに、試したスイッチと結果を exam_runs（switch_names・今夜の DDL）と台帳（exam_labels・exam_result）に自分で書く。依頼者の採点に任せない。
//   ② 結果の印が無い行は、前の回の設定（exam-queue の済みの依頼の env・全部 on の組の控えの on）から付け直す（scripts/exam-ledger-backfill.ts）。
//   なぜ要るか（12/24 19時台に数えた・本番 DB と手元の係のファイル）:
//     台帳の exam_labels を書くのは work-items.ts --exam の手だけ＝付いた試験の回の一番新しい物は 12/09（7日の回 141本のうち付いた 0・30日 2,050 のうち 1）。
//     exam_runs にはスイッチの名の欄が無い＝作ったまま off の 184行の名は30日の exam_runs に1本も出ない。
//     作ったまま off 184行のうち印の無い 171行（済みの依頼 60日 4,382本と全部 on の控えから付け直しの下見）:
//       単独で試した 58（悪化あり 14・確かな悪化0 9・判断に使えない 35）・全部 on の組だけ 96・どこでも試していない 17。
//     悪化0 と言えるのは係の判定の文が「確かな悪化0」の時だけ（「流し終えた（採点は依頼者）」「比べた問題が少ない」・知らない形の文は 判断に使えない へ・段上げの候補にしない）。
//   形（順に行う手）: 係の finish → exam_runs の1行（今まで通り）→ この1行の名（switch_names）→ 試したスイッチの台帳の行に 印（label）と結果の1行。
//   分かれ道: 単独の回（スイッチ1本）／束の回（2本以上・全部 on の組を含む）／結果でない回（立ち上がりの失敗・tsc・合流）。
//     単独の回の結果は exam_result を上書きする（一番新しい単独の結果）。束の回は exam_result が空か束の行の時だけ書く（単独・人の結果を束で上書きしない）。
//     束の行には「悪化」の字を入れない＝作ったまま off の振り分け（scripts/lib/off-reason.ts の C_RE）が束の全部の行を「試験で悪化」と読み違えないため
//     （12/23 の全部 on の組は 310本を一緒に on にして確かな下がり 5＝どの1本かは分からない・半分ずつで狭める）。
//   印の行の頭は「係: 」（人の書いた結果と見分ける）。止める: EXAM_LEDGER_ATTACH=off（係の finish で書かない）。
//   exam_runs.switch_names は統括役の DDL（12/24 夜）の後に入る。列が無い間は台帳だけ書き、「列がまだ無い」と1行出す（落ちない）。
import { join } from "node:path";
import { jobSwitchesOf } from "./exam-shadow-gate";

export const LEDGER_LINE_HEAD = "係: ";
/** 台帳の exam_labels に残す回の数（新しい方から・束の回が毎晩足されても膨らまない） */
export const LEDGER_LABELS_KEEP = 40;
/**
 * 印を書かない段。2026-12-27 統括役（#1888・流れの点検 closed_without_measure の偽の赤）: on も外す。
 *   on の行に印を足すと、台帳の引き金（trg_work_items_progress_at・exam_labels／exam_result の変化で progress_at を今に）が
 *   進んだ時刻を今にし、閉じた時刻を done_at ?? progress_at で読む点検が「今朝 on にした・本番の数が無い」と読む
 *   （12/27 9:38 の赤 10行のうち 4行 #298・#435・#591・#1278 は 11/29〜12/26 に on にした行で、今朝の付け直しで時刻だけ今になった）。
 *   台帳は on を閉じた段として扱う（pillar-intake の CLOSED_STAGES・owner-request-managed も on は閉じた）。
 *   on の後の回は exam_runs.switch_names に残る（スイッチの一生 switch-life の最後の試験はそこから読む・本物の外れの候補は on の行の結果を見ない）
 */
export const ATTACH_SKIP_STAGES = ["done", "dropped", "on"] as const;
const CLOSED_STAGES = ATTACH_SKIP_STAGES;
const RESULT_RUNNERS_SKIP = new Set(["tsc", "tsc-gh", "tsc-remote", "merge"]);

export type JobLite = { label: string; switch?: string | null; env?: Record<string, string> | null; runner?: string | null; cmds?: string[] | null; cwd?: string | null; createdAt?: string | null };
/** 全部 on の組の控え（scripts/realmiss-table-run.ts の RunNote の一部） */
export type RealmissNoteLite = { label?: string; group?: string; half?: string | null; main?: string | null; on?: string[]; at?: string };
/** 全部 on の組と main の比べ（realmiss-compare の CompareReport の一部） */
type GroupSumLite = { n?: number; compared?: number; sureWorse?: string[]; sureBetter?: string[]; worse?: string[]; better?: string[] };
/** 2026-12-30 W2（#1649）: 竹内さんの基準の和（realmiss-compare の StdReport の一部・比べの控えの std。参考の問題は all・guard・added に入っていない） */
type StdSumLite = { n?: { owner?: number; ref?: number; none?: number } | null; all?: GroupSumLite; guard?: GroupSumLite; added?: GroupSumLite };
export type RealmissCompareLite = { main?: string; on?: string; groupsOk?: boolean; all?: GroupSumLite; guard?: GroupSumLite; added?: GroupSumLite; std?: StdSumLite | null };
export type RunAttach = { label: string; at: string | null; switches: string[]; bundle: boolean; line: string | null; why: string };

/** 全部 on の組の cmd（realmiss-table-run.ts --group=on）か */
export const isRealmissOnCmd = (cmds: ReadonlyArray<string> | null | undefined) => (cmds ?? []).some((c) => /realmiss-table-run\.ts\b/.test(c) && /--group=on\b/.test(c));
/** 全部 on の組の控えと比べの置き場（係の作業ツリーの scripts/brain-exam/results・realmiss-table-run.ts の noteFile／compareFile と同じ） */
export const realmissNotePath = (cwd: string, label: string) => join(cwd, "scripts", "brain-exam", "results", `${label}.realmiss.json`);
export const realmissComparePath = (cwd: string, label: string) => join(cwd, "scripts", "brain-exam", "results", `${label}.realmiss-compare.json`);

const md = (iso: string | null) => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? `${iso.slice(5, 7)}/${iso.slice(8, 10)}` : "日付なし");
const uniq = (xs: ReadonlyArray<string>) => [...new Set(xs.map((x) => String(x).trim()).filter(Boolean))];

/** 束の数（確かに下がった（守り）・確かに上がった・比べた）。全部と竹内さんの基準で同じ物差し・同じ順に並べる */
function bundleNumsOf(s: { all?: GroupSumLite; guard?: GroupSumLite; added?: GroupSumLite }): string {
  const all = s.all ?? {};
  const down = uniq([...(all.sureWorse ?? []), ...(s.guard?.sureWorse ?? []), ...(s.added?.sureWorse ?? [])]).length;
  const up = uniq(all.sureBetter ?? []).length;
  const guardDown = (s.guard?.sureWorse ?? []).length;
  return `確かに下がった ${down}（守り ${guardDown}）・確かに上がった ${up}・比べた ${all.compared ?? "?"}/${all.n ?? "?"}`;
}

/**
 * 束の回の1行（「悪化」の字を使わない・個別の判定でないと書く）
 * 2026-12-30 W2（#1649・統括役 12/30 17時台「bundleLineOf は「並べる」にしてください（全部の数と竹内さんの基準の数を1行に並べる・判定の字は付けない）」）:
 *   理解の書面（私の読み）: ①形＝係の finish → 台帳の1行の、文の形だけ（手・分かれ道・合流は変えない）
 *   ②前提＝入口は比べの控え（realmiss-table-run が ...rep で書く・std が入るのは 2f79b3248 の後の晩だけ）・出口は work_items.exam_result（束の行は isBundleLine で見分け、off-reason は束の行を C_RE に掛けない）
 *   ③入れ物＝1行 400字で切る・頭「係: 」と「・束 N本で試した」は残す・「悪化」の字を入れない → 並べても 200字ほど
 *   ④言い直し＝同じ物差しを「全部」と「竹内さんの基準」に同じ順で並べ、参考の問題（作り直すまで数えない）の数も並べる。どちらが判定かの字（判定はここ・黄・⚠）は付けない。
 *   std が無い控え（AUTO_STAGE_OWNER_STANDARD=off・札の表が読めない・前の版の控え）と std.all の無い壊れた控えは今までの1行と1字も同じ
 *   （付け直し exam-ledger-backfill が前の回の結果の1行を書き換えない）。7晩の後に1行へ縮めるかは統括役が決める（台帳 #1649）
 */
export function bundleLineOf(n: number, cmp: RealmissCompareLite | null | undefined): string {
  if (!cmp?.all) return `束 ${n}本で試した（個別の判定でない）: 比べの控えが無い（main の結果が無い・途中で止まった）`;
  const head = `束 ${n}本で試した（個別の判定でない・半分ずつで狭める）: `;
  const tail = cmp.groupsOk === false ? "・組がそろっていない" : "";
  const std = cmp.std?.all ? cmp.std : null;
  if (!std) return `${head}${bundleNumsOf(cmp)}${tail}`;
  return `${head}全部 ${bundleNumsOf(cmp)}｜竹内さんの基準 ${bundleNumsOf(std)}・参考 ${std.n?.ref ?? "?"}問${tail}`;
}

/**
 * 係の1本 → 結ぶ形（純）。試したスイッチ: 全部 on の組は控えの on（無ければ結ばない）・ほかは jobSwitchesOf（switch の欄か env の on）。
 *   結果でない回（tsc・合流・立ち上がりの失敗・影で流さない・判定の文が無い）は line を null にして結ばない。
 */
export function runAttachOf(o: { job: JobLite; result: Record<string, unknown> | null | undefined; note?: RealmissNoteLite | null; compare?: RealmissCompareLite | null }): RunAttach {
  const { job, result } = o;
  const at = typeof result?.at === "string" ? result.at : job.createdAt ?? null;
  const none = (why: string): RunAttach => ({ label: job.label, at, switches: [], bundle: false, line: null, why });
  const runner = String(job.runner ?? result?.runner ?? "brain-exam");
  if (RESULT_RUNNERS_SKIP.has(runner)) return none(`結果でない回（${runner}）`);
  if (!result || typeof result !== "object") return none("結果のファイルが無い");
  if (result.crashes != null) return none("立ち上がりで落ちた回");
  if (result.skippedBy != null) return none(`流していない回（${String(result.skippedBy)}）`);
  if (result.stale != null) return none("固まりで止めた回（結果は無い）");
  const verdict = typeof result.verdict === "string" ? result.verdict.trim() : "";
  if (/^回さなかった/.test(verdict)) return none("回さなかった回（費用0・関所で止めた）");
  if (isRealmissOnCmd(job.cmds)) {
    const on = uniq(o.note?.on ?? []);
    if (!on.length) return none("全部 on の組の控え（on の名）が無い");
    const half = o.note?.half ? `（半分 ${o.note.half}）` : "";
    return { label: job.label, at, switches: on, bundle: on.length > 1, line: `${LEDGER_LINE_HEAD}${job.label}（${md(at)}）${half}・${bundleLineOf(on.length, o.compare)}`.slice(0, 400), why: "全部 on の組" };
  }
  const sws = jobSwitchesOf(job.switch ?? null, job.env ?? null);
  if (!sws.length) return none("試したスイッチが無い（main の組・道の点検）");
  if (!verdict) return none("判定の文が無い");
  if (sws.length > 1) return { label: job.label, at, switches: sws, bundle: true, line: `${LEDGER_LINE_HEAD}${job.label}（${md(at)}）・束 ${sws.length}本で試した（個別の判定でない）: ${verdict.replace(/悪化/g, "下がり").slice(0, 220)}`.slice(0, 400), why: "束の回" };
  return { label: job.label, at, switches: sws, bundle: false, line: `${LEDGER_LINE_HEAD}${job.label}（${md(at)}）単独: ${verdict.slice(0, 300)}`.slice(0, 400), why: "単独の回" };
}

export type LedgerRowLite = { id: number; stage: string; switch_name: string | null; exam_labels: string[] | null; exam_result: string | null };
/** 束の回が書いた行か（人・単独の結果でない＝束で上書きしてよい） */
export const isBundleLine = (s: string | null | undefined) => !!s && s.startsWith(LEDGER_LINE_HEAD) && /・束 \d+本で試した/.test(s);

/** 1行の台帳への足し方（純）。印は足して新しい方から LEDGER_LABELS_KEEP 個・結果の1行は 単独なら上書き／束なら空か束の行の時だけ。変わらなければ null */
export function ledgerPatchOf(row: LedgerRowLite, a: RunAttach): { exam_labels: string[]; exam_result?: string } | null {
  if (!a.line || !row.switch_name || !a.switches.includes(row.switch_name.trim())) return null;
  if ((CLOSED_STAGES as readonly string[]).includes(row.stage)) return null;
  const cur = row.exam_labels ?? [];
  const labels = [...cur.filter((l) => l !== a.label), a.label].slice(-LEDGER_LABELS_KEEP);
  const curRes = (row.exam_result ?? "").trim();
  const writeResult = !a.bundle || !curRes || isBundleLine(curRes);
  const patch: { exam_labels: string[]; exam_result?: string } = { exam_labels: labels };
  if (writeResult && curRes !== a.line) patch.exam_result = a.line;
  const sameLabels = labels.length === cur.length && labels.every((l, i) => l === cur[i]);
  return sameLabels && patch.exam_result == null ? null : patch;
}

/** 振り分け（純・作ったまま off の印の無い行の付け直しの後）: 単独で試した 悪化あり／悪化0／効きの印なし・束だけ・試していない */
export type AttachBucket = "single_worse" | "single_ok" | "single_unclear" | "bundle_only" | "untested";
export const ATTACH_BUCKET_JA: Record<AttachBucket, string> = {
  single_worse: "単独で試した・悪化あり（(c) 中身を直す）",
  single_ok: "単独で試した・悪化0（段上げの候補＝#1640 の自動の段上げで見る）",
  single_unclear: "単独で試した・判断に使えない（効いた問題0・比べた問題が少ない・差が無い・採点は依頼者・失敗など＝#1587 で効く問題を足す）",
  bundle_only: "束（全部 on の組）だけで試した（#1640 の束の段上げ・竹内さん 12/24「まとめて上げる」）",
  untested: "どこでも試していない（試験の道が無い）",
};
const WORSE_RE = /悪化(?![0０]|なし|無し|が無|は無|は0)|悪くな/;
const UNUSABLE_RE = /判断に使わない|失敗あり|落ちた|効いた問題 ?0|比べられない|比べた問題が少ない|読めない|採点は依頼者|差が無い|差なし|差は無|変わらない|割れ|保留/;
/** 悪化0 と言えるのは係の判定の文が「確かな悪化0」と書いた時だけ（「流し終えた（採点は依頼者）」・知らない形の文は 段上げの候補 にしない） */
const OK_RE = /確かな悪化0/;
export function attachBucketOf(attaches: ReadonlyArray<RunAttach>): AttachBucket {
  const single = attaches.filter((a) => a.line && !a.bundle);
  if (single.length) {
    const last = single[single.length - 1].line!;
    if (WORSE_RE.test(last)) return "single_worse";
    if (UNUSABLE_RE.test(last) || !OK_RE.test(last)) return "single_unclear";
    return "single_ok";
  }
  return attaches.some((a) => a.line && a.bundle) ? "bundle_only" : "untested";
}

// ── DB（係の finish と付け直しの台本が使う）───────────────────────────────────
type Res = { data?: unknown; error: { message: string } | null };
type Q = PromiseLike<Res> & { eq: (c: string, v: unknown) => Q; in: (c: string, v: unknown[]) => Q; not: (c: string, op: string, v: unknown) => Q; limit: (n: number) => Q };
export type AttachDb = { from: (t: string) => { select: (cols: string) => Q; update: (patch: Record<string, unknown>) => Q } };
export type AttachOutcome = { rows: number; patched: number; results: number; switchNames: "written" | "no_column" | "error" | "skipped"; errors: string[]; line: string };

/** exam_runs の1行にスイッチの名を書く（列が無い間は no_column） */
export async function writeSwitchNames(sb: AttachDb, label: string, switches: ReadonlyArray<string>): Promise<AttachOutcome["switchNames"]> {
  if (!switches.length) return "skipped";
  try {
    const { error } = await sb.from("exam_runs").update({ switch_names: [...switches] }).eq("label", label);
    if (!error) return "written";
    return /switch_names/.test(error.message) ? "no_column" : "error";
  } catch { return "error"; }
}

/** 1本の結果を exam_runs と台帳に結ぶ（失敗しても投げない・数と1行を返す） */
export async function attachRunToDb(sb: AttachDb, a: RunAttach): Promise<AttachOutcome> {
  const out: AttachOutcome = { rows: 0, patched: 0, results: 0, switchNames: "skipped", errors: [], line: "" };
  if (!a.line || !a.switches.length) { out.line = `結ばない（${a.why}）`; return out; }
  out.switchNames = await writeSwitchNames(sb, a.label, a.switches);
  for (let i = 0; i < a.switches.length; i += 100) {
    const part = a.switches.slice(i, i + 100);
    // 2026-12-25 統括役（合流・supabase-limit-guard）: limit(2000) でも1回 1,000行で切れる（PostgREST の上限）＝本当の上限の 1000 と書く。
    //   スイッチ100本ずつの開いた行は数百まで（1本あたり1〜3行）。AttachDb は試験の偽物に合わせて range を持たないので、回して読む形にはしない
    const { data, error } = await sb.from("work_items").select("id, stage, switch_name, exam_labels, exam_result").in("switch_name", part).not("stage", "in", `(${CLOSED_STAGES.join(",")})`).limit(1000);
    if (error) { out.errors.push(`台帳を読めない（${error.message.slice(0, 80)}）`); continue; }
    for (const row of (data ?? []) as LedgerRowLite[]) {
      out.rows++;
      const p = ledgerPatchOf(row, a);
      if (!p) continue;
      const { error: ue } = await sb.from("work_items").update({ ...p, updated_at: new Date().toISOString() }).eq("id", row.id);
      if (ue) { out.errors.push(`#${row.id} に書けない（${ue.message.slice(0, 60)}）`); continue; }
      out.patched++;
      if (p.exam_result != null) out.results++;
    }
  }
  const sn = out.switchNames === "written" ? "exam_runs に名" : out.switchNames === "no_column" ? "exam_runs の switch_names の列がまだ無い（DDL の後）" : out.switchNames === "error" ? "exam_runs に名を書けない" : "";
  out.line = `${a.bundle ? `束 ${a.switches.length}本` : `単独 ${a.switches[0]}`}・台帳の行 ${out.rows}・印を足した ${out.patched}（結果の1行 ${out.results}）${sn ? `・${sn}` : ""}${out.errors.length ? `・誤り ${out.errors.length}（${out.errors[0]}）` : ""}`;
  return out;
}

export const ledgerAttachOn = (env: Record<string, string | undefined> = process.env) => String(env.EXAM_LEDGER_ATTACH ?? "").trim().toLowerCase() !== "off";
