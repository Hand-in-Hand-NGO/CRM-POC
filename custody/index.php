<?php
require __DIR__ . '/lib.php';
db();
start_session();
mark_activity();
page_head(cfg('app_name'));
?>
<body class="app">

<div id="loginView" class="login-wrap" style="display:none">
    <form class="login-box" id="loginForm" autocomplete="on">
        <div class="login-head">
            <i class="fa fa-briefcase fa-2x"></i>
            <div><b><?= h(cfg('app_name')) ?></b><div class="info-label"><?= h(cfg('org_name')) ?></div></div>
        </div>
        <div class="alert alert-warning" id="loginNotice" role="alert" style="display:none"></div>
        <div class="alert alert-info" id="setupNotice" role="alert" style="display:none">لم يُنشأ مدير النظام بعد. يُنشأ من الخادم بالأمر <code dir="ltr">php tools/create-admin.php</code> (راجع دليل مدير النظام).</div>
        <div class="login-step1">
        <div class="form-group">
            <label>اسم المستخدم</label>
            <input class="form-control" name="username" autocomplete="username" required autofocus dir="ltr">
        </div>
        <div class="form-group">
            <label>كلمة المرور</label>
            <input class="form-control" type="password" name="password" autocomplete="current-password" required dir="ltr">
        </div>
        </div>
        <div class="form-group login-step2" style="display:none">
            <label>رمز التحقق من تطبيق المصادقة على الموبايل</label>
            <input class="form-control" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="8" dir="ltr" placeholder="000000">
            <a href="#" id="mfaBack" class="small">رجوع لاسم المستخدم وكلمة المرور</a>
        </div>
        <div class="alert alert-danger" id="loginError" style="display:none"></div>
        <button class="btn btn-success btn-block btn-action" type="submit"><i class="fa fa-sign-in"></i> دخول</button>
    </form>
</div>

<div id="appView" style="display:none">
    <header class="main-header">
        <button class="btn btn-link sidebar-toggle" id="sidebarToggle"><i class="fa fa-bars"></i></button>
        <span class="logo"><i class="fa fa-briefcase"></i> <?= h(cfg('app_name')) ?></span>
        <a class="btn btn-link header-home" id="btnHome" href="#home" title="الشاشة الرئيسية"><i class="fa fa-th-large"></i> <span class="hidden-xs">الرئيسية</span></a>
        <span class="header-section" id="headerSection"></span>
        <div class="header-user">
            <i class="fa fa-user-circle"></i> <span id="userName"></span>
            <button class="btn btn-link btn-sm" id="btnChangePw" title="تغيير كلمة المرور"><i class="fa fa-key"></i></button>
            <button class="btn btn-link btn-sm" id="btnLogout" title="خروج"><i class="fa fa-sign-out"></i></button>
        </div>
    </header>
    <div class="imp-bar" id="impBar" style="display:none">
        <span><i class="fa fa-user-secret"></i> أنت تستخدم النظام باسم: <b id="impName"></b></span>
        <button class="btn btn-default btn-xs btn-action" id="btnStopImp"><i class="fa fa-arrow-right"></i> العودة لحساب المدير</button>
    </div>
    <aside class="main-sidebar">
        <ul class="sidebar-menu" id="menu">
            <li data-view="home" class="menu-home"><a href="#home" class="mh-link"><i class="fa fa-th-large"></i> <span>الشاشة الرئيسية</span></a><a href="#" id="menuGear" class="menu-gear" style="display:none" aria-haspopup="true"><i class="fa fa-cog"></i></a><ul id="gearMenu" class="gear-menu" style="display:none"></ul></li>
            <li data-view="dashboard" data-section="system"><a href="#dashboard"><i class="fa fa-dashboard"></i> <span>لوحة المتابعة</span></a></li>
            <li data-view="mycustody" data-section="system"><a href="#mycustody"><i class="fa fa-id-badge"></i> <span>عهدتي</span></a></li>
            <li data-view="custody" data-section="system"><a href="#custody"><i class="fa fa-cubes"></i> <span>الأصول</span></a></li>
            <li data-view="types" data-section="system" class="in-gear"><a href="#types"><i class="fa fa-sliders"></i> <span>إعدادات الأصناف</span></a></li>
            <li data-view="data" data-section="system" class="in-gear"><a href="#data"><i class="fa fa-file-excel-o"></i> <span>استيراد وتصدير Excel</span></a></li>
            <li data-view="reqmine" data-section="finance"><a href="#reqmine"><i class="fa fa-paper-plane"></i> <span>طلباتي</span></a></li>
            <li data-view="reqteam" data-section="finance"><a href="#reqteam"><i class="fa fa-users"></i> <span>طلبات الفريق</span> <span class="badge pr-badge req-badge" data-rb="team" style="display:none"></span></a></li>
            <li data-view="reqcommittee" data-section="finance"><a href="#reqcommittee"><i class="fa fa-gavel"></i> <span>اللجنة</span> <span class="badge pr-badge req-badge" data-rb="committee" style="display:none"></span></a></li>
            <li data-view="reqexec" data-section="finance"><a href="#reqexec"><i class="fa fa-cogs"></i> <span>التنفيذ</span> <span class="badge pr-badge req-badge" data-rb="exec" style="display:none"></span></a></li>
            <li data-view="finsettings" data-section="finance" class="in-gear"><a href="#finsettings"><i class="fa fa-cog"></i> <span>إعدادات الطلبات</span></a></li>
            <li data-view="findata" data-section="finance" class="in-gear"><a href="#findata"><i class="fa fa-file-excel-o"></i> <span>استيراد وتصدير Excel</span></a></li>
            <li data-view="hrorg" data-section="hr"><a href="#hrorg"><i class="fa fa-sitemap"></i> <span>الهيكل التنظيمي</span></a></li>
            <li data-view="hrhire" data-section="hr"><a href="#hrhire"><i class="fa fa-user-plus"></i> <span>تعيين موظف</span></a></li>
            <li data-view="hrpositions" data-section="hr"><a href="#hrpositions"><i class="fa fa-plus-square-o"></i> <span>الوظائف جاري التعيين</span></a></li>
            <li data-view="hrleave" data-section="hr"><a href="#hrleave"><i class="fa fa-user-times"></i> <span>إنهاء الخدمة وإخلاء الطرف</span></a></li>
            <li data-view="hrsetup" data-section="hr" class="in-gear"><a href="#hrsetup"><i class="fa fa-sliders"></i> <span>إعدادات الـ HR</span></a></li>
            <li data-view="hrdata" data-section="hr" class="in-gear"><a href="#hrdata"><i class="fa fa-file-excel-o"></i> <span>استيراد وتصدير Excel</span></a></li>
            <li data-view="users" data-section="users"><a href="#users"><i class="fa fa-users"></i> <span>المستخدمين</span></a></li>
            <li data-view="titles" data-section="users"><a href="#titles"><i class="fa fa-id-card-o"></i> <span>الوظائف والصلاحيات</span></a></li>
            <li data-view="log" data-section="users"><a href="#log"><i class="fa fa-history"></i> <span>سجل العمليات</span></a></li>
        </ul>
    </aside>
    <main class="content-wrapper" id="content"></main>
</div>

<div class="modal fade" id="modal" tabindex="-1">
    <div class="modal-dialog">
        <div class="modal-content">
            <div class="modal-header">
                <button type="button" class="close" data-dismiss="modal">&times;</button>
                <h4 class="modal-title"></h4>
            </div>
            <div class="modal-body"></div>
            <div class="modal-footer"></div>
        </div>
    </div>
</div>

<div class="session-warn" id="sessionWarn" role="alertdialog" aria-live="assertive" style="display:none">
    <span><i class="fa fa-clock-o"></i> ستنتهي جلستك خلال <b id="sessionWarnLeft" dir="ltr"></b> بسبب عدم النشاط.</span>
    <button class="btn btn-default btn-sm btn-action" id="btnKeepSession"><i class="fa fa-refresh"></i> استمرار الجلسة</button>
</div>

<div id="toast"></div>

<script src="<?= asset('assets/vendor/jquery.min.js') ?>"></script>
<script src="<?= asset('assets/vendor/bootstrap/js/bootstrap.min.js') ?>"></script>
<link rel="stylesheet" href="assets/vendor/select2/select2.min.css">
<script src="assets/vendor/select2/select2.min.js"></script>
<script src="assets/vendor/qrcode/qrcode.js"></script>
<script src="<?= asset('assets/app.js') ?>"></script>
</body>
</html>
