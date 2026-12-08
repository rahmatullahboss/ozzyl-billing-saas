# GL05BA original GRN/AP source digest: current exact COM01 SQL290 production parent.
# App + migrator carry canonical 277-file manifest. SQL291 READ ONLY only.
FROM ozzyl-billing:com01-renewal-evidence-20261208
USER root
COPY --chown=node:node dist/server/ /app/dist/server/
COPY --chown=node:node dist/web/ /app/dist/web/
COPY --chown=node:node sql/291_gl_recompute_original_grn_ap_source_digest_readonly.sql /app/dist/sql/291_gl_recompute_original_grn_ap_source_digest_readonly.sql
LABEL org.opencontainers.image.revision="5015ed4bb44f4d86de84f63247e3879c9908529d" \
      org.ozzyl.gl05ba.source-digest-readonly="true"
USER node
