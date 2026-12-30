// scripts/lib/__tests__/map-pillar-watch.test.ts — 柱4 の子の止まりと浮いた地図の案（台帳 #2006 の ⑤⑥・統括役 12/30）
//   実行: npx tsx scripts/lib/__tests__/map-pillar-watch.test.ts
import assert from "node:assert/strict";
import {
  floatingMapIdeasOf, mapChildrenOf, mapPillarDailyRows,
  MAP_CHILD_STALE_DAYS, MAP_IDEAS_ITEM, MAP_PILLAR_METRIC_DONE, MAP_PILLAR_METRIC_STALE, MAP_PILLAR_ROOT,
} from "../map-pillar-watch";

let n = 0; const t = (name: string, ok: boolean) => { assert.ok(ok, name); n++; };

// ─── 浮いた地図の案（#2006 の next_step・上ほど新しい） ───
const LINE = "【線】#2006 に浮いた案 0（束ねの行より新しい案の行が無い）・流れの点検に ⑤ の2つの見張り（地図の案が台帳に無い／柱4 の子が7日動かない）";
t("束ねの行の上の作業員の案だけが浮いた案・束ねの行の下の案は済み・【線】は数えない",
  (() => {
    const s = [LINE,
      "[12/31 01:10 作業員W1] 地図の案: 駅ごとの当たりを木の節に付ける",
      "[12/31 00:50 作業員W2（LLM 0）] W2 の地図の案（#1649 の続き）: 金の無い駅を先に",
      "[12/30 23:41 統括役] 地図の案の束ね: 作業員W1 の報告の1つ → #2077（同じ型）。浮いた案 0",
      "[12/30 22:50 作業員W2（LLM 0）] W2 の地図の案: st2 の作り直し待ちを駅で分ける",
      "[12/30 22:57 統括役] ③ 3回目の束ね（7つ）",
    ].join("\n");
    const f = floatingMapIdeasOf(s);
    return f.floating.length === 2 && f.floating[0].includes("作業員W1") && f.floating[1].includes("作業員W2") && f.ideas === 3 && f.bundles === 2;
  })());
t("統括役の注（見張りの話・地図の案の字がある）は案に数えない・頭の [..] の無い統括役の行も同じ・「今:」の行も数えない",
  (() => {
    const s = [LINE,
      "[12/31 02:00 統括役] ⑤ の見張りを作った（地図の案が台帳に無い・柱4 の子が7日動かない）",
      "12/31 01:30 統括役の訂正: 地図の案の入口は報告の最後の1行",
      "今: ① 作業員2人の指示に「地図の案:」の1行を入れた",
      "[12/30 23:41 統括役] 地図の案の束ね: → #2077",
    ].join("\n");
    const f = floatingMapIdeasOf(s);
    return f.floating.length === 0 && f.ideas === 0 && f.bundles === 1;
  })());
t("束ねの行が1本も無い＝作業員の案は全部浮いている・束ねの字があっても作業員の行は束ねの行でない",
  (() => {
    const f = floatingMapIdeasOf([LINE, "[12/30 16:42 作業員W1] 地図の案: 内覧の駅の戻りの枝（束ねてほしい）", "[12/30 15:48 作業員W2] W2 の地図の案: 当てはめの輪の駅"].join("\n"));
    return f.floating.length === 2 && f.bundles === 0;
  })());
t("空・null・【線】だけ・\\r\\n の行も読める",
  floatingMapIdeasOf(null).floating.length === 0 && floatingMapIdeasOf("").ideas === 0 && floatingMapIdeasOf(LINE).floating.length === 0
  && floatingMapIdeasOf(`${LINE}\r\n[12/31 01:10 作業員W1] 地図の案: x\r\n[12/30 23:41 統括役] 束ね`).floating.length === 1);
t("今の #2006 の形（12/30 23:41 の束ねが一番上）: 浮いた案 0",
  (() => {
    const s = [LINE,
      "[12/30 23:41 統括役] 地図の案の束ね: 作業員W1 の報告（12/30 23時台）の1つ「4段目の答えの to を駅ごとに貯め当たりで似た番の頭1 を重みづけ」→ #2077（同じ型）。浮いた案 0",
      "[12/30 22:57 統括役] ③ 3回目の束ね（12/30 15時台〜22時台にここへ書いた案 7つ・新しい行は作らない＝全部同じ型の行があった）",
      "[12/30 22:50 作業員W2（LLM 0・push していない）] W2 の地図の案（統括役 12/30 22時台にここへ束ねる・#2130 の続き・費用0）: st2 の作り直し待ち 155問",
      "[12/30 21:04 作業員W1] 地図の案（#2003 L2 の4段目の書面から）: 判断する道の答え",
      "[12/28 13時台 統括役] ② 2回目の束ね: W1 の案＝駅なし 94→#2002 ①",
      "今: ① 作業員2人の指示に「地図の案:」の1行を入れた（12/28 12時台）。",
    ].join("\n");
    const f = floatingMapIdeasOf(s);
    return f.floating.length === 0 && f.ideas === 2 && f.bundles === 3;
  })());

// ─── 柱4 の子 ───
const NOW = Date.parse("2026-12-31T00:00:00Z"), D = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString();
const kid = (id: number, stage: string, o: { owner?: string | null; made?: number; prog?: number | null; parent?: number | null } = {}) => ({
  id, parent_id: o.parent === undefined ? MAP_PILLAR_ROOT : o.parent, stage, owner: o.owner === undefined ? "作業員W1" : o.owner,
  created_at: iso(o.made ?? NOW - 30 * D), progress_at: o.prog == null ? null : iso(o.prog),
});
const rows = [
  kid(1, "todo", { made: NOW - 40 * D }), // 作った時刻が古く progress_at が無い＝止まり（40日）
  kid(2, "todo", { made: NOW - 3 * D }), // 新しい todo
  kid(3, "testing", { prog: NOW - 2 * D }),
  kid(4, "building", { prog: NOW - 8 * D, owner: "作業員W2" }), // 8日動かない
  kid(5, "built_off", { prog: NOW - 7 * D + 60_000 }), // 7日の内（ぎりぎり）
  kid(6, "waiting_owner", { prog: NOW - 20 * D }), // 竹内さん待ち＝赤にしない
  kid(7, "done", { prog: NOW - 50 * D }), kid(8, "on"), kid(9, "dropped"), kid(10, "withdrawn"),
  kid(11, "todo", { parent: 1780, made: NOW - 50 * D }), // 別の柱の子
  kid(12, "todo", { parent: null, made: NOW - 50 * D }), // 柱の外
  { id: 13, parent_id: MAP_PILLAR_ROOT, stage: "blocked", owner: null, created_at: null, progress_at: null }, // 時刻の無い行＝止まり（時刻なし）
  kid(14, "todo", { made: NOW - 9 * D, prog: NOW - 1 * D }), // 古く作ったが昨日動いた
];
t("直の子だけ・済み＝done・on・dropped・withdrawn（絶対リストと同じ＋取り下げ）・done は done と on・竹内さん待ちは開いた子だが赤にしない",
  (() => {
    const c = mapChildrenOf(rows, NOW);
    return c.all === 12 && c.closed === 4 && c.done === 2 && c.open === 8 && c.waitingOwner === 1;
  })());
t("7日動かない: 最後の動き＝progress_at・無ければ作った時刻・7日ちょうどの内は入れない・時刻の無い行は止まり（時刻なし）・古い日数の順（時刻なしが先）",
  (() => {
    const c = mapChildrenOf(rows, NOW);
    return c.stale.map((s) => `${s.id}:${s.days ?? "?"}`).join() === "13:?,1:40,4:8" && c.stale.find((s) => s.id === 4)?.owner === "作業員W2" && c.stale.find((s) => s.id === 13)?.owner === null;
  })());
t("日数と根の差し替え・子の無い根は 0",
  mapChildrenOf(rows, NOW, { days: 2 }).stale.map((s) => s.id).join() === "13,1,4,5,2" // 2日なら 3日前の todo と 7日前の built_off も
  && mapChildrenOf(rows, NOW, { root: 1780 }).stale.map((s) => s.id).join() === "11" && mapChildrenOf(rows, NOW, { root: 999 }).all === 0
  && mapChildrenOf([], NOW).stale.length === 0 && MAP_CHILD_STALE_DAYS === 7 && MAP_PILLAR_ROOT === 1779 && MAP_IDEAS_ITEM === 2006);

// ─── 毎日の2行（⑥） ───
t("quality_daily の2行: 済み＝絶対リストの済み（n＝子の全部）・7日動かない（n＝開いた子）・detail は id と数だけ（題・持ち主は入れない）",
  (() => {
    const c = mapChildrenOf(rows, NOW);
    const q = mapPillarDailyRows(c, "2026-12-31");
    const done = q.find((r) => r.metric === MAP_PILLAR_METRIC_DONE), stale = q.find((r) => r.metric === MAP_PILLAR_METRIC_STALE);
    const text = JSON.stringify(q);
    return q.length === 2 && q.every((r) => r.day === "2026-12-31" && r.scope === "all" && r.source.length > 0)
      && done?.value === 4 && done?.n === 12 && done?.detail.done === 2 && done?.detail.dropped_or_withdrawn === 2 && done?.detail.open === 8
      && stale?.value === 3 && stale?.n === 8 && JSON.stringify(stale?.detail.ids) === "[13,1,4]" && stale?.detail.waiting_owner === 1 && stale?.detail.days === 7
      && !text.includes("作業員") && MAP_PILLAR_METRIC_DONE === "map_pillar:children_done" && MAP_PILLAR_METRIC_STALE === "map_pillar:children_stale7";
  })());

console.log(`map-pillar-watch ok ${n}`);
