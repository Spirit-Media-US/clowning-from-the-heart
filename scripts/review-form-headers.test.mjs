// The review form's security header on clowningfromtheheart.com (bot check, pmsmp brief 2026-12-26; same rule as SMP
// noah a6deb72). Run: node --test scripts/review-form-headers.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";

const csp = fs
	.readFileSync(new URL("../public/_headers", import.meta.url), "utf8")
	.match(/Content-Security-Policy: (.*)/)[1];
const dir = (name) => csp.split(";").map((d) => d.trim()).find((d) => d.startsWith(`${name} `)) ?? "";

test("the review form can reach TBL (connect-src carries thebelieverslibrary.com)", () => {
	assert.match(dir("connect-src"), / https:\/\/thebelieverslibrary\.com( |$)/);
});
test("the bot check loads: one exact host, in script-src and frame-src only, never widened", () => {
	const having = csp.split(";").filter((d) => / https:\/\/challenges\.cloudflare\.com( |$)/.test(d));
	assert.deepEqual(having.map((d) => d.trim().split(" ")[0]), ["script-src", "frame-src"]);
	assert.doesNotMatch(csp, /\*\.cloudflare\.com/);
});
