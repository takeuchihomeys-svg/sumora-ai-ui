// npx tsx scripts/lib/__tests__/switch-links.test.ts
import assert from "node:assert/strict";
import { switchEdgesOf, linkHolesOf, linkedOffPartners, linkHolesMorningLine, switchLinkComboOn, readerOn, producerOn } from "../switch-links";
import { LINKAGE_MAP, type LinkageRow } from "../../../app/lib/linkage-map";

const row = (o: Partial<LinkageRow>): LinkageRow => ({ id: "x", stage: "read", name: "n", producer: "p", key: "meta.k", readers: [], switches: [], readerSwitches: [], fill: { src: "none", why: "" }, owner: "L", layer: "連携", next: "", ...o } as LinkageRow);
const rows = [
  row({ id: "a", switches: ["P_ON"], readers: ["b"], key: "meta.a" }),
  row({ id: "b", switches: ["R_OFF"], readers: [], key: "meta.b" }),
  row({ id: "c", switches: ["P_OFF"], readerSwitches: ["R_ON"], key: "meta.c" }),
  row({ id: "d", switches: ["P_SH"], readerSwitches: ["R_SH"], key: "meta.d" }),
];
const v: Record<string, string> = { P_ON: "on", R_OFF: "off", P_OFF: "off", R_ON: "on", P_SH: "shadow", R_SH: "shadow" };
const edges = switchEdgesOf(rows);
assert.deepEqual(edges.find((e) => e.row === "a")!.readers, ["R_OFF"], "読む行の作る側のスイッチを読む側に");
const holes = linkHolesOf(edges, (n) => v[n] ?? "off");
assert.deepEqual(holes.map((h) => [h.kind, h.row]), [["unused", "a"], ["unreached", "c"]], "shadow は作る側・読む側とも on");
assert.deepEqual(linkedOffPartners("P_ON", edges, (n) => v[n] ?? "off"), ["R_OFF"]);
assert.deepEqual(linkedOffPartners("R_ON", edges, (n) => v[n] ?? "off"), ["P_OFF"]);
assert.match(linkHolesMorningLine(holes), /①作っても使われない 1（a（R_OFF が off））・②読んでも届かない 1（c（P_OFF が off））/);
assert.equal(switchLinkComboOn({}), false); assert.equal(switchLinkComboOn({ SWITCH_LINK_COMBO: "on" }), true);
assert.ok(producerOn("shadow") && readerOn("shadow") && !readerOn("log") && readerOn("on"));
// 本物の地図でも落ちない
assert.ok(switchEdgesOf(LINKAGE_MAP).length > 0);
console.log("switch-links ok 9");
