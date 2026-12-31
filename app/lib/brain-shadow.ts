// app/lib/brain-shadow.ts — 本番の会話の「影の比べ」の決まり（純関数・DB/LLM なし・2026-12-06 作業員A）
//
// 竹内さんの決め（12/06 夕・至急）: 試験の質が悪く効き目が分かっていない → 本番の会話で影の比べをして効き目を測る。
//   ・止めたままの直し（段階で読むスイッチ）を、本番の番で「動かすが使わない」。お客様に出る答え・下書きは今のまま（off）。
//     裏で on のブレインの判断を作って記録だけ（shadow_brain_runs）。返信の速さは落とさない（本番の保存の後ろ・時間切れ付き）。
//   ・毎日、off の一手・on の一手・竹内さん／スタッフが実際に打った一手（line_watch_turns の staff_aix・staff_texts）を並べ、
//     on が実際に近づいた番（closer）・遠のいた番（farther）を数える。1日の費用の上限 $3。どの直しを回すかは shadow_targets（統括役）。
//   ・竹内さんの追加: 影で on と off が違った番はそのまま試験の問題に（作業員D の入口）。影で「効きあり・悪化0」がはっきり出た直しは
//     試験を待たずに段上げの候補（決めるのは統括役の朝の段上げ）。試験は割れた直しの守りと Claude の確かめだけ。
//   ・費用を抑える: on にした時に材料が変わらない番（ブレインを呼ぶ前の材料の印に target_mark が付かない）はブレインを呼ばずに止める。
// 一手の符号は試験と同じ（返信・AIX:<action>[/<check_pattern>]・なし）。判定の数の線は shadowVerdictOf の1か所（関所と朝の1枚が同じ物を import する）

export type ShadowTarget = { switch_name: string; stage: string; priority: number; max_per_day: number; target_mark: string | null };
export type ShadowMetaLite = { action?: unknown; reply_mode?: unknown; suggested_check_pattern?: unknown; check_pattern?: unknown } | null | undefined;

/** ブレインの判断 → 一手の符号（返信・AIX:<action>[/<check_pattern>]・なし） */
export function actionCodeOf(m: ShadowMetaLite): string {
  const mode = String(m?.reply_mode ?? "").trim();
  const action = String(m?.action ?? "").trim();
  if (mode === "aix" && action) {
    const cp = String(m?.suggested_check_pattern ?? m?.check_pattern ?? "").trim();
    return `AIX:${action}${action === "property_check_result" && cp ? `/${cp}` : ""}`;
  }
  if (mode === "no_reply" || mode === "none") return "なし";
  return "返信";
}

export type StaffAixLite = { aix_type?: string | null; check_pattern?: string | null };
/** 実際の一手（line_watch_turns の staff_aix・staff_texts）→ 符号の並び（AIX は押した順・手打ちがあれば「返信」） */
export function staffActionsOf(staffAix: unknown, staffTexts: unknown): string[] {
  const out: string[] = [];
  for (const a of (Array.isArray(staffAix) ? staffAix : []) as StaffAixLite[]) {
    const t = String(a?.aix_type ?? "").trim();
    if (!t) continue;
    const cp = String(a?.check_pattern ?? "").trim();
    const code = `AIX:${t}${t === "property_check_result" && cp ? `/${cp}` : ""}`;
    if (!out.includes(code)) out.push(code);
  }
  if (Array.isArray(staffTexts) && staffTexts.length > 0 && !out.includes("返信")) out.push("返信");
  return out;
}

/** その一手が実際の一手の中にあるか（AIX は種類で当てる・物件確認した はピッカーまで両方ある時だけ比べる） */
export function hitOf(code: string, staff: ReadonlyArray<string>): boolean {
  if (!staff.length) return false;
  if (code === "返信" || code === "なし") return staff.includes(code);
  const [kind, pick] = code.split("/");
  return staff.some((s) => { const [k, p] = s.split("/"); return k === kind && (!pick || !p || pick === p); });
}

export type ShadowOutcome = "closer" | "farther" | "same" | "unknown";
/** 番1つの判定: 実際の一手が無い・申込以降は unknown。on だけ当たり＝closer・off だけ当たり＝farther・それ以外＝same */
export function outcomeOf(offCode: string, onCode: string, staff: ReadonlyArray<string>, opts: { postApply?: boolean } = {}): { outcome: ShadowOutcome; offHit: boolean | null; onHit: boolean | null } {
  if (opts.postApply || !staff.length) return { outcome: "unknown", offHit: null, onHit: null };
  const offHit = hitOf(offCode, staff), onHit = hitOf(onCode, staff);
  return { outcome: onHit && !offHit ? "closer" : offHit && !onHit ? "farther" : "same", offHit, onHit };
}

// 2026-12-25 作業員W1（台帳 #1592・統括役 12/25 4時の点検 M4/LOOP-05「影は近づいた0・遠のいた24…全部『スタッフは返信・on は AIX』の進めすぎの型」）:
//   採点1行の決まりを1か所に（scoreShadowRuns と影の数えの台本 audit-shadow-split が同じ物を使う）。
//   on を作れたかは on_reply_mode か on_action で見る。返信の判断は action が空＝on_action だけで見ると on＝返信 の行が採点の列に入らない
//   （本番 12/25: on＝返信・off＝AIX の違った行は 12/09 から 47行・直近7日 28行が一度も採点されていない＝近づいた向きが数えに出られない片寄りの根）。
//   採点の列を変えるのは SHADOW_SCORE_REPLY_ON（既定 off・brain-shadow-score-server）。前と後の数は scripts/audit-shadow-split.ts
export const SHADOW_SCORE_CLOSE_DAYS = 3;
export type ShadowCodesLite = { off_action?: string | null; off_reply_mode?: string | null; off_check_pattern?: string | null; on_action?: string | null; on_reply_mode?: string | null; on_check_pattern?: string | null };
/** on のブレインの判断が行に入ったか（返信は action が空でも reply_mode がある） */
export const shadowOnProduced = (r: ShadowCodesLite): boolean => !!(String(r.on_action ?? "").trim() || String(r.on_reply_mode ?? "").trim());
/** 採点1行: 番の窓が閉じていない（evaluated でない）・作って3日以内は待つ＝null。番が無い・3日を過ぎた行は実際の一手なし＝unknown */
export function shadowScoreOf(r: ShadowCodesLite & { created_at: string }, turn: { evaluated: boolean; staff: ReadonlyArray<string>; postApply: boolean } | null, nowMs: number): { outcome: ShadowOutcome; offHit: boolean | null; onHit: boolean | null; staff: string[] } | null {
  const old = nowMs - Date.parse(r.created_at) > SHADOW_SCORE_CLOSE_DAYS * 86_400_000;
  if (!turn?.evaluated && !old) return null;
  const staff = turn ? [...turn.staff] : [];
  const off = actionCodeOf({ action: r.off_action, reply_mode: r.off_reply_mode, check_pattern: r.off_check_pattern });
  const on = actionCodeOf({ action: r.on_action, reply_mode: r.on_reply_mode, check_pattern: r.on_check_pattern });
  return { ...outcomeOf(off, on, staff, { postApply: !!turn?.postApply }), staff };
}

// 2026-12-06 作業員A（竹内さんの決め 12/06 21時台・BRAIN_SHADOW_PROVIDER）: 行に provider（claude＝本番の Claude の off と比べる・deepseek＝off と on の両方を DeepSeek で作り直す）。
//   モデルの違いを差に混ぜないよう、数えは直しと provider の組ごと（provider の無い古い行は claude）
export type ShadowProvider = "claude" | "deepseek";
export const providerOfRow = (p: string | null | undefined): ShadowProvider => (String(p ?? "").trim().toLowerCase() === "deepseek" ? "deepseek" : "claude");
export type ShadowRunLite = { switch_name: string; differs: boolean | null; outcome: string | null; created_at: string; provider?: string | null; on_marks?: unknown };
export type ShadowVerdict = { switch_name: string; provider: ShadowProvider; n: number; differs: number; closer: number; farther: number; same: number;
  verdict: "promote" | "stop" | "split" | "few"; why: string;
  /** 2026-12-16 作業員W1（BRAIN_SHADOW_FLIP_GUARD）: off の2回が割れて効き・悪化から外した番／on の2回が割れた番（on_marks を読んだ時だけ数える） */
  flipOff?: number; flipOn?: number };
/** 数の線（直しごと・直近7日・differs かつ unknown 以外の番）。関所と朝の1枚がこの1か所を読む */
export const SHADOW_LINES = { promoteCloserMin: 3, stopFartherMin: 2, windowDays: 7 } as const;
// 2026-12-25 作業員W1（#1592）: windowDays は数えの台本が7日以外で同じ線を当てる時だけ渡す（既定は SHADOW_LINES.windowDays＝今と同じ）
export function shadowVerdictOf(rows: ReadonlyArray<ShadowRunLite>, nowMs: number = Date.now(), windowDays: number = SHADOW_LINES.windowDays): ShadowVerdict[] {
  const since = nowMs - windowDays * 86_400_000;
  const by = new Map<string, ShadowRunLite[]>();
  const keyOf = (r: ShadowRunLite) => `${r.switch_name}|${providerOfRow(r.provider)}`;
  for (const r of rows) { if (Date.parse(r.created_at) < since || SHADOW_NOT_TARGET_NAMES.has(r.switch_name)) continue; const a = by.get(keyOf(r)) ?? []; a.push(r); by.set(keyOf(r), a); }
  const out: ShadowVerdict[] = [];
  for (const [key, rs] of by) {
    const [sw, prov] = key.split("|") as [string, ShadowProvider];
    const d = rs.filter((r) => r.differs);
    const scored = d.filter((r) => r.outcome && r.outcome !== "unknown");
    const closer = scored.filter((r) => r.outcome === "closer").length, farther = scored.filter((r) => r.outcome === "farther").length, same = scored.filter((r) => r.outcome === "same").length;
    let verdict: ShadowVerdict["verdict"], why: string;
    if (closer >= SHADOW_LINES.promoteCloserMin && farther === 0) { verdict = "promote"; why = `近づいた ${closer}・遠のいた 0（段上げの候補）`; }
    else if (farther >= SHADOW_LINES.stopFartherMin && farther > closer) { verdict = "stop"; why = `遠のいた ${farther} ＞ 近づいた ${closer}（止める候補）`; }
    else if (closer + farther > 0) { verdict = "split"; why = `近づいた ${closer}・遠のいた ${farther}（割れ＝試験で守りを見る）`; }
    else { verdict = "few"; why = `比べられた番 ${scored.length}（少ない＝試験に回す）`; }
    const flipOff = rs.filter((r) => shadowMarksHas(r.on_marks, SHADOW_FLIP_OFF)).length, flipOn = rs.filter((r) => shadowMarksHas(r.on_marks, SHADOW_FLIP_ON)).length;
    out.push({ switch_name: sw, provider: prov, n: rs.length, differs: d.length, closer, farther, same, verdict, why, ...(flipOff || flipOn ? { flipOff, flipOn } : {}) });
  }
  return out.sort((a, b) => a.switch_name.localeCompare(b.switch_name) || a.provider.localeCompare(b.provider));
}

// ─── Claude の確かめ（竹内さんの決め 12/06 21時台 ④）────────────────────────────────────────────────
//   DeepSeek の影で「段上げの候補」になった直しだけ、段上げの前に Claude で1〜2回確かめる（最後の Claude の1日の上限 60 の中で・exam-conductor が数える）。
//   確かめの結果は shadow_targets.claude_check（pending＝積んだ・pass＝通った・fail＝外れた）。朝の段上げの1枚はこの答えを1行に出す
export type ClaudeCheck = "pending" | "pass" | "fail" | null;
export const CLAUDE_CONFIRM_MAX_QUESTIONS = 2;
export type ClaudeConfirmState = "none" | "wait" | "queued" | "pass" | "fail";
/** 直し1つの確かめの状態（純関数）。Claude の影（provider=claude）の段上げの候補は Claude で作った物なので確かめは要らない（none） */
export function claudeConfirmStateOf(v: Pick<ShadowVerdict, "verdict" | "provider">, check: string | null | undefined): ClaudeConfirmState {
  if (v.verdict !== "promote" || v.provider !== "deepseek") return "none";
  const c = String(check ?? "").trim().toLowerCase();
  return c === "pass" ? "pass" : c === "fail" ? "fail" : c === "pending" ? "queued" : "wait";
}
/** 確かめに使う番（違った番のうち試験の問題が作られた物・近づいた番を先に・最大2つ）。問題が無ければ空（D の入口待ち） */
export function claudeConfirmPick(rows: ReadonlyArray<{ switch_name: string; provider?: string | null; differs: boolean | null; outcome: string | null; question_id?: string | null; created_at: string }>, sw: string, max: number = CLAUDE_CONFIRM_MAX_QUESTIONS): string[] {
  const rank = (o: string | null) => (o === "closer" ? 0 : o === "same" ? 1 : o === "farther" ? 2 : 3);
  const xs = rows.filter((r) => r.switch_name === sw && providerOfRow(r.provider) === "deepseek" && r.differs && r.question_id)
    .sort((a, b) => rank(a.outcome) - rank(b.outcome) || b.created_at.localeCompare(a.created_at));
  return [...new Set(xs.map((r) => String(r.question_id)))].slice(0, Math.max(0, max));
}
/** 朝の段上げの1枚に出す1行（直し1つ・L2 が import する）。数・判定・Claude の確かめの状態 */
export function shadowMorningLine(v: ShadowVerdict, check: string | null | undefined): string {
  const st = claudeConfirmStateOf(v, check);
  const head = `- 影の比べ ${v.switch_name}（${v.provider === "deepseek" ? "DeepSeek で off と on" : "本番の Claude の off と比べ"}・7日 ${v.n}番・違った ${v.differs}・同じ ${v.same}）: ${v.why}`; // 2026-12-10 作業員D（統括役の決め）: 「同じ」の数も出す
  const tail = st === "wait" ? "・**Claude の確かめ待ち**（段上げはまだ）"
    : st === "queued" ? "・Claude の確かめを積んだ（結果待ち・段上げはまだ）"
    : st === "pass" ? "・Claude の確かめ 通過（段上げしてよい）"
    : st === "fail" ? "・Claude の確かめで外れ（段上げしない）"
    : "";
  const flip = v.flipOff || v.flipOn ? `・揺れで外した ${v.flipOff ?? 0}（off の2回が割れた番）${v.flipOn ? `・on の2回が割れた ${v.flipOn}` : ""}` : "";
  return head + flip + tail;
}

/** 今の番に回す直し（stage=on・今日の数が上限の内・priority の小さい順・同じ priority は今日の数の少ない方）。無ければ null */
export function pickShadowTarget(targets: ReadonlyArray<ShadowTarget>, todayCount: ReadonlyMap<string, number>, staged: (name: string) => boolean): ShadowTarget | null {
  const xs = targets.filter((t) => String(t.stage).trim().toLowerCase() === "on" && staged(t.switch_name) && (todayCount.get(t.switch_name) ?? 0) < Math.max(0, t.max_per_day));
  xs.sort((a, b) => a.priority - b.priority || (todayCount.get(a.switch_name) ?? 0) - (todayCount.get(b.switch_name) ?? 0));
  return xs[0] ?? null;
}

/** 費用の関所（純関数）: 今日の影の費用が上限を超えたら止める */
export function shadowBudgetStop(todayUsd: number, env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  const cap = Number(env.BRAIN_SHADOW_DAILY_USD ?? "") || 3;
  return todayUsd >= cap;
}

// ─── 2026-12-09 作業員D（統括役の承認「下見で候補をまとめて on にし、印の出た対象から選ぶ」・BRAIN_SHADOW_MULTI_PREFLIGHT 既定 off）───
//   今までは番ごとに対象を1つ選んでから下見をし、その対象の印が出なければ番ごと捨てていた（対象が1つだと影がほとんど回らない）。
//   on の時は、回してよい候補（stage on・この会話で段が off・今日の上限の内）を全部 on にして1回だけ下見し、印の出た候補から1つ選ぶ。
//   ②（ブレインまで回す）は選んだ1つだけ on にする（ほかの候補は今のまま）＝比べの意味は今までと同じ。
//   ⚠ 候補を全部 on にした下見の印なので、他の候補と組み合わさって初めて出る印は ② で出ないことがある（その番は on と off が同じに出るだけ・費用は ② の1回分）。
//   印の出た候補が無い番は、どの対象の数にも入れず SHADOW_NO_MARK_NAME の行で下見の費用だけ残す（対象の1日の上限を空の番で使わない）。
export const SHADOW_NO_MARK_NAME = "SHADOW_PREFLIGHT_NO_MARK";
// 2026-12-16 作業員W3（統括役の頼み「SHADOW_PREFLIGHT_NO_MARK は7日で91回すべて error」）: 91回は全部 DeepSeek の影の門の「回さない」
//   （ds_skip: 申込の書類・個人の値の通がある＝申込フォームの欄 59・生年月日 17・申込書 15）。multi の時は行の名前を下見の前に
//   SHADOW_NO_MARK_NAME にしてから門で止めるので、「下見の印が無い」の行が全部 error に見えていた（下見まで行っていない）。
//   SHADOW_DS_SKIP_LABEL（既定 off）の時、門で回さなかった行の名前を SHADOW_DS_SKIP_NAME に分ける（数えから外すのは SHADOW_NO_MARK_NAME と同じ）
export const SHADOW_DS_SKIP_NAME = "SHADOW_DS_SKIP";
/** 対象の数え・候補から外す行の名前（下見の印なし・門で回さない） */
export const SHADOW_NOT_TARGET_NAMES: ReadonlySet<string> = new Set([SHADOW_NO_MARK_NAME, SHADOW_DS_SKIP_NAME]);
/** 門で回さなかった行の名前（純関数）: multi で切り替えが on の時だけ分ける。ほかは今の名前のまま */
export function shadowSkipRowName(current: string, o: { multi: boolean; on: boolean }): string {
  return o.multi && o.on && current === SHADOW_NO_MARK_NAME ? SHADOW_DS_SKIP_NAME : current;
}
/** 回してよい候補（stage=on・段が off・今日の数が上限の内）。並びは pickShadowTarget と同じ（priority の小さい順・今日の数の少ない順） */
export function shadowCandidates(targets: ReadonlyArray<ShadowTarget>, todayCount: ReadonlyMap<string, number>, staged: (name: string) => boolean): ShadowTarget[] {
  const xs = targets.filter((t) => !SHADOW_NOT_TARGET_NAMES.has(t.switch_name) && String(t.stage).trim().toLowerCase() === "on" && staged(t.switch_name) && (todayCount.get(t.switch_name) ?? 0) < Math.max(0, t.max_per_day));
  return xs.sort((a, b) => a.priority - b.priority || (todayCount.get(a.switch_name) ?? 0) - (todayCount.get(b.switch_name) ?? 0));
}
/** その候補の印が下見に出たか（target_mark が無い候補は印が1つでもあれば出た扱い＝今までと同じ） */
export const shadowMarkedFor = (t: Pick<ShadowTarget, "target_mark">, marks: ReadonlyArray<string>): boolean => (t.target_mark ? marks.includes(t.target_mark) : marks.length > 0);
/** 下見の印から回す1つを選ぶ（候補の並びのまま・印の出た最初の物）。無ければ null */
export function pickShadowTargetByMarks(candidates: ReadonlyArray<ShadowTarget>, marks: ReadonlyArray<string>): ShadowTarget | null {
  return candidates.find((t) => shadowMarkedFor(t, marks)) ?? null;
}
// 2026-12-10 作業員D（竹内さん「deepseek で大量に」・統括役の決め）: 1つの番で影を2〜3の対象に回す（BRAIN_SHADOW_MULTI_TARGET・段階で読む・既定 off）。
//   1番の対象を1つにしていると、1日のお客様の番（30〜50）で頭打ちになる。off の判断は対象に関係なく同じ（ほかの候補は今のまま）なので、
//   DeepSeek の影は off を1回だけ作り、on を対象ごとに作る（1対象足すごとにブレイン1回）。選び方は pickShadowTargetByMarks と同じ並び（印の当たる物を先に）。
export const SHADOW_PER_TURN_MAX = 3;
/** 下見の印から回す対象を最大 max 個選ぶ（候補の並びのまま・印の出た物だけ）。target_mark のある候補を先に（印の名前の無い候補は「印が1つでもあれば」なので後ろ） */
export function pickShadowTargetsByMarks(candidates: ReadonlyArray<ShadowTarget>, marks: ReadonlyArray<string>, max: number = SHADOW_PER_TURN_MAX): ShadowTarget[] {
  const hit = candidates.filter((t) => shadowMarkedFor(t, marks));
  const named = hit.filter((t) => !!t.target_mark), loose = hit.filter((t) => !t.target_mark);
  return [...named, ...loose].slice(0, Math.max(1, Math.floor(max)));
}

// ─── 2026-12-24 作業員W1（統括役の頼み「影の比べの対象 53本のうち 30本が一度も回らない穴」・既定 off）─────────────────────────────
//   本番 30日の数え（shadow_targets の on 53・shadow_brain_runs）: 0回の30本は ①本番で既に all（12・候補から外れる＝表の行が古い）②印の名前の無い優先3（15・
//   1番の枠3つを優先2の印のある対象が埋めるので順番が来ない）③印が LLM の後に付く（BRAIN_DEMOTE_SIGNAL_DATE_WISH_S3 の date_wish_s3_fired・下見は LLM の前で止まる）
//   ④読む所が表を直に読む（ACK_SOFT_NEXT＝rollout.stageOnNow・影の上書きが見えない）⑤印が30日で0（d1103_n17）。ここは③と②の部品（④は switch-stage と rollout の口）。
/** SHADOW_MARKS_FROM_OFF（③）: 当てる印に、この番の本番の off の判断の印（meta.material_marks の 0 より大きい物）を下見の印の後ろに足す（重ねない）。
 *  LLM の後に付く印（date_wish_s3_fired・answerable_direct_fired 等は on／off どちらでも付く＝本番の off の記録にある）も当て先に届く */
export const SHADOW_OFF_PREFIX = "off:";
export function shadowMatchMarks(preMarks: ReadonlyArray<string>, prodOffMeta: unknown): string[] {
  const mm = (prodOffMeta as { material_marks?: unknown } | null | undefined)?.material_marks;
  if (!mm || typeof mm !== "object") return [...preMarks];
  const add = Object.keys(mm).filter((k) => Number((mm as Record<string, unknown>)[k] ?? 0) > 0 && !preMarks.includes(k)).sort();
  return [...preMarks, ...add];
}
/** on_marks に残す形: 下見の印＋本番の off からだけ足した印は off:<印>（どちらで当たったかを朝の数えで分ける） */
export const shadowRowMarksOf = (preMarks: ReadonlyArray<string>, hitMarks: ReadonlyArray<string>): string[] => [...preMarks, ...hitMarks.filter((k) => !preMarks.includes(k)).map((k) => `${SHADOW_OFF_PREFIX}${k}`)];
/** SHADOW_STARVED_SLOT（②）: 上の並びで選んだ対象（picked）の外の当たりの候補から、直近7日の回数（recent）が一番少ない1つを選ぶ（同じ数なら候補の並び＝優先→今日の数）。
 *  呼ぶ側は足す対象の後ろに1つ足す（枠を1つ増やす・取り替えない＝今回っている対象の数は減らさない）。1日の上限の見積もりは足した後で当てる（後ろから削る＝この1つが先に外れる） */
export function pickStarvedExtra(candidates: ReadonlyArray<ShadowTarget>, marks: ReadonlyArray<string>, picked: ReadonlyArray<Pick<ShadowTarget, "switch_name">>, recent: ReadonlyMap<string, number>): ShadowTarget | null {
  const used = new Set(picked.map((t) => t.switch_name));
  let best: ShadowTarget | null = null;
  for (const t of candidates) {
    if (used.has(t.switch_name) || !shadowMarkedFor(t, marks)) continue;
    if (!best || (recent.get(t.switch_name) ?? 0) < (recent.get(best.switch_name) ?? 0)) best = t;
  }
  return best;
}

// ─── 2026-12-09 作業員D（統括役の決め・DDL なし）: ②の出口の印を on_marks に足す ──────────────────────────────
//   on_marks（jsonb・読む所は無い）は下見の印の並び。②まで回した番だけ、後ろに「out:<印>」（on の判断の material_marks）と
//   「cct_off:<値>」「cct_on:<値>」（condition_change_type・無ければ null）を足す。BRAIN_COND_OBJECT_SOURCE のように
//   一手の符号が変わりにくい直しで、消した（off に値・on が null）／消さなかったを朝の数えで読めるようにする（作業員F の頼み）。
export const SHADOW_OUT_PREFIX = "out:";
type MetaWithMarks = { material_marks?: unknown; condition_change_type?: unknown } | null | undefined;
export function shadowOutMarksOf(preMarks: ReadonlyArray<string>, onMeta: MetaWithMarks, offMeta: MetaWithMarks): string[] {
  const mm = (onMeta?.material_marks && typeof onMeta.material_marks === "object" ? onMeta.material_marks : {}) as Record<string, unknown>;
  const out = Object.keys(mm).filter((k) => Number(mm[k] ?? 0) > 0).sort().map((k) => `${SHADOW_OUT_PREFIX}${k}`);
  const cct = (m: MetaWithMarks) => { const v = String(m?.condition_change_type ?? "").trim(); return v || "null"; };
  return [...preMarks, ...out, `cct_off:${cct(offMeta)}`, `cct_on:${cct(onMeta)}`];
}

// ─── 2026-12-16 作業員W1（統括役の頼み・W3 の調べ・BRAIN_SHADOW_FLIP_GUARD 既定 off）: 境目で揺れる番を効き・悪化の数から外す ───────────
//   W3 の調べ: multi の形は1つの番で DeepSeek の off を1回だけ作って全対象の on と比べるので、off が1回揺れると全対象に「遠のいた」が付く。
//   返信か AIX かの境目は同じ入力でも回ごとに答えが変わる（7日 same 35・farther 11・unknown 36・af78236a 12/11 00:06 の番が例）。
//   on の時（DeepSeek の影だけ）: off も on も同じ番で2回ずつ回す。off の2回の一手の符号が割れた番は「境目で揺れる」として
//   differs を null にする（shadowVerdictOf も関所・夜の鎖・細分化の葉も differs で数えるので、読む所を直さずに全部から外れる）＋ on_marks に印 flip:off。
//   on の2回が割れた番は印 flip:on だけ（効きの数には残す・on 側の揺れは直しの性質かもしれないので数だけ出す）。
//   費用: 1番で 下見1＋off2＋on2＋足す対象ごとに on2。1日 $3 の上限はそのまま・足す対象は最大 SHADOW_FLIP_PER_TURN_MAX(2) まで（今の3から絞る）。DDL なし（on_marks の印）
export const SHADOW_FLIP_OFF = "flip:off";
export const SHADOW_FLIP_ON = "flip:on";
export const SHADOW_FLIP_PER_TURN_MAX = 2;
export function shadowMarksHas(onMarks: unknown, mark: string): boolean {
  return Array.isArray(onMarks) && onMarks.some((m) => m === mark);
}
/** 2回ずつの一手の符号から割れを読む（純関数）。2回目が無い（null）時は割れない扱い */
export function shadowFlipOf(off: readonly [string, string | null], on: readonly [string, string | null]): { offSplit: boolean; onSplit: boolean; marks: string[] } {
  const offSplit = off[1] !== null && off[0] !== off[1], onSplit = on[1] !== null && on[0] !== on[1];
  return { offSplit, onSplit, marks: [...(offSplit ? [SHADOW_FLIP_OFF] : []), ...(onSplit ? [SHADOW_FLIP_ON] : [])] };
}
/** off と on が違ったか（off が割れた番は null＝比べない） */
export const shadowDiffersOf = (offCode: string, onCode: string, offSplit: boolean): boolean | null => (offSplit ? null : offCode !== onCode);
/** 1日の上限の見積もり: 下見の額の何倍か（今の形＝下見1＋off1＋on1＋足す対象 / 揺れの守り＝下見1＋off2＋on2＋足す対象ごとに2） */
export const shadowRunsPerTurn = (extras: number, flip: boolean): number => (flip ? 5 + 2 * extras : 3 + extras);
