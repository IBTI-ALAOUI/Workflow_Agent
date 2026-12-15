/**
 * TriggerManager : relie les modules de trigger au dispatcher et gère leur cycle de vie.
 * - écoute l'événement "trigger" de chaque module et le transmet au dispatcher ;
 * - démarre/arrête les modules selon l'état des workflows (au démarrage, périodiquement,
 *   et à la demande quand l'API signale une modification : reload).
 */
import { prisma } from '../lib/prisma';
import { dispatchTrigger } from '../dispatcher';
import { TRIGGER_EVENT, TriggerEvent, TriggerModule, WorkflowRef } from './types';

export class TriggerManager {
    /** Workflows actifs vus à la dernière synchronisation. */
    private connus = new Set<string>();

    constructor(private readonly modules: TriggerModule[]) {
        for (const module of modules) {
            module.on(TRIGGER_EVENT, (event: TriggerEvent) => {
                dispatchTrigger(event)
                    .then((result) => event.reply?.(result))
                    .catch((err: Error) => {
                        console.error(`Erreur dispatch (trigger ${event.triggerId}):`, err.message);
                    });
            });
        }
    }

    /** Démarre les modules pour tous les workflows actifs et arrête ceux qui ne le sont plus. */
    async syncAll(): Promise<void> {
        const actifs = await prisma.workflow.findMany({
            where: { status: 'active' },
            include: { triggers: true },
        });
        for (const workflow of actifs) await this.demarrer(workflow);

        const idsActifs = new Set(actifs.map((w) => w.id));
        for (const id of this.connus) {
            if (!idsActifs.has(id)) await this.arreter({ id, triggers: [] });
        }
        this.connus = idsActifs;
    }

    /** Recharge un seul workflow (appelé quand l'API active, met en pause ou modifie un workflow). */
    async reload(workflowId: string): Promise<void> {
        const workflow = await prisma.workflow.findUnique({
            where: { id: workflowId },
            include: { triggers: true },
        });
        if (workflow && workflow.status === 'active') {
            await this.demarrer(workflow);
            this.connus.add(workflowId);
        } else {
            await this.arreter({ id: workflowId, triggers: [] });
            this.connus.delete(workflowId);
        }
    }

    private async demarrer(workflow: WorkflowRef): Promise<void> {
        for (const module of this.modules) await module.start(workflow);
    }

    private async arreter(workflow: WorkflowRef): Promise<void> {
        for (const module of this.modules) await module.stop(workflow);
    }
}
