# ---- Stage 1: build the React client into static files ----
FROM node:22-alpine AS client-build
WORKDIR /app

# Install all workspace deps (client needs Vite, a devDependency, to build).
COPY package.json package-lock.json ./
COPY client/package.json ./client/
COPY server/package.json ./server/
RUN npm ci

# Build the client → client/dist
COPY client ./client
RUN npm run build -w client

# ---- Stage 2: lean production image that serves API + built client ----
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production

# Only production dependencies (no Vite, no dev tooling).
COPY package.json package-lock.json ./
COPY server/package.json ./server/
COPY client/package.json ./client/
RUN npm ci --omit=dev

# Server code + the client build from stage 1.
COPY server ./server
COPY --from=client-build /app/client/dist ./client/dist

EXPOSE 3001
CMD ["node", "server/index.js"]
