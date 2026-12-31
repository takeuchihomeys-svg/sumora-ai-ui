// ブレインのプロンプトの「約束へ寄せる古い行」を AIX_CATALOG_DECIDED（＋DOC_FACT_AIX）で今の決めに読み替える所の単体テスト
//   （app/lib/aix-catalog-decided.ts の後半・procedure-question.ts の確認した系の材料の文・brain-core の呼び出し5つ・台帳 #1943・LLM も DB も使わない）
// 実行: npx tsx app/lib/__tests__/aix-catalog-decided-system.test.ts（全 PASS で exit 0）
// 見る物:
//   ⓪ 試験の行の文は 12/28 の本番の行と同じ（md5）
//   ① off は同じ物（同じ配列・同じ文字列）＝プロンプトもキャッシュの頭（brainSysKeyFull）も1字も変わらない・on から off に戻しても残らない・brain-core の呼び出しは大きな関数の外の5つだけ
//   ② 本番の6行: 鍵の合う行・決めた所だけ変わる（DOC_FACT_AIX の有無で変わる行が違う）・今の決めの部分は残る・古い文は消える
//   ③ 静的な文: 探す文はちょうど1回・on で全部当たる・書き換えの行に元の決めの KB の id・「資料にあれば返信」の型が残らない
//   ④ 悪い入力で止まる（探す文が無い・2回ある・空の置き換え・kb に無い id・今の決めの部分まで消す・スイッチを見ない偽物が off で変える）
//   ⑤ 確認した系の材料の文（ペット・駐車場）: off は直す前と同じ・on＋DOC_FACT_AIX は値にかかわらず 物件について・on だけは資料に無い時の道が営業時間で変わる
//   ⑥ KB の id は8字・退役していない・確認済みの決まり e3e50887 の直後の1行（元の行は消さない）
process.env.NEXT_PUBLIC_SUPABASE_URL ||= "https://example.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||= "dummy-anon-key";
process.env.ANTHROPIC_API_KEY ||= "dummy-anthropic-key";
delete process.env.AIX_CATALOG_DECIDED; // 既定（off）から始める
delete process.env.DOC_FACT_AIX;

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, detail = "") => { if (cond) pass++; else { fail++; console.error(`✗ ${name}${detail ? `\n   ${detail}` : ""}`); } };
const md5 = (s: string) => createHash("md5").update(s, "utf8").digest("hex");
const ID8 = /\b[0-9a-f]{8}\b/g;
const ON_BOTH = { AIX_CATALOG_DECIDED: "on", DOC_FACT_AIX: "on" };
const ON_ONLY = { AIX_CATALOG_DECIDED: "on", DOC_FACT_AIX: "off" };
const OFF_ENVS: Record<string, string>[] = [{}, { AIX_CATALOG_DECIDED: "off" }, { AIX_CATALOG_DECIDED: "off", DOC_FACT_AIX: "on" }];
/** aix-catalog-decided.test.ts の RETIRED_KB と同じ（竹内さんの決めで退役した行・12/28 まで） */
const RETIRED_KB = ["95a09d19", "79d3d6ca", "187445ce", "3b455d67", "9c749549", "7e13c776", "76212115", "2845c395", "a0c5ecf0", "789c161c", "0796cefa",
  "f6304045", "4b744a33", "87456221", "028554fd", "aa5280ce", "1f100556", "d61ca4e9", "e4f08880", "89c7f282",
  "5e4800fe", "7efb178b", "8d571448", "938a9094", "5aa28356"];

async function main() {
  const d = await import("../aix-catalog-decided");
  const core = await import("../brain-core");
  const pq = await import("../procedure-question");
  const { withRelativeDatesRule } = await import("../relative-dates");
  const K = d.RULE_KEY;
  type Row = { rule_key: string; action_type: string | null; rule_text: string };

  // ── ⓪ 12/28 の本番の6行（ai_prompt_rules・is_active。オペレーターの決まりの文＝お客様の文は無い）。md5 は本番の md5(rule_text) ──
  const REAL: Row[] = [
    { rule_key: K.feedbackMaterial, action_type: null, rule_text: "駐車場・設備・礼金・敷金・保証会社・退去予定日など物件のことを聞かれたら、送った物件の資料に書いてある事はそのまま返信で答える（フリーレントだけは資料から読まない＝スタッフが AIX で入れた記録がある物件だけ）。資料に無い物件固有の事と空き状況は憶測で答えず「確認させて頂きます！！確認出来次第ご連絡させて頂きます！！」の確認の約束にする（確認した結果は AIX で送る）。ただし確認の約束にするのはお客様が聞いた物件固有の事だけ。一般的な事（虫・換気・広さの目安・内覧の所要時間 等）と会社の事実で答えられる事は確認にせず答える。聞かれていない事の確認は約束しない。" },
    { rule_key: K.boundaryCheckResult, action_type: "property_check_result", rule_text: "【線引き】特定の物件の駐車場・ペット・設備・入居日・契約条件の質問は、物件の資料に書いてあれば返信で資料の文字のまま答えてよい。資料に無い事は確認の約束をし、結果は AIX【確認した（条件・交渉）】で送る（物件確認した＝空き・募集状況とは別）。物件を指さない条件の追加（「ペット可で」「駐車場も」）は確認ではなく、その条件でのピックアップの約束。" },
    { rule_key: K.boundaryMoveInReply, action_type: "generate_reply", rule_text: "# 📋 入居時期まわりの線引き\n## ✅ 通常返信AI で OK：\n- 「ご入居希望時期はいつですか？」と顧客に聞く\n- 審査・入居までの期間と流れ（会社の事実）の説明\n- 送った資料に書いてある入居可能時期をそのまま伝える\n## ❌ 通常返信AI では NG：\n- 資料に無い入居可能日・退去日を告げる・推測する\n- 資料に無い「〇月〇日に入居できますか？」に答える\n**→ 資料に無い物は確認の約束にし、確認の結果は AIX【確認した】／【物件確認した】で送る**" },
    { rule_key: K.boundaryMoveInAix, action_type: "condition_hearing", rule_text: "【線引き】入居の時期を聞くのは返信でよい。入居できる日・退去予定日は、資料に書いてあれば返信で資料のまま答える（退去予定なら「〇月〇日退去予定のため、〇月〇日以降にご内覧可能です！！」）。資料に無い時だけ確認の約束をし、結果は AIX【確認した（条件・交渉）】の「入居日について」「退去予定日について」で送る。" },
    { rule_key: K.boundaryGuarantorAix, action_type: "property_check_result", rule_text: "【線引き】物件の保証会社（会社名・保証料）を聞かれたら、資料に書いてあれば返信で資料のまま答える。資料に無く管理会社に確認した物は AIX【確認した（条件・交渉）】の「保証会社について（審査面）」、保証会社の種類・審査の通りやすさは AIX【保証会社について】。物件確認した（募集状況）では送らない。" },
    { rule_key: K.boundaryGuarantorReply, action_type: "generate_reply", rule_text: "物件ごとの保証会社（会社名・保証料・審査の基準）を聞かれたら、送った物件の資料に書いてある事は返信の本文で答える。資料に無い時はスタッフが管理会社に確認し、AIX「確認した（条件・交渉）」で報告する（「物件確認した」ではない）。" },
  ];
  const MD5_1228: Record<string, string> = {
    [K.feedbackMaterial]: "6069e7ceb8a33dea52d9f9c88e7e7af9", [K.boundaryCheckResult]: "8fb68fb1b6a5a48900e250e98cc62ddd",
    [K.boundaryMoveInReply]: "1270a60775c0afb363c2b89381837809", [K.boundaryMoveInAix]: "9a3a14acaefb43def184d1aafd024c7b",
    [K.boundaryGuarantorAix]: "a0683b3517e7999d21eddf1301d4c405", [K.boundaryGuarantorReply]: "6656a6ba8d152e9d82e143b7af03be57",
  };
  for (const r of REAL) ok(`⓪ 試験の行は 12/28 の本番の文と同じ: ${r.rule_key.slice(0, 18)}`, md5(r.rule_text) === MD5_1228[r.rule_key]);
  ok("⓪ 表の鍵は6つ・どれも試験の行にある", Object.values(K).length === 6 && Object.values(K).every((k) => REAL.some((r) => r.rule_key === k)));
  ok("⓪ 書き換えの鍵はどれも RULE_KEY", d.RULE_FIXES.every((f) => (Object.values(K) as string[]).includes(f.key)));

  const OTHER: Row = { rule_key: "BOUNDARY-ffffffff-0000-0000-0000-000000000000-1-aix", action_type: "property_check_result", rule_text: "【線引き】表に無い行（資料に書いてあれば返信で資料のまま答える。）" };
  const NOKEY = { rule_text: "来阪という語は使わない", priority: 10 } as unknown as Row;
  const rows: Row[] = [...REAL, OTHER, NOKEY];
  const S = core.STATIC_BRAIN_SYSTEM;
  const E3: { id: string; content: string; importance: number } = { id: "e3e50887-0000-4000-8000-000000000000", content: "（e3e50887 の本文の代わり）", importance: 10 };
  const P1 = { id: "68212af7-0000-4000-8000-000000000000", content: "（ほかの決まり1）", importance: 10 };
  const P2 = { id: "4db514d5-0000-4000-8000-000000000000", content: "（ほかの決まり2）", importance: 10 };
  const prs = [P1, E3, P2];

  // ── ① off は同じ物 ──
  for (const e of OFF_ENVS) {
    const tag = JSON.stringify(e);
    ok(`① off ${tag}: decidedRuleRows は同じ配列`, d.decidedRuleRows(rows, e) === rows);
    ok(`① off ${tag}: decidedPrinciples は同じ配列`, d.decidedPrinciples(prs, e) === prs);
    ok(`① off ${tag}: decidedStaticSystem は同じ文字列`, d.decidedStaticSystem(S, e) === S);
    ok(`① off ${tag}: どの書き換えも当たらない`, d.applyTextFixes(S, "static", d.STATIC_FIXES, e).applied === 0 && REAL.every((r) => d.applyTextFixes(r.rule_text, r.rule_key, d.RULE_FIXES, e).applied === 0));
    ok(`① off ${tag}: 確認した系の行と見出しの一言は出さない（null＝今の文）`, d.decidedConfirmTopicHeadAdd([{ topic: "pet", route: "confirm", lines: [], why: "x" }], e) === null
      && (["material", "confirm"] as const).every((route) => ["pet", "parking", "move_in"].every((topic) => d.decidedConfirmTopicLine({ topic, route, lines: ["a"], why: "w" }, "L", Date.parse("2026-12-28T01:00:00Z"), e) === null)));
    ok(`① off ${tag}: 資料の値を答えにしない（今まで通り）`, ["可", "相談", "有", "空きあり"].every((v) => d.decidedTopicMaterial(v, e) === false));
  }
  {
    const inputs = {
      promptRules: [{ rule_text: REAL[0].rule_text, priority: 8 }, { rule_text: "来阪という語は使わない", priority: 10 }],
      knowledgePrinciples: [{ content: E3.content, importance: 10 }],
      boundaryPromptRules: REAL.slice(1).map((r) => ({ rule_key: r.rule_key, action_type: r.action_type, rule_text: r.rule_text })),
      boundaryTriggerRules: [], actionWinRates: [],
    };
    const bOff = core.buildBrainSystemBlocks(inputs);
    ok("① off: system[0] は STATIC_BRAIN_SYSTEM（＋相対日付）のまま＝キャッシュの頭が同じ", bOff.blocks[0].text === withRelativeDatesRule(S) && bOff.staticText === bOff.blocks[0].text);
    const keyOff = core.brainSysKeyFull(bOff), baseOff = JSON.stringify(core.brainRequestBase(bOff));
    Object.assign(process.env, ON_BOTH);
    const bOn = core.buildBrainSystemBlocks(inputs);
    delete process.env.AIX_CATALOG_DECIDED; delete process.env.DOC_FACT_AIX;
    const bOff2 = core.buildBrainSystemBlocks(inputs);
    ok("① on は system[0] が変わる（鍵も変わる）", bOn.blocks[0].text !== bOff.blocks[0].text && core.brainSysKeyFull(bOn) !== keyOff);
    ok("① on でも buildBrainSystemBlocks は system[1]（DB の行）を変えない（行の読み替えは loadBrainSystemInputs の中）", bOn.dynamicText === bOff.dynamicText);
    ok("① on から off に戻すと鍵もリクエストの頭も元と同じ（状態が残らない）", core.brainSysKeyFull(bOff2) === keyOff && JSON.stringify(core.brainRequestBase(bOff2)) === baseOff);
    // 統括役 12/28 04時台の条件: off で同じ文字列の確かめ（md5）を3通り（未設定・=off・=off＋DOC_FACT_AIX=on）で残す。比べる頭は配線の前の組み立て（withRelativeDatesRule(STATIC_BRAIN_SYSTEM)）
    const headMd5 = md5(withRelativeDatesRule(S)), keyMd5 = md5(keyOff), baseMd5 = md5(baseOff);
    for (const e of OFF_ENVS) {
      Object.assign(process.env, e);
      const b = core.buildBrainSystemBlocks(inputs);
      delete process.env.AIX_CATALOG_DECIDED; delete process.env.DOC_FACT_AIX;
      ok(`① off ${JSON.stringify(e)}: md5 が配線の前と同じ（system[0]・staticText・キャッシュの鍵・リクエストの頭）`,
        md5(b.blocks[0].text) === headMd5 && md5(b.staticText) === headMd5 && md5(core.brainSysKeyFull(b)) === keyMd5 && md5(JSON.stringify(core.brainRequestBase(b))) === baseMd5);
    }
  }
  {
    // 統括役 12/28 04時台の条件: 静的な文・DB の行・決まりの書き換えは env（スイッチの段）と文だけで決まる＝時刻や会話の中身で変えない（キャッシュの頭が番ごとに揺れない）。18時の分かれは確認した系の1行（動く側）だけ
    const realNow = Date.now;
    const at = (iso: string, f: () => unknown) => { Date.now = () => Date.parse(iso); try { return JSON.stringify(f()); } finally { Date.now = realNow; } };
    for (const e of [ON_BOTH, ON_ONLY]) {
      const f = () => [d.decidedStaticSystem(S, e), d.decidedRuleRows(rows, e), d.decidedPrinciples(prs, e)];
      ok(`① on ${JSON.stringify(e)}: 静的な文・行・決まりの書き換えは時刻で変わらない（JST 10時と20時で同じ）`, at("2026-12-28T01:00:00Z", f) === at("2026-12-28T11:00:00Z", f));
    }
    const dsrc = readFileSync(join(__dirname, "..", "aix-catalog-decided.ts"), "utf8");
    const body = (name: string) => { const i = dsrc.search(new RegExp(`(^|\\n)(export )?function ${name}[<(]`)); if (i < 0) return ""; const m = /\r?\n\}\r?\n/.exec(dsrc.slice(i)); return m ? dsrc.slice(i, i + m.index) : ""; };
    const PURE = ["decidedStaticSystem", "decidedRuleRows", "decidedPrinciples", "applyTextFixes", "decidedDocFactOn", "needsMet"];
    const CLOCK = /\bDate\b|mgmtOpenAt|nowMs/;
    ok("① 静的な文・行・決まりを書き換える関数は時刻を読まない（Date・mgmtOpenAt・nowMs を使わない）", PURE.every((n) => body(n).length > 0 && !CLOCK.test(body(n))), PURE.filter((n) => !body(n) || CLOCK.test(body(n))).join(","));
    ok("① 18時の分かれ（mgmtOpenAt）は確認した系の1行（decidedConfirmTopicLine）だけで使う", [...dsrc.matchAll(/mgmtOpenAt\(/g)].length === 2 && body("decidedConfirmTopicLine").includes("mgmtOpenAt("));
    // 悪い入力（自己点検が効く）: 時刻を読む関数を渡すと拾う
    ok("① 自己点検: 時刻を読む関数（decidedConfirmTopicLine）は拾う", CLOCK.test(body("decidedConfirmTopicLine")) && CLOCK.test(body("mgmtOpenAt")));
  }
  {
    // brain-core の呼び出しは5つ（loadBrainSystemInputs の返り値の3か所＋buildBrainSystemBlocks の静的な文の2か所）・どれも大きな関数（analyzeConversationCore）の外
    const src = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8");
    const from = src.indexOf("export async function loadBrainSystemInputs("), to = src.indexOf("export function brainRequestBase("), coreAt = src.indexOf("async function analyzeConversationCore(");
    const calls = [...src.matchAll(/\bdecided(RuleRows|Principles|StaticSystem)\(/g)];
    const n = (w: string) => calls.filter((m) => m[1] === w).length;
    ok("① brain-core: 呼び出しは 行2・決まり1・静的な文2 の5つ", calls.length === 5 && n("RuleRows") === 2 && n("Principles") === 1 && n("StaticSystem") === 2, calls.map((m) => m[1]).join(","));
    ok("① brain-core: 呼び出しはどれも loadBrainSystemInputs〜buildBrainSystemBlocks の中（analyzeConversationCore の外）", from > 0 && to > from && coreAt > to && calls.every((m) => (m.index ?? 0) > from && (m.index ?? 0) < to));
    ok("① brain-core: 決まりの select に id（目印だけ・渡す文は content・importance）", src.includes(`.select("id, title, content, importance")`) && /\.map\(\(k\) => \(\{ content: k\.content, importance: k\.importance \}\)\)/.test(src));
  }

  // ── ② 本番の6行 ──
  const both = d.decidedRuleRows(rows, ON_BOTH), only = d.decidedRuleRows(rows, ON_ONLY);
  ok("② on: 行の数は同じ（線引きを落とさない＝boundaryText が空になって全部 AIX に倒れない）", both.length === rows.length && only.length === rows.length);
  ok("② on: 表に無い鍵の行・鍵の無い行は同じ物", both[6] === rows[6] && both[7] === rows[7] && only[6] === rows[6] && only[7] === rows[7]);
  ok("② on＋DOC_FACT_AIX: 6行とも変わる", REAL.every((_, i) => both[i].rule_text !== rows[i].rule_text));
  {
    const changed = REAL.map((r, i) => (only[i] !== rows[i] ? r.rule_key : "")).filter(Boolean).sort().join(",");
    const expect = [K.feedbackMaterial, K.boundaryCheckResult, K.boundaryGuarantorAix, K.boundaryGuarantorReply].sort().join(",");
    ok("② on だけ（DOC_FACT_AIX off）: 変わるのは約束の4行（絶対ルール・物件確認した・保証会社2行）・入居の2行は同じ物", changed === expect && only[2] === rows[2] && only[3] === rows[3], changed);
  }
  ok("② on＋DOC_FACT_AIX: 書き換えは10か所とも当たる・当たらない探す文は0", REAL.reduce((a, r) => a + d.applyTextFixes(r.rule_text, r.rule_key, d.RULE_FIXES, ON_BOTH).applied, 0) === d.RULE_FIXES.length
    && REAL.every((r) => d.applyTextFixes(r.rule_text, r.rule_key, d.RULE_FIXES, ON_BOTH).missed.length === 0));
  ok("② on だけ: 当たるのは約束の書き換え（needs decided）だけ", REAL.reduce((a, r) => a + d.applyTextFixes(r.rule_text, r.rule_key, d.RULE_FIXES, ON_ONLY).applied, 0) === d.RULE_FIXES.filter((f) => f.needs === "decided").length);
  const KEEP: Array<[string, string[]]> = [
    [K.feedbackMaterial, ["フリーレントだけは資料から読まない", "空き状況は憶測で答えず", "一般的な事（虫・換気・広さの目安・内覧の所要時間 等）と会社の事実で答えられる事は確認にせず答える", "聞かれていない事の確認は約束しない"]],
    [K.boundaryCheckResult, ["物件を指さない条件の追加（「ペット可で」「駐車場も」）は確認ではなく、その条件でのピックアップの約束", "入居日（退去予定・清掃中・資料から入居日が分からない時）は確認の約束をし"]], // 2026-12-31 作業員W1（#2168）: 2331d3a4→7b576a28 の字の付け替え
    [K.boundaryMoveInReply, ["「ご入居希望時期はいつですか？」と顧客に聞く", "資料に無い入居可能日・退去日を告げる・推測する", "資料に無い物は確認の約束にし"]],
    [K.boundaryMoveInAix, ["入居の時期を聞くのは返信でよい", "資料に無い時だけ確認の約束をし"]],
    [K.boundaryGuarantorAix, ["物件確認した（募集状況）では送らない"]],
    [K.boundaryGuarantorReply, ["（「物件確認した」ではない）"]],
  ];
  const keepsCurrent = (rs: Row[]) => KEEP.every(([k, ps]) => { const r = rs.find((x) => x.rule_key === k); return !!r && ps.every((p) => r.rule_text.includes(p)); });
  ok("② on: 今の決めの部分（フリーレント・一般的な事・物件を指さない条件・入居日の約束・物件確認した では送らない）は残る", keepsCurrent(both) && keepsCurrent(only));
  const GONE: Array<[string, string]> = [
    [K.feedbackMaterial, "送った物件の資料に書いてある事はそのまま返信で答える"],
    [K.boundaryCheckResult, "物件の資料に書いてあれば返信で資料の文字のまま答えてよい"],
    [K.boundaryCheckResult, "資料に無い事は確認の約束をし、結果は AIX【確認した（条件・交渉）】で送る（物件確認した＝空き・募集状況とは別）。"],
    [K.boundaryMoveInReply, "- 送った資料に書いてある入居可能時期をそのまま伝える"],
    [K.boundaryMoveInAix, "資料に書いてあれば返信で資料のまま答える（退去予定なら"],
    [K.boundaryGuarantorAix, "資料に書いてあれば返信で資料のまま答える。"],
    [K.boundaryGuarantorReply, "送った物件の資料に書いてある事は返信の本文で答える。"],
  ];
  for (const [k, g] of GONE) ok(`② on＋DOC_FACT_AIX: 古い文（off の行にある）は消える: ${g.slice(0, 20)}`, rows.find((r) => r.rule_key === k)!.rule_text.includes(g) && !both.find((r) => r.rule_key === k)!.rule_text.includes(g));
  ok("② on＋DOC_FACT_AIX: 6行に「資料にあれば返信」の型が残らない（off の6行は拾う＝自己点検が効く）",
    REAL.every((_, i) => !d.OLD_MATERIAL_REPLY_RE.test(both[i].rule_text)) && REAL.filter((r) => d.OLD_MATERIAL_REPLY_RE.test(r.rule_text)).length >= 5,
    both.filter((r, i) => i < 6 && d.OLD_MATERIAL_REPLY_RE.test(r.rule_text)).map((r) => r.rule_key.slice(0, 18)).join(","));
  ok("② on: 資料に無い条件を約束にする型が残らない（off の行は拾う）", REAL.some((r) => d.OLD_NO_MATERIAL_PROMISE_RE.test(r.rule_text))
    && [...both, ...only].slice(0, 6).every((r) => !d.OLD_NO_MATERIAL_PROMISE_RE.test(r.rule_text)) && only.slice(0, 6).every((r) => !d.OLD_NO_MATERIAL_PROMISE_RE.test(r.rule_text)));
  ok("② on: 約束を挟まない線と18時以降の明日確認が入る（絶対ルール）", /確認の約束を挟まず/.test(only[0].rule_text) && only[0].rule_text.includes("本日管理会社営業時間外の為明日確認させて頂きます"));
  ok("② on: 入れ物の型（rule_key・action_type）は変えない", both.slice(0, 6).every((r, i) => r.rule_key === rows[i].rule_key && r.action_type === rows[i].action_type));
  for (const f of d.RULE_FIXES) {
    const row = both.find((r) => r.rule_key === f.key)!;
    ok(`② on: 書き換えた行に元の決めの KB の id がある: ${f.key.slice(0, 18)} ${f.find.slice(0, 10)}`, f.kb.every((id) => row.rule_text.includes(id)), f.kb.filter((id) => !row.rule_text.includes(id)).join(","));
  }

  // ── ③ 静的な文 ──
  for (const f of d.STATIC_FIXES) ok(`③ 静的な文: 探す文はちょうど1回: ${f.find.slice(0, 16)}`, S.split(f.find).length === 2);
  const sb = d.applyTextFixes(S, "static", d.STATIC_FIXES, ON_BOTH), so = d.applyTextFixes(S, "static", d.STATIC_FIXES, ON_ONLY);
  ok("③ on＋DOC_FACT_AIX: 全部当たる", sb.applied === d.STATIC_FIXES.length && sb.missed.length === 0, `${sb.applied}/${d.STATIC_FIXES.length} ${sb.missed.join(" / ").slice(0, 80)}`);
  ok("③ on だけ: 当たるのは約束の書き換え（needs decided）だけ", so.applied === d.STATIC_FIXES.filter((f) => f.needs === "decided").length && so.missed.length === 0);
  ok("③ decidedStaticSystem は applyTextFixes と同じ文", d.decidedStaticSystem(S, ON_BOTH) === sb.text && d.decidedStaticSystem(S, ON_ONLY) === so.text);
  for (const f of d.STATIC_FIXES) {
    const ins = f.replace ?? f.add ?? "";
    ok(`③ on: 書き換えの文がちょうど1回入る: ${f.find.slice(0, 14)}`, sb.text.split(ins).length === 2);
    if (f.replace !== undefined) ok(`③ on: 置き換えた元の文は消える: ${f.find.slice(0, 14)}`, !sb.text.includes(f.find));
    else ok(`③ on: 足した文は元の文の直後: ${f.find.slice(0, 14)}`, sb.text.includes(`${f.find}${f.add}`));
    const line = sb.text.split("\n").find((l) => l.includes(ins)) ?? "";
    ok(`③ on: 書き換えた行に元の決めの KB の id がある: ${f.find.slice(0, 14)}`, f.kb.every((id) => line.includes(id)), f.kb.filter((id) => !line.includes(id)).join(","));
  }
  {
    // 「資料にあれば返信」の型: off の静的な文は拾う（空振りしていない）・on＋DOC_FACT_AIX は P0 の★基本（例外を後ろに足す）と gap の欄の説明（材料の足りなさの印で道ではない）だけ
    const EXEMPT = [/^- ★基本（P0・/, /^\{"our_send_uptake"/];
    const old = (t: string) => t.split("\n").filter((l) => d.OLD_MATERIAL_REPLY_RE.test(l) && !EXEMPT.some((r) => r.test(l)));
    ok("③ off の静的な文には古い型がある（自己点検が空振りしていない）", old(S).length >= 2, String(old(S).length));
    ok("③ on＋DOC_FACT_AIX: 静的な文に「資料にあれば返信」の型が残らない（P0 の★基本・gap の欄は除く）", old(sb.text).length === 0, old(sb.text).map((l) => l.slice(0, 30)).join(" / "));
    ok("③ on＋DOC_FACT_AIX: P0 の★基本は消さず例外を後ろに足す", sb.text.includes("逆に資料・会社の事実・一般的な事で答えられる事は確認にせず返信で答える。（ただし送った物件の資料に書いてある事実は返信にせず"));
    ok("③ on: 保証会社の受付だけの文（資料に無い時・off にはある）は消える", S.includes("本文は「保証会社確認させて頂きます」の受付だけ・会社名や通りやすさを書かない") && !so.text.includes("本文は「保証会社確認させて頂きます」の受付だけ・会社名や通りやすさを書かない"));
  }

  // ── ④ 悪い入力で止まる ──
  {
    const fx = (find: string, replace: string) => [{ key: "k", find, replace, needs: "decided" as const, kb: ["0a644df5"] }];
    const r1 = d.applyTextFixes("あいう", "k", fx("zzz", "y（0a644df5）"), ON_BOTH);
    ok("④ 探す文が無い→当てない・当たらなかった探す文に出る", r1.applied === 0 && r1.text === "あいう" && r1.missed.length === 1);
    const r2 = d.applyTextFixes("x。x。", "k", fx("x。", "y（0a644df5）"), ON_BOTH);
    ok("④ 探す文が2回ある→当てない（どちらか分からない）", r2.applied === 0 && r2.text === "x。x。" && r2.missed.length === 1);
    const r3 = d.applyTextFixes("x。", "ほかの鍵", fx("x。", "y（0a644df5）"), ON_BOTH);
    ok("④ 鍵が違う行には当てない", r3.applied === 0 && r3.text === "x。" && r3.missed.length === 0);
    const r4 = d.applyTextFixes("a$&b", "k", fx("a$&b", "置換$&記号（0a644df5）"), ON_BOTH);
    ok("④ 置き換えの文の $ は文字のまま（replace の特別な記号にしない）", r4.text === "置換$&記号（0a644df5）");
    const wellFormed = (f: { replace?: string; add?: string; kb: readonly string[] }) => {
      const ins = f.replace ?? f.add ?? "";
      return ins.trim().length > 0 && f.kb.length > 0 && (ins.match(ID8) ?? []).every((id) => f.kb.includes(id));
    };
    ok("④ 表の書き換えは形が良い（文が空でない・文の中の id は kb にある）", [...d.RULE_FIXES, ...d.STATIC_FIXES].every(wellFormed),
      [...d.RULE_FIXES, ...d.STATIC_FIXES].filter((f) => !wellFormed(f)).map((f) => f.find.slice(0, 12)).join(" / "));
    ok("④ 空の置き換えは形の点検が止める", !wellFormed({ replace: "", kb: ["0a644df5"] }));
    ok("④ kb に無い id を書いた置き換えは形の点検が止める", !wellFormed({ replace: "…（竹内さん 12345678）", kb: ["0a644df5"] }));
    const bad = { key: K.feedbackMaterial, find: "（フリーレントだけは資料から読まない＝スタッフが AIX で入れた記録がある物件だけ）", replace: "", needs: "decided" as const, kb: ["0a644df5"] };
    const cut = d.applyTextFixes(REAL[0].rule_text, REAL[0].rule_key, [...d.RULE_FIXES, bad], ON_BOTH);
    ok("④ 今の決めの部分（フリーレント）まで消す書き換えは「残る」の点検が止める", cut.applied === d.RULE_FIXES.filter((f) => f.key === K.feedbackMaterial).length + 1
      && !keepsCurrent([{ ...REAL[0], rule_text: cut.text }, ...both.slice(1, 6)]));
    const offSame = (fn: (t: string, e: Record<string, string>) => string) => OFF_ENVS.every((e) => fn(S, e) === S);
    ok("④ off の点検: 本物は off で同じ文字列", offSame(d.decidedStaticSystem));
    ok("④ スイッチを見ない偽物（off でも書き換える）は off の点検が止める", !offSame((t) => d.applyTextFixes(t, "static", d.STATIC_FIXES, ON_BOTH).text));
  }

  // ── ⑤ 確認した系の材料の文（ペット・駐車場） ──
  {
    const target = { name: "テスト荘", roomNo: "101" };
    const T10 = Date.parse("2026-12-28T01:00:00Z"), T20 = Date.parse("2026-12-28T11:00:00Z"); // JST 10:00・20:00
    ok("⑤ 営業時間の線（JST 9〜18時）", !d.mgmtOpenAt(Date.parse("2026-12-27T23:59:00Z")) && d.mgmtOpenAt(Date.parse("2026-12-28T00:00:00Z")) && d.mgmtOpenAt(Date.parse("2026-12-28T08:59:00Z")) && !d.mgmtOpenAt(Date.parse("2026-12-28T09:00:00Z")));
    // 直す前（HEAD 0fafc32d6 の procedure-question）の出力を写した物（topic・資料の行・道・なぜ）
    const OFF_ROUTES: Array<[string, string, string, string]> = [
      ["pet", "ペット: 可", "confirm", "ペットは可・相談（種類・頭数・条件は確認が要る）"], ["pet", "ペット: 相談", "confirm", "ペットは可・相談（種類・頭数・条件は確認が要る）"],
      ["pet", "ペット: 不可", "material", "資料にペット不可の記載"], ["pet", "", "confirm", "資料にペットの記載なし"], ["pet", "ペット: 要確認", "confirm", "ペットは可・相談（種類・頭数・条件は確認が要る）"],
      ["parking", "駐車場: 有", "confirm", "駐車場は空きの確認が要る"], ["parking", "駐車場: 空きあり", "confirm", "駐車場は空きの確認が要る"],
      ["parking", "駐車場: 無", "material", "資料に駐車場なしの記載"], ["parking", "", "confirm", "資料に駐車場の記載なし"], ["parking", "駐車場: 記載なし", "confirm", "駐車場は空きの確認が要る"],
      ["move_in", "現況: 空室|入居可能日: 即入居可", "material", "資料に即入居の記載"], ["move_in", "", "confirm", "資料に入居時期の記載なし"],
    ];
    const route = (t: string, l: string, now = T10) => pq.routeConfirmTopic(t as "pet", l ? l.split("|") : [], now);
    const OFF_NOTE = "【🔎 お客様が聞いた入居・ペット・駐車場（対象: テスト荘 101号室）— 資料に記載あり→資料で答える／無し→AIX【確認した】】\n"
      + "- ペット: 資料では答えられない（ペットは可・相談（種類・頭数・条件は確認が要る）: ペット: 可）→ 本文で可否・日付を断言しない。スタッフが管理会社に確認して AIX【確認した（条件・交渉）→ペット】で答える\n"
      + "- ペット: 資料では答えられない（ペットは可・相談（種類・頭数・条件は確認が要る）: ペット: 相談）→ 本文で可否・日付を断言しない。スタッフが管理会社に確認して AIX【確認した（条件・交渉）→ペット】で答える\n"
      + "- 駐車場: 資料では答えられない（駐車場は空きの確認が要る: 駐車場: 有）→ 本文で可否・日付を断言しない。スタッフが管理会社に確認して AIX【確認した（条件・交渉）→駐車場】で答える\n"
      + "→ 「物件確認した」は物件そのもの（空き・募集状況）の報告。設備・入居・ペット・駐車場など管理会社に確認が要る事は「確認した（条件・交渉）」。";
    const note3 = (now: number) => pq.buildConfirmTopicNote(target, [route("pet", "ペット: 可", now), route("pet", "ペット: 相談", now), route("parking", "駐車場: 有", now)], now);
    for (const e of OFF_ENVS) {
      Object.assign(process.env, e); if (!e.AIX_CATALOG_DECIDED) delete process.env.AIX_CATALOG_DECIDED; if (!e.DOC_FACT_AIX) delete process.env.DOC_FACT_AIX;
      const tag = JSON.stringify(e);
      ok(`⑤ off ${tag}: 道となぜは直す前と同じ（12通り）`, OFF_ROUTES.every(([t, l, r, w]) => { const x = route(t, l); return x.route === r && x.why === w; }),
        OFF_ROUTES.filter(([t, l, r, w]) => { const x = route(t, l); return x.route !== r || x.why !== w; }).map(([t, l]) => `${t}:${l}`).join(","));
      ok(`⑤ off ${tag}: 材料の文は直す前と1字も同じ（10時も20時も）`, note3(T10) === OFF_NOTE && note3(T20) === OFF_NOTE);
    }
    delete process.env.AIX_CATALOG_DECIDED; delete process.env.DOC_FACT_AIX;

    Object.assign(process.env, ON_BOTH);
    const MAT = ["ペット: 可", "ペット: 相談", "ペット: 不可", "ペット: 小型犬1匹まで可"], CONF = ["ペット: 要確認", "ペット: 確認中", "ペット: 未定", "ペット: 要問合せ", "ペット: 要問い合わせ"];
    ok("⑤ on＋DOC_FACT_AIX: ペットは値（可・相談・不可）にかかわらず資料の答え", MAT.every((l) => route("pet", l).route === "material"));
    ok("⑤ on＋DOC_FACT_AIX: 値が答えでない（要確認・確認中・未定・問合せ）は確認", CONF.every((l) => route("pet", l).route === "confirm"), CONF.filter((l) => route("pet", l).route !== "confirm").join(","));
    ok("⑤ on＋DOC_FACT_AIX: 駐車場は 有・空きあり・無・近隣にあり も資料の答え／不明・記載なし・記載が無い は確認",
      ["駐車場: 有", "駐車場: 空きあり", "駐車場: 無", "駐車場: 近隣にあり"].every((l) => route("parking", l).route === "material")
      && ["駐車場: 不明", "駐車場: 記載なし"].every((l) => route("parking", l).route === "confirm") && route("parking", "").route === "confirm");
    ok("⑤ on＋DOC_FACT_AIX: 新しく資料の答えにした値のなぜは 0a644df5・今まで資料の答えだった 不可・無 のなぜは今まで通り",
      route("pet", "ペット: 可").why === d.DECIDED_TOPIC_MATERIAL_WHY && route("pet", "ペット: 不可").why === "資料にペット不可の記載" && route("parking", "駐車場: 無").why === "資料に駐車場なしの記載");
    ok("⑤ on＋DOC_FACT_AIX: 入居は変えない", route("move_in", "現況: 空室|入居可能日: 即入居可").why === "資料に即入居の記載" && route("move_in", "").route === "confirm");
    const nb = note3(T10);
    ok("⑤ on＋DOC_FACT_AIX: 材料の文は 物件について→その他物件の事（route=aix・aix=property_check_result）・本文で答えない",
      /- ペット: 資料に記載あり（文字のまま）「ペット: 可」→ 本文で答えず AIX【物件について→その他物件の事→ペット】/.test(nb) && /- 駐車場: 資料に記載あり（文字のまま）「駐車場: 有」→ 本文で答えず AIX【物件について→その他物件の事→駐車場】/.test(nb)
      && /route=aix・aix=property_check_result/.test(nb) && !nb.includes("本文で資料のとおりに答える"), nb.slice(0, 200));
    ok("⑤ on: 見出しに一言（ペット・駐車場は下の行の道が先）・足元の1行は今まで通り", nb.split("\n")[0].endsWith("（ペット・駐車場は下の行の道が先＝竹内さん 12/28 0a644df5）") && nb.endsWith(OFF_NOTE.split("\n").slice(-1)[0]));
    ok("⑤ on: 確認した系の項目が全部資料で答えられる（ブレインの 物件確認した は 物件について へ）", pq.confirmTopicsAllInMaterial([route("pet", "ペット: 可"), route("parking", "駐車場: 有")]));
    delete process.env.AIX_CATALOG_DECIDED; delete process.env.DOC_FACT_AIX;

    Object.assign(process.env, ON_ONLY);
    ok("⑤ on だけ（DOC_FACT_AIX off）: 道は今まで通り（資料の事実を AIX にする読みは DOC_FACT_AIX も要る）", OFF_ROUTES.every(([t, l, r]) => route(t, l).route === r));
    const n10 = note3(T10), n20 = note3(T20);
    ok("⑤ on だけ・10時: 資料で答えられない ペット・駐車場は「管理会社に確認します」を挟まず AIX【確認した→管理会社に確認した】（route=aix）",
      n10.split("\n").filter((l) => l.startsWith("- ")).every((l) => l.includes("「管理会社に確認します」の返信を挟まず") && l.includes("route=aix") && l.includes("0a644df5")), n10.slice(0, 160));
    ok("⑤ on だけ・20時: 営業時間の外は明日確認の約束（route=promise・1a149e22）", n20.split("\n").filter((l) => l.startsWith("- ")).every((l) => l.includes("本日管理会社営業時間外の為明日確認させて頂きます") && l.includes("route=promise") && l.includes("1a149e22")));
    const notPet = pq.buildConfirmTopicNote(target, [route("pet", "ペット: 不可"), route("move_in", "")], T10);
    ok("⑤ on だけ: 資料の答え（不可）は今まで通り本文・入居の行は今まで通り", notPet.includes("- ペット: 資料に記載あり（文字のまま）「ペット: 不可」→ **本文で資料のとおりに答える**") && notPet.includes("- 入居可能日: 資料では答えられない（資料に入居時期の記載なし）→ 本文で可否・日付を断言しない。"));
    const moveOnly = pq.buildConfirmTopicNote(target, [route("move_in", "")], T10);
    delete process.env.AIX_CATALOG_DECIDED; delete process.env.DOC_FACT_AIX;
    ok("⑤ on でも入居だけの番は見出しも行も今まで通り", moveOnly === pq.buildConfirmTopicNote(target, [route("move_in", "")], T10));
  }

  // ── ⑥ KB の id と確認済みの決まり ──
  {
    const ids = d.systemFixKbIds();
    ok("⑥ KB の id は8字の16進・退役していない", ids.length > 0 && ids.every((id) => /^[0-9a-f]{8}$/.test(id) && !RETIRED_KB.includes(id)), ids.filter((id) => RETIRED_KB.includes(id)).join(","));
    ok("⑥ 12/28 の答えの決め（0a644df5・35d1f954・340593e9）と元の決め（cd550b96・1a149e22・ebf25577）を引く", ["0a644df5", "35d1f954", "340593e9", "cd550b96", "1a149e22", "ebf25577"].every((id) => ids.includes(id)));
    const out = d.decidedPrinciples(prs, ON_BOTH);
    ok("⑥ e3e50887 の直後に1行足す・元の行は消さない（同じ物）", out.length === 4 && out[0] === P1 && out[1] === E3 && out[3] === P2 && out[2].content === d.PRINCIPLE_AFTER[0].content && out[2].importance === E3.importance);
    ok("⑥ 足した1行は①の今の決め（約束を挟まない・18時以降は明日確認）で、約束が今の決めの所（cf241dbd・3b053f2f）は残す",
      /「確認する旨」の返信を挟まず/.test(out[2].content) && out[2].content.includes("本日管理会社営業時間外の為明日確認させて頂きます") && ["cf241dbd", "3b053f2f"].every((id) => out[2].content.includes(id)));
    ok("⑥ 足した1行の id は kb と揃う", [...new Set(d.PRINCIPLE_AFTER[0].content.match(ID8) ?? [])].sort().join(",") === [...new Set(d.PRINCIPLE_AFTER[0].kb)].sort().join(","));
    ok("⑥ e3e50887 が並びに無い・id が無い時は同じ中身", d.decidedPrinciples([P1, P2], ON_BOTH).length === 2 && d.decidedPrinciples([{ content: "x" }], ON_BOTH).length === 1);
    ok("⑥ on だけでも足す（約束の書き換え＝needs decided）", d.decidedPrinciples(prs, ON_ONLY).length === 4);
  }

  console.log(fail ? `FAIL ${fail}（PASS ${pass}）` : `ALL PASS ${pass}`);
  process.exit(fail ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
