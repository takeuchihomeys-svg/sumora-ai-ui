// scripts/lib/exam-near-hook.ts — 試験の係（exam-conductor）の前段で「鍵が要る読み」の頼み（db-snapshot/<日>/pending）を解く
//
// 2026-11-10 作業員8（統括役の頼み・作業員4 の提案）: 頼みは夜に手で exam-near-resolve を回すまで残り、同じ日に固定した次の試験は
//   控えが無いまま（近い番が空のまま）流れていた。係が ①試験の依頼が終わって新しい頼みができた直後 ②試験の依頼を流す前 に解く。
//   鍵のある env のパスは exam-queue/config.json の nearResolveEnv か EXAM_NEAR_RESOLVE_ENV（無ければ解かずに1回だけ知らせる・今まで通り）。
//   EXAM_NEAR_RESOLVE_HOOK=off で止める。LLM は呼ばない（DB を読むだけ・頼み1つにつき1回）
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

/** 日ごとの頼みの数（pending の .json） */
export function pendingCounts(snapshotRoot: string): Record<string, number> {
  const out: Record<string, number> = {};
  if (!existsSync(snapshotRoot)) return out;
  for (const d of readdirSync(snapshotRoot)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
    const p = join(snapshotRoot, d, "pending");
    if (!existsSync(p)) continue;
    const n = readdirSync(p).filter((f) => f.endsWith(".json")).length;
    if (n) out[d] = n;
  }
  return out;
}

/** 試験の依頼か（型の確かめ・読むだけの cmd は頼みを作らないので解かない） */
export function isExamJob(j: { runner?: string; readOnly?: boolean }): boolean {
  return j.runner !== "tsc" && j.runner !== "tsc-remote" && !(j.runner === "cmd" && j.readOnly);
}

/**
 * 漏れの番人（強化の一覧 D3・2026-11-10 作業員8）: 近い番の読み（match_conductor_focus／turns）の答えに、
 *   距離 0.01 未満（＝元の番そのもの）か、元の番（頼みの p_before）より後の時刻の番が1本でもあれば漏れ（11/10 の 8c1b057c の前は q371 で 0.001・30本以上）。
 *   exam-near-resolve が控えを書く前に見て、漏れなら控えを書かずに <置き場>/leak-stop.json を置く＝係は試験の依頼を止めて知らせる
 */
export const LEAK_DISTANCE = 0.01;
export function nearLeak(name: string, reqBody: string, rows: ReadonlyArray<Record<string, unknown>>): { leak: boolean; close: number; after: number } {
  if (name !== "match_conductor_focus" && name !== "match_conductor_turns") return { leak: false, close: 0, after: 0 };
  let before = NaN;
  try { const b = JSON.parse(reqBody) as Record<string, unknown>; before = Date.parse(String(b.p_before ?? "")); } catch { /* 頼みの中身が読めない時は時刻を見ない */ }
  let close = 0, after = 0;
  for (const r of rows) {
    const d = typeof r.distance === "number" ? r.distance : Number(r.distance);
    if (Number.isFinite(d) && d < LEAK_DISTANCE) close++;
    const t = Date.parse(String(r.turn_at ?? ""));
    if (Number.isFinite(before) && Number.isFinite(t) && t > before) after++;
  }
  return { leak: close + after > 0, close, after };
}
/**
 * 2026-11-21 作業員H（統括役・bundle-1121 の p7 で止まった q453 の2本）: 距離 0.01 未満の番が「元の会話」の物かで分ける。
 *   q453（初回の受け「よろしくお願いします！」）の近い番の 0.005 は別の会話（8b260f7e・09/12・元の番より前）の同じ形の受け
 *   （状況の文「場面: ack 段階: 不明 直前のこちら: 返信 お客様: ありがとうございます！」がほぼ同じ）＝答えの漏れではなく、決まり文句の番どうしの近さ。
 *   元の会話（oconv）の番か、会話が分からない番だけを漏れに数える（安全側）。元の番より後の番（after）は今まで通り全部数える
 */
export function nearLeakByOrigin(name: string, reqBody: string, rows: ReadonlyArray<Record<string, unknown>>, convOf: (sourceKey: string) => string | null | undefined, origConv: string | null | undefined): { leak: boolean; close: number; closeOther: number; after: number } {
  const base = nearLeak(name, reqBody, rows);
  if (!base.close || !origConv) return { ...base, closeOther: 0 };
  let close = 0, closeOther = 0;
  for (const r of rows) {
    const d = typeof r.distance === "number" ? r.distance : Number(r.distance);
    if (!(Number.isFinite(d) && d < LEAK_DISTANCE)) continue;
    const c = convOf(String(r.source_key ?? ""));
    if (c && c !== origConv) closeOther++; else close++;
  }
  return { leak: close + base.after > 0, close, closeOther, after: base.after };
}
export const LEAK_STOP_FILE = "leak-stop.json";

export type NearHookDecision = { run: false; why: string } | { run: true; envPath: string; days: string[]; total: number };
/** 解くか（純）。stage: before＝依頼を流す前・after＝依頼が終わった後 */
export function decideNearResolve(i: {
  job: { runner?: string; readOnly?: boolean };
  counts: Record<string, number>;
  configEnv?: string | null;
  env?: Record<string, string | undefined>;
  envExists: (p: string) => boolean;
}): NearHookDecision {
  const env = i.env ?? {};
  if ((env.EXAM_NEAR_RESOLVE_HOOK ?? "").trim().toLowerCase() === "off") return { run: false, why: "switch_off" };
  if (!isExamJob(i.job)) return { run: false, why: "not_exam" };
  const days = Object.keys(i.counts).filter((d) => i.counts[d] > 0).sort();
  if (!days.length) return { run: false, why: "no_pending" };
  const envPath = (i.configEnv ?? "").trim() || (env.EXAM_NEAR_RESOLVE_ENV ?? "").trim();
  if (!envPath) return { run: false, why: "no_env" };
  if (!i.envExists(envPath)) return { run: false, why: "env_missing" };
  return { run: true, envPath, days, total: days.reduce((a, d) => a + i.counts[d], 0) };
}

/**
 * 解いてはいけない近い番の頼みか（純・2026-11-10 作業員8）: match_conductor_focus／turns で、答えの番を外していない頼み。
 *   ① 印（ls: 1）があれば解く（この版以降の exam-frozen-input が元の番が分かった時だけ付ける）
 *   ② 印が無い時は中身で見る: p_exclude_conv が無い・テスト用の会話（YUMA・YUMA2〜）＝8c1b057c より古い作業ツリーの頼み（11/09 k-a9e10def は tc-narrow〔origin/main より23個古い〕が 19:44 JST に作った・p_exclude_conv＝YUMA2・p_before＝本当の今）
 */
export function isUnsafeNearRequest(req: { name?: string; body?: string; ls?: number | null }, testConvIds: readonly string[]): boolean {
  if (req.name !== "match_conductor_focus" && req.name !== "match_conductor_turns") return false;
  if (req.ls === 1) return false;
  let ex: unknown = null;
  try { ex = (JSON.parse(String(req.body ?? "")) as Record<string, unknown>).p_exclude_conv ?? null; } catch { return true; }
  return typeof ex !== "string" || !ex || testConvIds.includes(ex);
}

/**
 * 毎晩の取りこぼしの網（scripts/owner-base-nightly.ts・作業員9）を係の前段で1日1回流すか（純・2026-11-11 作業員8・統括役の頼み）。
 *   JST の日ごとに1回・JST 1:30 以降。前に流した日（lastDay）と同じ日なら流さない。止める: EXAM_OWNER_BASE_NIGHTLY=off
 */
export function ownerBaseDue(lastDay: string | null | undefined, nowMs: number, env: Record<string, string | undefined> = {}): { due: boolean; day: string } {
  const j = new Date(nowMs + 9 * 3_600_000);
  const day = j.toISOString().slice(0, 10);
  if ((env.EXAM_OWNER_BASE_NIGHTLY ?? "").trim().toLowerCase() === "off") return { due: false, day };
  const min = j.getUTCHours() * 60 + j.getUTCMinutes();
  return { due: min >= 90 && lastDay !== day, day };
}

/** 2026-11-21 作業員N（統括役の確かめ: quality_daily に growth:*・core:* が1行も無い）: 毎朝の1枚（scripts/self-improve.ts --write）を流す時か（純関数）。
 *  self-improve は手元のファイル・git・子の台本を読むので Vercel の cron では回せない＝流す役（exam-conductor）から1日1回。
 *  時間は JST 6:30〜8:59（営業時間の前）。その間に流せなかった日は 22時以降に取り返す（9〜22時は重い読みをしない）。止める EXAM_SELF_IMPROVE_DAILY=off */
export function selfImproveDue(lastDay: string | null | undefined, nowMs: number, env: Record<string, string | undefined> = {}): { due: boolean; day: string } {
  const j = new Date(nowMs + 9 * 3_600_000);
  const day = j.toISOString().slice(0, 10);
  if ((env.EXAM_SELF_IMPROVE_DAILY ?? "").trim().toLowerCase() === "off") return { due: false, day };
  const min = j.getUTCHours() * 60 + j.getUTCMinutes();
  return { due: lastDay !== day && ((min >= 390 && min < 540) || min >= 1320), day };
}
/** 係の朝の1枚の印（conductor-marks/self-improve-last.json）。ok＝流した回の結果（null は流している途中か係が途中で落ちた）・tries＝その日に流した回数 */
export type SelfImproveMark = { day?: string | null; at?: string; ok?: boolean | null; tries?: number; lastTryAt?: string; endedAt?: string; status?: number | null };
/** 落ちた後にもう1回流すまで空ける分（すぐ同じ形で落ちるのを避ける） */
export const SELF_IMPROVE_RETRY_GAP_MIN = 30;
/** 1日に流す回数の上限（1回目＋流し直し1回） */
export const SELF_IMPROVE_MAX_TRIES = 2;
/** 係の朝の1枚の1回の上限（分）。2026-12-28 統括役（台帳 #1985）: 25 → 40（長さが 1,202→1,335秒と伸び、12/28 の1回目が 25分で切られた・遅い段を削るのは #1985 の続き） */
export const SELF_IMPROVE_TIMEOUT_MIN = 40;
/**
 * 2026-12-24 作業員W1（統括役の頼み・KB 9e0ef8e5）: 係の朝の1枚を流す時か（純関数）。
 *   前は流す前に「この日は済み」の印を付けていた（先に印＝失敗しても同じ日に繰り返さない）。12/15〜12/23 の朝は .env.local の鍵が消えて
 *   毎回4秒で落ちたのに印だけ付き、12/23 08:54 に鍵が戻っても係は流し直さなかった（自己改善の成功が 12/13〜12/23 に0本）。
 *   直し: 「済み」は成功（exit 0）の後だけ。落ちた日は同じ日の決まった窓（6:30〜8:59・22時以降）の中で、30分空けてもう1回だけ流す（何回も回さない）。
 *   流している途中の印（ok: null）も1回と数える＝係が途中で落ちても回し続けない。古い形の印（ok も tries も無い {day, at}）は今まで通り済みとみる
 */
export function selfImproveRunDue(mark: SelfImproveMark | null | undefined, nowMs: number, env: Record<string, string | undefined> = {}): { due: boolean; day: string; tryNo: number; why: string } {
  const base = selfImproveDue(null, nowMs, env);
  const day = base.day;
  if (!mark || mark.day !== day) return { due: base.due, day, tryNo: 1, why: base.due ? "今日の1回目" : "窓の外か off" };
  const legacy = mark.ok === undefined && mark.tries === undefined;
  if (legacy || mark.ok === true) return { due: false, day, tryNo: 0, why: "今日は済み" };
  const tries = Math.max(1, Number(mark.tries ?? 1));
  if (tries >= SELF_IMPROVE_MAX_TRIES) return { due: false, day, tryNo: 0, why: `今日は ${tries}回落ちた＝もう流さない（統括役へ）` };
  const last = Date.parse(mark.lastTryAt ?? mark.at ?? "");
  if (Number.isFinite(last) && nowMs - last < SELF_IMPROVE_RETRY_GAP_MIN * 60_000) return { due: false, day, tryNo: 0, why: `落ちた後 ${SELF_IMPROVE_RETRY_GAP_MIN}分は待つ` };
  return { due: base.due, day, tryNo: tries + 1, why: base.due ? `落ちた日の流し直し（${tries + 1}回目）` : "窓の外か off" };
}
/** 流す前の印（流している途中＝ok: null・回数を先に数える） */
export function selfImproveTryMark(day: string, tryNo: number, nowMs: number): SelfImproveMark {
  const iso = new Date(nowMs).toISOString();
  return { day, at: iso, ok: null, tries: tryNo, lastTryAt: iso };
}
/** 流した後の印（exit 0 の時だけ ok: true＝「この日は済み」） */
export function selfImproveDoneMark(tryMark: SelfImproveMark, status: number | null, nowMs: number): SelfImproveMark {
  return { ...tryMark, ok: status === 0, status, endedAt: new Date(nowMs).toISOString() };
}
