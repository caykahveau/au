FROM node:22-alpine
WORKDIR /app
COPY server/package*.json server/
RUN cd server && npm ci --omit=dev
COPY server server
COPY public public
USER node
EXPOSE 8080
CMD ["node", "server/server.js"]
