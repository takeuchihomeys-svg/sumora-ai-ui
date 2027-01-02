// 実行: npx tsx scripts/lib/__tests__/st2-brain.test.ts
// 2027-01-02 作業員W1（#2235 ブレイン v2・統括役 01/02 の形と意見4つ）: 頭（固定の文・id の順・数を入れない）・後ろ（近い番・近い決め・場面の割合・この番は v1 と同じ書き方）・
//   答えの読み（考えは頭にある id だけ・3つまで）・考えの元の番とそれ以外に分けた数え・v1 との比べ（線）・共通の口（先を見ない門が近い番の送信の時刻を見る・effort は渡した時だけ）・
//   考えありの道の読み直しと空の返事の額。値はすべて作った物（実物の会話は使わない）
import { maskPII } from "../../../app/lib/pii-mask";
import {
  aixCloseAtOf, aixLabelOf, aixOpenLines, aixSplitLines, brainHeadHash, brainRowOf, brainRunLabelOf, brainSceneLines, brainSummaryOf, brainSystemPrompt, brainThoughtAddOf, brainUserPrompt, codeOfTurn,
  compareWithV1, distOf, emptyDist, likeGateOf, openAixAt, parseBrainAnswer, st2BrainHeadMissing, thoughtTallyLines, thoughtTallyOf, turnStartMsOf,
  ST2_AIX_OPEN_MAX, ST2_AIX_RECORD_WARMUP_H, ST2_BRAIN_THOUGHTS_MAX, ST2_BRAIN_VERSION,
  type St2AixItemRow, type St2BrainHead, type St2BrainRow, type St2BrainTail, type St2LikeTurn, type St2V1Row,
} from "../st2-brain";
import { st2DeepseekCall, st2EffortRead, st2Plan, st2Send, type St2Budget, type St2DeepseekDeps, type St2EffortCall, type St2SendReq, type St2Transports } from "../st2-llm";
import { checkPatterns, moveUserPrompt, ST2_PROMPT_VERSION, type St2Problem } from "../st2-move-predict";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, note: unknown = "") { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${typeof note === "string" ? note : JSON.stringify(note)}`); } }
async function throwsMsg(f: () => unknown): Promise<string | null> { try { await f(); return null; } catch (e) { return e instanceof Error ? e.message : String(e); } }

const mask = (s: string) => maskPII(s, [], { keepDates: true }).replace(/秘密の語/g, "［伏］");
const HEAD: St2BrainHead = {
  p0: [
    { id: "bbbbbbbb-0000-4000-8000-000000000002", title: "作った一番上の決め2", insight: "作った中身2" },
    { id: "aaaaaaaa-0000-4000-8000-000000000001", title: "作った一番上の決め1", insight: "作った中身1" },
  ],
  thoughts: [
    { id: "or:zeta", name: "考えZ", statement: "作った言い分Z", when_yes: null, when_no: null, hit_n: 7, miss_n: 3 },
    { id: "or:alpha", name: "考えA", statement: "作った言い分A", when_yes: "作った時", when_no: null, hit_n: 2, miss_n: 9 },
  ],
  aix: [
    { key: "viewing_invite", button: "内覧の誘い", picker_label: null, meaning: "作った意味V", when_use: "作った時V", boundary: "作った境目V" },
    { key: "estimate_sheet", button: "見積書", picker_label: null, meaning: "作った意味E", when_use: "作った時E", boundary: "作った境目E" },
  ],
};
const THOUGHT_IDS = new Set(HEAD.thoughts.map((x) => x.id));

(async () => {
  console.log("頭（固定の文＝前置きのキャッシュ）");
  {
    const sys = brainSystemPrompt(HEAD);
    const idx = ["■ あなたの仕事と答え方", "■ 竹内さんの判断の順", "■ 符号", "■ 竹内さんの一番上の決め（全部）", "■ 第2の竹内の考え（全部）", "■ AIX-META"].map((s) => sys.indexOf(s));
    t("頭の順: 役と答え方 → 判断の順 → 符号 → P0 → 考え → AIX-META", idx.every((x) => x >= 0) && idx.every((x, k) => k === 0 || x > idx[k - 1]), idx);
    t("並びは id の順（入れた順によらない）", sys.indexOf("aaaaaaaa") < sys.indexOf("bbbbbbbb") && sys.indexOf("or:alpha") < sys.indexOf("or:zeta") && sys.indexOf("- estimate_sheet") < sys.indexOf("- viewing_invite"));
    const rev: St2BrainHead = { p0: [...HEAD.p0].reverse(), thoughts: [...HEAD.thoughts].reverse(), aix: [...HEAD.aix].reverse() };
    t("同じ材料なら1字も変わらない（並べ替えても同じ印）", brainSystemPrompt(rev) === sys && brainHeadHash(rev) === brainHeadHash(HEAD) && brainHeadHash(HEAD).length === 12);
    t("考えの当たり外れの数は頭に入れない（金の問題の答えで数えた物が混ざる）", !sys.includes("これまで") && !sys.includes("当たり7") && !sys.includes("外れ9"));
    const more: St2BrainHead = { ...HEAD, thoughts: HEAD.thoughts.map((x) => ({ ...x, hit_n: (x.hit_n ?? 0) + 5 })) };
    t("数が動いても頭は同じ（キャッシュが切れない）", brainSystemPrompt(more) === sys);
    t("答えの形: code・second・sure・kb・thoughts・why", sys.includes('"thoughts":["<考えの id>"]') && sys.includes('"code":"<符号>"') && sys.includes('"kb":["<決めの id8>"]'));
    t("頭の欠け: 空の物を名で返す（空の頭では呼ばない）", st2BrainHeadMissing(HEAD).length === 0 && JSON.stringify(st2BrainHeadMissing({ p0: [], thoughts: [], aix: HEAD.aix })) === JSON.stringify(["P0 の決め", "考え"]) && st2BrainHeadMissing({ ...HEAD, aix: [] }).includes("AIX-META"));
    t("版の名と回の名", ST2_BRAIN_VERSION === "st2-move-v2" && ST2_PROMPT_VERSION === "st2-move-v1" && brainRunLabelOf("deepseek-flash") === "st2-move-v2:deepseek-flash:金" && brainRunLabelOf("deepseek-flash", "銀") === "st2-move-v2:deepseek-flash:銀");
  }

  console.log("近さの表の一手 → 試験の符号");
  {
    const pat = checkPatterns()[0];
    t("AIX は種類（AIX:<type>）", codeOfTurn({ route: "aix", aix: "estimate_sheet" }, null) === "AIX:estimate_sheet");
    t("物件確認した は確認の型まで（カタログにある型だけ）・確認の受け（acknowledge_check）も同じ族", !!pat && codeOfTurn({ route: "aix", aix: "property_check_result", picker: pat }, null) === `AIX:property_check_result/${pat}`
      && codeOfTurn({ route: "aix", aix: "property_check_result", picker: "zz_not_a_pattern" }, null) === "AIX:property_check_result" && codeOfTurn({ route: "aix", aix: "acknowledge_check", picker: null }, null) === "AIX:property_check_result");
    t("読めない AIX（aix_unknown・空）は null", codeOfTurn({ route: "aix", aix: "aix_unknown" }, null) === null && codeOfTurn({ route: "aix", aix: "" }, null) === null);
    t("返信は送った文の約束の種類（無ければ null）", codeOfTurn({ route: "reply" }, ["2段:check"]) === "2段:check" && codeOfTurn({ route: "reply" }, ["2段:check", "2段:estimate"]) === "2段:check＋2段:estimate" && codeOfTurn({ route: "reply" }, []) === null && codeOfTurn({ route: "reply" }, null) === null);
    t("道の無い行は null", codeOfTurn(null, ["返信"]) === null && codeOfTurn({ route: "other" }, ["返信"]) === null);
    const d = distOf(["返信", "AIX:estimate_sheet", null, "返信", undefined, "2段:check", "2段:check", "返信"]);
    t("場面の割合: 多い順（同数は字の順）・空は数えない", d.n === 6 && d.rows.map((r) => `${r.code}:${r.n}`).join(",") === "返信:3,2段:check:2,AIX:estimate_sheet:1", d);
  }

  console.log("後ろ（番ごと）の組み立て");
  const target: St2Problem & { staffText: string } = {
    id: "q-target", conv: "c-target", at: "2026-12-20T05:00:00.000Z", sub: "cost:初期費用", hourJst: 14, customer: "作ったお客様の問い（初期費用はいくらですか）",
    context: [{ s: "staff", t: "作ったこちらの文" }, { s: "customer", t: "作ったお客様の問い（初期費用はいくらですか）" }],
    accept: ["2段:photo"], mustNot: ["AIX:followup_revive"], staffText: "作った竹内さんの正解の文ZZQ",
  };
  const like = (n: number, o: Partial<St2LikeTurn> = {}): St2LikeTurn => ({
    ref: `msg:00000000-0000-4000-8000-00000000000${n}`, at: `2026-12-1${n}T03:00:00.000Z`, knownAt: `2026-12-1${n}T03:10:00.000Z`, scene: "cost", sim: 0.9 - n / 100,
    gist: `作った状況${n}（秘密の語）`, did: `作った一手${n}`, code: n % 2 ? "AIX:estimate_sheet" : "返信", after: n === 1 ? "次のお客様: お礼・了承" : null, ...o,
  });
  const tail: St2BrainTail = {
    like: [like(1), like(2)],
    decisions: [{ id: "cccccccc-0000-4000-8000-000000000003", at: "2026-11-01T00:00:00Z", sim: 0.8, title: "作った決めの題（秘密の語）", insight: "作った決めの中身" }],
    dist: { exam: distOf(["返信", "返信", "2段:check"]), turns: distOf(["返信", "AIX:estimate_sheet", "a1", "a2", "a3", "a4", "a5"]) },
    joined: true,
  };
  {
    const u = brainUserPrompt(target, tail, mask);
    const idx = ["【竹内さんの近い番】", "【近い決め】", "【場面の割合】", "【この番】"].map((s) => u.indexOf(s));
    t("後ろの順: 近い番 → 近い決め → 場面の割合 → この番", idx.every((x) => x >= 0) && idx.every((x, k) => k === 0 || x > idx[k - 1]), idx);
    t("正解・してはいけない一手・竹内さんの文は入れない", !u.includes("2段:photo") && !u.includes("followup_revive") && !u.includes("ZZQ"));
    const v1 = moveUserPrompt(target, [], [], mask);
    t("この番の書き方は v1 と同じ（1字も変えない）", u.slice(u.indexOf("【この番】")) === v1.slice(v1.indexOf("【この番】")));
    t("近い番: 近さ・何日前（竹内さんの送信の時刻から）・場面・符号・その後（ある物だけ）", u.includes("#1 近さ 0.89・9日前・場面 cost") && u.includes("（符号 AIX:estimate_sheet）") && u.includes("その後: 次のお客様: お礼・了承") && u.split("その後:").length === 2, u.slice(0, 600));
    t("近い決め: 頭8字・題と中身", u.includes("- cccccccc 作った決めの題") && u.includes("作った決めの中身"));
    t("場面の割合: 2つ（前の日付の竹内さんの問題・近さの表）・6つより多ければ「ほか」", u.includes("竹内さんの問題の正解（前の日付 3問）: 返信 2・2段:check 1") && u.includes("竹内さんの番（近さの表 7番）:") && u.includes("・ほか"));
    t("伏せる: 近い番と決めの文にも mask を通す", !u.includes("秘密の語") && u.includes("［伏］"));
    const e1 = brainUserPrompt(target, { like: [], decisions: [], dist: emptyDist(), joined: false }, mask);
    const e2 = brainUserPrompt(target, { like: [], decisions: [], dist: emptyDist(), joined: true }, mask);
    t("空の時: 結べない番は「状況の行が無い」・結べたが無い番は「近い番が無い」・決めと割合は（無し）", e1.includes("（この番の状況の行が無い＝近い番は引けない）") && e2.includes("（近い番が無い）") && !e2.includes("状況の行が無い") && e1.includes("【近い決め】（この番より前に決まった竹内さんの決め・近い順 0件）\n（無し）") && e1.includes("（前の日付 0問）: （無し）"));
    const broken = brainUserPrompt(target, { ...tail, like: [like(1, { gist: "作った状況\ud83c" })] }, mask);
    t("組になっていない字は外す（API の JSON で止まらない）", !/[\ud800-\udbff](?![\udc00-\udfff])/.test(broken));
  }

  console.log("立っている AIX（その番の時刻で切る・事実だけ・記録の前の番は行を出さない）");
  {
    const at = "2026-12-20T05:00:00.000Z", atMs = Date.parse(at);
    const before = (min: number) => new Date(atMs - min * 60_000).toISOString();
    const after = (min: number) => new Date(atMs + min * 60_000).toISOString();
    const item = (action: string, status: string, created: string, o: Partial<St2AixItemRow> = {}): St2AixItemRow => ({ action, check_pattern: null, status, created_at: created, done_at: null, updated_at: created, ...o });
    t("閉じた時刻: done＝done_at・dismissed＝updated_at・pending＝まだ開いている", aixCloseAtOf(item("estimate_sheet", "done", before(60), { done_at: before(5), updated_at: after(9) })) === before(5)
      && aixCloseAtOf(item("estimate_sheet", "dismissed", before(60), { updated_at: before(7) })) === before(7) && aixCloseAtOf(item("estimate_sheet", "pending", before(60))) === null);
    const single = { at, context: [{ s: "staff", t: "作った文", ago: 30 }, { s: "customer", t: "作った言葉", ago: 0 }] };
    const group = { at, context: [{ s: "staff", t: "作った文", ago: 30 }, { s: "customer", t: "作った言葉1", ago: 3 }, { s: "customer", t: "作った言葉2", ago: 0 }] };
    t("まとまりの始まり: 後ろに続くお客様の通の一番古い時刻（分の丸めの30秒前）・1通だけならその番の時刻", turnStartMsOf(single) === atMs && turnStartMsOf(group) === atMs - 3 * 60_000 - 30_000 && turnStartMsOf({ at, context: [] }) === atMs);
    const start = Date.parse("2026-09-12T06:00:00Z");
    t("記録が始まる前（と始まりの72時間）の番は null＝行を出さない", openAixAt(single, [], null) === null && openAixAt({ at: "2026-09-14T06:00:00Z", context: [] }, [], start) === null
      && JSON.stringify(openAixAt({ at: new Date(start + ST2_AIX_RECORD_WARMUP_H * 3_600_000 + 1000).toISOString(), context: [] }, [], start)) === "[]");
    const rows: St2AixItemRow[] = [
      item("estimate_sheet", "pending", before(180)),
      item("property_check_result", "done", before(600), { check_pattern: "available", done_at: before(60) }), // 番より前に閉じた
      item("meeting_place", "done", before(120), { done_at: after(30) }), // 番より後に閉じた＝その時は立っていた
      item("viewing_invite", "dismissed", before(90), { updated_at: after(5) }), // 番より後に外した＝その時は立っていた
      item("application_push", "dismissed", before(90), { updated_at: before(1) }), // 番より前に外した
      item("phone_call", "pending", new Date(atMs - 10_000).toISOString()), // 番の20秒の内に作られた（この番への反応）
      item("cost_breakdown", "pending", after(1)), // 番より後に作られた
      item("property_send", "done", before(200), { done_at: "読めない" }), // 閉じた時刻の読めない物は立っていると言わない
    ];
    const open = openAixAt(single, rows, start) ?? [];
    t("その番の時刻で立っている物だけ（番より前に閉じた・外した・番の20秒の内と後に作られた物は入れない）・新しい順", open.map((x) => `${x.type}:${x.sinceMin}`).join(",") === "viewing_invite:90,meeting_place:120,estimate_sheet:180", open);
    const inGroup = openAixAt(group, [item("phone_call", "pending", before(2))], start) ?? [];
    t("この番のまとまりの中で作られた物（まとまりの始まりより後）は入れない", inGroup.length === 0 && (openAixAt(group, [item("phone_call", "pending", before(4))], start) ?? []).length === 1);
    const pat = checkPatterns()[0];
    t("名: 画面のボタン名・確認の型はピッカーの名まで・知らない種類はそのまま", aixLabelOf("property_check_result", pat).includes("→") && !aixLabelOf("estimate_sheet", null).includes("estimate_sheet") && aixLabelOf("zz_unknown", null) === "zz_unknown");
    const lines = aixOpenLines({ items: open, promise: ["2段:check"] });
    t("行: 種類と何時間前から・直前のこちらの返信の約束（事実だけ・決まりは書かない）", lines[0].startsWith("【立っている AIX】") && lines[1] === `- 立っている AIX: ${aixLabelOf("viewing_invite", null)}（2時間前から）・${aixLabelOf("meeting_place", null)}（2時間前から）・${aixLabelOf("estimate_sheet", null)}（3時間前から）` && lines[2] === "- 直前のこちらの返信に確認の約束あり" && !lines.join("").includes("返信しない"), lines);
    t("行: 立っている物が無い番は「無し」・約束の無い番は約束の行を出さない", JSON.stringify(aixOpenLines({ items: [], promise: [] }).slice(1)) === JSON.stringify(["- 立っている AIX: 無し"]));
    const many = aixOpenLines({ items: Array.from({ length: ST2_AIX_OPEN_MAX + 2 }, (_, i) => ({ type: "estimate_sheet", pattern: null, sinceMin: 60 * (i + 1) })), promise: [] });
    t(`行: ${ST2_AIX_OPEN_MAX}つより多ければ「ほか」`, many[1].endsWith("・ほか2"));
    const u0 = brainUserPrompt(target, tail, mask), u1 = brainUserPrompt(target, { ...tail, aix: { items: open, promise: [] } }, mask), un = brainUserPrompt(target, { ...tail, aix: null }, mask);
    t("後ろ: 記録の前の番（null）は行ごと出さない", !u0.includes("【立っている AIX】") && !un.includes("【立っている AIX】") && un === u0);
    t("後ろ: 場面の割合の後・この番の前に出る・この番の書き方は v1 と同じまま", u1.indexOf("【場面の割合】") < u1.indexOf("【立っている AIX】") && u1.indexOf("【立っている AIX】") < u1.indexOf("【この番】") && u1.slice(u1.indexOf("【この番】")) === u0.slice(u0.indexOf("【この番】")));
    const row = (id: string, aixOpen: number | null, code: boolean, origin: string | null = null): St2BrainRow => ({ id, scene: "ack", examples: 8, llm: { code, route: code }, majority: null, nearest: null, sure: null, origin, thoughts: [], joined: true, likeN: 0, kbN: 0, aixOpen });
    const split = aixSplitLines([row("a", 2, true), row("b", 1, false), row("c", 0, true), row("d", null, true), row("e", 3, true, "問題に結んだ考え")]);
    t("分ける: 立っている物あり・無し・記録の前（それ以外の番だけ・何番かも出す）", split[0].startsWith("【立っている AIX の行あり（立っている物あり）】2問") && split[1].startsWith("【立っている AIX の行あり（無し）】1問") && split[2].startsWith("【立っている AIX の行なし（記録の前）】1問"), split);
  }

  console.log("答えの読み");
  {
    const a = parseBrainAnswer('考えました {"code":"AIX:estimate_sheet","second":"返信","sure":72,"kb":["cccccccc","bad"],"thoughts":["or:alpha","or:alpha","pr:none","or:zeta"],"why":"作った訳"}', THOUGHT_IDS);
    t("v1 と同じ読み（符号・2番目・確からしさ・決め）", a?.code === "AIX:estimate_sheet" && a?.second === "返信" && a?.sure === 72 && JSON.stringify(a?.kb) === JSON.stringify(["cccccccc"]));
    t("使った考え: 頭にある id だけ・重ねない", JSON.stringify(a?.thoughts) === JSON.stringify(["or:alpha", "or:zeta"]), a?.thoughts);
    const many = new Set(["or:a", "or:b", "or:c", "or:d"]);
    const b = parseBrainAnswer('{"code":"返信","thoughts":["or:a","or:b","or:c","or:d"]}', many);
    t(`使った考えは ${ST2_BRAIN_THOUGHTS_MAX} つまで`, b?.thoughts.length === ST2_BRAIN_THOUGHTS_MAX);
    t("考えが無い・形が違う時は空", JSON.stringify(parseBrainAnswer('{"code":"返信"}', THOUGHT_IDS)?.thoughts) === "[]" && JSON.stringify(parseBrainAnswer('{"code":"返信","thoughts":"or:alpha"}', THOUGHT_IDS)?.thoughts) === "[]");
    t("読めない（一覧に無い符号・JSON でない・切れた）は null", parseBrainAnswer('{"code":"なにか"}', THOUGHT_IDS) === null && parseBrainAnswer("答え: 返信", THOUGHT_IDS) === null && parseBrainAnswer('{"code":"返信","thoughts":["or:al', THOUGHT_IDS) === null);
  }

  console.log("考えの元の番とそれ以外に分けて数える");
  {
    const P = (id: string, sub: string, accept: string[]): St2Problem => ({ id, conv: `c-${id}`, at: "2026-12-20T05:00:00Z", sub, accept });
    const ans = (code: string, thoughts: string[]) => ({ code, second: null, sure: 50, kb: [], why: "", thoughts });
    const o = (origin: string | null) => ({ origin, joined: true, likeN: 2, kbN: 1 });
    const rows: St2BrainRow[] = [
      brainRowOf(P("q1", "cost:a", ["返信"]), ans("返信", ["or:alpha"]), { majority: "返信", nearest: "AIX:estimate_sheet" }, 8, o(null)),
      brainRowOf(P("q2", "cost:a", ["AIX:estimate_sheet"]), ans("返信", ["or:alpha", "or:zeta"]), { majority: "返信", nearest: null }, 8, o(null)),
      brainRowOf(P("q3", "ack", ["返信"]), ans("返信", ["or:zeta"]), { majority: null, nearest: null }, 8, o("問題に結んだ考え")),
      brainRowOf(P("q4", "ack", ["返信"]), null, { majority: "返信", nearest: null }, 8, o(null)),
    ];
    t("1番の採点は v1 と同じ（当たり・0円の物差し2つ・読めない番は null）", rows[0].llm?.code === true && rows[0].majority?.code === true && rows[0].nearest?.code === false && rows[1].llm?.code === false && rows[1].llm?.route === false && rows[3].llm === null && rows[3].thoughts.length === 0);
    const tally = thoughtTallyOf(rows);
    t("考えごと: 使った・当たり・外れ（それ以外）", JSON.stringify(tally.other) === JSON.stringify({ "or:alpha": { used: 2, hit: 1, miss: 1 }, "or:zeta": { used: 1, hit: 0, miss: 1 } }), tally.other);
    t("考えごと: 考えの元の番は別に数える・読めない番は数えない", JSON.stringify(tally.origin) === JSON.stringify({ "or:zeta": { used: 1, hit: 1, miss: 0 } }), tally.origin);
    t("表に足す数はそれ以外の番だけ（元の番の当たりは写しかもしれない）", JSON.stringify(brainThoughtAddOf(tally)) === JSON.stringify({ "or:alpha": { hit: 1, miss: 1 }, "or:zeta": { hit: 0, miss: 1 } }));
    const s = brainSummaryOf(rows);
    t("数え: それ以外 3問・考えの元の番 1問・全部 4問", s.other.all.n === 3 && s.origin.all.n === 1 && s.all.all.n === 4 && s.other.all.unread === 1);
    const lines = brainSceneLines(s);
    t("最後の行: それ以外（今夜の線）が先・考えの元の番が後（場面ごと＋全体）", lines[0] === "【それ以外（今夜の線はこちら）】3問" && lines.indexOf("【考えの元の番】1問") > 0 && lines.filter((l) => l.startsWith("- 全体:")).length === 2, lines);
    const tl = thoughtTallyLines(tally);
    t("考えごとの行（多く使った順）", tl[0].startsWith("考えごと（それ以外）: or:alpha 2回（当たり 1・外れ 1）／or:zeta 1回") && tl[1] === "考えごと（考えの元の番）: or:zeta 1回（当たり 1・外れ 0）", tl);
    t("使った考えが無い時の行", thoughtTallyLines({ origin: {}, other: {} })[0] === "考えごと（それ以外）: 使った考え無し");
  }

  console.log("v1 と同じ問題で比べる（線＝符号で v1 より3点以上・悪い場面なし・それ以外の番で見る）");
  {
    const row = (id: string, scene: string, code: boolean, origin: string | null = null): St2BrainRow => ({ id, scene, examples: 8, llm: { code, route: code }, majority: null, nearest: null, sure: null, origin, thoughts: [], joined: true, likeN: 0, kbN: 0 });
    const v1 = (id: string, scene: string, code: boolean): St2V1Row => ({ id, scene, llm: { code, route: code } });
    const V1 = [v1("a1", "ack", false), v1("a2", "ack", true), v1("a3", "ack", false), v1("c1", "cost", true), v1("c2", "cost", false), v1("o1", "ack", false)];
    const up = compareWithV1(V1, [row("a1", "ack", true), row("a2", "ack", true), row("a3", "ack", false), row("c1", "cost", true), row("c2", "cost", true), row("o1", "ack", true, "問題に結んだ考え"), row("n1", "ack", true)]);
    t("同じ問題だけ（元の番・v1 に無い番は外す）", up.common === 5 && !up.scenes.some((x) => x.n > 3));
    t("上がって悪い場面なし → 線を超えた", up.pass && up.scenes.every((x) => !x.worse) && up.lines[up.lines.length - 1].endsWith("超えた"), up.lines);
    const worse = compareWithV1(V1, [row("a1", "ack", true), row("a2", "ack", true), row("a3", "ack", true), row("c1", "cost", false), row("c2", "cost", false)]);
    t("全体で上がっても1つの場面が v1 より悪い → 超えない", !worse.pass && worse.scenes.find((x) => x.scene === "cost")?.worse === true && worse.lines.some((l) => l.includes("【v2 が悪い】")), worse.lines);
    const flat = compareWithV1(V1, V1.filter((r) => r.id !== "o1").map((r) => row(r.id, r.scene, !!r.llm?.code)));
    t("同じ当たり（差 0）→ 超えない", !flat.pass && flat.scenes.every((x) => x.diff === 0));
    const unread = compareWithV1([v1("a1", "ack", true)], [{ ...row("a1", "ack", false), llm: null }]);
    t("読めなかった番は外れに数える（v2 が悪い）", !unread.pass && unread.scenes[0].worse === true);
    t("悪い入力: v1 の控えが空・行が無い → 比べる問題 0・超えない", compareWithV1([], [row("a1", "ack", true)]).common === 0 && !compareWithV1([], [row("a1", "ack", true)]).pass && !compareWithV1(V1, []).pass);
  }

  console.log("共通の口: 近い番の関所の形・先を見ない門（竹内さんの送信の時刻）・effort は渡した時だけ");
  {
    const system = brainSystemPrompt(HEAD);
    const gate = (l: St2LikeTurn) => likeGateOf(l);
    const render = (p: St2Problem, ex: ReadonlyArray<ReturnType<typeof likeGateOf>>) => brainUserPrompt(p, { ...tail, like: tail.like.filter((l) => ex.some((e) => e.id === l.ref)) }, mask);
    type Turn = St2Problem & { knownAt?: string | null };
    const plan = (ex: ReadonlyArray<Omit<ReturnType<typeof likeGateOf>, "knownAt"> & { knownAt: string | null }>) =>
      st2Plan<Turn>({ p: target as Turn, ex: ex as unknown as Turn[] }, { model: "deepseek-flash", system, render: render as unknown as (p: Turn, ex: ReadonlyArray<Turn>) => string, mask });
    const lg = gate(like(1));
    t("関所の形: id＝近さの表の名・at＝お客様の時刻・knownAt＝送信の時刻・お客様＝状況・こちら＝一手", lg.id === like(1).ref && lg.at === like(1).at && lg.knownAt === like(1).knownAt && lg.customer === like(1).gist && lg.context[0].s === "staff" && lg.context[0].t === like(1).did);
    const ok = plan([gate(like(1)), gate(like(2))]);
    t("送信がその番より前の近い番 → 送れる（文は関所を通った近い番で組む）", ok.status === "ready" && ok.ex.length === 2 && ok.user.includes("#2 近さ"));
    const late = await throwsMsg(() => plan([gate(like(1)), gate(like(2, { knownAt: "2026-12-20T05:30:00.000Z" }))]));
    t("送信がその番より後の近い番（お客様の時刻は前）→ 止める", !!late && late.includes("答えがその番より後"), late ?? "");
    const noKnown = await throwsMsg(() => plan([{ ...gate(like(1)), knownAt: null }]));
    t("送信の時刻の無い近さの表の行 → 止める", !!noKnown && noKnown.includes("近さの表の行に答えの時刻が無い"), noKnown ?? "");
    const after = await throwsMsg(() => plan([gate(like(1, { at: "2026-12-21T03:00:00.000Z", knownAt: "2026-12-21T03:10:00.000Z" }))]));
    t("その番より後の番 → 止める", !!after && after.includes("その番か後の番"), after ?? "");

    const seen: Array<St2SendReq<unknown>> = [];
    const tr: St2Transports = { deepseek: async <T,>(r: St2SendReq<T>): Promise<T | null> => { seen.push(r as St2SendReq<unknown>); return r.parse('{"code":"返信","thoughts":["or:alpha"]}'); } };
    const base = { model: "deepseek-flash", system, render: render as unknown as (p: Turn, ex: ReadonlyArray<Turn>) => string, mask, parse: (x: string) => parseBrainAnswer(x, THOUGHT_IDS), maxTokens: 4000, timeoutMs: 1000, action: "script:test" };
    const s1 = await st2Send<Turn, ReturnType<typeof parseBrainAnswer>>({ p: target as Turn, ex: [gate(like(1))] as unknown as Turn[] }, { ...base, effort: "high" }, tr);
    const s2 = await st2Send<Turn, ReturnType<typeof parseBrainAnswer>>({ p: target as Turn, ex: [gate(like(1))] as unknown as Turn[] }, base, tr);
    t("effort を渡した呼び出しだけ道に effort が届く（渡さない v1 は欄も無い）", seen.length === 2 && seen[0].effort === "high" && !("effort" in seen[1]), seen.map((r) => r.effort ?? "-"));
    t("答えは parse（考えつき）を通って返る", s1.status === "sent" && s1.value?.thoughts[0] === "or:alpha" && s2.status === "sent");
  }

  console.log("DeepSeek の道: effort を読みに渡す・使ったトークンを数える・考えありの道の読み直しと空の返事の額");
  {
    const opts: Array<Record<string, unknown>> = [];
    const usdOf: St2DeepseekDeps["usdOf"] = (_m, x) => (x.inUncached * 0.15 + x.cached * 0.003 + x.out * 0.6) / 1e6;
    const deps: St2DeepseekDeps = {
      read: async (_s, _u, o, parse) => { opts.push({ ...o }); return { value: parse('{"code":"返信"}'), attempts: [{ res: { usage: { input: 1000, output: 300, cacheHit: 800, cacheMiss: 200 }, model: "deepseek-flash" } }, { res: null }] }; },
      usdOf,
    };
    const req = (effort?: string): St2SendReq<unknown> => ({ system: "s", user: "u", model: "deepseek-flash", maxTokens: 4000, timeoutMs: 1000, action: "script:test", parse: (x) => parseBrainAnswer(x, THOUGHT_IDS), ...(effort ? { effort } : {}) });
    const b: St2Budget = { maxUsd: 1, spentUsd: 0, calls: 0, over: 0 };
    await st2DeepseekCall(req("high"), deps, b);
    await st2DeepseekCall(req(), deps, b);
    t("effort は渡した時だけ読みの欄に入る", opts[0].effort === "high" && !("effort" in opts[1]));
    t("使ったトークン（入力・うちキャッシュ・出力）を上限の数えに足す（読めなかった回も呼んだ数に入る）", b.calls === 4 && b.inTok === 2000 && b.cacheTok === 1600 && b.outTok === 600 && Math.abs(b.spentUsd - 2 * usdOf("", { inUncached: 200, cached: 800, out: 300 })) < 1e-12, b);
    const full: St2Budget = { maxUsd: 0.01, spentUsd: 0.01, calls: 0, over: 0 };
    const none = await st2DeepseekCall(req("high"), deps, full);
    t("上限に達していたら呼ばない（over に数える）", none === null && full.over === 1 && opts.length === 2);

    const efforts: string[] = [];
    const empty = { model: "deepseek-flash", usage: { input_tokens: 300, output_tokens: 4000, cache_read_input_tokens: 700 } };
    const okRes = (text: string) => ({ text, model: "deepseek-flash", usage: { input: 1000, output: 900, cacheHit: 900, cacheMiss: 100 } });
    const callOf = (plan: Array<"empty" | "bad" | "ok">): St2EffortCall => async (effort, onUsage) => {
      const k = plan[efforts.length] ?? "empty";
      efforts.push(effort);
      if (k === "empty") { onUsage(empty); return null; }
      onUsage({ model: "deepseek-flash", usage: { input_tokens: 100, output_tokens: 900, cache_read_input_tokens: 900 } });
      return okRes(k === "ok" ? '{"code":"返信"}' : '{"code":"返');
    };
    const parse = (x: string) => parseBrainAnswer(x, THOUGHT_IDS);
    let r = await st2EffortRead(callOf(["empty", "ok"]), "high", parse);
    t("考えだけで切れて空 → low でもう1回（読めた値を返す）", efforts.join(",") === "high,low" && (r.value as { code?: string } | null)?.code === "返信" && r.attempts.length === 2, efforts);
    t("空の返事も払った数を残す（上限の額に数える）", r.attempts[0].res?.usage.output === 4000 && r.attempts[0].res?.usage.cacheHit === 700 && r.attempts[0].res?.usage.input === 1000 && r.attempts[0].res?.usage.cacheMiss === 300, r.attempts[0]);
    efforts.length = 0;
    r = await st2EffortRead(callOf(["bad", "bad"]), "high", parse);
    t("形が崩れた答え → low でもう1回・2回とも読めなければ null（3回目は無い）", efforts.join(",") === "high,low" && r.value === null && r.attempts.length === 2);
    efforts.length = 0;
    r = await st2EffortRead(callOf(["ok"]), "high", parse);
    t("1回目で読めたらもう呼ばない", efforts.join(",") === "high" && r.attempts.length === 1);
    efforts.length = 0;
    r = await st2EffortRead(callOf(["empty"]), "low", parse);
    t("low を渡した時は1回だけ", efforts.join(",") === "low" && r.value === null && r.attempts.length === 1);
    efforts.length = 0;
    const silent: St2EffortCall = async (e) => { efforts.push(e); return null; };
    r = await st2EffortRead(silent, "high", parse);
    t("繋がらない（使った数も来ない）回は額 0 のまま数だけ残す", r.attempts.length === 2 && r.attempts.every((a) => a.res === null));
    const b2: St2Budget = { maxUsd: 1, spentUsd: 0, calls: 0, over: 0 };
    efforts.length = 0;
    await st2DeepseekCall(req("high"), { read: (_s, _u, o, p) => st2EffortRead(callOf(["empty", "ok"]), o.effort ?? "low", p), usdOf }, b2);
    t("共通の口と合わせて: 空の1回目の額も上限に入る", b2.calls === 2 && b2.outTok === 4900 && Math.abs(b2.spentUsd - (usdOf("", { inUncached: 300, cached: 700, out: 4000 }) + usdOf("", { inUncached: 100, cached: 900, out: 900 }))) < 1e-12, b2);
  }

  console.log(`\nst2-brain: ${pass} pass / ${fail} fail`);
  if (fail) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
