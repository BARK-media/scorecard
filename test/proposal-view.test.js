// The proposal alert, run for real against a fake network. Nothing is emailed.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

process.env.RESEND_API_KEY = 're_test_not_a_real_key';
process.env.NOTIFY_EMAIL = 'us@example.com';
delete process.env.ALLOWED_ORIGIN;
const { default: handler, allowHit, readSlug, readDevice, readPlace } = await import('../api/proposal-view.js');

let mails, status;
globalThis.fetch = async (url, init) => {
    assert.equal(new URL(String(url)).host, 'api.resend.com');
    mails.push(JSON.parse(init.body));
    return new Response(JSON.stringify(status === 200 ? { id: 'email_1' } : { statusCode: 403, name: 'validation_error', message: 'no' }), { status, headers: { 'content-type': 'application/json' } });
};
console.error = () => {};
beforeEach(() => { mails = []; status = 200; });

let ip = 0;
async function open(body, headers = {}, method = 'POST') {
    let code = 0;
    const res = { setHeader() {}, status(n) { code = n; return this; }, json() { return this; }, end() { return this; } };
    await handler({ method, headers: { origin: 'https://barkmediasolutions.com', 'x-forwarded-for': `10.1.0.${++ip}`, ...headers }, body }, res);
    return code;
}
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const slug = 'maid-for-muddy-paws-g7k4';

test('an opened proposal emails us and nobody else', async () => {
    assert.equal(await open({ slug, visit: 2 }, { 'user-agent': IPHONE, 'x-vercel-ip-city': 'Marble%20Falls', 'x-vercel-ip-country-region': 'TX', 'x-vercel-ip-country': 'US' }), 200);
    assert.equal(mails.length, 1);
    assert.deepEqual([mails[0].to].flat(), ['us@example.com']);
    assert.equal(mails[0].subject, 'Proposal opened: Maid For Muddy Paws (near Marble Falls, TX, US)');
    for (const s of ['iPhone, Safari', 'Marble Falls, TX, US', 'Number 2 from this browser', `10.1.0.${ip}`, `/proposals/${slug}/?me`]) assert.ok(mails[0].html.includes(s), s);
});
test('other sites, other methods and odd names send nothing', async () => {
    assert.equal(await open({ slug }, { origin: 'https://example.com' }), 403);
    assert.equal(await open({ slug }, {}, 'GET'), 405);
    assert.equal(await open({ slug: '<b>hello</b>' }), 400);
    assert.equal(await open({}), 400);
    assert.equal(mails.length, 0);
});
test('an email that does not go is reported as a failure', async () => {
    status = 403;
    assert.equal(await open({ slug }), 500);
});
test('one caller, and everyone together, is capped each hour', () => {
    const t = Date.now() + 1e9;
    assert.deepEqual(Array.from({ length: 7 }, () => allowHit('a', t)), [true, true, true, true, true, true, false]);
    assert.equal(Array.from({ length: 40 }, (_, i) => allowHit(`b${i}`, t)).filter(Boolean).length, 24);
    assert.equal(allowHit('a', t + 3600001), true);
});
test('the client name is read from the link', () => assert.equal(readSlug(slug), 'Maid For Muddy Paws'));
test('no location or address still sends, and says Unknown', async () => {
    assert.equal(await open({ slug }, { 'x-forwarded-for': '<b>x</b>' }), 200);
    assert.equal(mails[0].subject, 'Proposal opened: Maid For Muddy Paws');
    assert.equal(mails[0].html.match(/>Unknown</g).length, 2);
    assert.ok(!mails[0].html.includes('<b>x</b>'));
});
test('nothing sent in a header can add markup to the email', () => {
    assert.equal(readPlace({ 'x-vercel-ip-city': '%3Cscript%3EHi', 'x-vercel-ip-country': 'US' }), 'scriptHi, US');
    assert.equal(readPlace({ 'x-vercel-ip-city': '%E0%A4%A' }), 'Unknown');
    assert.equal(readPlace({ 'x-vercel-ip-city': 'S%C3%A3o%20Paulo', 'x-vercel-ip-country': 'BR' }), 'São Paulo, BR');
    assert.equal(readDevice('<img src=x>'), 'Unknown device');
});
test('common devices are named', () => {
    const W = 'AppleWebKit/537.36 (KHTML, like Gecko)';
    assert.equal(readDevice(IPHONE), 'iPhone, Safari');
    assert.equal(readDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0 Mobile/15E148 Safari/604.1'), 'iPhone, Chrome');
    assert.equal(readDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148'), 'iPhone, inside another app');
    assert.equal(readDevice(`Mozilla/5.0 (Linux; Android 15; K) ${W} Chrome/140.0 Mobile Safari/537.36`), 'Android phone, Chrome');
    assert.equal(readDevice(`Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${W} Chrome/140.0 Safari/537.36 Edg/140.0`), 'Windows computer, Edge');
    assert.equal(readDevice(`Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${W} Chrome/140.0 Safari/537.36`), 'Mac, Chrome');
});
