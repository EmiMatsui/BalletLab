# Development image: serves the app with hot reload. A production image is
# deferred until v1.0, when the hosting choice is confirmed.
FROM node:26-slim
# Vite writes temporary files beside its config, so the non-root user owns /srv.
RUN mkdir /srv/app && chown node:node /srv/app
WORKDIR /srv/app
USER node
COPY --chown=node:node package.json package-lock.json ./
RUN npm ci
COPY --chown=node:node . .
RUN npm run pose-files
EXPOSE 5173
CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0"]
