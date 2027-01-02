// 2026-10-23 竹内さんの決定を状況で引く（brain-kb-situation.ts・優先順位の段の P1 の取り寄せ）
// 実行: npx tsx app/lib/__tests__/brain-kb-situation.test.ts（自己完結ハーネス。全 PASS で exit 0）
import {
  priorityKbSituationOn, triggersOf, knowerOf, qualifiersOf, turnSituationOf, matchOne, matchKbSituations, normalizeKbSituation, refineKbSituation, customerParts, factTopicsOf, ackForm,
  TRIGGER_KEYS, QUALIFIER_KEYS, SENT_KEYS, STAGES, holdAsk, isAckLoose, spokenTriggerOf, forwardStageOk, FORWARD_STAGE, childBodyOf, PARENT_REF_RE, imageCountsAsPropertyShare, stageOfStatus, type KbSituation, type TurnSituation,
} from "../brain-kb-situation";
import { pickPulledRows, SIT_MATCH } from "../brain-priority-server";
import { renderPulledBlock, sitTitleOf, SIT_TITLE_MAX } from "../brain-priority";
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
// 2027-01-02 統括役（#2304）: b474e476 は「他の方の申込が入っている部屋」の決め＝前のこちらの通で確かめる（全部の内覧の頼みに当たっていた）
const q671Sit = turnSituationOf({ text: "ありがとうございます！\n内覧も可能でしょうか？", estimateSent: true, propertiesSent: 2, status: "hearing", lastStaff: "現在お申し込みが一件入っておりますが、募集中との事です！！" });
ok("q671 内覧の頼みに b474e476 が当たる", !!b474 && !!matchOne(b474, q671Sit), J(q671Sit.triggers));
ok("b474e476 は他の方の申込が分からない番の内覧の頼みには当てない", !!b474 && !matchOne(b474, turnSituationOf({ text: "内覧も可能でしょうか？", propertiesSent: 2, status: "hearing", lastStaff: "お手隙の際にご査収ください！！" })));
ok("申込の後の番には b474e476 を当てない", !!b474 && !matchOne(b474, turnSituationOf({ text: "内覧も可能でしょうか？", status: "applying" })));
const ec54 = items.find((x) => x.id.startsWith("ec545624"));
ok("ec545624 は申込状況の問い（空き）・段を決めない", !!ec54 && ec54.triggers.includes("availability") && !ec54.stages.includes("applying"), J(ec54));
}

// ── 2026-12-24 作業員W2（#21114 KB ffd6a7c2・根本①「決めたのに届いていない」）: 押さえの頼み・申込の頼みの話し言葉・札の段 ──
{
  const TR = (t: string, f: Parameters<typeof triggersOf>[1] = {}) => triggersOf(t, f);
  // 押さえ（hold_ask）: 30日の実物の言い方を作った文で（物件名は作り物）
  for (const t of ["テストハイツ押さえといて欲しいです！", "次出てきたらすぐに押さえといて欲しいです。", "こちらで一度仮押さえなど出来ますでしょうか？", "キャンセルするかもしれないのですが、おさえてもよいですか？",
    "302号室抑えておいていただいてもよろしいでしょうか？", "この部屋押さえられますか？", "このお部屋押さえることってできるんですか", "こちら抑えてもらうことできますか？", "押さえていただくとしたらどれくらいの期間となりますか？"])
    ok(`押さえの頼み・問い「${t}」＝hold_ask`, TR(t).includes("hold_ask"), JSON.stringify(TR(t)));
  for (const t of ["初期費用はこれ以上抑えられないですか？", "家賃抑えて、築年をもう少し古めでもって感じでいけますかね？", "初期費用25万以内には抑えたいのでほかの物件探します", "もうちょい都心から離れたら家賃抑えられますかね？",
    "⑦初期費用ご予算\n極力抑えたいです。", "⑦【初期費用の予算】\n現時点では未定です。\nできるだけ抑えたいと考えています。", "家賃なるべくおさえたくて、管理費込みで8.5万以内", "ここなら礼金なしですし、初期費用抑えれたりしませんか？"])
    ok(`費用を抑える言い方は押さえにしない「${t.replace(/\n/g, "／")}」`, !TR(t).includes("hold_ask") && !TR(t).includes("apply_intent"), JSON.stringify(TR(t)));
  ok("holdAsk: 漢字の抑えは前の文の費用を見る", !holdAsk("できるだけ抑えてもらえると助かります", "⑦初期費用ご予算") && holdAsk("できるだけ抑えてもらえると助かります", "ありがとうございます！") && holdAsk("302号室抑えておいていただけますか", "ありがとうございます！"));
  ok("holdAsk: ひらがな・押さえは前の文の費用を見ない（部屋の確保の言い方）", holdAsk("おさえてもよいですか？", "初期費用も教えてください"));
  ok("holdAsk: 願いの形（抑えたい）は部屋を指す語がある時だけ", !holdAsk("なるべく抑えたいです") && holdAsk("この部屋押さえたいです"));
  // 申込の頼み（apply_intent）: 話し言葉を足し、前の頼み・他の人の申込は入れない
  for (const t of ["テストハイツの入居申し込みお願いできますでしょうか。", "念の為テスト北も2番手で申し込みお願いしてもよろしいでしょうか？", "こちらの物件で申し込み進めていただきたいです！", "空室に変わることがあれば、すぐ申し込みしたいです",
    "テスト南2番手で申し込みだけお願いしたいです", "一旦テスト東の申し込みお願いいたします！", "そちら申し込みお願いしたいです！", "では先に契約進めたいと思います！", "こちらにしたいのですが、審査できますか？", "そちら申し込みたいです！"])
    ok(`申込の頼み「${t}」＝apply_intent`, TR(t).includes("apply_intent"), JSON.stringify(TR(t)));
  for (const t of ["テストハイツの入居申し込みもお願いしておりましたが、こちらの進捗はいかがでしょうか。", "101も前回一番手の申し込み入ってると伺ってたのですが、空室なのでしょうか？", "管理会社様からの講座申し込みのメールが届きました",
    "707号室にお申し込みしましたが、708号室も空き部屋と記載がございます。", "申し込みのご連絡ありがとうございました", "1番手でお申し込みして頂きましたが、日にちが空いてしまっているので", "火災保険について申し込みの案内が届いております"])
    ok(`申込の意思でない「${t}」`, !TR(t).includes("apply_intent"), JSON.stringify(TR(t)));
  ok("押さえは申込の意思（apply_intent）に入れない（申込したいの決めを押さえの番に当てない）", !TR("テストハイツ押さえといて欲しいです！").includes("apply_intent"));
  ok("内覧の語がある申込の言い方は今まで通り申込にしない", !TR("2番手の申し込みでも良ければ内見に行きたいです").includes("apply_intent"));
  // 札 ffd6a7c2: きっかけ hold_ask・段は申込の前（#21114 は proposing の番の「押さえといて欲しい」）
  const cards = ((sitsJson as { items?: KbSituation[] }).items ?? []);
  const ffd = cards.find((x) => x.id.startsWith("ffd6a7c2"));
  ok("ffd6a7c2 のきっかけは hold_ask・段は hearing／proposing／viewing", !!ffd && JSON.stringify(ffd.triggers) === '["hold_ask"]' && JSON.stringify(ffd.stages) === '["hearing","proposing","viewing"]', JSON.stringify(ffd));
  const t21114 = turnSituationOf({ text: "テストハイツ押さえといて欲しいです！", estimateSent: true, propertiesSent: 1, status: "proposing" });
  ok("#21114 の形（proposing の押さえの頼み）に ffd6a7c2 が当たる", !!ffd && !!matchOne(ffd, t21114) && matchKbSituations(cards.filter((x) => !x.general), t21114, 3).some((m) => m.id === ffd.id), JSON.stringify(t21114.triggers));
  ok("ffd6a7c2 は申込の頼み（押さえでない）には当てない", !!ffd && !matchOne(ffd, turnSituationOf({ text: "そちら申し込みお願いしたいです！", status: "proposing" })));
  ok("ffd6a7c2 は申込の後の段には当てない", !!ffd && !matchOne(ffd, turnSituationOf({ text: "この部屋押さえられますか？", status: "applying" })));
  // 他の札に hold_ask を足す時は 30日の当て（引かれる番・誤って引く物）を見てからここも直す（--structure の付け直しで知らずに増えるのを止める）
  ok("hold_ask を持つ札は ffd6a7c2 だけ（他の札は今まで通り）", cards.filter((x) => x.triggers.includes("hold_ask" as never)).map((x) => x.id.slice(0, 8)).join() === "ffd6a7c2");
  // 段の前進（forwardStageOk・既定 off）
  const apCard: KbSituation = { id: "ap", general: false, about: "handling", match: "any", triggers: ["apply_intent"], qualifiers: [], stages: ["applying"], requires: [], excludes: [], knower: "any", action: "reply", aix: null, summary: "" };
  const apTurn = turnSituationOf({ text: "そちら申し込みお願いしたいです！", status: "proposing" });
  ok("段の前進は既定で使わない（旧の厳しさのまま）", !matchOne(apCard, apTurn) && !!matchOne(apCard, apTurn, { forwardStage: true }));
  ok("段の前進: 札が同じきっかけを持つ時だけ", !forwardStageOk({ ...apCard, triggers: ["screening_concern"] }, apTurn) && forwardStageOk(apCard, apTurn));
  ok("段の前進: 前の段へ戻さない（契約の段の番に申込の段の札）", !forwardStageOk(apCard, { stage: "contract", triggers: ["apply_intent"] }) && !forwardStageOk({ ...apCard, stages: ["proposing"] }, { stage: "applying", triggers: ["apply_intent"] }));
  ok("段の前進は申込の意思だけ（内覧は 34問の比べで外した）", JSON.stringify(FORWARD_STAGE) === '{"apply_intent":"applying"}');
  ok("hold_ask は語彙にある（Haiku の札付けと番の読みが同じ語彙）", TRIGGER_KEYS.includes("hold_ask" as never));
}

// 2026-12-24 W2（統括役 12/24）: 状況で引いた P1 の題は切らずに 160 字まで・P0 と sit の無い枠は今まで通り
{
  const longRule = "【決定】会社の事実を4つ足す: 他社で内覧した物件も弊社で申込できる・学生名義は可 — 聞かれた時だけ";
  ok("sitTitleOf: 「 — 」の後ろ（決まりの後ろ半分）も残す", sitTitleOf(longRule) === longRule);
  ok("sitTitleOf: 空白はまとめる", sitTitleOf("【決定】A\n  B — C") === "【決定】A B — C");
  const t200 = "あ".repeat(200);
  ok("sitTitleOf: 160 字を超える題は 159 字＋…", sitTitleOf(t200).length === SIT_TITLE_MAX && sitTitleOf(t200).endsWith("…") && SIT_TITLE_MAX === 160);
  ok("sitTitleOf: 160 字ちょうどは切らない", sitTitleOf("い".repeat(160)) === "い".repeat(160));
  const mk = (id: string, title: string, priority: number, sit?: string) => ({ id, title, insight: "本文", priority, ...(sit ? { sit } : {}) });
  const b = renderPulledBlock("question", [mk("p0", "原則の題 — 後ろ", 0), mk("s1", longRule, 1, "question"), mk("w1", "【決定】見積の依頼の番は約束の返信 — 後で AIX", 1)], null);
  ok("状況の枠: 題を切らずに出す（当たりつき）", b.includes(`- ${longRule}（当たり: question）`), b);
  ok("sit の無い枠は今まで通り「 — 」の前だけ", /^- 【決定】見積の依頼の番は約束の返信$/m.test(b), b);
  ok("P0 は今まで通り題 150 字（「 — 」も残る）", b.includes("- ★原則の題 — 後ろ"), b);
  ok("本文は描かない（状況の枠も）", !b.includes("本文"), b);
}
// 2026-12-24 W2: 子の行の本文から親の題を外す（⚠ 本文は描かないので今は材料に効かない備え）
{
  const kid = "他社で契約決定はお礼で終える（親 2845c395「【決定】他社との比べの返し方: 他社の見積が安い→AIX【初期費用について】から送る／『なぜ安い』の説明も AIX【初期」の決まりの1つ。竹内さんの言葉と理由は親の本文）";
  ok("childBodyOf: 親の題を外して子の本文だけ", childBodyOf(kid) === "他社で契約決定はお礼で終える");
  const kid2 = "竹内さんの決定（10/08）:7階以上の部屋は虫が出にくい（基本的に）（親 79cf95c8「竹内さんの決定（10/08）: 会社の事実」の決まりの1つ。竹内さんの言葉と理由は親の本文）";
  ok("childBodyOf: 子の本文の中の（）は残す・親の「」の中の（）で止まらない", childBodyOf(kid2) === "竹内さんの決定（10/08）:7階以上の部屋は虫が出にくい（基本的に）", childBodyOf(kid2));
  ok("childBodyOf: 親の無い本文はそのまま・null は空", childBodyOf("決まりの本文（例: 他社）") === "決まりの本文（例: 他社）" && childBodyOf(null) === "");
  ok("childBodyOf: 札の中の「親 xxxxxxxx」（「」の無い書き方）は外さない", childBodyOf("札「竹内さんの決定」＋場面の札・P1・親 2e164f41）。続き") === "札「竹内さんの決定」＋場面の札・P1・親 2e164f41）。続き");
  ok("PARENT_REF_RE は g（全部外す）", PARENT_REF_RE.flags.includes("g"));
  const prow = (id: string, title: string, insight: string, priority: number, created_at: string): RagRow => ({ id, title, insight, tags: priority === 0 ? ["AIX", "判断"] : ["竹内さんの決定"], is_current: true, created_at, priority } as unknown as RagRow);
  const rs: RagRow[] = [prow("p0x", "★原則", "原則の本文（親 aaaaaaaa「親の題」の決まりの1つ）", 0, "2026-10-01"), prow("kid", "【決定】他社で契約決定はお礼で終える", kid, 1, "2026-10-21")];
  const sm = new Map<string, KbSituation>([["kid", { ...base, id: "kid", triggers: ["cost_confirm_sent"], requires: ["estimate_sent"], knower: "materials", action: "reply" }]]);
  const got = pickPulledRows(rs, "cost", "x", "2026-12-24T00:00:00Z", { situation: turn47, sits: sm });
  const k = got.find((r) => r.id === "kid");
  ok("状況の枠の行: 本文は子の本文だけ（親の題を運ばない）", !!k && k.insight === "他社で契約決定はお礼で終える" && !!k.sit, JSON.stringify(got));
  ok("P0 の行の本文は今まで通り（外さない）", got.find((r) => r.id === "p0x")?.insight.includes("（親 aaaaaaaa") === true, JSON.stringify(got));
}
// ── 2026-12-24 作業員W2（統括役の頼み・BRAIN_PRIORITY_KB_SITUATION の下だけ）: 申込の後の段の画像は、文が物件を指す時だけ物件の持ち込み ──
//   30日の実物: 申込の後の画像の番 235 は 書類・支払い・審査の問いが多く、aa2c50ef（送った物件を送り返した）・fd38ad9a（送った物件は物件確認した）が場面違いに当たっていた。
//   文は作り物（お客様の文は入れない）
{
  const TR = (t: string, f: Parameters<typeof triggersOf>[1] = {}) => triggersOf(t, f);
  const PS = "property_share";
  ok("申込の後（審査中）: 書類の文＋画像は持ち込みにしない", !TR("在籍証明書を送ります。これで大丈夫でしょうか？", { hasImage: true, status: "screening" }).includes(PS as never));
  ok("申込の後（申込中・契約）も同じ", !TR("支払いの明細です", { hasImage: true, status: "applying" }).includes(PS as never) && !TR("支払いの明細です", { hasImage: true, status: "contract" }).includes(PS as never) && !TR("支払いの明細です", { hasImage: true, status: "applied" }).includes(PS as never));
  ok("申込の後でも、文が物件を指せば持ち込み（部屋・間取り）", TR("この部屋の間取りの寸法を教えてください", { hasImage: true, status: "screening" }).includes(PS as never));
  ok("申込の後でも、内覧の話の画像は持ち込み", TR("明日の内覧ですがこちらで合ってますか？", { hasImage: true, status: "screening" }).includes(PS as never));
  ok("申込の後でも「上記2件」（件の数）は持ち込み", TR("上記2件はペット不可でした", { hasImage: true, status: "screening" }).includes(PS as never));
  ok("申込の後でも URL は持ち込み（文の型は段で変えない）", TR("https://example.com/room/1", { status: "screening" }).includes(PS as never));
  ok("申込の後・画像だけ（文なし）は持ち込みにしない", !TR("", { hasImage: true, status: "screening" }).includes(PS as never));
  ok("申込の前の段は今まで通り: 画像だけでも持ち込み", TR("", { hasImage: true, status: "proposing" }).includes(PS as never) && TR("", { hasImage: true, status: "hearing" }).includes(PS as never) && TR("", { hasImage: true }).includes(PS as never));
  ok("申込の前の段は今まで通り: 書類の語があっても画像は持ち込み", TR("在籍証明書を送ります", { hasImage: true, status: "viewing" }).includes(PS as never));
  ok("段の分からない番（status なし）は今まで通り", TR("支払いの明細です", { hasImage: true }).includes(PS as never) && TR("支払いの明細です", { hasImage: true, status: null }).includes(PS as never));
  ok("文の中の [画像] も同じ扱い（書類）", !TR("[画像]\n在籍証明書を送ります", { status: "screening" }).includes(PS as never));
  ok("文の中の [画像] の読みに物件の語があれば持ち込み", TR("[画像] 【物件情報画面】\n家賃7.5万円\nこちらの初期費用いくらですか？", { status: "screening" }).includes(PS as never));
  ok("imageCountsAsPropertyShare: 段の境目", imageCountsAsPropertyShare("", "proposing") && imageCountsAsPropertyShare("", "viewed") && !imageCountsAsPropertyShare("", "screening") && !imageCountsAsPropertyShare("", "closed") && imageCountsAsPropertyShare("", "unknown_status"));
  ok("stageOfStatus の後の段（申込中・審査中・契約）", ["applying", "applied", "screening"].every((x) => stageOfStatus(x) === "applying") && ["contract", "contracted", "closed"].every((x) => stageOfStatus(x) === "contract"));
  // 番の状況（turnSituationOf）が段を triggersOf に渡す
  const docTurn = turnSituationOf({ text: "在籍証明書を送ります。これで大丈夫でしょうか？", hasImage: true, propertiesSent: 3, status: "screening" });
  ok("turnSituationOf: 審査中の書類の番に property_share が無い", !docTurn.triggers.includes(PS as never), JSON.stringify(docTurn.triggers));
  const shareTurn = turnSituationOf({ text: "", hasImage: true, propertiesSent: 3, status: "proposing" });
  ok("turnSituationOf: 提案中の画像だけの番は property_share", shareTurn.triggers.includes(PS as never), JSON.stringify(shareTurn.triggers));
  // 実際の札で: 送った物件を送り返した（aa2c50ef・送り返しかどうかは番では分からない＝点を下げて当てる）・持ち込みの約束（38fd036f）
  const cards = ((sitsJson as { items?: KbSituation[] }).items ?? []);
  for (const id of ["aa2c50ef", "38fd036f"]) {
    const c = cards.find((x) => x.id.startsWith(id));
    ok(`${id}: 提案中の画像の番には当たる`, !!c && !!matchOne(c, shareTurn, SIT_MATCH), JSON.stringify(c?.triggers));
    ok(`${id}: 審査中の書類の画像の番には当てない`, !!c && !matchOne(c, docTurn, SIT_MATCH));
    ok(`${id}: 審査中でも部屋を指す画像の番には当たる（段の決めがある札は除く）`, !!c && (c.stages.length > 0 || !!matchOne(c, turnSituationOf({ text: "この部屋の間取りの寸法を教えてください", hasImage: true, propertiesSent: 3, status: "screening" }), SIT_MATCH)));
  }
}
// ── 2027-01-02 統括役（台帳 #2304・決めを生んだ番にその決めが届くか 157本のうち 43本だった）──
//   読み（どれでもない番）・約束の種類・合図の語・確かめられない条件・手の札の形を、1つずつ悪い形と並べて見る。文は作り物
{
  const J2 = JSON.stringify, TR = (t: string, f: Parameters<typeof triggersOf>[1] = {}) => triggersOf(t, f);
  for (const [t, want] of [["1月からで入居しようと思います。", "move_in_state"], ["①【ご入居の時期】⇒2027年3月まで（更新のため）", "move_in_state"], ["①【ご入居の時期】⇒来年", "move_in_state"], ["ガスコンロがいいんです", "conditions"],
    ["現在下記物件への転居を検討しております。", "property_share"], ["先程の件、確認は大丈夫です", "decline"], ["建物の住所を教えてください", "question_other"], ["申込は入居のどれくらい前からできますか？", "apply_process"]] as const)
    ok(`読み: 「${t.slice(0, 18)}」→ ${want}`, TR(t).includes(want as never), J2(TR(t)));
  ok("読み: 入居の時期の問いは言い切りにしない", TR("1月に入居できますか？").includes("move_in_date" as never) && !TR("1月に入居できますか？").includes("move_in_state" as never), J2(TR("1月に入居できますか？")));
  ok("読み: 保証会社は「こちらの会社」ではない", !TR("保証会社はどこですか？").includes("company_question" as never), J2(TR("保証会社はどこですか？")));
  // 約束の種類（前のこちらの通から。約束が残っていない番は付けない）
  const Q = (staff: string, open = true) => qualifiersOf("ありがとうございます！", ["ack_thanks"], { promiseOpen: open, lastStaff: staff });
  ok("約束の種類: 探す約束", Q("条件に合うお部屋をピックアップさせて頂きます！！").includes("promise_search") && !Q("条件に合うお部屋をピックアップさせて頂きます！！").includes("promise_check"));
  ok("約束の種類: 確認の約束（漢字・ひらがな）", Q("募集状況確認させて頂きます！！").includes("promise_check") && Q("管理会社に確認させていただきます！！").includes("promise_check"));
  ok("約束の種類: 確認した結果の通は約束でない", !Q("管理会社に確認させていただき、即入居可能との事です！！", false).includes("promise_check") && !Q("管理会社に確認させていただき、即入居可能との事です！！").includes("promise_check"));
  // 入居の遠さ（番の時刻から）
  const now = Date.parse("2026-12-10T03:00:00Z");
  ok("入居が約110日より先", qualifiersOf("6月に引っ越したいです", ["move_in_state"], { nowMs: now }).includes("movein_far") && !qualifiersOf("1月に引っ越したいです", ["move_in_state"], { nowMs: now }).includes("movein_far"));
  // 合図の語・手の札（wide・topics）・確かめられない条件・隣の段
  const sit0 = (o: Partial<KbSituation>): KbSituation => ({ id: "x", general: false, about: "handling", match: "any", triggers: ["ack_thanks"], qualifiers: [], stages: [], requires: [], excludes: [], knower: "any", action: "reply", aix: null, summary: "", ...o });
  const t1 = turnSituationOf({ text: "引越し業者さんは紹介してもらえますか？", status: "proposing" }), t2 = turnSituationOf({ text: "近くにスーパーはありますか？", status: "proposing" });
  const cueSit = sit0({ triggers: [...new Set([...t1.triggers, ...t2.triggers])].slice(0, 2), cue: ["引越し業者"] });
  ok("合図の語: 語がある番だけ", !!matchOne({ ...cueSit, wide: true }, t1) && !matchOne({ ...cueSit, wide: true }, t2), J2([t1.triggers, t2.triggers]));
  ok("きっかけ3つ以上の any は wide の時だけ", !matchOne(sit0({ triggers: ["ack_thanks", "interest", "considering"] }), turnSituationOf({ text: "ありがとうございます！" })) && !!matchOne(sit0({ triggers: ["ack_thanks", "interest", "considering"], wide: true }), turnSituationOf({ text: "ありがとうございます！" })));
  const ack = turnSituationOf({ text: "ありがとうございます！", status: "proposing" });
  const uns = sit0({ qualifiers: ["results_ready"] }), m0 = matchOne(uns, ack), m1 = matchOne(uns, ack, SIT_MATCH), base = matchOne(sit0({}), ack, SIT_MATCH);
  ok("確かめられない条件: 既定の当て方は外す・引きの道は点を1下げて前提を書く", !m0 && !!m1 && /番では確かめられない前提/.test(m1.why) && !!base && Math.abs(base.score - m1.score - 1) < 1e-9, J2([m1, base]));
  ok("確かめられる条件（他社）が無い番は引かない", !matchOne(sit0({ qualifiers: ["competitor"] }), ack, SIT_MATCH));
  ok("計算して無い条件は引かない（sure）", !matchOne(uns, ack, { ...SIT_MATCH, sure: new Set(["results_ready"] as const) }));
  ok("段: 1つ違いは点を下げて引く・2つ違いは引かない", !!matchOne(sit0({ stages: ["viewing"] }), ack, SIT_MATCH) && !matchOne(sit0({ stages: ["contract"] }), ack, SIT_MATCH) && !matchOne(sit0({ stages: ["viewing"] }), ack));
  const n = normalizeKbSituation("x", { triggers: ["property_fact"], topics: ["設備", "知らない種類"], cue: ["駐車場", "", "あ".repeat(30)], wide: true, action: "reply" });
  ok("札の読み: wide・topics・cue を保ち、知らない種類・空の語・長すぎる語は落とす", !!n && n.wide === true && J2(n.topics) === J2(["設備"]) && J2(n.cue) === J2(["駐車場"]), J2(n));
  // 表そのもの: 札の字が全部 読める形（読めない字の札は黙って効かなくなる）
  const items = ((sitsJson as { items?: unknown[] }).items ?? []) as Array<Record<string, unknown>>;
  const bad = items.filter((s) => { const z = normalizeKbSituation(String(s.id), s); return !z || (s.general !== true && (J2(z.triggers) !== J2(s.triggers) || J2(z.qualifiers) !== J2(s.qualifiers ?? []) || J2(z.stages) !== J2(s.stages) || J2(z.requires) !== J2(s.requires) || J2(z.excludes) !== J2(s.excludes) || J2(z.topics ?? null) !== J2(s.topics ?? null) || J2(z.cue ?? null) !== J2(s.cue ?? null))); });
  ok("表: 札の字が全部 読める形", bad.length === 0, J2(bad.slice(0, 3).map((s) => String(s.id).slice(0, 8))));
  ok("表: 同じ id が2つ無い", new Set(items.map((s) => s.id)).size === items.length);
  // 決めを生んだ番と同じ形の番に、その決めが引かれる（手の札の見張り）
  const all = new Map(items.map((s) => [String(s.id), normalizeKbSituation(String(s.id), s)!]));
  const hitIds = (f: Parameters<typeof turnSituationOf>[0]) => matchKbSituations([...all.values()], turnSituationOf(f), 6, SIT_MATCH).map((m) => m.id.slice(0, 8));
  for (const [name, f, kb] of [
    ["入居の時期の言い切り", { text: "1月からで入居しようと思います。", propertiesSent: 3, status: "proposing", nowMs: now }, "442426b2"],
    ["探す約束の後のお礼", { text: "ありがとうございます！よろしくお願いします", propertiesSent: 3, promiseOpen: true, status: "proposing", lastStaff: "条件に合うお部屋をピックアップさせて頂きます！！" }, "4caa9324"],
    ["他の方の申込が入った部屋の内覧の日時", { text: "8日の13時に見に行けますか？", propertiesSent: 3, status: "proposing", lastStaff: "現在お申し込みが一件入っておりますが、募集中との事です！！" }, "6e51c279"],
    ["送った部屋の審査の問い", { text: "ここって審査通りそうですか？", propertiesSent: 3, status: "proposing" }, "340593e9"],
    ["ライフラインの問い", { text: "ガスはプロパンガスですか？", propertiesSent: 3, status: "proposing" }, "567b219d"],
    ["申込はどれくらい前から", { text: "申込は入居のどれくらい前からできますか？", propertiesSent: 3, status: "proposing" }, "d26c69ee"],
  ] as const) ok(`決めを生んだ番に届く: ${name} → ${kb}`, hitIds(f as never).includes(kb), J2(hitIds(f as never)));
}
// 2027-01-02 統括役（台帳 #2291・外れ12問の根＝決めはあるのに番の読みが外れて届いていない）
{
  const T = (s: string, f: Parameters<typeof triggersOf>[1] = {}) => triggersOf(s, f), J = JSON.stringify;
  // 語の型に足した物
  ok("空きが出たかの問い → 空き", T("ここってまた出てきたんですけど空きでたんですか？").includes("availability"));
  ok("床の色の問い → 中身", J(T("402号室がフローリング白系ですか")) === J(["property_fact"]), J(T("402号室がフローリング白系ですか")));
  ok("送った部屋の駐車場の頼み → 中身", T("承知しました\nこちらのマンションで、駐車場ひとつ借りたいです").includes("property_fact"));
  ok("契約の条件（クリーニング代）の問い → 送った見積の確かめ＋中身", has(T("クリーニング代は記載がないように思えたのですが、別途かかることはありますか？", { estimateSent: true }), "cost_confirm_sent", "property_fact"));
  // どれにも当たらなかった番（話し言葉）
  for (const [s, want] of [
    ["やっぱ2LDKまで広げると予算超えちゃいますかね？", "conditions"], ["出してもらったとこ申し訳ないんですけど他でお願いしたいです😭", "conditions"], ["別のところでお願いしたいです", "conditions"],
    ["今里は範囲に入れてなくて、なるべく布施〜八戸ノ里辺りでお願いしたいです！", "conditions"], ["職場が本町なのでアクセスしやすいところがいいです", "conditions"], ["できればカウンターキッチンだと嬉しいんです。", "conditions"],
    ["すみません💦 予算オーバーです", "conditions"], ["4人です！", "conditions"], ["大阪府内", "conditions"],
    ["お手数ですがお願いします", "ack_thanks"], ["お世話になっております。\n本日は本当にありがとうございました！\n即決できず申し訳ありませんでした。\n宜しくお願い致します！", "ack_thanks"], ["アーバンかしこまりました！", "ack_thanks"],
    ["すみません。もう決まりました。ありがとうございました。", "decline"], ["こっちのマンションにしようと思います！", "apply_intent"], ["ここいきたいです！", "viewing_request"],
    ["めちゃくちゃ安いですね！", "interest"], ["できればすぐにでも入居したいのでその予定で考えていただければ助かります", "move_in_state"], ["物件No.113", "property_share"],
    ["そーなるとここ無くなるかもですよね💦", "availability"], ["ただ家賃もう少し下がったりしないですよね", "discount_request"],
  ] as const) ok(`話し言葉: 「${s.slice(0, 18)}」→ ${want}`, T(s).includes(want), J(T(s)));
  ok("お礼＋あとで見ます → あとで見ます＋お礼", has(T("ありがとうございます！！\n確認させていただきます！"), "considering", "ack_thanks"), J(T("ありがとうございます！！\n確認させていただきます！")));
  ok("あとで見ますだけで、ほかの中身がある番はお礼にしない", !T("仕事終わりにゆっくり拝見して、気になる部屋の番号をお送りします").includes("ack_thanks"));
  // 入れない物（分かれ道を広げすぎない）
  ok("頼みの中身がある了承はお礼にしない", !isAckLoose("承知しました！時間的に厳しそうなので、写真またお願いします") && !isAckLoose("お手数ですが確認していただけますか？") && !isAckLoose(""));
  ok("問いの番は、はっきりした形だけ（「駅から遠いですか？」を条件にしない）", spokenTriggerOf("駅から遠いですか？", true) === null && spokenTriggerOf("駅から遠いところは嫌です", false) === "conditions");
  ok("前から当たっていた番は変わらない", J(T("初期費用いくらですか？")) === J(["cost_request"]) && J(T("角部屋はもう空いてないですか？")) === J(["availability", "conditions"]) && J(T("ありがとうございます！")) === J(["ack_thanks"]));
  // SNS の初回（決め b13a287b）: 初回で「〇〇の物件の詳細送って」だけ
  const q = (first: boolean) => qualifiersOf("難波の物件の詳細送って下さい。", ["conditions"], { firstContact: first });
  ok("SNS の初回は SNS の語が無くても分かる・やり取りの途中は付けない", q(true).includes("sns_origin") && !q(false).includes("sns_origin"), J([q(true), q(false)]));
  // 答えを知っている人: 審査の相談は番の文だけでは決めつけない
  const none = { estimate_sent: false, properties_sent: false, viewing_booked: false, promise_open: false, applied: false } as Parameters<typeof knowerOf>[1];
  ok("審査の相談は誰が知っているか決めつけない・空きと中身はスタッフのまま", knowerOf("screening_concern", none) === null && knowerOf("availability", none) === "staff" && knowerOf("property_fact", none) === "staff");
  // 決めを生んだ番と同じ形の番に、その決めが引かれる
  const all = new Map(((sitsJson as { items?: unknown[] }).items ?? []).map((s) => { const r = s as { id: string }; return [r.id, normalizeKbSituation(r.id, r)!] as const; }));
  const ids = (f: Parameters<typeof turnSituationOf>[0]) => matchKbSituations([...all.values()], turnSituationOf(f), 3, SIT_MATCH).map((m) => m.id.slice(0, 8));
  for (const [name, f, kb] of [
    ["床の色の問い", { text: "402号室がフローリング白系ですか", propertiesSent: 3, estimateSent: true, status: "proposing" }, "0a644df5"],
    ["駐車場の頼み", { text: "こちらのマンションで、駐車場ひとつ借りたいです", propertiesSent: 3, estimateSent: true, status: "proposing" }, "0a644df5"],
    ["SNS の初回", { text: "難波の物件の詳細送って下さい。", firstContact: true }, "b13a287b"],
    ["まだ何も送っていない番の審査の相談", { text: "ブラックなど審査は通らないですか", status: "hearing" }, "633b5aa4"],
    ["送った後の審査の相談", { text: "ちなみにここの物件が審査厳しいって聞いたんですけど、やっぱり審査難しいんですかね", propertiesSent: 3, status: "proposing" }, "1a1cc443"],
    // 札を本文どおりに直した物（前提・条件・知っている人の付け違い）
    ["内覧の時間帯の問い", { text: "朝方は空いてないでしょうか？", propertiesSent: 3, status: "proposing" }, "f44ca5c3"],
    ["物件を指さない入居の時期", { text: "最短でいつ入居できますか？", propertiesSent: 3, status: "proposing" }, "a9f6477a"],
    ["入居の時期から申込の時期を聞く", { text: "10月末入居希望だといつ頃申し込めばいいでしょうか？", status: "hearing" }, "a9f6477a"],
    ["他県のお部屋", { text: "ご紹介いただける物件についてですが、関西のみでしょうか？\n福岡県は可能ですか？", status: "hearing" }, "92b034a2"],
    ["気に入った部屋の家賃", { text: "すきです！！！\nただ家賃もう少し下がったりしないですよね", propertiesSent: 3, status: "proposing" }, "365e5ccd"],
    ["初めての連絡で物件", { text: "https://suumo.jp/chintai/bc_100/", firstContact: true }, "4e437821"],
    ["持ち込んだ物件の見積", { text: "https://suumo.jp/chintai/bc_100/\nこちらの初期費用いくらになりますか？", propertiesSent: 2, status: "proposing" }, "7b18f795"],
    ["言い直して謝った", { text: "何度もすみません、心斎橋より左側で考えてて", propertiesSent: 3, status: "proposing" }, "317c7a7c"],
  ] as const) ok(`決めが届く（上位3本）: ${name} → ${kb}`, ids(f as never).includes(kb), J(ids(f as never)));
  // 出しすぎない側
  ok("時刻を決めた番に「時間帯の指定→内覧へ」は出ない（待ち合わせ場所の番・q879）", !ids({ text: "1/5 17:00~は可能ですか？", propertiesSent: 3, status: "proposing" } as never).includes("f44ca5c3"));
  ok("物件を指した入居日の問いに「物件を指さない」の決めは出ない", !ids({ text: "こちらの物件は最短でいつ入居できますか？", propertiesSent: 3, status: "proposing" } as never).includes("a9f6477a"));
  ok("朝方は空いてないか → 内覧の時間帯・朝の入居や電話は内覧にしない", T("朝方は空いてないでしょうか？").includes("viewing_time") && !T("朝の入居は可能ですか？").includes("viewing_time") && !T("夜は電話大丈夫です").includes("viewing_time"));
}
console.log(`brain-kb-situation: ${passed} passed, ${failed} failed`);
if (failed) { for (const f of failures) console.log("  FAIL " + f); process.exit(1); }
