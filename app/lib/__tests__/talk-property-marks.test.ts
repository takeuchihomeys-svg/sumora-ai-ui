// 実行: npx tsx app/lib/__tests__/talk-property-marks.test.ts
// 2026-12-16 作業員W4: AIX ツールのトークの物件名の印（竹内さん「AIXツールとラインてらしあわせるひつようがあるので かなりつかいにくい」）
import { talkNameKey, talkPatterns, splitTalkMarks, talkMentions, talkKindOf } from "../talk-property-marks";

let pass = 0, fail = 0;
const t = (name: string, c: boolean) => { if (c) pass++; else { fail++; console.log(`  ✗ ${name}`); } };

const pats = talkPatterns([
  { name: "パシフィックリゾン小阪", sent: true },
  { name: "プレサンス心斎橋レヨン", sent: false },
  { name: "エクセルエルⅠ", sent: false },
  { name: "エクセルエル", sent: false },
  { name: "レオ", sent: false },
  { name: "パシフィック リゾン小阪", sent: false },
]);
t("鍵は NFKC・空白なし・小文字", talkNameKey(" ＡＢＣ　ハイツ ") === "abcハイツ");
t("3字未満の名前は印を付けない", !pats.some((p) => p.key === "レオ"));
t("同じ鍵は1つ・どれかが送っていれば送った", pats.filter((p) => p.key === talkNameKey("パシフィックリゾン小阪")).length === 1 && pats.find((p) => p.key === talkNameKey("パシフィックリゾン小阪"))!.sent);
t("長い名前が先", pats[0].key.length >= pats[pats.length - 1].key.length);

const s1 = splitTalkMarks("お送りしたパシフィックリゾン小阪202号室は、築年数が古めのお部屋となっております。", pats);
t("物件名に印・前後の文はそのまま", s1.length === 3 && s1[1].text === "パシフィックリゾン小阪" && s1[1].sent === true && s1.map((x) => x.text).join("") === "お送りしたパシフィックリゾン小阪202号室は、築年数が古めのお部屋となっております。");
const s2 = splitTalkMarks("パシフィック リゾン小阪とﾌﾟﾚｻﾝｽ心斎橋ﾚﾖﾝ", pats);
t("空白を越える", s2[0].key === talkNameKey("パシフィックリゾン小阪") && s2[0].text === "パシフィック リゾン小阪");
t("半角カナも当たる（元の字で返す）", s2.some((x) => x.key === talkNameKey("プレサンス心斎橋レヨン") && x.text === "ﾌﾟﾚｻﾝｽ心斎橋ﾚﾖﾝ"));
t("元の文に戻る", s2.map((x) => x.text).join("") === "パシフィック リゾン小阪とﾌﾟﾚｻﾝｽ心斎橋ﾚﾖﾝ");
const s3 = splitTalkMarks("エクセルエルIは？", pats);
t("Ⅰ（NFKC で I）も長い名前で当たる", s3[0].key === talkNameKey("エクセルエルⅠ") && s3[0].text === "エクセルエルI");
t("印が無い文は1つ", splitTalkMarks("ありがとうございます", pats).length === 1);
t("空の文は空", splitTalkMarks("", pats).length === 0 && splitTalkMarks(null, pats).length === 0);
const s4 = splitTalkMarks("50㎡のパシフィックリゾン小阪", pats);
t("NFKC で長さが変わる文も元の文で当てる", s4.some((x) => x.key && x.text === "パシフィックリゾン小阪") && s4.map((x) => x.text).join("") === "50㎡のパシフィックリゾン小阪");

const m = talkMentions(["プレサンス心斎橋レヨンの間取りに似た", "結構古くないですか？", "パシフィックリゾン小阪は…", "プレサンス心斎橋レヨンも"], pats);
t("トークに出た物件と最後に出た通", m.get(talkNameKey("プレサンス心斎橋レヨン")) === 3 && m.get(talkNameKey("パシフィックリゾン小阪")) === 2 && m.size === 2);

t("種類: 画像", talkKindOf("[画像]", null) === "image" && talkKindOf("", "https://x/y.png") === "image");
t("種類: スタンプ", talkKindOf("[スタンプ]") === "sticker");
t("種類: ファイル", talkKindOf("[ファイル] a.pdf") === "file");
t("種類: 動画等", talkKindOf("[動画]") === "other");
t("種類: 文", talkKindOf("こんにちは") === "text");

console.log(`talk-property-marks: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
