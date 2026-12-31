// 実行: npx tsx scripts/lib/__tests__/fit-why.test.ts
// 2026-12-25 作業員W1（台帳 #1667 ③・当てはめの輪 #1721 (e)）: なぜの正解（考え方・考えの id）・当て方・数え・#1727 の原因→外れた層。値はすべて合成
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { FIT_WHY_MODES, FIT_WHY_MAX_THOUGHTS, fitWhyGoldOf, fitWhyMatch, fitWhyCount, fitWhyLine, thoughtMissOf, THOUGHT_ORDER_PAIRS } from "../fit-why";
import { STRATEGY_MODE_JA, STRATEGY_THOUGHT_LINKS, strategyLeaf } from "../../../app/lib/strategy-table";
import { seedThoughts } from "../second-takeuchi-thoughts";
import { MISS_NET_ORDER } from "../../../app/lib/aix-miss-layer";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, note = "") { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${note}`); } }

console.log("正解");
{
  const g = fitWhyGoldOf({ strategy: { mode: "check" } }, [
    { thought_id: "or:check_before_estimate", side: "yes" }, { thought_id: "ax:timing", side: "no" }, { thought_id: "or:check_before_estimate", side: "yes" },
    { thought_id: "pr:no_push", side: "guard" }, { thought_id: "BAD id", side: "yes" },
  ]);
  t("考え方は作戦の欄の mode", g.mode === "check");
  t("考えは yes と no の側（guard は入れない・形の違う id は入れない・重ならない・並びは決まる）", g.thoughts.join() === "ax:timing,or:check_before_estimate", g.thoughts.join());
  t("5つの外の考え方・欄の無い問題・行の無い問題は正解なし", fitWhyGoldOf({ strategy: { mode: "push" } }, []).mode === null && fitWhyGoldOf(null, []).mode === null && fitWhyGoldOf({ strategy: null }, []).thoughts.length === 0);
}

console.log("当て方");
{
  const g = { mode: "check" as const, thoughts: ["ax:timing", "or:check_before_estimate"] };
  t("同じ考え方＝当たり・違う＝外れ", fitWhyMatch({ mode: "check" }, g).mode === "hit" && fitWhyMatch({ mode: "cheap" }, g).mode === "miss");
  t("予測の考え方が5つの外・無い＝予測なし／正解なし＝測れない", fitWhyMatch({ mode: "進める" }, g).mode === "no_pred" && fitWhyMatch({}, g).mode === "no_pred" && fitWhyMatch({ mode: "check" }, { mode: null, thoughts: [] }).mode === "no_gold");
  t("予測の考えのどれかが正解に入れば当たり", fitWhyMatch({ thoughts: ["pr:no_push", "ax:timing"] }, g).thought === "hit");
  t("入らなければ外れ・形の違う id だけなら予測なし・正解の行なし＝測れない", fitWhyMatch({ thoughts: ["pr:no_push"] }, g).thought === "miss" && fitWhyMatch({ thoughts: ["timing", ""] }, g).thought === "no_pred" && fitWhyMatch({ thoughts: ["ax:timing"] }, { mode: "check", thoughts: [] }).thought === "no_gold");
  t(`考えの id は ${FIT_WHY_MAX_THOUGHTS}つまで読む（4つ目で当たっても外れ＝たくさん並べて当てない）`, fitWhyMatch({ thoughts: ["pr:no_push", "pr:simple", "pr:privacy", "ax:timing"] }, g).thought === "miss");
  t("重なった id は1つに数えてから3つ", fitWhyMatch({ thoughts: ["pr:no_push", "pr:no_push", "pr:simple", "ax:timing"] }, g).thought === "hit");
}

console.log("数えと1行");
{
  const c = fitWhyCount([
    { mode: "hit", thought: "hit" }, { mode: "miss", thought: "no_gold" }, { mode: "no_pred", thought: "miss" }, { mode: "no_gold", thought: "no_gold" },
  ]);
  t("数え（当たり・外れ・正解なし・予測なし）", c.mode.hit === 1 && c.mode.miss === 1 && c.mode.noPred === 1 && c.mode.noGold === 1 && c.thought.hit === 1 && c.thought.miss === 1 && c.thought.noGold === 2 && c.thought.noPred === 0);
  const line = fitWhyLine(c);
  t("分母は正解のある回（予測なしも分母・外れの側）・測れないは別に出す", line.includes("考え方 33.3%（1/3・予測なし 1・測れない 1）") && line.includes("考え 50%（1/2・測れない 2）"), line);
  t("正解のある回が0なら —（0% と言わない）", fitWhyLine(fitWhyCount([{ mode: "no_gold", thought: "no_gold" }])).includes("考え方 —（0/0・測れない 1）"));
}

console.log("#1727 の原因 → 外れた層と考え");
{
  t("順番の外れ: 見積書→実際は物件確認した＝見積の前の確認の考え", JSON.stringify(thoughtMissOf("H5", "estimate_sheet", "aix:property_check_result/available")) === JSON.stringify({ layer: "order", thought: "or:check_before_estimate" }));
  t("順番の外れ: 内覧の案内→実際は待ち合わせ＝日にちが決まったら待ち合わせの考え", thoughtMissOf("H5", "aix:viewing_invite", "meeting_place").thought === "or:place_after_date_fixed");
  t("ほかの順番の外れは層だけ（考えは不明）・逆向きの組は当てない", thoughtMissOf("H5", "property_check_result", "estimate_sheet").thought === null && thoughtMissOf("H5", "property_check_result", "estimate_sheet").layer === "order");
  t("順番の対は重ならない（同じ組が2回無い）・考えは順番の種類", new Set(THOUGHT_ORDER_PAIRS.map((p) => `${p.brain}>${p.actual}`)).size === THOUGHT_ORDER_PAIRS.length && THOUGHT_ORDER_PAIRS.every((p) => p.thought.startsWith("or:")));
  t("順番の対はどれも H5 で当たる", THOUGHT_ORDER_PAIRS.every((p) => thoughtMissOf("H5", p.brain, p.actual).thought === p.thought));
  t("片側だけ合う組は当てない（見積書→内覧日調整・見積書→待ち合わせ）", thoughtMissOf("H5", "estimate_sheet", "viewing_invite").thought === null && thoughtMissOf("H5", "estimate_sheet", "meeting_place").thought === null);
  {
    const aixOfThought = (id: string): Set<string> => {
      const link = STRATEGY_THOUGHT_LINKS.find((x) => x.id === id);
      if (!link || link.leaves === "all") return new Set();
      return new Set(link.leaves.flatMap((leaf) => { const l = strategyLeaf(leaf); return l ? [...l.moves, ...(l.alt ?? [])] : []; }).flatMap((m) => (m.kind === "aix" ? [m.aix] : [])));
    };
    const bad = THOUGHT_ORDER_PAIRS.filter((p) => { const s = aixOfThought(p.thought); return !s.has(p.brain) || !s.has(p.actual); }).map((p) => p.thought);
    t("順番の対の2つの AIX は、作戦の表でその考えを結んだ葉の手に両方ある", bad.length === 0, bad.join("・"));
    t("自己点検: 結びの無い考えは空（どの対も素通りしない）", aixOfThought("or:no_such_thought").size === 0);
  }
  t("位置＝段の軸・上書き＝固定の規則にしない原則・意味と材料＝材料", thoughtMissOf("H3").thought === "ax:stage" && thoughtMissOf("H3").layer === "axis" && thoughtMissOf("H6").thought === "pr:no_fixed_rule" && thoughtMissOf("H6").layer === "principle" && thoughtMissOf("H1").layer === "material" && thoughtMissOf("H2").layer === "material" && thoughtMissOf("H2").thought === null);
  t("行き先・印の揺れ・時間切れ・不明・無しは層も考えも null（推測で埋めない）", (["H4", "H7", "H8", "unknown"] as const).every((c) => thoughtMissOf(c).layer === null && thoughtMissOf(c).thought === null) && thoughtMissOf(null).layer === null);
}

console.log("自己点検（構造）");
{
  t("考え方の5つは作戦の表の StrategyMode と同じ集まり", [...FIT_WHY_MODES].sort().join() === Object.keys(STRATEGY_MODE_JA).sort().join());
  const ids = new Set(seedThoughts().map((s) => s.id));
  const named = [...MISS_NET_ORDER, "unknown" as const].flatMap((c) => [thoughtMissOf(c, "estimate_sheet", "property_check_result").thought, thoughtMissOf(c, "viewing_invite", "meeting_place").thought, thoughtMissOf(c).thought]).filter((x): x is string => !!x);
  t("外れた考えの id はどれも考えの種にある（無い考えの名を出さない）", named.length >= 4 && named.every((x) => ids.has(x)), named.filter((x) => !ids.has(x)).join());
  const src = readFileSync(join(__dirname, "../../../app/api/migrate-schema/route.ts"), "utf8");
  const m = /miss_layer TEXT CHECK \(miss_layer IN \(([^)]*)\)\)/.exec(src);
  const allowed = m ? m[1].split(",").map((x) => x.trim().replace(/^'|'$/g, "")) : [];
  const layers = [...MISS_NET_ORDER, "unknown" as const].map((c) => thoughtMissOf(c, "estimate_sheet", "property_check_result").layer).filter((x): x is NonNullable<typeof x> => !!x);
  t("外れた層はどれも表の CHECK（migrate-schema の miss_layer）の値", allowed.length >= 5 && layers.length >= 3 && layers.every((x) => allowed.includes(x)), `${allowed.join()}｜${layers.join()}`);
  t("原因の網の8つを全部通しても投げない", [...MISS_NET_ORDER].every((c) => { try { thoughtMissOf(c); return true; } catch { return false; } }));
}

console.log(`\n${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
