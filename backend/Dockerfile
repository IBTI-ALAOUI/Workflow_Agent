FROM node:20-alpine AS builder
WORKDIR /app

# Copier les manifestes de dépendances
COPY package.json ./
COPY shared/package.json ./shared/
COPY backend/package.json ./backend/

# Installer dans un environnement Docker propre (jamais les node_modules du host)
RUN npm install --workspace=shared --workspace=backend

# Copier les sources
COPY shared/src ./shared/src
COPY shared/tsconfig.json ./shared/tsconfig.json
COPY backend/src ./backend/src
COPY backend/tsconfig.json ./backend/tsconfig.json
COPY backend/prisma ./backend/prisma

# Compiler
RUN npm run build --workspace=shared
RUN cd backend && npx prisma generate
RUN npm run build --workspace=backend

# ── Image finale ──────────────────────────────────────────────────────────────
FROM node:20-alpine
RUN apk add --no-cache openssl
WORKDIR /app

# Copier les artefacts compilés
COPY --from=builder /app/backend/dist ./dist
COPY --from=builder /app/backend/prisma ./prisma
COPY --from=builder /app/shared/dist ./shared/dist
COPY --from=builder /app/shared/package.json ./shared/package.json

# Copier les package.json pour réinstaller proprement
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/backend/package.json ./backend/package.json

# Réinstaller les dépendances depuis zéro dans l'image finale (propre)
RUN npm install --workspace=backend --omit=dev --ignore-scripts

ENV NODE_ENV=production
EXPOSE 3001

CMD ["sh", "-c", "npx prisma migrate deploy && node dist/index.js"]
