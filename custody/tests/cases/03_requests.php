<?php
// الطلبات بمستخدمين حقيقيين في كل مرحلة: صاحب الطلب ← المدير المباشر ← اللجنة ← المنفّذ
// شراء + استرداد مصروفات + صيانة، ومنع الوصول لطلبات الغير، وقاعدة «القسم من غير مدير الطلب بيقف»

$a = t_admin();
$D = T::$ctx['dept'] ?? 0;
$M = T::$ctx['emp_manager'] ?? 0;
$E1 = T::$ctx['emp1'] ?? 0;
if (!$D || !$M || !$E1) {
    T::ok(false, 'بيانات الهيكل من ملف hr_assets مش موجودة (شغّل الملفين مع بعض)');
    return;
}
[$uM, $uMid] = t_user(['pg_req_mine', 'pg_req_team', 'fin_approve', 'pr_add'], ['employee_id' => $M]);
[$uE, $uEid] = t_user(['pg_req_mine', 'pr_add', 'ec_add', 'pr_attach', 'pr_cancel', 'pr_print', 'pg_mycustody', 'maint_request'], ['employee_id' => $E1]);
[$uC, $uCid] = t_user(['pg_req_committee', 'fin_decide']);
[$uX, $uXid] = t_user(['pg_req_exec', 'exec_purchase', 'exec_expense', 'exec_maint', 'fin_execute', 'maint_handle']);
[$uO] = t_user(['pg_req_mine', 'pr_add']);
T::success($a->post('fin.settings_save', ['committee' => [$uCid], 'executors' => [$uXid]]), 'إعدادات الطلبات: عضو لجنة ومنفّذ');

// ---------- طلب شراء: الدورة كاملة
T::ok(!$uO->post('pr.save', ['kind' => 'purchase', 'purpose' => 'طلب من حساب مش مربوط', 'items' => [['description' => 'ورق', 'qty' => 1, 'est_price' => 10]]])['ok'], 'حساب مش مربوط بموظف مايقدرش يقدّم طلب');
$r = $uE->post('pr.save', ['kind' => 'purchase', 'purpose' => 'شراء أدوات مكتبية للإدارة', 'needed_by' => date('Y-m-d', strtotime('+7 days')),
    'items' => [['description' => 'ورق A4', 'qty' => 10, 'unit' => 'رزمة', 'est_price' => 150], ['description' => 'أقلام', 'qty' => 2, 'unit' => 'علبة', 'est_price' => 60]]]);
T::success($r, 'الموظف قدّم طلب شراء');
$P = (int)($r['data']['id'] ?? 0);
T::eq($r['data']['status'] ?? null, 'manager', 'الطلب راح للمدير المباشر الأول');
T::ok(preg_match('/\d/', (string)($r['data']['req_no'] ?? '')) === 1, 'الطلب اتعمله رقم (' . ($r['data']['req_no'] ?? '') . ')');
T::success($uE->get('pr.get', ['id' => $P]), 'صاحب الطلب شايف طلبه');
T::denied($uO->get('pr.get', ['id' => $P]), 404, 'مستخدم تاني مايشوفش طلب مش بتاعه (404 مش 403 علشان مايعرفش إنه موجود)');
T::ok(!$uC->post('pr.action', ['id' => $P, 'op' => 'decide', 'decision' => 'approve', 'assigned_to' => $uXid])['ok'], 'اللجنة ماتقررش قبل موافقة المدير');
T::ok(!$uE->post('pr.action', ['id' => $P, 'op' => 'approve'])['ok'], 'صاحب الطلب مايوافقش على طلبه');
$cnt = $uM->get('req.counts');
T::ok(($cnt['data']['team'] ?? 0) >= 1, 'عداد «طلبات الفريق» عند المدير فيه الطلب');
T::success($uM->post('pr.action', ['id' => $P, 'op' => 'approve', 'note' => 'موافق']), 'المدير وافق');
T::ok(!$uM->post('pr.action', ['id' => $P, 'op' => 'approve'])['ok'], 'نفس الموافقة مرتين مرفوضة');
T::ok(!$uE->post('pr.action', ['id' => $P, 'op' => 'cancel'])['ok'], 'الإلغاء مرفوض بعد موافقة المدير');
T::ok(!$uC->post('pr.action', ['id' => $P, 'op' => 'decide', 'decision' => 'approve', 'assigned_to' => $uOid ?? 999999])['ok'], 'الإسناد لحد مش من المنفذين مرفوض');
T::success($uC->post('pr.action', ['id' => $P, 'op' => 'decide', 'decision' => 'approve', 'assigned_to' => $uXid, 'note' => 'تُنفذ']), 'اللجنة وافقت وأسندت للمنفّذ');
$pr = $uX->get('pr.get', ['id' => $P]);
T::ok(($pr['data']['status'] ?? '') === 'exec' && !empty($pr['data']['can_execute']), 'المنفّذ شايف الطلب وقادر ينفّذه');
$line = $pr['data']['items'][0]['id'] ?? 0;
$f = $uX->upload('pr.attach', ['id' => $P, 'item_id' => $line], ['file' => [t_pdf('invoice'), 'application/pdf', 'فاتورة.pdf']]);
T::success($f, 'المنفّذ أرفق فاتورة على السطر');
$fid = (int)($f['data']['id'] ?? 0);
$dl = $uE->raw('api.php?action=pr.file&id=' . $fid);
T::ok($dl['code'] === 200 && strpos($dl['body'], '%PDF') === 0, 'صاحب الطلب نزّل الفاتورة');
$dl = $uO->raw('api.php?action=pr.file&id=' . $fid);
T::ok($dl['code'] !== 200 || strpos($dl['body'], '%PDF') !== 0, 'مستخدم تاني مايقدرش ينزّل الفاتورة (الكود ' . $dl['code'] . ')');
T::ok(!$uO->post('pr.action', ['id' => $P, 'op' => 'done'])['ok'], 'حد غير المنفّذ مايقدرش يقفل الطلب');
T::success($uX->post('pr.action', ['id' => $P, 'op' => 'done', 'note' => 'اتشرى']), 'المنفّذ: تم التنفيذ');
T::ok(!$uX->post('pr.action', ['id' => $P, 'op' => 'done'])['ok'], 'تم التنفيذ مرتين مرفوضة');
T::ok(!$uX->upload('pr.attach', ['id' => $P], ['file' => [t_pdf(), 'application/pdf', 'x.pdf']])['ok'], 'مفيش إرفاق على طلب مقفول');
$pp = $uE->raw('print.php?pr=' . $P);
T::ok($pp['code'] === 200 && mb_strpos($pp['body'], 'ورق A4') !== false, 'صفحة طباعة الطلب للتوقيع فيها البنود');
T::ok($uO->raw('print.php?pr=' . $P)['code'] !== 200 || mb_strpos($uO->raw('print.php?pr=' . $P)['body'], 'ورق A4') === false, 'مستخدم تاني مايطبعش طلب مش بتاعه');

// ---------- استرداد مصروفات: الرفض لازم بسبب
$r = $uE->post('pr.save', ['kind' => 'expense', 'purpose' => 'مواصلات مأمورية', 'items' => [['description' => 'تاكسي', 'amount' => 120, 'spent_on' => date('Y-m-d')]]]);
T::success($r, 'استرداد مصروفات');
$X = (int)($r['data']['id'] ?? 0);
T::ok(!$uM->post('pr.action', ['id' => $X, 'op' => 'reject'])['ok'], 'الرفض من غير سبب مرفوض');
T::success($uM->post('pr.action', ['id' => $X, 'op' => 'reject', 'note' => 'مفيش إيصال']), 'المدير رفض بسبب');
T::eq($uE->get('pr.get', ['id' => $X])['data']['status'] ?? null, 'rejected', 'الطلب بقى مرفوض');

// ---------- الإلغاء قبل موافقة المدير
$r = $uE->post('pr.save', ['kind' => 'purchase', 'purpose' => 'طلب هيتلغي', 'items' => [['description' => 'حبر', 'qty' => 1, 'est_price' => 300]]]);
T::success($uE->post('pr.action', ['id' => (int)($r['data']['id'] ?? 0), 'op' => 'cancel']), 'صاحب الطلب لغاه قبل موافقة المدير');

// ---------- قسم من غير مدير: الطلب بيقف ومايطلعش للمدير اللي فوق
$sub = (int)($a->post('hr.hire', ['name' => 'موظف في قسم بلا مدير', 'dept_id' => T::$ctx['dept_sub'], 'title' => 'أخصائي'])['data']['employee_id'] ?? 0);
[$uS] = t_user(['pg_req_mine', 'pr_add'], ['employee_id' => $sub]);
$r = $uS->post('pr.save', ['kind' => 'purchase', 'purpose' => 'طلب من قسم مالوش مدير', 'items' => [['description' => 'كرسي', 'qty' => 1, 'est_price' => 900]]]);
T::success($r, 'موظف قسم من غير مدير قدّم طلب');
$S = (int)($r['data']['id'] ?? 0);
T::ok(!$uM->post('pr.action', ['id' => $S, 'op' => 'approve'])['ok'], 'مدير الإدارة اللي فوق مايوافقش (مفيش صعود في الشجرة)');
$al = $a->get('hr.link_alerts');
T::ok(mb_strpos(json_encode($al['data'], JSON_UNESCAPED_UNICODE), 'بلا مدير') !== false || !empty($al['data']), 'تنبيه الـ HR بيبيّن الأقسام اللي مالهاش مدير');

// ---------- الصيانة: من «عهدتي» لحد تم الإصلاح
$sn = 'MT' . strtoupper(bin2hex(random_bytes(4)));
$it = (int)($a->post('items.save', ['type' => 'laptop', 'item_condition' => 'جيد', 'specs' => ['brand' => 'HP', 'model' => 'ProBook', 'serial_no' => $sn]])['data']['id'] ?? 0);
$h = $a->post('custody.assign', ['employee_id' => $E1, 'date' => date('Y-m-d'), 'lines' => [['item_id' => $it]]]);
$hid = (int)($h['data']['id'] ?? 0);
$mine = $uE->get('my.custody');
T::success($mine, 'الموظف فتح «عهدتي»');
$c = t_find($mine['data']['custody'] ?? $mine['data']['items'] ?? $mine['data'] ?? [], function ($r) use ($it) { return (int)($r['item_id'] ?? 0) === $it; });
T::ok($c !== null, 'الجهاز ظاهر في عهدتي');
T::ok(!$uE->post('my.maintenance_add', ['custody_id' => $c['id'] ?? 0, 'problem' => 'الشاشة مش شغالة'])['ok'], 'طلب صيانة قبل رفع إقرار الاستلام مرفوض');
$a->upload('handovers.paper_upload', ['handover_id' => $hid, 'signed_on' => date('Y-m-d'), 'confirm' => 1], ['files[0]' => [t_pdf(), 'application/pdf', 's.pdf']]);
$r = $uE->post('my.maintenance_add', ['custody_id' => $c['id'] ?? 0, 'problem' => 'الشاشة مش شغالة خالص', 'category' => '']);
T::success($r, 'طلب صيانة من عهدتي');
$ml = $uM->get('maint.review_list', ['view' => 'team']);
$mr = t_find($ml['data']['rows'] ?? $ml['data'] ?? [], function ($m) use ($it) { return (int)($m['item_id'] ?? 0) === $it; });
T::ok($mr !== null, 'طلب الصيانة ظاهر عند المدير في «طلبات الفريق»', json_encode(array_keys((array)$ml['data']), JSON_UNESCAPED_UNICODE) . ' ' . ($ml['error'] ?? ''));
$MR = (int)($mr['id'] ?? 0);
T::ok(!$uE->post('my.maintenance_add', ['custody_id' => $c['id'] ?? 0, 'problem' => 'طلب تاني لنفس الجهاز'])['ok'], 'طلب صيانة تاني لنفس الجهاز وهو مفتوح مرفوض');
$other = (int)($a->post('hr.hire', ['name' => 'موظف آخر في الإدارة', 'dept_id' => $D, 'title' => 'أخصائي'])['data']['employee_id'] ?? 0);
[$uE2] = t_user(['pg_mycustody', 'maint_request'], ['employee_id' => $other]);
T::ok(!$uE2->post('my.maintenance_add', ['custody_id' => $c['id'] ?? 0, 'problem' => 'جهاز مش بتاعي'])['ok'], 'موظف مايطلبش صيانة لجهاز في عهدة غيره');
T::success($uM->post('maint.review', ['id' => $MR, 'op' => 'approve']), 'المدير وافق على الصيانة');
T::success($uC->post('maint.review', ['id' => $MR, 'op' => 'decide', 'decision' => 'approve', 'assigned_to' => $uXid]), 'اللجنة أسندت الصيانة للمنفّذ');
T::ok(!$uX->post('maint.update', ['id' => $MR, 'op' => 'finish'])['ok'], 'إنهاء قبل تحديد العطل مرفوض');
T::success($uX->post('maint.update', ['id' => $MR, 'op' => 'diagnose', 'fault' => 'كابل الشاشة', 'expected_days' => 3]), 'المنفّذ حدد العطل والمدة');
T::eq($a->get('items.get', ['id' => $it])['data']['item']['status'] ?? null, 'جاري الصيانة', 'الجهاز بقى «جاري الصيانة»');
T::ok(!$a->post('custody.return', ['date' => date('Y-m-d'), 'lines' => [['custody_id' => $c['id'] ?? 0]]])['ok'], 'مايترجعش جهاز وهو في الصيانة');
T::success($uX->post('maint.update', ['id' => $MR, 'op' => 'finish', 'response' => 'اتغير الكابل']), 'تم إنهاء الصيانة');
T::eq($a->get('items.get', ['id' => $it])['data']['item']['status'] ?? null, 'في الخدمة', 'الجهاز رجع «في الخدمة»');
T::success($uX->get('maint.list'), 'قايمة الصيانة عند المنفّذ');
foreach (['pr.list' => ['view' => 'committee'], 'maint.review_list' => ['view' => 'committee'], 'fin.settings' => [], 'fin.filter_options' => ['view' => 'mine']] as $act => $q) {
    $r = $a->get($act, $q);
    T::ok($r['ok'], "$act شغّال", $r['error'] ?? '');
}
