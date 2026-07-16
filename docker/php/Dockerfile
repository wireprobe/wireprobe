# PHP + Composer image for the demo fixture app (spec §5.2: PHP runs ONLY in
# Docker — the host has no PHP; CI uses setup-php natively instead).
FROM php:8.3-cli

RUN apt-get update \
  && apt-get install -y --no-install-recommends git unzip \
  && rm -rf /var/lib/apt/lists/*

COPY --from=composer:2 /usr/bin/composer /usr/bin/composer

ENV COMPOSER_HOME=/tmp/composer \
    COMPOSER_CACHE_DIR=/tmp/composer/cache

WORKDIR /app
