// 2026-12-27 作業員W2（台帳 #1665）: 返信の記録に入った AIX【内覧挨拶】の送信の見分け（scripts/lib/aix-greeting-as-reply.ts）と、根本の差分（scripts/root-cause-diff.ts）のつなぎの試験
// 実行: npx tsx scripts/lib/__tests__/aix-greeting-as-reply.test.ts（LLM も DB も使わない）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  AIX_GREETING_AFTER_MS, AIX_GREETING_BEFORE_MS, AIX_GREETING_EXCLUDED_METRIC,
  aixGreetingAsReplyOf, aixGreetingLine, greetingTemplateOf, tallyAixGreeting,
} from "../aix-greeting-as-reply";
import { buildViewingBeforeGreeting, viewingAfterThankLine, withViewingBeforeDetail, viewingBeforeDetailLine } from "../../../app/lib/viewing-greeting-text";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, detail?: unknown) => { if (ok) pass++; else { fail++; console.error(`✗ ${name}${detail === undefined ? "" : ` → ${JSON.stringify(detail)}`}`); } };
const ROOT = join(__dirname, "..", "..", "..");
const src = (p: string) => readFileSync(join(ROOT, p), "utf8").replace(/\r\n/g, "\n");
const at = (iso: string, ms: number) => new Date(Date.parse(iso) + ms).toISOString();

console.log("記録で見分ける（同じ会話の AIX【内覧挨拶】の送信・時刻の窓・同じ文）");
{
  const row = { created_at: "2026-12-05T06:57:54.434Z", sent_reply: "〇〇さん\n本日お時間頂きありがとうございました！！\n\n引き続きお部屋ピックアップしお送りさせていただきます！！", ai_draft: "下書き" };
  const same = "〇〇さん 本日お時間頂きありがとうございました！！ 引き続きお部屋ピックアップしお送りさせていただきます！！";
  t("3.6秒前の送信・空白だけ違う文 → 記録（内覧後の申込）", JSON.stringify(aixGreetingAsReplyOf(row, [{ at: at(row.created_at, -3_636), text: same, sub: "after:apply" }])) === JSON.stringify({ by: "log", sub: "after:apply" }));
  t("7.2秒前（実測の一番遠い番）も同じ送信", aixGreetingAsReplyOf(row, [{ at: at(row.created_at, -7_200), text: same, sub: "before" }])?.by === "log");
  t("窓の端（15秒前・5秒後）は入る", aixGreetingAsReplyOf(row, [{ at: at(row.created_at, -AIX_GREETING_BEFORE_MS), text: same }])?.by === "log" && aixGreetingAsReplyOf(row, [{ at: at(row.created_at, AIX_GREETING_AFTER_MS), text: same }])?.by === "log");
  t("窓の外（16秒前・6秒後）は同じ送信にしない", aixGreetingAsReplyOf(row, [{ at: at(row.created_at, -16_000), text: same }]) === null && aixGreetingAsReplyOf(row, [{ at: at(row.created_at, 6_000), text: same }]) === null);
  t("窓の中でも文が違えば同じ送信にしない（返信の直後に別の AIX を押した番）", aixGreetingAsReplyOf(row, [{ at: at(row.created_at, -2_000), text: "別の文です！！" }]) === null);
  t("形の名が空なら unknown", aixGreetingAsReplyOf(row, [{ at: at(row.created_at, -3_000), text: same, sub: " " }])?.sub === "unknown");
  t("悪い入力: 送った文が空・時刻が読めない・送信の時刻が読めない・送信が null", aixGreetingAsReplyOf({ ...row, sent_reply: "" }, [{ at: at(row.created_at, -3_000), text: "" }]) === null
    && aixGreetingAsReplyOf({ ...row, created_at: "x" }, [{ at: at("2026-12-05T06:57:54.434Z", -3_000), text: same }]) === null
    && aixGreetingAsReplyOf(row, [{ at: "x", text: same }]) === null && aixGreetingAsReplyOf(row, null) === null);
}

console.log("決まった文の形で見分ける（AIX の記録が無い 10/07 より前・記録の落ち）");
{
  const NAME = "〇〇さん";
  const before1 = buildViewingBeforeGreeting({ name: NAME, greeting: "お世話になっております！！", time: "14:00" });
  const before2 = buildViewingBeforeGreeting({ name: NAME, greeting: "", time: "13:30" });
  const before3 = buildViewingBeforeGreeting({ name: "", greeting: "お世話になっております！！", time: "" });
  const before4 = withViewingBeforeDetail(before1, viewingBeforeDetailLine({ properties: ["〇〇マンション"], place: "現地エントランス", address: null }));
  t("内覧前の3行（名前＋挨拶・本物の組み立て）", greetingTemplateOf(before1) === "before", before1);
  t("内覧前（名前だけ・今日すでに送った）", greetingTemplateOf(before2) === "before", before2);
  t("内覧前（挨拶だけ・名前が分からない）", greetingTemplateOf(before3) === "before", before3);
  t("内覧前（物件名と待ち合わせの1行を足した形）", greetingTemplateOf(before4) === "before", before4);
  t("頭の行の無い2行は形で見ない（返信の下書きと見分けにくい）", greetingTemplateOf(buildViewingBeforeGreeting({ name: "", greeting: "", time: "14:00" })) === null);
  t("返信の下書きの「はい😊！！」で始まる形は内覧前の AIX にしない", greetingTemplateOf("はい😊！！\n本日14時お部屋ご案内させて頂きます！\n本日は何卒よろしくお願い致します！！") === null);
  const thank = viewingAfterThankLine(NAME);
  t("内覧後の申込（物件名なし）", greetingTemplateOf(`${thank}\nお申込しお部屋抑えさせて頂きます！`) === "after:apply");
  t("内覧後の申込（物件名あり・名前なし）", greetingTemplateOf(`${viewingAfterThankLine("")}\n〇〇マンション101号室お申込しお部屋抑えさせて頂きます！`) === "after:apply");
  t("内覧後の申込誘導", greetingTemplateOf(`${thank}\nお気に召されましたらお申込しお部屋抑えさせて頂きます！気になる点出てきましたらお気軽にご連絡ください！`) === "after:apply_guide");
  t("「お気に召されましたら」付きで締めの無い文は申込にも申込誘導にもしない（返信の下書きの形）", greetingTemplateOf(`${thank}\nお気に召されましたらお申込しお部屋抑えさせて頂きます！`) === null);
  t("内覧後の見積（物件名あり・なし）", greetingTemplateOf("本日ご内覧頂きありがとうございました！！\n〇〇マンションの御見積書となります。〇〇さんお気に召されましたらお申込しお部屋抑えさせて頂きます！！お手隙の際にご査収ください！！") === "after:confirm_estimate"
    && greetingTemplateOf("本日ご内覧頂きありがとうございました！！\n御見積書となります。お気に召されましたらお申込しお部屋抑えさせて頂きます！！お手隙の際にご査収ください！！") === "after:confirm_estimate");
  t("内覧後の新着", greetingTemplateOf(`${thank}\n引き続き新着でおすすめできる物件が出次第ご連絡させて頂きます！`) === "after:search_new");
  t("決まった文に1行足した下書きは形にしない（AI の書いた内覧後の文・返信の下書き）", greetingTemplateOf(`${thank}\nお申込しお部屋抑えさせて頂きます！\n引き続きよろしくお願い致します！！`) === null);
  t("本番の返信の下書き（伏せた文）は形にしない", greetingTemplateOf("はい😊！！\n全然大丈夫です！！〇〇さんのご都合に合わせてじっくりご検討ください😌！！") === null
    && greetingTemplateOf("賃貸と購入はご状況やお住まいの期間によって変わりますので、一概にどちらが良いとは言い切れません😊！！") === null);
  t("改行が CRLF・前後の空白でも同じ", greetingTemplateOf(`  ${thank}\r\nお申込しお部屋抑えさせて頂きます！\r\n`) === "after:apply");
  t("悪い入力: null・undefined・空", greetingTemplateOf(null) === null && greetingTemplateOf(undefined) === null && greetingTemplateOf("   ") === null);
  t("記録が無い時は形で見る（記録の窓の外でも下書きが決まった文なら AIX）", JSON.stringify(aixGreetingAsReplyOf({ created_at: "2026-09-01T00:00:00Z", sent_reply: "直した文", ai_draft: `${thank}\nお申込しお部屋抑えさせて頂きます！` }, [])) === JSON.stringify({ by: "template", sub: "after:apply" }));
}

console.log("決まった文の正本（AIX の文が変わったら止まる）");
{
  const route = src("app/api/aix/action/route.ts");
  t("内覧後の申込の文", route.includes('"お申込しお部屋抑えさせて頂きます！"') && route.includes("${property_label}お申込しお部屋抑えさせて頂きます！"));
  t("内覧後の申込誘導の文", route.includes("お気に召されましたらお申込しお部屋抑えさせて頂きます！気になる点出てきましたらお気軽にご連絡ください！"));
  t("内覧後の見積の文", route.includes("本日ご内覧頂きありがとうございました！！\\n${propLine}") && route.includes("の御見積書となります。${gvName}お気に召されましたらお申込しお部屋抑えさせて頂きます！！お手隙の際にご査収ください！！"));
  t("内覧後の新着の文", route.includes("${thankLine}\\n引き続き新着でおすすめできる物件が出次第ご連絡させて頂きます！"));
  t("内覧後の1行目は viewingAfterThankLine・内覧前は buildViewingBeforeGreeting", route.includes("viewingAfterThankLine(gvName)") && route.includes("buildViewingBeforeGreeting("));
}

console.log("数えと1行");
{
  const hit = (by: "log" | "template", sub: string) => ({ by, sub });
  const list = [
    { hit: hit("log", "after:apply"), takeuchi: false, ex: "c1/r1" }, { hit: hit("log", "after:apply"), takeuchi: true, ex: "c2/r2" },
    { hit: hit("template", "before"), takeuchi: false, ex: "c3/r3" }, { hit: hit("log", "before"), takeuchi: false, ex: "c4/r4" },
    { hit: hit("log", "after:search_new"), takeuchi: false, ex: "c5/r5" }, { hit: hit("log", "after:apply"), takeuchi: false, ex: "c6/r6" },
  ];
  const x = tallyAixGreeting(list);
  t("数: 6・竹内さん 1・記録 5・形 1・形ごと", x.n === 6 && x.tk === 1 && x.by.log === 5 && x.by.template === 1 && x.bySub["after:apply"] === 3 && x.bySub.before === 2 && x.bySub["after:search_new"] === 1, x);
  t("例は5つまで", x.ex.length === 5 && x.ex[0] === "c1/r1");
  t("空の数え", tallyAixGreeting([]).n === 0 && aixGreetingLine(tallyAixGreeting([]), 167).includes(": 0（167番のうち）"));
  const line = aixGreetingLine(x, 167);
  t("1行に数・読み違いではない事", line.includes(": 6（167番のうち・竹内さん 1・見分け 記録 5／形 1") && line.includes("after:apply 3") && line.includes("読み違いではない"), line);
}

console.log("根本の差分の台本へのつなぎ（形）");
{
  const s = src("scripts/root-cause-diff.ts");
  t("AIX の文の行は今まで通り外す（entry_source が aix で始まる）", s.includes('.not("entry_source", "like", "aix%")'));
  t("会話ごとに AIX【内覧挨拶】の送信を読む（aix_usage_logs・greeting_viewing・送った物だけ）", /from\("aix_usage_logs"\)[\s\S]{0,200}\.eq\("aix_type", "greeting_viewing"\)[\s\S]{0,120}\.not\("sent_at", "is", null\)/.test(s) && s.includes("greetOf.get(r.conversation_id)"));
  const iSplit = s.indexOf("aixGreetingAsReplyOf("), iLoop = s.indexOf("for (const r of replyTurns)"), iRead = s.indexOf("readTurn(t, L,");
  t("層に分ける前に外す（見分け → 返信の番の輪 → readTurn の順）", iSplit > 0 && iLoop > iSplit && iRead > iLoop, { iSplit, iLoop, iRead });
  t("外した数を別の名前で書く・層の数の detail にも外した数", s.includes("AIX_GREETING_EXCLUDED_METRIC") && s.includes("excluded_aix_greeting: greet.n"));
  t("物差しの版を上げた（数が落ちたのは物差しの直し）", s.includes('const RULER = "2026-12-27-w2-1665b"'));
  t("外した名は層の名と混ざらない", !AIX_GREETING_EXCLUDED_METRIC.startsWith("root_layer:") && AIX_GREETING_EXCLUDED_METRIC === "root_turns_excluded:aix_greeting");
  t("写しの json にも外した番（数と例だけ）", /JSON\.stringify\(\{ day, from, to, n, nT, spent, ruler, aixGreeting: greet, turns: out, eyes \}/.test(s));
}

console.log(`\n${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
