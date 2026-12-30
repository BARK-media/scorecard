// Send one email through Resend, and THROW when it did not go.
//
// resend.emails.send() does not throw when Resend refuses an email (bad key,
// unverified domain, over quota) or cannot be reached. It resolves normally with
// { data: null, error }. Both endpoints only looked for a thrown error, so a lead
// we never received still told the visitor "Got it".
//
// This lives in lib/, not api/: Vercel turns every file in api/ into a public URL.

export async function sendEmail(resend, message) {
    const result = await resend.emails.send(message);
    if (result?.error || !result?.data?.id) {
        const e = result?.error;
        throw new Error(`Resend did not accept the email: ${e ? `${e.name}: ${e.message}` : 'no email id came back'}`);
    }
    return result.data.id;
}
