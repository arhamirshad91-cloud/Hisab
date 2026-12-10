FROM node:22-slim

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server.js ./
RUN mkdir -p /app/sessions

EXPOSE 3000
CMD ["node", "server.js"]
