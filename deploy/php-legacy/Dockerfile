# MIG-07: the legacy PHP build (server/index.php) for the PARALLEL RUN on staging only (deploy/docker-compose.parallel.yml). Never built for production.
# It contains no application code: the compose file mounts the repository's `server/` folder read-only at /app, so what runs is exactly the frozen code (and the repo's
# .dockerignore, which keeps `server/` out of every other image, is not in the way). PDO MySQL is the only extension the build needs.
ARG PHP_VERSION=8.3
FROM php:${PHP_VERSION}-cli-alpine
RUN docker-php-ext-install pdo_mysql
WORKDIR /app
# nobody: the code is read-only and writes nothing (sessions and uploads do not exist in this build).
USER 65534:65534
EXPOSE 8081
CMD ["php", "-S", "0.0.0.0:8081", "-t", "/app"]
