#!/bin/bash
# استرجاع نسخة مشفّرة. بيحتاج المفتاح الخاص (age identity) — اللي متخزن برّه السيرفر.
#   hih-restore.sh -i key.txt -f hih-YYYYmmdd-HHMMSS.tar.age --db TARGET_DB [--attachments DIR] [--yes]
#   على Docker Compose: ضيف --compose deploy/docker-compose.yml [--env-file deploy/.env] و --attachments docker
#   (وقّف خدمة web الأول: docker compose stop web ، علشان مفيش طلب يعمل جداول جديدة قبل الاسترجاع)
#   من غير --yes بيفك ويتحقق ويطلّع الملفات في مجلد مؤقت بس، ومش بيلمس قاعدة البيانات.
# قاعدة البيانات الهدف لازم تكون فاضية أو جديدة: الأفضل تسترجع في اسم جديد وتغيّر HIH_DB_NAME بعد التأكد.
set -euo pipefail
umask 077
IDENT= FILE= DB= ATT= YES=0 KEEP= COMPOSE= CENV=
DEFAULTS="${HIH_MYSQL_DEFAULTS:-}"
while [ $# -gt 0 ]; do
  case "$1" in
    -i) IDENT="$2"; shift 2 ;;
    -f) FILE="$2"; shift 2 ;;
    --db) DB="$2"; shift 2 ;;
    --attachments) ATT="$2"; shift 2 ;;
    --defaults) DEFAULTS="$2"; shift 2 ;;
    --extract-to) KEEP="$2"; shift 2 ;;
    --compose) COMPOSE="$2"; shift 2 ;;
    --env-file) CENV="$2"; shift 2 ;;
    --yes) YES=1; shift ;;
    *) echo "خيار مش معروف: $1" >&2; exit 2 ;;
  esac
done
die() { echo "خطأ: $*" >&2; exit 1; }
[ -r "$IDENT" ] && [ -r "$FILE" ] || die "لازم -i ملف المفتاح الخاص و -f ملف النسخة"
[[ "$DB" =~ ^[A-Za-z0-9_]{1,64}$ ]] || die "اسم قاعدة البيانات --db مش صالح"

if [ -r "$FILE.sha256" ]; then
  ( cd "$(dirname "$FILE")" && sha256sum -c --quiet "$(basename "$FILE").sha256" ) || die "البصمة sha256 مش مطابقة — الملف اتغيّر أو اتلف"
  echo "✓ البصمة sha256 مطابقة"
else
  echo "تنبيه: مفيش ملف $FILE.sha256 للتحقق"
fi
WORK=${KEEP:-$(mktemp -d "${TMPDIR:-/tmp}/hih-restore.XXXXXX")}
mkdir -p "$WORK"
[ -z "$KEEP" ] && trap 'rm -rf "$WORK"' EXIT
age -d -i "$IDENT" "$FILE" | tar -C "$WORK" -xf - manifest.txt db.sql.gz attachments.tar.gz
echo "✓ فك التشفير"
# shellcheck disable=SC1091
. "$WORK/manifest.txt"
[ "$(sha256sum "$WORK/db.sql.gz" | cut -d' ' -f1)" = "$db_sql_gz_sha256" ] || die "ملف قاعدة البيانات مش مطابق للـ manifest"
[ "$(sha256sum "$WORK/attachments.tar.gz" | cut -d' ' -f1)" = "$attachments_tar_gz_sha256" ] || die "ملف المرفقات مش مطابق للـ manifest"
gzip -t "$WORK/db.sql.gz" && gzip -t "$WORK/attachments.tar.gz"
echo "✓ الملفات سليمة — نسخة $created_utc من قاعدة $db_name ($tables جدول، $attachments_files مرفق)"

if [ "$YES" != 1 ]; then
  echo "(تجربة بس: ضيف --yes علشان يسترجع في قاعدة $DB)"; exit 0
fi
compose() { docker compose -f "$COMPOSE" ${CENV:+--env-file "$CENV"} "$@"; }
if [ -n "$COMPOSE" ]; then
  MYSQL=(compose exec -T db sh -c 'MYSQL_PWD="$(cat /run/secrets/db_root_password)" exec mysql -uroot "$@"' sh)
elif [ -n "$DEFAULTS" ]; then
  MYSQL=(mysql --defaults-extra-file="$DEFAULTS")
else
  MYSQL=(mysql)
fi
existing=$("${MYSQL[@]}" -N -e "SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA='$DB'")
[ "$existing" = 0 ] || die "قاعدة $DB فيها $existing جدول — استرجع في قاعدة فاضية (أو امسحها بنفسك بعد ما تتأكد إن عندك نسخة)"
"${MYSQL[@]}" -e "CREATE DATABASE IF NOT EXISTS \`$DB\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci"
# التفريغ معمول بـ --databases: نغيّر اسم القاعدة فيه للهدف
gzip -dc "$WORK/db.sql.gz" \
  | sed -E "s/^(CREATE DATABASE( \/\*!32312 IF NOT EXISTS\*\/)?|USE) \`$db_name\`/\1 \`$DB\`/" \
  | "${MYSQL[@]}" --default-character-set=utf8mb4 "$DB"
echo "✓ قاعدة البيانات اتسترجعت في $DB"
if [ "$ATT" = docker ]; then
  [ -n "$COMPOSE" ] || die "--attachments docker محتاج --compose"
  [ -z "$(compose exec -T app sh -c 'ls -A /var/lib/hih/attachments')" ] || die "مجلد المرفقات في الحاوية مش فاضي"
  compose exec -T app tar -C /var/lib/hih/attachments --strip-components=1 -xzf - < "$WORK/attachments.tar.gz"
  echo "✓ المرفقات اتسترجعت في volume الحاوية ($(compose exec -T app sh -c 'find /var/lib/hih/attachments -type f | wc -l') ملف)"
elif [ -n "$ATT" ]; then
  mkdir -p "$ATT"
  [ -z "$(ls -A "$ATT" 2>/dev/null)" ] || die "مجلد المرفقات $ATT مش فاضي"
  tar -C "$ATT" --strip-components=1 -xzf "$WORK/attachments.tar.gz"
  echo "✓ المرفقات اتسترجعت في $ATT ($(find "$ATT" -type f | wc -l) ملف)"
fi
