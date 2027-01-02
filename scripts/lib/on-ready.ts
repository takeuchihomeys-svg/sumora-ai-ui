// scripts/lib/on-ready.ts — 作ったまま off の行を on にする前の関所: 6つの点検（純関数・LLM 0・DB 0・数えるだけ）
//
// 2027-01-02 作業員W2（台帳 #2253・竹内さん 01/02 0時台の頼み・KB daf81c77・09fb006e・統括役の頼み）:
//   竹内さんの言葉（そのまま）:「今また作ったけどオフのやつをさ、オンにするときはさ、ちゃんとうまいことできるようにさ、今回のように試験の部分もめっちゃこだわって、
//   足りてない土台とかあるんやったら強化して、でちゃんと連携できるように、ちゃんと完了するように、ちゃんと質上がるようにっていうのをめがけてできるように、
//   ちゃんとするように。適当に試験だけやってもちゃんとできひんから、ちゃんと全部強化して、仕組みで、ちゃんと連携できるようにするようにお願いね。」
//   「ちゃんと第2の竹内とも協力するように。」（6つ目の点検）
//
// 理解の書面（CLAUDE.md 8）:
//   ①形＝行ごとの分かれ道（6つの点検はどれも「通る／欠け／分からない」の3つに分かれる・順に行う手ではない）。候補の外に出す分かれ道が先にある
//     （スイッチの名前が無い・もう on・段上げの途中・台帳に止める理由・第2の竹内が やめる／束ねる）。
//   ②前提＝入口は台帳の built_off の1行と、その行のスイッチについて今ある部品が出した事実（off-backlog・switch-life・switch-effect・writer-labels・
//     stage-up-candidates-load の関所・shadow-stage-gate・W1 の見立て係 backlog-st2）。出口は行ごとの6つの状態と、全体の内訳（数えるだけ）。
//     事実が読めない（null）は「分からない（訳）」にする＝通った扱いにしない・欠けにもしない。
//   ③入れ物＝今の門（下の ON_GATE_MAP）は ①の「同じ問題の off/on」と ③の一部（段が効かない名）と ⑤の一部（影の負け）しか見ていない。
//     ①の「直す外れの型の本物の番（正解が竹内さん）」「正解の時点のずれ」・②の材料の欠け・⑥の見立ては、どの門にも入っていなかった＝ここで数える。
//   ④竹内さんの言葉の言い直し: 試験を通しただけで on にしない。on にする前に、試験の質・土台・連携・段上げの道・本番で質が動いたかを測る物・
//     第2の竹内の見立ての6つが揃っているかを行ごとに見て、欠けている点検を先に埋める。
//   すぐ本番の門には入れない（既定＝数えるだけ。audit-night-results --apply と stage-up-candidates はこの関数を呼ばない）。
//
// ⑤の「質」は on にした後に本番の一致（reply_match_28d・形の当たり）が動いたかで閉じる（daf81c77）。作ったまま off の行はまだ on でないので、
//   ここでは「on にした後に動いたかを本番で測れるか」（印のある番だけ比べられるか・影で負けていないか）を見る。
import type { OffKind } from "./off-backlog";

export type OnCheckId = "exam" | "base" | "link" | "done" | "quality" | "st2";
export const ON_CHECKS: readonly OnCheckId[] = ["exam", "base", "link", "done", "quality", "st2"];
export const ON_CHECK_JA: Readonly<Record<OnCheckId, string>> = {
  exam: "①試験の質", base: "②土台", link: "③連携", done: "④完了（段上げの道）", quality: "⑤質（本番で動いたかを測れるか）", st2: "⑥第2の竹内の見立て",
};
export const ON_CHECK_MARK: Readonly<Record<OnCheckId, string>> = { exam: "①", base: "②", link: "③", done: "④", quality: "⑤", st2: "⑥" };
export type OnCheckState = "ok" | "lack" | "unknown";
/** why＝人が読む1行（parts を「・」でつないだ物）・parts＝訳の1つずつ（数える時はこちら＝訳の中の「・」で割れない） */
export type OnCheck = { state: OnCheckState; why: string; parts: readonly string[] };

/** scripts/lib/switch-effect.ts の SwitchEffectVerdict と同じ字（全部 on の組の効き・朝の判定 switch-effect-verdict.json） */
export type SwitchEffectV = "効きあり" | "効きの外れ" | "どちらとも" | "まだ少ない" | "寄せられない" | "届いていない" | "測れない" | "印なし";
/** W1 の見立て係（scripts/lib/backlog-st2.ts の St2PlanRow）の要る所だけ */
export type St2View = { action: "keep" | "bundle" | "drop" | "ask"; certainty: "分かる" | "仮説" | "分からない"; basis: string; target: number | null };

export type OnReadyFacts = {
  id: number;
  switchName: string | null;
  /** off-backlog.classifyOff の分け（null＝分けていない） */
  offKind: OffKind | null;
  // ① 試験の質
  /** 効く問題（scene-map と前の組の --only・off-backlog の eff） */
  effectIds: readonly string[];
  /** effectIds のうち正解の元が竹内さんの送信か決め（writer-labels の answerFrom・isOwnerStandard）。null＝札の表が読めない */
  ownerGoldIds: readonly string[] | null;
  /** ownerGoldIds のうち正解の時点がずれた問題（お客様の番の後・スタッフの返しの前に、お客様の別の通がある）。null＝読んでいない */
  goldShiftIds: readonly string[] | null;
  /** ownerGoldIds のうち時点を読めた問題の数（ずれた＋ずれていない）。goldShiftIds が null の時は見ない */
  goldTimedN?: number | null;
  /** 全部 on の組の効き（switch-effect-verdict の行）。null＝行が無い */
  effect: SwitchEffectV | null;
  // ② 土台
  /** コードに名前があるか（switch-life の code）。null＝分からない */
  inCode: boolean | null;
  /** 台帳の文に材料・土台の欠けの字（off-backlog.materialLackLine） */
  materialLack: boolean;
  /** 受け持ち表に行がある（off-backlog の inTable＝統括が数える部品） */
  inDutyTable: boolean;
  /** 受け持ち表に行が無い訳（scripts/lib/duty-table-of.ts の種類の字・#2253 の3歩目）。無ければ前の字 */
  dutyWhy?: string | null;
  /** 試験の道具（MARK_EXEMPT の理由が「試験の道具だけ」・本番の部品でない＝候補の外・#2253 の4歩目の続き） */
  examTool?: boolean;
  // ③ 連携
  /** 段が効かない・要確認の訳（stage-up-candidates-load.stageUpHold）。null＝関所なし */
  reachHold: string | null;
  /** 試験の on の回で印が出た問題の数（switch-life の reachedN）。null＝印が無く数えられない */
  reachedN: number | null;
  // ④ 完了（段上げの道）
  /** 段で読む名簿 STAGED_SWITCHES にある（表の1行で段を上げ下げできる） */
  staged: boolean;
  /** 竹内さんの確認待ち（台帳の文・頼みの行） */
  ownerPending: boolean;
  // ⑤ 質
  /** 対象の印（SWITCH_TARGET_MARK・見張り rollout-watch が印のある番だけで on/off を比べる） */
  mark: string | null;
  /** 本番の影の比べで負け（shadow-stage-gate の blocks の訳）。null＝負けていない・読めない */
  shadowLost: string | null;
  // ⑥ 第2の竹内
  st2: St2View | null;
};

/** 候補の外に出す訳（先に見る分かれ道） */
export type OnOutWhy = "no_switch" | "already_on" | "rolling" | "stop" | "exam_tool" | "st2_drop" | "st2_bundle";
export const ON_OUT_JA: Readonly<Record<OnOutWhy, string>> = {
  no_switch: "スイッチの名前が無い＝段で on にできない（分からない）",
  already_on: "もう on（台帳の段を直すだけ）",
  rolling: "段上げの途中（pct・見張りが見る）",
  stop: "台帳に止める理由がある",
  exam_tool: "試験の道具（本番の部品でない）", // 2027-01-02 W2（統括役の決め 問B＝ア）: MARK_EXEMPT の理由が「試験の道具だけ」の物
  st2_drop: "第2の竹内の見立て: やめる",
  st2_bundle: "第2の竹内の見立て: 束ねる（同じスイッチの開いた行で進める）",
};
export type OnReady = {
  id: number; switchName: string | null;
  candidate: boolean; out: OnOutWhy | null;
  checks: Record<OnCheckId, OnCheck>;
  lacks: OnCheckId[]; unknowns: OnCheckId[];
  /** 候補で6つとも通った */
  ready: boolean;
};

const join = (xs: readonly string[]) => xs.join("・");
function fold(lack: readonly string[], unknown: readonly string[], okWhy: string): OnCheck {
  if (lack.length) return { state: "lack", why: join(lack), parts: lack };
  if (unknown.length) return { state: "unknown", why: join(unknown), parts: unknown };
  return { state: "ok", why: okWhy, parts: [okWhy] };
}
const one = (state: OnCheckState, why: string): OnCheck => ({ state, why, parts: [why] });

/** ① 試験の質: 直す外れの型の本物の番（正解が竹内さん）・正解の時点のずれ・同じ問題で off と on を比べて効いたか */
export function examCheckOf(f: Pick<OnReadyFacts, "effectIds" | "ownerGoldIds" | "goldShiftIds" | "goldTimedN" | "effect"> & { offKind?: OffKind | null }): OnCheck {
  const lack: string[] = [], unknown: string[] = [];
  // 2027-01-02 作業員W2（#2253 Q6・統括役の決め）: 台帳の試験の結果が「判断に使わない」悪化だけ＝止めでも通したでもない（測れない）
  if (f.offKind === "unmeasured") unknown.push("測れない（台帳の試験の結果は判断に使わない物だけ・測り直す）");
  if (!f.effectIds.length) lack.push("効く問題の当て先が無い（直す外れの型の番が試験に無い）");
  else if (f.ownerGoldIds == null) unknown.push("正解の元の札（writer-labels）が読めない");
  else if (!f.ownerGoldIds.length) lack.push(`効く問題 ${f.effectIds.length} の正解が竹内さんの送信・決めでない（従業員の番だけ）`);
  else if (f.goldShiftIds == null) unknown.push("正解の時点のずれを読んでいない");
  else {
    const timed = f.goldTimedN ?? f.ownerGoldIds.length;
    if (timed <= 0) unknown.push("正解の時点を読めた問題が無い（返すまでの分が無い）");
    else if (f.goldShiftIds.length >= timed) lack.push(`竹内さんの正解 ${timed} 問が全部、お客様の次の通の後の返し（正解の時点がずれている）`);
  }
  switch (f.effect) {
    case "効きあり": break;
    case "効きの外れ": lack.push("同じ問題の off/on で悪くなった方が多い（効きの外れ）"); break;
    case "どちらとも": lack.push("同じ問題の off/on で効きが出ていない（どちらとも）"); break;
    case "寄せられない": lack.push("全部 on の組では分けられない（1本ずつの off/on の組が要る）"); break;
    case "印なし": lack.push("印が無く off/on の比べで効きを分けられない"); break;
    case "まだ少ない": unknown.push("off/on の比べで触れた番がまだ少ない"); break;
    case "届いていない": unknown.push("off/on の比べで印が立たない（③で見る）"); break;
    case "測れない": unknown.push("全部 on の組では測れない（親が off・既定の読み方が分からない 等＝効きなしに数えない・#2267）"); break;
    default: lack.push("同じ問題で off と on を比べた判定が無い");
  }
  return fold(lack, unknown, `竹内さんの正解 ${f.ownerGoldIds?.length ?? 0} 問・off/on で効きあり`);
}

/** ② 土台: 部品がコードにある・台帳に材料の欠けの字が無い・受け持ち表に行がある */
export function baseCheckOf(f: Pick<OnReadyFacts, "inCode" | "materialLack" | "inDutyTable" | "dutyWhy">): OnCheck {
  const lack: string[] = [], unknown: string[] = [];
  if (f.inCode === false) lack.push("コードに名前が無い（作業場所の枝に残ったまま・名前が変わった）");
  else if (f.inCode == null) unknown.push("コードに名前があるか分からない");
  if (f.materialLack) lack.push("台帳の文に材料・土台の欠け");
  if (!f.inDutyTable) lack.push(`受け持ち表に行が無い（${f.dutyWhy ?? "統括が数えない部品"}）`);
  return fold(lack, unknown, "コードにある・材料の欠けの字なし・受け持ち表にある");
}

/** ③ 連携: 段が本番の道で効く・試験の on の回で印が出た（届いた） */
export function linkCheckOf(f: Pick<OnReadyFacts, "reachHold" | "reachedN" | "effect">): OnCheck {
  const lack: string[] = [], unknown: string[] = [];
  if (f.reachHold) lack.push(`段が本番の道で効かない（${f.reachHold}）`);
  // 2027-01-02 W2（#2253 の2歩目）: 1本ずつの試験で届いた（reachedN>0）なら、全部 on の組で立たなくても欠けにしない（全部 on の組の問題にその場面が無いだけ）
  if (f.effect === "届いていない" && !(f.reachedN != null && f.reachedN > 0)) lack.push("全部 on の組で印が一度も立たない（本番の道に届いていない）");
  else if (f.reachedN === 0) lack.push("試験の on の回で印が一度も出ない（届いていない）");
  else if (f.reachedN == null && f.effect === "測れない") unknown.push("全部 on の組では測れない（届いたかを数えられない・#2267）");
  else if (f.reachedN == null && (f.effect == null || f.effect === "印なし")) unknown.push("届いたかを数える印が無い");
  return fold(lack, unknown, f.reachedN ? `届いた ${f.reachedN} 問` : "印が立った（効きの判定あり）");
}

/** ④ 完了（段上げの道）: 表の1行で段を上げられる・AIX の文でない・竹内さんの確認待ちでない */
export function doneCheckOf(f: Pick<OnReadyFacts, "switchName" | "staged" | "ownerPending">): OnCheck {
  const lack: string[] = [];
  if (/^AIX_/.test(f.switchName ?? "")) lack.push("AIX の文＝提案タブ（段上げの道の外）");
  if (!f.staged) lack.push("段で読む名簿に無い（表に書いても効かない）");
  if (f.ownerPending) lack.push("竹内さんの確認待ち");
  return fold(lack, [], "段の表で上げられる");
}

/** ⑤ 質: on にした後に本番の一致が動いたかを測れるか（印のある番の比べ）・本番の影で負けていないか */
export function qualityCheckOf(f: Pick<OnReadyFacts, "mark" | "shadowLost">): OnCheck {
  const lack: string[] = [];
  if (f.shadowLost) lack.push(`本番の影の比べで負け（${f.shadowLost}）`);
  if (!f.mark) lack.push("対象の印が無い（本番で印のある番だけを比べられない・全部の番の比べは揺れに埋もれる）");
  return fold(lack, [], `印 ${f.mark} のある番で本番の on/off を比べられる`);
}

/** ⑥ 第2の竹内の見立て: 残す×分かる だけ通す。残す×仮説は欠け（通さない・竹内さんの決め dc58925e）。聞く・分からないは分からない。やめる・束ねるは欠け（候補の外）
 *  2027-01-02 作業員W2（#2253・竹内さんの選択 01/02 9時台 問い 51ddb3f2「通さない」）: 前は残す×仮説を「分からない」に数えていた＝門は通らないが、
 *  欠けの数に入らず「確かめる手」も出なかった。決めどおり欠けにして、直す手（試験で確かめる／竹内さんに聞く）を訳に書く */
export function st2CheckOf(f: Pick<OnReadyFacts, "st2">): OnCheck {
  const s = f.st2;
  if (!s) return one("unknown", "見立てが無い（見立て係に当てていない）");
  if (s.action === "drop") return one("lack", `やめる（${s.basis}${s.target != null ? ` #${s.target}` : ""}）`);
  if (s.action === "bundle") return one("lack", `束ねる（${s.basis}${s.target != null ? ` #${s.target}` : ""}）`);
  if (s.action === "ask") return one("unknown", `聞く（${s.basis}）`);
  if (s.certainty === "分かる") return one("ok", `残す×分かる（${s.basis}）`);
  if (s.certainty === "仮説") return one("lack", `残す×仮説（${s.basis}）＝通さない（竹内さんの決め dc58925e）・試験で確かめるか竹内さんに聞いてから on へ`);
  return one("unknown", `残す×${s.certainty}（${s.basis}）＝竹内さんの考え方に合うか確かめていない`);
}

/**
 * ① の効きの判定（純・#2253 の2歩目）: 朝の控え switch-effect-verdict.json（audit-night-results が書く）は「触れた>0 か寄せられない」の行しか書かない
 *   ＝印が一度も立たない「届いていない」が落ち、on-ready では「判定が無い」（①の欠け）に見えていた。控えに無いスイッチは、晩の組を寄せた行（揺れの除きなし）で補う:
 *   届いていない・寄せられない → そのまま（揺れの除きに関わらない）／印なし → 今の印があれば判定なし（印を足した後の晩がまだ無い）・無ければ印なし／
 *   寄せた行で触れた番がある → まだ少ない（揺れ・参考を除くと触れた0・か控えの後の晩＝判定に足りない）／寄せた行が無い（窓の晩の候補でない）→ 今まで通り
 */
export function effectVerdictOf(o: { fromFile: SwitchEffectV | null | undefined; agg: { verdict: SwitchEffectV; touched: number } | null | undefined; mark: string | null }): SwitchEffectV | null {
  if (o.fromFile) return o.fromFile;
  const a = o.agg;
  if (a?.verdict === "届いていない" || a?.verdict === "寄せられない" || a?.verdict === "測れない") return a.verdict;
  if (a?.verdict === "印なし") return o.mark ? null : "印なし";
  if (a) return "まだ少ない";
  return o.mark ? null : "印なし";
}

/**
 * ① の off/on の対の効き（純・2027-01-02 作業員W2・#2253 Q1 の前の連携の穴）:
 *   見つけた所: ① の効きは全部 on の組（switch-effect-verdict.json と晩の寄せ）だけを読み、作業員の対（runner=cmd の X-off／X-on・#2059 (a) で朝の読みが束ねる）や
 *   係の1本ずつの組を読まなかった。#1890 NEAR_MAP_KEY は 12/29〜12/30 に対を3組流したのに ① は「同じ問題で off と on を比べた判定が無い」のまま＝対を積んでも ① が動かない形。
 *   理解の書面（決まり8）: ①形＝合流（全部 on の効き と 対の効き の2つの入口を1つの ① の効きに）。②前提＝入口は朝と晩の初めの前の晩の結果の読み
 *     （audit-night-results --json＝conductor-marks/route-progress-60d-<晩>-night-results(-morning).json の groups・段上げの関所 autoOnCandidates と同じ組）・
 *     出口は ① の効き（examCheckOf・③ の届いていない）。例外＝束の組（on が2本以上・どれが効いたか分からない）・最後の確かめの組（claude）は数えない／同じ組が晩の初めと朝に2回出る（label で1つ）／
 *     スイッチに組が2つ以上ある時は一番新しい組。③入れ物＝SwitchEffectV の字（新しい字を作らない）: 悪化・守りが悪くなった → 効きの外れ／悪化0で効いた問題あり → 効きあり／
 *     悪化0で効いた問題0 → どちらとも（段上げの関所の no_effect と同じ）／届かず → 届いていない／少ない・基準なし・その他 → まだ少ない。
 *   ④言い直し: 「同じ問題で off と on を比べた組があれば、その組の判定を ① の効きに使う。全部 on の組の判定と食い違えば、効きの外れをどちらかが言えば外れ・全部 on が効きありならそのまま・それ以外は対の判定」。
 *   窓は全部 on の組と同じ 14晩（古い版の組で今のコードを決めない）。止める: ON_READY_PAIR_EFFECT=off（今まで通り全部 on の組だけ）
 */
export type PairGroupLite = { label: string; switch: string; onSwitches: readonly string[]; claude: boolean; at: string; kind: string; effect: readonly string[]; guardWorse?: readonly string[] };
export type PairEffect = { verdict: SwitchEffectV; label: string; at: string };
export const pairEffectOn = (env: Readonly<Record<string, string | undefined>>): boolean => String(env.ON_READY_PAIR_EFFECT ?? "").trim().toLowerCase() !== "off";
export function pairVerdictOfGroup(g: Pick<PairGroupLite, "kind" | "effect" | "guardWorse">): SwitchEffectV {
  if (g.kind === "悪化" || (g.guardWorse?.length ?? 0) > 0) return "効きの外れ";
  if (g.kind === "悪化0") return g.effect.length ? "効きあり" : "どちらとも";
  if (g.kind === "届かず") return "届いていない";
  return "まだ少ない";
}
export function pairEffectsOf(groups: readonly PairGroupLite[]): Map<string, PairEffect> {
  const by = new Map<string, PairGroupLite>();
  for (const g of groups) {
    if (!g?.switch || g.claude || (g.onSwitches?.length ?? 0) > 1 || /^switch-effect:/.test(g.label)) continue;
    const cur = by.get(g.switch);
    if (!cur || String(g.at).localeCompare(String(cur.at)) > 0) by.set(g.switch, g);
  }
  return new Map([...by].map(([sw, g]) => [sw, { verdict: pairVerdictOfGroup(g), label: g.label, at: g.at }]));
}
/** 全部 on の組の効き（effectVerdictOf の答え）と対の効きを1つに（上の④） */
export function mergePairEffect(allOn: SwitchEffectV | null, pair: SwitchEffectV | null | undefined): SwitchEffectV | null {
  if (!pair) return allOn;
  if (allOn === "効きの外れ" || pair === "効きの外れ") return "効きの外れ";
  if (allOn === "効きあり") return allOn;
  return pair;
}

/**
 * 正解の時点のずれ（純）: お客様の番の時刻より後のメッセージで、最初のスタッフの通の前にお客様の通が何通あるか（0＝ずれなし）。
 *   スタッフの通が窓に無ければ null（読めない）。#2247 の「まとまりの最初の通」（full-record-solve-both の no_burst）と同じ見方を問題の側から見た物
 */
export function goldShiftOf(after: ReadonlyArray<{ sender: string | null; created_at: string }>): number | null {
  const xs = [...after].sort((a, b) => a.created_at.localeCompare(b.created_at));
  let n = 0;
  for (const m of xs) { if (m.sender === "customer") n++; else if (m.sender === "staff") return n; }
  return null;
}

/** 候補の外に出す訳（先に見る分かれ道）。null＝候補 */
/** 関所の外の表（MARK_EXEMPT）の理由が試験の道具か（純・理由の頭の字で読む） */
export function isExamToolExempt(reason: string | null | undefined): boolean { return /^試験の道具だけ/.test(String(reason ?? "")); }

export function onOutOf(f: Pick<OnReadyFacts, "switchName" | "offKind" | "st2" | "examTool">): OnOutWhy | null {
  if (!(f.switchName ?? "").trim() || f.offKind === "no_switch") return "no_switch";
  if (f.offKind === "already_on") return "already_on";
  if (f.offKind === "rolling") return "rolling";
  if (f.offKind === "stop") return "stop";
  if (f.examTool) return "exam_tool";
  if (f.st2?.action === "drop") return "st2_drop";
  if (f.st2?.action === "bundle") return "st2_bundle";
  return null;
}

/**
 * ⑥ を見立て係に当てる前の親の付け替え（純）。12/26 16:37 に作ったまま off を柱ごとに集めただけの束（題「束: 作ったまま off N 本」）は
 *   「同じ型は1行で直す」（e237c114）の束ではない＝その束を親のまま見立てると、中の行が全部「束ねる（bundle_parent）」になり on の候補から消える
 *   （01/02 の本番: built_off 224 のうち 124 がそうなった・付け替えた後の 束ねる は 7＝同じスイッチの開いた行だけ）。親を束の親（柱）に付け替えて見立てる
 */
export const ST2_COLLECT_BUNDLE_RE = /^束: 作ったまま off \d+ 本/;
export function st2ParentFor<T extends { parent_id: number | null }>(row: T, byId: ReadonlyMap<number, { title: string | null; parent_id: number | null }>): { row: T; collected: number | null } {
  const par = row.parent_id != null ? byId.get(row.parent_id) : undefined;
  if (!par || !ST2_COLLECT_BUNDLE_RE.test(String(par.title ?? ""))) return { row, collected: null };
  return { row: { ...row, parent_id: par.parent_id ?? null }, collected: row.parent_id };
}

export function onReadyOf(f: OnReadyFacts): OnReady {
  const checks: Record<OnCheckId, OnCheck> = {
    exam: examCheckOf(f), base: baseCheckOf(f), link: linkCheckOf(f), done: doneCheckOf(f), quality: qualityCheckOf(f), st2: st2CheckOf(f),
  };
  const lacks = ON_CHECKS.filter((c) => checks[c].state === "lack");
  const unknowns = ON_CHECKS.filter((c) => checks[c].state === "unknown");
  const out = onOutOf(f);
  return { id: f.id, switchName: f.switchName, candidate: out == null, out, checks, lacks, unknowns, ready: out == null && !lacks.length && !unknowns.length };
}

export type OnReadyBreakdown = {
  total: number; candidates: number; ready: number;
  out: Record<OnOutWhy, number>;
  /** 候補のうち点検ごとの 欠け／分からない の数 */
  lackBy: Record<OnCheckId, number>; unknownBy: Record<OnCheckId, number>;
  /** 候補のうち欠けの組み合わせ（①②… の字）ごとの数。欠けが無く分からないだけの物は「欠けなし」 */
  lackSets: Array<{ key: string; n: number }>;
  /** 候補のうち欠けの数ごとの数（0〜6） */
  lackCount: number[];
  /** 候補のうち点検ごとの訳（欠け・分からない）の上位 */
  whyTop: Record<OnCheckId, Array<{ why: string; n: number }>>;
};
/** 訳の頭（数や # を外した型）。同じ型を束ねて数える */
export function whyKindOf(why: string): string {
  let s = why, prev = "";
  while (s !== prev) { prev = s; s = s.replace(/（[^（）]*）/g, ""); } // 入れ子の括弧も外す
  return s.replace(/\d+(?:\.\d+)?/g, "N").replace(/#N/g, "#").trim();
}

export function onReadyBreakdown(rs: readonly OnReady[], top = 4): OnReadyBreakdown {
  const zero = () => Object.fromEntries(ON_CHECKS.map((c) => [c, 0])) as Record<OnCheckId, number>;
  const out = Object.fromEntries((Object.keys(ON_OUT_JA) as OnOutWhy[]).map((k) => [k, 0])) as Record<OnOutWhy, number>;
  const lackBy = zero(), unknownBy = zero();
  const sets = new Map<string, number>();
  const lackCount = Array.from({ length: ON_CHECKS.length + 1 }, () => 0);
  const whys = Object.fromEntries(ON_CHECKS.map((c) => [c, new Map<string, number>()])) as Record<OnCheckId, Map<string, number>>;
  const cand = rs.filter((r) => r.candidate);
  for (const r of rs) if (r.out) out[r.out]++;
  for (const r of cand) {
    for (const c of r.lacks) lackBy[c]++;
    for (const c of r.unknowns) unknownBy[c]++;
    const key = r.lacks.length ? r.lacks.map((c) => ON_CHECK_MARK[c]).join("") : "欠けなし";
    sets.set(key, (sets.get(key) ?? 0) + 1);
    lackCount[r.lacks.length]++;
    for (const c of ON_CHECKS) if (r.checks[c].state !== "ok") {
      for (const part of r.checks[c].parts) { const k = `${r.checks[c].state === "lack" ? "欠け" : "分からない"}: ${whyKindOf(part)}`; whys[c].set(k, (whys[c].get(k) ?? 0) + 1); }
    }
  }
  const sorted = (m: Map<string, number>) => [...m].map(([k, n]) => ({ k, n })).sort((a, b) => b.n - a.n || a.k.localeCompare(b.k));
  return {
    total: rs.length, candidates: cand.length, ready: cand.filter((r) => r.ready).length, out, lackBy, unknownBy,
    lackSets: sorted(sets).map(({ k, n }) => ({ key: k, n })),
    lackCount,
    whyTop: Object.fromEntries(ON_CHECKS.map((c) => [c, sorted(whys[c]).slice(0, top).map(({ k, n }) => ({ why: k, n }))])) as Record<OnCheckId, Array<{ why: string; n: number }>>,
  };
}

/**
 * 印が無い訳（根の分け・純）。11/27 の統括役の決め③「新しい既定 off の部品には材料の印」を守る点検（scripts/lib/switch-mark-coverage.ts の offSwitchesInCode）は
 *   app/lib の `env.X === "on"` の読みだけを拾う。12/16 から増えた段で読む形（stagedOn("X")・stagedOnGlobal("X")）は点検に入らない＝印なしでも止まらない。
 *   01/02 の本番: 候補の印なし 88 のうち 段で読む 47・許しの一覧（11/27 の今ある物）23・app に無い（試験の道具など）10・ほか 8。
 *   段で読む既定 off のうち印も許しも無い物は全体で 200（名簿 STAGED_SWITCHES の既定 off 440 のうち）
 *   01/02 の4歩目（統括役の決め 問1＝ア）: 段で読む既定 off（551）も点検に入れ、今ある印なし 216 は2枚目の許し（switch-mark-allowlist-staged.json）で警告だけ・新しい物は試験で止まる
 */
export type MarkGuard = "allowlist" | "covered_other" | "staged_outside" | "env_checked" | "not_in_app" | "other";
export const MARK_GUARD_JA: Readonly<Record<MarkGuard, string>> = {
  allowlist: "許しの一覧（11/27 と 01/02 の今ある物・警告だけ）", covered_other: "印の点検では印あり（書き手の表・要る材料・届きの表・関所の外の理由）＝材料の印でない", staged_outside: "段で読む（印も許しも無い・既定 off なら 01/02 から試験で止まる）", env_checked: "env で読む（点検の中・新しければ試験で止まる）",
  not_in_app: "app に無い（試験の道具など・本番の部品でない）", other: "ほかの読み方",
};
/** 2027-01-02 W2（#2253 の4歩目）: covered＝印の点検の「印あり」（coveredSwitches）。材料の印（facts.mark）が無くても点検の中では印ありの物を「点検の外」と読まない */
export function markGuardOf(sw: string, o: { allow: ReadonlySet<string>; envChecked: ReadonlySet<string>; stagedRead: ReadonlySet<string>; inApp: ReadonlySet<string>; covered?: ReadonlySet<string> }): MarkGuard {
  if (o.allow.has(sw)) return "allowlist";
  if (o.covered?.has(sw)) return o.inApp.has(sw) ? "covered_other" : "not_in_app";
  if (o.envChecked.has(sw)) return "env_checked";
  if (o.stagedRead.has(sw)) return "staged_outside";
  if (!o.inApp.has(sw)) return "not_in_app";
  return "other";
}

/** ある点検を除いた5つが全部通った候補の数（⑥ の見立ての元が無い朝に「⑥ だけ待ち」を数える・#2253 の4歩目） */
export function readyExceptOf(rs: readonly OnReady[], except: OnCheckId): number {
  return rs.filter((r) => r.candidate && ON_CHECKS.every((c) => c === except || r.checks[c].state === "ok")).length;
}
/**
 * 2027-01-02 作業員W2（#2253 の4歩目・統括役の決め 問3＝ア）: 朝の1枚（self-improve）の節と quality_daily の1行。
 *   value＝6つ全部通った数・n＝候補の数。⑥ の元（st2Source）が無い朝は ⑥ が全部「分からない」＝value は null（数えていない・0 だと「通った物が無い」と読み違える・統括役の決め 問A）。
 *   ⑥ を除く数は detail と行に出す。
 *   st2Source は置き場の札だけ（パスを入れない＝端末の名前を DB に書かない）
 */
export const ON_READY_METRIC = "core:on_ready";
export type OnReadyRunInfo = { readyExceptSt2: number; st2Source: string | null; timing: boolean };
export function onReadySheetLines(b: OnReadyBreakdown, o: OnReadyRunInfo): string[] {
  return [
    "### 芯: on にする前の関所（作ったまま off の行ごとの6つの点検・#2253・数えるだけ）",
    ...onReadyLines(b),
    `  ⑥ を除く5つが通った ${o.readyExceptSt2}${o.st2Source ? `（⑥ の元: ${o.st2Source}）` : "（⑥ 第2の竹内の見立ての元が無い＝⑥ は全部「分からない」・6つとも通った は数えていない＝quality_daily の value は空）"}${o.timing ? "" : "・① の正解の時点は読んでいない"}`,
  ];
}
export function onReadyDailyRow(b: OnReadyBreakdown, o: OnReadyRunInfo & { day: string }) {
  return {
    day: o.day, metric: ON_READY_METRIC, scope: "all", value: o.st2Source ? b.ready : null, n: b.candidates,
    source: "scripts/self-improve.ts（on にする前の関所・scripts/on-ready.ts）",
    detail: { total: b.total, candidates: b.candidates, ready: b.ready, valueNull: o.st2Source ? null : "⑥ の元が無い＝6つ全部は数えていない", readyExceptSt2: o.readyExceptSt2, lackBy: b.lackBy, unknownBy: b.unknownBy, out: b.out, lackCount: b.lackCount, st2Source: o.st2Source, timing: o.timing },
  };
}

/** 朝の1枚・報告の行（数と訳の型だけ・題や会話は出さない） */
export function onReadyLines(b: OnReadyBreakdown): string[] {
  const outs = (Object.keys(ON_OUT_JA) as OnOutWhy[]).filter((k) => b.out[k]).map((k) => `${ON_OUT_JA[k].split("（")[0].split("＝")[0]} ${b.out[k]}`);
  const lines = [
    `on にする前の関所（6つの点検・数えるだけ）: 作ったまま off ${b.total}・候補 ${b.candidates}（外 ${b.total - b.candidates}: ${outs.join("・") || "なし"}）・6つとも通った ${b.ready}`,
    `  点検ごと（候補 ${b.candidates} のうち 欠け／分からない）: ${ON_CHECKS.map((c) => `${ON_CHECK_JA[c]} ${b.lackBy[c]}／${b.unknownBy[c]}`).join("・")}`,
    `  欠けの数: ${b.lackCount.map((n, i) => `${i}つ ${n}`).join("・")}`,
    `  欠けの組み合わせ（上位）: ${b.lackSets.slice(0, 8).map((s) => `${s.key} ${s.n}`).join("・")}`,
  ];
  for (const c of ON_CHECKS) if (b.whyTop[c].length) lines.push(`  ${ON_CHECK_JA[c]} の訳: ${b.whyTop[c].map((w) => `${w.why} ${w.n}`).join("／")}`);
  return lines;
}

/**
 * 今の段上げの門が6つの点検のどれを見ているか（地図・読む元はここ。報告の表はこの配列から作る）。
 *   sees＝門で止める・partial＝一部だけ（訳は note）・ほかは見ていない。file と fn は実在を試験が確かめる（on-ready.test.ts）。
 */
export type OnGate = { id: string; ja: string; file: string; fn: string; sees: readonly OnCheckId[]; partial: readonly OnCheckId[]; note: string };
export const ON_GATE_MAP: readonly OnGate[] = [
  {
    id: "auto_stage_on", ja: "試験からの自動の on（AUTO_STAGE_ON_FROM_EXAM・最初の段 pct:10）", file: "scripts/lib/night-results.ts", fn: "autoOnCandidates",
    sees: ["exam"], partial: ["base", "done"],
    note: "①は同じ問題の off/on（悪化0・効いた問題・守り・Claude の確かめ）だけ＝正解が竹内さんの番か・正解の時点のずれは見ない。②は受け持ち表（duty）だけ・④は名簿と AIX と確認待ち",
  },
  {
    id: "auto_stage_on_write", ja: "自動の on を表に書く前の守り（audit-night-results --apply）", file: "scripts/audit-night-results.ts", fn: "autoOnWriteBlock",
    sees: [], partial: ["link", "quality", "done"],
    note: "③は段が効かない名（stageUpHold）・⑤は本番の影の負け（shadowGateOf）・④は今の段より下げない。⑥の見立て・②の材料の欠けは見ない",
  },
  {
    id: "stage_up", ja: "段上げの候補（yuma→pct:10→pct:50→all・記録だけ・上げるのは統括役）", file: "app/lib/stage-up-candidates.ts", fn: "stageUpCandidates",
    sees: [], partial: ["link", "quality", "done"],
    note: "1日以上・戻し0・人の確認待ちでない。③は stageUpHold・⑤は影の負けだけ＝本番の一致が上がったかは見ない（下がっていないかだけ）",
  },
  {
    id: "rollout_watch", ja: "悪化で戻す係（rollout-watch・ROLLOUT_WATCH）", file: "app/lib/rollout-watch.ts", fn: "decideRollout",
    sees: [], partial: ["quality"],
    note: "⑤の下がった時だけ（5pt／all は 8pt・各組20番）。本番は dry＝書かない。上がったかで閉じる道は無い",
  },
  {
    id: "stage_table", ja: "段の表（rollout_overrides と STAGED_SWITCHES の名簿）", file: "app/lib/rollout.ts", fn: "stepDown",
    sees: [], partial: ["done"],
    note: "④の入れ物（表の1行で段が変わる）。点検はしない",
  },
  {
    id: "off_backlog", ja: "作ったまま off の棚卸し（off-backlog・毎晩の口の案）", file: "scripts/lib/off-backlog.ts", fn: "classifyOff",
    sees: [], partial: ["exam", "base"],
    note: "①は効く問題と余地だけ・②は受け持ち表（inTable）と記録だけの見分け。on にはしない",
  },
  {
    id: "switch_effect", ja: "全部 on の組のスイッチごとの効き（switch-effect）", file: "scripts/lib/switch-effect.ts", fn: "aggregateSwitchEffect",
    sees: [], partial: ["exam", "link"],
    note: "①の off/on の効き（束の組から寄せる）・③の届いていない。正解の出所と時点は見ない",
  },
];
