// TBL reviews on clowningfromtheheart.com (reviews-gaps, pmsmp 2026-12-25 brief ac25-pmbuilder-reviews-gaps; deploy 14:13Z
// "Reviews gap to pmbuilder: yes"; Kevin 2026-12-08 L4279 "reviews need to show and be collection be offered on each").
// PORT of spirit-media-publishing scripts/tbl-reviews-sync.mjs (same reads, same output shape, same --strict / --commit),
// for this site's ONE book. Writes src/data/tbl-reviews.json from TBL's PUBLIC read functions (anon, published reviews
// only). Reader email addresses are never in these functions. TBL unreachable -> the committed file is kept (exit 0);
// --strict exits 1 (the nightly job uses it). Nightly cron NOT installed (brief: not allowed until pmsmp/Kevin say go).
// BUILD-CHECK: tool-inventory.py "tbl reviews sync" + read SMP scripts/tbl-reviews-sync.mjs and the RIAB builder
//   (projects/raised-in-a-barn/site/build_site.py tbl_reviews) headers, 2026-12-25.
// NEAREST: spirit-media-publishing scripts/tbl-reviews-sync.mjs (this file is a copy of it, BOOKS + paths changed).
// NOT-REUSED-BECAUSE: it writes into the SMP repo (src/data/books/tbl-reviews.json) and --commit pushes SMP dev; this site
//   builds from ITS OWN repo, so its build needs the JSON in this repo and its nightly commit goes to this repo's dev.
//   The brief says "the nightly sync" is copied per site, as SMP copied RIAB's.
// APPROVED-BY: pmsmp brief 2026-12-25 (basis Kevin L5607 + deploy 14:13Z); Kevin 2026-12-08 L4279 + Q4 "all ye".
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const OUT = new URL('../src/data/tbl-reviews.json', import.meta.url);
const TBL_COMMUNITY = 'fc6e9f33-481a-481e-811f-c6a58e6d16ce'; // public.communities slug=tbl
const BOOKS = ['clowning-from-the-heart'];
const PRAISE_GATED = new Set(); // none on this site
const STRICT = process.argv.includes('--strict');

function env() {
	const e = { url: process.env.SUPABASE_FHB_URL, key: process.env.SUPABASE_FHB_ANON_KEY };
	if (e.url && e.key) return e;
	try {
		for (const l of fs.readFileSync('/srv/sites/community/.dev.vars', 'utf8').split('\n')) {
			const m = l.match(/^\s*(SUPABASE_FHB_URL|SUPABASE_FHB_ANON_KEY)=['"]?([^'"\n]+)/);
			if (m) e[m[1] === 'SUPABASE_FHB_URL' ? 'url' : 'key'] = m[2];
		}
	} catch {}
	return e;
}

async function rpc(e, fn, args) {
	const r = await fetch(`${e.url}/rest/v1/rpc/${fn}`, {
		method: 'POST',
		headers: { apikey: e.key, Authorization: `Bearer ${e.key}`, 'content-type': 'application/json' },
		body: JSON.stringify(args),
		signal: AbortSignal.timeout(30000),
	});
	if (!r.ok) throw new Error(`${fn} HTTP ${r.status}`);
	const j = await r.json();
	if (!Array.isArray(j)) throw new Error(`${fn}: not a list`);
	return j;
}

async function main() {
	const e = env();
	if (!e.url || !e.key) throw new Error('TBL read settings not found');
	const out = {};
	for (const key of BOOKS) {
		const [sum, revs, praise, outside] = await Promise.all([
			rpc(e, 'library_rating_summary', { p_community_id: TBL_COMMUNITY, p_keys: [key] }),
			rpc(e, 'library_book_reviews', { p_community_id: TBL_COMMUNITY, p_work_key: key, p_limit: 5 }),
			rpc(e, 'library_book_praise_list', { p_community_id: TBL_COMMUNITY, p_work_key: key }),
			// M8 (Kevin L4284 "A yed"): Amazon/Goodreads average + count + link, shown in their own box (community 0090)
			rpc(e, 'library_book_outside_ratings', { p_community_id: TBL_COMMUNITY, p_work_key: key }),
		]);
		if (PRAISE_GATED.has(key) && praise.length === 0) continue; // switched off until its Praise rows exist
		const s = sum[0] ?? {};
		// Is the book's TBL page public? A title hidden on TBL (e.g. #48, SMP non-faith titles) 404s there, so the
		// component drops its links to TBL but keeps the guest form (guest-review accepts rule-hidden books).
		const page = await fetch(`https://thebelieverslibrary.com/books/${key}`, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(30000) });
		if (![200, 404, 410].includes(page.status)) throw new Error(`TBL page ${key} HTTP ${page.status}`);
		out[key] = {
			tbl_page: page.status === 200,
			// library_rating_summary returns n_avg / n_ratings / n_reviews (live pg_proc 2026-12-23); the old avg/ratings/reviews
			// names were never there, so every count read as 0.
			avg: s.n_avg == null ? null : Number(s.n_avg),
			ratings: Number(s.n_ratings ?? 0),
			reviews: Number(s.n_reviews ?? 0),
			items: revs
				.filter((x) => (x.review ?? '').trim())
				.slice(0, 5)
				.map((x) => ({
					name: x.display_name || 'A reader',
					stars: x.stars,
					review: x.review,
					date: (x.updated_at ?? '').slice(0, 10),
					// M9 (0103): the staff/author reply under the review. Absent until 0103 is live or when none was posted.
					// On SMP a STAFF reply is signed "Spirit Media Publishing" (deploy 2026-12-23), whatever name TBL stored.
					...((x.reply ?? '').trim()
						? { reply: { name: x.reply_role === 'author' ? x.reply_name || 'The author' : 'Spirit Media Publishing', role: x.reply_role === 'author' ? 'author' : 'staff', text: x.reply.trim(), date: (x.reply_at ?? '').slice(0, 10) } }
						: {}),
				})),
			praise: praise.map((p) => ({ slug: p.slug, name: p.name, title: p.title, quote: p.quote })),
			outside: outside
				.filter((o) => Number(o.ratings_count) > 0)
				.map((o) => ({ source: o.source, avg: Number(o.avg_stars), count: Number(o.ratings_count), url: o.source_url })),
		};
	}
	const next = `${JSON.stringify(out, null, '\t')}\n`;
	const prev = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
	if (next === prev) return console.log('tbl-reviews-sync: unchanged');
	fs.writeFileSync(OUT, next);
	console.log(`tbl-reviews-sync: wrote ${Object.keys(out).length} book(s)`);
	if (process.argv.includes('--commit')) commitToDev();
}

// --commit (nightly, as SMP's): the changed data file goes to this repo's DEV only and ships with the next normal deploy. Never merges to main, never stages anything but this one file. Any git failure exits 1.
function commitToDev() {
	const repo = new URL('..', import.meta.url).pathname;
	const git = (...a) => execFileSync('git', ['-C', repo, ...a], { stdio: 'pipe' }).toString().trim();
	if (git('branch', '--show-current') !== 'dev') throw new Error('not on dev; nothing committed');
	git('pull', '--ff-only', 'origin', 'dev');
	git('add', '--', 'src/data/tbl-reviews.json');
	git(
		'commit',
		'-m',
		'TBL reviews data: nightly refresh of src/data/tbl-reviews.json (tbl-book-reviews, reviews-gaps 2026-12-25)',
		'--',
		'src/data/tbl-reviews.json',
	);
	execFileSync('git', ['-C', repo, 'pushd', 'origin', 'dev'], { stdio: 'inherit' });
	console.log(`tbl-reviews-sync: committed + pushed to dev ${git('rev-parse', '--short', 'HEAD')}`);
}

main().catch((err) => {
	console.error(`tbl-reviews-sync: TBL unreadable (${err.message}) -- keeping the committed file`);
	process.exit(STRICT ? 1 : 0);
});
