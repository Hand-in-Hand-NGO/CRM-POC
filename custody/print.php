<?php
// طباعة: سند تسليم/مرتجع (?h=ID) أو بيان عهدة موظف / إخلاء طرف (?emp=ID)
require __DIR__ . '/lib.php';
// طلب شراء (?pr=ID): صاحب الطلب ومديره والإدارة يقدروا يطبعوه علشان يتمضي ورقيًا
if (!empty($_GET['pr'])) {
    require __DIR__ . '/hr.php';
    require __DIR__ . '/purchase.php';
    if (!current_user() || !can_any(FIN_PAGES)) {
        header('Location: index.php');
        exit;
    }
    mark_activity();
    $rows = pr_rows('r.id = ?', [(int)$_GET['pr']]);
    if (!$rows || !pr_can_see($rows[0])) {
        http_response_code(404);
        exit('الطلب غير موجود');
    }
    $r = $rows[0];
    $money = function ($v) { return $v === null ? '-' : number_format((float)$v, 2); };
    page_head($r['kind_label'] . ' ' . $r['req_no']);
    // نفس شكل نموذج طلب الشراء الورقي المعتمد في المؤسسة
    $days = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
    $dayDate = function ($d) use ($days) {
        $t = strtotime(substr($d, 0, 10));
        return '<b>' . $days[(int)date('w', $t)] . '</b> : <span dir="rtl">' . date('d / m / Y', $t) . '</span> م';
    };
    $qty = function ($q) { return rtrim(rtrim(number_format($q, 2, '.', ''), '0'), '.'); };
    $box = function ($on) { return '<span class="prf-box">' . ($on ? '✓' : '') . '</span>'; };
    $rows = $r['items'];
    while (count($rows) < 10) {
        $rows[] = null;
    }
    $who = $r['employee_name'] ?: $r['user_name'];
    if ($r['kind'] === 'expense') {
        require __DIR__ . '/print_expense.php';
        exit;
    }
    $buy = $r['status'] === 'done';
    $noBuy = $r['status'] === 'rejected' && $r['rejected_stage'] === 'exec';
    ?>
<body class="print-page">
<div class="print-actions no-print">
    <button class="btn btn-primary btn-action" onclick="window.print()"><i class="fa fa-print"></i> طباعة</button>
    <button class="btn btn-default btn-action" onclick="window.close()"><i class="fa fa-times"></i> إغلاق</button>
</div>
<div class="sheet prf">
    <div class="prf-head">
        <div>
            <div class="prf-title">طلب شراء رقم ( <span dir="ltr"><?= h($r['req_no']) ?></span> )</div>
            <div>تاريخ تقديم الطلب يوم <?= $dayDate($r['created_at']) ?> &nbsp;&nbsp; الساعة <span class="d"><?= h(substr($r['created_at'], 11, 5)) ?></span></div>
        </div>
        <img class="prf-logo" src="assets/img/pr-logo.jpg" alt="">
    </div>
    <table class="table table-bordered table-condensed prf-table">
        <thead><tr><th style="width:5%">م</th><th style="width:33%">البيان</th><th style="width:9%">الكمية</th><th style="width:11%">تكلفة الوحدة</th><th style="width:15%">التكلفة التقديرية الإجمالية</th><th>ملاحظات</th></tr></thead>
        <tbody>
        <?php foreach ($rows as $n => $it): ?>
            <tr><td><b><?= $n + 1 ?></b></td>
                <?php if ($it): ?>
                    <td><?= h($it['description']) ?><?= $it['unit'] ? ' <small class="info-label">(' . h($it['unit']) . ')</small>' : '' ?></td><td><?= h($qty($it['qty'])) ?></td>
                    <td><?= $money($it['est_price']) ?></td><td><?= $it['est_price'] === null ? '-' : $money($it['qty'] * $it['est_price']) ?></td><td><?= h($it['notes'] ?: '') ?></td>
                <?php else: ?><td></td><td></td><td></td><td></td><td></td><?php endif; ?>
            </tr>
        <?php endforeach; ?>
        </tbody>
        <?php if ($r['total']): ?><tfoot><tr><th colspan="4">الإجمالي التقديري</th><th><?= $money($r['total']) ?></th><th></th></tr></tfoot><?php endif; ?>
    </table>
    <p class="prf-line"><span class="info-label">الغرض من الطلب:</span> <?= nl2br(h($r['purpose'])) ?><?php if ($r['maint_id']): ?> <small class="info-label">(مرتبط بطلب الصيانة #<?= (int)$r['maint_id'] ?> — <?= h($r['maint_item_code']) ?>)</small><?php endif; ?></p>
    <p class="prf-line">الطلبات المذكورة بعاليه سيتم الاحتياج إليها في موعد يوم <?= $r['needed_by'] ? $dayDate($r['needed_by']) : '........... : &nbsp; / &nbsp; / ' . date('Y') . ' م' ?> من تاريخ الطلب.</p>
    <div class="prf-req">
        <div>مقدم الطلب : <b><?= h($who) ?></b></div>
        <div>القسم : <b><?= h($r['department'] ?: '...........................') ?></b></div>
    </div>
    <div class="prf-req">
        <div>توقيع مدير الإدارة : ......................................
            <?php if ($r['manager_at']): ?><br><small class="info-label">وافق عليه في النظام: <?= h($r['manager_user_name']) ?> — <span class="d"><?= h(substr($r['manager_at'], 0, 10)) ?></span></small><?php endif; ?></div>
    </div>
    <p class="prf-note"><b>ملحوظة:</b> تُقدَّم الطلبات قبل وقت الاستلام بأسبوع على الأقل حتى يتسنى استخراج الشيك وعمل عروض الأسعار وتنفيذ الشراء.<br>
        <u>الطلبات التي تُقدَّم بنهاية اليوم تُحتسب المدة من اليوم التالي، ولا يُحتسب يوما الجمعة والسبت من المدة.</u></p>
    <div class="prf-cut">هذا الجزء خاص بالإدارة</div>
    <?php if ($r['committee_at']): ?>
        <p class="prf-line"><b>لجنة المشتريات:</b> <?= $r['status'] === 'rejected' && $r['rejected_stage'] === 'committee' ? '✗ رفض' : '✓ موافقة' ?> — <?= h($r['committee_user_name']) ?> <small class="info-label">(<span class="d"><?= h(substr($r['committee_at'], 0, 10)) ?></span>)</small><?= $r['committee_note'] ? ' — ' . h($r['committee_note']) : '' ?>
            <?php if ($r['assigned_name']): ?> &nbsp; <b>المنفّذ:</b> <?= h($r['assigned_name']) ?><?php endif; ?></p>
    <?php endif; ?>
    <div class="prf-sub">الشؤون المالية والإدارية</div>
    <table class="prf-checks">
        <tr><td><?= $box(false) ?> يوجد في الموازنة</td><td><?= $box(false) ?> يوجد بالمخازن</td><td><?= $box($buy) ?> يتم الشراء</td></tr>
        <tr><td><?= $box(false) ?> لا يوجد في الموازنة</td><td><?= $box(false) ?> يتم الشراء من بند آخر ..........................</td><td><?= $box($noBuy) ?> لا يتم الشراء</td></tr>
    </table>
    <?php if ($r['done_at'] || ($r['rejected_at'] && $r['rejected_stage'] === 'exec')): ?>
        <p class="prf-line"><small class="info-label"><?= $r['done_at'] ? 'تم التنفيذ: ' . h($r['done_by_name']) . ' — ' . h(substr($r['done_at'], 0, 10)) . ($r['done_note'] ? ' — ' . h($r['done_note']) : '') : 'سبب عدم الشراء: ' . h($r['reject_reason']) ?></small></p>
    <?php endif; ?>
    <div class="sheet-signs prf-signs">
        <div><div class="info-label">المشتريات</div><div class="sig-line"></div></div>
        <div><div class="info-label">الحسابات</div><div class="sig-line"></div></div>
        <div><div class="info-label">المدير الإداري</div><div class="sig-line"></div></div>
        <div><div class="info-label">المدير التنفيذي</div><div class="sig-line"></div></div>
    </div>
</div>
</body>
</html>
<?php
    exit;
}
if (!current_user() || !can_any(['pg_assets', 'pg_dashboard', 'handover', 'ret', 'transfer', 'pg_hrleave'])) {
    header('Location: index.php');
    exit;
}
mark_activity();

$h = null;
$emp = null;
if (!empty($_GET['h'])) {
    $h = q_one('SELECT h.*, e.name AS employee_name, e.code AS employee_code, e.department, e.job_title, e.national_id, u.name AS created_by_name
        FROM handovers h JOIN employees e ON e.id = h.employee_id LEFT JOIN users u ON u.id = h.created_by WHERE h.id = ?', [(int)$_GET['h']]);
    if (!$h) {
        http_response_code(404);
        exit('السند غير موجود');
    }
    $items = handover_items($h['id'], $h['type']);
    $title = ($h['type'] === 'out' ? 'سند تسليم عهدة' : 'سند مرتجع عهدة') . ' ' . $h['doc_no'];
} elseif (!empty($_GET['emp'])) {
    $emp = q_one('SELECT * FROM employees WHERE id = ?', [(int)$_GET['emp']]);
    if (!$emp) {
        http_response_code(404);
        exit('الموظف غير موجود');
    }
    $items = decorate_items(q_all('SELECT c.*, i.code, i.type, i.name, i.brand, i.model, i.serial_no, i.value, i.specs, ho.doc_no, ho.ack_at
        FROM custody c JOIN items i ON i.id = c.item_id
        JOIN handovers ho ON ho.id = c.out_handover_id
        WHERE c.employee_id = ? AND c.in_handover_id IS NULL ORDER BY c.assigned_at', [$emp['id']]));
    $title = $items ? 'بيان عهدة موظف' : 'شهادة إخلاء طرف من العهد';
} else {
    exit;
}

page_head($title);
?>
<body class="print-page">
<div class="print-actions no-print">
    <button class="btn btn-primary btn-action" onclick="window.print()"><i class="fa fa-print"></i> طباعة</button>
    <button class="btn btn-default btn-action" onclick="window.close()"><i class="fa fa-times"></i> إغلاق</button>
</div>
<?php if ($h && !empty($h['paper_scan_id'])): ?>
<div class="alert alert-info no-print paper-note">
    <i class="fa fa-info-circle"></i> هذا <b>نموذج الإقرار الأصلي</b> كما أنشأه النظام، وبدون توقيع الموظف الورقي.
    النسخة الموقّعة ورقيًا (بتاريخ <span class="d"><?= h($h['paper_signed_on']) ?></span>) محفوظة على السند: افتحها من تفاصيل السند بزر «عرض الإقرار الموقّع».
</div>
<?php endif; ?>
<div class="sheet">
    <div class="sheet-head">
        <div>
            <div class="sheet-org"><?= h(cfg('org_name')) ?></div>
            <div class="info-label"><?= h(cfg('app_name')) ?></div>
        </div>
        <h2><?= h($h ? ($h['type'] === 'out' ? 'سند تسليم عهدة' : 'سند مرتجع عهدة') : $title) ?></h2>
        <div class="sheet-meta">
            <?php if ($h): ?>
                <div><span class="info-label">رقم السند:</span> <b><?= h($h['doc_no']) ?></b></div>
                <div><span class="info-label">التاريخ:</span> <span class="d"><?= h($h['doc_date']) ?></span></div>
            <?php else: ?>
                <div><span class="info-label">تاريخ الطباعة:</span> <span class="d"><?= h(today()) ?></span></div>
            <?php endif; ?>
        </div>
    </div>

    <?php $e = $h ?: $emp; ?>
    <table class="table table-bordered sheet-info">
        <tr>
            <td><span class="info-label">اسم الموظف:</span> <b><?= h($h ? $h['employee_name'] : $emp['name']) ?></b></td>
            <td><span class="info-label">الكود:</span> <?= h(($h ? $h['employee_code'] : $emp['code']) ?: '-') ?></td>
            <td><span class="info-label">الرقم القومي:</span> <?= h($e['national_id'] ?: '-') ?></td>
        </tr>
        <tr>
            <td><span class="info-label">القسم:</span> <?= h($e['department'] ?: '-') ?></td>
            <td colspan="2"><span class="info-label">الوظيفة:</span> <?= h($e['job_title'] ?: '-') ?></td>
        </tr>
    </table>

    <?php if ($items): ?>
    <table class="table table-bordered table-condensed sheet-items">
        <thead>
        <tr>
            <th>#</th><th>كود الأصل</th><th>الصنف</th><th><?= h(serial_heading(array_column($items, 'type'))) ?></th><th>المواصفات والملحقات</th><th>القيمة</th>
            <?php if ($h): ?><th>الحالة</th><th>ملاحظات</th><?php else: ?><th>تاريخ التسليم</th><th>رقم السند</th><?php endif; ?>
        </tr>
        </thead>
        <tbody>
        <?php $total = 0; foreach ($items as $n => $it): $total += (float)$it['value']; ?>
            <tr>
                <td><?= $n + 1 ?></td>
                <td><?= h($it['code']) ?></td>
                <td><?= h($it['name']) ?><br><small class="info-label"><?= h($it['type_label']) ?></small></td>
                <td><?= h($it['serial_no'] ?: '-') ?></td>
                <td class="details-cell"><?= item_details_html($it) ?></td>
                <td><?= $it['value'] !== null ? number_format((float)$it['value'], 2) : '-' ?></td>
                <?php if ($h): ?>
                    <td><?= h($h['type'] === 'out' ? $it['condition_out'] : $it['condition_in']) ?></td>
                    <td><?= h(($h['type'] === 'out' ? $it['notes_out'] : $it['notes_in']) ?: '') ?></td>
                <?php else: ?>
                    <td><?= h($it['assigned_at']) ?></td>
                    <td><?= h($it['doc_no']) ?></td>
                <?php endif; ?>
            </tr>
        <?php endforeach; ?>
        </tbody>
        <tfoot><tr><th colspan="5">الإجمالي (<?= count($items) ?> صنف)</th><th><?= number_format($total, 2) ?></th><th colspan="2"></th></tr></tfoot>
    </table>
    <?php endif; ?>

    <?php if ($h): ?>
        <div class="sheet-terms"><?= nl2br(h($h['type'] === 'out' ? cfg('ack_terms') : cfg('return_terms'))) ?></div>
        <?php if ($h['notes']): ?><p><span class="info-label">ملاحظات:</span> <?= nl2br(h($h['notes'])) ?></p><?php endif; ?>
        <div class="sheet-signs">
            <div>
                <div class="info-label"><?= $h['type'] === 'out' ? 'المستلم (الموظف)' : 'المسلِّم (الموظف)' ?></div>
                <div class="sig-line"></div><div>الاسم: <?= h($h['employee_name']) ?></div>
            </div>
            <div>
                <div class="info-label">مسؤول العهد</div>
                <div class="sig-line"></div>
                <div><?= h($h['created_by_name']) ?></div>
            </div>
            <div>
                <div class="info-label">مدير الإدارة</div>
                <div class="sig-line"></div>
            </div>
        </div>
    <?php elseif (!$items): ?>
        <div class="sheet-terms">نشهد بأن الموظف المذكور أعلاه لا توجد في عهدته أي أصناف أو مهمات حتى تاريخه، وقد أُعطيت له هذه الشهادة بناءً على طلبه.</div>
        <div class="sheet-signs"><div><div class="info-label">مسؤول العهد</div><div class="sig-line"></div></div><div><div class="info-label">مدير الموارد البشرية</div><div class="sig-line"></div></div></div>
    <?php else: ?>
        <div class="sheet-signs"><div><div class="info-label">الموظف</div><div class="sig-line"></div></div><div><div class="info-label">مسؤول العهد</div><div class="sig-line"></div></div></div>
    <?php endif; ?>
</div>
</body>
</html>
