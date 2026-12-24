import { Injectable, Logger } from '@nestjs/common';
import { mkdir, writeFile } from 'fs/promises';
import { createTransport, Transporter } from 'nodemailer';
import { join } from 'path';
import { brandName } from '../../common/config';
import { MailContent } from './mail.templates';

/**
 * Sends email over SMTP. With no SMTP_HOST (development only, see assertConfig) each
 * message is written to `.outbox/` instead, so nothing leaves the machine.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private transport?: Transporter;

  async send(to: string, content: MailContent): Promise<void> {
    if (!process.env.SMTP_HOST) return this.toOutbox(to, content);
    await this.smtp().sendMail({
      from: process.env.MAIL_FROM || `${brandName()} <${process.env.SMTP_USER}>`,
      to,
      subject: content.subject,
      html: content.html,
      text: content.text,
    });
  }

  /** For replies that must not reveal, by failing or by taking longer, that an email was sent. */
  sendInBackground(to: string, content: MailContent): void {
    this.send(to, content).catch((err: Error) => this.logger.error(`Email "${content.kind}" was not sent: ${err.message}`));
  }

  private smtp(): Transporter {
    const port = Number(process.env.SMTP_PORT ?? 587);
    return (this.transport ??= createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      // On 587 the connection must upgrade to TLS before the login is sent.
      requireTLS: port !== 465 && Boolean(process.env.SMTP_USER),
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD } : undefined,
      connectionTimeout: 10_000,
      socketTimeout: 20_000,
    }));
  }

  private async toOutbox(to: string, content: MailContent): Promise<void> {
    const dir = join(process.cwd(), '.outbox');
    await mkdir(dir, { recursive: true });
    const name = `${Date.now()}-${content.kind}`;
    await writeFile(join(dir, `${name}.html`), content.html);
    await writeFile(join(dir, `${name}.txt`), `To: ${to}\nSubject: ${content.subject}\n\n${content.text}`);
    this.logger.log(`No SMTP_HOST: email written to .outbox/${name}.html`);
  }
}
