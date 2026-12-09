#!/bin/sh
# بيتشغّل مرة واحدة أول ما قاعدة البيانات تتعمل: مستخدم التطبيق بأقل صلاحيات لازمة
# (قراءة/كتابة + إنشاء/تعديل الجداول والفهارس والقيود للترقيات التلقائية). مفيش DROP ولا GRANT ولا FILE ولا SUPER.
set -eu
APP_PASS="$(cat "$HIH_DB_PASS_FILE")"
# مدخل صورة mysql بيقرا MYSQL_ROOT_PASSWORD_FILE ويحطه في MYSQL_ROOT_PASSWORD (وبيمسح متغير _FILE)
MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot <<SQL
CREATE USER IF NOT EXISTS '${HIH_DB_USER}'@'%' IDENTIFIED BY '${APP_PASS}';
GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, REFERENCES ON \`${MYSQL_DATABASE}\`.* TO '${HIH_DB_USER}'@'%';
FLUSH PRIVILEGES;
SQL
