// 実行: npx tsx scripts/lib/__tests__/duty-placed.test.ts
// 2027-01-02 統括役（#2253・KB 180ef0ef）: 受け持ち表の行を流れの置き場と連携の地図から自動で作る（手で書いた行が先・二度書きを無くす）
import assert from "node:assert/strict";
import { PLACE_TO_DUTY, LINK_STAGE_TO_DUTY, placedByDuty, placedOwnRows } from "../duty-placed";
import { FLOW_PLACEMENT, DOWNSTREAM_ORDER } from "../flow-placement";
import { LINKAGE_MAP, ENTRY_ORDER, STAGES } from "../../../app/lib/linkage-map";
import { CONDUCTOR_DUTY } from "../conductor-duty";
import { OWN_ROWS, type OwnRow } from "../../../app/lib/conductor-ownership";
import { MARK_EXEMPT } from "../../audit-switch-marks";
import { SWITCH_TARGET_MARK } from "../exam-snapshot-need";
import { switchDutyOf } from "../switch-duty-gate";

let n = 0;
const t = (name: string, fn: () => void) => { fn(); n++; console.log(`  OK  ${name}`); };
const duty = [{ id: "route.path", have: ["read.a"], use: [], reflect: [] }, { id: "n.asks", have: [], use: [], reflect: [] }, { id: "l.writer_reach", have: [], use: [], reflect: ["writer.b"] }];

t("置き場の表が先・地図は土台の段に出ている行が先・無ければ段の表・どの土台にも無い置き場は載せない", () => {
  const m = placedByDuty(duty, { SW_ACT: "act", SW_READ: "brain_read", SW_BAD: "どこでもない" }, [
    { id: "read.a", stage: "read", switches: ["SW_LINK_DUTY", "SW_ACT"] }, { id: "read.z", stage: "read", switches: ["SW_LINK_STAGE"] }, { id: "x.y", stage: "知らない段", switches: ["SW_LOST"] }]);
  assert.deepEqual(m.get("route.path"), ["SW_ACT", "SW_LINK_DUTY"]);
  assert.deepEqual(m.get("n.asks"), ["SW_READ", "SW_LINK_STAGE"]);
  const all = [...m.values()].flat();
  assert.ok(!all.includes("SW_BAD") && !all.includes("SW_LOST"), "置き場も地図の段も分からない物は載せない（関所で止まる）");
  assert.equal(all.filter((x) => x === "SW_ACT").length, 1, "同じスイッチは1回だけ");
});
t("流れの手（⓪〜⑦・一手・下流）の全部に土台が決まっている・土台は受け持ち表に実在する", () => {
  const ids = new Set(CONDUCTOR_DUTY.map((d) => d.id));
  const places = new Set<string>([...Object.values(FLOW_PLACEMENT), ...DOWNSTREAM_ORDER, ...ENTRY_ORDER.map((e) => e.id)]);
  for (const p of places) assert.ok(ids.has((PLACE_TO_DUTY as Record<string, string>)[p] ?? ""), `置き場 ${p} の土台が無い`);
  for (const s of STAGES.map((x) => x.id)) assert.ok(ids.has(LINK_STAGE_TO_DUTY[s] ?? ""), `地図の段 ${s} の土台が無い`);
});
t("本物の表: 流れの置き場と地図に載っているスイッチは全部 段上げの関所を通る（二度書きが要らない）", () => {
  const o = { targetMark: SWITCH_TARGET_MARK, ownRows: OWN_ROWS, duty: CONDUCTOR_DUTY, exempt: MARK_EXEMPT };
  const sws = [...new Set([...Object.keys(FLOW_PLACEMENT), ...LINKAGE_MAP.flatMap((l) => l.switches ?? [])])];
  const stop = sws.filter((sw) => !switchDutyOf(sw, o).ok);
  assert.ok(sws.length > 250, `数えた本数 ${sws.length}`);
  assert.deepEqual(stop, []);
});
t("本物の表: 手で書いた行が先（自動の行で土台が変わらない）・どこにも載っていない名は今まで通り止まる", () => {
  const o = { targetMark: SWITCH_TARGET_MARK, ownRows: OWN_ROWS, duty: CONDUCTOR_DUTY, exempt: MARK_EXEMPT };
  const bare = { ...o, duty: CONDUCTOR_DUTY.map((d) => ({ id: d.id, partKeys: d.partKeys })) };
  for (const sw of Object.keys(SWITCH_TARGET_MARK)) { const b = switchDutyOf(sw, bare); if (b.ok) assert.equal(switchDutyOf(sw, o).duty, b.duty, sw); }
  assert.equal(switchDutyOf("MADE_UP_SWITCH_NOWHERE", o).ok, false);
});
t("毎朝の数えに足す行: 印のある物だけ・手で書いた行と重ならない・印ごとに1行", () => {
  const own = [{ key: "k", name: "手で書いた（SW_A）", owner: "x", mark: "m_a" }] as unknown as OwnRow[];
  assert.deepEqual(placedOwnRows({ SW_A: "m_a", SW_B: "m_b", SW_B2: "m_b" }, own).map((r) => [r.key, r.mark]), [["m_b", "m_b"]]);
  const real = placedOwnRows(SWITCH_TARGET_MARK);
  const keys = [...OWN_ROWS.map((r) => r.key), ...real.map((r) => r.key)];
  assert.equal(new Set(keys).size, keys.length, "鍵が重ならない");
  assert.ok(real.every((r) => r.mark && r.key === r.mark));
});
console.log(`duty-placed: ${n} ok`);
