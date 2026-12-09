# توثيق الـ API (API_DOCUMENTATION)

نقطة واحدة: `api.php?action=<الإجراء>`، والرد دايمًا JSON: `{"ok": true, "data": ...}` أو `{"ok": false, "error": "رسالة بالعربي"}`.

## القواعد المشتركة

- **الجلسة**: كوكي `custody_sid` (`HttpOnly`, `Secure` على HTTPS, `SameSite=Lax`). مدة الخمول `session_minutes` والحد الأقصى `session_absolute_hours`، وتغيير المعرّف كل `session_regen_minutes`.
- **CSRF**: كل طلب `POST` لازم فيه هيدر `X-CSRF-Token` بقيمة `csrf` من `auth.me`، وإلا `419`.
- **الطريقة**: إجراءات القراءة `GET` بس، والباقي `POST` بس (غير كده `405`). جسم الـ POST JSON، ورفع الملفات `multipart/form-data`.
- **المعاملات**: كل `POST` (غير الدخول) جوه معاملة قاعدة بيانات واحدة: يا كله يتحفظ يا ولا حاجة. التعارض في التزامن بيرجع `409` برسالة «أعد المحاولة».
- **كلمة مرور مؤقتة / تحقق بخطوتين إلزامي**: لحد ما يتعملوا، أي إجراء غير تغيير كلمة المرور وإعداد التحقق بيرجع `403`.
- **الأخطاء**: `400` بيانات غلط، `401` مش مسجّل دخول، `403` مفيش صلاحية، `404` مش موجود، `405` طريقة غلط، `409` تعارض/بيانات مرتبطة/مكرر، `413` حجم كبير، `419` CSRF، `423` الحساب مقفول مؤقتًا، `429` محاولات كتير (Nginx)، `500` خطأ داخلي (من غير تفاصيل للمستخدم، والتفاصيل في سجل PHP).
- **الصلاحية** في الجدول من فحوص `need()`/`need_any()` في الكود (استخراج آلي، الأساس هو الكود نفسه). `(عرض الفريق)` = بيانات فريقه بس من غير صلاحية «الكل».

## مثال

```bash
# 1) جلسة + توكن
curl -c j -b j https://erp.example.org/api.php?action=auth.me
# 2) دخول
curl -c j -b j -H "X-CSRF-Token: <csrf>" -H "Content-Type: application/json" \
     -d '{"username":"...","password":"..."}' "https://erp.example.org/api.php?action=auth.login"
# 3) قراءة
curl -b j "https://erp.example.org/api.php?action=items.list&type=laptop"
```

## الإجراءات (93)

| الإجراء | الطريقة | الصلاحية المطلوبة |
|---|---|---|
| `auth.me` | GET | عام (بيرجع المستخدم والتوكن) — ويتغيّر الناتج بـ: fin_all، fin_approve، fin_decide، fin_execute، req_admin |
| `auth.session` | GET | عام |
| `auth.login` | POST | عام (حد محاولات + قفل) |
| `auth.mfa` | POST | عام بعد خطوة كلمة المرور |
| `auth.mfa_setup` | POST | login |
| `auth.mfa_enable` | POST | login |
| `auth.mfa_disable` | POST | login |
| `auth.logout` | POST | عام |
| `auth.impersonate` | POST | user_impersonate |
| `auth.stop_impersonation` | POST | جلسة دخول باسم مستخدم |
| `auth.change_password` | POST | login |
| `dashboard` | GET | pg_dashboard |
| `lookups` | GET | (عرض الفريق)، أي من: ASSETS_READ |
| `employees.list` | GET | أي من: array_merge(ASSETS_READ, [pg_hrorg]) |
| `employees.get` | GET | (عرض الفريق)، أي من: ASSETS_READ |
| `employees.save` | POST | hr_place |
| `employees.delete` | POST | hr_place |
| `items.list` | GET | (عرض الفريق)، أي من: ASSETS_READ |
| `items.get` | GET | login — ويتغيّر الناتج بـ: exec_maint، fin_all، maint_all، pg_hrorg، pg_req_committee، pg_req_exec، pg_req_team، req_admin |
| `items.save` | POST | فحص داخلي (حسب النوع/الملكية/الرؤية) |
| `items.ref_options` | GET | (عرض الفريق)، أي من: ASSETS_READ |
| `items.status_counts` | GET | (عرض الفريق)، أي من: ASSETS_READ |
| `items.set_status` | POST | item_status — ويتغيّر الناتج بـ: item_restore |
| `items.restore` | POST | item_restore |
| `items.delete` | POST | item_delete |
| `custody.list` | GET | (عرض الفريق)، أي من: ASSETS_READ |
| `custody.assign` | POST | handover |
| `custody.return` | POST | ret |
| `custody.transfer` | POST | transfer |
| `handovers.list` | GET | (عرض الفريق)، أي من: ASSETS_READ |
| `handovers.paper_upload` | POST | ack_upload |
| `handovers.scan_file` | GET | (عرض الفريق)، أي من: ASSETS_READ |
| `sync.version` | GET | login |
| `handovers.get` | GET | (عرض الفريق)، أي من: ASSETS_READ |
| `users.list` | GET | pg_users |
| `titles.list` | GET | أي من: [pg_titles, pg_users] |
| `titles.save` | POST | title_save |
| `titles.delete` | POST | title_save |
| `users.set_active` | POST | user_active |
| `users.delete` | POST | user_delete |
| `users.employee_options` | GET | user_save |
| `users.save` | POST | user_save |
| `users.mfa_reset` | POST | user_save |
| `hr.org` | GET | أي من: HR_PAGES — ويتغيّر الناتج بـ: hr_all، hr_salary |
| `hr.link_alerts` | GET | hr_link_alerts، pg_hrorg |
| `hr.dept_save` | POST | hr_structure |
| `hr.dept_delete` | POST | hr_structure |
| `hr.place` | POST | hr_place، hr_salary، hr_team_lead |
| `hr.rates_save` | POST | hr_settings |
| `hr.hire` | POST | hr_hire، hr_salary |
| `hr.reasons_save` | POST | hr_leave |
| `hr.position_save` | POST | hr_position |
| `hr.position_delete` | POST | hr_position |
| `hr.leave_start` | POST | hr_leave |
| `hr.leave_cancel` | POST | hr_leave |
| `hr.offboard_check` | POST | hr_leave |
| `hr.certify` | POST | hr_leave |
| `hr.profile` | GET | أي من: HR_PAGES — ويتغيّر الناتج بـ: hr_docs، hr_salary |
| `hr.user_options` | GET | أي من: [hr_place, hr_hire, user_save] |
| `hr.link_user` | POST | hr_place |
| `hr.contract_save` | POST | hr_docs |
| `hr.contract_delete` | POST | hr_docs |
| `hr.doc_upload` | POST | hr_docs |
| `hr.doc_delete` | POST | hr_docs |
| `hr.file` | GET | hr_docs |
| `my.custody` | GET | أي من: [pg_mycustody, maint_request] — ويتغيّر الناتج بـ: exec_maint، fin_approve، fin_execute، maint_handle، pg_mycustody، pg_req_committee، pg_req_exec، pg_req_mine، pg_req_team، pr_cancel، req_admin |
| `my.maintenance_add` | POST | maint_request، أي من: [pg_mycustody, maint_request] |
| `maint.list` | GET | exec_maint، pg_req_exec — ويتغيّر الناتج بـ: exec_maint، fin_approve، fin_execute، maint_all، maint_handle، pg_mycustody، pg_req_committee، pg_req_exec، pg_req_mine، pg_req_team، pr_cancel، req_admin |
| `pr.list` | GET | فحص داخلي (حسب النوع/الملكية/الرؤية) — ويتغيّر الناتج بـ: fin_all، fin_approve، fin_execute، pg_req_committee، pg_req_exec، pg_req_mine، pg_req_team، pr_attach، pr_cancel، req_admin |
| `pr.get` | GET | أي من: FIN_PAGES |
| `pr.save` | POST | maint_handle |
| `pr.action` | POST | أي من: FIN_PAGES |
| `pr.attach` | POST | أي من: [pr_attach, fin_execute, req_admin] |
| `pr.file_delete` | POST | أي من: [pr_attach, fin_execute, req_admin] |
| `pr.file` | GET | أي من: FIN_PAGES |
| `fin.settings_save` | POST | pg_finsettings |
| `fin.settings` | GET | pg_finsettings |
| `fin.filter_options` | GET | فحص داخلي (حسب النوع/الملكية/الرؤية) |
| `req.counts` | GET | أي من: FIN_PAGES — ويتغيّر الناتج بـ: exec_maint، fin_approve، fin_execute، maint_all، maint_handle، pg_mycustody، pg_req_committee، pg_req_exec، pg_req_mine، pg_req_team، pr_attach، pr_cancel، req_admin |
| `maint.review_list` | GET | فحص داخلي (حسب النوع/الملكية/الرؤية) — ويتغيّر الناتج بـ: exec_maint، fin_approve، fin_execute، maint_handle، pg_mycustody، pg_req_committee، pg_req_exec، pg_req_mine، pg_req_team، pr_cancel، req_admin |
| `maint.review` | POST | أي من: FIN_PAGES — ويتغيّر الناتج بـ: exec_maint، fin_approve، fin_execute، maint_handle، pg_mycustody، pg_req_committee، pg_req_exec، pg_req_mine، pg_req_team، pr_cancel، req_admin |
| `maint.update` | POST | exec_maint، maint_handle، pg_req_exec — ويتغيّر الناتج بـ: fin_execute |
| `types.list` | GET | pg_types |
| `types.save` | POST | pg_types |
| `types.delete` | POST | pg_types |
| `types.reorder` | POST | pg_types |
| `log.list` | GET | pg_log |
| `data.export` | GET | need_lib()، صلاحية Excel للنظام (dx_perm) |
| `data.template` | GET | need_lib()، صلاحية Excel للنظام (dx_perm) |
| `data.import_preview` | POST | need_lib()، صلاحية Excel للنظام (dx_perm) |
| `data.import_commit` | POST | need_lib()، صلاحية Excel للنظام (dx_perm) |
| `data.import_report` | GET | need_lib()، صلاحية Excel للنظام (dx_perm) |
| `export` | GET | excel_export، hr_export، pg_users، أي من: HR_PAGES — ويتغيّر الناتج بـ: hr_salary |
