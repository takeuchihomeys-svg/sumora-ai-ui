// scripts/lib/must-do-pillars.ts — 絶対リスト（台帳の【絶対・柱N】）の止まりの事実と、流れの点検 must_do_pillar_stall の判定（LLM なし・DB は work_items の軽い読み3〜6つ）
//
// 2026-12-27 統括役（台帳 #1949・柱8・竹内さん 12/26 0時台「途中で放棄して別のことやって…めっちゃ絶対やらなあかんことをリストに入れといてほしい」KB 8a553342・
//   12/23 の決め「詰まりは見つけて自己改善の土台に」KB 9e0ef8e5）:
//   絶対リストの赤（今やる1つが24時間動かない・手が空いている）と「1人1つの守り」は、セッションを開いた時の記憶の hook
//   （~/.claude/hooks/sync-sumora-memory.js の printMustDoPillars）だけが出していた。check-improve-flow --ledger は見ない＝3時間ごとの点検でも朝でも台帳に入らず、
//   手で見ない時は見逃す。12/27 19時の見回りで手で見つけた実物:
//     ① 柱6 の今が #598（試験中）のまま、W1 が #1943 を作り始める所だった（作りかけ2本・W1 が #598 を todo に戻して1本に）
//     ② 柱8 の今 #1880 が台帳では todo（未着手・順番待ち）のまま、作った 288f61018 はもう main に入っていた（段の書き漏れ・統括役が on に直した）
//     ③ W1 は #1943（柱6 の子）を作っているのに、柱6 の今は並びの一番前の #1491（作った・off）＝絶対リストの「今」が本当の今と違う
//   読みは hook と同じ: 柱の子＝parent_id・並び＝pillar_order の小さい順（無い物は後ろ・同じなら id 順）・今やる1つ＝done／dropped／on でない子の一番前・
//   進んだ時刻＝progress_at（段が前に進んだ・sha・試験・本番の数が変わった時だけ DB のトリガーが付ける＝注記では動かない）・無ければ作った時刻。
//   hook に無い3つ（作った・off／試験通過のまま動かない・柱の下に無い作りかけ・今と違う行の作り中）を足した。
//   台帳は木（柱 → 子 → 孫）: 12/27 の #1931（作業員W2）・#1944（統括役）は柱7 の今 #1882 の子（柱の孫）。hook は柱の直接の子しか見ない＝孫は絶対リストに出ない。
//     ここでは親をたどって柱に着く作りかけを「柱の下にある」と数え（6段まで）、今の行の進みはその行と、その下で動いている作りかけの一番新しい進みで見る
//     （今の #1882 が作った・off のままでも、下の孫が昨日試験に進んでいれば止まりではない）。今の行の下を作っている作り中は、今と違う行に数えない。
//   線: 作り中・試験中は24時間（hook と同じ）。作った・off／試験通過は48時間（夜の試験を1回逃した＋余裕＝作ってから試験にも on にも進まない形）。
//   竹内さん待ち（waiting_owner）・詰まった（blocked）の今は赤にしない（竹内さんの答えか詰まりの行が別に見る）。子が無い・全部済みの柱も赤にしない（hook は文字の読みに戻る）。
//   今と違う行の作り中は、柱の今が置いて行かれた段（未着手・作った・off・試験通過）の時だけ赤（試験中・竹内さん待ち・詰まった の今は、待つ間に次を作るのが正しい）。
//   数える人＝柱の持ち主と柱の今の持ち主（今いない作業員W3 等の古い作りかけは整理の点検 tidy の「今いない持ち主」が見る＝ここでは数えない）。
//   作り中の数は building だけ（試験中は試験の順番待ち＝hook の [1人1つの守り] と同じ）。
//
// 2026-12-31 統括役（台帳 #2083・柱8・KB 9e0ef8e5「ボトルネックは見つけ次第埋める」・ec8cb2ad「止まりを見逃さない」）:
//   進みの線は進んだ時刻だけで見るので、夜の試験や朝の数を待つ試験中の今が見回りのたびに赤になり、本当の止まりと見分けにくかった
//   （12/29〜12/31 の見回りで 柱2 #1832・柱4 #1966 を毎回読み直した）。今やる1つの blocker の頭に「待ち: MM/DD HH:MM 何の数」（JST）があれば、
//   その時刻＋MUST_DO_WAIT_GRACE_HOURS までは待ちと出す（赤にしない・判定の文に出す）。過ぎたら赤に戻る＝持ち主が数を読んで進めるか次の時刻を書き直す。
//   時刻の無い待ち（「12/30 朝」）・崩れた書式（13/40・25:00）・MUST_DO_WAIT_MAX_AHEAD_HOURS より先の時刻は赤のまま（見逃さない側・赤の文に訳を足す）。
//   待ちは進みの線（stale_active・stale_made）だけに効く。手が空いている・1人1つ・柱の下に無い・今と違う行の作り中は変えない。
//   hook（~/.claude/hooks/sync-sumora-memory.js の printMustDoPillars）も同じ決まりの写しを持つ（変える時は両方）。
import type { SupabaseClient } from "@supabase/supabase-js";

/** 柱の行の題の頭（hook と同じ「【絶対・柱*」） */
export const PILLAR_TITLE_PREFIX = "【絶対・柱";
/** 作り中・試験中の今やる1つが進まない線（時間・hook と同じ） */
export const MUST_DO_ACTIVE_STALE_HOURS = 24;
/** 作った・off／試験通過の今やる1つが進まない線（時間・夜の試験を1回逃した＋余裕） */
export const MUST_DO_MADE_STALE_HOURS = 48;
/** 読みの上限（PostgREST の 1,000行切れの手前・届いたら切れたとみなして読めない扱い） */
export const MUST_DO_READ_LIMIT = 900;
/** 親をたどる段の数（柱 → 子 → 孫 → … ・輪になった親も止める） */
export const MUST_DO_MAX_DEPTH = 6;
/** 柱に着かない親を読み足す回数（1回で1段上がる） */
export const MUST_DO_ANCESTOR_ROUNDS = 4;
/** 待ちの時刻を過ぎてもまだ赤にしない幅（時間・朝の数が少し遅れる・見る人が起きる前の分・#2083） */
export const MUST_DO_WAIT_GRACE_HOURS = 6;
/** 待ちの時刻として受け取る先の上限（時間・これより先は長すぎる待ち＝赤のまま・次の区切りの時刻を書く・#2083） */
export const MUST_DO_WAIT_MAX_AHEAD_HOURS = 72;
/** 待ちの書き方の頭（blocker の最初・#1966 の形「待ち: 12/31 06:40 地図の朝の数…」） */
export const MUST_DO_WAIT_PREFIX_RE = /^待ち[:：]\s*/;

export type PillarRow = { id: number; title: string; owner: string | null };
/** blocker＝詰まり・待ちの欄（「待ち: MM/DD HH:MM 何の数」なら時刻まで待ち・#2083）。古い読みの事実には無いことがある */
export type PillarKid = { id: number; title: string; stage: string; owner: string | null; created_at: string; progress_at: string | null; parent_id: number | null; pillar_order: number | null; blocker?: string | null };
export type WipRow = { id: number; title: string; stage: string; owner: string | null; parent_id: number | null; created_at?: string | null; progress_at?: string | null };
/** 作りかけから柱までの途中の親のうち、kids・wip に無い行（済みの子・柱でない親など）。親をたどるためだけに使う */
export type AncestorRow = { id: number; parent_id: number | null; title?: string | null; stage?: string | null };
/** pillars＝済みでない柱の行／kids＝柱の子のうち済みでない物（done・dropped・on を除く）／wip＝柱の行でない building・testing の行／ancestors＝途中の親 */
export type MustDoFact = { pillars: PillarRow[]; kids: PillarKid[]; wip: WipRow[]; ancestors?: AncestorRow[] };

export type MustDoKind = "stale_active" | "stale_made" | "idle" | "over_building" | "off_list" | "now_mismatch";
export type MustDoFinding = { kind: MustDoKind; pillar: string | null; id: number | null; owner: string; hours?: number; ids?: number[]; text: string };
/** 進みの線を越えたが、予定の時刻のある数待ちで赤にしなかった今（判定の文に出す） */
export type MustDoWaitItem = { pillar: string; id: number; owner: string; label: string; hours: number };
/** blocker の待ちの読み。none＝待ちの書き方でない／no_time＝「待ち:」はあるが時刻が無い／bad＝崩れ・先すぎる／at＝読めた（atMs＝UTC の ms・label＝"MM/DD HH:MM"） */
export type MustDoWaitRead =
  | { kind: "none" }
  | { kind: "no_time"; text: string }
  | { kind: "bad"; text: string; why: string }
  | { kind: "at"; atMs: number; label: string; text: string };

const H = 3_600_000;
const JST_MS = 9 * H;
const pad2 = (x: number) => String(x).padStart(2, "0");

/** blocker の「待ち: MM/DD HH:MM 何の数」を読む（純関数・JST・年は今に一番近い年＝12/31 に 01/01 は来年）。時刻が2つ以上あれば最初の1つ */
export function mustDoWaitOf(blocker: string | null | undefined, nowMs: number): MustDoWaitRead {
  const s = String(blocker ?? "").trim();
  const head = s.match(MUST_DO_WAIT_PREFIX_RE);
  if (!head) return { kind: "none" };
  const rest = s.slice(head[0].length);
  const text = rest.slice(0, 60);
  const m = rest.match(/^(\d{1,2})\/(\d{1,2})\s+(\d{1,2})[:：](\d{2})(?!\d)/);
  if (!m) return { kind: "no_time", text };
  const [mo, d, hh, mi] = m.slice(1, 5).map(Number);
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || hh > 23 || mi > 59) return { kind: "bad", text, why: `月日か時刻が読めない（${m[0]}）` };
  const y0 = new Date(nowMs + JST_MS).getUTCFullYear();
  let best: number | null = null;
  for (const y of [y0 - 1, y0, y0 + 1]) {
    const local = Date.UTC(y, mo - 1, d, hh, mi);
    const back = new Date(local);
    if (back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) continue; // 2/30・閏年でない 2/29
    const at = local - JST_MS;
    if (best == null || Math.abs(at - nowMs) < Math.abs(best - nowMs)) best = at;
  }
  if (best == null) return { kind: "bad", text, why: `無い日付（${m[0]}）` };
  const label = `${pad2(mo)}/${pad2(d)} ${pad2(hh)}:${pad2(mi)}`;
  if (best - nowMs > MUST_DO_WAIT_MAX_AHEAD_HOURS * H) return { kind: "bad", text, why: `待ちの時刻 ${label} が ${MUST_DO_WAIT_MAX_AHEAD_HOURS}時間より先（長い待ちは赤のまま・次の区切りの時刻を書く）` };
  return { kind: "at", atMs: best, label, text };
}

/** 待ちの時刻＋幅の前か（この間は進みの線を越えても赤にしない） */
export const mustDoWaitHolds = (w: MustDoWaitRead, nowMs: number): w is Extract<MustDoWaitRead, { kind: "at" }> =>
  w.kind === "at" && nowMs < w.atMs + MUST_DO_WAIT_GRACE_HOURS * H;

/** 赤にした今の文に足す待ちの訳（待ちの書き方でない時は何も足さない） */
function waitNoteOf(w: MustDoWaitRead, nowMs: number): string {
  if (w.kind === "no_time") return "（待ちに時刻が無い＝「待ち: MM/DD HH:MM 何の数」と書けば時刻まで待ちと出る）";
  if (w.kind === "bad") return `（待ちの書き方が読めない: ${w.why}）`;
  if (w.kind === "at") return `（待ち ${w.label} を${Math.floor((nowMs - w.atMs) / H)}時間過ぎた＝数を読んで進めるか次の時刻を書く）`;
  return "";
}
const CLOSED: ReadonlySet<string> = new Set(["done", "dropped", "on"]);
const ACTIVE: ReadonlySet<string> = new Set(["building", "testing"]);
const MADE: ReadonlySet<string> = new Set(["built_off", "passed"]);
/** 今と違う行の作り中を赤にする今の段＝置いて行かれた今（未着手・作った・off・試験通過）。
 *  試験中・竹内さん待ち・詰まった の今は待っている間に次を作るのが正しい（12/27 W2: 柱1 の今 #1835 が試験中の間に #1941 を作る）＝赤にしない。
 *  作り中の今（別の人）は並びが合っている＝赤にしない */
const LEFT_BEHIND: ReadonlySet<string> = new Set(["todo", "built_off", "passed"]);
// built_off の正本は scripts/work-items.ts（台帳の段の日本語の言い方の違いだけ・2027-01-02 #2252）
const STAGE_JA: Readonly<Record<string, string>> = { todo: "未着手", building: "作り中", built_off: "作った・off", testing: "試験中", passed: "試験通過", waiting_owner: "竹内さん待ち", blocked: "詰まった", on: "on", done: "済み", dropped: "やめた" };
const NO_OWNER = "持ち主なし";
const who = (o: string | null | undefined) => (o ?? "").trim() || NO_OWNER;
const stageJa = (s: string) => STAGE_JA[s] ?? s;
const isPillarTitle = (t: string | null | undefined) => String(t ?? "").startsWith(PILLAR_TITLE_PREFIX);
const msOf = (iso: string | null | undefined) => { const t = Date.parse(String(iso ?? "")); return Number.isFinite(t) ? t : null; };
/** 柱の名（「【絶対・柱8】やり切る…」→「柱8」） */
export const pillarName = (title: string) => title.match(/^【絶対・(柱\d+)】/)?.[1] ?? title.slice(0, 8);

/** 柱の今やる1つ（済みでない子のうち並びが一番前）。子が無い・全部済みは null */
export function currentKid(kids: ReadonlyArray<PillarKid>, pillarId: number): PillarKid | null {
  const open = kids.filter((k) => Number(k.parent_id) === Number(pillarId) && !CLOSED.has(k.stage) && !isPillarTitle(k.title));
  open.sort((a, b) => {
    const oa = a.pillar_order ?? Number.POSITIVE_INFINITY, ob = b.pillar_order ?? Number.POSITIVE_INFINITY;
    if (oa !== ob) return oa < ob ? -1 : 1;
    return a.id - b.id;
  });
  return open[0] ?? null;
}

/** 行から親をたどって柱に着くか（純関数）。着いたら { pillar＝柱の id, via＝柱のすぐ下の行（その行自身が柱の子ならその行） }・着かなければ null */
export function pillarPathOf(id: number, f: MustDoFact): { pillar: number; via: number } | null {
  const pillarIds = new Set(f.pillars.map((p) => Number(p.id)));
  const parentOf = new Map<number, number | null>();
  for (const a of f.ancestors ?? []) parentOf.set(Number(a.id), a.parent_id == null ? null : Number(a.parent_id));
  for (const w of f.wip) parentOf.set(Number(w.id), w.parent_id == null ? null : Number(w.parent_id));
  for (const k of f.kids) parentOf.set(Number(k.id), k.parent_id == null ? null : Number(k.parent_id));
  let cur = Number(id);
  const seen = new Set<number>();
  for (let d = 0; d < MUST_DO_MAX_DEPTH; d++) {
    if (seen.has(cur)) return null;
    seen.add(cur);
    const p = parentOf.get(cur);
    if (p == null) return null;
    if (pillarIds.has(p)) return { pillar: p, via: cur };
    cur = p;
  }
  return null;
}

/** 絶対リストの止まりを全部（純関数）。並び: 柱ごとの今（進まない・手が空いている）→ 1人1つ → 柱の下に無い作りかけ → 今と違う行の作り中 */
export function mustDoStalls(f: MustDoFact, nowMs: number): MustDoFinding[] {
  return scanMustDo(f, nowMs).out;
}

/** 進みの線を越えたが、blocker の待ちの時刻＋幅の前なので赤にしなかった今（純関数・#2083） */
export function mustDoWaits(f: MustDoFact, nowMs: number): MustDoWaitItem[] {
  return scanMustDo(f, nowMs).waits;
}

function scanMustDo(f: MustDoFact, nowMs: number): { out: MustDoFinding[]; waits: MustDoWaitItem[] } {
  const out: MustDoFinding[] = [];
  const waits: MustDoWaitItem[] = [];
  const pillarById = new Map(f.pillars.map((p) => [Number(p.id), p] as const));
  const wip = f.wip.filter((w) => !isPillarTitle(w.title) && ACTIVE.has(w.stage));
  const busy = new Set(wip.map((w) => who(w.owner)));
  const path = new Map(wip.map((w) => [w.id, pillarPathOf(w.id, f)] as const));
  const cur = new Map<number, PillarKid | null>();
  for (const p of f.pillars) cur.set(Number(p.id), currentKid(f.kids, p.id));
  /** 今の行の下（孫より下も）で動いている作りかけの一番新しい進み（ms） */
  const belowMove = new Map<number, number>();
  for (const w of wip) {
    const pp = path.get(w.id);
    if (!pp || pp.via === w.id) continue;
    const t = msOf(w.progress_at) ?? msOf(w.created_at);
    if (t != null) belowMove.set(pp.via, Math.max(belowMove.get(pp.via) ?? 0, t));
  }
  const people = new Set<string>();
  for (const p of f.pillars) {
    if (p.owner) people.add(who(p.owner));
    const c = cur.get(Number(p.id));
    if (c?.owner) people.add(who(c.owner));
  }
  for (const p of f.pillars) {
    const c = cur.get(Number(p.id));
    if (!c) continue;
    const name = pillarName(p.title);
    const owner = who(c.owner);
    const own = msOf(c.progress_at) ?? msOf(c.created_at) ?? nowMs;
    const below = belowMove.get(c.id);
    const last = Math.max(own, below ?? 0);
    const h = Math.floor((nowMs - last) / H);
    const belowNote = below != null && below > own ? `（下の作りかけの進みで数えた）` : "";
    const activeStale = ACTIVE.has(c.stage) && h >= MUST_DO_ACTIVE_STALE_HOURS;
    const madeStale = MADE.has(c.stage) && h >= MUST_DO_MADE_STALE_HOURS;
    if (activeStale || madeStale) {
      const w = mustDoWaitOf(c.blocker, nowMs);
      if (mustDoWaitHolds(w, nowMs)) { waits.push({ pillar: name, id: c.id, owner, label: w.label, hours: h }); continue; }
      const note = `${belowNote}${waitNoteOf(w, nowMs)}`;
      if (activeStale) out.push({ kind: "stale_active", pillar: name, id: c.id, owner, hours: h, text: `${name} の今 #${c.id}（${stageJa(c.stage)}・${owner}）が ${h}時間進んでいない${note}` });
      else out.push({ kind: "stale_made", pillar: name, id: c.id, owner, hours: h, text: `${name} の今 #${c.id}（${stageJa(c.stage)}・${owner}）が ${h}時間 試験にも on にも進んでいない${note}` });
    } else if (c.stage === "todo" && (owner === NO_OWNER || !busy.has(owner))) {
      out.push({ kind: "idle", pillar: name, id: c.id, owner, text: owner === NO_OWNER ? `${name} の今 #${c.id}（未着手）に持ち主が無い` : `${name} の今 #${c.id} は未着手で、${owner} に作り中・試験中が1本も無い（手が空いている）` });
    }
  }
  const building = new Map<string, number[]>();
  for (const w of wip) {
    if (w.stage !== "building") continue;
    const o = who(w.owner);
    if (!people.has(o)) continue;
    building.set(o, [...(building.get(o) ?? []), w.id]);
  }
  for (const [o, ids] of building) {
    if (ids.length >= 2) out.push({ kind: "over_building", pillar: null, id: null, owner: o, ids, text: `${o} の作り中が ${ids.length}本（${ids.map((i) => `#${i}`).join("・")}）＝1人1つを越えている` });
  }
  for (const w of wip) {
    const o = who(w.owner);
    if (!people.has(o) || path.get(w.id)) continue;
    out.push({ kind: "off_list", pillar: null, id: w.id, owner: o, text: `#${w.id}（${stageJa(w.stage)}・${o}）が柱の下に無い＝絶対リストに無い作りかけ` });
  }
  for (const w of wip) {
    if (w.stage !== "building") continue;
    const o = who(w.owner);
    const pp = path.get(w.id);
    if (!people.has(o) || !pp) continue;
    const c = cur.get(pp.pillar);
    if (!c || pp.via === c.id || !LEFT_BEHIND.has(c.stage)) continue;
    const name = pillarName(pillarById.get(pp.pillar)!.title);
    const under = pp.via === w.id ? "" : `（柱の子 #${pp.via} の下）`;
    out.push({ kind: "now_mismatch", pillar: name, id: w.id, owner: o, text: `${o} は #${w.id}${under} を作っているのに、${name} の今は並びの一番前の #${c.id}（${stageJa(c.stage)}）＝絶対リストの今が本当の今と違う` });
  }
  return { out, waits };
}

const headList = (xs: string[], n: number) => (xs.length > n ? `${xs.slice(0, n).join("／")} ほか${xs.length - n}` : xs.join("／"));

/** 流れの点検 must_do_pillar_stall の判定。undefined＝読んでいない・null＝読めなかった（どちらも？） */
export function mustDoPillarVerdict(f: MustDoFact | null | undefined, nowMs: number): { state: "ok" | "bad" | "unknown"; why: string } {
  if (f === undefined) return { state: "unknown", why: "読んでいない" };
  if (!f) return { state: "unknown", why: `台帳（work_items の柱・柱の子・作りかけ・途中の親）を読めなかったか、${MUST_DO_READ_LIMIT}行に届いて切れた` };
  if (!f.pillars.length) return { state: "unknown", why: `柱の行（題が「${PILLAR_TITLE_PREFIX}」で始まる済みでない行）が0＝題の形が変わったか読み違い` };
  const nowText = f.pillars.map((p) => {
    const c = currentKid(f.kids, p.id);
    return `${pillarName(p.title)} ${c ? `#${c.id}（${stageJa(c.stage)}）` : "子なし"}`;
  });
  const { out: found, waits } = scanMustDo(f, nowMs);
  const waitText = waits.length ? `／待ち ${waits.length}（${headList(waits.map((w) => `${w.pillar} #${w.id} は ${w.label} の数の待ち・進み ${w.hours}時間前`), 4)}・時刻＋${MUST_DO_WAIT_GRACE_HOURS}時間まで赤にしない）` : "";
  const base = `柱 ${f.pillars.length}本の今: ${nowText.join("・")}／柱でない作りかけ ${f.wip.filter((w) => !isPillarTitle(w.title)).length}本${waitText}`;
  if (found.length) return { state: "bad", why: `絶対リストの止まり ${found.length}（${headList(found.map((x) => x.text), 6)}）／${base}` };
  return { state: "ok", why: base };
}

/** 事実を読む（work_items の軽い読み: 柱・柱の子・作りかけ・柱に着かない途中の親を段ごとに。どれかが読めない／上限に届いたら null） */
export async function mustDoPillarFacts(sb: SupabaseClient): Promise<MustDoFact | null> {
  const pq = await sb.from("work_items").select("id,title,owner").like("title", `${PILLAR_TITLE_PREFIX}%`).not("stage", "in", "(done,dropped)").order("title", { ascending: true }).limit(50);
  if (pq.error || !pq.data) return null;
  const pillars = pq.data as PillarRow[];
  if (!pillars.length) return { pillars: [], kids: [], wip: [], ancestors: [] };
  const kq = await sb.from("work_items").select("id,title,stage,owner,created_at,progress_at,parent_id,pillar_order,blocker").in("parent_id", pillars.map((p) => p.id)).not("stage", "in", "(done,dropped,on)").order("id", { ascending: true }).limit(MUST_DO_READ_LIMIT);
  if (kq.error || !kq.data || kq.data.length >= MUST_DO_READ_LIMIT) return null;
  const wq = await sb.from("work_items").select("id,title,stage,owner,parent_id,created_at,progress_at").in("stage", ["building", "testing"]).not("title", "like", `${PILLAR_TITLE_PREFIX}%`).order("id", { ascending: true }).limit(MUST_DO_READ_LIMIT);
  if (wq.error || !wq.data || wq.data.length >= MUST_DO_READ_LIMIT) return null;
  const kids = kq.data as PillarKid[];
  const wip = wq.data as WipRow[];
  const known = new Set<number>([...pillars, ...kids, ...wip].map((r) => Number(r.id)));
  const ancestors: AncestorRow[] = [];
  let need = [...new Set(wip.map((w) => w.parent_id).filter((p): p is number => p != null && !known.has(Number(p))).map(Number))];
  for (let round = 0; round < MUST_DO_ANCESTOR_ROUNDS && need.length; round++) {
    const aq = await sb.from("work_items").select("id,parent_id,title,stage").in("id", need).order("id", { ascending: true }).limit(MUST_DO_READ_LIMIT);
    if (aq.error || !aq.data || aq.data.length >= MUST_DO_READ_LIMIT) return null;
    const got = aq.data as AncestorRow[];
    for (const a of got) { ancestors.push(a); known.add(Number(a.id)); }
    need = [...new Set(got.map((a) => a.parent_id).filter((p): p is number => p != null && !known.has(Number(p))).map(Number))];
  }
  return { pillars, kids, wip, ancestors };
}
