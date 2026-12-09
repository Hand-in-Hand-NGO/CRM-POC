# مصفوفة الصلاحيات (PERMISSIONS_MATRIX)

> المصدر: `PERMS` في `lib.php` (التعريف)، و`seed_job_titles()` (الوظائف الجاهزة)، وفحوص `need()`/`need_any()`/`can()` في كود السيرفر.
> **مفيش حد بيشوف كل حاجة بسبب نوعه**: صلاحيات المستخدم = اتحاد صلاحيات وظائفه + الصناديق المعلّم عليها. الفحص على السيرفر في كل طلب، والواجهة بتخفي اللي مش مسموح بس للراحة.
> اتأكدنا بالاختبار `04_permissions`: مستخدم من غير ولا صلاحية اترفض في **كل** الإجراءات غير العامة، ومصفوفة الصفحات، ومنع رفع الصلاحيات، وحدود «الدخول باسم مستخدم».

عدد الصلاحيات: **71** (20 صفحة + 51 إجراء).

## الصلاحيات والوظائف الجاهزة

| النظام | النوع | المفتاح | الوصف | موظف | مدير | IT | مسؤول عهد | أخصائي موارد بشرية | مسؤول المستخدمين | إجراءات API بتفحصها |
|---|---|---|---|---|---|---|---|---|---|---|
| الأصول | صفحة | `pg_dashboard` | لوحة المتابعة |  |  | ✓ | ✓ |  |  | `custody.list`, `dashboard`, `employees.get`, `employees.list`, `handovers.get`, `handovers.list`, `handovers.scan_file`, `items.list` … |
| الأصول | صفحة | `pg_assets` | الأصول |  | ✓ | ✓ | ✓ |  |  | `custody.list`, `employees.get`, `employees.list`, `handovers.get`, `handovers.list`, `handovers.scan_file`, `items.list`, `items.ref_options` … |
| الأصول | صفحة | `pg_mycustody` | عهدتي | ✓ | ✓ | ✓ |  |  |  | `maint.list`, `maint.review`, `maint.review_list`, `my.custody`, `my.maintenance_add`, `req.counts` |
| الأصول | صفحة | `pg_data` | استيراد وتصدير Excel |  |  |  | ✓ |  |  | `custody.list`, `employees.get`, `employees.list`, `handovers.get`, `handovers.list`, `handovers.scan_file`, `items.list`, `items.ref_options` … |
| الأصول | صفحة | `pg_types` | إعدادات الأصناف |  |  |  |  |  |  | `types.delete`, `types.list`, `types.reorder`, `types.save` |
| الأصول | إجراء | `assets_all` | مشاهدة كل الأصول (بدونها: أصوله وأصول فريقه) |  |  | ✓ | ✓ |  |  |  |
| الأصول | إجراء | `item_add` | إضافة أصل |  |  | ✓ | ✓ |  |  | `custody.list`, `employees.get`, `employees.list`, `handovers.get`, `handovers.list`, `handovers.scan_file`, `items.list`, `items.ref_options` … |
| الأصول | إجراء | `item_edit` | تعديل أصل |  |  | ✓ | ✓ |  |  | `custody.list`, `employees.get`, `employees.list`, `handovers.get`, `handovers.list`, `handovers.scan_file`, `items.list`, `items.ref_options` … |
| الأصول | إجراء | `item_delete` | حذف أصل |  |  |  |  |  |  | `items.delete` |
| الأصول | إجراء | `handover` | تسليم عهدة |  |  | ✓ | ✓ |  |  | `custody.assign`, `custody.list`, `employees.get`, `employees.list`, `handovers.get`, `handovers.list`, `handovers.scan_file`, `items.list` … |
| الأصول | إجراء | `ret` | ارتجاع عهدة |  |  | ✓ | ✓ |  |  | `custody.list`, `custody.return`, `employees.get`, `employees.list`, `handovers.get`, `handovers.list`, `handovers.scan_file`, `items.list` … |
| الأصول | إجراء | `transfer` | نقل عهدة لموظف آخر |  |  | ✓ | ✓ |  |  | `custody.list`, `custody.transfer`, `employees.get`, `employees.list`, `handovers.get`, `handovers.list`, `handovers.scan_file`, `items.list` … |
| الأصول | إجراء | `ack_upload` | رفع الإقرار الموقّع |  |  | ✓ | ✓ |  |  | `handovers.paper_upload` |
| الأصول | إجراء | `item_status` | تغيير الحالة (هالك / مفقود) |  |  | ✓ | ✓ |  |  | `items.set_status` |
| الأصول | إجراء | `item_restore` | إرجاع المفقود للمخزن |  |  |  |  |  |  | `items.restore`, `items.set_status` |
| الأصول | إجراء | `maint_request` | طلب صيانة (من عهدتي) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | `my.custody`, `my.maintenance_add` |
| الأصول | إجراء | `excel_export` | تصدير Excel |  |  | ✓ | ✓ |  |  | `export` |
| الأصول | إجراء | `excel_import` | استيراد Excel |  |  |  | ✓ |  |  |  |
| الأصول | إجراء | `excel_update` | تحديث البيانات الموجودة بالجملة من Excel |  |  |  |  |  |  |  |
| الطلبات | صفحة | `pg_req_mine` | طلباتي (تقديم طلباته ومتابعتها) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | `maint.list`, `maint.review`, `maint.review_list`, `my.custody`, `pr.action`, `pr.file`, `pr.get`, `pr.list` … |
| الطلبات | صفحة | `pg_req_team` | طلبات الفريق (للمدير) |  | ✓ |  |  |  |  | `items.get`, `maint.list`, `maint.review`, `maint.review_list`, `my.custody`, `pr.action`, `pr.file`, `pr.get` … |
| الطلبات | صفحة | `pg_req_committee` | اللجنة |  |  |  |  |  |  | `items.get`, `maint.list`, `maint.review`, `maint.review_list`, `my.custody`, `pr.action`, `pr.file`, `pr.get` … |
| الطلبات | صفحة | `pg_req_exec` | التنفيذ |  |  | ✓ |  |  |  | `items.get`, `maint.list`, `maint.review`, `maint.review_list`, `maint.update`, `my.custody`, `pr.action`, `pr.file` … |
| الطلبات | صفحة | `pg_finsettings` | إعدادات الطلبات |  |  |  |  |  |  | `fin.settings`, `fin.settings_save` |
| الطلبات | صفحة | `pg_findata` | استيراد وتصدير Excel |  |  |  |  |  |  |  |
| الطلبات | إجراء | `pr_add` | تقديم طلب شراء | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |  |
| الطلبات | إجراء | `ec_add` | تقديم استرداد مصروفات | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |  |
| الطلبات | إجراء | `pr_attach` | إرفاق فواتير وملفات بطلبه | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | `pr.attach`, `pr.file_delete`, `pr.list`, `req.counts` |
| الطلبات | إجراء | `pr_cancel` | إلغاء طلبه قبل موافقة المدير (ومن ليس له مدير: قبل قرار اللجنة) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | `maint.list`, `maint.review`, `maint.review_list`, `my.custody`, `pr.list`, `req.counts` |
| الطلبات | إجراء | `pr_print` | طباعة الطلب للتوقيع | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |  |
| الطلبات | إجراء | `exec_maint` | التنفيذ: تبويب الصيانة (طلبات الصيانة المسندة إليه) |  |  | ✓ |  |  |  | `items.get`, `maint.list`, `maint.review`, `maint.review_list`, `maint.update`, `my.custody`, `req.counts` |
| الطلبات | إجراء | `maint_all` | التنفيذ: كل طلبات الصيانة المعتمدة (فريق الـ IT) |  |  | ✓ |  |  |  | `custody.list`, `employees.get`, `employees.list`, `handovers.get`, `handovers.list`, `handovers.scan_file`, `items.get`, `items.list` … |
| الطلبات | إجراء | `maint_handle` | الرد على طلب الصيانة وإنهاؤه |  |  | ✓ |  |  |  | `maint.list`, `maint.review`, `maint.review_list`, `maint.update`, `my.custody`, `pr.save`, `req.counts` |
| الطلبات | إجراء | `exec_purchase` | التنفيذ: تبويب طلبات الشراء |  |  |  |  |  |  |  |
| الطلبات | إجراء | `exec_expense` | التنفيذ: تبويب استرداد المصروفات |  |  |  |  |  |  |  |
| الطلبات | إجراء | `fin_approve` | موافقة / رفض كمدير مباشر |  | ✓ |  |  |  |  | `auth.me`, `maint.list`, `maint.review`, `maint.review_list`, `my.custody`, `pr.list`, `req.counts` |
| الطلبات | إجراء | `fin_decide` | قرار اللجنة: موافقة أو رفض وإسناد لمنفّذ (لأعضاء اللجنة في إعدادات الطلبات) |  |  |  |  |  |  | `auth.me` |
| الطلبات | إجراء | `fin_execute` | تم التنفيذ للطلبات المسندة إليه (للمنفذين في إعدادات الطلبات) |  |  |  |  |  |  | `auth.me`, `maint.list`, `maint.review`, `maint.review_list`, `maint.update`, `my.custody`, `pr.attach`, `pr.file_delete` … |
| الطلبات | إجراء | `fin_all` | مشاهدة كل الطلبات |  |  |  |  |  |  | `auth.me`, `items.get`, `pr.list` |
| الطلبات | إجراء | `req_admin` | التصرف في أي طلب وأي مرحلة (بدل المدير واللجنة والمنفّذ) |  |  |  |  |  |  | `auth.me`, `items.get`, `maint.list`, `maint.review`, `maint.review_list`, `my.custody`, `pr.attach`, `pr.file_delete` … |
| الطلبات | إجراء | `fin_xl_export` | تصدير بيانات Excel (نسخة كاملة) |  |  |  |  |  |  |  |
| الطلبات | إجراء | `fin_xl_import` | استيراد Excel (إضافة الجديد) |  |  |  |  |  |  |  |
| HR | صفحة | `pg_hrorg` | الهيكل التنظيمي |  | ✓ |  |  | ✓ |  | `employees.list`, `export`, `hr.link_alerts`, `hr.org`, `hr.profile`, `items.get` |
| HR | صفحة | `pg_hrhire` | تعيين موظف |  |  |  |  | ✓ |  | `export`, `hr.org`, `hr.profile` |
| HR | صفحة | `pg_hrpositions` | الوظائف جاري التعيين |  |  |  |  | ✓ |  | `export`, `hr.org`, `hr.profile` |
| HR | صفحة | `pg_hrleave` | إنهاء الخدمة |  |  |  |  | ✓ |  | `export`, `hr.org`, `hr.profile` |
| HR | صفحة | `pg_hrsetup` | إعدادات الـ HR |  |  |  |  | ✓ |  | `export`, `hr.org`, `hr.profile` |
| HR | صفحة | `pg_hrdata` | استيراد وتصدير Excel |  |  |  |  |  |  |  |
| HR | إجراء | `hr_all` | مشاهدة كل الموظفين (بدونها: فريقه) |  |  |  |  | ✓ |  | `hr.org` |
| HR | إجراء | `hr_structure` | تعديل الهيكل والإدارات |  |  |  |  |  |  | `hr.dept_delete`, `hr.dept_save` |
| HR | إجراء | `hr_place` | تسكين الموظفين وتعديل بياناتهم |  |  |  |  | ✓ |  | `employees.delete`, `employees.save`, `hr.link_user`, `hr.place`, `hr.user_options` |
| HR | إجراء | `hr_hire` | تعيين موظف |  |  |  |  | ✓ |  | `hr.hire`, `hr.user_options` |
| HR | إجراء | `hr_position` | إضافة وظيفة شاغرة |  |  |  |  | ✓ |  | `hr.position_delete`, `hr.position_save` |
| HR | إجراء | `hr_leave` | إنهاء الخدمة وإخلاء الطرف |  |  |  |  | ✓ |  | `hr.certify`, `hr.leave_cancel`, `hr.leave_start`, `hr.offboard_check`, `hr.reasons_save` |
| HR | إجراء | `hr_docs` | العقود والأوراق |  |  |  |  | ✓ |  | `hr.contract_delete`, `hr.contract_save`, `hr.doc_delete`, `hr.doc_upload`, `hr.file`, `hr.profile` |
| HR | إجراء | `hr_export` | تصدير Excel |  |  |  |  | ✓ |  | `export` |
| HR | إجراء | `hr_xl_export` | تصدير بيانات Excel (نسخة كاملة) |  |  |  |  |  |  |  |
| HR | إجراء | `hr_xl_import` | استيراد Excel (إضافة الجديد) |  |  |  |  |  |  |  |
| HR | إجراء | `hr_xl_update` | تحديث البيانات الموجودة بالجملة من Excel |  |  |  |  |  |  |  |
| HR | إجراء | `hr_salary` | المرتبات والتأمينات |  |  |  |  |  |  | `export`, `hr.hire`, `hr.org`, `hr.place`, `hr.profile` |
| HR | إجراء | `hr_settings` | نسب التأمينات |  |  |  |  |  |  | `hr.rates_save` |
| HR | إجراء | `hr_link_alerts` | تنبيه الحسابات غير المربوطة (المديرون والموظفون الذين تتوقف طلباتهم) |  |  |  |  |  |  | `hr.link_alerts` |
| HR | إجراء | `hr_team_lead` | تحديد التيم ليدر وفريقه (للعرض في الشجرة فقط) |  |  |  |  | ✓ |  | `hr.place` |
| المستخدمين | صفحة | `pg_users` | المستخدمين |  |  |  |  |  | ✓ | `export`, `titles.list`, `users.list` |
| المستخدمين | صفحة | `pg_titles` | الوظائف والصلاحيات |  |  |  |  |  | ✓ | `titles.list` |
| المستخدمين | صفحة | `pg_log` | سجل العمليات |  |  |  |  |  | ✓ | `log.list` |
| المستخدمين | إجراء | `user_save` | إضافة وتعديل مستخدم |  |  |  |  |  | ✓ | `hr.user_options`, `users.employee_options`, `users.mfa_reset`, `users.save` |
| المستخدمين | إجراء | `user_active` | تفعيل وإيقاف مستخدم |  |  |  |  |  | ✓ | `users.set_active` |
| المستخدمين | إجراء | `user_delete` | حذف مستخدم |  |  |  |  |  | ✓ | `users.delete` |
| المستخدمين | إجراء | `title_save` | إضافة وتعديل وظيفة |  |  |  |  |  | ✓ | `titles.delete`, `titles.save` |
| المستخدمين | إجراء | `user_impersonate` | الدخول باسم مستخدم آخر |  |  |  |  |  |  | `auth.impersonate` |

## قواعد عامة

- **صلاحيات أساسية** (`BASIC_PERMS` في `api.php`) لأي حساب مربوط بموظف: عهدتي، طلب صيانة، طلباتي، تقديم طلب شراء/استرداد، المرفقات، الإلغاء، الطباعة.
- **حدود البيانات**: من غير `assets_all` / `hr_all` / `fin_all` المستخدم بيشوف بياناته وبيانات فريقه بس (حسب شجرة الإدارات)، والفحص في الاستعلام نفسه على السيرفر.
- **فلوس الـ HR**: `hr_salary` و`hr_settings` بيختفوا تمامًا لو `hr_money = false` (الافتراضي) — السيرفر مابيبعتش أي مبلغ.
- **منع رفع الصلاحيات**: مستخدم معاه `user_save` مايقدرش يدّي صلاحية مش معاه، ولا يعدّل حساب صلاحياته أوسع منه.
- **الدخول باسم مستخدم** (`user_impersonate`): بس لحساب صلاحياته جزء من صلاحيات اللي بيدخل، ومتسجل في السجل، وفيه رجوع.
- **التحقق بخطوتين الإلزامي**: `mfa_required_perms` في الإعدادات (فاضي حاليًا = اختياري للكل). **توصية**: `user_save`, `title_save`, `user_impersonate`, `req_admin` — محتاج قرار.
