FROM node:24-alpine

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

EXPOSE 3000

# Named volume for node_modules starts empty, so install on boot.
# Named volume for .next survives restarts; drop the Turbopack dev cache
# so a branch switch cannot serve the previous CSS compilation.
CMD ["sh", "-c", "npm ci && rm -rf /app/.next/dev /app/.next/cache && npm run dev"]
