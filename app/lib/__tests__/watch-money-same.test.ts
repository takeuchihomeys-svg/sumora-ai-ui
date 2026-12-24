// 2026-12-24 作業員W2（KB 246945a7・本物の外れの事実7番）: 見張りの物差し V2f（LINE_WATCH_MONEY_SAME・既定 off・記録だけ）
// 文は作り物（本番の3番 19892・23012・24051 の形だけを写した・名前と条件の値は変えた）。
// 実行: npx tsx app/lib/__tests__/watch-money-same.test.ts
import { moneyValueOf, moneyMentionsOf, moneyConflictRelaxed, watchMoneySameOn } from "../watch-money-same";
import { judgeTurn, type JudgeInput } from "../line-watch-judge";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra?: unknown) => { if (cond) pass++; else { fail++; console.error("✕", name, extra !== undefined ? JSON.stringify(extra) : ""); } };
const withSw = <T>(v: "on" | "off" | undefined, f: () => T): T => {
  const prev = process.env.LINE_WATCH_MONEY_SAME;
  if (v === undefined) delete process.env.LINE_WATCH_MONEY_SAME; else process.env.LINE_WATCH_MONEY_SAME = v;
  try { return f(); } finally { if (prev === undefined) delete process.env.LINE_WATCH_MONEY_SAME; else process.env.LINE_WATCH_MONEY_SAME = prev; }
};

// ── 値に直す ──
ok("13万＝13万円", moneyValueOf("13", "万") === 130_000 && moneyValueOf("13", "万円") === 130_000);
ok("6.3万", moneyValueOf("6.3", "万") === 63_000);
ok("65,000円", moneyValueOf("65,000", "円") === 65_000);
ok("0円も値", moneyValueOf("0", "円") === 0);
ok("読めない数字は null", moneyValueOf("1.2.3", "万") === null);
{
  const m = moneyMentionsOf("家賃7万円前半台で探します")!;
  ok("前半台の幅 7万〜7.5万未満", m.length === 1 && m[0].lo === 70_000 && m[0].hi === 74_999, m);
  const h = moneyMentionsOf("8万円後半のお部屋")!;
  ok("後半の幅 8.5万〜9万未満", h[0].lo === 85_000 && h[0].hi === 89_999, h);
  const d = moneyMentionsOf("5万円台")!;
  ok("台の幅 5万〜6万未満", d[0].lo === 50_000 && d[0].hi === 59_999, d);
  const y = moneyMentionsOf("3,850円台")!;
  ok("円の時は幅にしない", y[0].lo === 3_850 && y[0].hi === 3_850, y);
  ok("読めない語があれば null（下書き・スタッフの側）", moneyMentionsOf("1.2.3万円") === null);
  ok("会話の側は読めない語を飛ばす", (moneyMentionsOf("1.2.3万円と9万円", { lenient: true }) ?? []).map((x) => x.value).join() === "90000");
}

// ── 直る形（本番の3番の形） ──
// ① 単位の書き方だけ＋② 下書きだけがお客様の言った前の額も言う（23012 の形）
const G1 = "やはり9万以内は厳しいですか… 10万とかでもいいので駅に近い物件はございますでしょうか？";
const D1 = "かしこまりました！！\n駅周辺全域から家賃10万以内・1LDKで〇〇さんにオススメできるお部屋ピックアップしてお送りさせて頂きます！！\n9万以内ですとお部屋に限りがございますので、10万以内で探させて頂きます😊！！";
const S1 = "かしこまりました！！\n家賃10万円まで上げさせていただきオススメできるお部屋ピックアップさせていただきます😊！！";
ok("23012 の形: 10万＝10万円・9万はお客様の言った額", moneyConflictRelaxed(D1, S1, G1) === true);
// ② 下書きは幅・スタッフは上限（24051 の形）
const G2 = "②【ご希望の家賃（◯万円〜◯万円）】⇒ 8万円〜9万円程度（共益費込み）";
const D2 = "ご条件お送り頂きありがとうございます！！\n〇〇駅周辺全域から、家賃8万円〜9万円・1LDKのお部屋をピックアップしてお送りさせて頂きます！！";
const S2 = "ご条件お送り頂きありがとうございます！！\n〇〇駅周辺全域から、家賃9万円以内・1LDKのお部屋をピックアップしてお送りさせて頂きます！！";
ok("24051 の形: 9万円は同じ・8万円はお客様の言った額", moneyConflictRelaxed(D2, S2, G2) === true);
// ③ スタッフが幅の言い方（19892 の形）
const D3 = "かしこまりました！！\n〇〇にできるだけ近いエリア・家賃7.2万以内で、2階以上のお部屋をピックアップさせて頂きます！！";
const S3 = "かしこまりました！！\n〇〇にできるだけ近いエリアから家賃7万円前半台で、2階以上のお部屋をピックアップさせて頂きます！！";
ok("19892 の形: 7.2万は 7万円前半台の中（会話が無くても）", moneyConflictRelaxed(D3, S3, "") === true);

// ── 守り（本物の食い違いは残す） ──
ok("守り: お客様が上げたのに下書きが前の額のまま（スタッフの額が下書きに無い）",
  moneyConflictRelaxed("家賃9万以内でピックアップしてお送りさせて頂きます！！", S1, G1) === false);
ok("守り: 下書きが会話にも無い額を言った（作った額）",
  moneyConflictRelaxed("家賃10万以内・初期費用25万円以内でピックアップさせて頂きます！！", S1, G1) === false);
ok("守り: 幅の外（7.8万と 7万円前半台）", moneyConflictRelaxed(D3.replace("7.2万", "7.8万"), S3, "") === false);
ok("守り: 円の幅は作らない（3,900円と 3,850円台）", moneyConflictRelaxed("月額3,900円となります！！", "月額3,850円台となります！！", "") === false);
ok("守り: 読めない語が下書きにある", moneyConflictRelaxed("家賃1.2.3万円でピックアップ", S1, G1) === false);
ok("守り: 片側に金額が無い時は呼ばれても外さない", moneyConflictRelaxed("ピックアップさせて頂きます！！", S1, G1) === false && moneyConflictRelaxed(D1, "ピックアップさせて頂きます！！", G1) === false);
ok("守り: 会話の額でもスタッフの額が下書きに無ければ外さない（スタッフ 11万円・下書き 10万）",
  moneyConflictRelaxed(D1, "家賃11万円まで上げさせていただきます！！", G1 + " 11万") === false);

// ── スイッチ ──
ok("既定 off", withSw(undefined, () => watchMoneySameOn()) === false);
ok("=on で on", withSw("on", () => watchMoneySameOn()) === true);

// ── 判定の通し（off は今と同じ・on だけ金額の食い違いが外れる） ──
const employee = { writer: "employee" as const, confidence: "sure" as const, source: "device" };
const win = (staff: string[]): JudgeInput["window"] => ({
  closed: true,
  texts: staff.map((t, k) => ({ at: `2026-12-12T03:0${5 + k}:00.000Z`, text: t, burst: true })),
  presses: [], aixMessages: 0, aixMessagesBurst: 0, aixTexts: [],
});
const reply = (draft: string, staff: string, ground: string): JudgeInput => ({ draft, brainAction: "", brainReplyMode: "auto_reply", hasBrain: true, window: win([staff]), staffFactGround: ground, staffWriter: employee, customerText: ground });
for (const [name, d, s, g] of [["23012 の形", D1, S1, G1], ["24051 の形", D2, S2, G2], ["19892 の形", D3, S3, "家賃7万前半くらいで"]] as const) {
  const off = withSw("off", () => judgeTurn(reply(d, s, g)));
  const on = withSw("on", () => judgeTurn(reply(d, s, g)));
  ok(`${name}: off は金額の食い違い（今と同じ）`, off.detail.reason === "fact_conflict" && (off.detail.facts?.conflict ?? []).includes("money"), off.detail);
  ok(`${name}: on は金額の食い違いにしない・印を残す`, !(on.detail.facts?.conflict ?? []).includes("money") && on.detail.reason !== "fact_conflict" && (on.detail.measure_notes ?? []).includes("money_same_value_v2f"), on.detail);
}
{
  const d = "家賃9万以内でピックアップしてお送りさせて頂きます！！";
  const on = withSw("on", () => judgeTurn(reply(d, S1, G1)));
  ok("守りの通し: 前の額のままの下書きは on でも金額の食い違い", on.detail.reason === "fact_conflict" && (on.detail.facts?.conflict ?? []).includes("money"), on.detail);
}

console.log(`watch-money-same: ${pass} ok / ${fail} ng`);
if (fail) process.exit(1);
