// npx tsx app/lib/__tests__/regex-lost-backslash.test.ts
// 2026-12-24 作業員W1（統括役の頼み「GREETING_SKIP_ACK_DAILY の正規表現で \s と \p{Extended_Pictographic} の \ が抜けている・直して試験を付ける」）:
//   JS の文字列（node -e・テンプレート文字列）を通してコードを書くと「\s」→「s」「\p{..}」→「p{..}」「\d」→「d」「\b」→ 後退の字（U+0008）になる。
//   同じ型を全部で探すと 15ファイル 18行（10/09〜12/11・別々のコミット・直したのは 13ファイル 16行・試験の鎖（W2）の2行は下の名簿で見送り）。直した所の確かめ（作り物の文だけ・LLM・DB なし）と、
//   次から自動で見つかる見張り（app・scripts・chrome-extension の正規表現の字面を読む）をこの1本に置く。
// 2026-12-25 作業員W1（#1725・統括役「見張りに「^ や ) ] ? の後・[ ( 分 の前の s* s+」の形を足して倉庫全体で同じ型を数え、見つけた所を直す」）:
//   組の外の「\s*」「\s+」「\s?」の \ が抜けた形（s が0個以上・空白の無い文は前から当たる＝空白の入った文だけ静かに外れる）を見張りに足して数えると
//   15ファイル 19行 32か所（12/24 の見張りは組の中の [s…] だけを見ていた）。近くで同じ根の「\d」の抜け（20dd-[01]d・(d)(?=丁目)・(?:d|[一二三])）も 3ファイル 3行。
//   直したのは 16ファイル 22行。見送り: 試験の鎖（W2）の compose-gold の2行・わざとの s（exam-handoff の digest.rk の shadow の印）。わざとの s は [s] と書けば見張りは止めない
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative, extname } from "node:path";
import { isAckThanksOnlyText, resolveGreeting } from "../greeting";
import { normalizeFloorPlanColumn } from "../floor-plan-column";
import { addedKindOf, removedKindOf } from "../draft-diff-types";
import { visibleName } from "../promise-drop-watch-server";
import { areaClausesDotTrim } from "../condition-tiers";
import { anchorCover } from "../owner-thinking-book";
import { readRideAsks } from "../osaka-area-profile";
import { customerAsksRentLevel } from "../rent-question";
import { gapTopicOf } from "../aix-gap-topics";
import { readConditionAnswer } from "../condition-answer-read";
import { areaListOf } from "../customer-from-freetext";
import { planPromiseCompletion } from "../promise-calendar";
import { pickAixProperty } from "../sent-image-aix-attribute";
import { detectMaterialClash } from "../material-clash";
import { ownerPurposeFromCode } from "../../../scripts/lib/switch-life";
import { conductorLogHazards } from "../../../scripts/lib/hazard-audit-core";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, info?: unknown) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`, info ?? ""); } };

// ── 1. 了承・お礼だけの見分け（greeting.ts・その日最初の挨拶を省いてよい番と、一晩空いた続きの番の2か所で同じ関数）
t("連投の了承（改行でつながる）は了承・お礼だけ", isAckThanksOnlyText("ありがとうございます\nよろしくお願いします"));
t("空白と絵文字（🙇‍♀️ の ZWJ と ♀）を落として見る", isAckThanksOnlyText("ありがとうございます 🙇‍♀️"));
t("名簿に無い絵文字（👌）も落とす", isAckThanksOnlyText("了解しました👌"));
t("空行と！！の続き", isAckThanksOnlyText("はい！！\n\n承知しました😊"));
t("お礼＋助かります", isAckThanksOnlyText("ありがとうございます、助かります！"));
t("質問が混ざれば了承だけでない", !isAckThanksOnlyText("ありがとうございます\n来週の土曜は空いてますか？"));
t("英字の s を落とさない（前は s・p・E・x… を落としていた）", !isAckThanksOnlyText("sはい"));
t("空は了承だけでない", !isAckThanksOnlyText("") && !isAckThanksOnlyText(null));
{
  type M = { sender: string; text: string; createdAt: string };
  const run = (customer: string[]) => {
    const msgs: M[] = [{ sender: "staff", text: "御見積書お送りさせて頂きます！！", createdAt: "2026-12-20T03:00:00Z" },
      ...customer.map((text, i) => ({ sender: "customer", text, createdAt: `2026-12-22T01:00:${String(i * 10).padStart(2, "0")}Z` }))];
    return resolveGreeting({ customerName: "YUMA", isFirstEverReply: false, alreadyGreetedToday: false, recentMessages: msgs, jstHour: 11,
      now: Date.parse("2026-12-22T02:00:00Z"), isSubstantive: () => false, customerKind: null });
  };
  const a = run(["ありがとうございます", "よろしくお願いします🙇‍♀️"]);
  t("その日最初・連投のお礼だけ → 挨拶は省いてよい（enforce なし・10/09 の決め）", a.kind === "standard" && a.enforce === false && /了承・お礼だけ/.test(a.reason), a);
  const b = run(["この部屋の初期費用はいくらですか？"]);
  t("その日最初・質問 → 挨拶は必ず（10/08 の決め・変わらない）", b.kind === "standard" && b.enforce === true, b);
}

// ── 2. 間取りの欄（floor-plan-column.ts・FLOOR_PLAN_COLUMN_SYMBOLS は本番 all）: 空白の入った「こだわりなし」
t("「特に こだわりなし」は希望なし", normalizeFloorPlanColumn("特に こだわりなし").kind === "no_preference");
t("「なんでも OK」は希望なし", normalizeFloorPlanColumn("なんでも OK").kind === "no_preference");
t("空白なしは前から希望なし", normalizeFloorPlanColumn("特にこだわりなし").kind === "no_preference");

// ── 3. 下書き×送った文の型（draft-diff-types.ts）: 絵文字で終わる問い・答え
t("「〜ますか😊」は問い（足した）", addedKindOf("駐車場は空いていますか😊") === "ask");
t("「〜ますか😊」は問い（消した）", removedKindOf("駐車場は空いていますか😊") === "ask");
t("「〜ます😊」は答え", addedKindOf("駐車場は1台まで停められます😊") === "answer");
t("「〜ません😊」は答え", addedKindOf("ペットは飼えません😊") === "answer");

// ── 4. 朝の約束の見張りの名前（promise-drop-watch-server.ts）: 見えない字だけを落とし、英字と名前の中の空白は残す
t("異体字の選びだけ落とす", visibleName("s︎akura") === "sakura");
t("英字の名前の s・p を落とさない", visibleName("Sophia") === "Sophia");
t("名前の中の空白は残す（LINE の表示名で探せるように）", visibleName("YUMA TEST") === "YUMA TEST");
t("書式の字（LRM・BOM）を落とす", visibleName("‎yuma") === "yuma" && visibleName("﻿") === null);
t("見えない字と空白だけは null", visibleName(" ︎ ") === null);

// ── 5. 条件の段のエリアの節（condition-tiers.ts・CONDITION_TIERS_AREA_DOT_TRIM は本番 all）
t("節の頭・尻の「・」と空白を落とす・英字は残す", JSON.stringify(areaClausesDotTrim(["・北区 ", " 福島区・", "・ ", "・ss"])) === JSON.stringify(["北区", "福島区", "ss"]));

// ── 6. 竹内さんの考えの本（owner-thinking-book.ts）の語の手がかり: 英字（LDK 等）を落とさない（前は「=-—」が範囲になり A〜z を落としていた）
t("英字だけの語も手がかりになる", anchorCover("ABCD", "【決定】ABCD") === 1);
t("間取りの英字が重なる", anchorCover("ペット可のLDK", "【決定】ペット可のLDK") === 1);

// ── 6b. 2026-12-25（#1725）組の外の s* s+ s? と \d の抜け: 空白の入った作り物の文（空白の無い文は前から当たる＝下の各組の後ろ）
{
  const prev = process.env.AREA_PLAN_MORE_FORMS;
  process.env.AREA_PLAN_MORE_FORMS = "on";
  const w = readRideAsks("梅田乗り換えなし 15分前後").words;
  t("乗り換えなしの後ろの「 15分前後」（空白あり）も言い方として覆う（osaka-area-profile）", w[0] === "梅田乗り換えなし 15分前後", w);
  t("（空白なしは前から）", readRideAsks("梅田乗り換えなし15分前後").words[0] === "梅田乗り換えなし15分前後");
  if (prev == null) delete process.env.AREA_PLAN_MORE_FORMS; else process.env.AREA_PLAN_MORE_FORMS = prev;
}
t("相場の問い「〜ないですか ？」（？の前に空白）を問いと読む（rent-question）", customerAsksRentLevel("8万までの家賃で1LDKはないですか ？") && customerAsksRentLevel("8万までの家賃で1LDKはないですか？"));
t("「25 帖でお間違い」（数字と帖の間に空白）も広さの確かめ（aix-gap-topics）", gapTopicOf("25 帖でお間違いないでしょうか")?.key === "room_size");
t("「2部屋のみ」（\\d の抜け・前は「d部屋のみ」だけ）も探した結果（aix-gap-topics）", gapTopicOf("こちらの条件ですと2部屋のみとなります")?.key === "search_result" && gapTopicOf("こちらの条件ですと二部屋のみとなります")?.key === "search_result");
{
  const r = readConditionAnswer("北区\n1LDK\n家賃8万まで\n10年 以内");
  t("「10年 以内」（空白あり）を初期費用10万と読まない（condition-answer-read）", !!r && r.initial_cost_limit == null && r.other_requests === "10年 以内", r);
}
t("「浪速区 、 天王寺区エリア」（読点の前後に空白）も区の並び（customer-from-freetext）", areaListOf(["浪速区 、 天王寺区エリアで探しています"], "天王寺区エリア") === "浪速区・天王寺区");
{
  const row = { id: 3, event_type: "follow_up", notes: "【必ず】初期費用の確認→ご連絡（〇〇タワー大阪）\n約束: 「…」", is_done: false };
  const done = [{ kind: "confirmation_reported" as const, object: "募集状況", checkPattern: "unavailable", propertyNames: ["〇〇タワー 大阪"] }];
  t("物件名の空白の有無は同じ物件（promise-calendar の閉じ方・広げた時）", JSON.stringify(planPromiseCompletion(done, [row], { PROMISE_CALENDAR_CLOSE_WIDE: "on" })) === "[3]");
}
{
  const at = Date.parse("2026-11-20T10:00:00Z"), iso = new Date(at + 30_000).toISOString();
  const r = pickAixProperty("aix:property_check_result", at, [{ aix_type: "property_check_result", property_names: ["テストハイツ 202号室"], sent_at: iso, created_at: iso, generated_text: "テスト ハイツ 202号室のお写真お送りさせて頂きます" }]);
  t("AIX の本文の物件名に空白が入っていても画像を結ぶ（sent-image-aix-attribute）", r?.name === "テストハイツ", r);
}
{
  const system = ["【この番の本質】", "- ★こちらの約束の直後にお客様がお礼・了承だけを言った番は、close_only にせず約束を果たす AIX にする。", "【reply_direction / key_topics】",
    "ルール⑥（感謝・了承への返し方）: 顧客の最新メッセージが感謝・了承のみの場合 → reply_direction を「感謝を1行で受け取る」にする。**aix フィールドは null にする。"].join("\n");
  const user = (sp: string) => [`【前の約束への了承（材料）】前のこちらの約束「確認出来次第ご連絡させて頂きます」／お客様の今の発言:${sp}了承だけ。`, "[スタッフ 11/14 10:00] 確認出来次第ご連絡させて頂きます！", "[顧客 11/14 10:02] ありがとうございます"].join("\n");
  const has = (sp: string) => detectMaterialClash({ system, user: user(sp) }).opposed.some((o) => o.level === "yes" && o.a === "system:この番の本質" && o.b === "system:ルール⑥");
  t("「お客様の今の発言: 了承だけ」（コロンの後に空白＝材料の文の形）も約束の後の番と読む（material-clash）", has(" ") && has(""));
}
{
  const src = ["// 2026-12-01 作業員 Q9（作り物）: 部品", "const a = 1;", "", "", "", "", "", "", "", "", "", "export const on = flag(\"TEST_SW_X\");"].join("\n");
  const o = ownerPurposeFromCode(src, "TEST_SW_X");
  t("ファイルの頭の「作業員 Q9」（空白あり）と日付（\\d の抜け）を読む（scripts/lib/switch-life）", o.owner === "作業員Q9" && o.madeAt === "2026-12-01T00:00:00.000Z", o);
}
t("係の記録の行の尻に空白があっても古い作業ツリーの印を読む（scripts/lib/hazard-audit-core）",
  JSON.stringify(conductorLogHazards("2026-12-25T10:00:00.000Z ⚠ 古い brain-exam（exam-x・印なし） ", "2026-12-25T00:00:00.000Z").oldWorktree) === JSON.stringify(["exam-x"]));

// ── 7. 見張り: 正規表現の字面で \ が抜けた形（app・scripts・chrome-extension・components・lib）
const R = String.raw;
const LIT = new RegExp(R`(?:^|[=(,:;!&|?{}\[+\-*%<>~^]|\breturn|\bcase|\btypeof|\bof|\bin)\s*\/((?![*\/])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^\/\\\n\[])+)\/[dgimsuyv]*`, "g");
const LOST_P = new RegExp(R`(?:^|[^\\\w$])[pP]\{(?:L[ultmo]?|M[nce]?|N[dlo]?|P[cdseifo]?|S[mcko]?|Z[slp]?|C[csfon]?|Extended_Pictographic|Emoji(?:_Presentation|_Modifier(?:_Base)?|_Component)?|RGI_Emoji|Script(?:_Extensions)?=\w+|scx?=\w+|General_Category=\w+|gc=\w+|Alphabetic|White_Space|Han|Hiragana|Katakana|Latin)\}`);
const LOST_U = new RegExp(R`(?:^|[^\\\w$])u\{[0-9A-Fa-f]{4,6}\}`);
const LOST_DW = new RegExp(R`(?:^|[(|^]|\(\?:|\(\?<?[=!])[dw][+*{]`);
const CLASS = new RegExp(R`\[\^?((?:\\.|[^\]\\])*)\]`, "g");
const STR_RE = new RegExp(R`(?:new\s+)?RegExp\(\s*(["'])((?:\\.|(?!\1).)*)\1`, "g");
const SINGLE_BS = new RegExp(R`(?<!\\)\\[sdpwbSDPWB]`);
/** 2026-12-25 #1725: 組の外の s の後に * + ? {（英字の語の中の s は外す・数字の後は数える＝「7s*年」型・わざとの s は [s] と書く）。字面の \x は先に「__」へ */
const LOST_S_QUANT = new RegExp(R`(?<![A-Za-z_$])s[*+?{]`);
/** 2026-12-25 #1725: 組の後の d（[01]d・[0-3]d）と、英字の後でない括弧の頭の d だけの枝（(d)・(?:d|）＝ \d の抜け */
const LOST_D_DIGIT = new RegExp(R`\]d(?![A-Za-z])|(?<![A-Za-z_$])\((?:\?:)?d[)|]`);
/** 組の中の英字が s だけで、記号・空白・全角と並ぶ（[s　]・[・s]・[,s] 等）＝ \s の \ が抜けた見込み */
function bareS(body: string): boolean {
  const b = body.replace(/\\./g, "").replace(/(.)-(.)/g, "");
  return /s/.test(b) && !/[A-Za-rt-z0-9]/.test(b) && /[^A-Za-z0-9]/.test(b);
}
function lostBackslashKinds(line: string): string[] {
  const out = new Set<string>();
  const s = line.trimStart();
  if (s.startsWith("//") || s.startsWith("*") || s.startsWith("/*")) return [];
  if (line.includes("\u0008")) out.add("backspace");
  for (const m of line.matchAll(STR_RE)) if (SINGLE_BS.test(m[2])) out.add("regexp_string_single_bs");
  for (const m of line.matchAll(LIT)) {
    const body = m[1];
    if (LOST_P.test(body)) out.add("lost_p");
    if (LOST_U.test(body)) out.add("lost_u");
    if (LOST_DW.test(body)) out.add("lost_d_w");
    for (const c of body.matchAll(CLASS)) if (bareS(c[1])) { out.add("lost_s_class"); break; }
    // テンプレート文字列の中の「/」を正規表現と読み違えた字面（${…} を含む）は新しい2つの型では数えない（exam-plan の「比べた ${a}/${b}…((d) =>」）
    const plain = body.replace(/\\./g, "__");
    if (!plain.includes("${") && LOST_S_QUANT.test(plain)) out.add("lost_s_quant");
    if (!plain.includes("${") && LOST_D_DIGIT.test(plain)) out.add("lost_d_digit");
  }
  return [...out];
}
// 見張りの自己点検（悪い形を止める・良い形を止めない）
const bad: Array<[string, string]> = [
  ["x.replace(/[s！!。、]|[p{Extended_Pictographic}️‍]/gu, \"\")", "lost_p"],
  ["s.replace(/[s。．.!！]/g, \"\")", "lost_s_class"],
  ["c.replace(/^[・s]+|[・s]+$/g, \"\")", "lost_s_class"],
  ["t.split(/[、,，・/／s()（）.]+/)", "lost_s_class"],
  ["!/d+s*(?:帖|畳|㎡)/.test(n)", "lost_d_w"],
  ["/\u0008TIER_(1|2)\u0008/.test(x)", "backspace"],
  ["new RegExp(\"[\\s。]\")", "regexp_string_single_bs"],
  ["x.replace(/[u{FE0F}]/gu, \"\")", "lost_u"],
  ["x.replace(/s+/g, \"\")", "lost_s_quant"],
  ["m.match(/^s*[)）]?s*(?:の)?/)", "lost_s_quant"],
  ["/[0-9]{1,3}s*分/.test(t)", "lost_s_quant"],
  ["h.match(/作業員s?([A-Z])/)", "lost_s_quant"],
  ["l.match(/（([^）]+)）s*$/)", "lost_s_quant"],
  ["/7s*年(?:以内)?/.test(t)", "lost_s_quant"],
  ["h.match(/20dd-[01]d-[0-3]d/)", "lost_d_digit"],
  ["x.replace(/(d)(?=丁目)/g, f)", "lost_d_digit"],
  ["/(?:d|[一二三])部屋のみ/.test(t)", "lost_d_digit"],
];
for (const [line, kind] of bad) t(`見張りは止める: ${kind}`, lostBackslashKinds(line).includes(kind), lostBackslashKinds(line));
const good = [
  "x.replace(/[\\s！!。、]|[\\p{Extended_Pictographic}\\u{FE0F}]/gu, \"\")",
  "c.replace(/^[・\\s]+|[・\\s]+$/g, \"\")",
  "const v = obj[s.key] ?? [s.index, s.index + 1];",
  "if (d?.kind === \"x\") return [...s].sort();",
  "new RegExp(\"[\\\\s。]\")",
  "// 前は [s！!…] だった（コメントは数えない）",
  "const re = /[sS]/; const re2 = /[\\s\\S]*/;",
  "/https?:\\/\\//.test(u)",
  "/\\s*[)）]?\\s*(?:の)?\\s*/.test(t)",
  "/[sS]+/.test(t) || /class(?:es)?/.test(t) || /days?|items?/.test(t)",
  "/^[s]?(\\d+)\\//.test(rk)",
  "/stage(?:d)?On/.test(t) || /8d/.test(t)",
  "/20\\d\\d-[01]\\d-[0-3]\\d/.test(t) || /(\\d)(?=丁目)/.test(t)",
  "const s = `比べた ${a.length}/${b.length}問）${xs.map((d) => `${d.id} ${String(d.s ?? \"\").replace(/\\s+/g, \" \")}`)}`;",
  "const m = `${a}/${s?.name}/${b}`;",
  "/[0-9]dk|[1-4]ldk/i.test(fp)",
];
for (const line of good) t(`見張りは止めない: ${line.slice(0, 40)}`, lostBackslashKinds(line).length === 0, lostBackslashKinds(line));

// 本物の木を読む。名簿（ALLOW）は持ち主の直し待ち＝消えたら名簿からも外す（残っていても赤にはしない・注意だけ）
const root = join(__dirname, "..", "..", "..");
const SELF = "app/lib/__tests__/regex-lost-backslash.test.ts";
// 2026-12-25 作業員W1（統括役 19時の答え 10）: compose-gold の2つ（lost_s_class・lost_s_quant）は W2 d65d04e8f で直って main に入った＝名簿から外した（戻ったら赤）
const ALLOW: Record<string, string> = {
  // 2026-12-25 作業員W2: exam-conductor-core の lost_s_class は 11936c4cc の残りの作り直し（今の main の上・#1725 の名簿の続き）で直した＝名簿から外した（戻ったら赤）
  "scripts/exam-handoff.ts:lost_s_quant": "わざと（digest.rk の shadow の印 s・app/lib/brain-recheck.ts recheckDigest）",
};
const EXTS = new Set([".ts", ".tsx", ".js", ".cjs", ".mjs"]);
const found: string[] = []; const allowSeen = new Set<string>(); let files = 0;
function walk(d: string) {
  let ents; try { ents = readdirSync(d, { withFileTypes: true }); } catch { return; }
  for (const e of ents) {
    if (e.name === "node_modules" || e.name.startsWith(".")) continue;
    const p = join(d, e.name);
    if (e.isDirectory()) { walk(p); continue; }
    if (!EXTS.has(extname(e.name))) continue;
    const f = relative(root, p).replace(/\\/g, "/");
    if (f === SELF) continue;
    files++;
    readFileSync(p, "utf8").split(/\r?\n/).forEach((ln, i) => {
      for (const k of lostBackslashKinds(ln)) {
        if (ALLOW[`${f}:${k}`]) { allowSeen.add(`${f}:${k}`); continue; }
        found.push(`${f}:${i + 1} ${k}`);
      }
    });
  }
}
for (const d of ["app", "scripts", "chrome-extension", "components", "lib"]) walk(join(root, d));
t(`正規表現の \\ が抜けた形が無い（${files} ファイル）`, found.length === 0, found.slice(0, 20));
for (const k of Object.keys(ALLOW)) if (!allowSeen.has(k)) console.log(`  注意  名簿の ${k} はもう無い（直った）→ ALLOW から外す`);
for (const k of allowSeen) console.log(`  注意  名簿で見送り: ${k}（${ALLOW[k]}）`);

console.log(`\nregex-lost-backslash: ${pass} OK / ${fail} NG`);
assert.equal(fail, 0);
