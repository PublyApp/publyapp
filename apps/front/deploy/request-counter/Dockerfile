FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f

RUN apk add --no-cache openssl

WORKDIR /app
COPY server.ts control-routes.ts ./

USER node
EXPOSE 8800 9443
CMD ["node", "server.ts"]
