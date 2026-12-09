<?php
// أدوات مشتركة: الإعدادات، قاعدة البيانات، الجلسة، الصلاحيات، السجل.

$CONFIG = require __DIR__ . '/config.php';
date_default_timezone_set($CONFIG['timezone']);

// حالة العهدة: المخزن ← جاري التوقيع (بسند التسليم) ← في الخدمة (أول ما الإقرار الموقّع يترفع)
// ⇄ جاري الصيانة (من طلب الصيانة). والمرتجع كمان: في الخدمة ← جاري التوقيع (بسند المرتجع) ← المخزن / هالك / مفقودة
// (اللي اتختار في المرتجع، ومتسجل في custody.return_status) أول ما إقرار المرتجع الموقّع يترفع
const ST_STORE = 'المخزن';
const ST_SIGN = 'جاري التوقيع';
const ST_SERVICE = 'في الخدمة';
const ST_MAINT = 'جاري الصيانة';
const ST_SCRAP = 'هالك';
const ST_LOST = 'مفقودة';
const ITEM_STATUSES = [ST_STORE, ST_SIGN, ST_SERVICE, ST_MAINT, ST_SCRAP, ST_LOST];
const ASSIGNED_STATUSES = [ST_SIGN, ST_SERVICE, ST_MAINT];       // الصنف في عهدة موظف، وبيتغير بالمرتجع بس
const MANUAL_STATUSES = [ST_STORE, ST_SCRAP, ST_LOST];  // اللي بيتختار بإيدك للصنف اللي مش في عهدة حد، ووقت المرتجع
const ITEM_CONDITIONS = ['جديد', 'جيد', 'مستعمل', 'يحتاج صيانة', 'تالف'];
// مفيش «مدير نظام» خاص: كل مستخدم صلاحياته بتتحدد من وظائفه وصلاحياته في صفحة المستخدمين
// (الوظيفة قالب صلاحيات من «الوظائف والصلاحيات»)، ومدير النظام = مستخدم متعلّم له كل الصلاحيات.
// أعضاء اللجنة والمنفذون بيتحددوا بالاسم من «إعدادات الطلبات».
const ROLES = ['user' => 'مستخدم'];
const ROLE_DESC = [
    'user' => 'الصلاحيات اللي تتحدد له من وظائفه وصلاحياته في صفحة المستخدمين',
];
// الصلاحيات، متقسمة على الأقسام اللي بتظهر في الشاشة الرئيسية بعد الدخول
// الصلاحيات لكل نظام: «صفحة» = تظهر له الصفحة في القائمة، و«إجراء» = يقدر يعمل الحاجة دي. الأسماء قصيرة علشان صفحة المستخدمين
const PERMS = [
    // ---- نظام الأصول: الصفحات
    'pg_dashboard' => ['section' => 'system', 'kind' => 'page', 'label' => 'لوحة المتابعة'],
    'pg_assets' => ['section' => 'system', 'kind' => 'page', 'label' => 'الأصول'],
    'pg_mycustody' => ['section' => 'system', 'kind' => 'page', 'label' => 'عهدتي'],
    'pg_data' => ['section' => 'system', 'kind' => 'page', 'label' => 'استيراد وتصدير Excel'],
    'pg_types' => ['section' => 'system', 'kind' => 'page', 'label' => 'إعدادات الأصناف'],
    // ---- نظام الأصول: الإجراءات
    'assets_all' => ['section' => 'system', 'kind' => 'action', 'label' => 'مشاهدة كل الأصول (بدونها: أصوله وأصول فريقه)'],
    'item_add' => ['section' => 'system', 'kind' => 'action', 'label' => 'إضافة أصل'],
    'item_edit' => ['section' => 'system', 'kind' => 'action', 'label' => 'تعديل أصل'],
    'item_delete' => ['section' => 'system', 'kind' => 'action', 'label' => 'حذف أصل'],
    'handover' => ['section' => 'system', 'kind' => 'action', 'label' => 'تسليم عهدة'],
    'ret' => ['section' => 'system', 'kind' => 'action', 'label' => 'ارتجاع عهدة'],
    'transfer' => ['section' => 'system', 'kind' => 'action', 'label' => 'نقل عهدة لموظف آخر'],
    'ack_upload' => ['section' => 'system', 'kind' => 'action', 'label' => 'رفع الإقرار الموقّع'],
    'item_status' => ['section' => 'system', 'kind' => 'action', 'label' => 'تغيير الحالة (هالك / مفقود)'],
    'item_restore' => ['section' => 'system', 'kind' => 'action', 'label' => 'إرجاع المفقود للمخزن'],
    'maint_request' => ['section' => 'system', 'kind' => 'action', 'label' => 'طلب صيانة (من عهدتي)'],
    'excel_export' => ['section' => 'system', 'kind' => 'action', 'label' => 'تصدير Excel'],
    'excel_import' => ['section' => 'system', 'kind' => 'action', 'label' => 'استيراد Excel'],
    'excel_update' => ['section' => 'system', 'kind' => 'action', 'label' => 'تحديث البيانات الموجودة بالجملة من Excel'],
    // ---- المشتريات والمصروفات
    'pg_req_mine' => ['section' => 'finance', 'kind' => 'page', 'label' => 'طلباتي (تقديم طلباته ومتابعتها)'],
    'pg_req_team' => ['section' => 'finance', 'kind' => 'page', 'label' => 'طلبات الفريق (للمدير)'],
    'pg_req_committee' => ['section' => 'finance', 'kind' => 'page', 'label' => 'اللجنة'],
    'pg_req_exec' => ['section' => 'finance', 'kind' => 'page', 'label' => 'التنفيذ'],
    'pg_finsettings' => ['section' => 'finance', 'kind' => 'page', 'label' => 'إعدادات الطلبات'],
    'pg_findata' => ['section' => 'finance', 'kind' => 'page', 'label' => 'استيراد وتصدير Excel'],
    'pr_add' => ['section' => 'finance', 'kind' => 'action', 'label' => 'تقديم طلب شراء'],
    'ec_add' => ['section' => 'finance', 'kind' => 'action', 'label' => 'تقديم استرداد مصروفات'],
    'pr_attach' => ['section' => 'finance', 'kind' => 'action', 'label' => 'إرفاق فواتير وملفات بطلبه'],
    'pr_cancel' => ['section' => 'finance', 'kind' => 'action', 'label' => 'إلغاء طلبه قبل موافقة المدير (ومن ليس له مدير: قبل قرار اللجنة)'],
    'pr_print' => ['section' => 'finance', 'kind' => 'action', 'label' => 'طباعة الطلب للتوقيع'],
    'exec_maint' => ['section' => 'finance', 'kind' => 'action', 'label' => 'التنفيذ: تبويب الصيانة (طلبات الصيانة المسندة إليه)'],
    'maint_all' => ['section' => 'finance', 'kind' => 'action', 'label' => 'التنفيذ: كل طلبات الصيانة المعتمدة (فريق الـ IT)'],
    'maint_handle' => ['section' => 'finance', 'kind' => 'action', 'label' => 'الرد على طلب الصيانة وإنهاؤه'],
    'exec_purchase' => ['section' => 'finance', 'kind' => 'action', 'label' => 'التنفيذ: تبويب طلبات الشراء'],
    'exec_expense' => ['section' => 'finance', 'kind' => 'action', 'label' => 'التنفيذ: تبويب استرداد المصروفات'],
    'fin_approve' => ['section' => 'finance', 'kind' => 'action', 'label' => 'موافقة / رفض كمدير مباشر'],
    'fin_decide' => ['section' => 'finance', 'kind' => 'action', 'label' => 'قرار اللجنة: موافقة أو رفض وإسناد لمنفّذ (لأعضاء اللجنة في إعدادات الطلبات)'],
    'fin_execute' => ['section' => 'finance', 'kind' => 'action', 'label' => 'تم التنفيذ للطلبات المسندة إليه (للمنفذين في إعدادات الطلبات)'],
    'fin_all' => ['section' => 'finance', 'kind' => 'action', 'label' => 'مشاهدة كل الطلبات'],
    'req_admin' => ['section' => 'finance', 'kind' => 'action', 'label' => 'التصرف في أي طلب وأي مرحلة (بدل المدير واللجنة والمنفّذ)'],
    'fin_xl_export' => ['section' => 'finance', 'kind' => 'action', 'label' => 'تصدير بيانات Excel (نسخة كاملة)'],
    'fin_xl_import' => ['section' => 'finance', 'kind' => 'action', 'label' => 'استيراد Excel (إضافة الجديد)'],
    // ---- نظام الـ HR
    'pg_hrorg' => ['section' => 'hr', 'kind' => 'page', 'label' => 'الهيكل التنظيمي'],
    'pg_hrhire' => ['section' => 'hr', 'kind' => 'page', 'label' => 'تعيين موظف'],
    'pg_hrpositions' => ['section' => 'hr', 'kind' => 'page', 'label' => 'الوظائف جاري التعيين'],
    'pg_hrleave' => ['section' => 'hr', 'kind' => 'page', 'label' => 'إنهاء الخدمة'],
    'pg_hrsetup' => ['section' => 'hr', 'kind' => 'page', 'label' => 'إعدادات الـ HR'],
    'pg_hrdata' => ['section' => 'hr', 'kind' => 'page', 'label' => 'استيراد وتصدير Excel'],
    'hr_all' => ['section' => 'hr', 'kind' => 'action', 'label' => 'مشاهدة كل الموظفين (بدونها: فريقه)'],
    'hr_structure' => ['section' => 'hr', 'kind' => 'action', 'label' => 'تعديل الهيكل والإدارات'],
    'hr_place' => ['section' => 'hr', 'kind' => 'action', 'label' => 'تسكين الموظفين وتعديل بياناتهم'],
    'hr_hire' => ['section' => 'hr', 'kind' => 'action', 'label' => 'تعيين موظف'],
    'hr_position' => ['section' => 'hr', 'kind' => 'action', 'label' => 'إضافة وظيفة شاغرة'],
    'hr_leave' => ['section' => 'hr', 'kind' => 'action', 'label' => 'إنهاء الخدمة وإخلاء الطرف'],
    'hr_docs' => ['section' => 'hr', 'kind' => 'action', 'label' => 'العقود والأوراق'],
    'hr_export' => ['section' => 'hr', 'kind' => 'action', 'label' => 'تصدير Excel'],
    'hr_xl_export' => ['section' => 'hr', 'kind' => 'action', 'label' => 'تصدير بيانات Excel (نسخة كاملة)'],
    'hr_xl_import' => ['section' => 'hr', 'kind' => 'action', 'label' => 'استيراد Excel (إضافة الجديد)'],
    'hr_xl_update' => ['section' => 'hr', 'kind' => 'action', 'label' => 'تحديث البيانات الموجودة بالجملة من Excel'],
    'hr_salary' => ['section' => 'hr', 'kind' => 'action', 'label' => 'المرتبات والتأمينات'],
    'hr_settings' => ['section' => 'hr', 'kind' => 'action', 'label' => 'نسب التأمينات'],
    'hr_link_alerts' => ['section' => 'hr', 'kind' => 'action', 'label' => 'تنبيه الحسابات غير المربوطة (المديرون والموظفون الذين تتوقف طلباتهم)'],
    'hr_team_lead' => ['section' => 'hr', 'kind' => 'action', 'label' => 'تحديد التيم ليدر وفريقه (للعرض في الشجرة فقط)'],
    // ---- المستخدمين
    'pg_users' => ['section' => 'users', 'kind' => 'page', 'label' => 'المستخدمين'],
    'pg_titles' => ['section' => 'users', 'kind' => 'page', 'label' => 'الوظائف والصلاحيات'],
    'pg_log' => ['section' => 'users', 'kind' => 'page', 'label' => 'سجل العمليات'],
    'user_save' => ['section' => 'users', 'kind' => 'action', 'label' => 'إضافة وتعديل مستخدم'],
    'user_active' => ['section' => 'users', 'kind' => 'action', 'label' => 'تفعيل وإيقاف مستخدم'],
    'user_delete' => ['section' => 'users', 'kind' => 'action', 'label' => 'حذف مستخدم'],
    'title_save' => ['section' => 'users', 'kind' => 'action', 'label' => 'إضافة وتعديل وظيفة'],
    'user_impersonate' => ['section' => 'users', 'kind' => 'action', 'label' => 'الدخول باسم مستخدم آخر'],
];
// تحويل الصلاحيات القديمة للجديدة (للتحديث v30)
const LEGACY_PERMS = [
    'system' => ['pg_dashboard', 'pg_assets', 'assets_all'],
    'team' => ['pg_assets'],
    'edit' => ['item_add', 'item_edit', 'handover', 'ret', 'transfer', 'ack_upload', 'item_status'],
    'delete' => ['item_delete'],
    'excel' => ['pg_data', 'excel_import', 'excel_export'],
    'settings' => ['pg_types'],
    'maint' => ['pg_maint', 'maint_handle'],
    'self' => ['pg_mycustody', 'maint_request'],
    'users' => ['pg_users', 'pg_titles', 'user_save', 'user_active', 'user_delete', 'title_save'],
    'log' => ['pg_log'],
    'hr_view' => ['pg_hrorg'],
    'hr_structure' => ['hr_structure', 'pg_hrsetup'],
    'hr_place' => ['hr_place', 'hr_all', 'pg_hrsetup'],
    'hr_hire' => ['pg_hrhire', 'pg_hrpositions', 'hr_hire', 'hr_position'],
    'hr_leave' => ['pg_hrleave', 'hr_leave', 'pg_hrsetup'],
    'hr_docs' => ['hr_docs'],
    'hr_export' => ['hr_export'],
    'hr_salary' => ['hr_salary'],
    'hr_settings' => ['hr_settings', 'pg_hrsetup'],
    // طلبات الشراء كانت مفتوحة للكل
    'buy' => ['pg_purchases', 'pr_add', 'ec_add', 'fin_approve'],
];
function legacy_to_perms(array $old)
{
    $out = [];
    foreach (array_merge($old, ['buy']) as $k) {
        $out = array_merge($out, LEGACY_PERMS[$k] ?? (isset(PERMS[$k]) ? [$k] : []));
    }
    return array_values(array_unique($out));
}
// صلاحيات الفلوس في الـ HR: بتختفي خالص لو 'hr_money' مقفول
// ألوان الإدارات في شجرة الهيكل التنظيمي
const DEPT_COLORS = ['#0093e9', '#31c860', '#ff6a00', '#7b5ea7', '#f96a74', '#13a8a8', '#c99a06', '#5a6b7b', '#e91e63', '#3f51b5'];
const HR_MONEY_PERMS = ['hr_salary', 'hr_settings'];

function hr_money()
{
    return (bool)cfg('hr_money');
}

// الصلاحيات المتاحة في النسخة دي (من غير صلاحيات الفلوس لو مقفولة)
function perms_available()
{
    return hr_money() ? PERMS : array_diff_key(PERMS, array_flip(HR_MONEY_PERMS));
}

const SECTIONS = ['system' => 'الأصول', 'hr' => 'HR', 'finance' => 'الطلبات', 'users' => 'المستخدمين'];
// حالات طلب الصيانة: بانتظار المدير ← بانتظار اللجنة ← بانتظار بدء الصيانة (أسندته اللجنة لمنفّذ) ← جاري الصيانة (بدأ الـ IT أو المنفّذ، والجهاز «جاري الصيانة») ← تمت الصيانة
// وتنتهي كذلك بـ«مرفوض» (سبب إلزامي) أو «ملغى» (صاحب الطلب قبل موافقة المدير)
const MAINT_STATUSES = ['manager' => 'بانتظار موافقة المدير', 'committee' => 'بانتظار موافقة اللجنة', 'new' => 'بانتظار بدء الصيانة', 'in_progress' => 'جاري الصيانة', 'done' => 'تمت الصيانة', 'rejected' => 'مرفوض', 'cancelled' => 'ملغى'];

function cfg($key)
{
    global $CONFIG;
    return $CONFIG[$key] ?? null;
}

function now()
{
    return date('Y-m-d H:i:s');
}

function today()
{
    return date('Y-m-d');
}

function h($s)
{
    return htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8');
}

function db()
{
    static $pdo = null;
    if ($pdo) {
        return $pdo;
    }
    $c = cfg('db');
    if ($c['driver'] === 'mysql') {
        $m = $c['mysql'];
        $dsn = "mysql:host={$m['host']};port=" . ($m['port'] ?? 3306) . ";dbname={$m['name']};charset=utf8mb4";
        $pdo = new PDO($dsn, $m['user'], $m['pass'], [
            PDO::ATTR_EMULATE_PREPARES => false,          // استعلامات مُجهّزة حقيقية على السيرفر
            PDO::MYSQL_ATTR_MULTI_STATEMENTS => false,    // ممنوع أكتر من أمر في نفس الاستعلام
        ]);
        // وضع صارم (مفيش قص بيانات أو تواريخ صفرية بصمت)، والتوقيت ثابت، وكل أمر بيشوف آخر بيانات اتسجلت (مع قفل الصفوف)
        $pdo->exec("SET SESSION sql_mode = 'STRICT_TRANS_TABLES,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION,NO_ZERO_DATE,NO_ZERO_IN_DATE', time_zone = '+00:00'");
        $pdo->exec('SET SESSION TRANSACTION ISOLATION LEVEL READ COMMITTED');
    } else {
        $dir = dirname($c['sqlite_path']);
        if (!is_dir($dir)) {
            mkdir($dir, 0775, true);
        }
        $pdo = new PDO('sqlite:' . $c['sqlite_path']);
        $pdo->exec('PRAGMA foreign_keys = ON');
        $pdo->exec('PRAGMA journal_mode = WAL');
        $pdo->exec('PRAGMA busy_timeout = 5000');
    }
    $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
    $pdo->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);
    install_schema($pdo, $c['driver']);
    return $pdo;
}

const SCHEMA_VERSION = 44;

// ترقية القاعدة مرة واحدة حتى لو جم طلبين في نفس اللحظة (MySQL: قفل باسم؛ SQLite: الكتابة أصلًا واحدة واحدة)
function install_schema(PDO $pdo, $driver)
{
    try {
        if ((int)$pdo->query("SELECT v FROM meta WHERE k = 'schema_version'")->fetchColumn() >= SCHEMA_VERSION) {
            return;
        }
    } catch (PDOException $e) {
        // قاعدة جديدة
    }
    if ($driver !== 'mysql') {
        install_schema_run($pdo, $driver);
        return;
    }
    $lock = $pdo->quote(cfg('db')['mysql']['name'] . ':schema');
    if ((int)$pdo->query("SELECT GET_LOCK($lock, 120)")->fetchColumn() !== 1) {
        throw new RuntimeException('ترقية قاعدة البيانات شغّالة في طلب تاني');
    }
    try {
        install_schema_run($pdo, $driver);
    } finally {
        $pdo->query("SELECT RELEASE_LOCK($lock)");
    }
}

function install_schema_run(PDO $pdo, $driver)
{
    $v = 0;
    try {
        $v = (int)$pdo->query("SELECT v FROM meta WHERE k = 'schema_version'")->fetchColumn();
    } catch (PDOException $e) {
        // الجداول غير موجودة بعد
    }
    if ($v >= SCHEMA_VERSION) {
        return;
    }
    if ($v >= 1) {
        if ($v < 2) {
            // الإصدار 2: نوع الصنف (لاب توب / موبايل / شريحة) ومواصفاته
            $pdo->exec("ALTER TABLE items ADD COLUMN type VARCHAR(16) NOT NULL DEFAULT 'laptop'");
            $pdo->exec('ALTER TABLE items ADD COLUMN specs TEXT');
        }
        if ($v < 3) {
            // الإصدار 3: المدير الذي نفّذ العملية بالنيابة عن المستخدم (الدخول كمستخدم)
            $pdo->exec('ALTER TABLE activity_log ADD COLUMN impersonator_id INT');
        }
        if ($v < 4) {
            // الإصدار 4: ربط ماكينة POS بشريحة. الفهرس الفريد يمنع ربط الشريحة نفسها بأكثر من جهاز
            $pdo->exec('ALTER TABLE items ADD COLUMN linked_sim_id INT');
            $pdo->exec('CREATE UNIQUE INDEX idx_items_linked_sim ON items (linked_sim_id)');
        }
        if ($v < 5) {
            // الإصدار 5: الإقرار الورقي الموقّع (Scan) وإصداراته
            $pk = $driver === 'mysql' ? 'INT AUTO_INCREMENT PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
            $tbl = $driver === 'mysql' ? ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4' : '';
            $pdo->exec('ALTER TABLE handovers ADD COLUMN paper_scan_id INT');
            $pdo->exec('ALTER TABLE handovers ADD COLUMN paper_signed_on VARCHAR(10)');
            foreach (require __DIR__ . '/schema.php' as $sql) {
                if (preg_match('/handover_scans/', $sql)) {
                    $pdo->exec(str_replace(['{PK}', '{TBL}'], [$pk, $tbl], $sql));
                }
            }
        }
        if ($v < 6) {
            // الإصدار 6: أنواع الأصناف وحقولها في قاعدة البيانات علشان تتعدّل من "إعدادات الأصناف"
            $pk = $driver === 'mysql' ? 'INT AUTO_INCREMENT PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
            $tbl = $driver === 'mysql' ? ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4' : '';
            foreach (require __DIR__ . '/schema.php' as $sql) {
                if (preg_match('/TABLE IF NOT EXISTS item_types/', $sql)) {
                    $pdo->exec(str_replace(['{PK}', '{TBL}'], [$pk, $tbl], $sql));
                }
            }
            seed_item_types($pdo);
        }
        if ($v < 7) {
            // الإصدار 7: صلاحيات لكل مستخدم بدل الأدوار الثابتة. كل مستخدم بيحتفظ بنفس صلاحياته القديمة
            $pdo->exec('ALTER TABLE users ADD COLUMN perms TEXT');
            $pdo->exec("UPDATE users SET role = 'user', perms = '[\"system\",\"edit\",\"excel\"]' WHERE role = 'editor'");
            $pdo->exec("UPDATE users SET role = 'user', perms = '[\"system\"]' WHERE role = 'viewer'");
        }
        if ($v < 8) {
            // الإصدار 8: حساب دخول للموظف (مربوط ببياناته) وطلبات الصيانة من "عهدتي"
            $pk = $driver === 'mysql' ? 'INT AUTO_INCREMENT PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
            $tbl = $driver === 'mysql' ? ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4' : '';
            $pdo->exec('ALTER TABLE users ADD COLUMN employee_id INT');
            foreach (require __DIR__ . '/schema.php' as $sql) {
                if (preg_match('/maintenance_requests|idx_users_employee/', $sql)) {
                    $pdo->exec(str_replace(['{PK}', '{TBL}'], [$pk, $tbl], $sql));
                }
            }
        }
        if ($v < 9) {
            // الإصدار 9: موظف الـ IT بيحدد العطل ومدة الصيانة المتوقعة. الأعمدة موجودة في الجدول الجديد (لو اتعمل في الإصدار 8 بالشكل الجديد)
            $cols = $driver === 'mysql' ? array_column($pdo->query('SHOW COLUMNS FROM maintenance_requests')->fetchAll(PDO::FETCH_ASSOC), 'Field')
                : array_column($pdo->query('PRAGMA table_info(maintenance_requests)')->fetchAll(PDO::FETCH_ASSOC), 'name');
            foreach (['fault' => 'TEXT', 'expected_days' => 'INT', 'started_at' => 'VARCHAR(19)'] as $c => $t) {
                if (!in_array($c, $cols, true)) {
                    $pdo->exec("ALTER TABLE maintenance_requests ADD COLUMN $c $t");
                }
            }
        }
        if ($v < 10) {
            // الإصدار 10: الإهلاك (العمر الافتراضي لكل صنف بالشهور، وفاضي = العمر المعتاد للنوع)
            $pdo->exec('ALTER TABLE items ADD COLUMN useful_life_months INT');
            // العمر الافتراضي المعتاد للأنواع الأساسية (لاب توب 3 سنين...) لو مش متحدد، ويتغيّر من إعدادات الأصناف
            $seed = json_decode(file_get_contents(__DIR__ . '/types.json'), true);
            $up = $pdo->prepare('UPDATE item_types SET def = ? WHERE type_key = ?');
            foreach ($pdo->query('SELECT type_key, def FROM item_types')->fetchAll(PDO::FETCH_ASSOC) as $r) {
                $def = json_decode($r['def'], true);
                if (is_array($def) && !isset($def['life_months']) && !empty($seed[$r['type_key']]['life_months'])) {
                    $def['life_months'] = (int)$seed[$r['type_key']]['life_months'];
                    $up->execute([json_encode($def, JSON_UNESCAPED_UNICODE), $r['type_key']]);
                }
            }
        }
        if ($v < 11) {
            // الإصدار 11: فلاتر المواصفات. الأنواع الأساسية بتاخد الفلاتر المقترحة من types.json (لو الحقل لسه موجود)، وتتغير من إعدادات الأصناف
            $seed = json_decode(file_get_contents(__DIR__ . '/types.json'), true);
            $up = $pdo->prepare('UPDATE item_types SET def = ? WHERE type_key = ?');
            foreach ($pdo->query('SELECT type_key, def FROM item_types')->fetchAll(PDO::FETCH_ASSOC) as $r) {
                $def = json_decode($r['def'], true);
                if (is_array($def) && !isset($def['filters']) && !empty($seed[$r['type_key']]['filters'])) {
                    $keys = array_column($def['fields'] ?? [], 'key');
                    $def['filters'] = array_values(array_intersect($seed[$r['type_key']]['filters'], $keys));
                    $up->execute([json_encode($def, JSON_UNESCAPED_UNICODE), $r['type_key']]);
                }
            }
        }
        if ($v < 12) {
            // الإصدار 12: حالة العهدة بالمسميات الجديدة
            foreach (['متاحة' => ST_STORE, 'مسلمة' => ST_SERVICE, 'صيانة' => ST_MAINT, 'تالفة' => ST_SCRAP, 'مكهنة' => ST_SCRAP] as $from => $to) {
                $pdo->prepare('UPDATE items SET status = ? WHERE status = ?')->execute([$to, $from]);
            }
            // الأجهزة اللي عليها طلب صيانة الـ IT بدأ فيه وهي لسه مع الموظف: "جاري الصيانة"
            $pdo->prepare("UPDATE items SET status = ? WHERE status = ? AND id IN (SELECT m.item_id FROM maintenance_requests m
                JOIN custody c ON c.id = m.custody_id AND c.in_handover_id IS NULL WHERE m.status = 'in_progress')")->execute([ST_MAINT, ST_SERVICE]);
        }
        if ($v < 13) {
            // الإصدار 13: التوقيع ورقي بس. الأصناف اللي مع موظف وسند تسليمها لسه مالوش إقرار موقّع (ولا توقيع قديم) بقت "جاري التوقيع"
            $pdo->prepare('UPDATE items SET status = ? WHERE status = ? AND id IN (SELECT c.item_id FROM custody c JOIN handovers h ON h.id = c.out_handover_id
                WHERE c.in_handover_id IS NULL AND h.paper_scan_id IS NULL AND h.ack_at IS NULL)')->execute([ST_SIGN, ST_SERVICE]);
        }
        if ($v < 14) {
            // الإصدار 14: المرتجع بيستنى توقيع إقراره. الحالة اللي هيروح لها الصنف بعد التوقيع
            $pdo->exec('ALTER TABLE custody ADD COLUMN return_status VARCHAR(32)');
        }
        if ($v < 15) {
            // الإصدار 15: نظام الـ HR: الإدارات (شجرة) وتسكين الموظفين والمرتبات والتأمينات والتعيين وإخلاء الطرف
            $pk = $driver === 'mysql' ? 'INT AUTO_INCREMENT PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
            $tbl = $driver === 'mysql' ? ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4' : '';
            foreach (require __DIR__ . '/schema.php' as $sql) {
                if (preg_match('/TABLE IF NOT EXISTS departments/', $sql)) {
                    $pdo->exec(str_replace(['{PK}', '{TBL}'], [$pk, $tbl], $sql));
                }
            }
            $cols = $driver === 'mysql' ? array_column($pdo->query('SHOW COLUMNS FROM employees')->fetchAll(PDO::FETCH_ASSOC), 'Field')
                : array_column($pdo->query('PRAGMA table_info(employees)')->fetchAll(PDO::FETCH_ASSOC), 'name');
            foreach (['dept_id' => 'INT', 'is_manager' => 'INT NOT NULL DEFAULT 0', 'salary' => 'DECIMAL(12,2)', 'social_ins' => 'DECIMAL(12,2)',
                'health_ins' => 'DECIMAL(12,2)', 'hire_date' => 'VARCHAR(10)', 'hr_status' => "VARCHAR(32) NOT NULL DEFAULT 'نشط'", 'hr_onboard' => 'TEXT', 'hr_offboard' => 'TEXT'] as $c => $t) {
                if (!in_array($c, $cols, true)) {
                    $pdo->exec("ALTER TABLE employees ADD COLUMN $c $t");
                }
            }
            // الشجرة بتبدأ بالإدارة العليا، وتحتها الأقسام اللي كانت مكتوبة للموظفين
            $now = date('Y-m-d H:i:s');
            $pdo->prepare('INSERT INTO departments (name, parent_id, sort, created_at) VALUES (?, NULL, 0, ?)')->execute(['الإدارة العليا', $now]);
            $root = (int)$pdo->lastInsertId();
            $ins = $pdo->prepare('INSERT INTO departments (name, parent_id, sort, created_at) VALUES (?, ?, ?, ?)');
            $set = $pdo->prepare('UPDATE employees SET dept_id = ? WHERE department = ?');
            $n = 0;
            foreach ($pdo->query("SELECT DISTINCT department FROM employees WHERE department IS NOT NULL AND department <> '' ORDER BY department")->fetchAll(PDO::FETCH_COLUMN) as $dn) {
                $ins->execute([$dn, $root, ++$n * 10, $now]);
                $set->execute([(int)$pdo->lastInsertId(), $dn]);
            }
            $pdo->exec("UPDATE employees SET hr_status = 'ترك العمل' WHERE active = 0");
        }
        if ($v < 16) {
            // الإصدار 16: بروفايل الموظف: العقود (وتجديداتها) والأوراق والمستندات
            $pk = $driver === 'mysql' ? 'INT AUTO_INCREMENT PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
            $tbl = $driver === 'mysql' ? ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4' : '';
            foreach (require __DIR__ . '/schema.php' as $sql) {
                if (preg_match('/TABLE IF NOT EXISTS employee_(docs|contracts)/', $sql)) {
                    $pdo->exec(str_replace(['{PK}', '{TBL}'], [$pk, $tbl], $sql));
                }
            }
        }
        if ($v < 17) {
            // الإصدار 17: الوظائف (تايتل بصلاحياته بيتعلّم على المستخدم) وإيميل المستخدم
            $pk = $driver === 'mysql' ? 'INT AUTO_INCREMENT PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
            $tbl = $driver === 'mysql' ? ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4' : '';
            foreach (require __DIR__ . '/schema.php' as $sql) {
                if (preg_match('/TABLE IF NOT EXISTS job_titles/', $sql)) {
                    $pdo->exec(str_replace(['{PK}', '{TBL}'], [$pk, $tbl], $sql));
                }
            }
            $pdo->exec('ALTER TABLE users ADD COLUMN email VARCHAR(190)');
            $pdo->exec('ALTER TABLE users ADD COLUMN titles TEXT');
            seed_job_titles($pdo);
        }
        if ($v < 18) {
            // الإصدار 18: تقييم الموظفين (نسبة البونس السنوي) والحوافز الشهرية
            $pk = $driver === 'mysql' ? 'INT AUTO_INCREMENT PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
            $tbl = $driver === 'mysql' ? ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4' : '';
            foreach (require __DIR__ . '/schema.php' as $sql) {
                if (preg_match('/TABLE IF NOT EXISTS employee_(evaluations|incentives)|idx_eval_emp_year/', $sql)) {
                    $pdo->exec(str_replace(['{PK}', '{TBL}'], [$pk, $tbl], $sql));
                }
            }
            // الوظائف الجاهزة: مدير الإدارة بيقيّم فريقه، ومدير الموارد البشرية بيدير الحوافز والبونس
            foreach ([['مدير إدارة (عرض الهيكل)', 'hr_rate', 'مدير إدارة (تقييم فريقه)'], ['مدير الموارد البشرية', 'hr_incentives', null]] as [$name, $perm, $rename]) {
                $t = $pdo->prepare('SELECT id, perms FROM job_titles WHERE name = ?');
                $t->execute([$name]);
                if ($row = $t->fetch(PDO::FETCH_ASSOC)) {
                    $perms = json_decode((string)$row['perms'], true) ?: [];
                    $perms[] = $perm;
                    $pdo->prepare('UPDATE job_titles SET perms = ?, name = ? WHERE id = ?')->execute([json_encode(array_values(array_unique($perms))), $rename ?: $name, $row['id']]);
                }
            }
        }
        if ($v < 19) {
            // الإصدار 19: "تقييم أي موظف" صلاحية لوحدها (من غير فلوس)، ومدير الموارد البشرية بياخدها
            $t = $pdo->prepare('SELECT id, perms FROM job_titles WHERE name = ?');
            $t->execute(['مدير الموارد البشرية']);
            if ($row = $t->fetch(PDO::FETCH_ASSOC)) {
                $perms = json_decode((string)$row['perms'], true) ?: [];
                $perms[] = 'hr_rate_all';
                $pdo->prepare('UPDATE job_titles SET perms = ? WHERE id = ?')->execute([json_encode(array_values(array_unique($perms))), $row['id']]);
            }
        }
        if ($v < 20) {
            // الإصدار 20: مفيش حالة "تحت التعيين"، الموظف بيتعيّن نشط على طول
            $pdo->exec("UPDATE employees SET hr_status = 'نشط' WHERE hr_status = 'تحت التعيين'");
        }
        if ($v < 21) {
            // الإصدار 21: تصدير بيانات الموظفين صلاحية لوحدها، ووظائف الـ HR الجاهزة بتاخدها
            foreach (['مدير الموارد البشرية', 'أخصائي موارد بشرية'] as $name) {
                $t = $pdo->prepare('SELECT id, perms FROM job_titles WHERE name = ?');
                $t->execute([$name]);
                if ($row = $t->fetch(PDO::FETCH_ASSOC)) {
                    $perms = json_decode((string)$row['perms'], true) ?: [];
                    $perms[] = 'hr_export';
                    $pdo->prepare('UPDATE job_titles SET perms = ? WHERE id = ?')->execute([json_encode(array_values(array_unique($perms))), $row['id']]);
                }
            }
        }
        if ($v < 22) {
            // الإصدار 22: أي صنف أصل للمؤسسة، وبيبقى عهدة لما يتسلّم لموظف بس. فالصنف اللي حالته «في الخدمة» أو «جاري الصيانة»
            // من غير ما يكون مع موظف (من تقسيمة «أصل مؤسسة» اللي اتلغت) بيرجع «المخزن»، والعلامة بتتشال من تعريف النوع
            $pdo->prepare('UPDATE items SET status = ? WHERE status IN (?, ?) AND NOT EXISTS (SELECT 1 FROM custody c WHERE c.item_id = items.id AND c.in_handover_id IS NULL)')
                ->execute([ST_STORE, ST_SERVICE, ST_MAINT]);
            foreach ($pdo->query('SELECT id, def FROM item_types')->fetchAll(PDO::FETCH_ASSOC) as $t) {
                $def = json_decode($t['def'], true);
                if (is_array($def) && array_key_exists('org', $def)) {
                    unset($def['org']);
                    $pdo->prepare('UPDATE item_types SET def = ? WHERE id = ?')->execute([json_encode($def, JSON_UNESCAPED_UNICODE), $t['id']]);
                }
            }
        }
        if ($v < 23) {
            // الإصدار 23: الصلاحيات بقت 4 أنواع ثابتة. كل مستخدم بيتحول للنوع الأقرب لصلاحياته القديمة:
            // اللي كان بيدير المستخدمين أو الـ HR = HR (كل الصلاحيات)، واللي بيسلّم عهد أو بيتابع الصيانة أو الإعدادات = IT،
            // واللي بيقيّم فريقه أو بيشوف الهيكل = مدير، والباقي = موظف
            foreach ($pdo->query("SELECT id, role, perms FROM users WHERE role <> 'admin'")->fetchAll(PDO::FETCH_ASSOC) as $u) {
                $p = json_decode((string)$u['perms'], true) ?: [];
                $has = function (array $keys) use ($p) { return (bool)array_intersect($keys, $p); };
                $role = $has(['users', 'hr_structure', 'hr_place', 'hr_hire', 'hr_leave', 'hr_docs', 'hr_salary', 'hr_incentives', 'hr_settings', 'hr_rate_all']) ? 'admin'
                    : ($has(['edit', 'maint', 'excel', 'delete', 'settings']) ? 'it' : ($has(['hr_rate', 'hr_view', 'system']) ? 'manager' : 'employee'));
                $pdo->prepare('UPDATE users SET role = ?, perms = NULL, titles = NULL WHERE id = ?')->execute([$role, $u['id']]);
            }
        }
        if ($v < 24) {
            // الإصدار 24: لون لكل إدارة في الهيكل التنظيمي (فاضي = لون تلقائي)
            $pdo->exec('ALTER TABLE departments ADD COLUMN color VARCHAR(16)');
        }
        if ($v < 25) {
            // الإصدار 25: الوظائف اللي جاري التعيين عليها (وظيفة في الهيكل لسه مالهاش موظف)
            $pk = $driver === 'mysql' ? 'INT AUTO_INCREMENT PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
            $pdo->exec("CREATE TABLE IF NOT EXISTS positions (id $pk, dept_id INT NOT NULL, title VARCHAR(190) NOT NULL, is_manager INT NOT NULL DEFAULT 0,
                notes TEXT, created_by INT, created_at VARCHAR(19) NOT NULL)");
        }
        if ($v < 26) {
            // الإصدار 26: طلبات الشراء (بنفس تعريف schema.php)
            $pk = $driver === 'mysql' ? 'INT AUTO_INCREMENT PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
            $tbl = $driver === 'mysql' ? ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4' : '';
            foreach (require __DIR__ . '/schema.php' as $sql) {
                if (preg_match('/purchase_request|idx_pr_/', $sql)) {
                    try {
                        $pdo->exec(str_replace(['{PK}', '{TBL}'], [$pk, $tbl], $sql));
                    } catch (PDOException $e) {
                        if (!preg_match('/^CREATE (UNIQUE )?INDEX/i', $sql)) {
                            throw $e;
                        }
                    }
                }
            }
        }
        if ($v < 27) {
            // الإصدار 27: نظام المشتريات والمصروفات: نوع الطلب (شراء / استرداد مصروفات)، وتاريخ الدفع لكل مصروف.
            // الطلبات اللي كانت مستنية تنفيذ الإدارة بتروح للتنفيذ زي ما هي
            $pdo->exec("ALTER TABLE purchase_requests ADD COLUMN kind VARCHAR(16) NOT NULL DEFAULT 'purchase'");
            $pdo->exec('ALTER TABLE purchase_request_items ADD COLUMN spent_on VARCHAR(10)');
            $pdo->exec("UPDATE purchase_requests SET status = 'exec' WHERE status = 'admin'");
            $pdo->exec("UPDATE purchase_requests SET rejected_stage = 'exec' WHERE rejected_stage = 'admin'");
        }
        if ($v < 28) {
            // الإصدار 28: رجوع الصلاحيات بالقطعة لكل مستخدم والوظائف كقوالب. حسابات المدير والـ IT والموظف
            // بتتحول لـ «مستخدم» بنفس صلاحياتها بالظبط، ووظيفة بنفس الاسم علشان تفضل باينة في الجدول
            $map = ['manager' => ['مدير', ['team', 'hr_view', 'self']], 'it' => ['IT', ['system', 'edit', 'maint', 'self']], 'employee' => ['موظف', ['self']]];
            // (الأسماء القديمة بتفضل لحد ما الإصدار 30 يحوّلها للصلاحيات الجديدة)
            $valid = array_merge(array_keys(PERMS), array_keys(LEGACY_PERMS), ['users', 'pg_purchases', 'pg_maint']);
            foreach ($pdo->query('SELECT id, perms FROM job_titles')->fetchAll(PDO::FETCH_ASSOC) as $t) {
                $p = array_values(array_intersect($valid, json_decode((string)$t['perms'], true) ?: []));
                $pdo->prepare('UPDATE job_titles SET perms = ? WHERE id = ?')->execute([json_encode($p), $t['id']]);
            }
            foreach ($map as $role => [$title, $perms]) {
                $tid = $pdo->prepare('SELECT id FROM job_titles WHERE name = ?');
                $tid->execute([$title]);
                $tid = $tid->fetchColumn();
                if (!$tid) {
                    $pdo->prepare('INSERT INTO job_titles (name, perms, sort, created_at) VALUES (?, ?, ?, ?)')->execute([$title, json_encode($perms), 5, date('Y-m-d H:i:s')]);
                    $tid = $pdo->lastInsertId();
                }
                $st = $pdo->prepare('SELECT id, employee_id FROM users WHERE role = ?');
                $st->execute([$role]);
                foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $u) {
                    $p = $u['employee_id'] ? $perms : array_values(array_diff($perms, ['self']));
                    $pdo->prepare("UPDATE users SET role = 'user', perms = ?, titles = ? WHERE id = ?")->execute([json_encode($p), json_encode([(int)$tid]), $u['id']]);
                }
            }
        }
        if ($v < 29) {
            // الإصدار 29: مفيش نوع «المدير التنفيذي (كل الصلاحيات)». حساباته بتتحول لمستخدم بكل الصلاحيات
            // من خلال وظيفة «المدير التنفيذي» (وتقدر تعدّل صلاحياتها من «الوظائف والصلاحيات»)
            $all = array_keys(PERMS);
            $st = $pdo->query("SELECT id, employee_id FROM users WHERE role = 'ceo'")->fetchAll(PDO::FETCH_ASSOC);
            if ($st) {
                $tid = $pdo->prepare('SELECT id FROM job_titles WHERE name = ?');
                $tid->execute(['المدير التنفيذي']);
                $tid = $tid->fetchColumn();
                if (!$tid) {
                    $pdo->prepare('INSERT INTO job_titles (name, perms, sort, created_at) VALUES (?, ?, ?, ?)')->execute(['المدير التنفيذي', json_encode($all), 1, date('Y-m-d H:i:s')]);
                    $tid = $pdo->lastInsertId();
                }
                foreach ($st as $u) {
                    $p = $u['employee_id'] ? $all : array_values(array_diff($all, ['self']));
                    $pdo->prepare("UPDATE users SET role = 'user', perms = ?, titles = ? WHERE id = ?")->execute([json_encode($p), json_encode([(int)$tid]), $u['id']]);
                }
            }
        }
        if ($v < 30) {
            // الإصدار 30: الصلاحيات بقت «صفحات» و«إجراءات» لكل نظام. كل مستخدم ووظيفة بيتحولوا للصلاحيات الجديدة
            // اللي بتعمل نفس الحاجة بالظبط. وأعضاء اللجنة ومسؤولي الشراء والصرف (من إعدادات اللجنة) بياخدوا صلاحياتهم
            foreach ($pdo->query("SELECT id, perms FROM users WHERE role <> 'admin'")->fetchAll(PDO::FETCH_ASSOC) as $u) {
                $pdo->prepare('UPDATE users SET perms = ? WHERE id = ?')->execute([json_encode(legacy_to_perms(json_decode((string)$u['perms'], true) ?: [])), $u['id']]);
            }
            foreach ($pdo->query('SELECT id, perms FROM job_titles')->fetchAll(PDO::FETCH_ASSOC) as $t) {
                $old = json_decode((string)$t['perms'], true) ?: [];
                $new = [];
                foreach ($old as $k) {
                    $new = array_merge($new, LEGACY_PERMS[$k] ?? (isset(PERMS[$k]) ? [$k] : []));
                }
                $pdo->prepare('UPDATE job_titles SET perms = ? WHERE id = ?')->execute([json_encode(array_values(array_unique($new))), $t['id']]);
            }
            $fc = json_decode((string)$pdo->query("SELECT v FROM meta WHERE k = 'fin_committee'")->fetchColumn(), true) ?: [];
            $grant = function ($ids, $add) use ($pdo) {
                foreach ((array)$ids as $id) {
                    $st = $pdo->prepare("SELECT perms FROM users WHERE id = ? AND role <> 'admin'");
                    $st->execute([(int)$id]);
                    if (($p = $st->fetchColumn()) !== false) {
                        $p = array_values(array_unique(array_merge(json_decode((string)$p, true) ?: [], $add)));
                        $pdo->prepare('UPDATE users SET perms = ? WHERE id = ?')->execute([json_encode($p), (int)$id]);
                    }
                }
            };
            $grant($fc['members'] ?? [], ['fin_vote', 'fin_all', 'pg_committee']);
            $grant($fc['purchase_exec'] ?? [], ['pr_done', 'fin_all']);
            $grant($fc['expense_exec'] ?? [], ['ec_done', 'fin_all']);
        }
        if ($v < 31) {
            // الإصدار 31: صفحة «استرداد المصروفات» اتدمجت في صفحة «الطلبات»، فاللي كان بيشوفها بيشوف «الطلبات»
            foreach (['users', 'job_titles'] as $tb) {
                foreach ($pdo->query("SELECT id, perms FROM $tb WHERE perms LIKE '%pg_expenses%'")->fetchAll(PDO::FETCH_ASSOC) as $r) {
                    $p = json_decode((string)$r['perms'], true) ?: [];
                    $p = array_values(array_unique(array_merge(array_diff($p, ['pg_expenses']), ['pg_purchases'])));
                    $pdo->prepare("UPDATE $tb SET perms = ? WHERE id = ?")->execute([json_encode($p), $r['id']]);
                }
            }
        }
        if ($v < 32) {
            // الإصدار 32: تصنيف لكل طلب (شراء / استرداد) ونوع العطل لطلب الصيانة، من قوائم «إعدادات الطلبات»
            $pdo->exec('ALTER TABLE purchase_requests ADD COLUMN category VARCHAR(100)');
            $pdo->exec('ALTER TABLE maintenance_requests ADD COLUMN category VARCHAR(100)');
        }
        if ($v < 33) {
            // الإصدار 33: أعضاء اللجنة ومنفذو الطلبات بقوا بالاسم في «إعدادات الطلبات» بدل الصلاحيات.
            // عضو واحد من اللجنة بيقرر ويسند الطلب لمنفّذ، وطلب الصيانة بقى بيعدّي على المدير واللجنة زي الشراء
            foreach (['committee_user_id INT', 'committee_at VARCHAR(19)', 'committee_note TEXT', 'assigned_to INT'] as $c) {
                $pdo->exec("ALTER TABLE purchase_requests ADD COLUMN $c");
            }
            foreach (['manager_user_id INT', 'manager_at VARCHAR(19)', 'manager_note TEXT', 'committee_user_id INT', 'committee_at VARCHAR(19)', 'committee_note TEXT', 'assigned_to INT', 'rejected_by INT', 'rejected_stage VARCHAR(16)'] as $c) {
                $pdo->exec("ALTER TABLE maintenance_requests ADD COLUMN $c");
            }
            $people = ['committee' => [], 'executors' => []];
            $old = ['fin_vote', 'pr_done', 'ec_done', 'pg_committee'];
            foreach ($pdo->query("SELECT id, perms FROM users WHERE active = 1 AND role <> 'admin' ORDER BY id")->fetchAll(PDO::FETCH_ASSOC) as $u) {
                $p = json_decode((string)$u['perms'], true) ?: [];
                if (in_array('fin_vote', $p, true)) {
                    $people['committee'][] = (int)$u['id'];
                }
                if (array_intersect(['pr_done', 'ec_done'], $p)) {
                    $people['executors'][] = (int)$u['id'];
                }
            }
            foreach (['users', 'job_titles'] as $tb) {
                foreach ($pdo->query("SELECT id, perms FROM $tb")->fetchAll(PDO::FETCH_ASSOC) as $r) {
                    $p = json_decode((string)$r['perms'], true) ?: [];
                    if (array_intersect($old, $p)) {
                        $pdo->prepare("UPDATE $tb SET perms = ? WHERE id = ?")->execute([json_encode(array_values(array_diff($p, $old))), $r['id']]);
                    }
                }
            }
            $pdo->prepare('INSERT INTO meta (k, v) VALUES (?, ?)')->execute(['fin_people', json_encode($people)]);
        }
        if ($v < 34) {
            // الإصدار 34: كل زرار في الطلبات بقى له صلاحية: إلغاء الطلب والطباعة لكل اللي بيشوفوا «الطلبات»،
            // و«قرار اللجنة» لأعضاء اللجنة الحاليين، و«تم التنفيذ» للمنفذين الحاليين، علشان محدش يخسر حاجة كان بيعملها
            $people = json_decode((string)$pdo->query("SELECT v FROM meta WHERE k = 'fin_people'")->fetchColumn(), true) ?: [];
            foreach (['users', 'job_titles'] as $tb) {
                foreach ($pdo->query("SELECT id, perms FROM $tb")->fetchAll(PDO::FETCH_ASSOC) as $r) {
                    $p = json_decode((string)$r['perms'], true) ?: [];
                    $add = in_array('pg_purchases', $p, true) ? ['pr_cancel', 'pr_print'] : [];
                    if ($tb === 'users' && in_array((int)$r['id'], array_map('intval', $people['committee'] ?? []), true)) {
                        $add[] = 'fin_decide';
                    }
                    if ($tb === 'users' && in_array((int)$r['id'], array_map('intval', $people['executors'] ?? []), true)) {
                        $add[] = 'fin_execute';
                    }
                    if ($add && array_diff($add, $p)) {
                        $pdo->prepare("UPDATE $tb SET perms = ? WHERE id = ?")->execute([json_encode(array_values(array_unique(array_merge($p, $add)))), $r['id']]);
                    }
                }
            }
        }
        if ($v < 35) {
            // مدير النظام بقى مستخدم عادي متعلّم له كل الصلاحيات (تقدر تشيل منه أي صلاحية زي أي مستخدم)
            $st = $pdo->prepare("UPDATE users SET role = 'user', perms = ? WHERE id = ?");
            foreach ($pdo->query("SELECT id, employee_id FROM users WHERE role <> 'user'")->fetchAll(PDO::FETCH_ASSOC) as $u) {
                // «عهدتي» تتطلب ربط الحساب بموظف
                $st->execute([json_encode(array_values(array_diff(array_keys(PERMS), $u['employee_id'] ? [] : ['pg_mycustody']))), $u['id']]);
            }
        }
        if ($v < 37) {
            // الإصدار 37 (36 استُخدم في تعديل أُلغي، فقد تكون قاعدة البيانات عليه بالفعل): تاريخ الحالة الحالية للصنف (يظهر تحت الحالة في صفحة الأصول). القديم يُستنتج من السجل:
            // مع موظف = تاريخ التسليم، في الصيانة = بدء الصيانة، غير ذلك = آخر إرجاع أو آخر تغيير يدوي من السجل، وإلا تاريخ الإضافة
            try {
                $pdo->query('SELECT status_at FROM items LIMIT 1');
            } catch (PDOException $e) {
                $pdo->exec('ALTER TABLE items ADD COLUMN status_at VARCHAR(19)');
            }
            $one = function ($sql, $args) use ($pdo) { $st = $pdo->prepare($sql); $st->execute($args); return $st->fetchColumn() ?: null; };
            $set = $pdo->prepare('UPDATE items SET status_at = ? WHERE id = ?');
            foreach ($pdo->query('SELECT id, status, created_at FROM items')->fetchAll(PDO::FETCH_ASSOC) as $it) {
                $c = $pdo->prepare('SELECT assigned_at, returned_at, in_handover_id FROM custody WHERE item_id = ? ORDER BY id DESC LIMIT 1');
                $c->execute([$it['id']]);
                $c = $c->fetch(PDO::FETCH_ASSOC);
                if ($it['status'] === ST_MAINT && ($m = $one("SELECT started_at FROM maintenance_requests WHERE item_id = ? AND status = 'in_progress' ORDER BY id DESC LIMIT 1", [$it['id']]))) {
                    $at = $m;
                } elseif ($c && !$c['in_handover_id']) {
                    $at = $c['assigned_at'];
                } else {
                    // آخر إرجاع، أو آخر تغيير حالة يدوي (هالك / مفقود / إرجاع للمخزن) أيهما أحدث
                    $log = $one("SELECT MAX(created_at) FROM activity_log WHERE entity = 'item' AND entity_id = ? AND action IN ('تغيير حالة صنف', 'إرجاع صنف مفقود للمخزن')", [$it['id']]);
                    $ret = $c ? ($c['returned_at'] ?: null) : null;
                    $at = max((string)$log, (string)$ret) ?: $it['created_at'];
                }
                $set->execute([$at, $it['id']]);
            }
        }
        if ($v < 38) {
            // الإصدار 38: مرفقات الطلبات (فواتير وإيصالات)، وصلاحية «إرفاق فواتير وملفات بطلبه» لكل من يقدّم طلبات
            $pk = $driver === 'mysql' ? 'INT AUTO_INCREMENT PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
            $tbl = $driver === 'mysql' ? ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4' : '';
            foreach (require __DIR__ . '/schema.php' as $sql) {
                if (preg_match('/TABLE IF NOT EXISTS purchase_request_files|idx_pr_files/', $sql)) {
                    try {
                        $pdo->exec(str_replace(['{PK}', '{TBL}'], [$pk, $tbl], $sql));
                    } catch (PDOException $e) {
                        // الفهرس موجود بالفعل
                    }
                }
            }
            foreach (['users', 'job_titles'] as $tb) {
                foreach ($pdo->query("SELECT id, perms FROM $tb")->fetchAll(PDO::FETCH_ASSOC) as $r) {
                    $p = json_decode((string)$r['perms'], true) ?: [];
                    if (array_intersect(['pr_add', 'ec_add'], $p) && !in_array('pr_attach', $p, true)) {
                        $p[] = 'pr_attach';
                        $pdo->prepare("UPDATE $tb SET perms = ? WHERE id = ?")->execute([json_encode(array_values($p)), $r['id']]);
                    }
                }
            }
        }
        if ($v < 39) {
            // الإصدار 39: صفحة «استيراد وتصدير Excel» في المشتريات والـ HR. صلاحياتها لمن معه كل صلاحيات النظام نفسه حاليًا (مسؤول النظام)
            $new = ['finance' => ['pg_findata', 'fin_xl_export', 'fin_xl_import'], 'hr' => ['pg_hrdata', 'hr_xl_export', 'hr_xl_import', 'hr_xl_update']];
            foreach (['users', 'job_titles'] as $tb) {
                foreach ($pdo->query("SELECT id, perms FROM $tb")->fetchAll(PDO::FETCH_ASSOC) as $r) {
                    $p = json_decode((string)$r['perms'], true) ?: [];
                    $add = [];
                    foreach ($new as $sec => $keys) {
                        $old = array_diff(array_keys(array_filter(PERMS, function ($d) use ($sec) { return $d['section'] === $sec; })), $keys, HR_MONEY_PERMS);
                        if (!array_diff($old, $p)) {
                            $add = array_merge($add, $keys);
                        }
                    }
                    if (array_diff($add, $p)) {
                        $pdo->prepare("UPDATE $tb SET perms = ? WHERE id = ?")->execute([json_encode(array_values(array_unique(array_merge($p, $add)))), $r['id']]);
                    }
                }
            }
        }
        if ($v < 40) {
            // الإصدار 40: صفحة «الطلبات» اتقسمت لأربع صفحات (طلباتي، طلبات الفريق، اللجنة، التنفيذ) وصفحة الـ IT بقت تبويب الصيانة في «التنفيذ».
            // كل واحد بياخد الصفحات اللي كان بيشتغل فيها فعلًا من صلاحياته القديمة
            foreach (['users', 'job_titles'] as $tb) {
                foreach ($pdo->query("SELECT id, perms FROM $tb")->fetchAll(PDO::FETCH_ASSOC) as $r) {
                    $p = json_decode((string)$r['perms'], true) ?: [];
                    $has = function ($k) use ($p) { return in_array($k, $p, true); };
                    $add = [];
                    if ($has('pg_purchases')) {
                        $add[] = 'pg_req_mine';
                        if ($has('fin_approve') || $has('fin_all') || $has('req_admin')) {
                            $add[] = 'pg_req_team';
                        }
                        if ($has('fin_decide') || $has('fin_all') || $has('req_admin')) {
                            $add[] = 'pg_req_committee';
                        }
                        if ($has('fin_execute') || $has('fin_all') || $has('req_admin')) {
                            array_push($add, 'pg_req_exec', 'exec_purchase', 'exec_expense', 'exec_maint');
                        }
                    }
                    if ($has('pg_maint')) {
                        array_push($add, 'pg_req_exec', 'exec_maint', 'maint_all');
                    }
                    if ($add || $has('pg_purchases') || $has('pg_maint')) {
                        $p = array_values(array_unique(array_merge(array_diff($p, ['pg_purchases', 'pg_maint']), $add)));
                        $pdo->prepare("UPDATE $tb SET perms = ? WHERE id = ?")->execute([json_encode($p), $r['id']]);
                    }
                }
            }
        }
        if ($v < 41) {
            // الإصدار 41: تنبيه الحسابات غير المربوطة في «الهيكل التنظيمي» لمن معه «مشاهدة كل الموظفين»
            foreach (['users', 'job_titles'] as $tb) {
                foreach ($pdo->query("SELECT id, perms FROM $tb")->fetchAll(PDO::FETCH_ASSOC) as $r) {
                    $p = json_decode((string)$r['perms'], true) ?: [];
                    if (in_array('hr_all', $p, true) && in_array('pg_hrorg', $p, true) && !in_array('hr_link_alerts', $p, true)) {
                        $p[] = 'hr_link_alerts';
                        $pdo->prepare("UPDATE $tb SET perms = ? WHERE id = ?")->execute([json_encode(array_values($p)), $r['id']]);
                    }
                }
            }
        }
        if ($v < 42) {
            // الإصدار 42: التيم ليدر (معلومة للعرض في الشجرة فقط)، والصلاحية لمن معه «تسكين الموظفين»
            $cols = $driver === 'mysql' ? array_column($pdo->query('SHOW COLUMNS FROM employees')->fetchAll(PDO::FETCH_ASSOC), 'Field')
                : array_column($pdo->query('PRAGMA table_info(employees)')->fetchAll(PDO::FETCH_ASSOC), 'name');
            if (!in_array('is_team_lead', $cols, true)) {
                $pdo->exec('ALTER TABLE employees ADD COLUMN is_team_lead INT NOT NULL DEFAULT 0');
            }
            if (!in_array('team_lead_id', $cols, true)) {
                $pdo->exec('ALTER TABLE employees ADD COLUMN team_lead_id INT');
            }
            foreach (['users', 'job_titles'] as $tb) {
                foreach ($pdo->query("SELECT id, perms FROM $tb")->fetchAll(PDO::FETCH_ASSOC) as $r) {
                    $p = json_decode((string)$r['perms'], true) ?: [];
                    if (in_array('hr_place', $p, true) && !in_array('hr_team_lead', $p, true)) {
                        $p[] = 'hr_team_lead';
                        $pdo->prepare("UPDATE $tb SET perms = ? WHERE id = ?")->execute([json_encode(array_values($p)), $r['id']]);
                    }
                }
            }
        }
        if ($v < 43) {
            // الإصدار 43: أمان الدخول (إلغاء الجلسات، التحقق بخطوتين، الحد من محاولات الدخول)
            if ($driver === 'mysql') {
                // قيم الإعدادات (زي قوائم الطلبات) أطول من 255 حرف
                $pdo->exec('ALTER TABLE meta MODIFY v TEXT');
            }
            $cols = $driver === 'mysql' ? array_column($pdo->query('SHOW COLUMNS FROM users')->fetchAll(PDO::FETCH_ASSOC), 'Field')
                : array_column($pdo->query('PRAGMA table_info(users)')->fetchAll(PDO::FETCH_ASSOC), 'name');
            foreach (['sess_ver' => 'INT NOT NULL DEFAULT 0', 'totp_secret' => 'TEXT', 'totp_enabled' => 'INT NOT NULL DEFAULT 0',
                'totp_last' => 'INT NOT NULL DEFAULT 0', 'password_changed_at' => 'VARCHAR(19)'] as $c => $t) {
                if (!in_array($c, $cols, true)) {
                    $pdo->exec("ALTER TABLE users ADD COLUMN $c $t");
                }
            }
            $pk = $driver === 'mysql' ? 'INT AUTO_INCREMENT PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
            $tbl = $driver === 'mysql' ? ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4' : '';
            $pdo->exec("CREATE TABLE IF NOT EXISTS login_attempts (id $pk, username VARCHAR(64) NOT NULL, ip VARCHAR(64) NOT NULL, created_at VARCHAR(19) NOT NULL)$tbl");
            foreach (['CREATE INDEX idx_login_attempts ON login_attempts (username, ip, created_at)', 'CREATE INDEX idx_login_attempts_ip ON login_attempts (ip, created_at)',
                'CREATE INDEX idx_log_created ON activity_log (created_at)'] as $sql) {
                try {
                    $pdo->exec($sql);
                } catch (PDOException $e) {
                    // موجود بالفعل
                }
            }
            // أي حساب لسه بكلمة المرور الافتراضية القديمة admin123 لازم يغيّرها عند الدخول
            foreach ($pdo->query("SELECT id, password_hash FROM users WHERE username = 'admin'")->fetchAll(PDO::FETCH_ASSOC) as $r) {
                if (password_verify('admin123', $r['password_hash'])) {
                    $pdo->prepare('UPDATE users SET must_change = 1 WHERE id = ?')->execute([$r['id']]);
                }
            }
        }
        if ($v < 44 && $driver === 'mysql') {
            // الإصدار 44: مفاتيح أجنبية على MySQL (أي ربط ببيانات مش موجودة بيتسجل في meta ومايتضافش قيده)
            apply_foreign_keys($pdo);
        }
        $pdo->exec("UPDATE meta SET v = '" . SCHEMA_VERSION . "' WHERE k = 'schema_version'");
        return;
    }
    $pk = $driver === 'mysql' ? 'INT AUTO_INCREMENT PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
    $tbl = $driver === 'mysql' ? ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4' : '';
    foreach (require __DIR__ . '/schema.php' as $sql) {
        $sql = str_replace(['{PK}', '{TBL}'], [$pk, $tbl], $sql);
        try {
            $pdo->exec($sql);
        } catch (PDOException $e) {
            if (!preg_match('/^CREATE (UNIQUE )?INDEX/i', $sql)) {
                throw $e;
            }
        }
    }
    // مفيش مستخدم افتراضي: أول مدير بيتعمل من الخادم بالأمر php tools/create-admin.php
    seed_item_types($pdo);
    seed_job_titles($pdo);
    // نظام الـ HR: الشجرة بتبدأ بالإدارة العليا
    if (!(int)$pdo->query('SELECT COUNT(*) FROM departments')->fetchColumn()) {
        $pdo->prepare('INSERT INTO departments (name, parent_id, sort, created_at) VALUES (?, NULL, 0, ?)')->execute(['الإدارة العليا', now()]);
    }
    if ($driver === 'mysql') {
        apply_foreign_keys($pdo);
    }
    $pdo->prepare('INSERT INTO meta (k, v) VALUES (?, ?)')->execute(['schema_version', (string)SCHEMA_VERSION]);
}

// العلاقات بين الجداول: [الجدول, العمود, الجدول الأصل, عند حذف الأصل]
// RESTRICT = مايتحذفش الأصل طول ما فيه بيانات مرتبطة بيه (السيستم أصلًا بيوقف بدل ما يحذف)
// SET NULL = الربط بيتشال بس (زي حساب مستخدم مربوط بموظف اتحذف)
function foreign_key_defs()
{
    return [
        ['users', 'employee_id', 'employees', 'SET NULL'],
        ['employees', 'dept_id', 'departments', 'SET NULL'],
        ['employees', 'team_lead_id', 'employees', 'SET NULL'],
        ['employee_contracts', 'employee_id', 'employees', 'RESTRICT'],
        ['employee_contracts', 'uploaded_by', 'users', 'SET NULL'],
        ['employee_docs', 'employee_id', 'employees', 'RESTRICT'],
        ['employee_docs', 'uploaded_by', 'users', 'SET NULL'],
        ['employee_evaluations', 'employee_id', 'employees', 'RESTRICT'],
        ['employee_evaluations', 'rated_by', 'users', 'SET NULL'],
        ['employee_incentives', 'employee_id', 'employees', 'RESTRICT'],
        ['employee_incentives', 'created_by', 'users', 'SET NULL'],
        ['departments', 'parent_id', 'departments', 'RESTRICT'],
        ['positions', 'dept_id', 'departments', 'RESTRICT'],
        ['positions', 'created_by', 'users', 'SET NULL'],
        ['items', 'category_id', 'categories', 'RESTRICT'],
        ['items', 'linked_sim_id', 'items', 'RESTRICT'],
        ['handovers', 'employee_id', 'employees', 'RESTRICT'],
        ['handovers', 'created_by', 'users', 'RESTRICT'],
        ['handovers', 'paper_scan_id', 'handover_scans', 'RESTRICT'],
        ['handover_scans', 'handover_id', 'handovers', 'RESTRICT'],
        ['handover_scans', 'employee_id', 'employees', 'RESTRICT'],
        ['handover_scans', 'uploaded_by', 'users', 'RESTRICT'],
        ['handover_scans', 'replaced_by', 'handover_scans', 'RESTRICT'],
        ['custody', 'item_id', 'items', 'RESTRICT'],
        ['custody', 'employee_id', 'employees', 'RESTRICT'],
        ['custody', 'out_handover_id', 'handovers', 'RESTRICT'],
        ['custody', 'in_handover_id', 'handovers', 'RESTRICT'],
        ['activity_log', 'user_id', 'users', 'RESTRICT'],
        ['activity_log', 'impersonator_id', 'users', 'RESTRICT'],
        ['maintenance_requests', 'item_id', 'items', 'RESTRICT'],
        ['maintenance_requests', 'employee_id', 'employees', 'RESTRICT'],
        ['maintenance_requests', 'custody_id', 'custody', 'RESTRICT'],
        ['maintenance_requests', 'requested_by', 'users', 'RESTRICT'],
        ['maintenance_requests', 'handled_by', 'users', 'RESTRICT'],
        ['maintenance_requests', 'manager_user_id', 'users', 'RESTRICT'],
        ['maintenance_requests', 'committee_user_id', 'users', 'RESTRICT'],
        ['maintenance_requests', 'assigned_to', 'users', 'RESTRICT'],
        ['maintenance_requests', 'rejected_by', 'users', 'RESTRICT'],
        ['purchase_requests', 'employee_id', 'employees', 'RESTRICT'],
        ['purchase_requests', 'user_id', 'users', 'RESTRICT'],
        ['purchase_requests', 'maint_id', 'maintenance_requests', 'RESTRICT'],
        ['purchase_requests', 'manager_user_id', 'users', 'RESTRICT'],
        ['purchase_requests', 'committee_user_id', 'users', 'RESTRICT'],
        ['purchase_requests', 'assigned_to', 'users', 'RESTRICT'],
        ['purchase_requests', 'done_by', 'users', 'RESTRICT'],
        ['purchase_requests', 'rejected_by', 'users', 'RESTRICT'],
        ['purchase_request_items', 'request_id', 'purchase_requests', 'CASCADE'],
        ['purchase_request_files', 'request_id', 'purchase_requests', 'CASCADE'],
        ['purchase_request_files', 'item_id', 'purchase_request_items', 'SET NULL'],
        ['purchase_request_files', 'uploaded_by', 'users', 'RESTRICT'],
    ];
}

// بيضيف القيود الناقصة بس. أي عمود فيه قيم بتشاور على صف مش موجود بيتساب من غير قيد ويتسجل في meta (fk_issues)
// علشان مدير النظام يراجعه بـ php tools/db-check.php — مفيش أي تعديل على البيانات من غير ما حد يقرر
function apply_foreign_keys(PDO $pdo)
{
    $have = array_column($pdo->query("SELECT CONSTRAINT_NAME FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE()")->fetchAll(PDO::FETCH_ASSOC), 'CONSTRAINT_NAME');
    $issues = [];
    foreach (foreign_key_defs() as [$t, $c, $p, $on]) {
        $name = 'fk_' . $t . '_' . $c;
        if (in_array($name, $have, true)) {
            continue;
        }
        $orphans = (int)$pdo->query("SELECT COUNT(*) FROM $t x LEFT JOIN $p y ON y.id = x.$c WHERE x.$c IS NOT NULL AND y.id IS NULL")->fetchColumn();
        if ($orphans) {
            $issues[] = "$t.$c → $p: $orphans";
            continue;
        }
        $pdo->exec("ALTER TABLE $t ADD CONSTRAINT $name FOREIGN KEY ($c) REFERENCES $p (id) ON DELETE $on ON UPDATE RESTRICT");
    }
    $pdo->prepare('DELETE FROM meta WHERE k = ?')->execute(['fk_issues']);
    if ($issues) {
        $pdo->prepare('INSERT INTO meta (k, v) VALUES (?, ?)')->execute(['fk_issues', json_encode($issues, JSON_UNESCAPED_UNICODE)]);
    }
    return $issues;
}

function q($sql, $params = [])
{
    $st = db()->prepare($sql);
    $st->execute($params);
    return $st;
}

function q_all($sql, $params = [])
{
    return q($sql, $params)->fetchAll();
}

function q_one($sql, $params = [])
{
    $row = q($sql, $params)->fetch();
    return $row ?: null;
}

function q_val($sql, $params = [])
{
    return q($sql, $params)->fetchColumn();
}

function insert($table, array $row)
{
    // تاريخ حالة الصنف من يوم إضافته
    if ($table === 'items' && !isset($row['status_at'])) {
        $row['status_at'] = $row['created_at'] ?? now();
    }
    $cols = array_keys($row);
    $sql = "INSERT INTO $table (" . implode(', ', $cols) . ') VALUES (' . implode(', ', array_fill(0, count($cols), '?')) . ')';
    q($sql, array_values($row));
    return (int)db()->lastInsertId();
}

function update($table, $id, array $row)
{
    // أي تغيير لحالة الصنف يسجّل تاريخه (تاريخ الحالة في صفحة الأصول)
    if ($table === 'items' && isset($row['status']) && !isset($row['status_at']) && q_val('SELECT status FROM items WHERE id = ?', [$id]) !== $row['status']) {
        $row['status_at'] = now();
    }
    $set = implode(', ', array_map(function ($c) {
        return "$c = ?";
    }, array_keys($row)));
    q("UPDATE $table SET $set WHERE id = ?", array_merge(array_values($row), [$id]));
}

// مهلة الخمول بالثواني (الافتراضي 6 ساعات)
function session_idle_seconds()
{
    return max(60, (int)round(cfg('session_minutes') * 60));
}

// فولدر ملفات الجلسات الخاص بالنظام. تنظيف PHP العام للجلسات (cron كل 30 دقيقة على Ubuntu
// بمهلة 24 دقيقة) كان بيمسح ملفات الجلسات الخاملة قبل مهلة النظام فيخرج المستخدم.
function session_dir()
{
    $dir = (string)cfg('session_path');
    if ($dir === '') {
        $dir = dirname(cfg('db')['sqlite_path'] ?? (__DIR__ . '/data/custody.sqlite')) . '/sessions';
    }
    if (!is_dir($dir)) {
        @mkdir($dir, 0700, true);
    }
    return is_dir($dir) && is_writable($dir) ? $dir : null;
}

function start_session()
{
    if (session_status() === PHP_SESSION_ACTIVE) {
        return;
    }
    $idle = session_idle_seconds();
    $dir = session_dir();
    if ($dir) {
        session_save_path($dir);
        ini_set('session.gc_probability', '1');
        ini_set('session.gc_divisor', '100');
    } else {
        error_log('[custody] تعذر إنشاء مجلد الجلسات، يتم استخدام مجلد PHP الافتراضي');
    }
    // ملف الجلسة يبقى أطول من مهلة الخمول، والتحقق الفعلي من المهلة يتم هنا وليس بالحذف
    ini_set('session.gc_maxlifetime', (string)($idle + 3600));
    ini_set('session.use_strict_mode', '1');
    ini_set('session.use_only_cookies', '1');
    ini_set('session.use_trans_sid', '0');
    session_name('custody_sid');
    session_set_cookie_params([
        'lifetime' => 0,
        'path' => '/',
        'httponly' => true,
        'samesite' => 'Lax',
        'secure' => !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off',
    ]);
    session_start();

    // معرّف قديم بعد تغييره دوريًا: طلب متزامن خرج قبل وصول الكوكي الجديد ينتقل للمعرّف الجديد،
    // لكن استخدامه بعد دقيقتين يعتبر غير موثوق وينهي الجلسة القديمة
    if (!empty($_SESSION['moved_to'])) {
        if (time() - (int)($_SESSION['moved_at'] ?? 0) <= 120) {
            switch_session_id($_SESSION['moved_to']);
        } else {
            $_SESSION = [];
            session_regenerate_id(true);
        }
    }

    if (!empty($_SESSION['uid'])) {
        $last = (int)($_SESSION['last_active'] ?? $_SESSION['seen'] ?? 0);
        $abs = (int)round((float)cfg('session_absolute_hours') * 3600);
        if ($abs > 0 && !empty($_SESSION['login_at']) && time() - (int)$_SESSION['login_at'] > $abs) {
            // أقصى مدة للجلسة من وقت الدخول، حتى مع النشاط
            if (!empty($_SESSION['imp_admin'])) {
                log_impersonation_end((int)$_SESSION['imp_admin'], (int)$_SESSION['uid'], $_SESSION['imp_started'] ?? '', 'انتهاء أقصى مدة للجلسة');
            }
            end_session('absolute');
        } elseif (time() - $last > $idle) {
            // انتهاء الجلسة ينهي الدخول كمستخدم أيضًا، ولا تبقى أي وسيلة للعودة بدون تسجيل دخول
            if (!empty($_SESSION['imp_admin'])) {
                log_impersonation_end((int)$_SESSION['imp_admin'], (int)$_SESSION['uid'], $_SESSION['imp_started'] ?? '', 'انتهاء الجلسة لعدم النشاط');
            }
            end_session('idle');
        } else {
            if (!isset($_SESSION['last_active'])) {
                $_SESSION['last_active'] = $last;
            }
            if (time() - (int)($_SESSION['regen_at'] ?? 0) > cfg('session_regen_minutes') * 60) {
                rotate_session_id();
            }
        }
    }
    unset($_SESSION['seen']);
    if (empty($_SESSION['csrf'])) {
        $_SESSION['csrf'] = bin2hex(random_bytes(16));
    }
}

// تغيير معرّف الجلسة مع الاحتفاظ ببياناتها. الجلسة الجديدة بتتكتب كاملة قبل ما نسيب القديمة،
// والقديمة بتشاور على الجديدة لفترة قصيرة، علشان الطلبات المتزامنة اللي لسه شايلة الكوكي القديم ماتخرجش المستخدم.
function rotate_session_id()
{
    $data = $_SESSION;
    $data['regen_at'] = time();
    $new = session_create_id();
    $file = rtrim(session_save_path() ?: sys_get_temp_dir(), '/') . '/sess_' . $new;
    $_SESSION = $data;
    if (!$new || @file_put_contents($file, session_encode(), LOCK_EX) === false) {
        return;
    }
    @chmod($file, 0600);
    $_SESSION = ['moved_to' => $new, 'moved_at' => time()];
    session_write_close();
    switch_session_id($new);
}

function switch_session_id($id)
{
    if (session_status() === PHP_SESSION_ACTIVE) {
        session_write_close();
    }
    session_id($id);
    session_start();
}

// إنهاء تسجيل الدخول مع حفظ السبب لعرضه للمستخدم: idle / logout / disabled
function end_session($reason)
{
    $_SESSION = ['ended' => $reason, 'csrf' => bin2hex(random_bytes(16))];
    session_regenerate_id(true);
}

// يسجل نشاطًا فعليًا من المستخدم فيتجدد توقيت الخمول. طلبات الخلفية لا تستدعيه.
function mark_activity()
{
    start_session();
    if (!empty($_SESSION['uid'])) {
        $_SESSION['last_active'] = time();
    }
}

function session_info()
{
    start_session();
    $idle = session_idle_seconds();
    $logged = !empty($_SESSION['uid']) && current_user();
    return [
        'idle' => $idle,
        'warn' => (int)round(cfg('session_warn_minutes') * 60),
        'remaining' => $logged ? max(0, $idle - (time() - (int)$_SESSION['last_active'])) : 0,
        'ended' => $logged ? null : ($_SESSION['ended'] ?? null),
        'message' => $logged ? null : session_end_message(),
    ];
}

function idle_text()
{
    $m = (int)round(cfg('session_minutes'));
    if ($m >= 60 && $m % 60 === 0) {
        $h = $m / 60;
        return $h === 1 ? 'ساعة' : ($h === 2 ? 'ساعتين' : $h . ($h <= 10 ? ' ساعات' : ' ساعة'));
    }
    return $m . ($m >= 3 && $m <= 10 ? ' دقائق' : ' دقيقة');
}

function session_end_message()
{
    switch ($_SESSION['ended'] ?? '') {
        case 'idle':
            return 'انتهت الجلسة لعدم النشاط لمدة ' . idle_text() . '. سجّل الدخول مرة أخرى';
        case 'logout':
            return 'تم تسجيل الخروج. سجّل الدخول مرة أخرى';
        case 'disabled':
            return 'تم إيقاف الحساب أو تغيير صلاحياته. سجّل الدخول مرة أخرى أو تواصل مع مدير النظام';
        case 'absolute':
            return 'انتهت أقصى مدة للجلسة (' . (float)cfg('session_absolute_hours') . ' ساعة). سجّل الدخول مرة أخرى';
        case 'revoked':
            return 'تم تغيير كلمة المرور أو إنهاء جلسات الحساب. سجّل الدخول مرة أخرى';
    }
    return 'انتهت الجلسة، سجّل الدخول مرة أخرى';
}

// حالة توقيع الموظف على السند: إلكتروني (من الرابط) و/أو ورقي (إقرار موقّع مرفوع)
// التوقيع ورقي بس (الإقرار الموقّع بيترفع Scan). ack_at فاضل للسندات القديمة اللي اتوقّعت قبل كده بس
// شرط SQL: صف عهدة اترجع وسند مرتجعه لسه مستني التوقيع (الصنف "جاري التوقيع" وده آخر تسليم له)
function pending_return_sql($c = 'c', $i = 'i')
{
    return "($c.in_handover_id IS NOT NULL AND $c.return_status IS NOT NULL AND $i.status = '" . ST_SIGN . "'
        AND $c.id = (SELECT MAX(cx.id) FROM custody cx WHERE cx.item_id = $c.item_id))";
}

function ack_status_text($ackAt, $paperOn)
{
    return $paperOn || $ackAt ? 'تم التوقيع' : 'جاري التوقيع';
}

// شرط SQL لفلتر التوقيع: signed / pending
function ack_filter_sql($ack, $alias)
{
    switch ($ack) {
        case 'signed':
        case 'paper':
            return "($alias.ack_at IS NOT NULL OR $alias.paper_scan_id IS NOT NULL)";
        case 'pending':
            return "($alias.ack_at IS NULL AND $alias.paper_scan_id IS NULL)";
    }
    return null;
}

// المستخدم الفعلي للجلسة. أثناء "الدخول كمستخدم" هو المستخدم المستهدف بصلاحياته هو فقط.
// $reset لإعادة القراءة بعد تبديل هوية الجلسة.
function current_user($reset = false)
{
    static $user = false;
    if ($user !== false && !$reset) {
        return $user;
    }
    start_session();
    $user = null;
    if (!empty($_SESSION['imp_admin']) && !impersonator()) {
        return $user = null;
    }
    if (!empty($_SESSION['uid'])) {
        $user = q_one('SELECT id, username, name, role, perms, employee_id, must_change, sess_ver, totp_enabled FROM users WHERE id = ? AND active = 1', [$_SESSION['uid']]);
        // الجلسة اتلغت (تغيير كلمة المرور أو إعادة تعيينها): أثناء الدخول كمستخدم المرجع هو جلسة المدير
        if ($user && empty($_SESSION['imp_admin']) && (int)$user['sess_ver'] !== (int)($_SESSION['sess_ver'] ?? 0)) {
            end_session('revoked');
            return $user = null;
        }
        if ($user) {
            $user['perms'] = user_perms($user);
            $user['totp_enabled'] = (int)$user['totp_enabled'];
            unset($user['sess_ver']);
        }
        if (!$user) {
            // أُوقف الحساب أو اتحذف: الجلسات القائمة تنتهي فورًا
            if (!empty($_SESSION['imp_admin'])) {
                log_impersonation_end((int)$_SESSION['imp_admin'], (int)$_SESSION['uid'], $_SESSION['imp_started'] ?? '', 'إيقاف حساب المستخدم');
            }
            end_session('disabled');
        }
    }
    return $user;
}

// صلاحيات المستخدم الفعلية
function user_perms(array $u)
{
    // الصلاحيات اللي اتحددت للمستخدم من صفحة المستخدمين (صفحات وإجراءات)
    $p = is_array($u['perms']) ? $u['perms'] : (json_decode((string)$u['perms'], true) ?: []);
    $p = array_values(array_intersect(array_keys(PERMS), $p));
    if (!hr_money()) {
        $p = array_values(array_diff($p, HR_MONEY_PERMS));
    }
    return $p;
}

// login = أي مستخدم داخل، وغير كده اسم الصلاحية من PERMS
function can($perm)
{
    $u = current_user();
    if (!$u) {
        return false;
    }
    // نسخة من غير فلوس: محدش يشوف المرتبات ولا المبالغ، حتى مدير النظام
    if (!hr_money() && in_array($perm, HR_MONEY_PERMS, true)) {
        return false;
    }
    if ($perm === 'login') {
        return true;
    }
    return in_array($perm, $u['perms'], true);
}

// مايلمسش (تعديل/إيقاف/حذف/دخول باسمه) حساب عنده صلاحيات أكتر منه
function guard_user(array $target)
{
    if (array_diff(user_perms($target), current_user()['perms'])) {
        fail('لا يمكنك التعامل مع مستخدم لديه صلاحيات ليست لديك', 403);
    }
}

// عنده أي صلاحية من دول؟
function can_any(array $perms)
{
    foreach ($perms as $p) {
        if (can($p)) {
            return true;
        }
    }
    return false;
}

// المدير الأصلي أثناء "الدخول كمستخدم" (محفوظ في الجلسة على السيرفر فقط)، أو null.
// لو المدير لم يعد نشطًا أو لم يعد مديرًا تُلغى الجلسة بالكامل.
function impersonator()
{
    static $admin = false;
    if ($admin !== false) {
        return $admin;
    }
    start_session();
    $admin = null;
    if (!empty($_SESSION['imp_admin'])) {
        $admin = q_one("SELECT id, username, name, perms, sess_ver FROM users WHERE id = ? AND active = 1", [$_SESSION['imp_admin']]);
        if (!$admin || !in_array('user_impersonate', user_perms($admin), true) || (int)$admin['sess_ver'] !== (int)($_SESSION['sess_ver'] ?? 0)) {
            end_session('disabled');
            current_user(true);
        }
    }
    return $admin;
}

function log_activity($action, $entity = null, $entityId = null, $details = null)
{
    $u = current_user();
    insert('activity_log', [
        'user_id' => $u ? $u['id'] : null,
        'action' => $action,
        'entity' => $entity,
        'entity_id' => $entityId,
        'details' => is_array($details) ? json_encode($details, JSON_UNESCAPED_UNICODE) : $details,
        'created_at' => now(),
        // العملية تُنسب للمستخدم، مع توضيح المدير الذي نفّذها بالنيابة عنه
        'impersonator_id' => $u && !empty($_SESSION['imp_admin']) ? (int)$_SESSION['imp_admin'] : null,
    ]);
}

// سجل انتهاء "الدخول كمستخدم" باسم المدير الأصلي: عودة للمدير، أو تسجيل خروج، أو انتهاء الجلسة
function log_impersonation_end($adminId, $targetId, $started, $reason)
{
    $t = q_one('SELECT username, name FROM users WHERE id = ?', [$targetId]);
    insert('activity_log', [
        'user_id' => $adminId,
        'action' => 'إنهاء الدخول كمستخدم',
        'entity' => 'user',
        'entity_id' => $targetId,
        'details' => ($t ? $t['name'] . ' (' . $t['username'] . ')' : '#' . $targetId) . ' — بدأت ' . $started . ' — السبب: ' . $reason,
        'created_at' => now(),
        'impersonator_id' => null,
    ]);
}

function base_url()
{
    $b = rtrim((string)cfg('base_url'), '/');
    if ($b !== '') {
        return $b;
    }
    $https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
    $host = $_SERVER['HTTP_HOST'] ?? 'localhost';
    $dir = rtrim(str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '/')), '/');
    return ($https ? 'https' : 'http') . '://' . $host . $dir;
}


function doc_no($type, $id, $date)
{
    return ($type === 'out' ? 'TS' : 'RT') . '-' . substr($date, 0, 4) . '-' . str_pad((string)$id, 5, '0', STR_PAD_LEFT);
}

// أول تشغيل: أنواع الأصناف من types.json (بعد كده بتتعدّل من "إعدادات الأصناف")
// وظائف جاهزة (تايتل بصلاحياته) وبتتعدّل من صفحة "الوظائف والصلاحيات"
function seed_job_titles(PDO $pdo)
{
    if ((int)$pdo->query('SELECT COUNT(*) FROM job_titles')->fetchColumn() > 0) {
        return;
    }
    $st = $pdo->prepare('INSERT INTO job_titles (name, perms, sort, created_at) VALUES (?, ?, ?, ?)');
    $i = 0;
    $base = ['pg_req_mine', 'pr_add', 'ec_add', 'pr_attach', 'pr_cancel', 'pr_print', 'maint_request'];
    foreach ([
        'موظف' => array_merge($base, ['pg_mycustody']),
        'مدير' => array_merge($base, ['pg_mycustody', 'pg_assets', 'pg_hrorg', 'pg_req_team', 'fin_approve']),
        'IT' => array_merge($base, ['pg_mycustody', 'pg_dashboard', 'pg_assets', 'assets_all', 'pg_req_exec', 'exec_maint', 'maint_all', 'item_add', 'item_edit', 'handover', 'ret', 'transfer', 'ack_upload', 'item_status', 'maint_handle', 'excel_export']),
        'مسؤول عهد' => array_merge($base, ['pg_dashboard', 'pg_assets', 'assets_all', 'pg_data', 'item_add', 'item_edit', 'handover', 'ret', 'transfer', 'ack_upload', 'item_status', 'excel_export', 'excel_import']),
        'أخصائي موارد بشرية' => array_merge($base, ['pg_hrorg', 'pg_hrhire', 'pg_hrpositions', 'pg_hrleave', 'pg_hrsetup', 'hr_all', 'hr_place', 'hr_team_lead', 'hr_hire', 'hr_position', 'hr_leave', 'hr_docs', 'hr_export']),
        'مسؤول المستخدمين' => array_merge($base, ['pg_users', 'pg_titles', 'pg_log', 'user_save', 'user_active', 'user_delete', 'title_save']),
    ] as $name => $perms) {
        $st->execute([$name, json_encode($perms), ++$i * 10, date('Y-m-d H:i:s')]);
    }
}

function seed_item_types(PDO $pdo)
{
    if ((int)$pdo->query('SELECT COUNT(*) FROM item_types')->fetchColumn() > 0) {
        return;
    }
    $st = $pdo->prepare('INSERT INTO item_types (type_key, def, sort, created_at) VALUES (?, ?, ?, ?)');
    $i = 0;
    foreach (json_decode(file_get_contents(__DIR__ . '/types.json'), true) as $key => $def) {
        $st->execute([$key, json_encode($def, JSON_UNESCAPED_UNICODE), ++$i * 10, now()]);
    }
}

// أنواع الأصناف وحقول كل نوع (من جدول item_types)
function asset_types($reset = false)
{
    static $types = null;
    if ($reset) {
        $types = null;
    }
    if ($types === null) {
        $types = [];
        foreach (q_all('SELECT type_key, def FROM item_types ORDER BY sort, id') as $r) {
            $types[$r['type_key']] = json_decode($r['def'], true);
        }
    }
    return $types;
}

// الأنواع المفعّلة. "active": false في types.json بيوقف إضافة أصناف جديدة من النوع ويخفيه من الواجهة
function active_types()
{
    return array_filter(asset_types(), function ($def) {
        return $def['active'] ?? true;
    });
}

// الأنواع المفعّلة + أي نوع متوقف لسه عليه أصناف متسجلة، علشان بياناته ماتختفيش
function used_types($reset = false)
{
    static $used = null;
    if ($reset) {
        $used = null;
    }
    if ($used === null) {
        $present = array_column(q_all('SELECT DISTINCT type FROM items'), 'type');
        $used = array_filter(asset_types(), function ($def, $t) use ($present) {
            return ($def['active'] ?? true) || in_array($t, $present, true);
        }, ARRAY_FILTER_USE_BOTH);
    }
    return $used;
}

// عنوان عمود المعرّف حسب الأنواع، مثل "الرقم التسلسلي (S/N)" أو "الرقم التسلسلي (S/N) / IMEI 1"
function serial_heading(array $typeKeys)
{
    $labels = [];
    foreach (array_unique($typeKeys) as $t) {
        foreach (asset_types()[$t]['fields'] ?? [] as $f) {
            if ($f['key'] === 'serial_no') {
                $labels[$f['label']] = true;
            }
        }
    }
    return $labels ? implode(' / ', array_keys($labels)) : 'الرقم التسلسلي';
}

function type_label($type)
{
    return asset_types()[$type]['label'] ?? $type;
}

// اسم الصنف من حقول النوع، مثل: "Dell Latitude 5420" أو "خط فودافون"
function item_name($type, array $cols, array $specs)
{
    $def = asset_types()[$type];
    $nameParts = [];
    foreach ($def['name'] as $k) {
        if (($cols[$k] ?? $specs[$k] ?? '') !== '') {
            $nameParts[] = $cols[$k] ?? $specs[$k];
        }
    }
    $name = trim(($def['name_prefix'] ?? '') . ' ' . implode(' ', $nameParts));
    return $name ?: $def['label'];
}

// يتحقق من قيمة حقل نصي / رقم / تاريخ من حقول النوع (types.json). يرجع [القيمة بعد التنظيف, رسالة الخطأ أو null]
// مشترك بين نموذج الصنف واستيراد Excel علشان القواعد تبقى واحدة
function type_field_check(array $f, $v)
{
    $v = mb_substr(trim((string)$v), 0, 190);
    if ($v === '') {
        return ['', !empty($f['required']) ? $f['label'] . ' مطلوب' : null];
    }
    $input = $f['input'] ?? 'text';
    if ($input === 'number') {
        if (!is_numeric($v) || $v < 0) {
            return [$v, $f['label'] . ': أدخل رقمًا صحيحًا'];
        }
        $v = (string)round((float)$v, 2);
    } elseif ($input === 'date' && !preg_match('/^\d{4}-\d{2}-\d{2}$/', $v)) {
        return [$v, $f['label'] . ': صيغة التاريخ غير صحيحة'];
    }
    if (!empty($f['options']) && !in_array($v, $f['options'], true)) {
        return [$v, $f['label'] . ': اختر قيمة من القائمة'];
    }
    if (!empty($f['pattern']) && !preg_match('/' . $f['pattern'] . '/u', $v)) {
        return [$v, $f['pattern_msg'] ?? ($f['label'] . ' غير صحيح')];
    }
    return [$v, null];
}

// العمر الافتراضي من تاريخ الشراء (أو تاريخ الإضافة)، والوقت المتبقي منه بس (من غير حساب قيمة دفترية).
// الحالة: none (مفيش عمر محدد) / ok / soon (قرب يخلص) / expired (خلص). المكهن والمفقود مايتعملهمش تنبيه
function life_info(array $row)
{
    $typeLife = (int)(asset_types()[$row['type']]['life_months'] ?? 0);
    $life = (int)($row['useful_life_months'] ?? 0) ?: $typeLife;
    $out = ['life_months' => $life ?: null, 'life_from_type' => !(int)($row['useful_life_months'] ?? 0) && $typeLife > 0, 'life_state' => 'none',
        'life_start' => null, 'life_end' => null, 'life_days_left' => null, 'life_pct' => null, 'life_alert' => false];
    if (!$life) {
        return $out;
    }
    $start = $row['purchase_date'] ?: substr((string)$row['created_at'], 0, 10);
    $t0 = strtotime($start);
    $t1 = strtotime($start . ' +' . $life . ' months');
    $now = strtotime(today());
    $pct = $t1 > $t0 ? min(1, max(0, ($now - $t0) / ($t1 - $t0))) : 1;
    $daysLeft = (int)round(($t1 - $now) / 86400);
    $state = $daysLeft <= 0 ? 'expired' : ($now >= strtotime(date('Y-m-d', $t1) . ' -' . (int)cfg('life_warn_months') . ' months') ? 'soon' : 'ok');
    return array_merge($out, [
        'life_state' => $state, 'life_start' => $start, 'life_end' => date('Y-m-d', $t1), 'life_days_left' => $daysLeft, 'life_pct' => round($pct * 100),
        'life_alert' => in_array($state, ['soon', 'expired'], true) && !in_array($row['status'], [ST_SCRAP, ST_LOST], true),
    ]);
}

// يضيف للصف: اسم النوع، المواصفات كمصفوفة، وملخص نصي للمواصفات والملحقات
function decorate_item(array $row)
{
    $types = asset_types();
    $t = $types[$row['type'] ?? ''] ?? null;
    $specs = json_decode((string)($row['specs'] ?? ''), true) ?: [];
    foreach (['brand', 'model', 'serial_no'] as $col) {
        if (isset($row[$col])) {
            $specs[$col] = $row[$col];
        }
    }
    // حقول الربط بصنف آخر (مثل شريحة ماكينة POS): المعرّف في refs، والنص المعروض في specs
    $row['refs'] = [];
    foreach ($t ? $t['fields'] : [] as $f) {
        if (($f['input'] ?? '') === 'item_ref') {
            $refId = (int)($row[$f['column']] ?? 0);
            $row['refs'][$f['key']] = $refId ?: null;
            $text = $refId ? linked_item_text($refId) : '';
            if ($text !== '') {
                $specs[$f['key']] = $text;
            }
        }
    }
    $row['refs'] = (object)$row['refs'];
    $row['type_label'] = $t ? $t['label'] : '';
    $row['specs'] = $specs;
    $short = $t ? array_column($t['fields'], 'short', 'key') : [];
    $parts = [];
    foreach ($t ? $t['summary'] : [] as $k) {
        $v = is_array($specs[$k] ?? '') ? implode('، ', $specs[$k]) : (string)($specs[$k] ?? '');
        if ($v !== '') {
            $parts[] = isset($short[$k]) ? $short[$k] . ': ' . $v : $v;
        }
    }
    $row['specs_text'] = implode(' / ', $parts);
    $row['accessories_text'] = implode('، ', (array)($specs['accessories'] ?? []));
    return $row;
}

function decorate_items(array $rows)
{
    return array_map('decorate_item', $rows);
}

// وصف مختصر لصنف مرتبط، مثل: "01012345678 - فودافون (SM-00003)"
function linked_item_text($id)
{
    static $cache = [];
    if (!array_key_exists($id, $cache)) {
        $r = q_one('SELECT code, serial_no, brand FROM items WHERE id = ?', [$id]);
        $cache[$id] = $r ? trim($r['serial_no'] . ($r['brand'] ? ' - ' . $r['brand'] : '')) . ' (' . $r['code'] . ')' : '';
    }
    return $cache[$id];
}

// خلية "المواصفات والملحقات" في السندات المطبوعة وصفحة التوقيع
function item_details_html(array $it)
{
    $html = $it['specs_text'] !== '' ? implode(' / ', array_map(function ($x) {
        return '<bdi>' . h($x) . '</bdi>';
    }, explode(' / ', $it['specs_text']))) : '';
    if ($it['accessories_text'] !== '') {
        $html .= ($html !== '' ? '<br>' : '') . '<small><span class="info-label">الملحقات:</span> ' . h($it['accessories_text']) . '</small>';
    }
    return $html !== '' ? $html : '-';
}

function handover_items($handoverId, $type)
{
    $col = $type === 'out' ? 'out_handover_id' : 'in_handover_id';
    return decorate_items(q_all("SELECT c.*, i.code, i.type, i.name, i.brand, i.model, i.serial_no, i.value, i.specs, i.linked_sim_id, i.status AS item_status
        FROM custody c JOIN items i ON i.id = c.item_id
        WHERE c.$col = ? ORDER BY c.id", [$handoverId]));
}

// صفحة HTML مشتركة (head) لكل الصفحات
function page_head($title)
{
    security_headers(true);
    ?><!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title><?= h($title) ?></title>
<link rel="stylesheet" href="assets/vendor/bootstrap/css/bootstrap.min.css">
<link rel="stylesheet" href="assets/vendor/bootstrap/css/bootstrap-rtl.min.css">
<link rel="stylesheet" href="assets/vendor/font-awesome/css/font-awesome.min.css">
<link rel="stylesheet" href="assets/vendor/fonts/noto-kufi-arabic.css">
<link rel="stylesheet" href="<?= asset('assets/theme.css') ?>">
<link rel="stylesheet" href="<?= asset('assets/app.css') ?>">
<script src="<?= asset('assets/print.js') ?>" defer></script>
</head>
<?php
}

// رابط ملف ثابت برقم إصدار حسب تاريخ تعديله، حتى لا يستخدم المتصفح نسخة قديمة بعد التحديث
function asset($path)
{
    $f = __DIR__ . '/' . $path;
    return h($path . (is_file($f) ? '?v=' . filemtime($f) : ''));
}

// ---------------------------------------------------------------- أمان الدخول
// تشفير كلمات المرور: Argon2id لو متاح في PHP، وإلا bcrypt. password_hash بيعمل salt عشوائي لكل كلمة مرور
function password_algo()
{
    return defined('PASSWORD_ARGON2ID') ? PASSWORD_ARGON2ID : PASSWORD_BCRYPT;
}

function password_make($pw)
{
    return password_hash($pw, password_algo());
}

// hash وهمي بنفس الخوارزمية والإعدادات الافتراضية، بيتفحص لما اسم المستخدم مش موجود
// علشان وقت الرد يبقى زي المستخدم الموجود (مايتعرفش مين موجود من سرعة الرد). كلمة مروره عشوائية ومحدش يعرفها
function password_dummy_hash()
{
    return password_algo() === PASSWORD_BCRYPT
        ? '$2y$10$q32vQMkIkeasskZWDLsfvOUfT4G9QcIG3SqbV0p02iUpk1igPRbeW'
        : '$argon2id$v=19$m=65536,t=4,p=1$eXhzMXN0bHBDcmhJQnJMbw$owP1amsvUIhtYkROAYSOO5FDqHf9mzcCKf+r3Do4cJM';
}

// سياسة كلمة المرور للكلمات الجديدة. بترجع رسالة الخطأ أو null
function password_policy_error($pw, $username = '')
{
    $min = max(8, (int)cfg('password_min_length'));
    if (mb_strlen($pw) < $min) {
        return 'كلمة المرور يجب ألا تقل عن ' . $min . ' أحرف';
    }
    if (!preg_match('/\p{L}/u', $pw) || !preg_match('/\d/', $pw)) {
        return 'كلمة المرور يجب أن تحتوي على حروف وأرقام';
    }
    if ($username !== '' && mb_stripos($pw, $username) !== false) {
        return 'كلمة المرور يجب ألا تحتوي على اسم المستخدم';
    }
    // الكلمات الشائعة حتى لو اتضاف لها أرقام أو رموز (password123 / Admin@2026 ...)
    $base = preg_replace('/[^\p{L}]+/u', '', mb_strtolower($pw));
    $common = ['password', 'passw', 'pass', 'admin', 'administrator', 'qwerty', 'qwertyuiop', 'asdf', 'asdfgh', 'zxcvbn', 'welcome', 'letmein', 'iloveyou',
        'abc', 'abcd', 'abcdef', 'test', 'user', 'login', 'root', 'master', 'secret', 'changeme', 'default', 'monkey', 'dragon', 'football', 'sunshine', 'princess',
        'handinhand', 'hih', 'hiherp', 'erp', 'crm', 'custody', 'egypt', 'cairo', 'a', 'aa', 'aaa', 'q', 'qq', 'x', 'z'];
    if (in_array($base, $common, true) || in_array(mb_strtolower($pw), ['123456789a', 'a123456789'], true)) {
        return 'كلمة المرور سهلة التخمين، اختر كلمة أخرى';
    }
    return null;
}

function client_ip()
{
    // خلف Nginx: REMOTE_ADDR هو عنوان البروكسي، والعنوان الحقيقي في X-Real-IP (بيتحط من إعداد Nginx نفسه)
    $ip = $_SERVER['REMOTE_ADDR'] ?? '';
    if (cfg('trust_proxy') && !empty($_SERVER['HTTP_X_REAL_IP']) && filter_var($_SERVER['HTTP_X_REAL_IP'], FILTER_VALIDATE_IP)) {
        $ip = $_SERVER['HTTP_X_REAL_IP'];
    }
    return substr($ip, 0, 64);
}

// الحد من محاولات الدخول: لكل اسم مستخدم من نفس العنوان، ولكل عنوان على كل الحسابات
function login_throttle_message($username)
{
    $since = date('Y-m-d H:i:s', time() - (int)cfg('login_lock_minutes') * 60);
    $ip = client_ip();
    $byUser = (int)q_val('SELECT COUNT(*) FROM login_attempts WHERE username = ? AND ip = ? AND created_at >= ?', [mb_strtolower($username), $ip, $since]);
    $byIp = (int)q_val('SELECT COUNT(*) FROM login_attempts WHERE ip = ? AND created_at >= ?', [$ip, $since]);
    if ($byUser >= (int)cfg('login_max_failures') || $byIp >= (int)cfg('login_ip_max_failures')) {
        return 'محاولات دخول خاطئة كثيرة. حاول مرة أخرى بعد ' . (int)cfg('login_lock_minutes') . ' دقيقة';
    }
    return null;
}

function login_record_failure($username, $why)
{
    q('INSERT INTO login_attempts (username, ip, created_at) VALUES (?, ?, ?)', [mb_strtolower(mb_substr($username, 0, 64)), client_ip(), now()]);
    // تنظيف القديم
    if (mt_rand(1, 50) === 1) {
        q('DELETE FROM login_attempts WHERE created_at < ?', [date('Y-m-d H:i:s', time() - 86400)]);
    }
    insert('activity_log', ['user_id' => null, 'action' => 'محاولة دخول فاشلة', 'entity' => 'user', 'entity_id' => null,
        'details' => mb_substr($username, 0, 64) . ' — ' . $why . ' — ' . client_ip(), 'created_at' => now()]);
}

function login_clear_failures($username)
{
    q('DELETE FROM login_attempts WHERE username = ? AND ip = ?', [mb_strtolower($username), client_ip()]);
}

// بداية جلسة بعد التحقق الكامل (كلمة المرور، والرمز لو التحقق بخطوتين مفعّل)
function complete_login(array $u)
{
    session_regenerate_id(true);
    unset($_SESSION['imp_admin'], $_SESSION['imp_started'], $_SESSION['ended'], $_SESSION['mfa_uid'], $_SESSION['mfa_at']);
    $_SESSION['uid'] = (int)$u['id'];
    $_SESSION['sess_ver'] = (int)$u['sess_ver'];
    $_SESSION['csrf'] = bin2hex(random_bytes(16));
    $_SESSION['last_active'] = $_SESSION['regen_at'] = $_SESSION['login_at'] = time();
    current_user(true);
    update('users', $u['id'], ['last_login' => now()]);
    login_clear_failures($u['username']);
    log_activity('تسجيل دخول', 'user', $u['id'], client_ip());
}

// إلغاء كل جلسات المستخدم القائمة (بعد تغيير كلمة المرور أو إعادة تعيينها أو الإيقاف)
function revoke_user_sessions($userId)
{
    q('UPDATE users SET sess_ver = sess_ver + 1 WHERE id = ?', [(int)$userId]);
}

// ---------------------------------------------------------------- التحقق بخطوتين (TOTP، RFC 6238)
// السر بيتخزن مشفّر بمفتاح التطبيق (app_key) مش كنص عادي
function app_key_bytes()
{
    $k = (string)cfg('app_key');
    if (strlen($k) < 32) {
        return null;
    }
    return sodium_crypto_generichash($k, '', SODIUM_CRYPTO_SECRETBOX_KEYBYTES);
}

function secret_seal($plain)
{
    $key = app_key_bytes();
    if (!$key) {
        fail('التحقق بخطوتين غير مُعد على الخادم (مفتاح التطبيق غير موجود). تواصل مع مدير النظام', 500);
    }
    $nonce = random_bytes(SODIUM_CRYPTO_SECRETBOX_NONCEBYTES);
    return base64_encode($nonce . sodium_crypto_secretbox($plain, $nonce, $key));
}

function secret_open($sealed)
{
    $key = app_key_bytes();
    $raw = base64_decode((string)$sealed, true);
    if (!$key || $raw === false || strlen($raw) <= SODIUM_CRYPTO_SECRETBOX_NONCEBYTES) {
        return null;
    }
    $p = sodium_crypto_secretbox_open(substr($raw, SODIUM_CRYPTO_SECRETBOX_NONCEBYTES), substr($raw, 0, SODIUM_CRYPTO_SECRETBOX_NONCEBYTES), $key);
    return $p === false ? null : $p;
}

function base32_encode($bin)
{
    $abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    $bits = '';
    foreach (str_split($bin) as $c) {
        $bits .= str_pad(decbin(ord($c)), 8, '0', STR_PAD_LEFT);
    }
    $out = '';
    foreach (str_split($bits, 5) as $chunk) {
        $out .= $abc[bindec(str_pad($chunk, 5, '0'))];
    }
    return $out;
}

function base32_decode($s)
{
    $abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    $bits = '';
    foreach (str_split(strtoupper(preg_replace('/[^A-Za-z2-7]/', '', $s))) as $c) {
        $bits .= str_pad(decbin(strpos($abc, $c)), 5, '0', STR_PAD_LEFT);
    }
    $out = '';
    foreach (str_split($bits, 8) as $byte) {
        if (strlen($byte) === 8) {
            $out .= chr(bindec($byte));
        }
    }
    return $out;
}

function totp_at($secretB32, $step)
{
    $h = hash_hmac('sha1', pack('N2', 0, $step), base32_decode($secretB32), true);
    $o = ord($h[19]) & 0xf;
    $n = ((ord($h[$o]) & 0x7f) << 24) | (ord($h[$o + 1]) << 16) | (ord($h[$o + 2]) << 8) | ord($h[$o + 3]);
    return str_pad((string)($n % 1000000), 6, '0', STR_PAD_LEFT);
}

// بيرجع رقم الخطوة الزمنية اللي الرمز صح فيها (±30 ثانية)، أو null. $after لمنع استخدام نفس الرمز مرتين
function totp_check($secretB32, $code, $after = 0)
{
    $code = preg_replace('/\D/', '', (string)$code);
    if (strlen($code) !== 6) {
        return null;
    }
    $now = intdiv(time(), 30);
    for ($s = $now - 1; $s <= $now + 1; $s++) {
        if ($s > $after && hash_equals(totp_at($secretB32, $s), $code)) {
            return $s;
        }
    }
    return null;
}

// التحقق برمز المستخدم المخزن. بيسجّل الخطوة علشان الرمز مايتستخدمش تاني
function totp_verify_user(array $u, $code)
{
    $secret = secret_open($u['totp_secret'] ?? '');
    if (!$secret) {
        return false;
    }
    $step = totp_check($secret, $code, (int)($u['totp_last'] ?? 0));
    if ($step === null) {
        return false;
    }
    q('UPDATE users SET totp_last = ? WHERE id = ?', [$step, (int)$u['id']]);
    return true;
}

// المستخدم ده لازم يفعّل التحقق بخطوتين؟ (لو معاه صلاحية من mfa_required_perms)
function mfa_required_for(array $perms)
{
    return (bool)array_intersect((array)cfg('mfa_required_perms'), $perms);
}

// رؤوس الأمان لكل الصفحات
function security_headers($csp = true)
{
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: SAMEORIGIN');
    header('Referrer-Policy: same-origin');
    header('Permissions-Policy: camera=(), microphone=(), geolocation=()');
    if ($csp) {
        header("Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; frame-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'");
    }
    if (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') {
        header('Strict-Transport-Security: max-age=31536000');
    }
}

// ---------- المعاملات والأقفال
// كل طلب حفظ (POST) بيتنفّذ في معاملة واحدة: يا كله يتسجل يا ولا حاجة. الدوال دي بتسمح بالتداخل
// (دالة جوه دالة كل واحدة فاتحة معاملة) والمعاملة الحقيقية بتتقفل مع آخر tx_commit.
// SQLite: BEGIN IMMEDIATE بياخد قفل الكتابة من الأول فمفيش عمليتين كتابة في نفس اللحظة.
// MySQL: READ COMMITTED + قفل الصف (lock_row) قبل أي فحص يتبني عليه تعديل.
final class Tx
{
    public static $depth = 0;
    public static $locks = [];
}

function db_driver()
{
    return cfg('db')['driver'] === 'mysql' ? 'mysql' : 'sqlite';
}

function tx_begin()
{
    if (Tx::$depth++ === 0) {
        if (db_driver() === 'sqlite') {
            db()->exec('BEGIN IMMEDIATE');
        } else {
            db()->beginTransaction();
        }
    }
}

function tx_commit()
{
    if (Tx::$depth === 0) {
        return;
    }
    if (--Tx::$depth === 0) {
        if (db_driver() === 'sqlite') {
            db()->exec('COMMIT');
        } else {
            db()->commit();
        }
        app_locks_release();
    }
}

function tx_rollback()
{
    if (Tx::$depth === 0) {
        return;
    }
    Tx::$depth = 0;
    try {
        if (db_driver() === 'sqlite') {
            db()->exec('ROLLBACK');
        } elseif (db()->inTransaction()) {
            db()->rollBack();
        }
    } catch (PDOException $e) {
        // المعاملة اتقفلت بالفعل
    }
    app_locks_release();
}

function tx_active()
{
    return Tx::$depth > 0;
}

// قفل صف لحد آخر المعاملة: أي طلب تاني على نفس الصف بيستنى، وبعدها بيقرا البيانات بعد التعديل
function lock_row($table, $id)
{
    if ($id && tx_active() && db_driver() === 'mysql' && preg_match('/^[a-z_]+$/', $table)) {
        q("SELECT id FROM $table WHERE id = ? FOR UPDATE", [(int)$id]);
    }
}

// قفل باسم لعمليات مالهاش صف واحد تتقفل عليه (ترقيم، كود فريد ...). بيتفك مع نهاية المعاملة
function app_lock($name)
{
    if (db_driver() !== 'mysql' || in_array($name, Tx::$locks, true)) {
        return;
    }
    if ((int)q_val('SELECT GET_LOCK(?, 15)', [cfg('db')['mysql']['name'] . ':' . $name]) !== 1) {
        fail('النظام مشغول بعملية أخرى مشابهة، حاول مرة أخرى بعد لحظات', 409);
    }
    Tx::$locks[] = $name;
}

function app_locks_release()
{
    foreach (Tx::$locks as $name) {
        try {
            q_val('SELECT RELEASE_LOCK(?)', [cfg('db')['mysql']['name'] . ':' . $name]);
        } catch (PDOException $e) {
        }
    }
    Tx::$locks = [];
}

// أخطاء القيود في قاعدة البيانات (فريد / مفتاح أجنبي / تعارض) برسالة مفهومة بدل "خطأ غير متوقع"
function db_constraint_message(PDOException $e)
{
    $info = $e->errorInfo ?? [];
    $code = (int)($info[1] ?? 0);
    $msg = (string)$e->getMessage();
    if ($code === 1213 || $code === 1205 || stripos($msg, 'database is locked') !== false) {
        return ['النظام مشغول بعملية أخرى على نفس البيانات، حاول مرة أخرى', 409];
    }
    if ($code === 1451 || ($code === 0 && stripos($msg, 'FOREIGN KEY constraint failed') !== false && stripos($msg, 'DELETE') !== false)) {
        return ['لا يمكن الحذف لوجود بيانات أخرى مرتبطة بهذا السجل. يمكنك إيقافه بدلًا من الحذف', 409];
    }
    if ($code === 1452 || stripos($msg, 'FOREIGN KEY constraint failed') !== false) {
        return ['أحد البيانات المرتبطة غير موجود (ربما حُذف). حدّث الصفحة وحاول مرة أخرى', 409];
    }
    if ($code === 1062 || stripos($msg, 'UNIQUE constraint failed') !== false) {
        return ['هذه البيانات مسجّلة بالفعل (تكرار)، أو نفّذ مستخدم آخر نفس العملية الآن. حدّث الصفحة وتأكد', 409];
    }
    return null;
}
