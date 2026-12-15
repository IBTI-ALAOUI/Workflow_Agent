import cron from 'node-cron';
import { prisma } from './lib/prisma';
import { dispatchTrigger } from './dispatcher';
import { writeLog } from './lib/logger';
import type { Trigger } from '@prisma/client';

export class TriggerScheduler {
    private intervals = new Map<string, NodeJS.Timeout>();
    private cronJobs = new Map<string, cron.ScheduledTask>();
    private running = false;

    async start() {
        this.running = true;
        await this.loadAllTriggers();

        // Recharger les triggers toutes les 30 secondes
        setInterval(() => this.syncTriggers(), 30000);
        console.log('📡 Planificateur démarré');
    }

    async stop() {
        this.running = false;
        for (const interval of this.intervals.values()) clearInterval(interval);
        for (const job of this.cronJobs.values()) job.stop();
        this.intervals.clear();
        this.cronJobs.clear();
    }

    private async loadAllTriggers() {
        const triggers = await prisma.trigger.findMany({
            where: { enabled: true, workflow: { status: 'active' } },
            include: { workflow: true },
        });

        for (const trigger of triggers) {
            this.scheduleTrigger(trigger);
        }
        console.log(`📋 ${triggers.length} trigger(s) chargé(s)`);
    }

    private async syncTriggers() {
        if (!this.running) return;

        const activeTriggers = await prisma.trigger.findMany({
            where: { enabled: true, workflow: { status: 'active' } },
            select: { id: true },
        });
        const activeIds = new Set(activeTriggers.map(t => t.id));

        // Supprimer les triggers désactivés
        for (const id of this.intervals.keys()) {
            if (!activeIds.has(id)) {
                clearInterval(this.intervals.get(id)!);
                this.intervals.delete(id);
            }
        }
        for (const id of this.cronJobs.keys()) {
            if (!activeIds.has(id)) {
                this.cronJobs.get(id)!.stop();
                this.cronJobs.delete(id);
            }
        }

        // Ajouter les nouveaux triggers
        const allScheduled = new Set([...this.intervals.keys(), ...this.cronJobs.keys()]);
        for (const { id } of activeTriggers) {
            if (!allScheduled.has(id)) {
                const trigger = await prisma.trigger.findUnique({
                    where: { id },
                    include: { workflow: true },
                });
                if (trigger) this.scheduleTrigger(trigger);
            }
        }
    }

    scheduleTrigger(trigger: Trigger & { workflow?: { status: string } }) {
        if (trigger.type === 'schedule') {
            this.scheduleWithCron(trigger);
        } else if (trigger.type === 'email_imap') {
            this.scheduleWithInterval(trigger);
        }
        // webhook, gmail, telegram, google_sheets : modules du dossier triggers/
    }

    unscheduleTrigger(triggerId: string) {
        if (this.intervals.has(triggerId)) {
            clearInterval(this.intervals.get(triggerId)!);
            this.intervals.delete(triggerId);
        }
        if (this.cronJobs.has(triggerId)) {
            this.cronJobs.get(triggerId)!.stop();
            this.cronJobs.delete(triggerId);
        }
    }

    private scheduleWithInterval(trigger: Trigger) {
        if (this.intervals.has(trigger.id)) return;

        const intervalMs = trigger.poll_interval_seconds * 1000;
        const interval = setInterval(() => this.checkTrigger(trigger.id), intervalMs);
        this.intervals.set(trigger.id, interval);

        // Vérification initiale après 2s
        setTimeout(() => this.checkTrigger(trigger.id), 2000);
    }

    private scheduleWithCron(trigger: Trigger) {
        if (this.cronJobs.has(trigger.id)) return;
        const config = trigger.config as Record<string, string>;

        if (!cron.validate(config.cron)) {
            console.error(`Expression cron invalide pour le trigger ${trigger.id}: ${config.cron}`);
            return;
        }

        const job = cron.schedule(config.cron, () => this.fireTrigger(trigger.id, { type: 'schedule', cron: config.cron, fired_at: new Date().toISOString() }));
        this.cronJobs.set(trigger.id, job);
    }

    private async checkTrigger(triggerId: string) {
        const trigger = await prisma.trigger.findUnique({
            where: { id: triggerId },
            include: { workflow: true, credential: true },
        });
        if (!trigger || !trigger.enabled || trigger.workflow.status !== 'active') {
            this.unscheduleTrigger(triggerId);
            return;
        }

        if (trigger.type === 'email_imap') {
            await this.checkImap(trigger);
        }
    }

    private async checkImap(trigger: any) {
        if (!trigger.credential) return;
        const { decrypt } = await import('./lib/crypto');

        try {
            const cred = JSON.parse(decrypt(trigger.credential.encrypted_data));
            const config = trigger.config as Record<string, unknown>;
            const lastUid = trigger.cursor ? parseInt(trigger.cursor) : 0;

            // Import dynamique pour éviter les erreurs si pas installé
            const Imap = (await import('imap')).default;
            const { simpleParser } = await import('mailparser');

            await new Promise<void>((resolve, reject) => {
                const imap = new Imap({
                    user: cred.user,
                    password: cred.password,
                    host: config.host as string,
                    port: config.port as number,
                    tls: config.ssl as boolean,
                    tlsOptions: { rejectUnauthorized: false },
                    authTimeout: 10000,
                });

                imap.once('error', (err: Error) => {
                    reject(err);
                    imap.end();
                });

                imap.once('ready', () => {
                    imap.openBox(config.folder as string || 'INBOX', false, (err, _box) => {
                        if (err) { reject(err); return; }

                        const searchCriteria: unknown[] = ['UNSEEN', ['UID', `${lastUid + 1}:*`]];
                        imap.search(searchCriteria, (err, uids) => {
                            if (err || !uids.length) { imap.end(); resolve(); return; }

                            const f = imap.fetch(uids, { bodies: '' });
                            let maxUid = lastUid;

                            f.on('message', (msg, seqno) => {
                                let uid = seqno;
                                msg.on('attributes', (attrs) => { uid = attrs.uid; if (uid > maxUid) maxUid = uid; });
                                const chunks: Buffer[] = [];
                                msg.on('body', (stream) => { stream.on('data', (c: Buffer) => chunks.push(c)); });
                                msg.once('end', async () => {
                                    try {
                                        const raw = Buffer.concat(chunks).toString();
                                        const parsed = await simpleParser(raw);
                                        await this.fireTrigger(trigger.id, {
                                            type: 'email',
                                            uid,
                                            from: parsed.from?.text,
                                            subject: parsed.subject,
                                            text: parsed.text,
                                            html: parsed.html || undefined,
                                            date: parsed.date?.toISOString(),
                                        });
                                    } catch { }
                                });
                            });

                            f.once('end', async () => {
                                if (maxUid > lastUid) {
                                    await prisma.trigger.update({ where: { id: trigger.id }, data: { cursor: String(maxUid), last_checked_at: new Date() } });
                                }
                                imap.end();
                                resolve();
                            });
                        });
                    });
                });

                imap.connect();
            });
        } catch (err) {
            await writeLog(trigger.workflow_id, 'error', `Erreur IMAP: ${(err as Error).message}`);
        }
    }

    /** Déclenche un workflow : la création du run est centralisée dans le dispatcher. */
    async fireTrigger(triggerId: string, payload: Record<string, unknown>) {
        await dispatchTrigger({ triggerId, payload });
    }

    /** Resynchronise immédiatement les triggers planifiés (appelé quand l'API signale une modification). */
    async syncNow() {
        await this.syncTriggers();
    }
}
