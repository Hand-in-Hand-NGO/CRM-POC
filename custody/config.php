<?php
/*
 * الإعدادات الافتراضية. لا تعدّل هذا الملف على السيرفر:
 * انسخ config.local.example.php إلى config.local.php وضع فيه ما تريد تغييره فقط.
 */
$config = [
    'app_name' => 'HIH ERP',
    'org_name' => 'Hand in Hand',
    'timezone' => 'Africa/Cairo',

    // sqlite (لا يحتاج أي إعداد) أو mysql
    'db' => [
        'driver' => 'sqlite',
        'sqlite_path' => __DIR__ . '/data/custody.sqlite',
        'mysql' => [
            'host' => 'localhost',
            'port' => 3306,
            'name' => 'custody',
            'user' => 'root',
            'pass' => '',
        ],
    ],

    // الرابط العام للنظام لاستخدامه في روابط توقيع الموظفين، مثال: https://custody.handinhand-eg.com
    // اتركه فارغًا ليُستنتج تلقائيًا من الطلب الحالي.
    'base_url' => '',

    // نص الإقرار الذي يظهر للموظف عند التوقيع وفي سند التسليم المطبوع
    'ack_terms' => "أقر أنا الموقع أدناه بأنني استلمت العهدة الموضحة بهذا السند بحالة جيدة وصالحة للاستخدام، "
        . "وأتعهد بالمحافظة عليها واستخدامها في أغراض العمل فقط، وعدم التصرف فيها بالبيع أو الإعارة، "
        . "وردها عند طلبها أو عند انتهاء علاقتي بالعمل، وأتحمل قيمتها في حالة فقدها أو تلفها نتيجة الإهمال.",
    'return_terms' => "تم استلام العهدة الموضحة بهذا السند من الموظف بالحالة المذكورة قرين كل صنف.",

    // تنتهي جلسة الدخول بعد هذه المدة (بالدقائق) بدون نشاط فعلي من المستخدم، وتتجدد مع كل استخدام للنظام
    'session_minutes' => 360,
    // الإهلاك: التنبيه قبل انتهاء العمر الافتراضي للصنف بالمدة دي (بالشهور)
    'life_warn_months' => 3,
    // نظام الـ HR: المرتبات والتأمينات والحوافز والبونس بالجنيه والتكاليف. false = نسخة من غير أي فلوس (ولا حتى لمدير النظام):
    // السيرفر مابيبعتش أي مبلغ، وصلاحيات الفلوس وشاشاتها بتختفي. التقييم بالنسبة المئوية بيفضل شغال
    'hr_money' => false,
    // نظام الـ HR: التنبيه قبل انتهاء عقد الموظف بالمدة دي (بالأيام)
    'hr_contract_warn_days' => 60,
    // يظهر تنبيه "استمرار الجلسة" قبل انتهاء المهلة بهذه المدة (بالدقائق)
    'session_warn_minutes' => 5,
    // تغيير معرّف الجلسة دوريًا كل هذه المدة (بالدقائق) بدون فقد تسجيل الدخول
    'session_regen_minutes' => 30,
    // فولدر الإقرارات الورقية الموقّعة (Scan). فارغ = فولدر attachments بجوار قاعدة البيانات، خارج مسار الموقع
    'attachments_path' => '',
    // حدود رفع الإقرار الموقّع: حجم الملف الواحد والإجمالي (ميجابايت) وأقصى عدد صور
    'scan_max_file_mb' => 15,
    'scan_max_total_mb' => 60,
    'scan_max_files' => 20,
    // فولدر ملفات الجلسات. فارغ = فولدر sessions بجوار قاعدة البيانات، بعيدًا عن تنظيف PHP العام للجلسات
    'session_path' => '',
    // فولدر ملفات الاستيراد المؤقتة (Excel بين المعاينة والتنفيذ). فارغ = فولدر imports بجوار قاعدة البيانات
    'imports_path' => '',

    // ---- أمان الدخول
    // أقل طول لكلمة المرور الجديدة (لازم فيها حروف وأرقام)
    'password_min_length' => 10,
    // بعد العدد ده من المحاولات الخاطئة لنفس الحساب من نفس الجهاز، الدخول بيتقفل المدة دي (بالدقائق)
    'login_max_failures' => 5,
    // وأي جهاز (عنوان IP) يعدّي العدد ده من المحاولات الخاطئة على كل الحسابات بيتقفل نفس المدة
    'login_ip_max_failures' => 100,   // لكل IP: موظفين المكتب كلهم ممكن يطلعوا بنفس الـ IP، فالرقم كبير علشان محدش يقفل على الكل
    'login_lock_minutes' => 15,
    // أقصى مدة للجلسة من وقت تسجيل الدخول (بالساعات) حتى لو المستخدم شغّال
    'session_absolute_hours' => 12,
    // مفتاح التطبيق (32 حرفًا على الأقل) لتشفير أسرار التحقق بخطوتين. يتحط في .env أو config.local.php، ومايتكتبش هنا
    'app_key' => '',
    // الصلاحيات اللي صاحبها لازم يفعّل التحقق بخطوتين قبل ما يستخدم النظام (فاضي = اختياري للكل). مثال: ['user_save', 'req_admin']
    'mfa_required_perms' => [],
    // خلف Nginx: خد عنوان الجهاز الحقيقي من X-Real-IP (فعّلها بس لو النظام وراء البروكسي)
    'trust_proxy' => false,
];

// الإعدادات الحساسة من متغيرات البيئة (Docker / .env) لو موجودة، بدل الكتابة في الملفات
$env = function ($k) { $v = getenv($k); return $v === false || $v === '' ? null : $v; };
if ($env('HIH_DB_DRIVER')) {
    $config['db']['driver'] = $env('HIH_DB_DRIVER');
}
foreach (['host' => 'HIH_DB_HOST', 'port' => 'HIH_DB_PORT', 'name' => 'HIH_DB_NAME', 'user' => 'HIH_DB_USER'] as $k => $e) {
    if ($env($e) !== null) {
        $config['db']['mysql'][$k] = $k === 'port' ? (int)$env($e) : $env($e);
    }
}
// كلمة مرور قاعدة البيانات ومفتاح التطبيق: من ملف سري (Docker secrets) أو متغير بيئة
foreach (['db_pass' => 'HIH_DB_PASS', 'app_key' => 'HIH_APP_KEY'] as $k => $e) {
    $val = $env($e . '_FILE') && is_readable($env($e . '_FILE')) ? trim(file_get_contents($env($e . '_FILE'))) : $env($e);
    if ($val !== null) {
        if ($k === 'db_pass') {
            $config['db']['mysql']['pass'] = $val;
        } else {
            $config['app_key'] = $val;
        }
    }
}
foreach (['attachments_path' => 'HIH_ATTACHMENTS_PATH', 'session_path' => 'HIH_SESSION_PATH', 'imports_path' => 'HIH_IMPORTS_PATH', 'base_url' => 'HIH_BASE_URL'] as $k => $e) {
    if ($env($e) !== null) {
        $config[$k] = $env($e);
    }
}
if ($env('HIH_TRUST_PROXY') !== null) {
    $config['trust_proxy'] = $env('HIH_TRUST_PROXY') === '1';
}

if (is_file(__DIR__ . '/config.local.php')) {
    $local = require __DIR__ . '/config.local.php';
    if (is_array($local)) {
        $config = array_replace_recursive($config, $local);
    }
}

return $config;
