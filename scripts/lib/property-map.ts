// scripts/lib/property-map.ts — 物件の地図（お客様ごとの物件の葉と段・純関数・LLM/DB なし）
//
// 2026-12-01 作業員C（統括役の頼み・竹内さん「初めて良い・細分化して細かくつくってちゃんと連携できていくように」）:
//   お客様ごとに、こちらが送った物件・お客様が送ってきた物件を葉にし、どの物件が今どの段にあるか（送った→反応→確認の結果→見積→内覧の誘い→内覧決まり／見送り／募集終了）を持つ。
//   土台は今ある物件ごとの記録（app/lib/property-thread の resolvePropertyThreads＝送った資料の読み・オススメ・AIX の物件名・見積の記録・お客様の文）。決まった計算だけ。
//   葉ごとに数える物: 同じ物件の出し直し（送った・オススメが時間を空けて2回以上）・見送った物件の出し直し（見送りの後にこちらが送った・オススメした）。
//   物件の取り違え（ブレインが今の番の物件を違う物件にした）は試験の答案の current_property と正解（spec.property）の照らしから（scripts/audit-property-map.ts）。
import type { PropertyThreadState, PtRoom } from "../../app/lib/property-thread";

/** 段（前→後）。見送り・募集終了は途中で止まった段 */
export const PROPERTY_STAGES = ["sent", "reacted", "checked", "estimate", "viewing_offered", "viewing_set"] as const;
export type PropertyStage = typeof PROPERTY_STAGES[number] | "passed" | "ended";
export const PROPERTY_STAGE_JA: Record<PropertyStage, string> = {
  sent: "送った／持ち込み", reacted: "反応あり", checked: "空きの確認の結果", estimate: "見積を送った", viewing_offered: "内覧の誘い", viewing_set: "内覧が決まった", passed: "見送り", ended: "募集終了",
};
export type PropertyLeaf = {
  key: string; display: string; origin: "ours" | "customer" | null; stage: PropertyStage;
  /** こちらが送った・オススメした回数（1時間以内は1回） */
  sendCount: number;
  /** 同じ物件の出し直し（sendCount が2以上） */
  resent: boolean;
  /** 見送りの後にこちらが送った・オススメした */
  resentAfterPass: boolean;
};

const ORDER: Record<string, number> = { sent: 0, customer_shared: 0, recommended: 0, customer_ask: 1, photo_sent: 1, check_available: 2, check_vacating: 2, check_alternative: 2, staff_checking: 2, staff_result: 2, staff_negotiating: 2, estimate: 3, viewing_offered: 4, viewing_set: 5 };
const SEND_KINDS = new Set(["sent", "recommended"]);

/** 1つの物件の葉（events は時刻の順でなくてもよい） */
export function leafOf(r: PtRoom): PropertyLeaf {
  const ev = [...r.events].sort((a, b) => a.at.localeCompare(b.at));
  let best = 0;
  for (const e of ev) best = Math.max(best, ORDER[e.kind] ?? 0);
  const passAt = ev.find((e) => e.kind === "customer_ask" && e.topic === "ng")?.at ?? null;
  const endedAt = ev.find((e) => e.kind === "check_ended")?.at ?? null;
  // 送った回数: 1時間より近い送り（同じ AIX の画像と文など）は1回
  const sends = ev.filter((e) => SEND_KINDS.has(e.kind)).map((e) => Date.parse(e.at)).filter(Number.isFinite);
  let sendCount = 0, last = -Infinity;
  for (const t of sends) { if (t - last > 3600_000) sendCount++; last = t; }
  const resentAfterPass = !!passAt && ev.some((e) => SEND_KINDS.has(e.kind) && e.at > passAt && Date.parse(e.at) - Date.parse(passAt) > 0);
  const lastEv = ev[ev.length - 1];
  let stage: PropertyStage = PROPERTY_STAGES[best];
  if (endedAt && (!lastEv || lastEv.at <= endedAt || (ORDER[lastEv.kind] ?? 0) <= 2)) stage = "ended";
  else if (passAt && !ev.some((e) => e.at > passAt && (ORDER[e.kind] ?? 0) >= 4)) stage = "passed";
  return { key: r.key, display: r.names[0] ?? r.key, origin: r.origin ?? (r.sentByUs ? "ours" : null), stage, sendCount, resent: sendCount >= 2, resentAfterPass };
}

export type PropertyMap = { leaves: PropertyLeaf[]; byStage: Partial<Record<PropertyStage, number>>; resent: number; resentAfterPass: number };
/** お客様1人の物件の地図 */
export function propertyMapOf(s: PropertyThreadState): PropertyMap {
  const leaves = s.rooms.map(leafOf);
  const byStage: Partial<Record<PropertyStage, number>> = {};
  for (const l of leaves) byStage[l.stage] = (byStage[l.stage] ?? 0) + 1;
  return { leaves, byStage, resent: leaves.filter((l) => l.resent).length, resentAfterPass: leaves.filter((l) => l.resentAfterPass).length };
}

/** 取り違えの葉: 正解の物件の葉の段（無ければ "none"）ごとに数える */
export function mixupStageOf(leaves: ReadonlyArray<PropertyLeaf>, expected: string, same: (a: string, b: string) => boolean): PropertyStage | "none" {
  const l = leaves.find((x) => same(expected, x.display) || same(expected, x.key));
  return l ? l.stage : "none";
}

/**
 * 2026-12-01 作業員C（統括役の頼み・物件の地図の直し①）: 見送りの言葉の網を REACTION_PASS_WIDE の読み（reply-context.detectPropertyPass の wide）にそろえる。
 *   物件ごとの記録の「ng」の話題だけでは見送りが写し全体で1件しか取れなかった。お客様の通ごとに detectPropertyPass(wide) を当て、
 *   名前の見送り（named・property_noun）はその名前の物件へ、指し示し（「こちらの2件はパスします」）はその通の直前にこちらが送った物件のまとまり（1時間以内）へ当てる。
 *   順番（「2件目は」）は当てない（どの順か写しから決められない）。決まった計算だけ。
 */
export type PassMsg = { sender: string; text: string | null; created_at: string };
export type PassDetector = (text: string, opts: { recentStaffText?: string; wide?: boolean }) => { object: string; basis: string } | null;
export function passTimesOf(msgs: ReadonlyArray<PassMsg>, rooms: ReadonlyArray<PtRoom>, detect: PassDetector, same: (a: string, b: string) => boolean): Map<string, string> {
  const out = new Map<string, string>();
  const asc = [...msgs].sort((a, b) => a.created_at.localeCompare(b.created_at));
  for (let i = 0; i < asc.length; i++) {
    const m = asc[i];
    if (m.sender !== "customer" || !m.text) continue;
    const lastStaff = [...asc.slice(0, i)].reverse().find((x) => x.sender !== "customer" && !!x.text && !/^\s*\[画像\]/.test(x.text))?.text ?? "";
    const p = detect(m.text, { recentStaffText: lastStaff, wide: true });
    if (!p) continue;
    let hit: PtRoom[] = [];
    if (p.basis === "named" || p.basis === "property_noun") hit = rooms.filter((r) => r.names.some((n) => same(p.object, n)) || same(p.object, r.key));
    else if (p.basis === "demonstrative") {
      const sends = rooms.map((r) => ({ r, t: [...r.events].filter((e) => SEND_KINDS.has(e.kind) && e.at <= m.created_at).map((e) => e.at).sort().pop() ?? null })).filter((x): x is { r: PtRoom; t: string } => !!x.t);
      const latest = sends.map((x) => x.t).sort().pop();
      if (latest) hit = sends.filter((x) => Date.parse(latest) - Date.parse(x.t) <= 3600_000).map((x) => x.r);
    }
    for (const r of hit) if (!out.has(r.key)) out.set(r.key, m.created_at);
  }
  return out;
}
/** 見送りの時刻を足して葉を作り直す（passAt が無い物は今まで通り） */
export function leafWithPass(r: PtRoom, passAt: string | null | undefined): PropertyLeaf {
  if (!passAt || r.events.some((e) => e.kind === "customer_ask" && e.topic === "ng")) return leafOf(r);
  return leafOf({ ...r, events: [...r.events, { at: passAt, kind: "customer_ask", topic: "ng", by: "named" }] });
}

/**
 * 2026-12-01 作業員C（物件の地図の直し②・本番の照らしから取り違えを数える道）: 本番のブレインの今の番の物件（brain_decision_logs.digest.prop＝current_property）と、
 *   その番の後に竹内さんが押した物件の AIX（aix_usage_logs.property_names）を照らす。純関数（読みは scripts/audit-property-map.ts --prod）
 */
export type ProdMixup = "match" | "miss" | "brain_null" | "no_staff_property";
export function prodMixupOf(i: { brainProp: string | null | undefined; staffProps: ReadonlyArray<string>; same: (a: string, b: string) => boolean }): ProdMixup {
  const props = i.staffProps.filter((x) => !!String(x ?? "").trim());
  if (!props.length) return "no_staff_property";
  if (!i.brainProp || !i.brainProp.trim()) return "brain_null";
  return props.some((p) => i.same(p, i.brainProp!)) ? "match" : "miss";
}

/**
 * 2026-12-01 作業員C（統括役の頼み・物件の地図の照らしの直し）: 名前の読み違い（画像・資料の読み取りの1〜2字の崩れ・空白や記号・英字とカナ）を同じ物件と見なす寄せ。
 *   例: ラヴィータ西橘田 ⇔ ラ ヴィータ西梅田（梅→橘）・サンシエ南泉 ⇔ サンシエ南巽・シーズンフラッツ心斎橋イースト ⇔ …EAST。
 *   寄せてよいのは「同じ会話で送った物件の名前のうち、近い物が1つだけ」の時だけ（2つ以上近ければ寄せない）。
 *   違ってよい字数: 建物の名前（号室・階を外し、空白・記号を外し、英字の方角をカナに）の長さ 10字未満は1字・10字以上は2字まで。
 *   別の建物を寄せない守り: 「セレニテ難波」⇔「セレニテ桜川」（2字違い・6字）は寄せない。
 */
const DIR_EN: Array<[RegExp, string]> = [[/east/g, "イースト"], [/west/g, "ウエスト"], [/north/g, "ノース"], [/south/g, "サウス"]];
export function buildingKeyLoose(name: string): string {
  let s = String(name ?? "").normalize("NFKC").toLowerCase();
  s = s.replace(/[（(][^）)]*[）)]/g, "").replace(/\s*[0-9]+\s*階(?:部分)?\s*$/, "").replace(/\s*(?:[0-9]{3,4}|[0-9]{1,4}\s*号室?)\s*$/, ""); // 号室は3〜4桁か「号」付きだけ（「ルッソ2」の続き番号は外さない）
  for (const [re, ja] of DIR_EN) s = s.replace(re, ja);
  return s.replace(/ウェスト/g, "ウエスト").replace(/[\s・･\-‐–—~〜'’".,、。・]/g, "");
}
function editDistance(a: string, b: string): number {
  const m = a.length, n = b.length; if (Math.abs(m - n) > 3) return 99;
  const d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)] as number[]);
  for (let j = 1; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[m][n];
}
/** 読み違いで近いか（字数の線の中） */
export function nearByMisread(a: string, b: string): boolean {
  const x = buildingKeyLoose(a), y = buildingKeyLoose(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const len = Math.min(x.length, y.length);
  if (len < 5) return false;
  return editDistance(x, y) <= (len >= 10 ? 2 : 1);
}
/** a（ブレインの名前）と b（押した名前）を同じ物件と見なすか: same で同じ／または読み違いで近く、同じ会話で送った物件のうち a に近いのが1つだけでそれが b */
export function sameWithMisread(a: string, b: string, sentNames: ReadonlyArray<string>, same: (x: string, y: string) => boolean): boolean {
  if (same(a, b)) return true;
  // 2026-12-02 作業員C: 空白・記号・英字の方角とカナだけの違い（字の崩れが無い・整えると同じ）は、送った物件の一覧に無くても同じ（d88bc551 心斎橋イースト⇔EAST）
  if (buildingKeyLoose(a) && buildingKeyLoose(a) === buildingKeyLoose(b)) return true;
  if (!nearByMisread(a, b)) return false;
  const near = [...new Set(sentNames.map(buildingKeyLoose))].filter((k) => k && nearByMisread(a, k));
  return near.length === 1 && nearByMisread(near[0], b);
}

/**
 * 2026-12-02 作業員C（統括役の頼み・D の物差し pickup:chosen_rate＝竹内さんの決め「内覧が決まった段から」を本番で毎晩数える口）:
 *   本番の会話（前の30日・申込の前）の物件の地図を葉の段ごとに数える。読みは scripts/audit-property-map.ts --prod（会話ごとの軽い読み）、ここは数えるだけ（純関数）。
 *   申込の前で切る時刻: 申込の門の記録（turn-application-gate の records）の一番早い時刻。読めない会話・時刻の無い申込以降の会話は外す（skip）。
 */
export type GateLike = { isPostApply: boolean; unreadable?: boolean; records: ReadonlyArray<{ first: string | null }> };
export function applicationCutOf(r: GateLike | null | undefined): { skip: boolean; cutAt: string | null } {
  if (!r || r.unreadable) return { skip: true, cutAt: null };
  const firsts = r.records.map((x) => x.first).filter((x): x is string => !!x).sort();
  if (firsts.length) return { skip: false, cutAt: firsts[0] };
  return r.isPostApply ? { skip: true, cutAt: null } : { skip: false, cutAt: null };
}
export type ProdStageCount = { convs: number; leaves: number; byStage: Partial<Record<PropertyStage, number>>; convsWithStage: Partial<Record<PropertyStage, number>> };
export function emptyProdStageCount(): ProdStageCount { return { convs: 0, leaves: 0, byStage: {}, convsWithStage: {} }; }
/** 1会話の葉を足す（葉の無い会話も会話の数には入れる） */
export function addConvLeaves(acc: ProdStageCount, leaves: ReadonlyArray<Pick<PropertyLeaf, "stage">>): ProdStageCount {
  acc.convs++;
  const seen = new Set<PropertyStage>();
  for (const l of leaves) { acc.leaves++; acc.byStage[l.stage] = (acc.byStage[l.stage] ?? 0) + 1; seen.add(l.stage); }
  for (const s of seen) acc.convsWithStage[s] = (acc.convsWithStage[s] ?? 0) + 1;
  return acc;
}
