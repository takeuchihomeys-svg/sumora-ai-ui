// 2026-12-26 作業員W2（台帳 #1826・KB 4b2ab4bd）: 竹内さんの番を今のボタンで読む印（app/lib/now-button.ts）。文は作った物だけ（本番の文・名前は使わない）
// 実行: npx tsx app/lib/__tests__/now-button.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  BUTTON_BIRTHS, CHECK_PICKER_BIRTHS, RECORD_FROM, NOW_BUTTON_VERSION, buttonBirthOf, existedAt, jstDayOf, kindHitsOf, readTypedText, readTurn,
  nowButtonActOf, pressCheckOf, pressCheckLine, pressCheckPasses, PRESS_CHECK_GATE, nowButtonSummaryOf, nowButtonMorningLine, resolveTornByPick, PICK_REPLY,
  topicCandidatesOf, TOPIC_CAND_MAX, type TurnRead,
} from "../now-button";
import { AIX_BUTTON_LABELS } from "../aix-taxonomy";
import { AIX_CONFIRM_ITEMS } from "../aix-confirm-items";

let n = 0;
const t = (name: string, ok: boolean) => { assert.ok(ok, name); n++; console.log(`  ✓ ${name}`); };
const DAY = /^\d{4}-\d{2}-\d{2}$/;

// ── ボタンの生まれた日の表（形） ──
t("表の日付は全部 YYYY-MM-DD・commit は頭9字", BUTTON_BIRTHS.every((b) => DAY.test(b.codeFrom) && DAY.test(b.availableFrom) && (b.firstPress === null || DAY.test(b.firstPress)) && /^[0-9a-f]{9}$/.test(b.codeSha)));
t("表は生まれた順（画面に足した日が下がらない）", BUTTON_BIRTHS.every((b, i) => i === 0 || BUTTON_BIRTHS[i - 1].codeFrom <= b.codeFrom));
t("使えた日は画面に足した日と最初に押した日のどちらより後でもない", BUTTON_BIRTHS.every((b) => b.availableFrom <= b.codeFrom && (b.firstPress === null || b.availableFrom <= b.firstPress)));
t("同じボタンが2行ない", new Set(BUTTON_BIRTHS.map((b) => b.aix)).size === BUTTON_BIRTHS.length);
t("画面のボタンの名前（AIX_BUTTON_LABELS）が全部表にあり・名前が同じ", Object.entries(AIX_BUTTON_LABELS).every(([k, v]) => buttonBirthOf(k)?.label === v));
t("表のボタンは全部 AIX_BUTTON_LABELS にある（作り物の型が無い）", BUTTON_BIRTHS.every((b) => b.aix in AIX_BUTTON_LABELS));
const checkKeys = AIX_CONFIRM_ITEMS.map((c) => c.key).filter((k) => k.startsWith("property_check_result/")).map((k) => k.split("/")[1]);
t("物件確認したの確認事項のピッカーは全部生まれた日がある", checkKeys.length > 10 && checkKeys.every((p) => DAY.test(CHECK_PICKER_BIRTHS[p] ?? "")));
t("ピッカーはボタン（6/12）より前に生まれない", Object.values(CHECK_PICKER_BIRTHS).every((d) => DAY.test(d) && d >= buttonBirthOf("property_check_result")!.availableFrom));
t("記録の始まりの日の形", Object.values(RECORD_FROM).every((d) => DAY.test(d)) && RECORD_FROM.aixLog <= RECORD_FROM.aixMessageFlag);
t("内覧挨拶は最初に押した日（10/07）でなく画面に足した日（7/02）から", buttonBirthOf("greeting_viewing")?.availableFrom === "2026-07-02" && buttonBirthOf("greeting_viewing")?.firstPress === "2026-10-07");

// ── 読みは新しく作らない（統括役「aix-by-text-turn を入口に」）＝この部品に正規表現の読みが無い ──
const src = readFileSync(join(__dirname, "..", "now-button.ts"), "utf8");
t("入口は aix-should-be と aix-by-text-turn", /from "\.\/aix-should-be"/.test(src) && /from "\.\/aix-by-text-turn"/.test(src));
t("自分の正規表現で文を読まない（.test( も new RegExp も無い）", !/\.test\(/.test(src) && !/new RegExp/.test(src));

// ── ボタン（ピッカー）がその時にあったか ──
t("JST の日: 8/16 23:59 と 8/17 00:30", jstDayOf("2026-08-16T14:59:00Z") === "2026-08-16" && jstDayOf("2026-08-16T15:30:00Z") === "2026-08-17");
t("全力サポートは 8/17 から（前の日は無かった）", existedAt("zenryoku_support", "2026-08-16T14:59:00Z").existed === false && existedAt("zenryoku_support", "2026-08-16T15:30:00Z").existed === true);
t("審査について（ピッカー）は 10/20 から・ボタンはあった＝by picker", (() => { const a = existedAt("property_check_result/mgmt_screening", "2026-09-01T03:00:00Z"); return a.existed === false && a.by === "picker" && a.from === "2026-10-20"; })());
t("審査について は 10/21 ならあった", existedAt("property_check_result/mgmt_screening", "2026-10-21T03:00:00Z").existed === true);
t("生まれた日の分からないピッカーはボタンの日だけで見る", (() => { const a = existedAt("viewing_invite/日程変更", "2026-08-01T03:00:00Z"); return a.existed === true && a.by === "button"; })());
t("表に無いボタン・読めない時刻は分からない（null）", existedAt("made_up_button", "2026-08-01T03:00:00Z").existed === null && existedAt("estimate_sheet", "not-a-time").existed === null && existedAt("", "2026-08-01T03:00:00Z").existed === null);

// ── 手打ちの1通を読む ──
const AT_SEP = "2026-09-01T03:00:00Z";
const EST = "御見積書をお送りさせて頂きました。ご確認よろしくお願い致します。";
const MEET = "14:15分に〇〇駅の改札前にて待ち合わせでお願い致します。当日はよろしくお願い致します。";
const ZEN = "条件に合うお部屋をお探ししましたが、現在ご希望のお部屋が出ていない状況です。新着が出次第すぐにお送りさせて頂きます。";
const TORN = "ご希望のお部屋は現在募集に出ていない状況です。見つかるまで全力でサポートさせて頂きます。";
const CLASH = "こちらの3件が現在募集中です。2番手にてお申し込みさせていただきます。";
const ACK = "かしこまりました。よろしくお願い致します。";
const rEst = readTypedText(EST, AT_SEP);
t("見積書を送った過去形は 見積書送る（種類の読みだけで決まる sure）", rEst.label === "イ" && rEst.button === "estimate_sheet" && rEst.via === "kind");
t("種類の読み: 見積書を送った文は sure", kindHitsOf(EST).some((k) => k.kind === "estimate_sent" && k.sure));
const rMeet = readTypedText(MEET, AT_SEP);
t("時刻＋改札前の待ち合わせは 待ち合わせ（本来の AIX と種類の読みが合う）", rMeet.label === "イ" && rMeet.button === "meeting_place" && rMeet.via === "should_be+kind" && rMeet.strength === "strong");
const rZenBefore = readTypedText(ZEN, "2026-08-01T03:00:00Z");
t("全力サポートのボタンが無かった 8/01 の手打ちは ウ（今ならこのボタン）", rZenBefore.label === "ウ" && rZenBefore.key === "zenryoku_support" && rZenBefore.existed?.by === "button");
t("同じ文でも 9/01（ボタンがあった）は イ", readTypedText(ZEN, AT_SEP).label === "イ");
const rTorn = readTypedText(TORN, AT_SEP);
t("本来の AIX が weak だけ（募集なし＋全力サポート）は 迷う・候補に両方", rTorn.label === "迷う" && rTorn.alts.includes("property_check_result/unavailable") && rTorn.alts.includes("zenryoku_support") && rTorn.key === null);
const rClash = readTypedText(CLASH, AT_SEP);
t("物件の束（strong）と申込を入れる文（sure の種類）が食い違うと 迷う", rClash.label === "迷う" && rClash.alts.includes("application_push/confirm") && rClash.alts.some((k) => k.startsWith("property_send")));
t("ただの了承は エ（返信）", readTypedText(ACK, AT_SEP).label === "エ");
const PARK = "駐車場は敷地内に空きが1台ございます。月額8,000円となります。";
const rPark = readTypedText(PARK, AT_SEP);
t("話題だけ当たる文（駐車場）は 迷う（via topics）・候補は駐車場のピッカー", rPark.label === "迷う" && rPark.via === "topics" && rPark.alts.includes("property_check_result/mgmt_parking"));
t("話題の候補: 金額・申込の語・約束だけの文は候補を作らない", topicCandidatesOf("お申込みの際は2,000円かかります。確認させて頂きます。").length === 0);
t("話題の候補は上限まで・ボタンの表にある物だけ", topicCandidatesOf(PARK).length <= TOPIC_CAND_MAX && topicCandidatesOf("室内の写真と退去予定日、駐車場の空き、ペット、保証会社、審査、号室、設備").every((k) => !!buttonBirthOf(k.split("/")[0])));
// 12/26 W2: 重なりの多い順だけだと募集の鍵（物件確認したの4つ）が上限を埋め、同じ文の「1件の推し」が候補から落ちた＝話題ごとに1つは入る
const RECO_AVAIL = "こちらのお部屋は現在募集中です。特にこちらのお部屋がオススメです。";
t("話題の候補: 話題ごとに1つは入る（募集の鍵が上限を埋めても 物件オススメ が落ちない）",
  (() => { const c = topicCandidatesOf(RECO_AVAIL); return c.length <= TOPIC_CAND_MAX && c.includes("property_recommendation") && c.some((k) => k.startsWith("property_check_result/")); })());
t("話題の候補: 同じ鍵を2度入れない", (() => { const c = topicCandidatesOf(RECO_AVAIL); return new Set(c).size === c.length; })());
const FORM = "下記の記入欄にご記入をお願い致します。\n・お名前\n・生年月日\n・ご住所";
t("竹内さんの決め H3（手打ちの申込フォーマット）は種類の読みに入る（sure）", kindHitsOf(FORM).some((k) => k.kind === "h3" && k.key === "application_push/format" && k.sure));
t("申込フォーマットの手打ちは 申込へ！（本来の AIX と H3 が合う）", (() => { const r = readTypedText(FORM, AT_SEP); return r.label === "イ" && r.button === "application_push"; })());
t("空・null は エ", readTypedText(null, AT_SEP).label === "エ" && readTypedText("   ", AT_SEP).label === "エ");
t("決まった印は、鍵のボタン（ピッカー）がその時にあったかと必ず合う（イ⇔あった・ウ⇔無かった）",
  [EST, MEET, ZEN, CLASH, TORN, ACK].flatMap((x) => ["2026-07-20T03:00:00Z", "2026-08-01T03:00:00Z", AT_SEP, "2026-11-01T03:00:00Z"].map((a) => ({ x, a })))
    .map(({ x, a }) => ({ r: readTypedText(x, a), a }))
    .filter(({ r }) => r.label === "イ" || r.label === "ウ")
    .every(({ r, a }) => r.key !== null && (existedAt(r.key, a).existed === false) === (r.label === "ウ")));

// ── 番の印 ──
const at = "2026-09-10T03:00:00Z";
const pressed = readTurn({ at, pressed: { aixType: "property_check_result", checkPattern: "mgmt_pet" }, typed: [{ text: EST, at }] });
t("押した番は ア（押したボタン×ピッカー・手打ちがあっても）", pressed.label === "ア" && pressed.key === "property_check_result/mgmt_pet" && pressed.via === "pressed" && pressed.typedN === 1);
const unk = readTurn({ at, pressed: { aixType: "unknown", text: MEET }, typed: [] });
t("押したが種類の記録が無い番は文から読む（pressed_text）", unk.label === "ア" && unk.button === "meeting_place" && unk.via === "pressed_text");
const unk2 = readTurn({ at, pressed: { aixType: null, text: ACK }, typed: [] });
t("押したが種類も文も読めない番は ア のままボタンは空", unk2.label === "ア" && unk2.button === null && unk2.via === "pressed");
const mixed = readTurn({ at: "2026-08-01T03:00:00Z", pressed: null, typed: [{ text: ACK, at: "2026-08-01T03:00:00Z" }, { text: ZEN, at: "2026-08-01T03:01:00Z" }] });
t("手打ちの番は通ごとに読み、決まった物（ウ）を選ぶ", mixed.label === "ウ" && mixed.key === "zenryoku_support" && mixed.typedN === 2);
const split2 = readTurn({ at, pressed: null, typed: [{ text: EST, at }, { text: MEET, at }] });
t("通ごとに別のボタン（見積書と待ち合わせ）に決まった番は 迷う・候補に両方", split2.label === "迷う" && split2.alts.includes("estimate_sheet") && split2.alts.includes("meeting_place"));
t("記録の始まる前（7/02 より前）の イ は押したかもしれない印", readTurn({ at: "2026-06-30T03:00:00Z", pressed: null, typed: [{ text: MEET, at: "2026-06-30T03:00:00Z" }] }).beforeRecord === true
  && readTurn({ at: "2026-07-05T03:00:00Z", pressed: null, typed: [{ text: MEET, at: "2026-07-05T03:00:00Z" }] }).beforeRecord === false);
const empty = readTurn({ at, pressed: null, typed: [] });
t("押しも手打ちも無い番は エ・通の数 0", empty.label === "エ" && empty.typedN === 0);
// 12/26 W2: 迷う同士は候補を合わせる（最初の通の候補だけにしない）
const PHOTO_SHORT = "室内のお写真になります。";
const tornMerge = readTurn({ at, pressed: null, typed: [{ text: PHOTO_SHORT, at }, { text: TORN, at }] });
t("迷うの通が2つある番は候補を合わせる（室内写真＋全力サポート）",
  readTypedText(PHOTO_SHORT, at).label === "迷う" && tornMerge.label === "迷う" && tornMerge.alts.includes("property_check_result/interior_photo") && tornMerge.alts.includes("zenryoku_support")
  && new Set(tornMerge.alts).size === tornMerge.alts.length);
t("迷うと決まった通が並ぶ番は決まった通を採る（合わせない）", (() => { const r = readTurn({ at, pressed: null, typed: [{ text: PHOTO_SHORT, at }, { text: MEET, at }] }); return r.label === "イ" && r.button === "meeting_place"; })());

// 12/26 W2: 物件オススメの定型（🌟・（オススメポイント））の中の御見積書の同封は食い違いに数えない（aix-should-be の読みで推しの形が見積書より先）
const RECO_EST = "🌟サンプルマンション🌟\n（オススメポイント）\n・駅から徒歩5分\n・2階以上のお部屋です\n御見積書もお送りさせて頂きました。ご確認よろしくお願い致します。";
t("推しの定型＋御見積書の同封は 物件オススメ に決まる（迷うにしない）",
  kindHitsOf(RECO_EST).some((k) => k.button === "estimate_sheet") && (() => { const r = readTypedText(RECO_EST, at); return r.label === "イ" && r.button === "property_recommendation" && r.strength === "strong"; })());
t("含む中身の扱いは推しの定型だけ（束の文と申込を入れる文の食い違いは 迷う のまま）", readTypedText(CLASH, at).label === "迷う");

// ── 迷う番を夜の答えで決める ──
const tornTurn = readTurn({ at: "2026-08-01T03:00:00Z", pressed: null, typed: [{ text: TORN, at: "2026-08-01T03:00:00Z" }] });
t("迷う番に返信の答え → エ（llm）", (() => { const r = resolveTornByPick(tornTurn, PICK_REPLY, "2026-08-01T03:00:00Z"); return r.label === "エ" && r.via === "llm" && r.key === null; })());
t("迷う番に候補の鍵の答え → その時の有無で ウ（8/01 は全力サポートが無い）", (() => { const r = resolveTornByPick(tornTurn, "zenryoku_support", "2026-08-01T03:00:00Z"); return r.label === "ウ" && r.button === "zenryoku_support" && r.via === "llm"; })());
t("候補に無い答え・空の答えは採らない（迷うのまま）", resolveTornByPick(tornTurn, "estimate_sheet", "2026-08-01T03:00:00Z").label === "迷う" && resolveTornByPick(tornTurn, "", "2026-08-01T03:00:00Z").label === "迷う");
t("迷うでない番は答えで変えない", resolveTornByPick(readTurn({ at, pressed: null, typed: [{ text: MEET, at }] }), PICK_REPLY, at).label === "イ");

// ── 今のボタンの正解の一手 ──
t("ア・イ・ウ は aix:<ボタン>", nowButtonActOf("reply:answer", { label: "ウ", button: "zenryoku_support" }) === "aix:zenryoku_support" && nowButtonActOf("reply:promise", { label: "イ", button: "meeting_place" }) === "aix:meeting_place");
t("エ・迷う・ボタンの無い ア は元の一手のまま", nowButtonActOf("reply:answer", { label: "エ", button: null }) === "reply:answer" && nowButtonActOf("reply:ask", { label: "迷う", button: null }) === "reply:ask" && nowButtonActOf("aix:unknown", { label: "ア", button: null }) === "aix:unknown");

// ── 押した番での当たり ──
const chk = pressCheckOf([
  { aixType: "meeting_place", text: MEET, at },
  { aixType: "zenryoku_support", text: ZEN, at },
  { aixType: "property_check_result", text: EST, at },
  { aixType: "zenryoku_support", text: TORN, at },
  { aixType: "estimate_sheet", text: ACK, at },
  { aixType: "unknown", text: MEET, at },
  { aixType: "", text: MEET, at },
]);
t("当たり: 種類の分からない押下は数えない", chk.n === 5);
const chkTurn = pressCheckOf([{ aixType: "meeting_place", text: [ACK, MEET], at }, { aixType: "estimate_sheet", text: [ACK], at }]);
t("当たり: 番の AIX の通を並べた時は手打ちの番と同じ読み（決まった通を採る）", chkTurn.n === 2 && chkTurn.decided === 1 && chkTurn.sameStrict === 1 && chkTurn.missed === 1);
t("当たり: 決まった3・同じ2・食い違い1（押したボタン→読んだボタン）", chk.decided === 3 && chk.same === 2 && chk.confusions["property_check_result→estimate_sheet"] === 1);
t("当たり: 迷う1（候補に正解）・読めない1", chk.torn === 1 && chk.tornHasTruth === 1 && chk.missed === 1);
t("当たり: ボタンごとの数の足し算が合う", Object.values(chk.byButton).reduce((a, b) => a + b.n, 0) === chk.n && Object.values(chk.byButton).every((b) => b.decided + b.torn + b.missed === b.n));
t("当たりの1行は数だけ（本文を出さない）", pressCheckLine(chk).includes("5通") && !pressCheckLine(chk).includes("待ち合わせでお願い"));
t("当たりの門: 決まった数が少ない時は通さない", !pressCheckPasses(chk));
const many = (k: number, ok: number) => ({ n: k, decided: k, same: ok, sameStrict: ok, torn: 0, tornHasTruth: 0, missed: 0, byButton: {}, confusions: {} });
t("当たりの門: 90% 以上・30 以上で通す／89% は通さない", pressCheckPasses(many(40, 36)) && !pressCheckPasses(many(100, 89)) && !pressCheckPasses(many(PRESS_CHECK_GATE.minDecided - 1, PRESS_CHECK_GATE.minDecided - 1)));
t("当たりの門: 同じ中身の組（内覧の2つ等）で合っただけでは通さない＝ちょうど同じボタンで数える", !pressCheckPasses({ ...many(40, 40), sameStrict: 30 }));

// ── 数えと朝の1行 ──
const rows: Array<Pick<TurnRead, "label" | "key" | "existed" | "beforeRecord"> & { at: string }> = [
  { label: "ア", key: "estimate_sheet", existed: null, beforeRecord: false, at: "2026-09-01T03:00:00Z" },
  { label: "ウ", key: "zenryoku_support", existed: { existed: false, by: "button", from: "2026-08-17" }, beforeRecord: false, at: "2026-08-01T03:00:00Z" },
  { label: "ウ", key: "property_check_result/mgmt_screening", existed: { existed: false, by: "picker", from: "2026-10-20" }, beforeRecord: false, at: "2026-09-01T03:00:00Z" },
  { label: "イ", key: "meeting_place", existed: { existed: true, by: "button", from: "2026-06-21" }, beforeRecord: true, at: "2026-06-30T03:00:00Z" },
  { label: "エ", key: null, existed: null, beforeRecord: false, at: "2026-09-02T03:00:00Z" },
  { label: "迷う", key: null, existed: null, beforeRecord: false, at: "2026-09-03T03:00:00Z" },
  { label: "X" as unknown as "エ", key: null, existed: null, beforeRecord: false, at: "2026-09-03T03:00:00Z" },
];
const sum = nowButtonSummaryOf(rows);
t("数え: 崩れた印は数えない・印ごとの数", sum.turns === 6 && sum.byLabel.ア === 1 && sum.byLabel.ウ === 2 && sum.byLabel.イ === 1 && sum.byLabel.エ === 1 && sum.byLabel.迷う === 1);
t("数え: ウ のピッカーだけ無かった数・記録の前の イ", sum.uByPicker === 1 && sum.iBeforeRecord === 1 && sum.uKeys["zenryoku_support"] === 1);
t("数え: 月ごと", sum.byMonth["2026-09"]?.ウ === 1 && sum.byMonth["2026-08"]?.ウ === 1 && sum.byMonth["2026-06"]?.イ === 1);
const ml = nowButtonMorningLine(sum, chk);
t("朝の1行: 版・ウ の数・当たり", ml.includes(NOW_BUTTON_VERSION) && ml.includes("ウ ボタンが無かった頃の手打ち 2") && ml.includes("押した番での当たり"));

console.log(`\n${n} passed, 0 failed`);
