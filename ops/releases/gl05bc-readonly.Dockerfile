# GL05BC: recorded-only supplier AP adjustment evidence. Never post a journal.
FROM ozzyl-billing:com01-manual-receipt-binding-20261208
USER root
COPY --chown=node:node dist/server/ /app/dist/server/
COPY --chown=node:node dist/web/ /app/dist/web/
COPY --chown=node:node sql/294_gl_grn_ap_adjustment_recorded_source_readonly.sql /app/dist/sql/294_gl_grn_ap_adjustment_recorded_source_readonly.sql
LABEL org.opencontainers.image.revision="04b948d5cf980aed418a49fdd2ac955f0b95cd33" \
      org.ozzyl.gl05bc.adjustment-readonly="true"
USER node
