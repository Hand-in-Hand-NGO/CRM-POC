<?php
// في الآخر: فحص سلامة البيانات في القاعدة نفسها بعد كل الاختبارات (روابط، قيود، عهد مكررة، حالات)
$p = proc_open([PHP_BINARY, T::$appDir . '/tools/db-check.php'], [1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes, T::$appDir);
$out = stream_get_contents($pipes[1]) . stream_get_contents($pipes[2]);
$code = proc_close($p);
$bad = array_values(array_filter(explode("\n", $out), function ($l) { return strpos($l, '✗') !== false; }));
T::ok($code === 0, 'tools/db-check.php: البيانات سليمة بعد كل الاختبارات', implode(' | ', $bad) ?: trim($out));
