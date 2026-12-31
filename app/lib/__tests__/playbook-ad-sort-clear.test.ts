/**
 * 手順書に AD 並べ替え（①並べ替え→②AD→③高→低→④PDF）がわかりやすく載るか
 * npx tsx app/lib/__tests__/playbook-ad-sort-clear.test.ts
 */
import {
  PLAYBOOK_BUILD_V,
  PLAYBOOK_FLOW_SERIES,
  PLAYBOOK_LIST_AD_SORT_STEPS,
  PLAYBOOK_MAX_STEPS,
  buildPlaybook,
} from "../action-playbook";
import { AUTO_RULES } from "../auto-procedure-rules";
import { branchesOf } from "../loop-flow-map";

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg);
}

assert(PLAYBOOK_BUILD_V >= 8, "build_v >= 8");
// 2026-12-26 統括役（全部の試験の晩・main で落ちていた）: 手の数を 8（④の場合分けが3つの頃）で決め打ちしていた。
//   2.8.360 で ④の4（検索後に物件取得が始まらない＝0件・acquire_timeout_no_rows）が流れの地図に入って 9 になった。
//   ④から先は地図（loop-flow-map.ts の list_press の分かれ道）から作る決まり（2026-11-27 竹内さん）なので、数も地図から決める:
//   ①②③（並べ替え）＋④（物件取得）＋④の場合分け（地図の分かれ道の数）＋⑤客完了→リセット
const listBranches = branchesOf("list_press").length;
assert(listBranches >= 3, "④の場合分けは3つ以上（全部送付済み・次頁も・0件）");
assert(PLAYBOOK_LIST_AD_SORT_STEPS.length === 3 + 1 + listBranches + 1, "①〜③の AD 手＋④＋④の場合分け（地図の分かれ道の数）＋⑤客完了→リセット");
assert(PLAYBOOK_LIST_AD_SORT_STEPS.filter((s) => /^④の\d/.test(s)).length === listBranches, "④の k は地図の分かれ道の数だけ（通し番号にしない）");
assert(/^⑤客完了/.test(PLAYBOOK_LIST_AD_SORT_STEPS[PLAYBOOK_LIST_AD_SORT_STEPS.length - 1]), "最後は⑤客完了（合流）");
assert(PLAYBOOK_LIST_AD_SORT_STEPS[0].includes("並べ替え"), "step1");
assert(PLAYBOOK_LIST_AD_SORT_STEPS[1].includes("AD"), "step2");
assert(PLAYBOOK_LIST_AD_SORT_STEPS[2].includes("高→低"), "step3");
assert(PLAYBOOK_LIST_AD_SORT_STEPS[3].includes("印刷用PDF"), "step4");

const sortAd = PLAYBOOK_FLOW_SERIES.find((p) => p.id === "sort_ad");
assert(!!sortAd, "flow has sort_ad");
assert(/①並べ替え→②AD→③高→低/.test(String(sortAd?.label || "")), "sort_ad label clear");

const after = PLAYBOOK_FLOW_SERIES.find((p) => p.id === "after_search");
assert(!!after && after.next === "sort_ad", "after_search → sort_ad");

const adRule = AUTO_RULES.find((r) => r.id === "ad_sort_hover");
assert(!!adRule, "ad_sort_hover rule");
assert(/①/.test(String(adRule?.text)) && /②/.test(String(adRule?.text)) && /③/.test(String(adRule?.text)), "rule numbered");
assert(/検索把握/.test(String(adRule?.text)) && /物件取得の前/.test(String(adRule?.text)), "rule places in flow");

const pb = buildPlaybook({
  generated_at: new Date().toISOString(),
  scene_flows: [
    { scene: "list", runs: 5, ops: 5, steps: ["印刷用PDF🧠88通す", "印刷用PDF"], variants: 1 },
    { scene: "search", runs: 5, ops: 2, steps: ["検索"], variants: 1 },
  ],
  points: { "左の高→低｜span.sort_detail": { x: 0.15, y: 0.47, n: 5 } },
  opens: {},
  next: {},
});
assert(pb.build_v >= 8, "pb build");
const list = pb.scenes.find((s) => s.scene === "list");
assert(!!list, "list scene");
assert(list!.steps.some((t) => /①並べ替え/.test(t)), "list has ①");
assert(list!.steps.some((t) => /②.*AD/.test(t)), "list has ②AD");
assert(list!.steps.some((t) => /③.*高→低/.test(t)), "list has ③");
assert(list!.steps.length <= PLAYBOOK_MAX_STEPS, "within max");
assert(list!.rules.includes("ad_sort_hover"), "list rules ad_sort_hover");
assert(pb.rules.some((r) => r.id === "ad_sort_hover"), "playbook rules include ad_sort");
assert(pb.flow_series.some((p) => p.id === "sort_ad"), "flow_series sort_ad");

// 長い list でも上限を守る
const long = buildPlaybook({
  scene_flows: [{ scene: "list", runs: 4, ops: 30, steps: Array.from({ length: 40 }, (_, i) => `s${i}`), variants: 1 }],
});
assert(long.scenes[0].steps.length === PLAYBOOK_MAX_STEPS, "long list capped");
assert(long.scenes[0].steps[0].includes("①並べ替え"), "AD guide stays first");

console.log("playbook-ad-sort-clear.test OK");
