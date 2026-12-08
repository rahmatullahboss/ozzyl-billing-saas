# GL05AZ: exact GL05AX Production parent + Owner-only readback.
# SQL287 is included only to replay the full canonical 274-migration manifest.
FROM ozzyl-billing:gl05ax-owner-ap-config-only-20261208
USER root
COPY --chown=node:node dist/server/ /app/dist/server/
COPY --chown=node:node dist/web/ /app/dist/web/
COPY --chown=node:node sql/287_gl_verified_original_purchase_ap_post_restricted.sql /app/dist/sql/287_gl_verified_original_purchase_ap_post_restricted.sql
COPY --chown=node:node sql/288_gl_grn_ap_journal_readback_readonly.sql /app/dist/sql/288_gl_grn_ap_journal_readback_readonly.sql
LABEL org.opencontainers.image.revision="aa9de9c9440a2ab4d54339f9122a4c04c9c6c2de" \
      org.ozzyl.gl05az.readonly="true" \
      org.ozzyl.gl05ay.restricted_engine="true" \
      org.ozzyl.gl05ax.config_only="true" \
      org.ozzyl.gl05au.readonly="true" \
      org.ozzyl.com02.cp79.readonly="true" \
      org.ozzyl.off01.g15-shop-optin="true" \
      org.ozzyl.inventory.g07-build="true" \
      org.ozzyl.inventory.g08-build="true"
USER node
