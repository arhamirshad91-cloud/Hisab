FROM node:22-slim

WORKDIR /app
COPY whatsapp-service/package.json whatsapp-service/package-lock.json ./
RUN npm ci --omit=dev
COPY whatsapp-service/server.js ./
RUN mkdir -p /app/sessions

EXPOSE 3000
CMD ["node", "server.js"]
