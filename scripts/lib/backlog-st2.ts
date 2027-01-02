// scripts/lib/backlog-st2.ts — 放置の地図の「第2の竹内の見立て係」: 止まった台帳の行ごとに 残す／束ねる／やめる／聞く と確かさを決定論で出す（#2233 の子・LLM 0・DB 0・埋め込み 0・純関数）
//
// 2027-01-01 作業員W1（統括役の頼み・竹内さん 01/01 19〜20時台・そのまま）:
//   「これちゃんと土台作っていって強化していくように仕組みとしてちゃんとこだわって細部まで」（KB 2fc83c3a）
//   「第2の竹内とも協力してやっていくようにちゃんと仕組みとして土台強化しておいて。」（KB 09fb006e）
// 理解の書面（絶対ルール 8）:
//   ① 形: 1行ずつの写し（証拠 → 見立て → 確かさ → 動ける範囲）。流れの分かれ道ではない。証拠の型は上から順に1つを採る（先に当たった物が見立てを決める）
//   ② 前提: 入口＝一度も進んでいない未着手（ledger-flow-balance の untouchedTodos と同じ定め・14日）から竹内さんの頼みを外した行。
//      出口＝計画（plan.json）だけ。DB に書かない・行を閉じない（動くのは統括役）。例外: 済んだ行の出し直し・重ねでやめた題の出し直し・束の中の行・題に竹内さんの印がある行
//   ③ 入れ物: 計画の1行 {id, action, target, reason, certainty, authority, evidence[{type, ref}]}。確かさは backlog-queues の st2CertaintyOf、
//      動ける範囲は closeAuthority（名簿の ledger の actOn）をそのまま使う＝この係で線を引き直さない
//   ④ 言い直し: 第2の竹内が決定論の証拠だけで閉じ方を見立て、確かさが統括役の一人で動ける範囲を決める。分からない物と仮説のやめるは週1の選択式（#2227）へ問いの下書きにする
// 証拠の順（先に当たった物を採る）:
//   0 map_hole_root 地図の穴の行（題「地図の穴: <葉の鍵>」）で、葉の鍵が根の行の表（ST2_MAP_HOLE_ROOTS・統括役 01/02 の分け）に当たる → 根の行へ束ねる（根の行そのものは残す）
//     2027-01-02 作業員W1（統括役「「地図の穴」の行は、毎日の数が見張っていても、やめると次の朝に新しい行が立つ＝やめるでなく根の行へまとめる」）:
//     地図の穴の行は やめる を採らない（1〜3 のやめるは証拠の並びに残し、見立ては次の証拠へ）。地図の点検（mapDaily）は行の無い穴に毎朝行を足すので、やめると同じ鍵の行が立つ
//   1 kb_retired   行が指す竹内さんの決め（kb_ids・題の「KB xxxxxxxx」）が全部退役 → やめる（上書き済み）
//   2 redetect_done 同じ題の行がこの行を作る前に済んでいる → やめる（済んだ行の出し直し）
//   3 switch_*     題のスイッチ名: 台帳で on/済み → やめる（前提が古い）／やめた → やめる／開いた行 → 束ねる（その行で進める）
//   4 bundle_parent 親が開いた「束:」の行 → 束ねる（済み・束の中）
//   5 bundle_match 同じ柱の「束: 「<型>」」がある → 束ねる（その束へ）
//   6 same_head    同じ親・同じ題の頭の開いた行が他にある → 一番古い行へ束ねる（一番古い行は残す）
//   7 kb_current   行が指す竹内さんの決めが今も有効 → 残す
//   8 redetect_dropped 同じ題の行が重ねでやめられている → 残す（弱さがまだ出る）
//   9 records      竹内さんの言葉（決め・答え・指示）と語が重なる → 残す（仮説）
//  10 switch_absent 題のスイッチ名がコードにも台帳にも無い → 聞く
//  11 なし         → 聞く（材料なし）
// 並び（名簿 ledger の quality.order・統括役 01/01 20時台）: 柱の列の点（pillar-rank の rankScore・台本が渡す）＋その行の根が説明する外れの件数×ST2_MISS_PER。
//   外れの件数は弱い所の表（brain_weaknesses の fix_ref の #id）と外れの根の鍵（quality_daily root_layer の detail.ledger の鍵が題にある）から台本が数えて渡す
// 確かさ: 採った証拠が決定論（1〜8・10）なら direct。決めの段は「この行の閉じ方そのものを決めた」KB の段だけ: 上書きした新しい決め（1）・済んだ行の決め（2）・
//   束ねるは「同じ型は束ねる」の決め e237c114（4〜6）・行が指す決め（7）。スイッチの行の KB はスイッチを作る決めで、この行をやめる決めではないので数えない（3 は仮説どまり）。
//   言葉の重なり（9）は direct にしない。前例の当たり外れ（owner_questions の採点）と働き方の考え（takeuchi_thoughts の work）は語の重なりで数えて足す
import { closeAuthority, st2CertaintyOf, st2ConfidenceOf, auditSampleOf, BACKLOG_QUEUES, type CloseAction, type CloseAuthority, type St2Certainty, type St2Evidence } from "./backlog-queues";
import { askKeywordsOf, overlapScore, ASK_STOPWORDS } from "./ask-second-takeuchi";
import { isOwnerRequestRow } from "./stall-detectors";
import { HOLE_TITLE_HEAD, leafKeyOfTitle } from "./weak-leaf-ledger";

const D = 86_400_000;
const msOf = (s: string | null | undefined) => { const v = s ? Date.parse(s) : NaN; return Number.isFinite(v) ? v : null; };
/** 束ねる先にしてよい段（まだ作っている途中の行。on・passed は本番に入った行なので束ねる先にしない） */
const WORKING_STAGES: ReadonlySet<string> = new Set(["todo", "building", "built_off", "testing", "waiting_owner", "blocked"]);

/** 一度も進んでいない未着手の日数（ledger-flow-balance の UNTOUCHED_TODO_DAYS と同じ） */
export const ST2_UNTOUCHED_DAYS = 14;
/** 語の重なりで「当たった」とみなす線（重みの和・違う語の数）。語1つの重なりは数えない */
export const ST2_OVERLAP_MIN = 3;
export const ST2_OVERLAP_MIN_WORDS = 2;
/** 週1の選択式に出す問いの上限（#2227 の 10〜20番）と、任せた物の抜き取りの枠 */
export const ST2_WEEKLY_MAX = 20;
/**
 * 任せた物の抜き取りの問いの上限（問い＝見立て×証拠の型ごとに1問・抜き取った行を全部その問いに並べる）。
 * 2027-01-01 竹内さん（統括役の問2 の答え ア）: act から5件に1件を週1の選択式に出す。1行1問だと 83本で17問になり聞く物を押し出すので、型ごとにまとめる
 */
export const ST2_AUDIT_MAX = 8;
/**
 * 一人で動ける範囲の答え待ちの時に使う止め（holdAct）。2027-01-01 20時台に竹内さんが「おすすめですすめていって」＝ア（09fb006e を残し、e5927f92 は新しい決めで退役）と答えたので
 * 既定は外す（台本の既定は動かす側・--hold-act の時だけ止める）。竹内さんの頼みの行と消す物だけが owner_confirm、分かる×束ねる・残すは act（戻せる形）
 */
export const ST2_HOLD_ACT_KB: ReadonlyArray<string> = ["e5927f92", "09fb006e"];
/** 外れ1件の点（柱の列の点に足す）。根本の重み（pillar-rank の root 30）と並ぶよう、6件で根本1つ分 */
export const ST2_MISS_PER = 5;
/** 「同じ型は束ねる」の竹内さんの決め（束ねる見立ての段はこの行の今の段を読む） */
export const ST2_BUNDLE_RULE_KB = "e237c114";
/** 地図の穴の行の根の行（統括役 01/02 の分け「駅の進みは #1966、設備の欄は #701 へ #702 を」）。葉の鍵の頭 → 束ねる先。先が済み・やめた時は使わない */
export const ST2_MAP_HOLE_ROOTS: ReadonlyArray<{ head: string; target: number; why: string }> = [
  { head: "route:progress_60d/station=", target: 1966, why: "駅の進み（結果の数・直す手は駅の読みと一手の側）" },
  { head: "pickup:understand/kind=equip/", target: 701, why: "設備の欄が無い（同じ型・一番多い葉）" },
];
/** 台帳の行で語の重なりに効かない語（どの行にも出る） */
export const ST2_LEDGER_STOPWORDS: ReadonlySet<string> = new Set([...ASK_STOPWORDS, "返信", "確認", "番", "行", "欠け", "穴", "直し", "直す", "数え", "本番", "試験"]);

export type St2LedgerRow = {
  id: number; title: string | null; stage: string; origin: string | null; owner: string | null; parent_id: number | null;
  switch_name?: string | null; kb_ids?: ReadonlyArray<string> | null; created_at: string; done_at?: string | null; updated_at?: string | null;
  progress_at?: string | null; next_step?: string | null; blocker?: string | null;
  /** その行の根の鍵（work_items.root_keys・scripts/lib/root-keys.ts の形）。列が入るまでは読まない＝題の語で当てる（#2235 問1） */
  root_keys?: ReadonlyArray<string> | null;
};
export type St2Kb = { id8: string; priority: number | null; current: boolean; retiredBy?: string | null };
export type St2Record = { id: string; kind: string; quote: string; kb_ids?: ReadonlyArray<string> | null };
export type St2Thought = { id: string; scenes?: ReadonlyArray<string> | null; status: string; hit_n?: number | null; miss_n?: number | null; text: string };
/** 採点のある竹内さんへの問い（owner_verdict が 当たり／外れ:*）。text＝topic＋question */
export type St2Track = { id: string; text: string; hit: boolean };
export type St2Ctx = {
  /** 台帳の全部の行（軽い・id・題・段・親・kb_ids・日時） */
  rows: ReadonlyArray<St2LedgerRow>;
  /** id8 → 設計知見の段と現行か（行が指す KB と束ねるの決め） */
  kb: ReadonlyMap<string, St2Kb>;
  records?: ReadonlyArray<St2Record>;
  thoughts?: ReadonlyArray<St2Thought>;
  track?: ReadonlyArray<St2Track>;
  /** スイッチ名がコード（app・scripts）にあるか。無い時は switch_absent を出さない */
  switchInCode?: (name: string) => boolean;
  /** 柱の列の点（scripts/lib/pillar-rank.ts の rankScore を台本が渡す）。無い時は 0 */
  rankOf?: (r: St2LedgerRow) => number;
  /** その行の根が説明する竹内さんとの一致の外れの件数と出所（弱い所の表の fix_ref・外れの根の鍵）。無い時は 0 */
  missOf?: (r: St2LedgerRow) => { n: number; refs: ReadonlyArray<string> };
  nowMs: number;
};

export type St2EvidenceType =
  | "kb_retired" | "redetect_done" | "switch_closed" | "switch_dropped" | "switch_open" | "bundle_parent" | "bundle_match" | "same_head"
  | "kb_current" | "redetect_dropped" | "records" | "switch_absent" | "none" | "thoughts" | "track" | "miss_root" | "map_hole_root";
export type St2EvidenceItem = { type: St2EvidenceType; ref: string };
export type St2PlanRow = {
  id: number; parent_id: number | null; ageDays: number;
  /** 質への効き目の点（名簿 ledger の quality.order）＝柱の列の点＋外れの件数×ST2_MISS_PER。並びはこの点の高い順 */
  order: number; rank: number; miss: number;
  action: CloseAction; target: number | null; reason: string; basis: St2EvidenceType;
  certainty: St2Certainty; confidence: "高" | "中" | "低"; authority: CloseAuthority;
  /** 束の中の行（もう束ねてある・束が済んだら理由つきで閉じる） */
  already?: boolean;
  /** 一人で動ける見立て（act・reversible_only）を、竹内さんの答えが来るまで動かさず選択式の下書きにした（ST2_HOLD_ACT_KB） */
  held?: boolean;
  ownerRequest: boolean;
  evidence: St2EvidenceItem[];
  st2: St2Evidence;
};

const LEDGER_QUEUE = BACKLOG_QUEUES.find((q) => q.id === "ledger")!;

export const id8Of = (s: string | null | undefined) => (s ?? "").trim().toLowerCase().slice(0, 8);
const normTitle = (t: string | null | undefined) => (t ?? "").normalize("NFKC").replace(/\s+/g, " ").trim();
const mmdd = (s: string | null | undefined) => { const v = msOf(s); if (v == null) return "?"; const d = new Date(v + 9 * 3_600_000); return `${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`; };
const closedAtOf = (r: Pick<St2LedgerRow, "done_at" | "updated_at">) => msOf(r.done_at) ?? msOf(r.updated_at);

/** 題の頭（型の名）: 先頭の【…】か、最初の「:」の前の最初の語。無ければ null（型で束ねない） */
export function titleHeadOf(t: string | null | undefined): string | null {
  const s = normTitle(t);
  const br = s.match(/^【([^】]{2,20})】/);
  if (br) return `【${br[1]}】`;
  // 頭は 20字まで（型の名だけ・長い題の前半に物件や会話の値が入る事があるので拾わない）
  const m = s.match(/^([^:]{2,20}):/);
  if (!m) return null;
  const h = m[1].trim().split(" ")[0];
  return h.length >= 2 && !/^束$/.test(h) ? h : null;
}

/** 題と次の一手の1行目が指す設計知見の id8（kb_ids と「KB xxxxxxxx」） */
export function kbRefsOf(r: Pick<St2LedgerRow, "title" | "kb_ids" | "next_step">): string[] {
  const out = new Set<string>((r.kb_ids ?? []).map(id8Of).filter((x) => /^[0-9a-f]{8}$/.test(x)));
  const text = `${r.title ?? ""} ${(r.next_step ?? "").split("\n")[0]}`;
  for (const m of text.matchAll(/KB ([0-9a-f]{8})/g)) out.add(m[1]);
  return [...out].sort();
}

/** 題の中のスイッチ名（大文字と _ の続き・2語以上） */
export function switchNamesOf(t: string | null | undefined): string[] {
  return [...new Set([...(t ?? "").matchAll(/\b([A-Z][A-Z0-9]+(?:_[A-Z0-9]+)+)\b/g)].map((m) => m[1]))];
}

/**
 * 竹内さんの頼みの行（閉じるのは竹内さん）。定めは見張りと同じ1つ（stall-detectors の isOwnerRequestRow: origin owner_request・meeting・題の竹内さんの印）。
 * 2027-01-01 作業員W1（統括役の問2 の答え）: 自前の定めだと打ち合わせ（meeting）の行を任せる側に入れていた。見張りと割れないよう1つに寄せる
 */
export function ownerRequestOf(r: Pick<St2LedgerRow, "origin" | "title">): boolean {
  return isOwnerRequestRow({ origin: r.origin, title: normTitle(r.title) });
}

/** 「束: 「<型>」N 本（柱 #P の分…」の行を 型|柱 で引く表（開いた束だけ） */
export function bundleIndexOf(rows: ReadonlyArray<St2LedgerRow>): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of [...rows].sort((a, b) => a.id - b.id)) {
    if (!WORKING_STAGES.has(r.stage)) continue;
    const m = normTitle(r.title).match(/^束: 「(.+?)」\s*\d+\s*本[（(]柱 #(\d+) の分/);
    if (!m) continue;
    const key = `${m[1]}|${m[2]}`;
    if (!out.has(key)) out.set(key, r.id);
  }
  return out;
}
const isBundleRow = (r: St2LedgerRow | undefined) => !!r && /^束: /.test(normTitle(r.title));

/** 一度も進んでいない未着手（untouchedTodos と同じ定め）から竹内さんの頼み（origin）を外した行。古い順 */
export function st2LedgerQueueOf(rows: ReadonlyArray<St2LedgerRow>, nowMs: number, days = ST2_UNTOUCHED_DAYS): St2LedgerRow[] {
  return rows
    .filter((r) => r.stage === "todo" && msOf(r.progress_at) == null && (msOf(r.created_at) ?? nowMs) <= nowMs - days * D && r.origin !== "owner_request")
    .sort((a, b) => (msOf(a.created_at) ?? 0) - (msOf(b.created_at) ?? 0) || a.id - b.id);
}

/** 語の重なりの当たり（線を越えた物だけ・重い順） */
export function overlapHits<T>(rows: ReadonlyArray<T>, textOf: (r: T) => string, kws: ReadonlyArray<string>): Array<{ row: T; score: number; hit: string[] }> {
  return rows
    .map((row) => ({ row, ...overlapScore(textOf(row), kws) }))
    .filter((x) => x.score >= ST2_OVERLAP_MIN && x.hit.length >= ST2_OVERLAP_MIN_WORDS)
    .sort((a, b) => b.score - a.score);
}

type Pick1 = { action: CloseAction; target: number | null; reason: string; basis: St2EvidenceType; direct: boolean; kb: string[]; already?: boolean; prio?: number | null };

/** 台帳の行1本の見立て（証拠の順に1つを採る・採った証拠が確かさを決める） */
export function st2LedgerPlanRow(r: St2LedgerRow, ctx: St2Ctx, idx?: { bundles: Map<string, number>; byId: Map<number, St2LedgerRow> }): St2PlanRow {
  const byId = idx?.byId ?? new Map(ctx.rows.map((x) => [x.id, x]));
  const bundles = idx?.bundles ?? bundleIndexOf(ctx.rows);
  const evidence: St2EvidenceItem[] = [];
  const title = normTitle(r.title);
  const created = msOf(r.created_at) ?? ctx.nowMs;
  const kbRefs = kbRefsOf(r);
  const kbOf = (k: string) => ctx.kb.get(k);
  const others = ctx.rows.filter((x) => x.id !== r.id);
  const sameTitle = title ? others.filter((x) => normTitle(x.title) === title) : [];
  const head = titleHeadOf(r.title);
  const parent = r.parent_id != null ? byId.get(r.parent_id) : undefined;
  const picks: Pick1[] = [];

  // 0 地図の穴の行の根（2027-01-02 W1・統括役の分け）: 根の行の表に当たる葉は根の行へ束ねる（根の行そのものは残す＝ここへ束ねる）
  const isHoleRow = title.startsWith(HOLE_TITLE_HEAD);
  const holeLeaf = isHoleRow ? leafKeyOfTitle(title) : null;
  const holeRoot = holeLeaf ? ST2_MAP_HOLE_ROOTS.find((x) => holeLeaf.startsWith(x.head)) : undefined;
  if (holeRoot) {
    const tgt = byId.get(holeRoot.target);
    if (holeRoot.target === r.id) picks.push({ action: "keep", target: null, reason: `地図の穴の根の行（${holeRoot.why}・同じ型の穴の行をここへ束ねる）`, basis: "map_hole_root", direct: true, kb: [] });
    else if (tgt && WORKING_STAGES.has(tgt.stage)) picks.push({ action: "bundle", target: tgt.id, reason: `地図の穴の根の行 #${tgt.id}（${holeRoot.why}）へ束ねる（やめると次の朝に同じ鍵の行が立つ）`, basis: "map_hole_root", direct: true, kb: [] });
  }

  // 1 上書き済みの決め
  const kbKnown = kbRefs.map((k) => ({ k, v: kbOf(k) })).filter((x) => x.v);
  if (kbKnown.length && kbKnown.every((x) => !x.v!.current)) {
    const by = kbKnown.map((x) => x.v!.retiredBy).filter(Boolean).map((x) => id8Of(x)) as string[];
    const prio = by.map((b) => kbOf(b)?.priority).filter((p): p is number => p != null);
    picks.push({ action: "drop", target: null, reason: `上書き済み: KB ${kbKnown.map((x) => x.k).join("・")} は退役${by.length ? `（→ ${by.join("・")}）` : ""}`, basis: "kb_retired", direct: true, kb: by.length ? by : kbKnown.map((x) => x.k), prio: prio.length ? Math.min(...prio) : null });
  }
  // 2 済んだ行の出し直し
  const doneBefore = sameTitle.filter((x) => x.stage === "done" && (closedAtOf(x) ?? Infinity) <= created).sort((a, b) => a.id - b.id);
  if (doneBefore.length) {
    const d0 = doneBefore[doneBefore.length - 1];
    picks.push({ action: "drop", target: d0.id, reason: `済んだ #${doneBefore.map((x) => x.id).join("・#")} と同じ題の出し直し（済み ${mmdd(d0.done_at ?? d0.updated_at)}・この行 ${mmdd(r.created_at)}）`, basis: "redetect_done", direct: true, kb: [...new Set([...kbRefs, ...doneBefore.flatMap((x) => kbRefsOf(x))])] });
  }
  // 3 スイッチ
  const sws = switchNamesOf(r.title).filter((s) => s !== r.switch_name);
  for (const s of sws) {
    const sw = others.filter((x) => x.switch_name === s).sort((a, b) => b.id - a.id);
    const closed = sw.find((x) => x.stage === "on" || x.stage === "done");
    const open = sw.find((x) => WORKING_STAGES.has(x.stage));
    const dropped = sw.find((x) => x.stage === "dropped");
    // スイッチの行の KB はスイッチを作る決め＝この行の閉じ方の決めではないので段に数えない（仮説どまり）
    if (closed) picks.push({ action: "drop", target: closed.id, reason: `スイッチ ${s} は #${closed.id} で ${closed.stage}（この行の前提が古い）`, basis: "switch_closed", direct: true, kb: [] });
    else if (open) picks.push({ action: "bundle", target: open.id, reason: `スイッチ ${s} は #${open.id}（${open.stage}）で進める`, basis: "switch_open", direct: true, kb: [] });
    else if (dropped) picks.push({ action: "drop", target: dropped.id, reason: `スイッチ ${s} の行 #${dropped.id} はやめた${(dropped.blocker ?? "").trim() ? "" : "（訳なし）"}`, basis: "switch_dropped", direct: true, kb: [] });
    else if (ctx.switchInCode && !ctx.switchInCode(s)) picks.push({ action: "ask", target: null, reason: `スイッチ ${s} がコードにも台帳にも無い（作業場所の途中の枝か・名前が変わったか）`, basis: "switch_absent", direct: true, kb: [] });
  }
  // 4 束の中
  if (parent && isBundleRow(parent) && WORKING_STAGES.has(parent.stage)) {
    picks.push({ action: "bundle", target: parent.id, reason: `束 #${parent.id} の中（同じ型は1行で直す）`, basis: "bundle_parent", direct: true, kb: [...new Set([...kbRefsOf(parent), ST2_BUNDLE_RULE_KB])], already: true });
  }
  // 5 同じ柱の束へ
  if (head && r.parent_id != null && !(parent && isBundleRow(parent))) {
    const b = bundles.get(`${head}|${r.parent_id}`);
    if (b != null && b !== r.id) picks.push({ action: "bundle", target: b, reason: `束 #${b}（「${head}」・柱 #${r.parent_id}）に入る`, basis: "bundle_match", direct: true, kb: [ST2_BUNDLE_RULE_KB] });
  }
  // 6 同じ親・同じ型の開いた行
  if (head && r.parent_id != null) {
    const sib = ctx.rows.filter((x) => x.parent_id === r.parent_id && WORKING_STAGES.has(x.stage) && titleHeadOf(x.title) === head).sort((a, b) => a.id - b.id);
    if (sib.length >= 2) {
      // 束ねる先は一番古い開いた行。ただし竹内さんの頼みの行は先にしない（頼みの中身を勝手に広げない・#682 の形）。全部が頼みなら一番古い行
      const canon = sib.find((x) => !ownerRequestOf(x)) ?? sib[0];
      if (canon.id !== r.id) picks.push({ action: "bundle", target: canon.id, reason: `同じ型「${head}」の開いた行 ${sib.length} 本（先 #${canon.id}）`, basis: "same_head", direct: true, kb: [ST2_BUNDLE_RULE_KB] });
      // 先頭の行を残すのは束ねる先だから。続けるかどうかは「同じ型は束ねる」の決めでは決まらないので段に数えない（仮説＝戻せる手だけ）
      else picks.push({ action: "keep", target: null, reason: `同じ型「${head}」の開いた行 ${sib.length} 本の先頭（ここへ束ねる）`, basis: "same_head", direct: true, kb: [] });
    }
  }
  // 7 今も有効な決め
  const kbLive = kbKnown.filter((x) => x.v!.current);
  if (kbLive.length) picks.push({ action: "keep", target: null, reason: `竹内さんの決め KB ${kbLive.map((x) => `${x.k}（P${x.v!.priority ?? "?"}）`).join("・")} を入れる行`, basis: "kb_current", direct: true, kb: kbLive.map((x) => x.k) });
  // 8 重ねでやめた題の出し直し
  const droppedSame = sameTitle.filter((x) => x.stage === "dropped");
  if (droppedSame.length) picks.push({ action: "keep", target: null, reason: `同じ題が ${droppedSame.length} 回出て重ねでやめた（#${droppedSame.map((x) => x.id).sort((a, b) => a - b).slice(0, 5).join("・#")}・弱さがまだ出る）`, basis: "redetect_dropped", direct: true, kb: [] });

  // 語の重なり（竹内さんの言葉・前例・考え）
  const kws = askKeywordsOf(title.replace(/#\d+|KB [0-9a-f]{8}/g, " "), 10).filter((k) => !ST2_LEDGER_STOPWORDS.has(k));
  const rec = kws.length ? overlapHits(ctx.records ?? [], (x) => x.quote, kws).slice(0, 3) : [];
  const th = kws.length ? overlapHits((ctx.thoughts ?? []).filter((x) => (x.scenes ?? []).includes("work")), (x) => x.text, kws).slice(0, 3) : [];
  const tr = kws.length ? overlapHits(ctx.track ?? [], (x) => x.text, kws) : [];
  // 9 竹内さんの言葉
  if (rec.length) {
    const recKb = [...new Set(rec.flatMap((x) => (x.row.kb_ids ?? []).map(id8Of)))];
    const prio = recKb.map((k) => kbOf(k)?.priority).filter((p): p is number => p != null);
    picks.push({ action: "keep", target: null, reason: `竹内さんの言葉 ${rec.length} 件と重なる（${rec.map((x) => `${x.row.kind} ${id8Of(x.row.id)}`).join("・")}）`, basis: "records", direct: false, kb: recKb, prio: prio.length ? Math.min(...prio) : 1 });
  }
  for (const x of rec) evidence.push({ type: "records", ref: `${x.row.kind}:${id8Of(x.row.id)}` });
  for (const x of th) evidence.push({ type: "thoughts", ref: id8Of(x.row.id) });
  if (tr.length) evidence.push({ type: "track", ref: `当たり ${tr.filter((x) => x.row.hit).length}・外れ ${tr.filter((x) => !x.row.hit).length}（${tr.slice(0, 3).map((x) => id8Of(x.row.id)).join("・")}）` });

  // 地図の穴の行は やめる を採らない（やめると次の朝の地図の点検が同じ鍵の行を立てる・2027-01-02 W1）。やめるの証拠は証拠の並びに残す
  const dropsSkipped = isHoleRow ? picks.filter((p) => p.action === "drop") : [];
  const base: Pick1 = picks.find((p) => !dropsSkipped.includes(p)) ?? { action: "ask", target: null, reason: "材料なし（決め・前例・考え・台帳のどれも当たらない）", basis: "none", direct: false, kb: [] };
  const chosen: Pick1 = dropsSkipped.length ? { ...base, reason: `${base.reason}（地図の穴の行はやめない: やめると次の朝に同じ鍵の行が立つ・やめるの証拠 ${dropsSkipped.map((p) => p.basis).join("・")} は採らない）` } : base;
  // 採った証拠を先頭に、ほかに当たった証拠を順に（統括役が訳を読めるように全部残す）
  evidence.unshift(...[chosen, ...picks.filter((p) => p !== base)].map((p) => ({ type: p.basis, ref: p.target != null ? `#${p.target}` : p.kb.join("・") || "-" })));
  const miss = ctx.missOf?.(r) ?? { n: 0, refs: [] };
  if (miss.n > 0) evidence.push({ type: "miss_root", ref: `${miss.n}件（${miss.refs.slice(0, 3).join("・")}）` });
  const rank = Math.round(ctx.rankOf?.(r) ?? 0);
  const prios = chosen.kb.map((k) => kbOf(k)?.priority).filter((p): p is number => p != null);
  const decisionPriority = chosen.prio !== undefined ? chosen.prio : prios.length ? Math.min(...prios) : null;
  // 見立てが無い（聞く）行は確かさも「分からない」: 前例の当たり外れや考えは見立ての確かさを上げる物で、見立ての代わりにはならない
  const st2: St2Evidence = chosen.action === "ask" ? {} : {
    direct: chosen.direct,
    decisionPriority,
    track: tr.length ? { hit: tr.filter((x) => x.row.hit).length, miss: tr.filter((x) => !x.row.hit).length } : null,
    thoughts: th.map((x) => ({ status: x.row.status, hit_n: x.row.hit_n ?? 0, miss_n: x.row.miss_n ?? 0 })),
  };
  const certainty = st2CertaintyOf(st2);
  const ownerRequest = ownerRequestOf(r);
  const authority = closeAuthority(LEDGER_QUEUE, { action: chosen.action, certainty, ownerRequest });
  return {
    id: r.id, parent_id: r.parent_id, ageDays: Math.floor((ctx.nowMs - created) / D),
    order: rank + ST2_MISS_PER * miss.n, rank, miss: miss.n,
    action: chosen.action, target: chosen.target, reason: chosen.reason, basis: chosen.basis,
    certainty, confidence: st2ConfidenceOf(certainty), authority, ...(chosen.already ? { already: true } : {}), ownerRequest,
    evidence: dedupeEvidence(evidence), st2,
  };
}
function dedupeEvidence(xs: St2EvidenceItem[]): St2EvidenceItem[] {
  const seen = new Set<string>();
  return xs.filter((x) => { const k = `${x.type}|${x.ref}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

export type St2Counts = {
  total: number;
  byAction: Record<string, number>; byCertainty: Record<string, number>; byAuthority: Record<string, number>; byBasis: Record<string, number>;
  /** 見立て×確かさ×動ける範囲（例: "bundle|分かる|act"） */
  cross: Record<string, number>;
  already: number;
  /** 答え待ちで止めた一人で動ける見立て（held） */
  held: number;
};
export function st2Counts(rows: ReadonlyArray<St2PlanRow>): St2Counts {
  const inc = (o: Record<string, number>, k: string) => { o[k] = (o[k] ?? 0) + 1; };
  const c: St2Counts = { total: rows.length, byAction: {}, byCertainty: {}, byAuthority: {}, byBasis: {}, cross: {}, already: 0, held: 0 };
  for (const r of rows) {
    inc(c.byAction, r.action); inc(c.byCertainty, r.certainty); inc(c.byAuthority, r.authority); inc(c.byBasis, r.basis);
    inc(c.cross, `${r.action}|${r.certainty}|${r.authority}`);
    if (r.already) c.already++;
    if (r.held) c.held++;
  }
  return c;
}

const ACTION_JA: Record<CloseAction, string> = { keep: "残す", bundle: "束ねる", drop: "やめる", ask: "分からない" };
const LETTER: Record<Exclude<CloseAction, "ask">, string> = { keep: "ア", bundle: "イ", drop: "ウ" };

/** owner_questions の形の問いの下書き（書かない・統括役が週1の選択式 #2227 に入れる） */
export type St2QuestionDraft = {
  kind: "question"; topic: string; question: string; options: string[]; recommended: string; why: string; ai_verdict: string;
  source_kind: "st2_backlog"; source_ref: string; dedupe_key: string; priority: number;
  /** 下書きの訳（週1の選択式・抜き取り・竹内さんの頼み・答え待ちで止めた一人で動ける見立て） */
  lane: "ask_batch" | "audit" | "owner_confirm" | "held_act"; ids: number[];
};

/**
 * 聞く物を型ごとに1問へまとめる（同じ見立て・同じ証拠の型・同じ先＝1問）。大きい束から ST2_WEEKLY_MAX まで。
 * 任せた（act）物は auditSampleOf で抜き取って「合っていたか」を聞く（第2の竹内の採点に戻す）。
 * オススメは付ける（台帳の閉じ方＝仕組み・作業の問い・KB 7349b51e）。分からない物のオススメは戻せる「残す」
 */
export function st2QuestionDrafts(rows: ReadonlyArray<St2PlanRow>, opt: { max?: number; auditMax?: number; day: string; holdAct?: boolean }): St2QuestionDraft[] {
  const max = opt.max ?? ST2_WEEKLY_MAX;
  const groups = new Map<string, St2PlanRow[]>();
  const heldGroups = new Map<string, St2PlanRow[]>();
  for (const r of rows) {
    // 答え待ちの間は一人で動ける見立ても下書きへ（週の上限の外・抜き取りもしない＝動いていないので合っていたかを聞けない）
    if (opt.holdAct && (r.authority === "act" || r.authority === "reversible_only")) {
      const where = r.action === "bundle" ? r.target : r.action === "drop" ? "-" : r.parent_id;
      const key = `held_act|${r.action}|${r.basis}|${where ?? "-"}`;
      heldGroups.set(key, [...(heldGroups.get(key) ?? []), r]);
      continue;
    }
    if (r.authority !== "ask_batch" && r.authority !== "owner_confirm") continue;
    // 1問にまとめる鍵: 束ねるは先ごと・やめるは証拠の型ごと（済んだ行の出し直しは先が違っても1問）・残す／聞くは柱（親）ごと
    const where = r.action === "bundle" ? r.target : r.action === "drop" ? "-" : r.parent_id;
    const key = `${r.authority}|${r.action}|${r.basis}|${where ?? "-"}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const drafts: St2QuestionDraft[] = [];
  // 並び: 竹内さんの頼み → 質への効き目（束の中の一番高い点）→ 本数 → 鍵
  const top = (xs: ReadonlyArray<St2PlanRow>) => Math.max(...xs.map((x) => x.order ?? 0));
  const isOwner = (k: string) => (k.startsWith("owner_confirm") ? 0 : 1);
  for (const [key, xs] of [...groups.entries()].sort((a, b) => isOwner(a[0]) - isOwner(b[0]) || top(b[1]) - top(a[1]) || b[1].length - a[1].length || a[0].localeCompare(b[0]))) {
    const r0 = xs[0];
    const ids = xs.map((x) => x.id).sort((a, b) => a - b);
    const bundleTo = r0.action === "bundle" && r0.target != null ? r0.target : r0.parent_id;
    const options = [
      `ア: 残す（柱の順に並べ直して進める）`,
      `イ: 束ねる（先 #${bundleTo ?? "?"}・同じ型は1行で直す）`,
      `ウ: やめる（理由つきで dropped・消さない）`,
    ];
    const pick = r0.action === "ask" ? "ア" : LETTER[r0.action];
    // 何本かをまとめた「やめる」は行ごとの先を並べる（訳は行ごとに違う）
    const reason = r0.action === "drop" && xs.length > 1 ? `${xs.map((x) => `#${x.id}→#${x.target ?? "?"}`).join("・")}（${r0.basis === "redetect_done" ? "済んだ行と同じ題の出し直し" : r0.reason}）` : r0.reason;
    drafts.push({
      kind: "question",
      topic: `台帳の放置（${ST2_UNTOUCHED_DAYS}日以上一度も進まない）・${ACTION_JA[r0.action]}`,
      question: `台帳 #${ids.join("・#")}（${ids.length}本）は作ってから一度も進んでいません。第2の竹内の見立ては「${ACTION_JA[r0.action]}」: ${reason}。どうしますか？`,
      options, recommended: pick,
      why: `放置の地図 #2233・見立ての確かさで動ける範囲（KB 09fb006e）。${r0.authority === "owner_confirm" ? "竹内さんの頼みの行は竹内さんが閉じる" : r0.certainty === "分からない" ? "分からない物は週1でまとめて聞く" : "仮説のやめるは竹内さんが決める"}`,
      ai_verdict: `予想: ${pick}（${reason}）｜自信: ${r0.confidence}｜材料: ${[...new Set(xs.flatMap((x) => x.evidence.map((e) => e.type)))].join("・")}`,
      source_kind: "st2_backlog", source_ref: `ledger:#${ids.join(",#")}`, dedupe_key: `st2-ledger-${key.replace(/[|]/g, "-")}-${opt.day}`, priority: 2,
      lane: r0.authority === "owner_confirm" ? "owner_confirm" : "ask_batch", ids,
    });
  }
  // 任せた物の抜き取り: act から5件に1件（auditSampleOf）。問いは見立て×証拠の型ごとに1問（抜き取った行を全部並べる）・多い型から ST2_AUDIT_MAX 問まで
  const acted = opt.holdAct ? [] : rows.filter((r) => r.authority === "act").map((r) => r.id);
  const sampled = auditSampleOf(acted).map((id) => rows.find((x) => x.id === id)!);
  const auditGroups = new Map<string, St2PlanRow[]>();
  for (const r of sampled) auditGroups.set(`${r.action}|${r.basis}`, [...(auditGroups.get(`${r.action}|${r.basis}`) ?? []), r]);
  const audit: St2QuestionDraft[] = [...auditGroups.entries()]
    .sort((a, b) => b[1].length - a[1].length || top(b[1]) - top(a[1]) || a[0].localeCompare(b[0]))
    .slice(0, opt.auditMax ?? ST2_AUDIT_MAX)
    .map(([key, xs]) => {
      const r0 = xs[0];
      const ids = xs.map((x) => x.id).sort((a, b) => a - b);
      const each = xs.length > 1 ? xs.map((x) => `#${x.id}${x.target != null ? `→#${x.target}` : ""}`).join("・") : `#${r0.id}`;
      return {
        kind: "question" as const, topic: `台帳の放置・任せた見立ての抜き取り・${ACTION_JA[r0.action]}`,
        question: `台帳 ${each}（${ids.length}本・任せた物から5件に1件）は第2の竹内が「${ACTION_JA[r0.action]}」（${xs.length > 1 ? r0.basis : r0.reason}）と見立て、統括役が動きました。合っていますか？`,
        options: ["ア: 合っている", "イ: 違う（残す）", "ウ: 違う（やめる）"], recommended: "ア",
        why: "任せた物の抜き取り（auditSampleOf＝5件に1件・KB 09fb006e・竹内さん 01/01 の答え ア）: 答えを第2の竹内の採点に戻す",
        ai_verdict: `予想: ア（${r0.reason}）｜自信: ${r0.confidence}｜材料: ${[...new Set(xs.flatMap((x) => x.evidence.map((e) => e.type)))].join("・")}`,
        source_kind: "st2_backlog" as const, source_ref: `ledger:#${ids.join(",#")}`, dedupe_key: `st2-ledger-audit-${key.replace(/[|]/g, "-")}-${opt.day}`, priority: 2, lane: "audit" as const, ids,
      };
    });
  const held: St2QuestionDraft[] = [...heldGroups.entries()]
    .sort((a, b) => top(b[1]) - top(a[1]) || b[1].length - a[1].length || a[0].localeCompare(b[0]))
    .map(([key, xs]) => {
      const r0 = xs[0];
      const ids = xs.map((x) => x.id).sort((a, b) => a - b);
      const pick = r0.action === "ask" ? "ア" : LETTER[r0.action];
      const bundleTo = r0.action === "bundle" && r0.target != null ? r0.target : r0.parent_id;
      const reason = r0.action === "drop" && xs.length > 1 ? `${xs.map((x) => `#${x.id}→#${x.target ?? "?"}`).join("・")}（${r0.reason}）` : r0.reason;
      return {
        kind: "question" as const,
        topic: `台帳の放置・一人で動ける見立て（答え待ちで止めた）・${ACTION_JA[r0.action]}`,
        question: `台帳 #${ids.join("・#")}（${ids.length}本）は作ってから一度も進んでいません。第2の竹内の見立ては「${ACTION_JA[r0.action]}」: ${reason}。確かさ「${r0.certainty}」で統括役が一人で動ける範囲ですが、動ける範囲の決め（KB ${ST2_HOLD_ACT_KB.join(" と ")}）の答えを待って動かしていません。どうしますか？`,
        options: [`ア: 残す（柱の順に並べ直して進める）`, `イ: 束ねる（先 #${bundleTo ?? "?"}・同じ型は1行で直す）`, `ウ: やめる（理由つきで dropped・消さない）`],
        recommended: pick,
        why: `放置の地図 #2233・動ける範囲の答え待ち（KB ${ST2_HOLD_ACT_KB.join("・")}）: 答えが来るまで台帳の閉じは全部選択式の下書き`,
        ai_verdict: `予想: ${pick}（${reason}）｜自信: ${r0.confidence}｜材料: ${[...new Set(xs.flatMap((x) => x.evidence.map((e) => e.type)))].join("・")}`,
        source_kind: "st2_backlog" as const, source_ref: `ledger:#${ids.join(",#")}`, dedupe_key: `st2-ledger-${key.replace(/[|]/g, "-")}-${opt.day}`, priority: 3,
        lane: "held_act" as const, ids,
      };
    });
  const room = Math.max(0, max - audit.length);
  // 答え待ちで止めた物は週の上限の外（竹内さんの週1の10〜20番を押し出さない・統括役が答えの後に当てる）
  return [...drafts.slice(0, room), ...audit, ...held];
}

/** 台帳の行列の計画（入口の行・見立て・数・問いの下書き） */
export function st2LedgerPlan(ctx: St2Ctx, opt: { day: string; days?: number; max?: number; holdAct?: boolean }): { rows: St2PlanRow[]; counts: St2Counts; questions: St2QuestionDraft[]; ownerRequestExcluded: number } {
  const byId = new Map(ctx.rows.map((x) => [x.id, x]));
  const bundles = bundleIndexOf(ctx.rows);
  const untouchedAll = ctx.rows.filter((r) => r.stage === "todo" && msOf(r.progress_at) == null && (msOf(r.created_at) ?? ctx.nowMs) <= ctx.nowMs - (opt.days ?? ST2_UNTOUCHED_DAYS) * D);
  const queue = st2LedgerQueueOf(ctx.rows, ctx.nowMs, opt.days);
  // 並び＝質への効き目の順（名簿 ledger の quality.order）: 点の高い順・同点は古い順
  const rows = queue.map((r) => st2LedgerPlanRow(r, ctx, { bundles, byId })).sort((a, b) => b.order - a.order || b.ageDays - a.ageDays || a.id - b.id)
    .map((r) => (opt.holdAct && (r.authority === "act" || r.authority === "reversible_only") ? { ...r, held: true } : r));
  return { rows, counts: st2Counts(rows), questions: st2QuestionDrafts(rows, { day: opt.day, max: opt.max, holdAct: opt.holdAct }), ownerRequestExcluded: untouchedAll.length - queue.length };
}

