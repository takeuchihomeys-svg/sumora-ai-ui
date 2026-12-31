// 2026-12-31 作業員W2（台帳 #2175 ③-3 (a)・統括役 12/31 23時台「書き手への字が1字も変わらない事は、単体の試験で止めてください（あなたの案のとおり）。
//   記録だけの直しなので、対の試験は積みません（LLM 0）」）:
//   判断書の合うに足す行（スイッチ SUBSTATE_MATCH_ADD・既定 off・ROUTE_SUBSTATE_ALSO_AT の入れ子）を on にしても、書き手に渡る欄
//   （routeBriefSection の at_match 以外の全部＝目的・中期・長期・仕込み・深さ・言い回し・usable／routeAimNoteForWriter／compose-brief-roles の役目ごとの1行）が
//   全部の状態 × 駅 × 分かれ道で1字も変わらない事、変わるのは at_match だけで、それが足す行の 札@駅 だけな事を止める。
//   変異: 許しの名簿を all にすると足す行も書き手に届く＝この試験が守っている物（許しの名簿の外の札だけを足す）を確かめる。
// 実行: npx tsx app/lib/__tests__/substate-match-add.test.ts
import assert from "node:assert/strict";
import { SUBSTATES } from "../apply-route-substate";
import { ROUTE_NODES, ROUTE_BRANCHES } from "../apply-route-map";
import { routeBriefSection, routeAimNoteForWriter, SUBSTATE_ALSO_AT, SUBSTATE_ALSO_AT_ADD, SUBSTATE_ALLOW_DEFAULT, SUBSTATE_ALLOW_DEFAULT_V2 } from "../route-record";
import { briefLineForRole } from "../compose-brief-roles";
import { ROLE_TO_PROD_EL } from "../compose-brief-uptake";
import type { SubRole } from "../decided-subfields";

let n = 0;
const ok = (name: string, cond: boolean, info?: unknown) => { n++; assert.ok(cond, `${name}${info === undefined ? "" : ` ${JSON.stringify(info)}`}`); };
type Env = Record<string, string | undefined>;
type Section = ReturnType<typeof routeBriefSection>;

// 足す行（合うの列の外）＝正本の足すの列から（決め打ちしない）
const ADD_PAIRS = [...new Set(Object.entries(SUBSTATE_ALSO_AT_ADD).flatMap(([id, xs]) => xs.filter((x) => !(SUBSTATE_ALSO_AT[id] ?? []).includes(x)).map((x) => `${id}@${x}`)))].sort();
ok("足す行は 5 つ（正本の足すの列・01/01 イで網 v2 の札だけの 審査の不安@ピックアップ を外した）", ADD_PAIRS.length === 5 && !ADD_PAIRS.includes("apply_screening_worry@pickup"), ADD_PAIRS);
ok("足す行の札はどれも許しの名簿（v1・v2）の外", ADD_PAIRS.every((p) => { const id = p.split("@")[0]; return !SUBSTATE_ALLOW_DEFAULT.includes(id) && !SUBSTATE_ALLOW_DEFAULT_V2.includes(id); }), ADD_PAIRS);

const ROLES = Object.keys(ROLE_TO_PROD_EL) as SubRole[];
ok("役目の一覧が取れる", ROLES.length >= 5, ROLES);
const nodes: (string | null)[] = [null, ...Object.keys(ROUTE_NODES)];
const branches: (string | null)[] = [null, ...Object.keys(ROUTE_BRANCHES)];
/** at_match だけを伏せた欄（ほかは1字も同じであるべき） */
const strip = (s: Section): string => (s ? JSON.stringify({ ...s, substate: s.substate ? { ...s.substate, at_match: null } : null }) : "null");
/** 書き手に渡る字（地図の今の状態の塊＋役目ごとの1行の全部） */
const writerOf = (s: Section): string => [routeAimNoteForWriter({ route: s }), ...ROLES.map((r) => briefLineForRole({ conductor_brief: { route: s } }, r) ?? "")].join("\u0001");

function compare(base: Env) {
  const on: Env = { ...base, SUBSTATE_MATCH_ADD: "on" };
  let combos = 0, sectionDiff = 0, writerDiff = 0, atDiff = 0, usableAny = 0;
  const atPairs = new Set<string>(); const bad: string[] = [];
  for (const s of SUBSTATES) for (const node of nodes) for (const branch of branches) {
    combos++;
    const meta = { apply_route: { node, branch, substate: s.id, next: "x" } };
    const a = routeBriefSection(meta, base), b = routeBriefSection(meta, on);
    if (strip(a) !== strip(b)) { sectionDiff++; if (bad.length < 5) bad.push(`欄 ${s.id}|${node}|${branch}`); }
    if (writerOf(a) !== writerOf(b)) { writerDiff++; if (bad.length < 5) bad.push(`字 ${s.id}|${node}|${branch}`); }
    if ((a?.substate?.at_match ?? null) !== (b?.substate?.at_match ?? null)) { atDiff++; atPairs.add(`${s.id}@${node}`); }
    if (b?.substate?.usable) usableAny++;
  }
  return { combos, sectionDiff, writerDiff, atDiff, atPairs: [...atPairs].sort(), usableAny, bad };
}

// ① 本番と同じ形（隣の駅 on・網 v1 の許しの名簿）
const prod = compare({ ROUTE_SUBSTATE_ALSO_AT: "on" });
ok(`本番の形: 書き手に渡る欄と字は全通りで同じ（${prod.combos} 通り・欄の差 0・字の差 0）`, prod.sectionDiff === 0 && prod.writerDiff === 0, prod.bad);
ok("本番の形: 変わるのは at_match だけで、足す行の 札@駅 の5つちょうど（空の試験でない）", prod.atDiff > 0 && JSON.stringify(prod.atPairs) === JSON.stringify(ADD_PAIRS), prod.atPairs);
ok("本番の形: 使える状態（usable）は on でも出る（書き手に渡る欄そのものは作られている＝比べが空でない）", prod.usableAny > 0, prod.usableAny);
// ② 網 v2 の許しの名簿（ROUTE_SUBSTATE_NET_V2=on）・少ない状態も使う（ROUTE_SUBSTATE_FEW=on）でも同じ
for (const extra of [{ ROUTE_SUBSTATE_NET_V2: "on" }, { ROUTE_SUBSTATE_FEW: "on" }, { ROUTE_SUBSTATE_NET_V2: "on", ROUTE_SUBSTATE_FEW: "on" }] as Env[]) {
  const c = compare({ ROUTE_SUBSTATE_ALSO_AT: "on", ...extra });
  ok(`${JSON.stringify(extra)}: 書き手に渡る欄と字は同じ・変わるのは足す行の at_match だけ`, c.sectionDiff === 0 && c.writerDiff === 0 && JSON.stringify(c.atPairs) === JSON.stringify(ADD_PAIRS), { bad: c.bad, at: c.atPairs });
}
// ③ 入れ子: 隣の駅が off なら足す行は何も変えない（at_match も）
const nest = compare({});
ok("入れ子: 隣の駅 off の時は足す行を on にしても at_match も字も同じ", nest.atDiff === 0 && nest.sectionDiff === 0 && nest.writerDiff === 0, nest.atPairs);
// ④ 変異: 許しの名簿を all にすると、足す行の札も使える状態になり書き手の字が変わる（この試験が守っている物＝名簿の外の札だけを足す）
const allow = compare({ ROUTE_SUBSTATE_ALSO_AT: "on", ROUTE_SUBSTATE_ALLOW: "all", ROUTE_SUBSTATE_FEW: "on" });
ok("変異: ROUTE_SUBSTATE_ALLOW=all だと足す行で書き手の字が変わる（名簿の外の札だけを足す訳）", allow.writerDiff > 0, allow.writerDiff);

console.log(`substate-match-add ok ${n}`);
