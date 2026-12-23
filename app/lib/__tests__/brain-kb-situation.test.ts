// 2026-10-23 竹内さんの決定を状況で引く（brain-kb-situation.ts・優先順位の段の P1 の取り寄せ）
// 実行: npx tsx app/lib/__tests__/brain-kb-situation.test.ts（自己完結ハーネス。全 PASS で exit 0）
import {
  priorityKbSituationOn, triggersOf, knowerOf, qualifiersOf, turnSituationOf, matchOne, matchKbSituations, normalizeKbSituation, refineKbSituation, customerParts, factTopicsOf, ackForm,
  TRIGGER_KEYS, QUALIFIER_KEYS, SENT_KEYS, STAGES, type KbSituation, type TurnSituation,
} from "../brain-kb-situation";
import { pickPulledRows } from "../brain-priority-server";
import { renderPulledBlock } from "../brain-priority";
import type { RagRow } from "../design-knowledge-rag";
import sitsJson from "../kb-situations.json";

let passed = 0, failed = 0; const failures: string[] = [];
function ok(name: string, cond: boolean, detail = "") { if (cond) passed++; else { failed++; failures.push(`${name} ${detail}`); } }
const has = (a: readonly string[], ...xs: string[]) => xs.every((x) => a.includes(x));

// スイッチ
ok("既定 off", !priorityKbSituationOn({}));
ok("on", priorityKbSituationOn({ BRAIN_PRIORITY_KB_SITUATION: "on" }));

// きっかけ（q047: 送った見積の金額の確かめ＋内覧の日時）
const t47 = triggersOf("初期費用156980であってますか？\n今日14時30分からお願いします", { estimateSent: true });
ok("q047 確かめ＋日時", has(t47, "cost_confirm_sent", "viewing_time") && !t47.includes("cost_request"), JSON.stringify(t47));
ok("見積を送る前の「いくら」は依頼", triggersOf("初期費用いくらですか？", { estimateSent: false }).includes("cost_request"));
// q106: 申込の意思＋流れの質問（1つの文から両方）
const t106 = triggersOf("ありがとうございます！\n他社より安いため契約させて頂きたいのですが、審査など詳細お聞きしてもよろしいでしょうか？");
ok("q106 意思＋流れ", has(t106, "apply_intent", "apply_process") && !t106.includes("screening_concern"), JSON.stringify(t106));
ok("審査の不安", triggersOf("カードブラックなので厳しいかと💦").includes("screening_concern"));
ok("空き", triggersOf("角部屋はもう空いてないですか？").includes("availability"));
ok("中身の問い", triggersOf("ここ駐車場と駐輪場ありますか？？").includes("property_fact"));
ok("検討", triggersOf("長居の方と悩んでいるので検討させていただきます。").includes("considering"));
ok("見送り", triggersOf("転勤の件無くなりましたので今回は見送りでお願いします。").includes("decline"));
ok("了承だけ（打ち間違いも）", JSON.stringify(triggersOf("よろしくお願います！")) === '["ack_thanks"]');
ok("気になる", triggersOf("アーバネックス気になります！").includes("interest"));
ok("実際に見たい＝内覧の希望", triggersOf("どれもいい感じの物件なんですが実際に見て決めたいです。").includes("viewing_request"));
// 画像の読み取りの文字（画面の「実際に見学したい」）は依頼と読まない
const ocr = "[画像] 【物件情報画面】\n実際に見学したい\n7.5万円\nこの物件の見積もりお願いします。";
ok("画像の文字を読まない", !customerParts(ocr).some((x) => /見学/.test(x)) && customerParts(ocr).some((x) => /見積もり/.test(x)));
const tocr = triggersOf(ocr);
ok("画像は持ち込み・見学は無い", has(tocr, "property_share", "cost_request") && !tocr.includes("viewing_request"), JSON.stringify(tocr));

// 知っている人
const sent0 = { estimate_sent: true, properties_sent: true, viewing_booked: false, promise_open: false, applied: false };
ok("送った見積の確かめ＝材料", knowerOf("cost_confirm_sent", sent0) === "materials");
ok("流れ＝材料", knowerOf("apply_process", sent0) === "materials");
ok("空き＝スタッフ", knowerOf("availability", sent0) === "staff");
ok("新しい見積＝スタッフ（前に別の見積を送っていても）", knowerOf("cost_request", sent0) === "staff");

// 状況の条件
ok("他社", qualifiersOf("他の不動産が31万だったので", ["considering"]).includes("competitor"));
ok("複数の依頼", qualifiersOf("x", ["cost_request", "viewing_time"]).includes("multi_request"));
ok("初回", qualifiersOf("x", ["property_share"], { firstContact: true }).includes("first_contact"));
ok("約束が残る", qualifiersOf("x", ["ack_thanks"], { promiseOpen: true }).includes("after_promise"));
ok("物件を指さない費用", qualifiersOf("送って下さってる部屋は初期費用はいくらですか？", ["cost_request"]).includes("unspecified_property"));
ok("物件名のある費用は指さないにしない", !qualifiersOf("昭和グランドハイツ恵比寿の初期費用教えて下さい", ["cost_request"]).includes("unspecified_property"));
ok("見積だけの持ち込み", qualifiersOf("x", ["property_share", "cost_request"]).includes("estimate_only_share") && !qualifiersOf("x", ["property_share", "cost_request", "availability"]).includes("estimate_only_share"));
ok("中身の種類", JSON.stringify(factTopicsOf("202は子ども不可ですか？")) === '["子ども"]');

// 整え
const n1 = normalizeKbSituation("id1", { general: false, about: "handling", match: "all", triggers: ["cost_request", "nope", "viewing_request"], qualifiers: ["competitor", "zzz"], stages: ["viewing", "x"], requires: ["estimate_sent", "y"], excludes: [], knower: "staff", action: "aix", aix: "estimate_sheet", summary: "  a  b " });
ok("語彙の外を落とす", !!n1 && JSON.stringify(n1.triggers) === '["cost_request","viewing_request"]' && JSON.stringify(n1.qualifiers) === '["competitor"]' && JSON.stringify(n1.stages) === '["viewing"]' && JSON.stringify(n1.requires) === '["estimate_sent"]' && n1.summary === "a b", JSON.stringify(n1));
ok("きっかけ無しは全般", normalizeKbSituation("id2", { triggers: [] })!.general === true);
ok("1つだけなら all にしない", normalizeKbSituation("id3", { match: "all", triggers: ["considering"] })!.match === "any");

// 当て方
const base: KbSituation = { id: "a", general: false, about: "handling", match: "any", triggers: ["cost_request"], qualifiers: [], stages: [], requires: [], excludes: [], knower: "any", action: "promise", aix: null, summary: "" };
const T = (over: Partial<TurnSituation> = {}): TurnSituation => ({ triggers: ["cost_request"], sent: { ...sent0 }, stage: "proposing", knower: { cost_request: "staff" }, qualifiers: [], topics: [], ...over });
ok("きっかけが同じなら当たる", !!matchOne(base, T()));
ok("きっかけが違えば当たらない", !matchOne(base, T({ triggers: ["cost_confirm_sent"], knower: { cost_confirm_sent: "materials" } })));
ok("前提が無ければ当たらない", !matchOne({ ...base, requires: ["viewing_booked"] }, T()));
ok("無い事が前提の物があれば当たらない", !matchOne({ ...base, excludes: ["estimate_sent"] }, T()));
ok("条件が番に無ければ当たらない", !matchOne({ ...base, qualifiers: ["competitor"] }, T()) && !!matchOne({ ...base, qualifiers: ["competitor"] }, T({ qualifiers: ["competitor"] })));
ok("知っている人が違えば当たらない", !matchOne({ ...base, knower: "materials" }, T()));
ok("all は全部そろう時だけ", !matchOne({ ...base, match: "all", triggers: ["cost_request", "viewing_request"] }, T()) && !!matchOne({ ...base, match: "all", triggers: ["cost_request", "viewing_request"] }, T({ triggers: ["cost_request", "viewing_request"] })));
ok("きっかけを多く並べた any は全般", !matchOne({ ...base, triggers: ["cost_request", "interest", "considering"] }, T()));
ok("文の中身・仕組みの決まりは引かない", !matchOne({ ...base, about: "content" }, T()) && !matchOne({ ...base, about: "system" }, T()));
ok("段が違えば外す", !matchOne({ ...base, stages: ["applying"] }, T()) && !!matchOne({ ...base, stages: ["applying"] }, T({ stage: null })));
const pf = { ...base, triggers: ["property_fact" as const], topics: ["フリーレント"] };
ok("中身の種類が違えば当たらない", !matchOne(pf, T({ triggers: ["property_fact"], knower: { property_fact: "staff" }, topics: ["子ども"] })) && !!matchOne(pf, T({ triggers: ["property_fact"], knower: { property_fact: "staff" }, topics: ["フリーレント"] })));
const m3 = matchKbSituations([{ ...base, id: "x1" }, { ...base, id: "x2", qualifiers: ["competitor"] }, { ...base, id: "x3", requires: ["estimate_sent"] }], T({ qualifiers: ["competitor"] }), 2);
ok("細かく一致した方を先に・上位 k", m3.length === 2 && m3[0].id === "x2", JSON.stringify(m3));

// 題からの直し
const r1 = refineKbSituation(base, "【決定】お客様が引用（メンション）した画像の種類を読み…");
ok("引用は条件に", (r1.qualifiers ?? []).includes("quoted"));
ok("2通目の文の決まりは中身", refineKbSituation(base, "【決定】見積書の2通目の締めは採点の刺さり具合").about === "content");
ok("扱いの語があれば扱いのまま", refineKbSituation(base, "【決定】見積の依頼の番は約束の返信（初期費用の御見積書を作成しお送り）").about === "handling");

// q047 の番の状況で「見積の依頼」の決定を引かない（本番の取り寄せの道）
const row = (id: string, title: string, priority: number, tags: string[], created_at: string): RagRow => ({ id, title, insight: "本文", tags, is_current: true, created_at, priority } as unknown as RagRow);
const rows: RagRow[] = [
  row("p0-1", "★原則の題", 0, ["AIX", "判断"], "2026-10-01"),
  row("est-req", "【決定】見積の依頼の番は約束の返信 — 後で AIX", 1, ["竹内さんの決定"], "2026-10-02"),
  row("cost-confirm", "【決定】送った見積の金額の確かめは返信で答える", 1, ["竹内さんの決定"], "2026-10-03"),
];
const sits = new Map<string, KbSituation>([
  ["est-req", { ...base, id: "est-req", triggers: ["cost_request"], knower: "staff" }],
  ["cost-confirm", { ...base, id: "cost-confirm", triggers: ["cost_confirm_sent"], requires: ["estimate_sent"], knower: "materials", action: "reply" }],
]);
const turn47 = turnSituationOf({ text: "初期費用156980であってますか？\n今日14時30分からお願いします", estimateSent: true, propertiesSent: 17, status: "proposing" });
const pulled = pickPulledRows(rows, "cost", "x", "2026-10-23T00:00:00Z", { situation: turn47, sits });
ok("P0 が先頭・状況が同じ決定だけ", pulled.map((r) => r.id).join(",") === "p0-1,cost-confirm", JSON.stringify(pulled));
ok("当たりの印", pulled[1].sit === "cost_confirm_sent・前提 estimate_sent");
const blk = renderPulledBlock("cost", pulled, null);
ok("状況が同じ決定の枠", /状況（お客様が言った事・もう送った事・答えを知っている人）が同じ/.test(blk) && /当たり: cost_confirm_sent/.test(blk), blk);
ok("状況の当て方が無い時は今まで通り（P1 は引かない）", pickPulledRows(rows, "cost", "初期費用", "2026-10-23T00:00:00Z", { p1: false }).map((r) => r.id).join(",") === "p0-1");
ok("題の — の後ろを切る（語の点の枠）", /^- 【決定】見積の依頼の番は約束の返信$/m.test(renderPulledBlock("cost", [{ id: "e", title: "【決定】見積の依頼の番は約束の返信 — 後で AIX", insight: "", priority: 1 }], null)));

// 状況のファイル（語彙の外が無い）
const items = (sitsJson as { items: KbSituation[] }).items;
ok("状況のファイルがある", items.length >= 150, String(items.length));
const bad = items.filter((s) => s.triggers.some((x) => !TRIGGER_KEYS.includes(x)) || (s.qualifiers ?? []).some((x) => !QUALIFIER_KEYS.includes(x)) || [...s.requires, ...s.excludes].some((x) => !SENT_KEYS.includes(x)) || s.stages.some((x) => !(STAGES as readonly string[]).includes(x)));
ok("語彙の外が無い", bad.length === 0, bad.map((s) => s.id).join(","));

// 2026-12-23 W2（統括役の頼み・BRAIN_PRIORITY_KB_SITUATION の試験の16問で other だった番の見直し）: 実物の文をそのまま入れる
{
const T = (t: string, f: { estimateSent?: boolean; hasImage?: boolean } = {}) => triggersOf(t, f);
const J = (x: unknown) => JSON.stringify(x);
ok("q666 内覧の時間の変更", has(T("14時のご案内に変更できますか？"), "viewing_time"), J(T("14時のご案内に変更できますか？")));
ok("出した時間帯の承諾（36bb96d9 12/02・12/17）", has(T("その時間帯でお願いいたします(おねがいいたします)"), "viewing_time"));
ok("入居日の変更は内覧の日時にしない", !T("入居日を12/30に変更できますか？").includes("viewing_time"));
ok("その日でお願いします（入居日の返事にもなる）は内覧の日時にしない", !T("その日でお願いします").includes("viewing_time"));
const q669 = "申し訳ございません。\n残業続きで返信を失念しておりました。\n\n一点質問なのですが、こちらの物件に決めたとして、12/30に入居することは可能でしょうか？";
ok("q669 日付＋入居の可否の問い", has(T(q669), "move_in_date") && !T(q669).includes("other"), J(T(q669)));
ok("12月末の入居って今からでも行けますか（65c2df5b）", has(T("12月末の入居って今からでも行けますか？"), "move_in_date"));
ok("1月末入居って出来ますか（58ae93f3）", has(T("ありがとうございます、1月末入居って出来ますか？？ 遅いですかね"), "move_in_date"));
ok("12月下旬までに入居できるお部屋（3d2b1f6a）", has(T("また、プレサンスなんばラフィーネで12月下旬までに入居できるお部屋はございますでしょうか。"), "move_in_date"));
ok("希望の言い切りは入居日の問いにしない（5f455f99 12/15）", !T("1月中旬くらいには入居できたら助かります。").includes("move_in_date") && !T("8月に引越し予定です。").includes("move_in_date"));
const q672 = "お返事できてなくてすみません！\n彼女とも一緒に見てみて、\nまた他の物件もサイトで見た中で気になるものがあれば随時連携させていただきます🙇";
ok("q672 一緒に見てみて・随時連携＝保留", has(T(q672), "considering"), J(T(q672)));
ok("q576 後ほど確認致します＝保留", J(T("ありがとうございます。\n後ほど確認致します。")) === J(["considering"]), J(T("ありがとうございます。\n後ほど確認致します。")));
ok("相方と話してみます（f2967621）", has(T("ありがとうございます！\n相方と話してみますm(_ _)m"), "considering"));
ok("親に確認を取ります（af78236a）", has(T("初期費用出してくれる親に確認を取りますので、もう少しお待ちください"), "considering"));
ok("相談した結果は保留にしない（7404aa41 12/18）", !T("お世話になっております。\n妻と相談した結果、レジディア都島Ⅱが1番気になります。\n急ですが明日は内見可能でしょうか？").includes("considering"));
ok("こちらへの相談の頼みは保留にしない", !T("審査について相談させてください").includes("considering"));
const q553 = "クリーニング代は記載がないように思えたのですが、別途かかることはありますか？\n仕事に戻らないと行けないので、後ほどご連絡させていただきます。";
ok("q553 送った資料の費用の確かめ＋後で連絡", has(T(q553, { estimateSent: true }), "cost_confirm_sent", "considering"), J(T(q553, { estimateSent: true })));
ok("q637 絵文字つきのお礼", J(T("ありがとうございます😭")) === J(["ack_thanks"]));
ok("q667 はーい", J(T("はーい")) === J(["ack_thanks"]));
for (const a of ["宜しくお願いいたします(Brown bow)", "よろしくお願いします🙇🏻‍♀️⸒⸒", "有難う御座います。", "とっても助かります！！\nこちらこそ引き続き\n宜しくお願い致します(よろしく)", "かしこまりました🫡 ありがとうございます！", "(emoji)"]) ok("了承だけ: " + a, J(T(a)) === J(["ack_thanks"]), J(T(a)));
ok("ackForm は絵文字・LINE の絵文字の名前・顔文字を外す", ackForm("お願いします🙇🏻‍♀️ m(_ _)m (Brown bow)") === "お願いします", ackForm("お願いします🙇🏻‍♀️ m(_ _)m (Brown bow)"));
ok("q664 他にあったりしませんか＝条件", has(T("ありがとうございます。\n大国町の1DKで白基調のお部屋他にあったりしませんか？"), "conditions"));
ok("他にもありますか（3623ee42）", has(T("他にもありますか？"), "conditions"));
ok("他に何か必要な書類は＝条件にしない", !T("他に何か必要な書類はありますか？").includes("conditions"));
ok("q554 いつあきますか＝空き", has(T("ハイラインっていつあきますか？？\n8日って厳しいですか？"), "availability", "viewing_time"));
ok("何人待ち＝空き・申込の番手（KB ec545624）", has(T("13階は何人待ちですか？"), "availability"));
ok("q670 候補からは外れます＝見送り", has(T("サンコーポラスに関しては立地があまり良くないイメージなのと礼金があるので候補からは外れます。"), "decline"));
ok("2件はパスします（7d5c6008）", has(T("こちらの2件はパスします。"), "decline"));
// 他の方の申込を、お客様自身の申込・申込の段と読んでいた行を手で直した（b474e476・ec545624）
const b474 = items.find((x) => x.id.startsWith("b474e476"));
ok("b474e476 はお客様の申込を前提にしない", !!b474 && !b474.requires.includes("applied") && !b474.stages.includes("applying") && b474.excludes.includes("applied"), J(b474));
const q671Sit = turnSituationOf({ text: "ありがとうございます！\n内覧も可能でしょうか？", estimateSent: true, propertiesSent: 2, status: "hearing" });
ok("q671 内覧の頼みに b474e476 が当たる", !!b474 && !!matchOne(b474, q671Sit), J(q671Sit.triggers));
ok("申込の後の番には b474e476 を当てない", !!b474 && !matchOne(b474, turnSituationOf({ text: "内覧も可能でしょうか？", status: "applying" })));
const ec54 = items.find((x) => x.id.startsWith("ec545624"));
ok("ec545624 は申込状況の問い（空き）・段を決めない", !!ec54 && ec54.triggers.includes("availability") && !ec54.stages.includes("applying"), J(ec54));
}

console.log(`brain-kb-situation: ${passed} passed, ${failed} failed`);
if (failed) { for (const f of failures) console.log("  FAIL " + f); process.exit(1); }
