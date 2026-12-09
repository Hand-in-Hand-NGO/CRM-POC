<?php
// دورة كاملة: الهيكل ← التعيين ← العقود والأوراق ← الأصل ← التسليم ← الإقرار الموقّع ← النقل ← المرتجع ← إخلاء الطرف

$a = t_admin();
$org = $a->get('hr.org');
T::success($org, 'الهيكل التنظيمي اتفتح');
$root = t_find($org['data']['depts'] ?? [], function ($d) { return $d['parent_id'] === null; });
T::ok($root !== null, 'أعلى الشجرة موجود من التثبيت');

// ---------- الإدارات
$r = $a->post('hr.dept_save', ['name' => 'إدارة اختبار ' . t_uid(''), 'parent_id' => $root['id']]);
T::success($r, 'إضافة إدارة');
$D = (int)($r['data']['id'] ?? 0);
$r = $a->post('hr.dept_save', ['name' => 'قسم فرعي ' . t_uid(''), 'parent_id' => $D]);
$D2 = (int)($r['data']['id'] ?? 0);
T::ok($D2 > 0, 'إضافة قسم تحت الإدارة');
T::ok(!$a->post('hr.dept_delete', ['id' => $D])['ok'], 'مايتحذفش إدارة تحتها أقسام');
T::ok(!$a->post('hr.dept_save', ['id' => $D, 'name' => 'x', 'parent_id' => $D2])['ok'], 'مايتنقلش إدارة تحت قسم من أقسامها (دايرة)');

// ---------- التعيين
$hire = function ($name, $dept, $title, $extra = []) use ($a) {
    return $a->post('hr.hire', array_merge(['name' => $name, 'dept_id' => $dept, 'title' => $title, 'hire_date' => date('Y-m-d')], $extra));
};
$code = 'E' . random_int(10000, 99999);
$r = $hire('مدير إدارة الاختبار', $D, 'مدير الإدارة', ['code' => $code, 'national_id' => '29001011234567']);
T::success($r, 'تعيين موظف (المدير)');
$M = (int)($r['data']['employee_id'] ?? 0);
T::ok(!$hire('موظف بنفس الكود', $D, 'محاسب', ['code' => $code])['ok'], 'رفض كود موظف مكرر');
T::ok(!$hire('موظف رقم قومي غلط', $D, 'محاسب', ['national_id' => '123'])['ok'], 'رفض رقم قومي مش 14 رقم');
T::ok(!$hire('اسم', $D, 'محاسب')['ok'], 'رفض اسم ناقص');
T::success($a->post('hr.place', ['employee_id' => $M, 'dept_id' => $D, 'title' => 'مدير الإدارة', 'is_manager' => 1]), 'تسكين الموظف كمدير للإدارة');
$E1 = (int)($hire('موظف أول للاختبار', $D, 'أخصائي')['data']['employee_id'] ?? 0);
$E2 = (int)($hire('موظف ثاني للاختبار', $D, 'أخصائي')['data']['employee_id'] ?? 0);
T::ok($E1 && $E2, 'تعيين موظفين في الإدارة');
T::$ctx['dept'] = $D;
T::$ctx['dept_sub'] = $D2;
T::$ctx['emp_manager'] = $M;
T::$ctx['emp1'] = $E1;
T::$ctx['emp2'] = $E2;

// وظيفة جاري التعيين ← التعيين عليها بيشيلها
$r = $a->post('hr.position_save', ['dept_id' => $D, 'title' => 'محاسب', 'count' => 1]);
T::success($r, 'إضافة وظيفة جاري التعيين عليها');
$pos = t_find($a->get('hr.org')['data']['positions'] ?? [], function ($p) use ($D) { return (int)$p['dept_id'] === $D && $p['title'] === 'محاسب'; });
T::ok($pos !== null, 'الوظيفة ظاهرة في الهيكل');
$r = $hire('محاسب على الوظيفة', 0, '', ['position_id' => $pos['id'] ?? 0]);
T::success($r, 'تعيين على الوظيفة');
T::ok(!$hire('محاسب تاني على نفس الوظيفة', 0, '', ['position_id' => $pos['id'] ?? 0])['ok'], 'الوظيفة اتشالت بعد التعيين عليها');

// ---------- العقود والأوراق
$r = $a->upload('hr.contract_save', ['employee_id' => $E1, 'start_date' => date('Y-m-d'), 'end_date' => date('Y-m-d', strtotime('+1 year')), 'notes' => 'عقد سنة'], ['file' => [t_pdf('contract'), 'application/pdf', 'عقد.pdf']]);
T::success($r, 'رفع عقد PDF');
$r = $a->upload('hr.doc_upload', ['employee_id' => $E1, 'kind' => 'المؤهل الدراسي', 'title' => 'بكالوريوس'], ['file' => [t_jpg(), 'image/jpeg', 'مؤهل.jpg']]);
T::success($r, 'رفع ورقة (صورة)');
$bad = $a->upload('hr.doc_upload', ['employee_id' => $E1, 'kind' => 'أخرى'], ['file' => [t_file("<?php echo 'x';", 'pdf'), 'application/pdf', 'evil.pdf']]);
T::ok(!$bad['ok'], 'رفض ملف PHP متنكر في امتداد PDF (فحص المحتوى الفعلي)');
$bad = $a->upload('hr.doc_upload', ['employee_id' => $E1, 'kind' => 'أخرى'], ['file' => [t_file('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>', 'png'), 'image/png', 'x.png']]);
T::ok(!$bad['ok'], 'رفض SVG متنكر في صورة');
$p = $a->get('hr.profile', ['id' => $E1]);
T::success($p, 'ملف الموظف');
$contract = $p['data']['employee']['contracts'][0] ?? null;
$doc = t_find($p['data']['employee']['docs'] ?? [], function ($d) { return $d['kind'] === 'المؤهل الدراسي'; });
T::ok($contract && $doc, 'العقد والورقة ظاهرين في ملف الموظف');
$dl = $a->raw('api.php?action=hr.file&kind=contract&id=' . ($contract['id'] ?? 0));
T::ok($dl['code'] === 200 && strpos($dl['body'], '%PDF') === 0, 'تحميل العقد رجّع نفس الـ PDF');
T::ok(stripos($dl['headers'], 'x-content-type-options: nosniff') !== false, 'تحميل الملفات عليه nosniff');
T::success($a->post('hr.doc_delete', ['id' => $doc['id'] ?? 0]), 'حذف الورقة');
T::ok(!$a->post('employees.delete', ['id' => $E1])['ok'], 'مايتحذفش موظف له عقود (يتوقف بدل الحذف)');

// ---------- الأصول
$laptop = function ($serial) use ($a) {
    return $a->post('items.save', ['type' => 'laptop', 'item_condition' => 'جيد', 'value' => 25000, 'purchase_date' => date('Y-m-d'), 'location' => 'المقر',
        'specs' => ['brand' => 'Dell', 'model' => 'Latitude 5420', 'serial_no' => $serial]]);
};
$sn = 'SN' . strtoupper(bin2hex(random_bytes(4)));
$r = $laptop($sn);
T::success($r, 'إضافة لاب توب');
$I1 = (int)($r['data']['id'] ?? 0);
T::ok(preg_match('/^[A-Z]+-\d{5}$/', (string)($r['data']['code'] ?? '')) === 1, 'كود الأصل اتولّد تلقائي (' . ($r['data']['code'] ?? '') . ')');
T::ok(!$laptop($sn)['ok'], 'رفض سيريال مكرر');
$I2 = (int)($laptop('SN' . strtoupper(bin2hex(random_bytes(4))))['data']['id'] ?? 0);
$I3 = (int)($laptop('SN' . strtoupper(bin2hex(random_bytes(4))))['data']['id'] ?? 0);
T::$ctx['items'] = [$I1, $I2, $I3];
// الشرائح وماكينات POS متوقفة في التثبيت الجديد: تشغيلها من إعدادات الأصناف
$types = $a->get('types.list')['data'] ?? [];
foreach (['sim', 'pos'] as $tk) {
    $def = t_find($types['types'] ?? $types, function ($t) use ($tk) { return ($t['key'] ?? '') === $tk; });
    if ($def) {
        $def['active'] = true;
        T::success($a->post('types.save', ['key' => $tk, 'def' => $def]), "تشغيل نوع «{$def['label']}» من إعدادات الأصناف");
    } else {
        T::ok(false, "نوع $tk موجود في types.list", json_encode(array_slice((array)$types, 0, 1), JSON_UNESCAPED_UNICODE));
    }
}
$sim = $a->post('items.save', ['type' => 'sim', 'item_condition' => 'جيد', 'specs' => ['serial_no' => '010' . random_int(10000000, 99999999), 'brand' => 'فودافون']]);
T::success($sim, 'إضافة شريحة');
$pos1 = $a->post('items.save', ['type' => 'pos', 'item_condition' => 'جيد', 'specs' => ['brand' => 'Ingenico', 'model' => 'Move5000', 'serial_no' => 'POS' . random_int(1000, 9999), 'sim_item_id' => $sim['data']['id'] ?? 0]]);
T::success($pos1, 'ماكينة POS مربوطة بالشريحة');
$pos2 = $a->post('items.save', ['type' => 'pos', 'item_condition' => 'جيد', 'specs' => ['brand' => 'Ingenico', 'model' => 'Move5000', 'serial_no' => 'POS' . random_int(10000, 99999), 'sim_item_id' => $sim['data']['id'] ?? 0]]);
T::ok(!$pos2['ok'], 'نفس الشريحة ماتتربطش بماكينتين');
T::ok(!$a->post('items.delete', ['id' => $sim['data']['id'] ?? 0])['ok'], 'مايتحذفش شريحة مربوطة بماكينة');

// ---------- التسليم
$r = $a->post('custody.assign', ['employee_id' => $E1, 'date' => date('Y-m-d'), 'lines' => [['item_id' => $I1], ['item_id' => $I2]]]);
T::success($r, 'تسليم عهدة (صنفين) للموظف');
$H = (int)($r['data']['id'] ?? 0);
T::ok(!empty($r['data']['doc_no']), 'السند اتعمله رقم (' . ($r['data']['doc_no'] ?? '') . ')');
$it = $a->get('items.get', ['id' => $I1]);
T::eq($it['data']['item']['status'] ?? $it['data']['status'] ?? null, 'جاري التوقيع', 'الصنف بقى «جاري التوقيع» لحد رفع الإقرار');
T::ok(!$a->post('custody.assign', ['employee_id' => $E2, 'date' => date('Y-m-d'), 'lines' => [['item_id' => $I1]]])['ok'], 'مايتسلّمش صنف مع موظف تاني');
$sub = (int)($hire('موظف مش متسكّن', $D2, 'أخصائي')['data']['employee_id'] ?? 0);
T::ok($sub > 0, 'موظف في قسم فرعي');

// ---------- الإقرار الموقّع
$up = function ($h, $files, $extra = []) use ($a) {
    $f = [];
    foreach ($files as $i => $path) {
        $f["files[$i]"] = [$path, mime_content_type($path), basename($path)];
    }
    return $a->upload('handovers.paper_upload', array_merge(['handover_id' => $h, 'signed_on' => date('Y-m-d'), 'confirm' => 1], $extra), $f);
};
T::ok(!$up($H, [t_pdf()], ['confirm' => 0])['ok'], 'الرفع من غير تأكيد مرفوض');
T::ok(!$up($H, [t_file('not a pdf at all', 'pdf')])['ok'], 'ملف مش PDF حقيقي مرفوض');
$r = $up($H, [t_jpg(), t_jpg()]);
T::success($r, 'رفع الإقرار الموقّع (صورتين ← PDF)');
T::eq($a->get('items.get', ['id' => $I1])['data']['item']['status'] ?? null, 'في الخدمة', 'بعد الإقرار الصنف بقى «في الخدمة»');
$hv = $a->get('handovers.get', ['id' => $H]);
$scan = $hv['data']['paper_scan'] ?? ($hv['data']['scans'][0] ?? null);
T::ok(!empty($hv['data']['paper_signed_on']), 'السند عليه تاريخ التوقيع الورقي');
T::ok(!$up($H, [t_pdf()])['ok'], 'رفع إقرار تاني من غير «استبدال» مرفوض');

// ---------- النقل لموظف تاني
$open = t_find($a->get('custody.list', ['employee_id' => $E1, 'state' => 'open'])['data'] ?? [], function ($c) use ($I2) { return (int)$c['item_id'] === $I2; });
T::ok($open !== null, 'العهدة المفتوحة ظاهرة في قايمة العهد');
$r = $a->post('custody.transfer', ['to_employee_id' => $E2, 'date' => date('Y-m-d'), 'lines' => [['custody_id' => $open['id'] ?? 0, 'condition' => 'جيد']]]);
T::success($r, 'نقل صنف لموظف تاني');
T::eq($a->get('items.get', ['id' => $I2])['data']['item']['status'] ?? null, 'جاري التوقيع', 'بعد النقل: «جاري التوقيع» عند الموظف الجديد');
T::ok(!$a->post('custody.transfer', ['to_employee_id' => $E2, 'date' => date('Y-m-d'), 'lines' => [['custody_id' => $open['id'] ?? 0]]])['ok'], 'نفس العهدة ماتتنقلش مرتين');

// ---------- المرتجع
$o1 = t_find($a->get('custody.list', ['employee_id' => $E1, 'state' => 'open'])['data'] ?? [], function ($c) use ($I1) { return (int)$c['item_id'] === $I1; });
T::ok(!$a->post('custody.return', ['date' => date('Y-m-d', strtotime('-400 days')), 'lines' => [['custody_id' => $o1['id'] ?? 0]]])['ok'], 'تاريخ مرتجع قبل التسليم مرفوض');
$r = $a->post('custody.return', ['date' => date('Y-m-d'), 'lines' => [['custody_id' => $o1['id'] ?? 0, 'condition' => 'جيد', 'status' => 'المخزن']]]);
T::success($r, 'مرتجع الصنف');
$RH = (int)($r['data']['id'] ?? 0);
T::eq($a->get('items.get', ['id' => $I1])['data']['item']['status'] ?? null, 'جاري التوقيع', 'المرتجع بيستنى إقراره الموقّع');
T::success($up($RH, [t_pdf('return')]), 'رفع إقرار المرتجع');
T::eq($a->get('items.get', ['id' => $I1])['data']['item']['status'] ?? null, 'المخزن', 'بعد إقرار المرتجع الصنف رجع «المخزن»');
T::ok(!$a->post('items.delete', ['id' => $I1])['ok'], 'مايتحذفش صنف له سجل تسليم');

// ---------- الحالات: مفقود ← إرجاع للمخزن
T::success($a->post('items.set_status', ['id' => $I3, 'status' => 'مفقودة', 'notes' => 'اختبار']), 'تغيير حالة صنف لـ «مفقودة»');
T::ok(!$a->post('items.save', ['id' => $I3, 'type' => 'laptop', 'specs' => ['brand' => 'Dell', 'model' => 'x', 'serial_no' => 'zz' . random_int(1, 99999)]])['ok'], 'المفقود مايتعدّلش');
T::success($a->post('items.restore', ['id' => $I3, 'notes' => 'اتلقى']), 'إرجاع المفقود للمخزن');
$tmp = (int)($laptop('SN' . strtoupper(bin2hex(random_bytes(4))))['data']['id'] ?? 0);
T::success($a->post('items.delete', ['id' => $tmp]), 'حذف صنف ماتسلّمش قبل كده');

// ---------- القوائم والتقارير
foreach (['dashboard' => [], 'lookups' => [], 'items.list' => ['q' => 'Dell'], 'items.status_counts' => [], 'custody.list' => [], 'handovers.list' => [], 'employees.list' => [], 'log.list' => [], 'types.list' => [], 'hr.link_alerts' => []] as $act => $q) {
    $r = $a->get($act, $q);
    T::ok($r['ok'], "$act شغّال (" . round($r['ms']) . ' م.ث)', $r['error'] ?? '');
}
$csv = $a->raw('api.php?action=export&what=items');
T::ok($csv['code'] === 200 && strpos($csv['headers'], 'text/csv') !== false && mb_strpos($csv['body'], 'Dell') !== false, 'تصدير CSV للأصول بالعربي');

// ---------- إخلاء الطرف
$o2 = t_find($a->get('custody.list', ['employee_id' => $E2, 'state' => 'open'])['data'] ?? [], function ($c) use ($I2) { return (int)$c['item_id'] === $I2; });
T::success($a->post('hr.leave_start', ['employee_id' => $E2, 'reason' => 'استقالة', 'last_day' => date('Y-m-d')]), 'بدء إخلاء طرف');
T::ok(!$a->post('custody.assign', ['employee_id' => $E2, 'date' => date('Y-m-d'), 'lines' => [['item_id' => $I3]]])['ok'], 'موظف في إخلاء طرف مايستلمش عهدة جديدة');
foreach (array_keys(['account' => 1, 'handover' => 1, 'settlement' => 1]) as $k) {
    $a->post('hr.offboard_check', ['employee_id' => $E2, 'key' => $k, 'done' => 1]);
}
T::ok(!$a->post('hr.certify', ['employee_id' => $E2])['ok'], 'شهادة إخلاء الطرف مرفوضة وهو لسه معاه عهدة');
$r = $a->post('custody.return', ['date' => date('Y-m-d'), 'lines' => [['custody_id' => $o2['id'] ?? 0, 'condition' => 'جيد', 'status' => 'المخزن']]]);
T::success($r, 'مرتجع عهدته');
$up((int)($r['data']['id'] ?? 0), [t_pdf('ret2')]);
$r = $a->post('hr.certify', ['employee_id' => $E2, 'vacate' => 1]);
T::ok($r['ok'] && preg_match('/^EKH-\d{4}-\d{4}$/', (string)($r['data']['cert_no'] ?? '')), 'شهادة إخلاء الطرف اتعملت برقم (' . ($r['data']['cert_no'] ?? $r['error']) . ')');
T::ok(t_find($a->get('hr.org')['data']['positions'] ?? [], function ($p) use ($D) { return (int)$p['dept_id'] === $D && $p['title'] === 'أخصائي'; }) !== null, 'مكانه بقى وظيفة جاري التعيين عليها');
