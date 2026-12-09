# COM01 prospective package feature metadata only, not live access enforcement.
FROM ozzyl-billing:gl05bd-supplier-return-carrying-cost-20261209
USER root
COPY --chown=node:node dist/server/ /app/dist/server/
COPY --chown=node:node dist/web/ /app/dist/web/
COPY --chown=node:node sql/296_platform_subscription_package_feature_policy.sql /app/dist/sql/296_platform_subscription_package_feature_policy.sql
LABEL org.opencontainers.image.revision="51e50adad6875f0eff51c766c43684d6ab3c5045" \
 org.ozzyl.com01.package-feature-policy-prospective="true"
USER node
