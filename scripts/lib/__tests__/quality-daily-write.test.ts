// scripts/lib/__tests__/quality-daily-write.test.ts — 2027-01-02 作業員W1（台帳 #2282）quality_daily へ組ごとに書く
//   実行: npx tsx scripts/lib/__tests__/quality-daily-write.test.ts
//   偽の DB は本物の Postgres と同じく「1回の upsert に決まり（CHECK）の外の行が1行でもあれば丸ごと断る」。
//   見る事: 前の形（1回の upsert）は本番の行も0行・今の形（組ごと）は本番の行が残り、試験の組は送らずに断りの文（流れの点検の目印付き）と終わりの番号 1 の材料
import assert from "node:assert/strict";
import { qdWritePlanOf, qdRefusedLineOf, qdWriteOk, upsertQdGroups, QD_SCOPE_REFUSED_MARK, type QdWriteRowLike } from "../quality-daily-write";
import { NIGHT_WRITE_REFUSED_RE } from "../improve-flow-bottlenecks";
import { QD_SCOPES } from "../../../app/lib/quality-daily-scope";

let ok = 0;
const t = async (name: string, fn: () => void | Promise<void>) => { await fn(); ok++; console.log(`  OK  ${name}`); };

type Row = QdWriteRowLike & { value: number };
const prod: Row[] = [{ day: "2027-01-01", metric: "miss_layer:coverage", scope: "takeuchi", value: 88.9 }, { day: "2027-01-01", metric: "miss_layer:top_owned", scope: "all", value: 0 }];
const exam: Row[] = [{ day: "2027-01-01", metric: "miss_layer:coverage", scope: "exam", value: 48.7 }];

/** 本物と同じ断り方の偽の DB（1行でも決まりの外なら丸ごと断る・書けた行を貯める） */
function fakeDb(fail?: (rows: Row[]) => string | null) {
  const stored: Row[] = [];
  const calls: number[] = [];
  const sb = {
    from: (table: string) => ({
      upsert: async (rows: Row[]) => {
        assert.equal(table, "quality_daily");
        calls.push(rows.length);
        const bad = rows.find((r) => r.scope != null && !(QD_SCOPES as readonly string[]).includes(r.scope));
        if (bad) return { error: { message: 'new row for relation "quality_daily" violates check constraint "quality_daily_scope_chk"' } };
        const e = fail?.(rows);
        if (e) return { error: { message: e } };
        stored.push(...rows);
        return { error: null };
      },
    }),
  };
  return { sb: sb as never, stored, calls };
}

(async () => {
  await t("前の形（1回の upsert に本番と試験を混ぜる）＝本番の行も0行（01/01 の晩の実物）", async () => {
    const db = fakeDb();
    const { error } = await (db.sb as { from: (t: string) => { upsert: (r: Row[]) => Promise<{ error: { message: string } | null }> } }).from("quality_daily").upsert([...prod, ...exam]);
    assert.ok(error && /violates check constraint "quality_daily_scope_chk"/.test(error.message));
    assert.equal(db.stored.length, 0);
    assert.ok(NIGHT_WRITE_REFUSED_RE.test(error!.message), "流れの点検の型に当たる");
  });
  await t("今の形: 本番の組は書け、試験の組は送らずに断りの文（目印付き）・qdWriteOk は false", async () => {
    const db = fakeDb();
    const logs: string[] = [], errs: string[] = [];
    const res = await upsertQdGroups(db.sb, [{ label: "本番・2027-01-01", rows: prod }, { label: "試験・2027-01-01", rows: exam }], { log: (s) => logs.push(s), err: (s) => errs.push(s) });
    assert.deepEqual(db.stored, prod);
    assert.deepEqual(db.calls, [2]); // 試験の組は DB に送っていない
    assert.deepEqual(res.map((r) => [r.label, r.sent, r.refused, r.error]), [["本番・2027-01-01", 2, 0, null], ["試験・2027-01-01", 0, 1, null]]);
    assert.equal(qdWriteOk(res), false);
    assert.ok(errs.length === 1 && errs[0].includes(QD_SCOPE_REFUSED_MARK) && errs[0].includes("scope exam") && NIGHT_WRITE_REFUSED_RE.test(errs[0]), errs.join("\n"));
    assert.ok(logs.some((l) => l.includes("本番・2027-01-01") && l.includes("2行")));
  });
  await t("片方の組が DB の誤りで落ちても、もう片方は書く（順番によらない）", async () => {
    const db = fakeDb((rows) => (rows.some((r) => r.metric === "miss_layer:coverage") ? "canceling statement due to statement timeout" : null));
    const other: Row[] = [{ day: "2027-01-01", metric: "foundation_gap:miss_layer", scope: "all", value: 3 }];
    const res = await upsertQdGroups(db.sb, [{ label: "A", rows: prod }, { label: "B", rows: other }], { log: () => {}, err: () => {} });
    assert.deepEqual(db.stored, other);
    assert.equal(res[0].error, "canceling statement due to statement timeout");
    assert.equal(res[0].sent, 0);
    assert.equal(res[1].sent, 1);
    assert.equal(qdWriteOk(res), false);
  });
  await t("全部内なら qdWriteOk は true・空の組は DB に送らない", async () => {
    const db = fakeDb();
    const res = await upsertQdGroups(db.sb, [{ label: "本番", rows: prod }, { label: "試験", rows: [] }], { log: () => {}, err: () => {} });
    assert.equal(qdWriteOk(res), true);
    assert.deepEqual(db.calls, [2]);
  });
  await t("計画（純関数）: 組ごとの送る行と断る行・断りの1行は値を入れない", async () => {
    const p = qdWritePlanOf([{ label: "試験", rows: [...exam, { day: "2027-01-01", metric: "x:y", scope: "all_staff", value: 1 }] }]);
    assert.equal(p[0].send.length, 0);
    assert.deepEqual(p[0].refusedScopes, ["exam", "all_staff"]);
    const line = qdRefusedLineOf(p[0]);
    assert.ok(line.includes("2行を書かない") && line.includes("scope exam・all_staff") && !line.includes("48.7"));
  });
  console.log(`\n${ok} OK`);
})().catch((e) => { console.error(e); process.exit(1); });
