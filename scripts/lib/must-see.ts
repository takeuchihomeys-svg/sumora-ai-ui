// scripts/lib/must-see.ts — 絶対に見る物（流れの点検の一番上・セッションの始めの表示・毎朝）
// 2027-01-02 統括役（竹内さん 01/02 10時台「昨日試験から入れたやり方とかでも、改善して良くなったやり方とかでも、落ちてることとかって絶対あると思うから、
//   落ちひんように、ちゃんと仕組みとか土台整えるようにしといて、絶対見るものは絶対見るようにして」「絶対事項作っといてね」・KB b180ea8a・599027c6・
//   CLAUDE.md 絶対ルール 9・10・台帳 #2283）
//   なぜ: 流れの点検は詰まり 104種類・01/02 10時台で赤 43/123。絶対の物（外れの層の書き込みが一度も入っていない・見張りが見るだけで戻さない・本物の外れの
//   晩の試験が流れていない）が赤の山に埋もれた。見張りを足すほど埋もれる＝絶対ルールに結んだ物だけをこの一覧に置き、先頭と始めの表示に必ず出す。
//   形: 一覧は点検の id を並べるだけ（判定は improve-flow-bottlenecks.ts の行のまま＝正本は1つ）。足す時は「どの絶対ルールの何が落ちるのを見るか」を書く。
//   増やしすぎない（MUST_SEE_MAX）＝埋もれない長さを守る。
import type { FlowResult } from "./improve-flow-bottlenecks";

export type MustSeeRule = "9 外れから学ぶ" | "10 入れた物を落とさない" | "10 やり切る";
/** always＝緑の時も1行の訳（数）を先頭に出す（出口の数のように、数そのものを毎回見る物だけ） */
export type MustSeeItem = { id: string; rule: MustSeeRule; why: string; always?: boolean };

/** 一覧の長さの上限（これより多いと絶対の物がまた埋もれる）。2027-01-02 統括役: 出口の数を一番上に足して 15→16（次に足す時は1つ外す） */
export const MUST_SEE_MAX = 16;
/** quality_daily に書く1行（始めの表示が読む・scope all・detail に全部） */
export const MUST_SEE_METRIC = "must_see:red";
/** 控えがこれより古ければ「点検が回っていない」として赤に数える（流れの点検は3時間ごと） */
export const MUST_SEE_STALE_HOURS = 6;

export const MUST_SEE: ReadonlyArray<MustSeeItem> = [
  // 2027-01-02 統括役（竹内さん 01/02「ちゃんと発見した土台組むようにってなんでならへんのかな」「見つかったんやったら全部反映するまでせえへんとあかへん」・KB 180ef0ef・台帳 #2253）:
  //   作る数と直した数は毎朝出ていたが、出口を通った数（自動で on）が無く、14日で1本だけなのに誰も気づかなかった。緑の時も数を先頭に出す
  { id: "exit_chain", rule: "10 やり切る", always: true, why: "作ったまま off が試験を通って on にならない限り、直しは1つも本番に効かない（14日で自動で on は1本だった）" },
  // ── 絶対ルール 9: 外れから学ぶ（KB 599027c6）──
  { id: "realmiss_nightly", rule: "9 外れから学ぶ", why: "本物の外れの番の晩の試験が流れないと、直しの効きを外れで確かめられない（01/01 は priority 5 で流れていなかった）" },
  { id: "exam_pdca_st2_misses_back", rule: "9 外れから学ぶ", why: "試験の外れを第2の竹内の予想の外れとして戻さないと、外れから学ぶ先が無い" },
  // 2027-01-02 統括役（竹内さん 01/02 10時台「ちゃんと試験統括するブレインも…連携できるようにしとらなあかんで」・台帳 #2294）: 試験の統括ブレインと第2の竹内のつなぎ目
  { id: "exam_pdca_st2_thoughts_scored", rule: "9 外れから学ぶ", why: "第2の竹内の考えを試験で採点しないと、試験の統括ブレインと第2の竹内がつながらない（考えが当たったか分からない）" },
  // 2027-01-02 作業員W1（#2293・統括役の頼み「一番効く1つだけ」）: 輪の手（①層を数える・②多い型に持ち主・④本物の外れの晩の試験・⑦段上げの候補の対）のまとめ。
  //   01/01 は①の書き込みが表の決まりに断られて0行のまま緑だった＝手が1つ切れると輪が止まる。手ごとの行は流れの点検に残し、ここは切れた手の名と次の1手を1行で出す
  { id: "miss_learn_loop", rule: "9 外れから学ぶ", why: "外れから学ぶ輪の手（層を数える・多い型に持ち主・本物の外れで off/on・段上げの候補の対）が1つでも黙って止まると、外れが次の直しにつながらない（01/01 は層の書き込みが0行のまま緑）" },
  // ── 絶対ルール 10: 入れた物を落とさない（KB b180ea8a）──
  { id: "night_zero_cost_jobs", rule: "10 入れた物を落とさない", why: "晩の仕事が黙って落ちる（01/01 は外れの層の書き込みが表の決まりに断られたのに緑だった）" },
  { id: "recurring_jobs_running", rule: "10 入れた物を落とさない", why: "繰り返す仕事が止まる・落ち続けると、入れた物が本番で動かない" },
  { id: "metric_families_flowing", rule: "10 入れた物を落とさない", why: "続けて書かれていた物差しが黙って止まると、効きも悪化も見えない" },
  { id: "watch_running", rule: "10 入れた物を落とさない", why: "見張りが見るだけ（dry）だと、入れた物で本番が悪くなっても戻さない" },
  { id: "switch_mark_place", rule: "10 入れた物を落とさない", why: "on にしたスイッチの印が本番に出ないなら、入れた物が届いていない" },
  { id: "shadow_lost_but_on", rule: "10 入れた物を落とさない", why: "本番の影の比べで負けた物を on のままにしない" },
  { id: "worker_merge_wait", rule: "10 入れた物を落とさない", why: "作業員の直しが main に入らないまま止まる" },
  // ── 絶対ルール 10: やり切る ──
  { id: "must_do_pillar_stall", rule: "10 やり切る", why: "絶対リストの今やる1つが止まる" },
  { id: "decision_ledger_row", rule: "10 やり切る", why: "竹内さんの決めに台帳の行が無いと、決めても忘れる" },
  { id: "owner_request_managed", rule: "10 やり切る", why: "竹内さんの頼みが持ち主のいないまま残る" },
  { id: "closed_without_measure", rule: "10 やり切る", why: "本番の数が出る前に閉じると、やり切ったか分からない" },
];

export type MustSeeRow = MustSeeItem & { state: FlowResult["state"] | "missing"; label: string; reason: string; next: string; owner: string; ledgerItem?: number };

/** 一覧の行ごとの状態（点検の結果を id で引く・結果に無い id は missing＝一覧が古い） */
export function mustSeeRows(results: ReadonlyArray<FlowResult>, list: ReadonlyArray<MustSeeItem> = MUST_SEE): MustSeeRow[] {
  const by = new Map(results.map((r) => [r.id, r] as const));
  return list.map((m) => {
    const r = by.get(m.id);
    if (!r) return { ...m, state: "missing", label: m.id, reason: "流れの点検にこの id の行が無い（一覧が古い・行の名を変えた）", next: "scripts/lib/must-see.ts の id を今の行に直す", owner: "統括役" };
    return { ...m, state: r.state, label: r.label, reason: r.why, next: r.next, owner: r.owner, ...(r.ledgerItem != null ? { ledgerItem: r.ledgerItem } : {}) };
  });
}

const mark = (s: MustSeeRow["state"]) => (s === "ok" ? "緑" : s === "bad" ? "赤" : s === "missing" ? "無" : "？");
/** 赤に数える物（赤・行が無い）。？は数えないが一覧には出す */
const isRed = (s: MustSeeRow["state"]) => s === "bad" || s === "missing";

/** 流れの点検の一番上に出す行（赤と？は1行ずつ訳と次の1手・緑は1行にまとめる） */
export function mustSeeLines(results: ReadonlyArray<FlowResult>, list: ReadonlyArray<MustSeeItem> = MUST_SEE): string[] {
  const rows = mustSeeRows(results, list);
  const top = rows.filter((r) => r.always), rest = rows.filter((r) => !r.always);
  const red = rows.filter((r) => isRed(r.state));
  const unk = rest.filter((r) => r.state === "unknown");
  const green = rest.filter((r) => r.state === "ok");
  const row = (r: MustSeeRow, w: number) => `- ${mark(r.state)}｜[${r.rule}] ${r.label.slice(0, 80)}｜${r.reason.slice(0, w)}｜なぜ絶対: ${r.why}｜→ ${r.next.slice(0, 120)}（${r.owner}${r.ledgerItem != null ? `・#${r.ledgerItem}` : ""}）`;
  return [
    `### 絶対に見る物（赤 ${red.length}/${rows.length}・CLAUDE.md 絶対ルール 9・10・KB 599027c6・b180ea8a・赤は新しい事より先に直す）`,
    // 出口の数（always）は緑でも一番上に数を出す（緑の時は訳と次の1手を付けない）
    ...top.map((r) => (r.state === "ok" ? `- 緑｜[${r.rule}] ${r.label.slice(0, 80)}｜${r.reason.slice(0, 360)}` : row(r, 360))),
    ...[...red.filter((r) => !r.always), ...unk].map((r) => row(r, 140)),
    ...(green.length ? [`- 緑 ${green.length}: ${green.map((r) => r.id).join("・")}`] : []),
  ];
}

export type MustSeeSnapshot = { at: string; red: number; total: number; rows: Array<{ id: string; rule: MustSeeRule; state: string; label: string; reason: string; next: string; owner: string; ledgerItem?: number }> };

/** quality_daily に残す控え（始めの表示が読む・文は短く切る） */
export function mustSeeSnapshot(results: ReadonlyArray<FlowResult>, nowMs: number, list: ReadonlyArray<MustSeeItem> = MUST_SEE): MustSeeSnapshot {
  const rows = mustSeeRows(results, list);
  return {
    at: new Date(nowMs).toISOString(),
    red: rows.filter((r) => isRed(r.state)).length,
    total: rows.length,
    rows: rows.map((r) => ({ id: r.id, rule: r.rule, state: mark(r.state), label: r.label.slice(0, 80), reason: r.reason.slice(0, r.always ? 360 : 160), next: r.next.slice(0, 120), owner: r.owner, ...(r.ledgerItem != null ? { ledgerItem: r.ledgerItem } : {}) })),
  };
}

/** quality_daily の1行（day は JST の日・同じ日は上書き＝一番新しい回が残る） */
export function mustSeeQdRow(snap: MustSeeSnapshot, nowMs: number): { day: string; metric: string; scope: "all"; value: number; n: number; source: string; detail: MustSeeSnapshot } {
  const day = new Date(nowMs + 9 * 3_600_000).toISOString().slice(0, 10);
  return { day, metric: MUST_SEE_METRIC, scope: "all", value: snap.red, n: snap.total, source: "scripts/check-improve-flow.ts", detail: snap };
}

/** 一覧そのものの点検（id の重なり・長さ・訳の空）＝悪い一覧を止める */
export function mustSeeListProblems(list: ReadonlyArray<MustSeeItem> = MUST_SEE, knownIds?: ReadonlySet<string>): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const m of list) {
    if (seen.has(m.id)) out.push(`重なり: ${m.id}`);
    seen.add(m.id);
    if (!m.why.trim()) out.push(`訳が空: ${m.id}`);
    if (knownIds && !knownIds.has(m.id)) out.push(`流れの点検に無い id: ${m.id}`);
  }
  if (list.length > MUST_SEE_MAX) out.push(`長すぎる: ${list.length}（上限 ${MUST_SEE_MAX}＝埋もれる）`);
  return out;
}
