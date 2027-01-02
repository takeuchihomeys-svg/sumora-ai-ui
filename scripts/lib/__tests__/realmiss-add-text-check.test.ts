// 2027-01-02 作業員W1（#2254 の C2・統括役 01/02「竹内さんの送信の問題に文の照らしは、足す時の関所として OK」）: scripts/lib/realmiss-add-text-check.ts
// 実行: npx tsx scripts/lib/__tests__/realmiss-add-text-check.test.ts（DB・LLM なし・文は全部作り物）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ADD_TEXT_JA, ADD_TEXT_SKIP, addTextCheckOf, addTextCheckOn, addTextTallyLine } from "../realmiss-add-text-check";
import { OWNER_ACCEPT_TAG, staffCodesOf, type RealmissRow } from "../realmiss-table";

let n = 0; const t = (name: string, ok: boolean) => { assert.ok(ok, name); n++; };
const ROOT = join(__dirname, "..", "..", "..");
const AT = "2026-12-10T01:08:00.000Z";
const PLAIN = "ありがとうございます。引き続きよろしくお願い致します。";
const CHECK = "管理会社に確認させて頂きます。";
const EST = "お見積書を作成しお送りさせて頂きます。";
const texts = (...xs: Array<string | { text: string; burst: boolean }>) => ({ staff_texts: xs.map((x) => (typeof x === "string" ? { text: x, at: AT, burst: true } : { text: x.text, at: AT, burst: x.burst })) });
const c = (o: { writer?: string; staffCodes?: string[]; ownerKb?: string | null; accept: string[]; mustNot?: string[]; tags?: string[]; decisions?: Array<{ kb: string }>; row: ReturnType<typeof texts> }) =>
  addTextCheckOf({ writer: o.writer ?? "takeuchi", staffCodes: o.staffCodes ?? ["返信"], ownerKb: o.ownerKb ?? null, spec: { accept: o.accept, mustNot: o.mustNot ?? [], tags: o.tags ?? [], decisions: o.decisions }, row: o.row as unknown as Pick<RealmissRow, "staff_texts"> });

t("既定は入る・off で止まる", addTextCheckOn({}) && !addTextCheckOn({ REALMISS_ADD_TEXT_CHECK: "off" }) && !addTextCheckOn({ REALMISS_ADD_TEXT_CHECK: " Off" }));
// 見ない番
t("竹内さんの番でない → 見ない", c({ writer: "employee", accept: ["返信"], row: texts(CHECK) }).kind === "not_takeuchi");
t("まとまりで AIX を押した番 → 文で読まない", c({ staffCodes: ["AIX:property_check_result", "2段:check"], accept: ["返信"], row: texts(CHECK) }).kind === "aix_route");
t("read の決め（ownerKb）・札 正解:竹内さんの決め・欄 decisions → 決めが元の正解（見ない）", c({ ownerKb: "abcd1234", accept: ["返信"], row: texts(CHECK) }).kind === "decided" && c({ tags: [OWNER_ACCEPT_TAG], accept: ["返信"], row: texts(CHECK) }).kind === "decided" && c({ decisions: [{ kb: "abcd1234" }], accept: ["返信"], row: texts(CHECK) }).kind === "decided");
t("まとまりの手打ちが無い（まとまりの外の文だけ・空）→ 見きれない（作る）", c({ accept: ["返信"], row: texts({ text: CHECK, burst: false }) }).kind === "no_text" && c({ accept: ["返信"], row: texts() }).kind === "no_text");
// 照らす番
{
  const ok = c({ accept: ["返信"], row: texts(PLAIN) });
  t("約束の無い文・正解 返信 → 通す（読み 返信）", ok.kind === "ok" && ok.read === "返信" && ok.why === null);
  const m = c({ accept: ["返信"], row: texts(CHECK) });
  t("確認の約束の文・正解 返信（q580・q609 の形）→ 通らない＝作らない", m.kind === "mismatch" && m.read === "2段:check" && !!m.why && m.why.startsWith(ADD_TEXT_JA) && m.why.includes("読み 2段:check") && m.why.includes("正解 返信"));
  t("訳に文を入れない（符号だけ）", !!m.why && !m.why.includes("管理会社") && !m.why.includes("確認させて"));
  const mn = c({ accept: ["返信", "2段:check"], mustNot: ["2段"], row: texts(CHECK) });
  t("約束の文が言ってはいけない 2段 に当たる → 通らない（当たった符号を訳に）", mn.kind === "mismatch" && !!mn.why && mn.why.includes("言ってはいけない 2段"));
  t("約束の文・正解が同じ約束 → 通す", c({ accept: ["2段:check"], row: texts(CHECK) }).kind === "ok" && c({ accept: ["2段:estimate"], row: texts(PLAIN, EST) }).kind === "ok");
  t("まとまりの手打ちを全部つないで読む（2通目の約束も読む）", c({ accept: ["返信"], row: texts(PLAIN, EST) }).read === "2段:estimate");
  t("まとまりの外の約束の文は読まない", c({ accept: ["返信"], row: texts(PLAIN, { text: CHECK, burst: false }) }).kind === "ok");
}
// 表の正解の作り（staffCodesOf）との食い違いを見つける＝見張りが番の時に読んだ言った事（staff_acts）が古い時
{
  const row = (staffActs: string[] | null, ...xs: string[]) => ({ ...texts(...xs), verdict_detail: staffActs ? { staff_acts: staffActs } : {}, staff_aix: [] }) as unknown as RealmissRow;
  const fresh = row(null, CHECK);
  const gold = staffCodesOf(fresh, "reply");
  t("見張りの読みが無い番: 表の正解（今の読み）と文の照らしは必ず合う", gold.join() === "2段:check" && c({ accept: gold, row: texts(CHECK) }).kind === "ok");
  const stale = row([], CHECK);
  const goldStale = staffCodesOf(stale, "reply");
  t("見張りの読みが古い番（約束を読んでいない）: 表の正解は 返信・文の照らしは 2段:check＝通らない", goldStale.join() === "返信" && c({ accept: goldStale, row: texts(CHECK) }).kind === "mismatch");
}
// 数の行
{
  const line = addTextTallyLine({ ok: 3, mismatch: 1, aix_route: 2 }, [{ watch: 123, read: "2段:check", accept: ["返信"] }]);
  t("数の行: 種類の数と作らない番（見張りの id と符号だけ）", line.includes("通す 3") && line.includes("通らない（作らない） 1") && line.includes("#123（読み 2段:check→正解 返信）") && line.includes("REALMISS_ADD_TEXT_CHECK"));
  t("数の行: 作らない番が無ければ id を出さない", !addTextTallyLine({ ok: 2 }, []).includes("作らない:"));
}
// つながり（台本が本当に使っているか・作る前に飛ばすか・下見にも出すか）
{
  const build = readFileSync(join(ROOT, "scripts/realmiss-table-build.ts"), "utf8");
  const loop = build.slice(build.indexOf("// ⑤ 問題を作って足す"));
  t("台本: 新しく作る番だけ照らす（使い回しは関所③）", build.includes("for (const x of items.filter((i) => !i.reuse))") && build.includes("addTextCheckOf({ writer: x.meta.writer, staffCodes: x.meta.staffCodes, ownerKb: x.meta.ownerKb ?? null, spec: x.spec, row: r })"));
  t("台本: ⑤ で buildProblem の前に飛ばし、訳を作れなかった訳と竹内さんの番の行き先に残す", loop.indexOf("textSkip.get(it.meta.watchId)") > 0 && loop.indexOf("textSkip.get(it.meta.watchId)") < loop.indexOf("buildProblem(s as never)") && loop.includes("buildSkipById.set(it.meta.watchId, ADD_TEXT_SKIP)") && ADD_TEXT_SKIP.length > 0);
  t("台本: 下見の竹内さんの番の行き先にも飛ばす番を出す", build.includes("textSkipShort))}（下見＝作る予定の形）"));
}

console.log(`realmiss-add-text-check: ${n} OK`);
