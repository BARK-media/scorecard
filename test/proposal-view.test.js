// The proposal alert, run for real against a fake network. Nothing is emailed.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

process.env.RESEND_API_KEY = 're_test_not_a_real_key';
process.env.NOTIFY_EMAIL = 'us@example.com';
delete process.env.ALLOWED_ORIGIN;
const { default: handler, allowHit, readSlug } = await import('../api/proposal-view.js');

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
const slug = 'maid-for-muddy-paws-g7k4';

test('an opened proposal emails us and nobody else', async () => {
    assert.equal(await open({ slug, visit: 2 }, { 'user-agent': 'iPhone Mobile' }), 200);
    assert.equal(mails.length, 1);
    assert.deepEqual([mails[0].to].flat(), ['us@example.com']);
    assert.equal(mails[0].subject, 'Proposal opened: Maid For Muddy Paws');
    assert.match(mails[0].html, /a phone or tablet/);
    assert.match(mails[0].html, /Visit number 2/);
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
