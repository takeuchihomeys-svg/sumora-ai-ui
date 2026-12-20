// app/lib/__tests__/sent-properties-link.test.ts — 会話が物件顧客に結ばれた時の送った物件の顧客の空き埋め（SENT_PROPERTIES_LINK_FILL・作業員D・2026-12-09）
import { fillSentPropertiesCustomer, linkFillTargets, sentPropertiesLinkFillOn, sweepSentPropertiesLink } from "../sent-properties-link";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };

type Row = { id: string; conversation_id: string | null; property_customer_id: string | null };
// 小さな偽の DB（select→eq→is→limit / update→in→eq→is→select の順だけを真似る）
function fakeDb(rows: Row[]) {
  const updates: Array<{ ids: string[]; value: string }> = [];
  const db = {
    from: (_t: string) => ({
      select: (_c: string) => {
        const f: Array<(r: Row) => boolean> = [];
        const q = {
          eq: (k: keyof Row, v: string) => { f.push((r) => r[k] === v); return q; },
          is: (k: keyof Row, _v: null) => { f.push((r) => r[k] == null); return q; },
          limit: async (_n: number) => ({ data: rows.filter((r) => f.every((g) => g(r))).map((r) => ({ ...r })), error: null }),
        };
        return q;
      },
      update: (v: { property_customer_id: string }) => {
        const f: Array<(r: Row) => boolean> = [];
        const q = {
          in: (k: keyof Row, xs: string[]) => { f.push((r) => xs.includes(String(r[k]))); return q; },
          eq: (k: keyof Row, x: string) => { f.push((r) => r[k] === x); return q; },
          is: (k: keyof Row, _x: null) => { f.push((r) => r[k] == null); return q; },
          select: async (_c: string) => {
            const hit = rows.filter((r) => f.every((g) => g(r)));
            for (const r of hit) r.property_customer_id = v.property_customer_id;
            updates.push({ ids: hit.map((r) => r.id), value: v.property_customer_id });
            return { data: hit.map((r) => ({ id: r.id })), error: null };
          },
        };
        return q;
      },
    }),
  };
  return { db: db as never, updates };
}

(async () => {
  // 純粋な判定
  const rs: Row[] = [
    { id: "a", conversation_id: "c1", property_customer_id: null },
    { id: "b", conversation_id: "c1", property_customer_id: "p-other" },
    { id: "c", conversation_id: "c2", property_customer_id: null },
  ];
  t("空きで同じ会話の行だけ", JSON.stringify(linkFillTargets(rs, "c1").map((r) => r.id)) === '["a"]');

  // スイッチ
  t("既定 off", !sentPropertiesLinkFillOn({}));
  t("on で入る", sentPropertiesLinkFillOn({ SENT_PROPERTIES_LINK_FILL: "on" }));

  // off の時は DB に触らない
  const prev = process.env.SENT_PROPERTIES_LINK_FILL;
  delete process.env.SENT_PROPERTIES_LINK_FILL;
  {
    const rows: Row[] = rs.map((r) => ({ ...r }));
    const { db, updates } = fakeDb(rows);
    const r = await fillSentPropertiesCustomer(db, "c1", "p1");
    t("off は書かない", r.filled === 0 && updates.length === 0 && rows[0].property_customer_id === null, r);
  }
  // on: 空きだけ埋める・他の顧客の行と他の会話は触らない
  process.env.SENT_PROPERTIES_LINK_FILL = "on";
  {
    const rows: Row[] = rs.map((r) => ({ ...r }));
    const { db } = fakeDb(rows);
    const r = await fillSentPropertiesCustomer(db, "c1", "p1");
    t("on は空きを埋める", r.filled === 1 && rows[0].property_customer_id === "p1", r);
    t("他の顧客の行は変えない", rows[1].property_customer_id === "p-other");
    t("他の会話は変えない", rows[2].property_customer_id === null);
    const r2 = await fillSentPropertiesCustomer(db, "c1", "p1");
    t("2回目は何もしない", r2.filled === 0 && r2.ids.length === 0, r2);
  }
  // dryRun は数えるだけ
  {
    const rows: Row[] = rs.map((r) => ({ ...r }));
    const { db, updates } = fakeDb(rows);
    const r = await fillSentPropertiesCustomer(db, "c1", "p1", { dryRun: true });
    t("dryRun は書かない", r.ids.length === 1 && updates.length === 0 && rows[0].property_customer_id === null, r);
  }
  // id が欠けたら何もしない
  {
    const { db, updates } = fakeDb(rs.map((r) => ({ ...r })));
    const r = await fillSentPropertiesCustomer(db, "c1", null);
    t("顧客 id が無ければ何もしない", r.filled === 0 && updates.length === 0);
  }
  // 毎晩の空き埋め: off なら DB に触らない
  process.env.SENT_PROPERTIES_LINK_FILL = "off";
  { let touched = false; const r = await sweepSentPropertiesLink({ from: () => { touched = true; throw new Error("x"); } } as never); t("毎晩: off は触らない", !r.on && !touched, r); }
  if (prev === undefined) delete process.env.SENT_PROPERTIES_LINK_FILL; else process.env.SENT_PROPERTIES_LINK_FILL = prev;

  console.log(`sent-properties-link: ${pass} pass / ${fail} fail`);
  if (fail) process.exit(1);
})();
