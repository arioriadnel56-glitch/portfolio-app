// Envoi d'email via Resend (même service que le formulaire de contact).
// Ne lève jamais d'erreur : un email raté ne doit pas bloquer une commande.
async function sendMail({ to, subject, html }) {
  if (!process.env.RESEND_API_KEY || !to) return false;
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: process.env.CONTACT_FROM_EMAIL || 'Portfolio <onboarding@resend.dev>', to: [to], subject, html }),
      signal: AbortSignal.timeout(15000)
    });
    if (!res.ok) console.error('Resend :', res.status, await res.text());
    return res.ok;
  } catch (e) {
    console.error('Resend :', e.message);
    return false;
  }
}
module.exports = { sendMail };
