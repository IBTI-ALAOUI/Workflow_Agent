# Documentation Technique — Workflow Agent

**Version** : 1.0  
**Date** : Octobre 2026  
**Auteur** : Équipe Workflow Agent  

---

## Table des matières

1. [Présentation du projet](#1-présentation-du-projet)
2. [Architecture globale](#2-architecture-globale)
3. [Structure des répertoires](#3-structure-des-répertoires)
4. [Paquet Shared](#4-paquet-shared)
5. [Backend Fastify](#5-backend-fastify)
6. [Moteur d'exécution](#6-moteur-dexécution)
7. [Frontend React](#7-frontend-react)
8. [Base de données Prisma](#8-base-de-données-prisma)
9. [Intégrations Google (Gmail + Sheets)](#9-intégrations-google-gmail--sheets)
10. [Sécurité et chiffrement](#10-sécurité-et-chiffrement)
11. [Configuration et déploiement](#11-configuration-et-déploiement)
12. [Tests](#12-tests)
13. [Scénario prioritaire : Gmail → LLM → Sheets](#13-scénario-prioritaire--gmail--llm--sheets)
14. [API Reference](#14-api-reference)
15. [Dépannage](#15-dépannage)

---

## 1. Présentation du projet

Workflow Agent est une plateforme d'automatisation visuelle inspirée de n8n. Elle permet à un utilisateur de créer des workflows en reliant visuellement des **déclencheurs** (triggers), des **agents de traitement** et des **actions**, sans écrire de code.

### Fonctionnalités principales

- **Éditeur visuel** : glisser-déposer de blocs avec React Flow
- **Déclencheurs** : Gmail (OAuth 2.0), Telegram, Email IMAP, Webhook HTTP, Planification cron
- **Agents** : LLM (Groq, Gemini, Ollama), HTTP Request, Condition, Transform, Google Sheets, Telegram, Email SMTP
- **Exécution** : moteur TypeScript asynchrone avec retry, timeout, anti-doublon
- **Temps réel** : suivi des exécutions en Server-Sent Events (SSE)
- **Sécurité** : tokens OAuth chiffrés AES-256-GCM, isolation par utilisateur

### Scénario prioritaire

```
[Trigger Gmail] ──► [Agent LLM] ──► [Agent Sheets Append]
```

Chaque nouvel email Gmail déclenche une analyse IA qui produit un rapport (expéditeur, sujet, date, résumé, infos utiles) inséré automatiquement dans Google Sheets.

---

## 2. Architecture globale

```
┌─────────────────────────────────────────────────────────────┐
│                        UTILISATEUR                          │
└──────────────────────────┬──────────────────────────────────┘
                           │ HTTPS
┌──────────────────────────▼──────────────────────────────────┐
│              Frontend  (React 18 + Vite + React Flow)       │
│                     port 5173 / nginx:80                    │
└──────────────────────────┬──────────────────────────────────┘
                           │ REST API + SSE
┌──────────────────────────▼──────────────────────────────────┐
│              Backend  (Fastify 4 + Prisma)                  │
│                         port 3001                           │
│  Routes : auth, workflows, agents, triggers, credentials,   │
│           runs, monitoring, oauth, webhooks, sse, internal  │
└──────┬───────────────────┬───────────────────────────────────┘
       │ PostgreSQL         │ HTTP interne (SSE broadcast)
┌──────▼──────┐   ┌─────────▼────────────────────────────────┐
│  PostgreSQL │   │    Engine  (TypeScript scheduler)         │
│    port     │   │    Scheduler → checkGmail / checkTelegram │
│    5432     │   │    WorkflowExecutor → agents (LLM, Sheets)│
└─────────────┘   │    → Google APIs (Gmail, Sheets)          │
                  └──────────────────────────────────────────┘
```

### Technologies

| Couche | Technologies |
|---|---|
| Frontend | React 18, Vite 5, React Flow 11, TailwindCSS 3, TanStack Query 5, react-hook-form 7, Zod, Recharts, Lucide, Sonner |
| Backend | Fastify 4, @fastify/jwt, @fastify/cors, @fastify/rate-limit, Prisma 5, bcryptjs, nodemailer |
| Engine | TypeScript, node-cron, imap, mailparser, nodemailer |
| Shared | TypeScript, Zod |
| Base de données | PostgreSQL 16 |
| Infra | Docker, Docker Compose |
| Tests | Vitest |

---

## 3. Structure des répertoires

```
Workflow_Agent/
├── .env.example           # Variables d'environnement (template)
├── .env                   # Variables locales (non versionné)
├── docker-compose.yml     # Orchestration Docker
├── README.md              # Guide de démarrage
├── docs/
│   └── documentation.md   # Cette documentation
│
├── shared/                # Paquet @workflow/shared
│   ├── src/
│   │   ├── index.ts       # Exports
│   │   ├── types.ts       # Interfaces TypeScript
│   │   ├── schemas.ts     # Schémas de validation Zod
│   │   ├── graphUtils.ts  # topologicalSort, wouldCreateCycle
│   │   ├── llmJson.ts     # parseJsonObject (réponse LLM)
│   │   ├── emailReport.ts # Constantes scénario Gmail→Sheets
│   │   └── __tests__/     # Tests unitaires Vitest
│   └── package.json
│
├── backend/               # API Fastify
│   ├── src/
│   │   ├── index.ts       # Bootstrap serveur
│   │   ├── lib/
│   │   │   ├── auth.ts    # Middleware JWT authenticate
│   │   │   ├── crypto.ts  # AES-256-GCM encrypt/decrypt
│   │   │   ├── googleAuth.ts  # OAuth Google refresh
│   │   │   ├── prisma.ts  # Client Prisma singleton
│   │   │   └── sseManager.ts  # Gestion connexions SSE
│   │   └── routes/
│   │       ├── auth.ts        # /api/auth
│   │       ├── workflows.ts   # /api/workflows
│   │       ├── triggers.ts    # /api/workflows/:id/triggers
│   │       ├── agents.ts      # /api/workflows/:id/agents
│   │       ├── edges.ts       # /api/workflows/:id/edges
│   │       ├── credentials.ts # /api/credentials
│   │       ├── runs.ts        # /api/workflows/:id/runs
│   │       ├── monitoring.ts  # /api/workflows/:id/monitoring
│   │       ├── oauth.ts       # /api/oauth/google
│   │       ├── sse.ts         # /api/sse
│   │       ├── webhooks.ts    # /api/webhooks/:triggerId
│   │       └── internal.ts    # /api/internal (engine → backend)
│   └── prisma/
│       └── schema.prisma  # Schéma base de données
│
├── engine/                # Moteur d'exécution
│   ├── src/
│   │   ├── index.ts       # Bootstrap moteur
│   │   ├── executor.ts    # WorkflowExecutor
│   │   ├── scheduler.ts   # TriggerScheduler
│   │   ├── agents/
│   │   │   ├── llm.ts            # Groq / Gemini / Ollama
│   │   │   ├── http_request.ts   # Requêtes HTTP
│   │   │   ├── send_email.ts     # SMTP nodemailer
│   │   │   ├── send_telegram.ts  # Bot Telegram
│   │   │   ├── condition.ts      # Branchement conditionnel
│   │   │   ├── transform.ts      # Transformation données
│   │   │   └── sheets_append.ts  # Google Sheets API v4
│   │   ├── triggers/
│   │   │   └── gmail.ts          # Gmail History API
│   │   └── lib/
│   │       ├── crypto.ts    # AES-256-GCM (même algo que backend)
│   │       ├── googleAuth.ts# Refresh token Google
│   │       ├── logger.ts    # writeLog → Prisma
│   │       └── prisma.ts    # Client Prisma singleton
│   └── __tests__/         # Tests Vitest
│
└── frontend/              # Application React
    ├── src/
    │   ├── App.tsx         # Routes React Router
    │   ├── main.tsx        # Point d'entrée
    │   ├── components/
    │   │   ├── flow/
    │   │   │   ├── AgentNode.tsx      # Nœud agent (React Flow)
    │   │   │   ├── TriggerNode.tsx    # Nœud trigger (React Flow)
    │   │   │   ├── AgentFormPanel.tsx # Panneau édition agent
    │   │   │   ├── TriggerFormPanel.tsx # Panneau édition trigger
    │   │   │   ├── AddNodeMenu.tsx    # Modal ajout nœud
    │   │   │   └── SheetsFields.tsx   # Champs Sheets réutilisables
    │   │   ├── Layout.tsx
    │   │   ├── Brand.tsx
    │   │   └── ConfirmDialog.tsx
    │   ├── pages/
    │   │   ├── LoginPage.tsx
    │   │   ├── DashboardPage.tsx
    │   │   ├── WorkflowEditorPage.tsx
    │   │   ├── CredentialsPage.tsx
    │   │   └── MonitoringPage.tsx
    │   └── lib/
    │       ├── api.ts          # Client fetch + JWT
    │       ├── emailReport.ts  # Re-export constantes shared
    │       └── utils.ts        # cn, formatDate, STATUS_LABELS…
    └── package.json
```

---

## 4. Paquet Shared

Le paquet `@workflow/shared` est partagé entre backend, engine et frontend. Il garantit la cohérence des types et schémas à travers toutes les couches.

### 4.1 Types (`types.ts`)

Interfaces TypeScript miroir du schéma Prisma :

```typescript
// Enums
type WorkflowStatus = 'draft' | 'active' | 'paused';
type TriggerType   = 'telegram' | 'email_imap' | 'webhook' | 'schedule' | 'gmail';
type AgentType     = 'llm' | 'http_request' | 'send_telegram' | 'send_email'
                   | 'condition' | 'transform' | 'sheets_append';
type CredentialType = 'telegram' | 'imap' | 'llm' | 'http' | 'smtp' | 'google_oauth';
type RunStatus     = 'queued' | 'running' | 'success' | 'failed' | 'partial';
type StepStatus    = 'pending' | 'running' | 'success' | 'failed' | 'skipped';

// Entités principales
interface Trigger  { id, workflow_id, name, type, config, credential_id,
                     enabled, poll_interval_seconds, cursor, position_x, position_y }
interface Agent    { id, workflow_id, name, type, instructions, config,
                     credential_id, input_template, timeout_seconds, max_retries,
                     enabled, position_x, position_y }
interface Run      { id, workflow_id, trigger_id, status, trigger_payload,
                     started_at, finished_at, duration_ms, error_message }

// SSE
type SSEEvent =
  | { type: 'log';         data: Log }
  | { type: 'run_update';  data: Pick<Run, 'id'|'status'|'finished_at'|'duration_ms'> }
  | { type: 'step_update'; data: Pick<RunStep, 'id'|'run_id'|'agent_id'|'status'> };
```

### 4.2 Schémas Zod (`schemas.ts`)

Validation des entrées API. Extraits clés :

```typescript
// Trigger Gmail
const GmailTriggerConfigSchema = z.object({
    filter_from:    z.string().optional(),
    filter_subject: z.string().optional(),
    max_results:    z.number().int().min(1).max(50).optional(),
});

// Agent Sheets Append
const SheetsAppendAgentConfigSchema = z.object({
    spreadsheet_id: z.string().min(1),
    sheet_name:     z.string().optional(),
    columns:        z.array(z.string().min(1)).min(1),
});

// Agent LLM
const LlmAgentConfigSchema = z.object({
    provider:    z.enum(['groq', 'gemini', 'ollama']),
    model:       z.string().min(1),
    temperature: z.number().min(0).max(2).default(0.7),
    max_tokens:  z.number().int().min(1).max(32000).default(1000),
});

// Sauvegarde atomique du graphe
const SaveGraphSchema = z.object({
    triggers: z.array(TriggerInGraphSchema),
    agents:   z.array(AgentInGraphSchema),
    edges:    z.array(EdgeInGraphSchema),
});
```

### 4.3 Utilitaires graphe (`graphUtils.ts`)

```typescript
// Détecte si l'ajout d'un lien crée un cycle (DFS)
wouldCreateCycle(edges, newEdge): boolean

// Tri topologique depuis le trigger (BFS)
topologicalSort(triggerId, edges): string[]  // IDs agents dans l'ordre d'exécution
```

### 4.4 Parsing JSON LLM (`llmJson.ts`)

```typescript
// Extrait un objet JSON d'une réponse LLM
// Gère les fences markdown ```json ... ```
parseJsonObject(text: string): Record<string, unknown> | null
```

### 4.5 Constantes scénario email (`emailReport.ts`)

```typescript
// Prompt système pour l'agent LLM dans le scénario Gmail→Sheets
EMAIL_REPORT_INSTRUCTIONS: string
// → Demande un JSON strict : {from, subject, date, summary, useful}

// Colonnes par défaut pour sheets_append
DEFAULT_SHEETS_COLUMNS: string[]
// → ['from', 'subject', 'date', 'summary', 'useful']

// Champs disponibles dans le payload Gmail
GMAIL_PAYLOAD_FIELDS: string[]
// → ['from', 'to', 'subject', 'date', 'snippet', 'body', 'text', ...]
```

---

## 5. Backend Fastify

### 5.1 Bootstrap (`src/index.ts`)

Le serveur démarre avec :
- `@fastify/cors` — origine autorisée = `FRONTEND_URL`
- `@fastify/jwt` — secret `JWT_SECRET`, expiration `JWT_EXPIRES_IN`
- `@fastify/rate-limit` — 200 req/min par IP

### 5.2 Authentification

```
POST /api/auth/register  { email, password }  → { token, user }
POST /api/auth/login     { email, password }  → { token, user }
GET  /api/auth/me                             → { id, email }
```

Le middleware `authenticate` vérifie le Bearer token JWT sur toutes les routes protégées. Le mot de passe est hashé avec bcrypt (salt=12).

### 5.3 Workflows

| Méthode | Route | Description |
|---|---|---|
| GET | `/api/workflows` | Liste avec compteurs |
| POST | `/api/workflows` | Créer |
| GET | `/api/workflows/:id` | Détail avec triggers+agents+edges |
| PATCH | `/api/workflows/:id` | Modifier |
| DELETE | `/api/workflows/:id` | Supprimer |
| POST | `/api/workflows/:id/activate` | Activer |
| POST | `/api/workflows/:id/pause` | Mettre en pause |
| POST | `/api/workflows/:id/trigger` | Lancement manuel |
| PUT | `/api/workflows/:id/graph` | **Sauvegarde atomique** |
| GET | `/api/workflows/:id/export` | Export JSON |
| POST | `/api/workflows/import` | Import JSON |
| POST | `/api/workflows/:id/duplicate` | Dupliquer |

La route `PUT /graph` effectue une transaction Prisma qui efface et recrée triggers, agents et edges en une seule opération atomique. Elle préserve les secrets webhook existants et vérifie l'absence de cycles.

### 5.4 Credentials

```
GET    /api/credentials              → liste (sans données chiffrées)
POST   /api/credentials              → créer avec chiffrement AES-256
PATCH  /api/credentials/:id          → modifier
DELETE /api/credentials/:id          → supprimer
GET    /api/credentials/:id/google-status → email Google, expiration token
```

### 5.5 OAuth Google

```
GET  /api/oauth/google/authorize   → redirect consent Google
GET  /api/oauth/google/callback    → échange code → tokens chiffrés
GET  /api/oauth/google/sheets      → liste onglets d'un classeur
POST /api/oauth/google/test        → test Gmail profile + Sheets optionnel
```

Le flow OAuth utilise le paramètre `state` (base64url) pour transporter `userId:credentialName` sans session serveur.

### 5.6 SSE (Server-Sent Events)

```
GET /api/sse/workflows/:workflowId/logs?token=<jwt>
```

Le frontend s'abonne à ce flux pour recevoir en temps réel :
- `log` — entrée de log (info/warn/error)
- `run_update` — changement de statut d'une exécution
- `step_update` — changement de statut d'une étape

Le moteur poste vers `/api/internal/sse/broadcast` (clé `X-Internal-Key`) qui redistribue aux clients SSE connectés.

### 5.7 Webhooks

```
POST /api/webhooks/:triggerId?secret=<secret>
```

Route publique. Vérifie le secret, crée un Run queued, broadcast SSE. Anti-doublon via timestamp random.

---

## 6. Moteur d'exécution

### 6.1 Scheduler (`scheduler.ts`)

Le `TriggerScheduler` démarre avec le moteur et maintient les planifications :

- **Intervalle** (`setInterval`) : pour telegram, email_imap, gmail — polling selon `poll_interval_seconds`
- **Cron** (`node-cron`) : pour schedule — expression cron arbitraire
- **Webhook** : déclenché directement par l'API backend

Synchronisation toutes les 30 secondes : les triggers désactivés ou appartenant à des workflows inactifs sont retirés ; les nouveaux sont ajoutés.

```
fireTrigger(triggerId, payload)
  1. Vérifie ProcessedEvent (anti-doublon)
  2. Vérifie MAX_CONCURRENT_RUNS_PER_WORKFLOW = 3
  3. Crée Run(queued)
  4. Lance WorkflowExecutor.execute() en arrière-plan
```

### 6.2 WorkflowExecutor (`executor.ts`)

Exécution séquentielle du graphe :

```
1. Charger Run + Workflow (triggers, agents, edges)
2. topologicalSort(trigger_id, edges)  → ordre d'exécution
3. Pour chaque agent dans l'ordre :
   a. Déterminer l'input (output du précédent ou merge)
   b. Résoudre input_template si défini
   c. Créer RunStep(running)
   d. Exécuter avec retry (max_retries) et timeout
   e. Mettre à jour RunStep(success/failed)
   f. Gérer branches condition (marquer skipped)
4. Finaliser Run(success/failed/partial)
5. Broadcast SSE à chaque étape
```

**Résolution de templates** — syntaxe `{{variable}}` :
- `{{field}}` → champ de l'input courant
- `{{nested.field}}` → chemin imbriqué
- `{{outputs.agentId.field}}` → sortie d'un agent précédent

### 6.3 Agents

#### Agent LLM (`agents/llm.ts`)

Supporte 3 fournisseurs :

| Fournisseur | Variable | API |
|---|---|---|
| Groq | `GROQ_API_KEY` | `api.groq.com/openai/v1/chat/completions` |
| Google Gemini | `GEMINI_API_KEY` | `generativelanguage.googleapis.com` |
| Ollama | `OLLAMA_BASE_URL` | `/api/generate` (local) |

Prompt = `instructions + "---\nEntrée:\n" + input.text` (ou JSON sérialisé si pas de champ `text`).

La sortie `text` est analysée par `parseJsonObject` — si c'est un JSON valide, les champs sont fusionnés dans l'output (permet au step suivant d'accéder directement à `from`, `subject`, etc.).

#### Agent Sheets Append (`agents/sheets_append.ts`)

```
1. ensureFreshGoogleToken(credentialId)  → access_token frais
2. buildSheetsRow(columns, input)        → tableau de valeurs
3. POST /v4/spreadsheets/{id}/values/{range}:append
   valueInputOption=USER_ENTERED
   insertDataOption=INSERT_ROWS
4. Retourne { spreadsheet_id, sheet_name, row, updated_range }
```

La fonction `buildSheetsRow` parcourt les `columns` (noms de champs) et lit les valeurs depuis `input` via chemin imbriqué. Les objets sont sérialisés en JSON string.

#### Agent Condition (`agents/condition.ts`)

Évalue une expression string avec opérateurs :
- Comparaison : `===`, `!==`, `>`, `<`, `>=`, `<=`
- Texte : `contains`, `startsWith`, `endsWith`

Retourne `{ result, label, branch: 'true' | 'false' }`. L'executor marque les nœuds de la branche non prise comme `skipped`.

#### Agent Transform (`agents/transform.ts`)

Opérations en chaîne sur l'objet input :

| Op | Description | Exemple |
|---|---|---|
| `extract` | Extrait un sous-champ comme nouvelle racine | `{ op:"extract", field:"body" }` |
| `set` | Ajoute/écrase un champ | `{ op:"set", field:"ok", value:true }` |
| `rename` | Renomme un champ | `{ op:"rename", from:"msg", to:"text" }` |
| `delete` | Supprime un champ | `{ op:"delete", field:"headers" }` |
| `pick` | Garde seulement certains champs | `{ op:"pick", fields:["from","subject"] }` |
| `template` | Construit un nouvel objet JSON | `{ op:"template", output:"{\"x\":\"{{field}}\"}" }` |
| `uppercase` / `lowercase` / `trim` | Transformations texte | |
| `number` | Conversion numérique | |

### 6.4 Trigger Gmail (`triggers/gmail.ts`)

Utilise l'**API Gmail History** pour ne récupérer que les messages nouveaux depuis la dernière vérification :

```
1. Première exécution : initialise cursor = historyId courant
   (les emails existants ne sont PAS traités)
2. Exécutions suivantes :
   GET /gmail/v1/users/me/history?startHistoryId={cursor}&historyTypes=messageAdded
3. Pour chaque messageId dans history.messagesAdded :
   GET /gmail/v1/users/me/messages/{id}?format=full
4. Filtres : DRAFT, TRASH, SPAM → ignorés
          filter_from, filter_subject → filtre configurable
5. fireTrigger avec payload complet (from, to, subject, date, body, snippet...)
6. Mise à jour cursor = nouveau historyId
```

**Anti-doublon** : `ProcessedEvent(trigger_id, "gmail_" + messageId)` — contrainte unique en base.

**Gestion expiration historyId** : si l'API retourne 404 (historyId trop ancien), le curseur est réinitialisé.

---

## 7. Frontend React

### 7.1 Routing

```typescript
/            → DashboardPage
/login       → LoginPage
/workflows/:id        → WorkflowEditorPage
/workflows/:id/monitoring → MonitoringPage
/credentials → CredentialsPage
```

### 7.2 Éditeur de workflow (`WorkflowEditorPage.tsx`)

Construit avec React Flow. Les nœuds sont de deux types :
- `trigger` → `TriggerNode`
- `agent` → `AgentNode`

La connexion entre nœuds appelle `POST /api/workflows/:id/edges` en temps réel. La suppression d'une arête appelle `DELETE /api/workflows/:id/edges/:edgeId`.

Le bouton **Enregistrer** appelle `PUT /api/workflows/:id/graph` avec tous les nœuds et arêtes (positions incluses).

Le panneau latéral s'affiche au clic sur un nœud :
- `TriggerFormPanel` — édition trigger + test de connexion
- `AgentFormPanel` — édition agent + test avec input JSON

### 7.3 Nœuds React Flow

**TriggerNode** : affiche le type, le nom, le statut de connexion (credential_id présent ou type ne nécessitant pas de credential), et le statut du dernier run.

**AgentNode** : affiche le type avec icône colorée, le nom, le badge "Connecté/À connecter", et le statut de la dernière étape.

### 7.4 AddNodeMenu

Modal en 2 étapes :
1. **Catalogue** — grille des triggers et agents disponibles
2. **Formulaire** — champs spécifiques au type sélectionné

Valeurs par défaut intelligentes pour le scénario Gmail→LLM→Sheets :
- LLM : instructions préremplies avec `EMAIL_REPORT_INSTRUCTIONS`
- Sheets : colonnes préremplies avec `DEFAULT_SHEETS_COLUMNS`

### 7.5 Page Connexions (`CredentialsPage.tsx`)

Affiche une carte par type de service. Pour Google :
- Bouton **Connecter avec Google** → flow OAuth (redirect + callback)
- Affiche l'email du compte Google associé
- Détecte si le token est expiré
- Bouton **Tester** → appelle `/api/oauth/google/test`

### 7.6 Client API (`lib/api.ts`)

Wrapper fetch avec :
- Injection automatique du Bearer token JWT (localStorage)
- Redirection vers `/login` sur 401
- Parsing JSON des erreurs

---

## 8. Base de données Prisma

### 8.1 Schéma complet

```
User ──< Workflow ──< Trigger ──< Run ──< RunStep
                  ──< Agent
                  ──< Edge
                  ──< Log
         Trigger ──< ProcessedEvent
User ──< Credential
Trigger ──> Credential (optionnel)
Agent   ──> Credential (optionnel)
```

### 8.2 Modèles clés

#### Trigger

```prisma
model Trigger {
  id                    String      @id @default(uuid())
  workflow_id           String
  type                  TriggerType  // telegram|email_imap|webhook|schedule|gmail
  config                Json         // config spécifique au type
  credential_id         String?
  enabled               Boolean      @default(true)
  poll_interval_seconds Int          @default(60)
  cursor                String?      // Gmail: historyId | Telegram: update_id | IMAP: UID
  last_checked_at       DateTime?
  position_x            Float
  position_y            Float
  processed_events      ProcessedEvent[]
}
```

#### ProcessedEvent (anti-doublon)

```prisma
model ProcessedEvent {
  id          String   @id @default(uuid())
  trigger_id  String
  external_id String    // "gmail_{messageId}" | "{update_id}" | "email_{uid}"
  created_at  DateTime @default(now())

  @@unique([trigger_id, external_id])
}
```

#### Run

```prisma
model Run {
  id              String    @id @default(uuid())
  workflow_id     String
  trigger_id      String
  status          RunStatus  // queued|running|success|failed|partial
  trigger_payload Json       // payload complet du trigger
  started_at      DateTime?
  finished_at     DateTime?
  duration_ms     Int?
  error_message   String?
  steps           RunStep[]
}
```

### 8.3 Migrations

```bash
# Créer une migration
cd backend && npx prisma migrate dev --name nom_migration

# Appliquer en production
npx prisma migrate deploy

# Générer le client Prisma
npx prisma generate

# Visualiser les données
npx prisma studio
```

---

## 9. Intégrations Google (Gmail + Sheets)

### 9.1 Flow OAuth 2.0

```
Utilisateur         Frontend          Backend           Google
     │                  │                 │                │
     │──Clic "Connecter"►│                 │                │
     │                  │──GET /authorize─►│                │
     │                  │                 │──redirect─────►│
     │◄─────────────────────────────────────consent screen─│
     │──Autorisation────────────────────────────────────── │
     │                  │                 │◄──callback code─│
     │                  │                 │──POST /token───►│
     │                  │                 │◄──access+refresh│
     │                  │                 │──encrypt tokens─│
     │                  │                 │──Prisma.create──│
     │◄───────redirect /credentials?oauth_success=1────────│
```

**Scopes demandés** :
- `https://www.googleapis.com/auth/gmail.readonly`
- `https://www.googleapis.com/auth/spreadsheets`
- `https://www.googleapis.com/auth/userinfo.email`

### 9.2 Renouvellement automatique des tokens

```typescript
async function ensureFreshGoogleToken(credentialId: string): Promise<string> {
    // 1. Charger les tokens chiffrés depuis Prisma
    const tokenData = await loadGoogleTokens(credentialId);
    
    // 2. Si valide encore 2 minutes → retourner access_token directement
    if (Date.now() < tokenData.expiry_date - 120_000) {
        return tokenData.access_token;
    }
    
    // 3. Sinon → POST /oauth2/token avec refresh_token
    // 4. Mettre à jour access_token chiffré en base
    // 5. Retourner le nouveau access_token
}
```

### 9.3 Gmail History API

L'API Gmail History est préférée au polling classique car :
- Retourne uniquement les **nouveaux messages** depuis le dernier `historyId`
- Consomme peu de quota (1 requête au lieu d'une liste complète)
- Pas de retraitement des anciens emails

**Gestion du curseur** :
- Premier appel : `GET /gmail/v1/users/me/profile` → sauvegarde `historyId` comme curseur initial
- Appels suivants : `GET /gmail/v1/users/me/history?startHistoryId={cursor}&historyTypes=messageAdded`
- Si 404 (historyId trop ancien, > 7 jours sans vérification) : reset curseur

**Payload produit par le trigger Gmail** :

```json
{
  "type": "gmail",
  "message_id": "18df3a...",
  "thread_id": "18df3a...",
  "from": "expediteur@example.com",
  "to": "moi@example.com",
  "subject": "Sujet de l'email",
  "date": "Mon, 27 Oct 2026 10:00:00 +0000",
  "snippet": "Aperçu du message...",
  "body": "Corps complet du message en texte",
  "text": "Corps complet du message en texte",
  "body_html": "<html>...</html>",
  "message_id_header": "<unique@message.id>",
  "labels": ["INBOX", "UNREAD"],
  "internal_date": "2026-10-27T10:00:00.000Z"
}
```

### 9.4 Google Sheets API v4

L'agent `sheets_append` utilise le endpoint `values.append` :

```
POST https://sheets.googleapis.com/v4/spreadsheets/{spreadsheetId}/values/{range}:append
     ?valueInputOption=USER_ENTERED
     &insertDataOption=INSERT_ROWS

Body: { "values": [["val1", "val2", "val3", ...]] }
```

Le paramètre `range` (ex : `Sheet1!A1`) indique la feuille de destination. `INSERT_ROWS` ajoute toujours une nouvelle ligne sans écraser les données existantes.

**Prérequis classeur** :
- L'agent doit avoir accès au classeur (partagé avec le compte Google ou propriétaire)
- Les en-têtes de colonnes doivent être créés manuellement dans Sheets
- L'ID du classeur est extrait de l'URL : `docs.google.com/spreadsheets/d/**{ID}**/edit`

---

## 10. Sécurité et chiffrement

### 10.1 Chiffrement AES-256-GCM

Tous les secrets (tokens OAuth, mots de passe IMAP/SMTP, clés API) sont chiffrés avec AES-256-GCM avant stockage :

```typescript
// Format stocké : iv:authTag:encrypted (tout en hex)
encrypt(plaintext: string): string
decrypt(ciphertext: string): string

// La clé est dérivée de ENCRYPTION_KEY via SHA-256
// → garantit toujours 32 bytes quelle que soit la longueur de la variable
```

### 10.2 Protection des tokens dans les logs

```typescript
// Dans googleHttpError() :
const safe = body.replace(/ya29\.[A-Za-z0-9._~-]+/g, '[REDACTED]').slice(0, 280);
```

Les access tokens Google (`ya29.*`) sont automatiquement masqués dans tous les messages d'erreur loggés.

### 10.3 Isolation utilisateurs

- Chaque requête authentifiée vérifie `user_id` : un utilisateur ne peut accéder qu'à ses propres workflows, credentials et runs
- Le moteur d'exécution accède directement à la base (pas de contexte utilisateur) — mais les credentials sont référencés par UUID et accessibles uniquement via les workflows autorisés
- Les routes internes (engine → backend) sont protégées par `X-Internal-Key`

### 10.4 Rate limiting

200 requêtes par minute par IP (configurable dans `backend/src/index.ts`).

### 10.5 Anti-doublon des événements

```prisma
@@unique([trigger_id, external_id])
```

Empêche qu'un même email Gmail (ou message Telegram, etc.) déclenche plusieurs exécutions, même en cas de redémarrage du moteur.

---

## 11. Configuration et déploiement

### 11.1 Variables d'environnement

```bash
# Base de données
DATABASE_URL="postgresql://user:pass@host:5432/db"

# JWT (min. 32 caractères)
JWT_SECRET="..."
JWT_EXPIRES_IN="7d"

# Chiffrement (exactement 32 caractères)
ENCRYPTION_KEY="..."

# Communication interne engine ↔ backend
INTERNAL_KEY="..."

# Backend
PORT=3001
FRONTEND_URL="http://localhost:5173"

# Frontend
VITE_API_URL="http://localhost:3001"

# Google OAuth
GOOGLE_CLIENT_ID="..."
GOOGLE_CLIENT_SECRET="..."
GOOGLE_REDIRECT_URI="http://localhost:3001/api/oauth/google/callback"

# LLM (au moins un)
GROQ_API_KEY="..."
GEMINI_API_KEY="..."
OLLAMA_BASE_URL="http://localhost:11434"

# SMTP (optionnel, pour send_email)
SMTP_HOST="..."
SMTP_PORT=587
SMTP_USER="..."
SMTP_PASS="..."
SMTP_FROM="..."
```

### 11.2 Démarrage Docker

```bash
# Copier et configurer
cp .env.example .env
# Éditer .env

# Démarrer
docker compose up -d

# Logs
docker compose logs -f backend
docker compose logs -f engine
```

### 11.3 Démarrage développement

```bash
# Terminal 1 — PostgreSQL
docker compose up postgres -d

# Terminal 2 — Backend
cd backend
npm install
npx prisma migrate deploy
npm run dev

# Terminal 3 — Engine
cd engine
npm install
npm run dev

# Terminal 4 — Frontend
cd frontend
npm install
npm run dev
```

### 11.4 Première migration base de données

```bash
cd backend
npx prisma migrate dev --name init
npx prisma generate
```

---

## 12. Tests

### 12.1 Lancer les tests

```bash
# Tests shared (55 tests)
cd shared && npm test

# Tests engine (61 tests)
cd engine && npm test
```

### 12.2 Couverture tests engine

| Fichier test | Ce qui est testé |
|---|---|
| `executor.test.ts` | `resolveInputTemplate`, anti-doublon ProcessedEvent |
| `condition.test.ts` | Tous les opérateurs de l'agent Condition |
| `gmail.test.ts` | `extractEmailBody`, `shouldSkipGmailMessage` |
| `sheets.test.ts` | `buildSheetsRow` (mapping colonnes, sérialisation) |
| `googleAuth.test.ts` | `googleHttpError` (masquage tokens, codes HTTP) |
| `emailReport.test.ts` | Scénario Gmail→LLM→Sheets complet (21 tests) |

### 12.3 Couverture tests shared

| Fichier test | Ce qui est testé |
|---|---|
| `schemas.test.ts` | Validation Zod de toutes les configs (35 tests) |
| `graphUtils.test.ts` | Cycle detection, topological sort |
| `llmJson.test.ts` | parseJsonObject (fences markdown, JSON invalide) |
| `emailReport.test.ts` | Constantes DEFAULT_SHEETS_COLUMNS, EMAIL_REPORT_INSTRUCTIONS |
| `sanity.test.ts` | Sanity check exports |

### 12.4 Tests manuels recommandés

1. **OAuth Google** : connexion complète Gmail + vérifier email affiché dans Credentials
2. **Trigger Gmail** : activer workflow, envoyer un email, vérifier Run créé
3. **Agent LLM** : tester avec input `{"text": "Bonjour depuis test@test.com, sujet : Facture 300€"}`, vérifier JSON en sortie
4. **Agent Sheets** : vérifier qu'une ligne est ajoutée dans le classeur configuré
5. **Anti-doublon** : relancer le trigger deux fois avec le même message_id → une seule ligne Sheets

---

## 13. Scénario prioritaire : Gmail → LLM → Sheets

### 13.1 Vue d'ensemble

```
┌─────────────────┐     ┌──────────────────┐     ┌──────────────────┐
│  Trigger Gmail  │────►│   Agent LLM      │────►│  Sheets Append   │
│                 │     │  (Groq/Gemini)   │     │                  │
│ - Polling 120s  │     │ - Analyse email  │     │ - 1 ligne/email  │
│ - cursor Gmail  │     │ - JSON strict    │     │ - 5 colonnes     │
│ - filtre opt.   │     │ - parseJsonObject│     │ - OAuth Google   │
└─────────────────┘     └──────────────────┘     └──────────────────┘
```

### 13.2 Payload à chaque étape

**Étape 1 — Sortie du trigger Gmail** :
```json
{
  "type": "gmail",
  "from": "client@example.com",
  "subject": "Commande urgente #4521",
  "date": "Mon, 27 Oct 2026 10:00:00 +0000",
  "body": "Bonjour, je souhaite commander...",
  "text": "Bonjour, je souhaite commander...",
  "snippet": "Bonjour, je souhaite commander..."
}
```

**Étape 2 — Sortie de l'agent LLM** (après `parseJsonObject`) :
```json
{
  "text": "{\"from\":\"client@example.com\",...}",
  "model": "llama-3.1-8b-instant",
  "provider": "groq",
  "from": "client@example.com",
  "subject": "Commande urgente #4521",
  "date": "27/10/2026",
  "summary": "Le client souhaite passer une commande urgente (réf. #4521).",
  "useful": "Urgence signalée, commande #4521, attente de confirmation."
}
```

**Étape 3 — Ligne insérée dans Sheets** :
```
| from                | subject                 | date       | summary                           | useful                          |
| client@example.com  | Commande urgente #4521  | 27/10/2026 | Le client souhaite passer une...  | Urgence signalée, commande #... |
```

### 13.3 Instructions LLM

Le prompt système (`EMAIL_REPORT_INSTRUCTIONS`) demande :

```
Tu analyses un email. Réponds UNIQUEMENT avec un objet JSON valide
(sans markdown, sans texte avant ou après) de la forme exacte :
{"from":"expéditeur complet","subject":"sujet","date":"date de l'email",
 "summary":"résumé en 2-3 phrases","useful":"informations utiles : montant,
 échéance, action demandée, lien important, etc."}
```

### 13.4 Construction du workflow pas à pas

1. **Connexions** → Connecter avec Google (une seule fois pour Gmail + Sheets)
2. **Nouveau workflow** → nommer "Analyse Emails Gmail"
3. **+ Ajouter un bloc** → Déclencheurs → Gmail :
   - Connexion Google : sélectionner le compte
   - Intervalle : 120 secondes
4. **+ Ajouter un bloc** → Agents → LLM (IA) :
   - Fournisseur : Groq
   - Modèle : `llama-3.1-8b-instant`
   - Instructions : cliquer "Utiliser le prompt rapport email"
5. **+ Ajouter un bloc** → Agents → Google Sheets :
   - Connexion Google : même compte
   - ID classeur : copier depuis l'URL Sheets
   - Feuille : `Sheet1` (ou charger via "Lister les feuilles")
   - Colonnes : `from, subject, date, summary, useful`
6. **Relier** : Gmail → LLM → Sheets (glisser les handles)
7. **Enregistrer** puis **Activer**

---

## 14. API Reference

### 14.1 Authentification

Toutes les routes (sauf `/api/auth/*`, `/api/webhooks/*`) requièrent :
```
Authorization: Bearer <jwt_token>
```

### 14.2 Codes d'erreur

| Code | Description |
|---|---|
| `VALIDATION_ERROR` | Corps de requête invalide (détails dans `details`) |
| `NOT_FOUND` | Ressource introuvable |
| `UNAUTHORIZED` | Token JWT absent ou invalide |
| `FORBIDDEN` | Clé interne invalide |
| `CYCLE_DETECTED` | L'arête créerait un cycle dans le graphe |
| `EMAIL_TAKEN` | Email déjà utilisé à l'inscription |
| `INACTIVE` | Workflow inactif (pour le déclenchement manuel) |
| `NO_TRIGGER` | Aucun trigger actif dans le workflow |

### 14.3 Format de réponse d'erreur

```json
{
  "code": "VALIDATION_ERROR",
  "message": "Données invalides",
  "details": {
    "fieldErrors": { "name": ["Nom requis"] }
  }
}
```

### 14.4 Pagination runs

```
GET /api/workflows/:id/runs?page=1&pageSize=20&status=failed&from=2026-01-01&to=2026-12-31
```

---

## 15. Dépannage

### Le trigger Gmail ne se déclenche pas

1. Vérifier que le workflow est **Actif** (pas "Brouillon" ou "En pause")
2. Vérifier que le trigger Gmail est **activé** (toggle dans TriggerFormPanel)
3. Tester la connexion Gmail dans **Connexions** → Tester
4. Vérifier les logs du moteur : `docker compose logs engine -f`
5. Si "Token expiré" : aller dans **Connexions** → **Reconnecter**
6. Le curseur est initialisé au premier cycle — envoyer un email **après** l'activation

### L'agent LLM ne produit pas de JSON

1. Vérifier les instructions dans le panneau de l'agent LLM
2. Cliquer **"Utiliser le prompt rapport email"** pour réinitialiser
3. Tester l'agent avec `{"text":"email de test de client@ex.com"}` dans la zone de test
4. Si Groq : vérifier que `GROQ_API_KEY` est défini
5. Si Gemini : vérifier `GEMINI_API_KEY`

### L'agent Sheets ne peut pas écrire

1. Vérifier que le classeur est accessible par le compte Google connecté
2. Vérifier l'ID du classeur (extrait de l'URL)
3. Cliquer **"Lister les feuilles"** pour tester la connexion au classeur
4. En cas d'erreur 403 : partager le classeur avec le compte Google
5. Tester l'agent dans le panneau (bouton "Tester")

### Erreur "Token Google expiré"

Le moteur renouvelle automatiquement les tokens via le `refresh_token`. Si l'erreur persiste :
1. Aller dans **Connexions** → **Reconnecter** sur le compte Google concerné
2. Reconnecter via le flow OAuth complet
3. Vérifier que `GOOGLE_CLIENT_ID` et `GOOGLE_CLIENT_SECRET` sont corrects

### Emails traités en double

Le système utilise `ProcessedEvent` pour dédupliquer. Si des doublons apparaissent :
1. Vérifier que la contrainte unique est bien présente en base
2. Relancer une migration : `npx prisma migrate deploy`

### Runs bloqués en statut "queued"

Le moteur vérifie les runs queued toutes les 10 secondes au démarrage. Si des runs restent bloqués :
1. Vérifier que le moteur tourne : `docker compose ps engine`
2. Redémarrer le moteur : `docker compose restart engine`
3. Vérifier la connexion entre engine et base de données

---

*Documentation générée pour Workflow Agent v1.0 — Octobre 2026*
