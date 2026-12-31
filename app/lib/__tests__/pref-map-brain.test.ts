// 2026-12-09 作業員C: こだわりの地図をブレインが作る線（pref-map-brain.ts・PREF_MAP_BRAIN 既定 off）の試験
//   守り ① off ではプロンプト・出力・保存が今と同じ（空・undefined） ② 欄は会話ごとの材料に足す（system の固定部分に入れない）
//       ③ 頼むのは地図が無い番と条件の話の番だけ ④ 受け取りは根拠と決め打ちの必須で要確認に下げる
//   実行: npx tsx app/lib/__tests__/pref-map-brain.test.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";

process.env.NEXT_PUBLIC_SUPABASE_URL ||= "http://localhost:1";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||= "dummy";
delete process.env.PREF_MAP_BRAIN;

async function main() {
  const pmb = await import("../pref-map-brain");
  let ok = 0, ng = 0;
  const t = (name: string, cond: boolean) => { if (cond) ok++; else { ng++; console.log("NG", name); } };
  const OFF = {} as Record<string, string>;
  const ON = { PREF_MAP_BRAIN: "on" };
  const pc = { desired_area: "京橋行きやすいエリア", floor_plan: "1DK希望（1Kでも8畳あれば可）", rent_max: 80000, building_age: 20, condition_tiers: null };
  const msgs = [
    { sender: "customer", text: "1dkあれば嬉しいが1k5など、8畳あれば助かる", created_at: "2026-12-08T01:00:00Z" },
    { sender: "staff", text: "承知しました", created_at: "2026-12-08T01:01:00Z" },
    { sender: "customer", text: "よろしくお願いします", created_at: "2026-12-08T01:02:00Z" },
  ];

  // ① off
  t("off: 材料は空", pmb.prefMapCondSuffix(pc, msgs, OFF) === "");
  t("off: 出力は undefined", pmb.prefMapRawOf({ pref_map: [{ item: "rent", strength: "first" }] }, OFF) === undefined);
  t("off: 列は足さない", pmb.prefMapExtraColumns(OFF) === "");
  const offRec = await pmb.recordBrainPrefMap({} as never, { pref_map_brain: [] }, "x", "y", OFF);
  t("off: 保存しない", offRec.why === "off");

  // ③ 頼む番
  const s1 = pmb.prefMapCondSuffix(pc, msgs, ON);
  t("on・地図なし: 全部の項目を頼む", s1.includes("全部の項目") && s1.includes('"pref_map"') && s1.includes("まだ無い"));
  t("on: 決め打ちの読みの1行", s1.includes("強さの決め打ちの読み"));
  t("on: 列（検索の形が off の時）", pmb.prefMapExtraColumns({ ...ON, SEARCH_MODE_BRAIN: "off" }) === ", condition_tiers"); // 2026-12-23 作業員W1（統括役の決め C）: 検索の形の既定が all になった＝off は env で明示
  t("on・検索の形は既定 all（env 無し）: 列は重ねない", pmb.prefMapExtraColumns(ON) === "");
  t("on・検索の形も on: 列は重ねない", pmb.prefMapExtraColumns({ ...ON, SEARCH_MODE_BRAIN: "on" }) === "");
  const withMap = { ...pc, condition_tiers: { pref_map: { v: 1, at: "2026-12-08T00:00:00Z", conv: "dd34f5b0", items: [{ item: "floor_plan", strength: "first", emphasis: false, relax_rank: 2, quote: "1dkあれば嬉しい", src: "form", at: "2026-12-08T00:00:00Z" }], disagree: [] } } };
  t("on・地図あり・お礼だけ: 頼まない", pmb.prefMapCondSuffix(withMap, msgs, ON) === "");
  const cueMsgs = [...msgs, { sender: "customer", text: "やっぱり家賃は9万まで大丈夫です", created_at: "2026-12-08T02:00:00Z" }];
  const s2 = pmb.prefMapCondSuffix(withMap, cueMsgs, ON);
  t("on・地図あり・条件の話: 変わった項目だけ頼む", s2.includes("この番で変わった項目だけ") && s2.includes("こだわりの地図: 間取り=第一"));
  t("お客様が条件を言っていない番（スタッフの発言だけ）: 頼まない", pmb.prefMapCondSuffix(withMap, [...msgs, { sender: "staff", text: "家賃9万までで探します", created_at: "2026-12-08T03:00:00Z" }], ON) === "");
  t("pc なし: 空", pmb.prefMapCondSuffix(null, msgs, ON) === "");
  t("出力: 配列だけ", pmb.prefMapRawOf({ pref_map: [{ item: "rent" }] }, ON) !== undefined && pmb.prefMapRawOf({ pref_map: "x" }, ON) === undefined);

  // ② system の固定部分に入れない
  const core = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8");
  t("brain-core: 欄は condText（会話ごとの材料）で足す", /prefMapCondSuffix\(pc as Record<string, unknown> \| null, typedMessages\)/.test(core));
  t("brain-core: STATIC_BRAIN_SYSTEM に PREF_MAP_FIELD を入れない", !/PREF_MAP_FIELD/.test(core));
  const blocks = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8").match(/function buildBrainSystemBlocks[\s\S]{0,4000}/)?.[0] ?? "";
  t("buildBrainSystemBlocks は地図を参照しない", !/prefMap|pref_map/.test(blocks));

  // ④ 受け取り（DB のふり）
  const updates: unknown[] = [];
  const fakeDb = {
    from(table: string) {
      const q: Record<string, unknown> = {};
      const chain = () => q;
      Object.assign(q, {
        select: chain, eq: chain, order: chain,
        limit: async () => ({ data: table === "messages" ? [{ text: "築浅は絶対です" }, { text: "1dkあれば嬉しいが1k5など" }] : [] }),
        maybeSingle: async () => ({ data: { ...pc, building_age: null, other_requests: "築浅は絶対" } }),
        update: (v: unknown) => { updates.push(v); return { eq: async () => ({ error: null }) }; },
      });
      return q;
    },
  };
  const meta: Record<string, unknown> = { pref_map_brain: [
    { item: "floor_plan", strength: "first", relax_rank: 2, quote: "1dkあれば嬉しい" },
    { item: "building_age", strength: "second", relax_rank: 1, quote: "築浅は絶対" },
    { item: "walk", strength: "first", quote: "駅近がいい" },
  ] };
  const r = await pmb.recordBrainPrefMap(fakeDb as never, meta, "pc-1", "dd34f5b0-aaaa", ON);
  t("受け取り: 保存した", r.saved && updates.length === 1);
  const saved = (updates[0] as { condition_tiers: { pref_map: { items: Array<{ item: string; needs_check?: boolean }>; conv: string } } }).condition_tiers.pref_map;
  t("受け取り: 3項目", saved.items.length === 3 && saved.conv === "dd34f5b0");
  t("受け取り: 根拠なし→要確認", saved.items.find((x) => x.item === "walk")?.needs_check === true);
  t("受け取り: 根拠あり→要確認でない", !saved.items.find((x) => x.item === "floor_plan")?.needs_check);
  t("受け取り: 印", (meta.material_marks as Record<string, number>).pref_map === 1 && (meta.pref_map as { full: boolean }).full === true);

  // 印（材料を足した番・試験の道でも数える）
  const mk: Record<string, number> = {};
  pmb.prefMapMarkInto(mk, "\n顧客条件: x" + s1);
  t("印: 材料を足した番は字数", (mk.pref_map_material ?? 0) > 10 && (mk.pref_map_material ?? 0) < s1.length);
  const mk2: Record<string, number> = {};
  pmb.prefMapMarkInto(mk2, "\n顧客条件: x");
  t("印: 足していない番は立てない", !("pref_map_material" in mk2));
  t("見出し: 判断には使わないと書く", s1.includes("返信か AIX か・今送るかどうかの判断には使わない") && s1.includes("reply_mode・action・返信の方向の決め方は変えない"));
  t("brain-core: 印の呼び出し", /prefMapMarkInto\(materialMarks, condText\)/.test(core));
  console.log(`pref-map-brain: ${ok} OK / ${ng} NG`);
  if (ng) process.exit(1);
}
main().catch((e) => { console.error(e); process.exit(1); });
