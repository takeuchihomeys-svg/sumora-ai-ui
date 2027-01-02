// scripts/lib/exam-frozen-input.ts — 試験の入力を決まった形にする（時計を問題ごとに固定・本番 DB の育つ材料を夜の写しに固定）
//
// 2026-11-05 作業員8（統括役の了承の 1・竹内さんの決まり「試験の質と費用の改善は聞かずに直す」の範囲・弱い所 314）:
//   録音の brain_full 1,431組で入力が同じは 24組。違いの出所は台帳（直した: fe0f621d）・時計 739・本番 DB の材料 694 だった。
//   ① 時計: 走らせた日の「今日」（曜日）が入る＝水曜と木曜で入力が変わる。→ 仮の今＝元の番の時刻を7日の倍数だけ進めた、今に一番近い過去の時刻。
//      曜日と時刻（夜の番は夜）は元の番と同じ・1週間は同じ値＝入力が毎日変わらない（日付は録音の鍵で伏せている）。
//   ② 本番 DB の育つ材料（返信例・ナレッジ・決まり・統計・RAG）: 学習の cron（JST 3:23）で毎日変わる。→ 試験の中だけ、その日（JST 4:00 区切り）に
//      最初に読んだ答えを置き場に控え、同じ日の同じ問い合わせはそれを返す（夜の基準と昼の依頼が同じ材料を見る）。会話ごとの行（テスト用の会話・条件の行の id を含む問い合わせ）は控えない。
//   止める: EXAM_FROZEN_CLOCK=off・EXAM_DB_SNAPSHOT=off
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { maskPII } from "../../app/lib/pii-mask";

const DAY = 86_400_000, WEEK = 7 * DAY;

// ─── ① 時計 ───────────────────────────────────────────────────────────
/**
 * 仮の今（純関数）: 元の番の時刻 atMs を 7日の倍数だけ進めて、realNowMs 以下で一番近い時刻。
 *   返す shiftDays は場面の文の日付のずらし（7の倍数＝曜日の言い方はそのまま）。atMs が未来なら 0。
 */
export function frozenSceneNow(atMs: number, realNowMs: number): { nowMs: number; shiftDays: number } {
  if (!Number.isFinite(atMs) || !Number.isFinite(realNowMs) || atMs >= realNowMs) return { nowMs: atMs, shiftDays: 0 };
  const k = Math.floor((realNowMs - atMs) / WEEK);
  return { nowMs: atMs + k * WEEK, shiftDays: k * 7 };
}

export const frozenClockOn = (env: Record<string, string | undefined> = process.env) => String(env.EXAM_FROZEN_CLOCK ?? "").trim().toLowerCase() !== "off";
/** 2026-11-30 作業員L（q353・昼と夜で答えが変わる揺れの元）: 写しの使い回しと YUMA のレーンでも時計を固定する（旧は既定 off・比べてから決める）
 *  2026-12-27 統括役（台帳 #1944・#886・KB b98346b5）: 既定 on（=off で止まる）。12/09 に上書きの表（rollout_overrides）で all にしたが、この名前は
 *   スイッチの名簿に無く、ここは env しか読まない＝決めが試験に一度も届いていなかった。写しの使い回し（EXAM_REUSE_FIXTURE）が既定 on なので、
 *   既定の試験は時計を固定せず「回した時刻の今」を見ていた（例 q732: 元の番は水曜 16:43 なのに「今は営業時間外・次に開くのは（月）」を見せ、
 *   28分あけた2回で「約16時間後→15時間後」とずれて録音の答えが当たらなかった）。表の 282行のうち届いていなかったのはこの1行だけ（12/27 の数え）。 */
export const frozenClockAllOn = (env: Record<string, string | undefined> = process.env) => String(env.EXAM_FROZEN_CLOCK_ALL ?? "").trim().toLowerCase() !== "off";
/** 2026-11-25 作業員A（#683）: ブレインを呼ぶ直前に時計を「仮の今＋3分」に合わせ直す（既定 on・=off で止まる）。最後の通は仮の今＋2分まで */
export const examClockAnchorOn = (env: Record<string, string | undefined> = process.env) => String(env.EXAM_CLOCK_ANCHOR ?? "").trim().toLowerCase() !== "off";
export const CLOCK_ANCHOR_LAG_MS = 3 * 60_000;
export const dbSnapshotOn = (env: Record<string, string | undefined> = process.env) => String(env.EXAM_DB_SNAPSHOT ?? "").trim().toLowerCase() !== "off";

// ─── ② 本番 DB の育つ材料の夜の写し ─────────────────────────────────────────
/** 学習で育つ材料の表（会話ごとの表は入れない）。brain-core・reply-context が読む物（11/05 の grep） */
export const SNAPSHOT_TABLES: ReadonlySet<string> = new Set([
  "ai_reply_examples", "ai_reply_knowledge", "ai_prompt_rules", "trigger_action_rules", "aix_transition_stats", "winning_pattern_logs",
  "next_action_logs", "brain_manuals", "brain_weaknesses", "brain_unknowns", "brain_aix_feedback", "aix_action_attribution", "line_watch_turns",
  "system_design_thinking", "winning_patterns",
]);
export const SNAPSHOT_RPCS: ReadonlySet<string> = new Set(["match_winning_patterns", "match_templates", "match_reply_knowledge", "match_design_knowledge"]);

// ─── ③ 鍵が要る読み（近い竹内さんの番）── 2026-11-07 統括役の決め B（作業員9・作業員4）────────────────
//   試験は公開キーで動くので、近い竹内さんの番の読み（RLS・サーバーの鍵だけ）は 42501／空になる。DDL も anon への許可も足さない。
//   試験の中ではこの読みを「頼み」として置き場の pending に残すだけ（公開キーの答えは控えない）。夜に鍵のある env の小さな台本
//   （scripts/exam-near-resolve.ts --env-file=<鍵のある env>）が頼みを鍵で読み、決めた欄だけに絞って同じ鍵の控えに書く＝次の試験は控えを返す。
//   残す欄は近い番の id・場面・重点・距離・時刻・竹内さんの一手（AIX の種類と道）・keep の真偽だけ。本文・要約（situation・text）は残さない
export const KEYED_RPCS: ReadonlySet<string> = new Set(["match_conductor_focus", "match_conductor_turns"]);
export const KEYED_TABLES: ReadonlySet<string> = new Set(["takeuchi_compose_examples", "conductor_turn_vectors"]);
/** 鍵の要る読みか（純関数） */
export function keyedTarget(url: string, method: string): string | null {
  let u: URL; try { u = new URL(url); } catch { return null; }
  const m = u.pathname.match(/\/rest\/v1\/(rpc\/)?([a-z_]+)$/);
  if (!m) return null;
  const meth = (method || "GET").toUpperCase();
  if (m[1]) return meth === "POST" && KEYED_RPCS.has(m[2]) ? m[2] : null;
  return meth === "GET" && KEYED_TABLES.has(m[2]) ? m[2] : null;
}
export type ProblemTurn = { conv: string; at: string };
/**
 * 近い番の読みから答えの番を外す（純関数・2026-11-10 作業員4 の見つけ）。
 *   試験の時計は元の番の時刻を7日の倍数だけ進める（frozenSceneNow）＝本番の p_before（今の番の時刻）が未来になり、p_exclude_conv は借りた YUMA の会話。
 *   そのままだと match_conductor_focus／turns が、問題の元の会話の竹内さんの答えの番そのもの（距離 0.00〜0.02）を近い番に返していた
 *   （11/06・11/07 の控えの近い番の読み 317本のうち、一番近い番が距離 0.01 未満が 30本以上・q371 の元の番 11/03 10:35 が 0.001）
 *   ＝入口の意見・重点の近い番を使う試験が、答えを見ていた。
 *   本番と同じにする: p_exclude_conv を元の会話に、p_before を元の番の時刻（今の値がそれより後なら）に置き換える。他の読み・形の分からない body はそのまま
 */
export function leakSafeKeyedBody(name: string, body: string, turn: ProblemTurn | null): string {
  if (!turn?.conv || !turn.at || !(name === "match_conductor_focus" || name === "match_conductor_turns")) return body;
  let b: Record<string, unknown>;
  try { b = JSON.parse(body) as Record<string, unknown>; } catch { return body; }
  if (!b || typeof b !== "object" || Array.isArray(b)) return body;
  const out: Record<string, unknown> = { ...b, p_exclude_conv: turn.conv };
  if ("p_before" in b) {
    const cur = Date.parse(String(b.p_before ?? "")), orig = Date.parse(turn.at);
    if (Number.isFinite(orig) && (!Number.isFinite(cur) || cur > orig)) out.p_before = turn.at;
  }
  return JSON.stringify(out);
}
/** 鍵の要る読みの鍵（純関数）: 借りたテスト用の会話・条件の行の id は伏せる（レーンが違っても同じ問い合わせは同じ鍵） */
export function keyedKey(url: string, method: string, body: string, excludeIds: readonly string[], hint?: string | null): string {
  const hide = (s: string) => excludeIds.filter(Boolean).reduce((t, id) => t.split(id).join("<x>"), s);
  // 2026-11-07 作業員4の見つけ（nop2-on で控えに当たらず全部 null）: 近い番の RPC の query_embedding は状況の文から作る＝文に「今」からの経過が入り、
  //   回ごと・時刻ごとに埋め込みが変わる。p_before も本当の今。試験の問題（hint＝今の問題 id）があれば、埋め込みと p_before を鍵から外し問題で鍵にする
  //   （同じ問題の同じ番は同じ控え・回が違っても同じ）。問題が分からない時は今まで通り body 丸ごと
  if (hint) {
    try {
      const b = JSON.parse(body) as Record<string, unknown>;
      if (b && typeof b === "object" && "query_embedding" in b) {
        const { query_embedding: _e, p_before: _p, ...rest } = b; void _e; void _p;
        return snapshotKey(hide(url), method, JSON.stringify({ problem: hint, ...rest }));
      }
    } catch { /* 読めない body は丸ごと */ }
  }
  return snapshotKey(hide(url), method, hide(body));
}
/**
 * 2026-12-09 作業員L2代目（統括役 13:12 ②・movein-p1 で q097・q150 の match_conductor_focus が12回控えられず）:
 *   上の問題 id の鍵は body を伏せない＝p_exclude_pc（借りたレーンの条件の行 id）が鍵に入り、同じ問題でもレーンごとに別の鍵になっていた
 *   （probe は q097 を YUMA4・本番の前は YUMA2 で解く→probe の後の解き直しで書いた控えに当たらない。手元で控えの名前を逆算して確かめた: q097 は YUMA2/YUMA4 の2つ・q150 は 3つ）。
 *   EXAM_KEYED_LANE_FREE=on（既定 off）: 問題の鍵でも伏せる（レーンに依らない鍵）。今までの控え（レーンごとの鍵）は候補の後ろに並べて読む（作り直さない）
 * 2026-12-25 作業員W2（台帳 #1698 ②・KB c0d680dc・統括役 12/25 03時の頼みの私の要約: 近い番の鍵はレーンに依らない形を既定に・解きも読みも今までのレーンごとの名前を読めること）:
 *   rt-main-1224 をやり直す時、問題は空いたレーンが取るので、前と別のレーンに乗った問題は前の控えに当たらなかった（統括役が頼みごとにもう片方のレーン YUMA2⇔YUMA3 の頼みを 75本足して救った）。
 *   → 既定 on（止める EXAM_KEYED_LANE_FREE=off）。読みは候補 [レーンに依らない鍵, 今のレーンの鍵, 他のレーンの鍵…] の順＝今までのレーンごとの控えも当たる（捨てない）。
 *   頼みの名前は先頭（レーンに依らない鍵）＝解き（exam-near-resolve）は頼みの名前のまま控えを書く＝次はどのレーンでも当たる。今までの名前の頼みはその名前で解く＝候補で読める
 */
export function keyedLaneFreeOn(env: Record<string, string | undefined> = process.env): boolean {
  return (env.EXAM_KEYED_LANE_FREE ?? "").trim().toLowerCase() !== "off";
}
/**
 * 2027-01-02 統括役（台帳 #1698 (B)・#2296・KB a8d62af4・竹内さん 01/02「こんなに消えてしまう原因とかもさ、ちゃんと考えて、ちゃんともう土台強化してさ、切れることないようにするのが理想やね」）:
 *   なぜ: 鍵が要る読みの控えは写しの日のフォルダだけを読んでいた。下ごしらえ（LLM なし）の通らない読み（ブレインの後の書き手の道の近い番・書き方の手本）は、
 *     本番の回で初めて頼みができて回の後に解ける＝その晩は材料が欠けて比べられない（12/30 の晩: 下ごしらえは 65問で近い番 260・番の形 124/254 の頼みを作って全部解けたが
 *     手本は 0・本番の回で main 14問・全部 on 15問が欠けて材料の 27問が消えた）。次の晩は新しい日のフォルダ＝同じ場所でまた欠ける（持ち越し #2297 で測り直しても直らない形）。
 *   直し: 今日の控えが無い時だけ、前の日（新しい日から・既定 7日まで）の同じ鍵の控えを読む。鍵は問題×引数（埋め込みと p_before を外す・keyedKey）＝日をまたいでも同じ読み。
 *     p_before は元の番（leakSafeKeyedBody）＝前の日の控えにも元の番より後の番は入らない。今日の控えが無い時だけ読む＝同じ晩の両方の脚は同じファイルを読む（公平）。
 *     どの日にも無い時は今まで通り今日のフォルダに頼みを残す（最初の晩は欠けて持ち越し・次の晩はこの控えに当たる）。
 *   止める: EXAM_KEYED_PREV_DAYS=0／off（今日だけ＝今まで通り）。数は SnapshotStats.hitPrevDay（brain-exam の写しの1行）
 */
export const KEYED_PREV_DAYS_DEFAULT = 7;
export function keyedPrevDaysOf(env: Record<string, string | undefined> = process.env): number {
  const v = String(env.EXAM_KEYED_PREV_DAYS ?? "").trim().toLowerCase();
  if (v === "") return KEYED_PREV_DAYS_DEFAULT;
  if (v === "off") return 0;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.min(30, Math.floor(n)) : KEYED_PREV_DAYS_DEFAULT;
}
/** 鍵が要る読みで読む日の順（純関数）: [今日, 前の日, …, prev 日前]。日が読めない・prev が 0 以下なら [今日] だけ */
export function keyedLookupDays(day: string, prev: number): string[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !(prev > 0)) return [day];
  const t = Date.parse(`${day}T00:00:00Z`);
  if (!Number.isFinite(t) || new Date(t).toISOString().slice(0, 10) !== day) return [day];
  const out = [day];
  for (let i = 1; i <= prev; i++) out.push(new Date(t - i * 86_400_000).toISOString().slice(0, 10));
  return out;
}
/** 読む鍵の候補（純関数）: [レーンに依らない鍵, 今のレーンの鍵, 他のレーンの鍵…]。頼みのファイル名は先頭（問題が無い時は今まで通りの1つ） */
export function keyedKeyCandidates(url: string, method: string, body: string, excludeIds: readonly string[], hint?: string | null): string[] {
  const legacy = keyedKey(url, method, body, excludeIds, hint);
  if (!hint) return [legacy];
  let b: Record<string, unknown> | null = null;
  try { b = JSON.parse(body) as Record<string, unknown>; } catch { return [legacy]; }
  if (!b || typeof b !== "object" || !("query_embedding" in b)) return [legacy];
  const ids = excludeIds.filter(Boolean);
  const hide = (s: string) => ids.reduce((t, id) => t.split(id).join("<x>"), s);
  const { query_embedding: _e, p_before: _p, ...rest } = b; void _e; void _p;
  const hiddenBody = hide(JSON.stringify({ problem: hint, ...rest }));
  const free = snapshotKey(hide(url), method, hiddenBody);
  const out = [free, legacy];
  if (hiddenBody.includes("<x>")) for (const id of ids) out.push(snapshotKey(hide(url), method, hiddenBody.split("<x>").join(id)));
  return [...new Set(out)];
}
/**
 * 2026-12-30 作業員W1（台帳 #2003 L2 の3段目・統括役 12/30 20時台の答え「later を残してよいです」の条件 1）: 近い番の次の駅の札の控えの形（純関数）。
 *   [{ n, d }] だけ・3つまで（turn-backplan の laterStationsOf の max と同じ）。n は駅の id か end:id（/^(end:)?[a-z_]{1,40}$/）・d は有限で 0 以上の数・br などほかの欄は残さない。
 *   形に合わない札が出たらそこで止める（後ろの札を前に詰めない＝1つ目の札がずれて別の駅が頭にならない）
 */
export const KEYED_LATER_MAX = 3;
const KEYED_LATER_N = /^(end:)?[a-z_]{1,40}$/;
export function keyedLaterOf(v: unknown): Array<{ n: string; d: number }> {
  if (!Array.isArray(v)) return [];
  const out: Array<{ n: string; d: number }> = [];
  for (const e of v) {
    if (out.length >= KEYED_LATER_MAX) break;
    const x = (e ?? {}) as Record<string, unknown>;
    if (typeof x.n !== "string" || !KEYED_LATER_N.test(x.n) || typeof x.d !== "number" || !Number.isFinite(x.d) || x.d < 0) break;
    out.push({ n: x.n, d: x.d });
  }
  return out;
}
/**
 * 2026-12-30 作業員W1（同じ答えの条件 3・型 T14＝試験で後から分かった答えを混ぜない）: 近い番の列の控えを返す時、次の駅の札のうち
 *   今の問題の元の番の時刻（problemTurn の at＝本番の今の番のお客様の発言の時刻）より後に分かった物を切る（純関数）。札の時刻＝その行の turn_at＋d 日。
 *   試験は時計と会話の時刻を7日の倍数だけ進める（frozenSceneNow）ので、入口の意見の数える番の時刻（進めた時刻）では切れない（近い番の時刻は元のまま）
 *   ＝ここで元の番の時刻で切る＝本番のその時点と同じ見え方。later の無い控えは1字も変えない（同じ文字列を返す）。
 *   時刻の読めない行・元の番の分からない問題は札を全部切る（混ぜない側に倒す）。札は時刻の順なので、切った札より後ろも切る
 */
export function keyedLaterCutBody(body: string, beforeIso: string | null | undefined): string {
  let rows: unknown; try { rows = JSON.parse(body); } catch { return body; }
  const hasLater = (r: unknown): r is Record<string, unknown> => !!r && typeof r === "object" && !Array.isArray(r) && "later" in (r as object);
  if (!Array.isArray(rows) || !rows.some(hasLater)) return body;
  const before = typeof beforeIso === "string" ? Date.parse(beforeIso) : Number.NaN;
  return JSON.stringify(rows.map((r) => {
    if (!hasLater(r)) return r;
    const at = typeof r.turn_at === "string" ? Date.parse(r.turn_at) : Number.NaN;
    const kept: Array<{ n: string; d: number }> = [];
    for (const e of keyedLaterOf(r.later)) { if (!(Number.isFinite(at) && Number.isFinite(before) && at + e.d * DAY < before)) break; kept.push(e); }
    return { ...r, later: kept };
  }));
}
/** 控えに残す欄だけにする（純関数）。分からない形は空の配列（本文を残さない側に倒す） */
/**
 * situations: 2026-11-07 統括役の決め（作業員4・KB e786394e）: 一番近い番だけ、要約（situation の「お客様:」の部分・伏せた60字）を残してよい。
 *   入れるかは夜の台本が決める（PII の伏せ・申込の書類以降の番は入れない）。ここでは渡された番の要約だけを残す
 */
export function reduceKeyedBody(name: string, text: string, situations: Readonly<Record<string, string>> = {}): string {
  let rows: unknown; try { rows = JSON.parse(text); } catch { return "[]"; }
  if (!Array.isArray(rows)) return "[]";
  const pick = (r: Record<string, unknown>): Record<string, unknown> => {
    const a = (r.actual ?? null) as Record<string, unknown> | null;
    // picker はボタンの細目の名前（available・mgmt_equipment 等の決まった名前）＝本文ではない
    const act = a ? { aix: a.aix ?? null, route: a.route ?? null, shape: a.shape ?? null, picker: typeof a.picker === "string" && /^[a-z_]{1,40}$/.test(a.picker) ? a.picker : null } : null;
    if (name === "match_conductor_focus" || name === "match_conductor_turns") return { source_key: r.source_key ?? null, scene: r.scene ?? null, focus: r.focus ?? null, distance: r.distance ?? null, turn_at: r.turn_at ?? null, actual: act };
    if (name === "takeuchi_compose_examples") return { message_id: r.message_id ?? null, keep: r.keep === true ? true : r.keep === false ? false : null };
    // 2026-12-28 作業員W2（#1890 地図の鍵）: 駅・細かい状態（route_node・route_substate）は決まった id だけ残す（本文ではない）。読みに無い欄は足さない＝今の控えは1字も変わらない
    // 2026-12-30 作業員W1（#2003 L2 の3段目・統括役 20時台の答えの条件 2）: 次の駅の札（later）も同じ扱い＝読みの行に later がある時だけ keyedLaterOf の形で足す
    const idOf = (v: unknown) => (typeof v === "string" && /^[a-z_]{1,40}$/.test(v) ? v : null);
    if (name === "conductor_turn_vectors") { const k = String(r.source_key ?? ""); return { source_key: r.source_key ?? null, turn_at: r.turn_at ?? null, ...(act ? { actual: act } : {}), ...("route_node" in r ? { route_node: idOf(r.route_node) } : {}), ...("route_substate" in r ? { route_substate: idOf(r.route_substate) } : {}), ...("later" in r ? { later: keyedLaterOf(r.later) } : {}), situation: k && situations[k] ? situations[k] : null }; }
    return {};
  };
  return JSON.stringify(rows.map((r) => pick((r ?? {}) as Record<string, unknown>)));
}

/**
 * 一番近い番の要約（2026-11-07 統括役の決め・作業員4）: ① situation の「お客様:」の行を60字まで ② PII の伏せ（maskPII）を通す
 *   ③ 申込の書類以降の番は入れない（afterCutoff・loadDeepseekCutoff と同じ線・線が読めない時も入れない）
 */
export function nearestSummaryOf(situation: string | null | undefined): string | null {
  const s = String(situation ?? "");
  const i = s.indexOf("お客様:");
  if (i < 0) return null;
  const body = s.slice(i + 4).split("\n")[0].trim();
  const out = maskPII(body).slice(0, 60).trim();
  return out || null;
}
/** その番が申込の書類以降か（null＝線が読めない→以降とみる・NO_CUTOFF（数）＝申込の記録なし→以前） */
export function afterCutoff(turnAt: string, cutoff: string | number | null): boolean {
  if (cutoff === null) return true;
  if (typeof cutoff === "number") return false;
  return Date.parse(turnAt) >= Date.parse(cutoff);
}

/** 写しの日（JST 4:00 で区切る＝学習の cron 3:23 の後）。"YYYY-MM-DD" */
export function snapshotDay(realNowMs: number): string {
  return new Date(realNowMs + 9 * 3_600_000 - 4 * 3_600_000).toISOString().slice(0, 10);
}

/** 控えてよい問い合わせか（純関数）: GET の表か POST の rpc で、会話ごとの id（excludeIds）を含まない */
export function snapshotTarget(url: string, method: string, body: string, excludeIds: readonly string[]): string | null {
  let u: URL; try { u = new URL(url); } catch { return null; }
  const m = u.pathname.match(/\/rest\/v1\/(rpc\/)?([a-z_]+)$/);
  if (!m) return null;
  const isRpc = !!m[1], name = m[2];
  const meth = (method || "GET").toUpperCase();
  if (isRpc ? meth !== "POST" || !SNAPSHOT_RPCS.has(name) : meth !== "GET" || !SNAPSHOT_TABLES.has(name)) return null;
  const hay = decodeURIComponent(url) + "\n" + (body ?? "");
  if (excludeIds.some((id) => id && hay.includes(id))) return null;
  return name;
}

/** 鍵（純関数）: 時刻（ISO）は日付まで・数字だけのミリ秒の時刻も伏せる＝同じ日の同じ問い合わせは同じ鍵 */
export function snapshotKey(url: string, method: string, body: string): string {
  const norm = (s: string) => s
    .replace(/(\d{4}-\d{2}-\d{2})[T ]\d{2}(?::|%3A)\d{2}(?:(?::|%3A)\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}(?::|%3A)?\d{2}|%2B\d{2}(?::|%3A)\d{2})?/gi, "$1")
    .replace(/\b1[6-9]\d{11}\b/g, "<ms>");
  return createHash("sha256").update(`${(method || "GET").toUpperCase()}\n${norm(url)}\n${norm(body ?? "")}`).digest("hex").slice(0, 40);
}

type Snap = { status: number; contentType: string | null; contentRange: string | null; body: string; at: string; table: string };
/** 2026-12-02 作業員L 2代目（C の調べ「控えなかった（失敗）42回」）: skip の中身を分ける＝keyed（鍵が要る読みで控えがまだ無い・公開キーの答えのまま＝材料が欠ける）と http（表の読みが 2xx でない・状態と表ごと） */
export type SnapshotStats = { hit: number; miss: number; skip: number; skipKeyed?: Record<string, number>; skipHttp?: Record<string, number>; /** 鍵が要る読みが欠けた問題（id→回） */ skipKeyedByProblem?: Record<string, number>; /** 2026-12-27 W2（#1698 頼み5）: 問題ごとの欠けた読みの名（id→名→回・下ごしらえで作れない書き方の例を分ける） */ skipKeyedByProblemName?: Record<string, Record<string, number>>; /** 2027-01-02 統括役（#1698 (B)）: 鍵が要る読みで、今日の控えが無く前の日の同じ鍵の控えに当たった回（hit の内数） */ hitPrevDay?: number };
/** 2026-12-27 統括役（W1 の見つけ・q474 の録音を分けた時）: その問題の鍵が要る読みの欠けの数（純関数）。
 *  brain-exam は EXAM_CONCURRENCY（既定4）で問題を並べて流すので、全体の数（skipKeyed の合計）の前後の差には、同じ時に流れた別の問題の欠けが混ざる
 *  （12/27 の off 6本で、行に印がある39問のうち18問は本当は欠けていなかった＝悪化を「材料の差」へ逃がしていた）。
 *  数えはレーンごとの今の問題（keyHint＝S().currentProblemId）で付いた skipKeyedByProblem を読む。同じ問題の別の回が同時に流れた時はその回の欠けも入る（同じ問題どうしなので見分けは変わらない）。
 *  試験 scripts/lib/__tests__/exam-matgap-per-problem.test.ts */
export function keyedMissOf(s: Pick<SnapshotStats, "skipKeyedByProblem"> | null | undefined, problemId: string): number {
  const v = Number(s?.skipKeyedByProblem?.[problemId] ?? 0);
  return Number.isFinite(v) && v > 0 ? v : 0;
}
/** 分けた数の1行（純関数）: 鍵が要る読み n（名前ごと）・読みの失敗 n（状態:表ごと） */
export function snapshotSkipLine(s: SnapshotStats): string {
  const fmt = (m: Record<string, number> | undefined) => Object.entries(m ?? {}).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, n]) => `${k} ${n}`).join("・");
  const k = Object.values(s.skipKeyed ?? {}).reduce((a, b) => a + b, 0), h = Object.values(s.skipHttp ?? {}).reduce((a, b) => a + b, 0);
  const ps = Object.keys(s.skipKeyedByProblem ?? {}).filter((x) => x !== "?").sort();
  return `控えなかった ${s.skip}回の内訳: 鍵が要る読み（控えがまだ無い＝材料が欠ける）${k}回${k ? `（${fmt(s.skipKeyed)}）` : ""}・読みの失敗 ${h}回${h ? `（${fmt(s.skipHttp)}）` : ""}${ps.length ? `・材料が欠けた問題 ${ps.join(",")}` : ""}`;
}

/**
 * globalThis.fetch を包む（brain-exam の setupLlmTest の後に1回）。控えるのは成功（2xx）の答えだけ。
 *   dir＝<置き場>/db-snapshot・excludeIds＝今の会話・条件の行の id（呼ぶたびに読む）
 */
export function installDbSnapshot(opts: { dir: string; excludeIds: () => string[]; nowMs?: () => number; /** 今の問題 id（鍵の要る近い番の読みの鍵・11/07） */ keyHint?: () => string | null; /** 今の問題の元の番（会話・時刻）＝近い番の読みから答えの番を外す（11/10・leakSafeKeyedBody） */ problemTurn?: () => ProblemTurn | null }): SnapshotStats {
  const stats: SnapshotStats = { hit: 0, miss: 0, skip: 0, skipKeyed: {}, skipHttp: {}, skipKeyedByProblem: {}, skipKeyedByProblemName: {} };
  const inner = globalThis.fetch;
  const now = opts.nowMs ?? (() => Date.now());
  const wrapped: typeof fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : (input as Request).url;
    const method = (init?.method ?? (typeof input === "object" && !(input instanceof URL) ? (input as Request).method : "GET")) || "GET";
    const body = typeof init?.body === "string" ? init.body : "";
    // ③ 鍵が要る読み: 控え（夜の台本が鍵で読んで絞った物）があれば返す。無ければ頼みを pending に残し、公開キーの答え（42501／空）はそのまま返して控えない
    const keyed = keyedTarget(url, method);
    if (keyed) {
      // 2026-11-10 作業員4: 鍵と頼みは答えの番を外した形で（夜の台本はこの形のまま鍵で読む）。前の控え（外す前の鍵）には当たらない＝漏れた控えは使われない
      const pturn = opts.problemTurn?.() ?? null;
      const kbody = leakSafeKeyedBody(keyed, body, pturn);
      const kday = (process.env.EXAM_DB_SNAPSHOT_DAY ?? "").trim() || snapshotDay(now());
      const kcands = keyedLaneFreeOn() ? keyedKeyCandidates(url, method, kbody, opts.excludeIds(), opts.keyHint?.() ?? null) : [keyedKey(url, method, kbody, opts.excludeIds(), opts.keyHint?.() ?? null)];
      const kkey = kcands[0];
      // 2027-01-02 統括役（#1698 (B)）: 今日の控えが無い時だけ前の日（既定 7日・新しい日から）の同じ鍵の控えも読む（keyedLookupDays の注）。頼みは今まで通り今日のフォルダに残す
      for (const kd of keyedLookupDays(kday, keyedPrevDaysOf())) for (const kk of kcands) {
        const kfile = join(opts.dir, kd, `k-${kk}.json`);
        if (!existsSync(kfile)) continue;
        try { const s = JSON.parse(readFileSync(kfile, "utf8")) as Snap; stats.hit++; if (kd !== kday) stats.hitPrevDay = (stats.hitPrevDay ?? 0) + 1; const h = new Headers(); h.set("content-type", s.contentType ?? "application/json"); return new Response(keyed === "conductor_turn_vectors" ? keyedLaterCutBody(s.body, pturn?.at ?? null) : s.body, { status: 200, headers: h }); } catch { /* 読み直す */ } // #2003 L2: 近い番の列の控えは元の番より後に分かった札を切って返す（later の無い控えはそのまま）
      }
      try {
        const pdir = join(opts.dir, kday, "pending"); mkdirSync(pdir, { recursive: true });
        const pf = join(pdir, `k-${kkey}.json`);
        // 2026-11-10 作業員8: 答えの番を外した頼みの印（ls: 1）。夜の台本は近い番の読みで印の無い頼み（8c1b057c より古い作業ツリー・元の番が分からない頼み）を解かない
        // 2026-11-13 作業員8b（弱い所 517）: 元の番（会話・時刻）と問題 id も残す＝夜の台本が元の番の状況の文の埋め込みで引き直せる（EXAM_NEAR_ORIGIN_VECTOR）。本文は残さない
        if (!existsSync(pf)) writeFileSync(pf, JSON.stringify({ name: keyed, url, method, body: kbody, at: new Date().toISOString(), ls: pturn?.conv && pturn.at ? 1 : 0, pid: opts.keyHint?.() ?? null, oconv: pturn?.conv ?? null, oat: pturn?.at ?? null }));
      } catch { /* 頼みを残せなくても試験は続ける */ }
      stats.skip++; stats.skipKeyed![keyed] = (stats.skipKeyed![keyed] ?? 0) + 1; { const pid = opts.keyHint?.() ?? "?"; stats.skipKeyedByProblem![pid] = (stats.skipKeyedByProblem![pid] ?? 0) + 1; const pn = stats.skipKeyedByProblemName![pid] ?? (stats.skipKeyedByProblemName![pid] = {}); pn[keyed] = (pn[keyed] ?? 0) + 1; }
      return inner(input, init);
    }
    const table = snapshotTarget(url, method, body, opts.excludeIds());
    if (!table) return inner(input, init);
    // 2026-11-06 作業員8（弱い所 354・作業員1の気付き）: 夜の基準（22時台＝その日）と翌朝の依頼（4:00 以降＝次の日）で写しの日が分かれていた。
    //   EXAM_DB_SNAPSHOT_DAY があればその日の写しを読む（夜の基準で比べる依頼と前を作る子に、夜の基準の写しの日を渡す）
    const day = (process.env.EXAM_DB_SNAPSHOT_DAY ?? "").trim() || snapshotDay(now());
    const file = join(opts.dir, day, `${snapshotKey(url, method, body)}.json`);
    if (existsSync(file)) {
      try {
        const s = JSON.parse(readFileSync(file, "utf8")) as Snap;
        stats.hit++;
        const h = new Headers(); if (s.contentType) h.set("content-type", s.contentType); if (s.contentRange) h.set("content-range", s.contentRange);
        return new Response(s.body, { status: s.status, headers: h });
      } catch { /* 壊れた控えは読み直す */ }
    }
    const res = await inner(input, init);
    if (!res.ok) { stats.skip++; const hk = `${res.status}:${table}`; stats.skipHttp![hk] = (stats.skipHttp![hk] ?? 0) + 1; return res; }
    const text = await res.text();
    stats.miss++;
    try {
      mkdirSync(join(opts.dir, day), { recursive: true });
      const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
      writeFileSync(tmp, JSON.stringify({ status: res.status, contentType: res.headers.get("content-type"), contentRange: res.headers.get("content-range"), body: text, at: new Date().toISOString(), table } satisfies Snap));
      renameSync(tmp, file);
    } catch { /* 控えられなくても答えは返す */ }
    const h = new Headers(res.headers); h.delete("content-length"); h.delete("content-encoding");
    return new Response(text, { status: res.status, statusText: res.statusText, headers: h });
  };
  // 2026-11-27 作業員L（統括役の了承 A）: 前の包みの印（別クラウドの __sumoraAltProvider・内側の箱・記録の Symbol 等）を写す。
  //   写さないと、一番外に印が無い＝別クラウドの包みが外れたと見て（willRouteAlt）一番外に包み直し、録音の包みが内側に入る。
  //   その後の呼び出しは録音に名札（conductor_intake・brain_full 等）が付かず、DeepSeek に回した後の要求が「名札なし」の別の鍵で録られていた
  //   （層 prod の夜の試験で入口の読みの録音が残らず、昼の strict の確かめが「録音なし」になった元）。写し方は llm-cassette.wrapGlobalFetch と同じ
  const prevMarks = inner as unknown as Record<string | symbol, unknown>, nextMarks = wrapped as unknown as Record<string | symbol, unknown>;
  for (const k of [...Object.getOwnPropertyNames(prevMarks), ...Object.getOwnPropertySymbols(prevMarks)]) {
    if (k === "length" || k === "name" || k === "prototype") continue;
    try { if (!(k in nextMarks)) nextMarks[k] = prevMarks[k]; } catch { /* */ }
  }
  globalThis.fetch = wrapped;
  return stats;
}
