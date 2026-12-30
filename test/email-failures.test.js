// Runs both real endpoints and the real Resend library against a fake network.
// Nothing leaves this computer: any address but Resend's fails the test.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

process.env.RESEND_API_KEY = 're_test_not_a_real_key';
process.env.NOTIFY_EMAIL = 'us@example.com';
delete process.env.TURNSTILE_SECRET_KEY;
const handlers = {
    scorecard: (await import('../api/scorecard.js')).default,
    contact: (await import('../api/contact.js')).default,
};

let sent, answer;
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const OK = () => json(200, { id: 'email_1' });
const REFUSED = () => json(403, { statusCode: 403, name: 'validation_error', message: 'domain is not verified' });
const DOWN = () => { throw new Error('network down'); };
globalThis.fetch = async (url, init) => {
    assert.equal(new URL(String(url)).host, 'api.resend.com');
    const mail = JSON.parse(init.body);
    const to = [mail.to].flat()[0];
    sent.push(to);
    return answer(to);
};
console.error = () => {};
console.log = () => {};
beforeEach(() => { sent = []; });

const person = { name: 'Test Person', email: 'visitor@example.com', company: 'Test Co' };
const bodies = {
    scorecard: { contact: { ...person, phone: '' }, score: 6.4, route: 'growth', demand: 'demand', capacity: 'room', strengths: ['a'], gaps: ['b'], fixes: [], answers: {} },
    contact: { ...person, subject: 'Hello', message: 'Hi' },
};
let ip = 0;
async function submit(which, extra = {}) {
    const out = { status: 0, body: null };
    const res = { setHeader() {}, status(n) { out.status = n; return this; }, json(b) { out.body = b; return this; }, end() { return this; } };
    await handlers[which]({ method: 'POST', headers: { 'x-forwarded-for': `10.0.0.${++ip}` }, body: { ...bodies[which], ...extra } }, res);
    return out;
}

for (const which of ['scorecard', 'contact']) {
    test(`${which}: both emails go, ours first`, async () => {
        answer = OK;
        assert.equal((await submit(which)).status, 200);
        assert.deepEqual(sent, ['us@example.com', 'visitor@example.com']);
    });
    for (const [why, fail] of [['Resend refuses it', REFUSED], ['Resend cannot be reached', DOWN]]) {
        test(`${which}: the visitor is told when our copy fails because ${why}, and gets no email`, async () => {
            answer = (to) => (to === 'us@example.com' ? fail() : OK());
            const r = await submit(which);
            assert.equal(r.status, 500);
            assert.ok(!sent.includes('visitor@example.com'));
        });
    }
    test(`${which}: we have the lead, so a failed visitor copy is not an error`, async () => {
        answer = (to) => (to === 'us@example.com' ? OK() : REFUSED());
        assert.equal((await submit(which)).status, 200);
    });
    test(`${which}: a reply with no email id is a failure`, async () => {
        answer = () => json(200, {});
        assert.equal((await submit(which)).status, 500);
    });
}
test('the spam traps still send nothing', async () => {
    answer = OK;
    assert.equal((await submit('scorecard', { honeypot: 'x' })).status, 200);
    assert.equal((await submit('contact', { bmq_4k8: 'x' })).status, 200);
    assert.deepEqual(sent, []);
});
