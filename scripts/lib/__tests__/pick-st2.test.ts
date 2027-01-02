// 実行: npx tsx scripts/lib/__tests__/pick-st2.test.ts
// 2027-01-02 作業員W1（#2235・統括役の頼み A）: 外れた問題ごとの「竹内さんならどう考えるか」の材料（考えの近い3つ・竹内さん本人の近い番3つ）。偽の DB・値はすべて作った物
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  afterOf, cleanText, cosineSim, didOf, gistOf, loadPickSt2, loadPickSt2Detailed, moveOf, pickSt2StatLine, pickThoughts, pickTurns, selfRefOf, thoughtCenterOf, thoughtUsableFor, vecOf, whenOf,
  PICK_ST2_CENTER_MIN, PICK_ST2_TEXT_MAX, type ThoughtRowLite, type TurnMeta,
} from "../pick-st2";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, note: unknown = "") { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${typeof note === "string" ? note : JSON.stringify(note)}`); } }

const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const C = (n: number) => `c0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

// ── 純な部品 ──
t("vecOf: DB の文字列 → 数の並び", JSON.stringify(vecOf("[1,0.5,0]")) === "[1,0.5,0]");
t("vecOf: 読めない・空・数でない → null", vecOf("[oops") === null && vecOf([]) === null && vecOf(["a"]) === null && vecOf(null) === null);
t("cosineSim: 同じ向き 1・直交 0・長さ違い 0", Math.abs(cosineSim([1, 0], [2, 0]) - 1) < 1e-9 && cosineSim([1, 0], [0, 1]) === 0 && cosineSim([1], [1, 0]) === 0);
t("selfRefOf: msg:<uuid>／素の uuid → 表の鍵（小文字）", selfRefOf(`msg:${U(1).toUpperCase()}`).key === `msg:${U(1)}` && selfRefOf(U(2)).key === `msg:${U(2)}`);
t("selfRefOf: watch:<数>／素の数 → 見張りの番・読めない物は空", selfRefOf("watch:27").watchId === 27 && selfRefOf("31").watchId === 31 && selfRefOf("q150").key === null && selfRefOf("q150").watchId === null && selfRefOf(null).key === null);
t("whenOf: 日本の時刻の日と時台", whenOf("2026-12-20T09:30:00Z") === "2026-12-20 18時台" && whenOf("2026-12-31T16:05:00Z") === "2027-01-01 1時台" && whenOf("x") === "");
t("didOf: AIX＋ピッカー → ボタンの括弧を外してピッカーの言葉", didOf({ route: "aix", aix: "property_check_result", picker: "available" }, null, null) === "AIX 物件確認した（物件あった）", didOf({ route: "aix", aix: "property_check_result", picker: "available" }, null, null));
t("didOf: AIX だけ → ボタンの名前", didOf({ route: "aix", aix: "property_send", picker: null }, null, null) === "AIX 物件ピックアップした");
t("didOf: 知らないピッカーは値のまま", didOf({ route: "aix", aix: "property_check_result", picker: "zz_new" }, null, null) === "AIX 物件確認した（zz_new）");
t("didOf: 返信＋種類＋要旨", didOf({ route: "reply" }, "promise_make", "確認させて頂きます") === "返信（確かめる・探してお送りする約束の文）: 確認させて頂きます", didOf({ route: "reply" }, "promise_make", "確認させて頂きます"));
t("didOf: 返信で種類も要旨も無い → 返信", didOf({ route: "reply" }, null, null) === "返信" && didOf(null, null, "") === "返信");
t("moveOf: 機械の鍵", moveOf({ route: "aix", aix: "property_check_result", picker: "available" }, "promise_keep") === "AIX:property_check_result/available" && moveOf({ route: "reply" }, "answer") === "返信:answer" && moveOf({ route: "reply" }, null) === "返信");
t("afterOf: 次の反応と行き先・両方無ければ null", afterOf("thanks", "applied") === "次のお客様: お礼・了承・会話の行き先: 申込" && afterOf(null, "won") === "会話の行き先: 成約" && afterOf(null, null) === null);
{
  const long = "あ".repeat(400);
  const c = cleanText(`お電話は 090-1234-5678 まで https://example.com/x ${long}`);
  t("cleanText: 電話・URL を伏せ・160字で …", c.includes("〔電話〕") && c.includes("〔URL〕") && !/090-1234/.test(c) && c.length === PICK_ST2_TEXT_MAX && c.endsWith("…"), c.slice(0, 60));
  t("gistOf: 状況の文の［場面］お客様の言葉", gistOf("場面: cost\n段階: 検討\n直前のこちら: なし\nお客様: 初期費用はいくらですか") === "［cost］初期費用はいくらですか");
}

// ── 考えの選び ──
const TH: ThoughtRowLite[] = [
  { id: "em:work1", name: "仕事の考え", statement: "頭の固定の部分", scenes: ["work"], status: "hypothesis", embedding: "[1,0,0]" },
  { id: "ax:a", name: "確かさ", statement: "資料に書いてある事はその場で答える", when_yes: "資料にある", when_no: "資料に無い", scenes: [], status: "hypothesis", embedding: "[0.9,0.1,0]" },
  { id: "pr:b", name: "約束", statement: "い".repeat(300), scenes: null, status: "hypothesis", embedding: [0.5, 0.5, 0] },
  { id: "or:c", name: "内覧の順", statement: "内覧の場面だけの順", scenes: ["viewing"], status: "hypothesis", embedding: "[0.95,0.05,0]" },
  { id: "st:d", name: "書き方", statement: "短く", scenes: [], status: "hypothesis", embedding: "[0,1,0]" },
  { id: "pr:old", name: "古い考え", statement: "退役した", scenes: [], status: "retired", embedding: "[1,0,0]" },
  { id: "pr:by", name: "置き換え", statement: "後継ぎあり", scenes: [], status: "hypothesis", retired_by: "pr:b", embedding: "[1,0,0]" },
];
const THV = TH.map((x) => ({ ...x, vec: vecOf(x.embedding) }));
t("thoughtUsableFor: 仕事の場面・退役・後継ぎありは外す", !thoughtUsableFor(TH[0], "cost") && !thoughtUsableFor(TH[5], "cost") && !thoughtUsableFor(TH[6], "cost") && thoughtUsableFor(TH[1], "cost"));
t("thoughtUsableFor: 場面の限りは英字の場面の鍵の時だけ当てる", !thoughtUsableFor(TH[3], "cost") && thoughtUsableFor(TH[3], "viewing") && thoughtUsableFor(TH[3], "返信かAIXか") && thoughtUsableFor(TH[3], ""));
{
  const p = pickThoughts([1, 0, 0], THV, "cost", 3);
  t("pickThoughts: 近い3つ（仕事の場面・退役・他の場面は一番近くても入らない）", p.map((x) => x.id).join(",") === "ax:a,pr:b,st:d", p.map((x) => x.id));
  t("pickThoughts: 長い文は 160字で切る・whenYes/whenNo を渡す・sim は3桁", p[1].statement.length === PICK_ST2_TEXT_MAX && p[0].whenYes === "資料にある" && p[0].whenNo === "資料に無い" && p[0].sim === 0.994, p[0]);
  const v = pickThoughts([1, 0, 0], THV, "viewing", 2);
  t("pickThoughts: 内覧の場面なら内覧の考えも入る・k で切る", v.map((x) => x.id).join(",") === "or:c,ax:a", v.map((x) => x.id));
}

// ── ハブの考えを均す（01/02 統括役「アの軽い形」） ──
{
  const HUB = [
    { id: "ax:hub", name: "どこにも近い", statement: "ハブ", scenes: [], status: "hypothesis", vec: [1, 1, 1] },
    { id: "pr:x", name: "x", statement: "x", scenes: [], status: "hypothesis", vec: [1, 0, 0] },
    { id: "pr:y", name: "y", statement: "y", scenes: [], status: "hypothesis", vec: [0, 1, 0] },
    { id: "pr:z", name: "z", statement: "z", scenes: [], status: "hypothesis", vec: [0, 0, 1] },
  ];
  const Q = [[1, 0.8, 0.8], [0.8, 1, 0.8], [0.8, 0.8, 1], [1, 0.2, 0.2], [0.2, 1, 0.2], [0.2, 0.2, 1], [1, 1, 0.2], [0.2, 1, 1]];
  t("thoughtCenterOf: 問題が8より少ない時は均さない（null）", PICK_ST2_CENTER_MIN === 8 && thoughtCenterOf(Q.slice(0, 7), HUB) === null);
  const c = thoughtCenterOf(Q, HUB)!;
  t("thoughtCenterOf: 考えごとの平均の近さ（ハブが一番高い）", !!c && c.size === 4 && (c.get("ax:hub") ?? 0) > (c.get("pr:x") ?? 1), c && [...c]);
  const raw = pickThoughts(Q[0], HUB, "cost", 2);
  const cen = pickThoughts(Q[0], HUB, "cost", 2, c);
  t("pickThoughts: 均さないとハブが1番目・均すとこの問題に固有の考えが1番目", raw[0].id === "ax:hub" && cen[0].id === "pr:x", { raw: raw.map((x) => x.id), cen: cen.map((x) => x.id) });
  t("pickThoughts: 均しても出す sim は近さのまま", cen[0].sim === Math.round(cosineSim(Q[0], [1, 0, 0]) * 1000) / 1000 && cen[0].sim === raw.find((x) => x.id === "pr:x")?.sim, cen);
}

// ── 近い番の選び（純） ──
const META: TurnMeta[] = [
  { source_key: `msg:${U(1)}`, conversation_id: C(1), situation: "場面: cost\nお客様: 自分の番", turn_at: "2026-12-20T09:30:00Z", next_customer_kind: "thanks", outcome_stage: "open", actual: { route: "reply" }, focus: "answer" },
  { source_key: `msg:${U(2)}`, conversation_id: C(1), situation: "場面: cost\nお客様: 同じ会話の別の番", turn_at: "2026-12-21T01:00:00Z", next_customer_kind: null, outcome_stage: null, actual: { route: "reply" }, focus: "answer" },
  { source_key: `msg:${U(3)}`, conversation_id: C(2), situation: "場面: property_share\nお客様: この部屋はまだ空いてますか https://example.com/room", turn_at: "2026-12-28T03:00:00Z", next_customer_kind: "proceed", outcome_stage: "viewed", actual: { route: "aix", aix: "property_check_result", picker: "available" }, focus: "promise_keep" },
  { source_key: `msg:${U(4)}`, conversation_id: C(2), situation: "場面: property_share\nお客様: 同じ会話の2つ目", turn_at: "2026-12-28T04:00:00Z", next_customer_kind: null, outcome_stage: null, actual: { route: "reply" }, focus: "answer" },
  { source_key: `msg:${U(5)}`, conversation_id: C(3), situation: "場面: cost\nお客様: 見積を頂けますか", turn_at: "2026-12-10T10:00:00Z", next_customer_kind: "thanks", outcome_stage: "applied", actual: { route: "reply" }, focus: "promise_make" },
  { source_key: `msg:${U(6)}`, conversation_id: C(4), situation: "場面: question\nお客様: ペットは大丈夫ですか", turn_at: "2026-11-30T05:00:00Z", next_customer_kind: "question", outcome_stage: "lost", actual: { route: "reply" }, focus: "answer" },
  { source_key: `msg:${U(7)}`, conversation_id: C(5), situation: "場面: ack\nお客様: ありがとうございます", turn_at: "2026-11-01T05:00:00Z", next_customer_kind: "silent", outcome_stage: "stalled", actual: { route: "reply" }, focus: "relation" },
  { source_key: `msg:${U(8)}`, conversation_id: C(6), situation: "場面: other\nお客様: 遠い番", turn_at: "2026-11-01T05:00:00Z", next_customer_kind: null, outcome_stage: null, actual: { route: "reply" }, focus: null },
];
const EMB: Record<string, number[]> = {
  [`msg:${U(1)}`]: [1, 0, 0], [`msg:${U(2)}`]: [0.99, 0.1, 0], [`msg:${U(3)}`]: [0.95, 0.3, 0], [`msg:${U(4)}`]: [0.9, 0.4, 0],
  [`msg:${U(5)}`]: [0.8, 0.6, 0], [`msg:${U(6)}`]: [0.7, 0.7, 0.1], [`msg:${U(7)}`]: [0.6, 0.8, 0], [`msg:${U(8)}`]: [0, 0, 1],
};
const metaMap = new Map(META.map((m) => [m.source_key, m]));
const COMPOSE = [{ message_id: U(5), main_line: "見積書を作成しお送りさせて頂きます！！ お急ぎの際は 06-1234-5678 まで" }];
{
  const hits = META.map((m) => ({ source_key: m.source_key, distance: 1 - cosineSim([1, 0, 0], EMB[m.source_key]) }));
  hits.push({ source_key: `msg:${U(99)}`, distance: 0.01 }); // 表で引けない番
  const lt = pickTurns(hits, metaMap, new Map(COMPOSE.map((c) => [c.message_id, c.main_line])), { key: `msg:${U(1)}`, conv: C(1) }, 3);
  t("pickTurns: 自分の番・同じ会話・表に無い番は外し、1会話1つで近い3つ", lt.map((x) => x.ref).join(",") === [U(3), U(5), U(6)].map((u) => `msg:${u}`).join(","), lt.map((x) => x.ref));
  t("pickTurns: AIX の一手・その後・時刻", lt[0].did === "AIX 物件確認した（物件あった）" && lt[0].move === "AIX:property_check_result/available" && lt[0].after === "次のお客様: 内覧・申込へ進む・会話の行き先: 内覧済み" && lt[0].when === "2026-12-28 12時台", lt[0]);
  t("pickTurns: お客様の言葉の URL は伏せる", lt[0].gist.includes("〔URL〕") && !lt[0].gist.includes("example.com"), lt[0].gist);
  t("pickTurns: 返信の要旨（compose）を借りる・電話は伏せる", lt[1].did.startsWith("返信（確かめる・探してお送りする約束の文）: 見積書を作成し") && lt[1].did.includes("〔電話〕") && !lt[1].did.includes("1234-5678"), lt[1].did);
  t("pickTurns: 要旨が無い返信は種類だけ", lt[2].did === "返信（聞かれた事に本文で答える）" && lt[2].move === "返信:answer", lt[2].did);
  t("pickTurns: sim＝1−距離（3桁）", lt[0].sim === 0.954 && lt[1].sim === 0.8, lt.map((x) => x.sim));
  const none = pickTurns(hits, metaMap, new Map(), { key: null, conv: null }, 0);
  t("pickTurns: k=0 は空", none.length === 0);
}

// ── 偽の DB ──
type Res = { data: unknown; error: { message: string } | null };
function fakeDb(o: { failThoughts?: boolean; failRpcFor?: (q: number[]) => boolean; watch?: Array<{ id: number; conversation_id: string }> } = {}) {
  const rpcCalls: Array<Record<string, unknown>> = [];
  const reads: Array<{ table: string; col: string; n: number; vals: unknown[]; not?: string | null }> = [];
  const sb = {
    from: (table: string) => {
      let col = "", vals: unknown[] | null = null, not: string | null = null;
      const q = {
        select: () => q,
        not: (c: string, op: string, v: string) => { not = `${c}.${op}.${v}`; return q; },
        in: (c: string, v: unknown[]) => { col = c; vals = v; return q; },
        then: (res: (v: Res) => unknown) => {
          reads.push({ table, col, n: vals?.length ?? -1, vals: [...(vals ?? [])], not });
          // 表の側の work の絞り（PostgREST の not.cs.{work}＝場面に work を持つ行を外す）を偽の DB でも当てる
          if (table === "takeuchi_thoughts") return res(o.failThoughts ? { data: null, error: { message: "考えの表が読めない" } } : { data: TH.filter((x) => !(not === "scenes.cs.{work}" && (x.scenes ?? []).includes("work"))).map((x) => ({ ...x })), error: null });
          if (table === "conductor_turn_vectors") return res({ data: META.filter((m) => (vals ?? []).includes(m.source_key)).map((m) => (col === "source_key" ? { ...m } : m)), error: null });
          if (table === "takeuchi_compose_examples") return res({ data: COMPOSE.filter((c) => (vals ?? []).includes(c.message_id)), error: null });
          if (table === "line_watch_turns") return res({ data: (o.watch ?? []).filter((w) => (vals ?? []).includes(w.id)), error: null });
          return res({ data: null, error: { message: `知らない表 ${table}` } });
        },
      };
      return q;
    },
    rpc: async (name: string, args: Record<string, unknown>) => {
      rpcCalls.push({ name, ...args });
      if (name !== "match_conductor_focus") return { data: null, error: { message: `知らない RPC ${name}` } };
      const qv = JSON.parse(String(args.query_embedding)) as number[];
      if (o.failRpcFor?.(qv)) return { data: null, error: { message: "時間切れ" } };
      const rows = META
        .filter((m) => m.conversation_id !== args.p_exclude_conv)
        .map((m) => ({ source_key: m.source_key, distance: 1 - cosineSim(qv, EMB[m.source_key]) }))
        .filter((h) => h.distance <= Number(args.max_distance))
        .sort((a, b) => a.distance - b.distance)
        .slice(0, Number(args.match_count));
      return { data: rows, error: null };
    },
  } as unknown as SupabaseClient;
  return { sb, rpcCalls, reads };
}

(async () => {
  {
    const f = fakeDb({ watch: [{ id: 27, conversation_id: C(3) }] });
    const { picks, stat } = await loadPickSt2Detailed(f.sb, [
      { id: "qA", embedding: [1, 0, 0], scene: "cost", selfTurn: `msg:${U(1)}` },
      { id: "qB", embedding: "[0.95,0.3,0]", scene: "viewing", conv: C(2) },
      { id: "qC", embedding: [0.8, 0.6, 0], scene: "返信かAIXか", selfTurn: "27" },
      { id: "qD", embedding: [], scene: "cost" },
      { id: "qE", embedding: [1, 0, 0], scene: "cost", selfTurn: "q150" },
    ]);
    const a = picks.get("qA")!;
    t("読む: 自分の番の会話を表で引いて RPC で外す（p_exclude_conv）・竹内さん本人だけ・時刻で切らない", f.rpcCalls.find((c) => JSON.parse(String(c.query_embedding))[0] === 1 && c.p_exclude_conv === C(1))?.p_writer === "takeuchi" && f.rpcCalls.every((c) => c.p_before === "2999-01-01T00:00:00Z"), f.rpcCalls.map((c) => c.p_exclude_conv));
    t("読む: qA の近い番は別の会話の3つ（1会話1つ）", a.likeTurns.map((x) => x.ref).join(",") === [U(3), U(5), U(6)].map((u) => `msg:${u}`).join(","), a.likeTurns.map((x) => x.ref));
    t("読む: qA の考えは仕事の場面を外した近い3つ", a.thoughts.map((x) => x.id).join(",") === "ax:a,pr:b,st:d", a.thoughts.map((x) => x.id));
    const b = picks.get("qB")!;
    t("読む: conv を渡した問題はその会話を外す（C2 の番が出ない）", b.likeTurns.length === 3 && !b.likeTurns.some((x) => x.ref === `msg:${U(3)}` || x.ref === `msg:${U(4)}`), b.likeTurns.map((x) => x.ref));
    t("読む: 内覧の場面の問題には内覧の考えも出る", b.thoughts.some((x) => x.id === "or:c"), b.thoughts.map((x) => x.id));
    const c = picks.get("qC")!;
    t("読む: 見張りの番の数字から会話を引いて外す（C3 の番が出ない）", c.likeTurns.length > 0 && !c.likeTurns.some((x) => x.ref === `msg:${U(5)}`), c.likeTurns.map((x) => x.ref));
    t("読む: 日本語の型の場面では場面の限りを当てない（内覧の考えも候補）", c.thoughts.length === 3);
    t("読む: 埋め込みの無い問題は空の組", picks.get("qD")!.thoughts.length === 0 && picks.get("qD")!.likeTurns.length === 0 && stat.noEmbedding === 1);
    const e = picks.get("qE")!;
    t("読む: 会話の分からない問題は p_exclude_conv を空で呼ぶ（数える）", f.rpcCalls.some((x) => x.p_exclude_conv === "") && stat.selfConvUnknown === 1 && e.likeTurns.length === 3, { u: stat.selfConvUnknown });
    t("読む: 数え（問題 5・考え 4問・近い番 4問・会話の分かった 3）", stat.items === 5 && stat.withThoughts === 4 && stat.withTurns === 4 && stat.selfConvResolved === 3 && stat.thoughtsRead === TH.length - 1 && stat.thoughtsUsable === 4, stat);
    t("読む: 考えの表は表の側で work の絞りを付けて読む（仕事の考え em:work1 は届かない）", f.reads.some((r) => r.table === "takeuchi_thoughts" && r.not === "scenes.cs.{work}") && ![...picks.values()].some((p) => p.thoughts.some((x) => x.id === "em:work1")), f.reads.filter((r) => r.table === "takeuchi_thoughts"));
    t("読む: 返信の要旨あり・種類だけを数える", stat.replyWithMainLine >= 1 && stat.replyNoMainLine >= 1, stat);
    t("読む: compose は返信の番だけ引く（AIX の番の id は渡さない）", f.reads.some((r) => r.table === "takeuchi_compose_examples" && r.vals.includes(U(5))) && !f.reads.some((r) => r.table === "takeuchi_compose_examples" && r.vals.includes(U(3))), f.reads.filter((r) => r.table === "takeuchi_compose_examples"));
    const all = [...picks.values()].flatMap((p) => [...p.thoughts.flatMap((x) => [x.statement, x.name, x.whenYes, x.whenNo]), ...p.likeTurns.flatMap((x) => [x.gist, x.did, x.after ?? ""])]);
    t("読む: 渡す文は全部 160字まで・電話と URL は残らない", all.every((s) => s.length <= PICK_ST2_TEXT_MAX) && !all.some((s) => /example\.com|1234-5678/.test(s)));
    const line = pickSt2StatLine(stat);
    t("問題が8より少ない呼び出しは均さない", stat.centered === false && !line.includes("均した"));
    t("数えの1行（数だけ）", line.includes("問題 5") && line.includes("考え 4問") && line.includes("近い竹内さんの番 4問") && !line.includes("見積"), line);
  }
  {
    const f = fakeDb({ failThoughts: true, failRpcFor: (q) => q[0] === 0.8 });
    const { picks, stat } = await loadPickSt2Detailed(f.sb, [
      { id: "qA", embedding: [1, 0, 0], scene: "cost", selfTurn: `msg:${U(1)}` },
      { id: "qC", embedding: [0.8, 0.6, 0], scene: "cost" },
    ]);
    t("考えの表が読めない時: 考えは空・訳を数える・近い番は出す（止めない）", picks.get("qA")!.thoughts.length === 0 && picks.get("qA")!.likeTurns.length === 3 && stat.thoughtsError === "考えの表が読めない", stat);
    t("RPC が落ちた問題: 近い番は空・数える・他の問題は出す", picks.get("qC")!.likeTurns.length === 0 && stat.rpcErrors === 1 && stat.withTurns === 1, stat);
  }
  {
    const f = fakeDb();
    const many = Array.from({ length: 8 }, (_, i) => ({ id: `qm${i}`, embedding: i % 2 ? [0.5, 0.5, 0] : [1, 0, 0], scene: "cost" }));
    const { stat } = await loadPickSt2Detailed(f.sb, many, { turns: 0 });
    t("8問以上の呼び出しはハブの考えを均す（数えと1行に出る）", stat.centered === true && pickSt2StatLine(stat).includes("ハブの考えを均した"), stat);
  }
  {
    const f = fakeDb();
    const m = await loadPickSt2(f.sb, [{ id: "qA", embedding: [1, 0, 0], scene: "cost" }], { thoughts: 1, turns: 0 });
    t("統括役の形（Map）・turns=0 は RPC を呼ばない・thoughts=1", m.get("qA")!.thoughts.length === 1 && m.get("qA")!.likeTurns.length === 0 && f.rpcCalls.length === 0);
    const m2 = await loadPickSt2(f.sb, []);
    t("空の並びは空の Map（DB を読まない）", m2.size === 0 && f.reads.length === 1, f.reads);
  }
  console.log(`pick-st2: ${pass} passed, ${fail} failed`);
  if (fail) process.exit(1);
})();
