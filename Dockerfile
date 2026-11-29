FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
ENV HOST=0.0.0.0 PORT=3000 NODE_ENV=production
VOLUME /app/data
EXPOSE 3000
USER node
CMD ["node", "server.js"]
