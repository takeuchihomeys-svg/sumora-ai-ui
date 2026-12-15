// 実行: npx tsx scripts/lib/__tests__/exam-aix-text-verdict.test.ts
// 2026-12-15 作業員W4（台帳 #868）: AIX の文の試験の off と on を欄の有る無しで比べる（決まった計算・LLM なし・EXAM_AIX_FIELD_VERDICT 既定 off）
//   文は本番の実物（竹内さんが送った AIX【物件確認した】10/21・問題 property_check_result:aix:df46e955・伏せ済み＝名前は YUMA）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { aixFieldVerdictMode, bodyPropNames, fieldsOfRow, compareAixFields, aixFieldVerdict, aixResultFilesOf, aixQfileOf, pickOffOn, MIN_COMPARED, type AixResultRow } from "../exam-aix-text-verdict";
import { verdictClassOf } from "../exam-foundation";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, note = "") { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${note}`); } }

const BODY = { action: "property_check_result", check_pattern: "available", property_names: ["セレニテフラン難波 1501号室"], property_count: 1, prop_statuses: ["available"], has_estimate_image: true };
const GOLD = "YUMAさんご連絡遅くなり申し訳ございません。\n\nお送り頂きましたお部屋の募集状況を確認致しましたところ、2枚目のセレニテフラン難波1501号室は現在募集中のお部屋となります！！\n\n初期費用の御見積書も同封させて頂きましたので、お手隙の際にご査収ください😌！！";
const Q = { id: "property_check_result:aix:df46e955", hash: "9aecf7efbe4b9908", gold: GOLD, at: "2026-10-21T10:35:02.9686+00:00", body: BODY, inputText: `お送り頂きましたお部屋\n${JSON.stringify(BODY)}` };
const QS = new Map([[Q.id, Q]]);
// 生成の例（実物の竹内さんの文を元に、欄だけを変えた物）
const GEN_OK = "YUMAさんお待たせ致しました！！\n\nセレニテフラン難波1501号室の募集状況を確認致しましたところ、現在募集中のお部屋となります！！\n\n初期費用の御見積書も同封させて頂きましたので、お手隙の際にご査収ください😌！！";
const GEN_NO_ROOM = "YUMAさんお待たせ致しました！！\n\nお送り頂きましたお部屋の募集状況を確認致しましたところ、現在募集中のお部屋となります！！\n\nお手隙の際にご査収ください😌！！";
const GEN_ENDED = "YUMAさんお待たせ致しました！！\n\nセレニテフラン難波1501号室は募集終了となっておりました。\n\nお手隙の際にご査収ください😌！！";
const GEN_FAKE = "YUMAさんお待たせ致しました！！\n\nセレニテフラン難波1501号室は現在募集中で、家賃85,000円のお部屋となります！！\n\nお手隙の際にご査収ください😌！！";

console.log("スイッチ");
t("既定 off", aixFieldVerdictMode({}) === "off");
t("shadow・on", aixFieldVerdictMode({ EXAM_AIX_FIELD_VERDICT: "shadow" }) === "shadow" && aixFieldVerdictMode({ EXAM_AIX_FIELD_VERDICT: "ON" }) === "on");
t("知らない値は off", aixFieldVerdictMode({ EXAM_AIX_FIELD_VERDICT: "yes" }) === "off");

console.log("欄（竹内さんの文にあって材料でも作れる物）");
{
  const f = fieldsOfRow(Q, GOLD);
  t("物件名・号室・募集中が欄", f.need.includes("物件名:セレニテフラン難波") && f.need.includes("号室:1501") && f.need.includes("スタッフだけ:募集中"), JSON.stringify(f.need));
  t("竹内さんの文そのものは欄が全部ある・作り事なし", f.have.length === f.need.length && f.bad.length === 0, JSON.stringify(f));
}
{
  const f = fieldsOfRow(Q, GEN_NO_ROOM);
  t("物件名と号室が抜けた生成", !f.have.includes("物件名:セレニテフラン難波") && !f.have.includes("号室:1501") && f.have.includes("スタッフだけ:募集中"), JSON.stringify(f));
}
t("材料は募集中なのに「募集終了」＝根拠なし", fieldsOfRow(Q, GEN_ENDED).bad.includes("根拠なし:募集終了"), JSON.stringify(fieldsOfRow(Q, GEN_ENDED)));
t("材料に無い家賃＝作り事", fieldsOfRow(Q, GEN_FAKE).bad.some((b) => b.startsWith("作り事:金額:85000")), JSON.stringify(fieldsOfRow(Q, GEN_FAKE)));
t("言い回しだけ違う生成（挨拶・順番）は欄が全部ある", (() => { const f = fieldsOfRow(Q, GEN_OK); return f.have.length === f.need.length && !f.bad.length; })());

console.log("off と on の比べ");
const row = (text: string, id = Q.id, hash = Q.hash): AixResultRow => ({ id, hash, text, err: null });
{
  const { diffs } = compareAixFields(QS, [row(GEN_OK)], [row(GEN_NO_ROOM)]);
  t("off にあった物件名・号室が on で消えた＝悪化", diffs[0].kind === "悪化" && diffs[0].lost.includes("号室:1501"), JSON.stringify(diffs));
}
t("on だけに根拠の無い断定＝悪化", compareAixFields(QS, [row(GEN_OK)], [row(GEN_ENDED)]).diffs[0].gained.includes("根拠なし:募集終了"));
t("on だけに作り事＝悪化", compareAixFields(QS, [row(GEN_OK)], [row(GEN_FAKE)]).diffs[0].kind === "悪化");
{
  const d = compareAixFields(QS, [row(GEN_NO_ROOM)], [row(GEN_OK)]).diffs[0];
  t("off で抜けた欄が on で入った＝直った", d.kind === "直った" && d.fixed.includes("号室:1501"), JSON.stringify(d));
}
t("off の作り事が on で消えた＝直った", compareAixFields(QS, [row(GEN_FAKE)], [row(GEN_OK)]).diffs[0].kind === "直った");
t("言い回しだけ違う＝変わらない（近さは使わない）", compareAixFields(QS, [row(GOLD)], [row(GEN_OK)]).diffs[0].kind === "変わらない");
t("同じ文＝同じ文", compareAixFields(QS, [row(GEN_OK)], [row(GEN_OK)]).diffs[0].kind === "同じ文");
{
  const r = compareAixFields(QS, [row(GEN_OK, Q.id, "zzz")], [row(GEN_OK)]);
  t("hash が違う（問題が作り直された）は比べない", r.diffs.length === 0 && r.skipped === 1);
  const e = compareAixFields(QS, [row(GEN_OK)], [{ ...row(GEN_OK), text: "", err: "失敗" }]);
  t("on が失敗した問題は比べない", e.diffs.length === 0 && e.skipped === 1);
  const u = compareAixFields(QS, [row(GEN_OK, "unknown:1")], [row(GEN_OK, "unknown:1")]);
  t("問題の定義が無い問題は比べない", u.diffs.length === 0 && u.skipped === 1);
}

console.log("判定の文（試験の土台の表が読む形）");
{
  const few = aixFieldVerdict(compareAixFields(QS, [row(GEN_OK)], [row(GEN_NO_ROOM)]).diffs);
  t(`${MIN_COMPARED}問未満は「比べた問題が少ない」`, verdictClassOf(few.line) === "比べた問題が少ない", few.line);
  const ok = aixFieldVerdict([{ id: "a", lost: [], gained: [], fixed: [], kind: "変わらない" }, { id: "b", lost: [], gained: [], fixed: ["号室:1501"], kind: "直った" }, { id: "c", lost: [], gained: [], fixed: [], kind: "同じ文" }]);
  t("悪化が無ければ「確かな悪化0」＝決まった", verdictClassOf(ok.line) === "決まった" && ok.fixed[0] === "b", ok.line);
  const bad = aixFieldVerdict([{ id: "a", lost: ["号室:1501"], gained: [], fixed: [], kind: "悪化" }, { id: "b", lost: [], gained: [], fixed: [], kind: "変わらない" }, { id: "c", lost: [], gained: [], fixed: [], kind: "同じ文" }]);
  t("悪化があれば「確かな悪化 1」＝悪化あり・問題と消えた欄を出す", verdictClassOf(bad.line) === "悪化あり" && bad.line.includes("a[消えた 号室:1501]"), bad.line);
}

console.log("係の記録から結果を拾う");
{
  const log = "=== x ===\n  費用: …\n  結果: C:\\Users\\竹内 悠馬\\sumora-ai-ui\\.claude\\exam-cache\\aix-text-exam\\results\\d-off-202612112044.json\n…\n  結果: C:\\Users\\竹内 悠馬\\x\\d-on-202612112045.json\n";
  const fs = aixResultFilesOf(log);
  t("空白のある道も拾う・順のまま", fs.length === 2 && fs[0].endsWith("d-off-202612112044.json") && fs[0].includes("竹内 悠馬"), JSON.stringify(fs));
  t("--qfile（無ければ questions.json）", aixQfileOf("scripts/exam-aix-text.ts --label=a --qfile=second-appeal.json") === "second-appeal.json" && aixQfileOf("scripts/exam-aix-text.ts --label=a") === "questions.json" && aixQfileOf('x --qfile="C:/a b/q.json"') === "C:/a b/q.json");
  const off = { meta: { switches: [] as Array<[string, string]> }, rows: [] }, on = { meta: { switches: [["AIX_BRAIN_READ_CARD", "on"]] as Array<[string, string]> }, rows: [] };
  const p = pickOffOn([off, on], "AIX_BRAIN_READ_CARD");
  t("スイッチの値で off と on を決める", p?.off === off && p?.on === on);
  t("組が決まらない（on が2本）は null", pickOffOn([on, on, off], "AIX_BRAIN_READ_CARD") === null);
  t("=off の回は off", pickOffOn([{ meta: { switches: [["AIX_BRAIN_READ_CARD", "off"]] as Array<[string, string]> }, rows: [] }, on], "AIX_BRAIN_READ_CARD") !== null);
}

console.log("号室の無い物件名（2026-12-16 W1・#827 の試験 e0ac64a9 の実物・伏せ済み＝名前は YUMA）");
{
  const B2 = { action: "property_check_result", check_pattern: "unavailable", conversation_match: true, property_names: ["クリエオーレ本庄"], property_count: 1, prop_statuses: ["unavailable"], sent_property_count: 1 };
  const G2 = "YUMAさんお送り頂きましたクリエオーレ本庄につきまして募集状況確認させて頂きましたところ、現在募集に出ていないお部屋となっております！！\n引き続きYUMAさんのご条件にあったオススメ出来るお部屋探させて頂き新しく新着で募集に出次第お送りさせていただきます！！";
  const Q2 = { id: "property_check_result:aix:e0ac64a9", hash: "h2", gold: G2, at: "2026-12-08T11:27:53Z", body: B2, inputText: "可能であればこの2件も知りたいです。" };
  const OFF2 = "YUMAさんお送り頂きましたクリエオーレ本庄につきまして募集状況確認させて頂きましたところ、現在募集に出ていないお部屋となっております！！";
  const ON2 = "YUMAさんお送り頂きました物件1件につきまして募集状況確認させて頂きましたところ、現在募集に出ていないお部屋となっております！！";
  t("画面の物件名が竹内さんの文にあれば欄", fieldsOfRow(Q2, OFF2).need.includes("物件名:クリエオーレ本庄"), JSON.stringify(fieldsOfRow(Q2, OFF2).need));
  t("off は有る・on は無い", fieldsOfRow(Q2, OFF2).have.includes("物件名:クリエオーレ本庄") && !fieldsOfRow(Q2, ON2).have.includes("物件名:クリエオーレ本庄"));
  const d = compareAixFields(new Map([[Q2.id, Q2]]), [{ id: Q2.id, hash: "h2", text: OFF2 }], [{ id: Q2.id, hash: "h2", text: ON2 }]).diffs;
  t("物件名が「物件1件」に消えたら悪化", d.length === 1 && d[0].kind === "悪化" && d[0].lost.includes("物件名:クリエオーレ本庄"), JSON.stringify(d));
  t("竹内さんの文に無い物件名は欄にしない", !fieldsOfRow({ ...Q2, gold: "YUMAさんお送り頂きました物件につきまして募集状況確認させて頂きましたところ、現在募集に出ていないお部屋となっております！！" }, OFF2).need.some((f) => f.startsWith("物件名:")));
  t("号室つきは今まで通り1つだけ（二重にしない）", fieldsOfRow(Q, GOLD).need.filter((f) => f.startsWith("物件名:")).length === 1, JSON.stringify(fieldsOfRow(Q, GOLD).need));
  t("号室・階を外す・「物件1」は名前にしない", JSON.stringify(bodyPropNames({ property_names: ["エスグランデ中崎町 507号室", "物件2", "プレジオ北浜 3階"], property_name: "クリエオーレ本庄" })) === JSON.stringify(["エスグランデ中崎町", "プレジオ北浜", "クリエオーレ本庄"]), JSON.stringify(bodyPropNames({ property_names: ["エスグランデ中崎町 507号室", "物件2", "プレジオ北浜 3階"], property_name: "クリエオーレ本庄" })));
  t("body が無くても落ちない", bodyPropNames(undefined).length === 0 && bodyPropNames({ property_names: [1, null] }).length === 0);
}

console.log("構造");
{
  const src = readFileSync(join(__dirname, "..", "..", "exam-conductor.ts"), "utf8");
  t("係の cmd の終わりで判定を出す（off なら今まで通り「採点は依頼者」）", src.includes("aixFieldVerdictOfRun(j,") && src.includes('aixFieldVerdictMode() === "off"') && src.includes("流し終えた（採点は依頼者）"));
  t("on の時だけ判定の文を差し替える", /aixFieldVerdictMode\(\) === "on"\) verdict =/.test(src));
}

console.log(`\n${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
