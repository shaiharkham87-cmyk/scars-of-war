FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=4500 DATA_DIR=/app/data
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server ./server
COPY public ./public
RUN mkdir -p /app/data && chown -R node:node /app/data
USER node
EXPOSE 4500
HEALTHCHECK --interval=30s --timeout=4s CMD wget -qO- "http://127.0.0.1:${PORT}/api/health" || exit 1
CMD ["npm", "start"]
