// app/lib/__tests__/fact-root.test.ts — 事実の違いの根（台帳 #2221・純関数）。文は全部作った文（本番の会話の文は使わない）
import { canonFactToken, factRootsOf, factRootTally, factRootFlagOf, factFoundationKeyOf, factRootLayerJaOf, factRootLinesOf, factRootQdRows, factRootOwnedBy, factRootOwnedQdRows, FACT_ROOT_ORDER, type FactRootInput } from "../fact-root";
import { checkMissLayerMark, missLayerOf, MISS_LAYER_ORDER } from "../miss-layer";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra?: unknown) => { if (cond) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`, extra ?? ""); } };
const base = (o: Partial<FactRootInput>): FactRootInput => ({ draft: "", staff: "", facts: {}, convWindow: "", convAll: "", records: {}, writerMats: "", ...o });
const one = (o: Partial<FactRootInput>) => factRootsOf(base(o))[0];

// ── 字の形 ──
ok("金額: 5万円＝50000円", canonFactToken("money", "5万円") === canonFactToken("money", "50,000円"));
ok("金額: 8.5万＝85000円", canonFactToken("money", "8.5万") === "m:85000");
ok("日付: 12/5＝12月5日", canonFactToken("datetime", "12/5") === canonFactToken("datetime", "12月5日"));
ok("時刻: 10時＝10:00", canonFactToken("datetime", "10時") === canonFactToken("datetime", "10:00"));
ok("時刻: 10時30分＝10:30", canonFactToken("datetime", "10時30分") === "t:10:30");
ok("今日＝本日", canonFactToken("datetime", "今日") === canonFactToken("datetime", "本日"));
ok("号室", canonFactToken("property", "205号室") === "room:205");

// ── 物差しの揺れ ──
ok("物差し: 10時と10:00 は同じ値", one({ draft: "12月5日10時にお待ちしております", staff: "12/5 10:00にお待ちしております", facts: { conflict: ["datetime"] } })?.root === "measure");
ok("物差し: 空白で区切ると同じ（判定の読みが 12/5 10:00 をつないで読む）", one({ draft: "12/5 10:00で", staff: "12月5日 10時で", facts: { conflict: ["datetime"] } })?.why === "joined_by_space" || one({ draft: "12/5 10:00で", staff: "12月5日 10時で", facts: { conflict: ["datetime"] } })?.root === "measure");
ok("ありえない日付は値にしない", canonFactToken("datetime", "12/51").startsWith("x:") && canonFactToken("datetime", "13/5").startsWith("x:"));
ok("物差し: 今日と明日だけの差", one({ draft: "明日ご連絡いたします", staff: "本日ご連絡いたします", facts: { conflict: ["datetime"] } })?.root === "measure");
ok("物差し: 呼び方の差（片方がもう片方を含む）", one({ draft: "ヤマダタロウさん\nよろしくお願いします", staff: "ヤマダさん\nよろしくお願いします", facts: { conflict: ["name"] } })?.root === "measure");

ok("物差し: 呼びかけの名前の片側は判定が数えない書き方の差", one({ draft: "ヤマダさん\nよろしくお願いします", staff: "よろしくお願いします", facts: { draftOnly: ["name"] } })?.why === "name_call_one_side");

// ── 土台・取り切れ・載らない ──
ok("スタッフだけが知る: その番に送った物件（探した結果）", one({ draft: "サクラハイツはいかがでしょうか", staff: "モミジハイツはいかがでしょうか", facts: { conflict: ["property"] }, convWindow: "サクラハイツ", writerMats: "サクラハイツ", recordsThisTurn: { property: ["モミジハイツ"] } })?.why === "sent_this_turn");
ok("スタッフだけが知る: 物件の AIX を押した番の物件", one({ draft: "ご連絡します", staff: "モミジハイツをお送りしました", facts: { staffOnly: ["property"] }, pressedAix: ["property_send"] })?.why === "property_aix_pressed");
ok("土台が無い: 正しい値が会話にも記録にも無い", one({ draft: "12月5日はいかがでしょうか", staff: "12月9日でいかがでしょうか", facts: { conflict: ["datetime"] }, convWindow: "12月5日なら空いてます", convAll: "12月5日なら空いてます" })?.root === "no_foundation");
ok("スタッフだけが知る: 値がどこにも無く staffFacts の印", one({ draft: "家賃は7万円です", staff: "家賃は6万5千円…いえ6.5万円となります", facts: { conflict: ["money"] }, staffOnlyFacts: true })?.root === "staff_only");
ok("スタッフだけが知る: 確認の結果の AIX を押した", one({ draft: "12月5日入居可能です", staff: "12月20日から入居可能です", facts: { conflict: ["datetime"] }, pressedAix: ["property_check_result"] })?.root === "staff_only");
{
  const r = one({ draft: "内覧は12月5日でしたね", staff: "内覧は12月9日でしたね", facts: { conflict: ["datetime"] }, convWindow: "よろしくお願いします", convAll: "12月9日で内覧お願いします\nよろしくお願いします", writerMats: "" });
  ok("取り切れていない: 窓より前の会話にだけある", r?.root === "not_captured" && r.staffReach === "before_window", r);
}
{
  const r = one({ draft: "内覧は12月5日でしたね", staff: "内覧は12月9日でしたね", facts: { conflict: ["datetime"] }, convWindow: "よろしく", convAll: "よろしく", records: { datetime: ["12/9"] }, writerMats: "" });
  ok("材料に載らない: DB の記録にだけある", r?.root === "not_loaded" && r.staffReach === "records", r);
  ok("材料に載らない＝連携の層", r ? factRootLayerJaOf(r) === "連携" : false);
  ok("土台の穴の型の鍵", r ? factFoundationKeyOf(r) === "fact_root/not_loaded/datetime" : false);
}

// ── 届いていたのに違う ──
{
  const r = one({ draft: "ハイツサクラの205号室でございます", staff: "ハイツサクラの301号室でございます", facts: { conflict: ["property"] }, convWindow: "205号室と301号室を送りました", writerMats: "301号室" });
  ok("読み違い・選び違い: 正しい値は材料にあり、下書きの値も会話にある", r?.root === "misread" && r.why.startsWith("in_writer_mats"), r);
  ok("読み違い＝書き手の層（ブレインの方向に違う値が無い）", r ? factRootLayerJaOf(r) === "書き手" : false);
}
{
  const r = one({ draft: "205号室でございます", staff: "301号室でございます", facts: { conflict: ["property"] }, convWindow: "205号室と301号室", writerMats: "301号室", brainDir: "205号室をご案内" });
  ok("読み違い: ブレインの方向に違う値＝ブレインの層", r ? factRootLayerJaOf(r) === "ブレイン" && factRootFlagOf(r).layer === "thinking" : false, r);
}
ok("作った値: 正しい値は届いていたが下書きの値がどこにも無い", one({ draft: "初期費用は20万円です", staff: "初期費用は18万円です", facts: { conflict: ["money"] }, convWindow: "初期費用18万円", writerMats: "" })?.root === "fabricated");
ok("書き落とし: スタッフだけが値を書き、値は届いていた", one({ draft: "内覧の日程ありがとうございます", staff: "12月9日の内覧ありがとうございます", facts: { staffOnly: ["datetime"] }, convWindow: "12月9日で", writerMats: "12月9日" })?.root === "omitted");
ok("言い足し: 下書きだけが値を書き、値は会話にある", one({ draft: "家賃7万円のお部屋ですね", staff: "そのお部屋ですね", facts: { draftOnly: ["money"] }, convWindow: "家賃7万円まで" })?.root === "over_state");
ok("作った値（下書きだけ）: 値がどこにも無い", one({ draft: "家賃7万円のお部屋ですね", staff: "そのお部屋ですね", facts: { draftOnly: ["money"] }, convWindow: "よろしく" })?.root === "fabricated");

// ── 見ていない・字が取れない ──
{
  const r = one({ draft: "12月5日", staff: "12月9日", facts: { conflict: ["datetime"] }, convWindow: "12月9日", writerMats: null, convAll: null, records: null });
  ok("材料を見ていない時は窓の会話で届いたを決め、見ていない所を残す", r?.root === "fabricated" || r?.root === "misread" ? r.unseen.includes("writer_mats") && r.unseen.includes("records") && r.why.startsWith("in_window_mats_unseen") : false, r);
}
ok("字が取れない番は分からない", one({ draft: "よろしくお願いします", staff: "よろしくお願いします", facts: { conflict: ["money"] } })?.root === "unknown");
ok("種類に無い名前は数えない", factRootsOf(base({ facts: { conflict: ["weather"] } })).length === 0);
ok("本文・値を返さない（why に数字が無い）", factRootsOf(base({ draft: "12月5日", staff: "12月9日", facts: { conflict: ["datetime"] }, convWindow: "12月9日", writerMats: "12月9日" })).every((x) => !/[0-9]/.test(x.why)));

// ── #2217 の印につなぐ ──
{
  const items = factRootsOf(base({ draft: "内覧は12月5日", staff: "内覧は12月9日", facts: { conflict: ["datetime"] }, convWindow: "よろしく", convAll: "よろしく", records: { datetime: ["12/9"] }, writerMats: "" }));
  const mark = missLayerOf({ ok: false, flags: items.map(factRootFlagOf), seen: ["parts", "exit_writer"] });
  ok("外れの層の印にして主の層が部品の届き", mark.layer === "parts" && mark.brk?.part === "DB の記録" && mark.brk.stage === "delivered", mark);
  ok("外れの層の自己点検が 0", checkMissLayerMark(mark).length === 0, checkMissLayerMark(mark));
  ok("全部の根の印の層が外れの層の順にある", FACT_ROOT_ORDER.every((r) => MISS_LAYER_ORDER.includes(factRootFlagOf({ kind: "money", side: "conflict", root: r, layerJa: "書き手", staffReach: null, draftSource: null, unseen: [], why: "x" }).layer)));
}

// ── 数える ──
{
  const a = factRootsOf(base({ draft: "12月5日", staff: "12月9日", facts: { conflict: ["datetime"] }, convWindow: "x", convAll: "x", records: { datetime: ["12/9"] } }));
  const b = factRootsOf(base({ draft: "よろしく", staff: "よろしく", facts: { conflict: ["money"] } }));
  const c = factRootsOf(base({ draft: "明日", staff: "本日", facts: { conflict: ["datetime"] } }));
  const t = factRootTally([a, b, c, []]);
  ok("数: 項目 3・番 3・付いた 2", t.items === 3 && t.turns === 3 && t.covered === 2 && t.coverage === 66.7, t);
  ok("数: 一番多い根は物差しと分からないを外す", t.top?.root === "not_loaded", t.top);
  const lines = factRootLinesOf(t, { label: "試し" });
  ok("朝の行に根×種類×側", lines.some((l) => l.includes("根×種類×側")) && lines.every((l) => !/12月|12\//.test(l)), lines);
  const q = factRootQdRows(t, { day: "2027-01-01", scope: "takeuchi", source: "t" });
  ok("quality_daily の行: coverage・top・根ごと", q.some((r) => r.metric === "fact_root:coverage" && r.value === 66.7) && q.some((r) => r.metric === "fact_root:top") && q.filter((r) => /^fact_root:[a-z_]+$/.test(r.metric)).length === FACT_ROOT_ORDER.length + 2, q.map((r) => r.metric));
}
// ── 言い足しの独立の札（統括役 01/01 問1＝ア） ──
{
  const cf = factRootsOf(base({ draft: "家賃7万円・管理費5000円", staff: "家賃7万円", facts: { conflict: ["money"] }, convWindow: "家賃7万円 管理費5000円" }));
  const cn = factRootsOf(base({ draft: "家賃7万円・管理費8000円", staff: "家賃7万円", facts: { conflict: ["money"] }, convWindow: "家賃7万円" }));
  const of = factRootsOf(base({ draft: "家賃7万円のお部屋", staff: "そのお部屋", facts: { draftOnly: ["money"] }, convWindow: "家賃7万円まで" }));
  ok("食い違いの形の言い足し: スタッフの値が下書きに含まれ、足した値が会話にある", cf[0]?.root === "over_state" && cf[0].side === "conflict", cf);
  ok("食い違いの形の言い足し: 足した値がどこにも無い＝作った値", cn[0]?.root === "fabricated" && cn[0].why === "draft_value_nowhere", cn);
  const t = factRootTally([cf, cn, of]);
  ok("言い足しの札を側と出所で分ける", t.addOn.conflictFound === 1 && t.addOn.conflictNowhere === 1 && t.addOn.oneSideFound === 1 && t.addOn.oneSideNowhere === 0, t.addOn);
  const lines = factRootLinesOf(t, { label: "試し" });
  ok("朝の行に言い足しの行（値なし）", lines.some((l) => l.includes("言い足し（下書きだけが値を足した）: 食い違いの形 2（足した値が会話・記録にある 1／どこにも無い 1）")) && lines.every((l) => !/万円|000円/.test(l)), lines);
  const q = factRootQdRows(t, { day: "2027-01-01", scope: "takeuchi", source: "t" });
  ok("coverage の detail に言い足しの札", JSON.stringify(q.find((r) => r.metric === "fact_root:coverage")?.detail.addOn) === JSON.stringify(t.addOn));
}

// ── 一番多い根の台帳の行 ──
{
  const items = [
    { id: 1, stage: "done", owner: "作業員W1", title: "事実の根: 言い足しを減らす", forecast_leaf: null },
    { id: 2, stage: "todo", owner: "", title: "事実の根: 言い足しを減らす", forecast_leaf: null },
    { id: 3, stage: "todo", owner: "作業員W1", title: "事実の根: 言い足しを減らす", forecast_leaf: null },
    { id: 4, stage: "testing", owner: "統括役", title: "別の題", forecast_leaf: "fact_root/no_foundation/property" },
  ];
  ok("題の頭と根の名前で結ぶ（閉じた行・持ち主の無い行は数えない）", factRootOwnedBy({ root: "over_state" }, items)?.id === 3);
  ok("forecast_leaf の鍵（種類付き）で結ぶ", factRootOwnedBy({ root: "no_foundation" }, items)?.id === 4);
  ok("行の無い根は null", factRootOwnedBy({ root: "misread" }, items) === null && factRootOwnedBy(null, items) === null);
  const q = factRootOwnedQdRows({ day: "2027-01-01", scope: "all", owned: true, days: 3, source: "t" });
  ok("続いた朝の数の行", q.length === 2 && q[0].metric === "fact_root:top_owned" && q[0].value === 1 && q[1].metric === "fact_root:top_owned_days" && q[1].value === 3);
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
