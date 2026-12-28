// scripts/lib/map-tree-both-hit.ts — 地図の木の返信＋AIX の枝（4段目 both:<種類>）の組み合わせの当たり（台帳 #2025・純関数・LLM 0・DB 0・本文は持たない＝札と数だけ）
//
// 2026-12-28 作業員W2（台帳 #2025・柱4 の子・統括役 12/28 15時台「返信＋AIX の枝（竹内さんの一手 156番・当たり 48.1%・木の一番弱い枝・W1 #2012 の数え）の測りの土台」
//   「③ 純関数＋試験で「返信＋AIX」の当たり（AIX の種類が合う＋返信の一言の役目が合う）を数える形 ④ W1 の map-tree-hit（d40c59d1a）の both:<種類> と同じ鍵にそろえる」。
//   竹内さんの問い（12/28 13時台・KB 7425f2fc）「AIXと返信組み合わせる場面とか　ちゃんとそれぞれ把握できるようになってるんかな」・
//   竹内さん 11/05「AIX と返信の組み合わせ方もちゃんと理解する」（KB 3701b532 の決め: 何通に分けるか・どの順番か・各通が何を答えるか）:
//   理解の書面（CLAUDE.md 8）:
//   ① 形: 繰り返し（竹内さん本人の返信＋AIX の番ごと）と分かれ道（数えない理由がある／数える）。数える番の中は順に行う手が4つ
//      判断（W1 の classifyTurn と同じ）→ この番に AIX を置いたか（W1 が2段の約束の決まり two_stage_fulfilled で合いにした番は、ブレインは返信だけ＝two_stage）
//      → 種類（同じ AIX か）→ 役目（返信の一言を AIX のどこに置いたか）。前の手で外れた番は後の手を数えない＝外れの段は1つ。
//   ② 前提: 入口は W1 の map-tree-hit と同じ（mapTreeHitTurnsOf を1番ずつ呼ぶ＝結び・木の外・数えない理由・判断・種類は1字も変えずにそのまま使う）。
//      竹内さんの組み合わせ＝表 conductor_turn_vectors の actual.shape（作業員7 two-message-plan.shapeOfSends・付き物は外す・木と同じ行＝W1 の結びの一番近い行）。
//      ブレインの組み合わせ＝見張りの行の decision_id → brain_decision_logs.digest.tm（two_message_plan_digest・「three:R>A>T」の形・CONDUCTOR_COMBINE）。
//      12/28 昼に DB で確かめた: tm は 11/18 から全部の判断にある（11/17 までは 0）＝ブレインには「返信＋AIX」を1つの組で出す記録が既にある
//      （見張りの brain_reply_mode は auto_reply か aix の2つだけだが、組は digest に残っている）。14日の aix の判断 207 のうち AIX だけ（single:A・aix_first:A>A）110・返信かテンプレと組む 97。
//      例外（数えない理由・番ごとに1つ）: no_decision＝見張りの行に判断の id が無い／no_plan＝その判断に tm が無い（11/17 まで・古い判断）／
//      plan_route_mismatch＝ブレインの道（AIX か返信か）と組の字が合わない（組に A があるのに道が返信 等）／no_shape＝表の行に竹内さんの型が無い／
//      shape_no_aix＝竹内さんの型に A が無い（返信＋AIX の札なのに型が R だけ）。W1 が数えない番（結べない・木の外・試し）はここでも数えない。
//   ③ 入れ物: 4段目の札 both:<種類>（W1 の木の keys[3] の最後の段・map-tree-key.MAP_TREE_BOTH）ごとと、4段目の節の鍵（keys[3]）ごとに数える＝W1 の節の鍵と同じ字で横に並べられる。
//      返信の一言の役目は AIX との位置の3つ（pre＝AIX の前の返信・受け止めと約束／tpl＝AIX の後のテンプレの通・訴求と中身／post＝AIX の後の返信・補いと答え）の組の鍵で表す
//      （竹内さんの型 RAT＝pre+tpl・AT＝tpl・AR＝post・RA＝pre・RAR＝pre+post・ATR＝tpl+post・A＝none）。ブレインの tm も同じ字（R・A・T）なので同じ関数で鍵にする。
//      テンプレの名前（brain-core の after_aix_template）は今は見張りの行にも digest にも残っていない＝どのテンプレかの当たり（段2）はまだ数えられない。
//      残す所の案は digest.aat（台帳 #2025 の報告）。入ったら plans の aat で「ブレインの tpl の席に名前があった数」だけ今から数えておく（今は 0 のはず）。
//      2026-12-28 作業員W2（#2025 ③）: 組の表の選び（send-combo-table・既定 shadow＝記録だけ）の短い字 digest.cmb も読む。組の字（rq＝RA・ar＝AR・a＝A・aa＝AA）を
//      同じ関数で役目の鍵にし、役目を数えた番（判断・AIX・種類が通った番）だけ竹内さんの役目と比べる＝ブレインの tm と組の表のどちらが竹内さんに近いかを同じ番で並べる。
//      約束→後で AIX（p2）・返信だけ（r・rr）の字はこの番の役目を持たない＝比べない。表は tpl（テンプレ）を持たない（竹内さんの AT・RAT は表では当たらない＝表の弱い所として出る）。
//   ④ 竹内さんの言葉の言い直し: 竹内さんが返信と AIX を組んだ番で、ブレインが同じ AIX を選び、返信の一言を竹内さんと同じ所（AIX の前・AIX の後のテンプレ・AIX の後の返信）に
//      置けているかを枝ごとの数にし、外れの多い札（どの AIX と組んだか）から直す。
//   当たりの線は W1 と同じ: AIX の種類が分からない番（aix_verdict が same でも other でもない）は種類の外れにしない（W1 の hit＝judge && kind !== false と同じ）。
import { MAP_TREE_HIT_LINK_MS, MAP_TREE_HIT_MIN_N, MAP_TREE_HIT_ORDER_MAX, mapTreeHitTurnsOf } from "./map-tree-hit";
import type { MapTreeRow } from "./map-tree";
import type { WatchTurn } from "./reply-match-daily";
import { MAP_TREE_BOTH, MAP_TREE_JOIN, MAP_TREE_V } from "../../app/lib/map-tree-key";

/** この数え方の版（役目の分け方を変えたら上げる） */
export const BOTH_HIT_RULE = "both-hit@1";

/** 返信の一言の役目（AIX との位置）。two-message-plan の席（reply・aix_template）と同じ分け */
export type BothRole = "pre" | "tpl" | "post";
export const BOTH_ROLES: readonly BothRole[] = ["pre", "tpl", "post"];
/** 役目の無い組（AIX だけ・AIX と AIX） */
export const BOTH_ROLE_NONE = "none";
export const BOTH_ROLE_JA: Readonly<Record<BothRole | typeof BOTH_ROLE_NONE, string>> = {
  pre: "AIX の前の返信", tpl: "AIX の後のテンプレ", post: "AIX の後の返信", none: "AIX だけ",
};
/** ブレインの tm の頭（two-message-plan の PlanOrder） */
export const BOTH_PLAN_ORDERS: readonly string[] = ["single", "reply_first", "aix_first", "three"];

/**
 * 型の字 → R・A・T の並び（純関数）。竹内さんの型（"RAT"）・ブレインの tm（"three:R>A>T"）の両方を読む。
 * 頭は PlanOrder の4つだけ・字は R/A/T だけ。読めない字・空は null
 */
export function bothShapeOf(s: unknown): string | null {
  if (typeof s !== "string") return null;
  let t = s.trim();
  const i = t.indexOf(":");
  if (i >= 0) {
    if (!BOTH_PLAN_ORDERS.includes(t.slice(0, i))) return null;
    t = t.slice(i + 1);
  }
  t = t.split(">").join("");
  return /^[RAT]+$/.test(t) ? t : null;
}

/** 並び → 返信の一言の役目の組（BOTH_ROLES の順）。A が無い並び・A の前にテンプレがある並び（作られない形）は null */
export function bothRolesOf(shape: string | null | undefined): BothRole[] | null {
  if (!shape) return null;
  const first = shape.indexOf("A");
  if (first < 0) return null;
  const has = new Set<BothRole>();
  for (let k = 0; k < shape.length; k++) {
    const c = shape[k];
    if (c === "T") { if (k < first) return null; has.add("tpl"); }
    else if (c === "R") has.add(k < first ? "pre" : "post");
  }
  return BOTH_ROLES.filter((r) => has.has(r));
}

/** 役目の組の鍵（"pre+tpl"・役目なし＝"none"・決められない＝null） */
export function bothRoleKeyOf(roles: readonly BothRole[] | null | undefined): string | null {
  if (!roles) return null;
  return roles.length ? roles.join("+") : BOTH_ROLE_NONE;
}

/** 鍵を読める名に（"pre+tpl" → "AIX の前の返信＋AIX の後のテンプレ"） */
export function bothRoleKeyJa(key: string | null | undefined): string {
  if (!key) return "—";
  return key.split("+").map((r) => BOTH_ROLE_JA[r as BothRole] ?? r).join("＋");
}

/** 表の行の鍵（会話の頭8字｜turn_at の ms）。竹内さんの型（actual.shape）を木の行に結ぶ */
export function bothRowKeyOf(conv8: string, atMs: number): string {
  return `${conv8}|${atMs}`;
}

/** 見張りの番（W1 の列＋判断の id） */
export type BothWatch = WatchTurn & { decision_id?: string | null };
/** 判断の組（brain_decision_logs.digest.tm・テンプレの名前 digest.aat・組の表の選び digest.cmb は on の日から） */
export type BothPlan = { tm?: string | null; aat?: string | null; cmb?: string | null };

/** 組の表の組の字（digest.cmb の頭・send-combo-table の SHORT）→ 竹内さんの型と同じ並び。この番の役目を持たない字（p2・r・rr）は入れない */
const BOTH_COMBO_SHAPE: Readonly<Record<string, string>> = { rq: "RA", ar: "AR", a: "A", aa: "AA" };
/** 組の表の選び（digest.cmb「組|型の頭|手がかりの字#行」）→ 役目の組の鍵（竹内さんの型と同じ関数）。読めない・役目を持たない字は null */
export function bothComboRoleKeyOf(cmb: unknown): string | null {
  if (typeof cmb !== "string") return null;
  const head = /^([a-z0-9]{1,3})\|/.exec(cmb.trim())?.[1];
  const shape = head ? BOTH_COMBO_SHAPE[head] : undefined;
  return shape ? bothRoleKeyOf(bothRolesOf(shape)) : null;
}
export type BothSkip = "no_decision" | "no_plan" | "plan_route_mismatch" | "no_shape" | "shape_no_aix";
/** 外れの段（順に行う手の順: 判断 → この番に AIX を置いたか → 種類 → 役目） */
export type BothStage = "judge" | "two_stage" | "kind" | "role";
export const BOTH_STAGES: readonly BothStage[] = ["judge", "two_stage", "kind", "role"];
export const BOTH_STAGE_JA: Readonly<Record<BothStage, string>> = { judge: "判断", two_stage: "AIX は後（2段）", kind: "種類", role: "役目" };

/** 数えた返信＋AIX の1番（札と数だけ・会話 id も本文も持たない） */
export type BothHitTurn = {
  /** 4段目の札（both:<種類>・W1 の木の keys[3] の最後の段）。4段目の鍵が無い番は null */
  act: string | null;
  /** 4段目の節の鍵（W1 の keys[3]） */
  key4: string | null;
  /** 判断（W1 の judge＝classifyTurn の judgeMatch）・種類（W1 の kind） */
  judge: boolean; kind: boolean | null;
  /** 竹内さんの役目の組・ブレインの役目の組（ブレインが返信を選んだ番は null） */
  tk: string; br: string | null;
  /** 役目（判断が合い・この番に AIX を置き・種類が外れていない番だけ・ほかは null） */
  role: boolean | null;
  /** 当たり＝判断・種類・役目が全部合う */
  hit: boolean;
  /** 外れの段（当たりは null）。two_stage＝W1 の判断は合う（2段の約束の決まり two_stage_fulfilled）が、ブレインはこの番に AIX を置かず返信だけ */
  stage: BothStage | null;
  /** ブレインの組に tpl の席があり、テンプレの名前（digest.aat）があった */
  aat: boolean | null;
  /** 組の表の役目（digest.cmb）が竹内さんの役目と同じ（役目を数えた番で、表の字が役目を持つ番だけ・ほかは null） */
  cmb: boolean | null;
  recent: boolean;
};
export type BothHitLink = {
  /** W1 が数えた番（結べた・木の内・判定がある） */
  counted: number;
  /** そのうち竹内さんの一手が返信＋AIX の番 */
  both: number;
  skipped: Partial<Record<BothSkip, number>>;
  /** 数えた返信＋AIX の番 */
  measured: number;
};

const T8 = (cid: string) => cid.slice(0, 8);

/** W1 の結び（map-tree-hit.mapTreeHitTurnsOf と同じ: 同じ会話の行のうち、時刻の差が一番小さい最初の行・±linkMs）。結べない時は null */
export function bothNearestRowOf(convRows: readonly MapTreeRow[], turnAtMs: number, linkMs = MAP_TREE_HIT_LINK_MS): MapTreeRow | null {
  let best: MapTreeRow | null = null, bd = Infinity;
  for (const r of convRows) { const d = Math.abs(r.atMs - turnAtMs); if (d < bd) { bd = d; best = r; } }
  return best && bd <= linkMs ? best : null;
}

/**
 * 返信＋AIX の番を数える形にする（純関数）。rows＝木と同じ行（mapTreeRowsOf の出力）・shapes＝bothRowKeyOf → 竹内さんの型（表の actual.shape）・
 * watch＝見張りの竹内さんの番（W1 の列＋decision_id）・plans＝判断の id → digest の tm（と aat）。入力は書き換えない
 */
export function bothHitTurnsOf(
  rows: readonly MapTreeRow[], shapes: ReadonlyMap<string, string | null | undefined>, watch: readonly BothWatch[], plans: ReadonlyMap<string, BothPlan>,
  o: { nowMs: number; isTest?: (cid: string) => boolean; nodes?: Readonly<Record<string, unknown>>; linkMs?: number },
): { turns: BothHitTurn[]; link: BothHitLink } {
  // W1 の byConv と同じ並び（時刻の読めない行は外す・元の順のまま）
  const byConv = new Map<string, MapTreeRow[]>();
  for (const r of rows) {
    if (!Number.isFinite(r.atMs)) continue;
    const xs = byConv.get(r.conv);
    if (xs) xs.push(r); else byConv.set(r.conv, [r]);
  }
  const link: BothHitLink = { counted: 0, both: 0, skipped: {}, measured: 0 };
  const skip = (k: BothSkip) => { link.skipped[k] = (link.skipped[k] ?? 0) + 1; };
  const turns: BothHitTurn[] = [];
  for (const w of watch) {
    const convRows = byConv.get(T8(String(w.conversation_id ?? ""))) ?? [];
    // W1 の数え方をそのまま1番ずつ（結び・木の外・数えない理由・判断・種類は W1 と同じ答え）
    const x = mapTreeHitTurnsOf(convRows, [w], o);
    if (x.link.counted !== 1 || !x.turns[0]) continue;
    link.counted++;
    const t = x.turns[0];
    if (t.move !== "both") continue;
    link.both++;
    const did = String(w.decision_id ?? "").trim();
    if (!did) { skip("no_decision"); continue; }
    const plan = plans.get(did);
    const brShape = bothShapeOf(plan?.tm);
    if (!brShape) { skip("no_plan"); continue; }
    if ((t.brain === "aix") !== brShape.includes("A")) { skip("plan_route_mismatch"); continue; }
    const best = bothNearestRowOf(convRows, Date.parse(String(w.customer_turn_at ?? "")), o.linkMs ?? MAP_TREE_HIT_LINK_MS);
    const tkShape = best ? bothShapeOf(shapes.get(bothRowKeyOf(best.conv, best.atMs))) : null;
    if (!tkShape) { skip("no_shape"); continue; }
    const tk = bothRoleKeyOf(bothRolesOf(tkShape));
    if (!tk) { skip("shape_no_aix"); continue; }
    const br = t.brain === "aix" ? bothRoleKeyOf(bothRolesOf(brShape)) : null;
    const judge = t.judge;
    const aixNow = t.brain === "aix";
    const kindOk = t.kind !== false;
    const role = judge && aixNow && kindOk ? br === tk : null;
    const stage: BothStage | null = !judge ? "judge" : !aixNow ? "two_stage" : !kindOk ? "kind" : role === false ? "role" : null;
    const key4 = t.keys[3] ?? null;
    const last = key4 ? key4.split(MAP_TREE_JOIN).pop() ?? null : null;
    const hasTpl = t.brain === "aix" && brShape.includes("T");
    const comboRole = role !== null ? bothComboRoleKeyOf(plan?.cmb) : null;
    turns.push({
      act: last && last.startsWith(MAP_TREE_BOTH) ? last : null, key4,
      judge, kind: t.kind, tk, br, role, hit: stage === null, stage,
      aat: hasTpl ? !!String(plan?.aat ?? "").trim() : null, cmb: comboRole === null ? null : comboRole === tk, recent: t.recent,
    });
    link.measured++;
  }
  return { turns, link };
}

/** 札・節ごとの数（n＝数えた番・hit＝当たり・judge＝判断が合った・kind＝[種類の分かる番, 同じ]・role＝[役目を数えた番, 同じ]・stage＝外れの段・
 *  tk＝竹内さんの役目の組 → [番, 当たり]・pairs＝役目の外れの組（竹内さん→ブレイン）→ 番・aat＝[tpl の席, 名前あり]・
 *  cmb＝[役目を数えた番で組の表の字があった番, 表の役目が竹内さんと同じ]・recent＝28日の窓 [番, 当たり]） */
export type BothHitCell = {
  n: number; hit: number; judge: number; kind: [number, number]; role: [number, number];
  stage: Record<BothStage, number>;
  tk: Record<string, [number, number]>; pairs: Record<string, number>; aat: [number, number]; cmb: [number, number]; recent: [number, number];
};
const newCell = (): BothHitCell => ({ n: 0, hit: 0, judge: 0, kind: [0, 0], role: [0, 0], stage: { judge: 0, two_stage: 0, kind: 0, role: 0 }, tk: {}, pairs: {}, aat: [0, 0], cmb: [0, 0], recent: [0, 0] });

/** 役目の外れの組の札（竹内さん → ブレイン・読める名） */
export function bothPairOf(t: Pick<BothHitTurn, "tk" | "br">): string {
  return `竹内さん ${bothRoleKeyJa(t.tk)}→ブレイン ${bothRoleKeyJa(t.br)}`;
}

function add(c: BothHitCell, t: BothHitTurn): void {
  c.n++;
  if (t.hit) c.hit++;
  if (t.judge) c.judge++;
  if (t.kind !== null) { c.kind[0]++; if (t.kind) c.kind[1]++; }
  if (t.role !== null) { c.role[0]++; if (t.role) c.role[1]++; }
  if (t.stage) c.stage[t.stage]++;
  const m = c.tk[t.tk] ?? (c.tk[t.tk] = [0, 0]); m[0]++; if (t.hit) m[1]++;
  if (t.stage === "role") { const k = bothPairOf(t); c.pairs[k] = (c.pairs[k] ?? 0) + 1; }
  if (t.aat !== null) { c.aat[0]++; if (t.aat) c.aat[1]++; }
  if (t.cmb !== null) { c.cmb[0]++; if (t.cmb) c.cmb[1]++; }
  if (t.recent) { c.recent[0]++; if (t.hit) c.recent[1]++; }
}

/** 4段目の鍵が無い番の札の置き場（W1 の木で一手が本人と確かめられない番） */
export const BOTH_NO_ACT = "（4段目なし）";
export type BothHitOrderRow = { act: string; n: number; hit: number; miss: number; pct: number | null; stage: BothHitCell["stage"]; top: Array<[string, number]> };
export type BothHit = {
  v: string; rule: string; minN: number; link: BothHitLink; all: BothHitCell;
  /** 札（both:<種類>）ごと */
  byAct: Record<string, BothHitCell>;
  /** 4段目の節の鍵（W1 の keys[3]）ごと */
  byKey: Record<string, BothHitCell>;
  /** 直す順（札ごと・数えた番が minN 以上・外れの多い順） */
  order: BothHitOrderRow[];
};
const pct = (a: number, b: number): number | null => (b ? Math.round((a / b) * 1000) / 10 : null);
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const topOf = (m: Record<string, number>, k = 3): Array<[string, number]> => Object.entries(m).sort((a, b) => b[1] - a[1] || cmp(a[0], b[0])).slice(0, k);

/** 札・節ごとに数えて直す順に並べる（純関数） */
export function bothHitOf(x: { turns: readonly BothHitTurn[]; link: BothHitLink }, o: { minN?: number; max?: number } = {}): BothHit {
  const all = newCell();
  const byAct: Record<string, BothHitCell> = {};
  const byKey: Record<string, BothHitCell> = {};
  for (const t of x.turns) {
    add(all, t);
    const a = t.act ?? BOTH_NO_ACT;
    add(byAct[a] ?? (byAct[a] = newCell()), t);
    if (t.key4) add(byKey[t.key4] ?? (byKey[t.key4] = newCell()), t);
  }
  const minN = o.minN ?? MAP_TREE_HIT_MIN_N, max = o.max ?? MAP_TREE_HIT_ORDER_MAX;
  const order = Object.entries(byAct)
    .filter(([, c]) => c.n >= minN && c.hit < c.n)
    .map(([act, c]) => ({ act, n: c.n, hit: c.hit, miss: c.n - c.hit, pct: pct(c.hit, c.n), stage: { ...c.stage }, top: topOf(c.pairs) }))
    .sort((p, q) => q.miss - p.miss || (p.pct ?? 0) - (q.pct ?? 0) || cmp(p.act, q.act))
    .slice(0, max);
  return { v: MAP_TREE_V, rule: BOTH_HIT_RULE, minN, link: x.link, all, byAct, byKey, order };
}

const cellPct = (c: [number, number] | undefined): string => (c && c[0] ? `${pct(c[1], c[0])}%（${c[0]}）` : "—");
const actJa = (a: string): string => (a.startsWith(MAP_TREE_BOTH) ? `返信＋AIX ${a.slice(MAP_TREE_BOTH.length)}` : a);

/** 朝の行・報告の行（数だけ・会話 id も本文も出さない） */
export function bothHitLinesOf(h: BothHit): string[] {
  const l = h.link, a = h.all;
  const sk = Object.entries(l.skipped).sort((p, q) => (q[1] ?? 0) - (p[1] ?? 0) || cmp(p[0], q[0])).map(([k, v]) => `${k} ${v}`).join("・");
  const tks = Object.entries(a.tk).sort((p, q) => q[1][0] - p[1][0] || cmp(p[0], q[0])).slice(0, 6).map(([k, v]) => `${bothRoleKeyJa(k)} ${cellPct([v[0], v[1]])}`).join("・");
  const stg = (s: BothHitCell["stage"]) => BOTH_STAGES.map((k) => `${BOTH_STAGE_JA[k]} ${s[k]}`).join("・");
  const ord = h.order.slice(0, 5).map((x, i) => `${i + 1}. ${actJa(x.act)} 外れ ${x.miss}/${x.n}（当たり ${x.pct}%・外れの段 ${stg(x.stage)}${x.top.length ? `・多い役目の外れ: ${x.top.map(([k, v]) => `${k} ${v}`).join("／")}` : ""}）`).join(" ");
  return [
    `### 返信＋AIX の枝の組み合わせの当たり（#2025・${h.v}・${h.rule}・竹内さん本人の返信＋AIX の番・判断→種類→返信の一言の役目・LLM 0）`,
    `- W1 の数えた番 ${l.counted}・そのうち返信＋AIX ${l.both}・数えない理由 ${Object.values(l.skipped).reduce((s, v) => s + (v ?? 0), 0)}（${sk || "—"}）・数えた番 ${l.measured}`,
    `- 当たり（AIX を選び・同じ AIX で・返信の一言の役目も同じ）${pct(a.hit, a.n) ?? "—"}%（${a.n}）・判断だけ ${pct(a.judge, a.n) ?? "—"}%・AIX の種類 ${cellPct(a.kind)}・役目 ${cellPct(a.role)}・外れの段 ${stg(a.stage)}・28日 ${cellPct(a.recent)}`,
    `- 竹内さんの組ごとの当たり: ${tks || "—"}・ブレインの tpl の席にテンプレの名前（digest.aat）${a.aat[0] ? `${a.aat[1]}/${a.aat[0]}` : "—"}・組の表の役目が竹内さんと同じ（digest.cmb）${cellPct(a.cmb)}`,
    `- 直す順（札ごと・数えた番 ${h.minN} 以上・外れの多い順）: ${ord || "—"}`,
  ];
}
