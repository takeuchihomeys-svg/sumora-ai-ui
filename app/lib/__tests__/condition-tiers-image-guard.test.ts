// npx tsx app/lib/__tests__/condition-tiers-image-guard.test.ts — 申込の間（以降）の会話はお客様の画像の書き起こしを条件の段に読まない（2026-12-02 作業員D・作業員A の確かめ）
import assert from "node:assert/strict";
import { skipCustomerImages } from "../condition-tiers-server";
import { DRAFT_SKIP_STATUSES } from "../conversation-status";

// 決まりの一覧（DRAFT_SKIP_STATUSES）のどの状態でも読まない（8つ・closed_won・closed_lost・lost も）
assert.ok(DRAFT_SKIP_STATUSES.size >= 8, `一覧が ${DRAFT_SKIP_STATUSES.size} 個`);
for (const st of DRAFT_SKIP_STATUSES) assert.equal(skipCustomerImages([st]), true, st);
for (const st of ["closed_won", "closed_lost", "lost"]) assert.equal(skipCustomerImages([st]), true, st);
// 紐付いた会話のどれか1つでも申込の間なら読まない
assert.equal(skipCustomerImages(["proposing", "screening"]), true);
// 申込の前は読む
for (const st of ["proposing", "hearing", "new", "", null, undefined]) assert.equal(skipCustomerImages([st]), false, String(st));
console.log("condition-tiers-image-guard ok");
