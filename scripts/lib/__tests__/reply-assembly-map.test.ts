// 実行: npx tsx scripts/lib/__tests__/reply-assembly-map.test.ts（決定論・LLM/DB なし）
import { partsOf, compareAssembly, assemblyLeaves, tallyAssembly, assemblyGaps } from "../reply-assembly-map";
let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log("  OK ", name); } else { fail++; console.log("  NG ", name); } };
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// 作った文（実在のお客様の文ではない）
const STAFF = "ありがとうございます！\n初期費用は家賃の4ヶ月分程となります。\n募集状況を確認させて頂きます。\n何卒よろしくお願い致します。";
t("部品の並び: 受け→答え→約束→締め", eq(partsOf(STAFF), ["受け", "答え", "約束", "締め"]));
t("続く同じ部品は1つ", eq(partsOf("ありがとうございます！\nかしこまりました。"), ["受け"]));
t("複数の通をつなげて読む", eq(partsOf(["かしこまりました。", "何卒よろしくお願い致します。"]), ["受け", "締め"]));

const same = compareAssembly(STAFF, STAFF);
t("同じ文: 抜け・余計・順番なし", !same.missing.length && !same.extra.length && !same.orderOff.length);
const c = compareAssembly(STAFF, "初期費用は家賃の4ヶ月分程となります。\nありがとうございます！\nお気軽にご連絡ください。\n全力でサポート致します。");
t("抜け: 約束", eq(c.missing, ["約束"]));
t("余計: 寄り添い", eq(c.extra, ["寄り添い"]));
t("順番: 竹内さんは受けが先・下書きは答えが先", eq(c.orderOff, ["受け>答え"]));
t("葉: 場面×部品×種類", eq(assemblyLeaves("cost", c), ["cost×約束×抜け", "cost×寄り添い×余計", "cost×順番×受け>答え"]));

const rows = [
  { scene: "cost", c }, { scene: "cost", c }, { scene: "cost", c },
  { scene: "cost", c: same },
  { scene: "ack", c: compareAssembly("", "ありがとうございます。") }, // 竹内さんの文が部品に読めない番は数えない
];
const tl = tallyAssembly(rows);
t("数え: 番・揃った番", tl.turns === 4 && tl.perfect === 1);
t("数え: 場面の分母", tl.scenes.cost.turns === 4 && tl.scenes.cost.has["約束"] === 4 && tl.scenes.cost.draftHas["寄り添い"] === 3);
const g = assemblyGaps(tl, { minN: 3 });
const miss = g.find((x) => x.leaf === "cost×約束×抜け");
t("穴: 抜けの割合は竹内さんに部品があった番が分母", !!miss && miss.n === 3 && miss.of === 4 && miss.rate === 0.75 && miss.layer === "writer");
const ord = g.find((x) => x.kind === "順番");
t("穴: 順番は場面の番が分母・部品は組", !!ord && ord.part === "受け>答え" && ord.of === 4);
t("穴: minN 未満は出さない", assemblyGaps(tl, { minN: 4 }).length === 0);
t("細かい部品: 次の一手を 訴求・誘い・問い に分ける", eq(partsOf("特にオススメの物件です！\nお気に召されましたらご内覧のご案内も可能です。\nご希望の日時を教えて頂けますでしょうか。", { fine: true }), ["訴求", "誘い", "問い"]) && eq(partsOf("特にオススメの物件です！\nご希望の日時を教えて頂けますでしょうか。"), ["次の一手"]));
t("細かい部品で照らす: 誘いの抜け", eq(compareAssembly("特にオススメの物件です！\nお気に召されましたらご内覧のご案内も可能です。", "特にオススメの物件です！", { fine: true }).missing, ["誘い"]));
t("細かい部品: 事実の文・申込して抑えるの文は誘い", eq(partsOf("駅徒歩5分の立地となります！！\nお気に召されましたらお申込しお部屋抑えさせて頂きます！！", { fine: true }), ["事実", "誘い"]) && eq(partsOf("駅徒歩5分の立地となります！！"), ["答え"]));
console.log(`reply-assembly-map: ${pass} pass / ${fail} fail`);
if (fail) process.exitCode = 1;
