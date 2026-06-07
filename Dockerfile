# ─── Stage 1: development ───────────────────────────────────────────────────
# Used by docker-compose for hot-reload. Has ALL deps including @nestjs/cli.
FROM node:20-alpine AS development

WORKDIR /app

COPY package*.json ./
RUN npm ci

# Source is mounted as a volume at runtime — no COPY needed here
EXPOSE 3000

CMD ["npm", "run", "start:dev"]

# ─── Stage 2: builder ───────────────────────────────────────────────────────
FROM node:20-alpine AS builder

WORKDIR /app

# Install ALL dependencies (including devDeps for the build tools)
COPY package*.json ./
RUN npm ci

# Copy the rest of the source code
COPY . .

# Compile TypeScript to JavaScript
RUN npm run build

# ─── Stage 3: production ────────────────────────────────────────────────────
FROM node:20-alpine AS production

WORKDIR /app

# Only runtime dependencies
COPY package*.json ./
RUN npm ci --only=production

# Copy compiled output from the builder stage
COPY --from=builder /app/dist ./dist

EXPOSE 3000

CMD ["node", "dist/main"]
