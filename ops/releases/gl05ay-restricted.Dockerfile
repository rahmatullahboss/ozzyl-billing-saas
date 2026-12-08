# GL05AY: restricted migration-owner engine only, based on exact healthy GL05AX.
# No app server/web copy, no merchant writer, no new EXECUTE privilege.
FROM ozzyl-billing:gl05ax-owner-ap-config-only-20261208
USER root
COPY --chown=node:node dist/server/migrate.js /app/dist/server/migrate.js
COPY --chown=node:node sql/287_gl_verified_original_purchase_ap_post_restricted.sql /app/dist/sql/287_gl_verified_original_purchase_ap_post_restricted.sql
LABEL org.opencontainers.image.revision="3b24ea45f632804ac6b68f8ab115da409e698ba2" \
      org.ozzyl.gl05ay.restricted_engine="true" \
      org.ozzyl.gl05ax.config_only="true" \
      org.ozzyl.gl05au.readonly="true" \
      org.ozzyl.com02.cp79.readonly="true" \
      org.ozzyl.off01.g15-shop-optin="true" \
      org.ozzyl.inventory.g07-build="true" \
      org.ozzyl.inventory.g08-build="true"
USER node
