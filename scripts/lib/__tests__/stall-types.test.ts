// scripts/lib/__tests__/stall-types.test.ts — 止まりの型と直し済みの cron の待ち（台帳 #1888・KB ec2da13e）
// 実行: npx tsx scripts/lib/__tests__/stall-types.test.ts
import assert from "node:assert/strict";
import { stallTypeOf, stallTally, stallTypeLines, parseCronFixNotes, latestFixNote, cronFixState, jstMd, CRON_FIX_GRACE_H, STALL_TYPE_ORDER, STALL_TYPE_NAME, STALL_TYPE_BY_ID, type StallType } from "../stall-types";

let ok = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; } catch (e) { console.error(`✗ ${name}`); throw e; } };
const H = 3_600_000;

// 12/26 20:05 の本番の流れの点検の赤 26本（id と理由の文の頭・scratchpad/flow-2005.txt から写した）
const REDS_1226: Array<{ id: string; why: string }> = [
  { id: "off_backlog_shrinking", why: "作ったまま off が減っていない（7日前 155 → 今 183）" },
  { id: "owner_pointers_flow", why: "受けたまま3日を超える指摘 92（一番古いのは 2026-11-12）" },
  { id: "abandoned_work_items", why: "投げ出しの候補 1行（統括役 1）・優先0〜2 1行（#1476 ブレインの記録が無い番で下書きだけが道を決め）" },
  { id: "work_log_unclosed", why: "途中（progress・started）のまま3日を超えて閉じていない作業 42（3〜30日 42・30日超 0・一番古いのは 12-23「W2 状況の当て方の穴（16問の other 7」）" },
  { id: "recurring_jobs_running", why: "落ち続けている 2（learn-design-thinking 2回続けて・reading-audit-weekly 3回続けて）・記録の無い vercel.json の cron 1（包んだがまだ回っていない（次の回で消える） 1（/api/admin/bulk-judge-knowledge））／見ている 98本" },
  { id: "exam_brain_null", why: "null の割合が 15% 以上 6回（rt-main-1224-a 4/23（17%）・rt-main-1224r-a 4/23（17%）・rt-on-1224r-a 4/23（17%）・rt-main-1224-g 3/20（15%） ほか2本）" },
  { id: "tsc_cap_left", why: "型の点検の1日の上限に今日（JST 2026-12-26）当たった（50回）→ JST 0時まで合流と晩の本番の出しが止まる" },
  { id: "exam_thinking_2_problems_from_decisions", why: "11%（分母 511）・線 ≧20%・目標 50%・12/24 の今 398本のうち 41本＝10%・決めの id を持つ問題 61/595・試す決めの欄のある問題 131/669・考え（軸・原則）の印のある問題 0/669（#1624 の後）" },
  { id: "exam_thinking_3_gold_current", why: "7件・線 ≦0件・12/24 の今 4＋11問（問題の文の id 4・DB のつなぎ 11）・見える決め 3/1553・退役した決め 5" },
  { id: "exam_thinking_4_boundary_deep", why: "27.5%（分母 403）・線 ≧30%・目標 60%・12/24 の今 18%（69/391）・守りのある割合 0/69" },
  { id: "exam_thinking_5_usable_only", why: "34.8%（分母 135）・線 ≧60%・目標 80%・12/24 の今 38%（30日 324回のうち 123回・使えなかった額 $43.26）" },
  { id: "exam_pdca_st2_thoughts_scored", why: "0件・線 ≧1件・12/24 の今 0（12/26 18時: 考え 45本は全部仮説・当たり外れ 0・問題に結んだ考え 13本＝77行・問題集の thoughts 欄 0/623・採点の部品 thought-score.ts はつないでいない）" },
  { id: "exam_pdca_auto_stage", why: "0件・線 ≧1件・12/24 の今 段上げ 0（quality_daily の auto_stage_on:* は30日で0行・晩の audit-night-results は 12/21〜23 とも AUTO_STAGE_ON_FROM_EXAM が off＝12/24 14時に exam-night の env で on）・戻し 0（" },
  { id: "exam_thinking_7_doubt_spread", why: "点検の元がまだ無い＝この原則は見られていない: 型の帳面（台帳 #1601・統括役）" },
  { id: "exam_pdca_st2_misses_back", why: "0件・線 ≧1件・12/24 の今 0（12/26 18時: 第2の竹内の予想は竹内さんへの問いの 144本だけ・実際の送信の予想 0・外れの層が付いた 4・外れた考えが付いた 1）" },
  { id: "night_db_reads", why: "2026-12-25 の晩に1時間 25,592本（12-25 22時 JST）＞ 線 22,000本（合計 152,659本）" },
  { id: "full_record_turns", why: "2026-12-25 の表: 竹内さんの番 2179・地図の監査（guideTurnsOf）が数えない番 865（40%・最初の通が AIX 684・従業員の後に続けた 55・追客 199）・揃えた後（fullTurns）が数えない番 36・切り替え ROUTE_PROGRESS_FULL_TURNS off（記録だけ・旧と新の数を並べて" },
  { id: "reflection_questions_week", why: "問いは1行も無い・回の記録（12-21 04:10）に弱い場面の数が無い＝直す前の route のまま（本番に届いていない）" },
  { id: "all_tests_main_green", why: "main で落ちている 8（clear-detail-grasp 12/25 から・continuous-clear-fill-no-gap 12/25 から・linkage-map 12/25 から・ほか 5）・既知の赤 11（赤にしない）" },
  { id: "switch_effect_loop", why: "全部 on の組の効き（#1704・2晩 12-24・12-25）: 確かめた 7/327本（効きあり 1・効きの外れ 6）・どちらとも 18・まだ少ない 26・寄せられない 17・届いていない 49・印なし 210（2%・線 50%）" },
  { id: "owner_request_managed", why: "③ todo のまま動いていない 3行（作った時・最後の更新・追記の印から P0/P1 は24時間・P2 以下と段の無い行は72時間を超えた・#478・#657・#1681）" },
  { id: "research_1_exam_wobble", why: "点検の元がまだ無い＝この原則は見られていない: 台帳 #1588 の足し: 同じ設定2回の揺れと、積む前に要る問題の数" },
  { id: "research_2_judge_agreement", why: "点検の元がまだ無い＝この原則は見られていない: 台帳 #1647: 採点の当たり" },
  { id: "research_3_holdout_gap", why: "点検の元がまだ無い＝この原則は見られていない: 台帳 #1645: 取っておきの問題" },
  { id: "research_4_prod_match_se", why: "点検の元がまだ無い＝この原則は見られていない: 台帳 #1646: 場面の混ざりを揃えた一致と会話ごとの ±" },
  { id: "research_5_miss_clusters_unknown", why: "点検の元がまだ無い＝この原則は見られていない: 台帳 #1651: 外れの束" },
];

t("12/26 20:05 の本番の赤 26本は全部型が付く（型なし 0）・型ごとの数", () => {
  assert.equal(REDS_1226.length, 26);
  const tally = stallTally(REDS_1226.map((r) => ({ ...r, state: "bad" })));
  const count = Object.fromEntries(tally.map((x) => [x.type, x.ids.length])) as Partial<Record<StallType, number>>;
  assert.equal(count.untyped, undefined, JSON.stringify(tally));
  assert.deepEqual(count, { not_built: 8, below_line: 7, owner_stalled: 4, not_shipped: 2, not_on: 2, wait_next_run: 2, main_failing: 1 });
  // 並び: 数の多い順・同じ数は 作る→出す→on→次の回 の順
  assert.deepEqual(tally.map((x) => x.type), ["not_built", "below_line", "owner_stalled", "not_shipped", "not_on", "wait_next_run", "main_failing"]);
  // 1本ずつの実物
  const ty = (id: string) => stallTypeOf({ ...REDS_1226.find((r) => r.id === id)!, state: "bad" });
  assert.equal(ty("exam_pdca_st2_thoughts_scored"), "not_shipped"); // 部品はあるがつないでいない
  assert.equal(ty("full_record_turns"), "not_on"); // スイッチが off（記録だけ）
  assert.equal(ty("reflection_questions_week"), "wait_next_run"); // 直す前の route の回のまま
  assert.equal(ty("recurring_jobs_running"), "wait_next_run");
  assert.equal(ty("switch_effect_loop"), "below_line");
});

// 12/26 20:40 の本番で「型なし」に出た3本（朝の1行の「型なし 3＝型の表に足す」から足した・scratchpad/flow-new-2040.txt の理由の文の頭）
t("12/26 20:40 の本番の型なし 3本に型が付く（数の無い閉じ＝持ち主・時間切れ 10% 超え＝線・夜の回がまだ一度も回っていない＝次の回待ち）", () => {
  const NEW = [
    { id: "closed_without_measure", why: "根拠の無い閉じ（済みの線の後・7日）2本（竹内さんの頼み 0本・#1790 Claude の記録にバッチの印を付ける（記・#1789 近い番の意見が黙って空（null）になる理由）＝持ち主に戻して数を付けるか段を戻す（数待ち（期限の中）2本・済みの線の前の根拠なしの閉じ 59本は見直しの行で見る）" },
    { id: "brain_clock_timeout", why: "時間切れ 10% 超え 2: 近い番の意見（竹内さんの似た番の RAG） 88.9%（27番・2026-12-25）／期日を過ぎた約束の読み（入口の統括） 11.1%（27番・2026-12-25）・物差しの無い時計 40（正本 app/lib/brain-clocks.ts の meter: null）" },
    { id: "owner_window_ahead", why: "窓（28日・30番から判定）: 主の日 2026-12-25 51番・reply_match_28d 72.5%（51番・2026-12-25）・竹内さんの新しい番が0のままなら主の日 2027-01-07 に 20番＝30番を切る（あと12日）｜替わりの全部の記録の物差し: 夜の回（#1835 ①）がまだ一度も回っていない（exam-cache/full-record-solve/summary.json が無い）＝窓が切れる前に替わりがそろわない（14日前の線）" },
  ];
  const ty = (r: { id: string; why: string }) => stallTypeOf({ ...r, state: "bad" });
  assert.deepEqual(NEW.map(ty), ["owner_stalled", "below_line", "wait_next_run"]);
  // id の表が無くても理由の文で同じ型（「% 超え」「まだ一度も回っていない」）
  assert.equal(stallTypeOf({ id: "zzz", state: "bad", why: NEW[1].why }), "below_line");
  assert.equal(stallTypeOf({ id: "zzz", state: "bad", why: NEW[2].why }), "wait_next_run");
  // 20:05 の26本に足しても型なし 0
  const all = [...REDS_1226, ...NEW].map((r) => ({ ...r, state: "bad" }));
  assert.equal(stallTally(all).find((x) => x.type === "untyped"), undefined);
});

// 12/26 20:55 の本番: #1491 を柱6 の先頭に動かした直後、作業の前に読む決まりの無い今の行で部品④が赤・型なし（表に足した）
t("12/26 20:55 の本番の型なし 1本（柱の今の行に決まりが無い）＝つないでいない", () => {
  const r = { id: "pillar_head_rules", why: "作業の前に読む決まりの無い今の行 1本（#1491（柱 #1781））＝決まりを読まずに作り始める", state: "bad" };
  assert.equal(stallTypeOf(r), "not_shipped");
  assert.equal(stallTally([r]).find((x) => x.type === "untyped"), undefined);
});

// 12/27 06:57 の本番（朝の1枚 memory/self_improve_daily/2026-12-26.md の 275・310・339 行）で「型なし」に出た3本（統括役 #1888）
t("12/27 06:57 の本番の型なし 3本に型が付く（DB につながっていない・書き手が止まった・晩の表の持ち主）", () => {
  const NEW = [
    { id: "exam_results_in_db", why: "DB に無い結果 1本（spco-on-1227）" },
    { id: "metric_families_flowing", why: "止まった 1（estimate 最後 12-23・いつもは毎日・audit-domain-close-metrics〔晩の一覧〕）／見ている 113族・参考: 1〜2日だけ 3（image_mismatch 12-10・image_reach 12-10・ext 12-23）" },
    { id: "realmiss_nightly", why: "12/26 の晩: 壊れた（main の組 rt-main-1226 が終わりの番号 1（失敗あり（終わりの番号 1）））・直近4晩: 流れた 2・積まれなかった 0・壊れた 2" },
  ];
  assert.deepEqual(NEW.map((r) => stallTypeOf({ ...r, state: "bad" })), ["not_shipped", "owner_stalled", "owner_stalled"]);
  // 表が無ければ3本とも型なし（理由の文では決まらない＝id の表で決める）
  assert.deepEqual(NEW.map((r) => stallTypeOf({ ...r, id: "zzz", state: "bad" })), ["untyped", "untyped", "untyped"]);
  // 12/26 20:05 の26本に足しても型なし 0
  const all = [...REDS_1226, ...NEW].map((r) => ({ ...r, state: "bad" }));
  assert.equal(stallTally(all).find((x) => x.type === "untyped"), undefined);
});

// 12/27 09:38 の流れの点検（赤 32/90）で「型なし 6」に出た残りの3本（上の3本は ae52d1ace・統括役 #1888）
t("12/27 09:38 の本番の型なし 3本に型が付く（宙に浮いた決め・柱の並べ・一致の窓の先回り）", () => {
  const NEW = [
    { id: "decision_floating", why: "台帳の行の無い決め 146本（決め 1882本のうち・2026-12-27）＝段が高くても誰の列にも無い" },
    { id: "pillar_next_ranked", why: "手の帯の軽い行の後ろに重い行 1本（うち竹内さんの決めにつながる 1本・#1912 点 111）＝重い物が後ろに残る" },
    { id: "owner_window_ahead", why: "窓（28日・30番から判定）: 主の日 2026-12-26 51番・reply_match_28d 72.5%（51番・2026-12-26）・竹内さんの新しい番が0のままなら主の日 2027-01-07 に 20番＝30番を切る（あと11日）｜替わりの全部の記録の物差し: 文 0%（5番）・解いた番 10・最後の晩 2026-12-26・文の番が 30 に足りない（窓の替わりはまだ）・学びに渡す名簿 外れ 2・前の版より悪くなった 0＝窓が切れる前に替わりがそろわない（14日前の線）" },
  ];
  assert.deepEqual(NEW.map((r) => stallTypeOf({ ...r, state: "bad" })), ["not_built", "owner_stalled", "below_line"]);
  // owner_window_ahead は id の表で1つに決めない（12/26 20:40 の「まだ一度も回っていない」は次の回待ちのまま・上の試験）
  assert.equal(STALL_TYPE_BY_ID.owner_window_ahead, undefined);
  assert.equal(stallTypeOf({ id: "zzz", state: "bad", why: "番が 30 に足りない" }), "below_line");
  assert.equal(stallTypeOf({ id: "zzz", state: "bad", why: "材料が足りない" }), "untyped", "数の無い「足りない」は線の型にしない");
  // 12/26 20:05 の26本に足しても型なし 0
  const all = [...REDS_1226, ...NEW].map((r) => ({ ...r, state: "bad" }));
  assert.equal(stallTally(all).find((x) => x.type === "untyped"), undefined);
});

t("判定が付けた型が先・赤でない行は数えない・型の無い赤は型なし", () => {
  assert.equal(stallTypeOf({ id: "recurring_jobs_running", state: "bad", why: "直しが効かなかった 1（x）", stall: "owner_stalled" }), "owner_stalled");
  assert.equal(stallTypeOf({ id: "zzz", state: "bad", why: "何かがおかしい" }), "untyped");
  assert.deepEqual(stallTally([{ id: "a", state: "ok", why: "作っていない" }, { id: "b", state: "unknown", why: "作っていない" }]), []);
  assert.deepEqual(stallTypeLines([{ id: "a", state: "ok", why: "" }]), []);
  const lines = stallTypeLines([{ id: "zzz", state: "bad", why: "何か" }, { id: "research_1", state: "bad", why: "点検の元がまだ無い" }]);
  assert.ok(lines[0].includes("型なし 1＝型の表に足す"), lines[0]);
  assert.ok(lines.some((l) => l.includes("作っていない 1: research_1")), lines.join("\n"));
  for (const k of STALL_TYPE_ORDER) assert.ok(STALL_TYPE_NAME[k]);
});

t("朝の1枚の行: 型ごとの数と次の一手", () => {
  const lines = stallTypeLines(REDS_1226.map((r) => ({ ...r, state: "bad" })));
  assert.ok(lines[0].startsWith("- 赤の止まりの型（KB ec2da13e・一番多い型から直す）: 作っていない 8・数が線に届かない 7・持ち主が止まっている 4"), lines[0]);
  assert.equal(lines.length, 1 + 7);
  assert.ok(lines[1].includes("作っていない 8: exam_pdca_auto_stage") && lines[1].includes("ほか") === false, lines[1]);
  assert.ok(lines.every((l, i) => i === 0 || l.includes("｜→ ")));
});

// ── 直し済みの cron ──
const NOW = Date.UTC(2026, 11, 26, 11, 5); // 12/26 20:05 JST
const LDT = "直し済み: learn-design-thinking b33aef013 12/26 08:55（12/27 05:30 の回で見る）";
const RAW = "直し済み: reading-audit-weekly 775979450 12/24 17:56（12/28 09:40 の回で見る）";

t("直し済みの印を読む（JST→UTC・2つ・台帳の id）", () => {
  const notes = parseCronFixNotes(`[12/26 20:30 統括役] 前の文\n${LDT}\n${RAW}`, NOW, 1458);
  assert.equal(notes.length, 2);
  assert.deepEqual(notes[0], { name: "learn-design-thinking", sha: "b33aef013", fixAt: Date.UTC(2026, 11, 25, 23, 55), dueAt: Date.UTC(2026, 11, 26, 20, 30), itemId: 1458 });
  assert.equal(notes[1].fixAt, Date.UTC(2026, 11, 24, 8, 56));
  assert.equal(notes[1].dueAt, Date.UTC(2026, 11, 28, 0, 40));
  assert.equal(jstMd(notes[0].dueAt), "12/27 05:30");
  // route の名前も読める（記録の無い cron）
  assert.equal(parseCronFixNotes("直し済み: /api/admin/bulk-judge-knowledge 1a2b3c4d 12/23 14:00（12/27 05:30 の回で見る）", NOW)[0].name, "/api/admin/bulk-judge-knowledge");
});

t("悪い書き方は読まない（日付が前・sha が無い・回の時刻が無い）", () => {
  assert.equal(parseCronFixNotes("直し済み: 12/26 08:55 learn-design-thinking b33aef013（12/27 05:30 の回で見る）", NOW).length, 0);
  assert.equal(parseCronFixNotes("直し済み: learn-design-thinking 12/26 08:55（12/27 05:30 の回で見る）", NOW).length, 0);
  assert.equal(parseCronFixNotes("直し済み: learn-design-thinking b33aef013 12/26 08:55", NOW).length, 0);
  assert.equal(parseCronFixNotes("", NOW).length, 0);
});

t("年をまたぐ（12/30 に直して 1/02 の回で見る・1月に 12月の印を読む）", () => {
  const jan5 = Date.UTC(2027, 0, 5, 3, 0);
  const n = parseCronFixNotes("直し済み: x 0123abc 12/30 10:00（01/02 05:30 の回で見る）", jan5)[0];
  assert.equal(n.fixAt, Date.UTC(2026, 11, 30, 1, 0));
  assert.equal(n.dueAt, Date.UTC(2027, 0, 1, 20, 30));
  const dec30 = Date.UTC(2026, 11, 30, 2, 0);
  const m = parseCronFixNotes("直し済み: x 0123abc 12/30 10:00（01/02 05:30 の回で見る）", dec30)[0];
  assert.equal(m.dueAt, Date.UTC(2027, 0, 1, 20, 30));
});

t("直しの後の回で決める: 待ち・来ない・直った・効かなかった", () => {
  const note = parseCronFixNotes(LDT, NOW)[0];
  const before = [{ at: "2026-12-25T20:30:33Z", ok: false }, { at: "2026-12-24T20:30:10Z", ok: false }];
  assert.equal(cronFixState(before, note, NOW), "waiting");
  assert.equal(cronFixState(before, note, note.dueAt + (CRON_FIX_GRACE_H - 1) * H), "waiting");
  assert.equal(cronFixState(before, note, note.dueAt + (CRON_FIX_GRACE_H + 1) * H), "overdue");
  assert.equal(cronFixState([{ at: "2026-12-26T20:30:20Z", ok: true }, ...before], note, note.dueAt + H), "fixed");
  assert.equal(cronFixState([{ at: "2026-12-26T20:30:20Z", ok: false }, ...before], note, note.dueAt + H), "failed_after_fix");
  // 古い直しより新しい直しを使う
  const older = parseCronFixNotes("直し済み: learn-design-thinking 0ld0ld0 12/20 10:00（12/21 05:30 の回で見る）", NOW);
  assert.equal(older.length, 0); // sha は16進だけ（0ld は読まない）
  const notes = parseCronFixNotes(`直し済み: learn-design-thinking aaaaaaa 12/20 10:00（12/21 05:30 の回で見る）\n${LDT}`, NOW);
  assert.equal(latestFixNote(notes, "learn-design-thinking")!.sha, "b33aef013");
  assert.equal(latestFixNote(notes, "nothing"), null);
});

// 12/29 15:42 の流れの点検（赤 35/99）で「型なし 2」に出た2本（統括役 #1888・scratchpad/cif-1229-16.txt の理由の文）
t("12/29 15:42 の本番の型なし 2本に型が付く（合流の後に回していない・要約が回っていない＝持ち主・changed-tests の NG＝main）", () => {
  const NEW = [
    { id: "changed_tests_main_head", why: "記録の後に main でコードと試験が 3 ファイル変わった（app/lib/__tests__/linkage-entry-order.test.ts・app/lib/linkage-map.ts・scripts/audit-flow-canon.ts）＝その後に回していない（--base=73fa50923 で回すと足りる）" },
    { id: "owner_window_ahead", why: "窓（28日・30番から判定）: 主の日 2026-12-28 52番・reply_match_28d 70.2%（57番・2026-12-28）・竹内さんの新しい番が0のままなら主の日 2027-01-07 に 25番＝30番を切る（あと9日）｜替わりの全部の記録の物差し: 要約が古い（54時間前・線 48時間＝--summarize が回っていない）・学びに渡す名簿 外れ 2・前の版より悪くなった 0＝一度回した物差しが止まった・数えるだけで行が無い（窓が遠くても赤）" },
  ];
  assert.deepEqual(NEW.map((r) => stallTypeOf({ ...r, state: "bad" })), ["owner_stalled", "owner_stalled"]);
  // 表が無ければ型なし（id の表には足さない＝理由の文で決める）
  assert.equal(STALL_TYPE_BY_ID.changed_tests_main_head, undefined);
  assert.equal(STALL_TYPE_BY_ID.owner_window_ahead, undefined);
  // 記録の無い形も持ち主・NG と時間切れは main で落ちている試験
  assert.equal(stallTypeOf({ id: "changed_tests_main_head", state: "bad", why: "main の頭 80480eb2 とその祖先に changed-tests の記録が無い（記録 12 行）＝合流の後に回していない" }), "owner_stalled");
  assert.equal(stallTypeOf({ id: "changed_tests_main_head", state: "bad", why: "changed-tests の回の記録が無い（exam-cache/changed-tests/runs.jsonl）＝合流の後に回していない（または CHANGED_TESTS_RECORD=off）" }), "owner_stalled");
  assert.equal(stallTypeOf({ id: "changed_tests_main_head", state: "bad", why: "main の頭の changed-tests で NG 2・時間切れ 0｜記録 80480eb2＝main の頭" }), "main_failing");
  assert.equal(stallTypeOf({ id: "changed_tests_main_head", state: "bad", why: "main の頭の changed-tests で NG 0・時間切れ 1｜記録 80480eb2＝main の頭" }), "main_failing");
  // 「まだ一度も回っていない」は今まで通り次の回待ち（上の wait_next_run が先に当たる）
  assert.equal(stallTypeOf({ id: "owner_window_ahead", state: "bad", why: "替わりの全部の記録の物差し: 夜の回（#1835 ①）がまだ一度も回っていない（exam-cache/full-record-solve/summary.json が無い）" }), "wait_next_run");
  // 言葉は1つずつでも当たる（同じ文に2つあるので、片方を消しても上の試験は通ってしまう＝1つずつ確かめる）
  assert.equal(stallTypeOf({ id: "zzz", state: "bad", why: "替わりの全部の記録の物差し: 要約が古い（54時間前・線 48時間＝--summarize が回っていない）" }), "owner_stalled");
  assert.equal(stallTypeOf({ id: "zzz", state: "bad", why: "学びに渡す名簿 外れ 2＝一度回した物差しが止まった" }), "owner_stalled");
  // 「N時間回っていない」（数の入った形）は今の当て方のまま（「が回っていない」に当てない）
  assert.equal(stallTypeOf({ id: "zzz", state: "bad", why: "毎朝の「確かな物だけ当てる」が 30時間回っていない（線 26時間）" }), "untyped");
  // 12/26 20:05 の26本の型ごとの数は変わらない
  const tally = stallTally(REDS_1226.map((r) => ({ ...r, state: "bad" })));
  const count = Object.fromEntries(tally.map((x) => [x.type, x.ids.length]));
  assert.deepEqual(count, { not_built: 8, below_line: 7, owner_stalled: 4, not_shipped: 2, not_on: 2, wait_next_run: 2, main_failing: 1 });
});

// 12/31 09:55 の本番で「型なし」に出た3本（朝の1行の「型なし 3＝型の表に足す」から足した・理由の文の頭は流れの点検の記録から写した）
t("12/31 09:55 の本番の型なし 3本に型が付く（週の整理の回が切れた＝書き手・印が出ない＝つないでいない・柱4 の子が動かない＝持ち主）", () => {
  const NEW = [
    { id: "kb_digest_fresh", why: "一番古い行が 8日を超えた＝月曜 04:40 の週の整理（/api/cron/design-knowledge）が1回抜けた（週のまとめに入っていない P0/P1 310本（P0 5・横断 85）・一番古い 12/23（" },
    { id: "switch_mark_place", why: "段が on なのに印が2日続けて0のスイッチ 1本（PROVIDER_SHADOW・表の 1本のうち・2026-12-30 の晩・段が on で印の置き場も材料の印も無い 170本は数だけ）" },
    { id: "map_children_stale", why: "7日動かない柱4 の子 1（#769 統括役 34日）" },
  ];
  const ty = (r: { id: string; why: string }) => stallTypeOf({ ...r, state: "bad" });
  assert.deepEqual(NEW.map(ty), ["owner_stalled", "not_shipped", "owner_stalled"]);
  // 20:05 の26本に足しても型なし 0
  const all = [...REDS_1226, ...NEW].map((r) => ({ ...r, state: "bad" }));
  assert.equal(stallTally(all).find((x) => x.type === "untyped"), undefined);
});

// 2027-01-01 統括役（#2190 ②）: 統括役の OK 待ちで12時間を越えた行は、答える側の手の止まり
t("conductor_ok_wait は持ち主の止まりの型（理由の文に頼らず id で決まる）", () => {
  assert.equal(STALL_TYPE_BY_ID.conductor_ok_wait, "owner_stalled");
  assert.equal(stallTypeOf({ id: "conductor_ok_wait", state: "bad", why: "統括役の答え待ちで12時間を越えた 2行（#1839（W1・124時間）・#1652（作業員W2・97時間））" }), "owner_stalled");
});

// 01/01 03:48 の本番で「型なし」に出た1本（理由の文の頭は流れの点検の記録から写した・決めの題は書かず id8 だけ）
t("01/01 03:48 の本番の型なし 1本に型が付く（決めに台帳の行も札「決まりだけ」も無い＝記録した持ち主の手）", () => {
  const r = { id: "decision_ledger_row", why: "台帳の行が無い竹内さんの決め 1本（作って12時間を超えた・52ac9174）", state: "bad" as const };
  assert.equal(stallTypeOf(r), "owner_stalled");
  // 理由の文が変わっても id で決まる（理由の文の「作って」「無い」で別の型に当てない）
  assert.equal(stallTypeOf({ ...r, why: "決めの数え（直近3日）が読めない" }), "owner_stalled");
  assert.equal(STALL_TYPE_BY_ID.decision_ledger_row, "owner_stalled");
  // 決めの別の点検（宙に浮いた決め＝作る人と日が無い）は今まで通り not_built
  assert.equal(STALL_TYPE_BY_ID.decision_floating, "not_built");
});

console.log(`stall-types ok ${ok}`);
