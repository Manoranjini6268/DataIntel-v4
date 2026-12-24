import { newDeviceMail, verifyEmailMail, welcomeMail } from './mail.templates';

describe('email templates', () => {
  it('escapes what users typed', () => {
    const { html } = welcomeMail('<img src=x onerror=alert(1)>');
    expect(html).not.toContain('<img');
    expect(newDeviceMail('<b>x</b>', '1.2.3.4', new Date()).html).not.toContain('<b>x');
  });

  it('puts the code in the subject, the page and the plain text', () => {
    const mail = verifyEmailMail('012345');
    for (const part of [mail.subject, mail.html, mail.text]) expect(part).toContain('012345');
  });
});
