// scripts/lib/root-three.ts（台帳 #1654・根本の3つを外れの型ごとに）の試験。本文・お名前は入れない（札と id だけ）
// 実行: npx tsx scripts/lib/__tests__/root-three.test.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { rootThreeOf, checkRootThree, rootThreeLines, rootThreeGapsOf, typeKeyOf, switchesOfSw, ledgerRowOf, isUnknownExit, VERDICT_JA, type ChainRow, type OverrideRowLite, type BuiltOffDecision, type ThreeOut } from "../root-three";
import { chainOf, CHAIN_LINKS, type ChainInput } from "../reply-miss-chain";
import { OVERRIDE_LEDGER } from "../brain-override-ledger";
import { readChainRows, readBuiltOff } from "../../root-three-check";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra?: unknown) => { if (cond) pass++; else { fail++; console.error("✕", name, extra !== undefined ? JSON.stringify(extra) : ""); } };
const ROOT = join(__dirname, "..", "..", "..");

const LEDGER: OverrideRowLite[] = [
  { id: "B05", layer: "brain", sw: "signal_decided(上書き)・BRAIN_DEMOTE_SIGNAL(下げる)" },
  { id: "X03", layer: "exit", sw: "EXIT_TRIM_TAIL(on)", exit: ["trim_tail"] },
  { id: "F02", layer: "final_check", sw: "always" },
];
const OFF: BuiltOffDecision[] = [{ key: "kb:aaaa1111", p: 1, switches: ["BRAIN_DEMOTE_SIGNAL"] }, { key: "kb:bbbb2222", p: 1, switches: ["SOMETHING_ELSE_X"] }];
let seq = 0;
const R = (first: string, why: string[], doubt = false): ChainRow => ({ id: ++seq, at: "2026-12-20T00:00:00Z", first, broken: [...new Set(why.map((w) => w.split(":")[0]))], why, doubt });

// ── 型の名前 ──
ok("型: 札が同じ層の頭で始まる時は重ねない（final:final:… → final:…）", typeKeyOf(R("final", ["final:final:unknown_exit:other_draft"])) === "final:unknown_exit:other_draft");
ok("型: material:material:… → material:…", typeKeyOf(R("material", ["material:material:fact_not_in_material"])) === "material:fact_not_in_material");
ok("型: override:B05", typeKeyOf(R("override", ["override:B05", "gen:gen:dropped_cta"])) === "override:B05");
ok("型: 切れが無い番は first のまま", typeKeyOf(R("wording", [])) === "wording" && typeKeyOf(R("none", [])) === "none");
ok("型: 最初のつなぎの札（後ろのつなぎの札で決めない）", typeKeyOf(R("material", ["route:av:unexpected", "material:H2"])) === "material:H2");

// ── 台帳の行・スイッチの名前 ──
ok("sw からスイッチの名前（小文字の決まりの名は拾わない）", JSON.stringify(switchesOfSw("signal_decided(上書き)・BRAIN_DEMOTE_SIGNAL(下げる)")) === JSON.stringify(["BRAIN_DEMOTE_SIGNAL"]));
ok("sw が always は名前なし", switchesOfSw("always").length === 0 && switchesOfSw(null).length === 0);
ok("台帳の id で引く", ledgerRowOf("X03", LEDGER)?.id === "X03" && ledgerRowOf("B05", LEDGER)?.id === "B05");
ok("exit:<出口> は台帳の exit で引く・無ければ null", ledgerRowOf("exit:trim_tail", LEDGER)?.id === "X03" && ledgerRowOf("exit:nope", LEDGER) === null);
ok("出口が分からない差の判定", isUnknownExit("final:unknown_exit") && isUnknownExit("final:unknown_exit:rewrite") && !isUnknownExit("final:unknown_exits") && !isUnknownExit("X03"));

// ── 型ごとの3つ ──
const rows: ChainRow[] = [
  // ③→①: override:B05 が5番（台帳の sw のスイッチが止めたままの決めにある）
  ...Array.from({ length: 5 }, () => R("override", ["override:B05"])),
  // ③（①なし）: 出口 X03 が4番（スイッチは止めたままの決めに無い）
  ...Array.from({ length: 4 }, () => R("final", ["final:X03"])),
  // 出口が分からない差: 4番（③の証拠にしない＝3つの外）
  ...Array.from({ length: 4 }, () => R("final", ["final:final:unknown_exit:other_draft"])),
  // ②: 材料 3番
  ...Array.from({ length: 3 }, () => R("material", ["material:material:fact_not_in_material"])),
  // 3つの外: 道 3番
  ...Array.from({ length: 3 }, () => R("route", ["route:av:unexpected"])),
  // 台帳に無い出口: 3番（③・id は exit:…）
  ...Array.from({ length: 3 }, () => R("final", ["final:exit:mystery_exit"])),
  // 迷い: override:B05 の型だが迷い 2番（型の数に入れない）
  R("override", ["override:B05"], true), R("override", ["override:B05"], true),
  // 少ない型（minN 未満）
  R("aix", ["aix:picker"]),
];
const outs = rootThreeOf(rows, LEDGER, OFF);
const by = (t: string) => outs.find((o) => o.type === t);
ok("① override:B05: 決めたのに届いていない（決めの key とスイッチ）", by("override:B05")?.verdict === "decided" && JSON.stringify(by("override:B05")?.decided) === JSON.stringify({ keys: ["kb:aaaa1111"], switches: ["BRAIN_DEMOTE_SIGNAL"] }), by("override:B05"));
ok("① の型の迷いは別に数える（n 5・迷い 2）", by("override:B05")?.n === 5 && by("override:B05")?.doubt === 2);
ok("③ final:X03: 上書き（①なし）", by("final:X03")?.verdict === "override" && by("final:X03")?.override.ids.join() === "X03" && by("final:X03")?.decided.keys.length === 0, by("final:X03"));
ok("③ final:X03: 台帳のスイッチは ③ に出るが、止めたままの決めに無いので ① のスイッチにしない", by("final:X03")?.override.switches.join() === "EXIT_TRIM_TAIL" && by("final:X03")?.decided.switches.length === 0, by("final:X03"));
ok("出口が分からない差は ③ にしない＝3つの外", by("final:unknown_exit:other_draft")?.verdict === "other" && by("final:unknown_exit:other_draft")?.override.n === 0);
ok("② material:fact_not_in_material: 材料", by("material:fact_not_in_material")?.verdict === "material" && by("material:fact_not_in_material")?.material.keys.join() === "material:fact_not_in_material");
ok("3つの外: route:av:unexpected", by("route:av:unexpected")?.verdict === "other");
ok("台帳に無い出口は ③（id は exit:…・スイッチなし）", by("final:exit:mystery_exit")?.verdict === "override" && by("final:exit:mystery_exit")?.override.ids.join() === "exit:mystery_exit");
ok("minN 未満の型は出さない", !by("aix:picker"));
ok("件数の多い順（同数は名前の順）", outs.map((o) => o.n).join() === "5,4,4,3,3,3" && outs[1].type < outs[2].type, outs.map((o) => `${o.type}:${o.n}`));
ok("例の番の id は3つまで", outs.every((o) => o.exampleIds.length <= 3 && o.exampleIds.length > 0));
ok("自己点検: 正しい出力は問題なし", checkRootThree(rows, outs).length === 0, checkRootThree(rows, outs));

// ── 自己点検が悪い出力を止める ──
{
  const bad1: ThreeOut[] = outs.map((o) => (o.type === "final:X03" ? { ...o, n: 999 } : o));
  ok("自己点検: 型の数の和が番を超えたら止める", checkRootThree(rows, bad1).some((e) => /超える/.test(e)));
  const bad2: ThreeOut[] = outs.map((o) => (o.type === "final:X03" ? { ...o, material: { n: 9, keys: [] } } : o));
  ok("自己点検: ② が型の数を超えたら止める", checkRootThree(rows, bad2).some((e) => /final:X03/.test(e)));
  const bad3: ThreeOut[] = outs.map((o) => (o.type === "final:X03" ? { ...o, decided: { keys: ["kb:x"], switches: ["NOT_FROM_LEDGER"] } } : o));
  ok("自己点検: ① のスイッチが ③ の台帳から来ていなければ止める", checkRootThree(rows, bad3).some((e) => /台帳の行から来ていない/.test(e)));
  const bad4: ThreeOut[] = outs.map((o) => (o.type === "final:X03" ? { ...o, verdict: "decided" as const } : o));
  ok("自己点検: ① なのに決めの key が無ければ止める", checkRootThree(rows, bad4).some((e) => /決めの key が無い/.test(e)));
}

// ── 朝の行と台帳の案 ──
{
  const lines = rootThreeLines(outs, { rows: rows.length, doubt: 2 });
  ok("朝の行: 頭に ①③②・3つの外の数", /① 1・③ 2・② 1・3つの外 2/.test(lines[0]), lines[0]);
  ok("朝の行: 型ごとに1行", lines.length === outs.length + 1);
  const gaps = rootThreeGapsOf(outs);
  ok("台帳の案: ① と ③ の5番以上だけ（override:B05 の1つ）", gaps.length === 1 && gaps[0].title.startsWith("根本の3つ override:B05: ① 決めたのに届いていない（"), gaps.map((g) => g.title));
  ok("台帳の案: 題の頭（「（」の前）に数を入れない＝毎朝重ならない", !/\d番/.test(gaps[0].title.split("（")[0]));
  ok("台帳の案: FoundGap の鍵（title・owner・next）", gaps.every((g) => g.title && g.owner && g.next.includes("証拠")));
  ok("台帳の案: minN を下げれば ③ も入る", rootThreeGapsOf(outs, { minN: 3 }).length === 3);
  ok("判定の名前は4つ", Object.keys(VERDICT_JA).length === 4);
}

// ── 本物の鎖の決め方（reply-miss-chain の chainOf）から型が作れる（札の形がずれたら止める） ──
{
  const base: ChainInput = { id: 1, at: "2026-12-20T00:00:00Z", hasDecision: true, av: null, fc: null, goldAnatomy: null, goldRule: null, pickerMiss: null, rc: null, hnet: null };
  const o1 = chainOf({ ...base, rc: [{ layer: "override", key: "B05" }] });
  ok("本物の鎖: override の札 → 型 override:B05", typeKeyOf(o1) === "override:B05", o1);
  const o2 = chainOf({ ...base, rc: [{ layer: "final", key: "final:unknown_exit:rewrite" }] });
  ok("本物の鎖: final の札 → 型 final:unknown_exit:rewrite（重ねない）", typeKeyOf(o2) === "final:unknown_exit:rewrite", o2);
  const o3 = chainOf({ ...base, rc: [{ layer: "material", key: "material:fact_not_in_material" }] });
  ok("本物の鎖: material の札 → 型 material:fact_not_in_material", typeKeyOf(o3) === "material:fact_not_in_material", o3);
  ok("本物の鎖のつなぎに material・override・final がある", ["material", "override", "final"].every((l) => (CHAIN_LINKS as ReadonlyArray<string>).includes(l)));
}

// ── 入れ物: 本物の台帳の行は id と sw を持ち、①の結び目（スイッチの名前）を持つ行がある ──
{
  ok("本物の台帳: 全部の行に id と sw", OVERRIDE_LEDGER.every((r) => /^[BPXFD]\d{2}$/.test(r.id) && typeof r.sw === "string"));
  const withSw = OVERRIDE_LEDGER.filter((r) => switchesOfSw(r.sw).length > 0).length;
  ok("本物の台帳: スイッチの名前を持つ行が5以上（①を結べる）", withSw >= 5, withSw);
  ok("本物の台帳: id は重ならない", new Set(OVERRIDE_LEDGER.map((r) => r.id)).size === OVERRIDE_LEDGER.length);
}

// ── 台本の読み ──
{
  const { rows: rr, bad } = readChainRows(['{"id":3,"conv":"abcd1234","at":"x","first":"override","broken":["override"],"why":["override:B05"],"doubt":false}', "", "{壊れた", '{"id":"x","first":"a","why":[]}'].join("\n"));
  ok("鎖の出力の読み: 正しい行だけ・壊れた行を数える", rr.length === 1 && rr[0].id === 3 && bad === 2, { rr, bad });
  const bo = readBuiltOff(JSON.stringify({ builtOff: [{ key: "kb:1", p: 1, switches: ["A_B"], ledger: [12] }, { key: 3, switches: [] }, { key: "kb:2" }] }));
  ok("止めたままの読み: key とスイッチのある物だけ", bo.length === 1 && bo[0].key === "kb:1" && bo[0].switches.join() === "A_B");
  const src = readFileSync(join(ROOT, "scripts", "check-decisions-reflected.ts"), "utf8");
  ok("決めの台本の --json は builtOff に switches を書く（読みの前提）", /builtOff: r\.builtOff\.map\(\(x\) => \(\{ key: x\.d\.key,[^}]*switches: x\.v\.switches/.test(src));
  const chainSrc = readFileSync(join(ROOT, "scripts", "reply-miss-chain.ts"), "utf8");
  ok("鎖の台本の --json は1行1番で id・first・why・doubt を書く（読みの前提）", /rows\.push\(\{ id: o\.id,[^}]*first: o\.first,[^}]*why: o\.why,[^}]*doubt: !!o\.doubt/.test(chainSrc));
}

console.log(`root-three: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
