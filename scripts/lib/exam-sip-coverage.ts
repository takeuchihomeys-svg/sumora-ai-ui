// scripts/lib/exam-sip-coverage.ts — 試験の問題の写しに「送った資料の読み」（sent_image_properties）が入っているかを、本番のその時点と並べて数える（純関数・LLM 0・DB 0）
//
// 2027-01-02 作業員W1（台帳 #2256・#2254 の子・統括役 01/02 02時台・KB f1083025）:
//   #2168 の入居日の5問で、写しの台帳に資料の読みが無く、分かれ道のスイッチを on にしても資料が読めない恐れが見つかった。全部の組で数える。
//   ・写しの状態（copyStateOf）: no_key＝作った時に EXAM_LEDGER_SIP が off（brain-exam-add.ledgerSnapshot が表ごと飛ばす＝欄が無い）
//                                empty＝on で作ったが番の手前に行が無い／rows＝行がある
//   ・本番のその時点（prodStateOf・正解の時刻の手前）: read＝送った資料の行があり読みもその時刻までに付いていた
//                                read_later＝行はあったが読みは後から（後で埋めた行＝backfill）／sent_unread＝行はあるが読みが無い／none＝行が無い
//   ・抜け（gap）＝写しに行が無い（no_key・empty）のに本番のその時点で read。後から読んだだけ（read_later）は別に数える
//     （写しは読みの時刻を未来なら消すが、読んだ中身は残す＝今 on で作り直すと、その時点に無かった読みが入る）
//   ・場面（sceneOf）: 資料の読みが効く場面（物件・入居日・設備・費用・内覧）を先に並べる
// テスト: npx tsx scripts/lib/__tests__/exam-sip-coverage.test.ts（作った行だけ）

export const SIP_TABLE = "sent_image_properties";

export type SipCopyState = "no_key" | "empty" | "rows";
export type SipProdState = "read" | "read_later" | "sent_unread" | "answer_window" | "none";
export const SIP_COPY_JA: Record<SipCopyState, string> = { no_key: "欄なし（作った時に EXAM_LEDGER_SIP が off）", empty: "欄はあるが行なし", rows: "行あり" };
export const SIP_PROD_JA: Record<SipProdState, string> = { read: "読みあり", read_later: "行はあるが読みは後から", sent_unread: "行はあるが読みなし", answer_window: "番の後・正解の前に送った行だけ（答えの一部＝写さない）", none: "行なし" };

/** 本番の送った資料の行（会話ごと・読みの有無と時刻だけ。中身は読まない） */
export type SipRowLite = { created_at: string; facts_read_at?: string | null; has_facts: boolean };
/** 問題の欄のうち数えに使う物（ほかの欄は読まない） */
export type SipProblemLite = {
  id: string; conv?: string | null; at?: string | null; staffDelayMin?: number | null;
  ledger?: Record<string, unknown> | null;
  type?: string | null; sub?: string | null; tags?: ReadonlyArray<string> | null;
  builtAt?: string | null; addedAt?: string | null; addedBy?: string | null; source?: string | null;
};

const t = (s: string | null | undefined) => { const v = Date.parse(String(s ?? "")); return Number.isFinite(v) ? v : NaN; };

/** 写しの台帳に送った資料の読みがあるか */
export function copyStateOf(p: Pick<SipProblemLite, "ledger">): SipCopyState {
  const l = p.ledger;
  if (!l || typeof l !== "object" || !(SIP_TABLE in l)) return "no_key";
  const rows = (l as Record<string, unknown>)[SIP_TABLE];
  return Array.isArray(rows) && rows.length > 0 ? "rows" : "empty";
}

/** 正解の時刻（解き直しは items の at＝竹内さんの送信・問題集は切れ＋返すまでの分・無ければ切れ） */
export function goldAtOf(p: Pick<SipProblemLite, "at" | "staffDelayMin">, override?: string | null): number {
  const o = t(override);
  if (Number.isFinite(o)) return o;
  const a = t(p.at);
  if (!Number.isFinite(a)) return NaN;
  const d = typeof p.staffDelayMin === "number" && Number.isFinite(p.staffDelayMin) && p.staffDelayMin > 0 ? p.staffDelayMin : 0;
  return a + d * 60_000;
}

/**
 * 本番のその時点（正解の時刻の手前）の送った資料の読み。同じ時刻は手前に数える。
 *   turnAt（番の時刻）を渡すと、送った行は番の時刻まで（番の後・正解の前に送った行は答えの一部＝写さない・answer_window。exam-sip-fill と同じ線）
 */
export function prodStateOf(rows: ReadonlyArray<SipRowLite>, goldAt: number, turnAt?: number): SipProdState {
  if (!Number.isFinite(goldAt)) return "none";
  const cut = turnAt !== undefined && Number.isFinite(turnAt) && turnAt < goldAt ? turnAt : goldAt;
  const sent = rows.filter((r) => t(r.created_at) <= cut);
  if (!sent.some((r) => r.has_facts && t(r.facts_read_at) <= goldAt) && rows.some((r) => t(r.created_at) > cut && t(r.created_at) <= goldAt && r.has_facts && t(r.facts_read_at) <= goldAt)) return "answer_window";
  if (!sent.length) return "none";
  if (sent.some((r) => r.has_facts && t(r.facts_read_at) <= goldAt)) return "read";
  if (sent.some((r) => r.has_facts)) return "read_later";
  return "sent_unread";
}

/** 抜け＝写しに行が無いのに本番のその時点で読みがあった */
export function isSipGap(copy: SipCopyState, prod: SipProdState): boolean {
  return copy !== "rows" && prod === "read";
}

export type SipSceneKey = "movein" | "equipment" | "property" | "cost" | "viewing" | "conditions" | "apply" | "ack" | "other";
export const SIP_SCENES: ReadonlyArray<{ key: SipSceneKey; ja: string; doc: boolean }> = [
  { key: "property", ja: "物件の番（送ってきた・空きの確認）", doc: true },
  { key: "movein", ja: "入居日", doc: true },
  { key: "equipment", ja: "設備・中身", doc: true },
  { key: "cost", ja: "費用", doc: true },
  { key: "viewing", ja: "内覧", doc: true },
  { key: "conditions", ja: "条件", doc: false },
  { key: "apply", ja: "申込・審査", doc: false },
  { key: "ack", ja: "お礼・了承", doc: false },
  { key: "other", ja: "その他", doc: false },
];
/** 場面（入居日と設備は型・札・細かい場面の字で先に見る。残りは細かい場面 sub の頭） */
export function sceneOf(p: Pick<SipProblemLite, "type" | "sub" | "tags">): SipSceneKey {
  const sub = String(p.sub ?? ""), words = [String(p.type ?? ""), sub, ...(p.tags ?? []).map(String)].join(" ");
  if (/入居/.test(words)) return "movein";
  if (/設備/.test(words)) return "equipment";
  if (/^property_share:/.test(sub) || /空きの確認|募集状況/.test(sub)) return "property";
  const head = sub.split(":")[0];
  if (head === "cost") return "cost";
  if (head === "viewing") return "viewing";
  if (head === "conditions") return "conditions";
  if (head === "apply") return "apply";
  if (head === "ack") return "ack";
  return "other";
}

/** 作った台本の名（addedBy・source の字から・人の名は入れない） */
export function builderOf(p: Pick<SipProblemLite, "addedBy" | "source">): string {
  const s = `${p.addedBy ?? ""} ${p.source ?? ""}`;
  if (/--add-batch/.test(s)) return "brain-exam-add --add-batch";
  if (/exam-pick-turns|表から/.test(s)) return "exam-pick-turns";
  if (/realmiss/.test(s)) return "realmiss（本物の外れ）";
  if (/full-record-solve|解き直し/.test(s)) return "full-record-solve-build";
  if (/thought-exam|考えの試験/.test(s)) return "thought-exam";
  if (/brain-exam ①|初版/.test(s)) return "brain-exam ①（初版）";
  if (/brain-exam-add/.test(s)) return "brain-exam-add --add";
  return "その他（作業員が手で足した等）";
}
/** 作った月（builtAt→addedAt） */
export function builtMonthOf(p: Pick<SipProblemLite, "builtAt" | "addedAt">): string {
  const s = String(p.builtAt ?? p.addedAt ?? "");
  return /^\d{4}-\d{2}/.test(s) ? s.slice(0, 7) : "不明";
}

export type SipRow = { set: string; id: string; copy: SipCopyState; prod: SipProdState; scene: SipSceneKey; builder: string; month: string };
export type SipSetTally = {
  set: string; n: number;
  copy: Record<SipCopyState, number>; prod: Record<SipProdState, number>;
  gap: number; readLater: number;
  gapByScene: Partial<Record<SipSceneKey, number>>; gapIds: string[];
};
const zeroCopy = (): Record<SipCopyState, number> => ({ no_key: 0, empty: 0, rows: 0 });
const zeroProd = (): Record<SipProdState, number> => ({ read: 0, read_later: 0, sent_unread: 0, answer_window: 0, none: 0 });

/** 組ごとに数える（組の並びは入れた順） */
export function tallySip(rows: ReadonlyArray<SipRow>): SipSetTally[] {
  const by = new Map<string, SipSetTally>();
  for (const r of rows) {
    let s = by.get(r.set);
    if (!s) { s = { set: r.set, n: 0, copy: zeroCopy(), prod: zeroProd(), gap: 0, readLater: 0, gapByScene: {}, gapIds: [] }; by.set(r.set, s); }
    s.n++; s.copy[r.copy]++; s.prod[r.prod]++;
    if (isSipGap(r.copy, r.prod)) { s.gap++; s.gapByScene[r.scene] = (s.gapByScene[r.scene] ?? 0) + 1; s.gapIds.push(r.id); }
    if (r.copy !== "rows" && r.prod === "read_later") s.readLater++;
  }
  return [...by.values()];
}

/** 抜けの訳（作った月・作った台本・作った時の EXAM_LEDGER_SIP）を数える。同じ id は1回だけ（考えの試験の写しは問題集と同じ問題） */
export function gapCausesOf(rows: ReadonlyArray<SipRow>): { month: Record<string, number>; builder: Record<string, number>; sipAtBuild: Record<string, number> } {
  const month: Record<string, number> = {}, builder: Record<string, number> = {}, sipAtBuild: Record<string, number> = {};
  const seen = new Set<string>();
  for (const r of rows) {
    if (!isSipGap(r.copy, r.prod)) continue;
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    month[r.month] = (month[r.month] ?? 0) + 1;
    builder[r.builder] = (builder[r.builder] ?? 0) + 1;
    const k = r.copy === "no_key" ? "off（欄なし）" : "on（行なし＝その時点の手前の行を拾えていない）";
    sipAtBuild[k] = (sipAtBuild[k] ?? 0) + 1;
  }
  return { month, builder, sipAtBuild };
}

/**
 * 作る所の関所の形（buildProblem に入れる時の判断・純関数）。
 *   EXAM_LEDGER_SIP が off で作ろうとしていて、本番のその時点に読みがある番は「資料の読みの抜け」＝止める（refuse）か印だけ（mark）。
 *   on で作る時・本番に読みが無い時は通す。後から読んだだけ（read_later）は印だけ（その時点に無かった読みを写しに入れない）
 */
export type SipBuildGate = "ok" | "mark_read_later" | "missing";
export function sipBuildGateOf(o: { sipOn: boolean; prod: SipProdState }): SipBuildGate {
  if (o.prod === "read_later") return "mark_read_later";
  if (!o.sipOn && o.prod === "read") return "missing";
  return "ok";
}

/** 作り直しの見込み（LLM 0・DB は1問あたり台帳の表と会話を読む）。組をまたいで同じ id は1回（dupIds＝重なって数えなかった数） */
export const REBUILD_DB_READS_PER_PROBLEM = 14;
export function rebuildPlanOf(t: ReadonlyArray<SipSetTally>, secPerProblem = 8): { problems: number; dupIds: number; dbReads: number; minutes: number } {
  const all = t.reduce((a, s) => a + s.gap, 0);
  const problems = new Set(t.flatMap((s) => s.gapIds)).size;
  return { problems, dupIds: all - problems, dbReads: problems * REBUILD_DB_READS_PER_PROBLEM, minutes: Math.ceil((problems * secPerProblem) / 60) };
}

/** 画面の行（組ごとの数・場面ごとの抜け・id は頭だけ・本文は出さない） */
export function sipCoverageLines(t: ReadonlyArray<SipSetTally>, causes: ReturnType<typeof gapCausesOf>): string[] {
  const out: string[] = [];
  out.push(`[試験の写しの資料の読み]（台帳 #2256・LLM 0）抜け＝写しに ${SIP_TABLE} の行が無いのに、本番の正解の時刻の手前で読みがあった問題`);
  for (const s of t) {
    out.push(`■ ${s.set}: ${s.n}問・写し ${(Object.keys(SIP_COPY_JA) as SipCopyState[]).map((k) => `${SIP_COPY_JA[k]} ${s.copy[k]}`).join("・")}`);
    out.push(`  本番のその時点: ${(Object.keys(SIP_PROD_JA) as SipProdState[]).map((k) => `${SIP_PROD_JA[k]} ${s.prod[k]}`).join("・")}`);
    out.push(`  抜け ${s.gap}（別に 後から読んだだけ ${s.readLater}＝写しに入れない）・場面: ${SIP_SCENES.filter((x) => s.gapByScene[x.key]).map((x) => `${x.doc ? "◎" : ""}${x.ja} ${s.gapByScene[x.key]}`).join("・") || "なし"}`);
  }
  const fmt = (r: Record<string, number>) => Object.entries(r).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join("・") || "なし";
  out.push(`■ 抜けの訳: 作った時の EXAM_LEDGER_SIP ${fmt(causes.sipAtBuild)}`);
  out.push(`  作った台本: ${fmt(causes.builder)}`);
  out.push(`  作った月: ${fmt(causes.month)}`);
  return out;
}
