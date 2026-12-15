import { prisma } from './lib/prisma';
import { TriggerScheduler } from './scheduler';
import { reprendreRunsEnFile, startQueuedRun } from './dispatcher';
import { FormTrigger } from './triggers/form';
import { GmailTrigger } from './triggers/gmailModule';
import { SheetsTrigger } from './triggers/sheetsModule';
import { TelegramTrigger } from './triggers/telegramModule';
import { TriggerManager } from './triggers/manager';
import { createEngineServer } from './server';

// Filet de sécurité : une erreur asynchrone imprévue (ex. base de données momentanément injoignable dans une
// tâche périodique) est journalisée, mais ne doit pas arrêter le moteur et toutes les surveillances en cours.
process.on('unhandledRejection', (raison) => {
    console.error('Erreur non gérée (le moteur continue) :', raison instanceof Error ? raison.message.split('\n').pop() : raison);
});

async function bootstrap() {
    console.log('🚀 Moteur d\'exécution démarré');

    // Attendre que la base de données soit prête
    let retries = 10;
    while (retries > 0) {
        try {
            await prisma.$connect();
            break;
        } catch {
            retries--;
            console.log(`⏳ Attente de la base de données... (${retries} tentatives restantes)`);
            await new Promise(r => setTimeout(r, 3000));
        }
    }

    const scheduler = new TriggerScheduler();
    await scheduler.start();

    // Modules de trigger : même interface (start/stop + événement "trigger"). Les autres types
    // (IMAP, cron) sont encore gérés par le planificateur ci-dessus.
    const forms = new FormTrigger();
    const manager = new TriggerManager([forms, new GmailTrigger(), new TelegramTrigger(), new SheetsTrigger()]);
    await manager.syncAll();
    setInterval(() => manager.syncAll().catch((e) => console.error('Synchro triggers:', e.message)), 30_000);

    // Serveur interne : l'API y relaie les formulaires et signale les changements de workflow
    const port = parseInt(process.env.ENGINE_PORT || '3002');
    const server = createEngineServer({
        forms,
        manager,
        internalKey: process.env.INTERNAL_KEY || '',
        onReload: () => scheduler.syncNow(),
        executeRun: startQueuedRun,
    });
    server.listen(port, () => console.log(`🔌 API interne du moteur sur le port ${port}`));
    if (!process.env.INTERNAL_KEY) {
        console.warn('⚠️ INTERNAL_KEY absente : les routes internes du moteur refuseront toutes les requêtes');
    }

    // Reprendre les exécutions queued laissées par un redémarrage ou un retry
    await reprendreRunsEnFile();
    // Vérifier les queued toutes les 10 secondes (retries déclenchés par l'API)
    setInterval(reprendreRunsEnFile, 10_000);

    process.on('SIGTERM', async () => {
        console.log('🛑 Arrêt du moteur...');
        server.close();
        await scheduler.stop();
        await prisma.$disconnect();
        process.exit(0);
    });

    process.on('SIGINT', async () => {
        server.close();
        await scheduler.stop();
        await prisma.$disconnect();
        process.exit(0);
    });
}

bootstrap().catch((err) => {
    console.error('Erreur fatale du moteur:', err);
    process.exit(1);
});
