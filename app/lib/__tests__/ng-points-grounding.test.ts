// npx tsx app/lib/__tests__/ng-points-grounding.test.ts
// 2026-12-02 夜 作業員D: 登録の NG の欄（LLM の要約）を「お客様の言葉に芯があるか」で照らす（条件の読み取りの組の実物）
import { groundNgPoints, groundedNgPoints, splitNgClauses, ngCore } from "../ng-points-grounding";

let ok = 0, ng = 0;
const t = (name: string, cond: boolean, detail?: unknown) => { if (cond) { ok++; console.log(`  OK  ${name}`); } else { ng++; console.log(`  NG  ${name}`, detail ?? ""); } };
const g1 = (ngp: string, text: string) => groundNgPoints(ngp, [text]);

t("かっこの中では節を切らない", splitNgClauses("1階NG(2階以上希望)・木造NG(木造以外希望)").length === 2);
t("核の語「木造NG(木造以外希望)」→「木造」", ngCore("木造NG(木造以外希望)") === "木造");
t("核の語「堺東など〜除外」→「堺東」", ngCore("堺東など治安面で避けたいエリアは除外(住所も確認)") === "堺東");

// 芯あり（効かせる）
t("cr001 和室NG（見出しの「あれば」で soft にしない）", g1("和室NG", "⑧【その他ご要望あれば】⇒風呂トイレ別で和室NG、二階以上でお願いします")[0].grounded === true);
t("cr002 並べた場所の後ろの「避けたいエリアは除外」", g1("西成区、玉出", "※西成区、玉出、岸里玉出、天下茶屋、動物園前、堺東など、治安面で避けたいエリアは除外してください。").every((x) => x.grounded === true));
t("cr002 木造NG ⇔ 木造以外", g1("木造NG", "・木造以外\n・1LDK〜2LDK")[0].grounded === true);
t("cr004 階段なし", g1("階段なし", "できれば都市ガスで 階段なしでお願いします。")[0].grounded === true);
t("cr026 1階不可 ⇔ 2階以上（竹内さんの決め 12/02）", g1("1階不可", "2階以上でエレベーター付き")[0].via === "floor_min");
t("ch006 1階NG ⇔ 2F以上", g1("1階NG", "最寄りから20分、2F以上、2組コンロ")[0].grounded === true);
t("cr006 4階以上NG ⇔ 3階以下", g1("4階以上NG", "3階以下")[0].via === "floor_max");
t("cr006 言い換え（洗濯機置き場がリビング）", g1("洗濯機置き場がリビングにあるのはNG", "洗面所と洗濯機置き場は一緒の空間が良いけどリビングにあるのは嫌")[0].grounded === true);

// 芯なし（効かせない）
t("cr037 言っていない「ワンルーム」", g1("ワンルーム", "希望としては阪急京都線沿線で探していただきたいです。")[0].grounded === false);
t("cr029「アパートで2階以上」→ 木造NG は芯なし", g1("木造NG(アパート指定)", "アパートで2階以上、バストイレ別")[0].grounded === false);
t("ch021「敷礼なし」は希望（向きが逆）", g1("敷礼なし", "礼金なし")[0].via === "wish_polarity");
t("ch006「ペットなし」（飼っていない）→ ペット不可は向きが逆", g1("ペット不可", "礼金なし 1Dk、1LDK ペットなし")[0].via === "wish_polarity");
t("ch028「出来れば1階以外」は soft", g1("1階以外が希望(1階NG)", "オートロック、エレベーター、出来れば１階以外が希望")[0].via === "soft");

// 文が無い時は判断しない・まとめ
t("文が無い時は判断しない（元のまま）", groundedNgPoints("ワンルーム", []) === "ワンルーム");
t("芯ありだけ残す", groundedNgPoints("1階NG、ワンルーム、木造NG(アパート指定)", ["アパートで2階以上"]) === "1階NG");
t("全部芯なしなら null", groundedNgPoints("ワンルーム", ["阪急京都線沿線"]) === null);

// 拡張に返す値（スイッチ・会話の無いお客様は原文だけで照らす）
(async () => {
  const { ngPointsForSearch } = await import("../ng-points-grounding-server");
  // 会話を持たない作りの DB（conversations が空）
  const chain: Record<string, unknown> = {};
  for (const k of ["select", "in", "eq", "not", "order"]) chain[k] = () => chain;
  chain.limit = async () => ({ data: [] });
  const sb = { from: () => chain } as never;
  const row = { id: "x", ng_points: "1階NG、ワンルーム", raw_format_text: "⑧【その他ご要望あれば】⇒2階以上、バストイレ別" };
  const off = await ngPointsForSearch(sb, row, {});
  t("スイッチ off は元のまま（ng_points_raw も付けない）", off.ng_points === "1階NG、ワンルーム" && !("ng_points_raw" in off), off);
  const on = await ngPointsForSearch(sb, row, { NG_POINTS_GROUNDED: "on" });
  t("スイッチ on は芯のある節だけ・元は ng_points_raw", on.ng_points === "1階NG" && on.ng_points_raw === "1階NG、ワンルーム", on);
  const empty = await ngPointsForSearch(sb, { id: "y", ng_points: "ワンルーム" }, { NG_POINTS_GROUNDED: "on" });
  t("文が1つも無い時は元のまま", empty.ng_points === "ワンルーム", empty);
  console.log(`\n結果: ${ok} OK / ${ng} NG`);
  if (ng) process.exit(1);
})();
