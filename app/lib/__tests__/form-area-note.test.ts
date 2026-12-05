// 2026-12-05 作業員L 2代目（竹内さんの方針 12/05 昼「行きやすい等は範囲を読み取って条件欄に入れる」・FORM_AREA_NOTE 既定 off）
// 実行: npx tsx app/lib/__tests__/form-area-note.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { areaRangeForWrite, withExplicitPlaces, areaNoteOf, areaRangeOf, areaWordOf, phraseMeaningOf, keepFormAreaNote, formAreaNoteOn } from "../form-area-raw";
import { buildConditionTiers } from "../condition-tiers";
import { analyzeSumoraForm } from "../condition-format";
import { STAGED_SWITCHES } from "../switch-stage";
import { readAreaPhrases } from "../area-phrases";
import { areaNoteFp, areaNoteFresh, areaNoteStale, areaModeForApi } from "../area-note-fresh";

let n = 0; const t = (name: string, ok: boolean) => { assert.ok(ok, name); n++; };
const ON = { FORM_AREA_NOTE: "on" };
t("既定 off・名簿に off", !formAreaNoteOn({}) && formAreaNoteOn(ON) && STAGED_SWITCHES.some((s) => s.name === "FORM_AREA_NOTE" && s.defaultStage.kind === "off"));

// 意味の欄（元の言葉＋読み）
const a = areaNoteOf("京橋行きやすいエリア、東淀川なども");
t("意味: 言い方に読みを括弧で添える・並びの区はそのまま", a?.note === "京橋行きやすいエリア（乗り換え無しの電車15分）・東淀川なども");
t("意味が読めない時（言い方なし）は null", areaNoteOf("天王寺・阿倍野区") === null && areaNoteOf("") === null);
const b = areaNoteOf("京橋に電車15分以内・乗り換えなし、東淀川区も");
t("言い方の続きの節（乗り換えなし）は前の節に付く・語にしない", !!b && !b.tokens.split("・").includes("乗り換えなし") && b.note.includes("乗り換えなし"));
t("語の後ろのつなぎを外す", areaWordOf("東淀川なども") === "東淀川" && areaWordOf("本町駅周辺") === "本町駅" && areaWordOf("天王寺エリア") === "天王寺");
t("読みは why の「＝」の後・括弧の前", phraseMeaningOf({ why: "京橋へ通いやすい＝乗り換え無しの電車15分（竹内さんの決め 26）" }) === "乗り換え無しの電車15分");

// 拡張が読む列（作業員D が拡張を読んだ決まり 12/05: 駅か区のどちらか・駅には「駅」・area_mode を合わせる）
{ const r = areaRangeOf({ stations: ["京橋", "守口市", "京橋", "大阪城北詰駅"], wards: ["大阪市東淀川区"] }); t("駅の範囲がある時は駅だけ（「駅」付き・重なり1つ）・足した区はその区の駅に直す・station", !!r && r.mode === "station" && r.tokens.slice(0, 3).join() === "京橋駅,守口市駅,大阪城北詰駅" && r.tokens.includes("上新庄駅") && r.tokens.every((x) => x.endsWith("駅")) && !r.tokens.includes("東淀川区")); }
t("区だけの時は区の名前（大阪市を外す）・ward", JSON.stringify(areaRangeOf({ stations: [], wards: ["大阪市東淀川区", "堺市北区", "吹田市"] })) === JSON.stringify({ tokens: ["東淀川区", "北区", "吹田市"], mode: "ward" }));
t("どちらも無ければ null", areaRangeOf({ stations: [], wards: [] }) === null && areaRangeOf(null) === null);

// 受信の1行（本物の条件の段で範囲を作る）
const form = ["①【ご入居の時期】⇒12月下旬〜1月1週目", "②【ご希望の家賃（◯万円〜◯万円）】⇒6万円台前半", "③【希望の広さ・間取り】⇒1dkあれば嬉しいが1k5など、8畳あれば助かる", "⑤【ご希望のエリア・駅名】⇒京橋行きやすいエリア、東淀川なども", "⑧【その他ご要望あれば】⇒風呂トイレ別・和室NG・2階以上"].join("\n"); // form-area-raw.test と同じ実例（名前は伏せた）
const rangeOf = (ft: string) => { const v = analyzeSumoraForm(ft); const tt = buildConditionTiers({ form: v.values, env: { ...process.env, PROPERTY_CONDITION_TIERS: "on" } }); return tt?.area ? { stations: tt.area.stations, wards: tt.area.wards } : null; };
const isForm = analyzeSumoraForm(form).isFilledForm;
if (isForm) {
  const p: Record<string, unknown> = { desired_area: "京橋行きやすいエリア・東淀川" };
  t("on: desired_area は範囲の駅（「駅」付き）・area_mode=station・意味は desired_area_note", keepFormAreaNote(p, form, ON, rangeOf) && String(p.desired_area).split("・").length >= 20 && String(p.desired_area).split("・").every((x) => x.endsWith("駅")) && String(p.desired_area).includes("京橋駅") && String(p.desired_area).includes("上新庄駅") && p.area_mode === "station" && p.desired_area_note === "京橋行きやすいエリア（乗り換え無しの電車15分）・東淀川なども");
  t("on: 列に言い方・括弧・「も」は入らない", !/行きやす|エリア|[（）]|なども/.test(String(p.desired_area)));
  const off: Record<string, unknown> = { desired_area: "京橋行きやすいエリア・東淀川" };
  t("off: 何もしない", !keepFormAreaNote(off, form, {}, rangeOf) && off.desired_area === "京橋行きやすいエリア・東淀川" && !("desired_area_note" in off) && !("area_mode" in off));
  const noRange: Record<string, unknown> = { desired_area: "x" };
  t("範囲が読めない時は何もしない", !keepFormAreaNote(noRange, form, ON, () => null) && noRange.desired_area === "x");
  const thrown: Record<string, unknown> = { desired_area: "x" };
  t("範囲の読みが投げても何もしない", !keepFormAreaNote(thrown, form, ON, () => { throw new Error("x"); }) && thrown.desired_area === "x");
} else {
  t("試験のフォームが埋まったフォームに読めること", false);
}
const notForm: Record<string, unknown> = { desired_area: "x" };
t("フォームでない文は何もしない", !keepFormAreaNote(notForm, "京橋行きやすいエリアで探してます", ON, rangeOf) && notForm.desired_area === "x");

// 配線（受信・列・画面）
const wh = readFileSync(join(__dirname, "..", "line-webhook-text.ts"), "utf8");
t("受信: 埋まったフォームの時だけ keepFormAreaNote（範囲は areaSearchRange）", wh.includes("const areaNoteKept = deterministicForm && keepFormAreaNote(parsed, text, undefined, (ft) => areaRangeForWrite(analyzeSumoraFormForArea(ft).values.area));"));
t("受信: desired_area_note を列に書く・area_mode は範囲を書いた時だけ", wh.includes(`"desired_area", "desired_area_note", `) && /if \(areaNoteKept && \(parsed\.area_mode === "station" \|\| parsed\.area_mode === "ward"\)\) parsedFields\.area_mode = parsed\.area_mode;/.test(wh));
const mig = readFileSync(join(__dirname, "..", "..", "api", "migrate-schema", "route.ts"), "utf8");
t("migrate-schema に列", mig.includes("ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS desired_area_note TEXT;"));
const page = readFileSync(join(__dirname, "..", "..", "page.tsx"), "utf8");
t("画面: 列ができてから読む（NEXT_PUBLIC_FORM_AREA_NOTE）・返信の材料（formatConditions）には入れない", page.includes(`(process.env.NEXT_PUBLIC_FORM_AREA_NOTE === "on" ? ",desired_area_note,desired_area_note_fp" : "")`) && !/function formatConditions[\s\S]{0,400}desired_area_note/.test(page));

// 古くなる欄（統括役の決め 12/05 昼: 書いた後に desired_area が変わったら、画面のチップを出さず API は area_mode を返さない）
{
  const p: Record<string, unknown> = { desired_area: "元" };
  keepFormAreaNote(p, form, ON, rangeOf);
  t("書く時に指紋も書く", p.desired_area_note_fp === areaNoteFp(p.desired_area as string));
  const row = { desired_area: p.desired_area as string, desired_area_note: p.desired_area_note as string, desired_area_note_fp: p.desired_area_note_fp as string, area_mode: "station" };
  t("書いたまま: 新しい・area_mode を返す", areaNoteFresh(row) && !areaNoteStale(row) && areaModeForApi(row) === "station");
  t("空白の揺れは同じ指紋", areaNoteFp(" 京橋駅・ 東淀川駅") === areaNoteFp("京橋駅・東淀川駅"));
  const changed = { ...row, desired_area: "忍ヶ丘駅周辺(片町線沿線付近)" };
  t("後で書き換わった: 古い・チップを出さない・area_mode を返さない", !areaNoteFresh(changed) && areaNoteStale(changed) && areaModeForApi(changed) === null);
  const legacy = { desired_area: "京橋", area_mode: "ward" };
  t("指紋の無い行（今までの行）は今まで通り", !areaNoteFresh(legacy) && !areaNoteStale(legacy) && areaModeForApi(legacy) === "ward");
}
const pcr = readFileSync(join(__dirname, "..", "..", "api", "property-customers", "route.ts"), "utf8");
const spr = readFileSync(join(__dirname, "..", "..", "api", "property-brain", "search-params", "route.ts"), "utf8");
t("property-customers: 一覧と1人の両方で area_mode を通す", pcr.includes(`if ("area_mode" in o) o.area_mode = areaModeForApi(c as never);`) && pcr.includes("    area_mode: areaModeForApi(c as never),"));
t("search-params: 古い行は auto（resolve-area に渡す分と返す分の両方）", (spr.match(/area_mode: areaModeOut/g) ?? []).length === 2 && !/area_mode: c.areaMode/.test(spr) && spr.includes("areaNoteStale(nr as never)) areaModeOut = \"auto\""));
t("画面: 新しい時だけチップ", page.includes("{areaNoteFresh(lc.rawData as PropertyCustomerRow | undefined) && (") && page.includes(",desired_area_note,desired_area_note_fp"));
t("migrate-schema に指紋の列", mig.includes("ALTER TABLE property_customers ADD COLUMN IF NOT EXISTS desired_area_note_fp TEXT;"));
t("受信: 指紋も列に書く", wh.includes(`"desired_area", "desired_area_note", "desired_area_note_fp", `));
{
  const p2: Record<string, unknown> = { desired_area: "x" };
  const f2 = form.replace("京橋行きやすいエリア、東淀川なども", "梅田駅まで電車20分以内");
  t("言い方の読みが無くても段が範囲を読めれば書く（意味は元の言葉のまま）", keepFormAreaNote(p2, f2, ON, () => ({ stations: ["梅田", "中津"], wards: [] })) && p2.desired_area === "梅田駅・中津駅" && p2.area_mode === "station" && typeof p2.desired_area_note === "string" && String(p2.desired_area_note).startsWith("梅田駅まで電車20分以内"));
}
{
  // 前に正しかった物を崩さない（C の正解の束 ap17）: 段が「淀川区近辺」だけ読んでも、書いてある 福島区・西区 の駅を足す
  const r = withExplicitPlaces({ tokens: ["十三駅", "塚本駅"], mode: "station" }, "福島区、西区、淀川区近辺で探していただきたい");
  t("書いてある区は範囲に足す（駅の範囲は区の駅で）", !!r && r.mode === "station" && r.tokens.includes("十三駅") && r.tokens.includes("福島駅") && r.tokens.includes("阿波座駅"));
  const w = withExplicitPlaces({ tokens: ["淀川区"], mode: "ward" }, "福島区、西区、淀川区近辺");
  t("区の範囲は区の名前で足す", !!w && w.mode === "ward" && ["淀川区", "福島区", "西区"].every((x) => w.tokens.includes(x)));
}
// 速さ（統括役の頼み 12/05 昼・作業員D の 66d28294b の後）: 書いた列（駅を60個ほど「・」で並べた desired_area）を、後の読み
//   （readAreaPhrases・条件の段＝search-params・property-customers・ブレイン）がすぐ読めること。⑬の正規表現は並びで指数的に遅くなっていた
{
  const p: Record<string, unknown> = { desired_area: "元" };
  keepFormAreaNote(p, form, ON, rangeOf);
  const col = String(p.desired_area);
  const many = col.split("・").length >= 55 ? col : [...col.split("・"), ...Array.from({ length: 60 }, (_, i) => ["梅田", "中津", "淀屋橋", "本町", "心斎橋", "なんば", "天王寺", "京橋", "鶴橋", "新大阪"][i % 10] + "駅")].join("・");
  let t0 = Date.now(); readAreaPhrases(many); const ms1 = Date.now() - t0;
  t0 = Date.now(); buildConditionTiers({ columns: { desired_area: many } as never, env: { ...process.env, PROPERTY_CONDITION_TIERS: "on" } }); const ms2 = Date.now() - t0;
  t(`駅を${many.split("・").length}個並べた列: readAreaPhrases ${ms1}ms・条件の段 ${ms2}ms（どちらも 2秒未満）`, many.split("・").length >= 55 && ms1 < 2000 && ms2 < 2000);
}
{
  // 受信の範囲（areaSearchRange）: C の正解の束の ap16・ap19（書いてある駅・市）も範囲になる・区だけは区
  const a16 = areaRangeForWrite("大阪市西区(本町駅、阿波座駅、堺筋本町駅など)", ON);
  t("ap16: 書いてある駅も範囲", !!a16 && a16.stations.includes("本町") && a16.stations.includes("阿波座"));
  const a19 = areaRangeForWrite("東大阪や寝屋川などもエリア増やして大丈夫です", ON);
  t("ap19: 市は駅か区で範囲になる", !!a19 && (a19.stations.length > 0 || a19.wards.length > 0));
  const aw = areaRangeForWrite("福島区近辺", ON);
  t("区だけ: 駅が無ければ区（ward）か区の駅", !!aw);
}
console.log(`form-area-note ok ${n}`);
