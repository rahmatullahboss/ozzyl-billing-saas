# Keep exact live dependencies and SQL; rebuild server and web from reviewed source.
FROM ozzyl-billing:ops01-settings-retry-e6695827-20261206
USER root
RUN rm -rf /app/dist/server /app/dist/web
COPY dist/server/ /app/dist/server/
COPY dist/web/ /app/dist/web/
USER node
