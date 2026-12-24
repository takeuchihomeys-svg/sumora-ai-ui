// npx tsx app/lib/__tests__/regex-lost-backslash.test.ts
// 2026-12-24 作業員W1（統括役の頼み「GREETING_SKIP_ACK_DAILY の正規表現で \s と \p{Extended_Pictographic} の \ が抜けている・直して試験を付ける」）:
//   JS の文字列（node -e・テンプレート文字列）を通してコードを書くと「\s」→「s」「\p{..}」→「p{..}」「\d」→「d」「\b」→ 後退の字（U+0008）になる。
//   同じ型を全部で探すと 15ファイル 18行（10/09〜12/11・別々のコミット・直したのは 13ファイル 16行・試験の鎖（W2）の2行は下の名簿で見送り）。直した所の確かめ（作り物の文だけ・LLM・DB なし）と、
//   次から自動で見つかる見張り（app・scripts・chrome-extension の正規表現の字面を読む）をこの1本に置く。
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative, extname } from "node:path";
import { isAckThanksOnlyText, resolveGreeting } from "../greeting";
import { normalizeFloorPlanColumn } from "../floor-plan-column";
import { addedKindOf, removedKindOf } from "../draft-diff-types";
import { visibleName } from "../promise-drop-watch-server";
import { areaClausesDotTrim } from "../condition-tiers";
import { anchorCover } from "../owner-thinking-book";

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

// ── 7. 見張り: 正規表現の字面で \ が抜けた形（app・scripts・chrome-extension・components・lib）
const R = String.raw;
const LIT = new RegExp(R`(?:^|[=(,:;!&|?{}\[+\-*%<>~^]|\breturn|\bcase|\btypeof|\bof|\bin)\s*\/((?![*\/])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^\/\\\n\[])+)\/[dgimsuyv]*`, "g");
const LOST_P = new RegExp(R`(?:^|[^\\\w$])[pP]\{(?:L[ultmo]?|M[nce]?|N[dlo]?|P[cdseifo]?|S[mcko]?|Z[slp]?|C[csfon]?|Extended_Pictographic|Emoji(?:_Presentation|_Modifier(?:_Base)?|_Component)?|RGI_Emoji|Script(?:_Extensions)?=\w+|scx?=\w+|General_Category=\w+|gc=\w+|Alphabetic|White_Space|Han|Hiragana|Katakana|Latin)\}`);
const LOST_U = new RegExp(R`(?:^|[^\\\w$])u\{[0-9A-Fa-f]{4,6}\}`);
const LOST_DW = new RegExp(R`(?:^|[(|^]|\(\?:|\(\?<?[=!])[dw][+*{]`);
const CLASS = new RegExp(R`\[\^?((?:\\.|[^\]\\])*)\]`, "g");
const STR_RE = new RegExp(R`(?:new\s+)?RegExp\(\s*(["'])((?:\\.|(?!\1).)*)\1`, "g");
const SINGLE_BS = new RegExp(R`(?<!\\)\\[sdpwbSDPWB]`);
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
];
for (const line of good) t(`見張りは止めない: ${line.slice(0, 40)}`, lostBackslashKinds(line).length === 0, lostBackslashKinds(line));

// 本物の木を読む。名簿（ALLOW）は持ち主の直し待ち＝消えたら名簿からも外す（残っていても赤にはしない・注意だけ）
const root = join(__dirname, "..", "..", "..");
const SELF = "app/lib/__tests__/regex-lost-backslash.test.ts";
const ALLOW: Record<string, string> = {
  "scripts/lib/compose-gold.ts:lost_s_class": "試験の鎖（W2）の直し待ち・2026-12-24 報告",
  "scripts/lib/exam-conductor-core.ts:lost_s_class": "試験の鎖（W2）の直し待ち・2026-12-24 報告",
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
