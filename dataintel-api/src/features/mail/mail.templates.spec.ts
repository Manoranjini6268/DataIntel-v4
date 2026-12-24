import { inviteMail, newDeviceMail, verifyEmailMail, welcomeMail } from './mail.templates';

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

  it('does not let names in an invitation become links or lines', () => {
    const mail = inviteMail({ inviter: 'Win at https://evil.example/x\nnow', inviterEmail: 'a@b.co', workspace: '<b>Acme.io</b>'.repeat(20), role: 'MEMBER', token: 'tok', days: 7 });
    expect(mail.subject).not.toMatch(/https:|evil\.example|\n/);
    expect(mail.html).not.toContain('<b>Acme');
    expect(mail.subject.length).toBeLessThan(160);
    expect(mail.html).toContain('/invite#tok');
  });
});
