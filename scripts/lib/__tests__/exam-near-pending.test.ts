// 2026-12-24 作業員W2（台帳 #1669）: 鍵が要る読みの頼みを投げずに読む（exam-near-pending）
// 実行: npx tsx scripts/lib/__tests__/exam-near-pending.test.ts（env 不要・全 OK で exit 0）
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, unlinkSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { readPendingRequest, removePending, listPending, stuckPending } from "../exam-near-pending";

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
console.log(`\n${passed} OK / ${failed} NG`);
if (failed) process.exit(1);
