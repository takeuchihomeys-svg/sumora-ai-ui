// H4（本質に無い確認の約束）を往復の型が方向を上書きした4型だけ出口で消す（h4-cell-strip.ts・2026-12-10 作業員F）
// 実行: npx tsx app/lib/__tests__/h4-cell-strip.test.ts
import { h4CellStrip, H4_STRIP_CELLS, isConditionalConfirmLine, isAckOnlyLine } from "../h4-cell-strip";
import type { TurnContract } from "../turn-contract";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, d?: unknown) => { if (ok) pass++; else { fail++; console.log("  NG  " + n + (d !== undefined ? "  " + JSON.stringify(d) : "")); } };
const C = (asks: TurnContract["asks"] = []): TurnContract => ({ asks, leadWith: null, closeOnly: false, mustNot: [], proposals: [], alreadySaid: [], settled: [], feeling: { kind: null, acknowledge: false }, humanChecks: [], source: "brain" });
const ON = { H4_CELL_STRIP: "on" };
const DIR = "【往復の型】確認結果を受けて次へ／brain方向性（参考）: 内覧不要を受け止め、申込へ進める";
const DRAFT = "〇〇さんお世話になっております！！\nかしこまりました！！\n管理会社に確認出来次第ご連絡させて頂きます！！\nスプランディッド大阪EAST 902号室で進めさせて頂きます！！";
const base = { draft: DRAFT, contract: C(), cellId: "CR_ANY", effectiveDir: DIR, lastStaffTexts: [], env: ON };
const r = h4CellStrip(base);
t("4型 × 型が先頭 × H4 → 確認の約束の行だけ消す", !!r && !r.text.includes("確認出来次第") && r.text.includes("902号室で進め") && r.text.includes("かしこまりました"), r);
t("4型の名簿", ["CR_ANY", "ANY_QUESTION", "PS_QUESTION", "ANY_FAREWELL"].every((x) => H4_STRIP_CELLS.has(x)) && H4_STRIP_CELLS.size === 4);
t("既定 off", h4CellStrip({ ...base, env: {} }) === null);
t("守り: 型が名簿の外（PD_QUESTION・PS_POSITIVE は誤りがあった）", h4CellStrip({ ...base, cellId: "PD_QUESTION" }) === null && h4CellStrip({ ...base, cellId: "PS_POSITIVE" }) === null);
t("守り: 型なし", h4CellStrip({ ...base, cellId: null }) === null);
t("守り: 型が方向の先頭でない（ブレインが先）", h4CellStrip({ ...base, effectiveDir: "ブレインの方向: 申込へ進める" }) === null);
const promiseAsk = { quote: "エアコン", topic: "equipment", kind: "question", route: "promise", answer: "管理会社に確認してご連絡", basis: "judgement" } as unknown as TurnContract["asks"][number];
t("守り: ブレインの本質に確認の約束がある", h4CellStrip({ ...base, contract: C([promiseAsk]) }) === null);
t("守り: 本質がブレインでない（ledger）", h4CellStrip({ ...base, contract: { ...C(), source: "ledger" } }) === null);
t("守り: 行の一部だけの約束は消さない", h4CellStrip({ ...base, draft: "かしこまりました！！ 管理会社に確認出来次第ご連絡させて頂きます！！\n902号室で進めます！！" }) === null);
t("守り: 消すと本文が残らない", h4CellStrip({ ...base, draft: "管理会社に確認出来次第ご連絡させて頂きます！！" }) === null);
t("守り: 確認の約束が無い", h4CellStrip({ ...base, draft: "かしこまりました！！\n902号室で進めさせて頂きます！！" }) === null);

// ── 2026-12-24 作業員W2: 行ごとの確認の約束を全部消す・条件付きの誘いは触らない・並行しての頭（本番30日の H4 の送った番を目で読んだ物の形）
// q597（54f412ce 12-10 CR_ANY）: 1行目だけ消すと2行目の「確認出来次第ご連絡」が主語なしで残っていた
const Q597 = "かしこまりました！！\n1月ご入居ですと、先ほどのお部屋は1月でご入居出来る日程を管理会社に確認させて頂きます😊！！\n確認出来次第ご連絡させて頂きます！！";
// 2026-12-24 90日の監査: q597 は2行とも消すと「かしこまりました！！」だけ＝中身の無い下書き → 消さない（④）。2行とも消す形は中身の行がある時に見る
t("q597: 消すと受け止めだけが残る → 消さない（元のまま）", h4CellStrip({ ...base, draft: Q597 }) === null);
const Q597B = Q597 + "\n1月ご入居でしたら一度お部屋ご内覧如何でしょうか！！";
const r597 = h4CellStrip({ ...base, draft: Q597B });
t("2行の確認の約束は2行とも消す（2行目が残らない）", !!r597 && !r597.text.includes("確認") && r597.text.includes("ご内覧如何") && r597.removedLines.length === 2, r597);
t("消した行は全部記録に（exitRec に渡す）", !!r597 && r597.removedLines[0].includes("管理会社に確認") && r597.removedLines[1].includes("確認出来次第ご連絡") && r597.removed === r597.removedLines[0], r597);
// cc083405 10-28 ANY_QUESTION: 挨拶＋確認の約束2行だけ → 消すと挨拶だけ → 消さない
t("cc083405: 消すと挨拶だけが残る → 消さない", h4CellStrip({ ...base, cellId: "ANY_QUESTION", draft: "〇〇さんお世話になっております！！\n1005号室の契約期間や更新の有無につきましては、管理会社に確認させて頂きます😊！！\n確認出来次第ご連絡させて頂きます！！" }) === null);
t("お礼の番（ANY_FAREWELL）は受け止めだけが残っても消す（受け止めが正しい中身）", (() => { const x = h4CellStrip({ ...base, cellId: "ANY_FAREWELL", draft: "ありがとうございます😊！！\n確認出来次第ご連絡させて頂きます！！\n何卒よろしくお願い致します！！" }); return !!x && !x.text.includes("確認") && x.text.includes("ありがとうございます"); })());
t("挨拶・受け止めだけの行の見分け", ["〇〇さんお世話になっております！！", "かしこまりました！！", "はい😊！！", "Moeさんお世話になっております！！かしこまりました！！", "何卒よろしくお願い致します😌！！", ""].every(isAckOnlyLine));
t("中身のある行は挨拶だけの行ではない", !["全然大丈夫です！！", "902号室で進めます！！", "はい！！ 303号室12月下旬でのご入居可能です😊！！", "大家さんに伺っております", "かしこまりました！！初期費用も最大限割引させて頂きます"].some(isAckOnlyLine));
// b37b3859 12-11 ANY_QUESTION: 消した行の次の「並行して、」の言い出しだけ外す
const B37 = "〇〇さんお世話になっております！！\nはい！！\n303号室の12/30ご入居可否につきましては、管理会社に確認させて頂き、確認出来次第ご連絡させて頂きます！！\n並行して、内覧はご都合よろしいお日にち御座いますでしょうか！！\nお気に召されましたらお部屋ご案内させて頂きます！！";
// 2026-12-24 90日の監査: 前の行の「はい！！」が問いへの答え（できます）に読めるので b37b3859 は消さない（⑤）。並行しての頭は「はい」の無い形で見る
t("b37b3859: 前の行が「はい！！」だけ → 消すと答えに読める → 消さない", h4CellStrip({ ...base, cellId: "ANY_QUESTION", draft: B37 }) === null);
t("前の行が空行を挟んで「はい😊！！」でも消さない", h4CellStrip({ ...base, draft: "〇〇さんお世話になっております！！\nはい😊！！\n\n管理会社に確認出来次第ご連絡させて頂きます！！\n902号室で進めます！！" }) === null);
t("「はい！！」が確認の約束の行のすぐ前でなければ消す", (() => { const x = h4CellStrip({ ...base, draft: "はい！！\n902号室で進めます！！\n管理会社に確認出来次第ご連絡させて頂きます！！" }); return !!x && x.text === "はい！！\n902号室で進めます！！"; })());
t("前の行が中身のある答え（〜も大丈夫です）なら消す", (() => { const x = h4CellStrip({ ...base, draft: "ペット飼育も大丈夫です！！\n管理会社に確認出来次第ご連絡させて頂きます！！\n902号室で進めます！！" }); return !!x && x.text === "ペット飼育も大丈夫です！！\n902号室で進めます！！"; })());
const B37N = B37.replace("はい！！\n", "かしこまりました！！\n");
const rb = h4CellStrip({ ...base, cellId: "ANY_QUESTION", draft: B37N });
t("確認の行を消し、次の行の「並行して、」を外す", !!rb && !rb.text.includes("確認") && !rb.text.includes("並行して") && rb.text.includes("内覧はご都合よろしいお日にち") && rb.removedLines.length === 1, rb);
t("並行して: 消した行のすぐ次でなければ外さない", (() => { const x = h4CellStrip({ ...base, draft: "並行して、新着も見ております！！\nかしこまりました！！\n管理会社に確認出来次第ご連絡させて頂きます！！\n902号室で進めます！！" }); return !!x && x.text.startsWith("並行して、新着") && x.text.includes("902号室で進めます"); })());
// 9faff2ec 12-09 PS_QUESTION: 1行だけの時は今まで通り
const r9 = h4CellStrip({ ...base, cellId: "PS_QUESTION", draft: "〇〇さんお世話になっております！！\n確認しご連絡させて頂きます😊！！\n初期費用につきましても、最大限割引させて頂きます！！\n\n気になるお部屋ございましたら、お気軽にお申し付けください😌！！" });
t("9faff2ec: 1行だけの約束は今まで通り1行消す", !!r9 && !r9.text.includes("確認しご連絡") && r9.text.includes("最大限割引") && r9.removedLines.length === 1, r9);
// 守り: お客様が送る事を条件にした確認（誘い）＝30日の3番すべてでスタッフも同じ意味を書いた
t("守り: お送り頂き次第〜確認（誘い）は消さない", h4CellStrip({ ...base, draft: "かしこまりました！！\n他社様の物件もお送り頂き次第、募集状況を確認させて頂きます！！\nお気軽にお送りください😊！！" }) === null);
t("守り: 誘いの行が1つでもあれば他の行も消さない", h4CellStrip({ ...base, draft: "かしこまりました！！\n管理会社に確認出来次第ご連絡させて頂きます！！\nお送りいただけましたら募集状況を確認させて頂きます！！" }) === null);
t("条件付きの見分け: 送り頂き次第・いただけましたら・送って頂ければ・お送りください", ["お送り頂き次第、募集状況を確認させて頂きます", "お送りいただけましたら募集状況を確認させて頂きます", "URLを送って頂ければ確認させて頂きます", "お部屋お送りください！！確認させて頂きます"].every(isConditionalConfirmLine));
t("条件付きの見分け: 済んだ事・こちらの連絡は条件ではない", !isConditionalConfirmLine("お送り頂きました物件の募集状況を確認させて頂きます") && !isConditionalConfirmLine("確認出来次第ご連絡させて頂きます！！") && !isConditionalConfirmLine("管理会社に確認させて頂きます"));
t("済んだ事の「お送り頂きました物件の〜確認」は消す側", (() => { const x = h4CellStrip({ ...base, draft: "かしこまりました！！\nお送り頂きました物件の募集状況を確認させて頂きます！！\n902号室で進めます！！" }); return !!x && !x.text.includes("募集状況") && x.text.includes("902号室"); })());
// 守り: 2行目が行の一部の約束なら何も消さない（半分だけ消すと文が崩れる）
t("守り: 2つ目の約束が行の一部なら何も消さない", h4CellStrip({ ...base, draft: "かしこまりました！！\n管理会社に確認させて頂きます！！\n902号室で進めます！！確認出来次第ご連絡させて頂きます！！" }) === null);
t("守り: 確認の約束が4行以上（確認が主の文）は消さない", h4CellStrip({ ...base, draft: "かしこまりました！！\nA号室の募集状況を確認させて頂きます！！\nB号室の募集状況を確認させて頂きます！！\nC号室の募集状況を確認させて頂きます！！\n確認出来次第ご連絡させて頂きます！！\n902号室で進めます！！" }) === null);
t("確認の約束が3行までは全部消す", (() => { const x = h4CellStrip({ ...base, draft: "かしこまりました！！\nA号室の募集状況を確認させて頂きます！！\nB号室の募集状況を確認させて頂きます！！\n確認出来次第ご連絡させて頂きます！！\n902号室で進めます！！" }); return !!x && x.text === "かしこまりました！！\n902号室で進めます！！" && x.removedLines.length === 3; })());
t("守り: 全部消すと本文が残らない（2行とも約束）", h4CellStrip({ ...base, draft: "管理会社に確認させて頂きます！！\n確認出来次第ご連絡させて頂きます！！" }) === null);
console.log(`h4-cell-strip: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
