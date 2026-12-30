// Emails BARKmedia when someone opens a client proposal on barkmediasolutions.com.
// Called by barkmedia-site/src/layouts/ProposalLayout.astro, once per visit.
//
// Uses the variables the contact form already has: RESEND_API_KEY, NOTIFY_EMAIL,
// FROM_EMAIL and ALLOWED_ORIGIN. It adds none.
//
// It records the proposal, the time, phone or computer, and how many times that
// browser has visited. It does not look up who or where the visitor is.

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
    const device = /Mobi|Android|iPhone|iPad/i.test(req.headers['user-agent'] || '') ? 'a phone or tablet' : 'a computer';
    const when = new Date().toLocaleString('en-US', { timeZone: 'America/Chicago', dateStyle: 'medium', timeStyle: 'short' });
    const seen = count === 1 ? 'First visit from this browser.' : `Visit number ${count} from this browser.`;

    try {
        await sendEmail(resend, {
            from: `BARKmedia Proposals <${process.env.FROM_EMAIL || 'scorecard@barkmediasolutions.com'}>`,
            to: process.env.NOTIFY_EMAIL || 'hello@barkmediasolutions.com',
            subject: `Proposal opened: ${client}`,
            html: `<div style="font-family:-apple-system,'Segoe UI',Roboto,sans-serif;font-size:16px;line-height:1.6;color:#171717">
<p style="margin:0 0 12px;font-size:20px;font-weight:700">Someone opened the ${client} proposal.</p>
<p style="margin:0">${when} Central, on ${device}.<br>${seen}</p>
<p style="margin:16px 0 0;font-size:14px;color:#6b7280">This shows that the link was opened, not who opened it.</p></div>`,
        });
        return res.status(200).json({ success: true });
    } catch (err) {
        console.error('Proposal view email failed:', err.message);
        return res.status(500).json({ error: 'Email delivery failed' });
    }
}
