// scripts/lib/exam-queue-usable.ts — 積む前に「判断に使える形」かを決める点検（純関数・LLM 0・DB なし・費用0）
//
// 2026-12-24 作業員W2（台帳 #1588・竹内さん 12/24「試験は質重視でより深く。試験の質・土台・速さを上げ、費用の無駄を削る」KB 0408570b・統括役の頼み）:
//   30日の比べの回（brain-exam・exam-queue/results）324本のうち 201本（62%・$43.26）が判断に使えなかった
//   （比べた問題が少ない 154・比べられない 29・1回ずつの悪化 12・効いた問題 0 等）。欠けた問題を側（前／今）と訳で数えた（作業員の台本 tmp/w2-unusable-replay-1588）:
//   ① 審査の事情の網の null（前も今も）が一番多い。こちらの決まった文（材料の欄の「出所」・決め方の文の「夜職」等）に当たる物は
//      12/09〜12/15 だけで約1,900行・12/15 から SCREENING_STATIC_TEXTS_EXTRA（試験の中で既定 on）で大半が止まった＝ここではしない（表の仕事）
//   ② お客様の会話の文に網が当たる問題: 試行の回（deepseek-all）で 118問×回のうち 98 が網の null（83%・比べられたのは 20）＝積む時点で分かる → ここで外す
//   ③ 正解が従業員の番（brain-exam が回さない）・④ null で一度も解けない問題・⑤ 1問も解けずに時間の上限で切れた積み直しの空回り
//      ＝どれも関所は作ってあったが既定 off のまま届いていなかった（EXAM_ADD_SKIP_EMPLOYEE・EXAM_ADD_SKIP_BRAIN_NULL・EXAM_SPLIT_ZERO_STOP）
//   EXAM_QUEUE_USABLE=on（既定 off）で ③④⑤ を一緒に入れ（名指しで =off にした物は off のまま）、② を足す。
//   30日に当てた見込み（③④⑤は近い形で当てた）: 判断に使えない回 62%→42%（①の表が効いている今の形なら 28%）。残りは ① の古い晩（見出しの無い口）の分と、網でない null。
//   外した問題は exam-cache/queue-usable.jsonl に番号だけ残す（会話の文・当たった語は残さない）＝Claude の最後の回（LLM_TEST_FINAL_CLAUDE=1）で確かめる候補。
//   ② の当たりは問題の会話の文（problems.json の context の t）だけで決める。こちらの文・RAG の行には当てない（それは①）。

type Env = Record<string, string | undefined>;
const val = (env: Env, k: string) => String(env[k] ?? "").trim().toLowerCase();

/** 傘のスイッチ（既定 off） */
export function queueUsableOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  return val(env, "EXAM_QUEUE_USABLE") === "on";
}
export type UnderUsable = "EXAM_ADD_SKIP_EMPLOYEE" | "EXAM_ADD_SKIP_BRAIN_NULL" | "EXAM_SPLIT_ZERO_STOP";
/** 傘の下の関所: 名指しの =on は on・名指しの =off は off・どちらでもなければ傘に従う */
export function underUsable(name: UnderUsable, env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  const v = val(env, name);
  if (v === "on") return true;
  if (v === "off") return false;
  return queueUsableOn(env);
}
/** ② の形: text＝会話の文に当たれば外す（既定）／texthist＝会話の文に当たり、直近3日の口でもお客様の文の網で null になった問題だけ外す／off */
export type NetMode = "text" | "texthist" | "off";
export function netMode(env: Env = typeof process !== "undefined" ? process.env : {}): NetMode {
  if (!queueUsableOn(env)) return "off";
  const v = val(env, "EXAM_QUEUE_USABLE_NET");
  return v === "off" ? "off" : v === "texthist" ? "texthist" : "text";
}

type Signal = (text: string) => { category: string } | null;
export type ProblemLite = { id: string; context?: ReadonlyArray<{ t?: string | null; text?: string | null }> | null };
/** 問題の会話の文（context の t）に網が当たれば当たりの種類（語も文も返さない）。当たらなければ null */
export function problemNetCategory(p: ProblemLite | null | undefined, signal: Signal): string | null {
  for (const c of p?.context ?? []) {
    const t = String(c?.t ?? c?.text ?? "");
    if (!t.trim()) continue;
    const h = signal(t);
    if (h) return h.category;
  }
  return null;
}

/**
 * 口の全文（exam-queue/results/<label>.out.log）から「お客様の文の網で null になった問題」（純関数）。
 *   網の行の at.head が「【」で始まる物（こちらの決まった文の見出し）は数えない。at の無い古い口は分からない＝数えない（外し過ぎない側）。
 *   レーンの結び方は exam-preflight.parseRowMarksText と同じ（レーン（…）の行で会話の頭8文字と名を結ぶ）
 */
export function customerNetNullIds(text: string): Set<string> {
  const laneOf = new Map<string, string>();
  const pending = new Map<string, boolean>();
  let laneFresh = false;
  const out = new Set<string>();
  for (const l of text.split(/\r?\n/)) {
    if (l.startsWith("=== テスト「")) { if (!laneFresh) laneOf.clear(); laneFresh = false; pending.clear(); continue; }
    if (l.startsWith("レーン（")) { laneOf.clear(); pending.clear(); laneFresh = true; for (const m of l.matchAll(/(YUMA\d*)（([0-9a-f]{8})/g)) laneOf.set(m[2], m[1]); continue; }
    if (l.includes("本文に審査の事情") && /"route":"(brain_full|brain_fresh)"/.test(l)) {
      const c = l.match(/"conversationId":"([0-9a-f]{8})/)?.[1] ?? "";
      const head = l.match(/"head":"([^"]{0,4})/)?.[1];
      const customer = head != null && !head.startsWith("【");
      pending.set(laneOf.size ? (laneOf.get(c) ?? "") : "", customer);
      continue;
    }
    const m = l.match(/^(?:\[([^\]]{1,20})\] )?✕ (q\d+)#\d+[ 【].*失敗: ブレインが null/);
    const ok = l.match(/^(?:\[([^\]]{1,20})\] )?[○✕] (q\d+)#\d+[ 【]/);
    if (!ok) continue;
    const lane = laneOf.size ? (ok[1] ?? "") : "";
    if (m && pending.get(lane) === true) out.add(m[2]);
    pending.delete(lane);
  }
  return out;
}

export type NetDrop = { id: string; why: string };
/**
 * ② 外す問題（純関数）。試行の回（Claude の最後の回でない）だけ。mode=text は会話の文の当たりだけで外す・texthist は前歴（hist）もある物だけ外す。
 *   外さなかった当たり（texthist で前歴の無い物）は warn に出す（数えるだけ）
 */
export function netDrops(ids: readonly string[], o: { mode: NetMode; finalClaude: boolean; textCat: (id: string) => string | null; hist?: ReadonlySet<string> }): { drop: NetDrop[]; warn: NetDrop[] } {
  const drop: NetDrop[] = [], warn: NetDrop[] = [];
  if (o.mode === "off" || o.finalClaude) return { drop, warn };
  for (const id of ids) {
    const cat = o.textCat(id);
    if (!cat) continue;
    const why = `会話の文に審査の事情の網（${cat}）＝試行の回は Claude に回り歯止めで null`;
    if (o.mode === "text" || o.hist?.has(id)) drop.push({ id, why: o.mode === "texthist" ? `${why}・直近3日も網の null` : why });
    else warn.push({ id, why: `${why}（前歴なし＝外さない）` });
  }
  return { drop, warn };
}

/** 係の記録の1行 */
export function netDropLine(d: { drop: NetDrop[]; warn: NetDrop[] }, left: number): string {
  if (!d.drop.length && !d.warn.length) return "";
  const cats = [...new Set(d.drop.map((x) => x.why.match(/網（([^）]+)）/)?.[1]).filter(Boolean))];
  return `積む前の関所（#1588・EXAM_QUEUE_USABLE）: ${d.drop.length ? `会話の文に審査の事情の網が当たる問題 ${d.drop.map((x) => x.id).join(",")} を外した（${cats.join("・")}・試行の回は null＝両方で解いた数を減らすだけ・Claude の最後の回の候補に残した・残り ${left}問）` : ""}${d.warn.length ? `${d.drop.length ? "／" : ""}当たるが前歴なしで残した ${d.warn.map((x) => x.id).join(",")}` : ""}`;
}

/** exam-cache/queue-usable.jsonl の1行（番号と訳だけ・会話の文は入れない） */
export function queueUsableRecord(o: { at: string; label: string; switchName?: string | null; drop: NetDrop[]; warn: NetDrop[]; employee?: string[]; left: number }): string {
  return JSON.stringify({ at: o.at, label: o.label, switch: o.switchName ?? null, netDrop: o.drop.map((x) => x.id), netWarn: o.warn.map((x) => x.id), employee: o.employee ?? [], left: o.left, note: "Claude の最後の回（LLM_TEST_FINAL_CLAUDE=1）で確かめる候補" });
}
