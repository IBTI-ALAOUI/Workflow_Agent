/**
 * Agent Send Telegram — envoie un message à un chat Telegram
 */

interface SendTelegramConfig {
    chat_id: string;
    message_template: string;
}

interface TelegramCredential {
    token: string;
}

export async function runSendTelegramAgent(
    config: SendTelegramConfig,
    input: Record<string, unknown>,
    credential: TelegramCredential
): Promise<{ message_id: number; chat_id: string; text: string }> {
    if (!credential?.token) {
        throw new Error('Token Telegram manquant dans le credential');
    }

    // Le message est envoyé en HTML : les valeurs insérées (ex. « Nom <adresse@mail.com> ») ne doivent pas être lues comme des balises
    const text = resolveTemplate(config.message_template, input, echapperHtml);
    const chatId = resolveTemplate(config.chat_id, input);

    const url = `https://api.telegram.org/bot${credential.token}/sendMessage`;
    const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            chat_id: chatId,
            text,
            parse_mode: 'HTML',
        }),
    });

    const data = await res.json() as { ok: boolean; result?: { message_id: number }; description?: string };

    if (!data.ok) {
        throw new Error(`Telegram API erreur : ${data.description || 'Erreur inconnue'}`);
    }

    return {
        message_id: data.result!.message_id,
        chat_id: chatId,
        text,
    };
}

function echapperHtml(valeur: string): string {
    return valeur.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function resolveTemplate(
    template: string,
    input: Record<string, unknown>,
    formater: (valeur: string) => string = v => v,
): string {
    return template.replace(/\{\{([^}]+)\}\}/g, (_match, path: string) => {
        const value = getNestedValue(input, path.trim());
        return value !== undefined ? formater(String(value)) : '';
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
