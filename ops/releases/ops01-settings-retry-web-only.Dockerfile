# Narrow UI-only fallback: exact live GL05AC server/dependency layers retained.
FROM ozzyl-billing:gl05ac-tracked-origin-2ddc8481-20261206
USER root
RUN rm -rf /app/dist/web
COPY dist/web/ /app/dist/web/
USER node
