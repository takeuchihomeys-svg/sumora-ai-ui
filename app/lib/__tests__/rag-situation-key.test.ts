// app/lib/__tests__/rag-situation-key.test.ts — RAG の文書の側の欄（駅・細かい状態）と今の番の鍵の突き合わせ（台帳 #2092 (b)・2026-12-30 作業員W1）
//   実行: npx tsx app/lib/__tests__/rag-situation-key.test.ts（DB・LLM には繋がない・値は作り物だけ）
//   確かめる事（書面 v1 の4つ＋構造）:
//     ① 鍵なしは今の並び（今の番の鍵が無い・欄が空・文書の鍵が無い・どの行にも加点が無い）＝行も順も本数も今と同じ
//     ② 同じ点は今の順（加点の無い行どうし・同じ加点どうし・今の点が今の並びの順に下がっていない行・読めない点）
//     ③ 結び方（同じ会話・文書の時刻以前・同じ時刻と窓の端は含む・窓の外と別の会話は取らない・送った時刻が先・同じ時刻の番は先に渡した方・読めない時刻）
//     ④ 加点（同じ駅 +0.05・同じ細かい状態 +0.1・両方 +0.15・null の欄は 0）と並べ直し（上位 k・動いた数・入った数・加点の数）
//     ⑤ 今の番の鍵は呼ぶ所が #1890 の nearMapQueryOf（同じ鎖）で作って渡す＝その答えをそのまま渡せる・このファイルは near-map-key を取り込まない
//     ⑥ 呼ぶ所に入れていない（本番のコードから読まれない）・画面（.tsx）から届かない・DB と LLM と env を読まない
//   変異（台本の外で回す）: 重みの向き・駅の比べ・時刻の比べ・会話の比べ・線の直し・同じ点の順を壊すと、ここの試験が止める
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";
import {
  RAG_SITUATION_W, RAG_DOC_TURN_WINDOW_MS, ragDocKeyOf, ragKeyHasAny, ragDocAtMs, ragDocTurnOf, ragDocKeyFor,
  ragSituationCredit, rerankBySituation, type RagSituationKey,
} from "../rag-situation-key";
import { nearMapQueryOf, NEAR_MAP_W_NODE, NEAR_MAP_W_SUB, type NearMapCtx } from "../near-map-key";

let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n}${info === undefined ? "" : ` → ${JSON.stringify(info).slice(0, 600)}`}`); } };
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const ROOT = join(__dirname, "..", "..", "..");

type Row = { id: string; sim: number; key: RagSituationKey | null };
const R = (id: string, sim: number, node: string | null = null, sub: string | null = null): Row => ({ id, sim, key: node || sub ? { node, sub } : null });
const ids = (rows: ReadonlyArray<Row>) => rows.map((r) => r.id);
const run = (rows: ReadonlyArray<Row>, q: RagSituationKey | null | undefined, k?: number) =>
  rerankBySituation(rows, { scoreOf: (r) => r.sim, keyOf: (r) => r.key, q, k });

const H = 3_600_000;
const T0 = Date.parse("2026-12-20T03:00:00.000Z");
const iso = (ms: number) => new Date(ms).toISOString();

(async () => {
  // ── ④ 加点 ──
  {
    t("重みは #1890 と同じ値から（仮）", RAG_SITUATION_W.node === NEAR_MAP_W_NODE && RAG_SITUATION_W.sub === NEAR_MAP_W_SUB, RAG_SITUATION_W);
    const q = { node: "proposing", sub: "cost_installment" };
    t("同じ駅だけ +0.05", same(ragSituationCredit({ node: "proposing", sub: null }, q), { credit: 0.05, node: true, sub: false }));
    t("同じ細かい状態だけ +0.1", same(ragSituationCredit({ node: "estimate", sub: "cost_installment" }, q), { credit: 0.1, node: false, sub: true }));
    t("両方 +0.15", same(ragSituationCredit({ node: "proposing", sub: "cost_installment" }, q), { credit: 0.15, node: true, sub: true }));
    t("違う駅・違う細かい状態は 0", same(ragSituationCredit({ node: "estimate", sub: "brought_vacancy" }, q), { credit: 0, node: false, sub: false }));
    t("null 同士は重みにしない（文書も番も駅が無い）", ragSituationCredit({ node: null, sub: null }, { node: null, sub: null }).credit === 0);
    t("今の番の欄が null なら文書に駅があっても 0", ragSituationCredit({ node: "proposing", sub: "cost_installment" }, { node: null, sub: null }).credit === 0);
    t("文書の鍵が無い（null）なら 0", ragSituationCredit(null, q).credit === 0 && ragSituationCredit(undefined, q).credit === 0);
    t("今の番の鍵が無い（null）なら 0", ragSituationCredit({ node: "proposing", sub: null }, null).credit === 0);
    t("重みを渡せば使う（仮の重みを替えて数える時）", ragSituationCredit({ node: "proposing", sub: "cost_installment" }, q, { node: 0.2, sub: 0.3 }).credit === 0.5);
  }

  // ── ① 鍵なしは今の並び ──
  {
    const rows = [R("a", 0.9, "hearing"), R("b", 0.8), R("c", 0.7, "proposing", "x"), R("d", 0.6)];
    for (const [nm, q] of [["null", null], ["undefined", undefined], ["欄が空", { node: null, sub: null }]] as const) {
      const r = run(rows, q as RagSituationKey | null | undefined);
      t(`今の番の鍵が${nm}なら行も順も本数も今と同じ`, same(ids(r.rows), ["a", "b", "c", "d"]) && r.moved === 0 && r.entered === 0 && r.credited === 0, r);
      const r2 = run(rows, q as RagSituationKey | null | undefined, 2);
      t(`今の番の鍵が${nm}でも上位 k で切るのは今と同じ`, same(ids(r2.rows), ["a", "b"]) && r2.moved === 0, r2);
    }
    const noDoc = [R("a", 0.9), R("b", 0.95), R("c", 0.5), R("d", 0.7)];
    const r3 = run(noDoc, { node: "proposing", sub: "cost_installment" });
    t("文書の鍵がどれも無ければ、今の点が並びの順に下がっていなくても今の並び", same(ids(r3.rows), ["a", "b", "c", "d"]) && r3.moved === 0 && r3.credited === 0, r3);
    const r4 = run([R("a", 0.9, "hearing"), R("b", 0.8, "estimate", "y")], { node: "proposing", sub: "x" });
    t("どの行にも加点が無ければ今の並び", same(ids(r4.rows), ["a", "b"]) && r4.credited === 0, r4);
    t("渡した行は書き換えない", same(ids(rows), ["a", "b", "c", "d"]) && rows[0].sim === 0.9);
    t("鍵の欄の有無", !ragKeyHasAny(null) && !ragKeyHasAny({ node: null, sub: null }) && ragKeyHasAny({ node: "x", sub: null }) && ragKeyHasAny({ node: null, sub: "y" }));
  }

  // ── ② 同じ点は今の順 ──
  {
    const q = { node: "proposing", sub: null };
    const tie = [R("a", 0.5), R("b", 0.5), R("c", 0.5, "proposing"), R("d", 0.5, "proposing"), R("e", 0.5)];
    const r = run(tie, q);
    t("同じ点の加点ありの行どうしは今の順・加点なしの行どうしも今の順", same(ids(r.rows), ["c", "d", "a", "b", "e"]), ids(r.rows));
    const eq = [R("a", 0.55), R("b", 0.5, "proposing"), R("c", 0.4)];
    const r2 = run(eq, q);
    t("今の点＋加点が前の行と同じ点なら今の順（前の行が先）", same(ids(r2.rows), ["a", "b", "c"]), ids(r2.rows));
    // 今の点が今の並びの順に下がっていない（バケット・重要度で並べた行）: 加点の無い行どうしは今の順のまま
    const bucket = [R("a", 0.3), R("b", 0.9), R("c", 0.2), R("d", 0.8), R("e", 0.1, "proposing", "cost_installment")];
    const r3 = run(bucket, { node: "proposing", sub: "cost_installment" });
    const noCredit = ids(r3.rows).filter((x) => x !== "e");
    t("今の点が並びの順に下がっていなくても、加点の無い行どうしの順は今のまま", same(noCredit, ["a", "b", "c", "d"]), ids(r3.rows));
    t("加点の行はここまでの一番小さい点の線から寄せる（0.1＋0.15 は線 0.2 の c・d より前・線 0.3 の a・b より後）", same(ids(r3.rows), ["a", "b", "e", "c", "d"]), ids(r3.rows));
    const r3b = run(bucket.map((x) => (x.id === "e" ? R("e", 0.1, "proposing") : x)), q);
    t("線より小さい加点では寄らない（0.1＋0.05 は線 0.2 に届かない）", same(ids(r3b.rows), ["a", "b", "c", "d", "e"]), ids(r3b.rows));
    // 読めない点
    const nan = [R("a", NaN), R("b", 0.6), R("c", Number.POSITIVE_INFINITY), R("d", 0.4), R("e", NaN)];
    const r4 = run(nan, { node: "zz", sub: null });
    t("読めない点の行があっても加点が無ければ今の並び", same(ids(r4.rows), ["a", "b", "c", "d", "e"]), ids(r4.rows));
    const r5 = run([R("a", NaN), R("b", 0.6), R("c", 0.58, "proposing")], q);
    t("頭の読めない点の行は最初に読める点の線（今の順で前のまま）", same(ids(r5.rows), ["c", "a", "b"]), ids(r5.rows));
    const r6 = run([R("a", NaN), R("b", NaN, "proposing")], q);
    t("読める点が1つも無ければ線 0 から加点", same(ids(r6.rows), ["b", "a"]), ids(r6.rows));
  }

  // ── ④ 並べ直し（上位 k・動いた数・入った数） ──
  {
    const q = { node: "proposing", sub: "cost_installment" };
    const rows = [R("a", 0.70), R("b", 0.68), R("c", 0.66, "proposing"), R("d", 0.64), R("e", 0.60, "estimate", "cost_installment"), R("f", 0.50, "proposing", "cost_installment")];
    const r = run(rows, q, 3);
    // 点: a .70・b .68・c .71・d .64・e .70・f .65
    t("上位 k で切る（同じ駅の c が先頭・細かい状態の e が a と同じ点で a の後）", same(ids(r.rows), ["c", "a", "e"]), ids(r.rows));
    t("加点のあった行は全部の行で数える", r.credited === 3, r.credited);
    t("動いた数＝上位 k の中で位置が替わった数", r.moved === 3, r.moved);
    t("入った数＝上位 k の外から入った行（e）", r.entered === 1, r.entered);
    const r2 = run(rows, q);
    t("k が無ければ全部の行（落とさない）", r2.rows.length === rows.length && new Set(ids(r2.rows)).size === rows.length, ids(r2.rows));
    t("加点が近さの差より小さければ寄らない（0.05 は 0.06 の差を越えない）", same(ids(run([R("a", 0.7), R("b", 0.64, "proposing")], { node: "proposing", sub: null }).rows), ["a", "b"]));
    t("加点が近さの差より大きければ寄る（0.05 は 0.04 の差を越える）", same(ids(run([R("a", 0.7), R("b", 0.66, "proposing")], { node: "proposing", sub: null }).rows), ["b", "a"]));
    const edgeIn = run([R("a", 0.70), R("b", 0.68), R("c", 0.66, "proposing")], { node: "proposing", sub: null }, 2);
    t("上位 k のすぐ外（k 番目）の行が入れば入った数に数える", same(ids(edgeIn.rows), ["c", "a"]) && edgeIn.entered === 1 && edgeIn.moved === 2, edgeIn);
    t("k=0 は空", run(rows, q, 0).rows.length === 0);
    t("k が行より多くても行の数だけ", run(rows, q, 99).rows.length === rows.length);
  }

  // ── ③ 結び方 ──
  {
    const turns = [
      { conversation_id: "c1", turn_at: iso(T0 - 50 * H), route_node: "hearing", route_substate: null },
      { conversation_id: "c1", turn_at: iso(T0 - 10 * H), route_node: "proposing", route_substate: "cost_installment" },
      { conversation_id: "c1", turn_at: iso(T0 + 1 * H), route_node: "estimate", route_substate: null },
      { conversation_id: "c2", turn_at: iso(T0 - 1 * H), route_node: "viewing_arrange", route_substate: null },
    ];
    const doc = { conversation_id: "c1", sent_at: iso(T0), created_at: iso(T0 + 5 * H) };
    t("同じ会話で文書の時刻以前の一番新しい番", ragDocTurnOf(doc, turns)?.route_node === "proposing");
    t("別の会話の番は、時刻が近くても取らない（c2 の 1時間前を取らない）", ragDocTurnOf(doc, turns)?.conversation_id === "c1");
    t("文書より後の番は取らない（c1 の1時間後）", ragDocTurnOf({ conversation_id: "c1", sent_at: iso(T0 + 30 * 60_000) }, turns)?.route_node === "proposing");
    t("送った時刻が先（作った時刻は送った時刻が無い時だけ）", ragDocTurnOf({ conversation_id: "c1", sent_at: iso(T0), created_at: iso(T0 + 2 * H) }, turns)?.route_node === "proposing"
      && ragDocTurnOf({ conversation_id: "c1", sent_at: null, created_at: iso(T0 + 2 * H) }, turns)?.route_node === "estimate");
    t("送った時刻が読めなければ作った時刻", ragDocAtMs({ sent_at: "読めない", created_at: iso(T0) }) === T0 && ragDocAtMs({ sent_at: null, created_at: null }) === null);
    t("同じ時刻の番は含む（文書の時刻ちょうど）", ragDocTurnOf({ conversation_id: "c1", sent_at: iso(T0 - 10 * H) }, turns)?.route_node === "proposing");
    const edge = [{ conversation_id: "c1", turn_at: iso(T0 - RAG_DOC_TURN_WINDOW_MS), route_node: "hearing", route_substate: null }];
    t("窓の端（ちょうど 48時間前）は含む", ragDocTurnOf({ conversation_id: "c1", sent_at: iso(T0) }, edge)?.route_node === "hearing");
    t("窓の外（48時間と1秒前）は取らない", ragDocTurnOf({ conversation_id: "c1", sent_at: iso(T0 + 1000) }, edge) === null);
    const far = [{ conversation_id: "c1", turn_at: iso(T0 - 60 * H), route_node: "hearing", route_substate: null }];
    t("窓の外の番しか無ければ null（60時間前だけ）", ragDocTurnOf({ conversation_id: "c1", sent_at: iso(T0) }, far) === null);
    t("窓は渡せる（72時間なら 60時間前の番を取る）", ragDocTurnOf({ conversation_id: "c1", sent_at: iso(T0) }, far, 72 * H)?.route_node === "hearing");
    t("窓の内に入った古い番も、新しい番があれば新しい方（40時間前より10時間前）", ragDocTurnOf({ conversation_id: "c1", sent_at: iso(T0 - 9 * H) }, turns)?.route_node === "proposing");
    const twin = [
      { conversation_id: "c1", turn_at: iso(T0 - H), route_node: "first", route_substate: null },
      { conversation_id: "c1", turn_at: iso(T0 - H), route_node: "second", route_substate: null },
    ];
    t("同じ時刻の番が2つなら先に渡した方", ragDocTurnOf({ conversation_id: "c1", sent_at: iso(T0) }, twin)?.route_node === "first");
    t("会話の無い文書・時刻の無い文書は null", ragDocTurnOf({ conversation_id: null, sent_at: iso(T0) }, turns) === null && ragDocTurnOf({ conversation_id: "c1" }, turns) === null);
    t("時刻の読めない番は飛ばす", ragDocTurnOf({ conversation_id: "c1", sent_at: iso(T0) }, [{ conversation_id: "c1", turn_at: "壊れた", route_node: "x", route_substate: null }]) === null);
    t("会話の id の前後の空白はそろえる", ragDocTurnOf({ conversation_id: " c1 ", sent_at: iso(T0) }, turns)?.route_node === "proposing");
    // next_at（お客様の次の通）: 表は竹内さんの番だけ＝次の通の後の文書は、表に無い別の番（従業員が答えた番など）の文書
    const withNext = [{ conversation_id: "c1", turn_at: iso(T0 - 60 * H), next_at: iso(T0 + H), route_node: "hearing", route_substate: null }];
    t("next_at があれば窓でなく次の通で決める（60時間前の番でも、お客様が次に話す前の文書は同じ番）", ragDocTurnOf({ conversation_id: "c1", sent_at: iso(T0) }, withNext)?.route_node === "hearing");
    t("お客様の次の通の後の文書は結ばない（窓の内でも）", ragDocTurnOf({ conversation_id: "c1", sent_at: iso(T0 + 2 * H) }, [{ ...withNext[0], turn_at: iso(T0 - H) }]) === null);
    t("次の通と同じ時刻の文書は結ばない", ragDocTurnOf({ conversation_id: "c1", sent_at: iso(T0 + H) }, withNext) === null);
    t("next_at が読めなければ窓で決める（10時間前は結ぶ・60時間前は結ばない）",
      ragDocTurnOf({ conversation_id: "c1", sent_at: iso(T0) }, [{ ...withNext[0], turn_at: iso(T0 - 10 * H), next_at: "壊れた" }])?.route_node === "hearing"
      && ragDocTurnOf({ conversation_id: "c1", sent_at: iso(T0) }, [{ ...withNext[0], next_at: "壊れた" }]) === null);
    const noBack = [
      { conversation_id: "c1", turn_at: iso(T0 - 30 * H), next_at: null, route_node: "hearing", route_substate: null },
      { conversation_id: "c1", turn_at: iso(T0 - 5 * H), next_at: iso(T0 - H), route_node: "proposing", route_substate: null },
    ];
    t("一番新しい番が外れたら古い番にさかのぼらない（古い番の文書ではない）", ragDocTurnOf({ conversation_id: "c1", sent_at: iso(T0) }, noBack) === null);
    t("文書の鍵（結べた番の駅と細かい状態）", same(ragDocKeyFor(doc, turns), { node: "proposing", sub: "cost_installment" }) && ragDocKeyFor({ conversation_id: "zz", sent_at: iso(T0) }, turns) === null);
    t("表の行の鍵は空白だけの欄を null に", same(ragDocKeyOf({ route_node: "  ", route_substate: " cost_installment " }), { node: null, sub: "cost_installment" }) && same(ragDocKeyOf(null), { node: null, sub: null }));
  }

  // ── ⑤ 今の番の鍵は呼ぶ所が #1890 の nearMapQueryOf（同じ鎖）で作って渡す＝その答えをそのまま q に渡せる ──
  {
    const ctxs = [
      { messages: [{ sender: "customer", text: "初期費用は分割でお支払いできますか" }] },
      { stage: "proposing", messages: [{ sender: "customer", text: "このお部屋の内覧はできますか" }, { sender: "staff", text: "物件をお送りしました" }] },
    ] as unknown as NearMapCtx[];
    const q1: RagSituationKey = nearMapQueryOf(ctxs[0]), q2: RagSituationKey = nearMapQueryOf(ctxs[1]);
    const rows = [R("a", 0.7), R("b", 0.62, q2.node, q1.sub)];
    t("nearMapQueryOf の答え（細かい状態）をそのまま q に渡すと、同じ細かい状態の行が寄る", !!q1.sub && same(ids(run(rows, q1).rows), ["b", "a"]), q1);
    t("nearMapQueryOf の答え（駅）をそのまま q に渡すと、同じ駅の行に加点", !!q2.node && run(rows, q2).credited === 1, q2);
    t("nearMapQueryOf の答えが空（{}）なら今の並び", same(ids(run(rows, nearMapQueryOf({} as NearMapCtx)).rows), ["a", "b"]));
    const self = readFileSync(join(ROOT, "app/lib/rag-situation-key.ts"), "utf8");
    t("このファイルは near-map-key を取り込まない（near-map-key の試験の「取り込むのは入口の2か所だけ」を守る）", !/["'](?:@\/app\/lib|\.)\/near-[a-z-]+["']/.test(self));
  }

  // ── ⑥ 呼ぶ所に入れていない・画面から届かない・DB と LLM と env を読まない ──
  {
    const SELF = "app/lib/rag-situation-key.ts";
    const src = readFileSync(join(ROOT, SELF), "utf8");
    const code = src.split("\n").filter((l) => !l.trimStart().startsWith("//")).join("\n");
    t("DB・LLM・env を読まない（supabase・fetch・process.env・openai・anthropic・deepseek の字がコードに無い）", !/supabase|fetch\(|process\.env|openai|anthropic|deepseek/i.test(code));
    t("画面の印（use client）が無い", !/["']use client["']/.test(src));
    const importers: string[] = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(join(ROOT, dir))) {
        if (e === "node_modules" || e === ".next" || e === ".git" || e === ".claude" || e === "__tests__") continue;
        const p = `${dir}/${e}`;
        const st = statSync(join(ROOT, p));
        if (st.isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(e) && p !== SELF && /rag-situation-key/.test(readFileSync(join(ROOT, p), "utf8"))) importers.push(p);
      }
    };
    for (const d of ["app", "components", "lib", "src"]) if (existsSync(join(ROOT, d))) walk(d);
    t("本番のコード（app・components・lib）から読まれない＝呼ぶ所に入れていない（試験だけ）", importers.length === 0, importers);
    const { importsOf, resolveSpec } = await import("../../../scripts/lib/merge-precheck");
    const SKIP = new Set(["node_modules", ".next", ".git", "chrome-extension", "scripts", "tests", "public", ".claude", "__tests__"]);
    const roots: string[] = [];
    const walkTsx = (dir: string) => {
      for (const e of readdirSync(join(ROOT, dir))) {
        if (SKIP.has(e)) continue;
        const p = `${dir}/${e}`;
        const st = statSync(join(ROOT, p));
        if (st.isDirectory()) walkTsx(p);
        else if (/\.tsx$/.test(e)) roots.push(p);
      }
    };
    for (const d of ["app", "components", "lib", "src"]) if (existsSync(join(ROOT, d))) walkTsx(d);
    const has = (p: string) => existsSync(join(ROOT, p)) && statSync(join(ROOT, p)).isFile();
    const seen = new Set<string>(roots);
    let wave = roots.slice();
    while (wave.length) {
      const next: string[] = [];
      for (const f of wave) {
        let s = "";
        try { s = readFileSync(join(ROOT, f), "utf8"); } catch { continue; }
        for (const spec of importsOf(f, s).specs) {
          const r = resolveSpec(f, spec, has);
          if (!r || seen.has(r)) continue;
          seen.add(r);
          next.push(r);
        }
      }
      wave = next;
    }
    t(`画面（.tsx ${roots.length}本）から届かない`, roots.length > 20 && !seen.has(SELF));
    t("（自己点検）辿りは取り込みを辿る（届いたファイルが頭の数より多い）", seen.size > roots.length, { reached: seen.size, roots: roots.length });
    t("（自己点検）ROOT は倉庫の根", existsSync(join(ROOT, "app/lib/brain-core.ts")));
  }

  // ── 自己点検（悪い入力で止まるか） ──
  {
    const q = { node: "proposing", sub: null };
    const rows = [R("a", 0.7), R("b", 0.66, "proposing")];
    const inverted = rerankBySituation(rows, { scoreOf: (r) => r.sim, keyOf: (r) => r.key, q, w: { node: -0.05, sub: -0.1 } });
    t("（自己点検）重みを逆にすると同じ駅の行は寄らない", same(ids(inverted.rows), ["a", "b"]));
    const wrongKey = rerankBySituation(rows, { scoreOf: (r) => r.sim, keyOf: () => ({ node: "estimate", sub: null }), q });
    t("（自己点検）文書の鍵が違う駅なら寄らない", same(ids(wrongKey.rows), ["a", "b"]) && wrongKey.credited === 0);
  }

  console.log(`rag-situation-key: ${pass} ok / ${fail} ng`);
  process.exitCode = fail ? 1 : 0;
})().catch((e) => { console.error(e); process.exitCode = 1; });
