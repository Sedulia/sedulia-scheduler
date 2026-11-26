import { Injectable } from '@nestjs/common';
import { emailTheme } from '@gitroom/nestjs-libraries/services/email.theme';
import { EmailInterface } from '@gitroom/nestjs-libraries/emails/email.interface';
import { ResendProvider } from '@gitroom/nestjs-libraries/emails/resend.provider';
import { EmptyProvider } from '@gitroom/nestjs-libraries/emails/empty.provider';
import { NodeMailerProvider } from '@gitroom/nestjs-libraries/emails/node.mailer.provider';
import { TemporalService } from 'nestjs-temporal-core';
import { timer } from '@gitroom/helpers/utils/timer';
import { randomUUID } from 'crypto';

@Injectable()
export class EmailService {
  emailService: EmailInterface;
  constructor(private _temporalService: TemporalService) {
    this.emailService = this.selectProvider(process.env.EMAIL_PROVIDER!);
    console.log('Email service provider:', this.emailService.name);
    for (const key of this.emailService.validateEnvKeys) {
      if (!process.env[key]) {
        console.error(`Missing environment variable: ${key}`);
      }
    }
  }

  hasProvider() {
    return !(this.emailService instanceof EmptyProvider);
  }

  selectProvider(provider: string) {
    switch (provider) {
      case 'resend':
        return new ResendProvider();
      case 'nodemailer':
        return new NodeMailerProvider();
      default:
        return new EmptyProvider();
    }
  }

  async sendEmail(
    to: string,
    subject: string,
    html: string,
    addTo: 'top' | 'bottom',
    replyTo?: string
  ) {
    if (!to || !subject) {
      return;
    }

    return this._temporalService.client
      .getRawClient()
      ?.workflow.start('sendSingleEmailWorkflow', {
        taskQueue: 'main',
        workflowId: `send_email_${randomUUID()}`,
        args: [{ to, subject, html, replyTo, addTo }],
      });
  }

  async sendEmailSync(
    to: string,
    subject: string,
    html: string,
    replyTo?: string
  ) {
    if (to.indexOf('@') === -1) {
      return;
    }

    if (!process.env.EMAIL_FROM_ADDRESS || !process.env.EMAIL_FROM_NAME) {
      console.log(
        'Email sender information not found in environment variables'
      );
      return;
    }

    const c = emailTheme;
    const modifiedHtml = `
    <div style="background: ${c.canvas}; padding: 32px 16px; font-family: ${c.fontText}; line-height: 1.55;">
        <style>a { color: ${c.ink}; text-decoration: underline; }</style>
        <div style="
            background-color: ${c.surface};
            border: 1px solid ${c.line};
            border-radius: ${c.radiusPanel};
            max-width: 48rem;
            margin: 0 auto;
            padding: 32px;
        ">
            <h1 style="
                font-family: ${c.fontDisplay};
                font-size: 1.75rem;
                font-weight: bold;
                letter-spacing: -0.03em;
                line-height: 1.2;
                margin: 0 0 24px 0;
                text-align: left;
                color: ${c.ink};
            ">${subject}</h1>

            <div style="
                margin-bottom: 32px;
                color: ${c.ink};
            ">
                ${html}
            </div>

            <div style="
                border-top: 1px solid ${c.line};
                padding-top: 24px;
            ">
                <h2 style="
                    font-family: ${c.fontDisplay};
                    font-size: 1.25rem;
                    font-weight: bold;
                    letter-spacing: -0.03em;
                    color: ${c.ink};
                    margin: 0;
                ">${process.env.EMAIL_FROM_NAME}</h2>
                <div style="font-size: 14px; color: ${c["ink-2"]}; margin-top: 4px;">
                  You can change your notification preferences in your <a href="${process.env.FRONTEND_URL}/settings" style="color: ${c.ink};">account settings.</a>
                </div>
            </div>
        </div>
    </div>
    `;

    let lastErr: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const sends = await this.emailService.sendEmail(
          to,
          subject,
          modifiedHtml,
          process.env.EMAIL_FROM_NAME,
          process.env.EMAIL_FROM_ADDRESS,
          replyTo
        );
        console.log(sends);
        return;
      } catch (err) {
        lastErr = err;
        console.log(`Email attempt ${attempt + 1}/3 failed:`, err);
        if (attempt < 2) {
          await timer(700);
        }
      }
    }
    console.log(`Email to ${to} failed after 3 attempts:`, lastErr);
  }
}
