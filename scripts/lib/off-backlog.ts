// scripts/lib/off-backlog.ts — 作り終えて off のまま（台帳 built_off）を減らす棚卸しと毎晩の口（純関数・DB/LLM なし）
//
// 2026-12-07 作業員C（竹内さんの決定 12/07「改善の循環を仕組みとして強化し速くする」P1・統括役の頼み）。
//   1行＝台帳の built_off の1行。4つに分ける（強い証拠から順に）:
//     stop        止める理由がある: 試験で悪化あり／竹内さん待ち／影の比べで止める（12/24・blocker／next_step の shadowStopLine）／材料・土台が足りない（scripts/audit-off-switch-inventory.ts の offReasonOf と同じ線）
//     record_only 記録だけ（試験なしで on 可）: スイッチの登録・読む所のコメント、台帳の題・次の一手に「記録だけ」（11/29 竹内さんの決め: 記録だけは試験しない）
//     shadow      本番の記録・影の比べで先に絞れる: ブレインの印（SWITCH_TARGET_MARK）か書き手の印（writer-marks-table）がある
//     needs_exam  夜の試験が要る: 上のどれでもない
//   別に数える: already_on（コードの既定か上書きで on＝台帳の直しだけ）・no_switch（台帳にスイッチの名前が無い）
//     rolling（2026-12-24 W1・統括役の頼み）: 段の表（rollout_overrides）で pct:N＝本番で段上げの途中。off 残りに数えない（前は on でないので off に入れ、
//     影の比べ・試験が要るに混ざっていた＝12/24 の振り分けで built_off の 21行）。止める理由が台帳にあれば why に添える
//   値打ち＝余地（効く問題のうち今の off で過半数外れている数）×重み（その型が竹内さんの番に出る割合）÷費用（exam-worth と同じ）。
//     効く問題が無い行は台帳の優先（priority）を小さく足すだけ（並びの手がかり）。
//   on は 11/29 の自動 on の3条件（悪化0・効いた問題あり・最後の Claude 通過）のまま＝ここは on にしない。
import { costOf, roomOf, weightOf, type OffPass } from "./exam-worth";

export type OffKind = "stop" | "record_only" | "shadow" | "needs_exam" | "already_on" | "no_switch" | "rolling" | "unmeasured";
export const OFF_KIND_JA: Record<OffKind, string> = {
  stop: "止める理由がある", record_only: "記録だけ（試験なしで on 可）", shadow: "本番の記録・影の比べで先に絞れる", needs_exam: "夜の試験が要る",
  already_on: "もう on（台帳の直しだけ）", no_switch: "スイッチの名前が無い", rolling: "本番で段上げの途中（pct・off 残りに数えない）",
  unmeasured: "測れない（判断に使わない結果だけ・止めにも通したにもしない・測り直す）",
};
/** 段の表の段が本番の段上げの途中（pct:N）か。途中ならその段の字、でなければ null */
export const rollingStageOf = (stage: string | null | undefined): string | null => (/^pct:\d+$/i.test(String(stage ?? "").trim()) ? String(stage).trim() : null);
export type OffRow = { id: number; title: string; switch_name: string | null; stage: string; exam_result: string | null; blocker: string | null; next_step: string | null; priority: number | null };
export type OffCtx = {
  /** コード（app・scripts/lib）で既定 on か、上書き（rollout_overrides）で all・on か */
  isOn: (sw: string) => boolean;
  /** 段の表（か名簿の既定）で段上げの途中（pct:N）ならその段の字（2026-12-24 W1）。無ければ途中ではない扱い */
  rollingOf?: (sw: string) => string | null;
  /** スイッチの登録の行・読む所の行に「記録だけ」があるか */
  recordOnlyInCode: (sw: string) => boolean;
  /** 目で確かめた分け（scripts/lib/off-backlog-verified.json）。自動の「記録だけ」「影」の読みより先に当てる */
  verified?: Readonly<Record<string, { kind: "record_only" | "shadow"; why: string }>>;
  /** スイッチに shadow の段（off／shadow／on の shadow＝記録だけ）がコードにあるか（無ければ false） */
  shadowStageInCode?: (sw: string) => boolean;
  /** 影の比べ・本番の記録の印（ブレインの印か書き手の印） */
  markOf: (sw: string) => string | null;
  /** そのスイッチの効く問題（scene-map・前に流した組の --only） */
  effOf: (sw: string) => string[];
  off: ReadonlyMap<string, OffPass>;
  spec: ReadonlyArray<{ id: string; type?: string; source?: string }>;
  /** そのスイッチが効く地図の葉（効く問題の番を照らしの番に結んだ葉・駅 > 細かい状態 > 次の通）。無ければ [] */
  leavesOf?: (sw: string) => string[];
  /** 葉ごとのブレインの本番の外れ（line_watch different／partial・L2 の subdivide-leaves.json と同じ数え方）。無ければ値打ちは試験の余地だけ */
  leafMiss?: ReadonlyMap<string, number>;
  /** 受け持ち表（土台→部品→印: conductor-ownership の OWN_ROWS・conductor-duty の parts）に行があるか。無ければ true 扱い */
  inTable?: (sw: string) => boolean;
};
export type OffVerdict = { row: OffRow; kind: OffKind; why: string; mark: string | null; eff: string[]; room: number; weight: number; usd: number; worth: number;
  /** 効く葉と、その葉の本番の外れの合計（値打ちの第一の物差し・竹内さん 12/07 KB b250ded1「改善の循環はブレインと連携させる」） */
  leaves: string[]; prodMiss: number; inTable: boolean };

// 「shadow＝記録だけ」は shadow の段の説明で、on が記録だけという意味ではない（12/07 初回の棚卸しで BRAIN_RECHECK 等を取り違えた）→ shadow の語がある行は数えない
const RECORD_ONLY_RE = /記録だけ|記録のみ|ログだけ/;
// 2026-12-11 作業員D（統括役の頼み・記録だけ 97 の振り分け）: 12/10 夜の一括で足した台帳の行の次の一手「振り分け前（試験が要るか・記録だけかを持ち主が決める）」を
//   記録だけと読み、97件中 97件が誤り（ブレインの材料・書き手・AIX の文・検索の条件を変える物）だった → 「記録だけか」（問い）と「振り分け前」の行は数えない
export const recordOnlyLine = (line: string) => RECORD_ONLY_RE.test(line) && !/shadow|影の|\blog\b|記録だけでなく|記録だけで終わらせ|記録だけか|振り分け前/i.test(line);
// 2026-12-24 W1（統括役 12/24・今朝の仕分けの取り違え）: コードの1行に名前と「記録だけ」が並ぶだけで記録だけに数え、
//   on で材料・プロンプト・ブレインの出力が変わる5本を「試験なしで on 可」に出していた（5本の名前と実物の行は試験 __tests__/off-backlog.test.ts に）。
//   その行の「記録だけ」が、そのスイッチの効き目の事か を読んでから数える。数えない形は3つ:
//   ① 印の注: 「記録だけ」の直前（同じ括弧の中か、括弧の前の24字）に「印」がある（形「材料の印 x（スイッチ=on の時だけ…・記録だけ・答えは変えない）」）
//   ② 印の入れ物に足す行の注: コードの側が materialMarks.x = …／ctx.marks.x = …（その行の注の「記録だけ」は印の事）
//   ③ 別のスイッチの事: 「記録だけ」のすぐ前に出るスイッチの名前がこのスイッチでない（名簿の行 name: "X" の注は全部 X の事・
//      形「X の行: 残すだけ（記録だけ・…1行 Y は次の段）」は X の事で Y の事ではない）
//   迷う形は数えない側に倒す（記録だけに入ると試験なしで on の候補になる＝取りこぼしより入れすぎの方が重い）。
//   ※ この注にスイッチの実名を「記録だけ」と同じ行に書かない（この台本は scripts/lib も読む＝自分の注に当たる・12/24 に当たった）
const SWITCH_NAME_RE = /(?<![A-Za-z0-9_])[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+(?![A-Za-z0-9_])/g;
const MARK_ASSIGN_RE = /[A-Za-z]*[Mm]arks?(?:\.[A-Za-z_]\w*|\[[^\]]+\])\s*(?:=(?!=)|\+=|\+\+)/;
const ROSTER_NAME_RE = /\bname:\s*"([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)"/;
/** その行の「記録だけ」の後ろ盾になるスイッチの名前（印の注・別のスイッチの事は除く）。無ければ空 */
export function recordOnlyOwners(line: string): string[] {
  if (!recordOnlyLine(line)) return [];
  const ci = line.indexOf("//");
  if (ci > 0 && MARK_ASSIGN_RE.test(line.slice(0, ci))) return []; // ②
  const roster = ROSTER_NAME_RE.exec(line)?.[1] ?? null;
  const owners = new Set<string>();
  const re = new RegExp(RECORD_ONLY_RE.source, "g");
  for (let m = re.exec(line); m; m = re.exec(line)) {
    const p = m.index;
    const stack: number[] = [];
    for (let i = 0; i < p; i++) { const ch = line[i]; if (ch === "（" || ch === "(") stack.push(i); else if ((ch === "）" || ch === ")") && stack.length) stack.pop(); }
    const open = stack.length ? stack[stack.length - 1] : -1;
    if (/印/.test(line.slice(Math.max(0, (open >= 0 ? open : p) - 24), p))) continue; // ①
    if (roster) { owners.add(roster); continue; } // ③ 名簿の行は X の事
    const before = [...line.slice(0, p).matchAll(SWITCH_NAME_RE)];
    const owner = before.length ? before[before.length - 1][0] : line.slice(p).match(SWITCH_NAME_RE)?.[0] ?? null; // ③ すぐ前の名前（前に無ければすぐ後）
    if (owner) owners.add(owner);
  }
  return [...owners];
}
/** コードの行の中に、このスイッチの効き目が記録だけと書いた行があるか（scripts/off-backlog.ts の recordOnlyInCode） */
export const recordOnlyFor = (line: string, sw: string): boolean => hasName(line, sw) && recordOnlyOwners(line).includes(sw);
/** 名前の境目（PROMISE_KIND_WIDE が PROMISE_KIND_WIDE2 に当たらない） */
export const hasName = (line: string, sw: string) => new RegExp(`(?<![A-Z0-9_])${sw}(?![A-Z0-9_])`).test(line);
/** スイッチの段の説明に shadow がある行（off／shadow／on・=shadow・"shadow"） */
export const shadowStageLine = (line: string) => /影の運用|=\s*log\b|[|／]\s*log\b|\blog[|／]|=\s*"?shadow|[／/]\s*shadow|shadow（|shadow\s*[=＝:]|"shadow"/.test(line);

/** 葉の鍵（L2 の scripts/lib/subdivide-leaves.ts の leafKeyOf と同じ形。束に入った後はあちらに寄せる） */
export function leafKeyOf(r: { node?: string | null; branch?: string | null; sub1?: string | null }): string | null {
  if (!r.node) return null;
  return [r.node, r.branch, r.sub1].filter((x): x is string => !!x).join(" > ");
}
/** 問題の番（会話の頭8字・時刻）を照らしの番に結ぶ（その時刻以後 24時間以内の一番近い番・L2 の joinLeafTurns と同じ線） */
export function leafOfTurn(conv: string, at: string, rows: ReadonlyArray<{ conv: string; at: string; node?: string | null; branch?: string | null; sub1?: string | null }>, hours = 24): string | null {
  const t0 = Date.parse(at); if (!Number.isFinite(t0)) return null;
  const k = conv.slice(0, 8);
  const hit = rows.filter((r) => r.conv.slice(0, 8) === k).map((r) => ({ r, d: Date.parse(r.at) - t0 })).filter((x) => x.d >= 0 && x.d <= hours * 3_600_000).sort((a, b) => a.d - b.d)[0];
  return hit ? leafKeyOf(hit.r) : null;
}
/** L2 の subdivide-leaves.json の gaps（line_watch_miss の what「本番の外れ <葉>」「細かくできる葉 <葉>」・count）から葉ごとの外れ */
export function leafMissOf(gaps: ReadonlyArray<{ source?: string; what?: string; count?: number }>): Map<string, number> {
  const m = new Map<string, number>();
  for (const g of gaps) {
    if (g.source !== "line_watch_miss" || !g.what) continue;
    const leaf = g.what.replace(/^(?:本番の外れ|細かくできる葉)\s+/, "").trim();
    m.set(leaf, (m.get(leaf) ?? 0) + (g.count ?? 0));
  }
  return m;
}

/** 影の比べ（本番の shadow_brain_runs・off で出して on は裏で記録）で止めた理由が台帳の blocker／next_step にあるか（2026-12-24 統括役の頼み・#1330 で初め）。
 *  当たる形: ①「止める（…影の比べ…）」で始まる ②「影の比べで止める／止めた」 ③影の比べの数えで「近づく 0 … 遠ざかる N（N>0）」。
 *  当てない形: 「朝の影の比べで悪化を見て all/off」（これから見る予定）・「効き目は影の比べか問題の追加で」（測り方の案）・「影の比べは続ける」だけ */
export const shadowStopLine = (text: string): boolean => {
  const s = String(text ?? "");
  if (/^\s*止める（[^）]{0,80}影の比べ/.test(s) || /影の比べで止め(?:る|た)/.test(s)) return true;
  return /影の比べ/.test(s) && /近づく\s*0[^。]{0,40}遠ざかる\s*[1-9]/.test(s);
};
/** 材料・土台が「足りない」と書いた行か（2026-12-24 W1・統括役の頼み）。前の網 /材料|土台|…/ は直しの種類の書き方
 *  （「材料に1行足す」「材料を変える」「型を材料に下げる」「ブレインの判断を変える（材料）」「材料（プロンプト）は変えていない」）にも当たり、
 *  試験が要るだけの built_off 7行を「止める」に入れていた。材料・土台はすぐ後に足りない形（が／は／に＋足りない・無い・届いていない…／不足・待ち・が先）が来る時だけ。
 *  欄が無い・配線が無い・記録が無い・データが無い・n が足りない は前のまま（audit-off-switch-inventory.ts の offReasonOf も同じ線に写す） */
export const MATERIAL_LACK_RE = /欄が無い|配線が無い|記録が無い|データが無い|n が足りない|(?:材料|土台)(?:の[^。、\s（）()]{1,10})?(?:が|は|に)(?:まだ)?(?:足りない|足らない|無い|ない|欠けて|届いていない|届かない|そろっていない|揃っていない|整っていない|入っていない)|(?:材料|土台)(?:不足|待ち|が先)/;
export const materialLackLine = (text: string): boolean => MATERIAL_LACK_RE.test(String(text ?? ""));
/** 括弧の中身（open＝開きの位置・入れ子を数える・閉じが無ければ末尾まで） */
function parenInner(s: string, open: number): string {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    if (s[i] === "（" || s[i] === "(") depth++;
    else if ((s[i] === "）" || s[i] === ")") && --depth === 0) return s.slice(open + 1, i);
  }
  return s.slice(open + 1);
}
/** at を囲む一番内側の括弧の中身（無ければ空） */
function enclosingParen(s: string, at: number): string {
  let depth = 0;
  for (let i = at - 1; i >= 0; i--) {
    if (s[i] === "）" || s[i] === ")") depth++;
    else if (s[i] === "（" || s[i] === "(") { if (depth === 0) return parenInner(s, i); depth--; }
  }
  return "";
}
/** 判断に使わないと係が書いた結果の印（exam-ledger-attach の1行「既定 on の判断に使わない」） */
export const UNJUDGED_RE = /判断に使わない/;
/**
 * 2027-01-02 作業員W2（#2253 Q6・統括役の決め「ア」・#1110）: 試験の結果の1行の「悪化 N」を、判断に数える物と、係が「判断に使わない」と書いた物に分ける（純関数）。
 *   判断に使わない＝すぐ後の括弧か、囲む括弧に「判断に使わない」（例「道の悪化 1（q… →返信（1/1→0/1）・既定 on の判断に使わない）」）。
 *   #1110 は「道の悪化 1（…既定 on の判断に使わない）」だけで「試験で悪化あり」の止めに入り、on の候補から外れていた（偽の止め）
 */
export function worseCountsOf(ex: string | null | undefined): { judged: number[]; unjudged: number[] } {
  const s = String(ex ?? "");
  const judged: number[] = [], unjudged: number[] = [];
  for (const m of s.matchAll(/悪化\s*(\d+)/g)) {
    const at = m.index ?? 0, end = at + m[0].length;
    const k = s.slice(end).search(/\S/);
    const after = k >= 0 && (s[end + k] === "（" || s[end + k] === "(") ? parenInner(s, end + k) : "";
    (UNJUDGED_RE.test(after) || UNJUDGED_RE.test(enclosingParen(s, at)) ? unjudged : judged).push(Number(m[1]));
  }
  return { judged, unjudged };
}
/** 判断に使わない悪化だけがある（判断に数える悪化・悪化あり等の字が無い）時の1行。それ以外は null（止めにも「通した」にもしない＝kind unmeasured） */
export const UNJUDGED_ONLY = "測れない（判断に使わない結果だけ）";
export function unjudgedOnlyOf(ex: string | null | undefined): string | null {
  const w = worseCountsOf(ex);
  if (w.judged.some((n) => n > 0) || /悪化あり|悪くなった|止めた/.test(String(ex ?? ""))) return null;
  const n = w.unjudged.reduce((a, b) => a + b, 0);
  return n > 0 ? `${UNJUDGED_ONLY}・悪化 ${n} は係が「既定 on の判断に使わない」と書いた物（止めにも通したにも数えない・測り直す）` : null;
}
/** 止める理由（audit-off-switch-inventory.ts の offReasonOf と同じ線・悪化の数え worseCountsOf はあちらも同じ物を読む） */
export function stopReasonOf(r: Pick<OffRow, "stage" | "exam_result" | "blocker" | "next_step">): string | null {
  const ex = String(r.exam_result ?? ""), bl = String(r.blocker ?? ""), nx = String(r.next_step ?? "");
  if (r.stage === "waiting_owner" || /竹内さん(?:の)?(?:決め|確認|返事|待ち)|竹内さんに(?:聞く|確認)/.test(bl)) return "竹内さん待ち";
  // 2027-01-02 作業員W2（#2253 Q6）: 係が「判断に使わない」と書いた悪化は数えない（worseCountsOf・別に unmeasured で出す）
  if (worseCountsOf(ex).judged.some((n) => n > 0) || /悪化あり|悪くなった|止めた/.test(ex)) return "試験で悪化あり";
  if (/狙いの[^。]{0,30}→今 0|前 \d+\/\d+→今 0\//.test(ex)) return "狙いの問題が下がった";
  if (shadowStopLine(bl) || shadowStopLine(nx)) return "影の比べで止める";
  if ((materialLackLine(bl) || materialLackLine(nx)) && !/悪化\s*0|合格/.test(ex)) return "材料・土台が足りない";
  return null;
}

export function classifyOff(row: OffRow, ctx: OffCtx): OffVerdict {
  const sw = (row.switch_name ?? "").trim();
  const base = { row, mark: null as string | null, eff: [] as string[], room: 0, weight: 0, usd: 0, worth: 0, leaves: [] as string[], prodMiss: 0, inTable: true };
  if (!sw) return { ...base, kind: "no_switch", why: "台帳にスイッチの名前が無い" };
  const eff = ctx.effOf(sw);
  const r = roomOf(eff, ctx.off);
  const weight = weightOf(eff, ctx.spec);
  const usd = eff.length ? costOf(eff.length, "brain") : 0;
  const worth = usd > 0 ? Math.round(((r.room * weight) / usd) * 1000) / 1000 : 0;
  const mark = ctx.markOf(sw);
  const leaves = ctx.leavesOf?.(sw) ?? [];
  const prodMiss = leaves.reduce((s, l) => s + (ctx.leafMiss?.get(l) ?? 0), 0);
  const v = { ...base, mark, eff, room: r.room, weight, usd, worth, leaves, prodMiss, inTable: ctx.inTable ? ctx.inTable(sw) : true };
  if (ctx.isOn(sw)) return { ...v, kind: "already_on", why: "コードの既定か上書きで on（台帳を on に直すだけ）" };
  const stop = stopReasonOf(row);
  const roll = ctx.rollingOf?.(sw) ?? null;
  if (roll) return { ...v, kind: "rolling", why: `段の表で ${roll}（本番で段上げの途中・悪化は見張り rollout-watch が見て下げる）${stop ? `・台帳に止める理由も: ${stop}` : ""}` };
  if (stop) return { ...v, kind: "stop", why: stop };
  // 2027-01-02 作業員W2（#2253 Q6・統括役の決め）: 判断に使わない悪化だけの行は止めにせず、通したにもしない（測れない＝測り直す・on-ready の①は「分からない」）
  const unj = unjudgedOnlyOf(row.exam_result);
  if (unj) return { ...v, kind: "unmeasured", why: unj };
  const ver = ctx.verified?.[sw];
  if (ver) return { ...v, kind: ver.kind, why: `目で確かめた: ${ver.why}` };
  if (ctx.recordOnlyInCode(sw) || recordOnlyLine(`${row.title} ${row.next_step ?? ""}`)) return { ...v, kind: "record_only", why: "記録だけの候補（コードか台帳に「記録だけ」・shadow の段の説明は除く・目で確かめる前＝off-backlog-verified.json に足す）" };
  if (mark) return { ...v, kind: "shadow", why: `印 ${mark} がある` };
  if (ctx.shadowStageInCode?.(sw)) return { ...v, kind: "shadow", why: "shadow の段（記録だけ）がコードにある" };
  return { ...v, kind: "needs_exam", why: eff.length ? `効く問題 ${eff.length}・余地 ${r.room}` : "効く問題の当て先が無い（先に問題を当てる）" };
}

/** 値打ちの順: 効く葉のブレインの本番の外れ（多い順）→ 余地×重み÷費用 → 余地 → 台帳の優先（大きいほど先）→ 古い id */
export function worthOrderOff(a: OffVerdict, b: OffVerdict): number {
  return b.prodMiss - a.prodMiss || b.worth - a.worth || b.room - a.room || (b.row.priority ?? 0) - (a.row.priority ?? 0) || a.row.id - b.row.id;
}

export type NightProposal = {
  shadow: Array<{ id: number; switch: string; stage: "yuma" | "shadow"; why: string; prodMiss: number }>;
  /** 受け持ち表に行が無い直し＝yuma／shadow に上げない・先に表へ（表に載せるのは L2） */
  tableFirst: Array<{ id: number; switch: string; kind: OffKind }>;
  exams: Array<{ label: string; switch: string; only: string[]; usd: number; worth: number; room: number; ledger: number; prodMiss: number }>;
  usd: number; capUsd: number; skipped: Array<{ switch: string; why: string }>;
};

/** 毎晩の口の案: 記録だけ→yuma（本番は竹内さんのテストの会話だけ）・印あり→shadow（影の比べ）・試験が要る物→余地のある物だけ値打ちの順に上限まで。
 *  余地0（効く問題が今の off で全部合格）は積まない＝値打ちの関所（exam-conductor の worthGate）と同じ。on にはしない（11/29 の3条件のまま） */
export function nightProposal(vs: readonly OffVerdict[], o: { capUsd?: number; maxExams?: number; day: string }): NightProposal {
  const cap = o.capUsd ?? 8, maxExams = o.maxExams ?? 6;
  const sorted = [...vs].sort(worthOrderOff);
  const raise = sorted.filter((v) => v.kind === "record_only" || v.kind === "shadow");
  const tableFirst = raise.filter((v) => !v.inTable).map((v) => ({ id: v.row.id, switch: v.row.switch_name!, kind: v.kind }));
  const shadow = raise.filter((v) => v.inTable).map((v) => ({
    id: v.row.id, switch: v.row.switch_name!, stage: (v.kind === "record_only" ? "yuma" : "shadow") as "yuma" | "shadow", why: v.why, prodMiss: v.prodMiss,
  }));
  const exams: NightProposal["exams"] = [], skipped: NightProposal["skipped"] = [];
  let usd = 0;
  for (const v of sorted.filter((x) => x.kind === "needs_exam" || x.kind === "unmeasured")) { // 2027-01-02 W2（Q6）: 測れない行も測り直しの候補
    const sw = v.row.switch_name!;
    if (!v.eff.length) { skipped.push({ switch: sw, why: "効く問題の当て先が無い" }); continue; }
    if (v.room === 0) { skipped.push({ switch: sw, why: "余地0（今の off で全部合格・値打ちの関所で止まる）" }); continue; }
    if (exams.length >= maxExams || usd + v.usd > cap) { skipped.push({ switch: sw, why: `晩の上限 $${cap}・${maxExams}組の外` }); continue; }
    usd = Math.round((usd + v.usd) * 100) / 100;
    exams.push({ label: `off-${o.day.slice(5).replace("-", "")}-${sw.toLowerCase().replace(/_/g, "-").slice(0, 28)}`, switch: sw, only: v.eff, usd: v.usd, worth: v.worth, room: v.room, ledger: v.row.id, prodMiss: v.prodMiss });
  }
  return { shadow, tableFirst, exams, usd, capUsd: cap, skipped };
}

/** 夜の計画のファイル（night-plan.ts の形）に直す。積むのは係（EXAM_NIGHT_PLAN=on）か統括役。--force は付けない */
export function proposalToNightPlan(p: NightProposal, day: string): { day: string; items: Array<{ label: string; args: string[]; note: string }> } {
  return {
    day,
    items: p.exams.map((e) => ({
      label: e.label,
      args: [`--switch=${e.switch}`, "--stage=brain", `--only=${e.only.join(",")}`, `--eff=${e.only.join(",")}`, "--repeat=1", "--night"],
      note: `off の棚卸し（台帳 #${e.ledger}・本番の外れ ${e.prodMiss}・余地 ${e.room}・値打ち ${e.worth}・見込み $${e.usd}）`,
    })),
  };
}

/** 毎朝の1枚の先頭の1行 */
export function offHeadline(o: { remaining: number; yesterday: number | null; onLastNight: number; queuedTonight: number }): string {
  const d = o.yesterday == null ? "前日の数なし" : `前日 ${o.remaining - o.yesterday >= 0 ? "+" : ""}${o.remaining - o.yesterday}`;
  return `**off 残り ${o.remaining}（${d}）・昨夜 on にした ${o.onLastNight}・今夜積んだ ${o.queuedTonight}**（作り終えて off のまま＝台帳 built_off・scripts/off-backlog.ts）`;
}
