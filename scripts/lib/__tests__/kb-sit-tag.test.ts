// scripts/lib/__tests__/kb-sit-tag.test.ts — 夜の札付け（台帳 #2304・LLM なし・DB なし）
// 実行: npx tsx scripts/lib/__tests__/kb-sit-tag.test.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { normalizeKbSituation, type KbSituation } from "../../../app/lib/brain-kb-situation";
import { summarizeSitScore, sitPct, type SitScore, type SitScoreRow } from "../kb-sit-score";
import { emptyOverlay, foldOverlay, gateSitTags, kbSitNight, kbSitQdRows, kbSitRefuse, KB_SIT_TAG_EXTRA, oldestWaitDays, parseSitAnswer, readOverlay, sitNotWorse, untaggedOf, type KbSitDetail } from "../kb-sit-tag";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, x?: unknown) => { if (cond) pass++; else { fail++; console.log(`NG: ${name}${x === undefined ? "" : " " + JSON.stringify(x).slice(0, 400)}`); } };
const A = "aaaaaaaa-0000-4000-8000-000000000001", B = "bbbbbbbb-0000-4000-8000-000000000002", C = "cccccccc-0000-4000-8000-000000000003";
const sit = (id: string, p: Partial<KbSituation> = {}): KbSituation => ({ ...normalizeKbSituation(id, { triggers: ["interest"], action: "reply" })!, ...p });

{ // 選び
  const rows = [{ id: A, created_at: "2026-12-01" }, { id: B, created_at: "2027-01-01" }, { id: C, created_at: "2026-11-01" }];
  ok("札の無い決めだけ・新しい順", untaggedOf(rows, new Map([[A, 1]])).map((r) => r.id).join() === [B, C].join());
  ok("貯めた札・見直しにある物も外す", untaggedOf(rows, new Map(), new Set([B]), new Set([C])).map((r) => r.id).join() === A);
}
{ // 答えの読み
  const batch = [{ id: A }, { id: B }, { id: C }];
  const r = parseSitAnswer(`はい。[{"id":"${A}","general":false,"triggers":["property_fact","知らない字"],"topics":["設備"],"cue":["Wi-Fi"],"wide":true,"action":"reply"},{"id":"bbbbbbbb","general":true},{"id":"dddddddd-9","triggers":["interest"]}] 以上`, batch);
  ok("答え: 語彙の外は落とす・頭8字の id も当てる・知らない id は捨てる・無い行は missing", !!r && r.items.length === 2 && r.items[0].triggers.join() === "property_fact" && r.items[1].id === B && r.items[1].general && r.missing.join() === C, r);
  ok("答え: 広く当てる印（wide）は LLM が付けても入らない", !!r && r.items.every((s) => s.wide !== true), r?.items[0]);
  ok("答え: 種類と合図の語は残る・空の配列は付けない", !!r && r.items[0].topics?.join() === "設備" && r.items[0].cue?.join() === "Wi-Fi" && parseSitAnswer(`[{"id":"${A}","triggers":["interest"],"topics":[],"cue":[]}]`, batch)!.items[0].topics === undefined);
  ok("答え: 配列が読めなければ null（読み直しへ）", parseSitAnswer("すみません", batch) === null && parseSitAnswer('[{"id":', batch) === null && parseSitAnswer("[{]", batch) === null);
  ok("答え: 短すぎる id は当てない", parseSitAnswer('[{"id":"a","triggers":["interest"]}]', batch)!.items.length === 0);
  ok("前置き: 種類の名が入り、広く当てる印の事は書かない", KB_SIT_TAG_EXTRA(["設備", "鍵"]).includes("設備 / 鍵") && !/wide/.test(KB_SIT_TAG_EXTRA([])));
}
{ // 関所（試験の番 10問・既の札 old は全部合う。新しい札は番ごとに合う・合わない）
  const score = (rows: SitScoreRow[]): SitScore => summarizeSitScore(rows);
  const oldRow = (i: number): SitScoreRow => ({ problem: `q${i}`, pulled: [{ id: "old", fits: true }], made: [], triggers: [] });
  const base = score(Array.from({ length: 10 }, (_, i) => oldRow(i)));
  const run = (news: Record<string, (i: number) => boolean | null>, lost = false) => (drop: ReadonlySet<string>) => score(Array.from({ length: 10 }, (_, i) => {
    const add = Object.entries(news).filter(([id]) => !drop.has(id)).map(([id, f]) => [id, f(i)] as const).filter(([, v]) => v !== null).map(([id, v]) => ({ id, fits: !!v }));
    return { ...oldRow(i), pulled: [...(lost && add.length ? [] : [{ id: "old", fits: true }]), ...add] };
  }));
  const g1 = gateSitTags({ base, newIds: ["good", "bad"], scoreWithout: run({ good: () => true, bad: (i) => i === 0 }) });
  ok("関所: 5回以上出て3割より合わない札だけ外す・良い札は残す", [...g1.drop.keys()].join() === "bad" && !g1.hold && /10回出て、向きが合うのは 1回/.test(g1.drop.get("bad")!), [...g1.drop]);
  const g2 = gateSitTags({ base, newIds: ["mid"], scoreWithout: run({ mid: (i) => i < 4 }) });
  ok("関所: 前より悪い時は2段目（3回以上・5割）で外す", [...g2.drop.keys()].join() === "mid" && !g2.hold, [...g2.drop]);
  const g3 = gateSitTags({ base, newIds: ["few"], scoreWithout: run({ few: (i) => (i < 2 ? false : null) }, true) });
  ok("関所: 外す札が無いのに前より悪い（合う決めのある番が減った）＝止め", g3.hold && g3.drop.size === 0, { drop: [...g3.drop], after: g3.after.line });
  const g4 = gateSitTags({ base, newIds: ["x"], scoreWithout: run({ old2: () => false }) });
  ok("関所: 前からある札は外さない（新しい札だけを見る）", !g4.drop.has("old2") && !g4.drop.has("old"));
  ok("前より悪くない: 合う割合は1ポイントまで・届く数と合う番は減らさない", sitNotWorse({ ...base, fits: 60, pulled: 100 }, { ...base, fits: 59, pulled: 100 }) && !sitNotWorse({ ...base, fits: 60, pulled: 100 }, { ...base, fits: 58, pulled: 100 }) && !sitNotWorse({ ...base, reach: 5 }, { ...base, reach: 4 }) && !sitNotWorse(base, { ...base, helped: 9 }));
}
{ // 数
  const d = { decisions: 10, untagged: 4, waiting: 2, review: 1, oldestDays: 0, tagged: 2, usd: 0.01, withOverlay: null, worst: [], hold: false } satisfies KbSitDetail;
  const s = { ...summarizeSitScore([]), reach: 59, made: 156, fits: 1014, pulled: 1724 };
  const q = kbSitQdRows("2027-01-02", s, d);
  ok("数: 3行・届く 37.8%・合う 58.8%・札の無い数", q.map((r) => `${r.metric}=${r.value}/${r.n}`).join() === "kb_sit:reach=37.8/156,kb_sit:fit=58.8/1724,kb_sit:untagged=4/10" && q.every((r) => r.scope === "all" && r.day === "2027-01-02"), q);
  ok("割合: 母数 0 は 0", sitPct(0, 0) === 0);
  ok("晩の鍵: 正午より前は前の日", kbSitNight(Date.parse("2027-01-03T03:00:00+09:00")) === "2027-01-02" && kbSitNight(Date.parse("2027-01-02T23:00:00+09:00")) === "2027-01-02");
  const now = Date.parse("2027-01-06T12:00:00+09:00");
  ok("待ちの日数: 前から貯まっていた決めは流し始めた日から数える", oldestWaitDays([{ created_at: "2026-10-01T00:00:00Z" }], now) === 4 && oldestWaitDays([{ created_at: "2027-01-05T03:00:00Z" }], now) === 1 && oldestWaitDays([], now) === null);
}
{ // 貯めた札 → 表
  const ov = { ...emptyOverlay(), items: [{ ...sit(B), at: "x" }, { ...sit(A), at: "x" }, { ...sit(C), at: "x" }], review: [{ id: C, why: "", at: "" }] };
  const f = foldOverlay([sit(A, { action: "aix" })], ov);
  ok("入れる: 表に無い物だけ・表の札は変えない・見直しの物は入れない・id の順・印（at）は残さない", f.added.join() === B && f.items.length === 2 && f.items[0].action === "aix" && !("at" in f.items[1]) && f.left.items.length === 0 && f.left.review.length === 1, f);
  ok("止めの間は何も入れない・貯めた札も減らさない", (() => { const h = foldOverlay([sit(A)], { ...ov, hold: true }); return !h.added.length && h.left.items.length === 3 && h.items.length === 1; })());
  const r = readOverlay({ items: [{ id: A, triggers: ["interest"] }, null, { triggers: ["interest"] }], review: [{ id: B, why: "w" }, {}], tries: { [C]: 2, x: 0 }, hold: true });
  ok("読み: 壊れた行は落とす・止めの印は残る", r.items.length === 1 && r.review.length === 1 && r.tries[C] === 2 && !("x" in r.tries) && r.hold === true, r);
  ok("読み: 空・壊れた字でも落ちない", readOverlay(null).items.length === 0 && readOverlay("x").items.length === 0);
}
{ // 門（時計）
  ok("門: DeepSeek は 22〜8時だけ", !!kbSitRefuse(8, { llm: true, write: false, db: false }) && !!kbSitRefuse(21, { llm: true, write: false, db: false }) && !kbSitRefuse(22, { llm: true, write: true, db: true }) && !kbSitRefuse(7, { llm: true, write: true, db: true }));
  ok("門: 書くのと DB の全行の読みは昼にしない・写しの数だけは昼も可", !!kbSitRefuse(12, { llm: false, write: true, db: false }) && !!kbSitRefuse(12, { llm: false, write: false, db: true }) && !kbSitRefuse(12, { llm: false, write: false, db: false }) && !kbSitRefuse(8, { llm: false, write: true, db: true }));
  const src = readFileSync(join(__dirname, "..", "..", "kb-sit-tag.ts"), "utf8");
  ok("台本: 門は DB と LLM の前にある", src.indexOf("kbSitRefuse(") > 0 && src.indexOf("kbSitRefuse(new Date") < src.indexOf("createClient(process.env") && src.indexOf("kbSitRefuse(new Date") < src.indexOf("await tagRows("));
  ok("台本: 送る文は 伏せた文（rowText）だけ・伏せ残りは送らない", /batch\.map\(rowText\)/.test(src) && /nameLeftForStructure\(rowText\(r\)\)/.test(src));
}
console.log(`kb-sit-tag: ${pass} OK / ${fail} NG`);
if (fail) process.exit(1);
