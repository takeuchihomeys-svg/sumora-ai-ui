// 2026-12-02 夜 作業員L 2代目（台帳 #806 カルテ × 条件の段・CUSTOMER_KARTE_TIERS 既定 off）
// 実行: npx tsx app/lib/__tests__/karte-tiers.test.ts
// 文は手元の正解の束 condition-read-set.json の実物（cr001・cr016・cr026 の形・名前は伏せた物）
import assert from "node:assert/strict";
import { karteTiersOn, karteTiersOf, karteTierMaterial, ngCoreOf } from "../karte-tiers";
import { karteOf, karteBlock } from "../customer-karte";
import { STAGED_SWITCHES } from "../switch-stage";
import { SWITCH_TARGET_MARK } from "../../../scripts/lib/exam-snapshot-need";

let n = 0; const t = (name: string, ok: boolean) => { assert.ok(ok, name); n++; };
const at = "2026-12-01T18:01:10Z";
const FORM = "❷【お部屋お探し中！】\n\n（ご希望のお部屋探しご条件）\n①【ご入居の時期】⇒12月下旬から1月1週目\n②【ご希望の家賃（◯万円〜◯万円）】60000円台前半\n③【希望の広さ・間取り】⇒1dkあれば嬉しいが1k5など、8畳あれば助かる\n④【希望築年数】15年未満だと助かる\n⑤【ご希望のエリア・駅名】⇒京橋行きやすいエリア、東淀川なども\n⑥【ご希望の駅徒歩分数】⇒特になし\n⑦【初期費用の限度額】⇒140000くらいで押されれば助かります\n⑧【その他ご要望あれば】⇒風呂トイレ別で和室NG、二階以上でお願いします\n";
const ON = { CUSTOMER_KARTE: "on", CUSTOMER_KARTE_TIERS: "on" };

t("既定 off", karteTiersOn({}) === false);
t("段の一覧に既定 off で入っている", STAGED_SWITCHES.some((s) => s.name === "CUSTOMER_KARTE_TIERS" && s.defaultStage.kind === "off"));
t("印は customer_karte", SWITCH_TARGET_MARK.CUSTOMER_KARTE_TIERS === "customer_karte");

// off の時は今まで通り（登録の列の1行・ng_points の生の字）
const pc = { desired_area: "本町", floor_plan: "1LDK", rent_max: 90000, ng_points: "1階は不可" };
const off = karteOf({ pc, msgs: [{ sender: "customer", text: FORM, created_at: at }], nowIso: at, env: { CUSTOMER_KARTE: "on" } });
t("off: 優先する条件は登録の1行", off.priorities === "本町・1LDK・家賃 9万まで" && off.noGo === "1階は不可" && off.tiersFrom === undefined);
t("off: 欄の名前は今まで通り", /\n- 優先する条件: /.test(karteBlock(off)) && !karteBlock(off).includes("第二でもよい"));

// on: フォームから第一・第二・NG
const k = karteOf({ pc: null, msgs: [{ sender: "customer", text: FORM, created_at: at }], nowIso: at, env: ON });
t("第一のエリアは元の言葉（部品だと一部が落ちる・YUMA の「難波駅・梅田駅まで…」）", /^エリア「京橋行きやすいエリア、東淀川なども」/.test(k.priorities ?? ""));
t("第一に間取り（嬉しい＝第一）", (k.priorities ?? "").includes("間取り「1dkあれば嬉しい」"));
t("第二に 1k5", (k.second ?? "").includes("間取り「1k5など」"));
t("譲れない線に和室NG", k.noGo === "設備「和室NG」（NG）");
t("段はフォームから", k.tiersFrom === "form");
const b = karteBlock(k);
t("欄の名前に強さ", b.includes("- 優先する条件（第一）: ") && b.includes("- 第二でもよい: ") && b.includes("- 譲れない線（必須・NG）: "));

// 登録の列の NG は、お客様の言葉に芯がある時だけ（LLM の要約で強さを盛った「1階不可」を入れない・cr026）
const cols = { desired_area: "大阪市内", floor_plan: "1LDK", rent_max: 75000, ng_points: "1階不可" };
const said0 = [{ sender: "customer", text: "2階以上でエレベーター付きがいいです", created_at: at }];
const kt0 = karteTiersOf({ columns: cols, msgs: said0 });
t("言っていない NG は入れない", kt0?.noGo === null && kt0?.counts.colNgOff === 1);
const kOn0 = karteOf({ pc: cols, msgs: said0, nowIso: at, env: ON });
t("段を作れた番は ng_points の生の字に戻さない", kOn0.noGo === null && kOn0.tiersFrom === "columns");
const kt1 = karteTiersOf({ columns: cols, msgs: [{ sender: "customer", text: "一階は不可でお願いします", created_at: at }] });
t("言った NG は入れる（一階→1階）", (kt1?.noGo ?? "").startsWith("階「1階不可」（NG）"));
t("NG の芯", ngCoreOf("1階NG(2階以上希望)") === "1階" && ngCoreOf("木造NG（アパート指定）") === "木造" && ngCoreOf("和室NG") === "和室");

// 審査の事情の部品は1つずつ外す（欄ごと落とさない・cr016）
const F16 = "▶︎【お部屋お探し中！】\n\n（ご希望のお部屋探しご条件）\n①【ご入居の時期】⇒今月中\n②【ご希望の家賃（◯万円〜◯万円）】⇒9万前後\n③【希望の広さ・間取り】⇒1K以上\n④【希望築年数】とくに\n⑤【ご希望のエリア・駅名】⇒ミナミから徒歩20分県内\n⑥【ご希望の駅徒歩分数】⇒10分程度\n⑦【初期費用の限度額】⇒10万程\n⑧【その他ご要望あれば】⇒ブラック夜職の為審査が通りにくいかと思います。\n";
const k16 = karteOf({ pc: null, msgs: [{ sender: "customer", text: F16, created_at: at }], nowIso: at, env: ON });
t("審査の事情は入らず第一は残る", (k16.priorities ?? "").includes("家賃「9万前後」") && !/夜職|審査|ブラック/.test(karteBlock(k16)));

// 材料の選び方: 一番新しいフォーム・画像は使わない・スタッフの通は使わない
const m = karteTierMaterial([
  { sender: "customer", text: FORM, created_at: "2026-11-01T00:00:00Z" },
  { sender: "customer", text: F16, created_at: "2026-11-05T00:00:00Z" },
  { sender: "customer", text: "[画像] 【物件の資料】1LDK 8万", created_at: "2026-11-06T00:00:00Z" },
  { sender: "staff", text: FORM, created_at: "2026-11-07T00:00:00Z" },
  { sender: "customer", text: "よろしくお願いします", created_at: "2026-11-08T00:00:00Z" },
]);
t("一番新しいフォーム", (m.form?.rent ?? "").includes("9万前後"));
t("画像は使わない・発言は拾う", m.texts.length === 1 && m.texts[0] === "よろしくお願いします");
t("材料が無ければ null", karteTiersOf({ columns: null, msgs: [] }) === null);
console.log(`karte-tiers ok ${n}`);
