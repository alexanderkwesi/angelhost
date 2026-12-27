FROM node:22-bookworm-slim
ENV NODE_ENV=production
# A current Docker CLI (the distro package is too old for new Docker engines).
COPY --from=docker:cli /usr/local/bin/docker /usr/local/bin/docker
COPY --from=docker:cli /usr/local/libexec/docker/cli-plugins/docker-buildx /usr/local/libexec/docker/cli-plugins/docker-buildx
WORKDIR /srv/angel
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY package*.json ./
RUN npm install --omit=dev
COPY src ./src
RUN mkdir -p /srv/angel/storage /srv/angel/repositories /srv/angel/deployments /srv/angel/sqlite_databases
EXPOSE 8000 8100
CMD ["node","src/server.js"]
