// npx tsx scripts/lib/__tests__/exam-add-gates.test.ts
// 2026-12-05 作業員D: 積む前の関所（費用0）・固まりの見張り・断った数え（scripts/lib/exam-add-gates.ts）
import { behindGate, reachCountGate, missingBaseCopies, problemKeys, staleClaimsOf, refusalLine, refusalKindOf, nightRangeOf } from "../exam-add-gates";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, detail?: unknown) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`, detail ?? ""); } };

// ① 作業ツリーの古さ
t("① main と同じ・読めない時は通す", behindGate(0, {}).go && behindGate(null, {}).go);
t("① 1つでも古ければ断る（載せ直しを案内）", !behindGate(3, {}).go && /merge origin\/main/.test(behindGate(3, {}).why));
t("① EXAM_ADD_BEHIND=off で止める", behindGate(3, { EXAM_ADD_BEHIND: "off" }).go);

// ② 届く問題の数
const rows = [
  { sw: "A", needs: ["x"], withMaterial: ["q1", "q2"], noMaterial: ["q3", "q4"], unknown: [] },
  { sw: "B", needs: ["y"], withMaterial: ["q1"], noMaterial: [], unknown: ["q2", "q3"] },
  { sw: "C", needs: [], withMaterial: [], noMaterial: [], unknown: [] },
];
const r = reachCountGate(rows, ["q1", "q2", "q3", "q4"], {});
t("② 届く問題 2/3 のスイッチは断る・前の回が無い問題は届く側に数える・材料の表の無いスイッチは見ない", r.block.length === 1 && r.block[0].sw === "A" && r.block[0].reached === 2 && r.block[0].need === 3, r);
t("② 目当てが2問なら線は2", reachCountGate([{ sw: "A", needs: ["x"], withMaterial: ["q1", "q2"], noMaterial: [], unknown: [] }], ["q1", "q2"], {}).block.length === 0);
t("② EXAM_ADD_REACH_MIN=off で止める", reachCountGate(rows, ["q1", "q2", "q3", "q4"], { EXAM_ADD_REACH_MIN: "off" }).block.length === 0);

// ③ 前（main）の写し
const cwdP = problemKeys([{ id: "q1", conv: "c1", at: "t1", builtAt: "x" }, { id: "q2", conv: "c2", at: "t2" }, { id: "q3", conv: "c3", at: "t3" }]);
const mainP = problemKeys([{ id: "q1", conv: "c1", at: "t1", builtAt: "y" }, { id: "q2", conv: "c2", at: "t9" }]);
t("③ main に無い問題・今と違う問題を外す（作った時刻の違いは見ない）", JSON.stringify(missingBaseCopies(["q1", "q2", "q3"], cwdP, mainP, {})) === JSON.stringify(["q2", "q3"]));
t("③ main の写しが読めない時は外さない", missingBaseCopies(["q1", "q3"], cwdP, null, {}).length === 0);
t("③ EXAM_ADD_BASE_COPY=off で止める", missingBaseCopies(["q3"], cwdP, mainP, { EXAM_ADD_BASE_COPY: "off" }).length === 0);

// ④ 固まりの見張り
const now = Date.parse("2026-12-05T05:00:00Z");
const files = [
  { file: "a", label: "old", runner: "brain-exam", claimedAtMs: now - 81 * 60_000, maxMin: 40 },
  { file: "b", label: "young", runner: "brain-exam", claimedAtMs: now - 50 * 60_000, maxMin: 40 },
  { file: "c", label: "long-ok", runner: "brain-exam", claimedAtMs: now - 100 * 60_000, maxMin: 60 },
  { file: "d", label: "tsc", runner: "tsc-remote", claimedAtMs: now - 900 * 60_000, maxMin: 40 },
  { file: "e", label: "running", runner: "brain-exam", claimedAtMs: now - 900 * 60_000, maxMin: 40 },
];
const st = staleClaimsOf(files, now, new Set(["running"]), {}).map((x) => x.label);
t("④ 上限の2倍（最低80分）を越えた試験だけ・tsc と今流している物は見ない", JSON.stringify(st) === JSON.stringify(["old"]), st);
t("④ 20時間ふさいでいた形（朝2時台の固まり）は拾う", staleClaimsOf([{ file: "z", label: "jam", runner: null, claimedAtMs: now - 20 * 3600_000, maxMin: 40 }], now, new Set(), {}).length === 1);
t("④ EXAM_STALE_CLAIM_SWEEP=off で止める", staleClaimsOf(files, now, new Set(), { EXAM_STALE_CLAIM_SWEEP: "off" }).length === 0);

// ⑤ 断った数え
const nr = nightRangeOf(now); // JST 14時＝その日の12時からの晩
t("⑤ 晩は JST 12時〜翌12時", new Date(nr.from).toISOString() === "2026-12-05T03:00:00.000Z");
const rs = [
  { at: "2026-12-05T04:00:00Z", label: "a", kind: "作業ツリーが古い", why: "", usd: 0.6 },
  { at: "2026-12-05T04:10:00Z", label: "b", kind: "届かない", why: "", usd: 0.9 },
  { at: "2026-12-05T04:20:00Z", label: "c", kind: "届かない", why: "", usd: null },
  { at: "2026-12-04T01:00:00Z", label: "old", kind: "その他", why: "", usd: 5 },
];
const line = refusalLine(rs, now);
t("⑤ この晩の断った数・種類・浮いた見込み（前の晩は数えない）", /3本/.test(line) && /届かない 2/.test(line) && /\$1\.50/.test(line) && /見込みの無い 1本/.test(line), line);
t("⑤ 0本の晩", /0本/.test(refusalLine([], now)));
t("⑤ 理由の種類", refusalKindOf("積まない: 作業ツリーが origin/main より 3個古い") === "作業ツリーが古い" && refusalKindOf("積まない: X（届く問題 1/3）") === "届かない" && refusalKindOf("積まない（晩の上限）: …") === "晩の上限");

console.log(`\nexam-add-gates: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
