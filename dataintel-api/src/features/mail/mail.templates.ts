import { appUrl, brandName } from '../../common/config';

export interface MailContent {
  kind: string;
  subject: string;
  html: string;
  text: string;
}

const COLOR = { ink: '#101817', body: '#4a5956', faint: '#63726f', line: '#dce4e1', page: '#edf2f0', panel: '#f4f8f7', accent: '#00686b' };
const FONT = "Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

interface Layout {
  kind: string;
  subject: string;
  /** Shown beside the subject in the inbox. */
  preview: string;
  heading: string;
  paragraphs: string[];
  code?: string;
  facts?: [string, string][];
  action?: { label: string; url: string };
  footnote: string;
}

/** One layout for every email. Tables and inline styles, because that is what mail clients render; all text is escaped. */
function render(mail: Layout): MailContent {
  const e = escapeHtml;
  const brand = e(brandName());
  const paragraph = (text: string) => `<p style="margin:0 0 16px;font-size:15px;line-height:24px;color:${COLOR.body}">${e(text)}</p>`;
  const code = mail.code
    ? `<div style="margin:24px 0;padding:22px 12px;background:${COLOR.panel};border:1px solid ${COLOR.line};border-radius:12px;text-align:center;font-family:'SF Mono',Consolas,Menlo,monospace;font-size:34px;line-height:40px;font-weight:600;letter-spacing:10px;text-indent:10px;color:${COLOR.ink}">${e(mail.code)}</div>`
    : '';
  const facts = mail.facts
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 24px">${mail.facts
        .map(
          ([label, value]) =>
            `<tr><td style="padding:10px 16px 10px 0;border-top:1px solid ${COLOR.line};font-size:14px;color:${COLOR.faint};width:90px">${e(label)}</td><td style="padding:10px 0;border-top:1px solid ${COLOR.line};font-size:14px;color:${COLOR.ink}">${e(value)}</td></tr>`,
        )
        .join('')}</table>`
    : '';
  const action = mail.action
    ? `<p style="margin:24px 0"><a href="${e(mail.action.url)}" style="display:inline-block;padding:12px 22px;border-radius:9px;background:${COLOR.accent};color:#ffffff;font-size:15px;font-weight:600;text-decoration:none">${e(mail.action.label)}</a></p>`
    : '';
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(mail.subject)}</title></head>
<body style="margin:0;padding:0;background:${COLOR.page};font-family:${FONT}">
<div style="display:none;max-height:0;overflow:hidden">${e(mail.preview)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${COLOR.page}"><tr><td align="center" style="padding:40px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px">
<tr><td style="padding:0 4px 20px;font-size:17px;font-weight:700;letter-spacing:-0.2px;color:${COLOR.ink}"><span style="color:${COLOR.accent}">&#9614;</span> ${brand}</td></tr>
<tr><td style="background:#ffffff;border:1px solid ${COLOR.line};border-radius:16px;padding:36px 32px 24px">
<h1 style="margin:0 0 14px;font-size:22px;line-height:30px;font-weight:650;letter-spacing:-0.3px;color:${COLOR.ink}">${e(mail.heading)}</h1>
${mail.paragraphs.map(paragraph).join('')}${code}${facts}${action}
<p style="margin:8px 0 12px;font-size:13px;line-height:20px;color:${COLOR.faint}">${e(mail.footnote)}</p>
</td></tr>
<tr><td style="padding:20px 4px;font-size:12px;line-height:18px;color:${COLOR.faint}">Sent by ${brand} &middot; <a href="${e(appUrl())}" style="color:${COLOR.faint}">${e(appUrl().replace(/^https?:\/\//, ''))}</a></td></tr>
</table></td></tr></table></body></html>`;
  const text = [
    mail.heading,
    ...mail.paragraphs,
    ...(mail.code ? [mail.code] : []),
    ...(mail.facts ? [mail.facts.map(([l, v]) => `${l}: ${v}`).join('\n')] : []),
    ...(mail.action ? [`${mail.action.label}: ${mail.action.url}`] : []),
    mail.footnote,
    `Sent by ${brandName()}`,
  ].join('\n\n');
  return { kind: mail.kind, subject: mail.subject, html, text };
}

const IGNORE = 'If you did not ask for this, you can ignore this email.';

// The first two go to an address nobody has verified, so they never repeat what was typed
// in the form: that would let anyone send their own words from our domain.
export const verifyEmailMail = (code: string): MailContent =>
  render({
    kind: 'verify-email',
    subject: `${code} is your ${brandName()} verification code`,
    preview: 'Enter it to finish creating your account.',
    heading: 'Verify your email',
    paragraphs: ['Enter this code to finish creating your account. It works once and expires in 10 minutes.'],
    code,
    footnote: IGNORE,
  });

export const alreadyRegisteredMail = (): MailContent =>
  render({
    kind: 'already-registered',
    subject: `You already have a ${brandName()} account`,
    preview: 'Log in instead of registering again.',
    heading: 'You already have an account',
    paragraphs: ['Someone, probably you, tried to register with this email. Your account is unchanged. Log in, or choose a new password if you have forgotten it.'],
    action: { label: 'Log in', url: `${appUrl()}/login` },
    footnote: IGNORE,
  });

export const loginCodeMail = (code: string): MailContent =>
  render({
    kind: 'login-code',
    subject: `${code} is your ${brandName()} login code`,
    preview: 'It expires in 10 minutes.',
    heading: 'Your login code',
    paragraphs: ['Enter this code to log in. It works once and expires in 10 minutes. We will never ask you for it by phone or message.'],
    code,
    footnote: IGNORE,
  });

export const resetPasswordMail = (code: string): MailContent =>
  render({
    kind: 'reset-password',
    subject: `${code} is your ${brandName()} password reset code`,
    preview: 'It expires in 10 minutes.',
    heading: 'Reset your password',
    paragraphs: ['Enter this code to choose a new password. It works once and expires in 10 minutes.'],
    code,
    footnote: 'If you did not ask for this, ignore this email. Your password has not changed.',
  });

export const welcomeMail = (name: string): MailContent =>
  render({
    kind: 'welcome',
    subject: `Welcome to ${brandName()}`,
    preview: 'Connect your data and ask your first question.',
    heading: `Welcome, ${name}`,
    paragraphs: ['Your workspace is ready. Connect a MySQL database or an Elasticsearch cluster, then ask a question in plain English. Every answer shows the query behind it.'],
    action: { label: 'Connect your data', url: `${appUrl()}/datasources` },
    footnote: 'You are receiving this because you created an account.',
  });

const SECURE_ACCOUNT = 'If this was not you, reset your password now. That signs out every device.';

export const newDeviceMail = (device: string, ip: string, at: Date): MailContent =>
  render({
    kind: 'new-device',
    subject: `New login to your ${brandName()} account`,
    preview: `From ${device}`,
    heading: 'New login to your account',
    paragraphs: ['Your account was used to log in from a browser we have not seen before.'],
    facts: [['Browser', device], ['IP address', ip || 'Unknown'], ['Time', `${at.toISOString().slice(0, 16).replace('T', ' ')} UTC`]],
    action: { label: 'Reset password', url: `${appUrl()}/forgot-password` },
    footnote: `If this was you, there is nothing to do. ${SECURE_ACCOUNT}`,
  });

export const passwordChangedMail = (): MailContent =>
  render({
    kind: 'password-changed',
    subject: `Your ${brandName()} password was changed`,
    preview: 'Other devices were signed out.',
    heading: 'Your password was changed',
    paragraphs: ['Your password was changed and your other devices were signed out.'],
    action: { label: 'Reset password', url: `${appUrl()}/forgot-password` },
    footnote: SECURE_ACCOUNT,
  });

/** Names in an email to a stranger: short, and with nothing a mail client would turn into a link. */
export function plainName(value: string): string {
  const flat = value.replace(/[\s\p{C}]+/gu, ' ').replace(/[./:@\\]+(?=\S)/g, ' ').trim();
  return flat.length > 60 ? `${flat.slice(0, 59)}…` : flat || 'Someone';
}

export const inviteMail = (i: { inviter: string; inviterEmail: string; workspace: string; role: string; token: string; days: number }): MailContent => {
  const [inviter, workspace] = [plainName(i.inviter), plainName(i.workspace)];
  return render({
    kind: 'invite',
    subject: `${inviter} invited you to ${workspace} on ${brandName()}`,
    preview: 'Join to ask questions of your team’s data.',
    heading: `Join ${workspace}`,
    paragraphs: [`${inviter} invited you to work together in ${brandName()}, where your team asks questions of its data in plain English and sees the query behind every answer.`],
    facts: [['Invited by', i.inviterEmail], ['Your role', i.role === 'ADMIN' ? 'Admin' : 'Member']],
    // After the #, so the token is never sent to a server as part of an address.
    action: { label: 'Accept invitation', url: `${appUrl()}/invite#${i.token}` },
    footnote: `This link is only for you and works once. It expires in ${i.days} days. If you do not know ${inviter}, you can ignore this email.`,
  });
};
