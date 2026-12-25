// scripts/lib/root-three.ts — 根本の3つの点検を外れの型ごとに（純関数・DB なし・LLM なし・台帳 #1654）
//
// 2026-12-25 作業員W1（台帳 #1654・CLAUDE.md「おかしな文を1通見つけた時」1.5 の根本の3つ・竹内さん 12/10「根本的な部分に原因があると思考する考えを仕組みに」）:
//   外れの多い型ごとに ①決めたのに届いていない（竹内さんの決めの KB があるのにスイッチが止めたまま）②材料が届いていない
//   ③古い決まりが上書き（台帳 B・P・X・F・D の行・往復の型・出口の直し）を、証拠（KB の key・スイッチ・台帳の行 id・材料の層の key）付きで出す。
//   入力は2つとも夜の台本の出力（本文なし）: ①最初に切れたつなぎ（scripts/reply-miss-chain.ts --json の番ごとの行・why は「つなぎ:key」の札だけ）
//   ②決めたのに入っていない（scripts/check-decisions-reflected.ts --json の builtOff＝作ったが止めたまま・スイッチの名前つき）。
//   型＝最初に切れたつなぎ＋その中の最初の札（例 override:B05・final:unknown_exit:xxx・material:fact_not_in_material）。判定の迷った番（doubt）は型に数えず別に出す。
//   ①の結び方（推測で埋めない）: ③の台帳の行の sw（スイッチの名前と向き）に出る名前 → 止めたままの決めの switches に同じ名前がある時だけ「届いていない」。
//   ③は override のつなぎの札と、final:unknown_exit:<出口> を台帳の exit で引けた物（ledgerOfExit と同じ当て方）。②は material のつなぎ（H2・mc:C を含む）。
//   どれにも当たらない型は「他（読み・書き手・言い回し・道）」と正直に出す（3つのどれかに押し込まない）。

export type ChainRow = { id: number; at: string; first: string; broken: ReadonlyArray<string>; why: ReadonlyArray<string>; doubt?: boolean };
export type OverrideRowLite = { id: string; layer: string; sw: string; exit?: ReadonlyArray<string> };
export type BuiltOffDecision = { key: string; p?: number | null; switches: ReadonlyArray<string>; ledger?: ReadonlyArray<number> };
export type ThreeVerdict = "decided" | "override" | "material" | "other";
export type ThreeOut = {
  type: string; n: number; doubt: number;
  material: { n: number; keys: string[] };
  override: { n: number; ids: string[]; switches: string[] };
  decided: { keys: string[]; switches: string[] };
  verdict: ThreeVerdict;
  /** 直す向き（1行） */
  direction: string;
  /** その型の番の id（試験の問題・守りの問題の候補の元・3つまで） */
  exampleIds: number[];
};

export const VERDICT_JA: Record<ThreeVerdict, string> = {
  decided: "① 決めたのに届いていない", override: "③ 古い決まりが上書き", material: "② 材料が届いていない", other: "3つの外（読み・書き手・言い回し・道）",
};
const SWITCH_TOKEN_RE = /\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g;
/** 台帳の sw（"BRAIN_DEMOTE_IMAGE_ONLY(下げる)"・"signal_decided(上書き)・BRAIN_DEMOTE_SIGNAL(下げる)"・"always"）からスイッチの名前 */
export function switchesOfSw(sw: string | null | undefined): string[] {
  return [...new Set(String(sw ?? "").match(SWITCH_TOKEN_RE) ?? [])];
}
const linkOf = (w: string) => w.split(":")[0];
const keyOf = (w: string) => w.slice(w.indexOf(":") + 1);
/** 型＝最初に切れたつなぎ＋その中の最初の札（札が同じ層の頭で始まる時は重ねない: final:final:unknown_exit → final:unknown_exit）。切れが無い番は first のまま（none・wording・label・out） */
export function typeKeyOf(r: ChainRow): string {
  const w = r.why.find((x) => linkOf(x) === r.first);
  if (!w) return r.first;
  const k = keyOf(w);
  return (k.startsWith(`${r.first}:`) ? k : `${r.first}:${k}`).slice(0, 80);
}
/** 出口がどれか分からない差（final:unknown_exit・その分け）＝上書きの証拠にしない */
export const isUnknownExit = (key: string) => /^final:unknown_exit(?::|$)/.test(key);
/** 上書きの札 → 台帳の行。札は台帳の id（B05・X03・F02…＝根本の差の層が台帳で引いた物）か exit:<出口>（台帳に無い出口）か往復の型（reply-context:…）。当たらなければ null＝台帳に無い */
export function ledgerRowOf(key: string, ledger: ReadonlyArray<OverrideRowLite>): OverrideRowLite | null {
  const ex = key.startsWith("exit:") ? key.slice(5) : null;
  if (ex) return ledger.find((r) => r.exit?.includes(ex)) ?? null;
  return ledger.find((r) => r.id === key) ?? null;
}
/** 字の順（環境の言語の並びに頼らない＝毎晩同じ順） */
const byCode = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const topKeys = (m: Map<string, number>, n = 3) => [...m].sort((a, b) => b[1] - a[1] || byCode(a[0], b[0])).slice(0, n).map(([k]) => k);
const inc = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);

/** 型ごとの根本の3つ（件数の多い順・minN 未満の型は出さない） */
export function rootThreeOf(rows: ReadonlyArray<ChainRow>, ledger: ReadonlyArray<OverrideRowLite>, builtOff: ReadonlyArray<BuiltOffDecision>, o: { top?: number; minN?: number } = {}): ThreeOut[] {
  const top = o.top ?? 10, minN = o.minN ?? 3;
  const by = new Map<string, ChainRow[]>(), doubtBy = new Map<string, number>();
  for (const r of rows) {
    const t = typeKeyOf(r);
    if (r.doubt) { inc(doubtBy, t); continue; }
    by.set(t, [...(by.get(t) ?? []), r]);
  }
  const offBySwitch = new Map<string, string[]>();
  for (const d of builtOff) for (const s of d.switches) offBySwitch.set(s, [...(offBySwitch.get(s) ?? []), d.key]);
  const out: ThreeOut[] = [];
  for (const [type, rs] of by) {
    if (rs.length < minN) continue;
    const mat = new Map<string, number>(), ovr = new Map<string, number>(), sws = new Set<string>();
    let mN = 0, oN = 0;
    for (const r of rs) {
      const ms = r.why.filter((w) => linkOf(w) === "material");
      if (ms.length) { mN++; for (const w of ms) inc(mat, keyOf(w)); }
      const rowsHit = new Set<string>();
      for (const w of r.why) {
        const l = linkOf(w);
        if (l !== "override" && l !== "final") continue;
        const k = keyOf(w);
        if (l === "final" && isUnknownExit(k)) continue; // 出口が分からない差は ③ の証拠にしない
        const lr = ledgerRowOf(k, ledger);
        rowsHit.add(lr?.id ?? k);
        if (lr) for (const s of switchesOfSw(lr.sw)) sws.add(s);
      }
      if (rowsHit.size) { oN++; for (const id of rowsHit) inc(ovr, id); }
    }
    const decidedSw = [...sws].filter((s) => offBySwitch.has(s)).sort();
    const decidedKeys = [...new Set(decidedSw.flatMap((s) => offBySwitch.get(s) ?? []))].sort();
    const verdict: ThreeVerdict = decidedKeys.length ? "decided" : oN * 2 >= rs.length ? "override" : mN * 2 >= rs.length ? "material" : oN > 0 && oN >= mN ? "override" : mN > 0 ? "material" : "other";
    const ids = topKeys(ovr), mk = topKeys(mat);
    const direction = verdict === "decided" ? `決めの段を上げる（止めたまま: ${decidedSw.join("・")}・決め ${decidedKeys.slice(0, 3).join("・")}）`
      : verdict === "override" ? `上書きを材料に下げる（台帳 ${ids.join("・")}${sws.size ? `・スイッチ ${[...sws].sort().slice(0, 3).join("・")}` : ""}）`
      : verdict === "material" ? `材料を届ける（${mk.join("・")}）`
      : `3つの外＝${type.split(":")[0]} の層を読む（推測で3つに入れない）`;
    out.push({
      type, n: rs.length, doubt: doubtBy.get(type) ?? 0,
      material: { n: mN, keys: mk }, override: { n: oN, ids, switches: [...sws].sort() },
      decided: { keys: decidedKeys, switches: decidedSw }, verdict, direction,
      exampleIds: rs.map((r) => r.id).slice(0, 3),
    });
  }
  return out.sort((a, b) => b.n - a.n || byCode(a.type, b.type)).slice(0, top);
}

/** 自己点検: 型の数の和は迷っていない番を超えない・各型の ②③ の数は型の数を超えない・① は ③ のスイッチから来る */
export function checkRootThree(rows: ReadonlyArray<ChainRow>, outs: ReadonlyArray<ThreeOut>): string[] {
  const errs: string[] = [];
  const sure = rows.filter((r) => !r.doubt).length;
  const sum = outs.reduce((a, o) => a + o.n, 0);
  if (sum > sure) errs.push(`型の数の和 ${sum} が迷っていない番 ${sure} を超える`);
  for (const o of outs) {
    if (o.material.n > o.n || o.override.n > o.n) errs.push(`${o.type}: ②${o.material.n}／③${o.override.n} が型の数 ${o.n} を超える`);
    if (o.decided.switches.some((s) => !o.override.switches.includes(s))) errs.push(`${o.type}: ① のスイッチが ③ の台帳の行から来ていない`);
    if (o.verdict === "decided" && !o.decided.keys.length) errs.push(`${o.type}: ① なのに決めの key が無い`);
  }
  return errs;
}

/** 朝の行（数と札だけ・本文なし） */
export function rootThreeLines(outs: ReadonlyArray<ThreeOut>, total: { rows: number; doubt: number }): string[] {
  const c = (v: ThreeVerdict) => outs.filter((o) => o.verdict === v).length;
  const lines = [`根本の3つ（外れの型 上位 ${outs.length}・番 ${total.rows}・迷い ${total.doubt}）: ① ${c("decided")}・③ ${c("override")}・② ${c("material")}・3つの外 ${c("other")}`];
  for (const o of outs) lines.push(`  ${o.type} ${o.n}番${o.doubt ? `（迷い ${o.doubt}）` : ""}: ${VERDICT_JA[o.verdict]}｜②${o.material.n}・③${o.override.n}${o.decided.keys.length ? `・① ${o.decided.keys.length}件` : ""}｜${o.direction}`);
  return lines;
}

/** 台帳の案の形（scripts/lib/found-gap-ledger.ts の FoundGap と同じ鍵） */
export type RootThreeGap = { title: string; owner: string; next: string; priority: number; area: string };
/** 台帳の案（① と ③ の型だけ＝直す向きが決まる物。② と 3つの外は数を朝に出すだけ）。題の頭（「（」の前）で重ねない＝数は（）の中 */
export function rootThreeGapsOf(outs: ReadonlyArray<ThreeOut>, o: { minN?: number } = {}): RootThreeGap[] {
  const minN = o.minN ?? 5;
  return outs.filter((x) => x.n >= minN && (x.verdict === "decided" || x.verdict === "override")).map((x) => ({
    title: `根本の3つ ${x.type}: ${VERDICT_JA[x.verdict]}（${x.n}番・#1654）`,
    owner: "統括役", area: "土台", priority: 1,
    next: `${x.direction}。証拠: ${x.verdict === "decided" ? `決め ${x.decided.keys.join("・")}／` : ""}台帳 ${x.override.ids.join("・") || "-"}／番 ${x.exampleIds.join("・")}（試験の問題と守りの問題の候補の元）。完了: この型の番が次の30日で半分以下・直した番から試験の問題2〜3問と守りの問題1問（正解は竹内さんの送信か第2の竹内の作り直し）`,
  }));
}
