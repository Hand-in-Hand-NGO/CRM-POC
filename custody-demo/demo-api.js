/* نسخة تجريبية: بديل api.php يعمل داخل المتصفح ويحفظ البيانات في localStorage */
(function ($) {
    'use strict';
    var KEY = 'custody-demo-v54';
    var SESSION_IDLE = 21600, SESSION_WARN = 300;   // نفس session_minutes و session_warn_minutes
    var SCAN_LIMITS = { file_mb: 15, total_mb: 60, files: 20 };
    var SEED_TYPES = window.CUSTODY_TYPES;   // نفس custody/types.json، يضمّنه build.py
    var TYPES = {};   // بيتبني من DB.types (نفس جدول item_types)، وبيتعدّل من إعدادات الأصناف
    // حالة العهدة (نفس lib.php)
    var ST_STORE = 'المخزن', ST_SIGN = 'جاري التوقيع', ST_SERVICE = 'في الخدمة', ST_MAINT = 'جاري الصيانة', ST_SCRAP = 'هالك', ST_LOST = 'مفقودة';
    var STATUSES = [ST_STORE, ST_SIGN, ST_SERVICE, ST_MAINT, ST_SCRAP, ST_LOST], ASSIGNED = [ST_SIGN, ST_SERVICE, ST_MAINT], MANUAL = [ST_STORE, ST_SCRAP, ST_LOST];
    var CONDITIONS = ['جديد', 'جيد', 'مستعمل', 'يحتاج صيانة', 'تالف'];
    // نفس ROLES و PERMS و SECTIONS في lib.php
    // مفيش «مدير نظام» خاص (نفس ROLES في lib.php): كل مستخدم صلاحياته من وظائفه وصناديق الصلاحيات، ومدير النظام = متعلّم له كل الصلاحيات
    var ROLES = { user: 'مستخدم' };
    var ROLE_DESC = { user: 'الصلاحيات اللي تتحدد له من وظائفه وصلاحياته في صفحة المستخدمين' };
    var PERMS = {
        pg_dashboard: { section: 'system', kind: 'page', label: 'لوحة المتابعة' },
        pg_assets: { section: 'system', kind: 'page', label: 'الأصول' },
        pg_mycustody: { section: 'system', kind: 'page', label: 'عهدتي' },
        pg_data: { section: 'system', kind: 'page', label: 'استيراد وتصدير Excel' },
        pg_types: { section: 'system', kind: 'page', label: 'إعدادات الأصناف' },
        assets_all: { section: 'system', kind: 'action', label: 'مشاهدة كل الأصول (بدونها: أصوله وأصول فريقه)' },
        item_add: { section: 'system', kind: 'action', label: 'إضافة أصل' },
        item_edit: { section: 'system', kind: 'action', label: 'تعديل أصل' },
        item_delete: { section: 'system', kind: 'action', label: 'حذف أصل' },
        handover: { section: 'system', kind: 'action', label: 'تسليم عهدة' },
        ret: { section: 'system', kind: 'action', label: 'ارتجاع عهدة' },
        transfer: { section: 'system', kind: 'action', label: 'نقل عهدة لموظف آخر' },
        ack_upload: { section: 'system', kind: 'action', label: 'رفع الإقرار الموقّع' },
        item_status: { section: 'system', kind: 'action', label: 'تغيير الحالة (هالك / مفقود)' },
        item_restore: { section: 'system', kind: 'action', label: 'إرجاع المفقود للمخزن' },
        maint_request: { section: 'system', kind: 'action', label: 'طلب صيانة (من عهدتي)' },
        excel_export: { section: 'system', kind: 'action', label: 'تصدير Excel' },
        excel_import: { section: 'system', kind: 'action', label: 'استيراد Excel' },
        excel_update: { section: 'system', kind: 'action', label: 'تحديث البيانات الموجودة بالجملة من Excel' },
        pg_req_mine: { section: 'finance', kind: 'page', label: 'طلباتي (تقديم طلباته ومتابعتها)' },
        pg_req_team: { section: 'finance', kind: 'page', label: 'طلبات الفريق (للمدير)' },
        pg_req_committee: { section: 'finance', kind: 'page', label: 'اللجنة' },
        pg_req_exec: { section: 'finance', kind: 'page', label: 'التنفيذ' },
        pg_finsettings: { section: 'finance', kind: 'page', label: 'إعدادات الطلبات' },
        pg_findata: { section: 'finance', kind: 'page', label: 'استيراد وتصدير Excel' },
        pr_add: { section: 'finance', kind: 'action', label: 'تقديم طلب شراء' },
        ec_add: { section: 'finance', kind: 'action', label: 'تقديم استرداد مصروفات' },
        pr_attach: { section: 'finance', kind: 'action', label: 'إرفاق فواتير وملفات بطلبه' },
        pr_cancel: { section: 'finance', kind: 'action', label: 'إلغاء طلبه قبل موافقة المدير (ومن ليس له مدير: قبل قرار اللجنة)' },
        pr_print: { section: 'finance', kind: 'action', label: 'طباعة الطلب للتوقيع' },
        exec_maint: { section: 'finance', kind: 'action', label: 'التنفيذ: تبويب الصيانة (طلبات الصيانة المسندة إليه)' },
        maint_all: { section: 'finance', kind: 'action', label: 'التنفيذ: كل طلبات الصيانة المعتمدة (فريق الـ IT)' },
        maint_handle: { section: 'finance', kind: 'action', label: 'الرد على طلب الصيانة وإنهاؤه' },
        exec_purchase: { section: 'finance', kind: 'action', label: 'التنفيذ: تبويب طلبات الشراء' },
        exec_expense: { section: 'finance', kind: 'action', label: 'التنفيذ: تبويب استرداد المصروفات' },
        fin_approve: { section: 'finance', kind: 'action', label: 'موافقة / رفض كمدير مباشر' },
        fin_decide: { section: 'finance', kind: 'action', label: 'قرار اللجنة: موافقة أو رفض وإسناد لمنفّذ (لأعضاء اللجنة في إعدادات الطلبات)' },
        fin_execute: { section: 'finance', kind: 'action', label: 'تم التنفيذ للطلبات المسندة إليه (للمنفذين في إعدادات الطلبات)' },
        fin_all: { section: 'finance', kind: 'action', label: 'مشاهدة كل الطلبات' },
        req_admin: { section: 'finance', kind: 'action', label: 'التصرف في أي طلب وأي مرحلة (بدل المدير واللجنة والمنفّذ)' },
        fin_xl_export: { section: 'finance', kind: 'action', label: 'تصدير بيانات Excel (نسخة كاملة)' },
        fin_xl_import: { section: 'finance', kind: 'action', label: 'استيراد Excel (إضافة الجديد)' },
        pg_hrorg: { section: 'hr', kind: 'page', label: 'الهيكل التنظيمي' },
        pg_hrhire: { section: 'hr', kind: 'page', label: 'تعيين موظف' },
        pg_hrpositions: { section: 'hr', kind: 'page', label: 'الوظائف جاري التعيين' },
        pg_hrleave: { section: 'hr', kind: 'page', label: 'إنهاء الخدمة' },
        pg_hrsetup: { section: 'hr', kind: 'page', label: 'إعدادات الـ HR' },
        pg_hrdata: { section: 'hr', kind: 'page', label: 'استيراد وتصدير Excel' },
        hr_all: { section: 'hr', kind: 'action', label: 'مشاهدة كل الموظفين (بدونها: فريقه)' },
        hr_structure: { section: 'hr', kind: 'action', label: 'تعديل الهيكل والإدارات' },
        hr_place: { section: 'hr', kind: 'action', label: 'تسكين الموظفين وتعديل بياناتهم' },
        hr_hire: { section: 'hr', kind: 'action', label: 'تعيين موظف' },
        hr_position: { section: 'hr', kind: 'action', label: 'إضافة وظيفة شاغرة' },
        hr_leave: { section: 'hr', kind: 'action', label: 'إنهاء الخدمة وإخلاء الطرف' },
        hr_docs: { section: 'hr', kind: 'action', label: 'العقود والأوراق' },
        hr_export: { section: 'hr', kind: 'action', label: 'تصدير Excel' },
        hr_xl_export: { section: 'hr', kind: 'action', label: 'تصدير بيانات Excel (نسخة كاملة)' },
        hr_xl_import: { section: 'hr', kind: 'action', label: 'استيراد Excel (إضافة الجديد)' },
        hr_xl_update: { section: 'hr', kind: 'action', label: 'تحديث البيانات الموجودة بالجملة من Excel' },
        hr_salary: { section: 'hr', kind: 'action', label: 'المرتبات والتأمينات' },
        hr_settings: { section: 'hr', kind: 'action', label: 'نسب التأمينات' },
        hr_link_alerts: { section: 'hr', kind: 'action', label: 'تنبيه الحسابات غير المربوطة (المديرون والموظفون الذين تتوقف طلباتهم)' },
        hr_team_lead: { section: 'hr', kind: 'action', label: 'تحديد التيم ليدر وفريقه (للعرض في الشجرة فقط)' },
        pg_users: { section: 'users', kind: 'page', label: 'المستخدمين' },
        pg_titles: { section: 'users', kind: 'page', label: 'الوظائف والصلاحيات' },
        pg_log: { section: 'users', kind: 'page', label: 'سجل العمليات' },
        user_save: { section: 'users', kind: 'action', label: 'إضافة وتعديل مستخدم' },
        user_active: { section: 'users', kind: 'action', label: 'تفعيل وإيقاف مستخدم' },
        user_delete: { section: 'users', kind: 'action', label: 'حذف مستخدم' },
        title_save: { section: 'users', kind: 'action', label: 'إضافة وتعديل وظيفة' },
        user_impersonate: { section: 'users', kind: 'action', label: 'الدخول باسم مستخدم آخر' }
    };
    var DEPT_COLORS = ['#0093e9', '#31c860', '#ff6a00', '#7b5ea7', '#f96a74', '#13a8a8', '#c99a06', '#5a6b7b', '#e91e63', '#3f51b5'];
    var SECTIONS = { system: 'الأصول', hr: 'HR', finance: 'الطلبات', users: 'المستخدمين' };
    var PR_KINDS = { purchase: 'طلب شراء', expense: 'استرداد مصروفات' };
    var PR_STATUSES = { manager: 'بانتظار موافقة المدير', committee: 'بانتظار موافقة اللجنة', exec: 'بانتظار التنفيذ', done: 'تم التنفيذ', rejected: 'مرفوض', cancelled: 'ملغى' };
    function prStatusLabel(kind, st) { return PR_STATUSES[st] || st; }
    var HR_SUBPERMS = ['hr_salary', 'hr_structure', 'hr_place', 'hr_hire', 'hr_leave', 'hr_docs', 'hr_export', 'hr_settings'];
    var MAINT_STATUSES = { manager: 'بانتظار موافقة المدير', committee: 'بانتظار موافقة اللجنة', 'new': 'بانتظار بدء الصيانة', in_progress: 'جاري الصيانة', done: 'تمت الصيانة', rejected: 'مرفوض', cancelled: 'ملغى' };
    // نسخة من غير فلوس في الـ HR (نفس 'hr_money' => false): صلاحيات الفلوس مش موجودة لأي حد
    var HR_MONEY = false, HR_MONEY_PERMS = ['hr_salary', 'hr_settings'];
    function permsAvailable() { var o = {}; Object.keys(PERMS).forEach(function (k) { if (HR_MONEY || HR_MONEY_PERMS.indexOf(k) < 0) o[k] = PERMS[k]; }); return o; }
    function userPerms(u) {
        var p = Object.keys(PERMS).filter(function (k) { return (u.perms || []).indexOf(k) >= 0; });
        if (!HR_MONEY) p = p.filter(function (k) { return HR_MONEY_PERMS.indexOf(k) < 0; });
        return p;
    }
    var ASSETS_READ = ['pg_dashboard', 'pg_assets', 'maint_all', 'pg_data', 'handover', 'ret', 'transfer', 'item_add', 'item_edit'];
    var HR_PAGES = ['pg_hrorg', 'pg_hrhire', 'pg_hrpositions', 'pg_hrleave', 'pg_hrsetup'];
    var FIN_PAGES = ['pg_req_mine', 'pg_req_team', 'pg_req_committee', 'pg_req_exec'];
    var REQ_VIEWS = { mine: 'pg_req_mine', team: 'pg_req_team', committee: 'pg_req_committee', exec: 'pg_req_exec' };
    // نفس FIN_LISTS في purchase.php: قوائم «إعدادات الطلبات»
    var FIN_LISTS = {
        pr_categories: { label: 'تصنيف طلب الشراء', values: ['أدوات مكتبية', 'أجهزة وإلكترونيات', 'أثاث', 'قطع غيار', 'خدمات', 'أخرى'] },
        units: { label: 'وحدات القياس', values: ['قطعة', 'علبة', 'رزمة', 'كرتونة', 'متر', 'لتر', 'طقم'] },
        ec_categories: { label: 'نوع المصروف', values: ['مواصلات', 'ضيافة', 'شحن رصيد', 'مستلزمات', 'صيانة سيارة', 'أخرى'] },
        maint_categories: { label: 'نوع العطل', values: ['الجهاز لا يعمل', 'الشاشة', 'البطارية والشحن', 'لوحة المفاتيح والماوس', 'الشبكة والإنترنت', 'البرامج والنظام', 'أخرى'] }
    };
    function finLists() { var out = {}; Object.keys(FIN_LISTS).forEach(function (k) { out[k] = ((DB.fin_lists || {})[k] || FIN_LISTS[k].values).slice(); }); return out; }
    var BASIC_PERMS = ['pg_mycustody', 'maint_request', 'pg_req_mine', 'pr_add', 'ec_add', 'pr_attach', 'pr_cancel', 'pr_print'];
    var TERMS_OUT = 'أقر أنا الموقع أدناه بأنني استلمت العهدة الموضحة بهذا السند بحالة جيدة وصالحة للاستخدام، وأتعهد بالمحافظة عليها واستخدامها في أغراض العمل فقط، وعدم التصرف فيها بالبيع أو الإعارة، وردها عند طلبها أو عند انتهاء علاقتي بالعمل، وأتحمل قيمتها في حالة فقدها أو تلفها نتيجة الإهمال.';
    var TERMS_IN = 'تم استلام العهدة الموضحة بهذا السند من الموظف بالحالة المذكورة قرين كل صنف.';

    function pad(n, l) { n = String(n); while (n.length < l) n = '0' + n; return n; }
    function today(offset) { var d = new Date(Date.now() + (offset || 0) * 864e5); return d.getFullYear() + '-' + pad(d.getMonth() + 1, 2) + '-' + pad(d.getDate(), 2); }
    function now() { var d = new Date(); return today() + ' ' + pad(d.getHours(), 2) + ':' + pad(d.getMinutes(), 2) + ':' + pad(d.getSeconds(), 2); }
    function token() { var s = ''; for (var i = 0; i < 40; i++) s += '0123456789abcdef'[Math.floor(Math.random() * 16)]; return s; }


    // ------------------------------------------------------------ seed data
    function seed() {
        var db = { seq: {}, users: [], employees: [], items: [], handovers: [], custody: [], log: [],
            types: Object.keys(SEED_TYPES).map(function (k) { return { key: k, def: JSON.parse(JSON.stringify(SEED_TYPES[k])) }; }).concat([{ key: 'furniture', def: {
                label: 'أثاث', plural: 'الأثاث', group: 'أثاث مكتبي', color: '#c99a06', icon: 'fa-archive', prefix: 'FUR', life_months: 60, name: ['piece', 'model'],
                fields: [{ key: 'piece', label: 'القطعة', required: true, options: ['كرسي مكتب', 'كرسي انتظار', 'مكتب', 'كنبة', 'دولاب', 'ترابيزة اجتماعات', 'رف'] },
                    { key: 'model', label: 'الموديل / الوصف' }, { key: 'serial_no', label: 'رقم الملصق', ltr: true },
                    { key: 'material', label: 'الخامة', options: ['خشب', 'معدن', 'جلد', 'قماش', 'بلاستيك'] }, { key: 'color', label: 'اللون' }],
                summary: ['material', 'color'], columns: ['piece', 'material'], filters: ['piece'] } }]) };
        db.users.push({ id: 1, username: 'youssef', name: 'يوسف', role: 'user', all: 1, employee_id: 7, active: 1, must_change: 0, last_login: now(), created_at: now(), password: 'admin123' });
        db.users.push({ id: 4, username: 'nermeen', name: 'نرمين', role: 'user', titles: [9], perms: [], employee_id: 9, active: 1, must_change: 0, last_login: null, created_at: now(), password: 'hrm12345' });
        // الـ IT: بيسلّم العهد ويرفع الإقرارات ويتابع الصيانة
        db.users.push({ id: 2, username: 'store', name: 'مسؤول العهد', role: 'user', titles: [4], perms: [], active: 1, must_change: 0, last_login: null, created_at: now(), password: 'store1234' });
        db.users.push({ id: 5, username: 'it', name: 'مسؤول IT', role: 'user', titles: [2], perms: [], active: 1, must_change: 0, last_login: null, created_at: now(), password: 'it123456' });
        // مدير العمليات: بيشوف أصول وعهد وملفات اللي تحته
        db.users.push({ id: 10, username: 'basem', name: 'باسم رمزي', role: 'user', titles: [1], perms: [], employee_id: 10, active: 1, must_change: 0, last_login: null, created_at: now(), password: 'basem123' });
        // موظفين: «عهدتي» بس
        db.users.push({ id: 6, username: 'ahmed', name: 'أحمد محمد عبد الله', role: 'user', titles: [3], perms: [], employee_id: 1, active: 1, must_change: 0, last_login: null, created_at: now(), password: 'ahmed123' });
        db.users.push({ id: 7, username: 'sara', name: 'سارة إبراهيم', role: 'user', titles: [3], perms: [], employee_id: 4, active: 1, must_change: 0, last_login: null, created_at: now(), password: 'sara1234' });
        db.users.push({ id: 8, username: 'hany', name: 'هاني مجدي', role: 'user', titles: [3], perms: [], employee_id: 11, active: 1, must_change: 0, last_login: null, created_at: now(), password: 'hany1234' });
        // محمد (COO) وأحمد ماهر (مدير المالية) أعضاء اللجنة مع نرمين، والمحاسب بيصرف المصروفات (من «إعدادات اللجنة»)
        db.users.push({ id: 11, username: 'mohamed', name: 'محمد (COO)', role: 'user', titles: [1], perms: [], employee_id: 8, active: 1, must_change: 0, last_login: null, created_at: now(), password: 'ceo12345' });
        db.users.push({ id: 12, username: 'maher', name: 'أحمد ماهر (مدير المالية)', role: 'user', titles: [3], perms: [], active: 1, must_change: 0, last_login: null, created_at: now(), password: 'maher123' });
        db.users.push({ id: 13, username: 'acc', name: 'محاسب الجمعية', role: 'user', titles: [3], perms: [], active: 1, must_change: 0, last_login: null, created_at: now(), password: 'acc12345' });
        // أدمن تاني (كل الصلاحيات)، ومدير المشتريات اللي بيسجّل «تم الشراء» بعد موافقة اللجنة
        db.users.push({ id: 14, username: 'yahia', name: 'يحيى', role: 'user', all: 1, active: 1, must_change: 0, last_login: null, created_at: now(), password: 'yahia123' });
        db.users.push({ id: 15, username: 'alaa', name: 'علاء (مدير المشتريات)', role: 'user', titles: [3], perms: [], active: 1, must_change: 0, last_login: null, created_at: now(), password: 'alaa1234' });
        // اللجنة: نرمين (HR)، ومحمد (COO)، وأحمد ماهر (مدير المالية)
        db.seq.users = 15;
        db.users.forEach(function (u) { u.email = u.id === 1 ? '' : u.username + '@handinhand-eg.com'; });
        // الوظائف: قوالب صلاحيات (نفس seed_job_titles في lib.php)
        var base = ['pg_req_mine', 'pr_add', 'ec_add', 'pr_attach', 'pr_cancel', 'pr_print', 'maint_request'], mine = ['pg_mycustody'];
        var assetsWork = ['pg_dashboard', 'pg_assets', 'assets_all', 'item_add', 'item_edit', 'handover', 'ret', 'transfer', 'ack_upload', 'item_status', 'excel_export'];
        db.titles = [['مدير', base.concat(mine, ['pg_assets', 'pg_hrorg', 'pg_req_team', 'fin_approve'])],
            ['IT', base.concat(mine, assetsWork, ['pg_req_exec', 'exec_maint', 'maint_all', 'maint_handle'])],
            ['موظف', base.concat(mine)],
            ['مسؤول عهد', base.concat(assetsWork, ['pg_data', 'excel_import'])],
            ['أخصائي موارد بشرية', base.concat(['pg_hrorg', 'pg_hrhire', 'pg_hrpositions', 'pg_hrleave', 'pg_hrsetup', 'hr_all', 'hr_place', 'hr_team_lead', 'hr_hire', 'hr_position', 'hr_leave', 'hr_docs', 'hr_export'])],
            null, null, null,
            ['HR', Object.keys(PERMS).filter(function (k) { return ['hr_salary', 'hr_settings'].indexOf(k) < 0; })],
            ['مسؤول المستخدمين', base.concat(['pg_users', 'pg_titles', 'pg_log', 'user_save', 'user_active', 'user_delete', 'title_save'])]]
            .map(function (t, i) { return t && { id: i + 1, name: t[0], perms: t[1] }; }).filter(Boolean);
        db.seq.titles = 10;
        // أعضاء اللجنة ومنفذو الطلبات بالاسم (نفس «إعدادات الطلبات»)
        db.fin_people = { committee: [11, 12, 4], executors: [15, 13, 5] };
        // صلاحيات كل مستخدم = مجموع صلاحيات وظائفه (و«عهدتي» للمربوط بموظف بس)
        db.users.forEach(function (u) {
            if (u.all) { delete u.all; u.perms = Object.keys(PERMS).filter(function (k) { return u.employee_id || k !== 'pg_mycustody'; }); return; }
            var ps = [];
            (u.titles || []).forEach(function (tid) { db.titles.filter(function (t) { return t.id === tid; })[0].perms.forEach(function (k) { if (ps.indexOf(k) < 0) ps.push(k); }); });
            u.perms = u.employee_id ? ps : ps.filter(function (k) { return mine.indexOf(k) < 0; });
            // أعضاء اللجنة معاهم «قرار اللجنة» والمنفذين معاهم «تم التنفيذ»
            var add = function (ks) { ks.forEach(function (k) { if (u.perms.indexOf(k) < 0) u.perms.push(k); }); };
            if (db.fin_people.committee.indexOf(u.id) >= 0) add(['pg_req_committee', 'fin_decide']);
            if (db.fin_people.executors.indexOf(u.id) >= 0) add(['pg_req_exec', 'exec_maint', 'exec_purchase', 'exec_expense', 'fin_execute']);
        });
        db.maint = []; db.seq.maint = 0;
        db.pr = []; db.seq.pr = 0;
        db.sess = { uid: 1, imp: null, imp_started: null, ended: null };
        db.scans = []; db.seq.scans = 0;
        [['E001', 'أحمد محمد عبد الله', 'الهندسة', 'مهندس تركيب', 'القاهرة', '01012345678'],
         ['E002', 'منى علي حسن', 'المصنع', 'فني تصنيع', 'القاهرة', '01123456789'],
         ['E003', 'كريم حسن مصطفى', 'خدمة العملاء', 'مسؤول مركز الاتصال', 'القاهرة', '01234567890'],
         ['E004', 'سارة إبراهيم', 'الزيارات', 'أخصائي زيارات', 'الجيزة', '01098765432'],
         ['E005', 'محمود السيد', 'الصيانة', 'فني صيانة', 'الإسكندرية', '01512345678'],
         ['E006', 'ياسمين خالد', 'الاستقبال', 'موظف استقبال', 'القاهرة', '01011122233'],
         ['E007', 'عمرو فتحي', 'الإدارة', 'مدير إداري', 'القاهرة', '01222333444']
        ].forEach(function (e, i) {
            db.employees.push({ id: i + 1, code: e[0], name: e[1], national_id: '2' + pad(90010112345 + i * 7, 13).slice(0, 13), department: e[2], job_title: e[3], branch: e[4], phone: e[5], email: '', active: 1, notes: '', created_at: now() });
        });
        db.seq.employees = 7;
        // نظام الـ HR: شجرة الإدارات والتسكين والمرتبات (بيانات تجريبية)
        // وظائف جاري التعيين عليها (مكان في الهيكل لسه مالوش موظف)
        db.positions = [{ id: 1, dept_id: 8, title: 'مدير خدمة العملاء', is_manager: 1, notes: '', created_at: now() }, { id: 2, dept_id: 4, title: 'مهندس تركيب', is_manager: 0, notes: '', created_at: now() },
            { id: 3, dept_id: 4, title: 'مهندس تركيب', is_manager: 0, notes: '', created_at: now() }, { id: 4, dept_id: 10, title: 'أخصائي موارد بشرية', is_manager: 0, notes: '', created_at: now() }];
        db.seq.positions = 4;
        db.depts = [[1, 'الإدارة العليا', null], [2, 'الإدارة', 1], [3, 'العمليات', 1], [4, 'الهندسة', 3], [5, 'المصنع', 3], [6, 'الصيانة', 3], [7, 'الزيارات', 3],
            [8, 'خدمة العملاء', 1], [9, 'الاستقبال', 2], [10, 'الموارد البشرية', 1]].map(function (d) { return { id: d[0], name: d[1], parent_id: d[2] }; });
        db.seq.depts = 10;
        db.hr_rates = { social: 18.75, health: 4 };
        [['محمد', 'مدير العمليات (COO)', 'الإدارة العليا'], ['نرمين', 'مدير الموارد البشرية', 'الموارد البشرية'], ['باسم رمزي', 'مدير العمليات', 'العمليات'], ['هاني مجدي', 'موظف استقبال', 'الاستقبال']].forEach(function (x, i) {
            db.employees.push({ id: 8 + i, code: 'E00' + (8 + i), name: x[0], national_id: '', department: x[2], job_title: x[1], branch: 'القاهرة', phone: '', email: '', active: 1, notes: '', created_at: now() });
        });
        db.seq.employees = 11;
        var hrData = { 1: [18000, 1, '2020-10-01'], 2: [11000, 1, '2022-03-13'], 3: [9500, 0, today(-2)], 4: [15000, 1, '2021-05-02'], 5: [11500, 1, '2021-08-22'], 6: [8500, 1, '2023-07-16'],
            7: [22000, 1, '2019-09-09'], 8: [85000, 1, '2018-03-01'], 9: [32000, 1, '2019-06-15'], 10: [40000, 1, '2018-11-20'], 11: [0, 0, today(-6)] };
        db.employees.forEach(function (e) {
            var d = db.depts.filter(function (x) { return x.name === e.department; })[0], h = hrData[e.id];
            $.extend(e, { dept_id: d ? d.id : null, is_manager: d ? h[1] : 0, salary: h[0], social_ins: null, health_ins: null, hire_date: h[2], hr_status: 'نشط', hr_onboard: null, hr_offboard: null });
        });
        // موظف ترك العمل (غير نشط) علشان فلتر "غير نشط" يبان
        db.employees.push({ id: 12, code: 'E012', name: 'وائل ممدوح', national_id: '', department: 'الصيانة', job_title: 'فني صيانة', branch: 'القاهرة', phone: '01009988776', email: '', active: 0, notes: '', created_at: now(),
            dept_id: 6, is_manager: 0, salary: 9000, social_ins: null, health_ins: null, hire_date: '2022-02-01', hr_status: 'ترك العمل', hr_onboard: null,
            hr_offboard: { reason: 'استقالة', last_day: today(-60), checks: { account: true, handover: true, settlement: true }, started_at: today(-75) + ' 10:00:00', returned: [], cert_no: 'EKH-' + today().slice(0, 4) + '-0001', left_at: today(-60) + ' 15:00:00' } });
        db.seq.employees = 12;
        db.employees[7].social_ins = 2600;   // مثال: مبلغ تأمين متحدد للموظف بدل النسبة
        // العقود: أول عقد وتجديداته (عقد قرب يخلص، وعقد خلص، وعقد غير محدد المدة)
        db.emp_contracts = []; db.emp_docs = []; db.seq.emp_contracts = 0; db.seq.emp_docs = 0;
        var C = function (emp, start, end, notes) {
            var id = ++db.seq.emp_contracts, n = db.emp_contracts.filter(function (x) { return x.employee_id === emp; }).length;
            db.emp_contracts.push({ id: id, employee_id: emp, kind: n ? 'تجديد' : 'عقد أول', start_date: start, end_date: end, notes: notes || '', file: 'seed', file_name: 'contract-' + id + '.pdf', mime: 'application/pdf', size: 48000, uploaded_by: 4, uploaded_at: start + ' 10:00:00' });
        };
        C(1, '2020-10-01', '2021-09-30'); C(1, '2021-10-01', '2023-09-30', 'تجديد سنتين'); C(1, '2023-10-01', today(19), 'تجديد بنفس الشروط');
        C(7, '2019-09-09', '2020-09-08'); C(7, '2020-09-09', '2022-09-08'); C(7, '2022-09-09', null, 'عقد غير محدد المدة');
        C(4, '2025-05-02', today(-16)); C(2, '2025-03-13', '2027-03-12'); C(5, '2024-08-22', today(45)); C(8, '2018-03-01', null); C(9, '2024-06-15', '2027-06-14'); C(10, '2023-11-20', '2026-11-19'); C(10, '2026-11-20', '2028-11-19', 'تجديد');
        [[1, 'صورة البطاقة (الرقم القومي)', ''], [1, 'المؤهل الدراسي', 'بكالوريوس هندسة'], [1, 'الفيش الجنائي', ''], [1, 'شهادة الميلاد', ''], [1, 'صورة شخصية', ''],
         [7, 'صورة البطاقة (الرقم القومي)', ''], [7, 'المؤهل الدراسي', 'بكالوريوس تجارة'], [4, 'صورة البطاقة (الرقم القومي)', ''], [3, 'صورة البطاقة (الرقم القومي)', ''], [3, 'المؤهل الدراسي', 'دبلوم تجارة']].forEach(function (d) {
            var id = ++db.seq.emp_docs;
            db.emp_docs.push({ id: id, employee_id: d[0], kind: d[1], title: d[2], expires_on: null, notes: '', file: 'seed', file_name: 'doc-' + id + '.pdf', mime: 'application/pdf', size: 30000, uploaded_by: 4, uploaded_at: today(-30) + ' 11:00:00' });
        });
        db.seq.items = 0; db.seq.handovers = 0; db.seq.custody = 0; db.seq.log = 0;
        DB = db;
        rebuildTypes();
        var L = function (brand, model, sn, cpu, ram, st, size, screen, os, acc, value) {
            return ['laptop', { brand: brand, model: model, serial_no: sn, cpu: cpu, ram: ram, storage_type: st, storage: size, screen: screen, os: os, accessories: acc }, value];
        };
        [L('Dell', 'Latitude 5420', 'DL5420-778', 'Core i5', '16GB', 'SSD', '512GB', '14 بوصة', 'Windows 11 Pro', ['شاحن', 'شنطة', 'ماوس'], 25000),
         L('Lenovo', 'ThinkPad E14', 'LN-E14-221', 'Core i7', '16GB', 'NVMe SSD', '512GB', '14 بوصة', 'Windows 11 Pro', ['شاحن', 'شنطة'], 27000),
         L('HP', 'ProBook 450 G9', 'HP450-993', 'Core i5', '8GB', 'SSD', '256GB', '15.6 بوصة', 'Windows 10 Pro', ['شاحن'], 21000),
         L('Apple', 'MacBook Air', 'C02XK1ABCD', 'Apple M2', '8GB', 'SSD', '256GB', '13.3 بوصة', 'macOS', ['شاحن'], 48000),
         L('Asus', 'VivoBook 15', 'ASV15-3321', 'Ryzen 5', '8GB', 'SSD', '512GB', '15.6 بوصة', 'Windows 11 Home', ['شاحن', 'ماوس'], 19000),
         L('Dell', 'Vostro 3520', 'DV3520-104', 'Core i3', '8GB', 'SSD', '256GB', '15.6 بوصة', 'Windows 11 Home', ['شاحن'], 17500),
         L('Lenovo', 'IdeaPad 3', 'LN-IP3-558', 'Ryzen 5', '8GB', 'SSD', '512GB', '15.6 بوصة', 'Windows 11 Home', ['شاحن', 'شنطة'], 18500),
         L('HP', 'EliteBook 840 G8', 'HP840-3310', 'Core i7', '16GB', 'NVMe SSD', '512GB', '14 بوصة', 'Windows 11 Pro', ['شاحن', 'شنطة', 'دوك ستيشن'], 34000),
         L('Acer', 'Aspire 5', 'AC-A5-7781', 'Core i5', '8GB', 'SSD', '512GB', '15.6 بوصة', 'Windows 11 Home', ['شاحن'], 19500),
         L('Dell', 'Latitude 7430', 'DL7430-221', 'Core i7', '32GB', 'NVMe SSD', '1TB', '14 بوصة', 'Windows 11 Pro', ['شاحن', 'شنطة', 'ماوس', 'سماعة'], 42000),
         L('Lenovo', 'ThinkPad T14', 'LN-T14-090', 'Core i5', '16GB', 'NVMe SSD', '512GB', '14 بوصة', 'Windows 11 Pro', ['شاحن'], 31000),
         L('HP', '250 G9', 'HP250-6621', 'Core i3', '8GB', 'SSD', '256GB', '15.6 بوصة', 'Windows 10 Pro', [], 15000)
        ].forEach(function (x, i) {
            // أعمار متنوعة علشان تنبيهات الإهلاك تبان: جهاز خلص عمره، وأجهزة قربت تخلص، وجهاز عمره الافتراضي سنة بس
            var age = { 2: 1120, 5: 1050, 8: 1010, 11: 330 }[i];
            A['items.save']({ type: x[0], specs: x[1], value: x[2] || '', purchase_date: today(-(age || 300 - i * 9)), useful_life_months: i === 11 ? 12 : '',
                item_condition: i % 5 === 0 ? 'جديد' : 'جيد', location: 'المخزن الرئيسي' });
        });
        // أثاث: أصول المؤسسة اللي في المخزن (ومنها كرسي هالك)، وتقدر تسلّم أي قطعة لموظف فتبقى عهدة
        [['مكتب', 'مدير خشب زان', 'FUR-A01', 'خشب', 'بني', 9500, 'المخزن', 'مكتب المدير التنفيذي', 900], ['كرسي مكتب', 'دوّار ظهر عالي', 'FUR-A02', 'جلد', 'أسود', 3200, 'المخزن', 'مكتب المدير التنفيذي', 900],
         ['كنبة', '3 مقاعد', 'FUR-B01', 'قماش', 'رمادي', 12000, 'المخزن', 'الاستقبال', 1500], ['كرسي انتظار', 'صف 3 كراسي', 'FUR-B02', 'معدن', 'أسود', 1100, 'المخزن', 'الاستقبال', 1500],
         ['ترابيزة اجتماعات', '10 أفراد', 'FUR-C01', 'خشب', 'بني', 18000, 'المخزن', 'قاعة الاجتماعات', 2000], ['دولاب', 'ملفات 4 أدراج', 'FUR-C02', 'معدن', 'رمادي', 4200, 'المخزن', 'الموارد البشرية', 1300],
         ['كرسي مكتب', 'بدون مساند', 'FUR-D01', 'قماش', 'أزرق', 1800, 'المخزن', 'المخزن الرئيسي', 200], ['كرسي مكتب', 'موديل قديم', 'FUR-D02', 'قماش', 'أسود', 1500, 'هالك', 'المخزن الرئيسي', 2100]].forEach(function (f) {
            A['items.save']({ type: 'furniture', specs: { piece: f[0], model: f[1], serial_no: f[2], material: f[3], color: f[4] }, value: f[5], status: f[6], location: f[7], purchase_date: today(-f[8]), item_condition: f[6] === 'هالك' ? 'تالف' : 'جيد' });
        });
        sign(assign(1, [{ item_id: 1 }], today(-40), 'عهدة بداية العمل'), 'أحمد محمد عبد الله');
        sign(assign(5, [{ item_id: 3 }], today(-25), ''), 'محمود السيد');
        sign(assign(4, [{ item_id: 2 }, { item_id: 6 }], today(-12), 'جهاز ثانٍ للتدريب الميداني'), 'سارة إبراهيم');
        sign(assign(7, [{ item_id: 4 }], today(-8), ''), 'عمرو فتحي');
        // أصل من الأثاث اتسلّم لموظف فبقى عهدة معاه
        sign(assign(7, [{ item_id: 14 }], today(-8), 'كرسي مكتب الإدارة'), 'عمرو فتحي');
        assign(2, [{ item_id: 5 }], today(-3), '');
        assign(3, [{ item_id: 10 }], today(-1), '');
        // سند عليه إقرار ورقي موقّع (Scan) بدل التوقيع الإلكتروني
        var h5 = assign(6, [{ item_id: 8 }], today(-6), 'جهاز الاستقبال');
        storeScan(h5, { signed_on: today(-5), notes: 'تم المسح الضوئي للنسخة الورقية', source: 'images', pages: 1,
            originals: [{ name: 'iqrar-page1.jpg', mime: 'image/jpeg', size: 182000 }] }, samplePdf(byId('handovers', h5)));
        var r = doReturn([{ custody_id: DB.custody.filter(function (c) { return c.item_id === 6; })[0].id, condition: 'يحتاج صيانة', status: ST_STORE, notes: 'الشاشة مكسورة' }], today(-2), '');
        sign(r, 'سارة إبراهيم');
        // طلبات صيانة تجريبية من "عهدتي"
        var c2 = DB.custody.filter(function (c) { return c.item_id === 2 && !c.in_handover_id; })[0];
        DB.maint.push({ id: nextId('maint'), item_id: 2, employee_id: 4, custody_id: c2.id, requested_by: 7, problem: 'بعض أزرار لوحة المفاتيح لا تعمل (حرفا الألف والباء)', category: 'لوحة المفاتيح والماوس', status: 'new', response: '', fault: null, expected_days: null, started_at: null, handled_by: null, created_at: today(-1) + ' 10:15:00', updated_at: null, closed_at: null });
        // طلب صيانة الـ IT بدأ فيه: الجهاز "جاري الصيانة"
        var c3 = DB.custody.filter(function (c) { return c.item_id === 3 && !c.in_handover_id; })[0];
        DB.maint.push({ id: nextId('maint'), item_id: 3, employee_id: 5, custody_id: c3.id, requested_by: null, problem: 'الجهاز يتوقف تلقائيًا بعد نصف ساعة من التشغيل', category: 'الجهاز لا يعمل', status: 'in_progress', response: 'الجهاز لدى قسم الـ IT', fault: 'المروحة مسدودة وحرارة الجهاز ترتفع', expected_days: 2, started_at: today(-1) + ' 12:00:00', handled_by: 5, created_at: today(-2) + ' 09:30:00', updated_at: today(-1) + ' 12:00:00', closed_at: null });
        byId('items', 3).status = ST_MAINT;
        // أصناف هالكة ومفقودة علشان المسار يبان كامل
        byId('items', 7).status = ST_SCRAP; byId('items', 9).status = ST_LOST;
        var c1 = DB.custody.filter(function (c) { return c.item_id === 1 && !c.in_handover_id; })[0];
        DB.maint.push({ id: nextId('maint'), item_id: 1, employee_id: 1, custody_id: c1.id, requested_by: 6, problem: 'البطارية تنفد بسرعة كبيرة', category: 'البطارية والشحن', status: 'done', response: 'تم تغيير البطارية', fault: 'البطارية ضعيفة (كفاءتها 40%) وتحتاج إلى تغيير', expected_days: 3, started_at: today(-19) + ' 11:00:00', handled_by: 5, created_at: today(-20) + ' 09:00:00', updated_at: today(-16) + ' 13:00:00', closed_at: today(-16) + ' 13:00:00' });
        var c8 = DB.custody.filter(function (c) { return c.item_id === 8 && !c.in_handover_id; })[0];
        DB.maint.push({ id: nextId('maint'), item_id: 8, employee_id: 6, custody_id: c8.id, requested_by: null, problem: 'نظام ويندوز يعيد التشغيل تلقائيًا', category: 'البرامج والنظام', status: 'in_progress', response: 'استلمنا الجهاز، وسنسلّمه بعد إعادة التثبيت', fault: 'نظام ويندوز تالف ويحتاج إلى إعادة تثبيت', expected_days: 2, started_at: today(-4) + ' 12:00:00', handled_by: 5, created_at: today(-5) + ' 09:30:00', updated_at: today(-4) + ' 12:00:00', closed_at: null });
        byId('items', 8).status = ST_MAINT;
        // طلبات تجريبية: شراء ومصروفات في مراحل مختلفة (مستني المدير، مستني اللجنة، اتنفّذ، وقطع غيار من الـ IT)
        var prAdd = function (kind, uid, purpose, items, days, maintId) {
            var u = byId('users', uid), id = nextId('pr'), emp = u.employee_id || null;
            DB.pr.push({ id: id, kind: kind, req_no: (kind === 'expense' ? 'EC-' : 'PR-') + today().slice(0, 4) + '-' + pad(id, 5), employee_id: emp, user_id: uid, maint_id: maintId || null, purpose: purpose, needed_by: null,
                status: reqFirstStatus(emp), items: items, created_at: today(-days) + ' 10:15:00', updated_at: today(-days) + ' 10:15:00' });
            return DB.pr[DB.pr.length - 1];
        };
        var it = function (d, q, u, p, n) { return { description: d, qty: q, unit: u, est_price: p, spent_on: null, notes: n || '' }; };
        var ex = function (d, amount, days, n) { return { description: d, qty: 1, unit: '', est_price: amount, spent_on: today(-days), notes: n || '' }; };
        var vote = function (r, uid) { if (r.status !== 'committee' && !r.committee_user_id) $.extend(r, { committee_user_id: uid, committee_at: today(-1) + ' 11:00:00', committee_note: 'موافق' }); };
        prAdd('purchase', 7, 'أدوات مكتبية لفريق الزيارات', [it('ورق تصوير A4', 5, 'رزمة', 180), it('أقلام جاف أزرق', 2, 'علبة', 60)], 1);
        var pr2 = prAdd('purchase', 8, 'سماعة رأس للرد على مكالمات العملاء', [it('سماعة رأس USB بميكروفون', 1, 'قطعة', 650, 'يفضّل نوع مريح للاستخدام الطويل')], 3);
        $.extend(pr2, { status: 'committee', manager_user_id: 10, manager_at: today(-2) + ' 12:00:00', manager_note: 'موافق' }); vote(pr2, 12);
        var pr3 = prAdd('purchase', 6, 'حقيبة لاب توب بدل التالفة', [it('حقيبة لاب توب 15.6 بوصة', 1, 'قطعة', 450)], 9);
        $.extend(pr3, { status: 'done', manager_user_id: 10, manager_at: today(-8) + ' 09:30:00', done_by: 15, done_at: today(-6) + ' 14:00:00', done_note: 'تم الشراء وتسليمها للموظف' }); vote(pr3, 4); vote(pr3, 11); vote(pr3, 12);
        var m8 = DB.maint.filter(function (m) { return m.item_id === 8; })[0];
        if (m8) prAdd('purchase', 5, 'قطع غيار لصيانة الجهاز: نظام ويندوز يعيد التشغيل تلقائيًا', [it('قرص SSD سعة 512 جيجا', 1, 'قطعة', 2200, 'بدل القرص التالف')], 1, m8.id);
        var ec1 = prAdd('expense', 7, 'مواصلات زيارات العملاء خلال الأسبوع', [ex('تاكسي لزيارة عميل بالجيزة', 150, 4), ex('مواصلات لزيارة عميل بمدينة نصر', 90, 3, 'إيصال رقم 2231')], 2);
        prAdd('expense', 8, 'شراء مستلزمات طارئة للاستقبال', [ex('مياه شرب وأكواب', 210, 1)], 0);
        var ec3 = prAdd('expense', 6, 'انتقالات لتركيب جهاز عند عميل', [ex('بنزين', 300, 10), ex('موقف سيارات', 20, 10)], 9);
        $.extend(ec3, { status: 'done', manager_user_id: 10, manager_at: today(-8) + ' 09:00:00', done_by: 13, done_at: today(-5) + ' 13:00:00', done_note: 'صُرف نقدًا' }); vote(ec3, 4); vote(ec3, 11); vote(ec3, 12);
        if (ec1.status === 'manager') { $.extend(ec1, { status: 'committee', manager_user_id: 10, manager_at: today(-1) + ' 10:00:00' }); vote(ec1, 11); }
        // طلب شراء وافقت عليه اللجنة كلها ومستني علاء (مدير المشتريات) يشتريه، ومصروفات مستنية المحاسب يصرفها
        var pr5 = prAdd('purchase', 6, 'ماوس ولوحة مفاتيح بدل التالفة', [it('ماوس لاسلكي', 1, 'قطعة', 350), it('لوحة مفاتيح عربي / إنجليزي', 1, 'قطعة', 450)], 4);
        $.extend(pr5, { status: 'exec', manager_user_id: 10, manager_at: today(-3) + ' 09:00:00' }); vote(pr5, 4); vote(pr5, 11); vote(pr5, 12);
        var ec5 = prAdd('expense', 8, 'شحن رصيد لخط الاستقبال', [ex('كارت شحن', 100, 2, 'إيصال رقم 7781')], 3);
        $.extend(ec5, { status: 'exec', manager_user_id: 10, manager_at: today(-2) + ' 10:00:00' }); vote(ec5, 4); vote(ec5, 11); vote(ec5, 12);
        DB.pr.forEach(function (r) { r.category = r.maint_id ? 'قطع غيار' : r.kind === 'expense' ? (/مستلزمات/.test(r.purpose) ? 'مستلزمات' : /رصيد/.test(r.purpose) ? 'شحن رصيد' : 'مواصلات') : (/مكتبية/.test(r.purpose) ? 'أدوات مكتبية' : /ماوس/.test(r.purpose) ? 'قطع غيار' : 'أجهزة وإلكترونيات'); });
        DB.pr.forEach(function (r) { if (r.status === 'exec' || r.status === 'done') r.assigned_to = r.done_by || (r.kind === 'expense' ? 13 : 15); });
        DB.maint.forEach(function (m) { if (m.status === 'new' || m.status === 'in_progress' || m.status === 'done') $.extend(m, { assigned_to: 5, committee_user_id: 11, committee_at: m.created_at }); });
        // طلب صيانة سارة: وافق مديرها ومستني قرار اللجنة
        var ms = DB.maint.filter(function (m) { return m.employee_id === 4; })[0];
        if (ms) $.extend(ms, { status: 'committee', manager_user_id: 10, manager_at: ms.created_at, assigned_to: null, committee_user_id: null, committee_at: null });
        // سيناريو تجربة إخلاء الطرف: سارة بدأ إخلاء طرفها وما زالت معها عهدة لم تُرجَع، وباقي الموظفين «نشط» ويظهرون في قائمة «بدء إنهاء خدمة موظف»
        $.extend(byId('employees', 4), { hr_status: 'إخلاء طرف', hr_offboard: { reason: 'استقالة', last_day: today(7), notes: 'مثال تجريبي', checks: { account: false, handover: false, settlement: false }, started_at: today() + ' 09:00:00', started_by: 'نرمين', returned: [] } });
        DB.log = [];
        log('إنشاء البيانات التجريبية', null, null, '');
        save();
    }

    var DB = null;
    // لو المتصفح مش سامح بالتخزين (زي العرض جوه تطبيق أو iframe محمي) البيانات بتفضل في الذاكرة طول ما الصفحة مفتوحة
    // كروم بيعتبر كل الملفات المفتوحة من الجهاز موقع واحد بمساحة تخزين صغيرة: نشيل بيانات النسخ التجريبية القديمة علشان المساحة ماتتملاش
    (function () {
        try {
            for (var i = localStorage.length - 1; i >= 0; i--) {
                var k = localStorage.key(i);
                if (k && k.indexOf('custody-demo-v') === 0 && k !== KEY && k.indexOf(KEY + '-') !== 0) localStorage.removeItem(k);
            }
        } catch (e) { }
    })();
    var STORAGE_OK = (function () { try { localStorage.setItem('__demo_t', '1'); localStorage.removeItem('__demo_t'); return true; } catch (e) { return false; } })();
    function load() { var d = null; if (STORAGE_OK || !DB) { try { d = JSON.parse(localStorage.getItem(KEY)); } catch (e) { d = null; } } if (d && (STORAGE_OK || !DB)) DB = d; else if (!DB) seed(); rebuildTypes(); }
    function rebuildTypes() { TYPES = {}; DB.types.forEach(function (t) { TYPES[t.key] = t.def; }); }
    // لو الحفظ فشل (التخزين ممنوع أو المساحة خلصت) بنكمل بالبيانات اللي في الذاكرة ومن غير reload، علشان مفيش حاجة تضيع
    // نفس status_at في السيرفر: أي تغيير لحالة الصنف يسجّل تاريخه (update() في lib.php)، والقديم يُستنتج من السجل (ترحيل v37)
    function statusAtGuess(it) {
        var m = it.status === ST_MAINT ? DB.maint.filter(function (x) { return x.item_id === it.id && x.status === 'in_progress'; }).pop() : null;
        if (m && m.started_at) return m.started_at;
        var c = DB.custody.filter(function (x) { return x.item_id === it.id; }).pop();
        if (c && !c.in_handover_id) return c.assigned_at;
        var lg = DB.log.filter(function (l) { return l.entity === 'item' && l.entity_id === it.id && (l.action === 'تغيير حالة صنف' || l.action === 'إرجاع صنف مفقود للمخزن'); }).map(function (l) { return l.created_at; }).sort().pop() || '';
        var ret = (c && c.returned_at) || '';
        return (lg > ret ? lg : ret) || it.created_at;
    }
    function stampStatuses() {
        (DB.items || []).forEach(function (it) {
            if (it._st === undefined) { it.status_at = it.status_at || statusAtGuess(it); it._st = it.status; }
            else if (it._st !== it.status) { it.status_at = now(); it._st = it.status; }
        });
    }
    function save() { stampStatuses(); try { localStorage.setItem(KEY, JSON.stringify(DB)); } catch (e) { STORAGE_OK = false; } }
    function nextId(t) { DB.seq[t] = (DB.seq[t] || 0) + 1; return DB.seq[t]; }
    function byId(t, id) { id = +id; for (var i = 0; i < DB[t].length; i++) if (DB[t][i].id === id) return DB[t][i]; return null; }
    function log(action, entity, id, details, anon) {
        var s = DB.sess || {};
        DB.log.unshift({ id: nextId('log'), user_id: anon ? null : (s.uid || null), impersonator_id: anon ? null : (s.imp || null), action: action, entity: entity, entity_id: id, details: details, created_at: now() });
    }
    function fail(msg, code) { var e = new Error(msg); e.code = code || 400; throw e; }
    function str(v, max) { return String(v === undefined || v === null ? '' : v).trim().slice(0, max || 190); }
    function has(s, q) { return String(s || '').toLowerCase().indexOf(q.toLowerCase()) >= 0; }
    // نفس like_filter في api.php: الخانة فارغة = مفيش فلتر، وإلا لازم واحدة من القيم فيها النص
    function likeOk(p, key, values) { var q = str(p[key]); return !q || values.some(function (v) { return has(v, q); }); }
    function copy(o) { return JSON.parse(JSON.stringify(o)); }
    // نفس decorate_item في lib.php
    function decorate(row) {
        var t = TYPES[row.type], specs = $.extend({}, row.specs || {}), refs = {}, short = {};
        ['brand', 'model', 'serial_no'].forEach(function (k) { if (row[k] !== undefined) specs[k] = row[k]; });
        (t ? t.fields : []).forEach(function (f) {
            if (f.short) short[f.key] = f.short;
            if (f.input === 'item_ref') {
                var refId = +(row[f.column] || 0);
                refs[f.key] = refId || null;
                var txt = refId ? linkedText(refId) : '';
                if (txt) specs[f.key] = txt;
            }
        });
        return $.extend({}, row, {
            type_label: t ? t.label : '', specs: specs, refs: refs,
            specs_text: (t ? t.summary : []).map(function (k) {
                var v = $.isArray(specs[k]) ? specs[k].join('، ') : String(specs[k] || '');
                return v ? (short[k] ? short[k] + ': ' + v : v) : '';
            }).filter(Boolean).join(' / '),
            accessories_text: (specs.accessories || []).join('، ')
        });
    }
    // نفس linked_item_text في lib.php: "01012345678 - فودافون (SM-00003)"
    function linkedText(id) {
        var r = byId('items', id);
        return r ? ((r.serial_no || '') + (r.brand ? ' - ' + r.brand : '')).trim() + ' (' + r.code + ')' : '';
    }
    function itemFields(it) { return { item_status: it.status, code: it.code, type: it.type, name: it.name, brand: it.brand, model: it.model, serial_no: it.serial_no, value: it.value, specs: it.specs, linked_sim_id: it.linked_sim_id || null }; }
    // نفس ack_filter_sql: signed (أي توقيع) / esign / paper / pending
    function ackOk(ackAt, paperScan, ack) {
        if (ack === 'signed' || ack === 'paper') return !!(ackAt || paperScan);
        if (ack === 'pending') return !ackAt && !paperScan;
        return true;
    }
    function ackText(ackAt, paperOn) {
        return paperOn || ackAt ? 'تم التوقيع' : 'جاري التوقيع';
    }
    // نفس serial_heading في lib.php
    function serialHeading(types) {
        var out = [];
        types.forEach(function (t) { (TYPES[t] ? TYPES[t].fields : []).forEach(function (f) { if (f.key === 'serial_no' && out.indexOf(f.label) < 0) out.push(f.label); }); });
        return out.join(' / ') || 'الرقم التسلسلي';
    }
    function userName(id) { return (byId('users', id) || {}).name || null; }
    function docNo(type, id, date) { return (type === 'out' ? 'TS' : 'RT') + '-' + date.slice(0, 4) + '-' + pad(id, 5); }

    // ------------------------------------------------------------ operations
    function createHandover(type, empId, date, notes) {
        var id = nextId('handovers');
        DB.handovers.push({ id: id, doc_no: docNo(type, id, date), type: type, employee_id: +empId, doc_date: date, notes: notes || '', created_by: (DB.sess || {}).uid || 1, created_at: now(), token: token(),
            ack_at: null, ack_name: null, ack_ip: null, ack_agent: null, ack_signature: null, paper_scan_id: null, paper_signed_on: null });
        return id;
    }

    function assign(empId, lines, date, notes) {
        var emp = byId('employees', empId);
        if (!emp) fail('اختر الموظف');
        if (!+emp.active) fail('هذا الموظف موقوف');
        if (emp.hr_status === 'إخلاء طرف') fail('هذا الموظف في إخلاء طرف، ولا يمكنه استلام عهدة جديدة');
        if (!emp.dept_id || emp.hr_status !== 'نشط') fail('هذا الموظف لم يُعيَّن بعد من «HR»، ولا يمكنه استلام عهدة قبل التعيين');
        if (!lines.length) fail('اختر صنفًا واحدًا على الأقل');
        lines.forEach(function (l) {
            var it = byId('items', l.item_id);
            if (!it) fail('صنف غير موجود');
            if (it.status !== ST_STORE) fail('الصنف ' + it.code + ' - ' + it.name + ' حالته (' + it.status + ') ولا يمكن تسليمه. يُسلَّم ما في المخزن فقط');
        });
        var hid = createHandover('out', emp.id, date, notes), seen = {};
        lines.forEach(function (l) {
            if (seen[l.item_id]) return; seen[l.item_id] = 1;
            var it = byId('items', l.item_id);
            var cond = CONDITIONS.indexOf(l.condition) >= 0 ? l.condition : it.item_condition;
            DB.custody.push({ id: nextId('custody'), item_id: it.id, employee_id: emp.id, out_handover_id: hid, in_handover_id: null, assigned_at: date, condition_out: cond,
                notes_out: str(l.notes, 500), returned_at: null, condition_in: null, notes_in: null });
            it.status = ST_SIGN; it.item_condition = cond;   // لحد ما الإقرار الموقّع يترفع
        });
        log('تسليم عهدة', 'handover', hid, emp.name + ' - ' + Object.keys(seen).length + ' صنف');
        return hid;
    }

    // نفس pending_return_sql: صف اترجع وسند مرتجعه مستني التوقيع
    function pendingReturn(c) {
        var it = byId('items', c.item_id);
        return !!(c.in_handover_id && c.return_status && it.status === ST_SIGN && !DB.custody.some(function (x) { return x.item_id === c.item_id && x.id > c.id; }));
    }
    function doReturn(lines, date, notes, transfer) {
        if (!lines.length) fail('اختر صنفًا واحدًا على الأقل');
        var empId = null, rows = [];
        lines.forEach(function (l) {
            var c = byId('custody', l.custody_id);
            if (!c || c.in_handover_id) fail('أحد الأصناف مرتجع بالفعل، حدّث الصفحة');
            if (empId !== null && empId !== c.employee_id) fail('سند المرتجع يجب أن يكون لموظف واحد');
            if (date < c.assigned_at) fail('تاريخ المرتجع قبل تاريخ التسليم');
            var ci = byId('items', c.item_id);
            if (ci.status === ST_MAINT) fail('الجهاز ' + ci.code + ' - ' + ci.name + ' قيد الصيانة حاليًا. انتظر حتى يضغط قسم الـ IT «تم إنهاء الصيانة»');
            empId = c.employee_id; rows.push([c, l, ci.status]);
        });
        var hid = createHandover('in', empId, date, notes);
        rows.forEach(function (r) {
            var c = r[0], l = r[1];
            var cond = CONDITIONS.indexOf(l.condition) >= 0 ? l.condition : 'جيد';
            var st = MANUAL.indexOf(l.status) >= 0 ? l.status : ST_STORE;
            // المرتجع بيعدّي على "جاري التوقيع" لحد ما إقراره يترفع (إلا إلغاء تسليم ماتوقّعش، أو نقل لموظف تاني)
            var pending = !transfer && r[2] !== ST_SIGN;
            c.in_handover_id = hid; c.returned_at = date; c.condition_in = cond; c.notes_in = str(l.notes, 500); c.return_status = pending ? st : null;
            var it = byId('items', c.item_id); it.status = transfer ? ST_STORE : (pending ? ST_SIGN : st); it.item_condition = cond;
            DB.maint.forEach(function (m) { if (m.custody_id === c.id && m.status === 'new') $.extend(m, { status: 'rejected', response: 'أُرجع الجهاز من الموظف قبل بدء الصيانة', closed_at: now(), updated_at: now() }); });
        });
        log('مرتجع عهدة', 'handover', hid, byId('employees', empId).name + ' - ' + rows.length + ' صنف');
        return hid;
    }

    // بيانات تجريبية: الموظف وقّع على الإقرار الورقي، والإقرار اترفع Scan
    function sign(hid) {
        var h = byId('handovers', hid);
        storeScan(hid, { signed_on: h.doc_date, notes: '', source: 'images', pages: 1, originals: [{ name: 'iqrar-' + h.doc_no + '.jpg', mime: 'image/jpeg', size: 175000 }] }, samplePdf(h));
    }

    function handoverItems(h) {
        var col = h.type === 'out' ? 'out_handover_id' : 'in_handover_id';
        return DB.custody.filter(function (c) { return c[col] === h.id; }).map(function (c) {
            return decorate($.extend({}, c, itemFields(byId('items', c.item_id))));
        });
    }

    function handoverView(id, withSig) {
        var h = byId('handovers', id); if (!h) fail('السند غير موجود', 404);
        var e = byId('employees', h.employee_id);
        var v = $.extend({}, h, { employee_name: e.name, employee_code: e.code, department: e.department, job_title: e.job_title, phone: e.phone, national_id: e.national_id,
            created_by_name: userName(h.created_by), items: handoverItems(h), scans: scansView(h.id) });
        if (!withSig) delete v.ack_signature;
        return v;
    }

    // نفس handover_scans_view في scans.php
    function scansView(hid) {
        return DB.scans.filter(function (x) { return x.handover_id === hid; }).sort(function (a, b) { return b.version - a.version; }).map(function (x) {
            return $.extend({}, x, { uploaded_by_name: userName(x.uploaded_by) });
        });
    }

    // نفس spec_filter في api.php: فلاتر المواصفات لما النوع يكون محدد (بتستخدم في تصدير الإكسيل)
    function specFilter(rows, p) {
        var def = TYPES[p.type];
        if (!def || !def.filters) return rows;
        var conds = [];
        def.fields.forEach(function (f) {
            if (def.filters.indexOf(f.key) < 0) return;
            var k = f.key, kind = fieldKind(f), a = str(p['sf_' + k]), from = str(p['sf_' + k + '__from'], 32), to = str(p['sf_' + k + '__to'], 32);
            if (kind === 'number' || kind === 'date') { if (from || to) conds.push([k, kind, from, to]); }
            else if (a) conds.push([k, kind, a]);
        });
        return rows.filter(function (r) {
            return conds.every(function (c) {
                var v = r.specs[c[0]]; if (v === undefined || v === null) v = '';
                if (c[1] === 'checks') return [].concat(v).indexOf(c[2]) >= 0;
                if (c[1] === 'list') return String(v) === c[2];
                if (c[1] === 'number' || c[1] === 'date') {
                    if (v === '') return false;
                    var num = c[1] === 'number';
                    return !(c[2] && (num ? +v < +c[2] : String(v) < c[2])) && !(c[3] && (num ? +v > +c[3] : String(v) > c[3]));
                }
                return String(v).toLowerCase().indexOf(c[2].toLowerCase()) >= 0;
            });
        });
    }

    function custodyRows(p) {
        return custodyRowsAll(p).filter(function (r) { return STATUSES.indexOf(p.item_status) < 0 || r.item_status === p.item_status; });
    }
    function custodyRowsAll(p) {
        var state = p.state || 'active', q = str(p.q);
        return DB.custody.slice().reverse().map(function (c) {
            var it = byId('items', c.item_id), e = byId('employees', c.employee_id), ho = byId('handovers', c.out_handover_id), hi = c.in_handover_id ? byId('handovers', c.in_handover_id) : null;
            return decorate($.extend({}, c, itemFields(it), { item_name: it.name,
                employee_name: e.name, employee_code: e.code, department: e.department, out_doc_no: ho.doc_no, out_ack_at: ho.ack_at, out_token: ho.token,
                out_paper_on: ho.paper_signed_on, _out_paper: ho.paper_scan_id, in_doc_no: hi ? hi.doc_no : null, in_ack_at: hi ? hi.ack_at : null, in_paper_on: hi ? hi.paper_signed_on : null, pending_return: pendingReturn(c) ? 1 : 0 }));
        }).filter(function (r) {
            if (state === 'active' && r.in_handover_id && !r.pending_return) return false;
            if (state === 'returned' && (!r.in_handover_id || r.pending_return)) return false;
            if (p.employee_id && r.employee_id !== +p.employee_id) return false;
            if (p.department && r.department !== p.department) return false;
            if (TYPES[p.type] && r.type !== p.type) return false;
            if (!ackOk(r.out_ack_at, r._out_paper, p.ack)) return false;
            if (p.from && r.assigned_at < p.from) return false;
            if (p.to && r.assigned_at > p.to) return false;
            if (q && ![r.item_name, r.code, r.serial_no, JSON.stringify(r.specs), r.employee_name, r.employee_code, r.out_doc_no].some(function (v) { return has(v, q); })) return false;
            if (!likeOk(p, 'emp', [r.employee_name, r.employee_code]) || !likeOk(p, 'code', [r.code]) || !likeOk(p, 'serial', [r.serial_no]) ||
                !likeOk(p, 'item', [r.item_name, r.brand, r.model, JSON.stringify(r.specs)]) || !likeOk(p, 'doc', [r.out_doc_no, r.in_doc_no])) return false;
            return true;
        });
    }

    function activeOf(empId) { return DB.custody.filter(function (c) { return c.employee_id === empId && !c.in_handover_id; }); }

    function employeePublic(e) { var c = $.extend({}, e); ['salary', 'social_ins', 'health_ins', 'hr_onboard', 'hr_offboard'].forEach(function (k) { delete c[k]; }); return c; }
    function employeeRows(p) {
        var q = str(p.q), a = p.active === undefined ? '1' : p.active;
        return DB.employees.filter(function (e) {
            if (q && ![e.name, e.code, e.national_id, e.phone].some(function (v) { return has(v, q); })) return false;
            if (!likeOk(p, 'name', [e.name]) || !likeOk(p, 'code', [e.code]) || !likeOk(p, 'nid', [e.national_id]) || !likeOk(p, 'phone', [e.phone])) return false;
            if (p.department && e.department !== p.department) return false;
            if ((a === '1' || a === '0') && +e.active !== +a) return false;
            // اللي يقدر يستلم عهدة: متعيّن من الـ HR (له إدارة) وحالته نشط
            if (p.assignable === '1' && !(e.dept_id && e.hr_status === 'نشط' && +e.active)) return false;
            return true;
        }).map(function (e) {
            var act = activeOf(e.id);
            return $.extend(employeePublic(e), { active_count: act.length, active_value: act.reduce(function (s, c) { return s + (+byId('items', c.item_id).value || 0); }, 0) });
        }).sort(function (a, b) { return a.name.localeCompare(b.name, 'ar'); });
    }

    // نفس life_info في lib.php: الوقت المتبقي من العمر الافتراضي والتنبيه قبل نهاية العمر الافتراضي
    var LIFE_WARN_MONTHS = 3;
    function addMonths(ds, n) { var a = ds.split('-'); var d = new Date(+a[0], +a[1] - 1 + n, +a[2]); return d.getFullYear() + '-' + pad(d.getMonth() + 1, 2) + '-' + pad(d.getDate(), 2); }
    function dayNum(ds) { var a = ds.split('-'); return Date.UTC(+a[0], +a[1] - 1, +a[2]) / 864e5; }
    function lifeInfo(i) {
        var typeLife = +((TYPES[i.type] || {}).life_months || 0), life = +(i.useful_life_months || 0) || typeLife;
        var out = { life_months: life || null, life_from_type: !+(i.useful_life_months || 0) && typeLife > 0, life_state: 'none', life_start: null, life_end: null,
            life_days_left: null, life_pct: null, life_alert: false };
        if (!life) return out;
        var start = i.purchase_date || String(i.created_at).slice(0, 10), end = addMonths(start, life), t = dayNum(today());
        var t0 = dayNum(start), t1 = dayNum(end), pct = t1 > t0 ? Math.min(1, Math.max(0, (t - t0) / (t1 - t0))) : 1, left = Math.round(t1 - t);
        var state = left <= 0 ? 'expired' : (t >= dayNum(addMonths(end, -LIFE_WARN_MONTHS)) ? 'soon' : 'ok');
        return $.extend(out, { life_state: state, life_start: start, life_end: end, life_days_left: left, life_pct: Math.round(pct * 100),
            life_alert: (state === 'soon' || state === 'expired') && [ST_SCRAP, ST_LOST].indexOf(i.status) < 0 });
    }

    // نفس items_query: كل الأصول، ومع اللي متسلّم لموظف بيانات العهدة (السند والتوقيع والموظف وإدارته)
    function itemRows(p) {
        var q = str(p.q), team = teamEmployeeIds();
        return DB.items.slice().reverse().map(function (i) {
            var c = DB.custody.filter(function (x) { return x.item_id === i.id && (!x.in_handover_id || pendingReturn(x)); })[0];
            var e = c ? byId('employees', c.employee_id) : null, ho = c ? byId('handovers', c.out_handover_id) : null, hi = c && c.in_handover_id ? byId('handovers', c.in_handover_id) : null;
            return $.extend(decorate($.extend({}, i, { holder_id: e ? e.id : null, holder_name: e ? e.name : null, holder_code: e ? e.code : null, holder_department: e ? e.department : null,
                assigned_at: c ? c.assigned_at : null, custody_id: c ? c.id : null, condition_out: c ? c.condition_out : null, out_handover_id: c ? c.out_handover_id : null,
                in_handover_id: c ? c.in_handover_id || null : null, return_status: c ? c.return_status || null : null, out_doc_no: ho ? ho.doc_no : null, out_ack_at: ho ? ho.ack_at : null,
                out_paper_on: ho ? ho.paper_signed_on : null, _out_paper: ho ? ho.paper_scan_id : null, in_doc_no: hi ? hi.doc_no : null, pending_return: c && c.in_handover_id ? 1 : 0 })), lifeInfo(i));
        }).filter(function (r) {
            if (q && ![r.name, r.code, r.serial_no, r.brand, r.model, JSON.stringify(r.specs || {})].some(function (v) { return has(v, q); })) return false;
            if (TYPES[p.type] && r.type !== p.type) return false;
            if (team && (!r.holder_id || team.indexOf(r.holder_id) < 0)) return false;
            // ملكية المؤسسة = اللي مش متسلّم لحد، والعهد = اللي مع موظف
            if (p.kind === 'org' && ASSIGNED.indexOf(r.status) >= 0) return false;
            if (p.kind === 'custody' && ASSIGNED.indexOf(r.status) < 0) return false;
            if (p.status && r.status !== p.status) return false;
            if (p.location && r.location !== p.location) return false;
            if (p.condition && r.item_condition !== p.condition) return false;
            if (p.department && r.holder_department !== p.department) return false;
            if (p.ack && (!r.custody_id || !ackOk(r.out_ack_at, r._out_paper, p.ack))) return false;
            // تاريخ الحالة والقيمة (نفس items_query)
            var sd = String(r.status_at || '').slice(0, 10);
            if (p.from && (!sd || sd < p.from)) return false;
            if (p.to && (!sd || sd > p.to)) return false;
            if (str(p.val_from) !== '' && !isNaN(+p.val_from) && !(+r.value >= +p.val_from)) return false;
            if (str(p.val_to) !== '' && !isNaN(+p.val_to) && !(+r.value <= +p.val_to)) return false;
            if (!likeOk(p, 'code', [r.code]) || !likeOk(p, 'serial', [r.serial_no]) || !likeOk(p, 'item', [r.name, r.brand, r.model, JSON.stringify(r.specs || {})])) return false;
            if (str(p.holder) && (!r.holder_id || !likeOk(p, 'holder', [r.holder_name, r.holder_code]))) return false;
            if (str(p.doc) && (!r.custody_id || !likeOk(p, 'doc', [r.out_doc_no, r.in_doc_no]))) return false;
            var l = str(p.life);
            return !l || (l === 'alert' ? r.life_alert : l === 'none' ? r.life_state === 'none' : r.life_state === l && r.life_alert);
        });
    }

    function distinct(list, key) {
        var o = {}; list.forEach(function (x) { if (x[key]) o[x[key]] = 1; });
        return Object.keys(o).sort(function (a, b) { return a.localeCompare(b, 'ar'); });
    }

    function csv(name, headers, rows) {
        var esc = function (v) { v = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
        var text = '﻿' + [headers].concat(rows).map(function (r) { return r.map(esc).join(','); }).join('\r\n');
        var a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
        a.download = name; document.body.appendChild(a); a.click(); a.remove();
    }

    // ------------------------------------------------------------ actions
    var A = {};
    // نفس active_types(): "active": false في types.json بيوقف النوع
    function activeTypes() { var o = {}; Object.keys(TYPES).forEach(function (t) { if (TYPES[t].active !== false) o[t] = TYPES[t]; }); return o; }
    function sessUser() { var s = DB.sess || {}; var u = s.uid ? byId('users', s.uid) : null; return u && +u.active ? u : null; }
    function sessionInfo() {
        var u = sessUser(), ended = (DB.sess || {}).ended;
        return { idle: SESSION_IDLE, warn: SESSION_WARN, remaining: u ? SESSION_IDLE : 0, ended: u ? null : ended,
            message: u ? null : (ended === 'logout' ? 'تم تسجيل الخروج. سجّل الدخول مرة أخرى' : 'انتهت الجلسة، سجّل الدخول مرة أخرى') };
    }
    A['auth.me'] = function () {
        var u = sessUser(), imp = u && DB.sess.imp ? byId('users', DB.sess.imp) : null;
        return { user: u ? { id: u.id, username: u.username, name: u.name, role: u.role, perms: userPerms(u), employee_id: u.employee_id || null, must_change: 0 } : null, perms: permsAvailable(), hr_money: HR_MONEY, sections: SECTIONS, maint_statuses: MAINT_STATUSES, basic_perms: BASIC_PERMS, pr_statuses: PR_STATUSES, pr_kinds: PR_KINDS, fin: u ? finMe() : null, fin_lists: finLists(), fin_list_labels: (function () { var o = {}; Object.keys(FIN_LISTS).forEach(function (k) { o[k] = FIN_LISTS[k].label; }); return o; })(),
            impersonator: imp ? { id: imp.id, name: imp.name } : null, csrf: 'demo', session: sessionInfo(),
            app_name: 'HIH ERP', org_name: 'Hand in Hand', statuses: STATUSES, manual_statuses: MANUAL, conditions: CONDITIONS, roles: ROLES, role_desc: ROLE_DESC, today: today(), life_warn_months: LIFE_WARN_MONTHS, types: TYPES, scan_limits: SCAN_LIMITS,
            active_types: Object.keys(activeTypes()), used_types: Object.keys(TYPES).filter(function (t) { return activeTypes()[t] || DB.items.some(function (i) { return i.type === t; }); }) };
    };
    A['auth.session'] = function () {
        var u = sessUser();
        return { user: u ? { id: u.id, role: u.role, perms: userPerms(u) } : null, impersonator: u ? (DB.sess.imp || null) : null, csrf: 'demo', session: sessionInfo() };
    };
    A['auth.login'] = function (p) {
        var u = DB.users.filter(function (x) { return x.username === str(p.username, 64) && +x.active; })[0];
        if (!u || u.password !== String(p.password || '')) fail('اسم المستخدم أو كلمة المرور غير صحيحة', 401);
        DB.sess = { uid: u.id, imp: null, imp_started: null, ended: null };
        u.last_login = now();
        log('تسجيل دخول', 'user', u.id);
        return { ok: true };
    };
    A['auth.logout'] = function () {
        if (DB.sess.imp) log('انتهاء الدخول كمستخدم', 'user', DB.sess.uid, 'تسجيل خروج');
        DB.sess = { uid: null, imp: null, imp_started: null, ended: 'logout' };
        return { ok: true };
    };
    A['auth.impersonate'] = function (p) {
        if (DB.sess.imp) fail('أنت تستخدم النظام باسم مستخدم آخر بالفعل. عُد لحساب المدير أولًا', 409);
        var t = byId('users', p.id);
        if (!t) fail('المستخدم غير موجود', 404);
        if (t.id === DB.sess.uid) fail('لا يمكنك الدخول بحسابك أنت');
        if (!+t.active) fail('هذا المستخدم موقوف');
        guardUser(t);
        log('بدء الدخول كمستخدم', 'user', t.id, t.name + ' (' + t.username + ')');
        DB.sess = { uid: t.id, imp: DB.sess.uid, imp_started: now(), ended: null };
        return { ok: true };
    };
    A['auth.stop_impersonation'] = function () {
        if (!DB.sess.imp) fail('لا توجد جلسة دخول كمستخدم', 409);
        log('انتهاء الدخول كمستخدم', 'user', DB.sess.uid, 'العودة لحساب المدير — من ' + DB.sess.imp_started);
        DB.sess = { uid: DB.sess.imp, imp: null, imp_started: null, ended: null };
        return { ok: true };
    };
    A['auth.change_password'] = function (p) {
        if (DB.sess.imp) fail('لا يمكن تغيير كلمة مرور المستخدم أثناء الدخول باسمه', 403);
        var u = sessUser();
        if (u.password !== String(p.old_password || '')) fail('كلمة المرور الحالية غير صحيحة');
        if (String(p.new_password || '').length < 8) fail('كلمة المرور الجديدة يجب ألا تقل عن 8 أحرف');
        u.password = String(p.new_password); log('تغيير كلمة المرور', 'user', u.id);
        return { ok: true };
    };
    A['sync.version'] = function () { return { v: DB.seq.log + '-' + DB.scans.length + '-' + DB.handovers.filter(function (h) { return h.ack_at; }).length }; };

    A.dashboard = function () {
        var by = {}; DB.items.forEach(function (i) { by[i.status] = (by[i.status] || 0) + 1; });
        var active = DB.custody.filter(function (c) { return !c.in_handover_id; });
        var types = {}; DB.items.forEach(function (i) {
            var t = types[i.type] = types[i.type] || { type: i.type, name: TYPES[i.type].label, total: 0, assigned: 0, available: 0, service: 0, store: 0, sign: 0, maint: 0, out: 0 };
            t.total++; if (i.status === ST_SERVICE || i.status === ST_MAINT) t.assigned++; if (i.status === ST_STORE) t.available++;
            if (i.status === ST_SERVICE) t.service++; else if (i.status === ST_STORE) t.store++; else if (i.status === ST_SIGN) t.sign++; else if (i.status === ST_MAINT) t.maint++; else t.out++;
        });
        var deps = {}; active.forEach(function (c) { var e = byId('employees', c.employee_id), n = e.department || 'بدون قسم'; deps[n] = deps[n] || { name: n, n: 0, value: 0 }; deps[n].n++; deps[n].value += +byId('items', c.item_id).value || 0; });
        var srt = function (k) { return function (a, b) { return b[k] - a[k]; }; };
        return {
            items_total: DB.items.length, by_status: by,
            assets_value: DB.items.filter(function (i) { return i.status !== ST_SCRAP && i.status !== ST_LOST; }).reduce(function (s, i) { return s + (+i.value || 0); }, 0),
            maint_new: DB.maint.filter(function (m) { return m.status === 'new'; }).length,
            maint_open: DB.maint.filter(function (m) { return m.status === 'new' || m.status === 'in_progress'; }).length,
            by_life: (function () {
                var t = {};
                DB.items.forEach(function (i) {
                    if (i.status === ST_SCRAP || i.status === ST_LOST) return;
                    var st = lifeInfo(i).life_state, k = st === 'expired' ? 'expired' : st === 'none' ? 'none' : 'within';
                    t[i.type] = t[i.type] || { type: i.type, name: TYPES[i.type].label, within: 0, expired: 0, none: 0 }; t[i.type][k]++;
                });
                return Object.keys(t).map(function (k) { return t[k]; }).sort(function (a, b) { return b.expired - a.expired || (b.within + b.expired) - (a.within + a.expired); });
            })(),
            life: DB.items.reduce(function (n, i) { var l = lifeInfo(i); if (l.life_alert) n[l.life_state]++; return n; }, { soon: 0, expired: 0 }),
            pending_ack: DB.handovers.filter(function (h) { return h.type === 'out' && ackOk(h.ack_at, h.paper_scan_id, 'pending'); }).length,
            by_type: Object.keys(types).map(function (k) { return types[k]; }).sort(srt('total')),
            by_department: Object.keys(deps).map(function (k) { return deps[k]; }).sort(srt('n'))
        };
    };

    A.lookups = function () {
        return { departments: distinct(DB.employees, 'department'), branches: distinct(DB.employees, 'branch'), locations: distinct(DB.items, 'location'),
            dept_tree: DB.depts.map(function (d) { return { id: d.id, name: d.name, parent_id: d.parent_id }; }) };
    };

    A['employees.list'] = employeeRows;
    A['employees.get'] = function (p) {
        var e = byId('employees', p.id); if (!e) fail('الموظف غير موجود', 404);
        needTeam(e.id);
        var rows = custodyRows({ employee_id: e.id, state: 'all' }).sort(function (a, b) { return (!!a.in_handover_id - !!b.in_handover_id) || b.id - a.id; });
        var acc = DB.users.filter(function (x) { return x.employee_id === e.id; })[0];
        return { account: acc ? { id: acc.id, username: acc.username, active: acc.active } : null,
            open_requests: DB.maint.filter(function (m) { return m.employee_id === e.id && (m.status === 'new' || m.status === 'in_progress'); }).length,
            employee: employeePublic(e), custody: rows, handovers: DB.handovers.filter(function (h) { return h.employee_id === e.id; }).reverse().map(function (h) { return { id: h.id, doc_no: h.doc_no, type: h.type, doc_date: h.doc_date, ack_at: h.ack_at, paper_signed_on: h.paper_signed_on }; }) };
    };
    // بيانات الموظفين بقت مسؤولية نظام الـ HR: هنا تعديل بيانات موظف موجود بس، والجديد من «تعيين موظف»
    A['employees.save'] = function (p) {
        var id = +p.id || 0;
        if (!id || !byId('employees', id)) fail('يُعيَّن الموظف الجديد من «تعيين موظف» في «HR»');
        var row = { code: str(p.code, 64), name: str(p.name), national_id: str(p.national_id, 32), job_title: str(p.job_title), branch: str(p.branch),
            phone: str(p.phone, 32), email: str(p.email), notes: str(p.notes, 2000) };
        if (p.active !== undefined) row.active = +p.active ? 1 : 0;
        if (!row.name) fail('اسم الموظف مطلوب');
        // القسم من شجرة الإدارات في نظام الـ HR
        if (p.dept_id !== undefined) {
            var dd = +p.dept_id ? hrDeptRow(+p.dept_id) : null;
            if (+p.dept_id && !dd) fail('القسم غير موجود، حدّث الصفحة');
            row.dept_id = dd ? dd.id : null; row.department = dd ? dd.name : '';
            var oldE = id && byId('employees', id); if (oldE && oldE.dept_id !== row.dept_id) row.is_manager = 0;
        }
        if (row.code && DB.employees.some(function (e) { return e.code === row.code && e.id !== id; })) fail('كود الموظف مستخدم لموظف آخر');
        if (id && row.active === 0 && activeOf(id).length) fail('لا يمكن إيقاف موظف لديه عهدة قائمة، نفّذ مرتجعًا للعهدة أولًا');
        $.extend(byId('employees', id), row); log('تعديل موظف', 'employee', id, row.name);
        return { id: id };
    };
    A['employees.delete'] = function (p) {
        if (DB.handovers.some(function (h) { return h.employee_id === +p.id; })) fail('لا يمكن حذف موظف له سجل عهد، يمكنك إيقافه بدلًا من ذلك');
        DB.employees = DB.employees.filter(function (e) { return e.id !== +p.id; }); log('حذف موظف', 'employee', +p.id); return { ok: true };
    };

    A['items.list'] = itemRows;
    A['items.get'] = function (p) {
        // نفس items.get في api.php: نطاق الرؤية حسب المكان الذي فُتح منه الأصل
        var i = byId('items', p.id); if (!i) fail('الصنف غير موجود', 404);
        var hc = DB.custody.filter(function (c) { return c.item_id === i.id && (!c.in_handover_id || pendingReturn(c)); }).pop(), holder = hc ? hc.employee_id : 0;
        var full = ASSETS_READ.some(hrCan), scope, u = sessUser();
        if (full) scope = teamEmployeeIds();
        else {
            scope = hrCan('pg_hrorg') ? teamEmployeeIds('hr') : (u.employee_id ? [u.employee_id] : []);
            if (scope !== null && scope.indexOf(holder) < 0) scope = maintItemScope(+p.maint, i.id);
        }
        if ((!full && !holder) || (scope !== null && (!holder || scope.indexOf(holder) < 0))) fail('ليست لديك صلاحية لهذا الإجراء', 403);
        return {
            can_docs: full,
            item: $.extend(decorate(i), lifeInfo(i)),
            linked_by: (function () { var d = DB.items.filter(function (x) { return x.linked_sim_id === i.id; })[0]; return d ? { id: d.id, code: d.code, name: d.name, type: d.type } : null; })(),
            history: DB.custody.filter(function (c) { return c.item_id === i.id && (full || scope === null || scope.indexOf(c.employee_id) >= 0); }).reverse().map(function (c) {
                var e = byId('employees', c.employee_id);
                return $.extend({}, c, { employee_name: e.name, department: e.department, out_doc_no: byId('handovers', c.out_handover_id).doc_no, in_doc_no: c.in_handover_id ? byId('handovers', c.in_handover_id).doc_no : null });
            })
        };
    };
    // نفس read_type_fields + save_item في api.php
    function readTypeFields(type, input) {
        var def = TYPES[type], cols = { brand: '', model: '', serial_no: '' }, specs = {};
        def.fields.forEach(function (f) {
            var k = f.key, kind = f.input || 'text', v;
            if (kind === 'checks') {
                v = f.options.filter(function (o) { return (input[k] || []).indexOf(o) >= 0; });
                if (v.length) specs[k] = v;
                return;
            }
            if (kind === 'item_ref') {
                var refId = +(input[k] || 0), ref = refId ? byId('items', refId) : null;
                if (refId && (!ref || ref.type !== f.ref_type)) fail(f.label + ': اختر ' + TYPES[f.ref_type].label + ' موجودة في النظام');
                if (!refId && f.required) fail(f.label + ' مطلوب');
                cols[f.column] = refId || null;
                return;
            }
            v = str(input[k]);
            if (v === '') { if (f.required) fail(f.label + ' مطلوب'); return; }
            if (kind === 'number') { if (isNaN(+v) || +v < 0) fail(f.label + ': أدخل رقمًا صحيحًا'); v = String(Math.round(+v * 100) / 100); }
            if (f.options && f.options.indexOf(v) < 0) fail(f.label + ': اختر قيمة من القائمة');
            if (f.pattern && !new RegExp(f.pattern).test(v)) fail(f.pattern_msg || (f.label + ' غير صحيح'));
            if (k in cols) cols[k] = v; else specs[k] = v;
        });
        var name = def.name.map(function (k) { return cols[k] !== undefined ? cols[k] : specs[k]; }).filter(Boolean).join(' ');
        return { cols: cols, specs: specs, name: ((def.name_prefix || '') + ' ' + name).trim() || def.label };
    }

    A['items.save'] = function (p) {
        if (!hrCan(+p.id ? 'item_edit' : 'item_add')) fail('ليست لديك صلاحية لهذا الإجراء', 403);
        var id = +p.id || 0, old = id ? byId('items', id) : null;
        if (id && !old) fail('الصنف غير موجود', 404);
        var type = old ? old.type : str(p.type, 16);
        if (!TYPES[type]) fail('اختر نوع الصنف');
        if (!old && !activeTypes()[type]) fail('نوع «' + TYPES[type].label + '» متوقف حاليًا، ولا يمكن إضافة أصناف جديدة منه');
        var tf = readTypeFields(type, p.specs || {});
        var row = $.extend({}, tf.cols, { code: str(p.code, 64), type: type, name: tf.name, specs: tf.specs,
            purchase_date: str(p.purchase_date, 10) || null, value: p.value === '' || p.value === undefined || p.value === null ? null : Math.round(+p.value * 100) / 100,
            item_condition: str(p.item_condition, 32) || 'جيد', location: str(p.location), notes: str(p.notes, 2000),
            useful_life_months: (function () { var m = p.useful_life_months; if (m === '' || m === undefined || m === null || !+m) return null; m = parseInt(m, 10); if (!(m >= 1 && m <= 600)) fail('العمر الافتراضي من شهر إلى 50 سنة'); return m; })() });
        var st = str(p.status, 32);
        if (old && old.status === ST_LOST) fail('هذا الصنف مفقود، ولا يمكن تعديله. يجب أن يعيده مدير النظام إلى المخزن أولًا');
        if (old && ASSIGNED.indexOf(old.status) >= 0) st = old.status;
        else if (MANUAL.indexOf(st) < 0 && !(old && st === old.status)) st = old ? old.status : ST_STORE;
        row.status = st;
        if (row.code && DB.items.some(function (i) { return i.code === row.code && i.id !== id; })) fail('كود الأصل مستخدم لصنف آخر');
        var dup = row.serial_no && DB.items.filter(function (i) { return i.serial_no === row.serial_no && i.id !== id; })[0];
        if (dup) fail(TYPES[type].fields.filter(function (f) { return f.key === 'serial_no'; })[0].label + ' مسجل بالفعل للصنف ' + dup.code);
        var simDup = row.linked_sim_id && DB.items.filter(function (i) { return i.linked_sim_id === row.linked_sim_id && i.id !== id; })[0];
        if (simDup) fail('هذه الشريحة مرتبطة بالفعل بالجهاز ' + simDup.code + '، ولا يمكن ربطها بأكثر من جهاز');
        if (id) { if (!row.code) row.code = old.code; $.extend(old, row); log('تعديل صنف', 'item', id, row.code + ' ' + row.name); }
        else { id = nextId('items'); if (!row.code) row.code = TYPES[type].prefix + '-' + pad(id, 5); DB.items.push($.extend({ id: id, created_at: now() }, row)); log('إضافة صنف', 'item', id, row.code + ' ' + row.name); }
        return { id: id, code: row.code };
    };
    A['items.ref_options'] = function (p) {
        if (!TYPES[p.type]) fail('نوع غير صحيح');
        return DB.items.filter(function (s) { return s.type === p.type; }).sort(function (a, b) { return a.code < b.code ? -1 : 1; }).map(function (s) {
            var d = DB.items.filter(function (x) { return x.linked_sim_id === s.id; })[0];
            return { id: s.id, code: s.code, serial_no: s.serial_no, brand: s.brand, status: s.status, linked_id: d ? d.id : null, linked_code: d ? d.code : null };
        });
    };
    A['items.status_counts'] = function () {
        var n = {}; STATUSES.forEach(function (s) { n[s] = 0; });
        if (teamEmployeeIds()) { itemRows({}).forEach(function (i) { n[i.status]++; }); return n; }
        DB.items.forEach(function (i) { n[i.status] = (n[i.status] || 0) + 1; }); return n;
    };
    // نفس items.set_status: صنف مش مع موظف: المخزن ↔ هالك / مفقودة
    A['items.set_status'] = function (p) {
        var it = byId('items', p.id), to = str(p.status, 32), note = str(p.notes, 500);
        if (!it) fail('الصنف غير موجود', 404);
        if (MANUAL.indexOf(it.status) < 0) fail('هذا الصنف مع موظف: غيّر حالته بسند مرتجع');
        if (MANUAL.indexOf(to) < 0 || to === it.status) fail('الحالة غير صحيحة');
        if (it.status === ST_LOST && !hrCan('item_restore')) fail('ليست لديك صلاحية إرجاع المفقود للمخزن');
        log('تغيير حالة صنف', 'item', it.id, it.code + ' ' + it.name + ': ' + it.status + ' ← ' + to + (note ? ' — ' + note : ''));
        it.status = to; return { ok: true };
    };
    A['items.restore'] = function (p) {
        var it = byId('items', p.id); if (!it || it.status !== ST_LOST) fail('هذا الصنف ليس مفقودًا، حدّث الصفحة');
        it.status = ST_STORE; log('إرجاع صنف مفقود للمخزن', 'item', it.id, it.code + ' ' + it.name); return { ok: true };
    };
    A['items.delete'] = function (p) {
        if (DB.custody.some(function (c) { return c.item_id === +p.id; })) fail('لا يمكن حذف صنف له سجل تسليم، يمكنك تغيير حالته إلى هالك');
        if ((byId('items', p.id) || {}).status === ST_LOST) fail('هذا الصنف مفقود، ولا يُتاح عليه أي إجراء سوى أن يعيده مدير النظام إلى المخزن');
        var dev = DB.items.filter(function (x) { return x.linked_sim_id === +p.id; })[0];
        if (dev) fail('هذه الشريحة مرتبطة بالجهاز ' + dev.code + '، ألغِ الربط من بيانات الجهاز أولًا');
        DB.items = DB.items.filter(function (i) { return i.id !== +p.id; }); log('حذف صنف', 'item', +p.id); return { ok: true };
    };

    A['custody.list'] = custodyRows;
    A['custody.assign'] = function (p) { return handoverView(assign(+p.employee_id, p.lines || [], p.date || today(), str(p.notes, 1000))); };
    A['custody.return'] = function (p) { return handoverView(doReturn(p.lines || [], p.date || today(), str(p.notes, 1000))); };
    A['custody.transfer'] = function (p) {
        var lines = p.lines || [], date = p.date || today(), notes = ('نقل عهدة. ' + str(p.notes, 1000)).trim();
        if (!lines.length) fail('اختر صنفًا واحدًا على الأقل');
        var from = (byId('custody', lines[0].custody_id) || {}).employee_id;
        if (+p.to_employee_id === from) fail('لا يمكن النقل لنفس الموظف');
        var to = byId('employees', p.to_employee_id); if (!to || !+to.active) fail('اختر الموظف المستلم');
        var rid = doReturn(lines, date, notes, true);
        var aid = assign(to.id, lines.map(function (l) { return { item_id: byId('custody', l.custody_id).item_id, condition: l.condition, notes: l.notes }; }), date, notes);
        return { 'return': handoverView(rid), assign: handoverView(aid) };
    };

    A['handovers.list'] = function (p) {
        var q = str(p.q);
        return DB.handovers.slice().reverse().filter(function (h) {
            var e = byId('employees', h.employee_id);
            if ((p.type === 'out' || p.type === 'in') && h.type !== p.type) return false;
            if (!ackOk(h.ack_at, h.paper_scan_id, p.ack)) return false;
            if (p.employee_id && h.employee_id !== +p.employee_id) return false;
            if (p.from && h.doc_date < p.from) return false;
            if (p.to && h.doc_date > p.to) return false;
            if (q && !has(h.doc_no, q) && !has(e.name, q)) return false;
            if (!likeOk(p, 'doc', [h.doc_no]) || !likeOk(p, 'emp', [e.name, e.code])) return false;
            return true;
        }).map(function (h) {
            var e = byId('employees', h.employee_id);
            var sc = h.paper_scan_id ? byId('scans', h.paper_scan_id) : null;
            return { id: h.id, doc_no: h.doc_no, type: h.type, doc_date: h.doc_date, notes: h.notes, ack_at: h.ack_at, ack_name: h.ack_name, created_at: h.created_at,
                paper_scan_id: h.paper_scan_id, paper_signed_on: h.paper_signed_on, paper_uploaded_at: sc ? sc.uploaded_at : null, paper_by_name: sc ? userName(sc.uploaded_by) : null,
                employee_name: e.name, department: e.department, created_by_name: userName(h.created_by), items_count: handoverItems(h).length };
        });
    };
    A['handovers.get'] = function (p) { var hv = handoverView(+p.id); needTeam(hv.employee_id); return hv; };

    A['users.list'] = function () { return DB.users.map(function (u) { var c = copy(u), e = u.employee_id ? byId('employees', u.employee_id) : null; delete c.password; c.perms = userPerms(u); c.employee_name = e ? e.name : null; c.employee_code = e ? e.code : null; c.titles = (u.titles || []).slice(); return c; }); };
    // الوظائف (نفس titles.* في api.php)
    A['titles.list'] = function () {
        var av = permsAvailable();
        return (DB.titles || []).map(function (t) { return { id: t.id, name: t.name, perms: t.perms.filter(function (k) { return av[k]; }), users_count: DB.users.filter(function (u) { return (u.titles || []).indexOf(t.id) >= 0; }).length }; });
    };
    A['titles.save'] = function (p) {
        var id = +p.id || 0, name = String(p.name || '').trim().slice(0, 100);
        if (name.length < 2) fail('اكتب اسم الوظيفة');
        if (DB.titles.some(function (t) { return t.name === name && t.id !== id; })) fail('توجد وظيفة بالاسم نفسه');
        var perms = Object.keys(PERMS).filter(function (k) { return (p.perms || []).indexOf(k) >= 0; });
        if (!perms.length) fail('اختر صلاحية واحدة على الأقل للوظيفة');
        var me = sessUser(), mine = userPerms(me);
        { var extra = perms.filter(function (k) { return mine.indexOf(k) < 0 && BASIC_PERMS.indexOf(k) < 0; }); if (extra.length) fail('لا يمكنك منح الوظيفة صلاحية ليست لديك: ' + extra.map(function (k) { return PERMS[k].label; }).join('، ')); }
        if (id) { var t = DB.titles.filter(function (x) { return x.id === id; })[0]; if (!t) fail('الوظيفة غير موجودة', 404); t.name = name; t.perms = perms; }
        else { id = nextId('titles'); DB.titles.push({ id: id, name: name, perms: perms }); }
        var applied = 0;
        if (+p.apply) DB.users.forEach(function (u) {
            if (u.id === me.id || (u.titles || []).indexOf(id) < 0) return;
            var up = [];
            u.titles.forEach(function (tid) { var o = DB.titles.filter(function (x) { return x.id === tid; })[0]; if (o) o.perms.forEach(function (k) { if (up.indexOf(k) < 0) up.push(k); }); });
            if (!u.employee_id) up = up.filter(function (k) { return k !== 'pg_mycustody' && k !== 'maint_request'; });
            u.perms = up; applied++;
        });
        log('حفظ وظيفة', 'title', id, name + ' — ' + perms.length + ' صلاحية' + (applied ? ' — طُبّقت على ' + applied + ' مستخدم' : ''));
        return { id: id, applied: applied };
    };
    A['titles.delete'] = function (p) {
        var t = (DB.titles || []).filter(function (x) { return x.id === +p.id; })[0]; if (!t) fail('الوظيفة غير موجودة', 404);
        DB.users.forEach(function (u) { u.titles = (u.titles || []).filter(function (x) { return x !== t.id; }); });
        DB.titles = DB.titles.filter(function (x) { return x.id !== t.id; }); log('حذف وظيفة', 'title', t.id, t.name + ' (صلاحيات المستخدمين كما هي)');
        return { ok: true };
    };
    A['users.set_active'] = function (p) {
        var u = byId('users', p.id), me = sessUser(); if (!u) fail('المستخدم غير موجود', 404);
        if (u.id === me.id) fail('لا يمكنك إيقاف حسابك');
        guardUser(u);
        u.active = +p.active ? 1 : 0; log(u.active ? 'تفعيل مستخدم' : 'إيقاف مستخدم', 'user', u.id, u.username); return { ok: true };
    };
    A['users.delete'] = function (p) {
        var u = byId('users', p.id), me = sessUser(); if (!u) fail('المستخدم غير موجود', 404);
        if (u.id === me.id) fail('لا يمكنك حذف حسابك');
        guardUser(u);
        if (u.last_login || DB.log.some(function (l) { return l.user_id === u.id || l.impersonator_id === u.id; })) fail('استُخدم هذا الحساب على النظام وله سجل عمليات، لذا لا يمكن حذفه. أوقفه بدلًا من الحذف');
        DB.users = DB.users.filter(function (x) { return x.id !== u.id; }); log('حذف مستخدم', 'user', u.id, u.username + ' — ' + u.name); return { ok: true };
    };
    A['users.employee_options'] = function () {
        return DB.employees.filter(function (e) { return +e.active; }).map(function (e) {
            var u = DB.users.filter(function (x) { return x.employee_id === e.id; })[0];
            return { id: e.id, name: e.name, code: e.code, department: e.department, user_id: u ? u.id : null, username: u ? u.username : null };
        });
    };
    A['users.save'] = function (p) {
        var id = +p.id || 0;
        var row = { username: str(p.username, 64), name: str(p.name), role: 'user', active: +p.active ? 1 : 0, email: str(p.email),
            titles: (p.titles || []).map(Number).filter(function (t) { return (DB.titles || []).some(function (x) { return x.id === t; }); }) };
        if (row.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(row.email)) fail('البريد الإلكتروني غير صحيح');
        if (!row.username || !row.name) fail('اسم المستخدم والاسم مطلوبان');
        if (!/^[A-Za-z0-9._-]{3,64}$/.test(row.username)) fail('اسم المستخدم بالإنجليزية فقط (حروف وأرقام . _ -)');
        if (DB.users.some(function (u) { return u.username === row.username && u.id !== id; })) fail('اسم المستخدم مستخدم بالفعل');
        var me = sessUser(), old = id ? byId('users', id) : null;
        if (id && !old) fail('المستخدم غير موجود', 404);
        var perms = Object.keys(PERMS).filter(function (k) { return k !== 'buy' && (p.perms || []).indexOf(k) >= 0; }), mine = userPerms(me);
        var oldPerms = old ? userPerms(old) : [];
        if (id === me.id && (!row.active || perms.slice().sort().join() !== oldPerms.slice().sort().join())) fail('لا يمكنك إيقاف حسابك أو تغيير صلاحياتك');
        if (old) guardUser(old);
        var extra = perms.filter(function (k) { return mine.indexOf(k) < 0 && BASIC_PERMS.indexOf(k) < 0; });
        if (extra.length) fail('لا يمكنك منح صلاحية ليست لديك: ' + extra.map(function (k) { return PERMS[k].label; }).join('، '));
        var empId = +p.employee_id || null;
        if (empId) {
            var emp = byId('employees', empId); if (!emp) fail('الموظف غير موجود');
            var other = DB.users.filter(function (x) { return x.employee_id === empId && x.id !== id; })[0];
            if (other) fail('الموظف ' + emp.name + ' له حساب دخول بالفعل (' + other.username + ')');
        }
        if (perms.indexOf('pg_mycustody') >= 0 && !empId) fail('صلاحية «عهدتي» تتطلب ربط الحساب بموظف');
        row.employee_id = empId; row.perms = perms;
        if (p.password) { if (String(p.password).length < 8) fail('كلمة المرور يجب ألا تقل عن 8 أحرف'); row.must_change = 1; }
        else if (!id) fail('كلمة المرور مطلوبة للمستخدم الجديد');
        if (p.password) row.password = String(p.password);
        if (id) $.extend(byId('users', id), row); else { id = nextId('users'); DB.users.push($.extend({ id: id, created_at: now(), last_login: null }, row)); }
        log('حفظ مستخدم', 'user', id, row.username); return { id: id };
    };
    A['log.list'] = function () { return DB.log.slice(0, 500).map(function (l) { return $.extend({}, l, { user_name: userName(l.user_id), impersonator_name: userName(l.impersonator_id) }); }); };
    A['data.import_preview'] = function () { fail('استيراد Excel يعمل على الخادم فقط. في النسخة التجريبية يمكنك الاطلاع على شكل الصفحة والخطوات.'); };
    A['data.import_commit'] = A['data.import_preview'];

    A.export = function (p) {
        if (!hrCan(p.what === 'users' ? 'pg_users' : p.what === 'hr' ? 'hr_export' : 'excel_export')) fail('ليست لديك صلاحية لهذا الإجراء', 403);
        if (p.what === 'hr') {
            if (!hrCan('hr_export')) fail('ليست لديك صلاحية لهذا الإجراء', 403);
            var org = A['hr.org'](), root = org.depts.filter(function (d) { return d.parent_id === null; })[0], dept = +p.dept || root.id, ids = hrSubtree(dept);
            var list = (p.status === 'inactive' ? org.former : p.status === 'all' ? org.employees.concat(org.former) : org.employees).filter(function (e) { return ids.indexOf(e.dept_id) >= 0; });
            var mg = hrDirectManagers(), st = { none: 'لا يوجد عقد', open: 'غير محدد المدة', ok: 'ساري', soon: 'قارب على الانتهاء', expired: 'منتهٍ' }, money = hrCan('hr_salary');
            var heads = ['الكود', 'الموظف', 'الإدارة', 'المسمى الوظيفي', 'مدير الإدارة', 'المدير المباشر', 'تاريخ التعيين', 'حالة العقد', 'نهاية العقد', 'مرات التجديد', 'الحالة', 'حساب الدخول', 'العهدة', 'الموبايل', 'الرقم القومي'];
            if (money) heads = heads.concat(['المرتب', 'تأمين اجتماعي', 'تأمين صحي', 'التكلفة الشهرية']);
            log('تصدير موظفين Excel', null, null, hrDeptRow(dept).name + ' — ' + list.length + ' موظف');
            return csv('employees-hr-' + today() + '.csv', heads, list.map(function (e) {
                var c = e.contract, m = mg[e.id] ? byId('employees', mg[e.id]) : null, d = hrDeptRow(e.dept_id);
                var row = [e.code, e.name, d ? d.name : '', e.title, e.is_manager ? 'نعم' : '', m ? m.name : '', e.hire_date, st[c.state], c.end_date, c.count ? c.renewals : '', e.hr_status, e.username || '',
                    e.items.map(function (i) { return i.code + ' (' + i.status + ')'; }).join('، '), e.phone, e.national_id];
                return money ? row.concat([e.salary, e.social, e.health, e.total]) : row;
            }));
        }
        if (p.what === 'users') {
            return csv('users-' + today() + '.csv', ['اسم المستخدم', 'الاسم بالكامل', 'البريد الإلكتروني', 'الصلاحية', 'تفاصيل الصلاحية', 'الموظف المرتبط', 'الحالة', 'آخر دخول'],
                DB.users.map(function (u) { var e = u.employee_id ? byId('employees', u.employee_id) : null; return [u.username, u.name, u.email || '', ROLES[u.role] || u.role, ROLE_DESC[u.role] || '', e ? e.name : '', +u.active ? 'نشط' : 'موقوف', u.last_login || '']; }));
        }
        var def = TYPES[p.type];
        var specHeads = def ? def.fields.map(function (f) { return f.label; }) : ['النوع', serialHeading(A['auth.me']().used_types), 'المواصفات', 'الملحقات'];
        var specCells = function (r) {
            if (!def) return [r.type_label, r.serial_no, r.specs_text, r.accessories_text];
            return def.fields.map(function (f) { var v = r.specs[f.key]; return $.isArray(v) ? v.join('، ') : (v || ''); });
        };
        if (p.what === 'handovers') {
            csv('handovers-' + today() + '.csv', ['رقم السند', 'النوع', 'التاريخ', 'الموظف', 'القسم', 'عدد الأصناف', 'حالة التوقيع', 'تاريخ التوقيع على الإقرار', 'رفع الإقرار', 'وقت رفع الإقرار', 'بواسطة'],
                A['handovers.list'](p).map(function (h) { return [h.doc_no, h.type === 'out' ? 'تسليم' : 'مرتجع', h.doc_date, h.employee_name, h.department, h.items_count, ackText(h.ack_at, h.paper_signed_on), h.paper_signed_on, h.paper_by_name, h.paper_uploaded_at, h.created_by_name]; }));
        } else if (p.what === 'custody') {
            csv('custody-' + today() + '.csv', ['رقم سند التسليم', 'كود الموظف', 'الموظف', 'القسم', 'كود الأصل', 'الصنف'].concat(specHeads, ['القيمة', 'تاريخ التسليم', 'الحالة عند التسليم', 'توقيع الموظف', 'تاريخ المرتجع', 'الحالة عند المرتجع', 'رقم سند المرتجع', 'حالة العهدة الحالية']),
                specFilter(custodyRows(p), p).map(function (r) { return [r.out_doc_no, r.employee_code, r.employee_name, r.department, r.code, r.item_name].concat(specCells(r), [r.value, r.assigned_at, r.condition_out, ackText(r.out_ack_at, r.out_paper_on), r.returned_at, r.condition_in, r.in_doc_no, r.item_status]); }));
        } else if (p.what === 'items') {
            csv('items-' + today() + '.csv', ['كود الأصل', 'الصنف'].concat(specHeads, ['تاريخ الشراء', 'القيمة', 'العمر الافتراضي (شهور)', 'نهاية العمر الافتراضي', 'حالة العمر الافتراضي', 'الحالة الفنية', 'الحالة', 'العهدة', 'تاريخ التسليم', 'سند التسليم', 'المكان', 'ملاحظات']),
                specFilter(itemRows(p), p).map(function (r) { return [r.code, r.name].concat(specCells(r), [r.purchase_date, r.value, r.life_months, r.life_end, { ok: 'سليم', soon: 'قارب على الانتهاء', expired: 'انتهى', none: '' }[r.life_state], r.item_condition, r.status, r.holder_name ? r.holder_name + (r.holder_department ? ' — ' + r.holder_department : '') : 'لا يوجد (ملكية المؤسسة)', r.assigned_at, r.out_doc_no, r.location, r.notes]); }));
        } else {
            csv('employees-' + today() + '.csv', ['الكود', 'الاسم', 'الرقم القومي', 'القسم', 'الوظيفة', 'الفرع', 'الموبايل', 'البريد', 'الحالة', 'عدد أصناف العهدة', 'قيمة العهدة'],
                employeeRows(p).map(function (r) { return [r.code, r.name, r.national_id, r.department, r.job_title, r.branch, r.phone, r.email, +r.active ? 'نشط' : 'موقوف', r.active_count, r.active_value]; }));
        }
    };

    // ------------------------------------------------------------ الإقرار الورقي الموقّع (نفس scans.php)
    // ملف الـ PDF بيتحفظ في المتصفح (localStorage)، ولو المساحة مش كفاية بيفضل في الذاكرة لحد ما الصفحة تتقفل
    var SCAN_MEM = {}, SCAN_URLS = {};
    function scanKey(id) { return KEY + '-scan-' + id; }
    function putScanFile(id, dataUrl) { try { localStorage.setItem(scanKey(id), dataUrl); } catch (e) { SCAN_MEM[id] = dataUrl; } }
    function getScanFile(id) { var v = null; try { v = localStorage.getItem(scanKey(id)); } catch (e) { } return v || SCAN_MEM[id] || null; }

    function bytesToDataUrl(bytes, mime) {
        var bin = '', CH = 0x8000;
        for (var i = 0; i < bytes.length; i += CH) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
        return 'data:' + mime + ';base64,' + btoa(bin);
    }
    function dataUrlToBytes(u) {
        var bin = atob(u.split(',')[1]), out = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
        return out;
    }

    // PDF بسيط: صفحة A4 لكل صورة JPEG (نفس فكرة scan_build_pdf)
    function jpegsToPdf(pages) {
        var chunks = [], offsets = [], len = 0, n = 2 + pages.length * 3;
        var push = function (x) { if (typeof x === 'string') { var b = new Uint8Array(x.length); for (var i = 0; i < x.length; i++) b[i] = x.charCodeAt(i) & 255; x = b; } chunks.push(x); len += x.length; };
        var obj = function (num, body, stream) {
            offsets[num] = len;
            push(num + ' 0 obj\n' + body + (stream ? '\nstream\n' : '\nendobj\n'));
            if (stream) { push(stream); push('\nendstream\nendobj\n'); }
        };
        push('%PDF-1.4\n%âãÏÓ\n');
        obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
        obj(2, '<< /Type /Pages /Kids [' + pages.map(function (_, i) { return (3 + i * 3) + ' 0 R'; }).join(' ') + '] /Count ' + pages.length + ' >>');
        pages.forEach(function (pg, i) {
            var W = 595, H = 842, m = 20, sc = Math.min((W - 2 * m) / pg.w, (H - 2 * m) / pg.h), dw = pg.w * sc, dh = pg.h * sc;
            var content = 'q ' + dw.toFixed(2) + ' 0 0 ' + dh.toFixed(2) + ' ' + ((W - dw) / 2).toFixed(2) + ' ' + ((H - dh) / 2).toFixed(2) + ' cm /Im0 Do Q';
            obj(3 + i * 3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Im0 ' + (4 + i * 3) + ' 0 R >> >> /Contents ' + (5 + i * 3) + ' 0 R >>');
            obj(4 + i * 3, '<< /Type /XObject /Subtype /Image /Width ' + pg.w + ' /Height ' + pg.h + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + pg.bytes.length + ' >>', pg.bytes);
            obj(5 + i * 3, '<< /Length ' + content.length + ' >>', content);
        });
        var xref = len, x = 'xref\n0 ' + (n + 1) + '\n0000000000 65535 f \n';
        for (var k = 1; k <= n; k++) x += ('0000000000' + offsets[k]).slice(-10) + ' 00000 n \n';
        push(x + 'trailer\n<< /Size ' + (n + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
        var out = new Uint8Array(len), at = 0;
        chunks.forEach(function (c) { out.set(c, at); at += c.length; });
        return out;
    }

    function canvasPage(canvas) {
        var u = canvas.toDataURL('image/jpeg', 0.85);
        return { bytes: dataUrlToBytes(u), w: canvas.width, h: canvas.height };
    }

    function fileToPage(file) {
        var d = $.Deferred(), url = URL.createObjectURL(file), img = new Image();
        img.onload = function () {
            var max = 2000, k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
            var c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
            var x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
            URL.revokeObjectURL(url); d.resolve(canvasPage(c));
        };
        img.onerror = function () { URL.revokeObjectURL(url); d.reject(apiError('الملف "' + file.name + '" صورة تالفة أو غير مدعومة')); };
        img.src = url;
        return d.promise();
    }

    function readBytes(file) {
        var d = $.Deferred(), r = new FileReader();
        r.onload = function () { d.resolve(new Uint8Array(r.result)); };
        r.onerror = function () { d.reject(apiError('تعذر قراءة الملف "' + file.name + '"')); };
        r.readAsArrayBuffer(file);
        return d.promise();
    }

    function apiError(msg, code) { var e = new Error(msg); e.code = code || 400; return e; }

    // صفحة إقرار تجريبية "مصوّرة" للبيانات التجريبية
    function samplePdf(h) {
        var c = document.createElement('canvas'); c.width = 900; c.height = 1270;
        var x = c.getContext('2d'), e = byId('employees', h.employee_id);
        x.fillStyle = '#fbfaf6'; x.fillRect(0, 0, c.width, c.height);
        x.fillStyle = '#222'; x.direction = 'rtl'; x.textAlign = 'right';
        x.font = 'bold 40px Tahoma, Arial'; x.fillText('سند تسليم عهدة ' + h.doc_no, 840, 110);
        x.font = '28px Tahoma, Arial';
        x.fillText('الموظف: ' + e.name, 840, 190); x.fillText('التاريخ: ' + h.doc_date, 840, 240);
        handoverItems(h).forEach(function (it, i) { x.fillText((i + 1) + '- ' + it.name + '  (' + it.code + ')', 840, 320 + i * 50); });
        x.font = '24px Tahoma, Arial'; x.fillStyle = '#555';
        x.fillText('أقر أنا الموقع أدناه بأنني استلمت العهدة الموضحة بهذا السند...', 840, 560);
        x.fillText('توقيع المستلم:', 840, 760);
        x.strokeStyle = '#1a3d8f'; x.lineWidth = 4; x.beginPath(); x.moveTo(560, 790);
        for (var i = 0; i < 24; i++) x.lineTo(560 - i * 14, 780 + Math.sin(i * 0.9) * 30);
        x.stroke();
        x.fillStyle = '#999'; x.font = '20px Tahoma, Arial'; x.fillText('(نسخة تجريبية — صورة إقرار ورقي بعد الـ Scan)', 840, 1200);
        return bytesToDataUrl(jpegsToPdf([canvasPage(c)]), 'application/pdf');
    }

    function snapshotOf(h) {
        var v = handoverView(h.id);
        return { doc_no: v.doc_no, type: v.type, doc_date: v.doc_date, created_by: v.created_by_name, notes: v.notes,
            employee: { id: v.employee_id, name: v.employee_name, code: v.employee_code, department: v.department, job_title: v.job_title },
            electronic_ack: v.ack_at ? { at: v.ack_at, name: v.ack_name } : null,
            items: v.items.map(function (it) { return { code: it.code, type: it.type_label, name: it.name, serial_no: it.serial_no, specs: it.specs_text, accessories: it.accessories_text, value: it.value, condition: v.type === 'out' ? it.condition_out : it.condition_in }; }) };
    }

    function storeScan(hid, meta, pdfDataUrl) {
        var h = byId('handovers', hid), cur = h.paper_scan_id ? byId('scans', h.paper_scan_id) : null;
        var id = nextId('scans'), at = now();
        DB.scans.push($.extend({ id: id, handover_id: hid, employee_id: h.employee_id, version: cur ? cur.version + 1 : 1, reason: null, replaced_by: null, replaced_at: null,
            pdf_size: Math.round((pdfDataUrl.length - pdfDataUrl.indexOf(',') - 1) * 3 / 4), snapshot: snapshotOf(h), uploaded_by: (DB.sess || {}).uid || 1, uploaded_at: at }, meta));
        if (cur) { cur.replaced_by = id; cur.replaced_at = at; }
        h.paper_scan_id = id; h.paper_signed_on = meta.signed_on;
        // حالة العهدة: أصناف سند التسليم اللي لسه مع الموظف بتتحول من "جاري التوقيع" لـ "في الخدمة" أوتوماتيك
        if (h.type === 'out') DB.custody.forEach(function (c) { var it = byId('items', c.item_id); if (c.out_handover_id === hid && !c.in_handover_id && it.status === ST_SIGN) it.status = ST_SERVICE; });
        else DB.custody.forEach(function (c) { if (c.in_handover_id === hid && pendingReturn(c)) byId('items', c.item_id).status = MANUAL.indexOf(c.return_status) >= 0 ? c.return_status : ST_STORE; });
        putScanFile(id, pdfDataUrl);
        log(cur ? 'تصحيح الإقرار الموقّع' : 'رفع الإقرار الموقّع', 'handover', hid, h.doc_no + ' — الإصدار ' + (cur ? cur.version + 1 : 1) + ' — توقيع ' + meta.signed_on + (meta.reason ? ' — السبب: ' + meta.reason : ''));
        return id;
    }

    A['handovers.paper_upload'] = function (p) {
        var h = byId('handovers', p.handover_id); if (!h) fail('السند غير موجود', 404);
        var cur = h.paper_scan_id ? byId('scans', h.paper_scan_id) : null, replace = +p.replace === 1, reason = str(p.reason, 500);
        if (cur && !replace) fail('يوجد على السند إقرار موقّع بالفعل. استخدم "تصحيح / استبدال المرفق"', 409);
        if (cur && !reason) fail('اكتب سبب تصحيح أو استبدال الإقرار');
        if (cur && +cur.id !== +p.current_scan_id) fail('غيّر مستخدم آخر الإقرار. افتح السند من جديد', 409);
        var signedOn = str(p.signed_on, 10);
        if (!signedOn) fail('حدد تاريخ التوقيع الورقي');
        if (signedOn < h.doc_date || signedOn > today()) fail('يجب أن يكون تاريخ التوقيع من تاريخ السند (' + h.doc_date + ') حتى اليوم');
        if (!p.confirm) fail('أكّد أن الملف يخص هذا السند ويحتوي على توقيع الموظف');
        var files = p._files || [], total = 0, MB = 1048576;
        if (!files.length) fail('اختر ملف الإقرار الموقّع (PDF أو صور)');
        var kinds = files.map(function (f) {
            var n = (f.name || '').toLowerCase();
            if (!f.size) fail('الملف "' + f.name + '" فارغ');
            if (f.size > SCAN_LIMITS.file_mb * MB) fail('الملف "' + f.name + '" أكبر من الحد المسموح (' + SCAN_LIMITS.file_mb + ' م.ب)');
            total += f.size;
            if (f.type === 'application/pdf' || /\.pdf$/.test(n)) return 'pdf';
            if (/^image\/(jpeg|png)$/.test(f.type) || /\.(jpe?g|png)$/.test(n)) return 'img';
            fail('الملف "' + f.name + '" ليس PDF أو صورة JPG/PNG');
        });
        if (files.length > SCAN_LIMITS.files) fail('أقصى عدد للصور ' + SCAN_LIMITS.files + ' صورة');
        if (total > SCAN_LIMITS.total_mb * MB) fail('إجمالي حجم الملفات أكبر من ' + SCAN_LIMITS.total_mb + ' م.ب');
        if (kinds.indexOf('pdf') >= 0 && files.length > 1) fail('ارفع ملف PDF واحدًا يحتوي على كل الصفحات، أو صورًا فقط. لا يمكن الجمع بين PDF وصور');
        var isPdf = kinds[0] === 'pdf';
        var build = isPdf ? readBytes(files[0]).then(function (b) {
            var head = String.fromCharCode.apply(null, b.subarray(0, 5));
            if (head !== '%PDF-') return $.Deferred().reject(apiError('الملف "' + files[0].name + '" ليس ملف PDF سليمًا')).promise();
            var txt = String.fromCharCode.apply(null, b.subarray(0, Math.min(b.length, 4000000)));
            return { bytes: b, pages: (txt.match(/\/Type\s*\/Page(?!s)/g) || []).length || null };
        }) : $.when.apply($, files.map(fileToPage)).then(function () {
            var pages = Array.prototype.slice.call(arguments);
            return { bytes: jpegsToPdf(pages), pages: pages.length };
        });
        return build.then(function (pdf) {
            load();
            storeScan(+p.handover_id, { signed_on: signedOn, notes: str(p.notes, 1000), reason: cur ? reason : null, source: isPdf ? 'pdf' : 'images', pages: pdf.pages,
                originals: files.map(function (f) { return { name: f.name, mime: f.type || (isPdf ? 'application/pdf' : 'image/jpeg'), size: f.size }; }) },
                bytesToDataUrl(pdf.bytes, 'application/pdf'));
            return handoverView(+p.handover_id);
        });
    };

    // ------------------------------------------------------------ إعدادات الأصناف (نفس types.php)
    var TYPE_ICONS = ['fa-laptop', 'fa-desktop', 'fa-tablet', 'fa-mobile', 'fa-print', 'fa-television', 'fa-hdd-o', 'fa-keyboard-o', 'fa-headphones',
        'fa-camera', 'fa-video-camera', 'fa-microphone', 'fa-plug', 'fa-signal', 'fa-wifi', 'fa-credit-card', 'fa-car', 'fa-wrench', 'fa-key',
        'fa-briefcase', 'fa-archive', 'fa-cube', 'fa-cubes', 'fa-book', 'fa-medkit', 'fa-tags'];
    var TYPE_COLORS = ['#0093e9', '#31c860', '#ff6a00', '#7b5ea7', '#f96a74', '#13a8a8', '#c99a06', '#5a6b7b'];
    var TYPE_GROUPS = ['أجهزة', 'أثاث', 'أدوات ومعدات', 'اتصالات', 'أخرى'];
    var FIELD_KINDS = { text: 'نص', suggest: 'نص مع اقتراحات', list: 'اختيار من قائمة', checks: 'اختيار متعدد', number: 'رقم', date: 'تاريخ' };
    function fieldKind(f) {
        if (f.input === 'item_ref') return 'ref';
        if (['checks', 'number', 'date'].indexOf(f.input) >= 0) return f.input;
        if (f.options && f.options.length) return 'list';
        return f.suggest && f.suggest.length ? 'suggest' : 'text';
    }
    function ttext(v, max) { return String(v === undefined || v === null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max || 60); }
    function randHex(n) { var s = ''; while (s.length < n) s += Math.floor(Math.random() * 16).toString(16); return s; }

    A['types.list'] = function () {
        var counts = {}; DB.items.forEach(function (i) { counts[i.type] = (counts[i.type] || 0) + 1; });
        return { icons: TYPE_ICONS, colors: TYPE_COLORS, groups: TYPE_GROUPS, kinds: FIELD_KINDS, types: DB.types.map(function (t) {
            var d = t.def;
            return { key: t.key, label: d.label, plural: d.plural || d.label, group: d.group || 'أخرى', icon: d.icon || 'fa-cube', color: d.color || '#5a6b7b', prefix: d.prefix,
                active: d.active !== false, items_count: counts[t.key] || 0, life_months: +d.life_months || null, fields: d.fields.map(function (f) {
                    return { key: f.key, label: f.label, kind: fieldKind(f), options: (f.options || f.suggest || []).slice(), required: !!f.required, ltr: !!f.ltr,
                        in_name: (d.name || []).indexOf(f.key) >= 0, in_summary: (d.summary || []).indexOf(f.key) >= 0, in_columns: (d.columns || []).indexOf(f.key) >= 0, in_filters: (d.filters || []).indexOf(f.key) >= 0,
                        has_rule: !!f.pattern, system: f.key === 'serial_no' };
                }) };
        }) };
    };

    function buildTypeDef(inp, old, key) {
        var label = ttext(inp.label); if (!label) fail('اكتب اسم الصنف');
        var plural = ttext(inp.plural) || label, group = ttext(inp.group) || 'أخرى', prefix = String(inp.prefix || '').trim().toUpperCase();
        if (!/^[A-Z]{2,5}$/.test(prefix)) fail('بادئة الكود من 2 إلى 5 أحرف إنجليزية، مثل LT أو PRN');
        DB.types.forEach(function (t) {
            if (t.key === key) return;
            if (t.def.label.toLowerCase() === label.toLowerCase()) fail('يوجد صنف آخر اسمه «' + label + '»');
            if (t.def.prefix === prefix) fail('بادئة الكود ' + prefix + ' مستخدمة للصنف «' + t.def.label + '»');
        });
        var oldF = {}; ((old && old.fields) || []).forEach(function (f) { oldF[f.key] = f; });
        var rows = (inp.fields || []).filter(function (r) { return r && typeof r === 'object'; });
        if (!rows.length) fail('يجب أن يحتوي الصنف على حقل واحد على الأقل');
        if (rows.length > 40) fail('أقصى عدد للحقول 40 حقل');
        var fields = [], name = [], summary = [], columns = [], filters = [], labels = {}, hasSerial = false;
        rows.forEach(function (r, i) {
            var fk = String(r.key || ''), prev = oldF[fk] || null;
            if (fk && !prev && fk !== 'serial_no') fail('حقل غير معروف، افتح الإعدادات من جديد');
            if (!fk) { do { fk = 'f_' + randHex(6); } while (oldF[fk]); }
            var fl = ttext(r.label, 80); if (!fl) fail('اكتب اسم الحقل رقم ' + (i + 1));
            if (labels[fl]) fail('اسم الحقل «' + fl + '» متكرر'); labels[fl] = 1;
            var kind = String(r.kind || 'text');
            if (prev && fieldKind(prev) === 'ref') kind = 'ref';
            else if (fk === 'serial_no') { kind = 'text'; hasSerial = true; }
            else if (!FIELD_KINDS[kind]) fail('نوع الحقل «' + fl + '» غير صحيح');
            var f = $.extend({}, prev || {}); f.key = fk; f.label = fl; delete f.input; delete f.options; delete f.suggest;
            var opts = (r.options || []).map(function (o) { return ttext(o, 100); }).filter(function (o, j, a) { return o && a.indexOf(o) === j; });
            if (opts.length > 200) fail('أقصى عدد للاختيارات في الحقل «' + fl + '» 200 اختيار');
            if (kind === 'ref') { f.input = 'item_ref'; f.ref_type = prev.ref_type; f.column = prev.column; }
            else if (kind === 'list' || kind === 'checks') { if (!opts.length) fail('اكتب الاختيارات للحقل «' + fl + '» (كل اختيار في سطر)'); f.options = opts; if (kind === 'checks') f.input = 'checks'; }
            else if (kind === 'suggest') { if (opts.length) f.suggest = opts; }
            else if (kind === 'number' || kind === 'date') f.input = kind;
            if (kind !== 'text' && kind !== 'suggest') { delete f.pattern; delete f.pattern_msg; delete f.placeholder; }
            if (+r.required) f.required = true; else delete f.required;
            if (+r.ltr) f.ltr = true; else delete f.ltr;
            fields.push(f);
            if (+r.in_name && kind !== 'checks') name.push(fk);
            if (+r.in_summary) summary.push(fk);
            if (+r.in_columns) columns.push(fk);
            if (+r.in_filters) filters.push(fk);
        });
        if (!hasSerial) fail('حقل الرقم التسلسلي أساسي ولا يمكن إزالته (يمكنك تغيير اسمه أو جعله غير مطلوب)');
        var def = $.extend({}, old || {}, { label: label, plural: plural, group: group, color: TYPE_COLORS.indexOf(inp.color) >= 0 ? inp.color : TYPE_COLORS[0],
            icon: TYPE_ICONS.indexOf(inp.icon) >= 0 ? inp.icon : 'fa-cube', prefix: prefix, name: name, fields: fields, summary: summary, columns: columns.length ? columns : ['serial_no'], filters: filters });
        if (+inp.active) delete def.active; else def.active = false;
        var life = parseInt(inp.life_months || 0, 10) || 0;
        if (life < 0 || life > 600) fail('العمر الافتراضي من شهر إلى 50 سنة');
        if (life) def.life_months = life; else delete def.life_months;
        return def;
    }

    A['types.save'] = function (p) {
        var key = String(p.key || ''), row = key ? DB.types.filter(function (t) { return t.key === key; })[0] : null;
        if (key && !row) fail('الصنف غير موجود، افتح الإعدادات من جديد', 404);
        var def = buildTypeDef(p.def || {}, row ? row.def : null, key);
        if (row) { row.def = def; log('تعديل إعدادات صنف', 'type', null, def.label + ' (' + def.fields.length + ' حقل)' + (def.active === false ? ' — متوقف' : '')); }
        else {
            do { key = 't_' + randHex(8); } while (TYPES[key]);
            DB.types.push({ key: key, def: def }); log('إضافة صنف جديد', 'type', null, def.label + ' — ' + def.group + ' (' + def.fields.length + ' حقل)');
        }
        rebuildTypes();
        return { key: key };
    };
    A['types.delete'] = function (p) {
        var row = DB.types.filter(function (t) { return t.key === p.key; })[0]; if (!row) fail('الصنف غير موجود', 404);
        var n = DB.items.filter(function (i) { return i.type === p.key; }).length;
        if (n) fail('لا يمكن حذف «' + row.def.label + '» لأن عليه ' + n + ' صنف مسجل. يمكنك إيقافه بدلًا من الحذف');
        DB.types.forEach(function (t) { t.def.fields.forEach(function (f) { if (f.ref_type === p.key && t.key !== p.key) fail('«' + t.def.label + '» يحتوي على حقل مرتبط بهذا الصنف، ولا يمكن حذفه'); }); });
        if (DB.types.length <= 1) fail('يجب أن يبقى صنف واحد على الأقل');
        DB.types = DB.types.filter(function (t) { return t.key !== p.key; }); rebuildTypes(); log('حذف صنف', 'type', null, row.def.label);
        return { ok: true };
    };
    A['types.reorder'] = function (p) {
        var keys = p.keys || [];
        if (keys.length !== DB.types.length || DB.types.some(function (t) { return keys.indexOf(t.key) < 0; })) fail('ترتيب غير صحيح، افتح الإعدادات من جديد');
        DB.types.sort(function (a, b) { return keys.indexOf(a.key) - keys.indexOf(b.key); }); rebuildTypes();
        return { ok: true };
    };

    // ------------------------------------------------------------ "عهدتي" وطلبات الصيانة (نفس portal.php)
    function portalEmployee() {
        var u = sessUser(), e = u.employee_id ? byId('employees', u.employee_id) : null;
        if (!e) fail('حسابك غير مرتبط ببيانات موظف. تواصل مع مسؤول العهد', 403);
        if (!+e.active) fail('بيانات الموظف الخاصة بك موقوفة. تواصل مع مسؤول العهد', 403);
        return e;
    }
    var MAINT_OPEN = ['manager', 'committee', 'new', 'in_progress'];
    function maintRows(filter) {
        var order = { manager: 0, committee: 0, 'new': 1, in_progress: 2 }, u = sessUser();
        // كل إجراء محتاج صلاحيته + صلاحية الصفحة اللي بيتعمل منها (نفس maint_rows)
        var team = hrCan('pg_req_team'), decide = finCanDecide() && hrCan('pg_req_committee'), exec = hrCan('pg_req_exec') && hrCan('exec_maint'), minePage = hrCan('pg_req_mine') || hrCan('pg_mycustody');
        return DB.maint.filter(filter).sort(function (a, b) { return ((order[a.status] !== undefined ? order[a.status] : 3) - (order[b.status] !== undefined ? order[b.status] : 3)) || b.id - a.id; }).map(function (m) {
            var e = byId('employees', m.employee_id);
            var open = MAINT_OPEN.indexOf(m.status) >= 0, mgrs = prManagersOf(m.employee_id);
            var days = Math.max(0, Math.round((Date.parse((open || !m.closed_at ? today() : m.closed_at.slice(0, 10))) - Date.parse(m.created_at.slice(0, 10))) / 864e5));
            var exp = null;
            if (m.expected_days) { var d0 = new Date(Date.parse((m.started_at || m.created_at).slice(0, 10)) + m.expected_days * 864e5); exp = d0.toISOString().slice(0, 10); }
            return decorate($.extend({}, m, itemFields(byId('items', m.item_id)), { item_name: byId('items', m.item_id).name, employee_name: e.name, employee_code: e.code, department: e.department,
                handled_by_name: userName(m.handled_by), status_label: MAINT_STATUSES[m.status], days: days, is_open: open, expected_end: exp, late: !!(open && exp && today() > exp),
                manager_user_name: userName(m.manager_user_id), committee_user_name: userName(m.committee_user_id), assigned_name: userName(m.assigned_to), rejected_by_name: userName(m.rejected_by),
                managers: mgrs.map(function (id) { return (byId('employees', id) || {}).name || ''; }),
                can_approve: m.status === 'manager' && team && ((hrCan('fin_approve') && !!u.employee_id && mgrs.indexOf(u.employee_id) >= 0) || hrCan('req_admin')),
                can_decide: m.status === 'committee' && decide,
                can_execute: (m.status === 'new' || m.status === 'in_progress') && exec && ((m.assigned_to === u.id && hrCan('fin_execute')) || hrCan('maint_handle') || hrCan('req_admin')),
                can_cancel: reqCanCancel(m) && minePage && m.requested_by === u.id && hrCan('pr_cancel'),
                approval_blocked: m.status === 'manager' && reqManagerBlocked(m.employee_id) }));
        });
    }
    A['my.custody'] = function () {
        var e = portalEmployee();
        var items = DB.custody.filter(function (c) { return c.employee_id === e.id && !c.in_handover_id; }).reverse().map(function (c) {
            var ho = byId('handovers', c.out_handover_id);
            return decorate($.extend({}, c, itemFields(byId('items', c.item_id)), { item_name: byId('items', c.item_id).name, out_doc_no: ho.doc_no, out_ack_at: ho.ack_at, out_paper_on: ho.paper_signed_on,
                open_requests: DB.maint.filter(function (m) { return m.custody_id === c.id && MAINT_OPEN.indexOf(m.status) >= 0; }).length }));
        });
        return { employee: { name: e.name, code: e.code, department: e.department, job_title: e.job_title }, items: items,
            requests: maintRows(function (m) { return m.employee_id === e.id; }) };
    };
    A['my.maintenance_add'] = function (p) {
        var e = portalEmployee(), c = byId('custody', p.custody_id);
        if (!c || c.employee_id !== e.id || c.in_handover_id) fail('هذا الجهاز ليس في عهدتك حاليًا، حدّث الصفحة');
        if (byId('items', c.item_id).status === ST_SIGN) fail('هذا الجهاز ما زال بانتظار توقيعك على إقرار الاستلام الورقي. بعد أن يرفع مسؤول العهد الإقرار الموقّع يمكنك طلب الصيانة');
        var problem = String(p.problem || '').trim().slice(0, 1000);
        if (problem.length < 5) fail('اكتب المشكلة بالتفصيل (5 أحرف على الأقل)');
        if (DB.maint.some(function (m) { return m.custody_id === c.id && MAINT_OPEN.indexOf(m.status) >= 0; })) fail('يوجد طلب صيانة مفتوح لهذا الجهاز بالفعل، تابعه من تبويب «طلبات الصيانة»');
        var id = nextId('maint'), mst = reqFirstStatus(e.id);
        DB.maint.push({ id: id, item_id: c.item_id, employee_id: e.id, custody_id: c.id, requested_by: sessUser().id, problem: problem, category: str(p.category, 100) || null, status: mst, response: '', fault: null, expected_days: null, started_at: null, handled_by: null, created_at: now(), updated_at: null, closed_at: null });
        log('طلب صيانة', 'maintenance', id, byId('items', c.item_id).code + ' — ' + e.name + ' — ' + MAINT_STATUSES[mst]);
        return A['my.custody']();
    };
    // نفس maint_list: «التنفيذ» تبويب الصيانة (فريق الـ IT الكل، والمنفّذ المسند إليه)
    A['maint.list'] = function (p) {
        if (!hrCan('exec_maint')) fail('ليست لديك صلاحية لهذا الإجراء', 403);
        var st = str(p.status, 16), all = hrCan('maint_all') || hrCan('req_admin'), me = sessUser().id;
        return maintRows(function (m) {
            if (m.status === 'manager' || m.status === 'committee' || m.status === 'cancelled') return false;
            if (!all && m.assigned_to !== me) return false;
            if (st === 'open' && !(m.status === 'new' || m.status === 'in_progress')) return false;
            if (st === 'closed' && !(m.status === 'done' || m.status === 'rejected')) return false;
            if (MAINT_STATUSES[st] && m.status !== st) return false;
            var e = byId('employees', m.employee_id), it = byId('items', m.item_id);
            if (p.category && m.category !== p.category) return false;
            return likeOk(p, 'emp', [e.name, e.code]) && likeOk(p, 'code', [it.code]) && likeOk(p, 'serial', [it.serial_no]) && reqEmpOk(p, m.employee_id) && reqDateOk(p, m.created_at);
        }).filter(function (r) { return p.late !== '1' || r.late; }).map(function (r) { r.purchases = prByMaint(r.id); return r; });
    };
    // نفس maint_update في portal.php: diagnose / finish / reject
    A['maint.update'] = function (p) {
        var m = byId('maint', p.id);
        if (!hrCan('pg_req_exec') || !hrCan('exec_maint') || ((!m || m.assigned_to !== sessUser().id || !hrCan('fin_execute')) && !hrCan('maint_handle'))) fail('ليست لديك صلاحية لهذا الإجراء', 403);
        if (!m) fail('الطلب غير موجود', 404);
        if (!(m.status === 'new' || m.status === 'in_progress')) fail('أُغلق هذا الطلب بالفعل');
        var resp = String(p.response || '').trim().slice(0, 1000), code = byId('items', m.item_id).code;
        var row = { handled_by: sessUser().id, updated_at: now(), response: resp || m.response };
        // حالة العهدة: "جاري الصيانة" لما الـ IT يبدأ، وترجع "في الخدمة" لما الطلب يتقفل
        var mc = byId('custody', m.custody_id), active = mc && !mc.in_handover_id, mit = byId('items', m.item_id);
        var back = function () { if (active && mit.status === ST_MAINT) mit.status = ST_SERVICE; };
        if (p.op === 'diagnose') {
            var fault = String(p.fault || '').trim().slice(0, 1000), days = +p.expected_days;
            if (fault.length < 3) fail('اكتب العطل');
            if (!days || days < 1 || days > 365) fail('مدة الصيانة المتوقعة من 1 إلى 365 يومًا');
            if (!active) fail('أُرجع هذا الجهاز من الموظف، ولا يمكن بدء صيانته من هذا الطلب. ارفض الطلب');
            $.extend(m, row, { fault: fault, expected_days: days, status: 'in_progress', started_at: m.started_at || now() });
            if (mit.status === ST_SERVICE) mit.status = ST_MAINT;
            log('تحديد عطل الصيانة', 'maintenance', m.id, code + ' — ' + fault + ' — ' + days + ' يوم');
        } else if (p.op === 'finish') {
            if (!m.fault) fail('حدد العطل أولًا قبل إنهاء الصيانة');
            $.extend(m, row, { status: 'done', closed_at: now(), started_at: m.started_at || now() }); back();
            log('إنهاء الصيانة', 'maintenance', m.id, code);
        } else if (p.op === 'reject') {
            if (!resp) fail('اكتب سبب رفض الطلب ليصل إلى الموظف');
            $.extend(m, row, { status: 'rejected', closed_at: now() }); back();
            log('رفض طلب صيانة', 'maintenance', m.id, code + ' — ' + resp);
        } else fail('إجراء غير معروف');
        return { ok: true };
    };

    // نفس maint_review_list / maint_review في portal.php
    // نفس req_view في purchase.php: صفحة القائمة وصلاحيتها
    function reqView(p) { var v = str(p.view, 16); if (!REQ_VIEWS[v]) fail('صفحة غير معروفة'); if (!hrCan(REQ_VIEWS[v])) fail('ليست لديك صلاحية لهذا الإجراء', 403); return v; }
    function reqReachedCommittee(r) { return r.status === 'committee' || !!r.committee_at || r.rejected_stage === 'committee'; }
    A['maint.review_list'] = function (p) {
        var u = sessUser(), view = reqView(p), ids = prScopeIds(), st = str(p.status, 16);
        if (view === 'exec') fail('تبويب الصيانة في «التنفيذ» من قائمة التنفيذ');
        var rows = maintRows(function (m) {
            if (view === 'mine' && m.requested_by !== u.id && !(u.employee_id && m.employee_id === u.employee_id)) return false;
            if (view === 'team' && ((ids !== null && ids.indexOf(m.employee_id) < 0) || (m.requested_by === u.id && !hrCan('req_admin')))) return false;
            if (view === 'committee' && !reqReachedCommittee(m)) return false;
            if (st === 'pending' && ['manager', 'committee'].indexOf(m.status) < 0) return false;
            if (st === 'open' && MAINT_OPEN.indexOf(m.status) < 0) return false;
            if (st === 'work' && ['new', 'in_progress'].indexOf(m.status) < 0) return false;
            if (['manager', 'committee', 'new', 'in_progress', 'done', 'rejected', 'cancelled'].indexOf(st) >= 0 && m.status !== st) return false;
            if (p.category && m.category !== p.category) return false;
            var e = byId('employees', m.employee_id), it = byId('items', m.item_id);
            if (+p.assigned_to && m.assigned_to !== +p.assigned_to) return false;
            return likeOk(p, 'emp', [e.name, e.code]) && likeOk(p, 'code', [it.code]) && reqEmpOk(p, m.employee_id) && reqDateOk(p, m.created_at);
        });
        if (p.mine === 'appr') rows = rows.filter(function (r) { return r.can_approve || r.can_decide || (r.can_execute && (r.assigned_to === u.id || hrCan('req_admin'))); });
        return rows;
    };
    A['maint.review'] = function (p) {
        var m = byId('maint', p.id); if (!m) fail('الطلب غير موجود', 404);
        var r = maintRows(function (x) { return x.id === m.id; })[0], u = sessUser(), op = str(p.op, 16), note = String(p.note || '').trim().slice(0, 1000), msg;
        var mc = byId('custody', m.custody_id), active = mc && !mc.in_handover_id, mit = byId('items', m.item_id);
        if (op === 'approve') {
            if (!r.can_approve) fail('لا يمكنك الموافقة على هذا الطلب');
            $.extend(m, { status: 'committee', manager_user_id: u.id, manager_at: now(), manager_note: note }); msg = 'موافقة المدير على طلب صيانة';
        } else if (op === 'decide' && p.decision === 'approve') {
            if (!r.can_decide) fail('لا يمكنك اتخاذ قرار اللجنة في هذا الطلب');
            if (!active) fail('أُرجع هذا الجهاز من الموظف، ارفض الطلب');
            var a = finReadAssignee(p);
            $.extend(m, { status: 'new', committee_user_id: u.id, committee_at: now(), committee_note: note, assigned_to: a }); msg = 'موافقة اللجنة على طلب صيانة وإسناده إلى ' + userName(a);
        } else if (op === 'reject' || op === 'decide') {
            if (!r.can_approve && !r.can_decide) fail('لا يمكنك رفض هذا الطلب');
            if (note.length < 3) fail('اكتب سبب الرفض');
            if (r.can_decide) $.extend(m, { committee_user_id: u.id, committee_at: now(), committee_note: note });
            $.extend(m, { status: 'rejected', response: note, rejected_by: u.id, rejected_stage: m.status, closed_at: now() }); msg = 'رفض طلب صيانة';
        } else if (op === 'cancel') {
            if (!r.can_cancel) fail(reqCanCancel(m) ? 'لا يمكنك إلغاء هذا الطلب: الإلغاء لصاحب الطلب ممن لديه صلاحية «إلغاء طلبه قبل موافقة المدير»' : 'لا يمكن إلغاء الطلب بعد موافقة المدير أو قرار اللجنة');
            $.extend(m, { status: 'cancelled', closed_at: now() }, note ? { response: note } : {}); msg = 'إلغاء طلب صيانة';
        } else if (op === 'done') {
            if (!r.can_execute) fail('لا يمكنك تنفيذ هذا الطلب');
            $.extend(m, { status: 'done', handled_by: u.id, response: note || m.response, closed_at: now(), started_at: m.started_at || now() });
            if (active && mit.status === ST_MAINT) mit.status = ST_SERVICE;
            msg = 'تنفيذ طلب صيانة';
        } else fail('إجراء غير معروف');
        m.updated_at = now();
        log(msg, 'maintenance', m.id, mit.code + ' — ' + r.employee_name + (note ? ' — ' + note : ''));
        return { ok: true, status: m.status };
    };


    // ------------------------------------------------------------ نظام الـ HR (نفس hr.php)
    var HR_OFFBOARD = { account: 'إغلاق حساب «عهدتي» وحسابات العمل (البريد الإلكتروني، النظام)', handover: 'تسليم العمل والملفات للمدير المباشر', settlement: 'التسوية المالية: آخر مرتب ورصيد الإجازات' };
    var HR_REASONS = ['استقالة', 'انتهاء العقد', 'إنهاء تعاقد من الجمعية', 'أخرى'];
    // أسباب إنهاء الخدمة: بتتعدّل من إعدادات الـ HR (نفس hr_leave_reasons)
    function hrReasons() { return DB.hr_reasons && DB.hr_reasons.length ? DB.hr_reasons : HR_REASONS; }
    function hrCan(p) { var u = sessUser(); if (!HR_MONEY && HR_MONEY_PERMS.indexOf(p) >= 0) return false; return !!u && userPerms(u).indexOf(p) >= 0; }
    // نفس guard_user في lib.php: مايلمسش حساب عنده صلاحيات أكتر منه
    function guardUser(t) { var mine = userPerms(sessUser()); if (userPerms(t).some(function (k) { return mine.indexOf(k) < 0; })) fail('لا يمكنك التعامل مع مستخدم لديه صلاحيات ليست لديك', 403); }
    // نطاق المدير (نفس team_dept_ids و team_employee_ids في hr.php): null = يشوف الكل
    function teamDeptIds() { return hrCan('hr_all') ? null : managerDeptIds(); }
    function managerDeptIds() {
        var u = sessUser(), e = u && u.employee_id ? byId('employees', u.employee_id) : null;
        return e && +e.is_manager && e.dept_id && +e.active ? hrSubtree(e.dept_id) : [];
    }
    // scope: assets = «مشاهدة كل الأصول»، hr = «مشاهدة كل الموظفين»
    function teamEmployeeIds(scope) {
        var u = sessUser();
        if (hrCan(scope === 'hr' ? 'hr_all' : 'assets_all')) return null;
        var ids = u.employee_id ? [u.employee_id] : [], d = managerDeptIds();
        DB.employees.forEach(function (e) { if (d.indexOf(e.dept_id) >= 0 && ids.indexOf(e.id) < 0) ids.push(e.id); });
        return ids;
    }
    function needTeam(empId, scope) { var t = teamEmployeeIds(scope); if (t && t.indexOf(+empId) < 0) fail('ليست لديك صلاحية لهذا الإجراء', 403); }
    function hrDeptRow(id) { return DB.depts.filter(function (d) { return d.id === id; })[0]; }
    function hrSubtree(id) { return [id].concat(DB.depts.filter(function (d) { return d.parent_id === id; }).reduce(function (a, k) { return a.concat(hrSubtree(k.id)); }, [])); }
    function hrSyncNames() { DB.employees.forEach(function (e) { var d = e.dept_id && hrDeptRow(e.dept_id); if (d) e.department = d.name; }); }
    function hrCustody() {
        var out = {};
        DB.custody.forEach(function (c) {
            if (c.in_handover_id && !pendingReturn(c)) return;
            var it = byId('items', c.item_id);
            (out[c.employee_id] = out[c.employee_id] || []).push({ custody_id: c.id, employee_id: c.employee_id, out_handover_id: c.out_handover_id, in_handover_id: c.in_handover_id, return_status: c.return_status || null,
                item_id: it.id, code: it.code, name: it.name, type: it.type, status: it.status, pending_return: pendingReturn(c) ? 1 : 0 });
        });
        return out;
    }
    function hrRow(e, cust) {
        var row = { id: e.id, code: e.code, name: e.name, title: e.job_title || '', dept_id: e.dept_id || null, is_manager: e.is_manager ? 1 : 0, is_team_lead: +e.is_team_lead ? 1 : 0, team_lead_id: e.team_lead_id || null, hire_date: e.hire_date, hr_status: e.hr_status, active: e.active,
            phone: e.phone, national_id: e.national_id, offboard: e.hr_offboard || {}, items: cust[e.id] || [] };
        if (hrCan('hr_salary')) {
            var r = DB.hr_rates, sal = +e.salary || 0, so = e.social_ins != null ? +e.social_ins : Math.round(sal * r.social) / 100, he = e.health_ins != null ? +e.health_ins : Math.round(sal * r.health) / 100;
            $.extend(row, { salary: sal, social: so, health: he, social_custom: e.social_ins != null, health_custom: e.health_ins != null, social_ins: e.social_ins != null ? +e.social_ins : null, health_ins: e.health_ins != null ? +e.health_ins : null, total: Math.round((sal + so + he) * 100) / 100, annual_total: Math.round((sal + so + he) * 12 * 100) / 100 });
        }
        return row;
    }
    // نفس hr_link_alerts في purchase.php
    A['hr.link_alerts'] = function () {
        if (!hrCan('pg_hrorg')) fail('ليست لديك صلاحية لهذا الإجراء', 403);
        var users = DB.users.filter(function (u) { return +u.active; });
        var managers = DB.employees.filter(function (e) { return +e.active && +e.is_manager && e.dept_id; }).map(function (e) {
            var u = users.filter(function (x) { return x.employee_id === e.id; })[0], p = u ? userPerms(u) : [];
            var issue = !u ? 'no_account' : (p.indexOf('fin_approve') < 0 || p.indexOf('pg_req_team') < 0 ? 'no_perm' : null);
            return issue && { id: e.id, name: e.name, code: e.code, dept: (hrDeptRow(e.dept_id) || {}).name, issue: issue, username: u ? u.username : null };
        }).filter(Boolean).sort(function (a, b) { return a.name < b.name ? -1 : 1; });
        var accounts = users.filter(function (u) { return !u.employee_id && userPerms(u).some(function (k) { return ['pr_add', 'ec_add', 'maint_request', 'pg_req_mine'].indexOf(k) >= 0; }); })
            .map(function (u) { return { id: u.id, name: u.name, username: u.username }; });
        var dc = {}, sets = hrRequestManagerSets();
        Object.keys(sets).forEach(function (k) { var s = sets[k]; if (!s.ids.length && s.dept) dc[s.dept] = (dc[s.dept] || 0) + 1; });
        var depts = Object.keys(dc).map(function (id) { return { id: +id, name: (hrDeptRow(+id) || {}).name || '', count: dc[id] }; });
        var stuck = (DB.pr || []).concat(DB.maint).filter(function (r) { return r.status === 'manager' && reqManagerBlocked(r.employee_id); }).length;
        return { managers: managers, accounts: accounts, depts: depts, stuck: stuck };
    };
    A['hr.org'] = function () {
        var cust = hrCustody(), scope = teamDeptIds();
        var depts = DB.depts.filter(function (d) { return !scope || scope.indexOf(d.id) >= 0; }).map(function (d) { return { id: d.id, name: d.name, color: d.color || null, parent_id: scope && scope.indexOf(d.parent_id) < 0 ? null : d.parent_id }; });
        return { depts: depts, colors: DEPT_COLORS, scoped: !!scope,
            positions: (DB.positions || []).filter(function (x) { return !scope || scope.indexOf(x.dept_id) >= 0; }).slice().sort(function (a, b) { return b.is_manager - a.is_manager || a.id - b.id; }),
            warn_days: HR_WARN_DAYS,
            employees: DB.employees.filter(function (e) { return +e.active && (!scope || scope.indexOf(e.dept_id) >= 0); }).map(function (e) { return hrRowFull(e, cust); }).sort(function (a, b) { return b.is_manager - a.is_manager || a.name.localeCompare(b.name, 'ar'); }),
            former: DB.employees.filter(function (e) { return !scope && !+e.active; }).reverse().map(function (e) { return hrRowFull(e, cust); }),
            rates: hrCan('hr_salary') ? $.extend({}, DB.hr_rates) : null, month: today().slice(0, 7), year: +today().slice(0, 4), offboard: HR_OFFBOARD, reasons: hrReasons() };
    };
    A['hr.dept_save'] = function (p) {
        var id = +p.id || 0, name = String(p.name || '').trim().slice(0, 100), old = id ? hrDeptRow(id) : null, parent = +p.parent_id || null;
        if (name.length < 2) fail('اكتب اسم الإدارة (حرفين على الأقل)');
        if (id && !old) fail('الإدارة غير موجودة، حدّث الصفحة', 404);
        if (old && old.parent_id === null) parent = null;
        else {
            if (!parent || !hrDeptRow(parent)) fail('اختر الإدارة التي ستتبعها');
            if (id && hrSubtree(id).indexOf(parent) >= 0) fail('لا يمكن أن تتبع الإدارة نفسها أو قسمًا تحتها');
        }
        if (id) {
            var was = old.name; old.name = name; old.parent_id = parent;
            if (p.color !== undefined) old.color = DEPT_COLORS.indexOf(p.color) >= 0 ? p.color : null;
            if (p.manager_id !== undefined) {
                var mgr = +p.manager_id || 0;
                if (mgr && !DB.employees.some(function (e) { return e.id === mgr && e.dept_id === id && +e.active; })) fail('يجب أن يكون مدير الإدارة من موظفيها');
                DB.employees.forEach(function (e) { if (e.dept_id === id) e.is_manager = e.id === mgr ? 1 : 0; });
            }
            hrSyncNames(); log('تعديل إدارة', 'department', id, name + (was !== name ? ' (كانت: ' + was + ')' : ''));
        } else {
            id = nextId('depts'); DB.depts.push({ id: id, name: name, parent_id: parent }); log('إضافة إدارة', 'department', id, name + ' — تابعة لـ ' + hrDeptRow(parent).name);
        }
        return { id: id };
    };
    A['hr.dept_delete'] = function (p) {
        var d = hrDeptRow(+p.id); if (!d) fail('الإدارة غير موجودة', 404);
        if (d.parent_id === null) fail('لا يمكن حذف أعلى الشجرة');
        if (DB.depts.some(function (x) { return x.parent_id === d.id; })) fail('هذه الإدارة تحتها أقسام. انقلها إلى إدارة أخرى أولًا');
        if (DB.employees.some(function (e) { return e.dept_id === d.id && +e.active; })) fail('هذه الإدارة بها موظفون. سكّنهم في إدارة أخرى أولًا');
        if ((DB.positions || []).some(function (x) { return x.dept_id === d.id; })) fail('هذه الإدارة بها وظائف جاري التعيين عليها. احذفها أو انقلها أولًا');
        DB.employees.forEach(function (e) { if (e.dept_id === d.id) e.dept_id = null; });
        DB.depts = DB.depts.filter(function (x) { return x.id !== d.id; }); log('حذف إدارة', 'department', d.id, d.name);
        return { ok: true };
    };
    A['hr.place'] = function (p) {
        var e = byId('employees', p.employee_id); if (!e) fail('الموظف غير موجود', 404);
        if (!+e.active) fail('هذا الموظف موقوف أو ترك العمل');
        var what = [];
        if (p.dept_id !== undefined) {
            var d = +p.dept_id ? hrDeptRow(+p.dept_id) : null; if (+p.dept_id && !d) fail('الإدارة غير موجودة، حدّث الصفحة');
            if ((e.dept_id || null) !== (d ? d.id : null)) {
                e.is_manager = 0; e.is_team_lead = 0; e.team_lead_id = null;
                DB.employees.forEach(function (x) { if (x.team_lead_id === e.id) x.team_lead_id = null; });
            }
            e.dept_id = d ? d.id : null; if (!d) e.department = ''; what.push('الإدارة: ' + (d ? d.name : 'غير مسكّن'));
        }
        if (p.title !== undefined) { e.job_title = str(p.title); what.push('المسمى: ' + e.job_title); }
        if (p.is_manager !== undefined) {
            var on = +p.is_manager ? 1 : 0;
            if (on && !e.dept_id) fail('سكّن الموظف في إدارة أولًا قبل جعله مديرًا لها');
            e.is_manager = on; what.push(on ? 'مدير الإدارة' : 'ليس مديرًا');
        }
        // التيم ليدر: معلومة للعرض في الشجرة بس
        if (p.is_team_lead !== undefined) {
            if (!hrCan('hr_team_lead')) fail('ليست لديك صلاحية لهذا الإجراء', 403);
            var tlOn = +p.is_team_lead ? 1 : 0;
            if (tlOn && !e.dept_id) fail('سكّن الموظف في إدارة أولًا');
            e.is_team_lead = tlOn;
            if (tlOn) e.team_lead_id = null; else DB.employees.forEach(function (x) { if (x.team_lead_id === e.id) x.team_lead_id = null; });
            what.push(tlOn ? 'تيم ليدر' : 'ليس تيم ليدر');
        }
        if (p.team_lead_id !== undefined) {
            if (!hrCan('hr_team_lead')) fail('ليست لديك صلاحية لهذا الإجراء', 403);
            var tl = +p.team_lead_id || 0, tle = tl ? byId('employees', tl) : null;
            if (tl && (tl === e.id || !tle || !+tle.active || !+tle.is_team_lead || tle.dept_id !== e.dept_id)) fail('اختر التيم ليدر من نفس الإدارة');
            if (tl && +e.is_team_lead) fail('التيم ليدر لا يتبع تيم ليدر آخر');
            e.team_lead_id = tl || null; what.push('التيم ليدر: ' + (tle ? tle.name : 'بدون'));
        }
        ['salary', 'social_ins', 'health_ins'].forEach(function (k) {
            if (p[k] === undefined) return;
            if (!hrCan('hr_salary')) fail('ليست لديك صلاحية لهذا الإجراء', 403);
            var v = p[k];
            if (v === '' || v === null) e[k] = k === 'salary' ? 0 : null;
            else if (isNaN(+v) || +v < 0) fail('اكتب مبلغًا صحيحًا');
            else e[k] = Math.round(+v * 100) / 100;
            if (what.indexOf('تعديل المرتب/التأمينات') < 0) what.push('تعديل المرتب/التأمينات');
        });
        hrSyncNames(); log('تسكين موظف', 'employee', e.id, e.name + ' — ' + what.join('، '));
        return { ok: true };
    };
    A['hr.rates_save'] = function (p) {
        var r = {};
        ['social', 'health'].forEach(function (k) { var v = +p[k]; if (isNaN(v) || v < 0 || v > 100 || p[k] === '') fail('النسبة من 0 إلى 100'); r[k] = Math.round(v * 100) / 100; });
        DB.hr_rates = r; log('تعديل نسب التأمينات', null, null, 'اجتماعي ' + r.social + '% — صحي ' + r.health + '%');
        return { ok: true };
    };
    A['hr.hire'] = function (p) {
        var name = str(p.name); if (name.length < 5) fail('اكتب اسم الموظف بالكامل');
        var nid = str(p.national_id, 32); if (nid && !/^\d{14}$/.test(nid)) fail('الرقم القومي 14 رقم');
        // التعيين على وظيفة جاري التعيين عليها: الإدارة والمسمى منها
        var pos = +p.position_id ? (DB.positions || []).filter(function (x) { return x.id === +p.position_id; })[0] : null;
        if (+p.position_id && !pos) fail('هذه الوظيفة عُيّن عليها موظف بالفعل أو حُذفت، حدّث الصفحة');
        var d = hrDeptRow(pos ? pos.dept_id : +p.dept_id); if (!d) fail('اختر الإدارة');
        var title = pos ? pos.title : str(p.title); if (!title) fail('اكتب المسمى الوظيفي');
        var salary = null;
        if (p.salary !== undefined && p.salary !== '' && p.salary !== null) { if (!hrCan('hr_salary')) fail('ليست لديك صلاحية لهذا الإجراء', 403); if (!(+p.salary > 0)) fail('اكتب المرتب الشهري'); salary = Math.round(+p.salary * 100) / 100; }
        var code = str(p.code, 64); if (code && DB.employees.some(function (e) { return e.code === code; })) fail('كود الموظف مستخدم لموظف آخر');
        var hired = str(p.hire_date, 10) || today(), id = nextId('employees');
        DB.employees.push({ id: id, code: code, name: name, national_id: nid, department: d.name, job_title: title, branch: '', phone: str(p.phone, 32), email: '', active: 1, notes: '', created_at: now(),
            dept_id: d.id, is_manager: pos ? pos.is_manager : 0, salary: salary, social_ins: null, health_ins: null, hire_date: hired, hr_status: 'نشط', hr_onboard: null, hr_offboard: null });
        if (pos) DB.positions = DB.positions.filter(function (x) { return x.id !== pos.id; });
        log('تعيين موظف', 'employee', id, name + ' — ' + title + ' — ' + d.name);
        // تسليم العهدة مش من هنا: بعد التعيين الموظف بيظهر في سيستم الأصول ويستلم من هناك
        return { employee_id: id };
    };
    // الوظائف جاري التعيين (نفس hr_position_save / hr_position_delete)
    A['hr.reasons_save'] = function (p) {
        var list = [];
        (p.reasons || []).forEach(function (r) { r = String(r).replace(/\s+/g, ' ').trim().slice(0, 100); if (r && list.indexOf(r) < 0) list.push(r); });
        if (!list.length) fail('اكتب سببًا واحدًا على الأقل');
        if (list.length > 30) fail('أقصى عدد 30 سببًا');
        DB.hr_reasons = list; log('تعديل أسباب إنهاء الخدمة', null, null, list.join('، '));
        return { ok: true, reasons: list };
    };
    A['hr.position_save'] = function (p) {
        var id = +p.id || 0, d = hrDeptRow(+p.dept_id); if (!d) fail('اختر الإدارة');
        var title = str(p.title); if (!title) fail('اكتب المسمى الوظيفي');
        var row = { dept_id: d.id, title: title, is_manager: +p.is_manager ? 1 : 0, notes: str(p.notes, 500) };
        DB.positions = DB.positions || [];
        if (id) { var o = DB.positions.filter(function (x) { return x.id === id; })[0]; if (!o) fail('الوظيفة غير موجودة، حدّث الصفحة', 404); $.extend(o, row); log('تعديل وظيفة جاري التعيين', 'department', d.id, title + ' — ' + d.name); return { id: id }; }
        var n = row.is_manager ? 1 : Math.max(1, Math.min(50, parseInt(p.count, 10) || 1));
        for (var i = 0; i < n; i++) { id = nextId('positions'); DB.positions.push($.extend({ id: id, created_at: now() }, row)); }
        log('إضافة وظيفة جاري التعيين', 'department', d.id, title + (n > 1 ? ' × ' + n : '') + (row.is_manager ? ' (مدير الإدارة)' : '') + ' — ' + d.name);
        return { id: id, count: n };
    };
    A['hr.position_delete'] = function (p) {
        var o = (DB.positions || []).filter(function (x) { return x.id === +p.id; })[0]; if (!o) fail('الوظيفة غير موجودة، حدّث الصفحة', 404);
        DB.positions = DB.positions.filter(function (x) { return x.id !== o.id; }); log('حذف وظيفة جاري التعيين', 'department', o.dept_id, o.title); return { ok: true };
    };
    A['hr.leave_start'] = function (p) {
        var e = byId('employees', p.employee_id); if (!e || !+e.active || e.hr_status !== 'نشط') fail('هذا الموظف ليس على رأس العمل أو بدأ إخلاء طرفه بالفعل');
        if (hrReasons().indexOf(p.reason) < 0) fail('اختر سبب إنهاء الخدمة');
        e.hr_status = 'إخلاء طرف';
        e.hr_offboard = { reason: p.reason, last_day: str(p.last_day, 10) || today(), notes: str(p.notes, 500), checks: { account: false, handover: false, settlement: false }, started_at: now(), started_by: sessUser().name, returned: [] };
        log('بدء إخلاء طرف', 'employee', e.id, e.name + ' — ' + p.reason + ' — آخر يوم ' + e.hr_offboard.last_day);
        return { ok: true };
    };
    A['hr.leave_cancel'] = function (p) {
        var e = byId('employees', p.employee_id); if (!e || e.hr_status !== 'إخلاء طرف') fail('هذا الموظف ليس في إخلاء طرف');
        e.hr_status = 'نشط'; e.hr_offboard = null; log('إلغاء إخلاء طرف', 'employee', e.id, e.name); return { ok: true };
    };
    A['hr.offboard_check'] = function (p) {
        var e = byId('employees', p.employee_id); if (!e || e.hr_status !== 'إخلاء طرف' || !HR_OFFBOARD[p.key]) fail('هذا الموظف ليس في إخلاء طرف، حدّث الصفحة');
        e.hr_offboard.checks[p.key] = !!+p.done;
        log('بنود إخلاء الطرف', 'employee', e.id, e.name + ' — ' + HR_OFFBOARD[p.key] + (e.hr_offboard.checks[p.key] ? ' ✓' : ' (أُزيلت العلامة)'));
        return { ok: true };
    };
    A['hr.certify'] = function (p) {
        var e = byId('employees', p.employee_id); if (!e || e.hr_status !== 'إخلاء طرف') fail('هذا الموظف ليس في إخلاء طرف');
        var off = e.hr_offboard;
        Object.keys(HR_OFFBOARD).forEach(function (k) { if (!off.checks[k]) fail('لم يُغلق هذا البند بعد: ' + HR_OFFBOARD[k]); });
        var left = hrCustody()[e.id] || [];
        if (left.length) fail('ما زال مع الموظف ' + left.length + ' عهدة (أو مرتجع بانتظار رفع إقراره الموقّع)');
        var since = String(off.started_at || '').slice(0, 10), year = new Date().getFullYear();
        off.returned = DB.custody.filter(function (c) { return c.employee_id === e.id && c.returned_at && c.returned_at >= since; }).map(function (c) { return byId('items', c.item_id).code; });
        off.cert_no = 'EKH-' + year + '-' + pad(DB.employees.filter(function (x) { return x.hr_offboard && x.hr_offboard.cert_no && x.hr_offboard.cert_no.indexOf('EKH-' + year) === 0; }).length + 1, 4);
        off.left_at = now(); off.certified_by = sessUser().name;
        // مكانه في الهيكل بيبقى وظيفة جاري التعيين عليها (لو اختار كده)
        if ((p.vacate === undefined || +p.vacate) && e.dept_id) { DB.positions = DB.positions || []; DB.positions.push({ id: nextId('positions'), dept_id: e.dept_id, title: e.job_title || 'بدون مسمى', is_manager: e.is_manager ? 1 : 0, notes: 'بدلًا من ' + e.name, created_at: now() }); }
        e.hr_status = 'ترك العمل'; e.active = 0; e.is_manager = 0;
        DB.users.forEach(function (u) { if (u.employee_id === e.id) u.active = 0; });
        log('شهادة إخلاء طرف', 'employee', e.id, e.name + ' — ' + off.cert_no);
        return { cert_no: off.cert_no };
    };


    // ------------------------------------------------------------ بروفايل الموظف (نفس hr.php): الحساب والعقود والأوراق
    var HR_DOC_KINDS = ['صورة البطاقة (الرقم القومي)', 'المؤهل الدراسي', 'الفيش الجنائي', 'شهادة الميلاد', 'صورة شخصية', 'موقف التجنيد', 'شهادة خبرة', 'كشف طبي', 'أخرى'];
    var HR_REQUIRED_DOCS = HR_DOC_KINDS.slice(0, 5), HR_WARN_DAYS = 60;
    function hrContractSummary(list) {
        if (!list.length) return { state: 'none', count: 0, renewals: 0, start_date: null, end_date: null, days_left: null, first_start: null };
        list = list.slice().sort(function (a, b) { return a.start_date < b.start_date ? -1 : a.start_date > b.start_date ? 1 : a.id - b.id; });
        var cur = list[list.length - 1], out = { count: list.length, renewals: list.length - 1, start_date: cur.start_date, end_date: cur.end_date, days_left: null, first_start: list[0].start_date, current_id: cur.id };
        if (!cur.end_date) return $.extend(out, { state: 'open' });
        out.days_left = Math.floor(dayNum(cur.end_date) - dayNum(today()));
        out.state = out.days_left < 0 ? 'expired' : out.days_left <= HR_WARN_DAYS ? 'soon' : 'ok';
        return out;
    }
    function hrContractsOf(id) { return (DB.emp_contracts || []).filter(function (c) { return c.employee_id === id; }); }
    function hrRowFull(e, cust) {
        var acc = DB.users.filter(function (u) { return u.employee_id === e.id; })[0];
        return $.extend(hrRow(e, cust), { contract: hrContractSummary(hrContractsOf(e.id)), username: acc ? acc.username : null });
    }
    function hrTenure(from, to) {
        if (!from) return null;
        var a = from.split('-').map(Number), b = (to || today()).split('-').map(Number);
        var m = (b[0] - a[0]) * 12 + (b[1] - a[1]) - (b[2] < a[2] ? 1 : 0);
        return { years: Math.max(0, Math.floor(m / 12)), months: Math.max(0, m % 12), days: Math.max(0, Math.round(dayNum(to || today()) - dayNum(from))) };
    }
    function hrFileKey(kind, id) { return KEY + '-hrfile-' + kind + '-' + id; }
    var HR_FILE_MEM = {};
    function putHrFile(kind, id, dataUrl) { try { localStorage.setItem(hrFileKey(kind, id), dataUrl); } catch (e) { HR_FILE_MEM[hrFileKey(kind, id)] = dataUrl; } }
    function getHrFile(kind, id) { var v = null; try { v = localStorage.getItem(hrFileKey(kind, id)); } catch (e) { } return v || HR_FILE_MEM[hrFileKey(kind, id)] || null; }
    function readDataUrl(file) { var d = $.Deferred(), fr = new FileReader(); fr.onload = function () { d.resolve(fr.result); }; fr.onerror = function () { d.reject(apiError('تعذر قراءة الملف')); }; fr.readAsDataURL(file); return d.promise(); }
    function hrCheckFile(files) {
        var f = (files || [])[0]; if (!f) fail('اختر الملف (PDF أو صورة)');
        if (f.size > SCAN_LIMITS.file_mb * 1048576) fail('يجب أن يكون حجم الملف أقل من ' + SCAN_LIMITS.file_mb + ' ميجا');
        var n = (f.name || '').toLowerCase();
        if (!(/^(application\/pdf|image\/jpeg|image\/png)$/.test(f.type) || /\.(pdf|jpe?g|png)$/.test(n))) fail('يجب أن يكون الملف PDF أو صورة JPG / PNG');
        return f;
    }
    function hrMeta(r) { return { id: r.id, file_name: r.file_name, mime: r.mime, size: r.size, has_file: !!r.file, uploaded_at: r.uploaded_at, uploaded_by_name: userName(r.uploaded_by) }; }
    A['hr.profile'] = function (p) {
        var e = byId('employees', p.id); if (!e) fail('الموظف غير موجود', 404);
        needTeam(e.id, 'hr');
        var row = hrRowFull(e, hrCustody()), acc = DB.users.filter(function (u) { return u.employee_id === e.id; })[0];
        row.tenure = hrTenure(e.hire_date || row.contract.first_start, e.hr_status === 'ترك العمل' && e.hr_offboard ? String(e.hr_offboard.left_at || '').slice(0, 10) : null);
        row.account = acc ? { id: acc.id, username: acc.username, name: acc.name, active: acc.active } : null;
        row.email = e.email;
        if (hrCan('hr_docs')) {
            row.contracts = hrContractsOf(e.id).slice().sort(function (a, b) { return a.start_date < b.start_date ? -1 : 1; }).map(function (c) { return $.extend(hrMeta(c), { kind: c.kind, start_date: c.start_date, end_date: c.end_date, notes: c.notes }); });
            row.docs = (DB.emp_docs || []).filter(function (d) { return d.employee_id === e.id; }).slice().reverse().map(function (d) { return $.extend(hrMeta(d), { kind: d.kind, title: d.title, expires_on: d.expires_on, notes: d.notes }); });
        }
        // تاريخ العهدة كله: استلم إيه وإمتى، ورجّعه ولا لسه
        row.custody_history = DB.custody.filter(function (c) { return c.employee_id === e.id; }).map(function (c) {
            var it = byId('items', c.item_id), ho = byId('handovers', c.out_handover_id), hi = c.in_handover_id ? byId('handovers', c.in_handover_id) : null;
            return { id: c.id, item_id: it.id, assigned_at: c.assigned_at, returned_at: c.returned_at || null, out_handover_id: c.out_handover_id, in_handover_id: c.in_handover_id || null, return_status: c.return_status || null,
                code: it.code, name: it.name, type: it.type, status: it.status, out_doc_no: ho ? ho.doc_no : '', out_signed_on: ho ? ho.paper_signed_on : null, in_doc_no: hi ? hi.doc_no : null, in_signed_on: hi ? hi.paper_signed_on : null, pending_return: pendingReturn(c) ? 1 : 0 };
        }).sort(function (a, b) { return a.assigned_at < b.assigned_at ? 1 : a.assigned_at > b.assigned_at ? -1 : b.id - a.id; });
        row.log = DB.log.filter(function (l) { return l.entity === 'employee' && l.entity_id === e.id; }).slice(0, 40).map(function (l) { return { created_at: l.created_at, action: l.action, details: l.details, user_name: userName(l.user_id) }; });
        return { employee: row, doc_kinds: HR_DOC_KINDS, required_docs: HR_REQUIRED_DOCS, warn_days: HR_WARN_DAYS };
    };
    A['hr.user_options'] = function () {
        return DB.users.filter(function (u) { return +u.active && !u.employee_id; }).map(function (u) { return { id: u.id, username: u.username, name: u.name, role: u.role }; });
    };
    A['hr.link_user'] = function (p) {
        var e = byId('employees', p.employee_id); if (!e) fail('الموظف غير موجود', 404);
        var uid = +p.user_id || 0, old = DB.users.filter(function (u) { return u.employee_id === e.id; })[0], u = uid ? byId('users', uid) : null;
        if (uid && !u) fail('المستخدم غير موجود');
        if (u && u.employee_id && u.employee_id !== e.id) fail('هذا الحساب مرتبط بموظف آخر');
        if (old && old.id !== uid) old.employee_id = null;
        if (u) u.employee_id = e.id;
        log(uid ? 'ربط حساب مستخدم بموظف' : 'فك ربط حساب الموظف', 'employee', e.id, e.name + ' — ' + (u ? u.username : (old ? old.username : '')));
        return { ok: true };
    };
    A['hr.contract_save'] = function (p) {
        var e = byId('employees', p.employee_id); if (!e) fail('الموظف غير موجود', 404);
        var start = str(p.start_date, 10), end = str(p.end_date, 10) || null;
        if (!start) fail('حدد تاريخ بداية العقد');
        if (end && end < start) fail('تاريخ نهاية العقد قبل بدايته');
        var f = hrCheckFile(p._files);
        return readDataUrl(f).then(function (url) {
            load();
            var n = hrContractsOf(e.id).length, id = nextId('emp_contracts');
            DB.emp_contracts.push({ id: id, employee_id: e.id, kind: n ? 'تجديد' : 'عقد أول', start_date: start, end_date: end, notes: str(p.notes, 1000), file: 'local', file_name: f.name, mime: f.type || 'application/pdf', size: f.size, uploaded_by: sessUser().id, uploaded_at: now() });
            putHrFile('contract', id, url);
            if (!e.hire_date) e.hire_date = start;
            log(n ? 'تجديد عقد' : 'رفع عقد العمل', 'employee', e.id, e.name + ' — من ' + start + (end ? ' حتى ' + end : ' (غير محدد المدة)') + (n ? ' — التجديد رقم ' + n : ''));
            return { id: id };
        });
    };
    A['hr.contract_delete'] = function (p) {
        var c = (DB.emp_contracts || []).filter(function (x) { return x.id === +p.id; })[0]; if (!c) fail('العقد غير موجود', 404);
        var last = hrContractsOf(c.employee_id).slice().sort(function (a, b) { return a.start_date < b.start_date ? 1 : a.start_date > b.start_date ? -1 : b.id - a.id; })[0];
        if (last.id !== c.id) fail('يمكنك حذف آخر عقد فقط (إذا رُفع بالخطأ)');
        DB.emp_contracts = DB.emp_contracts.filter(function (x) { return x.id !== c.id; });
        log('حذف عقد', 'employee', c.employee_id, byId('employees', c.employee_id).name + ' — من ' + c.start_date);
        return { ok: true };
    };
    A['hr.doc_upload'] = function (p) {
        var e = byId('employees', p.employee_id); if (!e) fail('الموظف غير موجود', 404);
        if (HR_DOC_KINDS.indexOf(p.kind) < 0) fail('اختر نوع المستند');
        var f = hrCheckFile(p._files);
        return readDataUrl(f).then(function (url) {
            load();
            var id = nextId('emp_docs');
            DB.emp_docs.push({ id: id, employee_id: e.id, kind: p.kind, title: str(p.title), expires_on: str(p.expires_on, 10) || null, notes: '', file: 'local', file_name: f.name, mime: f.type || 'application/pdf', size: f.size, uploaded_by: sessUser().id, uploaded_at: now() });
            putHrFile('doc', id, url);
            log('رفع مستند للموظف', 'employee', e.id, e.name + ' — ' + p.kind + (str(p.title) ? ': ' + str(p.title) : ''));
            return { id: id };
        });
    };
    A['hr.doc_delete'] = function (p) {
        var d = (DB.emp_docs || []).filter(function (x) { return x.id === +p.id; })[0]; if (!d) fail('المستند غير موجود', 404);
        DB.emp_docs = DB.emp_docs.filter(function (x) { return x.id !== d.id; });
        log('حذف مستند للموظف', 'employee', d.employee_id, byId('employees', d.employee_id).name + ' — ' + d.kind);
        return { ok: true };
    };
    // ملف تجريبي للعقود والأوراق اللي في البيانات التجريبية
    function demoPdf(title) {
        var t = String(title).replace(/[^\x20-\x7e]/g, '?').replace(/[()\\]/g, '');
        var content = 'BT /F1 22 Tf 70 760 Td (' + t + ') Tj 0 -36 Td /F1 13 Tf (Sample file - Hand in Hand custody demo) Tj ET';
        var objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
            '<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
        var pdf = '%PDF-1.4\n', offs = [];
        objs.forEach(function (o, i) { offs.push(pdf.length); pdf += (i + 1) + ' 0 obj\n' + o + '\nendobj\n'; });
        var x = pdf.length;
        pdf += 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n' + offs.map(function (o) { return ('0000000000' + o).slice(-10) + ' 00000 n \n'; }).join('') + 'trailer\n<< /Size ' + (objs.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + x + '\n%%EOF';
        return 'data:application/pdf;base64,' + btoa(pdf);
    }
    var HR_URLS = {};
    function hrFileBlobUrl(kind, id) {
        var k = kind + id; if (HR_URLS[k]) return HR_URLS[k];
        load();
        var list = kind === 'contract' ? DB.emp_contracts : DB.emp_docs, r = (list || []).filter(function (x) { return x.id === +id; })[0];
        var d = getHrFile(kind, id) || (r && r.file === 'seed' ? demoPdf((kind === 'contract' ? 'Employment contract #' : 'Employee document #') + id + ' (' + (r.start_date || r.uploaded_at.slice(0, 10)) + ')') : null);
        var blob = d ? new Blob([dataUrlToBytes(d)], { type: d.slice(5, d.indexOf(';')) }) : new Blob(['<!doctype html><meta charset="utf-8"><body dir="rtl" style="font-family:Tahoma;padding:30px">هذا الملف غير محفوظ في هذا المتصفح.</body>'], { type: 'text/html' });
        return (HR_URLS[k] = URL.createObjectURL(blob));
    }


    // ------------------------------------------------------------ التقييم والبونس والحوافز (نفس hr.php)
    // كل المديرين المباشرين لكل موظف (الإدارة ممكن يبقى ليها أكتر من مدير)
    function hrManagerSets() {
        var mgr = {}, out = {};
        DB.employees.slice().sort(function (a, b) { return a.id - b.id; }).forEach(function (m) { if (+m.active && m.is_manager && m.dept_id) (mgr[m.dept_id] = mgr[m.dept_id] || []).push(m.id); });
        DB.employees.forEach(function (e) {
            if (!+e.active || !e.dept_id) return;
            var d = e.dept_id;
            // مدير الإدارة: مديره المباشر هو مدير الإدارة اللي فوقها
            if (+e.is_manager) { var pd = hrDeptRow(d); d = pd ? pd.parent_id : null; }
            while (d) { var f = (mgr[d] || []).filter(function (x) { return x !== e.id; }); if (f.length) { out[e.id] = f; return; } var dd = hrDeptRow(d); d = dd ? dd.parent_id : null; }
        });
        return out;
    }
    function hrDirectManagers() { var s = hrManagerSets(), o = {}; Object.keys(s).forEach(function (k) { o[k] = s[k][0]; }); return o; }

    // ------------------------------------------------------------ المشتريات والمصروفات (نفس purchase.php)
    // أعضاء اللجنة ومنفذو الطلبات بالاسم من «إعدادات الطلبات» (نفس purchase.php)
    function finPeople(k) { return ((DB.fin_people || {})[k] || []).filter(function (id) { var u = byId('users', id); return u && +u.active; }); }
    function finMembers() { return finPeople('committee'); }
    function finExecutors() { return finPeople('executors'); }
    function finIsMember() { return finMembers().indexOf(sessUser().id) >= 0; }
    function finIsExecutor() { return finExecutors().indexOf(sessUser().id) >= 0 && hrCan('fin_execute'); }
    function finCanDecide() { return hrCan('req_admin') || (finIsMember() && hrCan('fin_decide')); }
    function finReadAssignee(p) {
        var a = +p.assigned_to;
        if (!a || finExecutors().indexOf(a) < 0) fail(finExecutors().length ? 'اختر منفّذ الطلب' : 'لم يُحدَّد منفذو الطلبات بعد. أضفهم من «إعدادات الطلبات»');
        return a;
    }
    function finMe() {
        var team = (teamDeptIds() || []).length > 0, mgr = team && hrCan('fin_approve');
        var list = function (ids) { return ids.map(function (id) { return { id: id, name: userName(id) }; }); };
        return { member: finIsMember(), decide: finCanDecide(), executor: finIsExecutor(), manager: mgr, reviewer: finCanDecide() || finIsExecutor() || hrCan('fin_all') || mgr,
            members: finMembers().map(userName), committee: list(finMembers()), executors: list(finExecutors()) };
    }
    function finSeesAll() { return hrCan('fin_all'); }
    // نفس req_approver_emps / req_manager_blocked / req_can_cancel في purchase.php
    function reqManagerBlocked(empId) {
        return !prManagersOf(empId).some(function (id) {
            return DB.users.some(function (u) { return +u.active && u.employee_id === id && userPerms(u).indexOf('fin_approve') >= 0 && userPerms(u).indexOf('pg_req_team') >= 0; });
        });
    }
    function reqCanCancel(r) { return r.status === 'manager' || (r.status === 'committee' && !r.manager_at); }
    // نفس hr_request_manager_sets: المستوى الأول بس من غير صعود (الموظف: مديرين إدارته، والمدير: مديرين الإدارة اللي فوقها)
    function hrRequestManagerSets() {
        var mgr = {}, out = {};
        DB.employees.slice().sort(function (a, b) { return a.id - b.id; }).forEach(function (m) { if (+m.active && +m.is_manager && m.dept_id) (mgr[m.dept_id] = mgr[m.dept_id] || []).push(m.id); });
        DB.employees.forEach(function (e) {
            if (!+e.active || !e.dept_id) return;
            var d = e.dept_id;
            if (+e.is_manager) { var pd = hrDeptRow(d); d = pd && pd.parent_id ? pd.parent_id : 0; }
            out[e.id] = { ids: d ? (mgr[d] || []).filter(function (x) { return x !== e.id; }) : [], dept: d };
        });
        return out;
    }
    function prManagersOf(empId) { var s = empId ? hrRequestManagerSets()[empId] : null; return s ? s.ids : []; }
    // نفس req_first_status: للجنة على طول بس لمدير أعلى الشجرة، وغير كده عند المدير (ولو مافيش مدير بيقف)
    function reqFirstStatus(empId) { var s = empId ? hrRequestManagerSets()[empId] : null; return s && !s.ids.length && !s.dept ? 'committee' : 'manager'; }
    function prScopeIds() {
        if (finSeesAll()) return null;
        var u = sessUser(), ids = u.employee_id ? [u.employee_id] : [], d = teamDeptIds() || [];
        DB.employees.forEach(function (e) { if (d.indexOf(e.dept_id) >= 0 && ids.indexOf(e.id) < 0) ids.push(e.id); });
        return ids;
    }
    // نفس pr_can_see: صاحبه، والمنفّذ، وطلبات الفريق (في نطاق المدير)، واللجنة (اللي وصل لها)، والتنفيذ
    function prCanSee(r) {
        var me = sessUser().id;
        if (r.user_id === me || r.assigned_to === me || hrCan('fin_all')) return true;
        if (hrCan('pg_req_team')) { var ids = prScopeIds(); if (ids === null || (r.employee_id && ids.indexOf(r.employee_id) >= 0)) return true; }
        if (hrCan('pg_req_committee') && reqReachedCommittee(r)) return true;
        return hrCan('pg_req_exec') && hrCan('req_admin') && hrCan('exec_' + r.kind) && (r.status === 'exec' || r.status === 'done');
    }
    // نفس maint_item_scope في portal.php
    function maintItemScope(mid, itemId) {
        if (!mid || !FIN_PAGES.some(hrCan)) return [];
        var m = DB.maint.filter(function (x) { return x.id === mid && x.item_id === itemId; })[0]; if (!m) return [];
        return maintCanSee(m) ? [m.employee_id] : [];
    }
    // نفس maint_can_see
    function maintCanSee(m) {
        var me = sessUser().id;
        if (m.assigned_to === me || m.requested_by === me || hrCan('fin_all')) return true;
        if (hrCan('pg_req_team')) { var ids = prScopeIds(); if (ids === null || ids.indexOf(m.employee_id) >= 0) return true; }
        if (hrCan('pg_req_committee') && reqReachedCommittee(m)) return true;
        return hrCan('pg_req_exec') && hrCan('exec_maint') && (hrCan('maint_all') || hrCan('req_admin')) && ['manager', 'committee', 'cancelled'].indexOf(m.status) < 0;
    }
    function prAfterManager() { return 'committee'; }
    function prRow(r) {
        var e = r.employee_id ? byId('employees', r.employee_id) : null, u = sessUser(), me = u.employee_id, m = r.maint_id ? byId('maint', r.maint_id) : null, it = m ? byId('items', m.item_id) : null;
        var mgrs = prManagersOf(r.employee_id);
        var minePage = hrCan('pg_req_mine');
        var owner = r.user_id === u.id && minePage && ['manager', 'committee', 'exec'].indexOf(r.status) >= 0 && hrCan('pr_attach');
        var canExec = r.status === 'exec' && hrCan('pg_req_exec') && hrCan('exec_' + r.kind) && ((r.assigned_to === u.id && hrCan('fin_execute')) || (!r.assigned_to && finIsExecutor()) || hrCan('req_admin'));
        var items = (r.items || []).map(function (i) { return $.extend({ spent_on: null }, i); });
        return $.extend({}, r, { items: items, employee_name: e ? e.name : null, employee_code: e ? e.code : null, department: e ? e.department : null, job_title: e ? e.job_title : null,
            user_name: userName(r.user_id), manager_user_name: userName(r.manager_user_id), done_by_name: userName(r.done_by), rejected_by_name: userName(r.rejected_by), committee_user_name: userName(r.committee_user_id), assigned_name: userName(r.assigned_to),
            maint_item_code: it ? it.code : null, maint_item_name: it ? it.name : null, kind_label: PR_KINDS[r.kind], status_label: prStatusLabel(r.kind, r.status),
            total: items.reduce(function (a, i) { return a + (i.est_price === null || i.est_price === '' || i.est_price === undefined ? 0 : i.qty * i.est_price); }, 0),
            managers: mgrs.map(function (id) { return (byId('employees', id) || {}).name || ''; }),
            can_approve: r.status === 'manager' && hrCan('pg_req_team') && ((hrCan('fin_approve') && !!me && mgrs.indexOf(me) >= 0) || hrCan('req_admin')),
            can_decide: r.status === 'committee' && hrCan('pg_req_committee') && finCanDecide(),
            can_execute: canExec,
            can_cancel: r.user_id === u.id && minePage && reqCanCancel(r) && hrCan('pr_cancel'),
            approval_blocked: r.status === 'manager' && reqManagerBlocked(r.employee_id),
            files: (DB.pr_files || []).filter(function (f) { return f.request_id === r.id; }).map(function (f) { return { id: f.id, item_id: f.item_id || null, file_name: f.file_name, mime: f.mime, size: f.size, uploaded_by: f.uploaded_by, uploaded_by_name: userName(f.uploaded_by), uploaded_at: f.uploaded_at }; }),
            // نفس purchase.php: المنفّذ المسند إليه يرفع ويحذف ما رفعه أثناء التنفيذ، وصاحب الطلب يضيف طالما الطلب مفتوح ويحذف قبل أي موافقة
            can_attach: owner || canExec,
            can_unattach: (owner && !r.manager_at && !r.committee_at) || canExec });
    }
    // نفس req_emp_filters في purchase.php: الموظف والإدارة (بكل اللي تحتها)
    function reqEmpOk(p, empId) {
        if (+p.emp_id && empId !== +p.emp_id) return false;
        if (+p.dept_id) { var e = empId ? byId('employees', empId) : null; if (!e || hrSubtree(+p.dept_id).indexOf(e.dept_id) < 0) return false; }
        return true;
    }
    function reqDateOk(p, at) { at = String(at || '').slice(0, 10); return !(p.from && at < p.from) && !(p.to && at > p.to); }
    // نفس fin_filter_options في purchase.php
    A['fin.filter_options'] = function (p) {
        var view = reqView(p), u = sessUser(), ids = view === 'team' ? prScopeIds() : view === 'mine' ? [u.employee_id] : null;
        var emps = DB.employees.slice().sort(function (a, b) { return (+b.active - +a.active) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0); }), deptIds;
        if (ids === null) deptIds = DB.depts.map(function (d) { return d.id; });
        else { emps = emps.filter(function (e) { return ids.indexOf(e.id) >= 0; }); deptIds = view === 'team' ? managerDeptIds() : []; }
        var path = function (d) { var n = []; for (var x = d, seen = {}; x && !seen[x.id]; x = x.parent_id ? hrDeptRow(x.parent_id) : null) { seen[x.id] = 1; n.unshift(x.name); } return n.join(' / '); };
        return { employees: emps.map(function (e) { return { id: e.id, name: e.name, code: e.code, active: +e.active }; }),
            departments: deptIds.map(function (id) { var d = hrDeptRow(id); return d ? { id: id, name: path(d) } : null; }).filter(Boolean).sort(function (a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; }) };
    };
    // نفس req_counts
    A['req.counts'] = function () {
        var me = sessUser().id, out = { team: 0, committee: 0, exec: 0 };
        var prs = (DB.pr || []).map(prRow);
        if (hrCan('pg_req_team')) out.team = prs.filter(function (r) { return r.can_approve; }).length + maintRows(function (m) { return m.status === 'manager'; }).filter(function (r) { return r.can_approve; }).length;
        if (hrCan('pg_req_committee')) out.committee = prs.filter(function (r) { return r.can_decide; }).length + maintRows(function (m) { return m.status === 'committee'; }).filter(function (r) { return r.can_decide; }).length;
        if (hrCan('pg_req_exec')) {
            out.exec = prs.filter(function (r) { return r.can_execute && (r.assigned_to === me || !r.assigned_to || hrCan('req_admin')); }).length;
            if (hrCan('exec_maint')) out.exec += maintRows(function (m) { return m.status === 'new'; }).filter(function (r) { return r.can_execute && (hrCan('maint_all') || r.assigned_to === me); }).length;
        }
        return out;
    };
    function prSorted(list) { return list.sort(function (a, b) { return b.id - a.id; }); }
    // نفس pr_list: القائمة حسب الصفحة (view)
    A['pr.list'] = function (p) {
        var st = str(p.status, 16), q = str(p.q).toLowerCase(), uid = sessUser().id, view = reqView(p), ids = view === 'team' ? prScopeIds() : null;
        var seeAll = hrCan('fin_all') || hrCan('req_admin');
        if (view === 'exec') { if (!PR_KINDS[p.kind]) fail('اختر نوع الطلبات'); if (!hrCan('exec_' + p.kind)) fail('ليست لديك صلاحية لهذا الإجراء', 403); }
        var rows = prSorted((DB.pr || []).filter(function (r) {
            if (PR_KINDS[p.kind] && r.kind !== p.kind) return false;
            if (view === 'mine' && r.user_id !== uid) return false;
            if (view === 'team' && ((ids !== null && ids.indexOf(r.employee_id) < 0) || (r.user_id === uid && !hrCan('req_admin')))) return false;
            if (view === 'committee' && !reqReachedCommittee(r)) return false;
            if (view === 'exec' && ((r.status !== 'exec' && r.status !== 'done') || (!seeAll && r.assigned_to !== uid))) return false;
            if (st === 'open' && ['manager', 'committee', 'exec'].indexOf(r.status) < 0) return false;
            if (PR_STATUSES[st] && r.status !== st) return false;
            if (p.category && r.category !== p.category) return false;
            if (+p.assigned_to && r.assigned_to !== +p.assigned_to) return false;
            return reqEmpOk(p, r.employee_id) && reqDateOk(p, r.created_at);
        }).slice()).map(prRow);
        if (q) rows = rows.filter(function (r) { return [r.req_no, r.employee_name, r.user_name, r.purpose].concat(r.items.map(function (i) { return i.description; })).join(' ').toLowerCase().indexOf(q) >= 0; });
        if (p.mine === 'appr') rows = rows.filter(function (r) { return r.can_approve || r.can_decide || r.can_execute; });
        return rows;
    };
    function prFind(id) { var r = (DB.pr || []).filter(function (x) { return x.id === +id; })[0]; if (!r || !prCanSee(r)) fail('الطلب غير موجود', 404); return r; }
    A['pr.get'] = function (p) { return prRow(prFind(p.id)); };
    A['pr.save'] = function (p) {
        var u = sessUser(), kind = p.kind === 'expense' ? 'expense' : 'purchase', exp = kind === 'expense', purpose = str(p.purpose, 2000);
        var ee = u.employee_id ? byId('employees', u.employee_id) : null;
        if (!ee || !+ee.active) fail('حسابك غير مرتبط ببيانات موظف نشط، لذلك لا يمكن تقديم طلبات حتى يربطه الـ HR من صفحة المستخدمين');
        if (purpose.length < 3) fail(exp ? 'اكتب سبب المصروفات' : 'اكتب سبب الطلب أو الغرض منه');
        var items = (p.items || []).map(function (i) {
            var d = str(i.description, 500); if (!d) return null;
            if (exp) {
                var a = +(i.amount || i.est_price || 0); if (!(a > 0)) fail('اكتب المبلغ المدفوع في: ' + d);
                return { description: d, qty: 1, unit: '', est_price: Math.round(a * 100) / 100, spent_on: str(i.spent_on, 10) || null, notes: str(i.notes, 500) };
            }
            var q = +i.qty || 1; if (q <= 0 || q > 100000) fail('الكمية غير صحيحة في: ' + d);
            var pr = i.est_price === '' || i.est_price === null || i.est_price === undefined ? null : +i.est_price;
            if (pr !== null && (isNaN(pr) || pr < 0)) fail('السعر التقديري غير صحيح في: ' + d);
            return { description: d, qty: q, unit: str(i.unit, 40), est_price: pr, spent_on: null, notes: str(i.notes, 500) };
        }).filter(Boolean);
        if (!items.length) fail(exp ? 'أضف مصروفًا واحدًا على الأقل' : 'أضف صنفًا واحدًا على الأقل في الطلب');
        items.forEach(function (i) { i.id = nextId('pr_items'); });
        var maintId = exp ? null : (+p.maint_id || null);
        if (maintId) { if (!hrCan('maint_handle')) fail('ليست لديك صلاحية لهذا الإجراء', 403); if (!byId('maint', maintId)) fail('طلب الصيانة غير موجود'); }
        var emp = u.employee_id || null, status = reqFirstStatus(emp), id = nextId('pr');
        var no = (exp ? 'EC-' : 'PR-') + today().slice(0, 4) + '-' + pad(id, 5);
        DB.pr = DB.pr || [];
        DB.pr.push({ id: id, kind: kind, category: str(p.category, 100) || null, req_no: no, employee_id: emp, user_id: u.id, maint_id: maintId, purpose: purpose, needed_by: exp ? null : (str(p.needed_by, 10) || null), status: status, items: items, created_at: now(), updated_at: now() });
        log(PR_KINDS[kind], 'purchase', id, no + ' — ' + items.length + ' سطر' + (maintId ? ' (صيانة #' + maintId + ')' : ''));
        return { id: id, req_no: no, status: status, item_ids: items.map(function (i) { return i.id; }) };
    };
    // نفس fin_settings / fin_lists_save في purchase.php
    A['fin.settings'] = function () {
        return { lists: finLists(), people: { committee: finMembers(), executors: finExecutors() },
            users: DB.users.filter(function (u) { return +u.active; }).map(function (u) { return { id: u.id, name: u.name, username: u.username }; }).sort(function (a, b) { return a.name < b.name ? -1 : 1; }) };
    };
    A['fin.settings_save'] = function (p) {
        var people = {};
        ['committee', 'executors'].forEach(function (k) {
            people[k] = [];
            (p[k] || []).forEach(function (id) { id = +id; var u = byId('users', id); if (u && +u.active && people[k].indexOf(id) < 0) people[k].push(id); });
        });
        DB.fin_people = people;
        var out = {};
        Object.keys(FIN_LISTS).forEach(function (k) {
            var vals = [];
            (p[k] || []).forEach(function (x) { x = String(x || '').slice(0, 100).trim(); if (x && vals.indexOf(x) < 0) vals.push(x); });
            out[k] = vals;
        });
        DB.fin_lists = out;
        log('تعديل إعدادات الطلبات', 'settings', null);
        return { ok: true };
    };
    A['pr.action'] = function (p) {
        var raw = prFind(p.id), r = prRow(raw), op = str(p.op, 16), note = str(p.note, 1000), u = sessUser(), msg;
        if (op === 'approve' && r.can_approve) { $.extend(raw, { status: prAfterManager(), manager_user_id: u.id, manager_at: now(), manager_note: note }); msg = 'موافقة المدير على ' + r.kind_label; }
        else if (op === 'approve') fail('لا يمكنك الموافقة على هذا الطلب');
        else if (op === 'decide' && p.decision === 'approve') {
            if (!r.can_decide) fail('لا يمكنك اتخاذ قرار اللجنة في هذا الطلب');
            var a = finReadAssignee(p);
            $.extend(raw, { status: 'exec', committee_user_id: u.id, committee_at: now(), committee_note: note, assigned_to: a }); msg = 'موافقة اللجنة على ' + r.kind_label + ' وإسناده إلى ' + userName(a);
        } else if (op === 'reject' || op === 'decide') {
            if (!r.can_approve && !r.can_decide) fail('لا يمكنك رفض هذا الطلب');
            if (note.length < 3) fail('اكتب سبب الرفض');
            if (r.can_decide) $.extend(raw, { committee_user_id: u.id, committee_at: now(), committee_note: note });
            $.extend(raw, { status: 'rejected', rejected_by: u.id, rejected_at: now(), reject_reason: note, rejected_stage: raw.status }); msg = 'رفض ' + r.kind_label;
        } else if (op === 'done') { if (!r.can_execute) fail('لا يمكنك تنفيذ هذا الطلب'); $.extend(raw, { status: 'done', done_by: u.id, done_at: now(), done_note: note }); msg = 'تنفيذ ' + r.kind_label; }
        else if (op === 'cancel') { if (!r.can_cancel) fail(reqCanCancel(r) ? 'لا يمكنك إلغاء هذا الطلب: الإلغاء لصاحب الطلب ممن لديه صلاحية «إلغاء طلبه قبل موافقة المدير»' : 'لا يمكن إلغاء الطلب بعد موافقة المدير أو قرار اللجنة'); raw.status = 'cancelled'; msg = 'إلغاء ' + r.kind_label; }
        else fail('إجراء غير معروف');
        raw.updated_at = now();
        log(msg, 'purchase', raw.id, raw.req_no + (note ? ' — ' + note : ''));
        return { ok: true, status: raw.status };
    };
    // مرفقات الطلب (نفس pr_attach / pr_file_delete في purchase.php). الملف نفسه محفوظ في المتصفح
    A['pr.attach'] = function (p) {
        var r = prRow(prFind(p.id));
        if (!r.can_attach) fail(['manager', 'committee', 'exec'].indexOf(r.status) >= 0 ? 'إرفاق الفواتير للمنفّذ المسند إليه الطلب أثناء التنفيذ، أو لصاحب الطلب' : 'لا يمكن إرفاق ملفات بطلب مغلق');
        if (r.files.length >= 20) fail('الحد الأقصى 20 ملفًا في الطلب الواحد');
        var itemId = +p.item_id || null, line = 0;
        if (itemId) { r.items.forEach(function (i, n) { if (i.id === itemId) line = n + 1; }); if (!line) fail('السطر غير موجود في هذا الطلب'); }
        var f = hrCheckFile(p._files);
        return readDataUrl(f).then(function (url) {
            load();
            DB.pr_files = DB.pr_files || [];
            var id = nextId('pr_files');
            DB.pr_files.push({ id: id, request_id: r.id, item_id: itemId, file: 'local', file_name: f.name, mime: f.type || 'application/pdf', size: f.size, uploaded_by: sessUser().id, uploaded_at: now() });
            putHrFile('prf', id, url);
            log('إرفاق ملف بطلب', 'purchase', r.id, r.req_no + (line ? ' — سطر ' + line : '') + ' — ' + f.name);
            return { id: id };
        });
    };
    A['pr.file_delete'] = function (p) {
        var f = (DB.pr_files || []).filter(function (x) { return x.id === +p.id; })[0]; if (!f) fail('الملف غير موجود', 404);
        var r = prRow(prFind(f.request_id));
        if (!r.can_unattach || f.uploaded_by !== sessUser().id) fail('يحذف المرفق من رفعه فقط: المنفّذ قبل «تم التنفيذ»، وصاحب الطلب قبل أي موافقة');
        DB.pr_files = DB.pr_files.filter(function (x) { return x.id !== f.id; });
        log('حذف مرفق من طلب', 'purchase', r.id, r.req_no + ' — ' + f.file_name);
        return { ok: true };
    };
    function prFileBlobUrl(id) {
        load();
        var f = (DB.pr_files || []).filter(function (x) { return x.id === +id; })[0];
        if (!f) return '#';
        prFind(f.request_id);
        var d = getHrFile('prf', id);
        var blob = d ? new Blob([dataUrlToBytes(d)], { type: d.slice(5, d.indexOf(';')) }) : new Blob(['<!doctype html><meta charset="utf-8"><body dir="rtl" style="font-family:Tahoma;padding:30px">هذا الملف غير محفوظ في هذا المتصفح.</body>'], { type: 'text/html' });
        return URL.createObjectURL(blob);
    }
    function prByMaint(mid) { return (DB.pr || []).filter(function (r) { return r.maint_id === mid; }).map(function (r) { return { id: r.id, req_no: r.req_no, status: r.status, status_label: prStatusLabel(r.kind, r.status) }; }); }

    // صلاحيات نفس need() في api.php
    var PUBLIC = { 'auth.me': 1, 'auth.session': 1, 'auth.login': 1, 'auth.logout': 1, 'auth.stop_impersonation': 1 };
    // الصلاحية المطلوبة لكل إجراء (اللي مش موجود هنا = الدخول على نظام الأصول)
    // الصلاحية المطلوبة لكل إجراء (نفس need() في api.php). مصفوفة = أي واحدة منهم، 'login' = أي حد داخل
    var NEED = { 'lookups': ASSETS_READ, 'items.list': ASSETS_READ, 'items.get': 'login', 'items.status_counts': ASSETS_READ, 'employees.get': ASSETS_READ, 'handovers.get': ASSETS_READ,
        'items.ref_options': ASSETS_READ, 'custody.list': ASSETS_READ, 'handovers.list': ASSETS_READ, 'employees.list': ASSETS_READ.concat(['pg_hrorg']), 'dashboard': 'pg_dashboard',
        'sync.version': 'login', 'auth.change_password': 'login', 'auth.impersonate': 'user_impersonate', 'export': 'login', 'items.save': ['item_add', 'item_edit'],
        'items.restore': 'item_restore', 'items.set_status': 'item_status', 'items.delete': 'item_delete',
        'custody.assign': 'handover', 'custody.return': 'ret', 'custody.transfer': 'transfer', 'handovers.paper_upload': 'ack_upload',
        'my.custody': ['pg_mycustody', 'maint_request'], 'my.maintenance_add': 'maint_request', 'maint.list': 'pg_req_exec', 'maint.update': 'login', 'maint.review_list': FIN_PAGES, 'fin.filter_options': FIN_PAGES, 'req.counts': FIN_PAGES, 'maint.review': FIN_PAGES, 'fin.settings': 'pg_finsettings',
        'users.employee_options': 'user_save', 'users.list': 'pg_users', 'titles.list': ['pg_titles', 'pg_users'], 'titles.save': 'title_save', 'titles.delete': 'title_save',
        'users.save': 'user_save', 'users.set_active': 'user_active', 'users.delete': 'user_delete', 'log.list': 'pg_log',
        'types.list': 'pg_types', 'types.save': 'pg_types', 'types.delete': 'pg_types', 'types.reorder': 'pg_types',
        'employees.delete': 'hr_place', 'employees.save': 'hr_place', 'data.import_preview': ['excel_import', 'hr_xl_import', 'fin_xl_import'], 'data.import_commit': ['excel_import', 'hr_xl_import', 'fin_xl_import'],
        'hr.org': HR_PAGES, 'hr.link_alerts': 'hr_link_alerts', 'hr.profile': HR_PAGES, 'hr.dept_save': 'hr_structure', 'hr.dept_delete': 'hr_structure', 'hr.place': 'hr_place', 'hr.rates_save': 'hr_settings',
        'hr.hire': 'hr_hire', 'hr.position_save': 'hr_position', 'hr.position_delete': 'hr_position', 'hr.reasons_save': 'hr_leave',
        'hr.leave_start': 'hr_leave', 'hr.leave_cancel': 'hr_leave', 'hr.offboard_check': 'hr_leave', 'hr.certify': 'hr_leave',
        'hr.user_options': ['hr_place', 'hr_hire', 'user_save'], 'hr.link_user': 'hr_place', 'hr.contract_save': 'hr_docs', 'hr.contract_delete': 'hr_docs', 'hr.doc_upload': 'hr_docs', 'hr.doc_delete': 'hr_docs',
        'pr.list': FIN_PAGES, 'pr.get': FIN_PAGES, 'pr.action': FIN_PAGES, 'pr.save': ['pr_add', 'ec_add'], 'pr.attach': ['pr_attach', 'fin_execute', 'req_admin'], 'pr.file_delete': ['pr_attach', 'fin_execute', 'req_admin'], 'fin.settings_save': 'pg_finsettings' };
    function need(action) {
        if (PUBLIC[action]) return;
        var u = sessUser();
        if (!u) fail('انتهت الجلسة، سجّل الدخول مرة أخرى', 401);
        var perm = NEED[action] || ASSETS_READ;
        if (perm === 'login') return;
        var mine = userPerms(u), list = $.isArray(perm) ? perm : [perm];
        if (!list.some(function (k) { return mine.indexOf(k) >= 0; })) fail('ليست لديك صلاحية لهذا الإجراء', 403);
    }

    // ------------------------------------------------------------ ajax transport for api.php
    function params(url, data) {
        var o = {}, qs = url.split('?')[1] || '';
        qs.split('&').forEach(function (kv) { if (!kv) return; var p = kv.split('='); o[decodeURIComponent(p[0])] = decodeURIComponent((p[1] || '').replace(/\+/g, ' ')); });
        if (typeof data === 'string' && data.charAt(0) === '{') $.extend(o, JSON.parse(data));
        return o;
    }

    function call(action, p) {
        load();
        var fn = A[action]; if (!fn) fail('إجراء غير معروف', 404);
        need(action);
        var r = fn(p);
        save();
        return copy(r === undefined ? null : r);
    }

    $.ajaxTransport('+*', function (opts) {
        if (!/^api\.php/.test(opts.url)) return;
        return {
            send: function (headers, complete) {
                setTimeout(function () {
                    var p;
                    if (window.FormData && opts.data instanceof FormData) {
                        p = params(opts.url); p._files = [];
                        opts.data.forEach(function (v, k) { if (window.File && v instanceof File) p._files.push(v); else p[k] = v; });
                    } else p = params(opts.url, opts.data);
                    var ok = function (data) { save(); complete(200, 'OK', { text: JSON.stringify({ ok: true, data: copy(data === undefined ? null : data) }) }); };
                    var bad = function (e) {
                        if (!e || !e.code) console.error(e);
                        complete((e && e.code) || 500, 'error', { text: JSON.stringify({ ok: false, error: e && e.code ? e.message : 'خطأ غير متوقع' }) });
                    };
                    try {
                        load();
                        var fn = A[p.action]; if (!fn) fail('إجراء غير معروف', 404);
                        need(p.action);
                        var r = fn(p);
                        if (r && typeof r.then === 'function') r.then(ok, bad); else ok(r);
                    } catch (e) { bad(e); }
                }, 60);
            },
            abort: function () { }
        };
    });

    // ------------------------------------------------------------ demo hooks used by the patched app.js
    var css = function () { return $('#app-css').text(); };

    function signPageHtml(h, body) {
        return '<div class="sign-wrap"><div class="sign-head"><i class="fa fa-briefcase"></i><div><div class="sign-org">Hand in Hand</div><div class="sign-title">HIH ERP</div></div></div>' +
            '<div class="panel panel-primary"><div class="panel-heading"><b>' + (h.type === 'out' ? 'سند تسليم عهدة' : 'سند مرتجع عهدة') + '</b><span class="pull-left">' + h.doc_no + '</span></div><div class="panel-body">' + body + '</div></div></div>';
    }

    window.DEMO = {
        hrFileUrl: function (kind, id) { return hrFileBlobUrl(kind, id); },
        prFileUrl: function (id) { try { return prFileBlobUrl(id); } catch (e) { return '#'; } },
        exportCsv: function (url) { var p = params(url); call('export', p); },
        // بديل رابط handovers.scan_file: ملف الـ PDF المحفوظ في المتصفح
        scanUrl: function (sc) {
            if (SCAN_URLS[sc.id]) return SCAN_URLS[sc.id];
            var d = getScanFile(sc.id), blob;
            if (d) blob = new Blob([dataUrlToBytes(d)], { type: 'application/pdf' });
            else blob = new Blob(['<!doctype html><meta charset="utf-8"><body dir="rtl" style="font-family:Tahoma;padding:30px">ملف الإقرار هذا غير محفوظ في هذا المتصفح (كان أكبر من مساحة التخزين أو حُذف). ارفعه مرة أخرى من تفاصيل السند.</body>'], { type: 'text/html' });
            return (SCAN_URLS[sc.id] = URL.createObjectURL(blob));
        },
        print: function (url) {
            load();
            var p = params(url), w = window.open('', '_blank');
            if (!w) { alert('اسمح بالنوافذ المنبثقة للطباعة'); return; }
            w.document.write('<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>طباعة</title><style>' + css() + '</style></head><body class="print-page">' + printHtml(p) + '</body></html>');
            w.document.close();
        },
        // صفحة توقيع الموظف داخل نافذة جديدة كما يراها على موبايله
        sign: function (url) {
            load();
            var t = params(url).t, h = DB.handovers.filter(function (x) { return x.token === t; })[0];
            var w = window.open('', '_blank', 'width=430,height=880');
            if (!w) { alert('اسمح بالنوافذ المنبثقة لفتح صفحة التوقيع'); return; }
            var body;
            if (!h) body = '<div class="alert alert-danger">الرابط غير صحيح أو تم تجديده.</div>';
            else {
                var v = handoverView(h.id, true), e = esc;
                body = '<div class="sign-info"><div><span class="info-label">الموظف:</span> <b>' + e(v.employee_name) + '</b></div><div><span class="info-label">القسم:</span> ' + e(v.department || '-') +
                    '</div><div><span class="info-label">التاريخ:</span> <span class="d">' + v.doc_date + '</span></div></div><div class="table-scroll"><table class="table table-bordered table-condensed"><thead><tr><th>#</th><th>الصنف</th><th>' + e(serialHeading(v.items.map(function (i) { return i.type; }))) + '</th><th>المواصفات والملحقات</th><th>الحالة</th></tr></thead><tbody>' +
                    v.items.map(function (it, n) { return '<tr><td>' + (n + 1) + '</td><td>' + e(it.name) + '<br><small class="info-label">' + e(it.type_label + ' — ' + it.code) + '</small></td><td>' + e(it.serial_no || '-') + '</td><td class="details-cell">' + detailsHtml(it) + '</td><td>' + e(v.type === 'out' ? it.condition_out : it.condition_in) + '</td></tr>'; }).join('') +
                    '</tbody></table></div><div class="sign-terms">' + (v.type === 'out' ? TERMS_OUT : TERMS_IN) + '</div>';
                if (v.ack_at) {
                    body += '<div class="alert alert-success text-center"><i class="fa fa-check-circle fa-2x"></i><br>تم التوقيع بواسطة <b>' + e(v.ack_name) + '</b> بتاريخ <span class="d">' + v.ack_at + '</span></div><div class="text-center"><img class="sig-img" src="' + v.ack_signature + '"></div>';
                } else {
                    body += '<form id="f"><div class="form-group"><label>الاسم بالكامل</label><input class="form-control" id="n" value="' + e(v.employee_name) + '"></div>' +
                        '<div class="form-group"><label>التوقيع <small class="info-label">(ارسم بإصبعك أو الماوس)</small></label><div class="sig-box"><canvas id="c"></canvas></div>' +
                        '<button type="button" class="btn btn-default btn-sm btn-action" id="clr">مسح التوقيع</button></div>' +
                        '<div class="checkbox"><label><input type="checkbox" id="ag"> أوافق على ما جاء بالإقرار أعلاه</label></div>' +
                        '<button class="btn btn-success btn-lg btn-block btn-action" type="submit"><i class="fa fa-pencil"></i> توقيع واعتماد</button></form>';
                }
            }
            w.document.write('<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>توقيع سند العهدة</title><style>' + css() + '</style></head><body class="sign-page">' +
                (h ? signPageHtml(h, body) : '<div class="sign-wrap">' + body + '</div>') + '</body></html>');
            w.document.close();
            if (!h || h.ack_at) return;
            var d = w.document, c = d.getElementById('c'), x = c.getContext('2d'), drawing = false, drawn = false, last;
            var r = w.devicePixelRatio || 1; c.width = c.offsetWidth * r; c.height = c.offsetHeight * r; x.setTransform(r, 0, 0, r, 0, 0);
            x.lineWidth = 2.2; x.lineCap = 'round'; x.strokeStyle = '#1a3d8f';
            var pos = function (ev) { var b = c.getBoundingClientRect(); return { x: ev.clientX - b.left, y: ev.clientY - b.top }; };
            c.addEventListener('pointerdown', function (ev) { drawing = true; drawn = true; last = pos(ev); c.setPointerCapture(ev.pointerId); });
            c.addEventListener('pointermove', function (ev) { if (!drawing) return; var q = pos(ev); x.beginPath(); x.moveTo(last.x, last.y); x.lineTo(q.x, q.y); x.stroke(); last = q; });
            c.addEventListener('pointerup', function () { drawing = false; });
            d.getElementById('clr').onclick = function () { x.clearRect(0, 0, c.width, c.height); drawn = false; };
            d.getElementById('f').onsubmit = function (ev) {
                ev.preventDefault();
                var name = d.getElementById('n').value.trim();
                if (!d.getElementById('ag').checked) { w.alert('يجب الموافقة على الإقرار'); return; }
                if (!name) { w.alert('اكتب اسمك بالكامل'); return; }
                if (!drawn) { w.alert('من فضلك ارسم توقيعك في المربع'); return; }
                load(); sign(h.id, name, c.toDataURL('image/png')); save();
                DEMO.sign(url); w.close();
                $(window).trigger('hashchange');
            };
        },
        reset: function () { try { localStorage.removeItem(KEY); } catch (e) { } DB = null; seed(); location.hash = ''; DEMO.reload(); },
        // إعادة تحميل: لو التخزين شغال بنعمل reload عادي، ولو لأ بندخل النظام من جديد من غير ما الصفحة تتمسح من الذاكرة
        reload: function (soft) {
            if (STORAGE_OK && !soft) { location.reload(); return; }
            $('#modal').modal('hide');
            if (window.__appBoot) window.__appBoot().then(function () { $(document).trigger('demo:reloaded'); });
        }
    };

    function esc(s) { return String(s === null || s === undefined ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
    // نفس item_details_html في lib.php
    function detailsHtml(it) {
        var html = it.specs_text ? it.specs_text.split(' / ').map(function (x) { return '<bdi>' + esc(x) + '</bdi>'; }).join(' / ') : '';
        if (it.accessories_text) html += (html ? '<br>' : '') + '<small><span class="info-label">الملحقات:</span> ' + esc(it.accessories_text) + '</small>';
        return html || '-';
    }
    function money2(v) { return Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }

    function prCommitteeLine(r, title) {
        if (!r.committee.length) return '';
        return '<p class="prf-line"><b>' + title + ':</b> ' + r.committee.map(function (c) {
            var v = c.vote;
            return '&nbsp; ' + esc(c.name) + ': ' + (v ? (v.decision === 'approve' ? '✓ موافق' : '✗ رافض') + ' <small class="info-label">(<span class="d">' + v.at.slice(0, 10) + '</span>)</small>' : '<span class="info-label">لم يصوّت</span>') + ' &nbsp;';
        }).join('') + '</p>';
    }
    // نموذج «طلب استرداد مصروفات» (نفس print_expense.php)
    function ecPrintHtml(r, dayDate, box, m2) {
        var e = esc, who = r.employee_name || r.user_name, lines = r.items.slice(); while (lines.length < 8) lines.push(null);
        return '<div class="print-actions no-print"><button class="btn btn-primary btn-action" onclick="window.print()"><i class="fa fa-print"></i> طباعة</button> <button class="btn btn-default btn-action" onclick="window.close()"><i class="fa fa-times"></i> إغلاق</button></div>' +
            '<div class="sheet prf"><div class="prf-head"><div><div class="prf-title">طلب استرداد مصروفات رقم ( <span dir="ltr">' + e(r.req_no) + '</span> )</div>' +
            '<div>تاريخ تقديم الطلب يوم ' + dayDate(r.created_at) + ' &nbsp;&nbsp; الساعة <span class="d">' + r.created_at.slice(11, 16) + '</span></div></div><img class="prf-logo" src="' + (window.PR_LOGO || '') + '" alt=""></div>' +
            '<div class="prf-req"><div>مقدم الطلب : <b>' + e(who) + '</b></div><div>القسم : <b>' + e(r.department || '...........................') + '</b></div><div>الوظيفة : <b>' + e(r.job_title || '...........................') + '</b></div></div>' +
            '<p class="prf-line"><span class="info-label">سبب المصروفات:</span> ' + e(r.purpose).replace(/\n/g, '<br>') + '</p>' +
            '<table class="table table-bordered table-condensed prf-table"><thead><tr><th style="width:5%">م</th><th style="width:40%">البيان</th><th style="width:14%">تاريخ الدفع</th><th style="width:15%">المبلغ</th><th>ملاحظات</th></tr></thead><tbody>' +
            lines.map(function (i, n) { return '<tr><td><b>' + (n + 1) + '</b></td>' + (i ? '<td>' + e(i.description) + '</td><td><span class="d">' + e(i.spent_on || '-') + '</span></td><td>' + m2(i.est_price) + '</td><td>' + e(i.notes || '') + '</td>' : '<td></td><td></td><td></td><td></td>') + '</tr>'; }).join('') +
            '</tbody><tfoot><tr><th colspan="3">إجمالي المبلغ المطلوب استرداده</th><th>' + m2(r.total) + '</th><th></th></tr></tfoot></table>' +
            '<p class="prf-line">أقر بأن المبالغ الموضحة أعلاه دُفعت فعليًا لصالح العمل، وأن الإيصالات والفواتير الأصلية مرفقة بهذا الطلب.</p>' +
            '<div class="prf-req"><div>توقيع مقدم الطلب : ......................................</div><div>توقيع مدير الإدارة : ......................................' +
            (r.manager_at ? '<br><small class="info-label">وافق عليه في النظام: ' + e(r.manager_user_name) + ' — <span class="d">' + r.manager_at.slice(0, 10) + '</span></small>' : '') + '</div></div>' +
            '<div class="prf-cut">هذا الجزء خاص بالإدارة</div>' + prCommitteeLine(r, 'اللجنة') +
            '<table class="prf-checks"><tr><td>' + box(r.status === 'done') + ' يُصرف المبلغ</td><td>' + box(false) + ' يُصرف جزء من المبلغ: ..........................</td><td>' + box(r.status === 'rejected') + ' لا يُصرف</td></tr></table>' +
            (r.done_at || r.rejected_at ? '<p class="prf-line"><small class="info-label">' + (r.done_at ? 'تم الصرف: ' + e(r.done_by_name) + ' — ' + r.done_at.slice(0, 10) + (r.done_note ? ' — ' + e(r.done_note) : '') : 'سبب الرفض: ' + e(r.reject_reason)) + '</small></p>' : '') +
            '<div class="sheet-signs prf-signs"><div><div class="info-label">الحسابات</div><div class="sig-line"></div></div><div><div class="info-label">المدير الإداري</div><div class="sig-line"></div></div>' +
            '<div><div class="info-label">المدير التنفيذي</div><div class="sig-line"></div></div><div><div class="info-label">المستلم</div><div class="sig-line"></div></div></div></div>';
    }
    // طباعة طلب شراء (نفس print.php?pr=): نفس شكل نموذج طلب الشراء الورقي
    function prPrintHtml(id) {
        var e = esc, r = prRow(prFind(id)), m2 = function (v) { return v === null || v === undefined || v === '' ? '-' : money2(v); };
        var DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
        var dayDate = function (d) { var a = d.slice(0, 10).split('-'), w = new Date(+a[0], +a[1] - 1, +a[2]).getDay(); return '<b>' + DAYS[w] + '</b> : <span dir="rtl">' + a[2] + ' / ' + a[1] + ' / ' + a[0] + '</span> م'; };
        var box = function (on) { return '<span class="prf-box">' + (on ? '✓' : '') + '</span>'; };
        var rows = r.items.slice(); while (rows.length < 10) rows.push(null);
        var who = r.employee_name || r.user_name, buy = r.status === 'done', noBuy = r.status === 'rejected' && r.rejected_stage === 'exec';
        if (r.kind === 'expense') return ecPrintHtml(r, dayDate, box, m2);
        return '<div class="print-actions no-print"><button class="btn btn-primary btn-action" onclick="window.print()"><i class="fa fa-print"></i> طباعة</button> <button class="btn btn-default btn-action" onclick="window.close()"><i class="fa fa-times"></i> إغلاق</button></div>' +
            '<div class="sheet prf"><div class="prf-head"><div><div class="prf-title">طلب شراء رقم ( <span dir="ltr">' + e(r.req_no) + '</span> )</div>' +
            '<div>تاريخ تقديم الطلب يوم ' + dayDate(r.created_at) + ' &nbsp;&nbsp; الساعة <span class="d">' + r.created_at.slice(11, 16) + '</span></div></div><img class="prf-logo" src="' + (window.PR_LOGO || '') + '" alt=""></div>' +
            '<table class="table table-bordered table-condensed prf-table"><thead><tr><th style="width:5%">م</th><th style="width:33%">البيان</th><th style="width:9%">الكمية</th><th style="width:11%">تكلفة الوحدة</th><th style="width:15%">التكلفة التقديرية الإجمالية</th><th>ملاحظات</th></tr></thead><tbody>' +
            rows.map(function (i, n) {
                return '<tr><td><b>' + (n + 1) + '</b></td>' + (i ? '<td>' + e(i.description) + (i.unit ? ' <small class="info-label">(' + e(i.unit) + ')</small>' : '') + '</td><td>' + (Math.round(i.qty * 100) / 100) + '</td><td>' + m2(i.est_price) + '</td><td>' +
                    (i.est_price === null || i.est_price === '' ? '-' : m2(i.qty * i.est_price)) + '</td><td>' + e(i.notes || '') + '</td>' : '<td></td><td></td><td></td><td></td><td></td>') + '</tr>';
            }).join('') + '</tbody>' + (r.total ? '<tfoot><tr><th colspan="4">الإجمالي التقديري</th><th>' + m2(r.total) + '</th><th></th></tr></tfoot>' : '') + '</table>' +
            '<p class="prf-line"><span class="info-label">الغرض من الطلب:</span> ' + e(r.purpose).replace(/\n/g, '<br>') + (r.maint_id ? ' <small class="info-label">(مرتبط بطلب الصيانة #' + r.maint_id + ' — ' + e(r.maint_item_code || '') + ')</small>' : '') + '</p>' +
            '<p class="prf-line">الطلبات المذكورة بعاليه سيتم الاحتياج إليها في موعد يوم ' + (r.needed_by ? dayDate(r.needed_by) : '........... : &nbsp; / &nbsp; / ' + today().slice(0, 4) + ' م') + ' من تاريخ الطلب.</p>' +
            '<div class="prf-req"><div>مقدم الطلب : <b>' + e(who) + '</b></div><div>القسم : <b>' + e(r.department || '...........................') + '</b></div></div>' +
            '<div class="prf-req"><div>توقيع مدير الإدارة : ......................................' + (r.manager_at ? '<br><small class="info-label">وافق عليه في النظام: ' + e(r.manager_user_name) + ' — <span class="d">' + r.manager_at.slice(0, 10) + '</span></small>' : '') + '</div></div>' +
            '<p class="prf-note"><b>ملحوظة:</b> تُقدَّم الطلبات قبل وقت الاستلام بأسبوع على الأقل حتى يتسنى استخراج الشيك وعمل عروض الأسعار وتنفيذ الشراء.<br><u>الطلبات التي تُقدَّم بنهاية اليوم تُحتسب المدة من اليوم التالي، ولا يُحتسب يوما الجمعة والسبت من المدة.</u></p>' +
            '<div class="prf-cut">هذا الجزء خاص بالإدارة</div>' + prCommitteeLine(r, 'لجنة المشتريات') + '<div class="prf-sub">الشؤون المالية والإدارية</div>' +
            '<table class="prf-checks"><tr><td>' + box(false) + ' يوجد في الموازنة</td><td>' + box(false) + ' يوجد بالمخازن</td><td>' + box(buy) + ' يتم الشراء</td></tr>' +
            '<tr><td>' + box(false) + ' لا يوجد في الموازنة</td><td>' + box(false) + ' يتم الشراء من بند آخر ..........................</td><td>' + box(noBuy) + ' لا يتم الشراء</td></tr></table>' +
            (r.done_at || noBuy ? '<p class="prf-line"><small class="info-label">' + (r.done_at ? 'تم التنفيذ: ' + e(r.done_by_name) + ' — ' + r.done_at.slice(0, 10) + (r.done_note ? ' — ' + e(r.done_note) : '') : 'سبب عدم الشراء: ' + e(r.reject_reason)) + '</small></p>' : '') +
            '<div class="sheet-signs prf-signs"><div><div class="info-label">المشتريات</div><div class="sig-line"></div></div><div><div class="info-label">الحسابات</div><div class="sig-line"></div></div>' +
            '<div><div class="info-label">المدير الإداري</div><div class="sig-line"></div></div><div><div class="info-label">المدير التنفيذي</div><div class="sig-line"></div></div></div></div>';
    }
    function printHtml(p) {
        if (p.pr) return prPrintHtml(p.pr);
        var e = esc, h = null, emp, items, title;
        if (p.h) { h = handoverView(+p.h, true); emp = byId('employees', h.employee_id); items = h.items; title = h.type === 'out' ? 'سند تسليم عهدة' : 'سند مرتجع عهدة'; }
        else {
            emp = byId('employees', p.emp);
            items = activeOf(emp.id).map(function (c) { var it = byId('items', c.item_id), ho = byId('handovers', c.out_handover_id); return decorate($.extend({}, c, itemFields(it), { doc_no: ho.doc_no })); });
            title = items.length ? 'بيان عهدة موظف' : 'شهادة إخلاء طرف من العهد';
        }
        var html = '<div class="print-actions no-print"><button class="btn btn-primary btn-action" onclick="window.print()"><i class="fa fa-print"></i> طباعة</button> <button class="btn btn-default btn-action" onclick="window.close()">إغلاق</button></div>' +
            (h && h.paper_scan_id ? '<div class="alert alert-info no-print paper-note"><i class="fa fa-info-circle"></i> هذا <b>نموذج الإقرار الأصلي</b> كما أنشأه النظام، وبدون توقيع الموظف الورقي. ' +
                'النسخة الموقّعة ورقيًا (بتاريخ <span class="d">' + h.paper_signed_on + '</span>) محفوظة على السند: افتحها من تفاصيل السند بزر «عرض الإقرار الموقّع».</div>' : '') +
            '<div class="sheet">' +
            '<div class="sheet-head"><div><div class="sheet-org">Hand in Hand</div><div class="info-label">HIH ERP</div></div><h2>' + title + '</h2><div class="sheet-meta">' +
            (h ? '<div><span class="info-label">رقم السند:</span> <b>' + h.doc_no + '</b></div><div><span class="info-label">التاريخ:</span> <span class="d">' + h.doc_date + '</span></div>' : '<div><span class="info-label">تاريخ الطباعة:</span> <span class="d">' + today() + '</span></div>') +
            '</div></div><table class="table table-bordered sheet-info"><tr><td><span class="info-label">اسم الموظف:</span> <b>' + e(emp.name) + '</b></td><td><span class="info-label">الكود:</span> ' + e(emp.code || '-') +
            '</td><td><span class="info-label">الرقم القومي:</span> ' + e(emp.national_id || '-') + '</td></tr><tr><td><span class="info-label">القسم:</span> ' + e(emp.department || '-') + '</td><td colspan="2"><span class="info-label">الوظيفة:</span> ' + e(emp.job_title || '-') + '</td></tr></table>';
        if (items.length) {
            var total = 0;
            html += '<table class="table table-bordered table-condensed sheet-items"><thead><tr><th>#</th><th>كود الأصل</th><th>الصنف</th><th>' + e(serialHeading(items.map(function (i) { return i.type; }))) + '</th><th>المواصفات والملحقات</th><th>القيمة</th>' +
                (h ? '<th>الحالة</th><th>ملاحظات</th>' : '<th>تاريخ التسليم</th><th>رقم السند</th>') + '</tr></thead><tbody>' +
                items.map(function (it, n) {
                    total += +it.value || 0;
                    return '<tr><td>' + (n + 1) + '</td><td>' + e(it.code) + '</td><td>' + e(it.name) + '<br><small class="info-label">' + e(it.type_label) + '</small></td><td>' + e(it.serial_no || '-') + '</td><td class="details-cell">' + detailsHtml(it) + '</td><td>' + (it.value === null ? '-' : money2(it.value)) + '</td>' +
                        (h ? '<td>' + e(h.type === 'out' ? it.condition_out : it.condition_in) + '</td><td>' + e((h.type === 'out' ? it.notes_out : it.notes_in) || '') + '</td>' : '<td>' + it.assigned_at + '</td><td>' + it.doc_no + '</td>') + '</tr>';
                }).join('') + '</tbody><tfoot><tr><th colspan="5">الإجمالي (' + items.length + ' صنف)</th><th>' + money2(total) + '</th><th colspan="2"></th></tr></tfoot></table>';
        }
        var line = function (lbl, extra) { return '<div><div class="info-label">' + lbl + '</div><div class="sig-line"></div>' + (extra || '') + '</div>'; };
        if (h) {
            html += '<div class="sheet-terms">' + (h.type === 'out' ? TERMS_OUT : TERMS_IN) + '</div>' + (h.notes ? '<p><span class="info-label">ملاحظات:</span> ' + e(h.notes) + '</p>' : '') + '<div class="sheet-signs">' +
                (h.ack_at ? '<div><div class="info-label">' + (h.type === 'out' ? 'المستلم (الموظف)' : 'المسلِّم (الموظف)') + '</div><img class="sig-img" src="' + h.ack_signature + '"><div><b>' + e(h.ack_name) + '</b></div><small class="info-label">وُقّع إلكترونيًا <span class="d">' + h.ack_at + '</span></small></div>'
                    : line(h.type === 'out' ? 'المستلم (الموظف)' : 'المسلِّم (الموظف)', '<div>الاسم: ' + e(emp.name) + '</div>')) +
                line('مسؤول العهد', '<div>' + e(h.created_by_name || '') + '</div>') + line('مدير الإدارة') + '</div>';
        } else if (!items.length) {
            html += '<div class="sheet-terms">نشهد بأن الموظف المذكور أعلاه لا توجد في عهدته أي أصناف أو مهمات حتى تاريخه، وقد أُعطيت له هذه الشهادة بناءً على طلبه.</div><div class="sheet-signs">' + line('مسؤول العهد') + line('مدير الموارد البشرية') + '</div>';
        } else {
            html += '<div class="sheet-signs">' + line('الموظف') + line('مسؤول العهد') + '</div>';
        }
        return html + '</div>';
    }

    load();
})(jQuery);

// روابط صفحة التوقيع تفتح نسخة الديمو بدل sign.php، والتصدير يمر عبر DEMO.go
(function ($) {
    $(document).on('click', 'a[href^="sign.php"]', function (e) { e.preventDefault(); DEMO.sign($(this).attr('href')); });
    // ملفات Excel الموحّدة (تصدير / قالب / تقرير) بتتعمل على السيرفر بس
    $(document).on('click', 'a[href^="api.php?action=data."]', function (e) {
        e.preventDefault();
        alert('ملفات Excel (التصدير الموحّد وقالب الاستيراد وتقرير الاستيراد) تُنشأ على الخادم فقط، وغير متاحة في النسخة التجريبية.');
    });
    Object.defineProperty(window.DEMO, 'go', {
        set: function (url) {
            if (url.indexOf('backup.download') >= 0) { alert('النسخة الاحتياطية متاحة على الخادم فقط، والنسخة التجريبية محفوظة في المتصفح.'); return; }
            DEMO.exportCsv(url);
        }
    });
})(jQuery);


