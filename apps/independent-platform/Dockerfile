FROM node:24-alpine
WORKDIR /app
COPY package.json schema.sql store.mjs server.mjs create-admin.mjs import-products.mjs index.html app.js style.css ./
RUN mkdir -p /data && chown node:node /data
USER node
ENV HOST=0.0.0.0 DB_PATH=/data/platform.sqlite PORT=8790
EXPOSE 8790
CMD ["node", "server.mjs"]
