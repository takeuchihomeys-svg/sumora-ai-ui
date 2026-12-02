// scripts/lib/exam-base-pin.ts — 昼の依頼が比べる「前」を、夜に1回作った main の答え（夜の基準）に固定するかを決める（純関数・LLM も DB も git も使わない）
//
// 2026-11-05 作業員8（竹内さんの了承「前の答えを、本番の commit ごとに1回だけ作って使い回す（夜に1回）」・統括役の 1）:
//   測った事: 11/04〜05 に前を作る子が r58本・commit 25個（main が進むたびに作り直し）・DeepSeek 実額 約$51（依頼の側の約2倍）・
//   下見（入力が前の main と同じなら呼ばない）は 47依頼で 0問・持ち越しは1回。昼の依頼ごとに今の main で前を作るのをやめ、
//   夜（安い時間）に1回作った main の答えを、その日の依頼の「前」にする。
//   夜の後に main に入った物で、依頼の答えが変わりうる（試験の線に触れる・既定 on）時だけ、悪化に見えた問題を今の main で確かめ直す（確かめは少数）。
//   KB: a62a4164（使い回し・決着で止める）・2acd77de（P0 使い回す）・d57f27eb（組ごと）。点検表 12（古い作業ツリー）も見る。

export type NightlyBase = {
  /** 夜の基準を作った main の commit（40桁でも7桁でもよい） */
  commit: string;
  /** 作り終えた時刻（ISO） */
  at: string;
  /** 答えのある問題 */
  problems: string[];
};
export type SinceNightly = {
  /** 夜の基準の commit から今の origin/main までに変わったファイル（git diff --name-only） */
  files: string[];
  /** そのうち既定 on のスイッチ・既定 on へ変えたコミットがあるか（統括の記録・コミットの文面から。分からなければ true＝安全側） */
  defaultOnChange?: boolean;
};
export type BasePinDecision = {
  /** --baseline=main@<ref> に入れる ref。null＝今まで通り（今の main で前を作る） */
  ref: string | null;
  /** 悪化に見えた問題だけ、今の main でも前を作って確かめ直すか */
  confirmOnCurrent: boolean;
  /** 夜の基準に無い問題（夜の commit で前を作る＝少数） */
  missing: string[];
  why: string;
};

/** 試験の線（ブレイン・下書き・試験の道具・設定）に触れるファイルか。exam-scope.ts の入口と同じ見方の粗い版（安全側＝分からなければ触れる） */
export function touchesExam(file: string): boolean {
  if (/^(?:memory|docs|public|chrome-extension)\//.test(file) || /\.(?:md|txt|png|jpe?g|svg|css|html)$/.test(file)) return false;
  if (/(?:^|\/)__tests__\/|\.test\.[cm]?[jt]sx?$/.test(file)) return false;
  if (/^scripts\//.test(file) && !/^scripts\/(?:brain-exam|lib\/(?:brain-exam|exam-|llm-))/.test(file)) return false; // 試験の道具以外の台本
  if (/^app\/(?:\(|admin|estimate|components)/.test(file) || /\.tsx$/.test(file)) return false; // 画面
  return true;
}

/**
 * 依頼の「前」をどれにするか。
 *   - 夜の基準が無い・古い（maxAgeH・既定 30時間）→ 今まで通り
 *   - 依頼の作業ツリーが夜の commit を含まない（古い作業ツリー・点検表 12）→ 今まで通り（取り込みを促す）
 *   - 夜の後の main の変更が試験の線に触れない → 夜の基準だけ（確かめ直し無し）
 *   - 触れる ＋ 既定 on の変更がある（か分からない）→ 夜の基準＋悪化に見えた問題だけ今の main で確かめ直す
 *   - 触れるが既定 off だけ（スイッチを足しただけ）→ 夜の基準だけ（既定 off の中身は答えを変えない）
 */
export function decideBasePin(input: {
  nightly: NightlyBase | null;
  nowMs: number;
  requestHasNightly: boolean;
  since: SinceNightly;
  problems: string[];
  maxAgeH?: number;
}): BasePinDecision {
  const { nightly } = input;
  const maxAgeMs = (input.maxAgeH ?? 30) * 3_600_000;
  if (!nightly) return { ref: null, confirmOnCurrent: false, missing: [], why: "夜の基準が無い（今まで通り今の main で前を作る）" };
  const age = input.nowMs - Date.parse(nightly.at);
  if (!Number.isFinite(age) || age > maxAgeMs) return { ref: null, confirmOnCurrent: false, missing: [], why: `夜の基準が古い（${Math.round(age / 3_600_000)}時間前）` };
  if (!input.requestHasNightly) return { ref: null, confirmOnCurrent: false, missing: [], why: `依頼の作業ツリーが夜の基準 ${nightly.commit.slice(0, 7)} を含まない（origin/main を取り込んでから）` };
  const have = new Set(nightly.problems);
  const missing = input.problems.filter((id) => !have.has(id));
  const touched = input.since.files.filter(touchesExam);
  if (!touched.length) return { ref: nightly.commit, confirmOnCurrent: false, missing, why: `夜の基準 ${nightly.commit.slice(0, 7)}（その後の main は試験の線に触れない・${input.since.files.length}ファイル）` };
  const onChange = input.since.defaultOnChange ?? true;
  if (!onChange) return { ref: nightly.commit, confirmOnCurrent: false, missing, why: `夜の基準 ${nightly.commit.slice(0, 7)}（その後は既定 off の足し込みだけ・${touched.length}ファイル）` };
  return { ref: nightly.commit, confirmOnCurrent: true, missing, why: `夜の基準 ${nightly.commit.slice(0, 7)}＋悪化に見えた問題だけ今の main で確かめ直す（夜の後に試験の線の既定 on の変更・${touched.slice(0, 3).join(",")}${touched.length > 3 ? " …" : ""}）` };
}

/**
 * 夜の後の main のコミットの題から「既定 on の変更があるか」（純関数・安全側）: 題に「既定 on」「を on」「default on」があるか、
 *   「既定 off」も「記録だけ」も無い題が1つでもあれば true。全部が「既定 off」「記録だけ」「テスト」「文書」なら false。
 */
export function defaultOnFromSubjects(subjects: string[]): boolean {
  for (const s of subjects) {
    if (/既定\s*on|を\s*on\b|default\s*on/i.test(s)) return true;
    if (!/既定\s*off|記録だけ|^test|^docs|^chore\(試験の列・手元だけ\)/i.test(s)) return true;
  }
  return false;
}

/** 夜の基準の控えの形（<置き場>/nightly-base-<構成>.json） */
export type NightlyRecord = NightlyBase & { cfg: string; /** 夜の基準が読んだ DB の写しの日（弱い所 354） */ snapDay?: string };

/**
 * 夜の基準を作る依頼（係の列に毎晩1つ積む・純関数）。夜（JST fromHour 時以降・既定 21時）に、その日の分がまだ積まれていなければ返す。
 *   中身: brain-exam --baseline=main --baseline-only（取り置きが無い・入力が変わった問題だけ回す＝決まった入力なら下見で済む）・stage=brain・夜だけ流す。
 *   終わると brain-exam が nightly-base-<構成>.json を書き、次の日の昼の依頼がその commit で比べる。
 */
/**
 * 2026-11-07 作業員8（夜の基準が一度も効いていなかった原因の2つ目）: 前の答えの置き場と控えは構成（--repeat を含む）ごと。
 *   夜を --repeat=2 で作ると構成 118f718528、昼の依頼は --repeat=4（揺れる問題の回）で構成 8381e072a8＝夜の控えが昼の依頼から見つからない。
 *   夜も昼と同じ --repeat=4 で作る（前の子は揺れる問題だけ回を足す＝EXAM_BASE_REPEAT_FLAKY・安定の問題は1回で揃い扱い）
 */
export const NIGHT_BASE_REPEAT = 4;
export function nightBaseCapUsd(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): number { const v = Number(env.EXAM_NIGHT_BASE_CAP_USD ?? "12"); return Number.isFinite(v) && v > 0 ? v : 0; }

/**
 * 夜の基準で作る問題（純関数・2026-11-07 統括役「明晩から直近2日の昼の依頼で使った問題＋積まれている依頼の問題に絞る」）。
 *   控え（nightly-base-*.json）がまだ一度も書かれていない時は全問（空の配列＝--only を付けない）。絞った外の問題を昼に使う時は、控えに無い＝decideBasePin の missing で今まで通り前を作る
 */
export function nightBaseIds(jobs: ReadonlyArray<{ label?: string; createdAt?: string; only?: string; cmds?: string[] }>, o: { nowMs: number; days?: number; hasNightly: boolean }): string[] {
  if (!o.hasNightly) return [];
  const since = o.nowMs - (o.days ?? 2) * 86_400_000;
  const s = new Set<string>();
  for (const j of jobs) {
    if (/^night-base-/.test(j.label ?? "")) continue;
    if (j.createdAt && Date.parse(j.createdAt) < since) continue;
    for (const id of String(j.only ?? "").split(",")) if (id.trim()) s.add(id.trim());
    for (const c of j.cmds ?? []) { const m = c.match(/--only=(\S+)/); if (m) for (const id of m[1].split(",")) if (id.trim()) s.add(id.trim()); }
  }
  return [...s].sort();
}

/**
 * 夜の基準の追い（純関数・2026-12-02 作業員D・竹内さん「ブレイン等の連携で費用を抑えられる部分は」・統括役の頼み）。EXAM_NIGHT_BASE_FOLLOW=on（既定 off）の時だけ使う。
 *   12/01 の晩: 夜の基準は 21:04 に積まれ、その時に列にあった 7問だけを作った（後から積まれた依頼 20本・72問は入らない）。しかも priority 9 で最後（04:09）に流れ、
 *   どの依頼もそれを使えず、依頼ごとに前を作り直した（見込みの 43% が前を作る分）。
 *   ①まだ流れていない夜の基準の依頼に、後から積まれた依頼の問題を足す（--only を足し直す）②夜の基準を先に流す（priority を依頼より前に）。
 *   回数は依頼の --repeat の一番大きい物にそろえる（今の NIGHT_BASE_REPEAT=4 のままだと問題が増えた分だけ高くなる＝足す時は依頼の回数まで）。
 *   変える物が無ければ null（書かない）。
 */
export const NIGHT_BASE_FOLLOW_PRIORITY = -40;
export const nightBaseFollowOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}) => (env.EXAM_NIGHT_BASE_FOLLOW ?? "").trim().toLowerCase() === "on";
export function followNightBase(job: { cmds?: string[]; priority?: number }, ids: readonly string[], jobRepeats: readonly number[]): { cmds: string[]; priority: number; added: string[] } | null {
  const c = (job.cmds ?? [])[0]; if (!c) return null;
  const m = c.match(/--only=(\S+)/);
  const have = new Set((m?.[1] ?? "").split(",").filter(Boolean));
  if (!m && !have.size) return null; // --only の無い夜の基準（全問）は足す物が無い
  const added = ids.filter((id) => !have.has(id));
  const pri = Math.min(job.priority ?? 9, NIGHT_BASE_FOLLOW_PRIORITY);
  if (!added.length && pri === job.priority) return null;
  const rep = Math.max(1, ...jobRepeats.filter((r) => Number.isFinite(r) && r > 0));
  const curRep = Number(c.match(/--repeat=(\d+)/)?.[1] ?? NIGHT_BASE_REPEAT);
  const nextRep = added.length ? Math.max(Math.min(curRep, Math.max(rep, 1)), 1) : curRep;
  const only = [...new Set([...have, ...added])].sort().join(",");
  let cmd = c.replace(/--only=\S+/, `--only=${only}`);
  cmd = /--repeat=\d+/.test(cmd) ? cmd.replace(/--repeat=\d+/, `--repeat=${nextRep}`) : `${cmd} --repeat=${nextRep}`;
  return { cmds: [cmd, ...(job.cmds ?? []).slice(1)], priority: pri, added };
}

/**
 * 夜の基準を今夜は積まないか（純関数・2026-11-10 作業員8b・統括役の②）。11/08・11/09 は昼の依頼が 0本なのに、絞った問題が空＝全問の依頼が積まれ、
 *   同じ commit 96491c3 で 247問を作り直した（$8.72＋$10.08・使った依頼は 0本）。
 *   - 控えがあり、絞った問題が空（流れる依頼が無い）→ "no-jobs"（全問にしない・積まない）
 *   - 控えの commit が今の main と同じで、絞った問題が全部その控えにある → "covered"（作っても同じ物）
 *   控えが一度も無い時（hasNightly=false）は今まで通り積む（全問）。止める: EXAM_NIGHT_BASE_SKIP=off
 */
export function nightBaseSkip(o: { hasNightly: boolean; ids: readonly string[]; nightlies: ReadonlyArray<{ commit?: string; problems?: string[] }>; mainCommit: string | null }): "no-jobs" | "covered" | null {
  if (!o.hasNightly) return null;
  if (!o.ids.length) return "no-jobs";
  if (o.mainCommit && o.nightlies.some((n) => n.commit === o.mainCommit && Array.isArray(n.problems) && o.ids.every((id) => n.problems!.includes(id)))) return "covered";
  return null;
}

export function nightBaseJobDue(lastJstDay: string | null, now: Date, opts: { fromHour?: number; cwd: string; repeat?: number; only?: string[] }): { due: boolean; day: string; job: Record<string, unknown> | null } {
  const j = new Date(now.getTime() + 9 * 3_600_000);
  const day = j.toISOString().slice(0, 10), h = j.getUTCHours();
  const due = lastJstDay !== day && h >= (opts.fromHour ?? 21);
  if (!due) return { due, day, job: null };
  const label = `night-base-${day}`;
  const createdAt = now.toISOString();
  return {
    due, day, job: {
      id: `${now.getTime()}`, label, owner: "夜の基準", switch: "（夜の基準を作る）", cwd: opts.cwd, only: "", stage: "brain", repeat: 1,
      // 2026-11-06: 始めの main で最後まで作る（main が進んでも止めない）・DB の材料はその夜の日の写し
      env: { LLM_TEST_MODE: "deepseek-all", EXAM_BASELINE_IGNORE_MAIN_MOVED: "1", EXAM_DB_SNAPSHOT_DAY: new Date(now.getTime() + 5 * 3_600_000).toISOString().slice(0, 10) },
      createdAt, tries: 0, runner: "cmd", nightOnly: true, priority: 9, maxMin: 300,
      // 2026-11-07 統括役: 夜の基準の費用の上限（既定 $12・EXAM_NIGHT_BASE_CAP_USD・0 で上限なし）。届いたら作れた問題の一覧で控えを書く（brain-exam）
      ...(nightBaseCapUsd() > 0 ? { capUsd: nightBaseCapUsd() } : {}),
      cmds: [`scripts/brain-exam.ts --label=${label} --conv=auto --baseline=main --baseline-only --stage=brain --repeat=${Math.max(1, opts.repeat ?? NIGHT_BASE_REPEAT)}${opts.only?.length ? ` --only=${opts.only.join(",")}` : ""}`],
    },
  };
}

/** その日の夜の基準の依頼が、列・済み・結果のどこかに既にあるか（印のファイルが無くても二重に積まない・11/05 21:49 の落ちの後） */
export function nightBaseAlready(day: string, fileNames: readonly string[]): boolean {
  const label = `night-base-${day}`;
  return fileNames.some((f) => f.includes(label));
}

/**
 * 係の列のフォルダの .json が依頼の形か（純関数）。11/05 21:49 に夜の基準の印（{day, at}）を列に置いて、流す係が依頼と読み j.only.split で落ちた。
 *   依頼の形＝id と label が文字列・runner が知っている物か無し・brain-exam の依頼（runner 無し）は only が文字列
 */
export function isExamJobShape(x: unknown): boolean {
  if (!x || typeof x !== "object" || Array.isArray(x)) return false;
  const j = x as Record<string, unknown>;
  if (typeof j.id !== "string" || typeof j.label !== "string" || !j.label) return false;
  const r = j.runner;
  if (r != null && r !== "brain-exam" && r !== "cmd" && r !== "tsc" && r !== "tsc-remote") return false;
  if (r === "cmd") return Array.isArray(j.cmds);
  if (r == null || r === "brain-exam") return typeof j.only === "string";
  return true;
}

/** 確かめ直しの対象: 夜の基準と比べて悪化に見えた問題（確かな悪化・揺れの範囲の差の両方）。良くなった・同じは確かめない */
export function confirmTargets(cmps: Array<{ id: string; cmp: string }>): string[] {
  return cmps.filter((c) => /^worse/.test(c.cmp)).map((c) => c.id);
}

/**
 * 前を夜の基準に固定した回の確かめ直しの対象（純関数・2026-11-06 統括役）: この回で1回でも外れた問題。
 *   悪化＝前が○で今が✕＝今が全部○の問題は悪化になりえない＝確かめ直さなくても見落としは増えない。
 *   夜の基準の後の main の直しで前が○に変わった問題（夜は✕・今の main は○・依頼は✕）も、外れた問題に入るので拾える
 */
export function pinConfirmIds(rows: ReadonlyArray<{ id: string; score?: { pass?: boolean } | null; error?: string }>): string[] {
  return [...new Set(rows.filter((r) => !r.error && r.score && r.score.pass === false).map((r) => r.id))];
}

/** 比べる前の行を合わせる（純関数）: 確かめ直した問題は今の main の前、それ以外は夜の基準の前 */
export function mergePinnedBase<R extends { id: string }>(nightly: ReadonlyArray<R>, current: ReadonlyArray<R>, confirmed: ReadonlyArray<string>): R[] {
  const c = new Set(confirmed), have = new Set(current.map((r) => r.id));
  return [...nightly.filter((r) => !(c.has(r.id) && have.has(r.id))), ...current.filter((r) => c.has(r.id))];
}

/**
 * 2026-11-21 作業員H（竹内さん「試験はなぜそんなにお金がかかるのか」・統括役の OK・KB c257f9e7「前は commit ごとに1回」に戻す）:
 *   夜の基準の控え（nightly-base-<構成>.json）は夜の基準の依頼（stage=brain の構成）だけが書いていた。draft の依頼などは構成が違うので
 *   控えが見つからず、夜の間に main が進むたびに前を作り直していた（直近7日 前 $42.9＝試験の費用の半分・20以上の commit×6以上の構成）。
 *   → 前を今の main で作った依頼は、その構成の「この晩の前の commit」を控える（無い・晩より前の物なら新しく・同じ commit なら作った問題を足す）。
 *     後の依頼は decideBasePin がその commit に固定し、悪化に見えた問題だけ今の main で確かめ直す（pin confirm）。止める EXAM_BASELINE_PIN_ANY=off
 * 返す: 書く控え（書かない時は null）
 */
export function nightPinUpdate(cur: (NightlyBase & { cfg?: string; snapDay?: string }) | null, built: { commit: string; cfg: string; snapDay: string; problems: string[] }, nowMs: number, nightStart: number): (NightlyBase & { cfg: string; snapDay: string }) | null {
  if (!built.problems.length) return null;
  if (cur && cur.commit === built.commit) {
    const problems = [...new Set([...(cur.problems ?? []), ...built.problems])];
    if (problems.length === (cur.problems ?? []).length) return null;
    return { ...cur, cfg: cur.cfg ?? built.cfg, snapDay: cur.snapDay ?? built.snapDay, problems };
  }
  const curAt = cur ? Date.parse(cur.at) : NaN;
  if (cur && Number.isFinite(curAt) && curAt >= nightStart) return null; // この晩の控え（別の commit）は上書きしない＝その晩は最初の commit に固定
  return { commit: built.commit, at: new Date(nowMs).toISOString(), cfg: built.cfg, snapDay: built.snapDay, problems: [...new Set(built.problems)] };
}
