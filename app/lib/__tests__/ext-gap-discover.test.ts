/**
 * 抜け発見の正本（決定論）
 * 実行: npx tsx app/lib/__tests__/ext-gap-discover.test.ts
 */
import {
  discoverGapsFromAudits,
  flattenAuditSteps,
  scaffoldBottleneckLine,
} from "../ext-gap-discover";
import { EXT_REFLECT_BOTTLENECKS } from "../ext-reflect-bottlenecks";

let pass = 0;
let fail = 0;
function ok(name: string, cond: boolean, detail?: string) {
  if (cond) {
    pass++;
    console.log("  ✓ " + name);
  } else {
    fail++;
    console.log("  ✗ " + name + (detail ? " :: " + detail : ""));
  }
}

{
  const f = flattenAuditSteps([{ k: "reset_press", d: "ok" }, "page:reset_press_hidden"]);
  ok("flatten が keys を出す", f.keys.includes("reset_press"));
  ok("flatten が texts を出す", f.texts.some((t) => /reset_press_hidden/.test(t)));
}

{
  const g = discoverGapsFromAudits({ rows: [], diskVersion: "9.9.9", bottlenecks: EXT_REFLECT_BOTTLENECKS });
  ok("版に bn が無いと version_without_bn", g.some((x) => x.kind === "version_without_bn"));
}

{
  const g = discoverGapsFromAudits({
    rows: [
      {
        id: "aaaaaaaa",
        ext_version: "2.8.333",
        steps: [{ k: "page:reset_press_late", d: "タイムアウトでリセット押せず" }],
      },
    ],
    diskVersion: "2.8.333",
  });
  const hit = g.find((x) => x.id === "reset_press_timeout_or_cancel");
  ok("直した版以降の症状は再発疑い", !!hit && hit.kind === "regress", hit ? hit.kind : "none");
}

{
  const g = discoverGapsFromAudits({
    rows: [{ id: "1", ext_version: "2.8.331", steps: [] }],
    diskVersion: "2.8.334",
  });
  ok("監査にディスク版が無いと disk_ahead", g.some((x) => x.kind === "disk_ahead"));
}

{
  const g = discoverGapsFromAudits({
    rows: [
      {
        id: "1688aaaa",
        ext_version: "2.8.332",
        steps: [
          { k: "fill_done", d: "ok" },
          { k: "dl:press_ng_pdf_effect", d: "timeout" },
        ],
      },
    ],
    diskVersion: "2.8.334",
  });
  ok("fill_doneなのに press_sum 無しを見つける", g.some((x) => x.id === "press_sum_dropped"));
}

{
  const s = scaffoldBottleneckLine({
    id: "foo_bar",
    since: "2.8.334",
    label: "試験",
    mustExample: "UNIQUE_TOKEN_XYZ",
  });
  ok("scaffold に id", s.includes('id: "foo_bar"'));
  ok("scaffold に must", s.includes("UNIQUE_TOKEN_XYZ"));
}

console.log(`\n${pass} 通り / ${fail} 落ち`);
process.exit(fail ? 1 : 0);
