// scripts/lib/research-checks-canon.ts — 研究の型の点検表（Anthropic の評価のやり方・6つ）の正本（純関数・LLM なし・DB なし）
//
// 2026-12-24 作業員W2（台帳 #1648 p1・竹内さん 12/24 20時の「研究の見方」・KB eeccf8e4・統括役の頼み）:
//   ①試験の揺れ ②採点の当たり ③取っておきの問題と作業の問題の上がりの差 ④本番の一致の ±（会話ごと）⑤外れの束で今の型に当たらない物 ⑥台帳の見込みの答え合わせ
//   を、流れの点検（scripts/check-improve-flow.ts・scripts/lib/improve-flow-bottlenecks.ts）の行にする。形は #1628 の正本（exam-thinking-canon.ts）と同じ:
//   点検ごとに「数・線・12/24 の今・数の元・判定（principleVerdict）」を持ち、数の元がまだ無い点検は赤（見られていない＝作ったまま止まる形を見せる）。
//   数は各行の作業が作る（①#1588 ②#1647 ③#1645 ④#1646 ⑤#1651 ⑥#1650）＝ここは読むだけ（統括役「#1648 は数を読むだけ」）。
//   赤の時の台帳は、数を作る作業の行（ledgerItem）に結ぶ＝同じ作業を2行にしない（flow-ledger-sync の linked）。その行が閉じている・読めない時だけ、
//   流れの点検の台帳の行（題「改善の流れの詰まり: 研究の型 …」）を作る。
//   ⑥ は #1628 の原則1 と同じ数（見込みの答え合わせの割合）＝事実は原則1 の物を読み（factFrom）、W1 の forecast_judgeable の行が正本にあればそちらで見る（sameAs＝同じ数を2回赤にしない）。
//   線は 12/24 作業員W2 の案（統括役が決める・変えた時は日付とわけをここの注に残す）。今（now）は 12/24 の統括役の数え（数え直さない）。
//   ★ 数を作る作業が出来たら: その点検の sources を none から db／file／night に変え、check-improve-flow の researchFacts に読み手を足す（読み手の無い db は ？ のまま＝赤にならない）。
import type { FlowFacts, FlowRow } from "./improve-flow-bottlenecks";
import { principleVerdict, type PrincipleCheck, type SourceSpec, type PrincipleFact, type CheckSpec } from "./exam-thinking-canon";

export type ResearchCheckKey = "exam_wobble" | "judge_agreement" | "holdout_gap" | "prod_match_se" | "miss_clusters_unknown" | "forecast_checked";
export type ResearchCheck = {
  no: 1 | 2 | 3 | 4 | 5 | 6;
  key: ResearchCheckKey;
  /** 点検の名（流れの点検の行の名＝台帳の題になる＝数を入れない・変えない） */
  title: string;
  body: string;
  check: PrincipleCheck;
  /** 数の元（先頭が主）。none＝まだ無い（数を作る作業の行 ledgerItem が作る） */
  sources: SourceSpec[];
  parts: string[];
  owner: string;
  next: string;
  /** 数を作る台帳の作業の行（赤の時はこの行に結ぶ・開いていれば新しく作らない） */
  ledgerItem: number;
  /** 同じ数を判定する流れの点検の行の id（その行が正本にあれば、この行は結果に出さない） */
  sameAs?: string;
  /** 事実を別の正本から読む（同じ数を2つの読み手で数えない）。exam_thinking:purpose_production＝試験の考え方の原則1 の事実 */
  factFrom?: "exam_thinking:purpose_production";
};
export type ResearchFacts = Partial<Record<ResearchCheckKey, PrincipleFact | null>>;

export const RESEARCH_CHECKS: ReadonlyArray<ResearchCheck> = [
  {
    no: 1, key: "exam_wobble",
    title: "試験の揺れ（同じ設定を二度流した差と、積む前に要る問題の数）",
    body: "同じ版・同じ env・同じ問題を2回流した合格の割合の差を測り、その揺れから差を見るのに要る問題の数を積む前に出す。揺れの内の差で上げ下げしない",
    check: { ja: "同じ設定を2回流した時の合格の割合の差（直近の同じ設定2回の回）", unit: "%", dir: "down", line: 0.05, goal: 0.03, now: { text: "まだ測っていない（同じ設定2回の回が無い・試験の会話ごとの似方 ICC -0.01〜0.05）", value: null, kb: ["eeccf8e4"] } },
    sources: [{ kind: "none", plan: "台帳 #1588 の足し: 同じ設定2回の揺れと、積む前に要る問題の数（W2・quality_daily に書く）" }],
    parts: ["#1588 判断に使えない試験を積む前に止める（同じ設定2回の揺れ・要る問題の数）"],
    owner: "作業員W2",
    ledgerItem: 1588,
    next: "同じ設定2回の回を週に1本積み、合格の割合の差と、差を見るのに要る問題の数を quality_daily に書く。揺れが線を越えたら、比べの組の問題を増やすか採点を決定論に寄せる",
  },
  {
    no: 2, key: "judge_agreement",
    title: "採点の当たり（竹内さんの見方と合う割合と、分からないの割合）",
    body: "試験の合格・不合格が竹内さんの見方と合っているかを週に10問、竹内さんの実際の送信か第2の竹内の予想で照らす。採点に分からないを選べるようにし、その割合も見る",
    check: { ja: "採点が竹内さんの見方と合う割合（週の照らし）", unit: "%", dir: "up", line: 0.8, goal: 0.9, now: { text: "測っていない（採点は項目ごとの はい／いいえで分からないが無い・竹内さんの見方との当たりは未測）", value: null, kb: ["eeccf8e4", "6241d4b1"] } },
    sources: [{ kind: "none", plan: "台帳 #1647: 採点の当たり（W1・週10問・合う割合と分からないの割合を quality_daily に）" }],
    parts: ["#1647 試験の採点の当たりを確かめる（W1）"],
    owner: "作業員W1",
    ledgerItem: 1647,
    next: "週の照らし（竹内さんの実際の送信か第2の竹内の予想）を作り、合う割合と分からないの割合を書く。外れた採点の型は採点の直しへ",
  },
  {
    no: 3, key: "holdout_gap",
    title: "取っておきの問題と作業の問題の上がりの差（試験に合わせただけの直しを見分ける）",
    body: "問題の一部を直しを作る作業員に見せない取っておきにし、毎週、作業に使った問題での上がりと取っておきでの上がりの差を出す。差が大きい直しは上げない",
    check: { ja: "作業に使った問題での上がりと取っておきでの上がりの差（直近の週）", unit: "%", dir: "down", line: 0.05, goal: 0.03, now: { text: "取っておきの問題がまだ無い", value: null, kb: ["eeccf8e4", "fb274b38"] } },
    sources: [{ kind: "none", plan: "台帳 #1645: 取っておきの問題（W2・週の差を quality_daily に）" }],
    parts: ["#1645 取っておきの問題（W2）"],
    owner: "作業員W2",
    ledgerItem: 1645,
    next: "取っておきの問題を決め（作業員に見せない・選び方は決定論）、週の差を書く。差が線を越えた直しは段を上げず、作業に使った問題に寄った所を読む",
  },
  {
    no: 4, key: "prod_match_se",
    title: "本番の一致の幅（会話ごとに数えた ±）",
    body: "本番の竹内さんとの一致は、同じ会話の番が似るので会話ごとに ± を出す（#1591 で本当の揺れ 11.1点 > 番ごとの SE 8.9点）。± より小さい上がり下がりで決めない",
    check: { ja: "本番の一致（直近4週間）の会話ごとの ±", unit: "%", dir: "down", line: 0.08, goal: 0.05, now: { text: "直近4週間 71.1%（52番・番ごとの ±6.3・12/23）・会話ごとの ± は未測", value: null, kb: ["eeccf8e4", "dd53a2a1"] } },
    sources: [{ kind: "none", plan: "台帳 #1646: 場面の混ざりを揃えた一致と会話ごとの ±（W1・quality_daily に）" }],
    parts: ["#1646 場面の混ざりを揃えた一致（W1）", "#1634 返信の完成の目安の1行（W1・reply_match_28d）"],
    owner: "作業員W1",
    ledgerItem: 1646,
    next: "会話ごとの ± を出し、朝の報告で今の一致と並べる。± が線を越えている間は、窓を延ばすか番の数が増えるまで一致の上がり下がりで決めない",
  },
  {
    no: 5, key: "miss_clusters_unknown",
    title: "外れの束で今の型に当たらない物（知らない型を自分で見つける）",
    body: "毎週、外れの番を伏せた要約（場面・外れの層・竹内さん／スタッフがした事・AI がした事）だけで似た物に束ね、今の型に当たらない束を名付けて台帳の行にする。名前・本文は外に出さない",
    check: { ja: "今の型に当たらない外れの束のうち、台帳の行がまだ無い数（直近の週）", unit: "件", dir: "down", line: 0, goal: 0, now: { text: "外れの束ねがまだ無い（外れの型は人が読んで付けた）", value: null, kb: ["eeccf8e4"] } },
    sources: [{ kind: "none", plan: "台帳 #1651: 外れの束（W2・週1・伏せた要約だけ・束ごとに台帳の行）" }],
    parts: ["#1651 外れの束で知らない型を自分で見つける（W2）"],
    owner: "作業員W2",
    ledgerItem: 1651,
    next: "週1の束ねを作り、今の型に当たらない束ごとに台帳の行（origin=found_gap）を作る。行の無い束が残れば、名付けの所を直す",
  },
  {
    no: 6, key: "forecast_checked",
    title: "台帳の見込みの答え合わせ（考える質の物差し）",
    body: "台帳の優先の行は作る時に見込み（物差し・今の数・幅・日数）を書き、毎週答え合わせし、外れに理由を1つ付ける。試験の考え方の原則1 と同じ数",
    check: { ja: "見込みのある台帳の行のうち、答え合わせ（幅の中・下・上）が出た割合", unit: "%", dir: "up", line: 0.2, goal: 0.5, now: { text: "210行のうち16行（8%）・開いている1,033行のうち830行に見込みが無い", value: 0.08, kb: ["9a492be5", "fb274b38"] } },
    sources: [{ kind: "db", table: "work_items（forecast_metric のある行の forecast_verdict・試験の考え方の原則1 と同じ読み）" }],
    parts: ["#1650 考える質の物差し（W1）", "#1591 見込みの物差しを見張りの番に（W1・forecast_judgeable）"],
    owner: "作業員W1",
    ledgerItem: 1650,
    sameAs: "forecast_judgeable",
    factFrom: "exam_thinking:purpose_production",
    next: "判定の無い行（pending）の訳を分け、一番多い訳を直す。優先の行を作る時に見込みが無ければ足す（#1650）",
  },
];

const CIRCLED = ["", "①", "②", "③", "④", "⑤", "⑥"];
const pct = (v: number) => `${Math.round(v * 1000) / 10}%`;
export const researchFlowId = (c: Pick<ResearchCheck, "no" | "key">) => `research_${c.no}_${c.key}`;
const lineText = (c: CheckSpec) => `${c.check.dir === "up" ? "≧" : "≦"}${c.check.unit === "%" ? pct(c.check.line) : `${c.check.line}件`}`;
const sourcesText = (c: CheckSpec) => c.sources.map((s) => (s.kind === "file" ? s.name : s.kind === "night" ? `${s.writer} の晩` : s.kind === "db" ? s.table : s.kind === "local" ? s.path : "（まだ無い）")).join("・");
/** 点検の事実（factFrom があれば別の正本の事実・無ければ research の事実） */
export function researchFactOf(c: ResearchCheck, f: Pick<FlowFacts, "examThinking" | "research">): PrincipleFact | null | undefined {
  if (c.factFrom === "exam_thinking:purpose_production") return f.examThinking ? f.examThinking.purpose_production : f.examThinking;
  return f.research ? f.research[c.key] : f.research;
}

/** 流れの点検の行（IMPROVE_FLOW_BOTTLENECKS の最後に足す・行の名は名だけ＝台帳の題が毎回同じ） */
export function researchFlowRows(checks: ReadonlyArray<ResearchCheck> = RESEARCH_CHECKS): FlowRow[] {
  return checks.map((c): FlowRow => ({
    id: researchFlowId(c),
    label: `研究の型 ${CIRCLED[c.no]} ${c.title}`,
    must: `${c.check.ja}が線（${lineText(c)}）を保ち、数の元（${sourcesText(c)}）が止まっていない（KB eeccf8e4）`,
    owner: c.owner,
    next: `${c.next}（数を作る作業: 台帳 #${c.ledgerItem}・${c.parts.join("・")}）`,
    kb: [...new Set(["eeccf8e4", ...c.check.now.kb])],
    ledgerItem: c.ledgerItem,
    ...(c.sameAs ? { deferTo: c.sameAs } : {}),
    judge: (f: FlowFacts) => {
      const v = principleVerdict(c, researchFactOf(c, f), f.nowMs);
      // 数の元がまだ無い時も、線と 12/24 の今を添える（統括役「どの行も線と今の数」）
      return c.sources.some((s) => s.kind === "none") ? { ...v, why: `${v.why}｜線 ${lineText(c)}・12/24 の今 ${c.check.now.text}` } : v;
    },
  }));
}

/** 正本の自己点検（壊した正本を止める）: 6つ・番号の順・鍵と台帳の行の重なり・名に数が無い・線と今・数の元の書き手・sameAs・factFrom */
export function researchCanonProblems(checks: ReadonlyArray<ResearchCheck>, nightScripts: ReadonlySet<string>): string[] {
  const out: string[] = [];
  if (checks.length !== 6) out.push(`点検は6つ（今 ${checks.length}）`);
  checks.forEach((c, i) => { if (c.no !== i + 1) out.push(`点検の番号の順が違う（${i + 1}番目が ${c.no}）`); });
  if (new Set(checks.map((c) => c.key)).size !== checks.length) out.push("点検の鍵が重なる");
  if (new Set(checks.map((c) => c.ledgerItem)).size !== checks.length) out.push("数を作る台帳の行が重なる（1つの作業に2つの点検）");
  for (const c of checks) {
    const tag = `点検${c.no}`;
    if (!c.title.trim() || /\d/.test(c.title)) out.push(`${tag}: 名が空か数字を含む（台帳の題が毎回変わる）`);
    if (!c.sources.length) out.push(`${tag}: 数の元が無い`);
    if (!Number.isFinite(c.check.line)) out.push(`${tag}: 線が無い`);
    if (c.check.unit === "%" && (c.check.line < 0 || c.check.line > 1)) out.push(`${tag}: 割合の線は 0〜1`);
    if (!c.check.now.text.trim() || !c.check.now.kb.length || c.check.now.kb.some((k) => !/^[0-9a-f]{8}$/.test(k))) out.push(`${tag}: 12/24 の今と数えた KB（頭8字）が要る`);
    if (!c.parts.length || !c.next.trim() || !c.owner.trim()) out.push(`${tag}: 中身の作業・次の一手・持ち主が要る`);
    if (!Number.isInteger(c.ledgerItem) || c.ledgerItem <= 0) out.push(`${tag}: 数を作る台帳の行（ledgerItem）が要る`);
    for (const s of c.sources) {
      if ((s.kind === "file" || s.kind === "night") && !nightScripts.has(s.writer)) out.push(`${tag}: 書き手 ${s.writer} が晩の費用0の仕事に無い（作ったまま止まる）`);
      if ((s.kind === "file" || s.kind === "night") && !(s.staleHours > 0)) out.push(`${tag}: 鮮度の線が無い`);
    }
    if (c.sameAs != null && (!c.sameAs.trim() || c.sameAs === researchFlowId(c))) out.push(`${tag}: sameAs は別の流れの点検の行の id`);
    if (c.factFrom && !c.sameAs) out.push(`${tag}: 別の正本の事実を読む点検は sameAs も要る（同じ数を2回赤にしない）`);
  }
  return out;
}
