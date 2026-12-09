<?php
// نقل بيانات نظام شغّال على SQLite إلى MySQL (مرة واحدة عند الانتقال).
//   php tools/migrate-sqlite-to-mysql.php /path/custody.sqlite
// قاعدة MySQL المستهدفة هي اللي في config.local.php (أو متغيرات البيئة)، ولازم تكون جديدة (من غير بيانات تشغيل).
// الأداة مابتمسحش ولا بتكتب فوق بيانات حقيقية: لو MySQL فيها موظفين أو أصناف أو طلبات أو أكتر من مستخدم بترفض.
// ملف SQLite بيتفتح للقراءة بس، وبيتحدّث لآخر إصدار في نسخة مؤقتة لو كان أقدم.
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
if ($argc < 2 || !is_file($argv[1])) {
    fwrite(STDERR, "usage: php tools/migrate-sqlite-to-mysql.php <custody.sqlite>\n");
    exit(2);
}
require dirname(__DIR__) . '/lib.php';
if (cfg('db')['driver'] !== 'mysql') {
    fwrite(STDERR, "config db.driver must be mysql\n");
    exit(2);
}

// نسخة مؤقتة من SQLite علشان التحديث لآخر إصدار مايلمسش الملف الأصلي
$tmp = sys_get_temp_dir() . '/hih-migrate-' . bin2hex(random_bytes(4)) . '.sqlite';
copy($argv[1], $tmp);
$src = new PDO('sqlite:' . $tmp);
$src->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
$src->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);
install_schema($src, 'sqlite');

$dst = db(); // بيعمل الجداول في MySQL لو مش موجودة
$business = ['employees', 'items', 'custody', 'handovers', 'purchase_requests', 'maintenance_requests', 'employee_contracts'];
foreach ($business as $t) {
    if ((int)$dst->query("SELECT COUNT(*) FROM `$t`")->fetchColumn() > 0) {
        fwrite(STDERR, "refused: MySQL table $t already has data. Use an empty database.\n");
        unlink($tmp);
        exit(1);
    }
}
if ((int)$dst->query('SELECT COUNT(*) FROM users')->fetchColumn() > 1) {
    fwrite(STDERR, "refused: MySQL already has users. Use an empty database.\n");
    unlink($tmp);
    exit(1);
}

$tables = array_column($src->query("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")->fetchAll(), 'name');
$dstTables = array_column($dst->query('SHOW TABLES')->fetchAll(PDO::FETCH_NUM), 0);
$dst->exec('SET FOREIGN_KEY_CHECKS = 0');
$dst->beginTransaction();
$report = [];
$autoinc = [];
try {
    foreach ($tables as $t) {
        if (!in_array($t, $dstTables, true)) {
            $report[] = "skip $t (not in MySQL schema)";
            continue;
        }
        $dcols = array_column($dst->query("SHOW COLUMNS FROM `$t`")->fetchAll(), 'Field');
        $scols = array_column($src->query("PRAGMA table_info(`$t`)")->fetchAll(), 'name');
        $cols = array_values(array_intersect($scols, $dcols));
        // الصفوف اللي التثبيت الجديد بيحطها (أنواع الأصناف، الوظائف، أعلى الشجرة، المستخدم الأول) بتتبدّل ببيانات النظام القديم
        $dst->exec("DELETE FROM `$t`");
        $ins = $dst->prepare("INSERT INTO `$t` (`" . implode('`,`', $cols) . "`) VALUES (" . implode(',', array_fill(0, count($cols), '?')) . ')');
        $n = 0;
        foreach ($src->query("SELECT `" . implode('`,`', $cols) . "` FROM `$t`") as $row) {
            $ins->execute(array_values($row));
            $n++;
        }
        if (in_array('id', $cols, true)) {
            $autoinc[$t] = (int)$dst->query("SELECT COALESCE(MAX(id), 0) FROM `$t`")->fetchColumn() + 1;
        }
        $report[] = sprintf('%-28s %d', $t, $n);
    }
    $dst->commit();
} catch (Throwable $e) {
    if ($dst->inTransaction()) {
        $dst->rollBack();
    }
    $dst->exec('SET FOREIGN_KEY_CHECKS = 1');
    unlink($tmp);
    fwrite(STDERR, 'failed: ' . $e->getMessage() . "\n");
    exit(1);
}
$dst->exec('SET FOREIGN_KEY_CHECKS = 1');
// بعد الـ commit (ALTER TABLE في MySQL بيعمل commit ضمني)
foreach ($autoinc as $t => $next) {
    $dst->exec("ALTER TABLE `$t` AUTO_INCREMENT = " . $next);
}
unlink($tmp);
// روابط في البيانات القديمة بتشاور على صفوف مش موجودة (SQLite ماكانش بيمنعها): بتتعرض للمراجعة ومش بتتعدّل
foreach (foreign_key_defs() as [$t, $c, $p]) {
    $n = (int)$dst->query("SELECT COUNT(*) FROM $t x LEFT JOIN $p y ON y.id = x.$c WHERE x.$c IS NOT NULL AND y.id IS NULL")->fetchColumn();
    if ($n) {
        $report[] = "WARNING: $t.$c has $n row(s) pointing to a missing $p row — review with: php tools/db-check.php";
    }
}
echo implode("\n", $report), "\n";
echo "done. Copy the attachments folder too (see docs/BACKUP_AND_RESTORE.md).\n";
