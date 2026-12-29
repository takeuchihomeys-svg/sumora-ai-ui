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
