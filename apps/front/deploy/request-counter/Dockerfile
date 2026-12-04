FROM node:24-alpine@sha256:da569d43a16b0fb87cfd57abdbf55e8bf7175a19683ebca4328bbddb68061a4c

RUN apk add --no-cache openssl

WORKDIR /app
COPY server.ts control-routes.ts ./

USER node
EXPOSE 8800 9443
CMD ["node", "server.ts"]
