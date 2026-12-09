<?php
// نموذج «طلب استرداد مصروفات» المطبوع (بيتعمل include من print.php بعد التحقق من الصلاحية)
// متاح هنا: $r (الطلب)، $money، $dayDate، $box، $who
if (!isset($r, $money, $dayDate)) {
    http_response_code(404);
    exit;
}
$lines = $r['items'];
while (count($lines) < 8) {
    $lines[] = null;
}
?>
<body class="print-page">
<div class="print-actions no-print">
    <button class="btn btn-primary btn-action" data-print-act="print"><i class="fa fa-print"></i> طباعة</button>
    <button class="btn btn-default btn-action" data-print-act="close"><i class="fa fa-times"></i> إغلاق</button>
</div>
<div class="sheet prf">
    <div class="prf-head">
        <div>
            <div class="prf-title">طلب استرداد مصروفات رقم ( <span dir="ltr"><?= h($r['req_no']) ?></span> )</div>
            <div>تاريخ تقديم الطلب يوم <?= $dayDate($r['created_at']) ?> &nbsp;&nbsp; الساعة <span class="d"><?= h(substr($r['created_at'], 11, 5)) ?></span></div>
        </div>
        <img class="prf-logo" src="assets/img/pr-logo.jpg" alt="">
    </div>
    <div class="prf-req">
        <div>مقدم الطلب : <b><?= h($who) ?></b></div>
        <div>القسم : <b><?= h($r['department'] ?: '...........................') ?></b></div>
        <div>الوظيفة : <b><?= h($r['job_title'] ?: '...........................') ?></b></div>
    </div>
    <p class="prf-line"><span class="info-label">سبب المصروفات:</span> <?= nl2br(h($r['purpose'])) ?></p>
    <table class="table table-bordered table-condensed prf-table">
        <thead><tr><th style="width:5%">م</th><th style="width:40%">البيان</th><th style="width:14%">تاريخ الدفع</th><th style="width:15%">المبلغ</th><th>ملاحظات</th></tr></thead>
        <tbody>
        <?php foreach ($lines as $n => $it): ?>
            <tr><td><b><?= $n + 1 ?></b></td>
                <?php if ($it): ?>
                    <td><?= h($it['description']) ?></td><td><span class="d"><?= h($it['spent_on'] ?: '-') ?></span></td><td><?= $money($it['est_price']) ?></td><td><?= h($it['notes'] ?: '') ?></td>
                <?php else: ?><td></td><td></td><td></td><td></td><?php endif; ?>
            </tr>
        <?php endforeach; ?>
        </tbody>
        <tfoot><tr><th colspan="3">إجمالي المبلغ المطلوب استرداده</th><th><?= $money($r['total']) ?></th><th></th></tr></tfoot>
    </table>
    <p class="prf-line">أقر بأن المبالغ الموضحة أعلاه دُفعت فعليًا لصالح العمل، وأن الإيصالات والفواتير الأصلية مرفقة بهذا الطلب.</p>
    <div class="prf-req">
        <div>توقيع مقدم الطلب : ......................................</div>
        <div>توقيع مدير الإدارة : ......................................
            <?php if ($r['manager_at']): ?><br><small class="info-label">وافق عليه في النظام: <?= h($r['manager_user_name']) ?> — <span class="d"><?= h(substr($r['manager_at'], 0, 10)) ?></span></small><?php endif; ?></div>
    </div>
    <div class="prf-cut">هذا الجزء خاص بالإدارة</div>
    <?php if ($r['committee_at']): ?>
        <p class="prf-line"><b>اللجنة:</b> <?= $r['status'] === 'rejected' && $r['rejected_stage'] === 'committee' ? '✗ رفض' : '✓ موافقة' ?> — <?= h($r['committee_user_name']) ?> <small class="info-label">(<span class="d"><?= h(substr($r['committee_at'], 0, 10)) ?></span>)</small><?= $r['committee_note'] ? ' — ' . h($r['committee_note']) : '' ?>
            <?php if ($r['assigned_name']): ?> &nbsp; <b>المنفّذ:</b> <?= h($r['assigned_name']) ?><?php endif; ?></p>
    <?php endif; ?>
    <table class="prf-checks">
        <tr><td><?= $box($r['status'] === 'done') ?> يُصرف المبلغ</td><td><?= $box(false) ?> يُصرف جزء من المبلغ: ..........................</td><td><?= $box($r['status'] === 'rejected') ?> لا يُصرف</td></tr>
    </table>
    <?php if ($r['done_at'] || $r['rejected_at']): ?>
        <p class="prf-line"><small class="info-label"><?= $r['done_at'] ? 'تم التنفيذ: ' . h($r['done_by_name']) . ' — ' . h(substr($r['done_at'], 0, 10)) . ($r['done_note'] ? ' — ' . h($r['done_note']) : '') : 'سبب الرفض: ' . h($r['reject_reason']) ?></small></p>
    <?php endif; ?>
    <div class="sheet-signs prf-signs">
        <div><div class="info-label">الحسابات</div><div class="sig-line"></div></div>
        <div><div class="info-label">المدير الإداري</div><div class="sig-line"></div></div>
        <div><div class="info-label">المدير التنفيذي</div><div class="sig-line"></div></div>
        <div><div class="info-label">المستلم</div><div class="sig-line"></div></div>
    </div>
</div>
</body>
</html>
