// scripts/lib/__tests__/gap-unplaced.test.ts — 付く先の無い穴から新しい土台・地図の案（案だけ）
import { unplacedKindOf, proposeUnplaced, unplacedProposalMd } from "../gap-unplaced";
import { gapKeyOf, type Gap } from "../gap-types";
import type { GapTurn } from "../gap-subdivide";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };
const known = { foundations: new Set(["n.promise", "route.path", "route.now", "n.asks"]), stations: new Set(["proposing", "estimate", "brought_property"]) };
const gap = (o: Partial<Gap>): Gap => { const g0 = { source: "found_gap" as const, foundation: null, scene: "question", station: null, cause: "unknown" as const, what: "x", count: 1, convs: [], examIds: [], firstSeen: "", lastSeen: "", ...o }; return { ...g0, key: gapKeyOf(g0) } as Gap; };
const turns = (n: number, act: string, cust: string, pre = "c"): GapTurn[] => Array.from({ length: n }, (_, i) => ({ conv: `${pre}${i}`, act, axes: { cust } }));

t("土台が空 → 土台の案", unplacedKindOf(gap({}), known) === "foundation");
t("土台が表に無い → 土台の案", unplacedKindOf(gap({ foundation: "n.unknown" }), known) === "foundation");
t("土台が表にある → 付く", unplacedKindOf(gap({ foundation: "n.promise" }), known) === null);
t("駅の穴で駅が空 → 地図の案", unplacedKindOf(gap({ foundation: "route.now", station: null }), known) === "map");
t("駅の穴で駅が地図に無い → 地図の案", unplacedKindOf(gap({ source: "route_misread", foundation: null, station: "renewal" }), known) === "map");
t("分かれ道の印付きでも地図にあれば付く", unplacedKindOf(gap({ foundation: "route.path", station: "分:brought_property" }), known) === null);

{
  const items = [
    { gap: gap({ what: "a" }), turns: turns(3, "返信", "更新の相談") },
    { gap: gap({ what: "b" }), turns: turns(3, "返信", "更新の相談", "d") },
    { gap: gap({ foundation: "n.promise", what: "c" }), turns: turns(9, "返信", "更新の相談", "e") }, // 付く穴は数えない
    { gap: gap({ what: "d" }), turns: turns(4, "AIX:x", "別の話") }, // n<5
  ];
  const ps = proposeUnplaced(items, known);
  t("同じ場面・同じ軸の値で n≥5 だけ", ps.length === 1 && ps[0].n === 6 && ps[0].gaps === 2 && ps[0].value === "更新の相談", ps.map((p) => [p.name, p.n]));
  t("案の中身（3段・物差し・部品の名・持ち主）", !!ps[0].have && ps[0].use.includes("conductor.brief") && ps[0].reflect.includes("writer.reply") && ps[0].measure.includes("返信") && /^BASE_QUESTION_CUST_LINE$/.test(ps[0].part) && ps[0].owner === "統括役が決める", ps[0]);
  t("7割で決まる → 竹内さんの決めは軽く", ps[0].needsOwner === false && ps[0].share === 1);
  t("会話は5つまで", ps[0].convs.length === 5);
}
{
  const mixed = [...turns(3, "返信", "更新"), ...turns(3, "AIX:estimate_sheet", "更新", "z")];
  const ps = proposeUnplaced([{ gap: gap({ foundation: "route.now", station: "renewal" }), turns: mixed }], known);
  t("地図の案・一手が割れる → 竹内さんの決めが要る", ps.length === 1 && ps[0].kind === "map" && ps[0].needsOwner && ps[0].owner === "作業員A" && ps[0].part.startsWith("ROUTE_"), ps[0]);
}
{
  const dup = [{ gap: gap({ what: "a" }), turns: [...turns(3, "返信", "更新"), ...turns(3, "返信", "更新")] }];
  t("同じ番は1回だけ数える", proposeUnplaced(dup, known).length === 0);
}
t("md: 無い時", unplacedProposalMd([]).includes("無し"));
t("md: 案の行", unplacedProposalMd(proposeUnplaced([{ gap: gap({}), turns: turns(5, "返信", "更新") }], known)).includes("部品の名の案"));
console.log(`gap-unplaced: ${pass} 通過 / ${fail} 失敗`);
if (fail) process.exit(1);
