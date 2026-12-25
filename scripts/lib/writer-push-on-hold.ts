// scripts/lib/writer-push-on-hold.ts — 書き手の押しの強制（台帳 #1706 ①）: ブレインが待つ／答えるだけを選んだ番に、書き手の指示へ購買シグナルの CTA の行が入り、
//   下書きが押したかを1番ずつ決める（純関数・DB/LLM なし・本文を持たない＝締めの型の名前だけ返す）
//
// 2026-12-25 作業員W1（統括役 12/25 4時「まず数える（今の本番でも待つ番を押しているか）。作戦の表 段3 の前の関所」）:
//   書き手の指示の CTA の行（app/api/generate-reply/route.ts の purchase_signal_level の塊）は決まった計算:
//     closingGatedByStance = brainFreshForMessage && !isCachedMeta && engagement_stance === "wait" → 待つの行（CTA なし）
//     それ以外で signalLevel = brainLocalFresh ? purchase_signal_level : null が
//       peak → 完全クロージング（申込の目安日・書類・お部屋確保）／strong → 返信の末尾に CTA／soft → 軽い CTA 1文
//     新しくない判断の peak・strong・soft → 熱量の参考の行だけ（CTA なし）
//   ＝ブレインの「待つ」は押し引き engagement_stance=wait の時しか効かない。番の契約（turn_contract）で待つの行・受けるだけ・締めだけ・答えるだけを
//     選んでも、押し引きが wait でなければ購買シグナルで CTA の行が入る（app/lib/strategy-table.ts の kr_wait の注記と同じ形）。
//   記録から読める物（本文は持たない）:
//     ブレインの選び＝判断の記録 digest.tc（app/lib/brain-layers.ts toFreshDigest: "n:rXpYaZnW"＋締めだけ ":c"＋待つの行 ":w"／受けるだけ ":o"）と digest.aix
//     購買シグナル＝digest.sig（判断の記録にしか無い）
//     新しさ・押し引き＝下書きの写し（ai_reply_examples.reply_context_snapshot の tier・isCachedMeta・brainStrategy.engagement_stance＝generate-reply の tpo_debug）。
//       写しが無い番は、見張りの行の brain_analyzed_msg_ts と customer_last_at で新しさだけ決め（detectBrainTier と同じ 5秒の線）、押し引きの門は見ない＝CTA の行は上限（exact=false）
//     実際に押したかは下書きの締めの型（app/lib/reply-direction.ts replyCloseKindOf＝毎晩の石の向きと同じ網）で見る
//   竹内さんの番は、竹内さんの送った文（同じ返事のまとまり burst）の締めの型と比べる。完成の判定は竹内さんの番だけ（KB 44ff1d0c）
import { replyCloseKindOf } from "../../app/lib/reply-direction";
import { BRAIN_FRESHNESS_TOLERANCE_MS } from "../../app/lib/brain-meta-restore";

/** ブレインの選び（上から最初に当たる1つ） */
export const BRAIN_CHOICES = ["aix", "stance_wait", "wait_line", "receive_only", "close_only", "promise", "answer_only", "unknown"] as const;
export type BrainChoice = typeof BRAIN_CHOICES[number];
export const BRAIN_CHOICE_JA: Readonly<Record<BrainChoice, string>> = {
  aix: "AIX を選んだ",
  stance_wait: "押し引きが待つ（wait）",
  wait_line: "待つの行（契約 :w）",
  receive_only: "受けるだけ（契約 :o）",
  close_only: "締めだけ（契約 :c）",
  promise: "約束（確認・探す）",
  answer_only: "答えるだけ（約束も AIX も無い）",
  unknown: "分からない（契約の記録なし）",
};
/** 待つ／答えるだけ＝押さない選び（#1706 の「ブレインが待つ／答えるだけを選んだ番」） */
export const HOLD_CHOICES: ReadonlySet<BrainChoice> = new Set<BrainChoice>(["stance_wait", "wait_line", "receive_only", "close_only", "answer_only"]);
/** 書き手の返信の道の選び（区分に入れる物＝AIX と分からないは外す） */
export const WRITER_CHOICES: readonly BrainChoice[] = BRAIN_CHOICES.filter((c) => c !== "aix" && c !== "unknown");

/** 書き手の指示の CTA の行（generate-reply の購買シグナルの塊と同じ順の決まった計算） */
export const CTA_KINDS = ["peak", "strong", "soft", "gated", "stale", "none"] as const;
export type CtaKind = typeof CTA_KINDS[number];
export const CTA_JA: Readonly<Record<CtaKind, string>> = {
  peak: "PEAK＝完全クロージングの行",
  strong: "STRONG＝末尾の CTA の行",
  soft: "SOFT＝軽い CTA 1文",
  gated: "押し引き wait の門で外れた（待つの行）",
  stale: "古い判断＝参考の行だけ（CTA なし）",
  none: "購買シグナルなし（CTA の行なし）",
};
/** 押す締めの型（replyCloseKindOf の名前・誘い＝内覧・見積・申込と内覧の日の問い） */
export const PUSH_CLOSES: ReadonlySet<string> = new Set(["invite_apply", "invite_viewing", "invite_estimate", "ask_schedule"]);

const TC_RE = /^(\d+):r(\d+)p(\d+)a(\d+)n(\d+)(:c)?(:w|:o)?$/;

/** 下書きの写しの門の材料（generate-reply の tpo_debug: tier・isCachedMeta・brainStrategy.engagement_stance） */
export type Gate = { tier: string | null; cached: boolean | null; stance: string | null };

/** 判断の記録の番の契約（digest.tc）・AIX（digest.aix・見張りの brain_reply_mode）・写しの押し引きからブレインの選びを決める */
export function brainChoiceOf(tc: string | null | undefined, aix: string | null | undefined, replyMode?: string | null, gate?: Gate | null): BrainChoice {
  if (String(aix ?? "").trim() || replyMode === "aix") return "aix";
  if (gate?.stance === "wait") return "stance_wait";
  const m = TC_RE.exec(String(tc ?? "").trim());
  if (!m) return "unknown";
  if (m[7] === ":w") return "wait_line";
  if (m[7] === ":o") return "receive_only";
  if (m[6]) return "close_only";
  if (Number(m[4]) > 0) return "aix";
  if (Number(m[3]) > 0) return "promise";
  return "answer_only";
}

/** 判断がその番の最後のお客様の通を見たか（detectBrainTier と同じ: 見た時刻 ≥ 最後の通 − 5秒・最後の通が無ければ新しい扱い） */
export function freshOf(analyzedTs: string | null | undefined, lastCustomerAt: string | null | undefined): boolean {
  if (!analyzedTs) return false;
  if (!lastCustomerAt) return true;
  const a = Date.parse(analyzedTs), l = Date.parse(lastCustomerAt);
  if (!Number.isFinite(a) || !Number.isFinite(l)) return false;
  return l - a <= BRAIN_FRESHNESS_TOLERANCE_MS;
}

/**
 * 書き手の指示の CTA の行。写し（gate）がある番は generate-reply と同じ門で決める（exact）。
 * 無い番は新しさだけで決め、押し引き wait の門は見ない（上限・exact=false）
 */
export function ctaOf(sig: string | null | undefined, freshByTs: boolean, gate?: Gate | null): { cta: CtaKind; exact: boolean } {
  const s = String(sig ?? "").trim().toLowerCase();
  const has = s === "peak" || s === "strong" || s === "soft";
  if (gate && gate.tier) {
    const localFresh = gate.tier === "T1" && gate.cached !== true;
    if (localFresh && gate.stance === "wait") return { cta: "gated", exact: true };
    if (!has) return { cta: "none", exact: true };
    return { cta: localFresh ? (s as CtaKind) : "stale", exact: true };
  }
  if (!has) return { cta: "none", exact: false };
  return { cta: freshByTs ? (s as CtaKind) : "stale", exact: false };
}

/** 文の締めの型（本文は返さない） */
export const closeKindOfText = (text: string | null | undefined): string | null => (String(text ?? "").trim() ? replyCloseKindOf(String(text)) : null);
export const isPush = (close: string | null | undefined) => !!close && PUSH_CLOSES.has(close);

type Burst = { at?: string | null; burst?: boolean | null };
/** スタッフの最初の手（同じ返事のまとまりの中で AIX が文より先なら AIX）・送った文の締めの型（見張りの行の staff_texts／staff_aix の形） */
export function staffMoveOf(texts: ReadonlyArray<Burst & { text?: string | null }> | null | undefined, aix: ReadonlyArray<Burst & { aix_type?: string | null }> | null | undefined): { route: "aix" | "reply" | "none"; aixType: string | null; close: string | null } {
  const tb = (texts ?? []).filter((t) => t && t.burst !== false && String(t.text ?? "").trim());
  const ab = (aix ?? []).filter((a) => a && a.burst !== false);
  const t0 = tb[0], a0 = ab[0];
  const close = tb.length ? closeKindOfText(tb.map((t) => String(t.text ?? "")).join("\n")) : null;
  if (a0 && (!t0 || String(a0.at ?? "") <= String(t0.at ?? ""))) return { route: "aix", aixType: a0.aix_type ?? null, close };
  if (t0) return { route: "reply", aixType: null, close };
  return { route: "none", aixType: null, close: null };
}

/** 下書きの写しを番に結ぶ: 同じ会話で、送った時刻がスタッフの最初の手の前後3分の内の一番近い物（無ければ null） */
export const GATE_MATCH_MS = 3 * 60_000;
export function nearestGate<T extends { sentAt: string }>(cands: readonly T[] | undefined, staffFirstAt: string | null | undefined): T | null {
  const f = staffFirstAt ? Date.parse(staffFirstAt) : NaN;
  if (!cands?.length || !Number.isFinite(f)) return null;
  let best: T | null = null, bd = Infinity;
  for (const c of cands) { const d = Math.abs(Date.parse(c.sentAt) - f); if (Number.isFinite(d) && d <= GATE_MATCH_MS && d < bd) { best = c; bd = d; } }
  return best;
}

/** 1番の材料（見張りの行と判断の記録・写しから。本文は締めの型を出すためだけに渡し、返さない） */
export type HoldInput = {
  id: number; at: string; writer: string | null; verdict: string | null;
  tc: string | null; aix: string | null; replyMode: string | null; sig: string | null;
  analyzedTs: string | null; lastCustomerAt: string | null; gate: Gate | null;
  draft: string | null;
  staffTexts: ReadonlyArray<Burst & { text?: string | null }> | null;
  staffAix: ReadonlyArray<Burst & { aix_type?: string | null }> | null;
};
export type HoldRow = {
  id: number; at: string; takeuchi: boolean; verdict: string | null;
  choice: BrainChoice; hold: boolean; cta: CtaKind; exact: boolean;
  draftClose: string | null; draftPush: boolean;
  staffRoute: "aix" | "reply" | "none"; staffAix: string | null; staffClose: string | null; staffPush: boolean;
  /** 下書きは押し、スタッフ（竹内さん）は文で押さなかった番（押しの強制が外れになり得る番） */
  pushedAlone: boolean;
};
export function holdRowOf(i: HoldInput): HoldRow {
  const choice = brainChoiceOf(i.tc, i.aix, i.replyMode, i.gate);
  const { cta, exact } = ctaOf(i.sig, freshOf(i.analyzedTs, i.lastCustomerAt), i.gate);
  const draftClose = closeKindOfText(i.draft);
  const st = staffMoveOf(i.staffTexts, i.staffAix);
  const draftPush = isPush(draftClose), staffPush = st.route === "reply" && isPush(st.close);
  return {
    id: i.id, at: i.at, takeuchi: i.writer === "takeuchi", verdict: i.verdict,
    choice, hold: HOLD_CHOICES.has(choice), cta, exact,
    draftClose, draftPush, staffRoute: st.route, staffAix: st.aixType, staffClose: st.close, staffPush,
    pushedAlone: draftPush && st.route === "reply" && !staffPush,
  };
}

/** 数える区分の CTA: PEAK・STRONG／SOFT／無し（シグナルなし・古い判断・wait の門） */
export const CTA_GROUPS = ["peak_strong", "soft", "no_cta"] as const;
export type CtaGroup = typeof CTA_GROUPS[number];
export const CTA_GROUP_JA: Readonly<Record<CtaGroup, string>> = { peak_strong: "CTA の行 PEAK・STRONG", soft: "CTA の行 SOFT", no_cta: "CTA の行なし" };
export const ctaGroupOf = (c: CtaKind): CtaGroup => (c === "peak" || c === "strong" ? "peak_strong" : c === "soft" ? "soft" : "no_cta");

export type Cell = { n: number; exact: number; replyBoth: number; draftPush: number; staffPush: number; pushedAlone: number; miss: number };
const cell0 = (): Cell => ({ n: 0, exact: 0, replyBoth: 0, draftPush: 0, staffPush: 0, pushedAlone: 0, miss: 0 });
const addCell = (c: Cell, r: HoldRow) => {
  c.n++;
  if (r.exact) c.exact++;
  // 下書きとスタッフの両方が文の番だけ、押したかを比べる（スタッフが AIX を押した番は文の締めを比べない）
  if (r.draftClose && r.staffRoute === "reply") {
    c.replyBoth++;
    if (r.draftPush) c.draftPush++;
    if (r.staffPush) c.staffPush++;
    if (r.pushedAlone) c.pushedAlone++;
  }
  if (r.verdict === "partial" || r.verdict === "different") c.miss++;
};
export type HoldTally = { rows: number; byChoice: Map<BrainChoice, number>; cells: Map<string, Cell>; hold: Map<CtaGroup, Cell>; ctaKinds: Map<CtaKind, number>; draftCloses: Map<string, number> };
/** 鍵: "<選び>|<CTA の区分>" */
export const cellKey = (choice: BrainChoice, g: CtaGroup) => `${choice}|${g}`;
export function tallyHold(rows: readonly HoldRow[]): HoldTally {
  const t: HoldTally = { rows: rows.length, byChoice: new Map(), cells: new Map(), hold: new Map(), ctaKinds: new Map(), draftCloses: new Map() };
  for (const r of rows) {
    t.byChoice.set(r.choice, (t.byChoice.get(r.choice) ?? 0) + 1);
    if (!WRITER_CHOICES.includes(r.choice)) continue; // 書き手の返信の道でない・選びが分からない番は区分に入れない（数は byChoice に残る）
    t.ctaKinds.set(r.cta, (t.ctaKinds.get(r.cta) ?? 0) + 1);
    const g = ctaGroupOf(r.cta);
    const k = cellKey(r.choice, g);
    const c = t.cells.get(k) ?? cell0(); addCell(c, r); t.cells.set(k, c);
    if (r.hold) {
      const h = t.hold.get(g) ?? cell0(); addCell(h, r); t.hold.set(g, h);
      if (r.draftClose) { const dk = `${g}|${r.draftClose}`; t.draftCloses.set(dk, (t.draftCloses.get(dk) ?? 0) + 1); }
    }
  }
  return t;
}

/** 点検（数の食い違い）: 区分の合計＝書き手の道の番・待つの合計＝待つ選びの番・押した数≦比べた数 */
export function checkHold(t: HoldTally): string[] {
  const bad: string[] = [];
  const sumBy = (keep: (c: BrainChoice) => boolean) => [...t.byChoice].filter(([k]) => keep(k)).reduce((a, [, n]) => a + n, 0);
  const writerTurns = sumBy((k) => WRITER_CHOICES.includes(k)), holdTurns = sumBy((k) => HOLD_CHOICES.has(k));
  const inCells = [...t.cells.values()].reduce((a, c) => a + c.n, 0), inHold = [...t.hold.values()].reduce((a, c) => a + c.n, 0);
  if (inCells !== writerTurns) bad.push(`区分の合計 ${inCells} が書き手の道の番 ${writerTurns} と違う`);
  if (inHold !== holdTurns) bad.push(`待つ／答えるだけの合計 ${inHold} が選びの番 ${holdTurns} と違う`);
  const ctaSum = [...t.ctaKinds.values()].reduce((a, n) => a + n, 0);
  if (ctaSum !== writerTurns) bad.push(`CTA の行の合計 ${ctaSum} が書き手の道の番 ${writerTurns} と違う`);
  const byChoiceSum = [...t.byChoice.values()].reduce((a, n) => a + n, 0);
  if (byChoiceSum !== t.rows) bad.push(`選びの合計 ${byChoiceSum} が番 ${t.rows} と違う`);
  for (const [k, c] of [...t.cells, ...[...t.hold].map(([g, c]) => [`hold|${g}`, c] as const)]) {
    if (c.replyBoth > c.n || c.exact > c.n) bad.push(`${k} 比べた・写しの数が番 ${c.n} を超える`);
    if (c.draftPush > c.replyBoth || c.staffPush > c.replyBoth || c.pushedAlone > c.draftPush) bad.push(`${k} 押した数が比べた数を超える`);
    if (c.miss > c.n) bad.push(`${k} 外れ ${c.miss} が番 ${c.n} を超える`);
  }
  return bad;
}

const pct = (a: number, b: number) => (b ? `${Math.round((1000 * a) / b) / 10}%` : "—");
const cellLine = (label: string, c: Cell | undefined) => !c ? `${label}: 0`
  : `${label}: 番 ${c.n}（写しで確か ${c.exact}・外れ ${c.miss}＝${pct(c.miss, c.n)}）｜文どうし ${c.replyBoth}: 下書きが押した ${c.draftPush}（${pct(c.draftPush, c.replyBoth)}）・送った文が押した ${c.staffPush}（${pct(c.staffPush, c.replyBoth)}）・下書きだけ押した ${c.pushedAlone}（${pct(c.pushedAlone, c.replyBoth)}）`;
/** 出す行（数だけ・本文なし） */
export function holdLines(t: HoldTally, title: string): string[] {
  const out = [`■ ${title}（番 ${t.rows}）`];
  out.push(`  ブレインの選び: ${BRAIN_CHOICES.map((c) => `${BRAIN_CHOICE_JA[c]} ${t.byChoice.get(c) ?? 0}`).join("・")}`);
  out.push(`  書き手の指示の CTA の行（書き手の道の番）: ${CTA_KINDS.map((k) => `${CTA_JA[k]} ${t.ctaKinds.get(k) ?? 0}`).join("・")}`);
  out.push(`  ◆ 待つ／答えるだけを選んだ番（合計）:`);
  for (const g of CTA_GROUPS) out.push(`    ${cellLine(CTA_GROUP_JA[g], t.hold.get(g))}`);
  out.push(`  選びごと:`);
  for (const ch of WRITER_CHOICES) for (const g of CTA_GROUPS) { const c = t.cells.get(cellKey(ch, g)); if (c) out.push(`    ${cellLine(`${BRAIN_CHOICE_JA[ch]}×${CTA_GROUP_JA[g]}`, c)}`); }
  const dc = [...t.draftCloses].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, n]) => `${k} ${n}`).join("・");
  if (dc) out.push(`  待つ／答えるだけの番の下書きの締めの型（CTA の区分|型）: ${dc}`);
  return out;
}
