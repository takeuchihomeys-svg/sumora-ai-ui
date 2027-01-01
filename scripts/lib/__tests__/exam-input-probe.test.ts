// 同じコミットの on/off の入力の比べ（scripts/lib/exam-input-probe.ts）と録音の probe のモード（scripts/lib/llm-cassette.ts）
// 実行: npx tsx scripts/lib/__tests__/exam-input-probe.test.ts（LLM も DB も使わない・全 OK で exit 0）
// 2026-12-09 作業員L2（台帳 #683・統括役の決め）
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compareProbe, probeEnvs, inputDiffMode, outcomeFpOf, INPUT_ONLY_SWITCHES, probeGiveUp, probeRecordOffOn, type ProbeRow } from "../exam-input-probe";
import { makeCassetteFetch, setCassetteTag, flushCassette, cassetteCallsOf, type CassetteStats, type CassetteMode } from "../llm-cassette";

let pass = 0, fail = 0;
const t = (name: string, cond: boolean, extra?: unknown) => { if (cond) { pass++; console.log("  OK  " + name); } else { fail++; console.log("  NG  " + name + (extra !== undefined ? "  " + JSON.stringify(extra).slice(0, 300) : "")); } };

const row = (id: string, pks: string[], o: Partial<ProbeRow> = {}, src = "replay"): ProbeRow => ({ id, llmCalls: pks.map((pk) => ({ pk, src })), path: { code: "reply" }, brain: { material_marks: { a: 1 } }, ...o });

(async () => {
  // ── 比べ（純関数）
  {
    const IO = new Set(["SW"]);
    const off = [row("q1", ["p1", "p2"]), row("q2", ["p1", "p2"]), row("q3", ["p1"]), row("q4", ["p1"]), row("q5", ["p1"], { error: "x" }), row("q7", ["p1"])];
    const on = [row("q1", ["p1", "p2"]), row("q2", ["p1", "pX"]), row("q3", ["p1"], { path: { code: "aix:property_send" } }), row("q4", ["p1"], { brain: { material_marks: { a: 1, pref_map_material: 1 } } }), row("q5", ["p1"]), { id: "q7", llmCalls: [{ pk: "p1", src: "miss" }] }];
    const r = compareProbe({ ids: ["q1", "q2", "q3", "q4", "q5", "q6", "q7"], off, on, onSwitches: ["SW"], inputOnly: IO });
    t("3つ全部そろった問題（q1）だけ外す候補", r.drop.join() === "q1", r);
    const why = Object.fromEntries(r.keep.map((k) => [k.id, k.why]));
    t("要求が違う＝届いた（q2）", why.q2 === "要求が違う（届いた）");
    t("答えの行（道の札）が違う（q3）・材料の印が違う（q4）は残す", why.q3 === "答えの行が違う" && why.q4 === "答えの行が違う");
    t("失敗（q5）・録音で止まった miss（q7）・行が無い（q6）は残す", why.q5 === "失敗・録音で止まった" && why.q7 === "失敗・録音で止まった" && why.q6 === "行が無い");
  }
  {
    // 統括役 12/09 の穴: BRAIN_COND_OBJECT_GUARD はブレインが equip_add と言った時だけ動く。stub の答えがその形でないと off も on も同じ所を通る＝外してはいけない
    const off = [row("q565", ["p1", "p2"], {}, "stub")], on = [row("q565", ["p1", "p2"], {}, "stub")];
    const r = compareProbe({ ids: ["q565"], off, on, onSwitches: ["BRAIN_COND_OBJECT_GUARD"] });
    t("答えの形で分かれるスイッチを stub で流すと残す（入力だけの表に無い）", !r.drop.length && r.keep[0]?.why === "stub あり・入力だけのスイッチでない", r);
    const r2 = compareProbe({ ids: ["q565"], off, on, onSwitches: ["INPUT_SW"], inputOnly: new Set(["INPUT_SW"]) });
    t("入力だけの表にあるスイッチなら stub でも外す候補", r2.drop.join() === "q565");
    const r3 = compareProbe({ ids: ["q565"], off, on, onSwitches: ["INPUT_SW", "BRAIN_COND_OBJECT_GUARD"], inputOnly: new Set(["INPUT_SW"]) });
    t("on のスイッチが1つでも表に無ければ残す", !r3.drop.length);
    const r4 = compareProbe({ ids: ["q1"], off: [row("q1", ["p1"])], on: [row("q1", ["p1"])], onSwitches: ["BRAIN_COND_OBJECT_GUARD"] });
    t("録音だけで（stub 0 で）そろっても、表に無いスイッチなら残す（統括役 12/09 の線）", !r4.drop.length && r4.keep[0]?.why === "入力だけのスイッチでない", r4);
    const r5 = compareProbe({ ids: ["q1"], off: [row("q1", ["p1"])], on: [row("q1", ["p1"])], onSwitches: ["SW"] });
    t("表は初め空＝どのスイッチでも外れる問題は0", !r5.drop.length);
  }
  t("下書きの本文が違えば答えの行が違う", outcomeFpOf({ id: "a", draft: { code: "x", text: "A" } }) !== outcomeFpOf({ id: "a", draft: { code: "x", text: "B" } }));
  {
    const er = probeEnvs({ SW: "on", LLM_CASSETTE_PROBE_RECORD: "on" }, ["SW"], { recordOff: true });
    t("子の env（録る）: off の側だけ LLM_CASSETTE_PROBE_RECORD=on・on の側は付けない", er.off.LLM_CASSETTE_PROBE_RECORD === "on" && er.on.LLM_CASSETTE_PROBE_RECORD === undefined);
    const en = probeEnvs({ SW: "on" }, ["SW"]);
    t("子の env（既定）: どちらも録らない", en.off.LLM_CASSETTE_PROBE_RECORD === undefined && en.on.LLM_CASSETTE_PROBE_RECORD === undefined);
    t("EXAM_PROBE_RECORD_OFF: 既定 off・on で on", !probeRecordOffOn({}) && probeRecordOffOn({ EXAM_PROBE_RECORD_OFF: "on" }));
    const okR = row("g1", ["p1"]), badR: ProbeRow = { id: "g2", llmCalls: [{ pk: "p1", src: "miss" }] }, noCall: ProbeRow = { id: "g3", llmCalls: [] };
    t("諦め: 4問中2問が使えない（半分）→ 諦める", probeGiveUp(["g1", "g2", "g3", "g4"], [okR, badR, noCall, row("g4", ["p1"])]).giveUp);
    t("諦め: 4問中1問だけ使えない → 続ける", !probeGiveUp(["g1", "g2", "g4", "g5"], [okR, badR, row("g4", ["p1"]), row("g5", ["p1"])]).giveUp);
    t("諦め: 行が無い問題も使えないに数える（11問中10問 null）", probeGiveUp(Array.from({ length: 11 }, (_, i) => `n${i}`), [row("n0", ["p1"])]).unusable === 10);
    t("諦め: 問題が無ければ諦める", probeGiveUp([], []).giveUp);
    const { probeCleanupParallelOn, cleanupParallelOk } = await import("../exam-input-probe");
    t("片付けの同時: 既定 off・on で on", !probeCleanupParallelOn({}) && probeCleanupParallelOn({ EXAM_PROBE_CLEANUP_PARALLEL: "on" }));
    t("片付けの同時: 別々の会話4つは同時でよい", cleanupParallelOk([{ conv: "YUMA2" }, { conv: "YUMA3" }, { conv: "YUMA4" }, { conv: "YUMA5" }]));
    t("片付けの同時: 同じ会話が2回出れば1つずつ", !cleanupParallelOk([{ conv: "YUMA2" }, { conv: "YUMA2" }]));
    t("片付けの同時: main の子と作業ツリーの同じ名前は別（別の作業ツリー）", cleanupParallelOk([{ conv: "YUMA2" }, { conv: "YUMA2", child: true }]));
    t("片付けの同時: 1つだけなら同時にしない", !cleanupParallelOk([{ conv: "YUMA2" }]));
    // 2026-12-09 作業員L2（統括役の決め）: probe の自動の飛ばし
    {
      const { probeAutoSkipOn, probeSkipDecision, probeSwitchKey, readProbeHistory } = await import("../exam-input-probe");
      const now = Date.parse("2026-12-09T04:00:00Z");
      const h = (at: string, sw: string[], n: number, drop: number, secs = 270, gaveUp = false) => ({ at, switches: sw, n, drop, secs, ...(gaveUp ? { gaveUp } : {}) });
      const pm = [h("2026-12-09T03:12:53Z", ["PREF_MAP_BRAIN"], 4, 1, 264), h("2026-12-09T03:32:52Z", ["PREF_MAP_BRAIN"], 4, 0, 282)];
      t("自動の飛ばし: 既定 off・on で on", !probeAutoSkipOn({}) && probeAutoSkipOn({ EXAM_PROBE_AUTO_SKIP: "on" }));
      t("自動の飛ばし: 並びが違っても同じ組", probeSwitchKey(["B", "A", "A"]) === "A+B");
      const d1 = probeSkipDecision(pm, ["PREF_MAP_BRAIN"], now);
      t("自動の飛ばし: 2回で 1/8 → 飛ばす・理由に数", d1.skip && d1.why.includes("1/8") && d1.why.includes("PREF_MAP_BRAIN"), d1.why);
      t("自動の飛ばし: 1回だけなら probe する", !probeSkipDecision(pm.slice(0, 1), ["PREF_MAP_BRAIN"], now).skip);
      t("自動の飛ばし: 外せた割合が 20% 以上なら probe する", !probeSkipDecision([h("2026-12-09T01:00:00Z", ["SW"], 5, 2), h("2026-12-09T02:00:00Z", ["SW"], 5, 0)], ["SW"], now).skip);
      // 12/09 13:12 ①: movein-p1（PREF_MAP_BRAIN+PREF_MAP_MOVE_IN）は記録が PREF_MAP_BRAIN だけで 0回と見ていた → 一部の組の記録を数える
      const dSub = probeSkipDecision(pm, ["PREF_MAP_BRAIN", "PREF_MAP_MOVE_IN"], now);
      t("自動の飛ばし: 同じ組が足りない時は一部の組の記録を数える（理由にその組）", dSub.skip && dSub.runs === 2 && dSub.why.includes("一部の組") && dSub.why.includes("PREF_MAP_BRAIN+PREF_MAP_MOVE_IN"), dSub.why);
      t("自動の飛ばし: 大きい組の記録は小さい組に使わない", !probeSkipDecision([h("2026-12-09T01:00:00Z", ["A", "B"], 4, 0), h("2026-12-09T02:00:00Z", ["A", "B"], 4, 0)], ["A"], now).skip);
      t("自動の飛ばし: 重ならない組の記録は使わない", !probeSkipDecision([h("2026-12-09T01:00:00Z", ["C"], 4, 0), h("2026-12-09T02:00:00Z", ["C"], 4, 0)], ["A", "B"], now).skip);
      t("自動の飛ばし: 同じ組が2回あれば同じ組だけで決める（一部の組の良い回は効かない）", !probeSkipDecision([h("2026-12-09T01:00:00Z", ["A"], 4, 0), h("2026-12-09T01:30:00Z", ["A"], 4, 0), h("2026-12-09T02:00:00Z", ["A", "B"], 4, 2), h("2026-12-09T03:00:00Z", ["A", "B"], 4, 2)], ["A", "B"], now).skip);
      t("自動の飛ばし: 同じ組1回＋一部の組1回で2回とみなす", probeSkipDecision([h("2026-12-09T01:00:00Z", ["A"], 4, 0), h("2026-12-09T02:00:00Z", ["A", "B"], 4, 0)], ["A", "B"], now).skip);
      t("自動の飛ばし: 飛ばさない時も理由の文がある（係が毎回出す）", probeSkipDecision([], ["A"], now).why.includes("probe する"));
      t("自動の飛ばし: 諦めた回（drop 0）も数える", probeSkipDecision([h("2026-12-09T01:00:00Z", ["SW"], 4, 0, 30, true), h("2026-12-09T02:00:00Z", ["SW"], 4, 0, 30, true)], ["SW"], now).skip);
      t("自動の飛ばし: 一番新しい記録が7日より前なら学び直しに probe する", !probeSkipDecision([h("2026-11-20T01:00:00Z", ["SW"], 4, 0), h("2026-11-21T01:00:00Z", ["SW"], 4, 0)], ["SW"], now).skip);
      t("自動の飛ばし: 直近5回だけ見る（古い良い回は効かない）", probeSkipDecision([h("2026-12-08T00:00:00Z", ["SW"], 10, 10), ...[1, 2, 3, 4, 5].map((i) => h(`2026-12-09T0${i}:00:00Z`, ["SW"], 4, 0))], ["SW"], now).skip);
      const hdir = mkdtempSync(join(tmpdir(), "probe-hist-"));
      const hf = join(hdir, "probe-history.jsonl");
      writeFileSync(hf, pm.map((x) => JSON.stringify(x)).join("\n") + "\n書きかけ\n");
      t("記録のファイル: 読めない行は外す・無ければ空", readProbeHistory(hf).length === 2 && readProbeHistory(join(hdir, "none.jsonl")).length === 0);
      rmSync(hdir, { recursive: true, force: true });
    }
    { const { needProbeNearResolve } = await import("../exam-input-probe");
      t("probe の後の鍵の読み: 既定 off は解かない", !needProbeNearResolve({ mode: "on" }, {}));
      t("probe の後の鍵の読み: on で probe を流した依頼だけ解く", needProbeNearResolve({ mode: "on" }, { EXAM_PROBE_NEAR_RESOLVE: "on" }) && !needProbeNearResolve(undefined, { EXAM_PROBE_NEAR_RESOLVE: "on" })); }
    const e = probeEnvs({ SW: "on", OTHER: "on", EXAM_X: "1" }, ["SW"]);
    t("子の env: 試すスイッチだけ off・ほかはそのまま・probe・入力の差なし", e.off.SW === "off" && e.off.OTHER === "on" && e.on.SW === "on" && e.off.LLM_CASSETTE === "probe" && e.on.EXAM_INPUT_DIFF === "off");
    t("スイッチ: 既定 off・shadow・on", inputDiffMode({}) === "off" && inputDiffMode({ EXAM_SELECT_INPUT_DIFF: "shadow" }) === "shadow" && inputDiffMode({ EXAM_SELECT_INPUT_DIFF: "on" }) === "on");
  }

  // ── 録音の probe のモード（呼ばない）
  const dir = mkdtempSync(join(tmpdir(), "probe-test-"));
  const stats = (mode: CassetteMode): CassetteStats => ({ mode, dir, total: { real: 0, realUsd: 0, replayed: 0, replayUsd: 0, missed: 0, unrecordable: 0 }, byAction: new Map(), byTag: new Map(), misses: [] });
  let innerCalls = 0;
  // 2027-01-01 作業員W1（#2193 ②）: 名札 brain_full の作りの答えは brain-core が読める JSON にする（本物の戦略の層の答えと同じ形）。
  //   近い録音（stub）はブレインの名札では読める答えだけを選ぶ＝旧の文の答え（「答え:…」）は読めない答えとして選ばれず、stub の確かめにならない
  const inner = async (_i: RequestInfo | URL, init?: RequestInit) => { innerCalls++; const b = JSON.parse(String(init?.body ?? "{}")) as { messages?: Array<{ content: string }> }; return new Response(JSON.stringify({ model: "claude-sonnet-5", content: [{ type: "text", text: JSON.stringify({ 答え: String(b.messages?.[0]?.content ?? "") }) }], usage: { input_tokens: 10, output_tokens: 2 } }), { status: 200, headers: { "content-type": "application/json" } }); };
  const URL_A = "https://api.anthropic.com/v1/messages";
  const req = (content: string) => ({ method: "POST", headers: { "content-type": "application/json", "x-sumora-llm-action": "brain_full" }, body: JSON.stringify({ model: "claude-sonnet-5", messages: [{ role: "user", content }] }) });
  const quiet = () => {};
  // 録る（off の入力 A）
  setCassetteTag({ problem: "p9", rep: "1" });
  await makeCassetteFetch(inner, { mode: "record", dir, stats: stats("record"), env: {}, log: quiet })(URL_A, req("お客様: 内覧できますか（材料A）"));
  await flushCassette();
  const before = innerCalls;
  // strict: on で入力が変わると録音に無い＝400 で止まる（比べでは「失敗・録音で止まった」＝残す側）
  setCassetteTag({ problem: "p9s", rep: "1" });
  const rs = await makeCassetteFetch(inner, { mode: "strict", dir, stats: stats("strict"), env: {}, log: quiet })(URL_A, req("お客様: 内覧できますか（材料A＋新しい材料）"));
  const callsS = cassetteCallsOf("p9s", 1);
  t("strict: 入力が変わると呼ばずに 400・控えは miss", rs.status === 400 && innerCalls === before && callsS.some((c) => c.src === "miss"));
  t("strict の miss の行は比べで残す側", compareProbe({ ids: ["p9s"], off: [row("p9s", ["x"])], on: [{ id: "p9s", llmCalls: callsS }], onSwitches: ["SW"] }).keep[0]?.why === "失敗・録音で止まった");
  // probe: 同じ入力は録音・違う入力は呼ばずに近い録音（stub）。スイッチの指紋が違っても同じ鍵
  setCassetteTag({ problem: "p9", rep: "1" });
  const fp = makeCassetteFetch(inner, { mode: "probe", dir, stats: stats("probe"), env: {}, log: quiet, envFp: "on-fp" });
  const r1 = await fp(URL_A, req("お客様: 内覧できますか（材料A）"));
  const r2 = await fp(URL_A, req("お客様: 内覧できますか（材料A＋新しい材料）"));
  const calls = cassetteCallsOf("p9", 1);
  t("probe: 呼ばない", innerCalls === before);
  t("probe: 同じ入力はスイッチの指紋が違っても録音を返す（replay）", r1.status === 200 && calls.some((c) => c.src === "replay"));
  t("probe: 違う入力は近い録音を stub で返す（200）", r2.status === 200 && calls.some((c) => c.src === "stub"));
  t("probe: 入力が変われば pk が違う＝比べで「要求が違う（届いた）」", new Set(calls.map((c) => c.pk)).size === calls.length);
  // probe で近い録音も無い名札は止まる（残す側）
  setCassetteTag({ problem: "p8", rep: "1" });
  const r3 = await makeCassetteFetch(inner, { mode: "probe", dir, stats: stats("probe"), env: {}, log: quiet })(URL_A, { ...req("x"), headers: { "content-type": "application/json", "x-sumora-llm-action": "no_such_action" } });
  t("probe: 近い録音も無ければ 400（残す側）", r3.status === 400 && innerCalls === before);
  // 2026-12-09 作業員L2（統括役の頼み）: off の側だけ録る（LLM_CASSETTE_PROBE_RECORD=on）→ 録音の無い新しい問題でも off は本物の答え・on は要求が同じならそれを引く
  {
    setCassetteTag({ problem: "p7", rep: "1" });
    const b0 = innerCalls;
    const offF = makeCassetteFetch(inner, { mode: "probe", dir, stats: stats("probe"), env: { LLM_CASSETTE_PROBE_RECORD: "on" }, log: quiet, envFp: "off-fp" });
    const ro = await offF(URL_A, { ...req("新しい問題の入力"), headers: { "content-type": "application/json", "x-sumora-llm-action": "new_action_p7" } });
    await flushCassette();
    t("probe（off・録る）: 録音が無ければ本当に呼んで 200", ro.status === 200 && innerCalls === b0 + 1);
    setCassetteTag({ problem: "p7", rep: "1" });
    const onF = makeCassetteFetch(inner, { mode: "probe", dir, stats: stats("probe"), env: {}, log: quiet, envFp: "on-fp" });
    const rOnSame = await onF(URL_A, { ...req("新しい問題の入力"), headers: { "content-type": "application/json", "x-sumora-llm-action": "new_action_p7" } });
    const rOnDiff = await onF(URL_A, { ...req("新しい問題の入力（on で足した材料）"), headers: { "content-type": "application/json", "x-sumora-llm-action": "new_action_p7" } });
    const cOn = cassetteCallsOf("p7", 1);
    t("probe（on・録らない）: 要求が同じなら off の録音を引く（呼ばない）", rOnSame.status === 200 && innerCalls === b0 + 1 && cOn.some((c) => c.src === "replay"));
    t("probe（on・録らない）: 要求が違えば呼ばない（stub か 400＝残す側）", innerCalls === b0 + 1 && (rOnDiff.status === 400 || cOn.some((c) => c.src === "stub")));
  }
  // 2026-12-09 作業員L2（統括役の頼み）: 近い録音の索引（EXAM_CASSETTE_NEAR_INDEX）。索引が無ければ今までの探し・あれば同じ名札・同じ問題だけを読む
  {
    const { nearestEntry, nearestEntryIndexed, cassetteNearIndexOn, NEAR_INDEX_DIR, NEAR_INDEX_BUILT, appendNearIndex, nearIndexFile } = await import("../llm-cassette");
    const { mkdirSync, writeFileSync, readdirSync, readFileSync } = await import("node:fs");
    t("索引: 既定 off・on で on", !cassetteNearIndexOn({}) && cassetteNearIndexOn({ EXAM_CASSETTE_NEAR_INDEX: "on" }));
    t("索引: 作っていない（_built.txt なし）時は undefined＝今までの探しに戻る", nearestEntryIndexed(dir, "brain_full", { problem: "p9" }, "x") === undefined);
    mkdirSync(join(dir, NEAR_INDEX_DIR), { recursive: true });
    // 今までの録音を足す（作る台本と同じ）
    for (const sub of readdirSync(dir)) { if (sub === NEAR_INDEX_DIR) continue; let fs2: string[] = []; try { fs2 = readdirSync(join(dir, sub)).filter((x) => x.endsWith(".json")); } catch { continue; } for (const x of fs2) appendNearIndex(dir, JSON.parse(readFileSync(join(dir, sub, x), "utf8"))); }
    writeFileSync(join(dir, NEAR_INDEX_DIR, NEAR_INDEX_BUILT), "{}");
    const lim = { index: true, maxFiles: 0, maxMs: 0 } as { index: boolean; maxFiles: number; maxMs: number; truncated?: boolean };
    const near = nearestEntry(dir, "brain_full", { problem: "p9" }, "x", lim);
    t("索引: 打ち切りの上限が 0 でも同じ問題の録音を引く（打ち切らない）", !!near && near.tag.problem === "p9" && lim.truncated === false);
    const lim0 = { maxFiles: 0, maxMs: 0 } as { maxFiles: number; maxMs: number; truncated?: boolean };
    t("索引なし（今まで）: 上限 0 なら打ち切り", nearestEntry(dir, "brain_full", { problem: "p9" }, "x", lim0) === null && lim0.truncated === true);
    t("索引: 同じ問題が無ければ同じ名札の新しい物から", nearestEntryIndexed(dir, "brain_full", { problem: "no_such" }, "x")?.action === "brain_full");
    t("索引: 名札が違えば引かない", nearestEntryIndexed(dir, "no_such_action", { problem: "p9" }, "x") === null);
    t("索引: 重なった行は1つに（同じ鍵を2回足しても同じ結果）", (() => { const e = near!; appendNearIndex(dir, e); return nearestEntryIndexed(dir, "brain_full", { problem: "p9" }, "x")?.key === e.key; })());
    t("索引: 名札ごとのファイル", nearIndexFile(dir, "a") !== nearIndexFile(dir, "b") && nearIndexFile(dir, null).endsWith(".jsonl"));
    // 録った時に足される（_index がある時）
    setCassetteTag({ problem: "p6", rep: "1" });
    await makeCassetteFetch(inner, { mode: "record", dir, stats: stats("record"), env: {}, log: quiet })(URL_A, req("索引に足される録音"));
    await flushCassette();
    t("索引: 録るたびに足される", nearestEntryIndexed(dir, "brain_full", { problem: "p6" }, "x")?.tag.problem === "p6");
    // 2026-12-09 作業員L2（統括役の頼み②）: 同じ鍵の書き直し（答えを足すだけ）は索引に足さない・重なりは1回で外す
    {
      const file = nearIndexFile(dir, "brain_full");
      const n0 = readFileSync(file, "utf8").split("\n").filter(Boolean).length;
      setCassetteTag({ problem: "p6", rep: "1" });
      await makeCassetteFetch(inner, { mode: "record", dir, stats: stats("record"), env: {}, log: quiet })(URL_A, req("索引に足される録音")); // 同じ鍵に2つ目の答えを足す（ファイルの書き直し）
      await flushCassette();
      t("索引: 同じ鍵に答えを足す書き直しでは行が増えない", readFileSync(file, "utf8").split("\n").filter(Boolean).length === n0);
      const { dedupeIndexText } = await import("../cassette-index");
      const d = dedupeIndexText(`{"k":"a","p":"q1"}
{"k":"b","p":"q2"}
{"k":"a","p":"q1"}
書きかけ

`);
      t("重なりを外す: 4行→2鍵・最初の行を残す・読めない行も外す", d.before === 4 && d.keys.join() === "a,b" && d.text === `{"k":"a","p":"q1"}
{"k":"b","p":"q2"}
`);
      t("重なりを外す: 空は空", dedupeIndexText("").text === "" && dedupeIndexText("").before === 0);
    }
  }
  rmSync(dir, { recursive: true, force: true });

  // ── 名簿（2026-12-09 作業員L2・統括役の頼み）: 物件検索の試験の6本のうち入力だけに効く4本だけ
  {
    for (const n of ["PREF_MAP_BRAIN", "PREF_MAP_MOVE_IN", "PREF_MAP_AREA_UNREAD", "SEARCH_RESULT_PREF_LINE"]) t(`名簿に入る: ${n}`, INPUT_ONLY_SWITCHES.has(n));
    for (const n of ["BRAIN_COND_OBJECT_SOURCE", "CONDITION_RENT_NO_MAN"]) t(`名簿に入らない（答えの後ろで分かれる）: ${n}`, !INPUT_ONLY_SWITCHES.has(n));
    const same = [row("q1", ["p1"])];
    t("既定の名簿: PREF_MAP_BRAIN＋PREF_MAP_MOVE_IN だけの on は外す候補", compareProbe({ ids: ["q1"], off: same, on: same, onSwitches: ["PREF_MAP_BRAIN", "PREF_MAP_MOVE_IN"] }).drop.join() === "q1");
    t("既定の名簿: BRAIN_COND_OBJECT_SOURCE が混ざれば残す", compareProbe({ ids: ["q1"], off: same, on: same, onSwitches: ["PREF_MAP_BRAIN", "BRAIN_COND_OBJECT_SOURCE"] }).drop.length === 0);
    t("既定の名簿: CONDITION_RENT_NO_MAN だけでも残す", compareProbe({ ids: ["q1"], off: same, on: same, onSwitches: ["CONDITION_RENT_NO_MAN"] }).drop.length === 0);
  }

  console.log(`\n${pass} OK / ${fail} NG`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
