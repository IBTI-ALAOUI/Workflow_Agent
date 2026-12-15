FROM node:20-alpine AS builder
WORKDIR /app

# Copier uniquement les package.json en premier (cache layer npm)
COPY package.json ./
COPY shared/package.json ./shared/
COPY frontend/package.json ./frontend/

# Installer les dépendances (layer mis en cache si package.json inchangé)
RUN npm config set fetch-retries 5 && \
    npm config set fetch-retry-mintimeout 20000 && \
    npm config set fetch-retry-maxtimeout 120000 && \
    npm install --workspace=shared --workspace=frontend

# Copier le code source
COPY shared/src ./shared/src
COPY shared/tsconfig.json ./shared/tsconfig.json
COPY frontend/src ./frontend/src
COPY frontend/index.html ./frontend/index.html
COPY frontend/tsconfig.json ./frontend/tsconfig.json
COPY frontend/vite.config.ts ./frontend/vite.config.ts
COPY frontend/tailwind.config.js ./frontend/tailwind.config.js
COPY frontend/postcss.config.js ./frontend/postcss.config.js

# Build
ARG VITE_API_URL=http://localhost:3001
ENV VITE_API_URL=$VITE_API_URL

RUN npm run build --workspace=shared
RUN npm run build --workspace=frontend

# Image finale avec nginx
FROM nginx:alpine
COPY --from=builder /app/frontend/dist /usr/share/nginx/html
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
