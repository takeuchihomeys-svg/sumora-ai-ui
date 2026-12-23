// npx tsx app/lib/__tests__/fc-verify-keep-others.test.ts
// 2026-12-24 W1（統括役の頼み・本物の外れ q800 #23218・FC_VERIFY_KEEP_OTHERS 既定 off）: 照合の後に FABRICATED_* でない指摘を残す。
//   文は作り物（本番の文は使わない）。形は q800（RULE_VIOLATION＋FABRICATED_POLICY）と、block が消えた番（NG_PROPERTY_MENTION＋FABRICATED_PROPERTY）。
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { issuesAfterVerify, fcVerifyKeepOthersOn } from "../fc-verify-keep-others";
import { setWriterMarkHook } from "../writer-mark";
import { STAGED_SWITCHES } from "../switch-stage";
import { SWITCH_WRITER_MARK } from "../../../scripts/lib/writer-marks-table";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) pass++; else { fail++; console.error("NG", name); } };
type I = { code: string; severity: "block" | "warning" | "info"; pass: string; evidence?: string };
const codes = (xs: ReadonlyArray<I>) => xs.map((x) => `${x.code}:${x.severity}`).join(",");

// q800 の形: 規則の指摘（rule_check）と作り話の指摘（anomaly_scan）。照合は作り話の指摘を「根拠あり」と見て外す
const rule: I = { code: "RULE_VIOLATION", severity: "warning", pass: "rule_check", evidence: "来月まで空いていればその時にお申込み頂けます。" };
const fabP: I = { code: "FABRICATED_POLICY", severity: "warning", pass: "anomaly_scan", evidence: "お申込みでお部屋を押さえられます" };
const all1 = [rule, fabP], tg1 = [fabP];
t("off: 照合の確認済みだけ（今と同じ＝規則の指摘も消える）", codes(issuesAfterVerify(all1, tg1, [], false)) === "");
t("on: 根拠ありで外れた作り話だけ除き、規則の指摘は残る", codes(issuesAfterVerify(all1, tg1, [], true)) === "RULE_VIOLATION:warning");
t("on: 根拠なしの作り話は残る（順もそのまま）", codes(issuesAfterVerify(all1, tg1, [fabP], true)) === "RULE_VIOLATION:warning,FABRICATED_POLICY:warning");
t("off: 根拠なしの作り話だけ（今と同じ）", codes(issuesAfterVerify(all1, tg1, [fabP], false)) === "FABRICATED_POLICY:warning");

// block が消えた番の形: 物件の禁止の block と作り話の block。作り話が根拠ありでも禁止の block は残る（ok を戻さない）
const ng: I = { code: "NG_PROPERTY_MENTION", severity: "block", pass: "rule_check", evidence: "サンプルハイツ" };
const fabX: I = { code: "FABRICATED_PROPERTY", severity: "block", pass: "anomaly_scan", evidence: "サンプルハイツ 101号室" };
const info: I = { code: "OPENER_UNUSUAL", severity: "info", pass: "rule_check" };
const all2 = [info, ng, fabX];
t("on: 作り話の block が根拠ありで外れても、別の block と info は元の順で残る", codes(issuesAfterVerify(all2, [fabX], [], true)) === "OPENER_UNUSUAL:info,NG_PROPERTY_MENTION:block");
t("off: 全部消える（今と同じ）", issuesAfterVerify(all2, [fabX], [], false).length === 0);
t("on: 照合が失敗（fail-open＝渡した物をそのまま返す）なら全部残る", codes(issuesAfterVerify(all2, [fabX], [fabX], true)) === codes(all2));
t("on: 他の指摘が無い番は off と同じ（作り話が全部根拠ありなら指摘0）", issuesAfterVerify([fabP], [fabP], [], true).length === 0 && issuesAfterVerify([fabP], [fabP], [fabP], true).length === 1);
t("on: 返すのは新しい配列（受けた配列を書き換えない）", (() => { const a = [rule, fabP]; const r = issuesAfterVerify(a, [fabP], [], true); return r !== a && a.length === 2; })());

// 印: on で他の指摘を残した番だけ・off と残す物が無い番には付けない
{
  const seen: Array<[string, number]> = [];
  setWriterMarkHook((k, n) => seen.push([k, n]));
  issuesAfterVerify(all1, tg1, [], false);
  issuesAfterVerify([fabP], [fabP], [], true);
  t("印: off と残す物の無い番は付けない", seen.length === 0);
  issuesAfterVerify(all2, [fabX], [], true);
  t("印: on で残した指摘の数（info も数える）", seen.length === 1 && seen[0][0] === "fc_verify_keep_others" && seen[0][1] === 2);
  setWriterMarkHook(undefined);
}

// スイッチ: 既定 off・env の =on（段の器の外）
t("スイッチ: 既定 off", fcVerifyKeepOthersOn({}) === false && fcVerifyKeepOthersOn({ FC_VERIFY_KEEP_OTHERS: "off" }) === false);
t("スイッチ: env =on", fcVerifyKeepOthersOn({ FC_VERIFY_KEEP_OTHERS: "on" }) === true);
t("名簿: STAGED_SWITCHES に既定 off で1つ", STAGED_SWITCHES.filter((r) => r.name === "FC_VERIFY_KEEP_OTHERS").length === 1 && STAGED_SWITCHES.find((r) => r.name === "FC_VERIFY_KEEP_OTHERS")?.defaultStage.kind === "off");
t("印の表: 書き手の段の印 fc_verify_keep_others", SWITCH_WRITER_MARK.FC_VERIFY_KEEP_OTHERS?.mark === "fc_verify_keep_others" && SWITCH_WRITER_MARK.FC_VERIFY_KEEP_OTHERS?.path === "draft");

// つなぎ: final-check.ts の照合の後は部品の1行だけ（照合には今まで通り作り話の指摘だけを渡す＝LLM の入力は変えない）
{
  const src = readFileSync(join(__dirname, "..", "final-check.ts"), "utf8");
  const calls = src.match(/check1\.issues = issuesAfterVerify\(check1\.issues, fabricatedIssues, confirmed\);/g) ?? [];
  t("つなぎ: 照合の後の置き換えは issuesAfterVerify の1か所", calls.length === 1);
  t("つなぎ: 古い置き換え（check1.issues = confirmed;）は残っていない", !/check1\.issues = confirmed;/.test(src));
  t("つなぎ: 照合に渡すのは作り話の指摘だけのまま", /await verifyFabricatedIssues\(fabricatedIssues, ctx, 7000\)/.test(src));
  const at = src.indexOf("await verifyFabricatedIssues(fabricatedIssues"), next = src.indexOf("issuesAfterVerify(check1.issues", at);
  t("つなぎ: 置き換えは照合のすぐ後（同じ枝の中）", at > 0 && next > at && next - at < 400);
}

console.log(`fc-verify-keep-others ${fail ? "NG" : "ok"} ${pass}${fail ? ` / NG ${fail}` : ""}`);
if (fail) process.exitCode = 1;
