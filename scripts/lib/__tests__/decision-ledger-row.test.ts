// 2026-12-26 統括役（台帳 #1767 ②・柱8・KB 5b0ed51c）: 竹内さんの決めに台帳の行が付いているかの見張り（scripts/lib/decision-ledger-row.ts）
// 実行: npx tsx scripts/lib/__tests__/decision-ledger-row.test.ts（自己完結・LLM も DB も使わない・決めと台帳の行は作り物）
import {
  decisionLedgerFactOf, decisionLedgerVerdict, decisionLedgerFacts,
  DECISION_WINDOW_DAYS, DECISION_GRACE_HOURS, RULE_ONLY_TAG, DECISION_TITLE_RE, type DecisionRow,
} from "../decision-ledger-row";

let passed = 0, failed = 0;
const t = (name: string, c: boolean, d?: unknown) => { if (c) passed++; else { failed++; console.log("  NG  " + name + (d !== undefined ? "  " + JSON.stringify(d).slice(0, 500) : "")); } };

const NOW = Date.parse("2026-12-26T00:30:00Z"); // JST 12/26 09:30
const hAgo = (h: number) => new Date(NOW - h * 3_600_000).toISOString();
const D = (id8: string, title: string, h: number, o: Partial<DecisionRow> = {}): DecisionRow => ({ id: `${id8}-0000-4000-8000-000000000000`, title, created_at: hAgo(h), tags: ["竹内さんの決定"], priority: 1, ...o });

{ // 定数は始めの表示（~/.claude/hooks/sync-sumora-memory.js の ②）と同じ
  t("窓は直近3日", DECISION_WINDOW_DAYS === 3);
  t("待つのは12時間（その日のうちに行にする間）", DECISION_GRACE_HOURS === 12);
  t("札は「決まりだけ」", RULE_ONLY_TAG === "決まりだけ");
  t("題の頭は【決定】と【絶対・最優先】の2つ", DECISION_TITLE_RE.test("【決定】x") && DECISION_TITLE_RE.test("【絶対・最優先】x") && !DECISION_TITLE_RE.test("【事例】x") && !DECISION_TITLE_RE.test("決定】x") && !DECISION_TITLE_RE.test(" 【決定 】x"));
}

{ // つながり: kb_ids の頭8字（全部の uuid・大文字でも同じ）
  const dec = [D("5b0ed51c", "【決定】A", 20), D("9e0ef8e5", "【決定】B", 20), D("c932b191", "【決定】C", 20)];
  const f = decisionLedgerFactOf(dec, [["5b0ed51c"], ["9E0EF8E5-BB31-4981-BDEC-D5000832E105"], null, []], NOW);
  t("頭8字でも全部の uuid でも大文字でもつながる", f.linked === 2 && f.noTask.length === 1 && f.noTask[0].id8 === "c932b191", f);
  t("決めの数は窓の3本", f.decisions === 3, f);
}

{ // 札「決まりだけ」は外す（作る物が無い決まり）
  const f = decisionLedgerFactOf([D("aaaa1111", "【決定】決まりだけの決め", 30, { tags: ["竹内さんの決定", "決まりだけ"] })], [], NOW);
  t("決まりだけは赤にしない", f.ruleOnly === 1 && f.noTask.length === 0 && f.linked === 0, f);
  t("札の前後の空白も同じに読む", decisionLedgerFactOf([D("aaaa2222", "【決定】x", 30, { tags: [" 決まりだけ "] })], [], NOW).ruleOnly === 1);
}

{ // 12時間の待ち
  const f = decisionLedgerFactOf([D("bbbb1111", "【決定】今朝の決め", 2), D("bbbb2222", "【決定】昨日の決め", 13)], [], NOW);
  t("12時間以内は fresh・超えたら noTask", f.fresh.length === 1 && f.fresh[0].id8 === "bbbb1111" && f.noTask.length === 1 && f.noTask[0].id8 === "bbbb2222", f);
  t("ちょうど12時間はまだ待つ", decisionLedgerFactOf([D("bbbb3333", "【決定】x", 12)], [], NOW).fresh.length === 1);
}

{ // 窓・題・段・未来の時刻で絞る（始めの表示と同じ）
  const dec = [
    D("cccc0001", "【決定】4日前", 4 * 24),
    D("cccc0002", "【事例】題が決定でない", 20),
    D("cccc0003", "【決定】段が P2", 20, { priority: 2 }),
    D("cccc0004", "【決定】段が無い", 20, { priority: null }),
    D("cccc0005", "【決定】2時間先（未来の時刻）", -2),
    D("cccc0006", "【絶対・最優先】P0 の決め", 20, { priority: 0 }),
    D("cccc0007", "", 20),
  ];
  const f = decisionLedgerFactOf(dec, [], NOW);
  t("数えるのは P0 の【絶対・最優先】の1本だけ", f.decisions === 1 && f.noTask.length === 1 && f.noTask[0].id8 === "cccc0006", f);
  t("1時間先までは数える（時計のずれ）", decisionLedgerFactOf([D("cccc0008", "【決定】x", -0.5)], [], NOW).decisions === 1);
  t("壊れた時刻は数えない", decisionLedgerFactOf([{ id: "dddd0001-x", title: "【決定】x", created_at: "あした", tags: null, priority: 1 }], [], NOW).decisions === 0);
}

{ // 悪い入力の自己点検: 7字の id・空・null の kb_ids で落ちない・つながったと誤らない
  const f = decisionLedgerFactOf([D("eeee1111", "【決定】x", 20)], [["eeee111"], [""], null, undefined, ["  "]], NOW);
  t("7字の id ではつながらない", f.linked === 0 && f.noTask.length === 1, f);
  t("札が null でも落ちない", decisionLedgerFactOf([D("eeee2222", "【決定】x", 20, { tags: null })], [], NOW).noTask.length === 1);
}

{ // 並び: 新しい順
  const f = decisionLedgerFactOf([D("ffff0001", "【決定】古い", 50), D("ffff0002", "【決定】新しい", 14), D("ffff0003", "【決定】中", 30)], [], NOW);
  t("noTask は新しい順", f.noTask.map((d) => d.id8).join(",") === "ffff0002,ffff0003,ffff0001", f.noTask);
}

{ // 判定
  t("読んでいない＝？", decisionLedgerVerdict(undefined).state === "unknown");
  t("読めない＝？", decisionLedgerVerdict(null).state === "unknown" && /読めなかった/.test(decisionLedgerVerdict(null).why));
  const zero = decisionLedgerVerdict(decisionLedgerFactOf([], [], NOW));
  t("決めが0本は緑（書き方が変わっていないかの1行つき）", zero.state === "ok" && /に決め（[^）]*）が無い＝行の無い決めも無い/.test(zero.why) && /書き方が変わっていないか/.test(zero.why), zero);
  const green = decisionLedgerVerdict(decisionLedgerFactOf([D("1111aaaa", "【決定】A", 20), D("2222bbbb", "【決定】B", 3)], [["1111aaaa"]], NOW));
  t("行あり＋12時間以内だけなら緑", green.state === "ok" && /行あり 1/.test(green.why) && /まだ行の無い 1/.test(green.why), green);
  const many = decisionLedgerFactOf([1, 2, 3, 4, 5].map((i) => D(`9999000${i}`, `【決定】決め${i}`, 12 + i)), [], NOW);
  const red = decisionLedgerVerdict(many);
  t("5本は赤・例は3つ・ほか2", red.state === "bad" && /台帳の行が無い竹内さんの決め 5本/.test(red.why) && /ほか2/.test(red.why) && /99990001 【決定】決め1/.test(red.why), red);
}

(async () => {
  // DB の読み2回の形（作り物の sb）: 窓の決めと台帳の kb_ids
  const calls: Array<{ table: string; ops: string[] }> = [];
  const decRows = [D("1234abcd", "【決定】DB の決め", 20), D("5678efgh", "【決定】行あり", 20)];
  const sb = {
    from(table: string) {
      const c = { table, ops: [] as string[] }; calls.push(c);
      const q: Record<string, unknown> = {};
      for (const k of ["select", "eq", "lte", "gte", "or", "order", "neq", "not"]) q[k] = (...a: unknown[]) => { c.ops.push(`${k}(${a.map((x) => JSON.stringify(x)).join(",")})`); return q; };
      q.range = async (a: number, b: number) => ({ data: (table === "system_design_thinking" ? decRows : [{ kb_ids: ["5678efgh"] }]).slice(a, b + 1), error: null });
      return q;
    },
  };
  const f = await decisionLedgerFacts(sb, NOW);
  t("読みは2回（設計知見・台帳）", calls.length >= 2 && calls[0].table === "system_design_thinking" && calls.some((c) => c.table === "work_items"), calls.map((c) => c.table));
  const decOps = calls[0].ops.join(" ");
  t("設計知見は現行・P0/P1・3日・題の頭2つで絞る", /eq\("is_current",true\)/.test(decOps) && /lte\("priority",1\)/.test(decOps) && /gte\("created_at"/.test(decOps) && /or\("title\.like\.【決定】\*,title\.like\.【絶対・最優先】\*"\)/.test(decOps), decOps);
  const wiOps = calls.find((c) => c.table === "work_items")!.ops.join(" ");
  t("台帳は dropped 以外・kb_ids のある行", /neq\("stage","dropped"\)/.test(wiOps) && /not\("kb_ids","is",null\)/.test(wiOps), wiOps);
  t("読んだ結果: 行の無い決め1本", f.decisions === 2 && f.linked === 1 && f.noTask.length === 1 && f.noTask[0].id8 === "1234abcd", f);
  let threw = false;
  const bad = { from: () => { const q: Record<string, unknown> = {}; for (const k of ["select", "eq", "lte", "gte", "or", "order", "neq", "not"]) q[k] = () => q; q.range = async () => ({ data: null, error: { message: "x" } }); return q; } };
  try { await decisionLedgerFacts(bad, NOW); } catch { threw = true; }
  t("読めない時は投げる（点検は catch で null＝？）", threw);

  console.log(`decision-ledger-row: ${passed} OK / ${failed} NG`);
  if (failed) process.exit(1);
})();
