FROM node:22-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY package*.json ./
RUN npm ci --omit=dev || npm install --omit=dev --no-audit --no-fund
COPY . .
RUN useradd --create-home app && mkdir -p data && chown -R app:app /app
USER app
ENV NODE_ENV=production PORT=3100
EXPOSE 3100
CMD ["node", "src/index.js"]
