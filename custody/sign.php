<?php
// التوقيع الإلكتروني اتلغى: التوقيع بقى على الإقرار الورقي بس، ومسؤول العهد بيرفعه Scan على السند.
// الصفحة دي فاضلة علشان أي رابط توقيع قديم يوصّل الموظف لرسالة واضحة بدل صفحة مش موجودة.
require __DIR__ . '/lib.php';
header('X-Frame-Options: DENY');
header('Referrer-Policy: no-referrer');
page_head('التوقيع على العهدة');
?>
<body class="sign-page">
<div class="sign-wrap">
    <div class="panel panel-primary">
        <div class="panel-heading"><b><?= h(cfg('app_name')) ?></b></div>
        <div class="panel-body text-center">
            <p><i class="fa fa-file-text-o fa-3x text-primary"></i></p>
            <p><b>التوقيع على العهدة بقى على الإقرار الورقي بس.</b></p>
            <p class="info-label">اطلب نسخة الإقرار المطبوعة من مسؤول العهد ووقّع عليها، وهو هيرفعها على السيستم.</p>
        </div>
    </div>
</div>
</body>
</html>
