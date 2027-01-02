// scripts/lib/realmiss-lessons.ts — 本物の外れの表（realmiss）の比べの「悪くなった」と「両脚とも外れの同じ」を、統括の学びの下書きの入口にする（純関数・LLM 0・DB 0）
//
// 2027-01-02 W2（台帳 #1661 C2・統括役 01/02「C2 で進める（C1＋両脚とも外れの『同じ』も入口に入れる）」）:
//   なぜ: 学びの下書き（exam-lessons-shadow）が読むのは係の組と作業員の対の確かな悪化だけで、直近10晩は悪化がほぼ 0＝下書き 0 が続く。
//     本物の外れの表の比べ（scripts/brain-exam/results/<rt-on-MMDD>.realmiss-compare.json）には悪くなった 12/26 2・12/28 6・12/30 3・12/31 1 と、
//     main（本番と同じ）も全部 on も全部の回で外れた「同じ」が毎晩 16〜32問あるのに、学びには1本も入っていなかった（外れから学ぶ入口の抜け）。
//   理解の書面（決まり8）:
//     ①形＝合流（係の組・作業員の対の下書き と、本物の外れの表の下書き を、同じ下書きの一覧へ）。表の側は順に行う手
//       （晩の比べを読む → 悪くなった／両脚とも外れの組を選ぶ → その脚の答えの行から外れの段を作る → 問×外れの段で1本にまとめ、台帳に晩を足す →
//        新しい物は上限まで下書きにし、入らない物は数だけ残す）。晩ごとの台帳（exam-cache/exam-lessons-realmiss.json）は同じ晩を2回数えない。
//     ②前提: 入口＝比べの pairs（move・main/on の回と合格・場面・札）と std.refIds（参考の番）・組の答えの行（<label>{,-m,-a,-g,-x}.jsonl）。
//       悪くなった＝全部 on の脚の行で作る。両脚とも外れ＝main の脚（本番と同じ）の行で作る。
//       外れと答えの道は比べと同じ物差し（realmiss-compare.rowVerdictOf＝本番の下書きの文の道・accept と mustNot）で読む。試験の採点（score.pass）では読まない:
//       12/26〜12/31 の 92 候補のうち 7 は、試験の採点は合格（ブレインの道は正解）なのに、下書きの文の道が 2段:pickup／2段:check で比べでは外れだった
//       （score.pass だけを見ると「外れの段の記録が無い」で落ちていた）。外れの段は試験の採点でも外れた回があれば exam-miss-stage.summarizeMisses の段、
//       無ければ下書きの文の道だけが外れた「draft_route」。
//       例外: 答えの行が無い／比べの物差しで外れた回が無い／正解（spec）が読めない問題は書かない（訳を数える）。
//     ③入れ物: 下書きの行（ShadowLesson）は形を変えず、dedupe_key＝realmiss:<問>:<外れの段>・hits＝数えた晩の数。is_current は false のまま
//       （#2253 の関所を通るまで本番のブレインは読まない・DB に書くのは今まで通り CONDUCTOR_LESSONS_FROM_EXAM=on の時だけ）。
//     ④言い直し（私の要約）: 「本物の外れの表で悪くなった問と、本番も全部 on も外れ続けた問を、問×外れの段で1本の下書きにし、晩ごとに数だけ足す。
//       1回の晩の鎖で新しく下書きにするのは20本まで（竹内さんの番が先・数えた晩の多い順・前の晩をまとめて数えた回も20本まで）。入らない物は数だけ残し、3晩数えてから関所へ回す。」
//   止める: NIGHT_LESSONS_REALMISS=off（表の比べを入口にしない＝今まで通り）
import { STAGE_JA, summarizeMisses, type MissRowLite, type MissStage } from "./exam-miss-stage";
import { missKindOf, type ShadowLesson } from "./exam-lessons-shadow";
import { rowVerdictOf, type ExamRowLite, type RowVerdict, type SpecLite } from "./realmiss-compare";

export const REALMISS_LESSONS_SWITCH = "NIGHT_LESSONS_REALMISS";
export const realmissLessonsOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}) => (env[REALMISS_LESSONS_SWITCH] ?? "").trim().toLowerCase() !== "off";
/** 1晩に新しく下書きにする上限（統括役 01/02「例: 新しい物 20本まで・多い順」） */
export const REALMISS_NEW_CAP = 20;
/** 関所へ回す前に数える晩（統括役 01/02「3晩 shadow で数えてから関所」） */
export const REALMISS_GATE_NIGHTS = 3;

export type RealmissTallyLite = { n: number; pass: number };
export type RealmissPairLite = { id: string; scene?: string; move?: string; main?: RealmissTallyLite | null; on?: RealmissTallyLite | null };
export type RealmissCompareLite = { main?: string; on?: string; at?: string; pairs?: RealmissPairLite[]; std?: { refIds?: string[] } | null };
export type RealmissKind = "worse" | "bothFail";
/** 竹内さんの番（owner）・数え方の分からない番（none）・参考の番（ref） */
export type RealmissOwner = "owner" | "none" | "ref";
/** 書かなかった訳（noRows＝答えの行が無い・noMiss＝比べの物差しで外れた回が無い・accept＝正解が読めない・route＝答えの道が読めない） */
export type RealmissSkip = "noRows" | "noMiss" | "accept" | "route";
/** 下書きの文の道だけが外れた段（試験の採点は合格・比べの物差しで外れ） */
export const DRAFT_ROUTE_STAGE = "draft_route";
export const realmissStageJa = (stage: string) => (stage === DRAFT_ROUTE_STAGE ? "下書きの文の道" : STAGE_JA[stage as MissStage] ?? stage);
export type RealmissRow = MissRowLite & ExamRowLite;
export type RealmissCand = { key: string; id: string; kind: RealmissKind; owner: RealmissOwner; scene: string; stage: string; expected: string; got: string; missKind: ShadowLesson["miss_kind"] };

/** 両脚とも外れ＝main も全部 on も回があり、全部の回で外れた「同じ」 */
export const bothFailOf = (p: RealmissPairLite) => p.move === "同じ" && !!p.main && !!p.on && p.main.n > 0 && p.on.n > 0 && p.main.pass === 0 && p.on.pass === 0;

/**
 * 1晩の比べから下書きの候補（純）。悪くなった＝全部 on の脚・両脚とも外れ＝main の脚の行で外れの段を作る。
 *   ownerOf は比べの std.refIds（ある時はそれが先）の後に引く数え方（無ければ none）。書かなかった訳は tally に足す
 */
export function realmissCandsOf(o: {
  cmp: RealmissCompareLite;
  rowsOf: (side: "main" | "on", id: string) => ReadonlyArray<RealmissRow>;
  specOf: (id: string) => SpecLite | null;
  ownerOf?: ((id: string) => RealmissOwner) | null;
  tally?: Partial<Record<RealmissSkip, number>>;
  /** 1回の合否（既定は比べと同じ rowVerdictOf・試験で差し替える） */ verdictOf?: (r: RealmissRow, s: SpecLite) => RowVerdict;
}): RealmissCand[] {
  const skip = (k: RealmissSkip) => { if (o.tally) o.tally[k] = (o.tally[k] ?? 0) + 1; };
  const ref = new Set(o.cmp.std?.refIds ?? []);
  const owner = (id: string): RealmissOwner => (ref.has(id) ? "ref" : o.ownerOf?.(id) ?? "none");
  const out: RealmissCand[] = []; const seen = new Set<string>();
  for (const p of o.cmp.pairs ?? []) {
    const kind: RealmissKind | null = p.move === "悪くなった" ? "worse" : bothFailOf(p) ? "bothFail" : null;
    if (!kind || !p.id) continue;
    const spec = o.specOf(p.id);
    const expected = String(spec?.accept?.[0] ?? "").trim();
    if (!spec || !expected) { skip("accept"); continue; }
    const rows = o.rowsOf(kind === "worse" ? "on" : "main", p.id).filter((r) => r.id === p.id);
    if (!rows.length) { skip("noRows"); continue; }
    const vOf = o.verdictOf ?? ((r: RealmissRow, sp: SpecLite) => rowVerdictOf(r, sp));
    const fails = rows.map((r) => ({ r, v: vOf(r, spec) })).filter((x): x is { r: RealmissRow; v: Extract<RowVerdict, { ok: boolean }> } => !("skip" in x.v) && !x.v.ok);
    if (!fails.length) { skip("noMiss"); continue; }
    const cnt = new Map<string, number>(); for (const x of fails) cnt.set(x.v.label, (cnt.get(x.v.label) ?? 0) + 1);
    const got = [...cnt].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0].trim();
    if (!got || got === "?") { skip("route"); continue; }
    const s = summarizeMisses(fails.map((x) => x.r));
    const stage = s?.stage ?? DRAFT_ROUTE_STAGE;
    const key = `realmiss:${p.id}:${stage}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ key, id: p.id, kind, owner: owner(p.id), scene: p.scene || "-", stage, expected, got, missKind: missKindOf(expected, got, { id: p.id, line: s?.line ?? "" }) });
  }
  return out;
}

export type RealmissEntry = RealmissCand & { nights: string[]; first: string; last: string; drafted: boolean };
export type RealmissLedger = { v: 1; /** 数えた晩（比べの at の順） */ nights: Array<{ night: string; at: string }>; entries: Record<string, RealmissEntry> };
export type RealmissMerge = { ledger: RealmissLedger; already: boolean; counted: string[] };
export type RealmissAdmit = { ledger: RealmissLedger; added: string[]; leftover: string[] };
export const emptyRealmissLedger = (): RealmissLedger => ({ v: 1, nights: [], entries: {} });
const OWNER_RANK: Record<RealmissOwner, number> = { owner: 0, none: 1, ref: 2 };
const cloneLedger = (l: RealmissLedger): RealmissLedger => ({ v: 1, nights: [...l.nights], entries: Object.fromEntries(Object.entries(l.entries).map(([k, e]) => [k, { ...e, nights: [...e.nights] }])) });
const readLedger = (l: RealmissLedger | null | undefined): RealmissLedger => (l && l.v === 1 && Array.isArray(l.nights) && l.entries && typeof l.entries === "object" ? l : emptyRealmissLedger());

/** 1晩を台帳に数える（純・同じ晩は2回数えない・下書きにするかは決めない＝admitRealmissNew）。当たった物は晩を足し、中身は新しい晩の物にする */
export function mergeRealmissNight(prev: RealmissLedger | null | undefined, night: { night: string; at: string }, cands: ReadonlyArray<RealmissCand>): RealmissMerge {
  const base = readLedger(prev);
  if (base.nights.some((x) => x.night === night.night)) return { ledger: base, already: true, counted: [] };
  const l = cloneLedger(base);
  const counted: string[] = [];
  for (const c of cands) {
    if (counted.includes(c.key)) continue;
    const e = l.entries[c.key];
    if (e) l.entries[c.key] = { ...c, nights: e.nights.includes(night.night) ? e.nights : [...e.nights, night.night], first: e.first, last: night.night, drafted: e.drafted };
    else l.entries[c.key] = { ...c, nights: [night.night], first: night.night, last: night.night, drafted: false };
    counted.push(c.key);
  }
  l.nights = [...l.nights, night].sort((a, b) => a.at.localeCompare(b.at));
  return { ledger: l, already: false, counted };
}

/**
 * 1回（1晩の鎖）に新しく下書きにする物を決める（純）。候補＝まだ下書きでない物のうち、この回に数えた晩（among）に当たった物
 *   （前の回に入らなかった物も、また当たれば候補）。竹内さんの番 → 数え方の分からない番 → 参考の番・数えた晩の多い順・悪くなった → 両脚とも外れ・鍵の順で並べ、
 *   上限（既定 20）まで下書きにする。入らない物は数だけ残す（drafted=false のまま）
 */
export function admitRealmissNew(prev: RealmissLedger, among: ReadonlySet<string>, o: { cap?: number } = {}): RealmissAdmit {
  const l = cloneLedger(readLedger(prev));
  const waiting = Object.values(l.entries).filter((e) => !e.drafted && e.nights.some((n) => among.has(n)))
    .sort((a, b) => OWNER_RANK[a.owner] - OWNER_RANK[b.owner] || b.nights.length - a.nights.length || (a.kind === b.kind ? 0 : a.kind === "worse" ? -1 : 1) || a.key.localeCompare(b.key));
  const cap = Math.max(0, o.cap ?? REALMISS_NEW_CAP);
  const added = waiting.slice(0, cap).map((e) => { e.drafted = true; return e.key; });
  return { ledger: l, added, leftover: waiting.slice(cap).map((e) => e.key) };
}

/** 続けて数えた晩（台帳の晩の並びの最後から、その物が当たり続けた晩の数） */
export function realmissStreakOf(e: Pick<RealmissEntry, "nights">, ledger: Pick<RealmissLedger, "nights">): number {
  const has = new Set(e.nights);
  let n = 0;
  for (let i = ledger.nights.length - 1; i >= 0 && has.has(ledger.nights[i].night); i--) n++;
  return n;
}

/** 下書きの行（台帳の下書きの物だけ・hits＝数えた晩・is_current=false のまま）。120字の表の決まりに収める */
export function realmissDraftOf(e: RealmissEntry): ShadowLesson & { hits: number } {
  const kindJa = e.kind === "worse" ? "全部 on で悪化" : "本番も全部 on も外れ";
  const who = e.owner === "owner" ? "竹内さんの番" : e.owner === "ref" ? "参考の番" : "数え方の分からない番";
  const lesson = `${e.scene}の番で正解 ${e.expected} を ${e.got} にした（${e.id}・本物の外れ・${kindJa}・${e.nights.length}晩）`;
  return { source: "exam_shadow", source_conv: null, dedupe_key: e.key.slice(0, 200), scene: e.scene, stage: e.stage, expected_act: e.expected, got_act: e.got, miss_kind: e.missKind,
    lesson: [...lesson].slice(0, 120).join(""), situation_text: `本物の外れの表（${who}）${e.first}〜${e.last}・${e.nights.length}晩・外れの段 ${realmissStageJa(e.stage)}`, is_current: false, hits: e.nights.length };
}

/** 台帳の数（見張りと報告の1行が読む） */
export function realmissLedgerStats(l: RealmissLedger): { nights: number; entries: number; drafted: number; waiting: number; gateReady: number; byKind: Record<RealmissKind, number>; byOwner: Record<RealmissOwner, number> } {
  const es = Object.values(l.entries);
  const byKind: Record<RealmissKind, number> = { worse: 0, bothFail: 0 }, byOwner: Record<RealmissOwner, number> = { owner: 0, none: 0, ref: 0 };
  for (const e of es) { byKind[e.kind]++; byOwner[e.owner]++; }
  return { nights: l.nights.length, entries: es.length, drafted: es.filter((e) => e.drafted).length, waiting: es.filter((e) => !e.drafted).length,
    gateReady: es.filter((e) => e.drafted && e.nights.length >= REALMISS_GATE_NIGHTS).length, byKind, byOwner };
}
