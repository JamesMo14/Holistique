/**
 * Linktree "Holistique Recommends" -> data/recommends.json
 *
 * Fetches https://linktr.ee/holistiqueuk, reads the __NEXT_DATA__ JSON, and
 * writes the CLASSIC links inside the group titled "Holistique Recommends"
 * (matched by title, in Linktree order). The What's On page and the homepage
 * render that file in the browser.
 *
 * A failed fetch or parse leaves the existing file untouched. A group that
 * exists but has no child links writes an empty list, which hides the section.
 * The file is rewritten only when the list itself changed.
 *
 * Run: node scripts/sync-recommends.js
 *
 * The GitHub workflow is not on a timer. It runs from the Actions tab
 * (workflow_dispatch) or from a repository_dispatch of type linktree-updated.
 *
 * No env vars, no secrets required.
 */

const https = require('https');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT_PATH = path.join(ROOT, 'data', 'recommends.json');

const LINKTREE_URL = 'https://linktr.ee/holistiqueuk';
const GROUP_TITLE = 'holistique recommends';
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const REQUEST_TIMEOUT_MS = 20000;
const MAX_REDIRECTS = 5;

function fetchHtml(url) {
    return new Promise((resolve, reject) => {
        const doRequest = (requestUrl, redirectsLeft) => {
            const req = https.get(requestUrl, {
                headers: {
                    'User-Agent': USER_AGENT,
                    'Accept': 'text/html,application/xhtml+xml',
                    'Accept-Language': 'en-GB,en;q=0.9',
                },
            }, (res) => {
                if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
                    res.resume();
                    if (redirectsLeft === 0) {
                        reject(new Error('Too many redirects'));
                        return;
                    }
                    doRequest(new URL(res.headers.location, requestUrl).toString(), redirectsLeft - 1);
                    return;
                }
                let data = '';
                res.setEncoding('utf8');
                res.on('data', chunk => data += chunk);
                res.on('end', () => {
                    if (res.statusCode !== 200) {
                        reject(new Error(`HTTP ${res.statusCode}: ${data.substring(0, 200)}`));
                        return;
                    }
                    resolve(data);
                });
            });
            req.setTimeout(REQUEST_TIMEOUT_MS, () => {
                req.destroy(new Error(`Timed out after ${REQUEST_TIMEOUT_MS}ms`));
            });
            req.on('error', reject);
        };
        doRequest(url, MAX_REDIRECTS);
    });
}

function extractNextData(html) {
    const match = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
    if (!match) throw new Error('Could not find __NEXT_DATA__ script tag in Linktree response.');
    try {
        return JSON.parse(match[1]);
    } catch (e) {
        throw new Error(`__NEXT_DATA__ was not valid JSON: ${e.message}`);
    }
}

function getLinkArray(data) {
    const pageProps = (data && data.props && data.props.pageProps) || {};
    if (Array.isArray(pageProps.links) && pageProps.links.length) return pageProps.links;
    if (pageProps.account && Array.isArray(pageProps.account.links)) return pageProps.account.links;
    throw new Error('Could not find a links array at props.pageProps.links or props.pageProps.account.links.');
}

function normaliseTitle(title) {
    return String(title || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * Public Linktree HTML already omits hidden links. Children are CLASSIC links
 * whose parent.id is the group's id (parent.id is a number, the group id is a
 * string). Order is Linktree's position, then the order they appear in the page.
 */
function recommendsFromLinks(links) {
    const group = links.find(link => link.type === 'GROUP' && normaliseTitle(link.title) === GROUP_TITLE);
    if (!group) {
        throw new Error('Could not find a Linktree group titled "Holistique Recommends".');
    }

    const children = [];
    links.forEach((link, index) => {
        if (link.type !== 'CLASSIC') return;
        if (!link.parent || String(link.parent.id) !== String(group.id)) return;
        children.push({ link, index });
    });
    children.sort((a, b) => {
        const pa = Number.isFinite(Number(a.link.position)) ? Number(a.link.position) : Infinity;
        const pb = Number.isFinite(Number(b.link.position)) ? Number(b.link.position) : Infinity;
        return pa - pb || a.index - b.index;
    });

    const items = [];
    for (const { link } of children) {
        const title = String(link.title || '').replace(/\s+/g, ' ').trim();
        const url = String(link.url || '').trim();
        if (!title || !/^https?:\/\//i.test(url)) continue;
        items.push({ title, url });
    }
    console.log(`  Group "${group.title}" (${group.id}) has ${items.length} visible link(s).`);
    return items;
}

function readExisting() {
    if (!fs.existsSync(OUT_PATH)) return null;
    try {
        return JSON.parse(fs.readFileSync(OUT_PATH, 'utf8'));
    } catch (e) {
        console.warn(`  Existing ${path.relative(ROOT, OUT_PATH)} is not valid JSON (${e.message}). It will be replaced.`);
        return null;
    }
}

async function main() {
    console.log(`Fetching ${LINKTREE_URL} ...`);
    let html;
    try {
        html = await fetchHtml(LINKTREE_URL);
    } catch (err) {
        console.error(`Failed to fetch Linktree. Leaving ${path.relative(ROOT, OUT_PATH)} unchanged.`);
        console.error(err.message);
        process.exit(1);
    }

    let items;
    try {
        items = recommendsFromLinks(getLinkArray(extractNextData(html)));
    } catch (err) {
        console.error(`Failed to parse Linktree. Leaving ${path.relative(ROOT, OUT_PATH)} unchanged.`);
        console.error(err.message);
        process.exit(1);
    }

    for (const item of items) console.log(`  - ${item.title}`);
    if (items.length === 0) console.log('  Group is empty. The section will be hidden.');

    const existing = readExisting();
    const next = JSON.stringify(items, null, 2) + '\n';
    if (existing && JSON.stringify(existing) === JSON.stringify(items)) {
        console.log('No changes. data/recommends.json left as it is.');
        return;
    }

    fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
    fs.writeFileSync(OUT_PATH, next, 'utf8');
    console.log(`Wrote ${items.length} link(s) to data/recommends.json.`);
}

main().catch(err => {
    console.error('Sync failed. Leaving data/recommends.json unchanged.');
    console.error(err);
    process.exit(1);
});
