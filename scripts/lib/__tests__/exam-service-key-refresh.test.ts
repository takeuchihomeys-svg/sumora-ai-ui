// 2026-12-23 W2（統括役の頼み・exam_runs が 12/15〜12/22 に0行）: 係が立ち上げた後に .env.local へ入れた鍵を読み直す（exam-conductor-core.serviceKeyRefresh）
// 実行: npx tsx scripts/lib/__tests__/exam-service-key-refresh.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { dotenvValueOf, serviceKeyRefresh, runnerNameOf, serviceKeyMissingLine } from "../exam-conductor-core";
import { examRunsServiceKeyMissing } from "../../../app/lib/exam-runs";

let n = 0; const t = (name: string, ok: boolean) => { assert.ok(ok, name); n++; };
const K = "sb_secret_test_0000000000000000000000000"; // 試験だけの偽の値（本物の鍵ではない）

// ─── .env の文の読み ───
t("1行を読む", dotenvValueOf(`A=1\nSUPABASE_SERVICE_ROLE_KEY=${K}\nB=2`, "SUPABASE_SERVICE_ROLE_KEY") === K);
t("CRLF・前後の引用符（\" と '）を外す", dotenvValueOf(`SUPABASE_SERVICE_ROLE_KEY="${K}"\r\n`, "SUPABASE_SERVICE_ROLE_KEY") === K && dotenvValueOf(`SUPABASE_SERVICE_ROLE_KEY='${K}'\r\n`, "SUPABASE_SERVICE_ROLE_KEY") === K);
t("export 付きも読む", dotenvValueOf(`export SUPABASE_SERVICE_ROLE_KEY=${K}`, "SUPABASE_SERVICE_ROLE_KEY") === K);
t("同じ名前が2行なら後の行（node の --env-file と同じ）", dotenvValueOf(`SUPABASE_SERVICE_ROLE_KEY=old\nSUPABASE_SERVICE_ROLE_KEY=${K}`, "SUPABASE_SERVICE_ROLE_KEY") === K);
t("似た名前・注の行は読まない", dotenvValueOf(`SUPABASE_SERVICE_ROLE_KEY_OLD=x\n# SUPABASE_SERVICE_ROLE_KEY=y`, "SUPABASE_SERVICE_ROLE_KEY") === "");
t("文が無い・名前が無い時は空", dotenvValueOf(null, "SUPABASE_SERVICE_ROLE_KEY") === "" && dotenvValueOf("A=1", "SUPABASE_SERVICE_ROLE_KEY") === "");

// ─── 読み直し ───
let reads = 0; const file = (txt: string | null) => () => { reads++; return txt; };
reads = 0;
const keep = serviceKeyRefresh({ SUPABASE_SERVICE_ROLE_KEY: K }, file("SUPABASE_SERVICE_ROLE_KEY=other"));
t("env に鍵がある時は替えない・ファイルも読まない", keep.key === K && !keep.refreshed && reads === 0);
// 12/16 から動く run-remote-1 と同じ形: 立ち上げた時の env に鍵が無く、後から .env.local に鍵が入った
const late = serviceKeyRefresh({ NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co" }, file(`NEXT_PUBLIC_SUPABASE_URL=https://x.supabase.co\nSUPABASE_SERVICE_ROLE_KEY=${K}\n`));
t("env に無く .env.local にある時は読み直す", late.key === K && late.refreshed);
t("読み直した鍵なら exam_runs の書き込みの関所を通る（前は no_service_key）", examRunsServiceKeyMissing({}) && !examRunsServiceKeyMissing({ SUPABASE_SERVICE_ROLE_KEY: late.key }));
t("\"invalid\" は無い扱い（env も .env.local も）", serviceKeyRefresh({ SUPABASE_SERVICE_ROLE_KEY: "invalid" }, file(`SUPABASE_SERVICE_ROLE_KEY=${K}`)).refreshed && serviceKeyRefresh({}, file("SUPABASE_SERVICE_ROLE_KEY=invalid")).key === "");
const none = serviceKeyRefresh({ SUPABASE_SERVICE_ROLE_KEY: "  " }, file(null));
t("どちらにも無い時は空のまま（公開の鍵で書きに行かない）", none.key === "" && !none.refreshed);

// ─── 係の名前・知らせの文 ───
t("係の名前", runnerNameOf(["node", "x", "--run"]) === "run" && runnerNameOf(["--run", "--remote"]) === "run-remote-1" && runnerNameOf(["--run", "--remote", "--lane=2"]) === "run-remote-2" && runnerNameOf(["--run", "--remote", "--lane=x"]) === "run-remote-1");
const line = serviceKeyMissingLine("run-remote-1", 27288, "2026-12-16T12:59:02.455Z", "C:/w/exam-night");
t("知らせの文に係・pid・立ち上げ・.env.local の場所が入る", line.includes("run-remote-1") && line.includes("27288") && line.includes("2026-12-16T12:59Z") && line.includes("C:/w/exam-night") && line.includes("exam_runs"));

// ─── 係の台本が読み直しを通す（文の点検） ───
const src = readFileSync(join(__dirname, "..", "..", "exam-conductor.ts"), "utf8");
const fin = src.slice(src.indexOf("function finish("), src.indexOf("function finish(") + 4000);
t("結果を DB に残す前に読み直す", /refreshServiceKey\("結果を DB に残す前"\);[\s\S]{0,200}upsertExamRun\(db\(\) as never, row\)/.test(fin));
t("書けない時は係の名前と pid を出す", fin.includes("DBには残せません（${w.error}・係 ${runnerNameOf(process.argv)}・pid ${process.pid}）"));
t("読み直したら作り置きの DB の口を捨てる（公開の鍵の口を使わない）", /process\.env\.SUPABASE_SERVICE_ROLE_KEY = r\.key;\s*_sb = null; _healthSb = null;/.test(src));
// 2026-12-25 統括役（合流の対の試験で main でも落ちていた）: 7e1d44906（12/24 #1599 ②）の「晩 ${nr.key}」（晩の鍵＝日付）を鍵の中身と取り違えていた。
//   読み直しの結果の変数 r だけを見る（\b で nr.key・r.keyed を外す）
t("読み直しのログに鍵の中身を出さない", !/log\([^)]*\br\.key\b/.test(src));
t("係の立ち上げと見回りで鍵を確かめる", (src.match(/serviceKeyPresentOrNotify\(startedAt\);/g) ?? []).length === 2);
t("弱い所を台帳に入れる前にも読み直す", /refreshServiceKey\("弱い所を台帳に入れる前"\);[\s\S]{0,120}process\.env\.SUPABASE_SERVICE_ROLE_KEY \? await recordExamWeaknesses/.test(src));
console.log(`exam-service-key-refresh ok ${n}`);
