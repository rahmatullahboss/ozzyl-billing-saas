# Exact verified running image, same server/SQL/dependencies; paired web bundle only.
ARG BASE_IMAGE
FROM ${BASE_IMAGE}
USER root
RUN rm -rf /app/dist/web
COPY dist/web/ /app/dist/web/
USER node
