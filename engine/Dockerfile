FROM node:20-alpine AS builder
WORKDIR /app

COPY package.json ./
COPY shared/package.json ./shared/
COPY engine/package.json ./engine/
COPY backend/package.json ./backend/

RUN npm install --workspace=shared --workspace=engine --workspace=backend

COPY shared/src ./shared/src
COPY shared/tsconfig.json ./shared/tsconfig.json
COPY engine/src ./engine/src
COPY engine/tsconfig.json ./engine/tsconfig.json
COPY backend/prisma ./backend/prisma

RUN cd backend && npx prisma generate
RUN npm run build --workspace=shared
RUN npm run build --workspace=engine

# Image finale — réinstallation propre des dépendances
FROM node:20-alpine
RUN apk add --no-cache openssl
WORKDIR /app

COPY --from=builder /app/engine/dist ./dist
COPY --from=builder /app/shared/dist ./shared/dist
COPY --from=builder /app/shared/package.json ./shared/package.json
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/engine/package.json ./engine/package.json
COPY --from=builder /app/backend/package.json ./backend/package.json

# Réinstaller les dépendances dans un environnement propre
RUN npm install --workspace=engine --omit=dev

ENV NODE_ENV=production

CMD ["node", "dist/index.js"]
