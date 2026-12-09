# دليل الصيانة (MAINTENANCE_GUIDE)

## يوميًا (تلقائي)

| المهمة | إزاي تتأكد |
|---|---|
| النسخة الاحتياطية المشفّرة + النقل برّه السيرفر | `tail /var/log/hih-backup.log` آخر سطر «تمت»، والملف موجود على التخزين البعيد |

## أسبوعيًا

| المهمة | الأمر |
|---|---|
| اختبار استرجاع آخر نسخة | `deploy/backup/hih-restore-test.sh -i key.txt -f <آخر نسخة> --defaults admin.my.cnf` |
| فحص سلامة البيانات | `docker compose ... exec app php tools/db-check.php` |
| مراجعة محاولات الدخول الفاشلة | من «سجل العمليات» فلتر «محاولة دخول فاشلة»، أو `docker compose ... logs web \| grep ' 429 '` |
| المساحة | `df -h` و`docker system df` |

## شهريًا

| المهمة | التفاصيل |
|---|---|
| تحديث نظام التشغيل | `sudo apt update && sudo apt upgrade` (لو مش تلقائي) ثم إعادة تشغيل لو الـ kernel اتحدث |
| تحديث صور Docker | خد نسخة احتياطية ← `docker compose ... pull` ← `up -d --build` ← `db-check` ← دخول وتجربة |
| مراجعة الحسابات | الحسابات الموقوفة، الموظفين اللي تركوا (الحساب يتوقف)، الحسابات اللي ماحدش دخل بيها من 90 يوم |
| مراجعة الصلاحيات | مين معاه `user_save` / `user_impersonate` / `req_admin` / `*_all` — ولسه محتاجها؟ |
| التحقق بخطوتين | كل الحسابات الإدارية مفعّلة |

## كل 6 شهور / سنويًا

- تجربة كارثة كاملة على سيرفر اختبار (BACKUP_AND_RESTORE: «الاسترجاع الفعلي»).
- مراجعة إصدارات PHP / MySQL / Nginx مقابل مواعيد انتهاء الدعم (PHP 8.3: ديسمبر 2027، MySQL 8.4 LTS: 2032).
- مراجعة أمان (SECURITY_AUDIT_REPORT) واختبار اختراق لو السيستم على الإنترنت.
- تغيير `app_key`؟ **لا** إلا لو اتسرّب — تغييره بيبوّظ أسرار التحقق بخطوتين الحالية (المستخدمين لازم يعيدوا التفعيل).

## تحديث السيستم لإصدار جديد

```bash
cd /opt/hih/custody
sudo deploy/backup/hih-backup.sh                       # 1) نسخة فورية
git rev-parse HEAD > /tmp/hih-prev-version             # 2) سجّل الإصدار
git pull                                               # أو طبّق الـ patch: git apply custody-update-*.patch
docker compose -f deploy/docker-compose.yml --env-file deploy/.env up -d --build
docker compose -f deploy/docker-compose.yml --env-file deploy/.env exec app php tools/db-check.php
```
ترقية الجداول بتحصل لوحدها أول طلب (`install_schema` بقفل علشان مايتعملش مرتين). لو حاجة باظت: ROLLBACK_GUIDE.

## مشاكل شائعة

| العرض | السبب المحتمل | الحل |
|---|---|---|
| 500 في كل الصفحات | قاعدة البيانات واقفة أو كلمة المرور غلط | `docker compose ... ps`، `logs app` (مثلًا `Access denied`) |
| «تعذر إنشاء مجلد ملفات الاستيراد» | `HIH_IMPORTS_PATH` مش موجود/مش قابل للكتابة | volume `imports` في compose |
| 429 لموظفين كتير مع بعض | كلهم من نفس IP المكتب وحد Nginx للدخول | علّي `HIH_LOGIN_RATE` شوية (مثلًا `30r/m`) |
| «الحساب مقفول مؤقتًا» | 5 محاولات غلط | استنى 15 دقيقة، أو مدير يعيد تعيين كلمة المرور |
| مستخدم ضيّع موبايل التحقق | — | المستخدمين ← إعادة تعيين التحقق بخطوتين (متسجل) |
| «أعد المحاولة» (409) | تعارض مع حد بيعدّل نفس السجل في نفس اللحظة | يعيد المحاولة؛ لو بيتكرر كتير راجع السجلات |
| النسخة الاحتياطية فشلت | مساحة / التخزين البعيد / الصلاحيات | اقرا `/var/log/hih-backup.log` |
