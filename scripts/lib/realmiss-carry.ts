// scripts/lib/realmiss-carry.ts — 本物の外れの晩で消えた問（比べられなかった問）を次の晩の組み方の先頭へ持ち越す（純関数・DB なし・LLM なし）
//
// 2027-01-02 W2（台帳 #2297・親 #2296・KB a8d62af4・統括役 01/02 11時台の頼み）:
//   竹内さん（01/02 11時台）「こんなに消えてしまう原因とかもさ、ちゃんと考えて、ちゃんともう土台強化してさ、切れることないようにするのが理想やね。
//   試験のブレインもちゃんと強化するように土台を」。本物の外れの晩で比べられた割合は 12/26 28%・12/28 53%・12/29 0%・12/30 55%・12/31 3%（残高切れ）・
//   01/01 は流れていない（統括役の数え）。比べられなかった問は、次の晩の組み方（回す外れ・守りの一回り）で「入った」扱いになり、後ろへ回っていた
//   （lastIncludedOf は組み方の parts を読む＝流れなかった晩も入った晩に数える）＝消えた問がもう一度比べられるまで何晩もかかった。
//   理解の書面 ① 形: 組み方を作る手（planNight）の前に「前の晩の結果を読む」手を1つ足す。分かれ道は 前の晩の比べがある（消えた問だけ持ち越す）／
//      無い（関所で止めた・列から外した・比べていない＝その晩の組み方を丸ごと持ち越す）。持ち越しは各部（外れ・足した問題・守り）の先頭に合流し、
//      先に流す外れと同じ側（上限で削らない）に置く。流す順（外れ→足した問題→守り）と、残りの額の分け方（回す外れと守りで同じ割合）は変えない。
//   ② 前提: 前の晩＝一番新しい前の組み方のファイル（realmiss-candidates/<YYYYMMDD>-plan.json）の晩。比べ＝その晩の全部 on の組の比べのファイル
//      （results/<rt-on-MMDD>.realmiss-compare.json の pairs・realmiss-uncomparable.json の ids はこの pairs の「比べられない」と同じ物＝uncomparableOf）。
//      比べのファイルが無い時は realmiss-uncomparable.json（同じ組の名の時だけ・ids に段の違いを含む＝訳なし・段の違いは数だけ残す）。晩の控えの lost は数だけ（id が無い）。
//      例外: 前の組み方が無い最初の晩＝持ち越しなし／段の違い（片方は下書きなし・片方は下書きの文＝わざと比べない）＝持ち越さない／その晩の組み方に
//      入っていなかった問（回す外れ・守りの「次の晩へ」＝わざと流していない）＝持ち越さない（一回りが拾う）／今夜の表に無い問＝持ち越さない（数だけ残す）。
//   ③ 入れ物: 組み方のファイル（NightPlan）に carry（前の晩・丸ごとか・持ち越した id・問ごとの訳・訳ごとの数・続けて消えた晩の数・2晩以上の印）。
//      前の版のファイルには無い＝次の晩の「続けて消えた」は 1晩目から数える。
//   ④ 言い直し（私の要約）: 「前の晩に比べられなかった問（段の違いは除く）は、次の晩の組み方の先頭に必ず入れ、上限で削らない。晩ごと止めた・外した晩は、
//      その晩の候補を丸ごと次の晩へ。2晩続けて消えた問には印を付け、3晩目も積むが、訳（材料・網・上限・結果なし・数えられる回なし・止めた晩）ごとの数を控えに残す。」
//   残高切れは問ごとには分けられない（結果の行は「ブレインが null」だけ・402 の字は組の口にしか無い＝どの問の呼び出しかは口の行の順でしか読めない）。
//      組ごとの残高切れの印の数（口の「Insufficient Balance」の行）を控えに並べて残す（balance）。晩ごとの訳の数の正本は統括役の realmiss-night の控え。
//   2027-01-02 W2（#2298 ③・統括役 12時台）: 組み方は上限を越えない（planNight の fitCap）。持ち越しも上限に入る分だけ流し、入らない問（その晩の新しい問も）は
//      capDeferred に残して次の晩の持ち越しへ（訳「上限で次の晩へ」・続けた晩の数も数える）。
//   止める: EXAM_REALMISS_CARRY=off（今まで通り・持ち越さない）

/** 訳の文の頭（scripts/lib/realmiss-compare.ts の STAGE_DIFF_WHY・MAT_MISS_WHY・NET_STOP_WHY と同じ字・試験で比べて止める。重い import を組み方に持ち込まない） */
export const CARRY_STAGE_DIFF_WHY = "段が違う";
export const CARRY_MAT_MISS_WHY = "材料が欠けた";
export const CARRY_NET_STOP_WHY = "審査の事情で測れない";
/** 比べの1問の動きの「比べられない」（realmiss-compare の PairRow.move と同じ字） */
export const CARRY_UNCOMPARABLE_MOVE = "比べられない";
/** 持ち越しを止めるスイッチ（off で今まで通り） */
export const CARRY_SWITCH = "EXAM_REALMISS_CARRY";
export const carryOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}) => (env[CARRY_SWITCH] ?? "").trim().toLowerCase() !== "off";
/** 続けて消えた晩の数がこれ以上の問に印（統括役「2晩続けて消えた問は、候補の控えに印を付けます」） */
export const CARRY_AGAIN_NIGHTS = 2;

/** 訳なし＝比べのファイルが無く realmiss-uncomparable.json の ids だけで読んだ（問ごとの訳が無い・段の違いを分けられない） */
/** 上限で次の晩へ＝組み方が上限に入らず流さなかった問（#2298 ③・planNight の capDeferred）。上限＝流す途中で組の上限に届いて結果が無い問 */
export type CarryWhy = "材料" | "網" | "上限" | "上限で次の晩へ" | "結果なし" | "数えられる回なし" | "止めた晩" | "訳なし";
export const CARRY_WHYS: ReadonlyArray<CarryWhy> = ["材料", "網", "上限", "上限で次の晩へ", "結果なし", "数えられる回なし", "止めた晩", "訳なし"];
/** 比べの1問（比べのファイルの pairs の要る所だけ） */
export type CarryPair = { id: string; move?: string | null; why?: string | null; main?: unknown; on?: unknown };
export type CarryIn = {
  /** 前の晩（組み方の晩・YYYY-MM-DD） */ night: string;
  /** その晩の組み方に入っていた問（parts の外れ・足した問題・守り・流す順） */ planned: ReadonlyArray<string>;
  /** その晩の比べの pairs。null＝比べていない晩（関所で止めた・列から外した・流れていない）＝丸ごと持ち越す */ pairs: ReadonlyArray<CarryPair> | null;
  /** 比べのファイルが無い時の2番目の読み: realmiss-uncomparable.json（その晩の全部 on の組の名が同じ時だけ・ids は段の違いを含む＝stage は数だけ） */ uncomparable?: { ids: ReadonlyArray<string>; stage: number } | null;
  /** 丸ごと持ち越す訳（係の印 等・無ければ「比べのファイルが無い」） */ wholeWhy?: string | null;
  /** その晩の組み方の carry（その晩に持ち越して入れた問と続けて消えた晩の数）。前の版のファイルは無い */ prev?: { ids?: ReadonlyArray<string> | null; streak?: Readonly<Record<string, number>> | null } | null;
  /** 2027-01-02 W2（#2298 ③）: その晩の組み方が上限に入らず次の晩へ回した問（planNight の capDeferred の id・流していない＝比べに関わらず持ち越す） */ capDeferred?: ReadonlyArray<string> | null;
  /** 今夜の表にある問（無い問は持ち越さない＝数だけ残す） */ tonight: ReadonlySet<string>;
  /** 上限で流れなかった問（組ごと・その組の回が上限で止まった／流さなかった回の問・結果の行が無い組だけに当てる） */ capIds?: { main?: ReadonlySet<string> | null; on?: ReadonlySet<string> | null } | null;
  /** 組の口の残高切れの印の数（並べて残すだけ・問ごとの訳には使わない） */ balance?: { main: number | null; on: number | null } | null;
};
export type CarryRec = {
  v: 1;
  /** 前の晩 */ from: string;
  /** 比べていない晩の丸ごと持ち越し */ whole: boolean; wholeWhy: string | null;
  /** 今夜の先頭に入れる問（その晩の組み方の順） */ ids: string[];
  whyOf: Record<string, CarryWhy>;
  byWhy: Partial<Record<CarryWhy, number>>;
  /** 続けて消えた晩の数（1＝前の晩だけ） */ streak: Record<string, number>;
  /** 2晩以上続けて消えた問（印）とその訳ごとの数 */ again: string[]; againByWhy: Partial<Record<CarryWhy, number>>;
  /** 段の違いで入れなかった数（わざと比べない） */ stageSkipped: number;
  /** 読んだ物: compare＝比べのファイル（問ごとの訳）・uncomparable＝realmiss-uncomparable.json の ids（訳なし）・whole＝比べていない晩の丸ごと */ source: "compare" | "uncomparable" | "whole";
  /** uncomparable で読んだ晩の段の違いの数（問ごとに分けられない＝入れた） */ stageUnknown: number;
  /** 消えたが今夜の表に無い問（持ち越さない） */ notInTable: string[];
  /** 組の口の残高切れの印の数（問ごとには分けない） */ balance: { main: number | null; on: number | null } | null;
};

/** 比べの1問が消えた訳（純関数）。null＝比べた・段の違い（わざと比べない）。材料・網の訳の字が先、次に上限（結果の行が無い組の回が上限）、結果なし、数えられる回なし */
export function lostWhyOf(p: CarryPair, capIds?: CarryIn["capIds"]): CarryWhy | null {
  if (p.move !== CARRY_UNCOMPARABLE_MOVE) return null;
  const w = p.why ?? "";
  if (w.startsWith(CARRY_STAGE_DIFF_WHY)) return null;
  if (w.startsWith(CARRY_MAT_MISS_WHY)) return "材料";
  if (w.startsWith(CARRY_NET_STOP_WHY)) return "網";
  if ((!p.main && capIds?.main?.has(p.id)) || (!p.on && capIds?.on?.has(p.id))) return "上限";
  if (!p.main || !p.on) return "結果なし";
  return "数えられる回なし";
}
const tally = (ids: ReadonlyArray<string>, whyOf: Readonly<Record<string, CarryWhy>>): Partial<Record<CarryWhy, number>> => {
  const out: Partial<Record<CarryWhy, number>> = {};
  for (const id of ids) { const w = whyOf[id]; out[w] = (out[w] ?? 0) + 1; }
  return out;
};
/** 前の晩から今夜へ持ち越す問（純関数） */
export function carryOf(i: CarryIn): CarryRec {
  const planned = [...new Set(i.planned)];
  const inPlan = new Set(planned);
  const whyOf: Record<string, CarryWhy> = {};
  let stageSkipped = 0;
  const source: CarryRec["source"] = i.pairs !== null ? "compare" : i.uncomparable ? "uncomparable" : "whole";
  if (source === "whole") {
    for (const id of planned) whyOf[id] = "止めた晩";
  } else if (source === "uncomparable") {
    const u = new Set(i.uncomparable!.ids);
    for (const id of planned) if (u.has(id)) whyOf[id] = "訳なし";
  } else {
    const seen = new Set<string>();
    for (const p of i.pairs!) {
      if (!inPlan.has(p.id) || seen.has(p.id)) continue;
      seen.add(p.id);
      if (p.move === CARRY_UNCOMPARABLE_MOVE && (p.why ?? "").startsWith(CARRY_STAGE_DIFF_WHY)) { stageSkipped++; continue; }
      const w = lostWhyOf(p, i.capIds);
      if (w) whyOf[p.id] = w;
    }
    // 組み方に入っていたのに比べの pairs に無い問＝比べていない（結果なし）
    for (const id of planned) if (!seen.has(id)) whyOf[id] = "結果なし";
  }
  // 上限で次の晩へ回した問（流していない・組み方の parts に無い）は、比べの有る無しに関わらず持ち越す（同じ晩に消えた問の後ろ）
  const capDef = [...new Set(i.capDeferred ?? [])].filter((id) => !inPlan.has(id));
  for (const id of capDef) whyOf[id] = "上限で次の晩へ";
  const lost = [...planned.filter((id) => whyOf[id]), ...capDef];
  const ids = lost.filter((id) => i.tonight.has(id));
  const notInTable = lost.filter((id) => !i.tonight.has(id));
  const prevIds = new Set(i.prev?.ids ?? []);
  const streak: Record<string, number> = {};
  for (const id of ids) streak[id] = prevIds.has(id) ? Math.max(1, Number(i.prev?.streak?.[id]) || 1) + 1 : 1;
  const again = ids.filter((id) => streak[id] >= CARRY_AGAIN_NIGHTS);
  const keep: Record<string, CarryWhy> = Object.fromEntries(ids.map((id) => [id, whyOf[id]]));
  return {
    v: 1, from: i.night, whole: source === "whole", wholeWhy: source === "whole" ? (i.wholeWhy ?? "比べのファイルが無い") : null,
    ids, whyOf: keep, byWhy: tally(ids, keep), streak, again, againByWhy: tally(again, keep), stageSkipped, source, stageUnknown: source === "uncomparable" ? Math.max(0, Number(i.uncomparable!.stage) || 0) : 0, notInTable,
    balance: i.balance ?? null,
  };
}
const md = (night: string) => `${night.slice(5, 7)}/${night.slice(8, 10)}`;
const whyText = (m: Partial<Record<CarryWhy, number>>) => CARRY_WHYS.filter((w) => (m[w] ?? 0) > 0).map((w) => `${w} ${m[w]}`).join("・") || "0";
/** 組み方の1行（純関数）。持ち越しが無い晩も出す（0 を見せる） */
export function carryLine(c: CarryRec | null | undefined): string | null {
  if (!c) return null;
  const bal = c.balance && ((c.balance.main ?? 0) > 0 || (c.balance.on ?? 0) > 0) ? `・組の口の残高切れの印 main ${c.balance.main ?? "?"}／全部 on ${c.balance.on ?? "?"}（問ごとには分けない）` : "";
  const head = c.whole ? `前の晩 ${md(c.from)} は比べていない（${c.wholeWhy}）＝その晩の候補を丸ごと ${c.ids.length}問` : `前の晩 ${md(c.from)} に消えた ${c.ids.length}問（${whyText(c.byWhy)}）`;
  return `持ち越し（#2297）: ${head}を先頭に（続けて消えた晩の多い問から）${c.stageSkipped ? `・段の違い ${c.stageSkipped}問は入れない（わざと比べない）` : ""}${c.source === "uncomparable" ? `・⚠ 比べのファイルが無く realmiss-uncomparable.json の ids で読んだ（訳なし${c.stageUnknown ? `・段の違い ${c.stageUnknown}問を分けられない＝入れた` : ""}）` : ""}${c.again.length ? `・⚠ ${CARRY_AGAIN_NIGHTS}晩以上続けて消えた ${c.again.length}問（${whyText(c.againByWhy)}・一番長い ${Math.max(...c.again.map((id) => c.streak[id]))}晩）` : ""}${c.notInTable.length ? `・今夜の表に無い ${c.notInTable.length}問は持ち越さない` : ""}${bal}`;
}

/**
 * 2027-01-02 W2（#2297・統括役 01/02 12時台「持ち越しで入った N問のうち比べられた M（訳ごと）の1行と比べのファイルの carryOutcome・
 *   2晩続けて消えた問は訳と一緒に id も（朝に追えるように）・流れの点検の why にも要を」）: 持ち越しの結果（純関数）。
 *   理解の書面: ① 形＝今夜の比べ（compareAndPrint）の後に1回だけ数える手（順に行う手の最後・分かれ道なし・比べも組み方も変えない）。
 *   ② 前提: 入口は今夜の組み方の carry（前の版のファイル・持ち越し off の晩は無い＝null）と今夜の比べの pairs（今夜流した問だけ＝main の控えの ids）。
 *      持ち越した問は3つに分かれる: 流して比べた／流したが消えた（今夜の訳＝次の晩の持ち越しと同じ lostWhyOf）／流していない（組み方の上限で次の晩へ・#2298 ③）。
 *      段の違い（わざと比べない）は消えたに数えない（次の晩も持ち越さない）。流していない問で組み方の capDeferred に無い物は「結果なし」（訳の分からない外れを隠さない）。
 *   ③ 入れ物: 比べのファイルの carryOutcome（問ごと）と晩の控えの carry（数と続けて消えた id・realmiss-night.nightCarryOf）＝流れの点検の why に要が出る。
 *   ④ 続けて消えた晩＝持ち越しの streak（前の晩まで続けて消えた晩）＋1＝次の晩の持ち越しの streak と同じ数え（持ち越して今夜も消えた問は全部 2晩以上）。
 */
export type CarryOutcomeAgain = { id: string; prevWhy: CarryWhy; why: CarryWhy; nights: number };
export type CarryOutcome = {
  v: 1;
  /** 持ち越しの元の晩 */ from: string;
  /** 持ち越した問・そのうち今夜流した・比べた・段の違い（わざと比べない）・流していない */ n: number; ran: number; compared: number; stage: number; notRun: number;
  /** 前の晩の訳ごとの持ち越した数と比べた数 */ byWhy: Partial<Record<CarryWhy, { n: number; compared: number }>>;
  /** 今夜も消えた問の今夜の訳ごとの数 */ lostByWhy: Partial<Record<CarryWhy, number>>;
  /** 今夜も消えた問（続けて消えた晩の多い順・同じ晩数は持ち越しの順） */ again: CarryOutcomeAgain[];
};
export function carryOutcomeOf(i: {
  carry: Pick<CarryRec, "from" | "ids" | "whyOf" | "streak"> | null | undefined;
  /** 今夜流した問（main の控えの ids＝比べの表） */ planned: ReadonlyArray<string>;
  /** 今夜の比べの pairs */ pairs: ReadonlyArray<CarryPair>;
  capIds?: CarryIn["capIds"];
  /** 今夜の組み方が上限に入らず次の晩へ回した問（NightPlan.capDeferred の id） */ capDeferred?: ReadonlyArray<string> | null;
}): CarryOutcome | null {
  if (!i.carry || !Array.isArray(i.carry.ids)) return null;
  const planned = new Set(i.planned), capDef = new Set(i.capDeferred ?? []);
  const byId = new Map<string, CarryPair>();
  for (const p of i.pairs) if (p?.id && !byId.has(p.id)) byId.set(p.id, p);
  const byWhy: CarryOutcome["byWhy"] = {}, lostByWhy: CarryOutcome["lostByWhy"] = {}, again: CarryOutcomeAgain[] = [];
  let ran = 0, compared = 0, stage = 0, notRun = 0;
  const ids = [...new Set(i.carry.ids)];
  for (const id of ids) {
    const prevWhy: CarryWhy = i.carry.whyOf?.[id] ?? "訳なし";
    const b = (byWhy[prevWhy] ??= { n: 0, compared: 0 });
    b.n++;
    let why: CarryWhy | null;
    if (!planned.has(id)) { notRun++; why = capDef.has(id) ? "上限で次の晩へ" : "結果なし"; }
    else {
      ran++;
      const p = byId.get(id);
      if (p && p.move === CARRY_UNCOMPARABLE_MOVE && (p.why ?? "").startsWith(CARRY_STAGE_DIFF_WHY)) { stage++; continue; }
      why = p ? lostWhyOf(p, i.capIds) : "結果なし";
    }
    if (!why) { compared++; b.compared++; continue; }
    lostByWhy[why] = (lostByWhy[why] ?? 0) + 1;
    again.push({ id, prevWhy, why, nights: Math.max(1, Number(i.carry.streak?.[id]) || 1) + 1 });
  }
  again.sort((x, y) => y.nights - x.nights);
  return { v: 1, from: i.carry.from, n: ids.length, ran, compared, stage, notRun, byWhy, lostByWhy, again };
}
/** 持ち越しの結果の字（純関数・比べの口の1行と、今夜も消えた問の id の1行）。持ち越しの無い晩（前の版・off）は出さない・持ち越し 0 は 0 を見せる */
export function carryOutcomeLines(o: CarryOutcome | null | undefined, k = 40): string[] {
  if (!o) return [];
  const bw = CARRY_WHYS.filter((w) => (o.byWhy[w]?.n ?? 0) > 0).map((w) => `${w} ${o.byWhy[w]!.compared}/${o.byWhy[w]!.n}`).join("・") || "0";
  const head = `持ち越しの結果（#2297）: 前の晩 ${md(o.from)} から持ち越した ${o.n}問（今夜流した ${o.ran}${o.notRun ? `・流していない ${o.notRun}` : ""}）のうち比べた ${o.compared}（前の晩の訳ごとに 比べた/持ち越した: ${bw}）${o.stage ? `・段の違い ${o.stage}（わざと比べない）` : ""}・今夜も消えた ${o.again.length}${o.again.length ? `（${whyText(o.lostByWhy)}）` : ""}`;
  if (!o.again.length) return [head];
  const xs = o.again.slice(0, k).map((a) => `${a.id}（${a.prevWhy}→${a.why}・${a.nights}晩）`).join("、");
  return [head, `⚠ ${CARRY_AGAIN_NIGHTS}晩以上続けて消えた ${o.again.length}問（一番長い ${o.again[0].nights}晩）: ${xs}${o.again.length > k ? ` ほか ${o.again.length - k}（比べのファイルの carryOutcome.again）` : ""}`];
}
