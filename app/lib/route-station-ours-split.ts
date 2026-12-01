// app/lib/route-station-ours-split.ts — 申込までの地図の駅を、こちらの前の通の種類（v4）で分けた時の竹内さん本人の一手（記録の1行・2026-12-01 作業員A・統括役の頼み）
//
// 作業員D の audit-fix-pattern-spread（d-relation-1201 の 1786155ed）: 前の通の種類で分けると竹内さんの一手の一致が hearing 55→82%・viewing_arrange 36→64%・estimate 23→46%。
//   BRANCH_SPLIT_LINE（分かれ道×前の通・#752）と同じ形で、この3駅の 7割以上で決まる組だけを材料の1行（記録・決まりではない）にする。
//   表 STATION_OURS_SPLITS は今夜の本番の数（audit-weak-stations・scripts/draft-station-ours-split.ts --from）と照らしてから決める＝今は空（形だけ）。
//   7割に届かない組は竹内さんの決めの質問の下書き（draft-station-ours-split の md）。
//   STATION_OURS_SPLIT_LINE（段階で読む・既定 off）・印 material_marks.station_ours_split。表が空・off は1文字も変えない。サーバーだけで読む
import { stagedOn, STAGE_OFF } from "./switch-stage";
import { oursKindOf, type OursKind } from "./aix-usage-context";

type Env = Record<string, string | undefined>;
export const stationOursSplitLineOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("STATION_OURS_SPLIT_LINE", env, STAGE_OFF);

/** owner＝竹内さんの決め（KB の id・日付）。ある行は実データの割合ではなく決めで立つ */
export type StationOursSplit = { node: string; ours: OursKind; act: string; actJa: string; n: number; share: number; source: string; owner?: string };
/** 7割以上・5番以上で決まった組だけ（draft-station-ours-split の表の案から人が写す・推して足さない）。今夜の本番の数を見てから入れる */
export const STATION_OURS_SPLITS: readonly StationOursSplit[] = [
  // 2026-12-02 作業員A（夜の読み night-a-1201・draft-station-ours-split・統括役の頼み）。端末で竹内さんと決まった番（staff_writer_source が device・group_speaker）だけ・night-a-1201 の数え直し 12/02
  //   viewing_arrange×確認の結果 は端末だけで 4/6（67%）と割れて外した→竹内さんの決め 12/02 2時ごろ（KB 233150cd）で下の行に
  { node: "viewing_arrange", ours: "確認の結果", act: "返信", actJa: "まず返信で「空いております・ご都合のよろしいお日にちをご案内させて頂きます」と伝え、お客様が乗ってきたら AIX【内覧へ！】", n: 6, share: 0.5, source: "端末で竹内さんの番 6番（内覧の誘い 3・約束の返信 2・内覧調整 1）", owner: "竹内さんの決め 12/02（KB 233150cd）" },
  { node: "hearing", ours: "なし", act: "2段", actJa: "探す（確かめる）約束の返信", n: 66, share: 0.83, source: "本番の照らし（6/1 以降・竹内さん本人の番・night-a-1201）" },
];

/** 今の番に当たる組（純関数）。分かれ道が開いている番・前の通の種類が合わない時は null */
export function stationOursSplitOf(node: string | null | undefined, branch: string | null | undefined, prevOursText: string | null | undefined, table: readonly StationOursSplit[] = STATION_OURS_SPLITS): StationOursSplit | null {
  if (!node || branch) return null;
  const k = oursKindOf(prevOursText);
  return table.find((s) => s.node === node && s.ours === k) ?? null;
}
/** 材料の1行（記録・決まりではない） */
export function stationOursSplitLine(s: StationOursSplit | null): string {
  if (!s) return "";
  if (s.owner) return `\n【駅の中の分け（${s.owner}）】この駅で、こちらの前の通が「${s.ours}」だった番は、${s.actJa}。今の番を読んで決めるのはあなた。`;
  return `\n【駅の中の分け（記録・決まりではない）】この駅で、こちらの前の通が「${s.ours}」だった番では、竹内さんは ${s.actJa}（${s.n}番中 ${Math.round(s.share * 100)}%・${s.source}）。決めるのは今の番を読んだあなた。`;
}

// ── 下書き（台本 scripts/draft-station-ours-split.ts から使う・純関数）──
export type StationOursGroup = { station: string; ours: string; n: number; top: string; share: number; decided: boolean; split: string; source: string };
export function stationOursDraftMd(gs: readonly StationOursGroup[], meta: { builtAt: string; src: string }): string {
  const ok = gs.filter((g) => g.decided), q = gs.filter((g) => !g.decided && g.n >= 5), few = gs.filter((g) => !g.decided && g.n < 5);
  const L = [`# 駅×こちらの前の通の種類（v4）の分けの下書き（作業員A・${meta.builtAt.slice(0, 10)}・入れるのは統括役の決めの後）`, `元: ${meta.src}`, "",
    "## 表の案（STATION_OURS_SPLITS に写す・7割以上・5番以上）", "```ts"];
  for (const g of ok) L.push(`  { node: "${g.station}", ours: "${g.ours}", act: "${g.top}", actJa: "（竹内さんの一手の言い方に直す）", n: ${g.n}, share: ${g.share}, source: "${g.source.slice(0, 20)}" },`);
  if (!ok.length) L.push("  // 7割以上で決まった組は無し");
  L.push("```", "", "## 竹内さんへの質問の下書き（5番以上で7割に届かない組）");
  for (const g of q) L.push(`- 駅「${g.station}」でこちらの前の通が「${g.ours}」の番（${g.n}番）: 竹内さんの一手は ${g.split} と割れています。この番で次に何を打つか、決まりはありますか`);
  if (!q.length) L.push("（無し）");
  if (few.length) { L.push("", "## 数が足りない組（5番未満）"); for (const g of few) L.push(`- ${g.station}×${g.ours}（${g.n}番・${g.split}）`); }
  return L.join("\n");
}
