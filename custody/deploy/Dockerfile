# syntax=docker/dockerfile:1
# HIH ERP — صورة التطبيق (PHP-FPM) وصورة الواجهة (Nginx) من نفس الملف
#   docker compose -f deploy/docker-compose.yml build
# الكود بيتنسخ جوه الصورة للقراءة بس؛ البيانات المتغيرة (المرفقات والجلسات) على volumes

# ---------- PHP-FPM
FROM php:8.3-fpm-alpine AS app
# لو البناء ورا بروكسي شركة بشهادة خاصة: docker build --secret id=build_ca,src=ca.pem ...
# الشهادة بتُستخدم وقت التثبيت بس ومش بتتحفظ في الصورة
RUN --mount=type=secret,id=build_ca,required=false \
    if [ -s /run/secrets/build_ca ]; then export SSL_CERT_FILE=/run/secrets/build_ca; fi \
 && apk add --no-cache libzip libpng libjpeg-turbo freetype icu-libs \
 && apk add --no-cache --virtual .build $PHPIZE_DEPS libzip-dev libpng-dev libjpeg-turbo-dev freetype-dev icu-dev \
 && docker-php-ext-configure gd --with-jpeg --with-freetype \
 && docker-php-ext-install -j"$(nproc)" pdo_mysql zip gd opcache intl \
 && apk del .build \
 && rm -rf /tmp/* /var/cache/apk/*
COPY deploy/php/production.ini /usr/local/etc/php/conf.d/zz-hih.ini
COPY deploy/php/www.conf /usr/local/etc/php-fpm.d/zz-hih.conf
WORKDIR /var/www/app
# الكود من غير البيانات والإعدادات المحلية والاختبارات (شوف .dockerignore)
COPY --chown=root:root . /var/www/app
RUN rm -rf /var/www/app/deploy/secrets /var/www/app/data \
 && mkdir -p /var/lib/hih/attachments /var/lib/hih/sessions /var/lib/hih/imports /var/www/app/data \
 && chown -R www-data:www-data /var/lib/hih /var/www/app/data \
 && chmod 0750 /var/lib/hih/attachments /var/lib/hih/sessions /var/lib/hih/imports
ENV HIH_DB_DRIVER=mysql \
    HIH_ATTACHMENTS_PATH=/var/lib/hih/attachments \
    HIH_SESSION_PATH=/var/lib/hih/sessions \
    HIH_IMPORTS_PATH=/var/lib/hih/imports \
    HIH_TRUST_PROXY=0
# العملية كلها بمستخدم عادي (مش root)
USER www-data
EXPOSE 9000
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD php-fpm -t >/dev/null 2>&1 || exit 1

# ---------- Nginx: الملفات الثابتة بس + تمرير صفحات PHP المسموحة للتطبيق
FROM nginx:1.30-alpine AS web
RUN rm -f /etc/nginx/conf.d/default.conf
COPY deploy/nginx/hih.conf.template /etc/nginx/templates/hih.conf.template
COPY deploy/nginx/security-headers.conf /etc/nginx/snippets/security-headers.conf
# Nginx بيقدّم الملفات الثابتة بس؛ صفحات PHP بتتنفذ في حاوية app (مفيش كود PHP هنا)
COPY assets /var/www/app/assets
EXPOSE 80 443
