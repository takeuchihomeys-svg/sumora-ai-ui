// scripts/lib/exam-application-gate.ts — 試験の問題を「申込の記録で引く門」（app/lib/turn-application-gate）に通す（純関数＋読み書き）
//
// 2026-11-12 作業員10（統括役の頼み）: brain-exam-add は文の網（test-pii-guard の cutBeforeApplicationMaterial）と「申込へ押下・申込フォーム」で切っていたが、
//   申込の記録で引く門（証明書類・記入済みフォーム・書類の印の通・成約の記録・申込から戻す前の番）は通していなかった
//   → problems.json に門で「申込以降」と出る問題が残り（q036・q054・q100・q139 等）、試験で DeepSeek に材料が渡った。
//   ①作る時（--add・--rebuild）に門で外す ②門で外れた id と理由（本文は書かない）を scripts/brain-exam/gate-excluded.json に残す
//   ③brain-exam の問題選びで、この一覧の id を選ばない（DB を読まずに外せる）
// 2026-12-24 W2（統括役 12/24・本物の外れの表で、門で作れない21番のうち20番が申込の前＝外れ11番が表から隠れていた）:
//   試験と表の側の門だけを直す（examTurnApplicationReason・本番の turn-application-gate は触らない＝材料の取り込みの門は今まで通り）。
//   A 戻しは番の時刻より前の記録とだけ比べる（recordsUpTo。見張りの line-watch-scope.postApplyAtTurn と同じ考え）。
//     例: 申込→否決で戻し→番→再申込。旧は再申込（番より後）が戻しより新しいので、戻した後の番まで外していた。
//   B スタッフの側の記録（申込へ押下〔後押し・申込書〕・スタッフの書類の印の通〔空のフォーム・「本人確認書類」のお願い文〕）は、
//     その後（次の戻しより前）にお客様の記入・書類が続く時だけ申込に数える（staffRecordsFollowed・竹内さんの #882「申込の線＝お客様の書類が届いた時」と同じ向き）。
//   D は brain-exam-add の「申込以降の番」に戻しの時刻を見せる（openPostStart）。
//   どれも迷えば外す側のまま: 記録が読めない・上限に当たった・番をまたいで間が分からない時は今まで通り数える。C・F・G は案のまま（直していない）。
// テスト: npx tsx scripts/lib/__tests__/exam-application-gate.test.ts
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { turnApplicationReason, type TurnApplicationRecords } from "../../app/lib/turn-application-gate";

export const GATE_EXCLUDED_FILE = "scripts/brain-exam/gate-excluded.json";
/** 2026-11-12 夜 統括役: 作業ツリーをまたいで使う共有の置き場（試験の cwd がどの作業ツリーでも同じ一覧を読む）。作業ツリーの中なら <repo>/.claude/exam-cache、外なら cwd/.claude/exam-cache */
export function sharedGateExcludedPath(cwd = process.cwd()): string {
  const m = resolve(cwd).replace(/\\/g, "/").match(/^(.*?)\/\.claude\/worktrees\/[^/]+/);
  return join(m ? m[1] : cwd, ".claude/exam-cache/gate-excluded.json");
}
export type GateExcluded = { checkedAt: string; excluded: Array<{ id: string; reason: string }> };

/** 一覧を読む（無ければ空） */
export function readGateExcluded(cwd = process.cwd()): Map<string, string> {
  const out = new Map<string, string>();
  for (const f of [join(cwd, GATE_EXCLUDED_FILE), sharedGateExcludedPath(cwd)]) {
    if (!existsSync(f)) continue;
    try { for (const x of (JSON.parse(readFileSync(f, "utf8")) as GateExcluded).excluded) if (!out.has(x.id)) out.set(x.id, x.reason); } catch { /* 壊れた一覧は読まない */ }
  }
  return out;
}
export function writeGateExcluded(list: Array<{ id: string; reason: string }>, cwd = process.cwd()): void {
  const body: GateExcluded = { checkedAt: new Date().toISOString(), excluded: [...new Map(list.map((x) => [x.id, x])).values()].sort((a, b) => a.id.localeCompare(b.id)) };
  writeFileSync(join(cwd, GATE_EXCLUDED_FILE), JSON.stringify(body, null, 1));
  try { writeFileSync(sharedGateExcludedPath(cwd), JSON.stringify(body, null, 1)); } catch { /* 共有の置き場が無い時は手元だけ */ }
}
/** 問題の並びから、門で外れた id を外す（外した id を返す） */
export function filterGateExcluded<T extends { id: string }>(problems: ReadonlyArray<T>, excluded: ReadonlyMap<string, string>): { kept: T[]; dropped: Array<{ id: string; reason: string }> } {
  const kept: T[] = [], dropped: Array<{ id: string; reason: string }> = [];
  for (const p of problems) { const r = excluded.get(p.id); if (r) dropped.push({ id: p.id, reason: r }); else kept.push(p); }
  return { kept, dropped };
}
/** 全部の問題を門に通す（会話ごとに記録を1回だけ引く・読めない会話は外す＝迷えば外す）。load は記録だけ（今までの形）か、門の外の材料つき（ExamGateInput） */
export async function gateCheckSpecs(specs: ReadonlyArray<{ id: string; conv: string; at: string }>, load: (conv: string) => Promise<TurnApplicationRecords | ExamGateInput>): Promise<Array<{ id: string; reason: string }>> {
  const cache = new Map<string, TurnApplicationRecords | ExamGateInput>();
  const out: Array<{ id: string; reason: string }> = [];
  for (const s of specs) {
    if (!cache.has(s.conv)) cache.set(s.conv, await load(s.conv));
    const r = examTurnApplicationReason(cache.get(s.conv), s.at, { allowAfterReject: true }); // 2026-12-02 作業員C: 否決の後の切り替えの番は通す（brain-exam-add と同じ）
    if (r) out.push({ id: s.id, reason: r });
  }
  return out;
}

// ═══ 2026-12-24 W2: 試験と表の側の門（A・B）と「申込以降の番」（D）══════════════════════════════════════
/** 門の外の材料（スタッフの側の記録をお客様の記入・書類が続く時だけ数えるため）。読めない・上限に当たった物は null＝今まで通り全部数える */
export type ExamGateExtra = {
  /** AIX【申込へ】の押下の全部（後押し push・申込書 format のどちらもスタッフの側の記録） */
  presses: ReadonlyArray<{ at: string; subMode: string | null }> | null;
  /** 書類の印の通の全部（turn-application-gate-server と同じ絞り）と、送り手がお客様か */
  docMarks: ReadonlyArray<{ at: string; customer: boolean }> | null;
};
export type ExamGateInput = { rec: TurnApplicationRecords; extra: ExamGateExtra | null };
type Rec = TurnApplicationRecords["records"][number];

const tms = (iso: string | null | undefined): number | null => {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : null;
};
/** お客様の側の記録の種類（turn-application-gate-server の kind の名） */
export const CUSTOMER_RECORD_KINDS: readonly string[] = ["証明書類", "記入済みフォーム"];
const kindOf = (k: Rec, ats: ReadonlyArray<string>): Rec => {
  const s = [...ats].sort((a, b) => (tms(a) ?? 0) - (tms(b) ?? 0));
  return { ...k, first: s[0] ?? null, last: s[s.length - 1] ?? null, times: s };
};

/**
 * B: スタッフの側の記録（申込へ押下・スタッフの書類の印の通）は、その後（戻し backAt がその記録より後ならその戻しより前）に
 *   お客様の記入・書類（証明書類・記入済みフォーム・お客様の書類の印の通）か審査の否決の知らせ（審査があった＝申込はあった）が続く時だけ数える。
 *   お客様の側の記録の時刻の全部が無い（上限に当たった・読めない）時は分からない＝全部数える（迷えば外す）
 *   keepAfter（番の時刻）を渡すと、それより後のスタッフの側の記録は落とさない＝「今が申込以降で始まりの時刻が分からない」「申込から戻す前の番」の線は今まで通り。
 *     下見の実物（12/24）: 戻しの後にスタッフがまた申込書を送り（お客様はまだ）今は申込中の会話で、番より後の押下まで落とすと始まりの時刻が無くなり、
 *     戻しの後の番（状態は提案中）まで「今が申込以降で始まりの時刻が分からない」で外れた
 */
export function staffRecordsFollowed(r: TurnApplicationRecords, x: ExamGateExtra, keepAfter: number | null = null): TurnApplicationRecords {
  const back = tms(r.backAt);
  const cust: number[] = [];
  let complete = true;
  for (const kind of CUSTOMER_RECORD_KINDS) {
    const k = r.records.find((y) => y.kind === kind);
    if (!k) continue;
    if (k.times) { for (const t of k.times) { const v = tms(t); if (v === null) complete = false; else cust.push(v); } continue; }
    complete = false;
    for (const t of [k.first, k.last]) { const v = tms(t); if (v !== null) cust.push(v); }
  }
  if (x.docMarks) { for (const d of x.docMarks) if (d.customer) { const v = tms(d.at); if (v === null) complete = false; else cust.push(v); } } else complete = false;
  // 審査の否決の知らせ＝審査があった＝申込はあった（LINE の外で書類を出した会話: 下見の実物 f895b126 は申込書の押下の後にお客様の書類が LINE に無いまま否決の知らせ）
  for (const t of r.rejectAts ?? []) { const v = tms(t); if (v !== null) cust.push(v); }
  const followed = (iso: string): boolean => {
    const p = tms(iso);
    if (p === null || !complete || (keepAfter !== null && p > keepAfter)) return true;
    const end = back !== null && back > p ? back : Number.POSITIVE_INFINITY;
    return cust.some((t) => t > p && t < end);
  };
  const records = r.records.map((k) => {
    if (k.kind === "申込へ押下" && x.presses) return kindOf(k, x.presses.filter((p) => followed(p.at)).map((p) => p.at));
    if (k.kind === "書類の印の通" && x.docMarks) return kindOf(k, x.docMarks.filter((d) => d.customer || followed(d.at)).map((d) => d.at));
    return k;
  });
  return { ...r, records };
}

/**
 * A: 番の時刻（at）より後の記録を落とす（戻しと比べるのは番より前の記録だけ）。
 *   時刻の全部（times）が無い種類で、最初が番より前・最後が番より後（間が分からない）の時はそのまま残す＝戻しより新しい記録として通さない（迷えば外す）
 */
export function recordsUpTo(r: TurnApplicationRecords, at: number): TurnApplicationRecords {
  const records: Rec[] = [];
  for (const k of r.records) {
    const f = tms(k.first), l = tms(k.last);
    if ((k.first && f === null) || (k.last && l === null) || (k.times ?? []).some((t) => tms(t) === null)) { records.push(k); continue; } // 読めない時刻は元の門に任せる
    if (k.times) { const ts = k.times.filter((t) => (tms(t) as number) <= at); if (ts.length) records.push(kindOf(k, ts)); continue; }
    if (f === null && l === null) { records.push(k); continue; }
    if (f !== null && f > at) continue; // 全部が番より後
    records.push(k); // 最後が番より前、または番をまたぐ（間が分からない）＝そのまま
  }
  return { ...r, records };
}

function isGateInput(v: TurnApplicationRecords | ExamGateInput | null | undefined): v is ExamGateInput {
  return !!v && typeof v === "object" && "rec" in v;
}
/** 試験と表の側の門（B→A の順に記録を直してから turn-application-gate に渡す）。番より前に記録が1つも無い時は記録を落とさない（戻す前の番・今が申込以降の線を今まで通り見る） */
export function examTurnApplicationReason(input: TurnApplicationRecords | ExamGateInput | null | undefined, atIso: string, opts: { allowAfterReject?: boolean } = {}): string | null {
  const rec: TurnApplicationRecords | null | undefined = isGateInput(input) ? input.rec : input;
  const extra: ExamGateExtra | null = isGateInput(input) ? input.extra : null;
  const at = tms(atIso);
  if (!rec || rec.unreadable || at === null) return turnApplicationReason(rec, atIso, opts);
  const b = extra ? staffRecordsFollowed(rec, extra, at) : rec;
  const anyBefore = b.records.some((k) => { const f = tms(k.first); return f !== null && f <= at; });
  return turnApplicationReason(anyBefore ? recordsUpTo(b, at) : b, atIso, opts);
}

/**
 * D: brain-exam-add の「申込以降の番」の始まり（申込書の押下・スタッフの申込フォームの通）のうち、戻しで閉じていない最後の物（無ければ null）。
 *   戻し（backAt＝status_manual_back_at・deepseek_cutoff_at の遅い方）が最後の始まりより後で番より前なら閉じた＝申込以降の番ではない。
 *   同時刻は閉じた側に倒さない（門と同じ）。戻しは最後の1回しか残らないので、番より後にもう一度戻した会話は今まで通り（否決の知らせで見る）
 */
export function openPostStart(postStarts: ReadonlyArray<number>, backAt: string | null | undefined, at: number): number | null {
  const st = postStarts.filter((t) => Number.isFinite(t) && t <= at);
  if (!st.length) return null;
  const last = Math.max(...st);
  const back = tms(backAt);
  if (back !== null && back > last && back < at) return null;
  return last;
}
