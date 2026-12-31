// 2026-12-24 W1（統括役の決め 12/24 05:48・KB 246945a7）: 決めの届く道の点検の材料（loadCodeNames）が、本番で動く所と scripts・試験を分けて返すかの試験
//   実行: npx tsx scripts/lib/__tests__/kb-reach-gap-load.test.ts（DB/LLM なし・一時フォルダに作った物だけ）
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadCodeNames } from "../kb-reach-gap-load";

let n = 0; const t = (name: string, ok: boolean) => { assert.ok(ok, name); n++; };
const root = mkdtempSync(join(tmpdir(), "kb-reach-gap-load-"));
const put = (p: string, s: string) => { mkdirSync(join(root, p, ".."), { recursive: true }); writeFileSync(join(root, p), s); };
(async () => {
  try {
    put("app/lib/foo-bar.ts", "// 竹内さんの決め aaaa0001\nexport const x = process.env.FOO_SWITCH_ONE;\n");
    put("app/lib/__tests__/foo-bar.test.ts", "// cccc0003 の試験\n");
    put("scripts/audit-baz-qux.ts", "// 決め bbbb0002 の監査\n");
    put("chrome-extension/popup-maps.js", "// dddd0004\n");
    const c = await loadCodeNames(root);
    t("basename は全部（scripts・試験も）files に入る", c.files.has("foo-bar") && c.files.has("audit-baz-qux") && c.files.has("popup-maps"));
    t("本番で動く所の basename は app と chrome-extension だけ", !!c.liveFiles?.has("foo-bar") && !!c.liveFiles?.has("popup-maps") && !c.liveFiles?.has("audit-baz-qux"));
    t("注記の id8: 試験は数えない・scripts は cited だけ・live は app と chrome-extension", c.cited?.has("aaaa0001") === true && c.cited?.has("bbbb0002") === true && c.cited?.has("dddd0004") === true && !c.cited?.has("cccc0003")
      && !!c.liveCited?.has("aaaa0001") && !!c.liveCited?.has("dddd0004") && !c.liveCited?.has("bbbb0002"));
    t("今ある道は root からの相対・/ 区切り", !!c.paths?.has("app/lib/foo-bar.ts") && !!c.paths?.has("scripts/audit-baz-qux.ts") && !!c.paths?.has("app/lib/__tests__/foo-bar.test.ts"));
    t("ファイルの名前: 全部と本番で動く所", !!c.fileNames?.has("audit-baz-qux.ts") && !!c.liveFileNames?.has("foo-bar.ts") && !c.liveFileNames?.has("audit-baz-qux.ts") && !c.liveFileNames?.has("foo-bar.test.ts"));
    t("env の読み手の名前はスイッチ", c.switches.has("FOO_SWITCH_ONE"));
    console.log(`ok ${n}`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
})().catch((e) => { console.error(e); process.exit(1); });
