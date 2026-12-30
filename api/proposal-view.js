// Emails BARKmedia when someone opens a client proposal on barkmediasolutions.com.
// Called by barkmedia-site/src/layouts/ProposalLayout.astro, once per visit.
//
// Uses the variables the contact form already has: RESEND_API_KEY, NOTIFY_EMAIL,
// FROM_EMAIL and ALLOWED_ORIGIN. It adds none.
//
// The email gives the time, device, browser, IP address, the rough location Vercel
// reads from that address, and how many times that browser has visited. Nothing is
// stored here. No website can see a visitor's name or email address.

import { Resend } from 'resend';
import { sendEmail } from '../lib/send-email.js';

const resend = new Resend(process.env.RESEND_API_KEY);

// Anyone can call a public address, so cap what one caller, and everyone
// together, can put in the inbox. In memory, so it resets with the instance.
const WINDOW_MS = 60 * 60 * 1000;
const MAX_PER_IP = 6;
const MAX_TOTAL = 30;
let hits = [];

export function allowHit(ip, now = Date.now()) {
    hits = hits.filter((h) => now - h.at < WINDOW_MS);
    if (hits.length >= MAX_TOTAL || hits.filter((h) => h.ip === ip).length >= MAX_PER_IP) return false;
    hits.push({ ip, at: now });
    return true;
}

// "maid-for-muddy-paws-g7k4" reads as "Maid For Muddy Paws". The slug is the only
// text taken from the caller, and only in this shape, so nobody can write our email.
export function readSlug(slug) {
    if (typeof slug !== 'string' || slug.length > 80 || !/^[a-z0-9]+(-[a-z0-9]+)+$/.test(slug)) return null;
    const words = slug.split('-').slice(0, -1);
    return words.map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
}

// "iPhone, Safari". A guess from what the browser says about itself.
export function readDevice(ua = '') {
    const find = (list) => list.find(([, re]) => re.test(ua))?.[0];
    const device = find([['iPhone', /iPhone/], ['iPad', /iPad/], ['Android phone', /Android.*Mobile/], ['Android tablet', /Android/],
        ['Windows computer', /Windows/], ['Mac', /Macintosh/], ['Chromebook', /CrOS/], ['Linux computer', /Linux/]]) || 'Unknown device';
    const browser = find([['Edge', /Edg/], ['Samsung Internet', /SamsungBrowser/], ['Firefox', /Firefox|FxiOS/], ['the Google app', /GSA\//],
        ['Chrome', /Chrome|CriOS/], ['Safari', /Version\/.*Safari/], ['inside another app', /AppleWebKit/]]);
    return browser ? `${device}, ${browser}` : device;
}

// Vercel works the place out from the IP address. City names arrive percent-encoded.
export function readPlace(headers) {
    let city = headers['x-vercel-ip-city'] || '';
    try { city = decodeURIComponent(city); } catch { city = ''; }
    const clean = (s) => String(s || '').replace(/[^\p{L}\p{M}\d .'-]/gu, '').slice(0, 60).trim();
    return [city, headers['x-vercel-ip-country-region'], headers['x-vercel-ip-country']].map(clean).filter(Boolean).join(', ') || 'Unknown';
}

export default async function handler(req, res) {
    const allowed = (process.env.ALLOWED_ORIGIN || 'https://barkmediasolutions.com')
        .split(',').map((s) => s.trim()).filter(Boolean);
    const origin = req.headers.origin;
    const ok = allowed.includes(origin);
    res.setHeader('Access-Control-Allow-Origin', ok ? origin : allowed[0]);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') return res.status(204).end();
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    if (!ok) return res.status(403).json({ error: 'Not allowed' });

    const { slug, visit } = req.body || {};
    const client = readSlug(slug);
    if (!client) return res.status(400).json({ error: 'Unknown proposal' });
    const ip = req.headers['x-forwarded-for']?.split(',')[0].trim() || 'unknown';
    if (!allowHit(ip)) return res.status(429).json({ error: 'Too many' });

    const count = Number.isInteger(visit) && visit > 0 && visit < 1000 ? visit : 1;
    const place = readPlace(req.headers);
    const address = /^[\da-f.:]{3,45}$/i.test(ip) ? ip : 'Unknown';
    const row = (k, v) => `<tr><td style="padding:3px 18px 3px 0;color:#6b7280;vertical-align:top">${k}</td><td style="padding:3px 0">${v}</td></tr>`;
    const when = new Date().toLocaleString('en-US', { timeZone: 'America/Chicago', dateStyle: 'medium', timeStyle: 'short' });
    const seen = count === 1 ? 'First from this browser' : `Number ${count} from this browser`;

    try {
        await sendEmail(resend, {
            from: `BARKmedia Proposals <${process.env.FROM_EMAIL || 'scorecard@barkmediasolutions.com'}>`,
            to: process.env.NOTIFY_EMAIL || 'hello@barkmediasolutions.com',
            subject: `Proposal opened: ${client}${place === 'Unknown' ? '' : ` (near ${place})`}`,
            html: `<div style="font-family:-apple-system,'Segoe UI',Roboto,sans-serif;font-size:16px;line-height:1.6;color:#171717">
<p style="margin:0 0 12px;font-size:20px;font-weight:700">Someone opened the ${client} proposal.</p>
<table style="border-collapse:collapse;font-size:16px;line-height:1.5">
${row('When', `${when} Central`)}
${row('Near', place)}
${row('Device', readDevice(req.headers['user-agent']))}
${row('Visit', seen)}
${row('IP address', address)}
</table>
<p style="margin:16px 0 0"><b>Was this you or Angela?</b> Open <a href="https://barkmediasolutions.com/proposals/${slug}/?me">this link</a> on that same device, in the same app, and it will not alert you again.</p>
<p style="margin:12px 0 0;font-size:14px;color:#6b7280">The location comes from the internet connection. It can be a nearby city, and on a phone's cell service it can be far off.</p></div>`,
        });
        return res.status(200).json({ success: true });
    } catch (err) {
        console.error('Proposal view email failed:', err.message);
        return res.status(500).json({ error: 'Email delivery failed' });
    }
}
