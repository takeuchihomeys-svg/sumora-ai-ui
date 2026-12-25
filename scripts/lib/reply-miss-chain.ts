// scripts/lib/reply-miss-chain.ts — 返信の一致の外れを「最初に切れたつなぎ」で数える（純関数・DB なし・LLM なし・本文を持たない）
//
// 2026-12-25 作業員W1（台帳 #1722・統括役 12/25 08:25・KB f4aa3d24 ④「竹内さんの番ごとに、どのつなぎで最初に切れたか
//   （材料→読み→統括の重点→ブレインの道→AIX のボタン・ピッカー→書き手→最終の点検）を全部の記録で数え、切れ目の件数の多い所から作る。1件の狭い直しは後回し」）:
//   外れ＝見張り line_watch_turns の竹内さんの番で、判定（verdict）が same／same_meaning／na でない番＝返信の一致（reply_match）の外れ。全部の記録（7/05〜）で数える。
//   つなぎ（上から順。1番に1つ＝一番上で切れた所。下のつなぎが切れていても、上が切れていれば上に数える。どこが切れたかは broken に全部残す）:
//     no_brain ⓪ ブレインの判断が無い・届かない（判断の記録なし／直した例の控えにブレインの方向が無い・古い方針の使い回し／AIX の外れの H8 時間切れ）
//     material ① 材料（直した例の差の層 material／AIX の外れの H2 材料が届いていない）
//     read     ② 読み（差の層 read の読み落とし・余計・約束と答え／AIX の外れの H3 今の位置・H4 行き先・H5 順番の読み違い）
//     focus    ③ 統括の重点（digest.fc の重点が、竹内さんの解剖の重点と違う。人だけが知る事で分かれる組 relation↔promise_keep は除く＝conductor-focus.focusHumanOnlyMiss）
//     route    ④ ブレインの道＝返信か AIX か（見張りの AIX の判定 unexpected＝ブレインは返信・竹内さんは AIX／not_pressed＝ブレインは AIX・竹内さんは押さない／差の層 judge の aix_not_reply）
//     aix      ⑤ AIX のボタン・ピッカー（見張りの other＝どちらも AIX でボタンが違う／ボタンは合いピッカーが違う／AIX の外れの H1 AIX の意味を知らない）
//     override ⑥ 上書き（差の層 override＝古い決まり・往復の型・台帳の行／AIX の外れの H6 決め打ちの上書き）
//     gen      ⑦ 書き手（差の層 gen＝ブレインの方向にある手を生成が書かない・ない手を書く）
//     final    ⑧ 最終の点検・出口（差の層 final＝出口・最終チェックが消した・足した）
//       ただし次の物差しの final:unknown_exit:other_draft（下書きがどの版とも重ならない＝写しの生成と別の下書き。画面の ✨ 改善・整えるは
//       aiDraftRef だけを変え、写し tpo_debug は前の生成のまま＝app/page.tsx handleEnhanceReply・polish-draft）は切れたか分からない差＝印にしない
//   返信の道の文の外れは、毎週の表と同じ決定論の分け（app/lib/line-watch-miss-cause.ts classifyMiss・10/28 に 63番を読んで作った分け）も印にする（12/25 W1）:
//     F1〜F4＝本来 AIX／スタッフの手の番 → ④ 道・C＝送った事・決まった事が届いていない → ① 材料・D＝部品のぶつかり（明日一番・営業時間・約束の蒸し返し）→ ⑥ 上書き・
//     N＝行為も事実も同じ（言い回しだけ）→ 切れ目なし（wording）・要読む A/B・E＝読まないと分からない → 印にしない（推測で埋めない）
//   判定の迷い（12/25 W1・台帳 #1703「竹内さんの番の外れの24%が迷いの判定」）: 見張りの判定そのものが迷った番（verdict_detail.uncertain＝言い回しが
//     とても遠い partial・wording_far。毎朝の見張りの表 line-watch-daily の uncertain と同じ印）は、切れ目を変えずに別に数える（つなぎごとの「うち判定の迷い」・
//     迷いを除いた順）。迷いの多いつなぎは、直す前に判定の読み直し（#1703 ①）が先
//   切れ目なし（数えるが、つなぎの切れにしない）: wording＝直した例の差が言い回しだけ（差の部分が無い番も）／label＝AIX の外れの H7 正解の印の揺れ／
//     none＝差の記録が無い（直した例も、AIX の外れの印も、AIX の判定の外れも無い＝どこで切れたか分からない。推測で埋めない）
//   対象外: 申込の後の番（差の層 judge:post_apply＝project_post_apply_out_of_scope）
//   重点の正解は竹内さんの解剖（takeuchi_compose_examples.anatomy.focus・3回読みで割れた番は無し）だけで切れに数える。
//     決まった札（conductor-focus.focusOfTakeuchiTurn）は解剖との一致が約5割（作業員5 の 11/07）なので、合う／違う を参考に別に数える（切れにしない）
//   順の理由: 材料が無ければ読めない・読めなければ重点を決められない・重点が違えば道（返信か AIX か）を選び違える・道が AIX ならボタンとピッカー・
//     返信なら上書き（型・古い決まり）→書き手→出口の順に渡る（KB f4aa3d24 の順・上書きは書き手に渡る前＝作業員D の「生成の前の型」と同じ所）
import { focusHumanOnlyMiss, FOCUS_KINDS } from "../../app/lib/conductor-focus";

export const CHAIN_LINKS = ["no_brain", "material", "read", "focus", "route", "aix", "override", "gen", "final"] as const;
/** 次の物差しの「下書きが写しの生成と別」の鍵（app/lib/root-cause-diff.ts unknownExitSubOf の other_draft） */
export const OTHER_DRAFT_KEY = "final:unknown_exit:other_draft";
export type ChainLink = typeof CHAIN_LINKS[number];
export const CHAIN_LABEL: Readonly<Record<ChainLink, string>> = {
  no_brain: "⓪ ブレインの判断が無い・届かない",
  material: "① 材料",
  read: "② 読み",
  focus: "③ 統括の重点",
  route: "④ ブレインの道（返信か AIX か）",
  aix: "⑤ AIX のボタン・ピッカー",
  override: "⑥ 上書き（古い決まり・型）",
  gen: "⑦ 書き手",
  final: "⑧ 最終の点検・出口",
};
export const CHAIN_REST = ["wording", "label", "none"] as const;
export type ChainRest = typeof CHAIN_REST[number];
export const CHAIN_REST_LABEL: Readonly<Record<ChainRest, string>> = {
  wording: "切れ目なし: 直した例の差が言い回しだけ",
  label: "切れ目なし: 正解の印の揺れ（H7）",
  none: "分からない: 差の記録が無い",
};
export type ChainFirst = ChainLink | ChainRest | "out";

/** 1番の材料（見張りの行・その番の判断・直した例の差の層・AIX の外れの印から。どれも本文なし） */
export type ChainInput = {
  id: number;
  at: string;
  hasDecision: boolean;
  /** 見張りの AIX の判定（verdict_detail.aix_verdict） */
  av: string | null;
  /** その番の判断の digest.fc（"promise_make:check|束:…" の形のまま） */
  fc: string | null;
  /** 竹内さんの解剖の重点（その番の最初の送信の前後3分・割れた番は null） */
  goldAnatomy: string | null;
  /** 決まった札の重点（参考） */
  goldRule: string | null;
  /** ボタンは合いピッカーが違う（AIX の根本の層 audit-aix-takeuchi-root の pickerMatch=false）。分からない時は null */
  pickerMiss: boolean | null;
  /** 直した例の差の層（scripts/root-cause-diff.ts の番の verdicts）。直した例が無い番は null */
  rc: ReadonlyArray<{ layer: string; key: string }> | null;
  /** AIX の外れの原因の軸（scripts/aix-miss-layers.ts --json の cause: H1〜H8／unknown）。AIX の外れでない番は null */
  hnet: { cause: string } | null;
  /** 返信の道の文の外れの原因の分け（line-watch-miss-cause.classifyMiss の F1〜F4・C・D・N・要読む:A/B・要読む:E）。文の外れでない番・読まなかった番は null か無し */
  mc?: string | null;
  /** 見張りの判定そのものが迷った番（verdict_detail.uncertain＝言い回しがとても遠い partial）。切れ目は変えず別に数える（#1703 の読み直しの対象） */
  judgeDoubt?: boolean | null;
};
export type ChainOut = { id: number; at: string; first: ChainFirst; broken: ChainLink[]; why: string[]; focusRef: "hit" | "miss" | "human" | null; doubt?: boolean };

const FOCUS_SET: ReadonlySet<string> = new Set(FOCUS_KINDS);
/** digest.fc の重点（":" と "|" の前）。重点の種類でなければ null */
export function fcFocusOf(fc: string | null | undefined): string | null {
  const f = String(fc ?? "").split("|")[0].split(":")[0].trim();
  return FOCUS_SET.has(f) ? f : null;
}
const NO_DIR = "read:no_brain_direction:";

/** 1番の切れ目（純関数） */
export function chainOf(i: ChainInput): ChainOut {
  const broken = new Set<ChainLink>(), why: string[] = [];
  const add = (l: ChainLink, w: string) => { broken.add(l); why.push(`${l}:${w}`); };
  let noEvidence = false; // 控えそのものが無い差（前の写し）＝切れたかどうか分からない差がある
  if ((i.rc ?? []).some((v) => v.key === "judge:post_apply")) return { id: i.id, at: i.at, first: "out", broken: [], why: ["out:judge:post_apply"], focusRef: null, doubt: !!i.judgeDoubt };
  if (!i.hasDecision) add("no_brain", "no_decision");
  for (const v of i.rc ?? []) {
    if (v.layer === "read" && v.key.startsWith(NO_DIR)) {
      // 前の写しで控えそのものが無い番（no_snapshot）は「届かない」と言えない＝印にしない
      if (v.key.slice(NO_DIR.length) !== "no_snapshot") add("no_brain", v.key); else noEvidence = true;
      continue;
    }
    // 写しの生成と別の下書き（✨ 改善・整える 等）の差は、どの出口が切ったか言えない＝印にしない（推測で埋めない）
    if (v.key === OTHER_DRAFT_KEY) { noEvidence = true; continue; }
    if (v.layer === "material") add("material", v.key);
    else if (v.layer === "read") add("read", v.key);
    else if (v.layer === "judge") add("route", v.key);
    else if (v.layer === "override") add("override", v.key);
    else if (v.layer === "gen") add("gen", v.key);
    else if (v.layer === "final") add("final", v.key);
  }
  const h = i.hnet?.cause ?? null;
  if (h === "H8") add("no_brain", "H8");
  if (h === "H2") add("material", "H2");
  if (h === "H3" || h === "H4" || h === "H5") add("read", h);
  if (h === "H6") add("override", "H6");
  if (h === "H1") add("aix", "H1");
  if (i.av === "unexpected" || i.av === "not_pressed") add("route", `av:${i.av}`);
  if (i.av === "other") add("aix", "av:other");
  if (i.pickerMiss === true) add("aix", "picker");
  const mc = i.mc ?? null;
  if (mc === "F1" || mc === "F2" || mc === "F3" || mc === "F4") add("route", `mc:${mc}`);
  if (mc === "C") add("material", "mc:C");
  if (mc === "D") add("override", "mc:D");
  const fcF = fcFocusOf(i.fc);
  if (fcF && i.goldAnatomy && FOCUS_SET.has(i.goldAnatomy) && fcF !== i.goldAnatomy && !focusHumanOnlyMiss(fcF, i.goldAnatomy)) add("focus", `${fcF}->${i.goldAnatomy}`);
  const focusRef = fcF && i.goldRule && FOCUS_SET.has(i.goldRule) ? (fcF === i.goldRule ? "hit" : focusHumanOnlyMiss(fcF, i.goldRule) ? "human" : "miss") : null;
  const list = CHAIN_LINKS.filter((l) => broken.has(l));
  // 切れが無い番: H7＝印の揺れ・直した例の差が言い回しだけ（差の部分が無い番も）＝wording・控えが無い差がある／直した例が無い＝none（分からない）
  const first: ChainFirst = list[0] ?? (h === "H7" ? "label" : (i.rc && !noEvidence) || mc === "N" ? "wording" : "none");
  return { id: i.id, at: i.at, first, broken: list, why, focusRef, doubt: !!i.judgeDoubt };
}

export type ChainTally = {
  n: number;
  first: Map<ChainFirst, number>;
  any: Map<ChainLink, number>;
  /** つなぎごとの印の数（why の「つなぎ:印」）＝直す所の型 */
  keys: Map<string, number>;
  examples: Map<ChainFirst, number[]>;
  focusRef: { hit: number; miss: number; human: number };
  /** 判定の迷いの番（最初の印ごと・切れ目は変えない） */
  doubt: Map<ChainFirst, number>;
};
/** 数える（番の数＝最初に切れたつなぎ・どこかで切れた番＝any） */
export function chainTally(outs: ReadonlyArray<ChainOut>, maxEx = 3): ChainTally {
  const first = new Map<ChainFirst, number>(), any = new Map<ChainLink, number>(), keys = new Map<string, number>(), examples = new Map<ChainFirst, number[]>();
  const focusRef = { hit: 0, miss: 0, human: 0 }, doubt = new Map<ChainFirst, number>();
  for (const o of outs) {
    first.set(o.first, (first.get(o.first) ?? 0) + 1);
    for (const l of o.broken) any.set(l, (any.get(l) ?? 0) + 1);
    for (const w of new Set(o.why)) keys.set(w, (keys.get(w) ?? 0) + 1);
    const ex = examples.get(o.first) ?? [];
    if (ex.length < maxEx) { ex.push(o.id); examples.set(o.first, ex); }
    if (o.focusRef) focusRef[o.focusRef]++;
    if (o.doubt) doubt.set(o.first, (doubt.get(o.first) ?? 0) + 1);
  }
  return { n: outs.length, first, any, keys, examples, focusRef, doubt };
}

/** 自己点検（数えの形が壊れていないか・空なら問題なし） */
export function checkChain(outs: ReadonlyArray<ChainOut>, tally: ChainTally): string[] {
  const bad: string[] = [];
  const sum = [...tally.first.values()].reduce((a, b) => a + b, 0);
  if (sum !== outs.length || tally.n !== outs.length) bad.push(`最初に切れたつなぎの和 ${sum} が番の数 ${outs.length} と違う`);
  for (const o of outs) {
    const allowed: readonly string[] = [...CHAIN_LINKS, ...CHAIN_REST, "out"];
    if (!allowed.includes(o.first)) { bad.push(`番 ${o.id} の最初の印 ${o.first} が名簿に無い`); continue; }
    const earliest = CHAIN_LINKS.find((l) => o.broken.includes(l));
    if (earliest && o.first !== earliest) bad.push(`番 ${o.id} の最初の印 ${o.first} が切れた中で一番上の ${earliest} でない`);
    if (!earliest && (CHAIN_LINKS as readonly string[]).includes(o.first)) bad.push(`番 ${o.id} は切れが無いのに ${o.first}`);
    if (o.broken.some((l, k) => k > 0 && CHAIN_LINKS.indexOf(l) <= CHAIN_LINKS.indexOf(o.broken[k - 1]))) bad.push(`番 ${o.id} の broken がつなぎの順でない`);
  }
  for (const [l, n] of tally.any) if (n > outs.length) bad.push(`${l} の切れた番 ${n} が番の数を超える`);
  for (const [k, n] of tally.doubt) if (n > (tally.first.get(k) ?? 0)) bad.push(`${k} の判定の迷い ${n} が最初の印の番 ${tally.first.get(k) ?? 0} を超える`);
  return bad;
}

/**
 * 2026-12-25 W1（台帳 #1722 ②・統括役 12/25 19:2x「quality_daily root_chain:* と LINKS へ足してよい（記録だけ）」）: 最初に切れたつなぎの数を quality_daily に残す行（純関数）。
 *   scope は takeuchi（台本は竹内さんの番だけを数える）。窓は2つ: 全部の記録（接尾なし）と直近 recentDays 日（`:28d` のように付ける＝朝の切れ目の物差し LINKS が読む）。
 *   root_chain:all … value＝外れの番・n＝外れの番・detail に最初の印ごとの数・どこかで切れた番・判定の迷い・重点の参考
 *   root_chain:<つなぎ> … value＝最初にそこで切れた番・n＝外れの番（割合の分母）・detail に どこかで切れた番・うち判定の迷い・印の上位5（`つなぎ:` を外した名前）
 *   切れが0のつなぎも書く（前の晩との差が読める）。例の id は書かない（数だけ）。物差し ruler は detail に残す（書くのは今の物差し now の時だけ＝台本が止める）
 */
export type ChainQualityRow = { day: string; metric: string; scope: string; value: number; n: number; source: string; detail: Record<string, unknown> };
export const CHAIN_QUALITY_VERSION = 1;
export function chainQualityRows(outs: ReadonlyArray<ChainOut>, o: { day: string; recentFromMs: number; recentDays: number; ruler: string; source: string; scope?: string }): ChainQualityRow[] {
  const scope = o.scope ?? "takeuchi";
  const rows: ChainQualityRow[] = [];
  const obj = <K extends string>(m: Map<K, number>) => Object.fromEntries([...m].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]))));
  const put = (suffix: string, xs: ReadonlyArray<ChainOut>, window: string) => {
    const t = chainTally(xs, 0);
    const base = { v: CHAIN_QUALITY_VERSION, ruler: o.ruler, window };
    rows.push({ day: o.day, metric: `root_chain:all${suffix}`, scope, value: t.n, n: t.n, source: o.source, detail: { ...base, first: obj(t.first), any: obj(t.any), doubt: obj(t.doubt), focus_ref: { ...t.focusRef } } });
    for (const l of CHAIN_LINKS) {
      const keys = [...t.keys].filter(([w]) => w.startsWith(`${l}:`)).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 5).map(([w, n]) => [w.slice(l.length + 1), n] as const);
      rows.push({ day: o.day, metric: `root_chain:${l}${suffix}`, scope, value: t.first.get(l) ?? 0, n: t.n, source: o.source, detail: { ...base, any: t.any.get(l) ?? 0, doubt: t.doubt.get(l) ?? 0, keys: Object.fromEntries(keys) } });
    }
  };
  put("", outs, "all");
  put(`:${o.recentDays}d`, outs.filter((x) => Date.parse(x.at) >= o.recentFromMs), `${o.recentDays}d`);
  return rows;
}

/** 台帳の案の順（最初に切れたつなぎの件数の多い順・同じ数はつなぎの順）。sure＝判定の迷いの番を除いた数で並べる */
export function rankLinks(t: ChainTally, sure = false): Array<readonly [ChainLink, number]> {
  return CHAIN_LINKS.map((l) => [l, (t.first.get(l) ?? 0) - (sure ? t.doubt.get(l) ?? 0 : 0)] as const)
    .filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1] || CHAIN_LINKS.indexOf(a[0]) - CHAIN_LINKS.indexOf(b[0]));
}
const pct = (a: number, b: number) => (b ? `${Math.round((1000 * a) / b) / 10}%` : "—");
/** 出す行（件数の多い順・同じ数はつなぎの順） */
export function chainLines(title: string, outs: ReadonlyArray<ChainOut>, maxEx = 3): string[] {
  const t = chainTally(outs, maxEx);
  const order = (k: ChainFirst) => { const i = ([...CHAIN_LINKS, ...CHAIN_REST, "out"] as readonly string[]).indexOf(k); return i < 0 ? 99 : i; };
  const label = (k: ChainFirst) => (k === "out" ? "対象外（申込の後）" : (CHAIN_LINKS as readonly string[]).includes(k) ? CHAIN_LABEL[k as ChainLink] : CHAIN_REST_LABEL[k as ChainRest]);
  const firsts = [...t.first].sort((a, b) => b[1] - a[1] || order(a[0]) - order(b[0]));
  const out = [`■ ${title}（外れ ${t.n}番・最初に切れたつなぎ・件数の多い順）`];
  for (const [k, n] of firsts) {
    const anyN = (CHAIN_LINKS as readonly string[]).includes(k) ? t.any.get(k as ChainLink) ?? 0 : null;
    const keys = [...t.keys].filter(([w]) => w.startsWith(`${k}:`)).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([w, x]) => `${w.slice(k.length + 1)} ${x}`).join("・");
    out.push(`  ${String(n).padStart(4)}（${pct(n, t.n)}） ${label(k)}${anyN != null ? `｜どこかで切れた番 ${anyN}` : ""}${t.doubt.get(k) ? `｜うち判定の迷い ${t.doubt.get(k)}` : ""}${keys ? `｜印 ${keys}` : ""}｜例 ${(t.examples.get(k) ?? []).join(" ")}`);
  }
  const notFirst = CHAIN_LINKS.filter((l) => !t.first.has(l) && (t.any.get(l) ?? 0) > 0);
  if (notFirst.length) out.push(`  （最初ではないが切れていた: ${notFirst.map((l) => `${CHAIN_LABEL[l]} ${t.any.get(l)}`).join("・")}）`);
  const dN = [...t.doubt.values()].reduce((a, b) => a + b, 0);
  if (dN) out.push(`  判定の迷い（見張りの判定が言い回しのとても遠い partial）${dN}番（${pct(dN, t.n)}）: 切れ目は変えずに数えた（迷いの多いつなぎは、直す前に判定の読み直し #1703 が先）`);
  const fr = t.focusRef;
  if (fr.hit + fr.miss + fr.human) out.push(`  参考: 重点を決まった札（解剖との一致 約5割）と比べると 合う ${fr.hit}・違う ${fr.miss}・人だけが知る事で分かれる ${fr.human}（切れには数えない）`);
  return out;
}
