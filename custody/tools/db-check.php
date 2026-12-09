<?php
// فحص سلامة البيانات (قراءة بس، مابيعدّلش أي حاجة):
//   php tools/db-check.php
// - روابط بتشاور على صفوف مش موجودة (لكل علاقة في foreign_key_defs)
// - القيود الأجنبية الناقصة على MySQL، ونوع الجداول (InnoDB) وترميزها (utf8mb4)
// - صنف عليه أكتر من عهدة مفتوحة، أو حالته مش متسقة مع العهدة
// كود الخروج 0 = سليم، 1 = فيه ملاحظات

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
require __DIR__ . '/../lib.php';

$pdo = db();
$driver = db_driver();
$problems = 0;
$say = function ($ok, $msg) use (&$problems) {
    echo ($ok ? '  ✓ ' : '  ✗ ') . $msg . "\n";
    if (!$ok) {
        $problems++;
    }
};

echo "قاعدة البيانات: $driver — إصدار الجداول " . q_val("SELECT v FROM meta WHERE k = 'schema_version'") . "\n\n■ الروابط\n";
foreach (foreign_key_defs() as [$t, $c, $p]) {
    $n = (int)q_val("SELECT COUNT(*) FROM $t x LEFT JOIN $p y ON y.id = x.$c WHERE x.$c IS NOT NULL AND y.id IS NULL");
    if ($n) {
        $ids = array_column(q_all("SELECT x.id FROM $t x LEFT JOIN $p y ON y.id = x.$c WHERE x.$c IS NOT NULL AND y.id IS NULL LIMIT 10"), 'id');
        $say(false, "$t.$c: $n صف بيشاور على $p مش موجود (أمثلة id: " . implode(', ', $ids) . ')');
    }
}
$say(true, 'تم فحص ' . count(foreign_key_defs()) . ' علاقة');

if ($driver === 'mysql') {
    echo "\n■ MySQL\n";
    $have = array_column(q_all("SELECT CONSTRAINT_NAME FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE()"), 'CONSTRAINT_NAME');
    $missing = array_filter(foreign_key_defs(), function ($d) use ($have) { return !in_array('fk_' . $d[0] . '_' . $d[1], $have, true); });
    $say(!$missing, 'القيود الأجنبية: ' . (count(foreign_key_defs()) - count($missing)) . ' من ' . count(foreign_key_defs()) . ($missing ? ' — ناقص: ' . implode('، ', array_map(function ($d) { return $d[0] . '.' . $d[1]; }, $missing)) : ''));
    foreach (q_all("SELECT TABLE_NAME, ENGINE, TABLE_COLLATION FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()") as $r) {
        if ($r['ENGINE'] !== 'InnoDB' || strpos((string)$r['TABLE_COLLATION'], 'utf8mb4') !== 0) {
            $say(false, "{$r['TABLE_NAME']}: {$r['ENGINE']} / {$r['TABLE_COLLATION']} (المطلوب InnoDB / utf8mb4)");
        }
    }
    $say(true, 'نوع الجداول وترميزها اتفحص');
    $mode = (string)q_val('SELECT @@SESSION.sql_mode');
    $say(strpos($mode, 'STRICT_TRANS_TABLES') !== false, 'الوضع الصارم: ' . $mode);
    if ($issues = q_val("SELECT v FROM meta WHERE k = 'fk_issues'")) {
        $say(false, 'قيود اتسابت وقت الترقية بسبب بيانات قديمة: ' . implode('، ', json_decode($issues, true) ?: []));
    }
}

echo "\n■ العهد\n";
$dup = q_all('SELECT item_id, COUNT(*) AS n FROM custody WHERE in_handover_id IS NULL GROUP BY item_id HAVING COUNT(*) > 1');
$say(!$dup, $dup ? count($dup) . ' صنف عليه أكتر من عهدة مفتوحة (item_id: ' . implode(', ', array_column($dup, 'item_id')) . ')' : 'مفيش صنف عليه أكتر من عهدة مفتوحة');
$st = q_all("SELECT i.id, i.code, i.status FROM items i WHERE i.status IN (?, ?) AND NOT EXISTS (SELECT 1 FROM custody c WHERE c.item_id = i.id AND c.in_handover_id IS NULL)", [ST_SERVICE, ST_MAINT]);
$say(!$st, $st ? count($st) . ' صنف حالته «في الخدمة/صيانة» من غير عهدة مفتوحة (' . implode(', ', array_column(array_slice($st, 0, 10), 'code')) . ')' : 'حالات الأصناف متسقة مع العهد');
$open = q_all('SELECT i.code, i.status FROM custody c JOIN items i ON i.id = c.item_id WHERE c.in_handover_id IS NULL AND i.status = ?', [ST_STORE]);
$say(!$open, $open ? count($open) . ' صنف في «المخزن» وعليه عهدة مفتوحة (' . implode(', ', array_column(array_slice($open, 0, 10), 'code')) . ')' : 'مفيش صنف في المخزن وعليه عهدة مفتوحة');

echo "\n" . ($problems ? "فيه $problems ملاحظة محتاجة مراجعة\n" : "البيانات سليمة\n");
exit($problems ? 1 : 0);
