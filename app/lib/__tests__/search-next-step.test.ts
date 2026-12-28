// 次の検索を決める所（search-next-step.ts・SEARCH_NEXT_STEP）の合成の試験（2026-12-27 統括役・竹内さんの決め KB e21c3fdc）。
// 実行: npx tsx app/lib/__tests__/search-next-step.test.ts
// お客様の個人情報は無い（id・時刻・部屋の鍵は作った物）。Cursor の連携指示書 12/27 10:46 の合成の場面のうち、サーバーが決める物を全部見る。
import {
  decideNextSearch, decideWidenEarly, countBounds, countRunsOf, ownedWidenCommands, stepLabel, searchNextStepOn, nextMarkOf,
  SECOND_PREF_MIN_RESULTS, NEXT_WAIT_MAX_MS, NEXT_RETRY_SEC,
  type NextInput, type CycleTarget, type WidenMaterial, type NextSite,
} from "../search-next-step";
import { decideWiden, runDidNotSearch, type AuditLite, type PickupLite, type ChainCommandLite } from "../search-widen-chain";
import { ACTIVE_SEARCH_STATUSES } from "../second-pref-view";
import * as fs from "fs";
import * as path from "path";

let passed = 0, failed = 0;
function t(name: string, ok: boolean, extra?: unknown) {
  if (ok) { passed++; console.log(`  OK  ${name}`); } else { failed++; console.log(`  NG  ${name}${extra !== undefined ? `\n      ${JSON.stringify(extra).slice(0, 900)}` : ""}`); }
}

const NOW = Date.parse("2026-12-27T03:00:00Z");
const iso = (minAgo: number) => new Date(NOW - minAgo * 60_000).toISOString();
const CYCLE = "c0ffee00-0000-4000-8000-000000000001";
const F = "f1f1f1f1-0000-4000-8000-000000000001";
const S = "5e5e5e5e-0000-4000-8000-000000000002";
const BOTH: NextSite[] = ["realpro", "itandi"];

type AuditOpt = { id?: string; site?: NextSite; step: string; min: number; sent?: number | null; keys?: string[]; status?: string; error?: string; cycle?: string; snapshot?: Record<string, unknown> | null; fin?: number | null; mark?: boolean };
let seq = 0;
function audit(o: AuditOpt): AuditLite {
  const failedRun = !!o.error;
  return {
    run_id: o.id ?? `sa_${++seq}`, created_at: iso(o.min), finished_at: o.status === "started" ? null : iso(o.fin ?? o.min - 2), status: o.status ?? "finished",
    site: o.site ?? "realpro", mode: "brain_aix", trigger: "bulk_queue", is_wide: o.step.endsWith("_widen"), pass: null, command_id: CYCLE,
    result: failedRun ? null : o.sent === null ? { read_rows: 4 } : { sent_count: o.sent ?? 0, read_rows: 5, ...(o.keys ? { sent_room_keys: o.keys } : {}) },
    customer_snapshot: o.snapshot === undefined ? { rent_max: 80000 } : o.snapshot,
    intended: o.mark === false ? { rp_update_days: null } : { rp_update_days: null, next_step: o.step, next_cycle: o.cycle ?? CYCLE },
    ext_version: "2.8.400", error: o.error ?? null, error_kind: null,
  };
}
function rows(n: number, pass: number, o: { site?: NextSite; min: number; group?: string | null; mode?: "pinpoint" | "widen" }): PickupLite[] {
  return Array.from({ length: n }, (_, i) => ({
    id: 5000 + (++seq) * 10 + i, created_at: iso(o.min), site: o.site ?? "realpro", verdict: i < pass ? "pass" : "drop",
    search_mode: o.mode ?? "pinpoint", complete_group_id: o.group === undefined ? "g1" : o.group,
  }));
}
/** 広げての材料（新規＝firstProposalAt null・送った後＝20日前に初めて届けた） */
function mat(audits: AuditLite[], pk: PickupLite[] = [], o: { additional?: boolean; commands?: ChainCommandLite[]; originWidenChain?: boolean | null; cumulative?: boolean } = {}): WidenMaterial {
  return {
    audits, rows: pk, commands: o.commands ?? [], firstProposalAt: o.additional ? iso(60 * 24 * 20) : null,
    cumulative: o.cumulative ?? true, watchBlocked: [], originWidenChain: o.originWidenChain ?? null, originState: null,
  };
}
function target(id: string, cycleAudits: AuditLite[], widen: Partial<Record<NextSite, WidenMaterial>> = {}): CycleTarget {
  return { id, cycleAudits, widen };
}
function inp(o: Partial<NextInput>): NextInput {
  return {
    mode: "auto", cycle: CYCLE, nowMs: NOW, sites: BOTH, first: null, second: null, hasSecond: false, activeStatuses: ACTIVE_SEARCH_STATUSES, ...o,
  };
}
/** 材料を「全部のサイトで」その対象の点検から作る（呼ぶ側の loadWidenInput の代わり） */
function withMat(tg: CycleTarget, pk: PickupLite[] = [], o: Parameters<typeof mat>[2] = {}): CycleTarget {
  const w: Partial<Record<NextSite, WidenMaterial>> = {};
  for (const s of BOTH) w[s] = mat([...tg.cycleAudits], pk, o);
  return { ...tg, widen: w };
}
const second = (tg: CycleTarget, hold: string | null = null, status: string | null = "hot") => ({ ...tg, hold, status });

console.log("■ スイッチ・数の決まり");
t("スイッチは既定 off（env が無い時）・on で入る", searchNextStepOn({}) === false && searchNextStepOn({ SEARCH_NEXT_STEP: "on" }) === true && searchNextStepOn({ SEARCH_NEXT_STEP: "off" }) === false);
t("第二希望へ進む線は5件（拡張の minResults と同じ）・判定待ちは10分", SECOND_PREF_MIN_RESULTS === 5 && NEXT_WAIT_MAX_MS === 10 * 60_000);
t("表の言葉: 第二希望の無い人は「第一希望」と書かない", stepLabel("first", "narrow", false) === "絞り込み検索" && stepLabel("first", "widen", true) === "第一希望の広げて検索" && stepLabel("second", "narrow", true) === "第二希望の絞り込み検索");
t("点検の印を読む", nextMarkOf(audit({ step: "first_narrow", min: 1 })).step === "first_narrow" && nextMarkOf(audit({ step: "first_narrow", min: 1, mark: false })).step === null);

console.log("■ 場面1 第一希望だけの人（自動）");
{
  const r0 = decideNextSearch(inp({ first: target(F, []) }));
  t("何もしていない → 第一希望の絞り込み（両サイト）・点検に書く印", r0.step === "first_narrow" && r0.sites.join() === "realpro,itandi" && r0.target_id === F && r0.write?.next_step === "first_narrow" && r0.write?.next_cycle === CYCLE, r0);
  t("表: つぎ：絞り込み検索（第一希望と書かない）", r0.next_label === "つぎ：絞り込み検索", r0.next_label);
  const narrow = [audit({ site: "realpro", step: "first_narrow", min: 6, sent: 0 }), audit({ site: "itandi", step: "first_narrow", min: 4, sent: 0 })];
  const r1 = decideNextSearch(inp({ first: withMat(target(F, narrow)) }));
  t("新規で絞り込みが0件 → 第一希望の広げて（両サイト・AD 順・5ページ）", r1.step === "first_widen" && r1.sites.join() === "realpro,itandi" && r1.is_wide && r1.widen_by_site.realpro?.sort === "ad" && r1.widen_by_site.realpro?.max_pages === 5 && r1.widen_by_site.itandi?.is_wide === true, r1);
  t("表: いま：絞り込み検索完了／つぎ：広げて検索", r1.now_label === "いま：絞り込み検索完了" && r1.next_label === "つぎ：広げて検索", [r1.now_label, r1.next_label]);
  t("広げての update_days_plan は広げての命令と同じ形（その人の id）", !!r1.widen_by_site.realpro?.update_days_plan.by_customer[F] && r1.widen_by_site.realpro?.update_days_plan.v === 1);
  const widen = [audit({ site: "realpro", step: "first_widen", min: 2, sent: 2, keys: ["a|101", "b|202"] }), audit({ site: "itandi", step: "first_widen", min: 1, sent: 1, keys: ["c|303"] })];
  const r2 = decideNextSearch(inp({ first: withMat(target(F, [...narrow, ...widen])) }));
  t("広げての後 → 済み（第二希望は無い）・次のお客さん", r2.step === "done" && r2.reason_code === "first_done" && r2.next_label === "つぎ：次のお客さん" && r2.now_label === "いま：広げて検索完了", r2);
}

console.log("■ 場面2 第一希望＋第二希望（自動）＝ 第一の絞り込み → 第一の広げて → 第二の絞り込み → 第二の広げて → 次のお客さん");
{
  const fNarrow = [audit({ site: "realpro", step: "first_narrow", min: 30, sent: 1, keys: ["a|101"] }), audit({ site: "itandi", step: "first_narrow", min: 28, sent: 1, keys: ["b|202"] })];
  const fRows = [...rows(1, 1, { site: "realpro", min: 29 }), ...rows(1, 0, { site: "itandi", min: 27 })];
  const r1 = decideNextSearch(inp({ first: withMat(target(F, fNarrow), fRows), second: second(target(S, [])), hasSecond: true }));
  t("第一希望が5件未満でも、先に第一希望の広げて（第二希望より先・竹内さん 12/27）", r1.step === "first_widen" && r1.target_id === F && r1.sites.join() === "realpro,itandi", r1);
  t("表: いま：第一希望の絞り込み検索完了／つぎ：第一希望の広げて検索（第二希望・次のお客さんは出さない）", r1.now_label === "いま：第一希望の絞り込み検索完了" && r1.next_label === "つぎ：第一希望の広げて検索", [r1.now_label, r1.next_label]);
  const fWiden = [audit({ site: "realpro", step: "first_widen", min: 20, sent: 2, keys: ["a|101", "c|303"] }), audit({ site: "itandi", step: "first_widen", min: 18, sent: 0, keys: [] })];
  const r2 = decideNextSearch(inp({ first: withMat(target(F, [...fNarrow, ...fWiden]), fRows), second: second(target(S, [])), hasSecond: true }));
  t("第一希望の絞り込み＋広げて（同じ部屋は1つ）が3件 → 第二希望の絞り込み（第二希望の id）", r2.step === "second_narrow" && r2.target_id === S && r2.write?.next_step === "second_narrow" && r2.counts.first?.lower === 3 && r2.counts.first?.exact === true, r2);
  t("表: いま：第一希望の広げて検索完了／つぎ：第二希望の絞り込み検索", r2.now_label === "いま：第一希望の広げて検索完了" && r2.next_label === "つぎ：第二希望の絞り込み検索", [r2.now_label, r2.next_label]);
  const sNarrow = [audit({ site: "realpro", step: "second_narrow", min: 10, sent: 0 }), audit({ site: "itandi", step: "second_narrow", min: 9, sent: 0 })];
  const r3 = decideNextSearch(inp({ first: withMat(target(F, [...fNarrow, ...fWiden]), fRows), second: second(withMat(target(S, sNarrow))), hasSecond: true }));
  t("第二希望も同じ決まりで広げる（新規・0件）→ 第二希望の広げて", r3.step === "second_widen" && r3.target_id === S && r3.sites.join() === "realpro,itandi" && r3.next_label === "つぎ：第二希望の広げて検索", r3);
  const sWiden = [audit({ site: "realpro", step: "second_widen", min: 3, sent: 1, keys: ["x|1"] }), audit({ site: "itandi", step: "second_widen", min: 2, sent: 0, keys: [] })];
  const r4 = decideNextSearch(inp({ first: withMat(target(F, [...fNarrow, ...fWiden]), fRows), second: second(withMat(target(S, [...sNarrow, ...sWiden]))), hasSecond: true }));
  t("第二希望の広げての後 → 済み・次のお客さん（合流）", r4.step === "done" && r4.reason_code === "second_done" && r4.next_label === "つぎ：次のお客さん" && r4.now_label === "いま：第二希望の広げて検索完了", r4);
  // 同じ状態で何度聞いても同じ答え（リセットの後にもう一度聞いても繰り返さない）
  const again = decideNextSearch(inp({ first: withMat(target(F, [...fNarrow, ...fWiden]), fRows), second: second(target(S, [])), hasSecond: true }));
  t("場面15 同じ状態でもう一度聞いても同じ手（第一希望の広げてを繰り返さない）", again.step === r2.step && again.target_id === r2.target_id && JSON.stringify(again.sites) === JSON.stringify(r2.sites));
}

console.log("■ 場面3・4 AIX（選択）＝選んだ項目だけ・第二希望を足さない");
{
  const fDone = [audit({ site: "realpro", step: "first_narrow", min: 10, sent: 1 }), audit({ site: "itandi", step: "first_narrow", min: 8, sent: 0 }),
    audit({ site: "realpro", step: "first_widen", min: 5, sent: 0 }), audit({ site: "itandi", step: "first_widen", min: 3, sent: 0 })];
  const rs1 = decideNextSearch(inp({ mode: "select", current: "first", first: withMat(target(F, fDone)), second: second(target(S, [])), hasSecond: true }));
  t("選択で第一希望だけ: 第一希望が1件でも第二希望へ進まない（済み）", rs1.step === "done" && rs1.reason_code === "first_done", rs1);
  const rs2 = decideNextSearch(inp({ mode: "select", current: "second", first: null, second: second(target(S, [])), hasSecond: true }));
  t("選択で第二希望だけ: 第二希望の絞り込み（第一希望は出さない）", rs2.step === "second_narrow" && rs2.target_id === S, rs2);
  const sN = [audit({ site: "realpro", step: "second_narrow", min: 6, sent: 9 }), audit({ site: "itandi", step: "second_narrow", min: 5, sent: 0 })];
  // 竹内さん 12/27（KB e31fe3b1）「広げて押してから検索するからね、選択の方は」: 選択は自動で広げない・押したモードの1手だけ
  const rs3 = decideNextSearch(inp({ mode: "select", current: "second", second: second(withMat(target(S, sN), rows(9, 9, { site: "realpro", min: 6 }))), hasSecond: true }));
  t("選択でピンポイント（既定）: 通す9件で10件未満・itandi 0件でも広げない → 済み（自動で広げない）", rs3.step === "done" && rs3.reason_code === "second_done" && rs3.reason.includes("select_no_auto_widen") && rs3.now_label === "いま：第二希望の絞り込み検索完了", rs3);
  const rs3m = decideNextSearch(inp({ mode: "select", current: "second", press: "pinpoint", second: second(target(S, sN)), hasSecond: true }));
  t("選択でピンポイント: 広げるかの材料を読まない（need 0・材料が無くても済み）", rs3m.step === "done" && rs3m.need.length === 0, rs3m);
  const rs4 = decideNextSearch(inp({ mode: "select", current: "second", press: "wide", second: second(target(S, [])), hasSecond: true }));
  t("選択で「広げて」を押した: 絞り込みを先に足さず、その項目の広げてだけ（両サイト・印は second_widen）",
    rs4.step === "second_widen" && rs4.is_wide === true && rs4.target_id === S && rs4.sites.join() === "realpro,itandi" && rs4.write?.next_step === "second_widen" && rs4.next_label === "つぎ：第二希望の広げて検索", rs4);
  t("選択で「広げて」を押した: 広げ方は押した「広げて」のまま（widen_by_site は空＝サーバーは条件を足さない）・材料を読まない", Object.keys(rs4.widen_by_site).length === 0 && rs4.need.length === 0, rs4.widen_by_site);
  const sWr = [audit({ site: "realpro", step: "second_widen", min: 2, status: "started" })];
  const rs4w = decideNextSearch(inp({ mode: "select", current: "second", press: "wide", second: second(target(S, sWr)), hasSecond: true }));
  t("選択で「広げて」: 広げての検索中 → その終わりを待つ（widen_running）", rs4w.step === "wait" && rs4w.reason_code === "widen_running" && rs4w.sites.join() === "realpro", rs4w);
  const sWd = [audit({ site: "realpro", step: "second_widen", min: 8, sent: 2, keys: ["x|1", "y|2"] }), audit({ site: "itandi", step: "second_widen", min: 7, sent: 0, keys: [] })];
  const rs4d = decideNextSearch(inp({ mode: "select", current: "second", press: "wide", second: second(target(S, sWd)), hasSecond: true }));
  t("選択で「広げて」: 広げてが済んだ → 済み（もう一度広げない・絞り込みも足さない）", rs4d.step === "done" && rs4d.reason_code === "second_done" && rs4d.now_label === "いま：第二希望の広げて検索完了" && rs4d.counts.second?.lower === 2, rs4d);
  const rs4f = decideNextSearch(inp({ mode: "select", current: "first", press: "wide", first: target(F, []), second: second(target(S, [])), hasSecond: true }));
  t("選択で第一希望に「広げて」: 第一希望の広げてだけ（第二希望は足さない）", rs4f.step === "first_widen" && rs4f.target_id === F && rs4f.is_wide === true, rs4f);
  const ra = decideNextSearch(inp({ press: "wide", first: target(F, []), second: second(target(S, [])), hasSecond: true }));
  t("自動は press を見ない（押したモードに関わらず第一希望の絞り込みから・KB a6670b45）", ra.step === "first_narrow" && ra.target_id === F, ra);
  const rs5 = decideNextSearch(inp({ mode: "select", current: "second", second: null, hasSecond: false }));
  t("場面5 選んだ項目の行が無い → hold（探さない・要確認）", rs5.step === "hold" && rs5.needs_check.includes("second_missing"), rs5);
}

console.log("■ 場面6〜8 絞り込みで足りる／広げてで足りる／広げても足りない");
{
  const n = [audit({ site: "realpro", step: "first_narrow", min: 20, sent: 12 })];
  const pk = rows(12, 11, { site: "realpro", min: 19 });
  const r6 = decideNextSearch(inp({ sites: ["realpro"], first: withMat(target(F, n), pk), second: second(target(S, [])), hasSecond: true }));
  t("場面6 新規で通す11件（10件以上）＝広げない・送れる12件（5件以上）＝第二希望へ進まない", r6.step === "done" && r6.reason_code === "first_enough" && r6.counts.first?.lower === 12, r6);
  const n7 = [audit({ site: "realpro", step: "first_narrow", min: 20, sent: 2, keys: ["a|1", "b|2"] }), audit({ site: "realpro", step: "first_widen", min: 10, sent: 4, keys: ["c|3", "d|4", "e|5", "f|6"] })];
  const r7 = decideNextSearch(inp({ sites: ["realpro"], first: withMat(target(F, n7), rows(2, 2, { site: "realpro", min: 19 })), second: second(target(S, [])), hasSecond: true }));
  t("場面7 広げてで合わせて6件 → 第二希望へ進まない", r7.step === "done" && r7.reason_code === "first_enough" && r7.counts.first?.lower === 6, r7);
  const n8 = [audit({ site: "realpro", step: "first_narrow", min: 20, sent: 1, keys: ["a|1"] }), audit({ site: "realpro", step: "first_widen", min: 10, sent: 2, keys: ["b|2", "c|3"] })];
  const r8 = decideNextSearch(inp({ sites: ["realpro"], first: withMat(target(F, n8), rows(1, 1, { site: "realpro", min: 19 })), second: second(target(S, [])), hasSecond: true }));
  t("場面8 広げても3件 → 第二希望の絞り込み", r8.step === "second_narrow" && r8.counts.first?.upper === 3, r8);
}

console.log("■ 場面10 第二希望の保留・止まっている状態");
{
  const fd = [audit({ site: "realpro", step: "first_narrow", min: 20, sent: 0 }), audit({ site: "realpro", step: "first_widen", min: 10, sent: 0 })];
  const r1 = decideNextSearch(inp({ sites: ["realpro"], first: withMat(target(F, fd)), second: second(target(S, []), "area_unreadable"), hasSecond: true }));
  t("自動: 第二希望が止めてある（読めない場所）→ 探さない・次のお客さん・要確認", r1.step === "done" && r1.reason_code === "second_hold" && r1.needs_check.some((x) => x.startsWith("second_hold")), r1);
  const r2 = decideNextSearch(inp({ sites: ["realpro"], first: withMat(target(F, fd)), second: second(target(S, []), null, "applied"), hasSecond: true }));
  t("自動: 第一希望が申込（第二希望の状態も止まる）→ 第二希望を探さない", r2.step === "done" && r2.reason_code === "second_inactive", r2);
  const r3 = decideNextSearch(inp({ mode: "select", current: "second", second: second(target(S, []), "area_unreadable"), hasSecond: true }));
  t("選択: 止めてある第二希望を選んでも探さない（hold）", r3.step === "hold" && r3.reason_code === "second_hold", r3);
}

console.log("■ 場面11 取得失敗・件数不明は0件と数えない");
{
  const nf = [audit({ site: "realpro", step: "first_narrow", min: 20, error: "fill-done timeout" }), audit({ site: "itandi", step: "first_narrow", min: 18, sent: 2, keys: ["a|1", "b|2"] }),
    audit({ site: "itandi", step: "first_widen", min: 10, sent: 0, keys: [] })];
  const r1 = decideNextSearch(inp({ first: withMat(target(F, nf), rows(2, 0, { site: "itandi", min: 17 })), second: second(target(S, [])), hasSecond: true }));
  t("リアプロの絞り込みが失敗 → リアプロは広げない（pinpoint_failed）・数が分からない＝第二希望へ進まない・要確認", r1.step === "done" && r1.reason_code === "first_count_unknown" && r1.needs_check.some((x) => x.includes("realpro_narrow_failed")), r1);
  const nf2 = [audit({ site: "realpro", step: "first_narrow", min: 20, error: "fill-done timeout" }), audit({ site: "itandi", step: "first_narrow", min: 18, sent: 6, keys: ["a|1", "b|2", "c|3", "d|4", "e|5", "f|6"] })];
  const r2 = decideNextSearch(inp({ first: withMat(target(F, nf2), rows(6, 1, { site: "itandi", min: 17 }), { additional: true }), second: second(target(S, [])), hasSecond: true }));
  t("失敗があっても分かっている数が5件以上 → 第二希望へ進まない（足りている）", r2.step === "done" && r2.reason_code === "first_enough", r2);
  const nu = [audit({ site: "realpro", step: "first_narrow", min: 20, sent: null }), audit({ site: "realpro", step: "first_widen", min: 10, sent: 0, keys: [] })];
  const r3 = decideNextSearch(inp({ sites: ["realpro"], first: withMat(target(F, nu), [], { additional: true }), second: second(target(S, [])), hasSecond: true }));
  t("送れる数が分からない回 → 第二希望へ進まない（要確認）", r3.step === "done" && r3.reason_code === "first_count_unknown", r3);
}

console.log("■ 場面12・13 リアプロ＋itandi の合算・同じ部屋を二重に数えない");
{
  const add = { additional: true };
  const two = [audit({ site: "realpro", step: "first_narrow", min: 20, sent: 2, keys: ["a|1", "b|2"] }), audit({ site: "itandi", step: "first_narrow", min: 18, sent: 2, keys: ["c|3", "d|4"] })];
  const pk = [...rows(2, 1, { site: "realpro", min: 19 }), ...rows(2, 1, { site: "itandi", min: 17 })];
  const r1 = decideNextSearch(inp({ first: withMat(target(F, two), pk, add), second: second(target(S, [])), hasSecond: true }));
  t("送った後で通す1件ずつ（広げない）・2サイトで合わせて4件 → 第二希望の絞り込み", r1.step === "second_narrow" && r1.counts.first?.lower === 4 && r1.counts.first?.exact === true, r1);
  const five = [audit({ site: "realpro", step: "first_narrow", min: 20, sent: 3, keys: ["a|1", "b|2", "e|5"] }), audit({ site: "itandi", step: "first_narrow", min: 18, sent: 2, keys: ["c|3", "d|4"] })];
  const r2 = decideNextSearch(inp({ first: withMat(target(F, five), pk, add), second: second(target(S, [])), hasSecond: true }));
  t("2サイトで合わせて5件 → 第二希望へ進まない", r2.step === "done" && r2.reason_code === "first_enough", r2);
  const dupSite = [audit({ site: "realpro", step: "first_narrow", min: 20, sent: 3, keys: ["a|1", "b|2", "c|3"] }), audit({ site: "itandi", step: "first_narrow", min: 18, sent: 2, keys: ["c|3", "d|4"] })];
  const r3 = decideNextSearch(inp({ first: withMat(target(F, dupSite), pk, add), second: second(target(S, [])), hasSecond: true }));
  t("リアプロと itandi に同じ部屋（c|3）→ 1つに数えて4件 → 第二希望へ", r3.step === "second_narrow" && r3.counts.first?.lower === 4, r3);
  // 絞り込みで拾った部屋を広げてでもう一度拾う（送付済みの除外は merge-pdfs の記録の後）
  const b1 = countBounds(countRunsOf([audit({ site: "realpro", step: "first_narrow", min: 20, sent: 3, keys: ["a|1", "b|2", "c|3"] }), audit({ site: "realpro", step: "first_widen", min: 10, sent: 3, keys: ["a|1", "b|2", "d|4"] })], "first", NOW));
  t("場面13 絞り込み3件＋広げて3件（2件は同じ部屋）＝4件（6件と数えない）", b1.lower === 4 && b1.upper === 4 && b1.exact, b1);
  const b2 = countBounds(countRunsOf([audit({ site: "realpro", step: "first_narrow", min: 20, sent: 3 }), audit({ site: "realpro", step: "first_widen", min: 10, sent: 3 })], "first", NOW));
  t("鍵の無い古い拡張: 3〜6件（分からない）", b2.lower === 3 && b2.upper === 6 && !b2.exact, b2);
  const nk = [audit({ site: "realpro", step: "first_narrow", min: 20, sent: 3 }), audit({ site: "realpro", step: "first_widen", min: 10, sent: 3 })];
  const r4 = decideNextSearch(inp({ sites: ["realpro"], first: withMat(target(F, nk), rows(3, 1, { site: "realpro", min: 19 }), add), second: second(target(S, [])), hasSecond: true }));
  t("鍵が無く 3〜6件で5件をまたぐ → 0件と数えず第二希望へ進まない（要確認）", r4.step === "done" && r4.reason_code === "first_count_unknown" && r4.needs_check.includes("first_count_ambiguous"), r4);
  const b3 = countBounds(countRunsOf([audit({ site: "realpro", step: "first_narrow", min: 20, sent: 1 }), audit({ site: "realpro", step: "first_widen", min: 10, sent: 2 })], "first", NOW));
  t("鍵が無くても上の線が5件未満（1〜3件）なら決められる", b3.lower === 2 && b3.upper === 3, b3);
}

console.log("■ 場面14 複数の PC・別の命令の広げてを積まない");
{
  const marked = [audit({ site: "realpro", step: "first_narrow", min: 20, sent: 0 })];
  const base = { site: "realpro", audits: marked, rows: [] as PickupLite[], commands: [] as ChainCommandLite[], nowMs: NOW, firstProposalAt: null as string | null };
  t("スイッチ on の間の今までの3つの呼び手（mayDecideOwnedRuns=false）: 印の付いた回は積まない", decideWiden({ ...base, mayDecideOwnedRuns: false }).reason === "next_step_owned");
  t("スイッチ off（undefined）: 今まで通り広げる（拡張を戻しても抜けない）", decideWiden(base).action === "widen");
  const unmarked = [audit({ site: "realpro", step: "first_narrow", min: 20, sent: 0, mark: false })];
  t("印の無い回（古い拡張・別の PC）は on の間も今まで通り広げる", decideWiden({ ...base, audits: unmarked, mayDecideOwnedRuns: false }).action === "widen");
  // この回を回している命令（web_brain の一括）は「積まれている」に数えない
  const running: ChainCommandLite = { id: CYCLE, created_at: iso(40), status: "running", sites: ["realnetpro", "itandi"], customer_ids: [F], payload: { source: "web_brain", is_wide: false } };
  const tg = { ...target(F, marked), widen: { realpro: mat(marked, [], { commands: [running] }) } };
  const rq = decideNextSearch(inp({ sites: ["realpro"], first: tg, commandId: CYCLE }));
  t("この回の命令が running でも、その命令は除いて広げるか決める", rq.step === "first_widen", rq);
  const rq2 = decideNextSearch(inp({ sites: ["realpro"], first: tg, commandId: null }));
  t("（対照）命令を除かないと queued で広げない＝除く口が要る", rq2.step === "done", rq2.reason);
  // 別の回のまとまりで別の PC が同じお客様×サイトを広げている最中 → 二重に広げない
  const otherWiden = audit({ site: "realpro", step: "first_widen", min: 3, status: "started", cycle: "other-cycle-0001" });
  const tg3 = { ...target(F, marked), widen: { realpro: mat([...marked, otherWiden]) } };
  const r3 = decideNextSearch(inp({ sites: ["realpro"], first: tg3 }));
  t("別の回の広げてが走っている → この回では広げない（二重にしない）", r3.step === "done", r3);
}

console.log("■ 場面16 止まって再開・同じ手を繰り返さない");
{
  const half = [audit({ site: "realpro", step: "first_narrow", min: 20, sent: 0 })];
  const r1 = decideNextSearch(inp({ first: withMat(target(F, half)) }));
  t("リアプロだけ済んで止まった → itandi の絞り込みから再開", r1.step === "first_narrow" && r1.sites.join() === "itandi", r1);
  const stale = [audit({ site: "realpro", step: "first_narrow", min: 40, status: "started", sent: undefined }), audit({ site: "itandi", step: "first_narrow", min: 30, sent: 0 })];
  stale[0].result = null;
  const r2 = decideNextSearch(inp({ first: withMat(target(F, stale)) }));
  t("15分を過ぎて閉じない回は失敗として済み（繰り返さない）・そのサイトは広げない", r2.step === "first_widen" && r2.sites.join() === "itandi", r2);
  const running = [audit({ site: "realpro", step: "first_narrow", min: 2, status: "started" }), audit({ site: "itandi", step: "first_narrow", min: 30, sent: 0 })];
  running[0].result = null;
  const r3 = decideNextSearch(inp({ first: withMat(target(F, running)) }));
  t("検索中の回がある → 待つ（いま：絞り込み検索中）", r3.step === "wait" && r3.reason_code === "narrow_running" && r3.now_label === "いま：絞り込み検索中" && (r3.retry_after_sec ?? 0) > 0, r3);
  const wr = [audit({ site: "realpro", step: "first_narrow", min: 30, sent: 0 }), audit({ site: "realpro", step: "first_widen", min: 2, status: "started" })];
  wr[1].result = null;
  const r4 = decideNextSearch(inp({ sites: ["realpro"], first: withMat(target(F, wr)) }));
  t("広げて検索中 → 待つ（広げてをもう一度出さない）", r4.step === "wait" && r4.reason_code === "widen_running" && r4.now_label === "いま：広げて検索中", r4);
}

console.log("■ 場面17 別の回のまとまり・次のお客さんに第二希望を混ぜない");
{
  const other = [audit({ site: "realpro", step: "first_narrow", min: 20, sent: 0, cycle: "other-cycle-0001" }), audit({ site: "itandi", step: "first_narrow", min: 18, sent: 0, cycle: "other-cycle-0001" })];
  const r1 = decideNextSearch(inp({ first: withMat(target(F, other)) }));
  t("別の回（別の命令）の点検は数えない → この回は第一希望の絞り込みから", r1.step === "first_narrow" && r1.sites.join() === "realpro,itandi", r1);
  const sOther = [audit({ site: "realpro", step: "second_narrow", min: 15, sent: 0, cycle: "other-cycle-0001" })];
  const fd = [audit({ site: "realpro", step: "first_narrow", min: 20, sent: 0 }), audit({ site: "realpro", step: "first_widen", min: 10, sent: 0 })];
  const r2 = decideNextSearch(inp({ sites: ["realpro"], first: withMat(target(F, fd)), second: second(target(S, sOther)), hasSecond: true }));
  t("第二希望の別の回の点検も数えない → この回の第二希望の絞り込み", r2.step === "second_narrow" && r2.target_id === S, r2);
  t("済みの答えは target_id を持たない（次のお客さんへ）", decideNextSearch(inp({ first: withMat(target(F, [audit({ site: "realpro", step: "first_narrow", min: 20, sent: 12 }), audit({ site: "itandi", step: "first_narrow", min: 18, sent: 12 })]), [...rows(12, 12, { site: "realpro", min: 19 }), ...rows(12, 12, { site: "itandi", min: 17 })]) })).target_id === null);
}

console.log("■ 場面19 結果を正しい id に結ぶ");
{
  const fd = [audit({ site: "realpro", step: "first_narrow", min: 20, sent: 0 }), audit({ site: "realpro", step: "first_widen", min: 10, sent: 0 })];
  const r = decideNextSearch(inp({ sites: ["realpro"], first: withMat(target(F, fd)), second: second(target(S, [])), hasSecond: true }));
  t("第二希望の手は第二希望の行の id・印は同じ回のまとまり", r.target_id === S && r.side === "second" && r.write?.next_cycle === CYCLE && r.write?.next_step === "second_narrow", r);
}

console.log("■ 判定待ちを早く決める（decideWidenEarly）・待ちの上限");
{
  const n = [audit({ site: "realpro", step: "first_narrow", min: 4, sent: 3, fin: 3 })];
  const d1 = decideWiden({ site: "realpro", audits: n, rows: [], commands: [], nowMs: NOW, firstProposalAt: null, mayDecideOwnedRuns: true });
  const e1 = decideWidenEarly({ site: "realpro", audits: n, rows: [], commands: [], nowMs: NOW, firstProposalAt: null, mayDecideOwnedRuns: true });
  t("新規で送れる3件・行がまだ → 今までは待つ（rows_coming）", d1.action === "wait" && d1.reason === "rows_coming", d1);
  t("早く決める: 3件全部通しても10件に届かない → 今広げる（early）", e1.action === "widen" && e1.reason.startsWith("early:") && !!e1.early && e1.early.pending === 3, e1);
  const n12 = [audit({ site: "realpro", step: "first_narrow", min: 4, sent: 12, fin: 3 })];
  const e2 = decideWidenEarly({ site: "realpro", audits: n12, rows: rows(12, 0, { site: "realpro", min: 3, group: null }), commands: [], nowMs: NOW, firstProposalAt: null });
  t("新規で送れる12件・判定前 → 全部通すと足りる・全部外すと広げる＝待つ", e2.action === "wait" && e2.reason === "not_complete", e2);
  const e3 = decideWidenEarly({ site: "realpro", audits: n12, rows: [...rows(5, 0, { site: "realpro", min: 3 }), ...rows(7, 0, { site: "realpro", min: 3, group: null })], commands: [], nowMs: NOW, firstProposalAt: null });
  t("判定済み5件が外す・残り7件を全部通しても10件に届かない → 今広げる", e3.action === "widen" && e3.action === "widen" && e3.chain.pass_count === 0, e3);
  const nUnknown = [audit({ site: "realpro", step: "first_narrow", min: 4, sent: null, fin: 3 })];
  const e4 = decideWidenEarly({ site: "realpro", audits: nUnknown, rows: [], commands: [], nowMs: NOW, firstProposalAt: null });
  t("送れる数が分からない回 → 早く決めない（待つ）", e4.action === "wait", e4);
  // 待ちの上限
  const tg = withMat(target(F, n12), rows(12, 0, { site: "realpro", min: 3, group: null }));
  const w1 = decideNextSearch(inp({ sites: ["realpro"], first: tg, second: second(target(S, [])), hasSecond: true }));
  t("判定待ち（10分の内）→ wait・つぎ：判定待ち（第一希望の広げて検索をするか）", w1.step === "wait" && w1.reason_code === "judging" && w1.next_label === "つぎ：判定待ち（第一希望の広げて検索をするか）" && (w1.retry_after_sec ?? 99) <= NEXT_RETRY_SEC && (w1.wait_left_sec ?? 0) > 0, w1);
  const late = [audit({ site: "realpro", step: "first_narrow", min: 16, sent: 12, fin: 14 })];
  const w2 = decideNextSearch(inp({ sites: ["realpro"], first: withMat(target(F, late), rows(12, 0, { site: "realpro", min: 15, group: null })), second: second(target(S, [])), hasSecond: true }));
  t("判定待ちが10分を過ぎた → その広げては飛ばす（要確認）・送れる12件＝第二希望へ進まない", w2.step === "done" && w2.reason_code === "first_enough" && w2.needs_check.some((x) => x.includes("判定待ち")), w2);
  // 決まったサイトから先に広げる（判定待ちのサイトはその間に判定が進む）
  const mix = [audit({ site: "realpro", step: "first_narrow", min: 4, sent: 12, fin: 3 }), audit({ site: "itandi", step: "first_narrow", min: 4, sent: 0, fin: 3 })];
  const w3 = decideNextSearch(inp({ first: withMat(target(F, mix), rows(12, 0, { site: "realpro", min: 3, group: null })) }));
  t("リアプロは判定待ち・itandi は広げる → itandi の広げてを先に", w3.step === "first_widen" && w3.sites.join() === "itandi" && w3.reason.includes("判定待ち realpro"), w3);
}

console.log("■ 命令の無い広げても「1回だけ・7日に1回」に数える");
{
  // 送った後の人: 直近3日でピンポイント4回・通す0件・48時間以上 → 今までなら累計の線で広げる
  const sessions = [60 * 70, 60 * 50, 60 * 30, 20].map((m, i) => audit({ site: "realpro", step: "first_narrow", min: m, sent: 0, cycle: i === 3 ? CYCLE : `old-cycle-${i}` }));
  const cur = sessions.filter((a) => nextMarkOf(a).cycle === CYCLE);
  const r1 = decideNextSearch(inp({ sites: ["realpro"], first: { ...target(F, cur), widen: { realpro: mat(sessions, [], { additional: true }) } } }));
  t("（対照）送った後・累計の線を満たす → 広げる", r1.step === "first_widen" && r1.widen_by_site.realpro?.chain.kind === "additional" && r1.widen_by_site.realpro?.sort === "updated", r1);
  const prevWiden = audit({ site: "realpro", step: "first_widen", min: 60 * 48, sent: 0, cycle: "old-cycle-1" });
  const r2 = decideNextSearch(inp({ sites: ["realpro"], first: { ...target(F, cur), widen: { realpro: mat([...sessions, prevWiden], [], { additional: true }) } } }));
  t("2日前に命令の無い広げてをした → 7日に1回の線で広げない", r2.step === "done" && r2.reason.includes("widened_within_7d") === false && r2.reason_code === "first_done", r2);
  const oc = ownedWidenCommands([prevWiden, ...sessions]);
  t("広げての回だけ命令の形に（サイトはコマンドの呼び名）", oc.length === 1 && oc[0].sites?.[0] === "realnetpro" && !!oc[0].payload?.chain, oc);
  const p2 = decideWiden({ site: "realpro", audits: [...sessions, prevWiden], rows: [], commands: oc, nowMs: NOW, firstProposalAt: iso(60 * 24 * 20), cumulative: true, mayDecideOwnedRuns: true });
  t("decideWiden の答え: cumulative_not_yet:widened_within_7d", p2.action === "skip" && p2.reason === "cumulative_not_yet:widened_within_7d", p2);
}

console.log("■ 午後の便（計画の widen_chain=false）・レインズだけ");
{
  const n = [audit({ site: "realpro", step: "first_narrow", min: 20, sent: 0 })];
  const r1 = decideNextSearch(inp({ sites: ["realpro"], first: { ...target(F, n), widen: { realpro: mat(n, [], { originWidenChain: false }) } }, second: second(target(S, [])), hasSecond: true }));
  t("午後の便は広げない → 第一希望は絞り込みだけで 0件 → 第二希望の絞り込み", r1.step === "second_narrow", r1);
  const r2 = decideNextSearch(inp({ sites: [], first: target(F, []) }));
  t("物件の届くサイトが無い回（レインズだけ）→ 済み", r2.step === "done" && r2.reason_code === "no_delivery_site", r2);
}

console.log("■ 材料が要る時は呼ぶ側に読ませる");
{
  const n = [audit({ site: "realpro", step: "first_narrow", min: 20, sent: 0 }), audit({ site: "itandi", step: "first_narrow", min: 18, sent: 0 })];
  const r = decideNextSearch(inp({ first: target(F, n) }));
  t("広げての材料が無い → wait・need に（第一希望×両サイト）", r.step === "wait" && r.reason_code === "material_missing" && r.need.length === 2 && r.need.every((x) => x.side === "first"), r);
}

console.log("■ 失敗の回（12/09 から拡張は止まった回にも 0 の数を書く・本番 12/16〜12/26 の error 20回の形）");
{
  // 本番の形（数だけ・名前なし）: 止めるボタンで止まった回（一覧の件数 41 が見えていた）・idle_close・loop_lost・stop_reset
  const shape = (err: string, kind: string, res: Record<string, unknown>, step = "first_narrow"): AuditLite => ({ ...audit({ site: "realpro", step, min: 20 }), error: err, error_kind: kind, result: res as AuditLite["result"] });
  const stopped41 = shape("bulk_ended: button", "stopped", { sent_count: 0, read_rows: 0, property_count: 41, count_number: 41, pages: 1 });
  const idle = shape("idle_close: 終わりの合図（fill-done）が6分届かず閉じた", "idle_close", { sent_count: 0, read_rows: 0, property_count: 0, count_unread: true, pages: 0 });
  const lost = shape("loop_lost: 一括ループが消え、この客の終わりの合図が出なかった（sw_restart_before_search）", "loop_lost", { sent_count: 0, read_rows: 0, property_count: 13, count_number: 13, pages: 1 });
  const reset = shape("stop_reset", "stopped", { sent_count: 0, read_rows: 0, property_count: 0 });
  t("止まった回（0 の数が書いてある）は検索できていない回", [stopped41, idle, lost, reset].every((a) => runDidNotSearch(a, NOW)));
  const zeroShown = shape("bulk_ended: button", "stopped", { sent_count: 0, read_rows: 0, property_count: 0, count_number: 0, zero_reason: "count_zero", pages: 1 });
  t("一覧の件数が 0 と読めた回は本当に0件（止まっても検索した回）", runDidNotSearch(zeroShown, NOW) === false);
  const bto = shape("batch_timeout", "timeout", { sent_count: 0, read_rows: 6, property_count: 6, batch_timed_out: true });
  t("5分の待ち切れ（batch_timed_out）は検索した回のまま", runDidNotSearch(bto, NOW) === false);
  const okZero = { ...audit({ site: "realpro", step: "first_narrow", min: 20, sent: 0 }), result: { sent_count: 0, read_rows: 0, property_count: 0, count_number: 0 } };
  t("error の無い0件は今まで通り検索した回", runDidNotSearch(okZero, NOW) === false);
  const dw = decideWiden({ site: "realpro", audits: [stopped41], rows: [], commands: [], nowMs: NOW, firstProposalAt: null });
  t("今までの広げての決まりも、止まった回の後は広げない（pinpoint_failed・0件として広げない）", dw.action === "skip" && dw.reason === "pinpoint_failed", dw);
  const r = decideNextSearch(inp({ sites: ["realpro"], first: withMat(target(F, [stopped41])), second: second(target(S, [])), hasSecond: true }));
  t("次の手: 第一希望の絞り込みが止まった → 広げない・数が分からない＝第二希望へ進まない（要確認）", r.step === "done" && r.reason_code === "first_count_unknown" && r.needs_check.some((x) => x.includes("realpro_narrow_failed")), r);
  const partial = shape("bulk_ended: button", "stopped", { sent_count: 3, read_rows: 3, property_count: 30, count_number: 30, sent_room_keys: ["a|1", "b|2", "c|3"] });
  const bp = countBounds(countRunsOf([partial], "first", NOW));
  t("途中で止まった回（送れた3件）＝下の線 3・上の線は分からない", bp.lower === 3 && bp.upper === null && bp.unknown.includes("realpro_narrow_partial"), bp);
}

console.log("■ 2026-12-28 #2024 ③ 第三希望（統括役の読み・竹内さんに確かめ中: 自動は第一＋第二の送れる物件が5件未満の時だけ第三へ・選択は選んだ項目だけ）");
{
  const T = "7d7d7d7d-0000-4000-8000-000000000003";
  const fNarrow = [audit({ site: "realpro", step: "first_narrow", min: 40, sent: 1, keys: ["a|101"] }), audit({ site: "itandi", step: "first_narrow", min: 39, sent: 1, keys: ["b|202"] })];
  const fWiden = [audit({ site: "realpro", step: "first_widen", min: 35, sent: 2, keys: ["a|101", "c|303"] }), audit({ site: "itandi", step: "first_widen", min: 34, sent: 0, keys: [] })];
  const fRows = [...rows(1, 1, { site: "realpro", min: 38 }), ...rows(1, 0, { site: "itandi", min: 37 })];
  const sNarrow = [audit({ site: "realpro", step: "second_narrow", min: 30, sent: 0 }), audit({ site: "itandi", step: "second_narrow", min: 29, sent: 0 })];
  const sWidenOf = (keys: string[] | undefined, sent: number) => [audit({ site: "realpro", step: "second_widen", min: 25, sent, keys }), audit({ site: "itandi", step: "second_widen", min: 24, sent: 0, keys: [] })];
  const firstDone = () => withMat(target(F, [...fNarrow, ...fWiden]), fRows);
  const secondDone = (keys: string[] | undefined, sent = keys?.length ?? 0) => second(withMat(target(S, [...sNarrow, ...sWidenOf(keys, sent)])));
  const thirdOf = (tg: CycleTarget, hold: string | null = null, status: string | null = "hot") => ({ ...tg, hold, status });
  // 第一 3件＋第二 1件＝4件（5件未満）→ 第三希望の絞り込み
  const r1 = decideNextSearch(inp({ first: firstDone(), second: secondDone(["x|1"]), third: thirdOf(target(T, [])), hasSecond: true }));
  t("第一 3件＋第二 1件＝4件 → 第三希望の絞り込み（第三の id・点検の印 third_narrow）", r1.step === "third_narrow" && r1.side === "third" && r1.target_id === T && r1.write?.next_step === "third_narrow" && r1.counts.first?.lower === 3 && r1.counts.second?.lower === 1, r1);
  t("表: いま：第二希望の広げて検索完了／つぎ：第三希望の絞り込み検索", r1.now_label === "いま：第二希望の広げて検索完了" && r1.next_label === "つぎ：第三希望の絞り込み検索", [r1.now_label, r1.next_label]);
  // 重なり: 第二の部屋の1つが第一と同じ部屋 → 同じ部屋は1つ＝4件 → 第三へ
  const r2 = decideNextSearch(inp({ first: firstDone(), second: secondDone(["a|101", "x|1"]), third: thirdOf(target(T, [])), hasSecond: true }));
  t("第一 3件＋第二 2件（1件は第一と同じ部屋）＝4件 → 第三へ（部屋の鍵で重なりを除く）", r2.step === "third_narrow" && r2.counts.second?.lower === 2, r2);
  // 第一＋第二で5件 → 第三へ進まない
  const r3 = decideNextSearch(inp({ first: firstDone(), second: secondDone(["x|1", "y|2"]), third: thirdOf(target(T, [])), hasSecond: true }));
  t("第一＋第二で5件 → second_enough（第三へ進まない・次のお客さん・counts.third null）", r3.step === "done" && r3.reason_code === "second_enough" && r3.next_label === "つぎ：次のお客さん" && r3.counts.third === null, r3);
  // 第二の数が分からない（部屋の鍵の無い古い拡張）→ 0件と数えない・第三へ進まない（要確認）
  const r4 = decideNextSearch(inp({ first: firstDone(), second: secondDone(undefined, 2), third: thirdOf(target(T, [])), hasSecond: true }));
  t("第二の数が分からない → second_count_unknown（第三へ進まない・要確認）", r4.step === "done" && r4.reason_code === "second_count_unknown" && r4.needs_check.some((x) => x.startsWith("second_count_")), r4);
  // 第三が要確認・止まっている
  const r5 = decideNextSearch(inp({ first: firstDone(), second: secondDone(["x|1"]), third: thirdOf(target(T, []), "第三希望の場所が読めない"), hasSecond: true }));
  t("第三が要確認 → third_hold（探さない・次のお客さん・要確認）", r5.step === "done" && r5.reason_code === "third_hold" && r5.needs_check.some((x) => x.startsWith("third_hold:")) && r5.next_label === "つぎ：次のお客さん", r5);
  const r6 = decideNextSearch(inp({ first: firstDone(), second: secondDone(["x|1"]), third: thirdOf(target(T, []), null, "applied"), hasSecond: true }));
  t("第三の状態が止まっている → third_inactive", r6.step === "done" && r6.reason_code === "third_inactive", r6);
  // 第三も同じ決まりで広げる → 済み
  const tNarrow = [audit({ site: "realpro", step: "third_narrow", min: 10, sent: 0 }), audit({ site: "itandi", step: "third_narrow", min: 9, sent: 0 })];
  const r7 = decideNextSearch(inp({ first: firstDone(), second: secondDone(["x|1"]), third: thirdOf(withMat(target(T, tNarrow))), hasSecond: true }));
  t("第三も同じ決まりで広げる（新規・0件）→ third_widen", r7.step === "third_widen" && r7.target_id === T && r7.next_label === "つぎ：第三希望の広げて検索", r7);
  const tWiden = [audit({ site: "realpro", step: "third_widen", min: 3, sent: 1, keys: ["z|9"] }), audit({ site: "itandi", step: "third_widen", min: 2, sent: 0, keys: [] })];
  const r8 = decideNextSearch(inp({ first: firstDone(), second: secondDone(["x|1"]), third: thirdOf(withMat(target(T, [...tNarrow, ...tWiden]))), hasSecond: true }));
  t("第三の広げての後 → third_done・次のお客さん・counts.third", r8.step === "done" && r8.reason_code === "third_done" && r8.now_label === "いま：第三希望の広げて検索完了" && r8.next_label === "つぎ：次のお客さん" && r8.counts.third?.lower === 1, r8);
  // 第三だけの人（第二の行が無い）
  const r9 = decideNextSearch(inp({ first: firstDone(), second: null, third: thirdOf(target(T, [])), hasSecond: true }));
  t("第三だけの人: 第一 3件 → 第三希望の絞り込み", r9.step === "third_narrow" && r9.target_id === T, r9);
  const fWiden6 = [audit({ site: "realpro", step: "first_widen", min: 35, sent: 4, keys: ["c|303", "d|4", "e|5", "f|6"] }), audit({ site: "itandi", step: "first_widen", min: 34, sent: 0, keys: [] })];
  const r10 = decideNextSearch(inp({ first: withMat(target(F, [...fNarrow, ...fWiden6]), fRows), second: null, third: thirdOf(target(T, [])), hasSecond: true }));
  t("第三だけの人: 第一で5件以上 → first_enough（第三へ進まない）", r10.step === "done" && r10.reason_code === "first_enough", r10);
  // 選択: 選んだ項目だけ
  const r11 = decideNextSearch(inp({ mode: "select", current: "third", first: firstDone(), second: secondDone(["x|1"]), third: thirdOf(target(T, [])), hasSecond: true }));
  t("選択で第三希望だけ: 第三希望の絞り込み（第一・第二は出さない）", r11.step === "third_narrow" && r11.target_id === T, r11);
  const r12 = decideNextSearch(inp({ mode: "select", current: "third", first: firstDone(), second: null, third: thirdOf(target(T, []), "第三希望の場所が読めない"), hasSecond: true }));
  t("選択で要確認の第三希望 → hold（third_hold・探さない）", r12.step === "hold" && r12.reason_code === "third_hold" && r12.target_id === T, r12);
  const r12b = decideNextSearch(inp({ mode: "select", current: "third", first: firstDone(), second: null, third: null, hasSecond: true }));
  t("選択で第三希望の行が無い（悪い入力）→ hold・target_missing", r12b.step === "hold" && r12b.reason_code === "target_missing", r12b);
  // 第三の無い人は今の形
  const r13 = decideNextSearch(inp({ first: firstDone(), second: secondDone(["x|1"]), hasSecond: true }));
  t("第三の無い人: 今の形（second_done・counts.third null）", r13.step === "done" && r13.reason_code === "second_done" && r13.counts.third === null, r13);
  t("表の言葉: 第三希望", stepLabel("third", "narrow", true) === "第三希望の絞り込み検索" && stepLabel("third", "widen", true) === "第三希望の広げて検索");
}

console.log("■ 配線（ファイルの中身）");
{
  const root = path.resolve(__dirname, "..", "..", "..");
  const srv = fs.readFileSync(path.join(root, "app/lib/search-widen-chain-server.ts"), "utf8");
  const nsrv = fs.readFileSync(path.join(root, "app/lib/search-next-step-server.ts"), "utf8");
  const route = fs.readFileSync(path.join(root, "app/api/property-search-next/route.ts"), "utf8");
  const stage = fs.readFileSync(path.join(root, "app/lib/switch-stage.ts"), "utf8");
  t("今までの3つの呼び手はスイッチが on の間だけ印の回を積まない", srv.includes("mayDecideOwnedRuns: !searchNextStepOn()"));
  t("材料の読みは maybeChainWiden と次の検索を決める所で同じ（loadWidenInput）", srv.includes("export async function loadWidenInput") && nsrv.includes("loadWidenInput(t.id, n.site, nowMs)"));
  t("API は読むだけ（insert・update・upsert・delete を呼ばない）", !/\.(insert|update|upsert|delete)\(/.test(nsrv) && !/\.(insert|update|upsert|delete)\(/.test(route));
  t("スイッチ off は enabled:false だけ返す", nsrv.includes("if (!searchNextStepOn()) return { ok: true, enabled: false, version }"));
  t("段の表に既定 off で載っている", /\{ name: "SEARCH_NEXT_STEP", defaultStage: \{ kind: "off" \} \}/.test(stage));
  t("認証は検索の点検と同じ口", route.includes("completeAuthOk(") && route.includes("AUTOMATION_API_KEY"));
  t("API は選択の押したモード（press=pinpoint|wide）を読み、それ以外は 400", route.includes('sp.get("press")') && route.includes('pressRaw !== "pinpoint" && pressRaw !== "wide"') && route.includes("nextSearchFor({ customerId, cycle, mode, sites, commandId, press })"));
  t("サーバーは press を選択の時だけ決める側へ渡す（自動は見ない）", nsrv.includes('press: q.mode === "select" ? (q.press ?? "pinpoint") : undefined'));
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
