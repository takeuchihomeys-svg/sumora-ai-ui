// app/lib/__tests__/kb-tree-attach.test.ts — 設計知見の決めを親6本の木へつなぐ案（純関数・台帳 #1636）
// 実行: npx tsx app/lib/__tests__/kb-tree-attach.test.ts
import { KB_TREE_ROOTS, rootIds, rootLabel, treeTop, labelerOf, voteRoot, attachTargetsOf, treeDecisionCounts, treeDecisionLines, neighborsLocal, type TreeLink } from "../kb-tree-attach";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };

const [A, B, C, D] = KB_TREE_ROOTS.map((r) => r.id);
const link = (id: string, parent: string | null, priority: number | null, is_current: boolean | null = true): TreeLink => ({ id, parent, priority, is_current });
const rows: TreeLink[] = [
  ...KB_TREE_ROOTS.map((r) => link(r.id, null, 0)),
  link("p0-child", D, 0),            // 親6本の下の P0
  link("x1", A, 1), link("x2", "x1", 1), link("x3", "p0-child", 1),
  link("extra-p0", null, 0),         // 親6本の外の P0
  link("y1", "extra-p0", 1),
  link("lone", null, 1),             // 親の無い P1
  link("kid", "lone", 1), link("kid2", "lone", 1), // 鎖の上が親の無い P1
  link("old", null, 1, false), link("z1", "old", 1), // 鎖の上が退役
  link("c1", "c2", 1), link("c2", "c1", 1),        // 輪
  link("p2top", null, 2), link("p2kid", "p2top", 1),
  link("p3top", null, 3), link("p3kid", "p3top", 1),
  link("p2lab", A, 2),               // 根に着くが P2＝票に入れない
  link("gone", A, 1, false),         // 根に着くが退役＝票に入れない
];
const byId = new Map(rows.map((r) => [r.id, r]));

// ── 根をたどる ──
t("鎖が親6本に着く（2段）", treeTop("x2", byId).root === A && treeTop("x2", byId).depth === 2);
t("親6本の下の P0 を通って着く", treeTop("x3", byId).root === D);
t("親6本そのものは自分が根", treeTop(B, byId).root === B && treeTop(B, byId).depth === 0);
t("親6本の外の P0 で止まる＝根なし", treeTop("y1", byId).root === null && treeTop("y1", byId).top === "extra-p0");
t("輪は cycle・根なし", treeTop("c1", byId).cycle && treeTop("c1", byId).root === null);
{
  const deep = new Map<string, TreeLink>();
  for (let i = 0; i < 20; i++) deep.set(`d${i}`, link(`d${i}`, i === 19 ? A : `d${i + 1}`, 1));
  deep.set(A, link(A, null, 0));
  t("深すぎる鎖（15段）は根なし", treeTop("d0", deep).root === null && treeTop("d0", deep).depth === 15);
}
t("rootLabel: 親6本は記号と名前・外は8字・無しは —", rootLabel(A) === "A（AIX と返信の分け方）" && rootLabel("extra-p0-xxxx") === "extra-p0" && rootLabel(null) === "—");

// ── 票を入れられる行 ──
{
  const lab = labelerOf(byId);
  t("票: 今の P1 で根に着く行だけ", lab("x1") === A && lab("x2") === A && lab("x3") === D);
  t("票: 親6本そのもの・P2・退役・根に着かない行は入れない", lab(A) === null && lab("p2lab") === null && lab("gone") === null && lab("lone") === null && lab("y1") === null);
}

// ── 近い P1 の多数 ──
{
  const labels = new Map<string, string>();
  for (let i = 0; i < 12; i++) labels.set(`n${i}`, i < 8 ? A : i < 10 ? B : C);
  const lab = (id: string) => labels.get(id) ?? null;
  const nb = (ids: string[], top = 0.9) => ids.map((id, i) => ({ id, similarity: top - i * 0.01 }));
  const a = voteRoot("me", nb(["me", "u1", ...Array.from({ length: 10 }, (_, i) => `n${i}`), "n10", "n11"]), lab);
  t("8本以上が同じ根＝付ける（自分と根の無い行は数えない・上から10本）", a.state === "attach" && a.root === A && a.agree === 8 && a.used === 10, a);
  const r = voteRoot("me", nb(["n0", "n1", "n2", "n3", "n4", "n5", "n6", "n8", "n9", "n10"]), lab);
  t("7本＝要確認（案の根と票）", r.state === "review" && r.root === A && r.agree === 7 && r.votes.length === 3 && /票が割れた（A 7・B 2・C 1）/.test(r.why), r);
  const th = voteRoot("me", nb(["n0", "n1", "n2"]), lab);
  t("10本に足りない＝thin（付けない）", th.state === "thin" && th.used === 3 && th.root === A, th);
  // 近い順に並べ直す（渡す順が乱れていても上から取る）・勝ちは近さの和
  const mixed = [{ id: "n10", similarity: 0.5 }, { id: "n0", similarity: 0.95 }, { id: "n8", similarity: 0.94 }, { id: "n9", similarity: 0.93 }, { id: "n1", similarity: 0.6 }];
  const w = voteRoot("me", mixed, lab, { k: 5, minAgree: 3 });
  t("近い順に並べ直して数える・同じ票は近さの和で勝ち", w.state === "review" && w.root === B && w.votes[0].root === B && w.votes[0].n === 2 && w.votes[1].root === A && w.votes[1].n === 2, w);
  t("線は変えられる（k・minAgree）", voteRoot("me", mixed, lab, { k: 5, minAgree: 2 }).state === "attach");
}

// ── 付け先 ──
{
  const ids = ["x2", "lone", "kid", "kid2", "y1", "z1", "c1", "p2kid", "p3kid"];
  const r = attachTargetsOf(ids, byId);
  t("付け先: 根に着く行は数えない・親の無い P1 は自分・鎖の上の親の無い P1 は1つにまとめる", r.targets.includes("lone") && !r.targets.includes("x2") && r.targets.filter((x) => x === "lone").length === 1 && r.via.get("lone")!.join() === "kid,kid2", r);
  t("付け先: 鎖の上が P2 なら上を付ける・P3 は付けない", r.targets.includes("p2top") && !r.targets.includes("p3top") && r.stuck.some((s) => s.id === "p3kid" && /P3/.test(s.why)), r);
  t("止まる: 退役の上・親6本の外の P0・輪", r.stuck.some((s) => s.id === "z1" && /退役/.test(s.why)) && r.stuck.some((s) => s.id === "y1" && /親6本の外の P0 extra-p0/.test(s.why)) && r.stuck.some((s) => s.id === "c1" && /輪/.test(s.why)), r.stuck);
  t("付け先の数（lone・p2top の2つ）", r.targets.length === 2, r.targets);
  t("止まる理由の種類（数える時の分け）", ["z1:retired", "y1:extra_p0", "c1:cycle", "p3kid:priority"].every((x) => r.stuck.some((s) => `${s.id}:${s.kind}` === x)), r.stuck);
  const deep = new Map<string, TreeLink>();
  for (let i = 0; i < 20; i++) deep.set(`d${i}`, link(`d${i}`, i === 19 ? null : `d${i + 1}`, 1));
  const dr = attachTargetsOf(["d0"], deep);
  t("止まる: 鎖が深すぎる（15段の上を付けない）", dr.targets.length === 0 && dr.stuck[0]?.kind === "deep", dr);
}

// ── 親ごとの決めの入り方 ──
{
  const v = [
    { kbId: "x1", status: "in" as const }, { kbId: "x2", status: "built_off" as const }, { kbId: "x2", status: "not_built" as const },
    { kbId: "x3", status: "in_ledger" as const }, { kbId: A, status: "principle" as const }, { kbId: "lone", status: "not_built" as const },
    { kbId: null, status: "in" as const }, { kbId: "y1", status: "partial" as const },
  ];
  const c = treeDecisionCounts(v, byId);
  const a = c.find((x) => x.root === A)!, d = c.find((x) => x.root === D)!, out = c.find((x) => x.root === null)!;
  t("根ごとに数える（親6本そのものの決めは自分の所・kb の無い決めは数えない）", a.n === 4 && a.in === 1 && a.built_off === 1 && a.not_built === 1 && a.principle === 1 && d.n === 1 && d.in_ledger === 1, c);
  t("木の外（親の無い P1・親6本の外の P0 の下）", out.n === 2 && out.not_built === 1 && out.partial === 1, out);
  t("親6本＋木の外で7つ", c.length === 7 && c.filter((x) => x.root).length === 6);
  const lines = treeDecisionLines(c);
  t("朝の行: 見出しは C 確かめ", /^### 決めの木の親ごとの入り方（C 確かめ/.test(lines[0]), lines[0]);
  t("朝の行: 3つの言葉と数えない物", lines.some((l) => l === "- A（AIX と返信の分け方） ◀ 入っていないが一番多い: 決め 4｜本番に入った 1・作ったまま off 1・作っていない 1｜数えない: 考え方 1・迷う 0"), lines);
  t("朝の行: 台帳で作りかけは作っていないに入れて添える", lines.some((l) => l.startsWith("- D（統括の芯）: 決め 1｜本番に入った 0・作ったまま off 0・作っていない 1（うち台帳で作りかけ 1）")), lines);
  t("朝の行: 木の外は最後・一部だけを添える", lines[lines.length - 1] === "- 木の外（親6本に着かない）: 決め 2｜本番に入った 0（ほかに一部だけ 1）・作ったまま off 0・作っていない 1", lines);
  t("朝の行: 入っていないが0なら印を付けない", !treeDecisionLines(treeDecisionCounts([{ kbId: "x1", status: "in" }], byId)).some((l) => l.includes("◀")));
}
{
  const nl = neighborsLocal([1, 0], [{ id: "far", v: [0, 1] }, { id: "near", v: [1, 0.1] }, { id: "mid", v: [1, 1] }]);
  t("手元の近い順（cos の高い順）", nl.map((x) => x.id).join() === "near,mid,far" && Math.abs(nl[2].similarity) < 1e-9, nl);
  t("手元の近い順は voteRoot にそのまま渡せる（自分は除く）", voteRoot("near", nl, (id) => (id === "far" ? null : A), { k: 2, minAgree: 1 }).state === "thin");
}
t("親6本の id は6つで重ならない", rootIds().size === 6);

console.log(`kb-tree-attach: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
