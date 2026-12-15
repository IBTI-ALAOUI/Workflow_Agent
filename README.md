# Workflow Agent

Plateforme d'automatisation visuelle style n8n — React Flow + Fastify + moteur TypeScript + Prisma/PostgreSQL.

## Scénario prioritaire : Gmail → Analyse IA → Google Sheets

```
[Trigger Gmail] → [Agent LLM] → [Agent Sheets Append]
```

1. Le trigger Gmail détecte les nouveaux emails via l'API Gmail History (OAuth 2.0).
2. L'agent LLM (Groq, Gemini ou Ollama) analyse chaque email et produit un rapport JSON : `from`, `subject`, `date`, `summary`, `useful`.
3. L'agent Sheets Append ajoute une ligne par email dans Google Sheets.

---

## Démarrage rapide

### Prérequis

- Node.js 20+
- Docker & Docker Compose
- Un projet Google Cloud (voir configuration OAuth ci-dessous)
- Une clé API Groq (gratuite sur [console.groq.com](https://console.groq.com)) ou Gemini

### Installation

```bash
# Copier et remplir les variables d'environnement
cp .env.example .env
# Éditer .env avec vos clés

# Renseigner JWT_SECRET, ENCRYPTION_KEY et INTERNAL_KEY dans .env.
# Generer une valeur differente pour chaque variable : openssl rand -hex 32
# Remplacer aussi POSTGRES_PASSWORD par un mot de passe robuste en production.
docker compose up --build -d

# Suivre les services et consulter leurs journaux
docker compose ps
docker compose logs -f

# Arrêter les services (les données PostgreSQL et le modèle ML sont conservés)
docker compose down

# Ou en développement sans Docker
cd backend && npm install && npm run dev
cd engine && npm install && npm run dev
cd frontend && npm install && npm run dev
```

Le démarrage Docker utilise le backend TypeScript, comme le frontend et le moteur.
Les services FastAPI et worker Python sont une alternative et se lancent avec
`docker compose --profile python up --build -d api worker`.

### Variables d'environnement clés

| Variable | Description |
|---|---|
| `DATABASE_URL` | URL PostgreSQL |
| `JWT_SECRET` | Secret JWT (32+ chars) |
| `ENCRYPTION_KEY` | Secret servant à dériver la clé AES-256 de chiffrement |
| `INTERNAL_KEY` | Clé partagée backend ↔ engine |
| `GOOGLE_CLIENT_ID` | Client ID OAuth Google |
| `GOOGLE_CLIENT_SECRET` | Client Secret OAuth Google |
| `GOOGLE_REDIRECT_URI` | URI de callback OAuth (doit correspondre à Google Cloud) |
| `GROQ_API_KEY` | Clé API Groq (pour l'agent LLM) |

---

## Configuration Google Cloud (OAuth 2.0)

### 1. Créer un projet

1. Allez sur [console.cloud.google.com](https://console.cloud.google.com)
2. Créez un nouveau projet ou sélectionnez un existant

### 2. Activer les APIs

Dans **APIs & Services > Library**, activez :
- **Gmail API**
- **Google Sheets API**

### 3. Configurer l'écran de consentement OAuth

Dans **APIs & Services > OAuth consent screen** :
- Type d'utilisateur : **Externe** (ou Interne si GSuite)
- Remplissez le nom de l'application et l'email de contact
- Scopes requis (ajoutez-les manuellement) :
  - `https://www.googleapis.com/auth/gmail.readonly`
  - `https://www.googleapis.com/auth/spreadsheets`
  - `https://www.googleapis.com/auth/userinfo.email`
- En mode **Test** : ajoutez les emails des utilisateurs autorisés

### 4. Créer les identifiants OAuth 2.0

Dans **APIs & Services > Credentials > + Create Credentials > OAuth client ID** :
- Type d'application : **Application Web**
- Nom : `Workflow Agent` (ou autre)
- **URIs de redirection autorisés** :
  - Développement : `http://localhost:3001/api/oauth/google/callback`
  - Production : `https://VOTRE_DOMAINE/api/oauth/google/callback`

Copiez le **Client ID** et le **Client Secret** dans votre `.env`.

### 5. Autoriser un compte Google

1. Démarrez le backend
2. Dans l'interface web, allez dans **Connexions**
3. Cliquez **Connecter avec Google**
4. Autorisez l'accès Gmail + Sheets
5. Le token est chiffré (AES-256-GCM) et stocké côté serveur

> **Sécurité** : Les tokens OAuth ne sont jamais exposés au frontend ni écrits dans les logs. Le moteur les renouvelle automatiquement via le `refresh_token`.

---

## Construire le workflow Gmail → Sheets

### Étape 1 : Connecter Google (Connexions)

- Allez dans **Connexions** → **Connecter avec Google**
- Un seul compte Google suffit pour Gmail ET Sheets

### Étape 2 : Créer un workflow

- Dashboard → **Nouveau workflow**
- Ouvrez l'éditeur

### Étape 3 : Ajouter les blocs

1. **+ Ajouter un bloc** → Déclencheurs → **Gmail**
   - Sélectionnez votre connexion Google
   - (Optionnel) Filtrez par expéditeur ou sujet
   - Intervalle : 120s minimum recommandé

2. **+ Ajouter un bloc** → Agents → **LLM (IA)**
   - Fournisseur : Groq (recommandé, gratuit)
   - Modèle : `openai/gpt-oss-20b` (la liste des modèles disponibles change : vérifiez-la sur console.groq.com)
   - Instructions : cliquez **"Utiliser le prompt rapport email"** pour préremplir

3. **+ Ajouter un bloc** → Agents → **Google Sheets**
   - Connexion Google : même compte
   - ID du classeur : copiez l'ID depuis l'URL Sheets
   - Colonnes : `from, subject, date, summary, useful`

### Étape 4 : Relier les blocs

- Glissez le handle droit du trigger vers l'entrée gauche de l'agent LLM
- Glissez le handle droit de l'agent LLM vers l'entrée gauche de Sheets

### Étape 5 : Activer

- Cliquez **Enregistrer** puis **Activer**
- Le moteur initialise le curseur Gmail (les emails existants ne sont pas traités)
- Les nouveaux emails déclenchent le workflow automatiquement

---

## API Spring Boot (`backend-spring/`)

Alternative au backend Fastify : même base PostgreSQL (le schéma reste géré par Prisma), mêmes variables
d'environnement (`.env`), et le moteur `engine/` reste en Node. Prérequis : Java 21+ (le Maven Wrapper est fourni).

```powershell
cd backend-spring
.\run-dev.ps1          # charge ../.env puis lance l'API sur le port 3001
sh ./mvnw test         # tests (base H2 en mémoire, aucun service externe)
```

Frontend branché sur cette API : `API_BACKEND=spring npx vite` (dans `frontend/`).
L'API et le moteur doivent partager `ENCRYPTION_KEY` et `INTERNAL_KEY`.

Le moteur : `engine\run-dev.ps1` (charge le `.env`). Il utilise le paquet `shared/` **compilé** : après toute modification
de `shared/src`, relancez `npm run build --workspace=shared`, puis redémarrez le moteur (sans cela, des fonctions récentes
peuvent manquer et les agents IA échouent avec « is not a function »).

**Trigger Gmail** : connectez un compte Google dans **Connexions** (voir la configuration OAuth ci-dessus), puis dans
l'éditeur ajoutez le déclencheur **Gmail** (filtres expéditeur, libellé, mot-clé ; vérification toutes les N minutes),
ou utilisez le modèle **Gmail → Google Sheets** qui ajoute une ligne par nouvel email dans un classeur.

## Architecture

```
frontend/        React 18 + Vite + React Flow + TailwindCSS
backend/         Fastify 4 + Prisma + JWT + OAuth Google
engine/          TypeScript — scheduler + executor + agents
shared/          Types Zod + utilitaires partagés
```

### Flux d'exécution

```
Scheduler (engine) → checkGmail() → fireTrigger()
  → Run(queued) → WorkflowExecutor
    → runLlmAgent()        (appel Groq/Gemini/Ollama)
    → runSheetsAppendAgent() (appel Google Sheets API v4)
  → SSE broadcast → frontend mis à jour en temps réel
```

### Sécurité

- Tokens OAuth chiffrés en AES-256-GCM avant stockage Prisma
- Isolation utilisateurs : chaque user ne voit que ses workflows et connexions
- Renouvellement automatique des tokens expirés (refresh_token)
- Tokens jamais écrits dans les logs (regex de masquage `ya29.*` → `[REDACTED]`)
- Anti-doublon sur les emails via `ProcessedEvent` (contrainte unique trigger_id + message_id)

---

## Tests

```bash
# Tests moteur (vitest)
cd engine && npm test

# Tests shared
cd shared && npm test
```

---

## Déploiement Docker

```bash
docker compose up -d --build
```

Services exposés :
- `http://localhost:5173` — Frontend
- `http://localhost:3001` — Backend API
- `http://localhost:5432` — PostgreSQL

En production, mettez `GOOGLE_REDIRECT_URI` à jour et ajoutez l'URI dans Google Cloud Console.
