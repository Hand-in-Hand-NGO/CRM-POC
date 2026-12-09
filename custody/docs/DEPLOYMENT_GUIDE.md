# دليل التشغيل على السيرفر (DEPLOYMENT_GUIDE)

> **مفيش أي حاجة اتنشرت على سيرفر حقيقي.** الدليل ده لما الإدارة توافق. كل خطوة اتجربت على بيئة اختبار (تفاصيل في QA_TEST_REPORT).

## المتطلبات

- سيرفر Linux (Ubuntu 24.04 LTS مثلًا)، 2 CPU، 4 GB RAM، 40 GB قرص (حسب حجم المرفقات).
- Docker Engine + Docker Compose v2.
- دومين داخلي أو خارجي (مثلًا `erp.handinhand-eg.com`) بيشاور على السيرفر، وشهادة TLS (Let's Encrypt أو شهادة الجمعية).
- جدار ناري: **80 و443 بس** مفتوحين (و22 لـ SSH من عناوين الإدارة بس). MySQL مالوش بورت منشور أصلًا.
- مكان للنسخ برّه السيرفر (شوف BACKUP_AND_RESTORE).

## الخطوات

```bash
# 1) الكود
sudo mkdir -p /opt/hih && sudo chown $USER /opt/hih && cd /opt/hih
git clone <repo> . && cd custody          # أو فك ملف الإصدار

# 2) الإعدادات (مفيش أسرار في .env)
cp deploy/.env.example deploy/.env && nano deploy/.env    # HIH_SERVER_NAME وغيره

# 3) الأسرار (بتتولّد عشوائي، 0700 للمجلد)
./deploy/make-secrets.sh
#    ← خد نسخة من deploy/secrets/app_key في مكان آمن برّه السيرفر

# 4) الشهادة
#    Let's Encrypt (certbot على السيرفر) ثم:
#    ln -s /etc/letsencrypt/live/<domain>/fullchain.pem deploy/certs/fullchain.pem  (أو HIH_CERTS_DIR)
#    التجديد: certbot renew --deploy-hook "docker compose -f /opt/hih/custody/deploy/docker-compose.yml exec web nginx -s reload"

# 5) البناء والتشغيل
docker compose -f deploy/docker-compose.yml --env-file deploy/.env up -d --build
docker compose -f deploy/docker-compose.yml --env-file deploy/.env ps        # db = healthy

# 6) أول مدير (بيسأل عن كلمة المرور)
docker compose -f deploy/docker-compose.yml --env-file deploy/.env exec app php tools/create-admin.php --username admin --name "مدير النظام"

# 7) فحص
docker compose -f deploy/docker-compose.yml --env-file deploy/.env exec app php tools/db-check.php
curl -sI https://<domain>/ | grep -i strict-transport

# 8) النسخ الاحتياطي (BACKUP_AND_RESTORE) — قبل إدخال أي بيانات حقيقية
```

لو البناء ورا بروكسي شركة بشهادة خاصة: `docker build --secret id=build_ca,src=ca.pem ...` (الشهادة مابتتحفظش في الصورة).

## النقل من التركيب القديم (SQLite)

1. خد نسخة من `data/custody.sqlite` و`attachments`.
2. شغّل الـ stack (الخطوات 1–5) من غير ما تعمل مدير.
3. انقل البيانات (حاوية التطبيق للقراءة بس، فالملف بيدخل بـ pipe على `/tmp`):
   ```bash
   C="docker compose -f deploy/docker-compose.yml --env-file deploy/.env"
   $C exec -T app sh -c 'cat > /tmp/old.sqlite' < /path/custody.sqlite
   $C exec -T app php tools/migrate-sqlite-to-mysql.php /tmp/old.sqlite
   $C exec -T app php tools/db-check.php
   $C exec -T app rm -f /tmp/old.sqlite
   ```
   (الأداة بترفض لو MySQL فيها بيانات تشغيل، وبتطبع تحذير لو فيه روابط مكسورة في البيانات القديمة، والقيد الأجنبي بتاعها بيتأجل لحد ما تتصلح.)
4. المرفقات: `tar -C /path/attachments -cf - . | $C exec -T app tar -C /var/lib/hih/attachments -xf -`
5. ادخل بحساب قديم واتأكد من عينة سندات ومرفقات.

## بيئة من غير Docker (Apache/Nginx + PHP-FPM على السيرفر)

ممكن، بنفس الإعدادات عبر متغيرات البيئة (`HIH_DB_*`, `HIH_DB_PASS_FILE`, `HIH_APP_KEY_FILE`, `HIH_ATTACHMENTS_PATH`, `HIH_SESSION_PATH`, `HIH_IMPORTS_PATH`) أو `config.local.php`:
- Apache: `.htaccess` الموجود قائمة سماح (index/api/print/sign بس) و404 لـ tools/tests/deploy/data/docs/.git.
- Nginx: انسخ `deploy/nginx/hih.conf.template` (غيّر `fastcgi_pass app:9000` لـ socket الـ PHP-FPM)، و`deploy/php/production.ini`.
- خلّي `data/` والمرفقات **برّه** مسار الموقع، والملفات ملك `root` للقراءة، والكتابة لمستخدم PHP في مجلدات البيانات بس.

## بعد التشغيل

- `SERVER_SECURITY_CHECKLIST.md` بند بند.
- شغّل الاختبارات الآلية على **نسخة اختبار** (مش الإنتاج — السكربت بيرفض لو القاعدة فيها مستخدمين):
  ```bash
  php tests/run.php --base https://<test-host> --yes-blank-test-db \
     --exec "docker compose -f deploy/docker-compose.yml --env-file deploy/.env exec -T app"
  ```
  (حدود Nginx للدخول لازم تتعلّى في بيئة الاختبار بس: `HIH_LOGIN_RATE=6000r/m HIH_API_RATE=1000r/s`.)
