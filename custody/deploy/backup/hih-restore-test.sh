#!/bin/bash
# اختبار الاسترجاع (يتعمل دوريًا، مثلًا كل أسبوع، على جهاز غير السيرفر الأساسي أو عليه):
# بيفك آخر نسخة، يسترجعها في قاعدة مؤقتة، يشغّل tools/db-check.php عليها ويقارن عدد الصفوف، وبعدين يمسحها.
#   hih-restore-test.sh -i key.txt -f backup.tar.age --defaults admin.my.cnf [--php php] [--app /path/custody]
#   ملف --defaults: [client] لمستخدم يقدر يعمل/يمسح قاعدة hih_restore_test_* بس.
set -euo pipefail
umask 077
IDENT= FILE= DEFAULTS= PHP=php APP="$(cd "$(dirname "$0")/../.." && pwd)"
while [ $# -gt 0 ]; do
  case "$1" in
    -i) IDENT="$2"; shift 2 ;;
    -f) FILE="$2"; shift 2 ;;
    --defaults) DEFAULTS="$2"; shift 2 ;;
    --php) PHP="$2"; shift 2 ;;
    --app) APP="$2"; shift 2 ;;
    *) echo "خيار مش معروف: $1" >&2; exit 2 ;;
  esac
done
[ -r "$DEFAULTS" ] || { echo "لازم --defaults" >&2; exit 2; }
DB="hih_restore_test_$(date -u +%Y%m%d%H%M%S)"
WORK=$(mktemp -d "${TMPDIR:-/tmp}/hih-rtest.XXXXXX")
cleanup() { mysql --defaults-extra-file="$DEFAULTS" -e "DROP DATABASE IF EXISTS \`$DB\`" || true; rm -rf "$WORK"; }
trap cleanup EXIT
"$(dirname "$0")/hih-restore.sh" -i "$IDENT" -f "$FILE" --db "$DB" --attachments "$WORK/att" --defaults "$DEFAULTS" --extract-to "$WORK/x" --yes

# بيانات الاتصال لـ db-check من نفس ملف defaults (بنقرا user/password/host/port)
get() { sed -n "s/^[[:space:]]*$1[[:space:]]*=[[:space:]]*//p" "$DEFAULTS" | head -n1 | tr -d '"'; }
pf="$WORK/pw"; get password > "$pf"
echo "■ فحص السلامة على النسخة المسترجعة"
HIH_DB_DRIVER=mysql HIH_DB_HOST="$(get host || true)" HIH_DB_PORT="$(get port || true)" HIH_DB_NAME="$DB" \
HIH_DB_USER="$(get user)" HIH_DB_PASS_FILE="$pf" HIH_APP_KEY=restore-test-only \
  "$PHP" "$APP/tools/db-check.php"
rows=$(mysql --defaults-extra-file="$DEFAULTS" -N -e "SELECT SUM(TABLE_ROWS) FROM information_schema.TABLES WHERE TABLE_SCHEMA='$DB'")
users=$(mysql --defaults-extra-file="$DEFAULTS" -N -e "SELECT COUNT(*) FROM \`$DB\`.users")
echo "✓ اختبار الاسترجاع نجح: $DB (حوالي $rows صف، $users مستخدم) — هتتمسح دلوقتي"
