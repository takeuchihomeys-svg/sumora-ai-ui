// app/lib/rollout.ts — スイッチを段階で広げる（YUMA → 一部 → 全部）・悪化で1段戻す（2026-11-03 作業員1・作業員2の設計 §5）
//
// 段: off ＜ yuma ＜ pct:N（会話 id の指紋の剰余 0〜99 が N 未満の会話）＜ all
//   ・env `<NAME>_STAGE=off|yuma|pct:10|pct:50|all` で決める（統括役が Vercel で入れる）
//   ・今の `<NAME>=on`（_STAGE が無い）は all とみなす（互換）。`<NAME>=off`・無しは off
//   ・YUMA と YUMA2〜5 などテスト用の会話は yuma 以上で on
//   ・表 rollout_overrides（RLS・サーバーの鍵だけ）に行があれば env より優先（1分の控え）。夜の見張りが悪化を見た時に1段下を書く＝env は書き換えない（統括役の決定は残る）
// 使い方: const on = await stageOnNow("BRAIN_X", conversationId)（新しいスイッチから順に使う・古いスイッチは今まで通り process.env を読む）
// 止める: ROLLOUT_OVERRIDES=off（表を読まない＝env だけ）
import { isTestConversation } from "./test-conversations";
import { fnv1a } from "./switch-fingerprint";
import { bucketKeyOf } from "./rollout-bundle";

export type Stage = { kind: "off" } | { kind: "yuma" } | { kind: "pct"; pct: number } | { kind: "all" };
/** bucket_key（2026-12-26 #1640 ③・列は統括役が本番に流した）: 振り分けの名。null・無い・形の違う値は名前のまま（今と同じ振り分け） */
export type RolloutOverride = { switch_name: string; stage: string; reason?: string | null; updated_at?: string; bucket_key?: string | null };

export function parseStage(v: string | null | undefined): Stage | null {
  const s = String(v ?? "").trim().toLowerCase();
  if (!s) return null;
  if (s === "off") return { kind: "off" };
  if (s === "yuma") return { kind: "yuma" };
  if (s === "all" || s === "on") return { kind: "all" };
  const m = /^pct:(\d{1,3})$/.exec(s);
  if (m) { const p = Math.min(100, Number(m[1])); return p >= 100 ? { kind: "all" } : p <= 0 ? { kind: "yuma" } : { kind: "pct", pct: p }; }
  return null;
}
export function stageText(s: Stage): string { return s.kind === "pct" ? `pct:${s.pct}` : s.kind; }
/** 会話 id → 0〜99（同じ会話はいつも同じ組） */
export function bucketOf(conversationId: string, name: string): number { return parseInt(fnv1a(`${name}:${conversationId}`), 16) % 100; }

/** env と表からスイッチの段を決める（表が優先・_STAGE・互換の =on の順） */
/** defaultStage: env にも表にも無い時のコードの既定（11/03 指揮役: 本番の env は書き換えられない＝段階はコードの既定で上げる）。=off と書けば止まる */
/**
 * 2026-12-16 作業員W3（統括役の決め・#1393 の見つけ）: 試験の会話（YUMA3〜7）は表に yuma・pct の行があると isTestConversation で必ず on、
 *   all でも on・off の行なら off になり、表が env より先なので、試験の env の off/on が前・今とも効かなかった（on 同士の比べ）。
 *   試験の時だけ EXAM_STAGE_TABLE_DROP=名前,名前 の名前の表の行を外して env（<NAME>_STAGE・<NAME>=on/off・コードの既定）で読む。
 *   本番（Vercel・NODE_ENV=production）では名前があっても読まない＝本番は変わらない。名前が無い時は今まで通り。
 */
export function examStageTableDropped(name: string, env: Record<string, string | undefined> = {}): boolean {
  const pe: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {};
  const raw = String(env.EXAM_STAGE_TABLE_DROP ?? pe.EXAM_STAGE_TABLE_DROP ?? "").trim();
  if (!raw) return false;
  for (const e of [pe, env]) {
    if (["1", "true", "on"].includes(String(e.VERCEL ?? "").trim().toLowerCase())) return false;
    if (String(e.VERCEL_ENV ?? "").trim() || String(e.VERCEL_URL ?? "").trim() || String(e.AWS_LAMBDA_FUNCTION_NAME ?? "").trim()) return false;
    if (String(e.NODE_ENV ?? "").trim().toLowerCase() === "production") return false;
  }
  return raw.split(/[,\s]+/).filter(Boolean).includes(name);
}

export function stageOf(name: string, env: Record<string, string | undefined>, overrides: ReadonlyArray<RolloutOverride> = [], defaultStage: Stage = { kind: "off" }): Stage {
  const o = examStageTableDropped(name, env) ? undefined : overrides.find((x) => x.switch_name === name);
  const fromTable = o ? parseStage(o.stage) : null;
  if (fromTable) return fromTable;
  const st = parseStage(env[`${name}_STAGE`]);
  if (st) return st;
  const v = String(env[name] ?? "").trim().toLowerCase();
  return v === "on" ? { kind: "all" } : v === "off" ? { kind: "off" } : defaultStage;
}
/**
 * 振り分けの鍵（2026-12-26 作業員W2・台帳 #1640 ③・竹内さんの決め 7baf1335＝答え a1b6d7a5「まとめて上げる」・列の答え 333879a3「たしてよい」）:
 *   段が表の行から来た時だけ、その行の振り分けの名（bucket_key）を使う（束で上げた名は同じ会話の組で on になり、段が違っても 1割 ⊂ 5割 の入れ子）。
 *   段が env（<NAME>_STAGE・=on/off）・コードの既定から来た時、表の行が外された時（EXAM_STAGE_TABLE_DROP）、行の段が読めない時、
 *   bucket_key が null・形の違う値の時は名前のまま（今と同じ "名前:会話"）。stageOf と同じ行の選び方。
 */
export function bucketNameOf(name: string, env: Record<string, string | undefined>, overrides: ReadonlyArray<RolloutOverride> = []): string {
  const o = examStageTableDropped(name, env) ? undefined : overrides.find((x) => x.switch_name === name);
  return o && parseStage(o.stage) ? bucketKeyOf(name, o.bucket_key) : name;
}
export function stageOn(name: string, conversationId: string | null | undefined, env: Record<string, string | undefined>, overrides: ReadonlyArray<RolloutOverride> = [], defaultStage: Stage = { kind: "off" }): boolean {
  const s = stageOf(name, env, overrides, defaultStage);
  if (s.kind === "off") return false;
  if (s.kind === "all") return true;
  const cid = String(conversationId ?? "");
  if (isTestConversation(cid)) return true;
  return s.kind === "pct" && !!cid && bucketOf(cid, bucketNameOf(name, env, overrides)) < s.pct;
}
/** 1段下（悪化で戻す時）: all → pct:50 → pct:10 → yuma → off */
export function stepDown(s: Stage): Stage {
  if (s.kind === "all") return { kind: "pct", pct: 50 };
  if (s.kind === "pct") return s.pct > 10 ? { kind: "pct", pct: 10 } : { kind: "yuma" };
  return { kind: "off" };
}

// ─── サーバーで表を読む（1分の控え） ─────────────────────────────────────
let cache: { at: number; rows: RolloutOverride[] } | null = null;
/** サーバーだけ（表は RLS・REVOKE＝サーバーの鍵 SUPABASE_SERVICE_ROLE_KEY の client で読む。共通の supabase（公開キー）では読めない）。
 *  画面から呼ばれた時・鍵が無い時は表を読まずに env だけ（その事は1回だけログに出す） */
/**
 * 2026-12-03 作業員D（統括役の頼み・17時の確かめ）: 拡張向けの API の1回目で段が抜ける（search-params の condition_tiers が null）。
 *   原因は2つ: ①冷えた起動で表の読み（supabase-js の読み込み＋問い合わせ）が PREPARE_TIMEOUT_MS（300ms）を越える
 *   ②1分の控えが切れた後の読み直しも 300ms を越えると、前に読めた行があっても「表が空」に戻る（控えの古い行を捨てていた）。
 *   ROLLOUT_STALE_OK=on（env・既定 off）の時: 控えが切れていても前の行をすぐ返し、裏で1回だけ読み直す（stale-while-revalidate）。
 *   段を1段下げた（悪化で戻した）事が効くのは、最長でその次の番から（1回分の遅れ）。待ちは増えない。
 */
export const rolloutStaleOk = (): boolean => String(process.env.ROLLOUT_STALE_OK ?? "").trim().toLowerCase() === "on";
let refreshing: Promise<RolloutOverride[]> | null = null;
/** 前の行を使ってよい古さの上限（2026-12-03 統括役の頼み①: 段を下げた事が効く遅れに上限）。これより古い時は冷えた時と同じく待つ */
export const STALE_MAX_MS = 5 * 60_000;
/** 裏の読み直しの時間切れ（統括役の頼み②: 止まった1本が残り続けない） */
export const REFRESH_TIMEOUT_MS = 4_000;
/** 前に読めた表（無い・5分より古い時は null）。時間切れの時の落とし所に使う */
export function lastKnownOverrides(nowMs = Date.now()): RolloutOverride[] | null { return cache && nowMs - cache.at <= STALE_MAX_MS ? cache.rows : null; }
/**
 * 2026-12-24 作業員W2（台帳 #1631・統括役 12/24「どの道でも、読み直しを1つの実体で1本にまとめる」）:
 *   12/23 23:11:44〜23:13:01 JST に SIN の実体（supabase-js-node）が同じ全件の読みを4秒の中で125本出し、522 が72・504 が48・200 が5（DB が手元の試験の読みで混んでいた間）。
 *   STALE_OK でない道は、控えが60秒で切れると来た番ごとに読みに行く＝読みが止まっている間（90〜187秒）に来た番が全部、別々に読んでいた。
 *   ROLLOUT_READ_ONE（env だけ・既定 on・off で今と同じ）:
 *     ① 読み直しは1つの実体（このモジュールの写し）で1本だけ。来た番は読み直し中の1本の答えを待つ（待ちの上限は今と同じ呼ぶ側の時間切れ）。
 *        STALE_OK の道も、裏の1本が4秒で切れた後に次の1本を始めず、止まっている1本に乗る。
 *     ② 読めなかった時の控えの時刻は落ちた時（読みを始めた時ではない）＝前の行を60秒（冷えた時は空を5秒）使ってから読み直す。
 *        今は読みを始めた時の時刻で控えるので、90秒止まった読みが落ちた時には控えがもう60秒より古い＝すぐ次の読みを出していた。
 *   env だけで読む理由: 段の表の読み方そのもの＝表では段を決められない（ROLLOUT_STALE_OK と同じ・switch-mark-coverage の NOT_PART_SWITCH_RE）
 */
export const rolloutReadOne = (): boolean => String(process.env.ROLLOUT_READ_ONE ?? "").trim().toLowerCase() !== "off";
let inflight: Promise<RolloutOverride[]> | null = null;
/** 読み直しの1本（読み直し中ならその1本に乗る・落ちても投げない＝fetchRolloutOverrides は読めない時も行を返す） */
function sharedFetch(nowMs: number): Promise<RolloutOverride[]> {
  if (!inflight) inflight = fetchRolloutOverrides(nowMs).finally(() => { inflight = null; });
  return inflight;
}
/** 試験・点検用: 読み直し中の1本があるか */
export function rolloutReadInflight(): boolean { return !!inflight; }
/** 試験用: 控えを消す・置く */
export function __setRolloutCacheForTest(c: { at: number; rows: RolloutOverride[] } | null): void { cache = c; refreshing = null; inflight = null; coldEmptySince = null; }

/** opts.fresh: 控えを使わず必ず読み直す（見張りの cron rollout-watch 用・統括役の頼み③: 古い段から1段下げを書かない） */
export async function loadRolloutOverrides(nowMs = Date.now(), opts?: { fresh?: boolean }): Promise<RolloutOverride[]> {
  if (typeof window !== "undefined") return [];
  if (String(process.env.ROLLOUT_OVERRIDES ?? "").trim().toLowerCase() === "off") return [];
  if (opts?.fresh) return fetchRolloutOverrides(nowMs);
  if (cache && nowMs - cache.at < 60_000) return cache.rows;
  if (rolloutStaleOk()) {
    // 読み直しは1本だけ（先読みと番の読みを重ねない）。前の行は読み直しを始める前に控える（読み直しの同期の部分が控えを書き換えるため）。
    //   5分より古い行は返さず読み直しを待つ（呼ぶ側の loadOverridesSafe が冷えた時と同じく最大 1.5秒で切る）
    const prevRows = lastKnownOverrides(nowMs);
    if (!refreshing) refreshing = withTimeout(rolloutReadOne() ? sharedFetch(nowMs) : fetchRolloutOverrides(nowMs), REFRESH_TIMEOUT_MS).finally(() => { refreshing = null; });
    return prevRows ?? refreshing;
  }
  return rolloutReadOne() ? sharedFetch(nowMs) : fetchRolloutOverrides(nowMs);
}
/** 読み直しが REFRESH_TIMEOUT_MS を越えたら前の控え（無ければ空）で終える＝止まった1本を残さない（控えは書き換えない） */
export function withTimeout(p: Promise<RolloutOverride[]>, ms: number): Promise<RolloutOverride[]> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const t = new Promise<RolloutOverride[]>((res) => { timer = setTimeout(() => res(cache?.rows ?? []), ms); });
  return Promise.race([p, t]).finally(() => { if (timer) clearTimeout(timer); });
}
async function fetchRolloutOverrides(nowMs: number): Promise<RolloutOverride[]> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!tableReadForTest && (!url || !key)) { if (!cache) console.warn("[rollout] SUPABASE_SERVICE_ROLE_KEY が無い → rollout_overrides を読まず env だけで段を決める"); cache = { at: nowMs, rows: [] }; return []; }
  const read: TableRead = tableReadForTest ?? (async () => {
    const { createClient } = await import("@supabase/supabase-js");
    // 2026-12-26 作業員W2（#1640 ③）: 振り分けの名 bucket_key を読むため列を名指ししない（"*"）＝列の無い表でも読みが落ちない（名指しすると列の無い所で読みが全部落ち、env だけになる）
    return await createClient(url as string, key as string, { auth: { persistSession: false } }).from("rollout_overrides").select("*");
  });
  const t0 = Date.now();
  const got = await readTableRetryOnFetchFailed(read);
  if (!got.rows) {
    if (!got.thrown) console.warn("[rollout] rollout_overrides を読めない:", got.message); // 今まで通り（返りの error だけ出す・例外は出さない）
    // 2026-12-24 W2（#1631・ROLLOUT_READ_ONE）: 控えの時刻は落ちた時（止まった読みの後にすぐ次を出さない）。off は今と同じ（読みを始めた時）
    return readFailed(rolloutReadOne() ? nowMs + (Date.now() - t0) : nowMs);
  }
  // 読み直しで読めた時の控えの時刻は読み直した時（冷えた実体の先読みは起動の時刻の nowMs を持ったまま止まっている事がある＝古い時刻だと読めた行がすぐ「5分より古い」になる）
  cache = { at: got.retried ? nowMs + (Date.now() - t0) : nowMs, rows: got.rows };
  coldEmptySince = null; // 2026-12-25 作業員W2（#1487 の続き・記録だけ）: 読めたら空の控えの印を消す
  return cache.rows;
}
/**
 * 2026-12-23 作業員W2（台帳 #1487・統括役「書いた設定が本番で効いている」の赤い行の続き）:
 *   本番では冷えた実体の最初の表の読みが「TypeError: fetch failed」で落ちる（12/23 の24時間で上位25の口だけで155件・返信・AIX・判定・一覧・cron の口・iad1/kix1/icn1・OPTIONS にも出る）。
 *   落ちるのは番の始まりから 64〜136ms（5番を目で読んだ・時間切れではなく、起動の時に始めた読みの接続が使えない形）で、同じ番の後の読みは 0.4〜0.5秒後に読めている（3番・表の段が出る）。
 *   落ちた時は空の表＝env だけになり、STALE_OK の時は番の読みもその1本に乗るので、その番は表の段（all など）が効かない。
 *   fetch failed（返りの error の文・投げられた TypeError の文）の時だけ FETCH_FAILED_RETRY_MS 待って1回だけ読み直す。
 *   権限・SQL などほかの誤りは読み直さない（すぐ落ちる＝今と同じ）。2回とも落ちたら今と同じ（readFailed・空＝env だけ・5秒後にまた読む）。
 *   全体の待ちの上限は呼ぶ側の時間切れ（300ms・冷えた時 1.5秒・裏の読み直し 4秒）のまま。時間切れの後に読めた行は控えに入り、次の読みから効く
 */
export const FETCH_FAILED_RETRY_MS = 150;
type TableRead = () => Promise<{ data: unknown; error: { message?: string } | null }>;
let tableReadForTest: TableRead | null = null;
/** 試験用: 表の読みを差し替える（null で戻す）。差し替えている間は鍵が無くても読む */
export function __setRolloutTableReadForTest(r: TableRead | null): void { tableReadForTest = r; }
/** 誤りが「fetch failed」（つながらない・接続が切れた）か。返りの error（postgrest は「TypeError: fetch failed」の文）と投げられた TypeError の両方 */
export function isFetchFailed(e: unknown): boolean {
  const msg = typeof e === "string" ? e : e && typeof e === "object" && "message" in e ? String((e as { message?: unknown }).message ?? "") : "";
  return /\bfetch failed\b/i.test(msg);
}
/**
 * 2026-12-23 作業員W1（統括役の決め E・台帳 #1473 の続き・記録だけ・動きは変えない）: fetch failed の元（error.cause）と、どの写しの控えか（写しの印）を残す。
 *   見つけ（12/23 本番ログ）: 冷えた実体で「読めない: fetch failed」の直後も同じ番の読みが unknown→数秒後 all ＝倒れたのは別の写しの控えの見込み（確かめていない）。
 *   写しの印（copy＝このモジュールが読み込まれた時の4字・up_ms＝読み込みからの ms）で同じ実体の中の写しの数が分かり、
 *   元（ECONNRESET・UND_ERR_SOCKET・接続の時間切れ…）で次の直し（接続の作り方か・待ち方か）を決められる。
 *   1つの写しで1回目・2回目の読みの fetch failed をそれぞれ最初の1回だけ [switch-stage:no-ctx] read-cause に出す（本番だけ）。
 *   read-error・read-retry の行の末尾にも copy= を足す（前の数の欄はそのまま）
 */
export const ROLLOUT_COPY_ID = Math.random().toString(36).slice(2, 6);
const ROLLOUT_LOADED_AT = Date.now();
/** fetch failed の元（投げられた誤りの cause・postgrest の返りの details の「Caused by:」）。分からなければ "" */
export function fetchFailedCause(e: unknown): string {
  if (!e || typeof e !== "object") return "";
  const c = (e as { cause?: unknown }).cause;
  if (c && typeof c === "object") {
    const o = c as { name?: unknown; message?: unknown; code?: unknown };
    return `${String(o.name ?? "Error")}: ${String(o.message ?? "")}${o.code ? ` (${String(o.code)})` : ""}`.replace(/\s+/g, " ").trim().slice(0, 160);
  }
  if (typeof c === "string" && c.trim()) return c.replace(/\s+/g, " ").trim().slice(0, 160);
  const d = (e as { details?: unknown }).details;
  const m = typeof d === "string" ? d.match(/Caused by:\s*([^\n]+)/) : null;
  return m ? m[1].replace(/\s+/g, " ").trim().slice(0, 160) : "";
}
/** read-cause の1行（試験用に文を返す） */
export function readCauseLine(e: unknown, attempt: 1 | 2, nowMs = Date.now()): string {
  return `[switch-stage:no-ctx] read-cause copy=${ROLLOUT_COPY_ID} up_ms=${Math.max(0, nowMs - ROLLOUT_LOADED_AT)} try=${attempt} cause=${fetchFailedCause(e) || "unknown"}`;
}
const causeLogged = new Set<number>();
function logReadCauseOnce(e: unknown, attempt: 1 | 2): void {
  if (causeLogged.has(attempt) || !process.env.VERCEL) return;
  causeLogged.add(attempt);
  try { console.warn(readCauseLine(e, attempt)); } catch { /* 記録だけ */ }
}
const retryCount = { ok: 0, ng: 0 };
let retryLoggedAt = 0;
/** 試験・点検用: fetch failed の読み直しの回数（ok＝2回目で読めた・ng＝2回目も落ちた） */
export function rolloutRetryCounts(): { ok: number; ng: number } { return { ...retryCount }; }
export async function readTableRetryOnFetchFailed(
  read: TableRead,
  waitMs = FETCH_FAILED_RETRY_MS,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((res) => setTimeout(res, ms)),
): Promise<{ rows: RolloutOverride[] | null; retried: boolean; thrown: boolean; message: string }> {
  const once = async (): Promise<{ rows: RolloutOverride[] | null; err: unknown; thrown: boolean }> => {
    try {
      const { data, error } = await read();
      if (error) return { rows: null, err: error, thrown: false };
      // 2027-01-01 統括役（#2197 ②・試験 llm-cassette-alt-stream-usage の「overrides.find is not a function」）: 返りが配列でない時（偽の fetch が別の答えを返した・壊れた中継）は
      //   読めない扱い（読み直さない・前に読めた行を使う＝12/08 の決まり）。前は配列でない物をそのまま表として覚え、stageOf の .find で落ちていた
      if (data != null && !Array.isArray(data)) return { rows: null, err: new Error(`rollout_overrides の返りが配列でない（${typeof data}）`), thrown: false };
      return { rows: (data ?? []) as RolloutOverride[], err: null, thrown: false };
    } catch (e) { return { rows: null, err: e, thrown: true }; }
  };
  const msgOf = (e: unknown) => (e && typeof e === "object" && "message" in e ? String((e as { message?: unknown }).message ?? "") : String(e ?? ""));
  const first = await once();
  if (first.rows) return { rows: first.rows, retried: false, thrown: false, message: "" };
  if (!isFetchFailed(first.err)) return { rows: null, retried: false, thrown: first.thrown, message: msgOf(first.err) };
  logReadCauseOnce(first.err, 1);
  await sleep(waitMs);
  const second = await once();
  if (second.rows) retryCount.ok++; else retryCount.ng++;
  if (!second.rows && isFetchFailed(second.err)) logReadCauseOnce(second.err, 2);
  if (process.env.VERCEL && Date.now() - retryLoggedAt >= 60_000) {
    retryLoggedAt = Date.now();
    try { console.warn(`[switch-stage:no-ctx] read-retry ok=${retryCount.ok} ng=${retryCount.ng} copy=${ROLLOUT_COPY_ID}`); } catch { /* 記録だけ */ }
  }
  return second.rows
    ? { rows: second.rows, retried: true, thrown: false, message: "" }
    : { rows: null, retried: true, thrown: second.thrown, message: msgOf(second.err) };
}
/**
 * 2026-12-08 作業員C（統括役・A の見つけ「本番の warn に rollout_overrides を読めない: TypeError: fetch failed」）:
 *   読めない時（error の返り・例外）は前に読めた行をそのまま使う（今まで通り＝温まった実体は前の表で読めている）。
 *   冷えた実体（前の行が無い）は空の表を1分覚えていたのを、COLD_RETRY_MS（5秒）で読み直す形に変える（空の1分の間は段が env だけに倒れていた）。
 *   数を [switch-stage:no-ctx] read-error error=N cold_error=M に出す（本番だけ・1分に1回まで）
 */
export const COLD_RETRY_MS = 5_000;
const readErr = { error: 0, cold_error: 0 };
let readErrLoggedAt = 0;
function readFailed(nowMs: number): RolloutOverride[] {
  if (!cache?.rows.length) { readErr.cold_error++; cache = { at: nowMs - 60_000 + COLD_RETRY_MS, rows: [] }; if (coldEmptySince === null) coldEmptySince = Date.now(); }
  else { readErr.error++; cache = { at: nowMs, rows: cache!.rows }; }
  if (process.env.VERCEL && Date.now() - readErrLoggedAt >= 60_000) {
    readErrLoggedAt = Date.now();
    try { console.warn(`[switch-stage:no-ctx] read-error error=${readErr.error} cold_error=${readErr.cold_error} copy=${ROLLOUT_COPY_ID}`); } catch { /* 記録だけ */ }
  }
  return cache!.rows;
}
/** 試験・点検用: 表の読みの失敗の回数（error＝前の行で読めた・cold_error＝前の行が無く空） */
export function rolloutReadErrorCounts(): { error: number; cold_error: number } { return { ...readErr }; }
/**
 * 2026-12-25 作業員W2（台帳 #1487 の続き・記録だけ・答えは変えない）: 2回とも落ちた冷えた写し（前に読めた行が無い）は空の表を控える（readFailed）。
 *   その後の番の読みは、控えの5秒（STALE_OK の時は前に読めた行として5分・lastKnownOverrides が [] を返す）の間、空の表＝env だけで答える。
 *   [] は真なので loadOverridesSafe は倒れた印を付けず、read-error は落ちた読みの数で「空で答えた番の読み」の数ではない＝今は数えられない
 *   （12/24 00:09 JST の読み直しの後〜12/25 17時の本番ログ: 2回とも落ちたのは23回・11の口・物件検索の口が多い・目で読んだ2つの写しは
 *    1回目と2回目の読みが13分半離れた別の番に出た＝止まった実体をまたいだ見込み）。物件検索の口が読む名9つのうち6つは表 all・コードの既定 off。
 *   番の読みが空の控えで答えた回数を [switch-stage:no-ctx] cold-empty-served に出す（本番だけ・1分に1回まで・数は写しの中の累計）。
 *     ctx＝番の入口（loadOverridesSafe・倒れた時の前の表も含む）／now＝stageOnNow／noctx＝入れ物の外の読み（noCtxTable）／since_ms＝空の控えになってからの ms
 *   印は readFailed の冷えた道で置き、表が読めたら消す（鍵が無い時の空・本当に空の表は印を置かない）。直し（空の控えで答えずに読み直す）は数を見てから
 */
let coldEmptySince: number | null = null;
const coldEmptyServed = { ctx: 0, now: 0, noctx: 0 };
let coldEmptyLoggedAt = 0;
/** 今の控えが「2回とも落ちた後の空」か（印があり、控えの行が空） */
export function rolloutColdEmptyNow(): boolean { return coldEmptySince !== null && !cache?.rows.length; }
/** 番の読みが受け取った表（rows）が空で、今の控えが2回とも落ちた後の空なら数える（それ以外は何もしない・投げない） */
export function noteColdEmptyServed(where: "ctx" | "now" | "noctx", rows: ReadonlyArray<unknown> | null | undefined): void {
  try {
    if (!rows || rows.length > 0 || !rolloutColdEmptyNow()) return;
    coldEmptyServed[where]++;
    if (!process.env.VERCEL || Date.now() - coldEmptyLoggedAt < 60_000) return;
    coldEmptyLoggedAt = Date.now();
    console.warn(coldEmptyServedLine());
  } catch { /* 記録だけ */ }
}
/** cold-empty-served の1行（試験用に文を返す） */
export function coldEmptyServedLine(nowMs = Date.now()): string {
  const since = coldEmptySince === null ? "none" : String(Math.max(0, nowMs - coldEmptySince));
  return `[switch-stage:no-ctx] cold-empty-served ctx=${coldEmptyServed.ctx} now=${coldEmptyServed.now} noctx=${coldEmptyServed.noctx} since_ms=${since} copy=${ROLLOUT_COPY_ID}`;
}
/** 試験・点検用: 空の控えで答えた番の読みの回数 */
export function rolloutColdEmptyServedCounts(): { ctx: number; now: number; noctx: number } { return { ...coldEmptyServed }; }
export async function stageOnNow(name: string, conversationId: string | null | undefined, defaultStage: Stage = { kind: "off" }): Promise<boolean> {
  // 2026-12-24 作業員W1（SHADOW_STAGE_ON_NOW・既定 off）: 影の比べの入れ物の中で影が上書きした名だけ、その行で読む（口は switch-stage の brainShadowOverrideOf・本番と試験は null＝今と同じ）
  const sh = (globalThis as { __brainShadowOverrideOf?: (n: string) => RolloutOverride | null }).__brainShadowOverrideOf?.(name) ?? null;
  const rows = sh ? [sh] : await loadRolloutOverrides();
  if (!sh) noteColdEmptyServed("now", rows); // 2026-12-25 作業員W2（#1487 の続き・記録だけ）: 空の控えで答えた数
  return stageOn(name, conversationId, process.env, rows, defaultStage);
}
