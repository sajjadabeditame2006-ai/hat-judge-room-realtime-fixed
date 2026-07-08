# syntax=docker/dockerfile:1

FROM node:20-alpine AS deps
WORKDIR /app

COPY package*.json .npmrc ./
RUN npm ci --include=dev

FROM deps AS build
WORKDIR /app

COPY server ./server
COPY client ./client
RUN npm run build

FROM node:20-alpine AS runtime
WORKDIR /app

ENV PORT=3001

COPY package*.json .npmrc ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=build /app/dist ./dist

RUN mkdir -p data uploads && chown -R node:node /app

USER node
EXPOSE 3001

CMD ["npm", "start"]
