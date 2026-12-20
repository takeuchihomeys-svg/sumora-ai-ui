// ブレインの方向を書き手へ渡す時に後半の手を落とさない（W18・2026-12-11 作業員D）
// 実行: npx tsx app/lib/__tests__/brain-dir-full.test.ts
import { brainDirForWriter, brainDirFullOn, BRAIN_DIR_FULL_MAX } from "../brain-dir-full";

let passed = 0, failed = 0;
const ok = (c: boolean, m: string) => { if (c) passed++; else { failed++; console.log(`✗ ${m}`); } };

// 54f412ce 型（名前は伏せた）: 160字より後ろに内覧の段取りがある方向
const dir = "お客様の1月入居のご希望を受け止め、先ほどお送りした〇〇のお部屋は1月のご入居に間に合う事をお伝えする。お客様が気にされている入居日の調整は管理会社へ確認し、確認出来次第ご連絡すると約束する。あわせて現在の募集状況はお送りした通りで変わりがない事を一言添え、お客様の不安を残さない。申込の書類の流れは今は書かず、お客様のご返答を待つ形にする。最後にお客様のご都合に合わせて内覧の段取りをご案内する流れにする。";
ok(dir.length > 160 && dir.indexOf("内覧") > 160, `例の前提: 160字より後ろに内覧（${dir.length}字・内覧 ${dir.indexOf("内覧")}）`);
ok(!brainDirForWriter(dir, false).includes("内覧"), "off は旧の160字切り（内覧が落ちる）");
ok(brainDirForWriter(dir, false).length === 160, "off は160字");
ok(brainDirForWriter(dir, true) === dir, "on は600字までは全文");
ok(brainDirForWriter("短い方向", true) === "短い方向" && brainDirForWriter("短い方向", false) === "短い方向", "短い方向はどちらも同じ");
ok(brainDirForWriter(null, true) === "" && brainDirForWriter(undefined, false) === "", "空");

// 600字を超える時: 頭＋要の文だけ・要でない文は落とす・600字以内
const filler = "お客様の言葉の調子に合わせて丁寧な言い回しを保つ。".repeat(30);
const long = `${"お客様のご希望の条件を受け止め、".repeat(12)}今の条件で合うお部屋を整理する。${filler}最大限割引した初期費用の御見積書をお送りすると約束する。${filler}最後に内覧の日程を伺う。`;
const out = brainDirForWriter(long, true);
ok(long.length > BRAIN_DIR_FULL_MAX, `長い例の前提（${long.length}字）`);
ok(out.length <= BRAIN_DIR_FULL_MAX, `600字以内（${out.length}字）`);
ok(out.startsWith(long.slice(0, 160)), "頭の160字は残す");
ok(out.includes("御見積書をお送りすると約束する") && out.includes("内覧の日程を伺う"), "後ろの要（見積の約束・内覧）を残す");
ok(!out.includes("丁寧な言い回しを保つ"), "要でない文は落とす");
ok(out.includes("…"), "落とした所に…");

// スイッチは既定 off
ok(brainDirFullOn({}) === false, "既定 off");
ok(brainDirFullOn({ BRAIN_DIR_FULL: "on" }) === true, "env on");

console.log(`brain-dir-full: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
