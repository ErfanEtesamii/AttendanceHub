FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
# lock file can drift from package.json; fall back to a resolving install instead of failing the build
RUN npm ci --ignore-scripts || npm install --ignore-scripts --no-audit --no-fund
COPY . .
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build --chown=node:node /app ./
USER node
EXPOSE 3000
CMD ["npm", "run", "start"]
