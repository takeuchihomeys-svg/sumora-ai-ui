// scripts/lib/__tests__/estimate-check-branch.test.ts — 見積の依頼の番を決めの分かれ道に当てる（台帳 #1729 A・2026-12-25 作業員W1）の試験（合成の部屋だけ・DB/LLM なし）
// 実行: npx tsx scripts/lib/__tests__/estimate-check-branch.test.ts（リポジトリの根から）
// 見る物: 分かれ道の順（確認＋見積の約束が一番上・部屋が無い・持ち込み・7日の境）・新しさの数え方3つの違い・本番の線（estimate-check-first）と同じ答えか・
//   本番の新しさの名簿（brain-core・stale-material）が変わったら止まる・出来事の名が customer-state に実在するか・線の表（誤って変える数）・夜の台本の形
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { estimateBranchOf, freshAgeDays, lastStaffTextOf, ageBucketOf, branchSweep, isCostTurn, firstEstimateCheckOf, FRESH_VARIANTS, FRESH_VARIANT_KINDS, BRANCH_FRESH_DAYS, BRANCH_CHECK_FIRST, BRANCH_NOTE, ESTIMATE_BRANCHES, AGE_BUCKETS, type BranchRoom, type BranchSample } from "../estimate-check-branch";
import { focusedEstimateCheckFirst, ESTIMATE_FRESH_DAYS } from "../../../app/lib/estimate-check-first";

let pass = 0, fail = 0;
const t = (name: string, cond: boolean, info?: unknown) => { if (cond) pass++; else { fail++; console.log(`  ✗ ${name}${info === undefined ? "" : ` ${JSON.stringify(info).slice(0, 300)}`}`); } };
const ROOT = join(__dirname, "..", "..", "..");
const src = (p: string) => readFileSync(join(ROOT, p), "utf8");

const NOW = Date.parse("2026-12-20T03:00:00Z");
const ago = (d: number) => new Date(NOW - d * 86_400_000).toISOString();
const room = (sentByUs: boolean, ...ev: Array<[string, number]>): BranchRoom => ({ sentByUs, events: ev.map(([kind, d]) => ({ kind, at: ago(d) })) });
const br = (r: BranchRoom | null, promise = false, extra: { days?: number; variant?: "ecf" | "two_stage" | "note" } = {}) => estimateBranchOf({ room: r, nowMs: NOW, checkAndEstimatePromise: promise, ...extra });

// ── 分かれ道の順
t("① 確認＋見積の約束は部屋が新しくても確認が先（a092eb66 ①）", br(room(true, ["sent", 1]), true).branch === "check_promise" && br(room(true, ["sent", 1]), true).checkFirst === true);
t("① 確認＋見積の約束は部屋が分からなくても確認が先", br(null, true).branch === "check_promise");
t("② 部屋が分からない → no_room（決めに当てない＝null）", br(null).branch === "no_room" && br(null).checkFirst === null);
t("③ 持ち込み（こちらの新しさ無し・お客様の共有だけ）→ 確認が先", br(room(false, ["customer_shared", 1])).branch === "brought" && br(room(false, ["customer_shared", 1])).checkFirst === true);
t("③' 送った印だけで日付の出来事が無い → ours_undated（確認が先）", br(room(true)).branch === "ours_undated" && br(room(true)).checkFirst === true);
t("④ 送ってから10日 → stale（確認が先・3504ca83・72696e93）", br(room(true, ["sent", 10])).branch === "stale" && br(room(true, ["sent", 10])).checkFirst === true);
t("⑤ 送ってから2日 → fresh（見積書が先・a092eb66 ②）", br(room(true, ["sent", 2])).branch === "fresh" && br(room(true, ["sent", 2])).checkFirst === false);
t("境: 6.9日は fresh・7.0日は stale（estimate-check-first と同じ「7日未満が新しい」）", br(room(true, ["sent", 6.9])).branch === "fresh" && br(room(true, ["sent", 7])).branch === "stale");
t("送ったのは古いが3日前に確かめて空き → fresh（確かめた日も新しさ）", br(room(true, ["sent", 20], ["check_available", 3])).branch === "fresh");
t("送った日（sentAgeDays）は確かめた日を入れない", Math.round(br(room(true, ["sent", 20], ["check_available", 3])).sentAgeDays ?? -1) === 20 && Math.round(br(room(true, ["sent", 20], ["check_available", 3])).ageDays ?? -1) === 3);
t("その時より後の出来事は数えない（未来の送付で新しくならない）", br(room(true, ["sent", 10], ["sent", -1])).branch === "stale");
t("持ち込みでも、こちらが確かめて2日なら fresh", br(room(false, ["customer_shared", 9], ["check_available", 2])).branch === "fresh");
t("線の日数を変えられる（days=14 なら10日は fresh）", br(room(true, ["sent", 10]), false, { days: 14 }).branch === "fresh");

// ── 新しさの数え方3つ
const reShared = room(true, ["sent", 12], ["customer_shared", 2]);
t("お客様が2日前に出し直した部屋: ecf は stale・two_stage は fresh", br(reShared, false, { variant: "ecf" }).branch === "stale" && br(reShared, false, { variant: "two_stage" }).branch === "fresh");
const viewingSet = room(true, ["sent", 12], ["viewing_scheduled", 2]);
t("2日前に内覧が決まった部屋: ecf は stale・note は fresh", br(viewingSet, false, { variant: "ecf" }).branch === "stale" && br(viewingSet, false, { variant: "note" }).branch === "fresh");
t("freshAgeDays: 部屋が無い・出来事が無いは null", freshAgeDays(null, NOW) === null && freshAgeDays(room(false), NOW) === null);
t("見積・申込の出来事は新しさに数えない（どの数え方でも）", FRESH_VARIANTS.every((v) => freshAgeDays(room(true, ["estimate", 1], ["application", 1]), NOW, v) === null));

// ── 本番の線と同じ答えか（ecf × 7日 ＝ estimate-check-first の focusedEstimateCheckFirst・ESTIMATE_CHECK_FIRST=on）
t("線の日数は本番と同じ（ESTIMATE_FRESH_DAYS）", BRANCH_FRESH_DAYS === ESTIMATE_FRESH_DAYS);
{
  const rooms: BranchRoom[] = [room(true, ["sent", 2]), room(true, ["sent", 8]), room(false, ["customer_shared", 1]), room(true, ["sent", 20], ["check_vacating", 1]), room(true, ["sent", 20], ["check_unavailable", 1]),
    room(true, ["viewing_scheduled", 1], ["sent", 9]), room(false, ["customer_mentioned", 1]), room(true, ["sent", 6.99]), room(true, ["sent", 7.01]), room(true)];
  const log = console.log; console.log = () => {}; // 本番の関数は当たった時に1行の記録を出す（試験では黙らせる）
  const prod = rooms.map((r) => focusedEstimateCheckFirst({ events: r.events, nowMs: NOW }, { ESTIMATE_CHECK_FIRST: "on" }));
  console.log = log;
  const mine = rooms.map((r) => br(r).checkFirst === true);
  t("ecf×7日の「確認が先」は本番の focusedEstimateCheckFirst と全部の部屋で同じ", prod.every((p, i) => p === mine[i]), { prod, mine });
  t("自己点検: 比べた部屋に 確認が先／見積書が先 の両方がある（片方だけだと比べにならない）", prod.some(Boolean) && prod.some((p) => !p));
}

// ── 本番の新しさの名簿が変わったら止まる（変わったら FRESH_VARIANT_KINDS を直す）
{
  const core = src("app/lib/brain-core.ts").split(/\r?\n/).find((l) => l.includes("const fresh = focusRoom.events.filter(")) ?? "";
  const kinds = [...core.matchAll(/e\.kind === "([a-z_]+)"/g)].map((m) => m[1]);
  t("brain-core の estimate_stale の新しさ（focusedEstimateAgeDays）＝ two_stage の名簿", kinds.length > 0 && [...kinds].sort().join(",") === [...FRESH_VARIANT_KINDS.two_stage].sort().join(","), kinds);
  const sm = /const FRESH_KINDS = new Set\(\[([^\]]*)\]\)/.exec(src("app/lib/stale-material.ts"));
  const smKinds = sm ? [...sm[1].matchAll(/"([a-z_]+)"/g)].map((m) => m[1]) : [];
  t("stale-material の FRESH_KINDS は今の6つのまま（変わったら note の名簿を見直す）", smKinds.join(",") === "sent,recommended,check_available,check_vacating,check_alternative,viewing_set", smKinds);
  const cs = /export type RoomEventKind =([^;]*);/.exec(src("app/lib/customer-state.ts"));
  const csKinds = new Set(cs ? [...cs[1].matchAll(/"([a-z_]+)"/g)].map((m) => m[1]) : []);
  const used = [...new Set(FRESH_VARIANTS.flatMap((v) => FRESH_VARIANT_KINDS[v]))];
  t("数え方の出来事の名は全部 customer-state の RoomEventKind に実在（綴りの誤りで静かに0にならない）", csKinds.size > 5 && used.every((k) => csKinds.has(k)), used.filter((k) => !csKinds.has(k)));
}

// ── 最後のこちらの文（promiseEstimateCheckFirst と同じ選び方）
t("最後のこちらの文: 媒体・空・お客様の文を飛ばす", lastStaffTextOf([{ sender: "staff", text: "A" }, { sender: "customer", text: "B" }, { sender: "staff", text: "[画像]" }, { sender: "staff", text: "  " }]) === "A");
t("最後のこちらの文: こちらの文が無ければ null", lastStaffTextOf([{ sender: "customer", text: "B" }]) === null);

// ── 日数の箱
t("日数の箱: 境と無し", ageBucketOf(null) === "無し" && ageBucketOf(0.5) === "1日まで" && ageBucketOf(6.99) === "3〜7日" && ageBucketOf(7) === "7〜14日" && ageBucketOf(45) === "30日〜");
t("日数の箱の名は全部 AGE_BUCKETS にある", [null, 0.5, 2, 5, 8, 20, 40].every((d) => AGE_BUCKETS.includes(ageBucketOf(d))));
t("分かれ道は全部、先の手と注を持つ", ESTIMATE_BRANCHES.every((b) => b in BRANCH_CHECK_FIRST && !!BRANCH_NOTE[b]));

// ── 線の表（誤って変える数）
{
  const S = (set: "skip" | "same", r: BranchRoom | null, promise = false): BranchSample => ({ set, writer: "竹内さん", room: r, nowMs: NOW, checkAndEstimatePromise: promise });
  const samples: BranchSample[] = [S("skip", room(true, ["sent", 10])), S("skip", room(false, ["customer_shared", 1])), S("skip", room(true, ["sent", 4])), S("skip", null), S("skip", room(true, ["sent", 1]), true),
    S("same", room(true, ["sent", 2])), S("same", room(true, ["sent", 8])), S("same", null)];
  const sw = branchSweep(samples, [3, 7, 14], ["ecf"]);
  const at = (d: number) => sw.find((r) => r.days === d)!;
  t("線の表: 7日で skip 5番のうち確認が先 3（10日・持ち込み・約束）・same 3番のうち変えてしまう 1（8日）", at(7).skipN === 5 && at(7).skipCaught === 3 && at(7).sameN === 3 && at(7).sameFlipped === 1, at(7));
  t("線の表: 3日なら skip の4日も当たる（4）・same の変えてしまうは 1（8日）", at(3).skipCaught === 4 && at(3).sameFlipped === 1, at(3));
  t("線の表: 14日なら same の変えてしまうは 0・skip は 2（持ち込み・約束）", at(14).sameFlipped === 0 && at(14).skipCaught === 2, at(14));
  t("線の表: 部屋が分からない番はどちらにも数えず noRoom（2）", sw.every((r) => r.noRoom === 2));
  t("自己点検: 部屋が全部分からない見本なら確認が先も変えてしまうも0", branchSweep([S("skip", null), S("same", null)], [7]).every((r) => r.skipCaught === 0 && r.sameFlipped === 0 && r.noRoom === 2));
  t("線の表: 数え方×日数の全部の組を出す（3×2＝6行）", branchSweep(samples, [5, 7]).length === 6);
}

// ── 竹内さんの全部の記録（費用の番・最初の 見積書／物件確認した）
t("費用の番: 合図「費用を気にする」か場面 cost", isCostTurn({ signal: ["費用を気にする", "比べている"] }) && isCostTurn({ scene: "cost", signal: ["その他"] }) && !isCostTurn({ signal: ["その他"], scene: "ack" }) && !isCostTurn({ signal: "費用を気にする" }));
t("最初の見積書／物件確認した: その番の AIX が先", JSON.stringify(firstEstimateCheckOf("aix:estimate_sheet", [{ act: "aix:property_check_result", h: 1 }])) === JSON.stringify({ aix: "estimate_sheet", h: 0 }));
t("最初の見積書／物件確認した: 返信の約束の後の72時間から（時刻の順に並べ直す）", JSON.stringify(firstEstimateCheckOf("reply:promise", [{ act: "aix:estimate_sheet", h: 30 }, { act: "aix:property_check_result", h: 5 }])) === JSON.stringify({ aix: "property_check_result", h: 5 }));
t("最初の見積書／物件確認した: 別の AIX は飛ばす・72時間より後と負の時刻は数えない", firstEstimateCheckOf("reply:answer", [{ act: "aix:viewing_invite", h: 2 }, { act: "aix:estimate_sheet", h: 80 }, { act: "aix:estimate_sheet", h: -1 }]) === null);
t("最初の見積書／物件確認した: 72時間ちょうどは数える", firstEstimateCheckOf("reply:promise", [{ act: "aix:estimate_sheet", h: 72 }])?.aix === "estimate_sheet");

// ── 夜の台本の形（読むだけ・本文と物件名を出さない・昼は止まる）
{
  const s = src("scripts/audit-estimate-check-branch.ts");
  t("台本: 分かれ道・線の表・最後のこちらの文・確認＋見積の約束・見積る部屋の選び方を、決めの関数から使う", ["estimateBranchOf", "branchSweep", "lastStaffTextOf", "isCheckAndEstimatePromise", "focusRoomForEstimateAsk", "loadCustomerStateInput", "resolveCustomerState"].every((k) => s.includes(k)));
  t("台本: 確認＋見積の約束の印は最後のこちらの文から作り、3つの数え方の分かれ道に全部渡す（つなぎが切れると①が静かに0になる）", /const ce = isCheckAndEstimatePromise\(lastStaffTextOf\(/.test(s) && (s.match(/checkAndEstimatePromise: ce\b/g) ?? []).length >= 4);
  t("台本: 昼（JST 8〜22時）は読まない・--force-day で外す", /h >= 8 && h < 22/.test(s) && s.includes("--force-day"));
  t("台本: YUMA（竹内さんの試しの会話）は数えない（名を持ち、読んだ番から外す）", s.includes("dd34f5b0-03bf-4dfb-a598-a4d18ebb8df7") && /conversation_id !== YUMA_CONV/.test(s));
  const logs = s.split(/\r?\n/).filter((l) => /console\.(log|error)\(/.test(l));
  t("台本: 出す行に本文・物件名・建物の鍵を入れない（.text／.name／property_name／building_key を console に渡さない）", logs.length > 5 && logs.every((l) => !/\.text\b|\.name\b|property_name|building_key|focusName/.test(l)), logs.filter((l) => /\.text\b|\.name\b|property_name|building_key|focusName/.test(l)).map((l) => l.trim().slice(0, 80)));
  t("台本: DB に書かない（insert・upsert・update・delete が無い）", !/\.(insert|upsert|update|delete)\(/.test(s));
  t("台本: 全部の記録は費用の番の最初の見積書／物件確認したを読み、竹内さんの最初の通の5秒前で切り、頭8字が1つに決まらない会話は数えない", s.includes("isCostTurn(t)") && s.includes("firstEstimateCheckOf(t.act") && s.includes("Date.parse(x.t.at) - 5_000") && s.includes("picked.filter((x) => pr.ids.has(x.t.conv))") && s.includes("convIdsByPrefix(sb,"));
}

console.log(`estimate-check-branch: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
