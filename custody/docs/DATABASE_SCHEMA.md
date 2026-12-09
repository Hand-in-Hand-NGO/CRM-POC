# مخطط قاعدة البيانات (DATABASE_SCHEMA)
> اتولّد من قاعدة MySQL 8.4 شغّالة بعد تشغيل الاختبارات (إصدار الجداول 44). كل الجداول **InnoDB** وترميزها **utf8mb4_0900_ai_ci**.
> الجداول بتتعمل وتترقّى تلقائيًا من `install_schema()` في `lib.php` (نفس الكود لـ SQLite و MySQL)، والقيود الأجنبية من `foreign_key_defs()`.

- عدد الجداول: **22** — الأعمدة: **253** — القيود الأجنبية: **50** — الفهارس: **82**
- الحذف: `RESTRICT` افتراضيًا (مايتمسحش سجل عليه بيانات مرتبطة)، و`SET NULL` لروابط اختيارية (زي حساب الدخول للموظف)، و`CASCADE` لبنود ومرفقات الطلب بس.
- التواريخ متخزنة نص `VARCHAR(19)` بصيغة `YYYY-MM-DD HH:MM:SS` (توافق مع SQLite) — ملاحظة معروفة في تقرير الأمان.

## مخطط العلاقات (ERD)

```mermaid
erDiagram
    users ||--o{ activity_log : "impersonator_id"
    users ||--o{ activity_log : "user_id"
    employees ||--o{ custody : "employee_id"
    handovers ||--o{ custody : "in_handover_id"
    items ||--o{ custody : "item_id"
    handovers ||--o{ custody : "out_handover_id"
    departments ||--o{ departments : "parent_id"
    employees ||--o{ employee_contracts : "employee_id"
    users |o--o{ employee_contracts : "uploaded_by"
    employees ||--o{ employee_docs : "employee_id"
    users |o--o{ employee_docs : "uploaded_by"
    employees ||--o{ employee_evaluations : "employee_id"
    users |o--o{ employee_evaluations : "rated_by"
    users |o--o{ employee_incentives : "created_by"
    employees ||--o{ employee_incentives : "employee_id"
    departments |o--o{ employees : "dept_id"
    employees |o--o{ employees : "team_lead_id"
    employees ||--o{ handover_scans : "employee_id"
    handovers ||--o{ handover_scans : "handover_id"
    handover_scans ||--o{ handover_scans : "replaced_by"
    users ||--o{ handover_scans : "uploaded_by"
    users ||--o{ handovers : "created_by"
    employees ||--o{ handovers : "employee_id"
    handover_scans ||--o{ handovers : "paper_scan_id"
    categories ||--o{ items : "category_id"
    items ||--o{ items : "linked_sim_id"
    users ||--o{ maintenance_requests : "assigned_to"
    users ||--o{ maintenance_requests : "committee_user_id"
    custody ||--o{ maintenance_requests : "custody_id"
    employees ||--o{ maintenance_requests : "employee_id"
    users ||--o{ maintenance_requests : "handled_by"
    items ||--o{ maintenance_requests : "item_id"
    users ||--o{ maintenance_requests : "manager_user_id"
    users ||--o{ maintenance_requests : "rejected_by"
    users ||--o{ maintenance_requests : "requested_by"
    users |o--o{ positions : "created_by"
    departments ||--o{ positions : "dept_id"
    purchase_request_items |o--o{ purchase_request_files : "item_id"
    purchase_requests ||--o{ purchase_request_files : "request_id"
    users ||--o{ purchase_request_files : "uploaded_by"
    purchase_requests ||--o{ purchase_request_items : "request_id"
    users ||--o{ purchase_requests : "assigned_to"
    users ||--o{ purchase_requests : "committee_user_id"
    users ||--o{ purchase_requests : "done_by"
    employees ||--o{ purchase_requests : "employee_id"
    maintenance_requests ||--o{ purchase_requests : "maint_id"
    users ||--o{ purchase_requests : "manager_user_id"
    users ||--o{ purchase_requests : "rejected_by"
    users ||--o{ purchase_requests : "user_id"
    employees |o--o{ users : "employee_id"
```

## الجداول

### `activity_log`

سجل العمليات (مين عمل إيه وإمتى، ومحاولات الدخول الفاشلة)

| العمود | النوع | NULL | الافتراضي | مفتاح | علاقة |
|---|---|---|---|---|---|
| `id` | int | لا |  | PK auto |  |
| `user_id` | int | نعم |  | فهرس | → `users.id` (RESTRICT) |
| `action` | varchar(64) | لا |  |  |  |
| `entity` | varchar(32) | نعم |  |  |  |
| `entity_id` | int | نعم |  |  |  |
| `details` | text | نعم |  |  |  |
| `created_at` | varchar(19) | لا |  | فهرس |  |
| `impersonator_id` | int | نعم |  | فهرس | → `users.id` (RESTRICT) |

الفهارس: `fk_activity_log_impersonator_id`(impersonator_id)، `fk_activity_log_user_id`(user_id)، `idx_log_created`(created_at)

### `categories`

تصنيفات قديمة للأصناف (توافق)

| العمود | النوع | NULL | الافتراضي | مفتاح | علاقة |
|---|---|---|---|---|---|
| `id` | int | لا |  | PK auto |  |
| `name` | varchar(190) | لا |  | UNIQUE |  |

الفهارس: `name`(name) UNIQUE

### `custody`

العهد: ربط صنف بموظف وتاريخ التسليم والإرجاع

| العمود | النوع | NULL | الافتراضي | مفتاح | علاقة |
|---|---|---|---|---|---|
| `id` | int | لا |  | PK auto |  |
| `item_id` | int | لا |  | فهرس | → `items.id` (RESTRICT) |
| `employee_id` | int | لا |  | فهرس | → `employees.id` (RESTRICT) |
| `out_handover_id` | int | لا |  | فهرس | → `handovers.id` (RESTRICT) |
| `in_handover_id` | int | نعم |  | فهرس | → `handovers.id` (RESTRICT) |
| `assigned_at` | varchar(10) | لا |  |  |  |
| `condition_out` | varchar(32) | نعم |  |  |  |
| `notes_out` | text | نعم |  |  |  |
| `returned_at` | varchar(10) | نعم |  |  |  |
| `condition_in` | varchar(32) | نعم |  |  |  |
| `notes_in` | text | نعم |  |  |  |
| `return_status` | varchar(32) | نعم |  |  |  |

الفهارس: `fk_custody_in_handover_id`(in_handover_id)، `fk_custody_out_handover_id`(out_handover_id)، `idx_custody_emp`(employee_id)، `idx_custody_item`(item_id)

### `departments`

الإدارات (شجرة بالـ parent_id) ومديرها

| العمود | النوع | NULL | الافتراضي | مفتاح | علاقة |
|---|---|---|---|---|---|
| `id` | int | لا |  | PK auto |  |
| `name` | varchar(190) | لا |  |  |  |
| `parent_id` | int | نعم |  | فهرس | → `departments.id` (RESTRICT) |
| `color` | varchar(16) | نعم |  |  |  |
| `sort` | int | لا | 0 |  |  |
| `created_at` | varchar(19) | لا |  |  |  |

الفهارس: `fk_departments_parent_id`(parent_id)

### `employee_contracts`

عقود الموظفين وملفاتها

| العمود | النوع | NULL | الافتراضي | مفتاح | علاقة |
|---|---|---|---|---|---|
| `id` | int | لا |  | PK auto |  |
| `employee_id` | int | لا |  | فهرس | → `employees.id` (RESTRICT) |
| `kind` | varchar(32) | لا |  |  |  |
| `start_date` | varchar(10) | لا |  |  |  |
| `end_date` | varchar(10) | نعم |  |  |  |
| `notes` | text | نعم |  |  |  |
| `file` | varchar(255) | نعم |  |  |  |
| `file_name` | varchar(190) | نعم |  |  |  |
| `mime` | varchar(64) | نعم |  |  |  |
| `size` | int | نعم |  |  |  |
| `uploaded_by` | int | نعم |  | فهرس | → `users.id` (SET NULL) |
| `uploaded_at` | varchar(19) | لا |  |  |  |

الفهارس: `fk_employee_contracts_employee_id`(employee_id)، `fk_employee_contracts_uploaded_by`(uploaded_by)

### `employee_docs`

مستندات الموظفين (بطاقة، مؤهل...)

| العمود | النوع | NULL | الافتراضي | مفتاح | علاقة |
|---|---|---|---|---|---|
| `id` | int | لا |  | PK auto |  |
| `employee_id` | int | لا |  | فهرس | → `employees.id` (RESTRICT) |
| `kind` | varchar(64) | لا |  |  |  |
| `title` | varchar(190) | نعم |  |  |  |
| `expires_on` | varchar(10) | نعم |  |  |  |
| `notes` | text | نعم |  |  |  |
| `file` | varchar(255) | نعم |  |  |  |
| `file_name` | varchar(190) | نعم |  |  |  |
| `mime` | varchar(64) | نعم |  |  |  |
| `size` | int | نعم |  |  |  |
| `uploaded_by` | int | نعم |  | فهرس | → `users.id` (SET NULL) |
| `uploaded_at` | varchar(19) | لا |  |  |  |

الفهارس: `fk_employee_docs_employee_id`(employee_id)، `fk_employee_docs_uploaded_by`(uploaded_by)

### `employee_evaluations`

تقييمات (ميزة متشالة؛ الجدول باقي للبيانات القديمة)

| العمود | النوع | NULL | الافتراضي | مفتاح | علاقة |
|---|---|---|---|---|---|
| `id` | int | لا |  | PK auto |  |
| `employee_id` | int | لا |  | فهرس | → `employees.id` (RESTRICT) |
| `year` | int | لا |  |  |  |
| `pct` | decimal(5,2) | لا |  |  |  |
| `notes` | text | نعم |  |  |  |
| `rated_by` | int | نعم |  | فهرس | → `users.id` (SET NULL) |
| `rated_at` | varchar(19) | لا |  |  |  |

الفهارس: `fk_employee_evaluations_rated_by`(rated_by)، `idx_eval_emp_year`(employee_id,year) UNIQUE

### `employee_incentives`

حوافز (ميزة متشالة؛ الجدول باقي للبيانات القديمة)

| العمود | النوع | NULL | الافتراضي | مفتاح | علاقة |
|---|---|---|---|---|---|
| `id` | int | لا |  | PK auto |  |
| `employee_id` | int | لا |  | فهرس | → `employees.id` (RESTRICT) |
| `month` | varchar(7) | لا |  |  |  |
| `amount` | decimal(12,2) | لا |  |  |  |
| `reason` | varchar(255) | نعم |  |  |  |
| `created_by` | int | نعم |  | فهرس | → `users.id` (SET NULL) |
| `created_at` | varchar(19) | لا |  |  |  |

الفهارس: `fk_employee_incentives_created_by`(created_by)، `fk_employee_incentives_employee_id`(employee_id)

### `employees`

الموظفين وبياناتهم وحالتهم في الـ HR

| العمود | النوع | NULL | الافتراضي | مفتاح | علاقة |
|---|---|---|---|---|---|
| `id` | int | لا |  | PK auto |  |
| `code` | varchar(64) | نعم |  |  |  |
| `name` | varchar(190) | لا |  |  |  |
| `national_id` | varchar(32) | نعم |  |  |  |
| `department` | varchar(190) | نعم |  |  |  |
| `job_title` | varchar(190) | نعم |  |  |  |
| `branch` | varchar(190) | نعم |  |  |  |
| `phone` | varchar(32) | نعم |  |  |  |
| `email` | varchar(190) | نعم |  |  |  |
| `active` | int | لا | 1 |  |  |
| `notes` | text | نعم |  |  |  |
| `created_at` | varchar(19) | لا |  |  |  |
| `dept_id` | int | نعم |  | فهرس | → `departments.id` (SET NULL) |
| `is_manager` | int | لا | 0 |  |  |
| `salary` | decimal(12,2) | نعم |  |  |  |
| `social_ins` | decimal(12,2) | نعم |  |  |  |
| `health_ins` | decimal(12,2) | نعم |  |  |  |
| `hire_date` | varchar(10) | نعم |  |  |  |
| `hr_status` | varchar(32) | لا | نشط |  |  |
| `hr_onboard` | text | نعم |  |  |  |
| `hr_offboard` | text | نعم |  |  |  |
| `is_team_lead` | int | لا | 0 |  |  |
| `team_lead_id` | int | نعم |  | فهرس | → `employees.id` (SET NULL) |

الفهارس: `fk_employees_dept_id`(dept_id)، `fk_employees_team_lead_id`(team_lead_id)

### `handover_scans`

صفحات الإقرار الورقي الموقّع المرفوعة لكل سند

| العمود | النوع | NULL | الافتراضي | مفتاح | علاقة |
|---|---|---|---|---|---|
| `id` | int | لا |  | PK auto |  |
| `handover_id` | int | لا |  | فهرس | → `handovers.id` (RESTRICT) |
| `employee_id` | int | لا |  | فهرس | → `employees.id` (RESTRICT) |
| `version` | int | لا |  |  |  |
| `signed_on` | varchar(10) | لا |  |  |  |
| `notes` | text | نعم |  |  |  |
| `reason` | text | نعم |  |  |  |
| `dir` | varchar(255) | لا |  |  |  |
| `source` | varchar(8) | لا |  |  |  |
| `pages` | int | نعم |  |  |  |
| `pdf_size` | int | لا |  |  |  |
| `pdf_sha256` | varchar(64) | لا |  |  |  |
| `originals` | text | لا |  |  |  |
| `snapshot` | mediumtext | لا |  |  |  |
| `uploaded_by` | int | لا |  | فهرس | → `users.id` (RESTRICT) |
| `uploaded_at` | varchar(19) | لا |  |  |  |
| `replaced_by` | int | نعم |  | فهرس | → `handover_scans.id` (RESTRICT) |
| `replaced_at` | varchar(19) | نعم |  |  |  |

الفهارس: `fk_handover_scans_employee_id`(employee_id)، `fk_handover_scans_replaced_by`(replaced_by)، `fk_handover_scans_uploaded_by`(uploaded_by)، `idx_scans_version`(handover_id,version) UNIQUE

### `handovers`

سندات التسليم والمرتجع والنقل

| العمود | النوع | NULL | الافتراضي | مفتاح | علاقة |
|---|---|---|---|---|---|
| `id` | int | لا |  | PK auto |  |
| `doc_no` | varchar(32) | نعم |  |  |  |
| `type` | varchar(8) | لا |  |  |  |
| `employee_id` | int | لا |  | فهرس | → `employees.id` (RESTRICT) |
| `doc_date` | varchar(10) | لا |  |  |  |
| `notes` | text | نعم |  |  |  |
| `created_by` | int | نعم |  | فهرس | → `users.id` (RESTRICT) |
| `created_at` | varchar(19) | لا |  |  |  |
| `token` | varchar(64) | لا |  | UNIQUE |  |
| `ack_at` | varchar(19) | نعم |  |  |  |
| `ack_name` | varchar(190) | نعم |  |  |  |
| `ack_ip` | varchar(64) | نعم |  |  |  |
| `ack_agent` | varchar(255) | نعم |  |  |  |
| `ack_signature` | mediumtext | نعم |  |  |  |
| `paper_scan_id` | int | نعم |  | فهرس | → `handover_scans.id` (RESTRICT) |
| `paper_signed_on` | varchar(10) | نعم |  |  |  |

الفهارس: `fk_handovers_created_by`(created_by)، `fk_handovers_paper_scan_id`(paper_scan_id)، `idx_handover_emp`(employee_id)، `token`(token) UNIQUE

### `item_types`

تعريف أنواع الأصناف وحقولها (JSON)

| العمود | النوع | NULL | الافتراضي | مفتاح | علاقة |
|---|---|---|---|---|---|
| `id` | int | لا |  | PK auto |  |
| `type_key` | varchar(32) | لا |  | UNIQUE |  |
| `def` | mediumtext | لا |  |  |  |
| `sort` | int | لا | 0 |  |  |
| `created_at` | varchar(19) | لا |  |  |  |
| `updated_at` | varchar(19) | نعم |  |  |  |

الفهارس: `type_key`(type_key) UNIQUE

### `items`

الأصناف/الأصول وحالتها ومواصفاتها

| العمود | النوع | NULL | الافتراضي | مفتاح | علاقة |
|---|---|---|---|---|---|
| `id` | int | لا |  | PK auto |  |
| `code` | varchar(64) | لا |  | UNIQUE |  |
| `type` | varchar(16) | لا | laptop |  |  |
| `category_id` | int | نعم |  | فهرس | → `categories.id` (RESTRICT) |
| `name` | varchar(190) | لا |  |  |  |
| `brand` | varchar(190) | نعم |  |  |  |
| `model` | varchar(190) | نعم |  |  |  |
| `serial_no` | varchar(190) | نعم |  |  |  |
| `purchase_date` | varchar(10) | نعم |  |  |  |
| `value` | decimal(12,2) | نعم |  |  |  |
| `item_condition` | varchar(32) | لا | جيد |  |  |
| `status` | varchar(32) | لا | المخزن |  |  |
| `location` | varchar(190) | نعم |  |  |  |
| `useful_life_months` | int | نعم |  |  |  |
| `specs` | text | نعم |  |  |  |
| `notes` | text | نعم |  |  |  |
| `created_at` | varchar(19) | لا |  |  |  |
| `linked_sim_id` | int | نعم |  | UNIQUE | → `items.id` (RESTRICT) |
| `status_at` | varchar(19) | نعم |  |  |  |

الفهارس: `code`(code) UNIQUE، `fk_items_category_id`(category_id)، `idx_items_linked_sim`(linked_sim_id) UNIQUE

### `job_titles`

الوظائف (قوالب صلاحيات)

| العمود | النوع | NULL | الافتراضي | مفتاح | علاقة |
|---|---|---|---|---|---|
| `id` | int | لا |  | PK auto |  |
| `name` | varchar(100) | لا |  |  |  |
| `perms` | text | نعم |  |  |  |
| `sort` | int | لا | 0 |  |  |
| `created_at` | varchar(19) | لا |  |  |  |

### `login_attempts`

محاولات الدخول الفاشلة (للقفل المؤقت)

| العمود | النوع | NULL | الافتراضي | مفتاح | علاقة |
|---|---|---|---|---|---|
| `id` | int | لا |  | PK auto |  |
| `username` | varchar(64) | لا |  | فهرس |  |
| `ip` | varchar(64) | لا |  | فهرس |  |
| `created_at` | varchar(19) | لا |  |  |  |

الفهارس: `idx_login_attempts`(username,ip,created_at)، `idx_login_attempts_ip`(ip,created_at)

### `maintenance_requests`

طلبات الصيانة ودورتها

| العمود | النوع | NULL | الافتراضي | مفتاح | علاقة |
|---|---|---|---|---|---|
| `id` | int | لا |  | PK auto |  |
| `item_id` | int | لا |  | فهرس | → `items.id` (RESTRICT) |
| `employee_id` | int | لا |  | فهرس | → `employees.id` (RESTRICT) |
| `custody_id` | int | نعم |  | فهرس | → `custody.id` (RESTRICT) |
| `requested_by` | int | نعم |  | فهرس | → `users.id` (RESTRICT) |
| `problem` | text | لا |  |  |  |
| `category` | varchar(100) | نعم |  |  |  |
| `priority` | varchar(16) | لا | عادي |  |  |
| `status` | varchar(16) | لا | new | فهرس |  |
| `response` | text | نعم |  |  |  |
| `fault` | text | نعم |  |  |  |
| `expected_days` | int | نعم |  |  |  |
| `started_at` | varchar(19) | نعم |  |  |  |
| `handled_by` | int | نعم |  | فهرس | → `users.id` (RESTRICT) |
| `manager_user_id` | int | نعم |  | فهرس | → `users.id` (RESTRICT) |
| `manager_at` | varchar(19) | نعم |  |  |  |
| `manager_note` | text | نعم |  |  |  |
| `committee_user_id` | int | نعم |  | فهرس | → `users.id` (RESTRICT) |
| `committee_at` | varchar(19) | نعم |  |  |  |
| `committee_note` | text | نعم |  |  |  |
| `assigned_to` | int | نعم |  | فهرس | → `users.id` (RESTRICT) |
| `rejected_by` | int | نعم |  | فهرس | → `users.id` (RESTRICT) |
| `rejected_stage` | varchar(16) | نعم |  |  |  |
| `created_at` | varchar(19) | لا |  |  |  |
| `updated_at` | varchar(19) | نعم |  |  |  |
| `closed_at` | varchar(19) | نعم |  |  |  |

الفهارس: `fk_maintenance_requests_assigned_to`(assigned_to)، `fk_maintenance_requests_committee_user_id`(committee_user_id)، `fk_maintenance_requests_custody_id`(custody_id)، `fk_maintenance_requests_employee_id`(employee_id)، `fk_maintenance_requests_handled_by`(handled_by)، `fk_maintenance_requests_item_id`(item_id)، `fk_maintenance_requests_manager_user_id`(manager_user_id)، `fk_maintenance_requests_rejected_by`(rejected_by)، `fk_maintenance_requests_requested_by`(requested_by)، `idx_maint_status`(status)

### `meta`

إعدادات داخلية (إصدار الجداول، إعدادات الطلبات...)

| العمود | النوع | NULL | الافتراضي | مفتاح | علاقة |
|---|---|---|---|---|---|
| `k` | varchar(64) | لا |  | PK |  |
| `v` | text | نعم |  |  |  |

### `positions`

الوظائف جاري التعيين

| العمود | النوع | NULL | الافتراضي | مفتاح | علاقة |
|---|---|---|---|---|---|
| `id` | int | لا |  | PK auto |  |
| `dept_id` | int | لا |  | فهرس | → `departments.id` (RESTRICT) |
| `title` | varchar(190) | لا |  |  |  |
| `is_manager` | int | لا | 0 |  |  |
| `notes` | text | نعم |  |  |  |
| `created_by` | int | نعم |  | فهرس | → `users.id` (SET NULL) |
| `created_at` | varchar(19) | لا |  |  |  |

الفهارس: `fk_positions_created_by`(created_by)، `fk_positions_dept_id`(dept_id)

### `purchase_request_files`

مرفقات طلبات الشراء/الاسترداد

| العمود | النوع | NULL | الافتراضي | مفتاح | علاقة |
|---|---|---|---|---|---|
| `id` | int | لا |  | PK auto |  |
| `request_id` | int | لا |  | فهرس | → `purchase_requests.id` (CASCADE) |
| `item_id` | int | نعم |  | فهرس | → `purchase_request_items.id` (SET NULL) |
| `file` | varchar(255) | لا |  |  |  |
| `file_name` | varchar(190) | نعم |  |  |  |
| `mime` | varchar(64) | نعم |  |  |  |
| `size` | int | نعم |  |  |  |
| `uploaded_by` | int | نعم |  | فهرس | → `users.id` (RESTRICT) |
| `uploaded_at` | varchar(19) | لا |  |  |  |

الفهارس: `fk_purchase_request_files_item_id`(item_id)، `fk_purchase_request_files_uploaded_by`(uploaded_by)، `idx_pr_files`(request_id)

### `purchase_request_items`

بنود طلبات الشراء/الاسترداد

| العمود | النوع | NULL | الافتراضي | مفتاح | علاقة |
|---|---|---|---|---|---|
| `id` | int | لا |  | PK auto |  |
| `request_id` | int | لا |  | فهرس | → `purchase_requests.id` (CASCADE) |
| `description` | varchar(500) | لا |  |  |  |
| `qty` | decimal(12,2) | لا | 1.00 |  |  |
| `unit` | varchar(40) | نعم |  |  |  |
| `est_price` | decimal(14,2) | نعم |  |  |  |
| `spent_on` | varchar(10) | نعم |  |  |  |
| `notes` | varchar(500) | نعم |  |  |  |

الفهارس: `idx_pr_items`(request_id)

### `purchase_requests`

طلبات الشراء والاسترداد ودورتها

| العمود | النوع | NULL | الافتراضي | مفتاح | علاقة |
|---|---|---|---|---|---|
| `id` | int | لا |  | PK auto |  |
| `req_no` | varchar(20) | لا |  |  |  |
| `kind` | varchar(16) | لا | purchase |  |  |
| `category` | varchar(100) | نعم |  |  |  |
| `employee_id` | int | نعم |  | فهرس | → `employees.id` (RESTRICT) |
| `user_id` | int | لا |  | فهرس | → `users.id` (RESTRICT) |
| `maint_id` | int | نعم |  | فهرس | → `maintenance_requests.id` (RESTRICT) |
| `purpose` | text | لا |  |  |  |
| `needed_by` | varchar(10) | نعم |  |  |  |
| `status` | varchar(16) | لا | manager | فهرس |  |
| `manager_user_id` | int | نعم |  | فهرس | → `users.id` (RESTRICT) |
| `manager_at` | varchar(19) | نعم |  |  |  |
| `manager_note` | text | نعم |  |  |  |
| `committee_user_id` | int | نعم |  | فهرس | → `users.id` (RESTRICT) |
| `committee_at` | varchar(19) | نعم |  |  |  |
| `committee_note` | text | نعم |  |  |  |
| `assigned_to` | int | نعم |  | فهرس | → `users.id` (RESTRICT) |
| `done_by` | int | نعم |  | فهرس | → `users.id` (RESTRICT) |
| `done_at` | varchar(19) | نعم |  |  |  |
| `done_note` | text | نعم |  |  |  |
| `rejected_by` | int | نعم |  | فهرس | → `users.id` (RESTRICT) |
| `rejected_at` | varchar(19) | نعم |  |  |  |
| `reject_reason` | text | نعم |  |  |  |
| `rejected_stage` | varchar(16) | نعم |  |  |  |
| `created_at` | varchar(19) | لا |  |  |  |
| `updated_at` | varchar(19) | نعم |  |  |  |

الفهارس: `fk_purchase_requests_assigned_to`(assigned_to)، `fk_purchase_requests_committee_user_id`(committee_user_id)، `fk_purchase_requests_done_by`(done_by)، `fk_purchase_requests_maint_id`(maint_id)، `fk_purchase_requests_manager_user_id`(manager_user_id)، `fk_purchase_requests_rejected_by`(rejected_by)، `fk_purchase_requests_user_id`(user_id)، `idx_pr_emp`(employee_id)، `idx_pr_status`(status)

### `users`

حسابات الدخول وصلاحياتها والتحقق بخطوتين

| العمود | النوع | NULL | الافتراضي | مفتاح | علاقة |
|---|---|---|---|---|---|
| `id` | int | لا |  | PK auto |  |
| `username` | varchar(64) | لا |  | UNIQUE |  |
| `name` | varchar(190) | لا |  |  |  |
| `password_hash` | varchar(255) | لا |  |  |  |
| `role` | varchar(16) | لا | user |  |  |
| `perms` | text | نعم |  |  |  |
| `employee_id` | int | نعم |  | UNIQUE | → `employees.id` (SET NULL) |
| `active` | int | لا | 1 |  |  |
| `must_change` | int | لا | 0 |  |  |
| `last_login` | varchar(19) | نعم |  |  |  |
| `created_at` | varchar(19) | لا |  |  |  |
| `email` | varchar(190) | نعم |  |  |  |
| `titles` | text | نعم |  |  |  |
| `sess_ver` | int | لا | 0 |  |  |
| `totp_secret` | text | نعم |  |  |  |
| `totp_enabled` | int | لا | 0 |  |  |
| `totp_last` | int | لا | 0 |  |  |
| `password_changed_at` | varchar(19) | نعم |  |  |  |

الفهارس: `idx_users_employee`(employee_id) UNIQUE، `username`(username) UNIQUE
