#!/bin/bash
# نسخة احتياطية مشفّرة: قاعدة البيانات (mysqldump متسق) + المرفقات → ملف واحد مشفّر بـ age + sha256
#   hih-backup.sh [-c /etc/hih/backup.conf]
# cron (يوميًا 2:17 بالليل):  17 2 * * * root /opt/hih/custody/deploy/backup/hih-backup.sh >> /var/log/hih-backup.log 2>&1
set -euo pipefail
umask 077
CONF=/etc/hih/backup.conf
[ "${1:-}" = "-c" ] && CONF="$2"
# shellcheck disable=SC1090
[ -r "$CONF" ] && . "$CONF"

: "${HIH_BACKUP_MODE:=docker}" "${HIH_BACKUP_DIR:=/var/backups/hih}" "${HIH_BACKUP_KEEP_DAYS:=14}" "${HIH_DB_NAME:=hih_erp}"
die() { echo "[$(date -u +%FT%TZ)] خطأ: $*" >&2; exit 1; }
log() { echo "[$(date -u +%FT%TZ)] $*"; }
command -v age >/dev/null || die "age مش متثبت (apt install age)"
[ -s "${HIH_BACKUP_AGE_RECIPIENTS_FILE:-}" ] || die "ملف المفاتيح العامة HIH_BACKUP_AGE_RECIPIENTS_FILE مش موجود"

compose() { docker compose -f "$HIH_COMPOSE_FILE" ${HIH_COMPOSE_ENV:+--env-file "$HIH_COMPOSE_ENV"} "$@"; }

STAMP=$(date -u +%Y%m%d-%H%M%S)
WORK=$(mktemp -d "${TMPDIR:-/tmp}/hih-backup.XXXXXX")
trap 'rm -rf "$WORK"' EXIT
mkdir -p "$HIH_BACKUP_DIR"

DUMP_OPTS=(--single-transaction --quick --routines --triggers --events --hex-blob --no-tablespaces
           --default-character-set=utf8mb4 --set-gtid-purged=OFF --databases)
log "تفريغ قاعدة البيانات $HIH_DB_NAME ($HIH_BACKUP_MODE)"
if [ "$HIH_BACKUP_MODE" = docker ]; then
  compose exec -T db sh -c 'MYSQL_PWD="$(cat /run/secrets/db_root_password)" exec mysqldump -uroot "$@"' sh \
    "${DUMP_OPTS[@]}" "$HIH_DB_NAME" | gzip -9 > "$WORK/db.sql.gz"
  compose exec -T app tar -C /var/lib/hih -cf - attachments | gzip -6 > "$WORK/attachments.tar.gz"
else
  mysqldump --defaults-extra-file="$HIH_MYSQL_DEFAULTS" "${DUMP_OPTS[@]}" "$HIH_DB_NAME" | gzip -9 > "$WORK/db.sql.gz"
  tar -C "$(dirname "$HIH_ATTACHMENTS_DIR")" -cf - "$(basename "$HIH_ATTACHMENTS_DIR")" | gzip -6 > "$WORK/attachments.tar.gz"
fi
# التفريغ لازم يكون كامل (mysqldump بيكتب سطر Dump completed في الآخر)
gzip -dc "$WORK/db.sql.gz" | tail -n 1 | grep -q 'Dump completed' || die "تفريغ قاعدة البيانات ناقص"

{
  echo "created_utc=$STAMP"
  echo "db_name=$HIH_DB_NAME"
  echo "mode=$HIH_BACKUP_MODE"
  echo "db_sql_gz_sha256=$(sha256sum "$WORK/db.sql.gz" | cut -d' ' -f1)"
  echo "attachments_tar_gz_sha256=$(sha256sum "$WORK/attachments.tar.gz" | cut -d' ' -f1)"
  echo "attachments_files=$(gzip -dc "$WORK/attachments.tar.gz" | tar -tf - | grep -vc '/$' || true)"
  echo "tables=$(gzip -dc "$WORK/db.sql.gz" | grep -c '^CREATE TABLE' || true)"
} > "$WORK/manifest.txt"

OUT="$HIH_BACKUP_DIR/hih-$STAMP.tar.age"
tar -C "$WORK" -cf - manifest.txt db.sql.gz attachments.tar.gz | age -R "$HIH_BACKUP_AGE_RECIPIENTS_FILE" -o "$OUT.part"
mv "$OUT.part" "$OUT"
( cd "$HIH_BACKUP_DIR" && sha256sum "$(basename "$OUT")" > "$(basename "$OUT").sha256" )
log "اتعملت: $OUT ($(du -h "$OUT" | cut -f1))"

# نسخة برّه السيرفر
if [ -n "${HIH_BACKUP_RCLONE_REMOTE:-}" ]; then
  rclone copy "$OUT" "$HIH_BACKUP_RCLONE_REMOTE" && rclone copy "$OUT.sha256" "$HIH_BACKUP_RCLONE_REMOTE" || die "فشل الرفع بـ rclone"
  log "اترفعت على $HIH_BACKUP_RCLONE_REMOTE"
fi
if [ -n "${HIH_BACKUP_RSYNC_TARGET:-}" ]; then
  rsync -a "$OUT" "$OUT.sha256" "$HIH_BACKUP_RSYNC_TARGET" || die "فشل النسخ بـ rsync"
  log "اتنسخت على $HIH_BACKUP_RSYNC_TARGET"
fi
[ -z "${HIH_BACKUP_RCLONE_REMOTE:-}${HIH_BACKUP_RSYNC_TARGET:-}" ] && log "تنبيه: مفيش نسخة برّه السيرفر (HIH_BACKUP_RCLONE_REMOTE / HIH_BACKUP_RSYNC_TARGET)"

# حذف النسخ المحلية الأقدم من المدة المحددة (النسخ البعيدة ليها سياسة احتفاظ عند مزوّد التخزين)
find "$HIH_BACKUP_DIR" -maxdepth 1 -name 'hih-*.tar.age*' -mtime +"$HIH_BACKUP_KEEP_DAYS" -print -delete
log "تمت"
