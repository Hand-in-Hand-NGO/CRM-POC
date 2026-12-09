<?php
// في الآخر: فحص سلامة البيانات في القاعدة نفسها بعد كل الاختبارات (روابط، قيود، عهد مكررة، حالات)
[$code, $out] = t_tool('db-check.php');
$bad = array_values(array_filter(explode("\n", $out), function ($l) { return strpos($l, '✗') !== false; }));
T::ok($code === 0, 'tools/db-check.php: البيانات سليمة بعد كل الاختبارات', implode(' | ', $bad) ?: trim($out));
