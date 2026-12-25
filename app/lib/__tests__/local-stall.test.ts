// 実行: npx tsx app/lib/__tests__/local-stall.test.ts
// 2026-12-24 作業員W1（台帳 #1630・竹内さんの決め KB 22c3d6c9）: 外からの見張り＝手元の仕事の記録が止まったら竹内さんの LINE に1通だけ。
//   止まっている／動いている／止まって1通送った後（重ねない）／動き出した後にまた止まった（もう1通）を純関数で見る。時刻はすべて合成
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  localStallMode, localStallSignals, evaluateLocalStall, planLocalStall, localStallLineText, localStallDue,
  LOCAL_SIGNAL_DEF, LOCAL_STALL_KIND, type LocalSignalRead, type LocalStallOpen,
} from "../local-stall";
import { ANOMALY_LABEL } from "../ops-anomaly";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, note = "") { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${note}`); } }
const H = 3_600_000;
const NOW = Date.parse("2026-12-14T00:00:00.000Z"); // 12/14 09:00（日本時間）
const ago = (h: number) => new Date(NOW - h * H).toISOString();
const reads = (scriptsH: number | null, examH: number | null, ok: [boolean, boolean] = [true, true]): LocalSignalRead[] => [
  // 読めなかった記録は時刻を持たない（local-stall-server の readLocalSignals と同じ）
  { key: "scripts", lastAt: !ok[0] || scriptsH == null ? null : ago(scriptsH), readOk: ok[0] },
  { key: "exam", lastAt: !ok[1] || examH == null ? null : ago(examH), readOk: ok[1] },
];

console.log("スイッチ");
t("既定 dry（ログに1行だけ）", localStallMode({}) === "dry");
t("on・off", localStallMode({ LOCAL_STALL_WATCH: "on" }) === "on" && localStallMode({ LOCAL_STALL_WATCH: " OFF " }) === "off");
t("知らない値は dry", localStallMode({ LOCAL_STALL_WATCH: "yes" }) === "dry");
t("見る記録の既定は scripts と exam", JSON.stringify(localStallSignals({})) === JSON.stringify(["scripts", "exam"]));
t("LOCAL_STALL_SIGNALS で選べる（知らない名前は捨てる・全部知らなければ既定）",
  JSON.stringify(localStallSignals({ LOCAL_STALL_SIGNALS: "scripts" })) === JSON.stringify(["scripts"])
  && JSON.stringify(localStallSignals({ LOCAL_STALL_SIGNALS: "work_log, exam" })) === JSON.stringify(["exam"])
  && JSON.stringify(localStallSignals({ LOCAL_STALL_SIGNALS: "work_log" })) === JSON.stringify(["scripts", "exam"]));
t("線: 台本 26時間・試験 36時間", LOCAL_SIGNAL_DEF.scripts.hours === 26 && LOCAL_SIGNAL_DEF.exam.hours === 36);

console.log("動いている（止まりにしない）");
t("朝の台本 3時間前・試験 10時間前", !evaluateLocalStall(reads(3, 10), NOW).stalled);
t("台本の一番長い普段の空き 24時間（12/05 22時→12/06 22時の形）", !evaluateLocalStall(reads(24, 5), NOW).stalled);
t("試験の一番長い普段の空き 25時間（12/07 10時→12/08 11時の形）", !evaluateLocalStall(reads(5, 25), NOW).stalled);
t("DB を読めなかった記録は止まりに数えない（サーバー側の失敗）", !evaluateLocalStall(reads(null, null, [false, false]), NOW).stalled);

console.log("止まっている");
{
  const v = evaluateLocalStall(reads(27, 17), NOW);
  t("台本が 26時間を超えた（12/14 08時に分かる形）", v.stalled && v.signals[0].stale && !v.signals[1].stale, JSON.stringify(v));
  t("理由: どの記録が何時間ないか", v.why.includes("朝晩の台本の記録") && v.why.includes("27時間ない") && !v.why.includes("夜の試験"), v.why);
}
t("試験だけ止まった（11/15〜18 の週の上限でセッションが止まった形・台本は動いていた）", evaluateLocalStall(reads(10, 40), NOW).stalled);
t("読めて行が無い（見る期間に1行も無い）も止まり", (() => { const v = evaluateLocalStall(reads(null, 3), NOW); return v.stalled && v.signals[0].ageH === null && v.why.includes("見る期間に無い"); })());
t("見る記録を scripts だけにすると試験の止まりは数えない", !evaluateLocalStall(reads(3, 100), NOW, ["scripts"]).stalled);

console.log("知らせの1通（事実だけ・原因の当て推量なし）");
{
  const v = evaluateLocalStall(reads(27, 17), NOW);
  const s = localStallLineText(v);
  t("見出し・記録ごとの最後の時刻と何時間前・どれが線を超えたか", s.startsWith("⚠ 手元の仕事の記録が止まっています") && s.includes("朝晩の台本の記録（quality_daily の source が scripts/）: 最後 12/13 06:00（27時間前） ← 26時間を超えた") && s.includes("夜の試験の記録（exam_runs）: 最後 12/13 16:00（17時間前）"), s);
  t("原因を書かない（鍵・PC・セッション・env の語なし）", !/鍵|PC|ＰＣ|パソコン|セッション|env|落ち|故障/.test(s), s);
  t("重ねて送らない事・また止まったら送る事を書く", s.includes("重ねて送りません") && s.includes("もう1通"));
  const r = localStallLineText(evaluateLocalStall(reads(null, 3, [true, false]), NOW));
  t("行が無い・読めなかった記録もそのまま書く", r.includes("見る期間に記録なし") && r.includes("読めなかった"), r);
}

console.log("止まって1通送った後（重ねない）・動き出した後にまた止まった（もう1通）");
{
  const stalled = evaluateLocalStall(reads(30, 30), NOW);
  const moving = evaluateLocalStall(reads(2, 2), NOW);
  t("止まった＋開いた行なし → 行を足して送る", JSON.stringify(planLocalStall(null, stalled)) === JSON.stringify({ action: "insert", notify: true }));
  t("止まったまま＋送った行 → 更新だけ（送らない）", JSON.stringify(planLocalStall({ id: "a", notified: ["table", "line"] }, stalled)) === JSON.stringify({ action: "update", notify: false }));
  t("止まったまま＋送れていない行 → 送り直す", JSON.stringify(planLocalStall({ id: "a", notified: ["table"] }, stalled)) === JSON.stringify({ action: "update", notify: true }));
  t("動き出した＋開いた行 → 閉じる（送らない）", JSON.stringify(planLocalStall({ id: "a", notified: ["table", "line"] }, moving)) === JSON.stringify({ action: "resolve", notify: false }));
  t("動いている＋開いた行なし → 何もしない", JSON.stringify(planLocalStall(null, moving)) === JSON.stringify({ action: "none", notify: false }));
  // 毎時の回を並べて、開いた行（サーバー側の印）を持ち回る: 動く→止まる（3回）→動く→止まる（2回）→動く
  let open: LocalStallOpen = null, sends = 0, inserts = 0, resolves = 0;
  const seq = [moving, stalled, stalled, stalled, moving, stalled, stalled, moving];
  for (const v of seq) {
    const p = planLocalStall(open, v);
    if (p.action === "insert") { inserts++; open = { id: `r${inserts}`, notified: ["table"] }; }
    if (p.action === "resolve") { resolves++; open = null; }
    if (p.notify && open) { sends++; open = { ...open, notified: [...(open.notified ?? []), "line"] }; }
  }
  t("止まりごとに1通だけ（2回止まって2通・行も2本・閉じたのも2回）", sends === 2 && inserts === 2 && resolves === 2, JSON.stringify({ sends, inserts, resolves }));
  // 1通目の送りが失敗した時: 次の回に1回だけ送り直す
  let open2: LocalStallOpen = null, tries = 0, delivered = 0;
  for (const [i, v] of [stalled, stalled, stalled].entries()) {
    const p = planLocalStall(open2, v);
    if (p.action === "insert") open2 = { id: "x", notified: ["table"] };
    if (p.notify && open2) { tries++; if (i > 0) { delivered++; open2 = { ...open2, notified: ["table", "line"] }; } }
  }
  t("送れなかった時は次の回に送り直し、届いた後は重ねない", tries === 2 && delivered === 1, JSON.stringify({ tries, delivered }));
}

console.log("毎時1回");
t("毎時0〜4分の回だけ", localStallDue(Date.parse("2026-12-14T03:04:59Z")) && !localStallDue(Date.parse("2026-12-14T03:05:00Z")) && !localStallDue(Date.parse("2026-12-14T03:55:00Z")));

console.log("構造");
{
  t("ops-anomaly の見張りの種類に local_stall は無い（あちらがこの行を開け閉めしない）", !Object.prototype.hasOwnProperty.call(ANOMALY_LABEL, LOCAL_STALL_KIND) && LOCAL_STALL_KIND === "local_stall");
  const route = readFileSync(join(__dirname, "..", "..", "api", "cron", "ops-anomaly", "route.ts"), "utf8");
  const iLs = route.indexOf("runLocalStallWatch("), iOff = route.indexOf('if (mode === "off"');
  t("cron: OPS_ANOMALY_WATCH が off でも先に動く（off の返しより前）", iLs > 0 && iOff > 0 && iLs < iOff);
  t("cron: 毎時1回か ?local_stall=1・?dry=1 は dry", route.includes("localStallDue(Date.now())") && route.includes('searchParams.get("local_stall") === "1"') && /get\("dry"\) === "1" \? "dry" : lsMode/.test(route));
  t("cron: 失敗しても異常の見張りは止めない（try の中）", /try \{\s*const ls = await import\("@\/app\/lib\/local-stall-server"\)/.test(route));
  const srv = readFileSync(join(__dirname, "..", "ops-anomaly-server.ts"), "utf8");
  t("画面の上の印（スタッフの画面）に local_stall を出さない", /\.neq\("kind", "local_stall"\)/.test(srv));
  const ls = readFileSync(join(__dirname, "..", "local-stall-server.ts"), "utf8");
  t("書き: 足す→送る→送れた印の順（足せない時は送らない）", ls.indexOf(".insert({ kind: LOCAL_STALL_KIND") > 0 && ls.indexOf(".insert({ kind: LOCAL_STALL_KIND") < ls.indexOf("pushOwnerLine(db, localStallLineText"));
  t("宛先は ops-anomaly と同じ（YUMA の会話の id から・売上番長グループに送らない）", ls.includes("anomalyLineConversation(env)") && ls.includes("anomalyLineTargetFrom(row, env)") && !ls.includes("LINE_STAFF_GROUP_ID") && !ls.includes("LINE_HANBANCYO"));
  t("dry は表に書かない・送らない", /if \(o\.mode !== "on"\) \{[\s\S]{0,300}return \{ mode: o\.mode, verdict, plan: null, sent: false/.test(ls));
}

console.log(`\n${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
