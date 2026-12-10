# GL05BK: Owner-only mapping readiness copy + updated local-QA-matched Web UI.
# No database schema changes, journal writer or external bank settlement grants.
FROM ozzyl-billing:gl05bj-supplier-ap-reconcile-20261210
USER root
COPY --chown=node:node dist/server/ /app/dist/server/
COPY --chown=node:node dist/web/ /app/dist/web/
ARG SOURCE_SHA=unspecified
LABEL org.opencontainers.image.revision="${SOURCE_SHA}" \
 org.ozzyl.gl05bk.owner-mapping-readiness="true" \
 org.ozzyl.gl05bk.financial-posting="false"
USER node
