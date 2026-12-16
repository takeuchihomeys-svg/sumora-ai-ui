// app/lib/__tests__/simple-rec-form.test.ts
// 物件オススメ【シンプル】の竹内さんの形（simple-rec-form）の試験。実物の文（お客様の名前は伏せた・物件名は募集の名前）で、
//   形（見出し→「・」の点→家賃が先→間取り：→駅）と、注記の置き場（新着の1文・締め無し）を構造で見る。
// 実行: npx tsx app/lib/__tests__/simple-rec-form.test.ts
import { simpleRecFormNote, simpleFormShape, simpleRecTakeuchiFormOn, simpleRecFactsLines, fixSimpleBullets, simpleRecBulletFixOn } from "../simple-rec-form";
import { newArrivalOpening } from "../first-message-scene";

let pass = 0; let fail = 0;
function ok(name: string, cond: boolean, info?: unknown) {
  if (cond) { pass++; } else { fail++; console.log("NG", name, info ?? ""); }
}

// ─── 実物: 竹内さんが「・」を足した対（eb72d9fe 12/16・下書き→送った文）───
const draftNoBullet = "🌟堀江サン・ユー 502号室\n\n（オススメポイント）\n家賃90,000円・管理費10,000円（家賃管理費込100,000円）\n長堀鶴見緑地線「ドーム前千代崎」駅徒歩4分・「西長堀」駅徒歩9分\n2DK・専有面積45.53㎡（リビング・洋室）\n3口ガスコンロ・シーリングライト・TVモニター付インターホン完備\nオートロック・防犯カメラ付きで安心";
const sentBullet = "🌟堀江サン・ユー 502号室\n\n（オススメポイント）\n・家賃90,000円・管理費10,000円（家賃管理費込100,000円）\n・リノベーション物件(室内綺麗です）\n・長堀鶴見緑地線「ドーム前千代崎」駅徒歩4分・「西長堀」駅徒歩9分\n・2DK・専有面積45.53㎡（リビング・洋室）\n・3口ガスコンロ・シーリングライト・TVモニター付インターホン完備\n・オートロック・防犯カメラ付きで安心";
{
  const d = simpleFormShape(draftNoBullet);
  const s = simpleFormShape(sentBullet);
  ok("下書き: 「・」が無い", d.allBullets === false && d.points === 0, d);
  ok("送った文: 全部「・」", s.allBullets === true && s.points === 6, s);
  ok("送った文: 家賃が先", s.rentFirst === true);
  ok("送った文: 家賃管理費込は（合計）でない", s.rentTotal === false);
  ok("送った文: 駅は「駅」", s.stationKagi === true);
  ok("送った文: 冒頭の文・締め無し", s.openingLines.length === 0 && s.closingAfter.length === 0);
}

// ─── 実物: 多数の形（fd241181 10/21・直し無し）───
const majority = "🌟ロンド・エーデルワイス 105号室\n\n（オススメポイント）\n・家賃100,000円・管理費10,000円（合計110,000円）\n・間取り：2LDK（リビング10.4帖、洋室6.0帖・洋室4.5帖）\n・専有面積47.23㎡\n・千日前線「南巽」徒歩11分\n・角部屋のお部屋です\n・浴室乾燥機・追い焚き・独立洗面台など水回り設備充実\n・敷地内駐車場あり（15,000円）\n・インターネット無料";
{
  const m = simpleFormShape(majority);
  ok("多数の形: 全部そろう", m.starFirst && m.heading && m.allBullets && m.rentFirst && m.rentTotal && m.layoutLabel && m.stationKagi && !m.emoji, m);
  ok("多数の形: 点 8", m.points === 8, m.points);
}

// ─── 見積書の1行は締めに数えない（決定論で足す行）───
{
  const est = majority + "\n\n🌟最大限割引しました初期費用の御見積書同封させて頂きました！";
  ok("見積書の1行は締めでない", simpleFormShape(est).closingAfter.length === 0);
  const withClose = majority + "\n\nお手隙の際にご査収ください😊！！";
  const w = simpleFormShape(withClose);
  ok("締め文を拾う", w.closingAfter.length === 1 && w.emoji === true, w);
}

// ─── 新着の1文は物件名と見出しの間に数える ───
{
  const na = "🌟〇〇マンション 301号室\n" + newArrivalOpening("Aさん") + "\n\n（オススメポイント）\n・家賃60,000円・管理費5,000円（合計65,000円）";
  const s = simpleFormShape(na);
  ok("新着の1文を冒頭に数える", s.openingLines.length === 1 && s.openingLines[0].startsWith("1件新着で"), s.openingLines);
}

// ─── 注記: 形の順（見出し→家賃→間取り→駅）・新着の有無で冒頭の決まりが分かれる ───
{
  const n = simpleRecFormNote({ name: "Aさん", isNewArrival: false });
  const iH = n.indexOf("（オススメポイント）"), iR = n.indexOf("・家賃〈金額〉"), iL = n.indexOf("・間取り：〈"), iS = n.indexOf("「〈駅〉」徒歩");
  ok("注記: 見出し→家賃→間取り→駅 の順", iH >= 0 && iH < iR && iR < iL && iL < iS, { iH, iR, iL, iS });
  ok("注記: 新着でない時は冒頭の文を書かない", n.includes("冒頭の文は書かない") && !n.includes("1件新着で"));
  ok("注記: 締め文を書かない", n.includes("締め文"));
  ok("注記: 通常の形の決まりより優先と言う", n.includes("箇条書き（・始まりの行）は使わない") && n.includes("優先"));
  const nn = simpleRecFormNote({ name: "Aさん", isNewArrival: true, newArrivalLine: newArrivalOpening("Aさん") });
  ok("注記: 新着の時は新着の1文だけ", nn.includes("1件新着でAさんにかなりオススメ出来るお部屋が募集に出ました！！") && nn.includes("これ以外の冒頭の文は書かない"));
  ok("注記: 新着の時はシンプルの『冒頭一行を出さない』の例外と言う（食い違いを揃える）", nn.includes("新着の時だけこの1文を例外") && !n.includes("例外"));
  ok("注記: 新着でも1文が無ければ冒頭無し", simpleRecFormNote({ name: "Aさん", isNewArrival: true }).includes("冒頭の文は書かない"));
  // 注記の中の「形」の例そのものが物差しで竹内さんの形と読める（自己点検）
  const formBlock = n.split("形:\n")[1].split("\n決まり:")[0];
  const f = simpleFormShape(formBlock.replace(/〈金額〉/g, "1"));
  ok("注記の形の例が物差しを通る", f.heading && f.allBullets && f.rentFirst && f.rentTotal && f.layoutLabel && f.stationKagi, f);
}

// ─── 悪い入力: 文章の形（通常の1通目）は物差しで外れる ───
{
  const prose = "🌟〇〇マンション 301号室\n\n家賃6万円台・敷金礼金なし、Aさんにかなりオススメ出来るお部屋となります！！\n\n1K洋室7帖で、2019年築のお部屋です！！\n\nお手隙の際にご査収ください😊！！";
  const p = simpleFormShape(prose);
  ok("文章の形: 見出し無し・点0", !p.heading && p.points === 0, p);
}


// ─── AIX ツールの事実（W4 の AixPropertyFacts と同じ形）: 並び・空の時・新着・ずれは強みにしない ───
{
  ok("事実なし→行なし", simpleRecFactsLines(null).length === 0 && simpleRecFactsLines({}).length === 0);
  const f = { equipment: ["浴室乾燥機", "独立洗面台", "浴室乾燥機"], matched: ["ペット可", "2階以上"], gaps: [{ field: "station", text: "駅徒歩12分" }], onlyOne: "この沿線で唯一の2LDK10万円以内", newArrival: true, sizeWords: ["洋6.5", "LDK14.5"] };
  const L = simpleRecFactsLines(f);
  const iM = L.findIndex((l) => l.includes("条件に合う所")), iO = L.findIndex((l) => l.includes("この物件だけ")), iE = L.findIndex((l) => l.includes("資料の設備")), iG = L.findIndex((l) => l.includes("ずれる所"));
  ok("事実: 合う所→唯一→設備→ずれ の順", iM > 0 && iM < iO && iO < iE && iE < iG, L);
  ok("事実: 設備は重ならない", (L[iE].match(/浴室乾燥機/g) ?? []).length === 1);
  ok("事実: ずれは強みにしない", L[iG].includes("強みの点にしない") && L[iG].includes("駅徒歩12分"));
  ok("事実: 広さは字のまま", L.some((l) => l.includes("洋6.5／LDK14.5") && l.includes("推測で足さない")));
  const n = simpleRecFormNote({ name: "Aさん", isNewArrival: false, newArrivalLine: newArrivalOpening("Aさん"), facts: f });
  ok("事実の新着→新着の1文（ピッカーが off でも）", n.includes("1件新着でAさんに"));
  ok("注記の最後に事実が来る", n.lastIndexOf("AIX ツールの物件の事実") > n.indexOf("締め文"));
  ok("事実が無い時は注記に事実の行が無い", !simpleRecFormNote({ name: "Aさん", isNewArrival: false }).includes("AIX ツール"));
}

// ─── 出口: 「・」の付け直し（足すだけ・1つでも「・」があれば触らない）───
{
  const r = fixSimpleBullets(draftNoBullet);
  ok("「・」無しの下書きに足す", r.added === 5 && simpleFormShape(r.text).allBullets, r);
  ok("足すだけ（行頭の「・」を外すと元の文に戻る）", r.text.replace(/^・/gm, "") === draftNoBullet);
  ok("「・」がある文は触らない", fixSimpleBullets(sentBullet).added === 0 && fixSimpleBullets(majority).added === 0);
  const withNote = "🌟〇〇 101号室\n\n（オススメポイント）\n家賃60,000円（合計65,000円）\n※ペット飼育申請時別途敷金1ヶ月\n\n🌟最大限割引しました初期費用の御見積書同封させて頂きました！";
  const w = fixSimpleBullets(withNote);
  ok("※・🌟の行には足さない", w.added === 1 && w.text.includes("\n※ペット") && w.text.includes("\n🌟最大限"), w.text);
  ok("見出しが無ければ触らない", fixSimpleBullets("🌟〇〇\n家賃").added === 0);
  ok("出口スイッチ 既定 off", simpleRecBulletFixOn({}) === false && simpleRecBulletFixOn({ SIMPLE_REC_BULLET_FIX: "on" }) === true);
}

// ─── スイッチ: 既定 off・on で on ───
ok("スイッチ 既定 off", simpleRecTakeuchiFormOn({}) === false);
ok("スイッチ on", simpleRecTakeuchiFormOn({ SIMPLE_REC_TAKEUCHI_FORM: "on" }) === true);

console.log(`simple-rec-form: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
