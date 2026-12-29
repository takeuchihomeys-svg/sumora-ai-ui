// scripts/lib/__tests__/next-work.test.ts — 戻り先に戻ったか・手が空いた時の次（台帳 #2063・KB 303df21a）
//   実行: npx tsx scripts/lib/__tests__/next-work.test.ts
import assert from "node:assert/strict";
import { returnsOf, nextWorkOf, RETURN_GRACE_H, type ReturnRow, type TodoRef } from "../next-work";

let n = 0;
const t = (name: string, fn: () => void) => { fn(); n++; void name; };
const now = Date.parse("2026-12-31T03:00:00Z");
const P = (stage: string, progressAt: string | null, id = 1964) => ({ id, stage, owner: "作業員W1", title: "【柱4】地図の駅の想定", progressAt });
const S = (stage: string, progressAt: string | null, to = P("todo", null)): ReturnRow => ({ id: 2064, stage, owner: "作業員W1", title: "入口と順番", progressAt, returnTo: to?.id ?? 1964, to });

t("割り込みの仕事の途中（building・todo・blocked）は戻る番でない", () => {
  for (const st of ["building", "todo", "blocked"]) assert.equal(returnsOf([S(st, "2026-12-30T00:00:00Z")], now)[0].state, "on_side", st);
});
t("割り込みが済んで戻り先が動いていない: 猶予の内は due・超えたら late（赤）", () => {
  const due = returnsOf([S("built_off", "2026-12-30T20:00:00Z")], now)[0];
  assert.equal(due.state, "due"); assert.equal(due.hours, 7);
  const late = returnsOf([S("done", "2026-12-30T10:00:00Z")], now)[0];
  assert.equal(late.state, "late"); assert.equal(late.hours, 17);
  assert.ok(late.why.includes("#2064") && late.why.includes("#1964"), late.why);
  assert.equal(returnsOf([S("done", new Date(now - (RETURN_GRACE_H + 0.1) * 3_600_000).toISOString())], now)[0].state, "late", "猶予ちょうどを越えたら赤");
});
t("戻り先が割り込みの後に動いた＝returned（赤にしない）", () => {
  assert.equal(returnsOf([S("done", "2026-12-30T10:00:00Z", P("building", "2026-12-30T11:00:00Z"))], now)[0].state, "returned");
  assert.equal(returnsOf([S("done", "2026-12-30T10:00:00Z", P("todo", "2026-12-30T09:00:00Z"))], now)[0].state, "late", "前に動いただけは戻っていない");
});
t("例外: 戻り先が閉じた（別の人の手で済んだ・消えた）＝closed_target・待ち（夜の試験・竹内さん）＝waiting（どちらも赤にしない）", () => {
  for (const st of ["done", "on", "dropped"]) assert.equal(returnsOf([S("done", "2026-12-30T00:00:00Z", P(st, null))], now)[0].state, "closed_target", st);
  assert.equal(returnsOf([{ ...S("done", "2026-12-30T00:00:00Z"), to: null }], now)[0].state, "closed_target");
  for (const st of ["testing", "waiting_owner", "passed"]) assert.equal(returnsOf([S("done", "2026-12-30T00:00:00Z", P(st, null))], now)[0].state, "waiting", st);
});
t("時刻の無い割り込みは late（黙って緑にしない）", () => {
  const v = returnsOf([S("done", null)], now)[0];
  assert.equal(v.state, "late"); assert.equal(v.hours, null);
});
t("次の仕事: 戻るが一番先・作り中があれば次を取らない・無ければ柱の順（柱4 が先）→子の順→id", () => {
  const pillars = [{ id: 1778, title: "柱3", order: 3 }, { id: 1779, title: "柱4", order: 0 }];
  const todo = (id: number, parentId: number, order: number | null, owner = "作業員W1"): TodoRef => ({ id, stage: "todo", owner, title: `仕事${id}`, progressAt: null, parentId, order });
  const todos = [todo(10, 1778, 1), todo(20, 1779, 5), todo(21, 1779, 2), todo(22, 1779, null), todo(30, 1779, 0, "作業員W2"), { ...todo(31, 1779, 0), stage: "building" }];
  const r1 = nextWorkOf("作業員W1", { returns: [], building: [], todos, pillars });
  assert.equal(r1.next?.id, 21, "柱4（order 0）の子の order 2 が一番上・他人の行と building は取らない");
  assert.ok(r1.line.startsWith("次: #21"), r1.line);
  const late = returnsOf([S("done", "2026-12-30T10:00:00Z")], now);
  const r2 = nextWorkOf("作業員W1", { returns: late, building: [], todos, pillars });
  assert.equal(r2.next, null); assert.equal(r2.back.length, 1); assert.ok(r2.line.startsWith("戻る: #1964"), r2.line);
  const r3 = nextWorkOf("作業員W1", { returns: [], building: [{ id: 2064, stage: "building", owner: "作業員W1", title: "x", progressAt: null }], todos, pillars });
  assert.equal(r3.next, null); assert.ok(r3.line.startsWith("作り中: #2064"), r3.line);
  assert.equal(nextWorkOf("作業員W2", { returns: late, building: [], todos, pillars }).back.length, 0, "他人の戻りは出さない");
  assert.ok(nextWorkOf("統括役", { returns: [], building: [], todos, pillars }).line.includes("todo が無い"));
  const nullPillar = nextWorkOf("作業員W1", { returns: [], building: [], todos: [todo(40, 1778, 0), todo(41, 1779, 9)], pillars: [{ id: 1778, title: "柱3", order: null }, { id: 1779, title: "柱4", order: 0 }] });
  assert.equal(nullPillar.next?.id, 41, "順の無い柱は後ろ");
});
console.log(`next-work ok ${n}`);
import { isPillarHead } from "../next-work";
t("柱の頭の行は作り中に数えない（題の頭で見る）", () => {
  assert.ok(isPillarHead("【絶対・柱4】地図の土台（地図のブレイン）") && isPillarHead("【絶対・柱10】x"));
  assert.ok(!isPillarHead("【決定】柱4 の子") && !isPillarHead("地図の駅の想定") && !isPillarHead(null));
});
console.log(`next-work ok ${n}（柱の頭まで）`);
// 12/29 13時台 統括役: 戻り先が夜の試験待ちで結果が全部来たら、割り込みの途中でも先に戻る（文の約束を数える所が無かった）
import { labelsLandedAtOf, RESULTS_GRACE_H, RESULTS_ATTACH_SLACK_MIN } from "../next-work";
t("試験の印が全部結果を持った時だけ時刻を出す（1つでも無い・印が無い・時刻が無いは null）", () => {
  const runs = [{ label: "se1964-off", at: "2026-12-30T18:10:00Z" }, { label: "se1964-on", at: "2026-12-30T19:40:00Z" }, { label: "old-x", at: "2026-12-20T00:00:00Z" }];
  assert.equal(labelsLandedAtOf(["se1964-off", "se1964-on"], runs), "2026-12-30T19:40:00.000Z", "一番遅い方");
  assert.equal(labelsLandedAtOf(["se1964-off", "se1964-on", "se1964-oa"], runs), null, "1つでも結果が無ければ待ち");
  assert.equal(labelsLandedAtOf([], runs), null); assert.equal(labelsLandedAtOf(null, runs), null);
  assert.equal(labelsLandedAtOf(["se1964-off"], [{ label: "se1964-off", at: null }]), null, "時刻の無い行は結果に数えない");
  assert.equal(labelsLandedAtOf([" se1964-off ", "se1964-off"], runs), "2026-12-30T18:10:00.000Z", "空白と重なりはまとめる");
});
t("戻り先が testing で結果が全部来た＝割り込みの途中（building）でも due・猶予を越えたら late（赤）・時刻なしは late", () => {
  // 戻り先の進みは係の自動の印（結果の5秒後）だけ＝持ち主はまだ読んでいない
  const landed = (at: string | null, stage = "testing") => ({ ...P(stage, at && Number.isFinite(Date.parse(at)) ? new Date(Date.parse(at) + 5000).toISOString() : "2026-12-30T00:00:00Z"), labelsLandedAt: at });
  const due = returnsOf([S("building", "2026-12-30T00:00:00Z", landed("2026-12-30T19:00:00Z"))], now)[0];
  assert.equal(due.state, "due"); assert.equal(due.kind, "results"); assert.equal(due.hours, 8);
  assert.ok(due.why.includes("#1964") && due.why.includes("#2064 の途中でも先に"), due.why);
  const late = returnsOf([S("building", "2026-12-29T00:00:00Z", landed(new Date(now - (RESULTS_GRACE_H + 0.1) * 3_600_000).toISOString()))], now)[0];
  assert.equal(late.state, "late"); assert.equal(late.kind, "results");
  assert.equal(returnsOf([S("done", "2026-12-30T00:00:00Z", landed("2026-12-30T19:00:00Z"))], now)[0].state, "due", "手が空いた後でも待ちでなく戻る");
  assert.equal(returnsOf([S("building", "2026-12-30T00:00:00Z", landed(null))], now)[0].state, "on_side", "結果がまだなら今まで通り（途中）");
  assert.equal(returnsOf([S("done", "2026-12-30T00:00:00Z", landed(null))], now)[0].state, "waiting", "結果がまだなら今まで通り（待ち）");
  for (const st of ["waiting_owner", "passed", "built_off", "on"]) assert.notEqual(returnsOf([S("building", "2026-12-30T00:00:00Z", landed("2026-12-30T19:00:00Z", st))], now)[0].kind, "results", `${st} は結果の戻りにしない`);
  const r = nextWorkOf("作業員W1", { returns: [due], building: [{ id: 2064, stage: "building", owner: "作業員W1", title: "x", progressAt: null }], todos: [], pillars: [] });
  assert.ok(r.line.startsWith("戻る: #1964（試験の結果が来た・#2064 の途中でも先に"), r.line);
  const odd = returnsOf([S("building", "2026-12-30T00:00:00Z", landed("時刻でない"))], now)[0];
  assert.equal(odd.state, "late", "結果の時刻が読めない＝黙って緑にしない"); assert.equal(odd.hours, null);
  const freed = returnsOf([S("done", "2026-12-30T20:00:00Z")], now)[0];
  assert.equal(freed.kind, "freed"); assert.ok(nextWorkOf("作業員W1", { returns: [freed], building: [], todos: [], pillars: [] }).line.includes("#2064 の後"));
});
t("結果の後に戻り先が動いた（係の自動の印の幅より後）＝持ち主が読んだ＝今まで通り・幅の内の動きは自動の印＝結果の戻りのまま", () => {
  const tgt = (progressAt: string) => ({ ...P("testing", progressAt), labelsLandedAt: "2026-12-30T19:00:00Z" });
  assert.equal(returnsOf([S("building", "2026-12-30T00:00:00Z", tgt("2026-12-30T19:00:05Z"))], now)[0].kind, "results", "数秒後＝係の印");
  assert.equal(returnsOf([S("building", "2026-12-30T00:00:00Z", tgt(new Date(Date.parse("2026-12-30T19:00:00Z") + (RESULTS_ATTACH_SLACK_MIN + 1) * 60_000).toISOString()))], now)[0].state, "on_side", "幅より後に動いた＝読んだ");
  assert.equal(returnsOf([S("done", "2026-12-30T00:00:00Z", tgt("2026-12-31T01:00:00Z"))], now)[0].state, "waiting", "手が空いていて読んだ後＝待ち");
});
console.log(`next-work ok ${n}（結果が来た戻りまで）`);
