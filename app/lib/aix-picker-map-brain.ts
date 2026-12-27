// app/lib/aix-picker-map-brain.ts — AIX の地図の「子のピッカー」の1行をブレインの AIX の一覧に届ける（BRAIN_AIX_PICKER_MAP・既定 off）
//
// 2026-12-11 作業員G（統括役の頼み・竹内さん 11/25「ブレインが AIX の中身と使う時を正確に読み取り」・12/11「AIXツールの判断基準ちゃんと連携させたらかなり物件選定の質はあがる」）:
//   aix-map.aixPickerMapLine（12/10 作業員D の案）は「統括の指示書か catalogBlockForBrain の後ろに、そのボタンの子のピッカーの値を1行」の設計だったが、本番で呼ぶ所が無かった
//   （on にしても何も起きない・built_off の振り分けで (c) に出た）。→ catalogBlockForBrain の出力（ブレインの材料の【AIX のボタン×ピッカー】）の後ろに、
//   その一覧に出ている場面のボタンごとに1行を足す。brain-core は既存の1行（import と一覧の呼び出し）の中身を差し替えるだけ。
//   off（既定）は catalogBlockForBrain と1文字も変わらない。印 material_marks.aix_picker_map＝足したボタンの数（aix-catalog-map.catalogMapMarkInto から立てる）。
import { catalogBlockForBrain } from "./aix-catalog";
import { aixPickerMapLine, aixPickerMapOn } from "./aix-map";
import { AIX_PICKER_MAP_HEAD } from "./aix-picker-map-mark";
// 2026-12-27 作業員W1（#1771・BRAIN_AIX_REGISTRY_FACTS・既定 off）: AIX をデータベースで管理する表の事実（竹内さんの番・ブレインの当たり・違った時の判断）をボタンの行の下に
import { aixRegistryFactsOn, appendRegistryFacts, registryFactsCache } from "./aix-registry-facts";
import { kickRegistryFacts } from "./aix-registry-facts-server";

type Env = Record<string, string | undefined>;
/** 足す行の合計の上限（字）。プロンプトを膨らませすぎない */
export const PICKER_MAP_MAX_CHARS = 1800;

/** 一覧の文から場面のボタン（「- <aix>【…】」の行）の aix を順に・重ねずに拾う（場面の外のまとめの行は拾わない） */
export function catalogButtonTypes(block: string): string[] {
  const out: string[] = [];
  for (const m of String(block ?? "").matchAll(/^- ([a-z_]+)【/gm)) if (!out.includes(m[1])) out.push(m[1]);
  return out;
}
/** 一覧の文の後ろに子のピッカーの行を足す（off・足す行が無い時はそのまま返す） */
export function appendPickerMap(block: string, env?: Env): string {
  if (!block || !aixPickerMapOn(env)) return block;
  const lines: string[] = [];
  let len = 0;
  for (const t of catalogButtonTypes(block)) {
    const l = aixPickerMapLine(t, env);
    if (!l || !l.startsWith(AIX_PICKER_MAP_HEAD)) continue;
    if (len + l.length > PICKER_MAP_MAX_CHARS) break;
    lines.push(l); len += l.length + 1;
  }
  return lines.length ? `${block}\n${lines.join("\n")}` : block;
}
/** brain-core の一覧の呼び出しの差し替え先（引数は catalogBlockForBrain と同じ） */
export function catalogBlockWithPickerMap(scene: Parameters<typeof catalogBlockForBrain>[0], o: Parameters<typeof catalogBlockForBrain>[1] = {}): string {
  const block = appendPickerMap(catalogBlockForBrain(scene, o), o?.env);
  // 表の事実（BRAIN_AIX_REGISTRY_FACTS・既定 off＝ここで返る・DB の読み 0）。on の時は読みを待たずに kick し、置き場にある事実だけ足す（無い・読めない時は一覧のまま）
  if (!aixRegistryFactsOn(o?.env)) return block;
  kickRegistryFacts(o?.env);
  return appendRegistryFacts(block, registryFactsCache()?.rows ?? null);
}
