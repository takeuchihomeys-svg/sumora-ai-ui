// scripts/lib/__tests__/near-opinion-reach.test.ts — 近い番の意見の届きを段の組ごとに同じ物差しで数える（台帳 #1832 ①・2026-12-26 作業員W1）
// 実行: npx tsx scripts/lib/__tests__/near-opinion-reach.test.ts（リポジトリの根から）・値は全部作り物（会話の id も）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { NEAR_REACH_METRIC, NEAR_REACH_SWITCHES, addReach, emptyReach, inStageGroup, matEndSecOfItm, medianOf, nearReachByStage, nearReachGroupMetric, nearReachLines, nearReachRows, nearReachRowsByDay, reachOf, reachText, reachWriteWindow, type NearReach, type NearReachTurn } from "../near-opinion-reach";
import { isQualityDailyScope, qualityDailyRowProblems } from "../quality-daily-scope";
import { bucketOf, parseStage, stageOn, type RolloutOverride } from "../../../app/lib/rollout";
import { nightZeroCostSteps } from "../exam-night-jobs";

let n = 0;
const ok = (c: boolean, m: string) => { assert.ok(c, m); n++; };
const ROOT = join(__dirname, "../../..");
const sum = (r: NearReach) => r.clock + r.empty + r.noMark + r.finished;
const T = (nop: string | null, noe: string | null = null, staff: "AIX" | "返信" = "返信", brain: "AIX" | "返信" | null = "返信") => ({ nop, noe, staff, brain });

// ① 1番の足し方（分かれ道: 時計／空／記録なし／読み終えた → 届いた／意見なし）
{
  const r = emptyReach();
  addReach(r, T("timeout", "clock"));
  addReach(r, T("timeout", "cut"));
  addReach(r, T("timeout", "rpc"));
  addReach(r, T("timeout", null));
  addReach(r, T("timeout", "zzz")); // 知らない字＝記録なし扱い（unk）
  addReach(r, T("-|12"));
  addReach(r, T("返信/promise_make:40:0.83|40", null, "返信", "返信"));
  addReach(r, T("AIX:viewing_invite:6:0.83|6", null, "返信", "AIX"));
  addReach(r, T("T2/R:promise_make=75;R:propose=23|40", null, "返信", "返信"));
  addReach(r, T("", "clock")); // 悪い入力: 読んでいない番（nop が空）は数えない
  addReach(r, T(null));
  ok(r.read === 9, `読んだ番は nop のある番だけ（${r.read}）`);
  ok(r.clock === 1 && r.empty === 2 && r.noMark === 2, `時計1・空2・記録なし2（${r.clock}/${r.empty}/${r.noMark}）`);
  ok(r.finished === 4 && r.delivered === 3 && r.t2 === 1, `読み終えた4・届いた3・うち上位2つ1（${r.finished}/${r.delivered}/${r.t2}）`);
  { const tx = reachText(r); ok(tx.includes("読み終えた 4（うち意見なし 1）") && tx.includes("読み終えた番の 75%"), `意見の壁: 読み終えた番のうち意見なしと、読み終えた番の届きの割合（${tx.slice(0, 120)}）`); }
  { const d = nearReachRows(r, [])[0].detail as Record<string, unknown>; ok(d.no_op === 1 && d.finished === 4 && d.delivered === 3, "detail に no_op（読み終えたが意見なし）"); }
  ok(NEAR_REACH_SWITCHES.includes("NEAR_OPINION_TOP2"), "上位2つ（意見の壁を下げるスイッチ）も組と外の名簿にある");
  ok(reachText(emptyReach()).includes("読み終えた番の -"), "悪い入力: 読み終えた番が0の時は割合を - にする（0 で割らない）");
  ok(r.hit === 2 && r.brainHit === 2, `届いた番の一手の一致2・ブレインの一致2（${r.hit}/${r.brainHit}）`);
  ok(sum(r) === r.read, "時計＋空＋記録なし＋読み終えた＝読んだ番（分かれ道は全部どれか1つ）");
  ok(reachOf([T("timeout", "clock"), T("-|3")]).read === 2, "reachOf は addReach を順に当てる");
}

// ② 段の組: 表の行の段（stageOn と同じ読み）・行を変えた時刻より前の番は数えない・off／行なしの名は組を作らない
{
  const ids = Array.from({ length: 400 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`);
  const SINCE = "2026-12-26T00:05:00Z";
  const rows: RolloutOverride[] = [
    { switch_name: "NEAR_OPINION_WAIT", stage: "pct:10", updated_at: SINCE },
    { switch_name: "NEAR_OPINION_TOP2", stage: "pct:10", updated_at: SINCE },
  ];
  // 同じ読み: 段の組の入り方は rollout.stageOn と同じ（pct・all・yuma・off）
  for (const stage of ["pct:10", "pct:50", "all", "yuma", "off"]) {
    const st = parseStage(stage)!;
    const row: RolloutOverride = { switch_name: "NEAR_OPINION_WAIT", stage };
    ok(ids.every((id) => inStageGroup("NEAR_OPINION_WAIT", st, id) === stageOn("NEAR_OPINION_WAIT", id, {}, [row])), `段 ${stage}: 組の入り方が stageOn と同じ`);
  }
  // 晩の鎖の env（EXAM_STAGE_TABLE_DROP）に左右されない
  const prev = process.env.EXAM_STAGE_TABLE_DROP;
  process.env.EXAM_STAGE_TABLE_DROP = "NEAR_OPINION_WAIT";
  const inA = ids.filter((id) => inStageGroup("NEAR_OPINION_WAIT", parseStage("pct:10")!, id)).length;
  if (prev === undefined) delete process.env.EXAM_STAGE_TABLE_DROP; else process.env.EXAM_STAGE_TABLE_DROP = prev;
  ok(inA === ids.filter((id) => bucketOf(id, "NEAR_OPINION_WAIT") < 10).length && inA > 0, "表の行を外す env があっても組は表の段で決める");

  const turns: NearReachTurn[] = ids.map((id, i) => ({ conversationId: id, at: i % 4 === 0 ? "2026-12-25T23:00:00Z" : "2026-12-26T03:00:00Z", nop: i % 3 === 0 ? "timeout" : i % 3 === 1 ? "-|8" : "返信/promise_make:40:0.9|40", noe: i % 3 === 0 ? "clock" : null, staff: "返信", brain: "返信" }));
  turns.push({ conversationId: ids[1], at: "日付でない", nop: "timeout", noe: "clock", staff: "返信", brain: null }); // 悪い入力: 時刻が読めない番は before
  turns.push({ conversationId: ids[2], at: "2026-12-26T03:00:00Z", nop: null, noe: null, staff: "返信", brain: null }); // 読んでいない番はどこにも入らない
  const read = turns.filter((t) => String(t.nop ?? "").trim()).length;
  const gs = nearReachByStage(turns, rows);
  ok(gs.length === 2 && gs[0].name === "NEAR_OPINION_WAIT" && gs[1].name === "NEAR_OPINION_TOP2", "行のある名だけ・名簿の順（BRAIN_MATERIAL_PARALLEL は行が無い＝組なし）");
  for (const g of gs) {
    ok(g.on.read + g.off.read + g.before === read, `${g.name}: 組＋外＋前＝読んだ番（${g.on.read}+${g.off.read}+${g.before}=${read}）`);
    ok(g.before === turns.filter((t) => String(t.nop ?? "").trim() && !(Date.parse(t.at) >= Date.parse(SINCE))).length, `${g.name}: 行を変えた時刻より前・時刻の読めない番は before`);
    const wantOn = turns.filter((t) => String(t.nop ?? "").trim() && Date.parse(t.at) >= Date.parse(SINCE) && bucketOf(t.conversationId, g.name) < 10).length;
    ok(g.on.read === wantOn && wantOn > 0 && g.off.read > g.on.read, `${g.name}: 組は指紋の剰余が 10 未満の会話（${g.on.read}）`);
    ok(sum(g.on) === g.on.read && sum(g.off) === g.off.read, `${g.name}: 組の中でも分かれ道は全部どれか1つ`);
    ok(g.since === "2026-12-26T00:05:00.000Z" && g.stage === "pct:10", `${g.name}: 段と時刻を持つ`);
  }
  ok(nearReachByStage(turns, [{ switch_name: "NEAR_OPINION_WAIT", stage: "off", updated_at: SINCE }]).length === 0, "段が off の名は組を作らない");
  ok(nearReachByStage(turns, [{ switch_name: "NEAR_OPINION_WAIT", stage: "pct:x", updated_at: SINCE }]).length === 0, "悪い入力: 読めない段は組を作らない");
  const noSince = nearReachByStage(turns, [{ switch_name: "NEAR_OPINION_WAIT", stage: "pct:10" }]);
  ok(noSince.length === 1 && noSince[0].before === read && noSince[0].on.read === 0, "悪い入力: 行を変えた時刻が無い時は全部 before（比べない）");
  const allG = nearReachByStage(turns, [{ switch_name: "BRAIN_MATERIAL_PARALLEL", stage: "all", updated_at: SINCE }]);
  ok(allG.length === 1 && allG[0].off.read === 0 && allG[0].on.read === read - allG[0].before, "段 all は後の番が全部 組");

  // ③ 朝の行と quality_daily の行（同じ物差し・同じ順）
  const all = reachOf(turns);
  const lines = nearReachLines(all, gs);
  ok(lines.length === 3 && lines[0].startsWith("  届きの物差し（全体）: ") && lines[1].includes("段の組 NEAR_OPINION_WAIT pct:10（12/26 09:05 から"), "全体1行＋組ごとに1行（時刻は JST）");
  const order = ["時計で切れた", "空で返した", "読み終えた", "意見が届いた", "届いた番で一手がスタッフと同じ", "ブレインがスタッフと同じ"];
  for (const l of [reachText(all), reachText(gs[0].on), reachText(gs[0].off)]) {
    const at = order.map((w) => l.indexOf(w));
    ok(at.every((x, i) => x >= 0 && (i === 0 || x > at[i - 1])), "組と外と全体で物差しの言葉と順が同じ");
  }
  const qrows = nearReachRows(all, gs);
  // 2026-12-26 W1: 前のこの試験は scope「<名前>=on」を正としていた＝DB の CHECK（takeuchi・all・draft・employee）を見ず、晩の鎖で毎回落ちた。今は CHECK の名簿で照らす
  ok(qrows[0].metric === NEAR_REACH_METRIC && qrows.some((r) => r.metric === nearReachGroupMetric("NEAR_OPINION_WAIT", "on")) && qrows.some((r) => r.metric === "brain:near_opinion_reach:NEAR_OPINION_WAIT:off"), "全体は brain:near_opinion_reach・組は brain:near_opinion_reach:<名前>:on|off");
  ok(qrows.every((r) => r.scope === "all" && isQualityDailyScope(r.scope)), "scope はどれも all（DB の CHECK の内）");
  { const p = qualityDailyRowProblems(nearReachRowsByDay([], [], ["2026-12-26"]).concat(qrows.map((r) => ({ ...r, day: "2026-12-26" })))); ok(p.badScope.length === 0 && p.dupKeys.length === 0, "書く行に CHECK の外も同じ鍵の重なりも無い"); }
  ok(qrows.every((r) => r.n > 0 && Math.abs(r.value - Number((r.detail as NearReach).delivered) / r.n) < 1e-9), "value＝意見が届いた割合・n＝読んだ番");
  ok(nearReachRows(emptyReach(), []).length === 0, "読んだ番が0なら書かない");
  ok(NEAR_REACH_SWITCHES.includes("NEAR_OPINION_WAIT") && NEAR_REACH_SWITCHES.includes("BRAIN_MATERIAL_PARALLEL"), "待つ秒と材料の先読みの名は名簿にある");
}

// ④ 構造: 朝の見張りが同じ番をこの物差しに渡し、--write で quality_daily に書く・晩の鎖（費用0）が毎晩 --write で回す
{
  const src = readFileSync(join(ROOT, "scripts/audit-near-opinion-daily.ts"), "utf8");
  const push = src.indexOf("reachTurns.push(");
  ok(push > src.indexOf("if (!fm || staffMoveExclusion(") && push > 0, "届きの物差しの番は、上の数えと同じ除き方の後で足す");
  ok(src.includes("nearReachByStage(reachTurns") && src.includes("nearReachRowsByDay(reachTurns") && /from\("quality_daily"\)\.upsert\(rows, \{ onConflict: "day,metric,scope" \}\)/.test(src), "段の組ごとに数えて日ごとに quality_daily に書く");
  ok(src.indexOf("if (WRITE && WIN && !re)") > 0 && src.indexOf("if (WRITE && WIN && !re)") < src.indexOf('from("quality_daily").upsert'), "書くのは --write の時だけ・段の表が読めない時は書かない");
  { const g = src.indexOf("qualityDailyRowProblems(rows)"), u = src.indexOf('from("quality_daily").upsert'); ok(g > 0 && g < u && src.slice(g, u).includes("throw new Error"), "書く前に CHECK の外の scope と同じ鍵の重なりを照らし、あれば書かずに止める"); }
  ok(src.includes("reachWriteWindow(Date.now(), DAY || null)") && src.includes("const since = WIN ? WIN.since"), "窓は reachWriteWindow（読む窓と書く日が同じ部品から）");
  const steps = nightZeroCostSteps("x.json").filter((s) => s.args[0] === "scripts/audit-near-opinion-daily.ts");
  ok(steps.length === 1 && steps[0].args.includes("--write") && !steps[0].args.some((a) => a.startsWith("--hours") || a.startsWith("--day")), "晩の鎖（費用0）に --write の1本（窓は前の日の 0時から今まで）");
}

// ⑤ 書く窓と日ごとの行（JST の日で分ける・抜けも重なりも無い）
{
  const now = Date.parse("2026-12-26T13:05:00Z"); // JST 12/26 22:05（晩の鎖の頃）
  const w = reachWriteWindow(now);
  ok(w.days.join(",") === "2026-12-25,2026-12-26" && w.since === "2026-12-24T15:00:00.000Z" && Date.parse(w.until) > now, "--day 無し: 前の日の 0時（JST）から今まで・前の日と今日の2日");
  const next = reachWriteWindow(now + 86_400_000);
  ok(next.days[0] === w.days[1], "次の晩は今日の行を前の日として1日分で書き直す（抜けが無い）");
  const one = reachWriteWindow(now, "2026-12-20");
  ok(one.days.join(",") === "2026-12-20" && one.since === "2026-12-19T15:00:00.000Z" && one.until === "2026-12-20T15:00:00.000Z", "--day: その JST の1日だけ");
  const mk = (at: string, nop: string): NearReachTurn => ({ conversationId: "00000000-0000-4000-8000-000000000001", at, nop, noe: nop === "timeout" ? "clock" : null, staff: "返信", brain: "返信" });
  const ts = [mk("2026-12-25T14:59:00Z", "timeout"), mk("2026-12-25T15:00:00Z", "返信/promise_make:40:0.9|40"), mk("2026-12-26T12:00:00Z", "-|5"), mk("日付でない", "timeout")];
  const rows = nearReachRowsByDay(ts, [], w.days);
  const d25 = rows.find((r) => r.day === "2026-12-25" && r.scope === "all"), d26 = rows.find((r) => r.day === "2026-12-26" && r.scope === "all");
  ok(!!d25 && !!d26 && d25.n === 1 && d26.n === 2, `番は JST の日で分ける（12/25 ${d25?.n}・12/26 ${d26?.n}・時刻の読めない番は書かない）`);
  ok(d26!.value === 0.5 && d25!.value === 0, "日ごとの value＝その日の届いた割合");
  ok(nearReachRowsByDay(ts, [], ["2026-12-01"]).length === 0, "番の無い日は書かない");
}
// ⑥ 材料を組み終えた秒（digest.itm の2つ目・#1831）: 読んだ番だけ・時計で切れた番も数える・形の違う itm は数えない・書くのは中央と数だけ
{
  ok(matEndSecOfItm("12.3|15.6|0") === 15.6 && matEndSecOfItm("-|15.6|1") === 15.6 && matEndSecOfItm("0.0|0.0|0") === 0, "itm の2つ目（入口を始めていない - も読む）");
  for (const bad of ["12.3|15.6", "a|b|c", "1||0", "1|-3|0", "1|601|0", "1|15.6|0|9", "", null, undefined, 15.6, {}]) ok(matEndSecOfItm(bad) === null, `悪い入力の itm は数えない（${JSON.stringify(bad)}）`);
  ok(medianOf([]) === null && medianOf([3]) === 3 && medianOf([1, 9, 2]) === 2 && medianOf([1, 2, 3, 10]) === 2.5 && medianOf([1.2, 1.4]) === 1.3, "中央（偶数は真ん中2つの平均・0.1秒）");
  const tw = (nop: string | null, itm: string | null, noe: string | null = null) => ({ nop, noe, staff: "返信" as const, brain: "返信" as const, itm });
  const r = reachOf([tw("timeout", "10.0|20.0|0", "clock"), tw("-|8", "9.0|14.0|1"), tw("返信/promise_make:40:0.9|40", "bad"), tw("-|8", null), tw(null, "1.0|99.0|0"), tw("", "1.0|98.0|0")]);
  ok(r.read === 4 && r.mat.length === 2 && r.mat.includes(20) && r.mat.includes(14), `読んだ番のうち itm のある番だけ（時計で切れた番も）・読んでいない番は秒も数えない（${r.mat.join(",")}）`);
  const txt = reachText(r);
  ok(txt.endsWith("・材料を組み終えた秒の中央 17（2番）") && txt.indexOf("材料を組み終えた秒の中央") > txt.indexOf("ブレインがスタッフと同じ"), "秒は物差しの最後（前の言葉の順は変えない）");
  ok(!reachText(reachOf([tw("-|8", null)])).includes("材料を組み終えた秒"), "秒の無い組は秒を出さない");
  const rows = nearReachRows(r, []);
  const d = rows[0].detail as Record<string, unknown>;
  ok(d.mat_n === 2 && d.mat_p50 === 17 && !("mat" in d) && d.read === 4, "quality_daily には中央と数だけ（秒の並びは書かない）");
  const d0 = nearReachRows(reachOf([tw("-|8", null)]), [])[0].detail as Record<string, unknown>;
  ok(d0.mat_n === 0 && d0.mat_p50 === null, "秒の無い組は mat_n 0・mat_p50 null（0秒と取り違えない）");
  const g = nearReachByStage([{ conversationId: "00000000-0000-4000-8000-000000000001", at: "2026-12-26T03:00:00Z", nop: "timeout", noe: "clock", staff: "返信", brain: null, itm: "1.0|19.0|0" }], [{ switch_name: "NEAR_OPINION_WAIT", stage: "all", updated_at: "2026-12-26T00:05:00Z" }]);
  ok(g.length === 1 && g[0].on.mat.join(",") === "19", "段の組の中でも同じ秒を数える");
  const src = readFileSync(join(ROOT, "scripts/audit-near-opinion-daily.ts"), "utf8");
  ok(src.includes("itm: (w.decision_id ? (dg.get(w.decision_id)?.itm as string | undefined) : undefined) ?? null"), "朝の見張りは同じ番の digest.itm を渡す");
}
console.log(`near-opinion-reach: ${n} ok`);
