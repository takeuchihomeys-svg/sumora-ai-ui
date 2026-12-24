// npx tsx scripts/lib/__tests__/takeuchi-style-diff.test.ts
// 2026-12-24 作業員W1（竹内さん 12/24 13時台「細かい部分ちゃんと理解して…全部細かいところまで俺に質問」）: 書き方の部品の分け方の自己点検（合成の文だけ・名前は YUMA）
import {
  styleOf, orderOf, sameSharedOrder, lengthBandOf, roleOfSentence, rolesOf, valueOf, diffKeysOf, tallyStyle, candidateOf, gistOf,
  roleSeqByScene, STYLE_KEYS, FEATURE_JA, ROLE_JA, type TurnPair,
} from "../takeuchi-style-diff";

let n = 0;
const t = (name: string, ok: boolean, info?: unknown) => { n++; if (!ok) { console.error("NG:", name, info ?? ""); process.exitCode = 1; } };

const TK = "YUMAさん\nお世話になっております😊\nかしこまりました！！\n確認させて頂きます！！\n何卒よろしくお願い致します！！";
const DR = "YUMAさん お世話になっております。承知いたしました。確認いたします。よろしくお願いいたします。";

// --- 部品 ---
const a = styleOf(TK), b = styleOf(DR);
t("呼び名と改行", a.name_head === true && a.name_break === true && b.name_head === true && b.name_break === false, { a: a.name_break, b: b.name_break });
t("開口・了承（お世話の後の一言）", a.opener === "お世話になっております" && a.ack === "かしこまりました" && b.ack === "承知", { a: a.ack, b: b.ack });
t("締めの種類", a.close === "何卒よろしく" && b.close === "よろしくお願い", { a: a.close, b: b.close });
t("何卒・絵文字・！！", a.nanitozo && !b.nanitozo && a.emoji_smile && !b.emoji_smile && a.bang && !b.bang);
t("字の書き分け（頂き・致し）", a.honor_itadaki === "漢字" && b.honor_itashi === "かな" && styleOf("お送り頂きます。ご確認いただけますと").honor_itadaki === "混ざり");
t("字が無い時は null（比べない）", styleOf("こんにちは").honor_mitsumori === null);
t("確認の約束", a.promise_check === true && styleOf("お送りさせて頂きます！！").promise_send === true);
t("呼び名が無い文", styleOf("お世話になっております").name_head === false && styleOf("お世話になっております").name_break === null);
t("長さの帯", lengthBandOf(10).startsWith("短い") && lengthBandOf(100).startsWith("中") && lengthBandOf(200).startsWith("長い") && lengthBandOf(300).startsWith("とても長い"));

// --- 書く順 ---
t("順は現れた位置の順", orderOf("ありがとうございます！！確認させて頂きます！！何卒よろしくお願い致します") === "お礼>約束>締め", orderOf("ありがとうございます！！確認させて頂きます！！何卒よろしくお願い致します"));
t("両方にある部品だけで順を比べる", sameSharedOrder("お礼>約束>締め", "約束>締め") && !sameSharedOrder("お礼>約束", "約束>お礼") && sameSharedOrder("", "お礼"));

// --- 役目 ---
t("1文の役目（上から先に当たった物）", roleOfSentence("何卒よろしくお願い致します") === "close" && roleOfSentence("ご都合よろしいお日にちにご案内させて頂きます") === "viewing" && roleOfSentence("家賃は8万円となります") === "answer");
t("役目の並び（同じ役目が続けば1つ・呼び名は数えない）", rolesOf(TK).join(">") === "greet>uke>promise>close", rolesOf(TK));
t("役目の表に answer がある", "answer" in ROLE_JA && Object.keys(ROLE_JA).length === 13);

// --- 違いの札 ---
const pair = (id: number, staff: string, draft: string | null, o: Partial<TurnPair> = {}): TurnPair => ({ id, conv: `0000000${id}-aaaa`, scene: "返信", writer: "takeuchi", verdict: "differ", staff, draft, ...o });
const keys = diffKeysOf(pair(1, TK, DR, { missingActs: ["viewing_invite"], factDiff: true }));
t("違いの札: 部品・役目・中身", keys.includes("nanitozo:有 vs 無") && keys.includes("ack:かしこまりました vs 承知") && keys.includes("act_miss:viewing_invite") && keys.includes("fact:違う"), keys);
t("下書きが無い番は札なし", diffKeysOf(pair(2, TK, null)).length === 0 && diffKeysOf(pair(3, TK, "  ")).length === 0);
t("長さは 0.6〜1.6 倍を同じと見る", !diffKeysOf(pair(4, "あいうえおかきくけこ", "あいうえおかきくけこさし")).some((k) => k.startsWith("length:")) && diffKeysOf(pair(5, "あいう", "あいうえおかきくけこさしすせそ")).includes("length:竹内さんが短い"));
t("部品の鍵はすべて日本語の名前がある", STYLE_KEYS.every((k) => k in FEATURE_JA), STYLE_KEYS.filter((k) => !(k in FEATURE_JA)));
t("valueOf: 知らない鍵は null", valueOf(a, "no_such_key") === null && valueOf(a, "nanitozo") === "有");

// --- 数え・候補 ---
const pairs: TurnPair[] = [];
for (let i = 0; i < 8; i++) pairs.push(pair(10 + i, TK, DR));
for (let i = 0; i < 2; i++) pairs.push(pair(30 + i, TK.replace("何卒", ""), DR));
pairs.push(pair(40, TK, DR, { writer: "employee" }));
const tally = tallyStyle(pairs);
const nan = tally.find((x) => x.feature === "nanitozo")!;
t("何卒: 竹内さんの番だけ数える・違った番・竹内さんの分かれ", nan.diffTurns === 8 && nan.takeuchiN === 10 && nan.takeuchi[0].v === "有" && Math.abs(nan.topShare - 0.8) < 1e-9, nan);
t("候補: 竹内さんが7割以上で下書きが外れる＝gap", candidateOf(nan) === "gap");
t("候補: 竹内さん自身が割れる＝split", candidateOf({ ...nan, topShare: 0.6 }) === "split");
t("候補: 中身の違い＝content・番が少ない＝small", candidateOf({ ...nan, feature: "act_miss" }) === "content" && candidateOf({ ...nan, diffTurns: 2 }) === "small");
t("例の id は会話の頭8字と番の id だけ", nan.byDir[0].ex.every((e) => /^#\d+ \S{1,8}$/.test(e)), nan.byDir[0].ex);
t("要点の文（本文を出さない）", gistOf("nanitozo", "有 vs 無") === "竹内さん 有／下書き 無" && gistOf("role_miss", "close") === ROLE_JA.close);
const rs = roleSeqByScene(pairs);
t("場面ごとの役目の並び（4番以上の場面だけ・竹内さんの番だけ）", rs.length === 1 && rs[0].n === 10 && rs[0].takeuchi[0].v === "greet>uke>promise>close", rs[0]?.takeuchi);

console.log(process.exitCode ? `NG（${n}件中に失敗あり）` : `ok ${n}件`);
