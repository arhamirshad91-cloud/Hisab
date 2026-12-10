FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
ARG VITE_API_URL=/api/v1
ENV VITE_API_URL=$VITE_API_URL
RUN npm run build

FROM nginx:1.27-alpine
ENV API_UPSTREAM=api:8000 \
    MCP_UPSTREAM=mcp:8001 \
    UPSTREAM_SCHEME=http \
    NGINX_ENVSUBST_FILTER=^(API_UPSTREAM|MCP_UPSTREAM|UPSTREAM_SCHEME)$
COPY nginx.conf /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80

