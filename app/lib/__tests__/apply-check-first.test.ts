// 2026-12-13 作業員W3: 申込の前の確かめ（apply-check-first.ts・apply-route-map の分かれ道 apply_check_first）の単体試験。LLM・DB なし。
// 実行: npx tsx app/lib/__tests__/apply-check-first.test.ts（全 PASS で exit 0）
// 文は本番の60日の目読みの番（scripts/audit-apply-check-first.ts）から、お客様の名前・番号を外して写した。
import { applyCheckFirstSignalOf, applyCheckFirstBrainLine, classifyStaffAfterApplyIntent, isApplyIntentForCheck, APPLY_CHECK_FIRST_LINES } from "../apply-check-first";
import { isApplyIntentTurn } from "../apply-info-state"; // 2026-12-15 作業員W1（2b1c1804）
import { ROUTE_BRANCHES, ROUTE_NODES, MAIN_ROUTE, applyRouteBrainTextIfEnabled, withApplyCheckFirst, locateApplyRoute, type ApplyRouteSignals, type RouteBranch } from "../apply-route-map";

let passed = 0, failed = 0;
function t(name: string, cond: unknown) { if (cond) { passed++; console.log(`  ✓ ${name}`); } else { failed++; console.log(`  ✗ ${name}`); } }

const ON = { APPLY_INTENT_CHECK_FIRST: "on" };
const NOW = "2026-12-08T23:42:00Z";
// f2967621 12/07（確かめた・スタッフの最初の番は確かめた結果）: 退去予定・入居の時期は書いていない（ご内覧の時期だけ）・締めは決まり文句
const VACATE_NO_DATE = "ブロッサム十三の2LDKの間取りのお部屋が1月末退去予定で募集にでました！！ こちらのお部屋は1月31日退去予定のため、2月1日以降のご内覧となります！！ お気に召されましたらお申込しお部屋抑えさせて頂きます！！";
// f4ecb148 11/04（申込の案内）: 確かめた結果の文に入居の時期まで書いた
const VACATE_WITH_DATE = "確認させていただきました！！ 蔵の郷 江戸堀 401号室現在募集中となります！！ 11月末退去予定のお部屋となり12月下旬にご入居可能なお部屋となります！！";
// 95019eb8 10/16（申込）: こちらが抑えるのを強く勧めた
const VACATE_PUSH = "物件は退去予定等で新しく募集に出る形となります。 明日明後日土日で不動産業者内覧が重なりますので、前向きにご検討されております場合はお部屋抑えられるのを推奨致します";
// 22b2511e・3db9db75（申込の案内）: 退去予定は前の別の部屋・その後に新しい物件の提案
const NEWER_PROPOSAL = "🌟Alivis浪速東SoL TERRACE 609 新築で家賃管理費込79,000円、かなりオススメ出来るお部屋となります！！";

console.log("形（地図）");
const br: RouteBranch = ROUTE_BRANCHES.apply_check_first;
t("分かれ道は意味・次の一手・戻り方を持つ", !!(br.meaning && br.next.label && br.wayBack.how));
t("合流: 戻り方は本線の申込準備（apply_prep）＝申込の手前の分かれ道が本線に戻る", br.wayBack.to === "apply_prep" && MAIN_ROUTE.includes(br.wayBack.to));
t("出口の AIX は物件確認した（申込へ・フォーマットではない）", br.next.aix.join() === "property_check_result" && !br.next.aix.includes("application_push"));
t("入口の駅（申込準備）より前に置く: 申込準備は本線にあり、その次は申込・審査", ROUTE_NODES.apply_prep.nextNode === "applying");
// 自己点検（悪い入力を止める）: 戻り先が本線に無い／申込以降へ戻る分かれ道は「申込の手前の分かれ道」ではない
const shapeOk = (b: RouteBranch) => !!b.wayBack.to && MAIN_ROUTE.includes(b.wayBack.to) && MAIN_ROUTE.indexOf(b.wayBack.to) <= MAIN_ROUTE.indexOf("apply_prep");
t("自己点検: 今の形は通る", shapeOk(br));
t("自己点検: 戻り先なし（合流しない）は止まる", !shapeOk({ ...br, wayBack: { to: null, how: "x" } }));
t("自己点検: 申込以降へ戻るのは止まる", !shapeOk({ ...br, wayBack: { to: "applying", how: "x" } }));

console.log("線（数えて決めた・推測で決めない）");
t("日数の線は未定（null）＝既定では日数で開かない", APPLY_CHECK_FIRST_LINES.staleDays === null && APPLY_CHECK_FIRST_LINES.moveInLeadDays === null);
const sig = (staff: string[], o: { lastSentAt?: string; moveIn?: string; cust?: string } = {}, env: Record<string, string> = {}) =>
  applyCheckFirstSignalOf({ customerText: o.cust ?? "押さえといて欲しいです！", nowIso: NOW, lastSentAt: o.lastSentAt ?? null, moveInRaw: o.moveIn ?? null, recentStaffTexts: staff }, { env });
t("退去予定で時期を書いていない（f2967621 12/08）→ 開く", sig([VACATE_NO_DATE]).reasons.join() === "move_in_gap");
t("決まり文句の「お申込しお部屋抑えさせて頂きます」は強い勧めに数えない", sig([VACATE_NO_DATE]).vacateOpen === true);
t("入居の時期まで書いた（f4ecb148）→ 開かない", sig([VACATE_WITH_DATE]).reasons.length === 0);
t("抑えるのを推奨した（95019eb8）→ 開かない", sig([VACATE_PUSH]).reasons.length === 0);
t("退去予定は前の部屋・新しい提案が後（22b2511e・3db9db75）→ 開かない", sig([NEWER_PROPOSAL, VACATE_NO_DATE]).reasons.length === 0);
t("退去予定の語が無い → 開かない", sig(["かしこまりました！！ お申込みさせていただきます！！"]).reasons.length === 0);
t("送付から30日でも日数では開かない（線は未定）", sig([], { lastSentAt: "2026-11-08T00:00:00Z" }).reasons.length === 0);
t("日数の線は env で入れた時だけ（試す口）", sig([], { lastSentAt: "2026-11-08T00:00:00Z" }, { APPLY_CHECK_FIRST_STALE_DAYS: "7" }).reasons.join() === "stale");
t("入居の始まりの線も env の時だけ（3bc32fb5: 3月まで）", sig([], { moveIn: "3月中" }).reasons.length === 0 && sig([], { moveIn: "3月中" }, { APPLY_CHECK_FIRST_LEAD_DAYS: "60" }).reasons.join() === "move_in_gap");
t("番手は開く理由にしない（a3cc571e はスタッフが申込の案内）", sig([], { cust: "2番手で申し込みだけお願いしたいです" }).reasons.length === 0);

console.log("申込の意思の網");
t("isApplyIntentTurn の言い方", isApplyIntentForCheck("申し込みしたいです"));
t("押さえといて（f2967621 12/08）", isApplyIntentForCheck("ブロッサム十三押さえといて欲しいです！"));
t("申し込みだけお願い（a3cc571e）", isApplyIntentForCheck("2番手で申し込みだけお願いしたいです"));
t("こっちのマンションにしようと思います（3bc32fb5）", isApplyIntentForCheck("こっちのマンションにしようと思います！"));
t("申込の時期の質問は外す", !isApplyIntentForCheck("いつ頃申し込めばいいですか？"));
// 2026-12-15 作業員W1（竹内さんの決め 2b1c1804 P1）: 見積を送った後の「入居するとなったらどういう手順？」は流れ（申込→審査→契約→入居）を説明して申込に誘う＝申込の意思と読まない
//   （3bc32fb5 12/09 の実物。実送信は説明なしで申込フォーマット＋本人確認書類だったが、竹内さんの決めは説明＋誘い）
for (const q of ["もし入居するとなったらどうのような手順になりますか？", "入居するとなったらどういう手順ですか？", "もし入居するとしたら、どういう流れになりますか？", "申し込むとしたらどういう手順ですか？", "申込から入居までの流れを教えてください"])
  t(`手順・流れの問いは申込の意思にしない（2b1c1804）: ${q}`, !isApplyIntentForCheck(q) && !isApplyIntentTurn(q));
t("手順を聞いても申込の意思を言っている番は意思のまま（申し込みしたいです。手順を教えてください）", isApplyIntentForCheck("申し込みしたいです。手順を教えてください"));

console.log("スタッフの番の種類（監査）");
t("確かめた結果", classifyStaffAfterApplyIntent([{ text: "募集状況確認させていただきましたが、募集サイトから掲載消えておりました", isAix: false }]) === "check_result");
t("申込の案内", classifyStaffAfterApplyIntent([{ text: "かしこまりました！！ 401号室お申し込みさせていただきます！！", isAix: false }]) === "apply_guide");
t("現在まだ募集中＝確かめた結果", classifyStaffAfterApplyIntent([{ text: "204号室現在まだ募集中となります！！", isAix: false }]) === "check_result");

console.log("スイッチ（既定 off＝1文字も変わらない）");
const s: ApplyRouteSignals = { stage: "interested", nowMs: Date.parse(NOW), customerTurnText: "ブロッサム十三押さえといて欲しいです！", recentStaffTexts: [VACATE_NO_DATE] };
const off = applyRouteBrainTextIfEnabled(s, {});
const on = applyRouteBrainTextIfEnabled(s, ON);
t("off: 分かれ道は開かない", off.loc?.branch === null);
t("off: 文は今のまま（同じ入力で信号の欄なしと同じ）", off.text === applyRouteBrainTextIfEnabled({ ...s, recentStaffTexts: [] }, {}).text);
t("on: 申込の前の確かめが開く", on.loc?.branch === "apply_check_first" && on.text.includes("申込の前の確かめ"));
t("on: 申込の意思でない番は開かない", applyRouteBrainTextIfEnabled({ ...s, customerTurnText: "ありがとうございます！" }, ON).loc?.branch === null);
t("on: 申込以降は開かない", applyRouteBrainTextIfEnabled({ ...s, stage: "applying" }, ON).loc?.branch !== "apply_check_first");
t("on: ほかの分かれ道（審査の相談）が開いていれば上書きしない", withApplyCheckFirst({ ...locateApplyRoute(s), branch: "screening_concern" }, s, ON).branch === "screening_concern");
t("材料の1行: off は空", applyCheckFirstBrainLine(sig([VACATE_NO_DATE]), {}) === "");
t("材料の1行: on は決めの id と確かめる順", /a2b2056b/.test(applyCheckFirstBrainLine(sig([VACATE_NO_DATE]), ON)));

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
