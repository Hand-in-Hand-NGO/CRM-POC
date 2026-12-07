<?php
// يكتب ملف Excel بكل بيانات النظام من نسخة قاعدة البيانات، بنفس شكل «تصدير البيانات Excel» وقالب الاستيراد.
// بيشغّله سكربت النسخ الاحتياطي اليومي على السيرفر:
//   php tools/backup-xlsx.php /path/snapshot.sqlite /path/out.xlsx [assets|hr|fin]
// النظام الافتراضي الأصول (زي الأول). hr = ملف نظام الـ HR، fin = ملف المشتريات والمصروفات (نفس ملفات صفحاتها)
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
if ($argc < 3 || !is_file($argv[1])) {
    fwrite(STDERR, "usage: php tools/backup-xlsx.php <snapshot.sqlite> <out.xlsx> [assets|hr|fin]\n");
    exit(2);
}
require dirname(__DIR__) . '/lib.php';
// القراءة من النسخة، مش من قاعدة الإنتاج
$CONFIG['db'] = ['driver' => 'sqlite', 'sqlite_path' => $argv[1]];
foreach (['dataio', 'hrio', 'finio', 'types', 'hr', 'purchase'] as $f) {
    require_once dirname(__DIR__) . '/' . $f . '.php';
}
$sys = $argv[3] ?? 'assets';
if (!isset(DX_SYSTEMS[$sys])) {
    fwrite(STDERR, "unknown system: $sys (assets|hr|fin)\n");
    exit(2);
}
dx_sys($sys);
if (!xlsx_available()) {
    fwrite(STDERR, "PHP extensions zip and xml are required\n");
    exit(1);
}
$counts = dx_write_workbook($argv[2], 'backup');
echo 'xlsx ok: ' . implode(', ', array_map(function ($k, $n) {
    return $k . '=' . $n;
}, array_keys($counts), $counts)) . "\n";
