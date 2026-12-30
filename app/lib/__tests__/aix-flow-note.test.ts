// 「押した AIX と流れ」の文のテスト（自己完結ハーネス）
// 実行: npx tsx app/lib/__tests__/aix-flow-note.test.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildAixFlowNote, buildAixTransitionMap, STRATEGY_FLOW_LINE, AIX_FLOW_OLD_MAP_DROP_SWITCH, aixFlowOldMapDropOn } from "../aix-flow-note";

let passed = 0, failed = 0; const failures: string[] = []; let current = "";
function describe(name: string, fn: () => void) { current = name; fn(); }
function it(name: string, fn: () => void) {
  try { fn(); passed++; console.log(`  ✓ ${current} › ${name}`); }
  catch (e) { failed++; failures.push(`${current} › ${name}`); console.log(`  ✗ ${current} › ${name}\n      ${e instanceof Error ? e.message : String(e)}`); }
}
const has = (s: string, sub: string) => { if (!s.includes(sub)) throw new Error(`expected to include「${sub}」\n${s}`); };
const hasNot = (s: string, sub: string) => { if (s.includes(sub)) throw new Error(`expected NOT to include「${sub}」\n${s}`); };
const eq = (a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`expected ${JSON.stringify(b)} got ${JSON.stringify(a)}`); };

// 2026-09-23 10:00 JST を「今」にする
const NOW = Date.parse("2026-09-23T01:00:00Z");
const map = buildAixTransitionMap([
  { from_aix_type: "property_check_result", to_aix_type: "viewing_invite", count: 12 },
  { from_aix_type: "property_check_result", to_aix_type: "estimate_sheet", count: 8 },
  { from_aix_type: "property_check_result", to_aix_type: "property_send", count: 11 },
  { from_aix_type: "property_check_result", to_aix_type: "application_push", count: 6 },
  { from_aix_type: "estimate_sheet", to_aix_type: "application_push", count: 13 },
]);
// 新→旧（brain-core の読み出し順）。実物の並び: 物件送付 → オススメ → 物件確認した（募集終了）
const logs = [
  { aix_type: "property_check_result", created_at: "2026-09-22T23:30:00Z", template_name: null, check_pattern: "unavailable" },
  { aix_type: "property_recommendation", created_at: "2026-09-22T05:00:00Z", template_name: "1件特にオススメ" },
  { aix_type: "property_send", created_at: "2026-09-22T04:50:00Z" },
  { aix_type: "property_send", created_at: "2026-09-20T04:50:00Z" },
];

describe("流れの文", () => {
  const n = buildAixFlowNote(logs, map, { nowMs: NOW });
  it("直近3件を新→旧で、結果と時刻・何時間前つきで並べる", () => {
    has(n.recentAixSeqText, "【直近AIXアクション（新→旧順）】最新:property_check_result(結果:unavailable)[9/23 08:30・2時間前]");
    has(n.recentAixSeqText, "2回前:property_recommendation(1件特にオススメ)");
    has(n.recentAixSeqText, "3回前:property_send");
  });
  it("使った種類は回数と最後の時刻つき（重複なし）", () => {
    eq(n.usedAixTypes, ["property_check_result", "property_recommendation", "property_send"]);
    has(n.text, "property_send×2回（最後 9/22 13:50・");
    has(n.text, "【会話全体で使用済みのAIXアクション（回数と最後に押した時刻）】");
  });
  it("成約実績の次打ちマップは直近 AIX から上位3件（count 順は渡した順のまま）", () => {
    has(n.text, "【成約実績・次打ちマップ】直近AIXが property_check_result の場合、成約会話ではviewing_inviteが12回・estimate_sheetが8回・property_sendが11回");
    has(n.text, "推奨候補");
  });
  it("自己ループ警告は property_check_result が2回以上連続の時だけ", () => {
    eq(n.pcrLoopWarning, "");
    const loop = buildAixFlowNote([logs[0], { ...logs[0], created_at: "2026-09-22T20:00:00Z" }, logs[1]], map, { nowMs: NOW });
    has(loop.pcrLoopWarning, "直近2回連続");
    has(loop.text, "自己ループ警告");
  });
  it("AIX が1つも無ければ空", () => {
    const e = buildAixFlowNote([], map, { nowMs: NOW });
    eq(e.text, ""); eq(e.recentAixSeqText, ""); eq(e.usedAixTypes, []);
  });
  it("待ちのルール（物件送付直後の反応待ちは aix:null）を消していない", () => has(n.text, "物件送付直後で顧客の反応がまだ無い場合は aix:null"));
});

describe("戦略の層に足す1行", () => {
  it("成約の典型順（黄金フロー）と同じ並びで、物件確認が『お客様が物件を持ってきたら』の位置にある", () => {
    has(STRATEGY_FLOW_LINE, "条件 → 物件送付 → オススメ →（お客様が物件を持ってきたら）募集状況の確認 → 見積書 → 内覧 → 待ち合わせ → 申込");
  });
  it("押した AIX・行動台帳を踏まえ、押した物を Step に書かない", () => {
    has(STRATEGY_FLOW_LINE, "【この会話で押した AIX】"); has(STRATEGY_FLOW_LINE, "【行動台帳】"); has(STRATEGY_FLOW_LINE, "もう一度書かず");
  });
  it("次打ちマップは推奨候補・先走らない（必須の形にしない）", () => {
    has(STRATEGY_FLOW_LINE, "推奨候補"); has(STRATEGY_FLOW_LINE, "先走らない"); hasNot(STRATEGY_FLOW_LINE, "必ず");
  });
});

// 2026-12-30 作業員W1（台帳 #1727 案④ (0)・統括役 12/30 13時台「試験は純関数の on/off と、2か所（毎回の分析・戦略の層）とも注が消えることを見る形で」）:
//   古い表を外すスイッチ AIX_FLOW_OLD_MAP_DROP。見る事: ①純関数の on/off ②brain-core の呼び方（env を渡さない）でも段階の口と env の =on で効く
//   ③on の注は地図の1行だけが消えて、ほかは1字も変わらない ④brain-core の2か所は、どちらもこの関数で作った地図だけを注に渡す（ソースの形）＝on で2か所とも消える ⑤壊し

/** brain-core の流れの注の2か所の形の点検（ソースの字だけで見る・空なら合格）。地図をこの関数を通さずに作る・注の呼び出しが増える・地図に後から足すと理由が出る */
function flowSiteProblems(src: string): string[] {
  const bad: string[] = [];
  const maps = [...src.matchAll(/\bbuildAixFlowNote\(\s*[A-Za-z_$][\w$]*\s*,\s*([A-Za-z_$][\w$]*)\s*[,)]/g)].map((m) => m[1]);
  if (maps.length !== 2) bad.push(`注を作る呼び出しが ${maps.length} か所（毎回の分析と戦略の層の 2 でない）`);
  for (const name of maps) {
    const defs = [...src.matchAll(new RegExp(`\\bconst\\s+${name}\\s*(?::\\s*AixTransitionMap\\s*)?=\\s*buildAixTransitionMap\\(`, "g"))].length;
    if (defs !== 1) bad.push(`${name} が buildAixTransitionMap で作られていない（${defs}）`);
    const uses = [...src.matchAll(new RegExp(`\\b${name}\\b`, "g"))].length;
    if (uses !== 2) bad.push(`${name} が作る所と注に渡す所の外でも使われている（${uses} 回）`);
  }
  const calls = [...src.matchAll(/\bbuildAixTransitionMap\(/g)].length;
  if (calls !== maps.length) bad.push(`buildAixTransitionMap の呼び出し ${calls} と注の地図 ${maps.length} が合わない`);
  const reads = [...src.matchAll(/\.from\(\s*["'`]aix_transition_stats["'`]\s*\)/g)].length;
  if (reads > 2) bad.push(`aix_transition_stats を読む所が ${reads} か所（2 より多い＝別の道で古い表が渡る恐れ）`);
  return bad;
}

describe("古い表を外す（AIX_FLOW_OLD_MAP_DROP・#1727 案④ (0)）", () => {
  // 12/30 の表と同じ向きの行（1位が自分自身・物件送付→オススメ）
  const rows = [
    { from_aix_type: "property_check_result", to_aix_type: "property_check_result", count: 62 },
    { from_aix_type: "property_check_result", to_aix_type: "property_send", count: 41 },
    { from_aix_type: "property_send", to_aix_type: "property_recommendation", count: 165 },
  ];
  const ON = { [AIX_FLOW_OLD_MAP_DROP_SWITCH]: "on" };
  /** 本番と同じ形（スイッチは全体で on・brain-core は env を渡さない）で走らせる。注の地図の1行の外の所がスイッチを読んでいないかも見える */
  function underGlobalOn<T>(fn: () => T): T {
    const g = globalThis as { __switchStagedOn?: unknown };
    const keepFn = g.__switchStagedOn;
    const keepEnv = process.env.AIX_FLOW_OLD_MAP_DROP;
    try {
      delete g.__switchStagedOn;
      process.env.AIX_FLOW_OLD_MAP_DROP = "on";
      return fn();
    } finally {
      if (keepFn) g.__switchStagedOn = keepFn; else delete g.__switchStagedOn;
      if (keepEnv === undefined) delete process.env.AIX_FLOW_OLD_MAP_DROP; else process.env.AIX_FLOW_OLD_MAP_DROP = keepEnv;
    }
  }
  it("名前は AIX_FLOW_OLD_MAP_DROP（KEY・SECRET・TOKEN を使わない）", () => {
    eq(AIX_FLOW_OLD_MAP_DROP_SWITCH, "AIX_FLOW_OLD_MAP_DROP");
    if (/KEY|SECRET|TOKEN/.test(AIX_FLOW_OLD_MAP_DROP_SWITCH)) throw new Error("名前に KEY・SECRET・TOKEN が入っている");
  });
  it("off（何も無い・off・空・on 以外の字）は今と同じ地図", () => {
    const before = buildAixTransitionMap(rows, {});
    eq(Object.keys(before), ["property_check_result", "property_send"]);
    eq(before.property_check_result, [{ to: "property_check_result", count: 62 }, { to: "property_send", count: 41 }]);
    for (const env of [{}, { AIX_FLOW_OLD_MAP_DROP: "off" }, { AIX_FLOW_OLD_MAP_DROP: "" }, { AIX_FLOW_OLD_MAP_DROP: "yes" }, { AIX_FLOW_OLD_MAP_DROP: "1" }]) {
      eq(buildAixTransitionMap(rows, env), before);
      eq(aixFlowOldMapDropOn(env), false);
    }
  });
  it("on は行に関係なく空の地図（=on・前後の空白・大文字も on）", () => {
    for (const env of [ON, { AIX_FLOW_OLD_MAP_DROP: " ON " }]) {
      eq(buildAixTransitionMap(rows, env), {});
      eq(aixFlowOldMapDropOn(env), true);
    }
    eq(buildAixTransitionMap([], ON), {});
  });
  it("on の注は【成約実績・次打ちマップ】の1行だけが消え、ほかは1字も変わらない", () => {
    const offN = buildAixFlowNote(logs, buildAixTransitionMap(rows, {}), { nowMs: NOW });
    const onN = buildAixFlowNote(logs, buildAixTransitionMap(rows, ON), { nowMs: NOW });
    has(offN.text, "【成約実績・次打ちマップ】直近AIXが property_check_result の場合、成約会話ではproperty_check_resultが62回・property_sendが41回");
    hasNot(onN.text, "【成約実績・次打ちマップ】");
    hasNot(onN.text, "成約会話では");
    const seg = /\n【成約実績・次打ちマップ】[^\n]*/.exec(offN.text)?.[0] ?? "";
    if (!seg) throw new Error("off の注に地図の1行が無い");
    eq(onN.text, offN.text.replace(seg, ""));
    eq(onN.recentAixSeqText, offN.recentAixSeqText);
    eq(onN.pcrLoopWarning, offN.pcrLoopWarning);
    eq(onN.usedAixTypes, offN.usedAixTypes);
    has(onN.text, "【直近AIXアクション（新→旧順）】最新:property_check_result(結果:unavailable)");
    has(onN.text, "【会話全体で使用済みのAIXアクション（回数と最後に押した時刻）】");
    has(onN.text, "物件送付直後で顧客の反応がまだ無い場合は aix:null");
    const onG = underGlobalOn(() => buildAixFlowNote(logs, buildAixTransitionMap(rows), { nowMs: NOW }));
    eq(onG.text, onN.text);
    eq(onG.recentAixSeqText, onN.recentAixSeqText);
    eq(onG.pcrLoopWarning, onN.pcrLoopWarning);
    eq(onG.usedAixTypes, onN.usedAixTypes);
  });
  it("on でも自己ループ警告は残る（物件確認した が2回続いた時）", () => {
    const loopLogs = [logs[0], { ...logs[0], created_at: "2026-09-22T20:00:00Z" }, logs[1]];
    const offN = buildAixFlowNote(loopLogs, buildAixTransitionMap(rows, {}), { nowMs: NOW });
    const onN = buildAixFlowNote(loopLogs, buildAixTransitionMap(rows, ON), { nowMs: NOW });
    has(onN.pcrLoopWarning, "直近2回連続");
    has(onN.text, "自己ループ警告");
    has(offN.text, "成約会話ではproperty_check_resultが62回"); // off は警告と逆向きの1位（自分自身）を並べていた＝外す訳
    hasNot(onN.text, "成約会話では");
    const onG = underGlobalOn(() => buildAixFlowNote(loopLogs, buildAixTransitionMap(rows), { nowMs: NOW }));
    has(onG.pcrLoopWarning, "直近2回連続");
    eq(onG.text, onN.text);
  });
  it("AIX が1つも無い会話は on でも off でも空（今と同じ）", () => {
    eq(buildAixFlowNote([], buildAixTransitionMap(rows, ON), { nowMs: NOW }).text, "");
    eq(buildAixFlowNote([], buildAixTransitionMap(rows, {}), { nowMs: NOW }).text, "");
  });
  it("brain-core の呼び方（env を渡さない）でも、env の =on と本番の段階の口（globalThis.__switchStagedOn）の両方で効く", () => {
    type StagedFn = (name: string, env: Record<string, string | undefined>, d: { kind: "off" } | { kind: "all" }) => boolean;
    const g = globalThis as { __switchStagedOn?: StagedFn };
    const keepFn = g.__switchStagedOn;
    const keepEnv = process.env.AIX_FLOW_OLD_MAP_DROP;
    try {
      delete g.__switchStagedOn;
      delete process.env.AIX_FLOW_OLD_MAP_DROP;
      eq(Object.keys(buildAixTransitionMap(rows)).length, 2);
      process.env.AIX_FLOW_OLD_MAP_DROP = "on";
      eq(buildAixTransitionMap(rows), {});
      delete process.env.AIX_FLOW_OLD_MAP_DROP;
      const asked: string[] = [];
      g.__switchStagedOn = (name, _env, d) => { asked.push(`${name}:${d.kind}`); return name === "AIX_FLOW_OLD_MAP_DROP"; };
      eq(buildAixTransitionMap(rows), {});
      eq(asked, ["AIX_FLOW_OLD_MAP_DROP:off"]); // 既定 off の形で段階に聞く
      g.__switchStagedOn = () => false;
      eq(Object.keys(buildAixTransitionMap(rows)).length, 2);
    } finally {
      if (keepFn) g.__switchStagedOn = keepFn; else delete g.__switchStagedOn;
      if (keepEnv === undefined) delete process.env.AIX_FLOW_OLD_MAP_DROP; else process.env.AIX_FLOW_OLD_MAP_DROP = keepEnv;
    }
  });
  const coreSrc = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8").replace(/\r\n/g, "\n");
  it("brain-core の2か所（毎回の分析・戦略の層）は、どちらもこの関数で作った地図だけを注に渡す＝on で2か所とも消える", () => {
    eq(flowSiteProblems(coreSrc), []);
    has(coreSrc, "const aixFlow = buildAixFlowNote(aixLogs, aixTransitionMap);");
    has(coreSrc, "const aixFlowText = buildAixFlowNote(strategyAixLogs, strategyTransitionMap).text;");
  });
  it("壊し: 地図をこの関数を通さずに作る・注の呼び出しが増える・地図に後から足す・古い表を別に読む と点検が止める", () => {
    const muts: Array<[string, string, string]> = [
      ["戦略の層の地図を直に作る", "buildAixTransitionMap((transitionRes.data", "((transitionRes.data"],
      ["毎回の分析の地図を空の物にすり替える", "const aixTransitionMap: AixTransitionMap = buildAixTransitionMap(", "const aixTransitionMap: AixTransitionMap = {}; void buildAixTransitionMap("],
      ["注の呼び出しを1つ増やす", "const aixFlowText = buildAixFlowNote(strategyAixLogs, strategyTransitionMap).text;", "const aixFlowText = buildAixFlowNote(strategyAixLogs, strategyTransitionMap).text; const aixFlowText2 = buildAixFlowNote(strategyAixLogs, otherMap).text;"],
      ["地図に後から足す", "const aixFlow = buildAixFlowNote(aixLogs, aixTransitionMap);", "aixTransitionMap.x = []; const aixFlow = buildAixFlowNote(aixLogs, aixTransitionMap);"],
      ["古い表を別に読む", "const aixFlow = buildAixFlowNote(aixLogs, aixTransitionMap);", "void supabase.from(\"aix_transition_stats\"); const aixFlow = buildAixFlowNote(aixLogs, aixTransitionMap);"],
    ];
    for (const [why, a, b] of muts) {
      if (!coreSrc.includes(a)) throw new Error(`壊しの目印が brain-core に無い（${why}）: ${a}`);
      if (flowSiteProblems(coreSrc.replace(a, b)).length === 0) throw new Error(`止まらない（${why}）`);
    }
  });
});


console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) { console.log(failures.map((f) => `- ${f}`).join("\n")); process.exit(1); }
