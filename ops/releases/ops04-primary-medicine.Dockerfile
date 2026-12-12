# Source-pinned current healthy GL05CB runtime plus private medicine evidence.
FROM ozzyl-billing:gl05cb-payment-evidence-20261212
USER root
COPY --chown=node:node dist/server/ /app/dist/server/
COPY --chown=node:node dist/web/ /app/dist/web/
COPY --chown=node:node sql/ /app/dist/sql/
ARG SOURCE_SHA=unspecified
LABEL org.opencontainers.image.revision="${SOURCE_SHA}" \
 org.ozzyl.ops04.primary-medicine-evidence="true" \
 org.ozzyl.ops04.pharmacy-activated="false"
USER node
