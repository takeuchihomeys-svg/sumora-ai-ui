// scripts/lib/count-verified.ts — 穴の型④「数え方の誤りで低く見える」の決め（純関数・作業員N2・2026-11-21・台帳 #505）
//
// 統括役 11/21 の5つの型の④。毎日の数（quality_daily）を書く数えの台本ごとに、「実物1件で照らした日」の記録があるかを見る。
//   照らす＝数えが拾った（または落とした）実物の1件を開き、本当にそう数えるべきかを目で確かめる（数え方の誤りで低く・高く見えていないか）。
//   記録の置き場: 今ある表 quality_daily（新しい表・欄は作らない）。metric='count_verified:<数えの単位の鍵>'・scope='all'（scope は takeuchi・all・draft・employee だけの決まりがある）・day=照らした日（JST）・
//     value=1（数えと実物が合った）／0（ズレがあった＝数え方を直す）・n=照らした件数・detail={ metric, conv（会話の id の頭8字）, note, by }
//   単位: 台本1本（台本が変わったら照らし直し）。self-improve の中で数える物は「scripts/self-improve.ts#<metric の頭2つ>」（30日で照らし直し）
//   穴: never（一度も照らしていない）・mismatch（最後に照らした時ズレ＝直していない）・changed（照らした後に台本が変わった）・old（# の単位で30日を超えた）

import { currentOwnerOf } from "./live-owner";
export type CountUnit = { key: string; script: string; owner: string; metrics: string[] };
export type Verif = { scope: string; day: string; value: number | null };
export type UnverifiedKind = "never" | "mismatch" | "changed" | "old";
export type Unverified = CountUnit & { kind: UnverifiedKind; lastVerified: string | null; lastChange: string | null };

export const VERIFY_METRIC = "count_verified";
/** 照らした日の記録の metric（count_verified:<単位の鍵>） */
export const verifyMetricOf = (unit: string) => `${VERIFY_METRIC}:${unit}`;
export const VERIFY_OLD_DAYS = 30;

/** metric の頭2つ（core:window_miss:brain.msg → core:window_miss） */
export const familyOf = (metric: string) => metric.split(":").slice(0, 2).join(":");

/** metric ごとに本当に数えている台本（self-improve が呼んで書く物・統括役 11/21 の時点） */
export const METRIC_SCRIPT: Record<string, { script: string; owner: string }> = {
  "growth:pickup_via_tool": { script: "scripts/audit-appeal-vs-codes.ts", owner: "作業員K2" },
  "growth:appeal_text_only": { script: "scripts/audit-appeal-vs-codes.ts", owner: "作業員K2" },
  "growth:combo": { script: "scripts/lib/combo-daily.ts", owner: "作業員M" },
  "growth:ask": { script: "scripts/lib/ask-route-of.ts", owner: "作業員M" },
  "growth:estimate": { script: "scripts/audit-estimate-done-unsent.ts", owner: "作業員K2" },
  "growth:flex": { script: "scripts/audit-off-pattern.ts", owner: "作業員N2" },
  "growth:trust": { script: "scripts/audit-promise-kept.ts", owner: "作業員N2" },
  "growth:pickup_ready": { script: "scripts/audit-pickup-ready-daily.ts", owner: "作業員K2" },
  "growth:aix_fresh": { script: "scripts/audit-aix-ack-and-fresh.ts", owner: "作業員K2" },
  "growth:aix_ack": { script: "scripts/audit-aix-ack-and-fresh.ts", owner: "作業員K2" },
  "growth:aix_family_gap": { script: "scripts/audit-aix-ack-and-fresh.ts", owner: "作業員K2" }, // 2026-12-31 作業員W1（#2149）: 同じ台本の ③ 家の穴（単位は台本1本のまま）
  "growth:pickup_select": { script: "scripts/audit-pickup-select-link.ts", owner: "作業員K2" },
  "growth:check_name": { script: "scripts/audit-check-name-fill.ts", owner: "作業員K2" },
  "growth:event_write": { script: "scripts/audit-event-write-gaps.ts", owner: "作業員K2" },
  "foundation:chrono": { script: "scripts/audit-timeline-coverage.ts", owner: "作業員L" },
  "writer_link:field": { script: "scripts/audit-writer-linkage.ts", owner: "作業員L" },
  "writer_link:brief": { script: "scripts/audit-writer-linkage.ts", owner: "作業員L" },
  "writer_link:timeline": { script: "scripts/audit-timeline-delivery.ts", owner: "作業員L" },
  "foundation:promise": { script: "scripts/audit-promise-kept.ts", owner: "作業員L" },
  "core:linkage": { script: "scripts/check-linkage.ts", owner: "作業員N" },
  "core:no_denominator": { script: "scripts/check-linkage.ts", owner: "作業員N" },
  "core:foundation": { script: "scripts/check-foundation.ts", owner: "作業員N" },
  "core:stale": { script: "scripts/check-stale.ts", owner: "作業員N" },
  "core:cron_no_log": { script: "scripts/check-stale.ts", owner: "作業員N" },
  "core:subdivide": { script: "scripts/owner-feedback-check.ts", owner: "作業員N" },
  "core:conductor": { script: "scripts/check-conductor.ts", owner: "作業員N" },
  "core:conductor_aix": { script: "scripts/check-conductor.ts", owner: "作業員N" },
  "core:conductor_sway": { script: "scripts/check-conductor.ts", owner: "作業員N" },
  "core:window_miss": { script: "scripts/check-windows.ts", owner: "作業員N" },
  "core:count_unverified": { script: "scripts/check-count-verified.ts", owner: "作業員N" },
  "core:off_path": { script: "scripts/check-off-path.ts", owner: "作業員N" },
  found: { script: "scripts/foundation-fill.ts", owner: "作業員N" },
  check_gaps: { script: "scripts/owner-feedback-check.ts", owner: "作業員N" },
  check_gaps_rows: { script: "scripts/owner-feedback-check.ts", owner: "作業員N" }, // 2026-11-23 作業員N2: まとまりが表す行の数（同じ台本）
  "growth:writer_link": { script: "scripts/audit-writer-linkage.ts", owner: "作業員L" },
};
const SOURCE_OWNER: Array<[RegExp, string]> = [[/image-/, "作業員G"], [/appeal|aix-/, "作業員K2"], [/self-improve|check-|foundation/, "作業員N"]];
const LINE_WATCH_EVAL = "app/api/cron/line-watch-eval/route.ts";

/** quality_daily の (metric, source) から数えの単位（純関数） */
// 2026-11-23 作業員N2（統括役の頼み）: 表の名前（METRIC_SCRIPT・SOURCE_OWNER）は書き換えず、読む時に今いる作業員へ読み替える（live-owner.currentOwnerOf・過去の記録はそのまま）
export function unitOf(metric: string, source: string | null): { key: string; script: string; owner: string } | null {
  const u = unitOfRaw(metric, source);
  return u ? { ...u, owner: currentOwnerOf(u.owner) } : null;
}
function unitOfRaw(metric: string, source: string | null): { key: string; script: string; owner: string } | null {
  const fam = familyOf(metric);
  const m = METRIC_SCRIPT[fam] ?? METRIC_SCRIPT[metric] ?? METRIC_SCRIPT[metric.split(":")[0]];
  if (m) return { key: m.script, ...m };
  if (!source) return null;
  if (source === "line-watch-eval") return { key: LINE_WATCH_EVAL, script: LINE_WATCH_EVAL, owner: "統括役" };
  const script = source.split(/\s+/)[0];
  const owner = SOURCE_OWNER.find(([re]) => re.test(script))?.[1] ?? "統括役";
  if (script === "scripts/self-improve.ts") return { key: `${script}#${fam}`, script, owner };
  return { key: script, script, owner };
}

/** 単位をまとめる（純関数） */
export function unitsOf(rows: ReadonlyArray<{ metric: string; source: string | null }>, extra: ReadonlyArray<{ script: string; owner: string; metric: string | null }> = []): CountUnit[] {
  const by = new Map<string, CountUnit>();
  const put = (u: { key: string; script: string; owner: string }, metric: string | null) => {
    const cur = by.get(u.key) ?? { ...u, metrics: [] };
    if (metric && !cur.metrics.includes(metric)) cur.metrics.push(metric);
    by.set(u.key, cur);
  };
  for (const r of rows) { if (r.metric === VERIFY_METRIC || r.metric.startsWith(`${VERIFY_METRIC}:`)) continue; const u = unitOf(r.metric, r.source); if (u) put(u, r.metric); }
  for (const e of extra) put({ key: e.script, script: e.script, owner: currentOwnerOf(e.owner) }, e.metric);
  return [...by.values()].sort((a, b) => a.key.localeCompare(b.key));
}

const daysBetween = (a: string, b: string) => (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000;

/** 単位ごとの最後の照らしの記録（純関数・同じ単位は日の新しい方） */
function latestVerifOf(verifs: ReadonlyArray<Verif>): Map<string, Verif> {
  const latest = new Map<string, Verif>();
  for (const v of verifs) { const cur = latest.get(v.scope); if (!cur || v.day > cur.day) latest.set(v.scope, v); }
  return latest;
}

/** 照らしていない単位（純関数）。lastChangeOf は台本の最後のコミットの日（YYYY-MM-DD）・分からなければ null */
export function unverifiedOf(units: ReadonlyArray<CountUnit>, verifs: ReadonlyArray<Verif>, lastChangeOf: (script: string) => string | null, todayJst: string): Unverified[] {
  const latest = latestVerifOf(verifs);
  const out: Unverified[] = [];
  for (const u of units) {
    const v = latest.get(u.key) ?? null;
    const lc = u.key.includes("#") ? null : lastChangeOf(u.script);
    const base = { ...u, lastVerified: v?.day ?? null, lastChange: lc };
    if (!v) out.push({ ...base, kind: "never" });
    else if (v.value === 0) out.push({ ...base, kind: "mismatch" });
    else if (lc && lc > v.day) out.push({ ...base, kind: "changed" });
    else if (u.key.includes("#") && daysBetween(v.day, todayJst) > VERIFY_OLD_DAYS) out.push({ ...base, kind: "old" });
  }
  return out;
}

export const UNVERIFIED_JA: Record<UnverifiedKind, string> = { never: "実物1件で一度も照らしていない", mismatch: "最後に照らした時ズレがあった（直していない）", changed: "照らした後に台本が変わった", old: `照らしてから${VERIFY_OLD_DAYS}日を超えた` };

/** 台帳に足す行（純関数）: 一度も照らしていない物は持ち主ごとに1行（台本の名前を並べる）・ズレ／変わった／古い物は単位ごとに1行 */
export function countGapsForLedger(us: ReadonlyArray<Unverified>): Array<{ title: string; owner: string; priority: number; next: string }> {
  const rec = (k: string) => `scripts/check-count-verified.ts --record --unit=${k} --ok（ズレなら --off）`;
  const out: Array<{ title: string; owner: string; priority: number; next: string }> = [];
  const never = new Map<string, Unverified[]>();
  for (const u of us) if (u.kind === "never") never.set(u.owner, [...(never.get(u.owner) ?? []), u]);
  for (const [owner, xs] of never) out.push({ title: `数え方を実物で照らしていない: ${owner} の数えの台本`, owner, priority: 30, next: `check-count-verified（穴の型④）: ${UNVERIFIED_JA.never} ${xs.length}本（${xs.map((x) => x.key.replace(/^scripts\//, "")).join("・").slice(0, 220)}）・1本ずつ、数えが拾った／落とした実物を1件開いて確かめ ${rec("<台本>")} で記録（台帳 #505）` });
  for (const u of us.filter((x) => x.kind !== "never")) out.push({ title: `数え方を実物で照らしていない: ${u.key}`, owner: u.owner, priority: u.kind === "mismatch" ? 10 : 30, next: `check-count-verified（穴の型④）: ${UNVERIFIED_JA[u.kind]}・数 ${u.metrics.slice(0, 5).join("・")}・実物を1件開いて確かめ ${rec(u.key)}（台帳 #505）` });
  return out;
}

// ─── 2026-12-31 統括役（台帳 #2162・5つ目の作り手）: 作った点検が自分で閉じる ───
// 理解の書面（決まり8）:
//   ①形＝合流。作る側（毎朝 countGapsForLedger → addFoundGaps・題の頭で重ねる）と同じ朝の結果で、今朝なら作らない行を閉じる。分かれ道は2つ:
//     持ち主の行（一度も照らしていない・題「…: <持ち主> の数えの台本」）と単位の行（ズレ・変わった・古い・題「…: <単位の鍵>」）
//   ②前提: 入口＝開いた todo の行・7日以上前。出口＝done（今朝は照らし済み・持ち主の一度も照らしていない台本が0本）／dropped（今朝の点検なら作らない＝持ち主の名の読み替え・単位が無い）。
//     例外: 読みが欠けた朝（単位が COUNT_CLOSE_MIN_UNITS 未満・上限で止まった）は閉じない／testing・building の行（人が持つ）は閉じない／
//     台本の最後の変更が分からない単位は done にしない（git が読めないと「照らした後に変わった」が見えず緑に見えるため）
//   ③入れ物: work_items の stage と next_step（前の next_step は下に残す・4点の門 #1601 の字は呼ぶ所＝self-improve で付ける）
//   ④12/31 の本番: 開いた 21本（todo 20・testing 1 #907）のうち、持ち主の名（作業員P・作業員A・作業員L・物件出し）が live-owner の読み替えで統括役になり
//     今朝の点検は #581（統括役の行・一度も照らしていない 158本）に入れている 4本と、14日 quality_daily を書かず土台の表にも無い単位 scripts/work-items.ts の 1本＝dropped 5。
//     残り 16本はまだ穴（照らしの記録は 11/28 が最後・穴は 12/27 の 155 → 12/31 の 173）
export type CountOpenRow = { id: number; title: string; stage: string; created_at: string | null };
export type CountClose = { id: number; stage: "done" | "dropped"; why: string };
/** 単位ごとの照らしの状態（穴でない単位も含む・閉じる手が「照らし済み」と言えるかに使う） */
export type UnitStatus = { key: string; owner: string; lastVerified: string | null; lastChange: string | null };
export const COUNT_TITLE_HEAD = "数え方を実物で照らしていない: ";
export const COUNT_OWNER_TAIL = " の数えの台本";
export const COUNT_CLOSE_MIN_AGE_DAYS = 7;
export const COUNT_CLOSE_MAX = 40;
/** 単位がこれより少ない朝は読みが欠けたとみて閉じない（12/27〜12/31 の単位は 170〜187） */
export const COUNT_CLOSE_MIN_UNITS = 20;
/** 持ち主の行の題の残り（「<持ち主> の数えの台本」・空白の有無は問わない）と、単位の行の鍵の形（台本の道＝「/」か「.」を含む） */
const OWNER_ROW_RE = /^(.+?)\s*の数えの台本$/;
const UNIT_KEY_RE = /[/.]/;
/** 止める: COUNT_LEDGER_CLOSE=off（既定 on） */
export const countCloseOn = (env: Record<string, string | undefined> = process.env) => (env.COUNT_LEDGER_CLOSE ?? "on").trim().toLowerCase() !== "off";

/** 単位ごとの照らしの状態（純関数・unverifiedOf と同じ「最後の記録」と「台本の最後の変更」の決め） */
export function unitStatusOf(units: ReadonlyArray<CountUnit>, verifs: ReadonlyArray<Verif>, lastChangeOf: (script: string) => string | null): UnitStatus[] {
  const latest = latestVerifOf(verifs);
  return units.map((u) => ({ key: u.key, owner: u.owner, lastVerified: latest.get(u.key)?.day ?? null, lastChange: u.key.includes("#") ? null : lastChangeOf(u.script) }));
}

/** 今朝の点検なら作らない開いた行（純関数）。now は checkCountVerified の今朝の結果（status＝全部の単位・unverified＝穴・complete＝読み切れた） */
export function countLedgerClose(open: ReadonlyArray<CountOpenRow>, now: { status: ReadonlyArray<UnitStatus>; unverified: ReadonlyArray<Unverified>; complete: boolean }, nowMs: number, o: { minAgeDays?: number; max?: number } = {}): CountClose[] {
  if (!now.complete || now.status.length < COUNT_CLOSE_MIN_UNITS) return [];
  const minAgeMs = (o.minAgeDays ?? COUNT_CLOSE_MIN_AGE_DAYS) * 86_400_000;
  const gapKeys = new Set(now.unverified.map((u) => u.key));
  const neverOwners = new Set(now.unverified.filter((u) => u.kind === "never").map((u) => u.owner));
  const byKey = new Map(now.status.map((s) => [s.key, s] as const));
  const out: CountClose[] = [];
  for (const r of [...open].sort((a, b) => a.id - b.id)) {
    if (r.stage !== "todo" || !r.title.startsWith(COUNT_TITLE_HEAD)) continue;
    const made = Date.parse(r.created_at ?? "");
    if (!Number.isFinite(made) || nowMs - made < minAgeMs) continue;
    const age = `${Math.floor((nowMs - made) / 86_400_000)}日前の行`;
    const rest = r.title.slice(COUNT_TITLE_HEAD.length).trim();
    const ownerM = OWNER_ROW_RE.exec(rest);
    if (ownerM) {
      const owner = ownerM[1].trim();
      if (!owner || neverOwners.has(owner)) continue;
      const live = currentOwnerOf(owner);
      if (live !== owner && neverOwners.has(live)) out.push({ id: r.id, stage: "dropped", why: `持ち主の名「${owner}」は今の読み替え（live-owner）で「${live}」になり、今朝の点検はこの名の行を作らない・一度も照らしていない台本は「${COUNT_TITLE_HEAD}${live}${COUNT_OWNER_TAIL}」の行に入っている（${age}）` });
      else out.push({ id: r.id, stage: "done", why: `今朝の点検で「${live}」の一度も照らしていない数えの台本が 0本（${age}）` });
      continue;
    }
    if (!UNIT_KEY_RE.test(rest) || gapKeys.has(rest)) continue; // 単位の鍵（台本の道）の形でない題は触らない
    const s = byKey.get(rest);
    if (!s) out.push({ id: r.id, stage: "dropped", why: `今朝の点検に数えの単位「${rest}」が無い（直近14日に quality_daily を書いていない・土台の表の物差しにも無い＝今朝の点検ならこの行を作らない・${age}）` });
    else if (s.lastVerified && (rest.includes("#") || s.lastChange)) out.push({ id: r.id, stage: "done", why: `今朝の点検で「${rest}」は照らし済み（照らした日 ${s.lastVerified}${s.lastChange ? `・台本の最後の変更 ${s.lastChange}` : ""}・${age}）` });
    // 照らしの記録があっても台本の最後の変更が分からない朝（git が読めない）は緑と言えないので残す
  }
  return out.slice(0, o.max ?? COUNT_CLOSE_MAX);
}
