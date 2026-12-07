// scripts/lib/gap-unplaced.ts — 今ある土台・地図のどれにも付かない穴を集めて「新しい土台の案」「新しい地図（駅・分かれ道）の案」を出す（作業員A・2026-11-30）
//   竹内さん 11/30「土台や必要な地図が見つかればそれもつけて強化するようにする」・統括役の頼み。作るのではなく案まで（作るのは統括役が決めて渡す）。
//   gap-subdivide は「付いている土台の葉を分ける」所。ここはその手前で、付く先が無い穴（土台が空・表に無い／地図の駅・分かれ道が空・地図に無い）を
//   同じ場面・同じ軸の値で数え、n≥minN（既定 5）の組だけ案にする。純関数・LLM なし・DB なし・記録だけ。土台の表・地図の名前は呼ぶ側が渡す。
import type { Gap } from "./gap-types";
import { AXIS_JA, type GapTurn, type SplitAxis } from "./gap-subdivide";

export type UnplacedKind = "foundation" | "map";
export type UnplacedIn = { gap: Gap; turns: readonly GapTurn[] };
export type UnplacedProposal = {
  kind: UnplacedKind;
  /** 案の名前（場面×軸の値・竹内さんの言葉に直すのは統括役） */
  name: string;
  scene: string | null; axis: SplitAxis; value: string;
  /** 集まった番の数・穴の数・会話の頭8字（最大5） */
  n: number; gaps: number; convs: string[];
  /** 竹内さんの一手の多数と割合 */
  top: string; share: number;
  /** 受け持ちの3段の案（持つ・使う・反映） */
  have: string; use: string; reflect: string;
  /** 物差しの案・部品（スイッチ）の名の案・持ち主の案 */
  measure: string; part: string; owner: string;
  /** 竹内さんの決めが要るか（一手が7割で決まらない＝何を持てばよいかが決まっていない） */
  needsOwner: boolean; why: string;
};

/** 付く先が無い穴か（土台: 空か表に無い／地図: 駅の穴の見つけ口なのに駅が空か地図に無い） */
export function unplacedKindOf(g: Pick<Gap, "foundation" | "station" | "source">, known: { foundations: ReadonlySet<string>; stations: ReadonlySet<string> }): UnplacedKind | null {
  const mapSide = g.source === "route_misread" || (g.foundation ?? "").startsWith("route.");
  if (mapSide) {
    const st = (g.station ?? "").replace(/^分:/, "");
    return !st || !known.stations.has(st) ? "map" : null;
  }
  return !g.foundation || !known.foundations.has(g.foundation) ? "foundation" : null;
}

const slug = (s: string) => s.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "").toUpperCase();

/** 案を出す（n≥minN の組だけ・番の多い順）。同じ番は1回だけ数える（会話×一手×軸の値） */
export function proposeUnplaced(items: readonly UnplacedIn[], known: { foundations: ReadonlySet<string>; stations: ReadonlySet<string> },
  o: { minN?: number; decided?: number; axes?: readonly SplitAxis[]; ownerOf?: (kind: UnplacedKind, scene: string | null) => string } = {}): UnplacedProposal[] {
  const minN = o.minN ?? 5, decided = o.decided ?? 0.7;
  const axes = o.axes ?? (["cust", "ours", "substate", "prevAix"] as SplitAxis[]);
  const groups = new Map<string, { kind: UnplacedKind; scene: string | null; axis: SplitAxis; value: string; acts: string[]; convs: Set<string>; gaps: Set<string>; seen: Set<string> }>();
  for (const { gap, turns } of items) {
    const kind = unplacedKindOf(gap, known);
    if (!kind) continue;
    for (const t of turns) for (const ax of axes) {
      const v = t.axes[ax];
      if (!v) continue;
      const k = `${kind}|${gap.scene ?? "-"}|${ax}|${v}`;
      const g = groups.get(k) ?? { kind, scene: gap.scene ?? null, axis: ax, value: v, acts: [], convs: new Set(), gaps: new Set(), seen: new Set() };
      const once = `${t.conv}|${t.act}|${t.examId ?? ""}`;
      if (g.seen.has(once)) continue;
      g.seen.add(once); g.acts.push(t.act); g.convs.add(t.conv); g.gaps.add(gap.key);
      groups.set(k, g);
    }
  }
  const out: UnplacedProposal[] = [];
  for (const g of groups.values()) {
    if (g.acts.length < minN) continue;
    const c = new Map<string, number>(); for (const a of g.acts) c.set(a, (c.get(a) ?? 0) + 1);
    const [top, tn] = [...c.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
    const share = Math.round((tn / g.acts.length) * 100) / 100;
    const axJa = AXIS_JA[g.axis];
    const where = g.scene ? `場面 ${g.scene}` : "場面なし";
    const name = g.kind === "foundation" ? `新しい土台の案: ${where} × ${axJa}「${g.value}」` : `新しい地図の案（駅・分かれ道）: ${where} × ${axJa}「${g.value}」`;
    const part = `${g.kind === "foundation" ? "BASE" : "ROUTE"}_${slug(g.scene ?? "ANY")}_${slug(g.axis)}_LINE`;
    const needsOwner = share < decided;
    out.push({
      kind: g.kind, name, scene: g.scene, axis: g.axis, value: g.value, n: g.acts.length, gaps: g.gaps.size, convs: [...g.convs].slice(0, 5), top, share,
      have: g.kind === "foundation" ? `read.*（${axJa}「${g.value}」の番だという事実の1行をブレインの材料に・目的や次の一手は書かない）` : `read.route_map（地図に駅・分かれ道「${g.value}」を足し、今どこの読みがそこに付く）`,
      use: g.kind === "foundation" ? "conductor.brief（統括の指示書がこの事実を読んだ印）" : "conductor.brief_now（指示書の今どこにこの駅・分かれ道が出た印）",
      reflect: "writer.reply（書き手に届いたかを conductor.delivery で数える）",
      measure: `この組の番で竹内さんの一手（多数「${top}」${Math.round(share * 100)}%）と合う割合・晩の gap-subdivide の台本で数える`,
      part, owner: o.ownerOf?.(g.kind, g.scene) ?? (g.kind === "map" ? "作業員A" : "統括役が決める"),
      needsOwner,
      why: needsOwner ? `一手が ${Math.round(share * 100)}% で7割に届かない＝この組で何をするかが決まっていない（竹内さんに聞く）` : `一手が ${Math.round(share * 100)}% で「${top}」に決まる＝決まりの確かめだけ（竹内さんの確認は軽く）`,
    });
  }
  return out.sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
}

/** 統括役へ渡す md の行（案だけ） */
export function unplacedProposalMd(ps: readonly UnplacedProposal[]): string {
  if (!ps.length) return "（付く先の無い穴で n≥5 の組は無し）";
  return ps.map((p) => [`## ${p.name}（${p.n}番・穴 ${p.gaps}・会話 ${p.convs.join(",")}）`,
    `- 竹内さんの一手: ${p.top}（${Math.round(p.share * 100)}%）・${p.why}`,
    `- 持つ: ${p.have}`, `- 使う: ${p.use}`, `- 反映: ${p.reflect}`,
    `- 物差し: ${p.measure}`, `- 部品の名の案: ${p.part}（既定 off・段階で読む）・持ち主の案: ${p.owner}`].join("\n")).join("\n\n");
}
