/**
 * Emails from the church's Gmail: after a service, thank those who came or check on
 * those who missed. Elders only. Each person gets one email per service; messageLog
 * records it (channel 'email'), so the app shows a ✓ and nobody gets it twice.
 */
import { getFirestore } from 'firebase-admin/firestore';
import { defineSecret } from 'firebase-functions/params';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import nodemailer from 'nodemailer';
import { CHURCH, CHURCH_EMAIL, fill, isEmail, messageId, parseEmailRequest } from '../../shared/messages.js';
import { claimsFrom, isElder, sessionExpired } from '../../shared/roles.js';

const gmailPassword = defineSecret('GMAIL_APP_PASSWORD');

function transport() {
  // The emulators never send real email.
  if (process.env.FUNCTIONS_EMULATOR === 'true') return nodemailer.createTransport({ jsonTransport: true });
  return nodemailer.createTransport({
    service: 'gmail',
    auth: { user: CHURCH_EMAIL, pass: gmailPassword.value().replace(/\s+/g, '') },
  });
}

export const sendServiceEmails = onCall(
  { region: 'africa-south1', maxInstances: 2, secrets: [gmailPassword], timeoutSeconds: 300 },
  async (req) => {
    if (!req.auth) throw new HttpsError('unauthenticated', 'Please sign in.');
    const claims = claimsFrom(req.auth.token as Record<string, unknown>);
    if (!claims || !isElder(claims.roles)) throw new HttpsError('permission-denied', 'Only Elders send church emails.');
    if (sessionExpired(claims.roles, req.auth.token.auth_time, Date.now()))
      throw new HttpsError('unauthenticated', 'Your session has expired. Please sign in again.');
    const r = parseEmailRequest(req.data);
    if (!r) throw new HttpsError('invalid-argument', 'That is not a list to email.');

    const db = getFirestore();
    const mail = transport();
    const subject =
      r.audience === 'came' ? `Thank you for worshipping with us – ${CHURCH}` : `We missed you at church – ${CHURCH}`;
    let sent = 0;
    let already = 0;
    let noEmail = 0;
    const failed: string[] = [];

    for (const personId of r.personIds) {
      const logRef = db.doc(`messageLog/${messageId(r.serviceId, personId, 'email')}`);
      const [person, profile, log] = await Promise.all([
        db.doc(`people/${personId}`).get(),
        db.doc(`people/${personId}/private/profile`).get(),
        logRef.get(),
      ]);
      if (log.exists) {
        already++;
        continue;
      }
      const to = profile.get('email');
      if (!person.exists || !isEmail(to)) {
        noEmail++;
        continue;
      }
      const name = String(person.get('name') ?? '');
      try {
        await mail.sendMail({
          from: `${CHURCH} – Heavenly Messengers Ministries <${CHURCH_EMAIL}>`,
          to: to.trim(),
          subject,
          text: fill(r.template, name, r.serviceName),
        });
        await logRef.set({
          serviceId: r.serviceId,
          personId,
          channel: 'email',
          audience: r.audience,
          by: req.auth.uid,
          sentAt: new Date(),
        });
        sent++;
      } catch {
        failed.push(name || personId);
      }
    }
    return { sent, already, noEmail, failed };
  },
);
