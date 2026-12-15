/**
 * Agent Send Email — envoie un email via SMTP (nodemailer)
 */
import nodemailer from 'nodemailer';

interface SendEmailConfig {
    to: string;
    subject_template: string;
    body_template: string;
    html?: boolean;
}

interface SmtpCredential {
    host: string;
    port: number;
    secure?: boolean;
    user: string;
    password: string;
    from?: string;
}

export async function runSendEmailAgent(
    config: SendEmailConfig,
    input: Record<string, unknown>,
    credential: SmtpCredential
): Promise<{ messageId: string; to: string; subject: string }> {
    if (!credential) {
        throw new Error('Credential SMTP manquant');
    }

    const to = resolveTemplate(config.to, input);
    const subject = resolveTemplate(config.subject_template, input);
    const body = resolveTemplate(config.body_template, input);

    const transporter = nodemailer.createTransport({
        host: credential.host,
        port: credential.port,
        secure: credential.secure ?? credential.port === 465,
        auth: {
            user: credential.user,
            pass: credential.password,
        },
        tls: { rejectUnauthorized: false },
    });

    const mailOptions = {
        from: credential.from || credential.user,
        to,
        subject,
        ...(config.html ? { html: body } : { text: body }),
    };

    const info = await transporter.sendMail(mailOptions);

    return {
        messageId: info.messageId,
        to,
        subject,
    };
}

function resolveTemplate(template: string, input: Record<string, unknown>): string {
    return template.replace(/\{\{([^}]+)\}\}/g, (_match, path: string) => {
        const value = getNestedValue(input, path.trim());
        return value !== undefined ? String(value) : '';
    });
}

function getNestedValue(obj: Record<string, unknown>, path: string): unknown {
    const parts = path.split('.');
    let current: unknown = obj;
    for (const part of parts) {
        if (current === null || current === undefined || typeof current !== 'object') return undefined;
        current = (current as Record<string, unknown>)[part];
    }
    return current;
}
