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
// 2026-12-15 作業員W2（統括役）: 芯が無いだけ（no_root）では落とさない＝判断しない（null）で効かせる
t("cr037 言っていない「ワンルーム」は判断しない（落とさない）", g1("ワンルーム", "希望としては阪急京都線沿線で探していただきたいです。")[0].grounded === null);
t("cr029「アパートで2階以上」→ 木造NG は芯なし", g1("木造NG(アパート指定)", "アパートで2階以上、バストイレ別")[0].grounded === false);
t("ch021「敷礼なし」は希望（向きが逆）", g1("敷礼なし", "礼金なし")[0].via === "wish_polarity");
t("ch006「ペットなし」（飼っていない）→ ペット不可は向きが逆", g1("ペット不可", "礼金なし 1Dk、1LDK ペットなし")[0].via === "wish_polarity");
t("ch028「出来れば1階以外」は soft", g1("1階以外が希望(1階NG)", "オートロック、エレベーター、出来れば１階以外が希望")[0].via === "soft");

// 2026-12-12 作業員N（夜の当て直し・本番30日の実物の形・名前は無い）: 本当の NG を落とさない
t("和室のないお部屋希望（「希望」は和らげにしない）", g1("和室のないお部屋希望", "⑧【その他ご要望あれば】⇒トイレ風呂別、和室のないお部屋希望です。")[0].grounded === true);
t("和室NG ⇔「和室が必要なくて」", g1("和室NG[必須]", "オススメありがとうございます！ ですが和室が必要なくて")[0].grounded === true);
t("堺エリアNG ⇔「堺はなしですね」（1字の地名）", g1("堺エリアNG[必須]", "堺はなしですね😅")[0].grounded === true);
t("西成区（抵抗がある）⇔「西成区ってのが引っかかって」", g1("西成区（抵抗がある）", "すごくいいんですけどやっぱり西成区ってのが引っかかって、、")[0].grounded === true);
t("バストイレ同室 ⇔ バストイレ別", g1("バストイレ同室", "8万以下で1ldk以上で徒歩10分圏内でバストイレ別中型バイク置き場ある部屋ってありますか？")[0].via === "bath_separate");
t("3階未満NG ⇔ 3階以上", g1("3階未満NG", "トイレ風呂別 カウンターキッチン 3階以上 入居時期は今年中")[0].via === "floor_min");
t("4階以下NG ⇔ 5階以上（希望 は和らげにしない）", g1("4階以下NG[必須]", "南向きで5階以上希望です")[0].grounded === true);
t("5階未満 ⇔「できたら最低5階」は和らげ", g1("5階未満[必須]", "できたら最低5階はほしいです")[0].via === "soft");
t("1階NG ⇔「一階❌」", g1("1階NG", "あと一階❌でお願いします。")[0].grounded === true);
t("1階NG ⇔「2階から上が希望」", g1("1階", "ちなみに2階から上が希望です💦")[0].grounded === true);
t("エレベーターなし ⇔「エレベーターないのできつい」", g1("エレベーターなし[必須]", "画像見たのですが広くて綺麗そうなのですがエレベーターないのできついです😭")[0].grounded === true);
t("西天満より北 ⇔「西天満より上に住む気はない」", g1("西天満より北のエリア", "前にお伝えしたように西天満より上に住む気はないので把握お願いします")[0].grounded === true);
t("改行で切れた続き「神崎川はすんでましたが／不便だった」", g1("神崎川エリア[必須]", "神崎川はすんでましたが\n不便だったので汗")[0].grounded === true);
// 受け入れの言い方・逆の向きは今まで通り落とす
t("「カウンターキッチンじゃなくて壁式のカウンターでもいい」は NG でない", g1("カウンターキッチン不可（壁式カウンターなら可）", "カウンターキッチンじゃなくて壁式のカウンターでもいいのでもう少し見たいです")[0].grounded === false);
t("「独立洗面がなくても」は NG にしない", g1("独立洗面なし", "独立洗面がなくてもお風呂トイレ別は可能ですか？")[0].grounded === false);
t("「ペット可じゃなくてもいい」→ ペット可NG は落とす", g1("ペット可NG[必須]", "ペット可じゃなくてもいいので紹介していただきたいです！")[0].grounded === false);

// 文が無い時は判断しない・まとめ
t("文が無い時は判断しない（元のまま）", groundedNgPoints("ワンルーム", []) === "ワンルーム");
t("向きが逆だけ落とす（芯の無い節は残す）", groundedNgPoints("1階NG、ワンルーム、木造NG(アパート指定)", ["アパートで2階以上"]) === "1階NG、ワンルーム");
t("全部向きが逆なら null", groundedNgPoints("敷礼なし", ["礼金なし"]) === null);

// 拡張に返す値（スイッチ・会話の無いお客様は原文だけで照らす）
(async () => {
  const { ngPointsForSearch } = await import("../ng-points-grounding-server");
  // 会話を持たない作りの DB（conversations が空）
  const chain: Record<string, unknown> = {};
  for (const k of ["select", "in", "eq", "not", "order"]) chain[k] = () => chain;
  chain.limit = async () => ({ data: [] });
  const sb = { from: () => chain } as never;
  const row = { id: "x", ng_points: "1階NG、敷礼なし", raw_format_text: "⑧【その他ご要望あれば】⇒2階以上、バストイレ別" };
  const off = await ngPointsForSearch(sb, row, {});
  t("スイッチ off は元のまま（ng_points_raw も付けない）", off.ng_points === "1階NG、敷礼なし" && !("ng_points_raw" in off), off);
  const on = await ngPointsForSearch(sb, row, { NG_POINTS_GROUNDED: "on" });
  t("スイッチ on は芯のある節だけ・元は ng_points_raw", on.ng_points === "1階NG" && on.ng_points_raw === "1階NG、敷礼なし", on);
  const empty = await ngPointsForSearch(sb, { id: "y", ng_points: "ワンルーム" }, { NG_POINTS_GROUNDED: "on" });
  t("文が1つも無い時は元のまま", empty.ng_points === "ワンルーム", empty);
  // 2026-12-12 作業員N: 材料は会話のお客様の文を全部（新しい20通の外の「2階以上」も読む）・画像の書き起こしは読まない
  {
    const msgs = [{ text: "[画像] 【物件の画面】 1階 和室あり" }, ...Array.from({ length: 30 }, (_, i) => ({ text: `雑談${i}` })), { text: "⑤2階以上 ⑥礼金はなし" }];
    const mk = (rows: unknown[]) => { const c: Record<string, unknown> = {}; for (const k of ["select", "in", "eq", "not", "order"]) c[k] = () => c; c.limit = async () => ({ data: rows }); return c; };
    const sb2 = { from: (tb: string) => mk(tb === "conversations" ? [{ id: "c1" }] : msgs) } as never;
    const { customerTextsForGrounding } = await import("../ng-points-grounding-server");
    const tx = await customerTextsForGrounding(sb2, "x", null);
    t("材料: 画像の書き起こしは読まない", !tx.some((x) => x.startsWith("[画像]")), tx.slice(0, 2));
    const on2 = await ngPointsForSearch(sb2, { id: "x", ng_points: "1階NG" }, { NG_POINTS_GROUNDED: "on" });
    t("材料: 古い「2階以上」で 1階NG を残す", on2.ng_points === "1階NG", on2);
  }
  console.log(`\n結果: ${ok} OK / ${ng} NG`);
  if (ng) process.exit(1);
})();
