// app/lib/__tests__/search-zero-sent.test.ts — 物件を1件でも送った検索の回は「0件」にしない（点検の札・見張りの0件の疑い・毎日の外れの数え）
// 実行: npx tsx app/lib/__tests__/search-zero-sent.test.ts（DB・LLM なし）
// 2026-12-25 作業員W2（台帳 #474・統括Pro の中身を読んで）: 12/09 の拡張 2.8.341（件数を必ず数に）から、リアプロの read_rows は送った回でも 0。
//   本番の search_audits（12/13〜12/23・自動の回）で、送った 1〜25件の9回が全部「0件（検索できていたか確かめられない）」（bad）になり、
//   見張りが6回「0件の疑い」で自動の広げてを止め、毎日の外れの数え（pro_search_miss・12/13〜12/24）は判定 20回のうち0件 19回で、本当の0件（件数表示も0）は5回だった。
//   同じ型: 失敗で終わった回（12/17 の idle_close・件数が読めないまま property_count 0）も毎日の外れで0件に数えていた（点検の札は失敗の回の0件を見ない）。
//   材料の形は本番の行の数だけ（読んだ行・送った・件数表示・飛ばした・0件の理由・失敗の種類）。お客様の条件・名前は使っていない
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runSearchAuditChecks } from "../search-audit-check";
import { detectScreenState, expectedCountRange, type WatchMaterial } from "../screen-watch";
import { isZeroRun, missOfRun } from "../search-miss-daily";

let pass = 0, fail = 0;
function t(name: string, ok: boolean, extra?: unknown) {
  if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}${extra !== undefined ? `\n      ${JSON.stringify(extra).slice(0, 500)}` : ""}`); }
}
const NOW = Date.parse("2026-12-23T04:00:00.000Z");
const zeroCodes = (v: ReturnType<typeof runSearchAuditChecks>) => v.checks.filter((c) => c.code.startsWith("ZERO")).map((c) => c.cause_key);

console.log("── ① 点検の札（search-audit-check）");
{
  // 12/23 の自動の回の形: 2ページ・送った 2・飛ばした（送付済み）18・件数表示 19・読んだ行 0
  const sent2 = runSearchAuditChecks({ site: "realpro", result: { pages: 2, read_rows: 0, sendable_rows: 0, sent_count: 2, property_count: 2, count_number: 19, count_text: "19棟19戸", zero_reason: "no_rows" } }, NOW);
  t("送った 2件の回（読んだ行 0）→ 0件の札を付けない", zeroCodes(sent2).length === 0 && !sent2.zero, sent2.checks);
  // 12/15 の形: 3ページ・送った 25・件数表示 32
  const sent25 = runSearchAuditChecks({ site: "realpro", result: { pages: 3, read_rows: 0, sendable_rows: 0, sent_count: 25, property_count: 25, count_number: 32, zero_reason: "no_rows" } }, NOW);
  t("送った 25件の回 → 0件ではない（severity も0件で bad にしない）", zeroCodes(sent25).length === 0 && !sent25.zero && sent25.cause_key !== "zero_unconfirmed:realpro:no_rows", { ck: sent25.cause_key, sev: sent25.severity });
  // 本当の0件（件数表示も0）は今まで通り
  const realZero = runSearchAuditChecks({ site: "realpro", result: { pages: 1, read_rows: 0, sendable_rows: 0, sent_count: 0, property_count: 0, count_number: 0, zero_reason: "count_zero" } }, NOW);
  t("件数表示も0・送った 0 → ZERO_CONFIRMED（今まで通り）", realZero.zero && zeroCodes(realZero).includes("zero_confirmed:realpro"), realZero.checks);
  // 送っていない・件数表示が5なのに読んだ行 0 → 確かめられない0件のまま（隠さない）
  const unread = runSearchAuditChecks({ site: "realpro", result: { pages: 1, read_rows: 0, sendable_rows: 0, sent_count: 0, property_count: 5, count_number: 5, zero_reason: "no_rows" } }, NOW);
  t("送った 0・件数表示 5・読んだ行 0 → ZERO_UNCONFIRMED のまま（本当の失敗を隠さない）", zeroCodes(unread).includes("zero_unconfirmed:realpro:no_rows"), unread.checks);
  // 前回の検索の後に新しい物件なし（今まで通り）
  const noNewer = runSearchAuditChecks({ site: "realpro", result: { pages: 1, read_rows: 0, sent_count: 0, count_number: 12, stopped_at_last_search: { page: 1, index: 0, newest_at: "2026-12-22T00:00:00Z", last_search_at: "2026-12-22T01:00:00Z" } } as never }, NOW);
  t("前回の後に新しい物件なし → no_newer_than_last（今まで通り）", zeroCodes(noNewer).includes("zero_confirmed:realpro:no_newer_than_last"), noNewer.checks);
  // 送った数が無い古い版（read_rows も無い）は今まで通り property_count で決める
  const old = runSearchAuditChecks({ site: "realpro", result: { property_count: 0 } }, NOW);
  t("古い版（read_rows・sent_count 無し・property_count 0）→ 0件のまま", old.zero, old.checks);
}

console.log("── ② 見張りの0件の疑い（screen-watch）");
{
  const range = expectedCountRange([{ count: 12, kind: "rows" }, { count: 9, kind: "rows" }, { count: 15, kind: "rows" }]);
  t("材料の前提: 過去の下限が3件以上", !!range && range.low >= 3, range);
  const zc = [{ code: "ZERO_UNCONFIRMED", severity: "bad", cause_key: "zero_unconfirmed:realpro:no_rows", title: "0件（検索できていたか確かめられない）" }] as WatchMaterial["checks"];
  const m = (x: Partial<WatchMaterial>): WatchMaterial => ({ checkpoint: "done", site: "realpro", range, read_rows: 0, ...x });
  const sent = detectScreenState(m({ sent_count: 3, checks: zc }));
  t("送った 3件の回（読んだ行 0・前の札 ZERO_UNCONFIRMED）→ 0件の疑いにしない", sent.label !== "zero_suspicious" && !sent.rules.some((r) => r.startsWith("zero:")), sent);
  const notSent = detectScreenState(m({ sent_count: 0, checks: zc }));
  t("送った 0件の回 → 0件の疑い（今まで通り）", notSent.label === "zero_suspicious", notSent);
  const rowsOnly = detectScreenState(m({ sent_count: 0 }));
  t("送った 0・読んだ行 0・過去は物件あり → 0件の疑い（今まで通り）", rowsOnly.label === "zero_suspicious" && rowsOnly.rules.includes("zero:rows_below_history"), rowsOnly);
  const noSentField = detectScreenState(m({ checks: zc }));
  t("送った数の無い材料（前の形）→ 今まで通り0件の疑い", noSentField.label === "zero_suspicious", noSentField);
  const results = detectScreenState(m({ checkpoint: "results", sent_count: 3, dom: { count_number: 0 } }));
  t("done 以外の画面の件数0（過去は物件あり）は今まで通り0件の疑い", results.label === "zero_suspicious" && results.rules.includes("zero:screen_below_history"), results);
  // 見張りの材料を作るサーバーの所（DB を読むので形だけ確かめる）: done の時に検索の回の result.sent_count を材料に渡す
  const srv = readFileSync(join(__dirname, "..", "screen-watch-server.ts"), "utf8").split(/\r?\n/);
  t("screen-watch-server の材料が done の時に result.sent_count を渡す", srv.some((l) => /sent_count: input\.checkpoint === "done" \? \(row\?\.result\?\.sent_count as number \| undefined\) \?\? null : null/.test(l)));
}

console.log("── ③ 毎日の外れの数え（search-miss-daily）");
{
  const zc = [{ code: "ZERO_UNCONFIRMED", severity: "bad", cause_key: "zero_unconfirmed:realpro:no_rows", title: "0件" }] as never;
  t("前の札 ZERO_UNCONFIRMED が残っていても、送った 3件の回は0件でない", !isZeroRun({ checks: zc, result: { sent_count: 3, read_rows: 0 } }));
  t("送った数が文字（\"10\"）でも送った回は0件でない", !isZeroRun({ checks: zc, result: { sent_count: "10" } }));
  t("送った 0件の回の ZERO_UNCONFIRMED は0件（今まで通り）", isZeroRun({ checks: zc, result: { sent_count: 0 } }));
  t("送った数の無い行の ZERO_UNCONFIRMED は0件（今まで通り）", isZeroRun({ checks: zc }));
  const run = { run_id: "sa_test01", created_at: "2026-12-15T05:03:00.000Z", site: "realpro", status: "finished", error_kind: null, checks: zc, result: { sent_count: 25, read_rows: 0, count_number: 32 } };
  const mo = missOfRun(run, null);
  t("送った 25件の回は判定に入り、0件の外れを持たない", mo.judged && !mo.misses.some((x) => x.kind === "zero"), mo);
}

console.log("── ④ 同じ型: 失敗で終わった回は0件でない（毎日の外れの数えを点検の札の決まりに揃える）");
{
  // 12/17 の idle_close の形: 送った 0・読んだ行 0・件数表示が読めない・property_count 0（数えていない数も 0）
  const idle = { site: "realpro", status: "finished", error_kind: "idle_close", error: "idle_close", result: { pages: 0, read_rows: 0, sendable_rows: 0, sent_count: 0, property_count: 0 } };
  const v = runSearchAuditChecks(idle as never, NOW);
  t("点検の札: 失敗で終わった回は0件の札を付けない（今の決まり・ERROR_IDLE_CLOSE だけ）", !v.zero && zeroCodes(v).length === 0 && v.checks.some((c) => c.code === "ERROR_IDLE_CLOSE"), v.checks);
  t("毎日の外れ: その札と行のままなら0件でない", !isZeroRun({ checks: v.checks, result: idle.result, error_kind: "idle_close" }));
  const pc0 = { property_count: 0, sent_count: 0, read_rows: 0 };
  t("失敗の種類（error_kind）だけで0件でない（札が無くても）", !isZeroRun({ checks: [], result: pc0, error_kind: "idle_close" }));
  t("結果の読み終わりの時間切れ（batch_timed_out）は0件でない", !isZeroRun({ checks: [], result: { ...pc0, batch_timed_out: true } }));
  t("失敗の札（ERROR_*）だけの行（失敗の文から推した種類）は0件でない", !isZeroRun({ checks: [{ code: "ERROR_NETWORK", severity: "bad", cause_key: "error:realpro:network", title: "x" }] as never, result: pc0 }));
  t("裏が落ちた札（LOOP_LOST）だけの行は0件でない", !isZeroRun({ checks: [{ code: "LOOP_LOST", severity: "warn", cause_key: "loop_lost:realpro:x", title: "x" }] as never, result: pc0 }));
  t("失敗の無い古い形（札なし・property_count 0）は0件のまま（今まで通り）", isZeroRun({ checks: [], result: { property_count: 0 } }));
  t("失敗の無い回の手順の印 rows 0 は0件のまま（今まで通り）", isZeroRun({ checks: null, result: { count_from_steps: { rows_after_search: 0 } } }));
  const mo = missOfRun({ run_id: "sa_test02", created_at: "2026-12-16T15:44:00.000Z", site: "realpro", status: "finished", error_kind: "idle_close", checks: v.checks, result: idle.result }, null);
  t("失敗で終わった回は判定に入るが0件の外れを持たない（人が止めた回は今まで通り判定に入れない）", mo.judged && !mo.misses.some((x) => x.kind === "zero")
    && !missOfRun({ run_id: "sa_test03", created_at: "2026-12-16T15:44:00.000Z", site: "realpro", status: "finished", error_kind: "stopped", checks: [], result: pc0 }, null).judged, mo);
}

console.log(`\n${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
