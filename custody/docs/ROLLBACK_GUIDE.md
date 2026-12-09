# الرجوع لإصدار سابق (ROLLBACK_GUIDE)

## القاعدة الذهبية

**قبل أي تحديث: نسخة احتياطية فورية** (`hih-backup.sh`) + تسجيل الإصدار الحالي (`git rev-parse HEAD` و`SELECT v FROM meta WHERE k='schema_version'`).

الترقيات في قاعدة البيانات **للأمام بس** (`install_schema` بتضيف جداول/أعمدة/قيود، ومابتمسحش). يعني:
- الرجوع لكود أقدم **بنفس إصدار الجداول** = سهل (خطوة 1).
- الرجوع لكود أقدم من إصدار جداول أقل = الكود القديم ممكن يشتغل على الجداول الأحدث (أعمدة زيادة مابتضرّش غالبًا)، لكن **الآمن** هو استرجاع نسخة ما قبل التحديث (خطوة 2).

## 1) الرجوع بالكود بس (مفيش تغيير في الجداول)

```bash
cd /opt/hih/custody
git log --oneline -5
git checkout <الإصدار السابق>
docker compose -f deploy/docker-compose.yml --env-file deploy/.env up -d --build app web
docker compose -f deploy/docker-compose.yml --env-file deploy/.env exec app php tools/db-check.php
```
أو لو بتستخدم صور بأرقام إصدارات: `HIH_VERSION=<السابق>` في `.env` و`up -d` من غير `--build`.

## 2) الرجوع الكامل (الكود + البيانات لنقطة ما قبل التحديث)

بيضيّع أي بيانات اتدخلت بعد التحديث — لازم موافقة الإدارة وإعلان للمستخدمين.

```bash
git checkout <الإصدار السابق>
docker compose -f deploy/docker-compose.yml --env-file deploy/.env stop web app
# استرجاع في قاعدة جديدة، والتحويل ليها بعد التأكد (الأأمن):
deploy/backup/hih-restore.sh -i key.txt -f hih-<قبل التحديث>.tar.age --db hih_erp_rollback \
    --compose deploy/docker-compose.yml --env-file deploy/.env --yes
#   ← صلاحيات المستخدم hih_app على القاعدة الجديدة (مرة واحدة، root):
#     GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, REFERENCES ON hih_erp_rollback.* TO 'hih_app'@'%';
#   ← HIH_DB_NAME=hih_erp_rollback في deploy/.env
docker compose -f deploy/docker-compose.yml --env-file deploy/.env up -d --build
docker compose -f deploy/docker-compose.yml --env-file deploy/.env exec app php tools/db-check.php
```
القاعدة الأصلية بتفضل زي ما هي لحد ما تقرر تمسحها (بعد أسبوع مثلًا).

المرفقات: الملفات الجديدة اللي اترفعت بعد التحديث بتفضل موجودة ومش بتضر (مش مربوطة بسجلات). لو عايز نسخة مطابقة: استرجعها في volume جديد.

## 3) الرجوع من MySQL لـ SQLite

مش مدعوم كمسار رجوع عادي. لو ضروري: نسخة `custody.sqlite` القديمة (اللي اتعمل منها النقل) + الكود القديم على السيرفر القديم — مع العلم إن أي بيانات اتدخلت على MySQL مش هتكون فيها.

## بعد أي رجوع

- `db-check` سليم، دخول بحساب مدير، عينة سندات ومرفقات.
- سجّل في `docs/decisions.md` إيه حصل وليه.
