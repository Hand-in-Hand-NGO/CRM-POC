<?php
// Excel: التصدير والقالب لكل نظام ملفات xlsx سليمة، وإعادة استيراد نفس الملف مابتغيّرش حاجة، والملفات البايظة بتترفض

$a = t_admin();
foreach (['assets' => 'الأصول', 'hr' => 'الـ HR', 'fin' => 'الطلبات'] as $sys => $label) {
    foreach (['data.export' => 'تصدير', 'data.template' => 'قالب'] as $act => $what) {
        $r = $a->raw('api.php?action=' . $act . '&sys=' . $sys);
        $f = t_file($r['body'], 'xlsx');
        $z = new ZipArchive();
        $okZip = $r['code'] === 200 && substr($r['body'], 0, 2) === 'PK' && $z->open($f) === true;
        $sheets = $okZip ? substr_count((string)$z->getFromName('xl/workbook.xml'), '<sheet ') : 0;
        T::ok($okZip && $sheets > 0, "$what Excel لـ «{$label}» ملف xlsx سليم ($sheets شيت)", 'الكود ' . $r['code'] . ' ' . substr($r['body'], 0, 120));
        if ($act !== 'data.export' || !$okZip) {
            continue;
        }
        $up = $a->upload('data.import_preview', ['sys' => $sys, 'mode' => 'add'], ['file' => [$f, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', "export-$sys.xlsx"]]);
        $sum = $up['data']['summary'] ?? [];
        T::ok($up['ok'] && empty($sum['can_commit']) && empty($up['data']['errors']), "إعادة استيراد تصدير «{$label}» زي ما هو: مفيش جديد ولا أخطاء", ($up['error'] ?? '') . ' ' . json_encode($sum, JSON_UNESCAPED_UNICODE));
    }
}
$bad = $a->upload('data.import_preview', ['sys' => 'assets', 'mode' => 'add'], ['file' => [t_file(random_bytes(3000), 'xlsx'), 'application/octet-stream', 'bad.xlsx']]);
T::ok(!$bad['ok'] && $bad['code'] < 500, 'ملف Excel بايظ اترفض برسالة (الكود ' . $bad['code'] . ')', $bad['error'] ?? '');
$z = new ZipArchive();
$evil = sys_get_temp_dir() . '/hih-evil-' . bin2hex(random_bytes(3)) . '.xlsx';
$z->open($evil, ZipArchive::CREATE);
$z->addFromString('[Content_Types].xml', '<?xml version="1.0"?><!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]><Types>&e;</Types>');
$z->addFromString('xl/workbook.xml', '<?xml version="1.0"?><!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]><workbook>&e;</workbook>');
$z->close();
T::$ctx['tmp_files'][] = $evil;
$x = $a->upload('data.import_preview', ['sys' => 'assets', 'mode' => 'add'], ['file' => [$evil, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xxe.xlsx']]);
T::ok(!$x['ok'] && strpos((string)$x['error'] . json_encode($x['data']), 'root:') === false, 'ملف Excel فيه XXE (قراءة ملفات السيرفر) اترفض ومفيش تسريب', $x['error'] ?? '');
[$ro] = t_user(['pg_data', 'excel_export']);
T::denied($ro->upload('data.import_preview', ['sys' => 'assets', 'mode' => 'add'], ['file' => [$evil, 'application/octet-stream', 'x.xlsx']]), 403, 'صلاحية التصدير بس: الاستيراد مرفوض');
