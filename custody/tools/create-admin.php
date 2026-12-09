<?php
// إنشاء أول مدير للنظام، أو إعادة تعيين كلمة مرور مدير نسي كلمته (من الخادم بس، مش من المتصفح).
//   php tools/create-admin.php                       ← بيسأل عن اسم الدخول والاسم وكلمة المرور (الكتابة مخفية)
//   php tools/create-admin.php --reset <username>    ← كلمة مرور مؤقتة جديدة لحساب موجود (لازم يغيّرها عند الدخول) وإلغاء التحقق بخطوتين
//   للأتمتة: --username U --name N --password-stdin  ← كلمة المرور من الإدخال القياسي (مش في سطر الأوامر علشان ماتظهرش في سجل الأوامر)
// المدير الجديد بياخد كل الصلاحيات، وبيتطلب منه تغيير كلمة المرور عند أول دخول.
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
require dirname(__DIR__) . '/lib.php';
db();

$opts = getopt('', ['username:', 'name:', 'password-stdin', 'reset:', 'no-force-change']);

function ask($label, $hidden = false)
{
    fwrite(STDOUT, $label);
    if ($hidden && function_exists('posix_isatty') && posix_isatty(STDIN) && !function_exists('shell_exec')) {
        // shell_exec مقفولة في إعدادات التشغيل (Docker): الكتابة هتبان، فالأفضل --password-stdin
        fwrite(STDOUT, '(تنبيه: كلمة المرور هتظهر وأنت بتكتبها؛ للإخفاء استخدم --password-stdin) ');
    }
    if ($hidden && function_exists('posix_isatty') && posix_isatty(STDIN) && function_exists('shell_exec')) {
        shell_exec('stty -echo');
        $v = fgets(STDIN);
        shell_exec('stty echo');
        fwrite(STDOUT, "\n");
    } else {
        $v = fgets(STDIN);
    }
    return trim((string)$v);
}

function read_password($username)
{
    global $opts;
    if (isset($opts['password-stdin'])) {
        $pw = rtrim((string)fgets(STDIN), "\r\n");
    } else {
        $pw = ask('كلمة المرور: ', true);
        if ($pw !== ask('أعد كتابة كلمة المرور: ', true)) {
            fwrite(STDERR, "كلمتا المرور غير متطابقتين\n");
            exit(1);
        }
    }
    if ($err = password_policy_error($pw, $username)) {
        fwrite(STDERR, $err . "\n");
        exit(1);
    }
    return $pw;
}

$now = date('Y-m-d H:i:s');
if (isset($opts['reset'])) {
    $u = q_one('SELECT * FROM users WHERE username = ?', [$opts['reset']]);
    if (!$u) {
        fwrite(STDERR, "المستخدم غير موجود\n");
        exit(1);
    }
    $pw = read_password($u['username']);
    q('UPDATE users SET password_hash = ?, must_change = 1, active = 1, totp_secret = NULL, totp_enabled = 0, totp_last = 0, sess_ver = sess_ver + 1, password_changed_at = ? WHERE id = ?',
        [password_make($pw), $now, $u['id']]);
    insert('activity_log', ['user_id' => $u['id'], 'action' => 'إعادة تعيين كلمة المرور من الخادم', 'entity' => 'user', 'entity_id' => $u['id'], 'details' => $u['username'], 'created_at' => $now]);
    fwrite(STDOUT, "تم. يدخل {$u['username']} بكلمة المرور المؤقتة ويغيّرها فورًا.\n");
    exit(0);
}

$username = $opts['username'] ?? ask('اسم الدخول (بالإنجليزية): ');
if (!preg_match('/^[A-Za-z0-9._-]{3,64}$/', $username)) {
    fwrite(STDERR, "اسم الدخول بالإنجليزية فقط (حروف وأرقام . _ -) من 3 إلى 64\n");
    exit(1);
}
if (q_val('SELECT id FROM users WHERE username = ?', [$username])) {
    fwrite(STDERR, "اسم الدخول موجود بالفعل. لإعادة تعيين كلمة مروره: php tools/create-admin.php --reset $username\n");
    exit(1);
}
$name = $opts['name'] ?? ask('الاسم: ');
if (mb_strlen($name) < 2) {
    fwrite(STDERR, "اكتب الاسم\n");
    exit(1);
}
$pw = read_password($username);
$perms = array_values(array_diff(array_keys(PERMS), ['pg_mycustody']));
$id = insert('users', ['username' => $username, 'name' => mb_substr($name, 0, 190), 'password_hash' => password_make($pw), 'role' => 'user',
    'perms' => json_encode($perms), 'active' => 1, 'must_change' => isset($opts['no-force-change']) ? 0 : 1, 'created_at' => $now, 'password_changed_at' => $now]);
insert('activity_log', ['user_id' => $id, 'action' => 'إنشاء مدير النظام من الخادم', 'entity' => 'user', 'entity_id' => $id, 'details' => $username, 'created_at' => $now]);
fwrite(STDOUT, "تم إنشاء المدير $username" . (isset($opts['no-force-change']) ? '' : '، وسيُطلب منه تغيير كلمة المرور عند أول دخول') . ".\n");
