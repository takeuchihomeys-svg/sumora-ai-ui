// app/lib/__tests__/far-move-in-search-now.test.ts — 2026-12-07 竹内さん（至急）:
//   初回の条件「①【ご入居の時期】⇒2月までに」（12/06）に「12月17日頃から本格的にお部屋探しを…」の時期の約束の下書きが出た。
//   「までに」は期限（1月入居かもしれない）＝今から探す。約3ヶ月（#737 の約110日）より近い入居は今から探す。早く良い物件があれば引っ越す旨も今から。
// 実行: npx tsx app/lib/__tests__/far-move-in-search-now.test.ts
import { farMoveInTurn, resolveMoveInStart, farMoveInFactLine, moveInEarlyOk } from "../contact-promise";

let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };
const NOW = "2026-12-06T16:50:00.000Z"; // JST 12/07 1:50
const form = (when: string) => `▶【お部屋お探し中！】\n\n（ご希望のお部屋探しご条件）\n①【ご入居の時期】⇒${when}\n\n②【ご希望の家賃（〇万円〜〇万円）】⇒上限12万`;
const turn = (when: string, cond: string | null = when, extra = "") => farMoveInTurn({
  customerTurn: [{ text: form(when) + extra, at: NOW }], conditionMoveIn: cond, staffHistory: [], nowIso: NOW,
});

// 本番の1通（12/06）
t("★ 2月までに → 時期の約束にしない（今から探す）", turn("2月までに") === null, turn("2月までに"));
t("2月までに: 始まりとして読まない", resolveMoveInStart("2月までに", NOW) === null);
t("1月中旬まで → 今から", turn("1月中旬まで") === null);
t("3月末迄 → 今から", turn("3月末迄") === null);
// 約110日より近い入居は今から
t("2月（約57日先）→ 今から", turn("2月") === null, turn("2月"));
t("3月中旬（約100日先）→ 今から", turn("3月中旬") === null, turn("3月中旬"));
// 約110日より先は今まで通り時期の約束
const far = turn("5月");
t("5月（約146日先）→ 時期の約束", !!far && far.contact.m === 3, far);
// 早く良い物件があれば引っ越す旨
t("5月でも『良い物件があれば早めに引っ越したい』→ 今から", turn("5月", "5月", "\n良い物件があれば早めに引っ越したいです") === null);
t("5月でも『見つかり次第』→ 今から", turn("5月", "5月", "\n見つかり次第引っ越します") === null);
t("5月でも『早まっても大丈夫』→ 今から", turn("5月", "5月", "\n早まっても大丈夫です") === null);
// 2026-12-07 全件監査: 「いい物件があれば教えて／紹介して」は紹介の頼みで時期の話でない（a3cc571e の形・1月末で約111日先の約束を消していた）
const far2 = turn("5月", "5月", "\nいい部屋あれば紹介いただきたいです");
t("5月で『いい部屋あれば紹介いただきたい』→ 時期の約束のまま", !!far2 && far2.contact.m === 3, far2);
t("『良い物件があれば教えてください』→ 早くても可にしない", !moveInEarlyOk("良い物件があれば教えてください"));
t("『いい物件があったら送ってください』→ 早くても可にしない", !moveInEarlyOk("いい物件があったら送ってください。"));
t("『良い物件があればすぐ入居したい』→ 早くても可", moveInEarlyOk("良い物件があればすぐ入居したいです"));
t("『いいところが見つかれば引越し時期は早めても』→ 早くても可", moveInEarlyOk("いいところが見つかれば引越し時期は早めてもいいです"));
t("条件の入居欄『良い物件あれば早めに』→ 早くても可", moveInEarlyOk("5月（良い物件あれば）", { field: true }));
t("取りこぼし『見つかればすぐにでも』→ 早くても可", moveInEarlyOk("見つかればすぐにでも引っ越したいです"));
t("『早く見つかれば』→ 早くても可", moveInEarlyOk("早く見つかればそれでもOKです"));
// 事実の1行（ブレインに渡す『1ヶ月半前から本格的に』）も約110日以内は出さない
t("事実の1行: 2月は出さない", farMoveInFactLine("2月", NOW) === null);
t("事実の1行: 2月までには出さない", farMoveInFactLine("2月までに", NOW) === null);
t("事実の1行: 5月は出す", !!farMoveInFactLine("5月", NOW));
// 止める
process.env.FAR_MOVE_IN_SEARCH_NOW = "off";
t("off: 2月は前のまま時期の約束", !!turn("2月"));
delete process.env.FAR_MOVE_IN_SEARCH_NOW;

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
