// 2026-12-24 作業員W2（台帳 #1669）: 鍵が要る読みの頼みを投げずに読む（exam-near-pending）
// 実行: npx tsx scripts/lib/__tests__/exam-near-pending.test.ts（env 不要・全 OK で exit 0）
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, unlinkSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { readPendingRequest, removePending, listPending, stuckPending, decideMaterialGate } from "../exam-near-pending";

let passed = 0, failed = 0;
function t(name: string, cond: boolean, extra?: unknown) {
  if (cond) { passed++; console.log("  OK  " + name); } else { failed++; console.log("  NG  " + name + (extra !== undefined ? "  " + JSON.stringify(extra).slice(0, 300) : "")); }
}

const root = mkdtempSync(join(tmpdir(), "near-pending-"));
try {
  const day = join(root, "2026-12-23"), pdir = join(day, "pending");
  mkdirSync(pdir, { recursive: true });
  const req = { name: "conductor_turn_vectors", url: "https://x.supabase.co/rest/v1/conductor_turn_vectors?select=a", method: "GET", body: "" };
  writeFileSync(join(pdir, "k-ok.json"), JSON.stringify(req));
  writeFileSync(join(pdir, "k-later.json"), JSON.stringify(req));
  writeFileSync(join(pdir, "k-half.json"), '{"name":"match_conductor_focus","url":"https://x');
  writeFileSync(join(pdir, "k-shape.json"), JSON.stringify({ name: "x" }));
  writeFileSync(join(pdir, "k-done.json"), JSON.stringify(req));
  writeFileSync(join(day, "k-done.json"), JSON.stringify({ status: 200, body: "[]" }));

  // 12/23 の晩の形: 一度だけ並べた後、前の頼みの「後ろの読み」が後ろの頼み（k-later）を解いて消す → そこに来た時はファイルが無い
  const listed = readdirSync(pdir).filter((x) => x.endsWith(".json"));
  t("並べた一覧に5つ", listed.length === 5, listed);
  unlinkSync(join(pdir, "k-later.json"));
  writeFileSync(join(day, "k-later.json"), JSON.stringify({ status: 200, body: "[]" }));
  const kinds = Object.fromEntries(listed.map((f) => [f, readPendingRequest(pdir, day, f).kind]));
  t("並べた後に消えた頼みは gone（投げない＝台本が落ちない）", kinds["k-later.json"] === "gone", kinds);
  t("控えがもうある頼みは done", kinds["k-done.json"] === "done", kinds);
  t("書きかけの JSON は bad（残す）", kinds["k-half.json"] === "bad", kinds);
  t("頼みの形でない物は bad", kinds["k-shape.json"] === "bad", kinds);
  const ok = readPendingRequest(pdir, day, "k-ok.json");
  t("読める頼みは ok と中身", ok.kind === "ok" && ok.req.name === "conductor_turn_vectors" && ok.req.method === "GET" && ok.req.body === "", ok);
  const noBody = join(pdir, "k-nobody.json");
  writeFileSync(noBody, JSON.stringify({ name: "a", url: "u", method: "GET" }));
  const nb = readPendingRequest(pdir, day, "k-nobody.json");
  t("body が無い頼みは空の文字にそろえる", nb.kind === "ok" && nb.req.body === "", nb);
  // 読みの途中で消える（存在の確かめの後・読む前に他の係が消す）
  const racing = readPendingRequest(pdir, day, "k-ok.json", {
    existsSync: (p) => p.endsWith(join("pending", "k-ok.json")),
    readFileSync: () => { const e = new Error("ENOENT: no such file") as Error & { code: string }; e.code = "ENOENT"; throw e; },
  });
  t("確かめた後に消えても gone（ENOENT を投げない）", racing.kind === "gone", racing);
  const eperm = readPendingRequest(pdir, day, "k-ok.json", {
    existsSync: (p) => p.endsWith(join("pending", "k-ok.json")),
    readFileSync: () => { const e = new Error("EPERM") as Error & { code: string }; e.code = "EPERM"; throw e; },
  });
  t("ENOENT 以外の読めない訳は bad（残して数える）", eperm.kind === "bad" && /EPERM/.test(eperm.why), eperm);

  // 消す: もう無い頼みは何もしない・他の誤りは投げる
  removePending(join(pdir, "k-done.json"));
  t("頼みを消す", !existsSync(join(pdir, "k-done.json")));
  let threw = false; try { removePending(join(pdir, "k-done.json")); } catch { threw = true; }
  t("もう無い頼みを消しても投げない", !threw);
  let threw2 = false; try { removePending("x", () => { const e = new Error("EBUSY") as Error & { code: string }; e.code = "EBUSY"; throw e; }); } catch { threw2 = true; }
  t("ENOENT 以外の消せない訳は投げる", threw2);

  // 一覧と解けなかった頼み
  mkdirSync(join(root, "2026-12-24", "pending"), { recursive: true });
  writeFileSync(join(root, "2026-12-24", "pending", "k-z.json"), "{}");
  mkdirSync(join(root, "2026-12-22", "pending-stale"), { recursive: true });
  writeFileSync(join(root, "2026-12-22", "pending-stale", "k-s.json"), "{}");
  mkdirSync(join(root, "keys"), { recursive: true });
  const all = listPending(root);
  t("日ごとの頼みの一覧（pending だけ・日の形の置き場だけ）", JSON.stringify(all) === JSON.stringify(["2026-12-23/k-half.json", "2026-12-23/k-nobody.json", "2026-12-23/k-ok.json", "2026-12-23/k-shape.json", "2026-12-24/k-z.json"]), all);
  t("置き場が無ければ空", listPending(join(root, "none")).length === 0);
  const before = ["2026-12-23/a.json", "2026-12-23/b.json", "2026-12-23/c.json"];
  const after = ["2026-12-23/b.json", "2026-12-23/new.json"];
  t("解けなかった頼み＝前にあって後にもある物（解いている間に足された頼みは数えない）", JSON.stringify(stuckPending(before, after)) === JSON.stringify(["2026-12-23/b.json"]), stuckPending(before, after));
  t("全部解けたら空", stuckPending(before, []).length === 0);
} finally {
  rmSync(root, { recursive: true, force: true });
}

// ── 積む前の関所（材料・#1669 ②） ──
{
  const many = Array.from({ length: 589 }, (_, i) => `2026-12-23/k-${i}.json`);
  const left = many.slice(0, 540);
  const g0 = decideMaterialGate({ exam: true, before: [], after: [] });
  t("頼みが無い＝何も書かずに流す", !g0.hold && !g0.retry && g0.line === "");
  const g1 = decideMaterialGate({ exam: true, before: many, after: [] });
  t("全部解けた＝流す（行は書く）", !g1.hold && !g1.retry && g1.stuck === 0 && g1.line.includes("流す"), g1);
  const g2 = decideMaterialGate({ exam: true, before: many, after: many.slice(0, 3) });
  t("数個だけ残る＝止めない（その問題だけ比べの側で外す）", !g2.hold && !g2.retry && g2.stuck === 3, g2);
  const g3 = decideMaterialGate({ exam: true, before: many, after: left });
  t("12/23 の形（589 の大半が残る）＝まずもう一度だけ解く", !g3.hold && g3.retry && g3.stuck === 540, g3);
  const g4 = decideMaterialGate({ exam: true, before: many, after: left, retried: true });
  t("もう一度解いても大半が残る＝$0 で止める", g4.hold && !g4.retry && g4.line.includes("流さない"), g4);
  const g5 = decideMaterialGate({ exam: true, before: many, after: left.slice(0, 100), retried: true });
  t("もう一度で半分より少なくなった＝流す", !g5.hold && g5.stuck === 100, g5);
  const g6 = decideMaterialGate({ exam: true, before: many, after: left, resolverWhy: "no_env" });
  t("鍵のある env が無い＝もう一度解いても同じ＝すぐ止める", g6.hold && !g6.retry && g6.line.includes("no_env"), g6);
  const g7 = decideMaterialGate({ exam: true, before: many, after: left, retried: true, force: true });
  t("--force の依頼は止めない（行は書く）", !g7.hold && g7.line.includes("--force"), g7);
  const g8 = decideMaterialGate({ exam: true, before: many, after: left, retried: true, env: { EXAM_MATERIAL_GATE: "shadow" } });
  t("shadow＝止めずに「本当なら止める」と書く", !g8.hold && g8.line.includes("shadow"), g8);
  const g9 = decideMaterialGate({ exam: true, before: many, after: left, retried: true, env: { EXAM_MATERIAL_GATE: "off" } });
  t("off＝何もしない", !g9.hold && !g9.retry && g9.line === "", g9);
  const g10 = decideMaterialGate({ exam: false, before: many, after: left, retried: true });
  t("試験でない依頼（tsc・読むだけの cmd）は見ない", !g10.hold && g10.line === "", g10);
  const few = Array.from({ length: 30 }, (_, i) => `2026-12-24/k-${i}.json`);
  const g11 = decideMaterialGate({ exam: true, before: few, after: few.slice(0, 19), retried: true });
  t("解けない頼みが 20 に届かない＝割合が高くても止めない", !g11.hold && g11.stuck === 19, g11);
  const g12 = decideMaterialGate({ exam: true, before: few, after: few.slice(0, 19), retried: true, env: { EXAM_MATERIAL_GATE_MIN: "10" } });
  t("EXAM_MATERIAL_GATE_MIN で線を下げられる", g12.hold, g12);
  const g13 = decideMaterialGate({ exam: true, before: many, after: [...left, "2026-12-24/new-1.json", "2026-12-24/new-2.json"], retried: true });
  t("解いている間に他の係が足した頼みは解けない数に入れない", g13.stuck === 540, g13);
}
console.log(`\n${passed} OK / ${failed} NG`);
if (failed) process.exit(1);
