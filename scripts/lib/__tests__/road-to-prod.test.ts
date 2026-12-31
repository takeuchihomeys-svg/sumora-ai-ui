// scripts/lib/road-to-prod.ts の試験（2026-12-25 作業員W1・台帳 #1641）＋夜の台本 scripts/compound-road-daily.ts の読む欄と出す行を文字で読む（DB なし・値は作った値）
// 実行: npx tsx scripts/lib/__tests__/road-to-prod.test.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  rolloutStationOf, stationOf, reasonKeyOf, reasonJaOf, blockerBucketOf, buildToOnOf, roadOf, checkRoad, roadGapsOf, roadMorningLine,
  ROAD_STATIONS, WIP_STATIONS, JAM_STATIONS, WIP_CAP, WIP_EXEMPT, type RoadItem, type Road,
} from "../road-to-prod";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, d?: unknown) => { if (ok) pass++; else { fail++; console.log("  NG  " + name + (d !== undefined ? "  " + JSON.stringify(d) : "")); } };
const NOW = Date.parse("2026-12-25T00:00:00Z");
const iso = (daysAgo: number) => new Date(NOW - daysAgo * 86_400_000).toISOString();
let seq = 1;
const I = (o: Partial<RoadItem> = {}): RoadItem => ({ id: seq++, stage: "built_off", switchName: "TEST_SWITCH", owner: "作業員T", createdAt: iso(20), doneAt: null, blocker: null, events: [], rollout: null, inMain: true, offReason: null, refusal: null, ...o });

// ── 段の表の段 → 駅 ──
t("段の表: all・pct:100 → 全部／pct:50・pct:80 → 5割／pct:10・pct:30 → 1割／pct:5・shadow → 最初の段", rolloutStationOf("all") === "all" && rolloutStationOf("pct:100") === "all" && rolloutStationOf("pct:50") === "pct50" && rolloutStationOf("pct:80") === "pct50" && rolloutStationOf("pct:10") === "pct10" && rolloutStationOf("pct:30") === "pct10" && rolloutStationOf("pct:5") === "stage_first" && rolloutStationOf("shadow") === "stage_first");
t("段の表: off・pct:0・読めない段 → null（台帳の段で決める）", rolloutStationOf("off") === null && rolloutStationOf("pct:0") === null && rolloutStationOf("PCT") === null && rolloutStationOf(null) === null);

// ── 1行の駅（上から）──
const st = (o: Partial<RoadItem>) => { const s = stationOf(I(o)); return "station" in s ? s.station : `off:${s.off}`; };
t("スイッチの無い行 → 道の外 no_switch", st({ switchName: null }) === "off:no_switch" && st({ switchName: "  " }) === "off:no_switch");
t("done → 閉じた（段の表が all でも閉じたが先）", st({ stage: "done", rollout: { stage: "all", updatedAt: iso(3) } }) === "closed");
t("dropped・todo・building → 道の外（段の表があっても作る前は道に乗せない）", st({ stage: "dropped" }) === "off:dropped" && st({ stage: "todo", rollout: { stage: "pct:10", updatedAt: iso(1) } }) === "off:before_build" && st({ stage: "building" }) === "off:before_build");
t("段の表に off でない段 → 段の駅（台帳が built_off でも on でも）", st({ stage: "built_off", rollout: { stage: "pct:10", updatedAt: iso(2) } }) === "pct10" && st({ stage: "on", rollout: { stage: "pct:50", updatedAt: iso(2) } }) === "pct50" && st({ stage: "testing", rollout: { stage: "shadow", updatedAt: iso(2) } }) === "stage_first");
t("段の表が off → 台帳の段で決める", st({ stage: "on", rollout: { stage: "off", updatedAt: iso(2) } }) === "all" && st({ stage: "built_off", rollout: { stage: "off", updatedAt: iso(2) } }) === "merged");
t("台帳 on（段の表なし）→ 全部・passed → 結果が付いた・testing → 試験に積んだ", st({ stage: "on" }) === "all" && st({ stage: "passed" }) === "passed" && st({ stage: "testing" }) === "testing");
t("built_off: main に名が無い → 作った・合流前／ある・確かめていない → 合流した", st({ inMain: false }) === "built" && st({ inMain: true }) === "merged" && st({ inMain: null }) === "merged");
t("waiting_owner・blocked → 道の外 waiting・知らない段 → other", st({ stage: "waiting_owner" }) === "off:waiting" && st({ stage: "blocked" }) === "off:waiting" && st({ stage: "weird" }) === "off:other");
{
  const s = stationOf(I({ stage: "built_off", events: [{ at: iso(9), to: "built_off" }, { at: iso(4), to: "testing" }, { at: iso(3), to: "built_off" }], createdAt: iso(30) }));
  t("built_off の着いた時刻＝最後の built_off への動き（試験から戻った物は戻った時から）", "since" in s && s.since === iso(3), s);
  const s2 = stationOf(I({ stage: "built_off", events: [], createdAt: iso(30) }));
  t("built_off への動きが無い → 行を作った時刻", "since" in s2 && s2.since === iso(30));
  const s3 = stationOf(I({ stage: "done", doneAt: null, events: [{ at: iso(2), to: "done" }] }));
  t("閉じた: done_at が無ければ done への動きの時刻", "since" in s3 && s3.since === iso(2));
}

// ── 理由の札 ──
t("作った・合流前の駅 → main に入っていない（off の理由より先）", reasonKeyOf(I({ offReason: "d" }), "built") === "road:unmerged" && /main に入っていない/.test(reasonJaOf("road:unmerged")));
t("合流した駅 → off の理由・無ければ blocker の札", reasonKeyOf(I({ offReason: "a" }), "merged") === "off:a" && reasonKeyOf(I({ blocker: "統括役の答え待ち" }), "merged") === "blocker:conductor");
t("試験から段の駅 → 段上げの断りの印・無ければ blocker の札（off の理由は使わない）", reasonKeyOf(I({ refusal: "worse", offReason: "c" }), "testing") === "refusal:worse" && reasonKeyOf(I({ offReason: "c" }), "pct10") === "blocker:none");
t("blocker の札: 竹内さん→owner・統括役→conductor・試験→exam・合流→merge・空と progress→none", blockerBucketOf("竹内さんの答え") === "owner" && blockerBucketOf("owner_questions #3") === "owner" && blockerBucketOf("統括役の決め") === "conductor" && blockerBucketOf("試験の晩") === "exam" && blockerBucketOf("合流の後") === "merge" && blockerBucketOf("") === "none" && blockerBucketOf("progress") === "none" && blockerBucketOf("別の事") === "other");
t("理由の名: off・断り・札は日本語の名に・知らない札はそのまま", /off の理由 \(d\)/.test(reasonJaOf("off:d")) && /段上げの断り/.test(reasonJaOf("refusal:no_effect")) && reasonJaOf("blocker:exam") === "試験待ち" && reasonJaOf("x:y") === "x:y");

// ── 作ってから on まで（②）──
{
  seq = 100;
  const a = I({ stage: "on", events: [{ at: iso(12), to: "built_off" }, { at: iso(4), to: "on" }] }); // 8日
  const b = I({ stage: "on", createdAt: iso(7), events: [{ at: iso(5), to: "on" }] }); // built_off なし→作った時刻から 2日
  const c = I({ stage: "on", events: [{ at: iso(50), to: "built_off" }, { at: iso(40), to: "on" }] }); // 30日より前の on＝数えない
  const d = I({ stage: "on", events: [{ at: iso(20), to: "built_off" }, { at: iso(10), to: "on" }, { at: iso(9), to: "built_off" }, { at: iso(2), to: "on" }] }); // 最初の on まで 10日
  const e = I({ stage: "on", switchName: null, events: [{ at: iso(6), to: "built_off" }, { at: iso(3), to: "on" }] }); // スイッチなし＝数えない
  const r = buildToOnOf([a, b, c, d, e], NOW);
  t("②: 30日の内の最初の on・作った＝最初の built_off（無ければ作った時刻）・スイッチの行だけ", r.n === 3 && r.medianDays === 8 && r.fromCreated === 1, r);
  const r7 = buildToOnOf([a, b, c, d, e], NOW - 7 * 86_400_000);
  t("②: 7日前の時点で見る（その後の on は数えない）", r7.n === 1 && r7.medianDays === 10, r7);
  const late = I({ stage: "on", events: [{ at: iso(1), to: "built_off" }, { at: iso(3), to: "on" }] });
  t("②: built_off が on より後だけの行は作った時刻から（on より後の動きは使わない）", buildToOnOf([late], NOW).n === 1 && buildToOnOf([late], NOW).fromCreated === 1);
}

// ── 地図の全体 ──
{
  seq = 200;
  const items: RoadItem[] = [
    I({ owner: "作業員A", inMain: false, events: [{ at: iso(10), to: "built_off" }] }),
    I({ owner: "作業員A", offReason: "d", events: [{ at: iso(20), to: "built_off" }] }),
    I({ owner: "作業員A", offReason: "d", events: [{ at: iso(30), to: "built_off" }] }),
    I({ owner: "作業員A", offReason: "d", events: [{ at: iso(25), to: "built_off" }] }),
    I({ owner: "作業員B", offReason: "a", events: [{ at: iso(5), to: "built_off" }] }),
    I({ owner: "作業員B", stage: "testing", events: [{ at: iso(2), to: "testing" }] }),
    I({ owner: "作業員B", stage: "on", rollout: { stage: "pct:10", updatedAt: iso(6) } }),
    I({ owner: "作業員C", stage: "on", events: [{ at: iso(15), to: "built_off" }, { at: iso(3), to: "on" }] }),
    I({ owner: "作業員C", stage: "done", doneAt: iso(4), events: [{ at: iso(4), to: "done" }] }),
    I({ owner: null, stage: "todo", switchName: null, createdAt: iso(1) }),
    I({ owner: "作業員C", stage: "building", switchName: null }),
    I({ owner: "作業員C", stage: "dropped" }),
  ];
  const r = roadOf(items, NOW);
  t("駅の数: 作った1・合流した4・試験1・1割1・全部1・閉じた1", r.stations.get("built")?.n === 1 && r.stations.get("merged")?.n === 4 && r.stations.get("testing")?.n === 1 && r.stations.get("pct10")?.n === 1 && r.stations.get("all")?.n === 1 && r.stations.get("closed")?.n === 1, Object.fromEntries(r.stations));
  t("道の外: スイッチなし2・dropped 1", r.offRoad.get("no_switch") === 2 && r.offRoad.get("dropped") === 1);
  t("合流した駅の日数: 中央値 22.5・和 80", r.stations.get("merged")?.medianDays === 22.5 && r.stations.get("merged")?.sumDays === 80, r.stations.get("merged"));
  t("一番詰まっている駅＝和の一番大きい駅（合流した）・理由の1位 off:d 3本", r.jam?.station === "merged" && r.jam.reasons[0][0] === "off:d" && r.jam.reasons[0][1] === 3, r.jam);
  t("升: 日数の和の大きい順・全部と閉じたは升に入れない", r.cells[0].station === "merged" && r.cells[0].reason === "off:d" && r.cells.every((c) => c.station !== "all" && c.station !== "closed"));
  t("WIP: 作業員A 4（上限 3 超え）・作業員B 3（超えない）・全部と閉じたは数えない", r.wipByOwner.get("作業員A") === 4 && r.wipByOwner.get("作業員B") === 3 && !r.wipByOwner.has("作業員C") && r.wipOver.length === 1 && r.wipOver[0][0] === "作業員A");
  t("途中＝built_off 5・testing 1・building 1（スイッチの有る無しに関わらず台帳の段）", r.inProgress.builtOff === 5 && r.inProgress.testing === 1 && r.inProgress.building === 1 && r.inProgress.total === 7, r.inProgress);
  t("1日に on＝30日の最初の on の数÷30・待ち＝途中÷1日の数", r.onPerDay30 === 0.03 && r.waitDays === Math.round(7 / 0.03), { on: r.onPerDay30, wait: r.waitDays });
  t("週: 作った＝7日の内に built_off へ動いた行・上げた＝7日の内の最初の on", r.week.built === 1 && r.week.raised === 1, r.week);
  t("閉じた（30日）＝閉じた駅の30日の内の行", r.closed30 === 1);
  t("自己点検: 作った地図は誤り0", checkRoad(r, items).length === 0, checkRoad(r, items));
  const broken: Road = { ...r, stations: new Map([...r.stations].map(([k, v]) => [k, k === "merged" ? { ...v, n: v.n + 1 } : v])) };
  t("自己点検: 駅の和が合わない地図を止める（悪い入力・道の上の行と比べる点検と行の数と比べる点検の両方が出る）", checkRoad(broken, items).some((b) => /が道の上の行/.test(b)) && checkRoad(broken, items).some((b) => /が行の数/.test(b)));
  const broken2: Road = { ...r, wipByOwner: new Map([["作業員A", 1]]) };
  t("自己点検: WIP の和が合わない地図を止める", checkRoad(broken2, items).some((b) => /WIP/.test(b)));
  const gaps = roadGapsOf(r);
  t("台帳の案: 一番詰まっている駅の3本以上の理由だけ（off:d）・持ち主は升の持ち主の1位", gaps.length === 1 && gaps[0].reason === "off:d" && gaps[0].owner === "作業員A" && gaps[0].n === 3, gaps);
  t("台帳の案: 題の頭（最初の「（」の前）に駅と理由の鍵が入り、数は括弧の中（毎朝同じ頭＝重ねない）", gaps[0].title.split("（")[0] === "本番までの道の詰まり merged・off:d: 合流した・off のままで止まる" && /3本/.test(gaps[0].title.split("（").slice(1).join("（")), gaps[0].title);
  t("台帳の案: 3本未満の升は作らない（minN）", roadGapsOf(r, { minN: 4 }).length === 0);
  const line = roadMorningLine(r);
  t("朝の1行: 駅が並び順・一番詰まっている駅と理由の1位・待ちの日数・WIP の超え", line.indexOf("作った・合流前") < line.indexOf("合流した") && line.indexOf("合流した") < line.indexOf("試験に積んだ") && /一番詰まっている駅＝合流した・off のまま/.test(line) && /待ち \d+日/.test(line) && /上限 3 超え 作業員A 4/.test(line), line);
  t("並びの名簿: 駅は9つ・WIP は全部と閉じたの手前の7つ・詰まりを選ぶ駅も7つ・上限は3", ROAD_STATIONS.length === 9 && WIP_STATIONS.size === 7 && JAM_STATIONS.length === 7 && !WIP_STATIONS.has("all") && !WIP_STATIONS.has("closed") && WIP_CAP === 3);
}
{
  seq = 300;
  const tie = roadOf([I({ inMain: false, events: [{ at: iso(10), to: "built_off" }] }), I({ stage: "testing", events: [{ at: iso(10), to: "testing" }] })], NOW);
  t("詰まり: 和が同じなら道の手前の駅", tie.jam?.station === "built");
  const boss = roadOf([1, 2, 3, 4, 5].map(() => I({ owner: "統括役", events: [{ at: iso(3), to: "built_off" }] })), NOW);
  t("WIP: 統括役は上限の外（超えに出さない）・朝の1行に手元の数を別に出す", WIP_EXEMPT.has("統括役") && boss.wipByOwner.get("統括役") === 5 && boss.wipOver.length === 0 && /上限 3 超えなし・統括役の手元 5/.test(roadMorningLine(boss)), roadMorningLine(boss));
  t("空の台帳: 詰まりなし・待ちは —", roadOf([], NOW).jam === null && roadOf([], NOW).waitDays === null && /一番詰まっている駅＝なし/.test(roadMorningLine(roadOf([], NOW))));
}

// ── 夜の台本の文字 ──
const sc = readFileSync(join(__dirname, "..", "..", "compound-road-daily.ts"), "utf8");
t("台本: 台帳は頁読み（.range）・全部の段の行・本文の欄は分けにだけ使う", /from\("work_items"\)\.select\("id, title, stage, switch_name, owner, created_at, done_at, blocker, priority, next_step, done_definition, exam_result, exam_labels, owner_question_id, owner_question_uuid"\)\.order\("id"\)\.range\(a, b\)/.test(sc));
t("台本: 動きの記録は kind=stage の item_id・at・to_stage だけ（頁読み）", /from\("work_item_events"\)\.select\("item_id, at, to_stage"\)\.eq\("kind", "stage"\)\.order\("id"\)\.range\(a, b\)/.test(sc));
t("台本: 出す行に台帳の文（題・次の一手・完了の条件・blocker・試験の結果）を出さない", sc.split("\n").filter((l) => l.includes("console.log")).every((l) => !/\.(next_step|done_definition|blocker|exam_result)\b|r\.title|\.text\b/.test(l)));
t("台本: 書くのは --write（quality_daily）と --ledger（addFoundGaps）の時だけ", /if \(WRITE\) \{[\s\S]*from\("quality_daily"\)\.upsert\(qRows, \{ onConflict: "day,metric,scope" \}\)/.test(sc) && /if \(LEDGER\) \{[\s\S]*addFoundGaps\(sb, all, "作業員W1"\)/.test(sc) && (sc.match(/\.upsert\(|\.insert\(|\.update\(/g) ?? []).length === 1);
t("台本: main の名の確かめは git grep -w -F で origin/main の app と scripts/lib・できなければ null（合流した側に置く）", /\["grep", "-o", "-h", "-w", "-F", \.\.\.names\.flatMap\(\(n\) => \["-e", n\]\), "origin\/main", "--", "app", "scripts\/lib"\]/.test(sc) && /status === 1 \? new Set\(\) : null/.test(sc));
t("台本: 自己点検の誤りがあれば 1 で終わる", /const bad = checkRoad\(road, items\);/.test(sc) && /if \(bad\.length\) process\.exit\(1\);/.test(sc));

console.log(`road-to-prod: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
