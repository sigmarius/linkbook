FROM node:24-alpine

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

EXPOSE 3000

# Named volume for node_modules starts empty, so install on boot.
CMD ["sh", "-c", "npm ci && npm run dev"]
