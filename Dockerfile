FROM node:22-alpine
# Client PostgreSQL 16 : pg_dump / pg_restore pour les sauvegardes (service "backup")
RUN apk add --no-cache postgresql16-client tini
WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build

ENV NODE_ENV=production
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/health/live || exit 1
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["npm", "start"]
