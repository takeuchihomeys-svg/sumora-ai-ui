// 2026-12-24 作業員W2（台帳 #1588）: 積む前の「判断に使える形」の点検（exam-queue-usable.ts）の試験。文はすべて作った文（実物の会話は使わない）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { queueUsableOn, underUsable, netMode, problemNetCategory, customerNetNullIds, netDrops, netDropLine, queueUsableRecord } from "../exam-queue-usable";
import { skipEmployeeOn, skipBrainNullOn } from "../exam-preflight";
import { examSplitZeroStopOn } from "../exam-conductor-core";
import { screeningSensitiveSignal } from "../../../app/lib/screening-sensitive";

let ok = 0, ng = 0;
const t = (name: string, f: () => unknown) => { try { const r = f(); if (r === false) throw new Error("false"); ok++; } catch (e) { ng++; console.log("NG", name, e instanceof Error ? e.message : e); } };

// ── 傘と、傘の下の3つ ──
t("傘は既定 off", () => !queueUsableOn({}) && queueUsableOn({ EXAM_QUEUE_USABLE: "on" }) && !queueUsableOn({ EXAM_QUEUE_USABLE: "off" }));
t("傘の下: 既定 off・傘 on で on・名指しの =off は傘があっても off・名指しの =on は傘なしで on", () =>
  !underUsable("EXAM_ADD_SKIP_EMPLOYEE", {}) && underUsable("EXAM_ADD_SKIP_EMPLOYEE", { EXAM_QUEUE_USABLE: "on" })
  && !underUsable("EXAM_ADD_SKIP_EMPLOYEE", { EXAM_QUEUE_USABLE: "on", EXAM_ADD_SKIP_EMPLOYEE: "off" }) && underUsable("EXAM_ADD_SKIP_EMPLOYEE", { EXAM_ADD_SKIP_EMPLOYEE: "on" }));
t("従業員の番・null で解けない・0問の空回りの3つが傘に従う（既定は off のまま）", () =>
  !skipEmployeeOn({}) && !skipBrainNullOn({}) && !examSplitZeroStopOn({})
  && skipEmployeeOn({ EXAM_QUEUE_USABLE: "on" }) && skipBrainNullOn({ EXAM_QUEUE_USABLE: "on" }) && examSplitZeroStopOn({ EXAM_QUEUE_USABLE: "on" })
  && !skipBrainNullOn({ EXAM_QUEUE_USABLE: "on", EXAM_ADD_SKIP_BRAIN_NULL: "off" }) && !examSplitZeroStopOn({ EXAM_QUEUE_USABLE: "on", EXAM_SPLIT_ZERO_STOP: "off" }));
t("網の点検の形: 傘なしは off・傘 on は text・texthist・名指しの off", () =>
  netMode({}) === "off" && netMode({ EXAM_QUEUE_USABLE_NET: "text" }) === "off" && netMode({ EXAM_QUEUE_USABLE: "on" }) === "text"
  && netMode({ EXAM_QUEUE_USABLE: "on", EXAM_QUEUE_USABLE_NET: "texthist" }) === "texthist" && netMode({ EXAM_QUEUE_USABLE: "on", EXAM_QUEUE_USABLE_NET: "off" }) === "off");

// ── 会話の文の網（作った文） ──
const sig = (s: string) => screeningSensitiveSignal(s);
t("会話の文に網が当たる問題は当たりの種類を返す（語・文は返さない）", () => {
  const c = problemNetCategory({ id: "qx1", context: [{ t: "よろしくお願いします" }, { t: "在留カードの期限が来月です" }] }, sig);
  return c === "国籍・在留";
});
t("物件の条件の言い方（外国人可）は当てない・空の会話は null", () =>
  problemNetCategory({ id: "qx2", context: [{ t: "外国人可の物件を探しています" }] }, sig) === null && problemNetCategory({ id: "qx3", context: [] }, sig) === null && problemNetCategory(null, sig) === null);

// ── 口の網の null（お客様の文だけ・こちらの見出しは数えない） ──
const log = [
  "レーン（EXAM_CONCURRENCY=2）: 2本 YUMA2（aaaaaaaa・線 x）・YUMA3（bbbbbbbb・線 y）",
  "=== テスト「brain-exam-x」 試行錯誤（全部 DeepSeek・Claude は止める） ===",
  '[llm-alt] 本文に審査の事情 → 別クラウドに出さない {"route":"brain_full","to":"deepseek","category":"国籍・在留","conversationId":"aaaaaaaa-0000","at":{"category":"国籍・在留","word":"w","msgIndex":3,"role":"user","head":"はい"}}',
  '[llm-alt] 本文に審査の事情 → 別クラウドに出さない {"route":"brain_fresh","to":"deepseek","category":"前科","conversationId":"bbbbbbbb-0000","at":{"category":"前科","word":"w","msgIndex":0,"role":"user","head":"【今の番（材料）】"}}',
  "[YUMA2] ✕ q901#1 [場面] ブレイン=- 正解=返信 失敗: ブレインが null",
  "[YUMA3] ✕ q902#1 [場面] ブレイン=- 正解=返信 失敗: ブレインが null",
  '[llm-alt] 本文に審査の事情 → 別クラウドに出さない {"route":"brain_full","to":"deepseek","category":"職業（夜の仕事・無職 等）","conversationId":"aaaaaaaa-0000"}',
  "[YUMA2] ✕ q903#1 [場面] ブレイン=- 正解=返信 失敗: ブレインが null",
  "[YUMA3] ✕ q904#1 [場面] ブレイン=- 正解=返信 失敗: ブレインが null",
].join("\n");
t("お客様の文の網の null だけ数える（こちらの見出し【…】・at の無い古い行・網の無い null は数えない）", () => {
  const s = customerNetNullIds(log);
  return s.has("q901") && !s.has("q902") && !s.has("q903") && !s.has("q904") && s.size === 1;
});

// ── 外す問題 ──
const cat = (id: string) => (id === "q1" || id === "q3" ? "国籍・在留" : null);
t("text: 会話の文に当たる問題を外す（当たらない問題は残す）", () => { const d = netDrops(["q1", "q2", "q3"], { mode: "text", finalClaude: false, textCat: cat }); return d.drop.map((x) => x.id).join(",") === "q1,q3" && !d.warn.length; });
t("Claude の最後の回は外さない（網は Claude で解ける）", () => { const d = netDrops(["q1", "q3"], { mode: "text", finalClaude: true, textCat: cat }); return !d.drop.length && !d.warn.length; });
t("texthist: 前歴のある物だけ外し、無い物は残して数える", () => { const d = netDrops(["q1", "q3"], { mode: "texthist", finalClaude: false, textCat: cat, hist: new Set(["q3"]) }); return d.drop.map((x) => x.id).join(",") === "q3" && d.warn.map((x) => x.id).join(",") === "q1" && /直近3日/.test(d.drop[0].why); });
t("off は何もしない", () => { const d = netDrops(["q1"], { mode: "off", finalClaude: false, textCat: cat }); return !d.drop.length && !d.warn.length; });
t("記録の1行と jsonl: 番号と種類だけ（会話の文・語は入れない）", () => {
  const d = netDrops(["q1", "q2"], { mode: "text", finalClaude: false, textCat: cat });
  const line = netDropLine(d, 1), rec = JSON.parse(queueUsableRecord({ at: "2026-12-24T00:00:00Z", label: "x", switchName: "SW", drop: d.drop, warn: d.warn, left: 1 }));
  return /q1/.test(line) && /国籍・在留/.test(line) && /残り 1問/.test(line) && rec.netDrop.join(",") === "q1" && Object.keys(rec).join(",") === "at,label,switch,netDrop,netWarn,employee,left,note" && netDropLine({ drop: [], warn: [] }, 3) === "";
});

// ── 配線（係の --add） ──
const c = readFileSync(join(__dirname, "..", "..", "exam-conductor.ts"), "utf8");
t("配線: 従業員の番の外しの後に網の点検・守りの候補からも外す・jsonl に残す・全部外れたら積まない", () =>
  c.includes("qu.netDrops(ids, { mode, finalClaude, textCat, hist })") && c.includes("!empSkip.has(id) && !netSkip.has(id)") && c.includes('"queue-usable.jsonl"')
  && c.includes("積まない: 問題が全部、会話の文に審査の事情の網が当たる") && c.includes('flag("include-net")') && c.indexOf("qu.netDrops(ids") > c.indexOf("問題が全部、正解が従業員の番"));
t("配線: 係の設定（config.json）の queueUsable で傘が入る（env の名指しが先）", () => c.includes("readJson<{ queueUsable?: string }>(CONFIG, {}).queueUsable") && c.indexOf("readJson<{ queueUsable?: string }>(CONFIG") > c.indexOf("const readJson = "));
const pf = readFileSync(join(__dirname, "..", "exam-preflight.ts"), "utf8"), core = readFileSync(join(__dirname, "..", "exam-conductor-core.ts"), "utf8");
t("配線: 3つの関所が傘を読む", () => pf.includes('underUsable("EXAM_ADD_SKIP_EMPLOYEE", env)') && pf.includes('underUsable("EXAM_ADD_SKIP_BRAIN_NULL", env)') && core.includes('underUsable("EXAM_SPLIT_ZERO_STOP", env)'));

console.log(`exam-queue-usable: ${ok} OK / ${ng} NG`);
if (ng) process.exit(1);
