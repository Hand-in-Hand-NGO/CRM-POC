#!/bin/sh
# بيولّد الأسرار مرة واحدة في deploy/secrets (صلاحية 600، ومستبعدة من git ومن الصورة).
# مبيكتبش فوق ملف موجود، علشان تغيير كلمة مرور قاعدة بيانات شغالة لازم يتعمل يدويًا.
set -eu
cd "$(dirname "$0")/secrets"
umask 077
for f in db_root_password db_password app_key; do
  if [ -s "$f" ]; then echo "موجود: $f (مش هيتغيّر)"; continue; fi
  openssl rand -base64 48 | tr -d '\n/+=' | cut -c1-48 > "$f"
  echo "اتعمل: $f"
done
# صلاحية القراءة لمستخدم الحاوية (Docker secrets بتتركّب بنفس صلاحية الملف)
chmod 0444 db_password app_key db_root_password
chmod 0700 .   # المجلد نفسه مقفول على root
echo "خلّي نسخة من مجلد secrets في مكان آمن برّه السيرفر (من غيرها مفيش فك تشفير للبيانات الحساسة)."
