/**
 * 2.8.376: 最後の客の第2希望を送り終えたら完了にする。第1希望の古い完了印で第2希望を繰り返さない。
 *   本番 2026-12-20 #1774→#1775: 最後の客の第2希望の送付中に裏が起き直し、
 *   第1希望の「客完了・検索済み・リセット済み」の印（20分有効）を見て「第1希望済・件数少→第2希望」をまた始めた。
 *   node tests/chrome-extension/tier2-last-customer-done-v28376.test.js
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const root = path.join(__dirname, "../..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const bg = read("chrome-extension/background.js");
const bn = read("app/lib/ext-reflect-bottlenecks.ts");
const layer = read("app/lib/layer-upstream-sweep.ts");
const verify = read("app/lib/ext-latest-improve-verify.ts");
const deep = read("app/lib/deep-cause-checklist.ts");

let fail = 0;
function ok(name, cond) {
  if (cond) console.log("  OK " + name);
  else {
    fail++;
    console.log("  NG " + name);
  }
}

function extractFn(src, name) {
  const re = new RegExp("(async\\s+)?function\\s+" + name + "\\s*\\(");
  const m = re.exec(src);
  if (!m) throw new Error("関数が無い: " + name);
  let i = src.indexOf("{", m.index);
  let depth = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === "{") depth++;
    else if (src[j] === "}") {
      depth--;
      if (depth === 0) return src.slice(m.index, j + 1);
    }
  }
  throw new Error("閉じ括弧が無い: " + name);
}

const names = [
  "_stampLastPsReset", "_thisCidResetOk", "_stampCustomerDone", "_thisCidCustomerDone",
  "_tier2StartedAt", "_isBeforeOpenTier2", "_stampLastSearchDone", "_stampTierProgress",
  "_tierProgressOf", "_lastSearchDoneOf", "_bulkSameCidSearchOpen", "_bulkFinishedPlan",
];
const code = names.map((n) => extractFn(bg, n)).join("\n");

function makeBox() {
  let now = 1_000_000;
  const store = {};
  const box = {
    self: {},
    Date: { now: () => now },
    console,
    chrome: {
      storage: {
        session: {
          get: async (k) => {
            const keys = Array.isArray(k) ? k : [k];
            const out = {};
            keys.forEach((x) => { if (store[x] !== undefined) out[x] = store[x]; });
            return out;
          },
          set: (o) => { Object.assign(store, o); },
        },
      },
    },
    _fetchOneCustomerById: async () => ({ id: "c1" }),
  };
  box.self.AxlxConditionTiers = {
    apply: () => ({ hasRetry: true, minResults: 5 }),
    shouldRetry: (min, count) => Number(count) < Number(min),
    decideRetry: (o) => {
      const n = o && o.sentCount != null ? Number(o.sentCount) : null;
      const need = !!(o && o.hasRetry && !o.alreadyTier2 && Number(o.rank) !== 2 && !o.countUnknown && n != null && n < Number(o.minResults || 5));
      return { needTier2: need, branch: need ? "tier2" : "enough", count: n, countFrom: "sent", minResults: 5 };
    },
  };
  box.tick = (ms) => { now += ms; };
  box.store = store;
  box.restartSw = () => {
    box.self._axlxLastPsReset = null;
    box.self._axlxCustomerDone = null;
    box.self._axlxTierProgress = null;
    box.self._axlxLastSearchDone = null;
  };
  vm.createContext(box);
  vm.runInContext(code, box);
  return box;
}

(async () => {
  console.log("■ tier2-last-customer-done-v28376");

  // 本番の流れ: 第1希望 2件で送付・リセット → 第2希望を入れ始める → 送付中に裏が起き直す
  const b = makeBox();
  b._stampTierProgress("c1", 1, 0);
  b._stampLastSearchDone("c1", 2, 1);
  b.tick(1000);
  b._stampCustomerDone("c1");
  b._stampLastPsReset("c1", { ok: true });
  b.tick(5000);
  let plan = await b._bulkFinishedPlan("c1");
  ok("第1希望 2件で済んだ → 第2希望へ（今まで通り）", plan.finished && plan.needTier2);

  b._stampTierProgress("c1", 2, 1);
  const tp1 = await b._tierProgressOf("c1");
  ok("第2希望を入れ始めた時刻と回数を持つ", tp1.t2At > 0 && tp1.t2Tries === 1);
  b.tick(60_000);
  b.store.axlx_pending_auto_send = { customerId: "c1", ts: b.Date.now() };
  b.tick(60_000);
  b.restartSw();
  plan = await b._bulkFinishedPlan("c1");
  ok("第2希望の途中は第1希望の完了印で『済み・第2希望へ』と見ない", !plan.finished && !plan.needTier2);
  ok("第2希望の途中、第1希望のリセット印は数えない", (await b._thisCidResetOk("c1")) === false);
  ok("第2希望の途中、第1希望の客完了は数えない", (await b._thisCidCustomerDone("c1")) === false);
  ok("第2希望で押した検索は送付中として入れ直さない", (await b._bulkSameCidSearchOpen("c1")) === true);

  // 第2希望の検索が済んだ → まだ送付中（第1希望の印が生き返らない）
  b._stampTierProgress("c1", 2, 2);
  b._stampLastSearchDone("c1", 3, 2);
  b.tick(1000);
  plan = await b._bulkFinishedPlan("c1");
  ok("第2希望の検索のあと送付前は、済んだ客と見ない", plan.searched && !plan.finished);
  ok("第2希望の検索が済んでも回数は増えない", (await b._tierProgressOf("c1")).t2Tries === 1);

  // 第2希望の送付が済んだ → 完了。件数が線未満でも第2希望をまたしない
  b._stampCustomerDone("c1");
  plan = await b._bulkFinishedPlan("c1");
  ok("第2希望の送付が済んだら完了・第2希望を繰り返さない", plan.finished && !plan.needTier2 && plan.tierRank === 2);
  ok("リセット未確認なら、まだリセット済みではない", (await b._thisCidResetOk("c1")) === false);
  b._stampLastPsReset("c1", { ok: true });
  ok("第2希望のあとのリセットは数える", (await b._thisCidResetOk("c1")) === true);

  // 第2希望を2回入れても終わりの印が来ない回
  const c = makeBox();
  c._stampTierProgress("c2", 2, 1);
  c.tick(1000);
  c._stampTierProgress("c2", 2, 1);
  ok("第2希望を入れ直すと回数が増える", (await c._tierProgressOf("c2")).t2Tries === 2);

  ok("3回目は入れず第2希望で完了", /第2希望を2回入れた → 3回目はしない/.test(bg)
    && /Number\(_tpResume\.t2Tries \|\| 0\) >= 2/.test(bg));
  ok("送付済み・リセット未確認ならリセットしてこの客を完了（待ち続けない）",
    /第2希望の送付済み・リセット未確認→リセットしてこの客を完了/.test(bg)
    && /_postSendClearOrReset\(_cidSkip, _ridT2Fin\)/.test(bg));

  ok("bn", /id: "tier2_stale_tier1_marks"/.test(bn));
  ok("層", /tier2_stale_tier1_marks:\s*"handoff_next"/.test(layer));
  ok("最新ゲート", /tier2-last-customer-done-v28376\.test\.js/.test(verify));
  ok("取りこぼし型", /第1希望の古い完了印で第2希望を何度も入れ直していた（2\.8\.376）/.test(deep));

  if (fail) {
    console.log("FAIL " + fail);
    process.exit(1);
  }
  console.log("tier2-last-customer-done-v28376.test OK");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
