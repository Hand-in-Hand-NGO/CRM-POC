# النسخ الاحتياطي والاسترجاع (BACKUP_AND_RESTORE)

## اللي لازم يتحفظ

| الحاجة | فين | بتتعمل لها نسخة إزاي |
|---|---|---|
| قاعدة البيانات MySQL | volume `db_data` | `hih-backup.sh` (mysqldump متسق `--single-transaction`) |
| المرفقات (الإقرارات الموقّعة، العقود، المستندات، فواتير الطلبات) | volume `attachments` (`/var/lib/hih/attachments`) | `hih-backup.sh` (tar) |
| الأسرار (`deploy/secrets/*`، خصوصًا `app_key`) | السيرفر | **يدوي مرة واحدة** في مكان آمن برّه السيرفر (من غير `app_key` أسرار التحقق بخطوتين ماتتفكش) |
| مفتاح فك النسخ (age identity) | **مش على السيرفر خالص** | نسختين: مدير كلمات مرور + USB/ورقة في خزنة |
| شهادة TLS | `deploy/certs` | بتتجدد من Let's Encrypt، مش لازم نسخة |
| الجلسات وملفات الاستيراد المؤقتة | volumes | مش لازم |

على تركيب SQLite القديم (من غير Docker): **`data/custody.sqlite` وفولدر `attachments`** هم كل البيانات — اتنسخهم قبل أي تحديث.

## الأدوات (في `deploy/backup/`)

| السكربت | بيعمل إيه |
|---|---|
| `hih-backup.sh` | تفريغ القاعدة + المرفقات + `manifest.txt` (بصمات sha256 وعدد الجداول والمرفقات) ← ملف واحد **مشفّر بـ age** بالمفتاح العام ← `.sha256` ← نسخة برّه السيرفر (rclone أو rsync) ← مسح النسخ المحلية الأقدم من `HIH_BACKUP_KEEP_DAYS` |
| `hih-restore.sh` | يتحقق من sha256 ← يفك بالمفتاح الخاص ← يتحقق من الـ manifest وسلامة الملفات ← (بـ `--yes` بس) يسترجع في قاعدة **فاضية** + المرفقات في مجلد **فاضي**. بيرفض يكتب فوق بيانات موجودة |
| `hih-restore-test.sh` | يسترجع آخر نسخة في قاعدة مؤقتة `hih_restore_test_*`، يشغّل `tools/db-check.php` عليها، يطبع عدد الصفوف والمستخدمين، وبعدين يمسحها |

## الإعداد (مرة واحدة)

```bash
# 1) على جهاز آمن (مش السيرفر): مفتاح age
age-keygen -o hih-backup-key.txt          # ده المفتاح الخاص: احفظه في مكانين آمنين
age-keygen -y hih-backup-key.txt          # المفتاح العام (age1...) ← انسخه للسيرفر

# 2) على السيرفر
sudo apt install age rsync                 # أو rclone لتخزين سحابي
sudo mkdir -p /etc/hih && sudo chmod 700 /etc/hih
echo "age1....." | sudo tee /etc/hih/backup-recipients.txt
sudo cp deploy/backup/hih-backup.conf.example /etc/hih/backup.conf && sudo chmod 600 /etc/hih/backup.conf
sudo nano /etc/hih/backup.conf             # المسارات + HIH_BACKUP_RCLONE_REMOTE أو HIH_BACKUP_RSYNC_TARGET

# 3) جرّب يدوي
sudo /opt/hih/custody/deploy/backup/hih-backup.sh

# 4) جدولة يومية (2:17 بالليل)
echo '17 2 * * * root /opt/hih/custody/deploy/backup/hih-backup.sh >> /var/log/hih-backup.log 2>&1' | sudo tee /etc/cron.d/hih-backup
```

- **برّه السيرفر**: لازم تختار واحد على الأقل: rclone (S3 / Backblaze / Google Drive بحساب خاص بالنسخ) أو rsync عبر SSH لجهاز تاني. الملف بيتبعت مشفّر، فمزوّد التخزين مايقدرش يقراه.
- **الاحتفاظ**: محليًا 14 يوم (قابل للتغيير). على التخزين البعيد اعمل سياسة احتفاظ (مثلًا يومي 30 يوم + شهري سنة) ويُفضّل خاصية «عدم الحذف/التعديل» (object lock) ضد فيروسات الفدية.
- **بين النسخ**: MySQL شغّال بـ binlog (14 يوم) — ممكن استرجاع لنقطة زمنية بين نسختين لو احتجنا (محتاج متخصص).
- **وضع host** (MySQL مش في Docker): `HIH_BACKUP_MODE=host` وملف `[client]` لمستخدم نسخ صلاحياته: `SELECT, SHOW VIEW, TRIGGER, LOCK TABLES, EVENT` على القاعدة + `SHOW_ROUTINE`.

## اختبار الاسترجاع (كل أسبوع — يُفضّل على جهاز غير السيرفر)

```bash
# ملف admin.my.cnf: [client] لمستخدم يقدر يعمل ويمسح hih_restore_test_* بس
#   CREATE USER 'hih_rtest'@'localhost' IDENTIFIED BY '...';
#   GRANT ALL ON `hih\_restore\_test\_%`.* TO 'hih_rtest'@'localhost';
deploy/backup/hih-restore-test.sh -i hih-backup-key.txt -f hih-YYYYmmdd-HHMMSS.tar.age --defaults admin.my.cnf
```
النجاح = «البيانات سليمة» + «اختبار الاسترجاع نجح». سجّل التاريخ والنتيجة.

## الاسترجاع الفعلي (كارثة)

```bash
cd /opt/hih/custody
docker compose -f deploy/docker-compose.yml --env-file deploy/.env down        # من غير -v لو الـ volumes لسه سليمة!
# لو السيرفر جديد أو الـ volumes بايظة:
docker compose -f deploy/docker-compose.yml --env-file deploy/.env up -d db app
docker compose -f deploy/docker-compose.yml --env-file deploy/.env stop web     # مفيش طلبات لحد ما الاسترجاع يخلص
deploy/backup/hih-restore.sh -i hih-backup-key.txt -f hih-....tar.age \
    --db hih_erp --compose deploy/docker-compose.yml --env-file deploy/.env --attachments docker --yes
docker compose -f deploy/docker-compose.yml --env-file deploy/.env exec app php tools/db-check.php
docker compose -f deploy/docker-compose.yml --env-file deploy/.env up -d web
```
لازم نفس `deploy/secrets/app_key` القديم (من النسخة الآمنة) علشان التحقق بخطوتين يفضل شغّال. الجلسات بتضيع فالكل بيعمل دخول تاني (طبيعي).

## اللي اتجرّب فعلًا (2026-12-09)

| التجربة | النتيجة |
|---|---|
| نسخة host-mode من MySQL 8.0 + rsync لمجلد «برّه السيرفر» | ✓ الملف مشفّر (`age-encryption.org/v1`، مش gzip) |
| `hih-restore-test.sh` عليها | ✓ 50/50 علاقة، البيانات سليمة |
| نسخة Docker-mode من MySQL 8.0 ثم 8.4 (بعد الاختبارات: 2058 أصل، 816 عهدة، 13 مرفق) واسترجاعها على MySQL تاني | ✓ |
| ملف متلاعب فيه (بايت واحد) | ✓ اترفض (sha256)، ومن غير ملف sha256 اترفض من age (authentication) |
| مفتاح غلط | ✓ اترفض |
| استرجاع فوق قاعدة فيها جداول | ✓ اترفض |
| اسم قاعدة فيه رموز (`x;drop`) | ✓ اترفض |
| **تجربة كارثة كاملة**: `down -v` (مسح القاعدة والمرفقات) ← استرجاع ← نفس الأعداد (36 مستخدم، 2058 أصل، 816 عهدة، 820 سند، 318 موظف) ← دخول بحساب موجود في النسخة بس ← `db-check` سليم | ✓ |
