/* HIH ERP — واجهة الاستخدام (jQuery + Bootstrap 3) */
(function ($) {
    'use strict';

    var S = { csrf: '', user: null, meta: {}, lookups: { departments: [], branches: [], locations: [] }, tabs: {}, filtersOpen: {}, moreOpen: {} };
    var PAGE_SIZE = 50;

    // ------------------------------------------------------------ helpers

    function esc(s) {
        return String(s === null || s === undefined ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    function dt(s) { return '<span class="d">' + esc(s) + '</span>'; }

    function money(v) {
        if (v === null || v === undefined || v === '') return '-';
        return Number(v).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
    }

    // background: طلب خلفية (فحص الجلسة) لا يُعتبر نشاطًا من المستخدم ولا يمدد الجلسة
    function api(action, data, method, background, retried) {
        method = method || (data && action.indexOf('.list') < 0 && action.indexOf('.get') < 0 ? 'POST' : 'GET');
        var headers = { 'X-CSRF-Token': S.csrf };
        if (!background) headers['X-Activity'] = '1';
        var opts = { url: 'api.php?action=' + encodeURIComponent(action), method: method, dataType: 'json', headers: headers };
        if (window.FormData && data instanceof FormData) {
            opts.data = data;
            opts.processData = false;
            opts.contentType = false;
            var onProgress = api.onProgress;
            if (onProgress) {
                opts.xhr = function () {
                    var x = $.ajaxSettings.xhr();
                    if (x.upload) x.upload.addEventListener('progress', function (e) { if (e.lengthComputable) onProgress(e.loaded / e.total); });
                    return x;
                };
            }
        } else if (method === 'POST') {
            opts.data = JSON.stringify(data || {});
            opts.contentType = 'application/json';
        } else if (data) {
            opts.url += '&' + $.param(data);
        }
        return $.ajax(opts).then(function (r) {
            if (!background && S.user && !SESS.expired) sessionTouched();
            return r.data;
        }, function (xhr) {
            var msg = (xhr.responseJSON && xhr.responseJSON.error) || 'تعذر الاتصال بالخادم';
            // رمز الحماية اتغير (دخول من نافذة تانية مثلًا): نجيب الرمز الحالي ونعيد الطلب مرة واحدة لنفس المستخدم بس
            if (xhr.status === 419 && !retried) {
                return refreshCsrf().then(function (same) {
                    if (same) return api(action, data, method, background, true);
                    return $.Deferred().reject(msg).promise();
                });
            }
            if (action === 'auth.login' || action === 'auth.mfa') return $.Deferred().reject(msg).promise();
            if (xhr.status === 401) {
                sessionExpired(msg);
                return $.Deferred().reject(msg).promise();
            }
            if (background) return $.Deferred().reject(msg).promise();
            toast(msg, 'danger');
            return $.Deferred().reject(msg).promise();
        });
    }

    function toast(msg, type) {
        var $t = $('<div class="toast-item alert alert-' + (type || 'success') + '">' + esc(msg) + '</div>').appendTo('#toast');
        setTimeout(function () { $t.fadeOut(300, function () { $t.remove(); }); }, type === 'danger' ? 5000 : 2500);
    }

    // الصلاحيات (نفس user_perms و can في lib.php)
    // نسخة من غير فلوس في الـ HR: صلاحيات المرتبات والتأمينات مش موجودة لأي حد، حتى مدير النظام
    var MONEY_PERMS = ['hr_salary', 'hr_settings'];
    function has(p) {
        if (!S.user) return false;
        if (MONEY_PERMS.indexOf(p) >= 0 && S.meta && !S.meta.hr_money) return false;
        return (S.user.perms || []).indexOf(p) >= 0;
    }

    // كل صفحة تابعة لأنهي قسم وأنهي صلاحية
    // كل صفحة تابعة لأنهي نظام، وبتظهر بصلاحية «الصفحة» بتاعتها
    var VIEW_ACCESS = { dashboard: ['system', 'pg_dashboard'], custody: ['system', 'pg_assets'], mycustody: ['system', 'pg_mycustody'],
        data: ['system', 'pg_data'], types: ['system', 'pg_types'], findata: ['finance', 'pg_findata'], hrdata: ['hr', 'pg_hrdata'],
        reqmine: ['finance', 'pg_req_mine'], reqteam: ['finance', 'pg_req_team'], reqcommittee: ['finance', 'pg_req_committee'], reqexec: ['finance', 'pg_req_exec'], finsettings: ['finance', 'pg_finsettings'],
        hrorg: ['hr', 'pg_hrorg'], hrhire: ['hr', 'pg_hrhire'], hrpositions: ['hr', 'pg_hrpositions'], hrleave: ['hr', 'pg_hrleave'], hrsetup: ['hr', 'pg_hrsetup'],
        hrprofile: ['hr', ['pg_hrorg', 'pg_hrhire', 'pg_hrpositions', 'pg_hrleave', 'pg_hrsetup']],
        users: ['users', 'pg_users'], titles: ['users', 'pg_titles'], log: ['users', 'pg_log'] };
    // قراءة بيانات نظام الأصول (نفس ASSETS_READ في api.php)
    var ASSETS_READ = ['pg_dashboard', 'pg_assets', 'maint_all', 'pg_data', 'handover', 'ret', 'transfer', 'item_add', 'item_edit'];
    function canReadAssets() { return ASSETS_READ.some(has); }
    var SECTION_INFO = {
        system: { icon: 'fa-briefcase', color: '#0093e9', home: 'dashboard', desc: 'كل أصول المؤسسة، والعهد مع الموظفين (تسليم ومرتجع)، ولوحة المتابعة، و«عهدتي» للموظف' },
        finance: { icon: 'fa-shopping-cart', color: '#ff6a00', home: 'reqmine', desc: 'طلبات الصيانة والشراء واسترداد المصروفات: طلباتي، ثم موافقة المدير في «طلبات الفريق»، ثم «اللجنة»، ثم «التنفيذ» (الـ IT للصيانة والمالية للاسترداد)، وطباعة الطلب للتوقيع' },
        users: { icon: 'fa-user-secret', color: '#7b5ea7', home: 'users', desc: 'إضافة المستخدمين وتحديد صلاحيات كل مستخدم، وسجل العمليات' },
        hr: { icon: 'fa-sitemap', color: '#f96a74', home: 'hrorg', desc: 'كل الموظفين: الهيكل التنظيمي والتسكين، والتعيين وإخلاء الطرف، وملف الموظف والعقود' }
    };
    // "عهدتي" محتاجة الحساب يكون مربوط بموظف
    function canView(v) {
        if (!VIEW_ACCESS[v]) return true;
        var p = VIEW_ACCESS[v][1];
        return ($.isArray(p) ? p.some(has) : has(p)) && (v !== 'mycustody' || !!S.user.employee_id);
    }
    // الأقسام اللي المستخدم يقدر يدخلها، وأول صفحة مسموحة في كل قسم
    function mySections() {
        return ['system', 'finance', 'hr', 'users'].map(function (sec) {
            var views = Object.keys(VIEW_ACCESS).filter(function (v) { return VIEW_ACCESS[v][0] === sec && canView(v); });
            if (!views.length) return null;
            return { key: sec, first: views.indexOf(SECTION_INFO[sec].home) >= 0 ? SECTION_INFO[sec].home : views[0] };
        }).filter(Boolean);
    }

    function options(list, selected, placeholder) {
        var html = placeholder !== undefined ? '<option value="">' + esc(placeholder) + '</option>' : '';
        list.forEach(function (o) {
            var v = typeof o === 'object' ? o.value : o, t = typeof o === 'object' ? o.text : o;
            html += '<option value="' + esc(v) + '"' + (String(v) === String(selected) ? ' selected' : '') + '>' + esc(t) + '</option>';
        });
        return html;
    }

    // ---------- أنواع الأصناف (types.json): لاب توب / موبايل / شريحة

    function typeKeys() { return Object.keys(S.meta.types); }
    // الأنواع المفعّلة (للإضافة والتسليم)، والمستخدمة = المفعّلة + المتوقفة اللي لسه عليها أصناف
    function activeKeys() { return S.meta.active_types || typeKeys(); }
    function usedKeys() { return S.meta.used_types || typeKeys(); }
    function multiType() { return usedKeys().length > 1; }
    function typeTh() { return multiType() ? '<th>النوع</th>' : ''; }
    function typeTd(r) { return multiType() ? '<td>' + typeBadge(r) + '</td>' : ''; }
    function typeDef(t) { return S.meta.types[t]; }
    function fieldOf(t, key) { return typeDef(t).fields.filter(function (f) { return f.key === key; })[0]; }

    function typeColor(t) { var d = typeDef(t); return (d && d.color) || '#5a6b7b'; }

    function typeBadge(r) {
        var d = typeDef(r.type);
        return d ? '<span class="type-badge type-' + esc(r.type) + '" style="background:' + typeColor(r.type) + '"><i class="fa ' + d.icon + '"></i> ' + esc(d.label) + '</span>' : '';
    }

    function specCell(r, key) {
        var v = r.specs ? r.specs[key] : '';
        if ($.isArray(v)) v = v.join('، ');
        if (v && fieldOf(r.type, key).input === 'number') v = money(v);
        return v ? esc(v) : '-';
    }

    // عناوين وخلايا الأعمدة الخاصة بنوع محدد
    function typeHeads(t) {
        return typeDef(t).columns.map(function (k) { return '<th>' + esc(fieldOf(t, k).label) + '</th>'; }).join('');
    }

    function typeCells(r, t) {
        return typeDef(t).columns.map(function (k) { return '<td' + (fieldOf(t, k).ltr ? ' dir="ltr"' : '') + '>' + specCell(r, k) + '</td>'; }).join('');
    }

    // المعرّف + المواصفات + الملحقات في عمود واحد (لعرض "الكل")
    function itemDetails(r) {
        // كل جزء في <bdi> حتى لا يختلط ترتيب العربي والإنجليزي (مثل "15.6 بوصة / Core i5")
        var html = r.specs_text ? r.specs_text.split(' / ').map(function (x) { return '<bdi>' + esc(x) + '</bdi>'; }).join(' / ') : '';
        if (r.accessories_text) html += (html ? '<br>' : '') + '<small class="info-label">الملحقات: ' + esc(r.accessories_text) + '</small>';
        return html || '-';
    }

    function keyLabel(t) {
        if (t) return fieldOf(t, 'serial_no').label;
        return usedKeys().map(function (k) { return fieldOf(k, 'serial_no').label; }).filter(function (v, i, a) { return a.indexOf(v) === i; }).join(' / ');
    }

    function datalist(id, list) {
        return '<datalist id="' + id + '">' + list.map(function (v) { return '<option value="' + esc(v) + '">'; }).join('') + '</datalist>';
    }

    // حالة العهدة: المخزن ← في الخدمة ⇄ جاري الصيانة، وبالمرتجع: المخزن / هالك / مفقودة
    var ST = { store: 'المخزن', sign: 'جاري التوقيع', service: 'في الخدمة', maint: 'جاري الصيانة', scrap: 'هالك', lost: 'مفقودة' };
    var STATUS_STYLE = { 'المخزن': ['st-store', 'fa-archive'], 'جاري التوقيع': ['st-sign', 'fa-pencil'], 'في الخدمة': ['st-service', 'fa-user'], 'جاري الصيانة': ['st-maint', 'fa-wrench'], 'هالك': ['st-scrap', 'fa-trash'], 'مفقودة': ['st-lost', 'fa-question-circle'] };
    function statusLabel(s) {
        var x = STATUS_STYLE[s] || ['st-lost', 'fa-circle'];
        return '<span class="label st-label ' + x[0] + '"><i class="fa ' + x[1] + '"></i> ' + esc(s) + '</span>';
    }
    // خلية حالة العهدة في صفحة العهد وكارت الموظف: الحالة + تفاصيل المرحلة (تسليم أو مرتجع مستني التوقيع، أو اترجع إمتى)
    function custodyStatusCell(r) {
        var html = statusLabel(r.item_status), sub = '';
        if (+r.pending_return) sub = 'مرتجع بسند <a href="#" data-act="handover" data-id="' + r.in_handover_id + '">' + esc(r.in_doc_no) + '</a> — سيصبح «' + esc(r.return_status) + '» بعد رفع الإقرار الموقّع';
        else if (r.in_handover_id) { html = '<span class="label label-default">أُرجع</span>'; sub = dt(r.returned_at) + ' بسند <a href="#" data-act="handover" data-id="' + r.in_handover_id + '">' + esc(r.in_doc_no) + '</a> · حاليًا: ' + esc(r.item_status); }
        else if (r.item_status === ST.sign && !r.no_sign_sub) sub = 'بانتظار توقيع إقرار الاستلام';
        return html + (sub ? '<small class="st-sub">' + sub + '</small>' : '');
    }
    // خلية «العهدة»: الموظف اللي معاه الأصل وإدارته، أو «لا يوجد (ملكية المؤسسة)»
    function holderCell(id, name, dept, since) {
        if (!id) return '<span class="info-label"><i class="fa fa-building-o"></i> لا يوجد (ملكية المؤسسة)</span>';
        return '<a href="#" data-act="employee" data-id="' + id + '"><i class="fa fa-user"></i> ' + esc(name) + '</a>' +
            '<small class="holder-dept">' + esc(dept || 'بدون قسم') + (since ? ' · منذ ' + dt(since) : '') + '</small>';
    }
    function isAssigned(s) { return s === ST.sign || s === ST.service || s === ST.maint; }

    // التوقيع ورقي بس: السند موقّع لما الإقرار الموقّع يترفع عليه (at = توقيع قديم قبل إلغاء التوقيع الإلكتروني)
    // حالة توقيع السند بمسميين موحّدين: «جاري التوقيع» و«تم التوقيع». withDate: تاريخ التوقيع تحته
    function ackLabel(at, paper, withDate) {
        var on = paper || at;
        if (!on) return '<span class="label label-warning"><i class="fa fa-clock-o"></i> جاري التوقيع</span>';
        var d = String(paper || at).slice(0, 10);
        return '<span class="label label-paper" title="تاريخ التوقيع ' + esc(d) + '"><i class="fa fa-check"></i> تم التوقيع</span>' + (withDate ? '<small class="st-sub"><bdi>' + esc(d) + '</bdi></small>' : '');
    }

    function fmtSize(b) {
        b = +b || 0;
        return b >= 1048576 ? (b / 1048576).toFixed(1) + ' م.ب' : Math.max(1, Math.round(b / 1024)) + ' ك.ب';
    }

    function copyText(text, $btn) {
        var done = function () {
            if (!$btn) { toast('تم النسخ'); return; }
            var html = $btn.html();
            $btn.addClass('copied').html('<i class="fa fa-check"></i> تم');
            setTimeout(function () { $btn.removeClass('copied').html(html); }, 1000);
        };
        if (navigator.clipboard && window.isSecureContext) {
            navigator.clipboard.writeText(text).then(done);
        } else {
            var $ta = $('<textarea>').val(text).css({ position: 'fixed', opacity: 0 }).appendTo('body');
            $ta[0].select();
            document.execCommand('copy');
            $ta.remove();
            done();
        }
    }

    function formData($form) {
        var o = {};
        $form.serializeArray().forEach(function (f) { o[f.name] = f.value; });
        $form.find('input[type=checkbox][name]').each(function () { o[this.name] = this.checked ? 1 : 0; });
        return o;
    }

    function exportUrl(what, filters) {
        return 'api.php?action=export&what=' + what + '&' + $.param(filters || {});
    }

    function openPrint(url) { window.open(url, '_blank'); }
    function downloadExport(what, filters) { window.location = exportUrl(what, filters); }

    // ------------------------------------------------------------ modal

    function modal(title, body, footer, size) {
        var $m = $('#modal');
        $m.removeData('handover hfp reopen');
        $m.find('.select2-hidden-accessible').select2('destroy');
        var bs = $m.data('bs.modal');
        if (bs) { bs.options.backdrop = true; bs.options.keyboard = true; }
        $m.find('.close').show();
        $m.find('.modal-dialog').attr('class', 'modal-dialog ' + (size || ''));
        $m.find('.modal-title').html(title);
        $m.find('.modal-body').html(body);
        $m.find('.modal-footer').html(footer === undefined ? '<button class="btn btn-default btn-action" data-dismiss="modal">إغلاق</button>' : footer);
        $m.modal('show');
        return $m;
    }

    function confirmBox(msg) {
        var d = $.Deferred();
        var $m = modal('<i class="fa fa-question-circle"></i> تأكيد', '<p>' + esc(msg) + '</p>',
            '<button class="btn btn-danger btn-action" id="cfYes">نعم</button><button class="btn btn-default btn-action" data-dismiss="modal">إلغاء</button>', 'modal-sm');
        // "نعم" بيقفل رسالة التأكيد وبعدين ينفّذ
        $m.find('#cfYes').one('click', function () { $m.modal('hide'); d.resolve(); });
        return d.promise();
    }

    function employeeSelect($el, opts) {
        opts = opts || {};
        $el.select2({
            dir: 'rtl', width: '100%', dropdownParent: opts.parent || $('#modal'), placeholder: opts.placeholder || 'اختر الموظف', allowClear: !!opts.allowClear,
            language: { noResults: function () { return 'لا توجد نتائج'; }, searching: function () { return 'جاري البحث...'; } },
            ajax: {
                url: 'api.php', dataType: 'json', delay: 250,
                data: function (p) { return { action: 'employees.list', q: p.term || '', active: '1', assignable: '1' }; },
                processResults: function (r) {
                    return {
                        results: r.data.filter(function (e) { return e.id != opts.exclude; }).slice(0, 50).map(function (e) {
                            return { id: e.id, text: e.name + (e.code ? ' (' + e.code + ')' : '') + (e.department ? ' - ' + e.department : '') };
                        })
                    };
                }
            }
        });
    }

    // ------------------------------------------------------------ list view (filters + table + pager)

    // ------------------------------------------------------------ عناصر الفلاتر (نفس شكل فلاتر صفحة الزيارات في الـ CMS)
    // كل فلتر في سطر لوحده، اسمه فوقه، وأزراره جنبه على طول

    function fItem(label, body, cls) {
        return '<div class="filter-item ' + (cls || '') + '"><label class="control-label">' + label + '</label>' + body + '</div>';
    }

    function fText(name, label, ph, ltr) {
        return fItem(label, '<div class="filter-inline"><div class="filter-field"><input class="form-control" name="' + name + '" placeholder="' + esc(ph || '') + '"' + (ltr ? ' dir="ltr"' : '') + ' autocomplete="off"></div>' +
            '<div class="btn-group"><button type="button" class="btn btn-danger f-clear" title="مسح"><i class="fa fa-times"></i> مسح</button>' +
            '<button type="button" class="btn btn-primary f-copy" title="نسخ"><i class="fa fa-copy"></i> نسخ</button>' +
            '<button type="button" class="btn btn-success f-paste" title="لصق"><i class="fa fa-paste"></i> لصق</button></div></div>', 'fw-text');
    }

    function fSelect(name, label, optionsHtml) {
        return fItem(label, '<div class="filter-inline"><div class="filter-field"><select class="form-control" name="' + name + '">' + optionsHtml + '</select></div>' +
            '<div class="btn-group"><button type="button" class="btn btn-danger f-clear" title="مسح"><i class="fa fa-times"></i> مسح</button></div></div>', 'fw-select');
    }

    // اختيارات جنب بعض (الكل / نعم / لا): items = [[القيمة, النص, all|on|off], ...]
    function fToggle(name, label, items, def) {
        return fItem(label, '<div class="btn-group btn-group-justified f-toggle">' + items.map(function (it) {
            var on = it[0] === def;
            return '<label class="btn btn-default btn-' + it[2] + (on ? ' active' : '') + '"><input type="radio" name="' + name + '" value="' + esc(it[0]) + '"' + (on ? ' checked' : '') + '> ' + esc(it[1]) + '</label>';
        }).join('') + '</div>', 'box-content fw-toggle');
    }

    function fDates(label) {
        return fItem(label, '<div class="filter-inline"><div class="filter-field f-dates"><span class="info-label">من</span><input class="form-control" type="date" name="from">' +
            '<span class="info-label">إلى</span><input class="form-control" type="date" name="to"></div>' +
            '<div class="btn-group"><button type="button" class="btn btn-primary f-today"><i class="fa fa-calendar-o"></i> اليوم</button>' +
            '<button type="button" class="btn btn-success f-month"><i class="fa fa-calendar"></i> هذا الشهر</button>' +
            '<button type="button" class="btn btn-danger f-clear-dates" title="مسح"><i class="fa fa-times"></i> مسح</button></div></div>', 'fw-dates');
    }

    // فلتر رقمي من / إلى (الأسماء: <prefix>_from و <prefix>_to)
    function fRange(label, prefix) {
        return fItem(label, '<div class="filter-inline"><div class="filter-field f-dates"><span class="info-label">من</span><input class="form-control" type="number" min="0" step="any" dir="ltr" name="' + prefix + '_from">' +
            '<span class="info-label">إلى</span><input class="form-control" type="number" min="0" step="any" dir="ltr" name="' + prefix + '_to"></div>' +
            '<div class="btn-group"><button type="button" class="btn btn-danger f-clear-dates" title="مسح"><i class="fa fa-times"></i> مسح</button></div></div>', 'fw-dates');
    }
    function ackToggle() {
        return fToggle('ack', 'توقيع الموظف', [['', 'الكل', 'all'], ['signed', 'تم التوقيع', 'on'], ['pending', 'جاري التوقيع', 'off']], '');
    }

    // ------------------------------------------------------------ فلاتر المواصفات (الحقول اللي متعلّم عليها «فلتر» في إعدادات الأصناف)
    function fieldKindOf(f) {
        if (f.input === 'item_ref') return 'ref';
        if (['checks', 'number', 'date'].indexOf(f.input) >= 0) return f.input;
        return f.options ? 'list' : 'text';
    }
    function specFilterFields(t) {
        var def = t ? typeDef(t) : null;
        return def && def.filters ? def.fields.filter(function (f) { return def.filters.indexOf(f.key) >= 0; }) : [];
    }
    // rows: بيانات الجدول، علشان القوايم تجيب كمان القيم القديمة اللي مش في الاختيارات
    function specFiltersHtml(t, rows, keep) {
        var fields = specFilterFields(t);
        if (!fields.length) return '';
        var clear = '<div class="btn-group"><button type="button" class="btn btn-danger sf-clear" title="مسح"><i class="fa fa-times"></i> مسح</button></div>';
        return '<div class="spec-filters"><div class="spec-filters-head"><i class="fa ' + typeDef(t).icon + '" style="color:' + typeColor(t) + '"></i> فلاتر ' + esc(typeDef(t).plural) +
            ' <small class="info-label">(تُحدَّد من إعدادات الأصناف)</small></div>' + fields.map(function (f) {
                var k = f.key, kind = fieldKindOf(f), n = 'sf_' + k, v = function (name) { return esc(keep[name] || ''); }, body;
                if (kind === 'number' || kind === 'date') {
                    var type = kind === 'date' ? 'date' : 'number';
                    body = '<div class="filter-field f-dates"><span class="info-label">من</span><input class="form-control sf" type="' + type + '" name="' + n + '__from" value="' + v(n + '__from') + '"' + (type === 'number' ? ' step="any" dir="ltr"' : '') + '>' +
                        '<span class="info-label">إلى</span><input class="form-control sf" type="' + type + '" name="' + n + '__to" value="' + v(n + '__to') + '"' + (type === 'number' ? ' step="any" dir="ltr"' : '') + '></div>';
                } else if (kind === 'list' || kind === 'checks') {
                    var opts = (f.options || []).slice();
                    rows.forEach(function (r) { if (r.type !== t) return; [].concat(r.specs && r.specs[k] || []).forEach(function (x) { if (x && opts.indexOf(x) < 0) opts.push(x); }); });
                    body = '<div class="filter-field"><select class="form-control sf" name="' + n + '">' + options(opts, keep[n] || '', kind === 'checks' ? 'الكل (أي شيء)' : 'الكل') + '</select></div>';
                } else {
                    var sug = (f.suggest || []).slice();
                    rows.forEach(function (r) { var x = r.type === t && r.specs && r.specs[k]; if (x && typeof x === 'string' && sug.indexOf(x) < 0) sug.push(x); });
                    body = '<div class="filter-field"><input class="form-control sf" name="' + n + '" list="sfl-' + k + '" value="' + v(n) + '" placeholder="اكتب كله أو جزء منه"' + (f.ltr ? ' dir="ltr"' : '') + ' autocomplete="off">' + datalist('sfl-' + k, sug.slice(0, 200)) + '</div>';
                }
                return fItem(esc(f.label) + (kind === 'checks' ? ' <small class="info-label">(الذي يحتوي على)</small>' : ''), '<div class="filter-inline">' + body + clear + '</div>', kind === 'number' || kind === 'date' ? 'fw-dates' : 'fw-select');
            }).join('') + '</div>';
    }
    // نفس spec_filter في api.php
    function specMatcher(t, vals) {
        var conds = [];
        specFilterFields(t).forEach(function (f) {
            var k = f.key, kind = fieldKindOf(f), a = vals['sf_' + k] || '', from = vals['sf_' + k + '__from'] || '', to = vals['sf_' + k + '__to'] || '';
            if (kind === 'number' || kind === 'date') { if (from !== '' || to !== '') conds.push([k, kind, from, to]); }
            else if (a !== '') conds.push([k, kind, a]);
        });
        return function (r) {
            return conds.every(function (c) {
                var v = r.specs ? r.specs[c[0]] : '';
                if (v === undefined || v === null) v = '';
                if (c[1] === 'checks') return [].concat(v).indexOf(c[2]) >= 0;
                if (c[1] === 'list') return String(v) === c[2];
                if (c[1] === 'number' || c[1] === 'date') {
                    if (v === '') return false;
                    var num = c[1] === 'number';
                    if (c[2] !== '' && (num ? +v < +c[2] : String(v) < c[2])) return false;
                    if (c[3] !== '' && (num ? +v > +c[3] : String(v) > c[3])) return false;
                    return true;
                }
                return String(v).toLowerCase().indexOf(c[2].toLowerCase()) >= 0;
            });
        };
    }
    function sfValues($c) {
        var o = {};
        $c.find('form.filters .sf').each(function () { if (this.value !== '') o[this.name] = this.value; });
        return o;
    }

    function listView(cfg) {
        var html = '<div class="page-head"><h3><i class="fa ' + cfg.icon + '"></i> ' + esc(cfg.title) + '</h3><div class="page-actions">' + (cfg.actions || '') + '</div></div>' + (cfg.before || '');
        var tabKey = cfg.tabKey || cfg.action;
        // تبويبات الأصناف فوق الفلاتر على طول، وأي صنف جديد من الإعدادات بيظهر لها تبويب لوحده
        if (cfg.tabs) html += '<div class="type-tabs"></div>';
        if (cfg.filters) {
            var open = S.filtersOpen[cfg.action] !== false;
            html += '<div class="panel panel-primary filters-panel"><div class="panel-heading f-head" role="button"><i class="fa fa-filter"></i> بحث <span class="f-count"></span>' +
                '<i class="fa fa-chevron-' + (open ? 'up' : 'down') + ' pull-left f-chevron"></i></div><div class="panel-body"' + (open ? '' : ' style="display:none"') + '><form class="filters" autocomplete="off">' +
                cfg.filters + (cfg.moreFilters ?
                    // «المزيد من الفلاتر»: الفلاتر الإضافية مستخبية لحد ما تدوس عليها
                    '<div class="more-toggle"><button type="button" class="btn btn-default btn-sm btn-action more-btn"><i class="fa fa-sliders"></i> المزيد من الفلاتر <span class="more-count"></span> <i class="fa fa-chevron-down more-chev"></i></button></div>' +
                    '<div class="more-filters" style="display:none">' + cfg.moreFilters + (cfg.tabs ? '<div class="spec-filters-wrap"></div>' : '') + '</div>'
                    : (cfg.tabs ? '<div class="spec-filters-wrap"></div>' : '')) + '<div class="filter-actions"><button class="btn btn-success btn-action" type="submit"><span class="glyphicon glyphicon-search"></span> بحث</button>' +
                ' <button class="btn btn-danger btn-action" type="reset"><i class="fa fa-times"></i> مسح الكل</button></div></form></div></div>';
        }
        if (cfg.tabAction) html += '<div class="tab-action"></div>';
        html += '<div class="box box-table"><div class="table-toolbar"><span class="records"></span><span class="toolbar-extra">' + (cfg.toolbar || '') + '</span></div>' +
            '<div class="table-scroll"><table class="table table-bordered table-hover data-table"><thead><tr></tr></thead><tbody></tbody></table></div>' +
            '<div class="pager-wrap"></div></div>';
        // off(): التبويبات بترسم الصفحة تاني من غير route، فمن غيرها الأزرار بتتربط مرتين («المزيد من الفلاتر» يفتح ويقفل في نفس الضغطة)
        var $c = $('#content').off().html(html);
        var all = [], rows = [], page = 0;
        // تبويبات النوع: تعرض في الجدول أصناف النوع المختار فقط بأعمدته الخاصة
        var tab = cfg.tabs ? (S.tabs[tabKey] || '') : '';

        // الأنواع الظاهرة: المفعّلة + أي نوع موجود في البيانات. لو نوع واحد بس، مفيش تبويبات والجدول بأعمدته على طول
        function visibleTypes() {
            return typeKeys().filter(function (t) { return (!cfg.tabFilter || cfg.tabFilter(t)) && (activeKeys().indexOf(t) >= 0 || all.some(function (r) { return r.type === t; })); });
        }

        function drawTabs() {
            if (!cfg.tabs) return;
            var vis = visibleTypes(), single = vis.length === 1;
            // صنف واحد بس: التبويب بتاعه بيظهر لوحده ومختار، من غير "الكل"
            if (single) tab = vis[0];
            if (tab && vis.indexOf(tab) < 0) tab = '';
            var ok = specMatcher(tab, sfValues($c));
            var count = function (t) { return all.filter(function (r) { return (!t || r.type === t) && (t !== tab || ok(r)); }).length; };
            var btn = function (t, icon, label) {
                var on = tab === t, style = on && t ? ' style="background:' + typeColor(t) + ';border-color:' + typeColor(t) + '"' : '';
                return '<button type="button" class="btn btn-lg btn-default' + (on ? ' active tab-' + (t || 'all') : '') + '"' + style + ' data-tab="' + t + '"><i class="fa ' + icon + '"></i> ' +
                    esc(label) + ' <span class="badge">' + count(t) + '</span></button>';
            };
            // لو الأنواع في أكتر من مجموعة (أجهزة، أثاث...) بيظهر اسم المجموعة قبل أنواعها، وأنواع كل مجموعة جنب بعض
            var gOrder = [];
            vis.forEach(function (t) { var g = typeDef(t).group || ''; if (gOrder.indexOf(g) < 0) gOrder.push(g); });
            vis = vis.slice().sort(function (a, b) { return gOrder.indexOf(typeDef(a).group || '') - gOrder.indexOf(typeDef(b).group || '') || vis.indexOf(a) - vis.indexOf(b); });
            var groups = vis.map(function (t) { return typeDef(t).group || ''; }), multiGroup = gOrder.length > 1;
            if (cfg.tabAction) { var ta = cfg.tabAction(tab); $c.find('.tab-action').html(ta).toggle(!!ta); }
            $c.find('.type-tabs').html((single ? '' : btn('', 'fa-th-large', 'الكل')) + vis.map(function (t, i) {
                return (multiGroup && (i === 0 || groups[i] !== groups[i - 1]) ? '<span class="tab-group">' + esc(groups[i] || 'أخرى') + '</span>' : '') + btn(t, typeDef(t).icon, typeDef(t).plural);
            }).join(''));
        }

        // فلاتر مواصفات تبويب الصنف المختار (بتتطبّق على الجدول على طول، ومع الإكسيل كمان)
        var sfTab = null;
        function drawSpecFilters() {
            if (!cfg.tabs || !cfg.filters || sfTab === tab) return;
            sfTab = tab;
            $c.find('.spec-filters-wrap').html(specFiltersHtml(tab, all, {}));
        }

        function draw() {
            drawSpecFilters();
            var ok = specMatcher(tab, sfValues($c));
            rows = (tab ? all.filter(function (r) { return r.type === tab; }) : all).filter(ok);
            $c.find('thead tr').html(typeof cfg.head === 'function' ? cfg.head(tab) : cfg.head);
            var pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
            page = Math.min(page, pages - 1);
            var slice = rows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
            var cols = $c.find('thead th').length;
            $c.find('tbody').html(slice.length ? slice.map(function (r) { return cfg.row(r, tab); }).join('') : '<tr><td colspan="' + cols + '" class="empty">لا توجد بيانات</td></tr>');
            $c.find('.records').text('عدد السجلات: ' + rows.length);
            var p = '';
            if (pages > 1) {
                p = '<ul class="pagination pagination-sm">';
                for (var i = 0; i < pages; i++) {
                    p += '<li class="' + (i === page ? 'active' : '') + '"><a href="#" data-page="' + i + '">' + (i + 1) + '</a></li>';
                }
                p += '</ul>';
            }
            $c.find('.pager-wrap').html(p);
            if (cfg.drawn) cfg.drawn($c, slice);
        }

        var applied = {};
        // عدد الفلاتر المستخدمة (بيظهر جنب "بحث" حتى لو الفلاتر مقفولة)
        function countIn($f) {
            var n = 0;
            $f.find('input[type=text], input:not([type]), select').not('.sf').each(function () { if ($(this).val()) n++; });
            $f.find('.spec-filters .filter-item').each(function () { if ($(this).find('.sf').filter(function () { return this.value !== ''; }).length) n++; });
            if ($f.find('[name=from]').val() || $f.find('[name=to]').val()) n++;
            $f.find('.f-toggle').each(function () { if (!$(this).find('input:checked').prop('defaultChecked')) n++; });
            return n;
        }
        function countFilters() {
            var n = countIn($c.find('form.filters')), m = cfg.moreFilters ? countIn($c.find('.more-filters')) : 0;
            $c.find('.f-count').html(n ? '<span class="badge">' + n + ' فلتر</span>' : '');
            $c.find('.more-count').html(m ? '<span class="badge">' + m + '</span>' : '');
        }
        function showMore(open) {
            S.moreOpen[cfg.action] = open;
            $c.find('.more-filters')[open ? 'slideDown' : 'slideUp'](150);
            $c.find('.more-chev').toggleClass('fa-chevron-up', open).toggleClass('fa-chevron-down', !open);
            $c.find('.more-btn').toggleClass('active', open);
        }
        $c.on('click', '.more-btn', function () { showMore(!$c.find('.more-filters').is(':visible')); });

        // فلاتر جاهزة جاية من رابط (مثلًا كارت "بانتظار التوقيع" في لوحة المتابعة)
        if (cfg.filters && S.preset && S.preset.view === location.hash.slice(1)) {
            $.each(S.preset.values, function (k, v) {
                var $in = $c.find('form.filters [name="' + k + '"]');
                if ($in.is(':radio')) {
                    $in.filter('[value="' + v + '"]').prop('checked', true);
                    $in.closest('.f-toggle').find('label').each(function () { $(this).toggleClass('active', $(this).find('input').prop('checked')); });
                } else $in.val(v);
            });
            S.preset = null;
        }
        // «المزيد من الفلاتر» مفتوحة لو كانت مفتوحة آخر مرة، أو لو فيها فلتر متطبّق (مثلًا جاي من لوحة المتابعة)
        if (cfg.moreFilters && (S.moreOpen[cfg.action] || countIn($c.find('.more-filters')))) {
            $c.find('.more-filters').show(); $c.find('.more-chev').toggleClass('fa-chevron-up', true).toggleClass('fa-chevron-down', false); $c.find('.more-btn').addClass('active');
        }

        function load() {
            if (cfg.filters) countFilters();
            var f = applied = cfg.filters ? formData($c.find('form.filters')) : {};
            $c.find('tbody').html('<tr><td colspan="20" class="empty"><i class="fa fa-spinner fa-spin"></i></td></tr>');
            return api(cfg.action, $.extend({}, cfg.params || {}, f), 'GET').then(function (data) { all = cfg.transform ? cfg.transform(data) : data; page = 0; drawTabs(); draw(); });
        }

        // تحديث في الخلفية: بالفلاتر اللي اتطبقت فعلًا (مش اللي لسه بتتكتب)، من غير ما يمدد الجلسة
        function sync() {
            return api(cfg.action, $.extend({}, cfg.params || {}, applied), 'GET', true).then(function (data) {
                if (!$.contains(document, $c[0])) return;
                var y = window.pageYOffset, x = $c.find('.table-scroll').scrollLeft();
                var checked = $c.find('tbody input[type=checkbox]:checked').map(function () { return this.value; }).get();
                all = cfg.transform ? cfg.transform(data) : data;
                drawTabs();
                draw();
                if (checked.length) {
                    $c.find('tbody input[type=checkbox]').filter(function () { return checked.indexOf(this.value) >= 0; }).prop('checked', true).trigger('change');
                }
                $c.find('.table-scroll').scrollLeft(x);
                window.scrollTo(window.pageXOffset, y);
            });
        }

        $c.on('click', '.type-tabs [data-tab]', function () {
            tab = String($(this).data('tab'));
            S.tabs[tabKey] = tab;
            page = 0;
            drawTabs();
            draw();
            countFilters();
        });

        $c.on('submit', 'form.filters', function (e) { e.preventDefault(); load(); });
        $c.on('reset', 'form.filters', function () {
            setTimeout(function () {
                $c.find('.f-toggle label').each(function () { $(this).toggleClass('active', $(this).find('input').prop('checked')); });
                load();
            });
        });
        $c.on('click', '.f-head', function () {
            var $b = $c.find('.filters-panel .panel-body'), open = !$b.is(':visible');
            $b.slideToggle(150);
            $(this).find('.f-chevron').toggleClass('fa-chevron-up', open).toggleClass('fa-chevron-down', !open);
            S.filtersOpen[cfg.action] = open;
        });
        // الاختيارات والقوايم بتطبّق على طول، والنص بيتطبّق بـ Enter أو زرار بحث
        $c.on('change', '.f-toggle input', function () {
            $(this).closest('.f-toggle').find('label').removeClass('active');
            $(this).closest('label').addClass('active');
            load();
        });
        $c.on('change', 'form.filters select:not(.sf), form.filters input[type=date]:not(.sf), form.filters input[type=number]:not(.sf)', function () { load(); });
        // فلاتر المواصفات بتفلتر البيانات اللي اتحمّلت على طول من غير ما تكلّم السيرفر
        var sfTimer;
        var sfApply = function () { countFilters(); page = 0; drawTabs(); draw(); };
        $c.on('change', 'form.filters .sf', sfApply);
        $c.on('input', 'form.filters input.sf', function () { clearTimeout(sfTimer); sfTimer = setTimeout(sfApply, 250); });
        $c.on('click', '.sf-clear', function () { $(this).closest('.filter-inline').find('.sf').val(''); sfApply(); });
        $c.on('click', '.f-clear', function () { $(this).closest('.filter-inline').find('input, select').val(''); load(); });
        $c.on('click', '.f-clear-dates', function () { $(this).closest('.filter-inline').find('input').val(''); load(); });
        $c.on('click', '.f-today', function () { $(this).closest('.filter-inline').find('input').val(S.meta.today); load(); });
        $c.on('click', '.f-month', function () {
            var t = S.meta.today, last = new Date(+t.slice(0, 4), +t.slice(5, 7), 0).getDate();
            $(this).closest('.filter-inline').find('[name=from]').val(t.slice(0, 8) + '01');
            $(this).closest('.filter-inline').find('[name=to]').val(t.slice(0, 8) + ('0' + last).slice(-2));
            load();
        });
        $c.on('click', '.f-copy', function () {
            var v = $(this).closest('.filter-inline').find('input').val();
            if (v) copyText(v, $(this)); else toast('الخانة فارغة', 'warning');
        });
        $c.on('click', '.f-paste', function () {
            var $in = $(this).closest('.filter-inline').find('input');
            if (navigator.clipboard && navigator.clipboard.readText && window.isSecureContext) {
                navigator.clipboard.readText().then(function (t) { $in.val(String(t || '').trim()); load(); }, function () { $in.focus(); toast('اسمح بالوصول للحافظة، أو الصق بـ Ctrl+V', 'warning'); });
            } else { $in.focus(); toast('الصق بـ Ctrl+V في الخانة', 'warning'); }
        });
        $c.on('click', '.pager-wrap a', function (e) { e.preventDefault(); page = +$(this).data('page'); draw(); });
        $c.on('click', '[data-export]', function () {
            downloadExport($(this).data('export'), $.extend({}, cfg.params || {}, cfg.filters ? formData($c.find('form.filters')) : {}, tab ? { type: tab } : {}));
        });
        if (cfg.init) cfg.init($c);
        load();
        return { reload: load, sync: sync, rows: function () { return rows; }, tab: function () { return tab; }, $c: $c };
    }

    // ------------------------------------------------------------ views

    var current = null;
    var views = {};

    views.dashboard = function (background) {
        if (!background) $('#content').html('<div class="empty"><i class="fa fa-spinner fa-spin"></i></div>');
        return api('dashboard', null, 'GET', !!background).then(function (d) {
            if (background && current) return;
            var st = d.by_status;
            // كل كارت بلون ثابت (نفس ألوان الحالات في صفحة الأصول)
            var kpi = function (num, lbl, icon, href, preset, color, unit) {
                return '<a class="vs-kpi kpi-c' + (num && num !== '0' ? '' : ' zero') + '" style="--kc:' + color + '" href="' + (href || '#') + '"' + (preset ? " data-preset='" + esc(JSON.stringify(preset)) + "'" : '') + '>' +
                    '<span class="kpi-ico"><i class="fa ' + icon + '"></i></span><span class="num">' + esc(num) + (unit ? ' <small class="kpi-unit">' + esc(unit) + '</small>' : '') + '</span><span class="lbl">' + esc(lbl) + '</span></a>';
            };
            var html = '<div class="page-head"><h3><i class="fa fa-dashboard"></i> لوحة المتابعة</h3><div class="page-actions">' +
                (has('handover') ? '<button class="btn btn-primary btn-action" data-act="assign"><i class="fa fa-plus"></i> تسليم عهدة جديدة</button>' : '') + '</div></div>';
            var dashTypes = typeKeys().filter(function (t) { return activeKeys().indexOf(t) >= 0 || d.by_type.some(function (x) { return x.type === t && x.total > 0; }); });
            setMaintBadge(d.maint_new);
            // كارت مقسوم: رقم إجمالي، وتحته أجزاؤه كل جزء بلونه (مع الموظفين = في الخدمة + جاري التوقيع، هالك + مفقودة)
            // total = null: كارت بعنوان فقط وأجزاء غير قابلة للجمع (الصيانة: أجهزة جاري صيانتها + طلبات مفتوحة)
            // الجزء: [العدد، الاسم، الأيقونة، اللون، الحالة] أو بعدها [الصفحة، الفلتر] لجزء يفتح صفحة أخرى
            var split = function (total, lbl, icon, color, parts, cls) {
                var noTotal = total === null;
                return '<div class="vs-kpi kpi-c kpi-split' + (cls ? ' ' + cls : '') + (noTotal ? ' no-total' : total ? '' : ' zero') + '" style="--kc:' + color + '"><span class="kpi-ico"><i class="fa ' + icon + '"></i></span>' +
                    (noTotal ? '' : '<span class="num">' + total + '</span>') + '<span class="lbl">' + lbl + '</span>' +
                    '<span class="kpi-parts">' + parts.map(function (x) {
                        var href = x[5] !== undefined ? x[5] : '#custody', preset = x[5] !== undefined ? x[6] : { status: x[4] };
                        return '<a href="' + (href || '#') + '" style="--kc:' + x[3] + '"' + (preset ? ' data-preset=\'' + esc(JSON.stringify(preset)) + '\'' : '') + '><i class="fa ' + x[2] + '"></i> <b>' + x[0] + '</b> ' + x[1] + '</a>';
                    }).join('') + '</span></div>';
            };
            var sv = st[ST.service] || 0, sg = st[ST.sign] || 0, sc = st[ST.scrap] || 0, lo = st[ST.lost] || 0;
            // الترتيب: الصف الأول العدد والأماكن والقيمة، والتاني الصيانة وطلباتها جنب بعض، والهالك والمفقود
            html += '<div class="vs-kpi-grid kpi-6">' +
                kpi(d.items_total, 'إجمالي الأصول', 'fa-cubes', '#custody', {}, DASH_C.total) +
                split(sv + sg, 'مع الموظفين', 'fa-user', DASH_C.service, [[sv, 'في الخدمة', 'fa-check', DASH_C.service, ST.service], [sg, 'جاري التوقيع', 'fa-pencil', DASH_C.sign, ST.sign]]) +
                kpi(st[ST.store] || 0, 'في المخزن', 'fa-archive', '#custody', { status: ST.store }, DASH_C.store) +
                kpi(money(d.assets_value), 'قيمة الأصول', 'fa-money', '#custody', {}, DASH_C.value, 'ج.م') +
                split(null, 'الصيانة', 'fa-wrench', DASH_C.maint, [[st[ST.maint] || 0, 'جاري الصيانة', 'fa-wrench', DASH_C.maint, ST.maint],
                    [d.maint_open, 'طلبات صيانة مفتوحة', 'fa-ticket', DASH_C.maint, null, canExecMaint() ? '#reqexec' : '', canExecMaint() ? { status: 'open' } : null]], 'kpi-half') +
                split(sc + lo, 'هالك / مفقودة', 'fa-exclamation-triangle', DASH_C.out, [[sc, 'هالك', 'fa-chain-broken', DASH_C.out, ST.scrap], [lo, 'مفقودة', 'fa-question-circle', DASH_C.lost, ST.lost]], 'kpi-half') +
                '</div>';
            html += '<div class="dash-grid three">';
            // الأصناف حسب النوع: شريط سميك مقسوم والرقم جوه كل جزء، وتحته نفس الأرقام مكتوبة بلونها (من غير مفتاح ألوان منفصل)
            var seg = function (n, lbl, color) { return [n, color, lbl]; };
            if (dashTypes.length > 1) html += '<div class="vs-chart-card"><div class="vs-group-label">الأصناف حسب النوع</div>' +
                stackTable(d.by_type.map(function (c) {
                    var other = (+c.sign || 0) + (+c.maint || 0);
                    return { name: c.name, segs: [seg(+c.service, 'في الخدمة', DASH_C.service), seg(+c.store, 'في المخزن', DASH_C.store), seg(other, 'أخرى (جاري التوقيع / الصيانة)', DASH_C.other)] };
                })) + '</div>';
            html += '<div class="vs-chart-card"><div class="vs-group-label">الأصول حسب القسم</div>' + stackTable(d.by_department.map(function (c) {
                return { name: c.name, segs: [seg(+c.n, +c.n === 1 ? 'صنف' : 'أصناف', DASH_C.store)], extra: money(c.value) + ' ج.م' };
            })) + '</div>';
            html += '</div>';
            $('#content').html(html);
        });
    };

    // ألوان لوحة المتابعة (نفس ألوان الحالات في صفحة الأصول)
    var DASH_C = { total: '#1d2733', service: '#2fa84f', store: '#0093e9', sign: '#7b5ea7', maint: '#f39c12', out: '#c0392b', lost: '#6c757d', other: '#8a94a3',
        lifeIn: '#2fa84f', lifeOut: '#c0392b', value: '#13a8a8' };
    // شريط مقسوم سميك: كل جزء بلونه والرقم مكتوب جواه، وتحته الأرقام والكلام بنفس اللون. العرض بالنسبة لأكبر إجمالي
    function stackTable(list) {
        if (!list.length) return '<div class="vs-chart-empty">لا توجد بيانات</div>';
        var tot = function (r) { return r.segs.reduce(function (a, x) { return a + x[0]; }, 0); };
        var max = Math.max.apply(null, list.map(tot)) || 1;
        return '<div class="sbars">' + list.map(function (r) {
            var on = r.segs.filter(function (x) { return x[0] > 0; });
            return '<div class="sbar-row"><div class="sbar-head"><b>' + esc(r.name) + '</b>' + (r.segs.length > 1 ? '<span class="sbar-total">الإجمالي ' + tot(r) + '</span>' : '') + '</div>' +
                '<div class="sbar-track">' + on.map(function (x) {
                    return '<span style="width:' + (x[0] / max * 100) + '%;background:' + x[1] + '" title="' + esc(x[0] + ' ' + x[2]) + '">' + x[0] + '</span>';
                }).join('') + '</div>' +
                '<div class="sbar-note">' + on.map(function (x) { return '<span style="color:' + x[1] + '"><b>' + x[0] + '</b> ' + esc(x[2]) + '</span>'; }).join('') +
                (r.extra ? '<span class="sbar-extra">' + esc(r.extra) + '</span>' : '') + '</div></div>';
        }).join('') + '</div>';
    }
    // rest = لون الجزء الباقي من الشريط
    // الحالات اللي الصنف ممكن يتنقل لها من صفحة الأصول:
    // اللي في المخزن: تسليم لموظف (بسند تسليم)، أو هالك / مفقودة. الهالك: يرجع المخزن. المفقودة: يرجّعها مدير النظام.
    // اللي مع موظف (في الخدمة): مرتجع للمخزن أو هالك أو مفقودة (بسند مرتجع للصنف ده لوحده).
    // جاري التوقيع، وجاري الصيانة، والمرتجع اللي مستني توقيع: مفيش تغيير لحد ما المرحلة تخلص
    function statusTargets(i) {
        var held = !!i.holder_id;
        // مع موظف: بسند ارتجاع (صلاحية «ارتجاع عهدة»)
        if (held) return i.status === ST.service && !+i.pending_return && has('ret') ? [ST.store, ST.scrap, ST.lost] : [];
        // في المخزن: تسليم («تسليم عهدة») أو هالك / مفقود («تغيير الحالة»)
        if (i.status === ST.store) return (has('handover') ? [ST.service] : []).concat(has('item_status') ? [ST.scrap, ST.lost] : []);
        if (i.status === ST.scrap) return has('item_status') ? [ST.store] : [];
        if (i.status === ST.lost) return has('item_restore') ? [ST.store] : [];
        return [];
    }
    function changeStatus(i, to) {
        if (to === ST.service) { assignDialog({ item: i.id }); return; }
        // مع موظف: سند مرتجع للصنف ده لوحده، والحالة بعد توقيع المرتجع متحددة مسبقًا
        if (i.holder_id) {
            var one = [$.extend({}, i, { id: i.custody_id, item_id: i.id, item_name: i.name, item_status: i.status, employee_id: i.holder_id, employee_name: i.holder_name, preset_status: to })];
            if (to !== ST.store) { returnDialog(one, false); return; }
            // «استلام» بالجملة: كل اللي مع الموظف وينفع يرجع، والصنف اللي اتضغط عليه متحدد، وتحدد معاه الباقي
            api('employees.get', { id: i.holder_id }, 'GET').then(function (d) {
                var ok = d.custody.filter(function (c) { return !c.in_handover_id && c.item_status === ST.service && !+c.pending_return; })
                    .map(function (c) { return $.extend({ employee_id: i.holder_id, employee_name: d.employee.name, checked: +c.id === +i.custody_id }, c); });
                returnDialog(ok.length > 1 ? ok : one, false, { pick: ok.length > 1 });
            }, function () { returnDialog(one, false); });
            return;
        }
        var $m = modal('<i class="fa fa-exchange"></i> تغيير حالة الصنف', '<p>' + esc(i.code) + ' — ' + esc(i.name) + ': ' + statusLabel(i.status) + ' <i class="fa fa-arrow-left"></i> ' + statusLabel(to) + '</p>' +
            '<form id="stForm"><div class="form-group"><label>ملاحظة (اختياري)</label><input class="form-control" name="notes" maxlength="500" placeholder="' + (to === ST.store ? 'مثال: تم إصلاحه' : 'مثال: كسر في الشاشة / فُقد أثناء النقل') + '"></div></form>',
            '<button class="btn btn-primary btn-action" id="stSave"><i class="fa fa-check"></i> تغيير الحالة</button><button class="btn btn-default btn-action" data-dismiss="modal">إلغاء</button>', 'modal-sm');
        $m.find('#stSave').on('click', function () {
            var $b = $(this).prop('disabled', true);
            api('items.set_status', { id: i.id, status: to, notes: $m.find('[name=notes]').val() }).then(function () {
                $m.modal('hide'); toast('أصبحت حالة ' + i.code + ': ' + to); refresh();
            }).always(function () { $b.prop('disabled', false); });
        });
    }

    // صفحة الأصول: كل أصول المؤسسة في جدول واحد. اللي اتسلّم لموظف بيبان معاه سند التسليم والتوقيع واسم الموظف في عمود «العهدة»،
    // واللي مااتسلّمش لحد بيبان «لا يوجد (ملكية المؤسسة)»
    views.custody = function () {
        current = listView({
            title: 'الأصول', icon: 'fa-cubes', action: 'items.list', tabs: true,
            // لا أزرار عامة (تسليم عهدة / ارتجاع المحدد / نقل المحدد): كل إجراء من عمود «إجراءات» في صف الأصل
            // زرار «إضافة <الصنف>» بيظهر تحت الفلاتر لما تفتح تبويب الصنف نفسه، مش زرار لكل صنف فوق
            tabAction: function (t) {
                return has('item_add') && t ? '<button class="btn btn-primary btn-action" data-act="item-edit" data-type="' + t + '"><i class="fa fa-plus"></i> إضافة ' + esc(typeDef(t).label) + '</button>' : '';
            },
            // الظاهر فلترين بس: الموظف والإدارة. والباقي فلتر لكل عمود من أعمدة الجدول جوه «المزيد من الفلاتر»
            filters:
                fText('holder', 'الموظف', 'اسم الموظف أو كوده') +
                fSelect('department', 'الإدارة', options(S.lookups.departments, '', 'كل الإدارات')),
            moreFilters:
                // بنفس ترتيب أعمدة الجدول: كل فلتر قصاده عمود
                fText('code', 'كود الأصل', 'مثال: LT-00012', true) +
                fText('item', 'الصنف', 'الماركة أو الموديل أو أي مواصفة') +
                fToggle('kind', 'العهدة', [['', 'الكل', 'all'], ['custody', 'مع موظفين', 'on'], ['org', 'لا يوجد (ملكية المؤسسة)', 'off']], '') +
                fText('serial', keyLabel(''), 'اكتب الرقم كله أو جزء منه', true) +
                fRange('القيمة (جنيه مصري)', 'val') +
                lifeToggle() +
                fSelect('status', 'الحالة', options(S.meta.statuses, '', 'كل الحالات')) +
                fDates('تاريخ الحالة') +
                fText('doc', 'سند التسليم', 'رقم السند', true) +
                ackToggle(),
            toolbar: (has('excel_export') ? '<button class="btn btn-success btn-sm btn-action" data-export="items"><i class="fa fa-file-excel-o"></i> Excel</button>' : ''),
            head: function (t) {
                // العهدة بعد الصنف مباشرة، وبلا عمود «الحالة الفنية» حاليًا
                return '<th>كود الأصل</th>' + (t ? '<th>الصنف</th><th>العهدة</th>' + typeHeads(t) : '<th>النوع</th><th>الصنف</th><th>العهدة</th><th>' + keyLabel('') + '</th><th>المواصفات والملحقات</th>') +
                    '<th>القيمة</th><th>العمر الافتراضي</th><th>الحالة</th><th>سند التسليم</th><th>إجراءات</th>';
            },
            row: function (i, t) {
                var held = !!i.holder_id, open = held && !+i.pending_return, lost = i.status === ST.lost, inMaint = i.status === ST.maint;
                var holder = '<td class="holder-cell">' + holderCell(i.holder_id, i.holder_name, i.holder_department) + '</td>';
                // عمود الحالة للعرض فقط، وكل تغيير للحالة من «إجراءات»
                // وتحت الحالة تاريخها (من يوم ما الصنف أخذ حالته الحالية)
                var st = (held ? custodyStatusCell($.extend({}, i, { item_status: i.status, no_sign_sub: 1 })) : statusLabel(i.status)) +
                    (i.status_at ? '<small class="st-sub st-date"><i class="fa fa-calendar-o"></i> <bdi>' + esc(String(i.status_at).slice(0, 10)) + '</bdi></small>' : ''), to = statusTargets(i);
                return '<tr class="' + (lost ? 'row-lost' : i.life_alert ? 'row-life-' + i.life_state : '') + '">' +
 
                    '<td class="key"><a href="#" data-act="item" data-id="' + i.id + '">' + esc(i.code) + '</a></td>' +
                    (t ? '<td>' + esc(i.name) + '</td>' + holder + typeCells(i, t)
                        : '<td>' + typeBadge(i) + '</td><td>' + esc(i.name) + '</td>' + holder + '<td dir="ltr">' + esc(i.serial_no || '-') + '</td><td class="details-cell">' + itemDetails(i) + '</td>') +
                    // «جنيه مصري» بجوار كل قيمة
                    '<td class="nowrap">' + (i.value !== null && i.value !== '' && i.value !== undefined ? money(i.value) + ' <small class="info-label">جنيه مصري</small>' : '-') + '</td><td>' + lifeCell(i) + '</td><td>' + st + '</td>' +
                    // سند التسليم، وتحته «جاري التوقيع» أو «تم التوقيع» وتاريخ التوقيع
                    '<td class="doc-cell">' + (held ? '<a href="#" data-act="handover" data-id="' + i.out_handover_id + '">' + esc(i.out_doc_no) + '</a><br>' + ackLabel(i.out_ack_at, i.out_paper_on, true) : '-') + '</td>' +
                    '<td class="nowrap"><button class="btn btn-default btn-xs" data-act="item" data-id="' + i.id + '"><i class="fa fa-history"></i> السجل</button> ' +
                    // المفقودة: مفيش أي إجراء غير إن مدير النظام يرجعها للمخزن
                    (lost ? (has('item_restore') ? '<button class="btn btn-default btn-xs" data-act="item-restore" data-id="' + i.id + '" data-code="' + esc(i.code) + '"><i class="fa fa-undo"></i> إرجاع للمخزن</button>' : '') :
                        (has('item_edit') ? '<button class="btn btn-primary btn-xs" data-act="item-edit" data-id="' + i.id + '"><i class="fa fa-pencil"></i> تعديل</button> ' : '') +
                        // «تسليم» للي في المخزن، و«استلام» مكانه للي مع موظف (سند مرتجع للمخزن)
                        (to.indexOf(ST.service) >= 0 ? '<button class="btn btn-success btn-xs" data-act="assign" data-item="' + i.id + '"><i class="fa fa-share"></i> تسليم</button> ' : '') +
                        (held && to.indexOf(ST.store) >= 0 ? '<button class="btn btn-warning btn-xs" data-st-to="' + esc(ST.store) + '" data-id="' + i.id + '" title="استلام الصنف من الموظف بسند مرتجع إلى المخزن"><i class="fa fa-reply"></i> استلام</button> ' : '') +
                        // نقل لموظف آخر: سند مرتجع من الحالي وسند تسليم للجديد
                        (open && i.status === ST.service && has('transfer') ? '<button class="btn btn-primary btn-xs" data-transfer="' + i.id + '" title="نقل الصنف لموظف آخر"><i class="fa fa-random"></i> نقل</button> ' : '') +
                        (!held && to.indexOf(ST.store) >= 0 ? '<button class="btn btn-default btn-xs" data-st-to="' + esc(ST.store) + '" data-id="' + i.id + '"><i class="fa fa-archive"></i> إرجاع للمخزن</button> ' : '') +
                        (to.indexOf(ST.scrap) >= 0 ? '<button class="btn btn-danger btn-xs" data-st-to="' + esc(ST.scrap) + '" data-id="' + i.id + '"' + (held ? ' title="استلام من الموظف بسند مرتجع، ويصبح هالكًا بعد التوقيع"' : '') + '><i class="fa fa-chain-broken"></i> هالك</button> ' : '') +
                        (to.indexOf(ST.lost) >= 0 ? '<button class="btn btn-default btn-xs" data-st-to="' + esc(ST.lost) + '" data-id="' + i.id + '"' + (held ? ' title="بسند مرتجع من الموظف، ويصبح مفقودًا بعد التوقيع"' : '') + '><i class="fa fa-question-circle"></i> مفقود</button> ' : '') +
                        (has('item_delete') && !held ? '<button class="btn btn-danger btn-xs" data-act="item-delete" data-id="' + i.id + '"><i class="fa fa-trash"></i></button>' : '')) + '</td></tr>';
            },
            init: function ($c) {
                // تغيير الحالة من أزرار «إجراءات»: استلام / إرجاع للمخزن / هالك / مفقود
                var rowOf = function (id) { return current.rows().filter(function (r) { return +r.id === +id; })[0]; };
                $c.on('click', '[data-st-to]', function () { var r = rowOf($(this).data('id')); if (r) changeStatus(r, $(this).data('st-to')); });
                $c.on('click', '[data-transfer]', function () {
                    var r = rowOf($(this).data('transfer'));
                    if (r) returnDialog([$.extend({}, r, { id: r.custody_id, item_id: r.id, item_name: r.name, item_status: r.status, employee_id: r.holder_id, employee_name: r.holder_name })], true);
                });
            }
        });
    };

    // ------------------------------------------------------------ إعدادات الأصناف (أنواع الأصناف وحقولها)

    function refreshMeta() {
        return api('auth.me', null, 'GET').then(function (d) { S.meta = d; return d; });
    }

    views.types = function () {
        current = null;
        $('#content').off().html('<div class="empty"><i class="fa fa-spinner fa-spin"></i></div>');
        api('types.list', null, 'GET').then(function (d) {
            var types = d.types;
            var html = '<div class="page-head"><h3><i class="fa fa-sliders"></i> إعدادات الأصناف</h3><div class="page-actions">' +
                '<button class="btn btn-primary btn-action" data-act="type-edit"><i class="fa fa-plus"></i> إضافة صنف جديد</button></div></div>' +
                '<p class="info-label">هنا تُحدَّد أنواع الأصول (أجهزة، أثاث، أي شيء)، ولكل نوع البيانات التي تُسجَّل له. كل صنف يُضاف هو أصل للمؤسسة، وإذا سُلّم لموظف يصبح عهدة معه حتى يُرجَع. الصنف المتوقف لا يظهر في الإضافة ولا التسليم، وتبقى أصنافه القديمة محفوظة.</p>' +
                '<div class="box box-table"><div class="table-scroll"><table class="table table-bordered data-table types-table"><thead><tr>' +
                '<th>الترتيب</th><th>الصنف</th><th>المجموعة</th><th>بادئة الكود</th><th>الحقول</th><th>العمر الافتراضي</th><th>المسجل منه</th><th>الحالة</th><th>إجراءات</th></tr></thead><tbody>' +
                types.map(function (t, i) {
                    return '<tr class="' + (t.active ? '' : 'row-returned') + '"><td class="nowrap">' +
                        '<button class="btn btn-default btn-xs" data-act="type-move" data-key="' + t.key + '" data-dir="-1"' + (i ? '' : ' disabled') + '><i class="fa fa-arrow-up"></i></button> ' +
                        '<button class="btn btn-default btn-xs" data-act="type-move" data-key="' + t.key + '" data-dir="1"' + (i < types.length - 1 ? '' : ' disabled') + '><i class="fa fa-arrow-down"></i></button></td>' +
                        '<td><span class="type-badge" style="background:' + esc(t.color) + '"><i class="fa ' + esc(t.icon) + '"></i> ' + esc(t.label) + '</span><br><small class="info-label">' + esc(t.plural) + '</small></td>' +
                        '<td>' + esc(t.group) + '</td><td dir="ltr">' + esc(t.prefix) + '-00001</td>' +
                        '<td class="details-cell"><b>' + t.fields.length + '</b> حقل<br><small class="info-label">' + esc(t.fields.slice(0, 6).map(function (f) { return f.label; }).join('، ')) + (t.fields.length > 6 ? '…' : '') + '</small></td>' +
                        '<td>' + (t.life_months ? esc(lifeText(t.life_months)) : '<span class="info-label">-</span>') + '</td>' +
                        '<td>' + t.items_count + '</td>' +
                        '<td>' + (t.active ? '<span class="label label-success">مفعّل</span>' : '<span class="label label-default">متوقف</span>') + '</td>' +
                        '<td class="nowrap"><button class="btn btn-primary btn-xs" data-act="type-edit" data-key="' + t.key + '"><i class="fa fa-pencil"></i> تعديل البيانات والحقول</button> ' +
                        '<button class="btn btn-' + (t.active ? 'warning' : 'success') + ' btn-xs" data-act="type-toggle" data-key="' + t.key + '"><i class="fa fa-power-off"></i> ' + (t.active ? 'إيقاف' : 'تفعيل') + '</button> ' +
                        (t.items_count ? '' : '<button class="btn btn-danger btn-xs" data-act="type-delete" data-key="' + t.key + '" title="حذف"><i class="fa fa-trash"></i></button>') + '</td></tr>';
                }).join('') + '</tbody></table></div></div>';
            var $c = $('#content').html(html);
            var byKey = function (k) { return types.filter(function (t) { return t.key === k; })[0]; };
            $c.on('click', '[data-act=type-edit]', function (e) { e.stopImmediatePropagation(); typeForm(d, $(this).data('key') ? byKey($(this).data('key')) : null); });
            $c.on('click', '[data-act=type-toggle]', function (e) {
                e.stopImmediatePropagation();
                var t = byKey($(this).data('key'));
                api('types.save', { key: t.key, def: $.extend({}, t, { active: t.active ? 0 : 1 }) }).then(function () {
                    toast(t.active ? 'أُوقف «' + t.label + '»' : 'فُعّل «' + t.label + '»');
                    refreshMeta().then(views.types);
                });
            });
            $c.on('click', '[data-act=type-move]', function (e) {
                e.stopImmediatePropagation();
                var keys = types.map(function (t) { return t.key; }), i = keys.indexOf($(this).data('key')), j = i + (+$(this).data('dir'));
                keys.splice(j, 0, keys.splice(i, 1)[0]);
                api('types.reorder', { keys: keys }).then(function () { refreshMeta().then(views.types); });
            });
            $c.on('click', '[data-act=type-delete]', function (e) {
                e.stopImmediatePropagation();
                var t = byKey($(this).data('key'));
                confirmBox('حذف الصنف «' + t.label + '» نهائيًا؟').then(function () {
                    api('types.delete', { key: t.key }).then(function () { $('#modal').modal('hide'); toast('تم الحذف'); refreshMeta().then(views.types); });
                });
            });
        });
    };

    function typeFieldRow(f, d) {
        var kinds = $.extend({}, d.kinds), locked = f.system || f.kind === 'ref';
        if (f.kind === 'ref') kinds.ref = 'ربط بصنف آخر';
        var withOpts = ['list', 'checks', 'suggest'].indexOf(f.kind) >= 0;
        var cb = function (cls, on, disabled, title) {
            return '<td><input type="checkbox" class="' + cls + '"' + (on ? ' checked' : '') + (disabled ? ' disabled' : '') + (title ? ' title="' + title + '"' : '') + '></td>';
        };
        return '<tr data-key="' + esc(f.key || '') + '" data-system="' + (f.system ? 1 : 0) + '">' +
            '<td class="nowrap"><button type="button" class="btn btn-default btn-xs f-up"><i class="fa fa-arrow-up"></i></button><button type="button" class="btn btn-default btn-xs f-down"><i class="fa fa-arrow-down"></i></button></td>' +
            '<td><input class="form-control input-sm f-label" value="' + esc(f.label || '') + '" placeholder="مثال: نوع الطباعة"></td>' +
            '<td><select class="form-control input-sm f-kind"' + (locked ? ' disabled' : '') + '>' + options(Object.keys(kinds).map(function (k) { return { value: k, text: kinds[k] }; }), f.kind) + '</select>' +
            '<textarea class="form-control input-sm f-options" rows="3" placeholder="كل اختيار في سطر"' + (withOpts ? '' : ' style="display:none"') + '>' + esc((f.options || []).join('\n')) + '</textarea>' +
            (f.system ? '<small class="info-label">حقل أساسي: به يُعرَّف الصنف ولا يتكرر</small>' : '') + (f.has_rule ? '<small class="info-label">له شرط تحقق جاهز</small>' : '') + '</td>' +
            cb('f-required', f.required) + cb('f-in_name', f.in_name, f.kind === 'checks', 'الاختيار المتعدد لا يدخل في الاسم') + cb('f-in_summary', f.in_summary) + cb('f-in_columns', f.in_columns) + cb('f-in_filters', f.in_filters) + cb('f-ltr', f.ltr) +
            '<td>' + (f.system ? '<span class="label label-default">أساسي</span>' : '<button type="button" class="btn btn-danger btn-xs f-del" title="حذف الحقل"><i class="fa fa-times"></i></button>') + '</td></tr>';
    }

    function typeForm(d, t) {
        var isNew = !t;
        t = t || { key: '', label: '', plural: '', group: 'أجهزة', icon: 'fa-cube', color: d.colors[1], prefix: '', active: true, items_count: 0,
            fields: [{ key: 'serial_no', label: 'الرقم التسلسلي (S/N)', kind: 'text', options: [], required: false, ltr: true, in_columns: true, system: true }] };
        var groups = d.groups.concat(d.types.map(function (x) { return x.group; })).filter(function (g, i, a) { return g && a.indexOf(g) === i; });
        var body = '<form id="typeForm" class="row">' +
            fg(4, 'اسم الصنف *', '<input class="form-control" name="label" required value="' + esc(t.label) + '" placeholder="مثال: طابعة">') +
            fg(4, 'الاسم في التبويبات (جمع)', '<input class="form-control" name="plural" value="' + esc(t.plural) + '" placeholder="مثال: الطابعات">') +
            fg(4, 'المجموعة', '<input class="form-control" name="group" list="dlGroups" value="' + esc(t.group) + '">' + datalist('dlGroups', groups)) +
            fg(4, 'بادئة الكود *', '<input class="form-control" name="prefix" dir="ltr" maxlength="5" required value="' + esc(t.prefix) + '" placeholder="PRN"><small class="info-label">الأكواد الجديدة: <span dir="ltr" id="tpPrefix">' + esc(t.prefix || 'XX') + '-00001</span></small>') +
            fg(8, 'الأيقونة', '<div class="icon-pick">' + d.icons.map(function (ic) {
                return '<button type="button" class="btn btn-default' + (ic === t.icon ? ' active' : '') + '" data-icon="' + ic + '"><i class="fa ' + ic + '"></i></button>';
            }).join('') + '</div>') +
            fg(8, 'اللون', '<div class="color-pick">' + d.colors.map(function (c) {
                return '<button type="button" class="' + (c === t.color ? 'active' : '') + '" data-color="' + c + '" style="background:' + c + '"></button>';
            }).join('') + '</div>') +
            fg(4, 'الحالة', '<div class="checkbox"><label><input type="checkbox" name="active"' + (t.active ? ' checked' : '') + '> مفعّل (يظهر في الإضافة والتسليم)</label></div>') +
            fg(4, 'العمر الافتراضي المعتاد', lifeInput(t.life_months) + '<small class="info-label">للتنبيه قبل انتهائه. يمكن تغيير عمر أي صنف من نموذج الصنف</small>') +
            '<div class="col-xs-12"><div class="vs-group-label"><i class="fa fa-list"></i> الحقول (البيانات التي تُسجَّل لكل صنف من هذا النوع)</div>' +
            (t.items_count ? '<div class="alert alert-warning small">عليه ' + t.items_count + ' صنف مسجل. تغيير اسم الحقل أو ترتيبه آمن. حذف حقل أو تغيير نوعه يُخفي بياناته القديمة من الشاشات، لكنه لا يحذفها.</div>' : '') +
            '<div class="table-scroll"><table class="table table-bordered table-condensed type-fields"><thead><tr><th></th><th>اسم الحقل</th><th>النوع والاختيارات</th>' +
            '<th>مطلوب</th><th>في اسم الصنف</th><th>في المواصفات</th><th>عمود في الجدول</th><th>فلتر</th><th>إنجليزي / أرقام</th><th></th></tr></thead><tbody>' +
            t.fields.map(function (f) { return typeFieldRow(f, d); }).join('') + '</tbody></table></div>' +
            '<button type="button" class="btn btn-success btn-sm btn-action" id="tpAddField"><i class="fa fa-plus"></i> إضافة حقل</button>' +
            '<p class="info-label small" style="margin-top:8px">«في اسم الصنف»: الحقول التي يتكوّن منها الاسم (مثل الماركة + الموديل). «في المواصفات»: تظهر في عمود المواصفات وفي السند المطبوع. «عمود في الجدول»: عمود مستقل عند اختيار تبويب الصنف. «فلتر»: يظهر له فلتر في صفحة الأصول عند اختيار تبويب الصنف.</p></div></form>';
        var $m = modal('<i class="fa fa-sliders"></i> ' + (isNew ? 'إضافة صنف جديد' : 'إعدادات «' + esc(t.label) + '»'), body,
            '<button class="btn btn-success btn-action" id="btnSave"><i class="fa fa-check"></i> حفظ</button><button class="btn btn-default btn-action" data-dismiss="modal">إلغاء</button>', 'modal-lg type-modal');
        var icon = t.icon, color = t.color;
        $m.find('.icon-pick').on('click', 'button', function () { icon = $(this).data('icon'); $(this).addClass('active').siblings().removeClass('active'); });
        $m.find('.color-pick').on('click', 'button', function () { color = $(this).data('color'); $(this).addClass('active').siblings().removeClass('active'); });
        $m.find('[name=prefix]').on('input', function () { this.value = this.value.toUpperCase().replace(/[^A-Z]/g, ''); $m.find('#tpPrefix').text((this.value || 'XX') + '-00001'); });
        var $tb = $m.find('.type-fields tbody');
        $m.find('#tpAddField').on('click', function () {
            $tb.append(typeFieldRow({ key: '', label: '', kind: 'text', options: [], in_summary: true }, d));
            $tb.find('tr:last .f-label').focus();
        });
        $tb.on('change', '.f-kind', function () {
            var k = this.value, $r = $(this).closest('tr');
            $r.find('.f-options').toggle(['list', 'checks', 'suggest'].indexOf(k) >= 0);
            $r.find('.f-in_name').prop('disabled', k === 'checks').prop('checked', k === 'checks' ? false : $r.find('.f-in_name').prop('checked'));
        });
        $tb.on('click', '.f-up', function () { var $r = $(this).closest('tr'); $r.prev().before($r); });
        $tb.on('click', '.f-down', function () { var $r = $(this).closest('tr'); $r.next().after($r); });
        $tb.on('click', '.f-del', function () {
            var $r = $(this).closest('tr');
            if ($r.data('key') && t.items_count && !window.confirm('يوجد على هذا الحقل بيانات في أصناف مسجلة. إذا حذفته، ستختفي هذه البيانات من الشاشات (ولن تُحذف). هل أنت متأكد؟')) return;
            $r.remove();
        });
        $m.find('#btnSave').on('click', function () {
            var $f = $m.find('#typeForm');
            if (!$f[0].checkValidity()) { $f[0].reportValidity(); return; }
            var v = formData($f);
            var def = { label: v.label, plural: v.plural, group: v.group, prefix: v.prefix, icon: icon, color: color, active: v.active, life_months: lifeValue($f) || 0,
                fields: $tb.find('tr').map(function () {
                    var $r = $(this);
                    return {
                        key: String($r.data('key') || ''), label: $r.find('.f-label').val(), kind: $r.find('.f-kind').val(),
                        options: $r.find('.f-options').val().split('\n').map(function (s) { return s.trim(); }).filter(Boolean),
                        required: $r.find('.f-required').prop('checked') ? 1 : 0, in_name: $r.find('.f-in_name').prop('checked') ? 1 : 0,
                        in_summary: $r.find('.f-in_summary').prop('checked') ? 1 : 0, in_columns: $r.find('.f-in_columns').prop('checked') ? 1 : 0,
                        in_filters: $r.find('.f-in_filters').prop('checked') ? 1 : 0,
                        ltr: $r.find('.f-ltr').prop('checked') ? 1 : 0
                    };
                }).get() };
            var $b = $(this).prop('disabled', true);
            api('types.save', { key: t.key, def: def }).then(function () {
                $m.modal('hide');
                toast('تم حفظ إعدادات «' + def.label + '»');
                refreshMeta().then(function () { loadLookups(); views.types(); });
            }).always(function () { $b.prop('disabled', false); });
        });
    }

    views.log = function () {
        current = listView({
            title: 'سجل العمليات', icon: 'fa-history', action: 'log.list',
            head: '<th>التاريخ</th><th>المستخدم</th><th>العملية</th><th>التفاصيل</th>',
            row: function (l) {
                return '<tr><td class="nowrap">' + esc(l.created_at) + '</td><td>' + esc(l.user_name || (l.action === 'محاولة دخول فاشلة' ? 'غير مسجّل الدخول' : 'الموظف (توقيع قديم)')) +
                    (l.impersonator_name ? '<div class="text-muted small"><i class="fa fa-user-secret"></i> بالنيابة بواسطة: ' + esc(l.impersonator_name) + '</div>' : '') +
                    '</td><td>' + esc(l.action) + '</td><td>' + esc(l.details || '') + '</td></tr>';
            }
        });
    };

    // ------------------------------------------------------------ استيراد وتصدير Excel
    // التصدير والقالب بنفس الأوراق والأعمدة. الاستيراد: معاينة على السيرفر الأول، ومفيش حفظ غير بعد التأكيد

    // نفس الصفحة في الأنظمة الثلاثة (من ترس الإعدادات): كل نظام بملفه وصلاحياته، والملف نسخة كاملة من بياناته
    var DX_PAGES = {
        assets: { sec: 'system', perms: ['excel_export', 'excel_import', 'excel_update'], desc: function () {
            return 'ملف واحد يحتوي على كل بيانات «الأصول» في أوراق منفصلة: الموظفين، والأصناف بأنواعها (' + esc(typeKeys().map(function (t) { return typeDef(t).label; }).join('، ')) +
                ')، والعهد، والسندات وحالة توقيعها للمراجعة.';
        } },
        hr: { sec: 'hr', perms: ['hr_xl_export', 'hr_xl_import', 'hr_xl_update'], desc: function () {
            return 'ملف واحد يحتوي على كل بيانات «HR» في أوراق منفصلة: الإدارات بشجرتها، والموظفين، والوظائف الشاغرة، والعقود والأوراق للمراجعة.';
        } },
        fin: { sec: 'finance', perms: ['fin_xl_export', 'fin_xl_import', null], desc: function () {
            return 'ملف واحد يحتوي على كل بيانات «الطلبات» في أوراق منفصلة: قوائم الطلبات، واللجنة والمنفذون، والطلبات وبنودها، وطلبات الصيانة والمرفقات للمراجعة.';
        } }
    };

    function dataView(sys) {
        return function () {
            current = null;
            var P = DX_PAGES[sys], q = '&sys=' + sys, canUpd = P.perms[2] && has(P.perms[2]);
            var html = '<div class="page-head"><h3><i class="fa fa-file-excel-o"></i> استيراد وتصدير Excel</h3></div>' +
                '<p class="info-label dx-intro"><i class="fa fa-shield"></i> «تصدير البيانات» نسخة احتياطية كاملة من بيانات ' + esc(S.meta.sections[P.sec] || '') +
                '، ويمكن رفعها مرة أخرى من هنا. الملفات المرفقة نفسها (PDF والصور) لا تكون داخل Excel.</p><div class="dx-cards">';
            if (has(P.perms[0])) {
                html += '<div class="dx-card"><h4><i class="fa fa-download"></i> تصدير البيانات Excel</h4><p>' + P.desc() + '</p>' +
                    '<a class="btn btn-success btn-action" href="api.php?action=data.export' + q + '"><i class="fa fa-file-excel-o"></i> تصدير البيانات Excel</a></div>';
            }
            if (has(P.perms[1])) {
                html += '<div class="dx-card"><h4><i class="fa fa-table"></i> تحميل قالب الاستيراد</h4>' +
                    '<p>أوراق التصدير وأعمدته نفسها تمامًا بدون بيانات، ومعه ورقة «تعليمات» بها الحقول المطلوبة وصيغ التواريخ والقيم المسموحة. ويمكنك أيضًا الإضافة على ملف التصدير نفسه ورفعه.</p>' +
                    '<a class="btn btn-primary btn-action" href="api.php?action=data.template' + q + '"><i class="fa fa-download"></i> تحميل قالب الاستيراد</a></div>' +
                    '<div class="dx-card"><h4><i class="fa fa-upload"></i> استيراد بيانات Excel</h4><form id="dxForm">' +
                    '<div class="form-group"><input type="file" class="form-control" id="dxFile" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"></div>' +
                    '<div class="radio"><label><input type="radio" name="mode" value="add" checked> <b>إضافة سجلات جديدة فقط</b> — لا يتغير الموجود</label></div>' +
                    (P.perms[2] ? '<div class="radio' + (canUpd ? '' : ' disabled') + '"><label><input type="radio" name="mode" value="update"' + (canUpd ? '' : ' disabled') + '> إضافة وتحديث السجلات الموجودة' +
                        (canUpd ? '' : ' <small class="text-muted">(يتطلب صلاحية «تحديث البيانات الموجودة بالجملة من Excel»)</small>') + '</label></div>'
                        : '<p class="info-label">الطلبات الموجودة لا تتغير من الملف: الموافقات والتنفيذ من شاشة الطلبات فقط.</p>') +
                    '<button type="submit" class="btn btn-warning btn-action" id="dxPreviewBtn"><i class="fa fa-search"></i> معاينة الملف</button>' +
                    '<small class="info-label dx-note">لا يُحفظ أي شيء قبل مراجعة المعاينة والضغط على «تأكيد الاستيراد».</small></form></div>';
            }
            html += '</div><div class="progress" id="dxProgress" style="display:none"><div class="progress-bar progress-bar-success progress-bar-striped active" style="width:0%"></div></div>' +
                '<div id="dxResult"></div>';
            var $c = $('#content').html(html), $res = $c.find('#dxResult');

            // تغيير الملف أو الوضع بيلغي المعاينة القديمة، علشان مايتأكدش ملف أو وضع غير اللي اتعاينوا
            $c.on('change', '#dxFile, [name=mode]', function () { $res.empty(); });
            $c.on('submit', '#dxForm', function (e) {
                e.preventDefault();
                var f = $c.find('#dxFile')[0].files[0];
                if (!f) return toast('اختر ملف Excel أولًا', 'danger');
                if (!/\.xlsx$/i.test(f.name)) return toast('يجب أن يكون الملف Excel بصيغة xlsx', 'danger');
                if (f.size > 10 * 1048576) return toast('حجم الملف أكبر من 10 م.ب', 'danger');
                var fd = new FormData();
                fd.append('file', f, f.name);
                fd.append('mode', $c.find('[name=mode]:checked').val());
                fd.append('sys', sys);
                $res.empty();
                var $btn = $c.find('#dxPreviewBtn').prop('disabled', true);
                var $bar = $c.find('#dxProgress').show().find('.progress-bar').css('width', '0%').text('');
                api.onProgress = function (r) { $bar.css('width', Math.round(r * 100) + '%').text(r < 1 ? 'جاري الرفع ' + Math.round(r * 100) + '%' : 'جاري فحص الملف…'); };
                var req = api('data.import_preview', fd);
                api.onProgress = null;
                req.then(function (d) { dxRender($res, d, false, sys); }, function (msg) {
                    $res.html('<div class="alert alert-danger"><i class="fa fa-times-circle"></i> ' + esc(msg) + '<br>لم يُحفظ أي شيء.</div>');
                }).always(function () { $c.find('#dxProgress').hide(); $btn.prop('disabled', false); });
            });
        };
    }
    views.data = dataView('assets');
    views.findata = dataView('fin');
    views.hrdata = dataView('hr');

    function dxTable(heads, rows) {
        return '<div class="table-scroll"><table class="table table-bordered table-condensed dx-table"><thead><tr>' +
            heads.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>' + rows.join('') + '</tbody></table></div>';
    }

    function dxDiffRows(list) {
        var rows = [];
        list.forEach(function (e) {
            e.changes.forEach(function (c) {
                rows.push('<tr><td>' + esc(e.sheet) + '</td><td class="num">' + esc(e.row) + '</td><td dir="auto">' + esc(e.key) + '</td><td>' + esc(c.col) +
                    '</td><td dir="auto"><span class="dx-old">' + esc(c.old || '(فارغ)') + '</span></td><td dir="auto"><span class="dx-new">' + esc(c['new']) + '</span></td></tr>');
            });
        });
        return rows;
    }

    function dxRender($box, d, done, sys) {
        var s = d.summary, t = s.totals, upd = s.mode === 'update';
        var status;
        if (done) {
            status = '<div class="alert alert-success"><i class="fa fa-check-circle"></i> <b>تم الاستيراد بنجاح.</b> أُضيف ' + t['new'] + ' سجل جديد' + (t.update ? ' وعُدّل ' + t.update + ' سجل' : '') + '.' +
                (d.result && d.result.handovers.length ? '<br>سندات التسليم الجديدة (بانتظار التوقيع): <b dir="ltr">' + esc(d.result.handovers.join('، ')) + '</b>' : '') + '</div>';
        } else if (t.errors) {
            status = '<div class="alert alert-danger"><i class="fa fa-times-circle"></i> <b>يحتوي الملف على ' + t.errors + ' خطأ.</b> صحّح هذه الأخطاء في الملف وارفعه مرة أخرى. لم يُحفظ أي شيء.</div>';
        } else if (!s.can_commit) {
            status = '<div class="alert alert-info"><i class="fa fa-info-circle"></i> لا توجد سجلات جديدة' + (upd ? ' ولا تعديلات' : '') + ' في الملف. كل البيانات موجودة بالفعل في النظام.' +
                (t.ignored ? ' يوجد ' + t.ignored + ' سجل موجود بقيم مختلفة، ولا يتغير ذلك في وضع «إضافة سجلات جديدة فقط».' : '') + '</div>';
        } else {
            status = '<div class="alert alert-warning"><i class="fa fa-eye"></i> <b>معاينة فقط، لم يُحفظ أي شيء بعد.</b> راجع الجديد' + (upd ? ' والتعديلات' : '') + ' ثم اضغط «تأكيد الاستيراد».</div>';
        }
        var html = '<div class="dx-box"><div class="info-label"><i class="fa fa-file-excel-o"></i> ' + esc(d.file_name) + ' — ' + (upd ? 'إضافة وتحديث السجلات الموجودة' : 'إضافة سجلات جديدة فقط') + '</div>' + status;
        var cell = function (n, bad) { return '<td class="num' + (bad && n ? ' num-bad' : '') + '">' + n + '</td>'; };
        html += dxTable(['الورقة', 'جديد', 'موجود بدون تغيير', upd ? 'تعديلات' : 'تعديلات سيتم تجاهلها', 'أخطاء'], s.sheets.map(function (x) {
            return '<tr><td>' + esc(x.name) + '</td>' + cell(x['new']) + cell(x.same) + cell(upd ? x.update : x.ignored) + cell(x.errors, true) + '</tr>';
        }));
        if (s.handovers && !done) html += '<p><i class="fa fa-file-text-o"></i> سيُنشأ <b>' + s.handovers + '</b> سند تسليم جديد «بانتظار التوقيع» (سند لكل موظف وتاريخ).</p>';
        if (s.errors.length) {
            html += '<h4 class="text-danger"><i class="fa fa-exclamation-triangle"></i> الأخطاء</h4>' + dxTable(['الورقة', 'الصف', 'العمود', 'السبب'], s.errors.map(function (e) {
                return '<tr><td>' + esc(e.sheet) + '</td><td class="num">' + esc(e.row) + '</td><td>' + esc(e.col) + '</td><td>' + esc(e.msg) + '</td></tr>';
            }));
        }
        if (s.warnings.length) {
            html += '<h4><i class="fa fa-info-circle"></i> ملاحظات</h4><ul>' + s.warnings.map(function (w) { return '<li>' + esc(w.sheet) + ': ' + esc(w.msg) + '</li>'; }).join('') + '</ul>';
        }
        if (s.updates.length) {
            html += '<details open><summary>التعديلات على السجلات الموجودة (' + t.update + ')</summary>' +
                dxTable(['الورقة', 'الصف', 'الكود', 'العمود', 'القيمة الحالية', 'القيمة الجديدة'], dxDiffRows(s.updates)) + '</details>';
        }
        if (s['new'].length) {
            html += '<details' + (s['new'].length <= 30 ? ' open' : '') + '><summary>السجلات الجديدة (' + t['new'] + ')</summary>' + dxTable(['الورقة', 'الصف', 'الكود', 'البيان'], s['new'].map(function (e) {
                return '<tr><td>' + esc(e.sheet) + '</td><td class="num">' + esc(e.row) + '</td><td dir="auto">' + esc(e.key) + '</td><td>' + esc(e.label) + '</td></tr>';
            })) + '</details>';
        }
        if (s.ignored.length) {
            html += '<details><summary>سجلات موجودة بقيم مختلفة ولن تتغير (' + t.ignored + ')</summary><p class="info-label">' +
                (upd ? 'سطور العهد المحفوظة جزء من سندات، لذا لا تُعدَّل من الملف.' : 'في وضع «إضافة سجلات جديدة فقط» لا تتغير السجلات الموجودة. لتحديثها، يختار مدير النظام «إضافة وتحديث السجلات الموجودة».') +
                '</p>' + dxTable(['الورقة', 'الصف', 'الكود', 'العمود', 'القيمة في النظام', 'القيمة في الملف'], dxDiffRows(s.ignored)) + '</details>';
        }
        if (s.truncated) html += '<p class="info-label">تُعرض القوائم هنا حتى 300 سجل. التفاصيل كاملة في ملف التقرير.</p>';
        html += '<div class="dx-actions">';
        if (!done && s.can_commit) {
            if (upd) html += '<div class="checkbox dx-agree"><label><input type="checkbox" id="dxAgree"> راجعت التعديلات أعلاه، وأوافق على تغيير القيم الحالية إلى القيم الجديدة.</label></div>';
            html += '<button class="btn btn-success btn-action" id="dxCommit"><i class="fa fa-check"></i> تأكيد الاستيراد</button>';
        }
        html += '<a class="btn btn-default btn-action" href="api.php?action=data.import_report&sys=' + sys + '&token=' + encodeURIComponent(d.token) + '"><i class="fa fa-download"></i> ' +
            (done ? 'تنزيل تقرير النتيجة' : 'تنزيل تقرير المعاينة') + '</a></div></div>';
        $box.html(html);
        $box.find('#dxCommit').on('click', function () {
            if (upd && !$box.find('#dxAgree').prop('checked')) return toast('أكّد أنك راجعت التعديلات أولًا', 'danger');
            var what = t['new'] + ' سجل جديد' + (t.update ? ' و' + t.update + ' تعديل' : '') + (s.handovers ? ' و' + s.handovers + ' سند تسليم' : '');
            confirmBox('سيتم حفظ ' + what + ' في النظام. متابعة؟').then(function () {
                $('#modal').modal('hide');
                var $b = $box.find('#dxCommit').prop('disabled', true);
                api('data.import_commit', { token: d.token, sys: sys }).then(function (r) {
                    toast('تم الاستيراد بنجاح');
                    loadLookups();
                    dxRender($box, { token: r.token, file_name: d.file_name, summary: r.summary, result: r.result }, true, sys);
                    $('#dxFile').val('');
                }, function (msg) {
                    $b.prop('disabled', false);
                    $box.find('.dx-actions').before('<div class="alert alert-danger"><i class="fa fa-times-circle"></i> ' + esc(msg) + '</div>');
                });
            });
        });
    }

    // ------------------------------------------------------------ dialogs

    function handoverDialog(h) {
        var out = h.type === 'out';
        var body = '<div class="handover-head"><div><span class="info-label">الموظف:</span> <b>' + esc(h.employee_name) + '</b> ' + esc(h.department ? '— ' + h.department : '') +
            '</div><div><span class="info-label">التاريخ:</span> ' + dt(h.doc_date) + '</div><div><span class="info-label">بواسطة:</span> ' + esc(h.created_by_name || '') + '</div></div>' +
            '<div class="table-scroll"><table class="table table-bordered table-condensed"><thead><tr><th>#</th>' + typeTh() + '<th>كود الأصل</th><th>الصنف</th><th>' + keyLabel('') + '</th><th>المواصفات والملحقات</th><th>الحالة</th><th>ملاحظات</th></tr></thead><tbody>' +
            h.items.map(function (it, n) {
                return '<tr><td>' + (n + 1) + '</td>' + typeTd(it) + '<td>' + itemLink(it.item_id, esc(it.code)) + '</td><td>' + itemLink(it.item_id, esc(it.name)) + '</td><td dir="ltr">' + esc(it.serial_no || '-') + '</td><td class="details-cell">' + itemDetails(it) + '</td><td>' + esc(out ? it.condition_out : it.condition_in) +
                    '</td><td>' + esc((out ? it.notes_out : it.notes_in) || '') + '</td></tr>';
            }).join('') + '</tbody></table></div>' +
            (h.notes ? '<p><span class="info-label">ملاحظات:</span> ' + esc(h.notes) + '</p>' : '');
        var cur = currentScan(h);
        if (h.ack_at && !cur) {
            body += '<div class="alert alert-success"><i class="fa fa-check-circle"></i> وُقّع هذا السند قبل إلغاء التوقيع الإلكتروني (' + esc(h.ack_name || '') + ' — ' + dt(h.ack_at) + ')</div>';
        }
        // مسار التسليم: اطبع الإقرار ← الموظف يوقّع ← ارفع الـ Scan ← الأصناف تبقى "في الخدمة"
        if (!cur && !h.ack_at && h.items.some(function (it) { return it.item_status === ST.sign; })) {
            body += '<div class="sign-steps"><b><i class="fa fa-pencil"></i> هذه الأصناف «جاري التوقيع»</b>' +
                '<ol><li>اطبع نموذج الإقرار (الزر بالأسفل) ببيانات الموظف.</li><li>يوقّع الموظف على الإقرار.</li><li>امسحه ضوئيًا أو صوّره، وارفعه من «رفع الإقرار الموقّع».</li></ol>' +
                (out ? 'بمجرد رفع الإقرار، تتحول حالة العهدة تلقائيًا إلى «في الخدمة».' : 'بمجرد رفع الإقرار، يأخذ كل صنف الحالة التي اخترتها في المرتجع (المخزن / هالك / مفقودة).') + '</div>';
        }
        body += paperBox(h, cur);
        var footer = '<button class="btn btn-default btn-action" data-act="print-h" data-id="' + h.id + '" title="النموذج الأصلي للطباعة والتوقيع، وليس النسخة الموقّعة"><i class="fa fa-print"></i> طباعة نموذج الإقرار</button>' +
            '<button class="btn btn-default btn-action" data-dismiss="modal">إغلاق</button>';
        var $m = modal('<i class="fa fa-file-text-o"></i> ' + (out ? 'سند تسليم عهدة' : 'سند مرتجع عهدة') + ' ' + esc(h.doc_no), body, footer, 'modal-lg');
        $m.data('reopen', function () { showHandover(h.id); });
        // علشان التحديث التلقائي يعرف إن تفاصيل السند ده مفتوحة
        $m.data('handover', h.id).data('hfp', handoverPrint(h));
    }

    // بصمة حالة السند: لو اتغيرت على السيرفر نعيد رسم التفاصيل المفتوحة
    function handoverPrint(h) {
        return JSON.stringify([h.ack_at, h.paper_scan_id, h.paper_signed_on, (h.scans || []).map(function (x) { return [x.id, x.replaced_at]; })]);
    }

    function showHandover(id) { api('handovers.get', { id: id }, 'GET').then(handoverDialog); }

    // ------------------------------------------------------------ الإقرار الورقي الموقّع (Scan)

    function currentScan(h) {
        return (h.scans || []).filter(function (x) { return +x.id === +h.paper_scan_id; })[0] || null;
    }

    function scanUrl(sc, extra) { return 'api.php?action=handovers.scan_file&id=' + sc.id + (extra || ''); }

    function scanButtons(sc, small) {
        var c = small ? ' btn-xs' : ' btn-action';
        return '<a class="btn btn-primary' + c + '" target="_blank" href="' + scanUrl(sc) + '"><i class="fa fa-eye"></i> عرض' + (small ? '' : ' الإقرار الموقّع') + '</a>' +
            '<a class="btn btn-default' + c + '" href="' + scanUrl(sc, '&download=1') + '"><i class="fa fa-download"></i> تنزيل' + (small ? ' PDF' : ' الإقرار الموقّع PDF') + '</a>' +
            '<button type="button" class="btn btn-default' + c + '" data-act="scan-print" data-url="' + scanUrl(sc) + '"><i class="fa fa-print"></i> طباعة' + (small ? '' : ' الإقرار الموقّع') + '</button>';
    }

    function paperBox(h, cur) {
        var html = '<div class="paper-box"><div class="vs-group-label"><i class="fa fa-file-pdf-o"></i> الإقرار الورقي الموقّع</div>';
        if (cur) {
            html += '<div class="alert alert-paper"><b><i class="fa fa-check-circle"></i> موقّع ورقيًا</b> — تاريخ التوقيع: ' + dt(cur.signed_on) +
                '<div class="paper-meta">رفعه <b>' + esc(cur.uploaded_by_name || '') + '</b> في ' + dt(cur.uploaded_at) + ' · ' + (cur.pages ? cur.pages + ' صفحة · ' : '') + fmtSize(cur.pdf_size) +
                (+cur.version > 1 ? ' · الإصدار ' + cur.version : '') + '</div>' +
                (cur.notes ? '<div class="paper-meta">ملاحظات: ' + esc(cur.notes) + '</div>' : '') + '</div>' +
                '<div class="paper-actions">' + scanButtons(cur, false) +
                (has('ack_upload') ? '<button type="button" class="btn btn-warning btn-action" data-act="scan-upload" data-id="' + h.id + '" data-replace="1"><i class="fa fa-pencil-square-o"></i> تصحيح / استبدال المرفق</button>' : '') +
                '</div><small class="info-label">توقيع ورقي موثّق بواسطة المستخدم الذي رفع الملف، وليس توقيعًا إلكترونيًا أو تحققًا آليًا من صحة التوقيع.</small>';
        } else {
            html += '<p class="info-label">إذا وقّع الموظف على الإقرار المطبوع، فامسحه ضوئيًا أو صوّره وارفعه هنا على السند نفسه.</p>' +
                (has('ack_upload') ? '<button type="button" class="btn btn-success btn-action" data-act="scan-upload" data-id="' + h.id + '"><i class="fa fa-upload"></i> رفع الإقرار الموقّع</button>'
                    : '<small class="info-label">رفع الإقرار متاح لمدير النظام ومسؤول العهد.</small>');
        }
        var old = (h.scans || []).filter(function (x) { return !cur || +x.id !== +cur.id; });
        if (old.length) {
            html += '<details class="scan-history"><summary>سجل الإصدارات (' + h.scans.length + ')</summary><div class="table-scroll"><table class="table table-bordered table-condensed">' +
                '<thead><tr><th>الإصدار</th><th>تاريخ التوقيع</th><th>الرفع</th><th>سبب التصحيح</th><th>بيانات السند وقت التوثيق</th><th>الملفات</th></tr></thead><tbody>' +
                h.scans.map(function (x) {
                    var snap = x.snapshot || {}, items = snap.items || [];
                    return '<tr' + (cur && +x.id === +cur.id ? ' class="success"' : '') + '><td>' + x.version + (cur && +x.id === +cur.id ? ' <span class="label label-paper">الحالي</span>' : '<br><small class="info-label">استُبدل ' + esc(x.replaced_at || '') + '</small>') +
                        '</td><td>' + dt(x.signed_on) + '</td><td>' + esc(x.uploaded_by_name || '') + '<br><small>' + dt(x.uploaded_at) + '</small></td><td>' + esc(x.reason || '-') +
                        '</td><td><small>' + esc(snap.employee ? snap.employee.name : '') + ' — ' + items.length + ' صنف: ' + esc(items.map(function (i) { return i.code + (i.serial_no ? ' (' + i.serial_no + ')' : ''); }).join('، ')) +
                        '</small></td><td class="nowrap">' + scanButtons(x, true) +
                        (x.originals || []).map(function (o, n) { return '<br><a href="' + scanUrl(x, '&original=' + (n + 1)) + '" target="_blank"><small><i class="fa fa-paperclip"></i> ' + esc(o.name) + ' (' + fmtSize(o.size) + ')</small></a>'; }).join('') +
                        '</td></tr>';
                }).join('') + '</tbody></table></div></details>';
        }
        return html + '</div>';
    }

    // طباعة الـ PDF الموقّع نفسه. على الموبايل بيتفتح في تاب جديدة ويتطبع من عارض الـ PDF
    function printPdf(url) {
        if (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) { window.open(url, '_blank'); return; }
        var $f = $('<iframe class="print-frame" aria-hidden="true" tabindex="-1"></iframe>').attr('src', url).appendTo('body'), done = false;
        $f.on('load', function () {
            if (done) return;
            done = true;
            try { this.contentWindow.focus(); this.contentWindow.print(); } catch (e) { window.open(url, '_blank'); }
            setTimeout(function () { $f.remove(); }, 120000);
        });
    }

    function scanDialog(h, replace) {
        var L = S.meta.scan_limits, cur = currentScan(h), files = [], seq = 0;
        var kind = function (f) {
            var n = (f.name || '').toLowerCase();
            if (f.type === 'application/pdf' || /\.pdf$/.test(n)) return 'pdf';
            if (f.type === 'image/jpeg' || /\.(jpe?g)$/.test(n)) return 'jpg';
            if (f.type === 'image/png' || /\.png$/.test(n)) return 'png';
            return '';
        };
        var who = (h.type === 'out' ? 'سند تسليم' : 'سند مرتجع') + ' رقم ' + h.doc_no + ' للموظف ' + h.employee_name;
        var body = '<form id="scanForm" novalidate>' +
            '<div class="scan-target"><i class="fa fa-file-text-o"></i> ' + esc(h.type === 'out' ? 'سند تسليم' : 'سند مرتجع') + ' <b>' + esc(h.doc_no) + '</b> — الموظف: <b>' + esc(h.employee_name) + '</b>' +
            (h.employee_code ? ' (' + esc(h.employee_code) + ')' : '') + ' — تاريخ السند ' + dt(h.doc_date) + '</div>' +
            (replace && cur ? '<div class="alert alert-warning"><i class="fa fa-history"></i> الإصدار الحالي (' + cur.version + ') سيبقى محفوظًا في سجل الإصدارات، وسيصبح الملف الجديد هو الإقرار المعتمد.</div>' : '') +
            '<div class="scan-pick">' +
            '<button type="button" class="btn btn-primary btn-action" id="scanPick"><i class="fa fa-folder-open"></i> اختيار ملفات من الجهاز</button>' +
            '<button type="button" class="btn btn-default btn-action" id="scanCam"><i class="fa fa-camera"></i> تصوير بالكاميرا</button>' +
            '<input type="file" id="scanFiles" accept="application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png" multiple style="display:none">' +
            '<input type="file" id="scanCamInput" accept="image/*" capture="environment" style="display:none">' +
            '</div>' +
            '<div class="scan-limits"><i class="fa fa-info-circle"></i> المسموح: <b>ملف PDF واحد</b> فيه كل الصفحات (حتى ' + L.file_mb + ' م.ب)، أو <b>صور JPG / PNG</b> حتى ' + L.files + ' صورة (حتى ' + L.file_mb + ' م.ب للصورة و' + L.total_mb + ' م.ب إجمالًا). ' +
            'تتحول الصور بالترتيب نفسه إلى ملف PDF واحد. إذا كنت تستخدم ماسحًا ضوئيًا، فاحفظ الناتج PDF أو صورًا وارفعه. التصوير بالكاميرا متاح على الهاتف المحمول والأجهزة التي تدعمه.</div>' +
            '<div id="scanList" class="scan-list"></div>' +
            '<div class="row"><div class="col-sm-6 form-group"><label>تاريخ التوقيع الورقي *</label><input class="form-control" type="date" name="signed_on" required min="' + esc(h.doc_date) + '" max="' + esc(S.meta.today) + '" value="' + esc(S.meta.today) + '">' +
            '<small class="info-label">اليوم الذي وقّع فيه الموظف على الورقة، وليس وقت الرفع.</small></div></div>' +
            (replace ? '<div class="form-group"><label>سبب التصحيح أو الاستبدال *</label><textarea class="form-control" name="reason" rows="2" maxlength="500" required placeholder="مثال: الملف الأول ينقصه صفحة / الصورة غير واضحة"></textarea></div>' : '') +
            '<div class="form-group"><label>ملاحظات</label><textarea class="form-control" name="notes" rows="2" maxlength="1000"></textarea></div>' +
            '<div class="checkbox scan-confirm"><label><input type="checkbox" name="confirm" value="1" required> أؤكد أن هذا الملف يخص ' + esc(who) + '، ويحتوي على توقيع الموظف الفعلي على الإقرار.</label></div>' +
            '<div class="progress" id="scanProgress" style="display:none"><div class="progress-bar progress-bar-success progress-bar-striped active" style="width:0%"></div></div>' +
            '<div class="alert alert-danger" id="scanError" style="display:none"></div></form>';
        var footer = '<button type="button" class="btn btn-success btn-action" id="scanSave"><i class="fa fa-save"></i> ' + (replace ? 'حفظ الإصدار الجديد' : 'حفظ الإقرار الموقّع') + '</button>' +
            '<button type="button" class="btn btn-default btn-action" id="scanBack">رجوع للسند</button>';
        var $m = modal('<i class="fa fa-upload"></i> ' + (replace ? 'تصحيح / استبدال الإقرار الموقّع' : 'رفع الإقرار الموقّع'), body, footer, 'modal-lg');
        var showErr = function (msg) { $m.find('#scanError').text(msg).toggle(!!msg); };

        function render() {
            var total = files.reduce(function (a, f) { return a + f.file.size; }, 0);
            $m.find('#scanList').html(files.length ? files.map(function (f, i) {
                return '<div class="scan-item" data-i="' + i + '">' +
                    (f.kind === 'pdf' ? '<div class="scan-thumb pdf"><i class="fa fa-file-pdf-o"></i></div>' : '<img class="scan-thumb" src="' + f.url + '" alt="">') +
                    '<div class="scan-info"><b>' + (f.kind === 'pdf' ? 'ملف PDF' : 'صفحة ' + (i + 1)) + '</b><small dir="auto">' + esc(f.file.name) + '</small><small>' + fmtSize(f.file.size) + '</small></div>' +
                    '<div class="scan-tools">' +
                    '<button type="button" class="btn btn-default btn-xs" data-scan="view" title="معاينة"><i class="fa fa-search-plus"></i></button>' +
                    (files.length > 1 ? '<button type="button" class="btn btn-default btn-xs" data-scan="up" title="لأعلى"' + (i ? '' : ' disabled') + '><i class="fa fa-arrow-up"></i></button>' +
                        '<button type="button" class="btn btn-default btn-xs" data-scan="down" title="لأسفل"' + (i < files.length - 1 ? '' : ' disabled') + '><i class="fa fa-arrow-down"></i></button>' : '') +
                    '<button type="button" class="btn btn-danger btn-xs" data-scan="del" title="إزالة"><i class="fa fa-times"></i></button></div></div>';
            }).join('') + '<div class="scan-sum">' + (files[0].kind === 'pdf' ? 'ملف PDF واحد' : files.length + ' صفحة') + ' · ' + fmtSize(total) + '</div>'
                : '<div class="scan-empty"><i class="fa fa-file-image-o"></i> لم يتم اختيار ملفات بعد</div>');
        }

        function add(list) {
            showErr('');
            var errs = [];
            Array.prototype.forEach.call(list, function (file) {
                var k = kind(file), total = files.reduce(function (a, f) { return a + f.file.size; }, 0);
                if (!k) return errs.push('"' + file.name + '" ليس PDF أو صورة JPG/PNG');
                if (file.size > L.file_mb * 1048576) return errs.push('"' + file.name + '" أكبر من ' + L.file_mb + ' م.ب');
                if (k === 'pdf' && files.length) return errs.push('يجب رفع ملف الـ PDF منفردًا. أزل الملفات الأخرى أولًا');
                if (k !== 'pdf' && files.length && files[0].kind === 'pdf') return errs.push('لا يمكن إضافة صور مع ملف PDF');
                if (files.length >= L.files) return errs.push('أقصى عدد ' + L.files + ' صورة');
                if (total + file.size > L.total_mb * 1048576) return errs.push('إجمالي الحجم سيتجاوز ' + L.total_mb + ' م.ب');
                files.push({ id: ++seq, file: file, kind: k, url: URL.createObjectURL(file) });
            });
            if (errs.length) showErr(errs.join(' — '));
            render();
        }

        function cleanup() { files.forEach(function (f) { URL.revokeObjectURL(f.url); }); }

        render();
        $m.find('#scanPick').on('click', function () { $m.find('#scanFiles').val('').trigger('click'); });
        $m.find('#scanCam').on('click', function () { $m.find('#scanCamInput').val('').trigger('click'); });
        $m.find('#scanFiles, #scanCamInput').on('change', function () { add(this.files); });
        $m.find('#scanList').on('click', '[data-scan]', function () {
            var i = +$(this).closest('.scan-item').data('i'), a = $(this).data('scan'), t;
            if (a === 'view') window.open(files[i].url, '_blank');
            if (a === 'up' && i > 0) { t = files[i - 1]; files[i - 1] = files[i]; files[i] = t; }
            if (a === 'down' && i < files.length - 1) { t = files[i + 1]; files[i + 1] = files[i]; files[i] = t; }
            if (a === 'del') { URL.revokeObjectURL(files[i].url); files.splice(i, 1); }
            render();
        });
        $m.find('#scanBack').on('click', function () { cleanup(); handoverDialog(h); });
        $m.find('#scanSave').on('click', function () {
            var $f = $m.find('#scanForm'), v = formData($f);
            showErr('');
            if (!files.length) return showErr('اختر ملف الإقرار الموقّع أو صوّره أولًا');
            if (!v.signed_on) return showErr('حدد تاريخ التوقيع الورقي');
            if (v.signed_on < h.doc_date || v.signed_on > S.meta.today) return showErr('يجب أن يكون تاريخ التوقيع بين تاريخ السند واليوم');
            if (replace && !$.trim(v.reason || '')) return showErr('اكتب سبب التصحيح أو الاستبدال');
            if (!+v.confirm) return showErr('أكّد أن الملف يخص هذا السند ويحتوي على توقيع الموظف');
            var fd = new FormData();
            fd.append('handover_id', h.id);
            fd.append('signed_on', v.signed_on);
            fd.append('notes', v.notes || '');
            fd.append('confirm', '1');
            if (replace) { fd.append('replace', '1'); fd.append('reason', v.reason); fd.append('current_scan_id', cur ? cur.id : ''); }
            files.forEach(function (f) { fd.append('files[]', f.file, f.file.name); });
            var $btns = $m.find('.modal-footer .btn, #scanPick, #scanCam').prop('disabled', true);
            var $bar = $m.find('#scanProgress').show().find('.progress-bar').css('width', '0%').text('');
            api.onProgress = function (r) { $bar.css('width', Math.round(r * 100) + '%').text(r < 1 ? 'جاري الرفع ' + Math.round(r * 100) + '%' : 'جاري تجهيز الملف…'); };
            var req = api('handovers.paper_upload', fd);
            api.onProgress = null;
            req.then(function (nh) {
                cleanup();
                toast(replace ? 'تم حفظ الإصدار الجديد من الإقرار الموقّع' : 'تم حفظ الإقرار الموقّع، وأصبح السند موقّعًا ورقيًا');
                handoverDialog(nh);
                refresh();
            }, function (msg) {
                $m.find('#scanProgress').hide();
                $btns.prop('disabled', false);
                showErr(msg + ' — لم يتم تغيير حالة السند.');
            });
        });
    }

    function assignDialog(preset) {
        preset = preset || {};
        var lines = [];
        var body = '<form id="assignForm">' +
            '<div class="row"><div class="col-sm-6 form-group"><label>الموظف المستلم</label><select class="form-control" id="asEmp"></select></div>' +
            '<div class="col-sm-3 form-group"><label>تاريخ التسليم</label><input class="form-control" type="date" name="date" value="' + S.meta.today + '" required></div></div>' +
            '<div class="form-group"><label>الأصناف</label><div class="filter-inline as-type">' +
            (activeKeys().length > 1 ? '<div class="btn-group" id="asType"><button type="button" class="btn btn-default active" data-type="">الكل</button>' +
            activeKeys().map(function (t) { return '<button type="button" class="btn btn-default" data-type="' + t + '"><i class="fa ' + typeDef(t).icon + '"></i> ' + esc(typeDef(t).label) + '</button>'; }).join('') +
            '</div>' : '') + '<select class="form-control" id="asItem"></select></div><small class="info-label">ابحث بالكود أو الماركة أو الموديل أو ' + esc(keyLabel('')) + ' — تظهر الأصناف المتاحة فقط</small></div>' +
            '<div class="table-scroll"><table class="table table-bordered table-condensed" id="asLines"><thead><tr>' + typeTh() + '<th>كود الأصل</th><th>الصنف</th><th>' + keyLabel('') + '</th><th>المواصفات والملحقات</th><th>الحالة عند التسليم</th><th>ملاحظات</th><th></th></tr></thead><tbody></tbody></table></div>' +
            '<div class="form-group"><label>ملاحظات السند</label><textarea class="form-control" name="notes" rows="2"></textarea></div></form>';
        var $m = modal('<i class="fa fa-share"></i> تسليم عهدة جديدة', body,
            '<button class="btn btn-success btn-action" id="asSave"><i class="fa fa-check"></i> حفظ وإنشاء سند التسليم</button><button class="btn btn-default btn-action" data-dismiss="modal">إلغاء</button>', 'modal-lg');
        employeeSelect($m.find('#asEmp'));
        if (preset.emp) {
            $m.find('#asEmp').append(new Option(preset.empName, preset.emp, true, true)).trigger('change');
        }
        var $item = $m.find('#asItem'), asType = '';
        $m.find('#asType').on('click', '[data-type]', function () {
            asType = String($(this).data('type'));
            $(this).addClass('active').siblings().removeClass('active');
            $item.select2('open');
        });
        $item.select2({
            dir: 'rtl', width: '100%', dropdownParent: $m, placeholder: 'أضف صنفًا...',
            language: { noResults: function () { return 'لا توجد أصناف متاحة مطابقة'; }, searching: function () { return 'جاري البحث...'; } },
            ajax: {
                url: 'api.php', dataType: 'json', delay: 250,
                data: function (p) { return { action: 'items.list', q: p.term || '', status: ST.store, type: asType }; },
                processResults: function (r) {
                    return {
                        results: r.data.slice(0, 50).map(function (i) {
                            return { id: i.id, text: i.type_label + ' — ' + i.code + ' — ' + i.name + (i.serial_no ? ' [' + i.serial_no + ']' : '') + (i.specs_text ? ' — ' + i.specs_text : ''), item: i };
                        })
                    };
                }
            },
            templateResult: function (d) {
                return d.item ? $('<span><i class="fa ' + typeDef(d.item.type).icon + '"></i> ' + esc(d.text) + '</span>') : d.text;
            }
        }).on('select2:select', function (e) {
            addLine(e.params.data.item);
            $item.val(null).trigger('change');
        });

        function addLine(i) {
            if (lines.some(function (l) { return l.id == i.id; })) return;
            lines.push(i);
            $m.find('#asLines tbody').append('<tr data-id="' + i.id + '">' + typeTd(i) + '<td>' + esc(i.code) + '</td><td>' + esc(i.name) + '</td><td dir="ltr">' + esc(i.serial_no || '-') + '</td><td class="details-cell">' + itemDetails(i) + '</td>' +
                '<td><select class="form-control input-sm l-cond">' + options(S.meta.conditions, i.item_condition) + '</select></td>' +
                '<td><input class="form-control input-sm l-notes"></td><td><button type="button" class="btn btn-danger btn-xs l-del"><i class="fa fa-times"></i></button></td></tr>');
        }
        $m.find('#asLines').on('click', '.l-del', function () {
            var id = $(this).closest('tr').data('id');
            lines = lines.filter(function (l) { return l.id != id; });
            $(this).closest('tr').remove();
        });
        if (preset.item) {
            api('items.get', { id: preset.item }, 'GET').then(function (d) { addLine(d.item); });
        }
        $m.find('#asSave').on('click', function () {
            var f = formData($m.find('#assignForm'));
            var payload = {
                employee_id: $m.find('#asEmp').val(), date: f.date, notes: f.notes,
                lines: $m.find('#asLines tbody tr').map(function () {
                    return { item_id: $(this).data('id'), condition: $(this).find('.l-cond').val(), notes: $(this).find('.l-notes').val() };
                }).get()
            };
            if (!payload.employee_id) { toast('اختر الموظف', 'warning'); return; }
            if (!payload.lines.length) { toast('أضف صنفًا واحدًا على الأقل', 'warning'); return; }
            var $b = $(this).prop('disabled', true);
            api('custody.assign', payload).then(function (h) {
                toast('تم إنشاء سند التسليم ' + h.doc_no);
                refresh();
                handoverDialog(h);
            }).always(function () { $b.prop('disabled', false); });
        });
    }

    // opt.pick: عمود تحديد (الاستلام بالجملة): يتحفظ بس المتحدد، و«تحديد الكل»
    function returnDialog(rows, transfer, opt) {
        var pick = !!(opt && opt.pick);
        var body = '<form id="retForm"><p><span class="info-label">الموظف:</span> <b>' + esc(rows[0].employee_name) + '</b></p>' +
            '<div class="sign-steps small">' + (transfer ? 'سيُنشئ النظام سند مرتجع من الموظف الحالي، وسند تسليم للموظف الجديد، وستبقى الأصناف «جاري التوقيع» حتى ترفع إقرار التسليم الموقّع من الموظف الجديد.'
                : 'بعد الحفظ، ستبقى الأصناف «جاري التوقيع» حتى يوقّع الموظف على إقرار المرتجع وترفعه، وبعدها يأخذ كل صنف الحالة التي ستختارها هنا. (الصنف الذي لم يوقّع الموظف على استلامه بعد يعود فورًا، لأن التسليم يُلغى بذلك.)') + '</div>' +
            '<div class="row">' + (transfer ? '<div class="col-sm-6 form-group"><label>نقل إلى الموظف</label><select class="form-control" id="toEmp"></select></div>' : '') +
            '<div class="col-sm-3 form-group"><label>' + (transfer ? 'تاريخ النقل' : 'تاريخ المرتجع') + '</label><input class="form-control" type="date" name="date" value="' + S.meta.today + '" required></div></div>' +
            '<div class="table-scroll"><table class="table table-bordered table-condensed" id="retLines"><thead><tr>' +
            (pick ? '<th class="ico"><input type="checkbox" id="retAll" title="تحديد الكل"></th>' : '') + typeTh() + '<th>كود الأصل</th><th>الصنف</th><th>' + keyLabel('') + '</th><th>الحالة عند الاستلام</th>' +
            (transfer ? '' : '<th>حالة العهدة بعد توقيع المرتجع</th>') + '<th>ملاحظات</th></tr></thead><tbody>' +
            rows.map(function (r) {
                return '<tr data-id="' + r.id + '"' + (pick && !r.checked ? ' class="ret-off"' : '') + '>' + (pick ? '<td class="ico"><input type="checkbox" class="ret-pick"' + (r.checked ? ' checked' : '') + '></td>' : '') + typeTd(r) + '<td>' + esc(r.code) + '</td><td>' + esc(r.item_name) + (r.accessories_text ? '<br><small class="info-label">الملحقات: ' + esc(r.accessories_text) + '</small>' : '') +
                    '</td><td dir="ltr">' + esc(r.serial_no || '-') + '</td><td><select class="form-control input-sm l-cond">' + options(S.meta.conditions, r.condition_out || 'جيد') + '</select></td>' +
                    (transfer ? '' : '<td><select class="form-control input-sm l-status">' + options(S.meta.manual_statuses, r.preset_status || ST.store) + '</select></td>') +
                    '<td><input class="form-control input-sm l-notes"></td></tr>';
            }).join('') + '</tbody></table></div>' +
            '<div class="form-group"><label>ملاحظات السند</label><textarea class="form-control" name="notes" rows="2"></textarea></div></form>';
        if (pick) body = '<div class="alert alert-info small"><i class="fa fa-check-square-o"></i> حدد كل الأصناف التي تستلمها من الموظف، وتُضاف كلها في سند إرجاع واحد.</div>' + body;
        var $m = modal(transfer ? '<i class="fa fa-random"></i> نقل عهدة لموظف آخر' : '<i class="fa fa-undo"></i> ' + (pick ? 'استلام عهدة من الموظف' : 'مرتجع عهدة'), body,
            '<button class="btn btn-success btn-action" id="retSave"><i class="fa fa-check"></i> حفظ</button><button class="btn btn-default btn-action" data-dismiss="modal">إلغاء</button>', 'modal-lg');
        if (transfer) employeeSelect($m.find('#toEmp'), { exclude: rows[0].employee_id });
        var syncPick = function () {
            $m.find('#retLines tbody tr').each(function () { $(this).toggleClass('ret-off', !$(this).find('.ret-pick').prop('checked')); });
            var $p = $m.find('.ret-pick'); $m.find('#retAll').prop('checked', $p.length === $p.filter(':checked').length);
            $m.find('#retSave').html('<i class="fa fa-check"></i> حفظ' + (pick ? ' (' + $p.filter(':checked').length + ')' : ''));
        };
        if (pick) {
            $m.on('change', '.ret-pick', syncPick);
            $m.on('change', '#retAll', function () { $m.find('.ret-pick').prop('checked', this.checked); syncPick(); });
            syncPick();
        }
        $m.find('#retSave').on('click', function () {
            var f = formData($m.find('#retForm'));
            var payload = {
                date: f.date, notes: f.notes,
                lines: $m.find('#retLines tbody tr').filter(function () { return !pick || $(this).find('.ret-pick').prop('checked'); }).map(function () {
                    return { custody_id: $(this).data('id'), condition: $(this).find('.l-cond').val(), status: $(this).find('.l-status').val(), notes: $(this).find('.l-notes').val() };
                }).get()
            };
            if (!payload.lines.length) { toast('حدد الأصناف التي تستلمها', 'warning'); return; }
            if (transfer) {
                payload.to_employee_id = $m.find('#toEmp').val();
                if (!payload.to_employee_id) { toast('اختر الموظف المستلم', 'warning'); return; }
            }
            var $b = $(this).prop('disabled', true);
            api(transfer ? 'custody.transfer' : 'custody.return', payload).then(function (r) {
                refresh();
                if (transfer) {
                    toast('تم النقل: ' + r['return'].doc_no + ' و ' + r.assign.doc_no);
                    handoverDialog(r.assign);
                } else {
                    toast('تم إنشاء سند المرتجع ' + r.doc_no);
                    handoverDialog(r);
                }
            }).always(function () { $b.prop('disabled', false); });
        });
    }

    function employeeCard(id) {
        api('employees.get', { id: id }, 'GET').then(function (d) {
            var e = d.employee, active = d.custody.filter(function (c) { return !c.in_handover_id; });
            var total = active.reduce(function (s, c) { return s + (+c.value || 0); }, 0);
            var info = [['الكود', e.code], ['الرقم القومي', e.national_id], ['القسم', e.department], ['الوظيفة', e.job_title], ['الفرع', e.branch], ['الموبايل', e.phone], ['البريد', e.email]]
                .filter(function (x) { return x[1]; }).map(function (x) { return '<span><span class="info-label">' + x[0] + ':</span> ' + esc(x[1]) + '</span>'; }).join('');
            var body = '<div class="emp-info">' + info + (+e.active ? '' : ' <span class="label label-default">موقوف</span>') + '</div>' +
                '<div class="vs-kpi-grid"><div class="vs-kpi"><span class="num">' + active.length + '</span><span class="lbl">أصناف في العهدة</span></div>' +
                '<div class="vs-kpi"><span class="num">' + money(total) + '</span><span class="lbl">قيمة العهدة</span></div>' +
                '<div class="vs-kpi' + (d.handovers.filter(function (h) { return !h.ack_at && !h.paper_signed_on; }).length ? '' : ' zero') + '"><span class="num">' + d.handovers.filter(function (h) { return !h.ack_at && !h.paper_signed_on; }).length + '</span><span class="lbl">سندات بانتظار التوقيع</span></div></div>' +
                '<div class="table-scroll"><table class="table table-bordered table-condensed"><thead><tr>' + (has('ret') || has('transfer') ? '<th></th>' : '') + typeTh() + '<th>كود الأصل</th><th>الصنف</th><th>' + keyLabel('') + '</th><th>المواصفات والملحقات</th><th>القيمة</th><th>تاريخ التسليم</th><th>السند</th><th>التوقيع</th><th>حالة العهدة</th></tr></thead><tbody>' +
                (d.custody.length ? d.custody.map(function (c) {
                    var act = !c.in_handover_id;
                    return '<tr class="' + (act || +c.pending_return ? '' : 'row-returned') + '">' + (has('ret') || has('transfer') ? '<td>' + (act ? '<input type="checkbox" class="emp-check" value="' + c.id + '"' + (c.item_status === ST.maint ? ' disabled title="الجهاز جاري الصيانة"' : '') + '>' : '') + '</td>' : '') +
                        typeTd(c) + '<td>' + esc(c.code) + '</td><td>' + esc(c.item_name) + '</td><td dir="ltr">' + esc(c.serial_no || '-') + '</td><td class="details-cell">' + itemDetails(c) + '</td><td>' + money(c.value) + '</td><td>' + esc(c.assigned_at) +
                        '</td><td><a href="#" data-act="handover" data-id="' + c.out_handover_id + '">' + esc(c.out_doc_no) + '</a></td><td>' + ackLabel(c.out_ack_at, c.out_paper_on) + '</td><td>' +
                        custodyStatusCell(c) + '</td></tr>';
                }).join('') : '<tr><td colspan="12" class="empty">لا يوجد سجل عهد لهذا الموظف</td></tr>') + '</tbody></table></div>';
            var acc = d.account;
            body = '<div class="emp-account">' + (acc ? '<i class="fa fa-id-badge"></i> حساب دخول "عهدتي": <b dir="ltr">' + esc(acc.username) + '</b>' + (+acc.active ? '' : ' <span class="label label-default">موقوف</span>')
                : '<i class="fa fa-id-badge"></i> ليس للموظف حساب دخول بعد' + (has('user_save') && +e.active ? ' <button class="btn btn-success btn-xs btn-action" id="empAccount"><i class="fa fa-user-plus"></i> إنشاء حساب دخول "عهدتي"</button>' : '')) +
                (d.open_requests ? ' · ' + (canExecMaint() ? '<a href="#reqexec" data-rtab="maint" data-preset=\'' + esc(JSON.stringify({ emp_id: e.id, status: 'open' })) + '\'><i class="fa fa-wrench"></i> ' + d.open_requests + ' طلب صيانة مفتوح</a>'
                    : '<span class="text-warning"><i class="fa fa-wrench"></i> ' + d.open_requests + ' طلب صيانة مفتوح عند الـ IT</span>') : '') + '</div>' + body;
            // يستلم عهدة بس الموظف المتعيّن من نظام الـ HR (له إدارة وحالته نشط)
            var hired = +e.active && e.dept_id && e.hr_status === 'نشط';
            if (!hired) body = '<div class="alert alert-warning"><i class="fa fa-info-circle"></i> ' + (e.hr_status === 'إخلاء طرف' ? 'الموظف في إخلاء طرف: لا يستلم عهدة جديدة، ويجب أن يُرجع ما معه قبل شهادة إخلاء الطرف.' : 'الموظف غير معيَّن حاليًا في «HR»، لذا لا يمكنه استلام عهدة.') + '</div>' + body;
            var footer = (has('handover') && hired ? '<button class="btn btn-success btn-action" data-act="assign" data-emp="' + e.id + '" data-emp-name="' + esc(e.name) + '"><i class="fa fa-share"></i> تسليم عهدة</button>' : '') +
                (has('ret') && active.length ? '<button class="btn btn-warning btn-action" id="empReturn"><i class="fa fa-undo"></i> ارتجاع المحدد</button>' : '') +
                (has('transfer') && active.length ? '<button class="btn btn-primary btn-action" id="empTransfer"><i class="fa fa-random"></i> نقل المحدد</button>' : '') +
                (has('pg_assets') || has('pg_hrleave') ? '<button class="btn btn-default btn-action" data-act="print-emp" data-id="' + e.id + '"><i class="fa fa-print"></i> ' + (active.length ? 'طباعة بيان العهدة' : 'طباعة إخلاء طرف') + '</button>' : '') +
                (canView('hrprofile') ? '<button class="btn btn-default btn-action" data-act="hr-profile" data-id="' + e.id + '"><i class="fa fa-id-card-o"></i> ملف الموظف في الـ HR</button>' : '') +
                '<button class="btn btn-default btn-action" data-dismiss="modal">إغلاق</button>';
            var $m = modal('<i class="fa fa-id-card-o"></i> بطاقة عهدة: ' + esc(e.name), body, footer, 'modal-lg');
            var picked = function () {
                var ids = $m.find('.emp-check:checked').map(function () { return +this.value; }).get();
                if (!ids.length) { toast('حدد الأصناف أولًا', 'warning'); return null; }
                return d.custody.filter(function (c) { return ids.indexOf(+c.id) >= 0; }).map(function (c) { return $.extend({ employee_name: e.name }, c); });
            };
            $m.find('#empAccount').on('click', function () { employeeAccountDialog(e); });
            $m.on('click', '.emp-account a[href="#reqexec"]', function () { $m.modal('hide'); });
            $m.find('#empReturn').on('click', function () { var r = picked(); if (r) returnDialog(r, false); });
            $m.find('#empTransfer').on('click', function () { var r = picked(); if (r) returnDialog(r, true); });
        });
    }

    // ------------------------------------------------------------ العمر الافتراضي (الوقت المتبقي بس، من غير حساب قيمة)
    function lifeText(m) {
        m = +m; if (!m) return '';
        var y = Math.floor(m / 12), r = m % 12;
        var ys = y === 1 ? 'سنة' : y === 2 ? 'سنتين' : y ? y + (y <= 10 ? ' سنين' : ' سنة') : '';
        var ms = r === 1 ? 'شهر' : r === 2 ? 'شهرين' : r ? r + (r <= 10 ? ' شهور' : ' شهر') : '';
        return [ys, ms].filter(Boolean).join(' و');
    }
    function lifeLeftText(days) {
        var d = Math.abs(+days);
        var t = d >= 60 ? lifeText(Math.round(d / 30.44)) : d === 1 ? 'يوم' : d === 2 ? 'يومين' : d + (d <= 10 ? ' أيام' : ' يوم');
        return +days > 0 ? 'باقي ' + t : 'انتهى منذ ' + t;
    }
    // خلية العمر الافتراضي في الجداول: شريط اللي عدّى من العمر + الوقت المتبقي
    function lifeCell(i) {
        if (!i.life_months) return '<span class="info-label">-</span>';
        var cls = i.life_state === 'expired' ? 'expired' : i.life_state === 'soon' ? 'soon' : 'ok';
        if (!i.life_alert && cls !== 'ok') cls += ' muted';
        return '<div class="life-cell ' + cls + '" title="العمر الافتراضي ' + esc(lifeText(i.life_months)) + (i.life_from_type ? ' (المعتاد للنوع)' : '') + ' — ينتهي <bdi>' + esc(i.life_end) + '</bdi>">' +
            '<div class="life-bar"><span style="width:' + i.life_pct + '%"></span></div>' +
            '<small>' + (cls.indexOf('expired') === 0 ? '<i class="fa fa-exclamation-circle"></i> ' : cls.indexOf('soon') === 0 ? '<i class="fa fa-clock-o"></i> ' : '') + esc(lifeLeftText(i.life_days_left)) + '</small>' +
            '</div>';
    }
    function lifeToggle() {
        return fToggle('life', 'العمر الافتراضي', [['', 'الكل', 'all'], ['alert', 'قارب على الانتهاء أو خارجه', 'off'], ['soon', 'قارب على الانتهاء', 'on'], ['expired', 'انتهى', 'off'], ['none', 'بدون عمر محدد', 'all']], '');
    }

    // اسم/كود الأصل قابل للضغط من أي مكان يظهر فيه: يفتح نافذة تفاصيل الأصل (mreq = رقم طلب الصيانة إن فُتح من طلب)
    function itemLink(id, html, mreq) {
        return id ? '<a href="#" class="item-link" data-act="item" data-id="' + (+id) + '"' + (mreq ? ' data-mreq="' + (+mreq) + '"' : '') + ' title="تفاصيل الأصل">' + html + '</a>' : html;
    }
    function itemCard(id, opt) {
        opt = opt || {};
        api('items.get', $.extend({ id: id }, opt.mreq ? { maint: opt.mreq } : {}), 'GET').then(function (d) {
            var i = d.item;
            var spec = typeDef(i.type).fields.map(function (f) {
                var v = specCell(i, f.key);
                return v === '-' ? '' : '<span><span class="info-label">' + esc(f.label) + ':</span> ' + v + '</span>';
            }).join('');
            var info = [['الكود', i.code], ['تاريخ الشراء', i.purchase_date], ['القيمة', i.value !== null ? money(i.value) : ''], ['المكان', i.location], ['الحالة الفنية', i.item_condition]]
                .filter(function (x) { return x[1]; }).map(function (x) { return '<span><span class="info-label">' + x[0] + ':</span> ' + esc(x[1]) + '</span>'; }).join('');
            var life = i.life_months ? '<div class="life-box ' + i.life_state + (i.life_alert ? ' alert-on' : '') + '"><div class="vs-group-label"><i class="fa fa-hourglass-half"></i> العمر الافتراضي</div>' +
                '<div class="emp-info">' + [['العمر الافتراضي', lifeText(i.life_months) + (i.life_from_type ? ' (المعتاد للنوع)' : '')], ['يبدأ من', '<bdi>' + esc(i.life_start) + '</bdi>' + (i.purchase_date ? '' : ' <small>(تاريخ الإضافة)</small>')],
                    ['ينتهي في', '<bdi>' + esc(i.life_end) + '</bdi>']]
                    .map(function (x) { return '<span><span class="info-label">' + x[0] + ':</span> ' + (x[0] === 'العمر الافتراضي' ? esc(x[1]) : x[1]) + '</span>'; }).join('') +
                '</div>' + lifeCell(i) + '</div>' : '';
            // فتح السند لمن لديه نظام الأصول فقط، وغيره يرى رقم السند نصًا
            var doc = function (hid, no) { return d.can_docs ? '<a href="#" data-act="handover" data-id="' + hid + '">' + esc(no) + '</a>' : esc(no || '-'); };
            var linked = d.linked_by ? '<p><span class="info-label"><i class="fa ' + typeDef(d.linked_by.type).icon + '"></i> مرتبطة بالجهاز:</span> <a href="#" data-act="item" data-id="' + d.linked_by.id + '">' +
                esc(d.linked_by.code + ' — ' + d.linked_by.name) + '</a></p>' : '';
            var body = '<div class="emp-info">' + typeBadge(i) + ' ' + info + ' ' + statusLabel(i.status) + '</div><div class="emp-info spec-info">' + spec + '</div>' + linked + life + (i.notes ? '<p><span class="info-label">ملاحظات:</span> ' + esc(i.notes) + '</p>' : '') +
                '<div class="vs-group-label">سجل التداول</div><div class="table-scroll"><table class="table table-bordered table-condensed"><thead><tr><th>الموظف</th><th>القسم</th><th>تاريخ التسليم</th><th>الحالة</th><th>سند التسليم</th><th>تاريخ الإرجاع</th><th>الحالة</th><th>سند الإرجاع</th></tr></thead><tbody>' +
                (d.history.length ? d.history.map(function (c) {
                    return '<tr><td>' + esc(c.employee_name) + '</td><td>' + esc(c.department || '-') + '</td><td>' + esc(c.assigned_at) + '</td><td>' + esc(c.condition_out || '') +
                        '</td><td>' + doc(c.out_handover_id, c.out_doc_no) + '</td><td>' + esc(c.returned_at || '-') + '</td><td>' + esc(c.condition_in || '-') +
                        '</td><td>' + (c.in_handover_id ? doc(c.in_handover_id, c.in_doc_no) : '-') + '</td></tr>';
                }).join('') : '<tr><td colspan="8" class="empty">لم يُسلَّم هذا الصنف لأي موظف بعد</td></tr>') + '</tbody></table></div>';
            var back = opt.back;
            var $m = modal('<i class="fa fa-cube"></i> ' + esc(i.code + ' — ' + i.name), body,
                (back ? '<button class="btn btn-default btn-action" id="itemBack"><i class="fa fa-arrow-right"></i> رجوع</button>' : '') + '<button class="btn btn-default btn-action" data-dismiss="modal">إغلاق</button>', 'modal-lg');
            $m.data('reopen', function () { itemCard(id, opt); });
            if (back) $m.find('#itemBack').one('click', back);
        });
    }

    // حقل من حقول نوع الصنف حسب تعريفه في types.json
    function typeFieldInput(t, f, v) {
        // ربط بصنف آخر (مثل شريحة ماكينة POS): القائمة تُملأ من السيرفر بعد فتح النموذج
        if (f.input === 'item_ref') {
            return '<select class="form-control spec item-ref" data-key="' + f.key + '" data-ref-type="' + esc(f.ref_type) + '" data-value="' + esc(v || '') + '">' +
                '<option value="' + esc(v || '') + '">جاري التحميل...</option></select>' +
                '<small class="info-label">اختياري — الشريحة الواحدة تُربط بجهاز واحد فقط</small>';
        }
        if (f.input === 'checks') {
            return '<div class="spec-checks">' + f.options.map(function (o) {
                return '<label class="checkbox-inline"><input type="checkbox" class="spec-check" data-key="' + f.key + '" value="' + esc(o) + '"' + ($.isArray(v) && v.indexOf(o) >= 0 ? ' checked' : '') + '> ' + esc(o) + '</label>';
            }).join('') + '</div>';
        }
        if (f.options) return '<select class="form-control spec" data-key="' + f.key + '"' + (f.required ? ' required' : '') + '>' + options(f.options, v || '', '-- اختر --') + '</select>';
        var type = f.input === 'date' ? 'date' : f.input === 'number' ? 'number' : 'text', dl = 'dl-' + t + '-' + f.key;
        return '<input class="form-control spec" data-key="' + f.key + '" type="' + type + '"' + (type === 'number' ? ' step="0.01" min="0"' : '') + (f.ltr ? ' dir="ltr"' : '') +
            (f.required ? ' required' : '') + (f.placeholder ? ' placeholder="' + esc(f.placeholder) + '"' : '') + (f.suggest ? ' list="' + dl + '"' : '') + ' value="' + esc(v || '') + '">' +
            (f.suggest ? datalist(dl, f.suggest) : '');
    }

    function typeFieldsHtml(t, specs, refs) {
        return '<div class="col-xs-12"><div class="vs-group-label"><i class="fa ' + typeDef(t).icon + '"></i> بيانات ' + esc(typeDef(t).label) + '</div></div>' +
            typeDef(t).fields.map(function (f) {
                var v = f.input === 'item_ref' ? (refs || {})[f.key] : specs[f.key];
                return fg(f.input === 'checks' ? 12 : 4, esc(f.label) + (f.required ? ' *' : ''), typeFieldInput(t, f, v));
            }).join('');
    }

    // يملأ قوائم الربط (الشرائح) ويعطّل المرتبط منها بجهاز آخر
    function loadRefOptions($scope, selfId) {
        $scope.find('select.item-ref').each(function () {
            var $s = $(this), cur = String($s.data('value') || '');
            api('items.ref_options', { type: $s.data('ref-type') }, 'GET').then(function (list) {
                $s.html('<option value="">-- بدون --</option>' + list.map(function (o) {
                    var busy = o.linked_id && String(o.linked_id) !== String(selfId || '');
                    return '<option value="' + o.id + '"' + (String(o.id) === cur ? ' selected' : '') + (busy ? ' disabled' : '') + '>' +
                        esc(o.serial_no + (o.brand ? ' - ' + o.brand : '') + ' (' + o.code + ')' + (busy ? ' — مرتبطة بـ ' + o.linked_code : '')) + '</option>';
                }).join(''));
            });
        });
    }

    function collectSpecs($form) {
        var o = {};
        $form.find('.spec').each(function () { o[$(this).data('key')] = $(this).val(); });
        $form.find('.spec-check:checked').each(function () { var k = $(this).data('key'); (o[k] = o[k] || []).push(this.value); });
        return o;
    }

    function itemForm(id, presetType) {
        var load = id ? api('items.get', { id: id }, 'GET').then(function (d) { return d.item; })
            : $.Deferred().resolve({ type: presetType || (current && current.tab && activeKeys().indexOf(current.tab()) >= 0 && current.tab()) || activeKeys()[0], status: ST.store, item_condition: 'جديد', specs: {} }).promise();
        load.then(function (i) {
            var type = i.type, assigned = isAssigned(i.status), manual = S.meta.manual_statuses;
            var typePicker = id ? '<p class="form-control-static">' + typeBadge(i) + ' <small class="info-label">نوع الصنف لا يتغير بعد إضافته</small></p>'
                : activeKeys().length === 1 ? '<p class="form-control-static">' + typeBadge(i) + '</p>'
                : '<div class="btn-group" id="itType">' + activeKeys().map(function (t) {
                    return '<button type="button" class="btn btn-default' + (t === type ? ' active' : '') + '" data-type="' + t + '"><i class="fa ' + typeDef(t).icon + '"></i> ' + esc(typeDef(t).label) + '</button>';
                }).join('') + '</div>';
            var body = '<form id="itemForm" class="row">' +
                '<input type="hidden" name="id" value="' + esc(i.id || '') + '">' +
                fg(12, 'نوع الصنف', typePicker) +
                '<div id="itFields" class="clearfix">' + typeFieldsHtml(type, i.specs || {}, i.refs) + '</div>' +
                '<div class="col-xs-12"><div class="vs-group-label"><i class="fa fa-archive"></i> بيانات الأصل</div></div>' +
                fg(4, 'كود الأصل', '<input class="form-control" name="code" value="' + esc(i.code || '') + '" placeholder="يُولَّد تلقائيًا إن تُرك فارغًا">') +
                fg(4, 'تاريخ الشراء', '<input class="form-control" type="date" name="purchase_date" value="' + esc(i.purchase_date || '') + '">') +
                fg(4, 'القيمة (ج.م)', '<input class="form-control" type="number" step="0.01" min="0" name="value" value="' + esc(i.value === null || i.value === undefined ? '' : i.value) + '">') +
                fg(4, 'المكان / المخزن', '<input class="form-control" name="location" list="dlLoc" value="' + esc(i.location || '') + '">' + datalist('dlLoc', S.lookups.locations)) +
                fg(4, 'الحالة الفنية', '<select class="form-control" name="item_condition">' + options(S.meta.conditions, i.item_condition) + '</select>') +
                fg(4, 'العمر الافتراضي', lifeInput(i.useful_life_months, type)) +
                fg(4, 'الحالة', assigned ? '<p class="form-control-static">' + statusLabel(i.status) + ' <small class="info-label">' + (i.status === ST.maint ? 'تعود «في الخدمة» عندما ينتهي قسم الـ IT من الصيانة' : i.status === ST.sign ? 'تصبح «في الخدمة» بمجرد رفع الإقرار الموقّع على سند التسليم' : 'تتغير بالمرتجع') + '</small></p>'
                    : '<select class="form-control" name="status">' + options(manual.concat(!i.status || manual.indexOf(i.status) >= 0 ? [] : [i.status]), i.status || ST.store) + '</select>' +
                    '<small class="info-label">«مفقودة» تُغلق الصنف، ولا يعيده للمخزن إلا مدير النظام</small>') +
                fg(12, 'ملاحظات', '<textarea class="form-control" name="notes" rows="2">' + esc(i.notes || '') + '</textarea>') + '</form>';
            var title = function () { return '<i class="fa ' + typeDef(type).icon + '"></i> ' + (id ? 'تعديل ' : 'إضافة ') + esc(typeDef(type).label); };
            var $m = modal(title(), body, saveFooter(), 'modal-lg');
            loadRefOptions($m, id);
            $m.find('#itType').on('click', '[data-type]', function () {
                type = String($(this).data('type'));
                $(this).addClass('active').siblings().removeClass('active');
                $m.find('#itFields').html(typeFieldsHtml(type, {}));
                $m.find('.life-input .info-label').html(lifeHint(type));
                $m.find('.modal-title').html(title());
                loadRefOptions($m, id);
            });
            $m.find('#btnSave').on('click', function () {
                var $form = $m.find('#itemForm');
                if (!$form[0].checkValidity()) { $form[0].reportValidity(); return; }
                var $b = $(this).prop('disabled', true);
                api('items.save', $.extend(formData($form), { type: type, specs: collectSpecs($form), useful_life_months: lifeValue($form) })).then(function (r) {
                    $m.modal('hide');
                    toast('تم حفظ ' + typeDef(type).label + ' ' + r.code);
                    refresh();
                    loadLookups();
                }).always(function () { $b.prop('disabled', false); });
            });
        });
    }

    // العمر الافتراضي في الفورم: رقم + وحدة (سنة/شهر)، والقيمة بتتحفظ بالشهور
    function lifeInput(months, type) {
        months = +months || 0;
        var years = months && months % 12 === 0;
        return '<div class="life-input"><div class="input-group"><input class="form-control" type="number" min="1" max="600" step="1" name="life_n" value="' + (months ? (years ? months / 12 : months) : '') + '"' +
            (type ? ' placeholder="' + esc(typeDef(type).life_months ? (typeDef(type).life_months % 12 ? typeDef(type).life_months : typeDef(type).life_months / 12) : '') + '"' : '') + '>' +
            '<span class="input-group-btn" style="width:90px"><select class="form-control" name="life_u"><option value="12"' + (years || !months ? ' selected' : '') + '>سنة</option><option value="1"' + (months && !years ? ' selected' : '') + '>شهر</option></select></span></div>' +
            (type !== undefined ? '<small class="info-label">' + lifeHint(type) + '</small>' : '') + '</div>';
    }
    function lifeHint(type) {
        var m = typeDef(type).life_months;
        return m ? 'فارغ = المعتاد لنوع «' + esc(typeDef(type).label) + '» (' + esc(lifeText(m)) + ')' : 'فارغ = بدون عمر افتراضي';
    }
    function lifeValue($scope) {
        var n = +$scope.find('[name=life_n]').val();
        return n > 0 ? Math.round(n * +$scope.find('[name=life_u]').val()) : '';
    }

    // تعديل بيانات الموظف الأساسية من بروفايل الـ HR (التعيين نفسه من «تعيين موظف»، والإدارة من التسكين)
    function employeeForm(id) {
        api('employees.get', { id: id }, 'GET').then(function (d) { return d.employee; }).then(function (e) {
            var body = '<form id="empForm" class="row"><input type="hidden" name="id" value="' + esc(e.id || '') + '">' +
                fg(6, 'الاسم بالكامل *', '<input class="form-control" name="name" required value="' + esc(e.name || '') + '">') +
                fg(3, 'كود الموظف', '<input class="form-control" name="code" value="' + esc(e.code || '') + '">') +
                fg(3, 'الرقم القومي', '<input class="form-control" name="national_id" dir="ltr" maxlength="14" value="' + esc(e.national_id || '') + '">') +
                fg(4, 'الوظيفة', '<input class="form-control" name="job_title" value="' + esc(e.job_title || '') + '">') +
                fg(4, 'الفرع', '<input class="form-control" name="branch" list="dlBr" value="' + esc(e.branch || '') + '">' + datalist('dlBr', S.lookups.branches)) +
                fg(4, 'الموبايل', '<input class="form-control" name="phone" dir="ltr" value="' + esc(e.phone || '') + '">') +
                fg(5, 'البريد الإلكتروني', '<input class="form-control" type="email" name="email" dir="ltr" value="' + esc(e.email || '') + '">') +
                fg(12, 'ملاحظات', '<textarea class="form-control" name="notes" rows="2">' + esc(e.notes || '') + '</textarea>') + '</form>';
            var $m = modal('<i class="fa fa-user"></i> تعديل بيانات الموظف', body, saveFooter(), 'modal-lg');
            $m.find('#btnSave').on('click', function () {
                saveForm($m, 'employees.save', $m.find('#empForm'), 'تم حفظ بيانات الموظف').then(function () { loadLookups(); });
            });
        });
    }


    // إنشاء حساب دخول "عهدتي" للموظف من كارت الموظف
    function employeeAccountDialog(e) {
        var suggested = String(e.code || '').toLowerCase().replace(/[^a-z0-9._-]/g, '');
        var body = '<form id="accForm" class="row">' +
            '<div class="col-xs-12"><p>سيُنشأ للموظف <b>' + esc(e.name) + '</b> حساب يدخل به إلى صفحة <b>"عهدتي"</b> فقط: يطّلع على العهدة التي معه، ويوقّع على السندات، ويطلب الصيانة.</p></div>' +
            fg(6, 'اسم المستخدم (إنجليزي)', '<input class="form-control" name="username" dir="ltr" required pattern="[A-Za-z0-9._\\-]{3,64}" value="' + esc(suggested.length >= 3 ? suggested : '') + '" placeholder="مثال: ahmed.m">') +
            fg(6, 'كلمة المرور (8 أحرف على الأقل)', '<input class="form-control" type="password" name="password" dir="ltr" required minlength="8" autocomplete="new-password">') +
            '<div class="col-xs-12"><small class="info-label">عند أول دخول، سيطلب منه النظام تغيير كلمة المرور.</small></div></form>';
        var $m = modal('<i class="fa fa-user-plus"></i> حساب دخول "عهدتي"', body,
            '<button class="btn btn-success btn-action" id="btnSave"><i class="fa fa-check"></i> إنشاء الحساب</button><button class="btn btn-default btn-action" data-dismiss="modal">إلغاء</button>');
        $m.find('#btnSave').on('click', function () {
            var $f = $m.find('#accForm');
            if (!$f[0].checkValidity()) { $f[0].reportValidity(); return; }
            var v = formData($f), $b = $(this).prop('disabled', true);
            api('users.save', { username: v.username, password: v.password, name: e.name, role: 'user', perms: ['pg_mycustody', 'maint_request'], employee_id: e.id, active: 1 }).then(function () {
                toast('أُنشئ حساب الدخول للموظف ' + e.name);
                employeeCard(e.id);
            }).always(function () { $b.prop('disabled', false); });
        });
    }

    // ------------------------------------------------------------ المستخدمين والصلاحيات (نفس شكل صفحة المستخدمين في الـ CMS)
    // صندوق لكل نظام، وجواه «الصفحات» (تظهر له في القائمة) و«الإجراءات» (يقدر يعملها). الأسماء من S.meta.perms
    var PERM_SECTIONS = [['system', 'الأصول'], ['finance', 'الطلبات'], ['hr', 'HR'], ['users', 'المستخدمين']];
    // يقدر يتعامل مع المستخدم ده؟ (مالوش صلاحيات أكتر مني) — نفس guard_user في lib.php
    function canTouch(u) { return userPerms(u).every(function (k) { return has(k) || !S.meta.perms[k]; }); }
    function userPerms(u) { return (u.perms || []).filter(function (p) { return S.meta.perms[p]; }); }
    function permLabel(k) { return S.meta.perms[k] ? S.meta.perms[k].label : k; }
    // الاسم الكامل (للبحث والقوائم): النظام — الصفحة / الإجراء
    function permFull(k) {
        var d = S.meta.perms[k]; if (!d) return k;
        var sec = PERM_SECTIONS.filter(function (x) { return x[0] === d.section; })[0];
        return (sec ? sec[1] + ' — ' : '') + (d.kind === 'page' ? 'صفحة ' : '') + d.label;
    }
    function permKeys(section, kind) { return Object.keys(S.meta.perms).filter(function (k) { return S.meta.perms[k].section === section && S.meta.perms[k].kind === kind; }); }
    // صناديق الصلاحيات: disabled(k) بترجع true للصلاحية اللي مينفعش تتغير (مثلًا مش معاك)
    function permPanelsHtml(sel, disabled) {
        var item = function (k) {
            var off = disabled && disabled(k);
            return '<label class="perm-item' + (off ? ' text-muted' : '') + '"><input type="checkbox" class="perm" value="' + k + '"' + (sel.indexOf(k) >= 0 ? ' checked' : '') + (off ? ' disabled' : '') + '> ' + esc(permLabel(k)) + '</label>';
        };
        var every = Object.keys(S.meta.perms).every(function (k) { return sel.indexOf(k) >= 0; });
        return '<div class="perm-allbar"><label><input type="checkbox" class="perm-all"' + (every ? ' checked' : '') + '> كل الصلاحيات</label> <small class="info-label">(تعلّم كل الصناديق، ثم يمكنك إزالة ما تريد)</small></div>' +
            PERM_SECTIONS.map(function (p) {
            var pages = permKeys(p[0], 'page'), acts = permKeys(p[0], 'action'), keys = pages.concat(acts);
            if (!keys.length) return '';
            var all = keys.every(function (k) { return sel.indexOf(k) >= 0; });
            return '<div class="perm-panel" data-panel="' + p[0] + '"><div class="perm-panel-head"><label><input type="checkbox" class="panel-all"' + (all ? ' checked' : '') + '> ' + esc(p[1]) + '</label></div>' +
                '<div class="perm-panel-body">' + (pages.length ? '<div class="perm-sub"><i class="fa fa-file-o"></i> الصفحات</div>' + pages.map(item).join('') : '') +
                (acts.length ? '<div class="perm-sub"><i class="fa fa-bolt"></i> الإجراءات</div>' + acts.map(item).join('') : '') + '</div></div>';
        }).join('');
    }
    // سلوك الصناديق: "الكل" بيعلّم الصندوق كله
    function bindPermPanels($m) {
        var sync = function () {
            $m.find('.perm-panel').each(function () { var $c = $(this).find('.perm:not(:disabled)'); $(this).find('.panel-all').prop('checked', $c.length && $c.filter(':checked').length === $c.length); });
            var $a = $m.find('.perm:not(:disabled)'); $m.find('.perm-all').prop('checked', $a.length && $a.filter(':checked').length === $a.length);
        };
        $m.on('change', '.perm-all', function () { $m.find('.perm:not(:disabled)').prop('checked', this.checked); sync(); })
            .on('change', '.panel-all', function () { $(this).closest('.perm-panel').find('.perm:not(:disabled)').prop('checked', this.checked); sync(); })
            .on('change dep', '.perm', sync);
        sync();
    }
    // الأنظمة اللي يفتحها (فيه صفحة واحدة على الأقل منها)
    function mainSections(u) {
        var mine = userPerms(u);
        return PERM_SECTIONS.filter(function (p) { return permKeys(p[0], 'page').some(function (k) { return mine.indexOf(k) >= 0; }); })
            .map(function (p) { return '<span class="sec-chip">' + esc(p[1]) + '</span>'; }).join(' ') || '-';
    }
    function permCount(n) { return n === 0 ? 'لا توجد صلاحيات' : n === 1 ? 'صلاحية واحدة' : n === 2 ? 'صلاحيتين' : n + (n >= 3 && n <= 10 ? ' صلاحيات' : ' صلاحية'); }
    function titleNames(u) { return (u.titles || []).map(function (id) { var t = (S.titles || []).filter(function (x) { return x.id === +id; })[0]; return t ? t.name : null; }).filter(Boolean); }
    function yesNo(on) { return on ? '<i class="fa fa-check text-success"></i>' : '<i class="fa fa-times text-danger"></i>'; }
    function printTable(title, tableHtml) {
        var w = window.open('', '_blank');
        if (!w) { toast('اسمح بالنوافذ المنبثقة لتتمكن من الطباعة', 'warning'); return; }
        w.document.write('<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>' + esc(title) + '</title><style>body{font-family:"Noto Kufi Arabic",Tahoma,sans-serif;font-size:12px;padding:16px}' +
            'h2{font-size:16px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #bbb;padding:5px 7px;text-align:right}th{background:#e9eef3}</style></head><body><h2>' + esc(title) + ' — ' + esc(S.meta.today) + '</h2>' + tableHtml + '</body></html>');
        w.document.close();
        // الطباعة من هنا مش من سكريبت جوه النافذة: سياسة CSP بتمنع السكريبتات المضمّنة
        setTimeout(function () { try { w.focus(); w.print(); } catch (e) { } }, 300);
    }

    views.users = function () {
        current = null;
        var $c = $('#content').html('<div class="empty"><i class="fa fa-spinner fa-spin"></i></div>');
        var U = { rows: [], page: 0, size: +(S.usersPageSize || 10), f: { q: '', name: '', title: '', active: '1', perm: '' } };
        var load = function () {
            return $.when(api('users.list', null, 'GET'), api('titles.list', null, 'GET')).then(function (rows, titles) { U.rows = rows; S.titles = titles; S.usersRows = rows; if ($.contains(document, $c[0])) draw(); });
        };
        current = { reload: load, rows: function () { return U.rows; } };
        function filtered() {
            var f = U.f;
            return U.rows.filter(function (u) {
                if (f.q && (u.username + ' ' + (u.email || '')).toLowerCase().indexOf(f.q.toLowerCase()) < 0) return false;
                if (f.name && u.name.indexOf(f.name) < 0) return false;
                if (f.title && (u.titles || []).indexOf(+f.title) < 0) return false;
                if (f.active !== '' && +u.active !== +f.active) return false;
                if (f.perm && (u.perms || []).indexOf(f.perm) < 0) return false;
                return true;
            });
        }
        function draw() {
            var list = filtered(), pages = Math.max(1, Math.ceil(list.length / U.size));
            U.page = Math.min(U.page, pages - 1);
            var slice = list.slice(U.page * U.size, (U.page + 1) * U.size), imp = has('user_impersonate');
            var row = function (u) {
                var locked = !canTouch(u), me = +u.id === +S.user.id, tn = titleNames(u);
                var icon = function (act, cls, ico, title, off) { return '<td class="ico"><button type="button" class="btn btn-link btn-ico ' + cls + '" data-uact="' + act + '" data-id="' + u.id + '" title="' + title + '"' + (off ? ' disabled' : '') + '><i class="fa ' + ico + '"></i></button></td>'; };
                return '<tr class="' + (+u.active ? '' : 'row-returned') + '"><td dir="ltr" class="text-left">' + esc(u.username) +
                    (+u.totp_enabled ? ' <button type="button" class="btn btn-link btn-ico text-success" ' + (has('user_save') && !locked && !me ? 'data-uact="mfareset" data-id="' + u.id + '" title="التحقق بخطوتين مفعّل — اضغط لإلغائه (لو فقد الموظف هاتفه)"' : 'disabled title="التحقق بخطوتين مفعّل"') + '><i class="fa fa-shield"></i></button>' : '') + '</td><td>' + esc(u.name) +
                    (u.employee_id ? '<br><small class="info-label"><i class="fa fa-id-badge"></i> ' + esc(u.employee_name || '') + '</small>' : '') + '</td>' +
                    '<td><span title="' + esc(userPerms(u).map(permFull).join('\n')) + '">' + permCount(userPerms(u).length) + '</span></td>' +
                    '<td>' + (tn.length ? esc(tn.join('، ')) : '<span class="info-label">-</span>') + '</td>' +
                    '<td class="ico"><button type="button" class="btn btn-link btn-ico" data-uact="active" data-id="' + u.id + '" title="' + (+u.active ? 'نشط — اضغط للإيقاف' : 'موقوف — اضغط للتفعيل') + '"' + (locked || me ? ' disabled' : '') + '>' + yesNo(+u.active) + '</button></td>' +
                    icon('delete', 'text-danger', 'fa-trash', 'حذف', locked || me) + icon('copy', 'text-primary', 'fa-files-o', 'نسخ المستخدم (مستخدم جديد بنفس الصلاحيات)', locked) +
                    icon('edit', 'text-primary', 'fa-pencil-square-o', 'تعديل', locked) +
                    icon('switch', 'text-primary', 'fa-toggle-on', 'الدخول باسم هذا المستخدم', !imp || locked || me || !+u.active || !!S.impersonator) +
                    icon('copyperms', 'text-primary', 'fa-clipboard', 'نسخ صلاحيات مستخدم آخر إلى هذا المستخدم', locked || me) +
                    '<td>' + mainSections(u) + '</td><td class="ico">' + yesNo((u.perms || []).indexOf('pg_mycustody') >= 0 && u.employee_id) + '</td></tr>';
            };
            var pager = '';
            if (pages > 1) {
                var li = function (p, txt, off, on) { return '<li class="' + (off ? 'disabled' : '') + (on ? ' active' : '') + '"><a href="#" data-upage="' + p + '">' + txt + '</a></li>'; };
                pager = '<ul class="pagination pagination-sm">' + li(0, 'الأول', U.page === 0) + li(U.page - 1, '&larr; السابق', U.page === 0);
                for (var i = Math.max(0, U.page - 2); i <= Math.min(pages - 1, U.page + 2); i++) pager += li(i, i + 1, false, i === U.page);
                pager += li(U.page + 1, 'التالى &rarr;', U.page >= pages - 1) + li(pages - 1, 'الأخير', U.page >= pages - 1) + '</ul>';
            }
            var titleOpts = (S.titles || []).map(function (t) { return { value: t.id, text: t.name }; });
            var permOpts = Object.keys(S.meta.perms).map(function (k) { return { value: k, text: permFull(k) }; });
            $c.html('<div class="cms-box"><div class="cms-box-head"><i class="fa fa-users"></i> المستخدمين</div><div class="cms-box-body">' +
                '<div class="cms-panel cms-add" data-uact="add"><i class="fa fa-user-plus"></i> إضافة مستخدم</div>' +
                // الوظائف والصلاحيات من نفس الصفحة: الوظيفة اللي بتتضاف هنا بتظهر على طول في نموذج المستخدم
                (has('title_save') || has('pg_titles') ? '<div class="cms-panel cms-titles-panel" data-uact="titles"><i class="fa fa-id-card-o"></i> الوظائف والصلاحيات <small>(' + (S.titles || []).length + ' وظيفة)</small></div>' +
                    '<div class="cms-titles-body"' + (S.usersTitlesOpen ? '' : ' style="display:none"') + '>' +
                    (has('title_save') ? '<button type="button" class="btn btn-success btn-sm btn-action" data-uact="addtitle"><i class="fa fa-plus"></i> إضافة وظيفة بصلاحياتها</button>' : '') +
                    '<div class="cms-title-chips">' + ((S.titles || []).length ? S.titles.map(function (t) {
                        return '<span class="cms-title-chip"' + (has('title_save') ? ' data-uact="edittitle" data-tid="' + t.id + '" title="تعديل صلاحيات الوظيفة"' : '') + '><b>' + esc(t.name) + '</b> <small>' + permCount(t.perms.length) + ' · ' + t.users_count + ' مستخدم</small>' +
                            (has('title_save') ? ' <i class="fa fa-pencil"></i>' : '') + '</span>';
                    }).join('') : '<span class="info-label">لا توجد وظائف بعد</span>') + '</div>' +
                    '<small class="info-label">عند إضافة مستخدم أو تعديله، علّم على الوظيفة فتُحدَّد صلاحياتها تلقائيًا.</small></div>' : '') +
                '<div class="cms-panel cms-search" data-uact="search"><i class="fa fa-search"></i> البحث</div>' +
                '<div class="cms-search-body"' + (S.usersSearchOpen ? '' : ' style="display:none"') + '><div class="row">' +
                fg(3, 'اسم المستخدم أو البريد الإلكتروني', '<input class="form-control" id="uq" dir="ltr" value="' + esc(U.f.q) + '">') + fg(3, 'الاسم بالكامل', '<input class="form-control" id="uname" value="' + esc(U.f.name) + '">') +
                fg(2, 'الوظيفة', '<select class="form-control" id="utitle">' + options(titleOpts, U.f.title, 'كل الوظائف') + '</select>') +
                fg(2, 'الصلاحية', '<select class="form-control" id="uperm">' + options(permOpts, U.f.perm, 'كل الصلاحيات') + '</select>') +
                fg(2, 'الحالة', '<select class="form-control" id="uactive">' + options([{ value: '1', text: 'نشط' }, { value: '0', text: 'موقوف' }], U.f.active, 'الكل') + '</select>') + '</div></div>' +
                '<div class="cms-toolbar"><label>عرض <select class="form-control input-sm" id="usize">' + [10, 25, 50, 100].map(function (n) { return '<option' + (n === U.size ? ' selected' : '') + '>' + n + '</option>'; }).join('') + '</select></label>' +
                '<span class="cms-tools"><button type="button" class="btn btn-default btn-sm" data-uact="print"><i class="fa fa-print"></i> طباعة</button><button type="button" class="btn btn-default btn-sm" data-uact="excel"><i class="fa fa-file-excel-o"></i> Excel</button></span></div>' +
                '<div class="table-scroll"><table class="table table-bordered table-striped cms-users" id="usersTable"><thead><tr><th>اسم المستخدم</th><th>الاسم بالكامل</th><th>الصلاحيات</th><th>الصلاحيات الشائعة (الوظائف)</th>' +
                '<th>نشط</th><th>حذف</th><th>نسخ</th><th>تعديل</th><th>Switch</th><th>نسخ الصلاحيات</th><th>الصلاحيات الرئيسية</th><th>الدخول على «عهدتي»</th></tr></thead><tbody>' +
                (slice.length ? slice.map(row).join('') : '<tr><td colspan="12" class="empty">لا يوجد مستخدمون مطابقون</td></tr>') + '</tbody></table></div>' +
                '<div class="cms-foot"><span>عرض ' + (list.length ? U.page * U.size + 1 : 0) + ' إلى ' + Math.min(list.length, (U.page + 1) * U.size) + ' من ' + list.length + ' سجل</span>' + pager + '</div></div></div>');
        }
        $c.on('click', '[data-uact]', function (e) {
            e.preventDefault();
            var act = $(this).data('uact'), u = U.rows.filter(function (x) { return x.id === +$(this).data('id'); }, this)[0];
            if (act === 'add') return userForm();
            if (act === 'search') { S.usersSearchOpen = !S.usersSearchOpen; $c.find('.cms-search-body').slideToggle(150); return; }
            if (act === 'titles') { S.usersTitlesOpen = !S.usersTitlesOpen; $c.find('.cms-titles-body').slideToggle(150); return; }
            if (act === 'addtitle') { S.usersTitlesOpen = true; return titleForm(); }
            if (act === 'edittitle') { var t = (S.titles || []).filter(function (x) { return x.id === +$(this).data('tid'); }, this)[0]; if (t) titleForm(t); return; }
            if (act === 'excel') return downloadExport('users', {});
            if (act === 'print') {
                var $t = $c.find('#usersTable').clone();
                $t.find('th:nth-child(n+5):nth-child(-n+10), td:nth-child(n+5):nth-child(-n+10)').remove();
                return printTable('المستخدمين', $t.prop('outerHTML'));
            }
            if (!u) return;
            if (act === 'edit') return userForm(u.id);
            if (act === 'copy') return userForm(null, u);
            if (act === 'copyperms') return copyPermsDialog(u, U.rows);
            if (act === 'switch') return confirmBox('ستدخل النظام باسم "' + u.name + '" وبصلاحياته فقط. متابعة؟').then(function () { api('auth.impersonate', { id: u.id }).then(function () { location.hash = 'home'; location.reload(); }); });
            if (act === 'active') return confirmBox((+u.active ? 'إيقاف' : 'تفعيل') + ' حساب «' + u.name + '»؟').then(function () { api('users.set_active', { id: u.id, active: +u.active ? 0 : 1 }).then(function () { toast(+u.active ? 'أُوقف الحساب' : 'فُعّل الحساب'); load(); }); });
            if (act === 'mfareset') return confirmBox('إلغاء التحقق بخطوتين لحساب «' + u.name + '»؟ سيُسجَّل خروجه من كل الأجهزة، ويدخل بكلمة المرور فقط حتى يفعّله من جديد.').then(function () { api('users.mfa_reset', { id: u.id }).then(function () { toast('أُلغي التحقق بخطوتين'); load(); }); });
            if (act === 'delete') return confirmBox('حذف حساب «' + u.name + '» نهائيًا؟ (إذا استُخدم الحساب على النظام فلن يُحذف، ويمكنك إيقافه)').then(function () { api('users.delete', { id: u.id }).then(function () { toast('حُذف الحساب'); load(); }); });
        }).on('click', '[data-upage]', function (e) { e.preventDefault(); if ($(this).parent().hasClass('disabled')) return; U.page = +$(this).data('upage'); draw(); })
            .on('change', '#usize', function () { U.size = S.usersPageSize = +this.value; U.page = 0; draw(); })
            .on('input change', '#uq, #uname, #utitle, #uperm, #uactive', function () {
                U.f = { q: $('#uq').val(), name: $('#uname').val(), title: $('#utitle').val(), perm: $('#uperm').val(), active: $('#uactive').val() };
                U.page = 0;
                var focus = this.id, pos = this.selectionStart;
                draw(); var el = document.getElementById(focus); if (el) { el.focus(); if (pos != null && el.setSelectionRange) try { el.setSelectionRange(pos, pos); } catch (x) { } }
            });
        load();
    };

    // نسخ صلاحيات (ووظائف) مستخدم تاني للمستخدم ده
    function copyPermsDialog(u, rows) {
        var src = rows.filter(function (x) { return x.id !== u.id && canTouch(x); });
        var $m = modal('<i class="fa fa-clipboard"></i> نسخ الصلاحيات إلى «' + esc(u.name) + '»', '<div class="form-group"><label>انسخ صلاحيات ووظائف المستخدم</label><select class="form-control" id="cpSrc">' +
            src.map(function (x) { return '<option value="' + x.id + '">' + esc(x.name) + ' (' + esc(x.username) + ') — ' + esc(titleNames(x).join('، ') || permCount(userPerms(x).length)) + '</option>'; }).join('') + '</select></div>' +
            '<p class="info-label small">صلاحيات «' + esc(u.name) + '» الحالية ستُستبدل بصلاحيات المستخدم الذي ستختاره.</p>',
            '<button class="btn btn-primary btn-action" id="cpGo"><i class="fa fa-clipboard"></i> نسخ وحفظ</button><button class="btn btn-default btn-action" data-dismiss="modal">إلغاء</button>');
        $m.find('#cpGo').on('click', function () {
            var s = src.filter(function (x) { return x.id === +$m.find('#cpSrc').val(); })[0]; if (!s) return;
            var perms = userPerms(s); if (!u.employee_id) perms = perms.filter(function (p) { return p !== 'pg_mycustody' && p !== 'maint_request'; });
            api('users.save', { id: u.id, username: u.username, name: u.name, email: u.email || '', role: 'user', active: u.active, employee_id: u.employee_id || '', perms: perms, titles: s.titles || [] })
                .then(function () { $m.modal('hide'); toast('نُسخت صلاحيات «' + s.name + '» لـ «' + u.name + '»'); refresh(); });
        });
    }

    // إضافة / تعديل مستخدم (from: نسخ من مستخدم موجود)
    function userForm(id, from) {
        var rows = S.usersRows || [];
        var u = id ? (rows.filter(function (r) { return r.id == id; })[0] || {}) : from ? { active: 1, role: 'user', perms: userPerms(from).filter(function (p) { return p !== 'pg_mycustody' && p !== 'maint_request'; }), titles: (from.titles || []).slice() } : { active: 1, role: 'user', perms: [], titles: [] };
        var self = id && +u.id === +S.user.id, titles = S.titles || [];
        var basic = S.meta.basic_perms || [];
        var off = function (k) { return self || (!has(k) && basic.indexOf(k) < 0); };
        var yn = function (name, on, dis) {
            return '<div class="btn-group yn" data-yn="' + name + '"><button type="button" class="btn btn-default' + (on ? ' active' : '') + '" data-v="1"' + (dis ? ' disabled' : '') + '>نعم</button><button type="button" class="btn btn-default' + (!on ? ' active' : '') + '" data-v="0"' + (dis ? ' disabled' : '') + '>لا</button></div>';
        };
        var lbl = function (t, req) { return '<label class="cms-lbl">' + t + (req ? ' <span class="text-danger">*</span>' : '') + '</label>'; };
        var pair = function (l1, i1, l2, i2) { return '<div class="cms-row"><div class="cms-cell">' + l1 + i1 + '</div><div class="cms-cell">' + (l2 || '') + (i2 || '') + '</div></div>'; };
        var body = '<form id="userForm" autocomplete="off"><input type="hidden" name="id" value="' + esc(u.id || '') + '">' +
            pair(lbl('اسم المستخدم', !id), id ? '<p class="form-control-static" dir="ltr">' + esc(u.username) + '</p><input type="hidden" name="username" value="' + esc(u.username) + '">' : '<input class="form-control" name="username" dir="ltr" required pattern="[A-Za-z0-9._\\-]{3,64}" placeholder="بالإنجليزي، مثال: ahmed.m">',
                lbl('الاسم بالكامل', true), '<input class="form-control" name="name" required value="' + esc(u.name || '') + '">') +
            pair(lbl('الموظف المرتبط (من الـ HR)'), '<select class="form-control" name="employee_id"' + (self ? ' disabled' : '') + '><option value="">— غير مرتبط بموظف —</option>' +
                (u.employee_id ? '<option value="' + u.employee_id + '" selected>' + esc(u.employee_name || '') + '</option>' : '') + '</select>', lbl('Email'), '<input class="form-control" type="email" name="email" dir="ltr" value="' + esc(u.email || '') + '" placeholder="Email">') +
            pair(lbl(id ? 'كلمة المرور (فارغة = بدون تغيير)' : 'كلمة المرور', !id), '<input class="form-control" type="password" name="password" dir="ltr" autocomplete="new-password" placeholder="كلمة المرور">',
                lbl('تأكيد كلمة المرور', !id), '<input class="form-control" type="password" name="password2" dir="ltr" autocomplete="new-password" placeholder="تأكيد كلمة المرور">') +
            pair(lbl('الحالة'), yn('active', +u.active, self) + ' <small class="info-label">نعم = نشط</small>', '', '<small class="info-label">صفحة «عهدتي» تتطلب ربط الحساب بموظف</small>') +
            // الصلاحيات من الوظائف والصناديق اللي تحت (مدير النظام = مستخدم متعلّم له كل الصلاحيات)
            '<div id="permsWrap">' +
            '<div class="cms-titles"><div class="cms-titles-list">' + (titles.length ? titles.map(function (t) {
                return '<label class="perm-item"><input type="checkbox" class="utitle" value="' + t.id + '"' + ((u.titles || []).indexOf(t.id) >= 0 ? ' checked' : '') + (self ? ' disabled' : '') + '> ' + esc(t.name) + '</label>';
            }).join('') : '<span class="info-label">لا توجد وظائف بعد. أنشئها من «الوظائف والصلاحيات».</span>') + '</div>' + lbl('الوظائف', true) +
            '<small class="info-label">عند تحديد وظيفة، تُحدَّد صلاحياتها في الأسفل تلقائيًا، ويمكنك إضافة صلاحيات أو إزالتها بعد ذلك. ' + (has('users') ? '<a href="#titles">إدارة الوظائف</a>' : '') + '</small></div>' +
            permPanelsHtml(u.perms || [], off) + (self ? '<small class="info-label">لا يمكنك تغيير صلاحيات حسابك.</small>' : '') + '</div></form>';
        var $m = modal(id ? 'تعديل' : (from ? 'نسخ المستخدم «' + esc(from.name) + '»' : 'إضافة مستخدم'), body,
            '<button class="btn btn-primary btn-action" id="btnSave">حفظ</button><button class="btn btn-default btn-action" data-dismiss="modal">إغلاق</button>', 'modal-lg cms-user-modal');
        bindPermPanels($m);
        api('users.employee_options', null, 'GET').then(function (list) {
            var $s = $m.find('[name=employee_id]');
            list.forEach(function (e) {
                if (+e.id === +u.employee_id || (e.user_id && +e.user_id !== +u.id)) return;
                $s.append('<option value="' + e.id + '">' + esc(e.name) + (e.code ? ' (' + esc(e.code) + ')' : '') + (e.department ? ' — ' + esc(e.department) : '') + '</option>');
            });
        });
        $m.on('click', '.yn button', function () {
            $(this).addClass('active').siblings().removeClass('active');
        });
        // تعليم وظيفة = تعليم صلاحياتها، وشيلها = شيل صلاحياتها اللي مش في وظيفة تانية متعلّمة
        $m.on('change', '.utitle', function () {
            var t = titles.filter(function (x) { return x.id === +this.value; }, this)[0]; if (!t) return;
            var keep = [];
            $m.find('.utitle:checked').each(function () { var o = titles.filter(function (x) { return x.id === +this.value; }, this)[0]; if (o) keep = keep.concat(o.perms); });
            t.perms.forEach(function (k) {
                var $p = $m.find('.perm[value=' + k + ']:not(:disabled)');
                if (this.checked) $p.prop('checked', true).trigger('dep'); else if (keep.indexOf(k) < 0) $p.prop('checked', false).trigger('dep');
            }, this);
        });
        $m.find('#btnSave').on('click', function () {
            var $f = $m.find('#userForm');
            if (!$f[0].checkValidity()) { $f[0].reportValidity(); return; }
            var data = formData($f);
            if (data.password !== data.password2) { toast('كلمة المرور وتأكيدها غير متطابقتين', 'warning'); return; }
            delete data.password2;
            var yv = function (n) { var $a = $m.find('[data-yn=' + n + '] .active'); return $a.length ? +$a.data('v') : 0; };
            data.active = self ? 1 : yv('active');
            if (self) data.employee_id = u.employee_id || '';
            data.perms = $m.find('.perm:checked').map(function () { return this.value; }).get();
            if (self) data.perms = userPerms(u);
            data.titles = $m.find('.utitle:checked').map(function () { return +this.value; }).get();
            var $b = $(this).prop('disabled', true);
            api('users.save', data).then(function () { $m.modal('hide'); toast('تم حفظ المستخدم'); refresh(); }).always(function () { $b.prop('disabled', false); });
        });
    }

    // ---------- الوظائف والصلاحيات: تايتل بصلاحياته
    views.titles = function () {
        var $c = $('#content').html('<div class="empty"><i class="fa fa-spinner fa-spin"></i></div>');
        var load = function () { return api('titles.list', null, 'GET').then(function (list) { S.titles = list; if ($.contains(document, $c[0])) draw(list); }); };
        current = { reload: load };
        function draw(list) {
            $c.html('<div class="cms-box"><div class="cms-box-head"><i class="fa fa-id-card-o"></i> الوظائف والصلاحيات</div><div class="cms-box-body">' +
                '<div class="cms-panel cms-add" data-tact="add"><i class="fa fa-plus"></i> إضافة وظيفة</div>' +
                '<p class="info-label">لكل وظيفة صلاحياتها. عند إضافة مستخدم أو تعديله وتحديد الوظيفة في «الوظائف»، تُحدَّد صلاحياتها تلقائيًا ثم تضغط حفظ.</p>' +
                '<div class="table-scroll"><table class="table table-bordered table-striped cms-users"><thead><tr><th>الوظيفة</th><th>الصلاحيات</th><th>عدد المستخدمين</th><th>تعديل</th><th>حذف</th></tr></thead><tbody>' +
                (list.length ? list.map(function (t) {
                    return '<tr><td><b>' + esc(t.name) + '</b></td><td class="details-cell">' + PERM_SECTIONS.map(function (p) {
                        var pg = permKeys(p[0], 'page').filter(function (k) { return t.perms.indexOf(k) >= 0; }), ac = permKeys(p[0], 'action').filter(function (k) { return t.perms.indexOf(k) >= 0; });
                        return pg.length || ac.length ? '<div><span class="info-label">' + esc(p[1]) + ':</span> ' + (pg.length ? '<b>صفحات:</b> ' + esc(pg.map(permLabel).join('، ')) : '') +
                            (ac.length ? (pg.length ? ' · ' : '') + '<b>إجراءات:</b> ' + esc(ac.map(function (k) { return permLabel(k).split(' (')[0]; }).join('، ')) : '') + '</div>' : '';
                    }).join('') + '</td>' +
                        '<td>' + t.users_count + '</td><td class="ico"><button class="btn btn-link btn-ico text-primary" data-tact="edit" data-id="' + t.id + '"><i class="fa fa-pencil-square-o"></i></button></td>' +
                        '<td class="ico"><button class="btn btn-link btn-ico text-danger" data-tact="delete" data-id="' + t.id + '"><i class="fa fa-trash"></i></button></td></tr>';
                }).join('') : '<tr><td colspan="5" class="empty">لا توجد وظائف بعد</td></tr>') + '</tbody></table></div></div></div>');
        }
        $c.on('click', '[data-tact]', function () {
            var act = $(this).data('tact'), t = (S.titles || []).filter(function (x) { return x.id === +$(this).data('id'); }, this)[0];
            if (act === 'add') return titleForm();
            if (act === 'edit' && t) return titleForm(t);
            if (act === 'delete' && t) return confirmBox('حذف وظيفة «' + t.name + '»؟ سيحتفظ المستخدمون الذين يشغلونها بصلاحياتهم كما هي.').then(function () { api('titles.delete', { id: t.id }).then(function () { toast('حُذفت الوظيفة'); load(); }); });
        });
        load();
    };
    function titleForm(t) {
        t = t || { name: '', perms: [], users_count: 0 };
        var basic = S.meta.basic_perms || [];
        var off = function (k) { return !has(k) && basic.indexOf(k) < 0; };
        var body = '<form id="titleForm"><div class="cms-row"><div class="cms-cell"><label class="cms-lbl">اسم الوظيفة <span class="text-danger">*</span></label><input class="form-control" name="name" required value="' + esc(t.name) + '" placeholder="مثال: Call Centre Agent"></div><div class="cms-cell"></div></div>' +
            permPanelsHtml(t.perms, off) +
            (t.id && t.users_count ? '<div class="checkbox"><label><input type="checkbox" id="tApply"> طبّق هذه الصلاحيات على الـ ' + t.users_count + ' مستخدم يشغلون هذه الوظيفة حاليًا <small class="info-label">(ستصبح صلاحياتهم مجموع صلاحيات وظائفهم)</small></label></div>' : '') + '</form>';
        var $m = modal(t.id ? 'تعديل وظيفة «' + esc(t.name) + '»' : 'إضافة وظيفة', body, '<button class="btn btn-primary btn-action" id="btnSave">حفظ</button><button class="btn btn-default btn-action" data-dismiss="modal">إغلاق</button>', 'modal-lg cms-user-modal');
        bindPermPanels($m);
        $m.find('#btnSave').on('click', function () {
            var $f = $m.find('#titleForm');
            if (!$f[0].checkValidity()) { $f[0].reportValidity(); return; }
            var $b = $(this).prop('disabled', true);
            api('titles.save', { id: t.id || '', name: $f.find('[name=name]').val(), perms: $m.find('.perm:checked').map(function () { return this.value; }).get(), apply: $m.find('#tApply').prop('checked') ? 1 : 0 })
                .then(function (r) { $m.modal('hide'); toast('حُفظت الوظيفة' + (r.applied ? ' وطُبّقت على ' + r.applied + ' مستخدم' : '')); refresh(); }).always(function () { $b.prop('disabled', false); });
        });
    }

    // ------------------------------------------------------------ "عهدتي": صفحة الموظف (العهدة اللي معاه وطلبات الصيانة)

    function maintLabel(st, txt) {
        var cls = { manager: 'warning', committee: 'info', 'new': 'primary', in_progress: 'primary', done: 'success', rejected: 'danger', cancelled: 'default' }[st] || 'default';
        return '<span class="label label-' + cls + '">' + esc(txt || S.meta.maint_statuses[st] || st) + '</span>';
    }

    // عدد أيام الصيانة: من يوم الطلب لحد رجوع الجهاز للموظف، ولو مفتوح لحد النهارده
    function daysText(n) { return +n === 0 ? 'نفس اليوم' : +n === 1 ? 'يوم واحد' : +n === 2 ? 'يومين' : n + (n <= 10 ? ' أيام' : ' يوم'); }
    // تاريخ تقديم الطلب، وتحته عدد أيام الصيانة (من يوم الطلب لحد النهارده أو لحد ما الجهاز رجع)
    function maintDateCell(r, withTime) {
        return dt(withTime ? r.created_at.slice(0, 16) : r.created_at.slice(0, 10)) + '<br><small class="info-label">' +
            (r.is_open ? 'منذ ' + daysText(r.days) : (r.status === 'done' ? 'استغرقت ' + daysText(r.days) : 'أُغلق بعد ' + daysText(r.days))) + '</small>' +
            (r.late ? ' <span class="label label-danger">متأخر</span>' : '');
    }
    // رد الـ IT: التشخيص وما تم، ورسالته للموظف، وطلبات الشراء (قطع الغيار) المرتبطة
    function maintReplyCell(r) {
        var txt = [r.fault, r.response].filter(function (x, i, a) { return x && a.indexOf(x) === i; });
        return (txt.length ? txt.map(esc).join('<br>') : '<span class="info-label">لم يُحدَّد بعد</span>') +
            (r.assigned_name && !r.handled_by_name ? '<br><small class="info-label"><i class="fa fa-user"></i> أسندته اللجنة إلى: ' + esc(r.assigned_name) + '</small>' : '') +
            (r.handled_by_name && txt.length ? '<br><small class="info-label">' + esc(r.handled_by_name) + '</small>' : '') +
            (r.purchases && r.purchases.length ? '<div class="maint-prs">' + r.purchases.map(function (p) {
                return '<a href="#" data-pr="' + p.id + '"><i class="fa fa-shopping-cart"></i> ' + esc(p.req_no) + '</a> ' + prLabel(p.status, p.status_label);
            }).join('<br>') + '</div>' : '');
    }
    function maintPlanCell(r) {
        return r.expected_days ? daysText(r.expected_days) + '<br><small class="info-label">حتى ' + dt(r.expected_end) + '</small>' : '<span class="info-label">لم يُحدَّد بعد</span>';
    }

    // عدّاد كل صفحة من صفحات «الطلبات» في القائمة الجانبية: اللي مستني إجراء من المستخدم فيها (من req.counts)
    function setMaintBadge() { reqCounts(); }
    function reqCounts() {
        if (!['pg_req_team', 'pg_req_committee', 'pg_req_exec'].some(has)) return;
        api('req.counts', null, 'GET', true).then(function (c) {
            $.each(c, function (k, n) { $('.req-badge[data-rb="' + k + '"]').text(n || '').toggle(!!n); });
        });
    }

    views.mycustody = function () {
        current = { reload: function () { return views.mycustody(); } };
        $('#content').html('<div class="empty"><i class="fa fa-spinner fa-spin"></i></div>');
        api('my.custody', null, 'GET').then(function (d) {
            var e = d.employee;
            var html = '<div class="page-head"><h3><i class="fa fa-id-badge"></i> عهدتي</h3></div>' +
                '<div class="my-head"><div><b>' + esc(e.name) + '</b>' + (e.code ? ' <span class="info-label">(' + esc(e.code) + ')</span>' : '') + '</div>' +
                '<div class="info-label">' + esc([e.job_title, e.department].filter(Boolean).join(' — ')) + '</div>' +
                '<div class="my-count"><span>' + d.items.length + '</span> صنف في عهدتك</div></div>';
            html += d.items.length ? '<div class="my-items">' + d.items.map(function (it) {
                var spec = typeDef(it.type) ? typeDef(it.type).fields.filter(function (f) { return f.key !== 'accessories' && f.key !== 'serial_no'; }).map(function (f) {
                    var v = specCell(it, f.key);
                    return v === '-' ? '' : '<div><span class="info-label">' + esc(f.label) + ':</span> ' + v + '</div>';
                }).join('') : '';
                return '<div class="my-item"><div class="my-item-head">' + typeBadge(it) + ' ' + itemLink(it.item_id, '<b>' + esc(it.item_name) + '</b>') + ' ' + statusLabel(it.item_status) + '<span class="my-code" dir="ltr">' + esc(it.code) + '</span></div>' +
                    '<div class="my-item-body"><div><span class="info-label">' + esc(keyLabel(it.type)) + ':</span> <span dir="ltr">' + esc(it.serial_no || '-') + '</span></div>' + spec +
                    (it.accessories_text ? '<div><span class="info-label">الملحقات التي استلمتها:</span> ' + esc(it.accessories_text) + '</div>' : '') +
                    '<div><span class="info-label">تاريخ الاستلام:</span> ' + dt(it.assigned_at) + ' · <span class="info-label">السند:</span> <span dir="ltr">' + esc(it.out_doc_no) + '</span></div>' +
                    '<div class="my-ack">' + ackLabel(it.out_ack_at, it.out_paper_on) + '</div></div>' +
                    '<div class="my-item-foot">' + (it.item_status === ST.sign ? '<span class="info-label"><i class="fa fa-pencil"></i> وقّع على إقرار الاستلام الورقي لدى مسؤول العهد، وبعدها يمكنك طلب الصيانة</span>'
                        : +it.open_requests ? '<span class="label label-warning"><i class="fa fa-wrench"></i> يوجد طلب صيانة مفتوح</span>'
                        : has('maint_request') ? '<button class="btn btn-danger btn-sm btn-action" data-maint="' + it.id + '"><i class="fa fa-wrench"></i> طلب صيانة</button>' : '') + '</div></div>';
            }).join('') + '</div>' : '<div class="box-table empty">لا توجد أصناف في عهدتك حاليًا</div>';
            html += '<div class="vs-chart-card my-requests"><div class="vs-group-label"><i class="fa fa-wrench"></i> طلبات الصيانة الخاصة بي</div>' +
                (d.requests.length ? '<div class="table-scroll"><table class="table table-bordered table-condensed"><thead><tr><th>تاريخ الطلب</th><th>الصنف</th><th>المشكلة</th><th>رد الـ IT</th><th>مدة الصيانة المتوقعة</th><th>الحالة</th></tr></thead><tbody>' +
                    d.requests.map(function (r) {
                        return '<tr><td class="nowrap">' + maintDateCell(r) + '</td><td>' + itemLink(r.item_id, esc(r.item_name) + '<br><small class="info-label" dir="ltr">' + esc(r.code) + '</small>', r.id) + '</td><td class="details-cell">' + (r.category ? '<span class="label label-default cat-label">' + esc(r.category) + '</span><br>' : '') + esc(r.problem) +
                            '</td><td class="details-cell">' + maintReplyCell(r) + '</td><td class="nowrap">' + maintPlanCell(r) + '</td><td>' + maintLabel(r.status, r.status_label) + '</td></tr>';
                    }).join('') + '</tbody></table></div>' : '<div class="info-label">لا توجد طلبات صيانة.</div>') + '</div>';
            var $c = $('#content').off().html(html);
            $c.on('click', '[data-maint]', function () {
                var it = d.items.filter(function (x) { return +x.id === +$(this).data('maint'); }.bind(this))[0];
                var body = '<form id="maintForm"><p>الجهاز: <b>' + esc(it.item_name) + '</b> <span dir="ltr" class="info-label">' + esc(it.code) + (it.serial_no ? ' — ' + esc(it.serial_no) : '') + '</span></p>' +
                    '<div class="form-group"><label>نوع العطل</label>' + finSelect('category', 'maint_categories', '') + '</div>' +
                    '<div class="form-group"><label>المشكلة *</label><textarea class="form-control" name="problem" rows="4" required minlength="5" maxlength="1000" placeholder="اكتب المشكلة بالتفصيل: ماذا يحدث، ومنذ متى"></textarea></div></form>';
                var $m = modal('<i class="fa fa-wrench"></i> طلب صيانة', body, '<button class="btn btn-danger btn-action" id="btnSave"><i class="fa fa-paper-plane"></i> تقديم الطلب</button><button class="btn btn-default btn-action" data-dismiss="modal">إلغاء</button>');
                $m.find('#btnSave').on('click', function () {
                    var $f = $m.find('#maintForm');
                    if (!$f[0].checkValidity()) { $f[0].reportValidity(); return; }
                    var v = formData($f), $b = $(this).prop('disabled', true);
                    api('my.maintenance_add', { custody_id: it.id, problem: v.problem, category: v.category || '' }).then(function () {
                        $m.modal('hide'); toast('قُدِّم طلب الصيانة وأُرسل لمديرك المباشر'); views.mycustody();
                    }).always(function () { $b.prop('disabled', false); });
                });
            });
        });
    };

    // ------------------------------------------------------------ «التنفيذ» تبويب الصيانة: الـ IT (أو المنفّذ المسند إليه) بيحدد العطل والمدة وينهي الصيانة
    function execMaintView() {
        var o = reqOpts('exec', execMaintView);
        if (!o) return;
        current = listView({
            title: 'التنفيذ', icon: 'fa-cogs', action: 'maint.list',
            before: reqPageTop('reqexec', 'maint'),
            filters:
                fToggle('status', 'حالة الطلب', [['open', 'جاري الصيانة', 'on'], ['closed', 'تمت الصيانة', 'off'], ['', 'الكل', 'all']], 'open') +
                fToggle('late', 'المتأخر عن المدة المتوقعة', [['', 'الكل', 'all'], ['1', 'المتأخر فقط', 'off']], ''),
            moreFilters:
                reqEmpFilters(o) +
                fSelect('category', 'نوع العطل', options(finList('maint_categories'), '', 'الكل')) +
                fText('code', 'كود الأصل', 'مثال: LT-00012', true) +
                fText('serial', keyLabel(''), 'اكتب الرقم كله أو جزء منه', true) +
                fDates('تاريخ الطلب'),
            head: '<th>#</th><th>تاريخ الطلب</th><th>الموظف</th><th>الصنف</th><th>المشكلة (من الموظف)</th><th>رد الـ IT</th><th>مدة الصيانة المتوقعة</th><th>الحالة</th><th>إجراءات</th>',
            row: function (r) {
                var acts = '';
                // الإجراء: «الرد على طلب الصيانة» أو المنفّذ اللي اتسند له الطلب
                if (!r.can_execute || !(has('maint_handle') || +r.assigned_to === +S.user.id)) acts = '';
                else if (r.status === 'new') acts = '<button class="btn btn-primary btn-xs" data-mop="diagnose" data-id="' + r.id + '"><i class="fa fa-stethoscope"></i> الرد ومدة الصيانة</button> <button class="btn btn-default btn-xs" data-mop="reject" data-id="' + r.id + '"><i class="fa fa-ban"></i> رفض</button>';
                else if (r.status === 'in_progress') acts = '<button class="btn btn-success btn-xs" data-mop="finish" data-id="' + r.id + '"><i class="fa fa-check-circle"></i> تم إنهاء الصيانة</button> <button class="btn btn-default btn-xs" data-mop="diagnose" data-id="' + r.id + '"><i class="fa fa-pencil"></i> تعديل الرد والمدة</button>';
                return '<tr class="' + (r.status === 'new' ? 'row-maint' : r.late ? 'row-late' : '') + '"><td>' + r.id + '</td><td class="nowrap">' + maintDateCell(r, true) + '</td>' +
                    '<td>' + esc(r.employee_name) + '<br><small class="info-label">' + esc(r.department || '') + '</small></td>' +
                    '<td>' + itemLink(r.item_id, esc(r.code) + '<br><small>' + esc(r.item_name) + '</small>', r.id) + '<br><small class="info-label" dir="ltr">' + esc(r.serial_no || '') + '</small></td>' +
                    '<td class="details-cell">' + (r.category ? '<span class="label label-default cat-label">' + esc(r.category) + '</span><br>' : '') + esc(r.problem) + '</td>' +
                    '<td class="details-cell">' + maintReplyCell(r) + '</td>' +
                    '<td class="nowrap">' + maintPlanCell(r) + '</td>' +
                    '<td>' + maintLabel(r.status, r.status_label) + '</td>' +
                    '<td class="nowrap">' + acts + (r.is_open && has('pr_add') ? '<br><button class="btn btn-warning btn-xs" data-mop="purchase" data-id="' + r.id + '" style="margin-top:4px"><i class="fa fa-shopping-cart"></i> طلب شراء قطع غيار</button>' : '') + '</td></tr>';
            }
        });
        var view = current;
        var newCount = reqCounts;
        newCount();
        $('#content').on('click', '[data-mop]', function () {
            var op = $(this).data('mop'), r = view.rows().filter(function (x) { return +x.id === +$(this).data('id'); }.bind(this))[0];
            if (op === 'purchase') { prForm({ maint: r, done: function () { view.reload(); } }); return; }
            var head = '<p><b>' + esc(r.employee_name) + '</b> — ' + esc(r.item_name) + ' <span dir="ltr" class="info-label">' + esc(r.code) + (r.serial_no ? ' — ' + esc(r.serial_no) : '') + '</span></p>' +
                '<div class="alert alert-warning small"><b>المشكلة من الموظف:</b> ' + esc(r.problem) + ' <span class="info-label">(من ' + daysText(r.days) + ')</span></div>';
            var body, title, btn;
            if (op === 'diagnose') {
                title = '<i class="fa fa-stethoscope"></i> رد الـ IT ومدة الصيانة';
                btn = '<button class="btn btn-primary btn-action" id="btnSave"><i class="fa fa-check"></i> حفظ</button>';
                body = head + '<form id="mForm"><div class="form-group"><label>رد الـ IT (التشخيص وما سيتم) *</label><textarea class="form-control" name="fault" rows="3" required minlength="3" maxlength="1000" placeholder="مثال: القرص الصلب به قطاعات تالفة ويحتاج إلى تغيير">' + esc(r.fault || '') + '</textarea></div>' +
                    '<div class="form-group"><label>مدة الصيانة المتوقعة *</label><div class="filter-inline"><input class="form-control" type="number" name="expected_days" min="1" max="365" required value="' + esc(r.expected_days || '') + '" style="max-width:120px"> <span>يوم</span></div></div>' +
                    '<div class="form-group"><label>رسالة للموظف (اختياري)</label><textarea class="form-control" name="response" rows="2" maxlength="1000" placeholder="مثال: سنستلم الجهاز اليوم ونعيده إليك خلال يومين">' + esc(r.response || '') + '</textarea></div></form>';
            } else if (op === 'finish') {
                title = '<i class="fa fa-check-circle"></i> تم إنهاء الصيانة';
                btn = '<button class="btn btn-success btn-action" id="btnSave"><i class="fa fa-check"></i> إنهاء الصيانة وقفل الطلب</button>';
                body = head + '<div class="alert alert-info small"><b>رد الـ IT:</b> ' + esc(r.fault || '') + ' · <b>المدة المتوقعة:</b> ' + daysText(r.expected_days) + ' · <b>أيام الصيانة حتى اليوم:</b> ' + daysText(r.days) + '</div>' +
                    '<form id="mForm"><div class="form-group"><label>ما تم إنجازه / رسالة للموظف (اختياري)</label><textarea class="form-control" name="response" rows="3" maxlength="1000" placeholder="مثال: تم تغيير القرص الصلب بـ SSD وسُلّم الجهاز للموظف"></textarea></div>' +
                    '<small class="info-label">بإنهاء الصيانة يُغلق الطلب، ويُعتبر أن الجهاز عاد للموظف اليوم.</small></form>';
            } else {
                title = '<i class="fa fa-ban"></i> رفض طلب الصيانة';
                btn = '<button class="btn btn-danger btn-action" id="btnSave"><i class="fa fa-ban"></i> رفض الطلب</button>';
                body = head + '<form id="mForm"><div class="form-group"><label>سبب الرفض *</label><textarea class="form-control" name="response" rows="3" required maxlength="1000" placeholder="سيصل هذا السبب إلى الموظف"></textarea></div></form>';
            }
            var $m = modal(title, body, btn + '<button class="btn btn-default btn-action" data-dismiss="modal">إلغاء</button>');
            $m.find('#btnSave').on('click', function () {
                var $f = $m.find('#mForm');
                if (!$f[0].checkValidity()) { $f[0].reportValidity(); return; }
                var v = formData($f), $b = $(this).prop('disabled', true);
                api('maint.update', $.extend({ id: r.id, op: op }, v)).then(function () {
                    $m.modal('hide');
                    toast(op === 'finish' ? 'أُغلق الطلب، واستغرقت الصيانة ' + daysText(r.days) : op === 'reject' ? 'رُفض الطلب' : 'حُفظ الرد ومدة الصيانة');
                    view.reload(); newCount();
                }).always(function () { $b.prop('disabled', false); });
            });
        });
    }

    // ------------------------------------------------------------ المشتريات والمصروفات
    // نوعين بنفس الدورة: طلب شراء (purchase) واسترداد مصروفات (expense)
    // مقدم الطلب ← مديره المباشر ← اللجنة (كل الأعضاء يوافقوا) ← التنفيذ (المشتريات) أو الصرف (الحسابات)
    // قوائم «إعدادات الطلبات» (من الخادم مع بيانات الدخول)
    function finList(k) { return ((S.meta.fin_lists || {})[k] || []).slice(); }
    function finSelect(name, k, val, blank, cls) {
        var vals = finList(k); if (val && vals.indexOf(val) < 0) vals.push(val);
        return '<select class="form-control' + (cls ? ' ' + cls : '') + '" name="' + name + '"><option value="">' + esc(blank || '— اختر —') + '</option>' +
            vals.map(function (v) { return '<option' + (v === val ? ' selected' : '') + '>' + esc(v) + '</option>'; }).join('') + '</select>';
    }
    var KIND = {
        purchase: { title: 'طلب شراء', list: 'طلبات الشراء', icon: 'fa-shopping-cart', exec: 'التنفيذ', done: 'تم التنفيذ', doneMsg: 'سُجِّل تنفيذ الطلب', view: 'purchases' },
        expense: { title: 'استرداد مصروفات', list: 'استرداد المصروفات', icon: 'fa-money', exec: 'التنفيذ (الصرف)', done: 'تم التنفيذ', doneMsg: 'سُجِّل تنفيذ الطلب', view: 'purchases' }
    };
    function prLabel(st, txt) {
        var cls = { manager: 'warning', committee: 'info', exec: 'primary', done: 'success', rejected: 'danger', cancelled: 'default' }[st] || 'default';
        return '<span class="label label-' + cls + '">' + esc(txt || (S.meta.pr_statuses || {})[st] || st) + '</span>';
    }
    function qtyText(q) { return String(Math.round(+q * 100) / 100); }
    function prItemsText(r) {
        return r.items.map(function (i) {
            return esc(i.description) + ' <small class="info-label">(' + (r.kind === 'expense' ? money(i.est_price) + (i.spent_on ? ' — ' + esc(i.spent_on) : '') : qtyText(i.qty) + (i.unit ? ' ' + esc(i.unit) : '')) + ')</small>';
        }).join('<br>');
    }
    // سطر حالة الطلب: عند مين دلوقتي
    // لو المستخدم الحالي (مثلًا مدير النظام) يقدر يتصرّف في الطلب، بيظهر «بانتظار إجراء منك» بدل اسم صاحب الدور
    function youAct(r) {
        var t = r.can_approve ? 'موافقتك كمدير' : r.can_decide ? 'قرارك في اللجنة' : (r.can_execute && (r.status === 'exec' || +r.assigned_to === +S.user.id || has('req_admin'))) ? 'تنفيذك' : '';
        return t ? '<small class="you-act"><i class="fa fa-hand-o-left"></i> بانتظار ' + t + '</small>' : '';
    }
    // الطلب متوقف: مديره في الشجرة مالوش حساب مستخدم مربوط ومفعّل بصلاحية الموافقة
    function reqBlocked(r) {
        return r.approval_blocked ? '<br><small class="text-danger"><i class="fa fa-exclamation-triangle"></i> متوقف: لا يوجد مدير مباشر بحساب مفعّل وصلاحية الموافقة (إدارة بلا مدير، أو مدير بلا حساب أو صلاحية). تواصل مع الـ HR</small>' : '';
    }
    function prTrail(r) {
        if (youAct(r)) return youAct(r);
        if (r.status === 'manager') return (r.managers.length ? '<small class="info-label">عند: ' + esc(r.managers.join(' / ')) + '</small>' : '') + reqBlocked(r);
        if (r.status === 'committee') return '<small class="info-label">عند اللجنة' + (((S.meta.fin || {}).members || []).length ? ': ' + esc(S.meta.fin.members.join('، ')) : '') + '</small>';
        if (r.status === 'exec') return '<small class="info-label"><i class="fa fa-user"></i> المنفّذ: ' + esc(r.assigned_name || '—') + '</small>';
        if (r.status === 'rejected') return '<small class="info-label">' + esc(r.rejected_by_name || '') + ': ' + esc(r.reject_reason || '') + '</small>';
        if (r.status === 'done') return '<small class="info-label">' + esc(r.done_by_name || '') + ' — ' + dt((r.done_at || '').slice(0, 10)) + '</small>';
        return '';
    }
    // العدد اللي مستني المستخدم جنب «الطلبات» في القائمة: موافقته كمدير، وقراره في اللجنة، والمُسند إليه (شراء واسترداد وصيانة)
    function prBadgeRefresh() { reqCounts(); }

    function prItemRow(kind, i) {
        i = i || {};
        var del = '<td><button type="button" class="btn btn-default btn-xs pr-del" title="حذف السطر"><i class="fa fa-trash"></i></button></td></tr>';
        if (kind === 'expense') {
            return '<tr class="pr-item"><td><input class="form-control input-sm" name="description" maxlength="500" placeholder="مثال: مواصلات لزيارة عميل بالجيزة"></td>' +
                '<td><input class="form-control input-sm" type="date" name="spent_on" value="' + esc(S.meta.today) + '"></td>' +
                '<td><input class="form-control input-sm" type="number" name="amount" min="0.01" step="any" dir="ltr"></td>' +
                '<td><input class="form-control input-sm" name="notes" maxlength="500" placeholder="رقم الإيصال أو الفاتورة"></td>' +
                // فاتورة السطر نفسه (صورة أو PDF، وممكن أكتر من ملف)
                (has('pr_attach') ? '<td class="pr-row-att"><label class="btn btn-default btn-xs btn-action" title="رفع فاتورة لهذا البيان"><i class="fa fa-paperclip"></i> فاتورة<input type="file" class="pr-row-file" multiple accept="application/pdf,image/jpeg,image/png" style="display:none"></label><ul class="pr-file-list pr-row-files"></ul></td>' : '') + del;
        }
        return '<tr class="pr-item"><td><input class="form-control input-sm" name="description" maxlength="500" value="' + esc(i.description || '') + '" placeholder="مثال: بطارية لاب توب Dell Latitude 5420"></td>' +
            '<td><input class="form-control input-sm" type="number" name="qty" min="0.01" step="any" dir="ltr" value="' + esc(i.qty || 1) + '"></td>' +
            '<td>' + finSelect('unit', 'units', i.unit || '', '—', 'input-sm') + '</td>' +
            '<td><input class="form-control input-sm" type="number" name="est_price" min="0" step="any" dir="ltr"></td>' +
            '<td><input class="form-control input-sm" name="notes" maxlength="500"></td>' + del;
    }
    // رابط عرض مرفق الطلب
    function prFileUrl(id) { return 'api.php?action=pr.file&id=' + id; }
    var PR_FILE_OK = /^(application\/pdf|image\/jpeg|image\/png)$/, PR_FILE_EXT = /\.(pdf|jpe?g|png)$/i;
    function prFileIcon(mime) { return /pdf/.test(mime || '') ? 'fa-file-pdf-o' : 'fa-file-image-o'; }
    // رفع ملفات على الطلب واحدًا بعد الآخر: [{file, item_id}] (item_id = فاتورة سطر معيّن). بيرجّع أسماء الملفات اللي فشلت
    function prUpload(id, list) {
        var failed = [], d = $.Deferred(), i = 0;
        (function next() {
            if (i >= list.length) { d.resolve(failed); return; }
            var x = list[i++], fd = new FormData();
            fd.append('id', id); if (x.item_id) fd.append('item_id', x.item_id); fd.append('file', x.file);
            api('pr.attach', fd, 'POST', false).then(next, function (msg) { failed.push(x.file.name + ': ' + msg); next(); });
        })();
        return d.promise();
    }
    // التحقق من الملفات المختارة قبل إضافتها (النوع والحجم والعدد)
    function prPick(files, list, count) {
        var max = ((S.meta.scan_limits || {}).file_mb || 10) * 1048576;
        $.each(files || [], function (_, f) {
            if (!(PR_FILE_OK.test(f.type) || PR_FILE_EXT.test(f.name))) toast('«' + f.name + '»: يجب أن يكون الملف PDF أو صورة JPG / PNG', 'danger');
            else if (f.size > max) toast('«' + f.name + '»: حجم الملف أكبر من المسموح', 'danger');
            else if (count() >= 20) toast('الحد الأقصى 20 ملفًا في الطلب الواحد', 'danger');
            else list.push(f);
        });
    }
    function pickedHtml(list) {
        return list.map(function (f, n) {
            return '<li><i class="fa ' + prFileIcon(f.type) + '"></i> ' + esc(f.name) + ' <a href="#" class="pr-unpick text-danger" data-n="' + n + '" title="إزالة"><i class="fa fa-times"></i></a></li>';
        }).join('');
    }
    // نموذج طلب جديد. opts.kind = purchase / expense، و opts.maint = طلب الصيانة اللي طلب الشراء مرتبط بيه (قطع غيار)
    function prForm(opts) {
        opts = opts || {};
        var kind = opts.kind || 'purchase', K = KIND[kind], m = opts.maint, exp = kind === 'expense', attach = has('pr_attach'), picked = [];
        var head = exp ? '<th>البيان *</th><th style="width:150px">تاريخ الدفع</th><th style="width:130px">المبلغ (ج.م) *</th><th>ملاحظات</th>' + (attach ? '<th style="width:170px">الفاتورة</th>' : '') + '<th></th>'
            : '<th>الصنف *</th><th style="width:90px">الكمية</th><th style="width:100px">الوحدة</th><th style="width:120px">تكلفة الوحدة التقديرية</th><th>ملاحظات</th><th></th>';
        var body = '<form id="prForm">' +
            (m ? '<div class="alert alert-info small"><i class="fa fa-wrench"></i> مرتبط بطلب الصيانة <b>#' + m.id + '</b> — ' + esc(m.code) + ' ' + esc(m.item_name) + ' (' + esc(m.employee_name) + ')</div>' : '') +
            '<div class="row"><div class="col-sm-' + (exp ? 12 : 8) + ' form-group"><label>' + (exp ? 'سبب المصروفات *' : 'الغرض من الطلب *') + '</label><textarea class="form-control" name="purpose" rows="2" required minlength="3" maxlength="2000" placeholder="' +
            (exp ? 'فيمَ أُنفقت هذه المبالغ؟' : 'لماذا تحتاج هذه الأصناف؟') + '">' + esc(m ? 'قطع غيار لصيانة الجهاز ' + m.code + ' — ' + m.item_name + (m.fault ? ': ' + m.fault : '') : '') + '</textarea></div>' +
            (exp ? '' : '<div class="col-sm-4 form-group"><label>مطلوب قبل (اختياري)</label><input class="form-control" type="date" name="needed_by"></div>') + '</div>' +
            '<div class="row"><div class="col-sm-' + (exp ? 6 : 4) + ' form-group"><label>' + (exp ? 'نوع المصروف' : 'تصنيف الطلب') + '</label>' + finSelect('category', exp ? 'ec_categories' : 'pr_categories', m ? 'قطع غيار' : '') + '</div></div>' +
            '<div class="pr-items-top">' + (exp ? '' : '<label>الأصناف المطلوبة *</label>') + '<div class="pr-total">' + (exp ? 'الإجمالي' : 'الإجمالي التقديري') + ': <b id="prTotal">0.00</b> <small>جنيه مصري</small></div></div>' + '<div class="table-scroll"><table class="table table-bordered table-condensed pr-items"><thead><tr>' + head + '</tr></thead><tbody>' +
            prItemRow(kind) + '</tbody></table></div>' +
            '<button type="button" class="btn btn-default btn-sm btn-action" id="prAddRow"><i class="fa fa-plus"></i> ' + (exp ? 'إضافة مصروف' : 'إضافة صنف') + '</button>' +
            (attach && !exp ? '<div class="pr-sec-title"><i class="fa fa-paperclip"></i> المرفقات <small class="info-label">(عروض أسعار أو صور، اختياري)</small></div>' +
                '<div class="pr-files-pick"><label class="btn btn-default btn-action"><i class="fa fa-paperclip"></i> اختيار ملفات<input type="file" id="prFiles" multiple accept="application/pdf,image/jpeg,image/png" style="display:none"></label>' +
                '<ul class="pr-file-list" id="prPicked"></ul></div>' : '') +
            '<p class="info-label small" style="margin-top:10px">' + (S.user.employee_id ? 'يُرسَل الطلب إلى مديرك المباشر للموافقة، ثم إلى اللجنة، ثم ' + (exp ? 'يُصرف المبلغ' : 'يُنفَّذ الشراء') + '. يمكنك طباعته بعد التقديم للتوقيع' + (exp ? ' وإرفاق الإيصالات الأصلية به' : '') + '.'
                : 'حسابك غير مرتبط بموظف، لذلك يُرسَل الطلب إلى اللجنة مباشرة.') + '</p></form>';
        var $m = modal('<i class="fa ' + K.icon + '"></i> ' + K.title + ' جديد', body,
            '<button class="btn btn-success btn-action" id="btnSave"><i class="fa fa-paper-plane"></i> تقديم الطلب</button><button class="btn btn-default btn-action" data-dismiss="modal">إلغاء</button>', 'modal-lg');
        var count = function () { var n = picked.length; $m.find('.pr-item').each(function () { n += ($(this).data('files') || []).length; }); return n; };
        var drawPicked = function () { $m.find('#prPicked').html(pickedHtml(picked)); };
        $m.find('#prFiles').on('change', function () { prPick(this.files, picked, count); this.value = ''; drawPicked(); });
        $m.on('click', '#prPicked .pr-unpick', function (e) { e.preventDefault(); picked.splice(+$(this).data('n'), 1); drawPicked(); });
        // فاتورة لكل سطر
        $m.on('change', '.pr-row-file', function () {
            var $tr = $(this).closest('tr'), list = $tr.data('files') || [];
            prPick(this.files, list, count); this.value = '';
            $tr.data('files', list).find('.pr-row-files').html(pickedHtml(list));
        });
        $m.on('click', '.pr-row-files .pr-unpick', function (e) {
            e.preventDefault();
            var $tr = $(this).closest('tr'), list = $tr.data('files') || [];
            list.splice(+$(this).data('n'), 1); $tr.find('.pr-row-files').html(pickedHtml(list));
        });
        // الإجمالي بيتحدّث مع كل مبلغ بيتكتب
        var sumUp = function () {
            var t = 0;
            $m.find('.pr-item').each(function () {
                var $r = $(this);
                t += exp ? (+$r.find('[name=amount]').val() || 0) : (+$r.find('[name=qty]').val() || 0) * (+$r.find('[name=est_price]').val() || 0);
            });
            $m.find('#prTotal').text(money(t));
        };
        $m.on('input change', '.pr-items input', sumUp);
        $m.find('#prAddRow').on('click', function () { $m.find('.pr-items tbody').append(prItemRow(kind)); $m.find('.pr-items tbody tr:last input:first').focus(); });
        $m.find('.pr-items').on('click', '.pr-del', function () {
            var $tr = $(this).closest('tr');
            if ($m.find('.pr-item').length > 1) $tr.remove(); else { $tr.find('input').val(''); $tr.data('files', []).find('.pr-row-files').empty(); }
            sumUp();
        });
        $m.find('#btnSave').on('click', function () {
            var $f = $m.find('#prForm');
            if (!$f[0].checkValidity()) { $f[0].reportValidity(); return; }
            var rows = $m.find('.pr-item').map(function () {
                var o = {}; $(this).find('input[name], select[name]').each(function () { o[this.name] = this.value; });
                return { item: o, files: $(this).data('files') || [] };
            }).get().filter(function (x) { return $.trim(x.item.description); });
            var items = rows.map(function (x) { return x.item; });
            if (!items.length) { toast(exp ? 'أضف مصروفًا واحدًا على الأقل' : 'أضف صنفًا واحدًا على الأقل', 'danger'); return; }
            var $b = $(this).prop('disabled', true);
            api('pr.save', { kind: kind, category: $f.find('[name=category]').val() || '', purpose: $f.find('[name=purpose]').val(), needed_by: $f.find('[name=needed_by]').val() || '', items: items, maint_id: m ? m.id : null }).then(function (d) {
                // فواتير السطور بنفس ترتيبها (السيرفر بيرجّع أرقام السطور بنفس الترتيب)، وبعدها المرفقات العامة
                var up = [];
                rows.forEach(function (x, n) { x.files.forEach(function (f) { up.push({ file: f, item_id: (d.item_ids || [])[n] }); }); });
                picked.forEach(function (f) { up.push({ file: f }); });
                if (up.length) $b.html('<i class="fa fa-spinner fa-spin"></i> جارٍ رفع الملفات…');
                return (up.length ? prUpload(d.id, up) : $.Deferred().resolve([]).promise()).then(function (failed) {
                    // تفاصيل الطلب الجديد بتتفتح بعد ما النموذج يقفل خالص (علشان الخلفية المعتمة ماتعلقش)
                    S.prFlash = d.id;
                    $m.one('hidden.bs.modal', function () { prView(d.id); });
                    $m.modal('hide');
                    toast('قُدِّم الطلب ' + d.req_no + (d.status === 'manager' ? ' وأُرسل لمديرك المباشر' : d.status === 'committee' ? ' وأُرسل للجنة' : ''));
                    if (failed.length) toast('لم تُرفع بعض الملفات، أرفقها من تفاصيل الطلب: ' + failed.join('، '), 'danger');
                    prBadgeRefresh();
                    if (opts.done) opts.done(d); else if (current && current.reload) current.reload();
                });
            }).always(function () { $b.prop('disabled', false).html('<i class="fa fa-paper-plane"></i> تقديم الطلب'); });
        });
    }
    // قسم المرفقات في تفاصيل الطلب: عرض لكل من يرى الطلب، وإضافة / حذف لصاحبه حسب المرحلة
    function prFileLi(r, f, full) {
        return '<li><a href="' + prFileUrl(f.id) + '" target="_blank"><i class="fa ' + prFileIcon(f.mime) + '"></i> ' + esc(f.file_name) + '</a>' +
            (full ? ' <small class="info-label">' + esc(f.uploaded_by_name || '') + ' — ' + dt(f.uploaded_at.slice(0, 16)) + '</small>' : '') +
            (r.can_unattach && f.uploaded_by === S.user.id ? ' <a href="#" class="text-danger" data-pr-unattach="' + f.id + '" data-id="' + r.id + '" title="حذف المرفق"><i class="fa fa-trash"></i></a>' : '') + '</li>';
    }
    // فواتير سطر معيّن في جدول تفاصيل الاسترداد، وزر إضافة فاتورة له
    function prLineFiles(r, it) {
        var fs = r.files.filter(function (f) { return f.item_id === it.id; });
        return (fs.length ? '<ul class="pr-file-list">' + fs.map(function (f) { return prFileLi(r, f, false); }).join('') + '</ul>' : (r.can_attach ? '' : '-')) +
            (r.can_attach && it.id ? '<label class="btn btn-default btn-xs btn-action"><i class="fa fa-paperclip"></i> فاتورة<input type="file" data-pr-attach="' + r.id + '" data-item="' + it.id + '" multiple accept="application/pdf,image/jpeg,image/png" style="display:none"></label>' : '');
    }
    // المرفقات العامة للطلب (غير المربوطة بسطر)
    function prFilesHtml(r) {
        var ids = r.items.map(function (i) { return i.id; }), fs = r.files.filter(function (f) { return !f.item_id || ids.indexOf(f.item_id) < 0; });
        if (!fs.length && !(r.can_attach && r.kind !== 'expense')) return '';
        return '<div class="pr-files"><div class="pr-sec-title"><i class="fa fa-paperclip"></i> ' + (r.kind === 'expense' ? 'مرفقات أخرى' : 'المرفقات') + ' <small class="info-label">(' + fs.length + ')</small></div>' +
            (fs.length ? '<ul class="pr-file-list">' + fs.map(function (f) { return prFileLi(r, f, true); }).join('') + '</ul>' : '<div class="info-label small">لا توجد مرفقات بعد.</div>') +
            (r.can_attach && r.kind !== 'expense' ? '<label class="btn btn-default btn-sm btn-action"><i class="fa fa-plus"></i> إرفاق ملفات<input type="file" data-pr-attach="' + r.id + '" multiple accept="application/pdf,image/jpeg,image/png" style="display:none"></label>' : '') + '</div>';
    }
    $(document).on('change', '[data-pr-attach]', function () {
        var id = $(this).data('pr-attach'), item = $(this).data('item') || null, files = $.makeArray(this.files || []);
        this.value = '';
        if (!files.length) return;
        prUpload(id, files.map(function (f) { return { file: f, item_id: item }; })).then(function (failed) {
            if (failed.length) toast(failed.join('، '), 'danger'); else toast(files.length === 1 ? 'أُرفق الملف' : 'أُرفقت الملفات');
            prView(id);
            if (current && current.reload) current.reload();
        });
    });
    $(document).on('click', '[data-pr-unattach]', function (e) {
        e.preventDefault();
        var id = $(this).data('id');
        if (!window.confirm('حذف هذا المرفق؟')) return;
        api('pr.file_delete', { id: $(this).data('pr-unattach') }).then(function () { toast('حُذف المرفق'); prView(id); if (current && current.reload) current.reload(); });
    });
    function prBtns(r, xs) {
        var b = function (cls, op, icon, txt) { return '<button class="btn btn-' + cls + (xs ? ' btn-xs' : ' btn-action') + '" data-pr-op="' + op + '" data-id="' + r.id + '" data-kind="' + r.kind + '" data-stage="' + r.status + '"><i class="fa ' + icon + '"></i> ' + txt + '</button> '; };
        return (r.can_approve ? b('success', 'approve', 'fa-check', 'موافقة') + b('danger', 'reject', 'fa-ban', 'رفض') : '') +
            (r.can_decide ? b('primary', 'decide', 'fa-gavel', 'قرار اللجنة') : '') +
            (r.can_execute ? b('success', 'done', 'fa-check-circle', KIND[r.kind].done) : '') +
            (!xs && r.can_cancel ? b('default', 'cancel', 'fa-times', 'إلغاء الطلب') : '');
    }
    // تفاصيل الطلب: السطور ومسار الموافقة وأزرار الإجراء المتاحة
    function prView(id) {
        api('pr.get', { id: id }, 'GET').then(function (r) {
            var K = KIND[r.kind], exp = r.kind === 'expense';
            var step = function (done, icon, title, sub) { return '<li class="' + (done ? 'done' : '') + '"><i class="fa ' + icon + '"></i> <b>' + title + '</b>' + (sub ? '<br><small class="info-label">' + sub + '</small>' : '') + '</li>'; };
            var trail = '<ul class="pr-steps">' + step(true, 'fa-paper-plane', 'تقديم الطلب', esc(r.employee_name || r.user_name) + ' — ' + dt(r.created_at.slice(0, 16))) +
                (r.status === 'cancelled' ? step(true, 'fa-times', 'أُلغي الطلب', '') :
                    step(!!r.manager_at, 'fa-user', 'موافقة المدير المباشر', r.manager_at ? esc(r.manager_user_name) + ' — ' + dt(r.manager_at.slice(0, 16)) + (r.manager_note ? ': ' + esc(r.manager_note) : '')
                        : r.status === 'manager' ? 'بانتظار: ' + esc(r.managers.join(' / ')) : (r.rejected_stage === 'manager' ? '' : 'لا يوجد مدير مباشر، أُحيل للجنة مباشرة')) +
                    (r.rejected_stage === 'manager' ? '' : step(!!r.committee_at && r.status !== 'rejected', 'fa-users', 'قرار اللجنة', r.committee_at ? esc(r.committee_user_name || '') + ' — ' + dt(r.committee_at.slice(0, 16)) + (r.committee_note ? ': ' + esc(r.committee_note) : '')
                        : (((S.meta.fin || {}).members || []).length ? (r.status === 'committee' ? 'بانتظار: ' : 'بعد موافقة المدير: ') + esc(S.meta.fin.members.join('، ')) : ''))) +
                    (r.status === 'rejected' ? step(true, 'fa-ban', 'رُفض الطلب', esc(r.rejected_by_name || '') + ' — ' + dt((r.rejected_at || '').slice(0, 16)) + ': ' + esc(r.reject_reason || '')) :
                        step(!!r.done_at, 'fa-check-circle', K.exec, r.done_at ? esc(r.done_by_name) + ' — ' + dt(r.done_at.slice(0, 16)) + (r.done_note ? ': ' + esc(r.done_note) : '') : r.assigned_name ? 'أُسند إلى: <b>' + esc(r.assigned_name) + '</b>' : ''))) + '</ul>';
            var table = exp ? '<thead><tr><th>#</th><th>البيان</th><th>تاريخ الدفع</th><th>المبلغ</th><th>ملاحظات</th><th>الفاتورة</th></tr></thead><tbody>' + r.items.map(function (i, n) {
                return '<tr><td>' + (n + 1) + '</td><td>' + esc(i.description) + '</td><td>' + (i.spent_on ? dt(i.spent_on) : '-') + '</td><td>' + money(i.est_price) + '</td><td>' + esc(i.notes || '') + '</td><td class="pr-row-att">' + prLineFiles(r, i) + '</td></tr>';
            }).join('') + '</tbody><tfoot><tr><th colspan="3">الإجمالي</th><th>' + money(r.total) + '</th><th colspan="2"></th></tr></tfoot>'
                : '<thead><tr><th>#</th><th>الصنف</th><th>الكمية</th><th>الوحدة</th><th>تكلفة الوحدة</th><th>الإجمالي</th><th>ملاحظات</th></tr></thead><tbody>' + r.items.map(function (i, n) {
                    return '<tr><td>' + (n + 1) + '</td><td>' + esc(i.description) + '</td><td>' + qtyText(i.qty) + '</td><td>' + esc(i.unit || '-') + '</td><td>' + (i.est_price === null ? '-' : money(i.est_price)) + '</td><td>' +
                        (i.est_price === null ? '-' : money(i.qty * i.est_price)) + '</td><td>' + esc(i.notes || '') + '</td></tr>';
                }).join('') + '</tbody>' + (r.total ? '<tfoot><tr><th colspan="5">الإجمالي التقديري</th><th>' + money(r.total) + '</th><th></th></tr></tfoot>' : '');
            var body = '<div class="emp-info"><span><span class="info-label">رقم الطلب:</span> <b>' + esc(r.req_no) + '</b></span><span><span class="info-label">مقدم الطلب:</span> ' + esc(r.employee_name || r.user_name) +
                (r.department ? ' — ' + esc(r.department) : '') + '</span>' + (r.needed_by ? '<span><span class="info-label">مطلوب قبل:</span> ' + dt(r.needed_by) + '</span>' : '') + prLabel(r.status, r.status_label) + '</div>' +
                (r.maint_id ? '<p><span class="info-label"><i class="fa fa-wrench"></i> مرتبط بطلب الصيانة:</span> #' + r.maint_id + ' — ' + esc(r.maint_item_code || '') + ' ' + esc(r.maint_item_name || '') + '</p>' : '') +
                (r.category ? '<p><span class="info-label">' + (exp ? 'نوع المصروف:' : 'تصنيف الطلب:') + '</span> <b>' + esc(r.category) + '</b></p>' : '') +
                '<p><span class="info-label">' + (exp ? 'سبب المصروفات:' : 'الغرض من الطلب:') + '</span> ' + esc(r.purpose) + '</p>' +
                '<div class="table-scroll"><table class="table table-bordered table-condensed">' + table + '</table></div>' + prFilesHtml(r) + trail;
            modal('<i class="fa ' + K.icon + '"></i> ' + K.title + ' ' + esc(r.req_no), body, prBtns(r) +
                (has('pr_print') ? '<button class="btn btn-primary btn-action" data-act="print-pr" data-id="' + r.id + '"><i class="fa fa-print"></i> طباعة للتوقيع</button> ' : '') + '<button class="btn btn-default btn-action" data-dismiss="modal">إغلاق</button>', 'modal-lg');
        });
    }
    // موافقة / رفض / تنفيذ أو صرف / إلغاء
    $(document).on('click', '[data-pr-op]', function () {
        var op = $(this).data('pr-op'), id = $(this).data('id'), stage = $(this).data('stage'), K = KIND[$(this).data('kind')] || KIND.purchase;
        if (op === 'decide') {
            $('#modal').modal('hide');
            decideDialog('قرار اللجنة في ' + K.title, function (v) { return api('pr.action', $.extend({ id: id, op: 'decide' }, v)); });
            return;
        }
        var cfg = {
            approve: ['<i class="fa fa-check"></i> الموافقة على الطلب', 'ملاحظة (اختياري)', false, 'success', 'موافقة', 'سُجِّلت موافقتك على الطلب'],
            done: ['<i class="fa fa-check-circle"></i> ' + K.done, $(this).data('kind') === 'expense' ? 'ما تم (اختياري): طريقة الصرف، رقم الشيك أو الإيصال' : 'ما تم (اختياري): المورد، رقم الفاتورة، التكلفة الفعلية', false, 'success', K.done, K.doneMsg],
            reject: ['<i class="fa fa-ban"></i> رفض الطلب', 'سبب الرفض *', true, 'danger', 'رفض الطلب', 'رُفض الطلب'],
            cancel: ['<i class="fa fa-times"></i> إلغاء الطلب', 'سبب الإلغاء (اختياري)', false, 'danger', 'إلغاء الطلب', 'أُلغي الطلب']
        }[op];
        var $m = modal(cfg[0], '<form id="prOpForm"><div class="form-group"><label>' + cfg[1] + '</label><textarea class="form-control" name="note" rows="3" maxlength="1000"' + (cfg[2] ? ' required minlength="3"' : '') + '></textarea></div></form>',
            '<button class="btn btn-' + cfg[3] + ' btn-action" id="btnSave">' + cfg[4] + '</button><button class="btn btn-default btn-action" data-dismiss="modal">رجوع</button>');
        $m.find('#btnSave').on('click', function () {
            var $f = $m.find('#prOpForm');
            if (!$f[0].checkValidity()) { $f[0].reportValidity(); return; }
            var $b = $(this).prop('disabled', true);
            api('pr.action', { id: id, op: op, note: $f.find('[name=note]').val() }).then(function (d) {
                $m.modal('hide');
                toast(cfg[5] + (op === 'approve' && d.status === 'committee' ? '، وأُرسل إلى اللجنة' : ''));
                prBadgeRefresh();
                if (current && current.reload) current.reload();
            }).always(function () { $b.prop('disabled', false); });
        });
    });
    $(document).on('click', '[data-pr]', function (e) { e.preventDefault(); prView($(this).data('pr')); });

    function prRowHtml(r, showKind) {
        return '<tr class="' + (r.id === S.prFlash ? 'row-flash ' : '') + (r.can_approve || r.can_decide || r.can_execute ? 'row-maint' : '') + '"><td class="key"><a href="#" data-pr="' + r.id + '">' + esc(r.req_no) + '</a>' +
            (showKind ? '<br><small class="info-label"><i class="fa ' + KIND[r.kind].icon + '"></i> ' + esc(r.kind_label) + '</small>' : '') +
            (r.maint_id ? '<br><small class="info-label"><i class="fa fa-wrench"></i> صيانة #' + r.maint_id + '</small>' : '') + '</td>' +
            '<td class="nowrap">' + dt(r.created_at.slice(0, 10)) + (r.needed_by ? '<br><small class="info-label">مطلوب قبل ' + dt(r.needed_by) + '</small>' : '') + '</td>' +
            '<td>' + esc(r.employee_name || r.user_name) + '<br><small class="info-label">' + esc(r.department || '') + '</small></td>' +
            '<td class="details-cell">' + prItemsText(r) + '</td><td class="details-cell">' + (r.category ? '<span class="label label-default cat-label">' + esc(r.category) + '</span><br>' : '') + esc(r.purpose) + '</td>' +
            '<td>' + (r.total ? money(r.total) : '<span class="info-label">-</span>') + '</td>' +
            '<td>' + prLabel(r.status, r.status_label) + '<br>' + prTrail(r) + '</td>' +
            '<td class="nowrap"><button class="btn btn-default btn-xs" data-pr="' + r.id + '"><i class="fa fa-eye"></i> عرض</button> ' + prBtns(r, true) +
            (has('pr_print') ? '<button class="btn btn-primary btn-xs" data-act="print-pr" data-id="' + r.id + '" title="طباعة للتوقيع"><i class="fa fa-print"></i></button>' : '') + '</td></tr>';
    }
    function prHead(kind) {
        return '<th>رقم الطلب</th><th>التاريخ</th><th>مقدم الطلب</th><th>' + (kind === 'expense' ? 'المصروفات' : kind ? 'الأصناف المطلوبة' : 'السطور') + '</th><th>' +
            (kind === 'expense' ? 'السبب' : 'الغرض') + '</th><th>' + (kind === 'expense' ? 'المبلغ' : 'الإجمالي') + '</th><th>الحالة</th><th>إجراءات</th>';
    }
    function prStatusToggle(kind, def) {
        return fToggle('status', 'حالة الطلب', [['', 'الكل', 'all'], ['open', 'المفتوحة', 'on'], ['manager', 'بانتظار المدير', 'off'], ['committee', 'بانتظار اللجنة', 'on'], ['exec', 'بانتظار التنفيذ', 'on'],
            ['done', 'تم التنفيذ', 'on'], ['rejected', 'مرفوض', 'off']], def || '');
    }
    // ------------------------------------------------------------ صفحات «الطلبات» الأربع (في القائمة الجانبية)
    //   «طلباتي»: تقديم طلب ومتابعة طلباتي. «طلبات الفريق»: المدير يوافق أو يرفض طلبات اللي تحته.
    //   «اللجنة»: عضو واحد يوافق (ويسند لمنفّذ) أو يرفض. «التنفيذ»: الـ IT في الصيانة، والمالية في الاسترداد، والمنفّذ في الشراء.
    // جوه كل صفحة تبويب لكل نوع (صيانة، شراء، استرداد)، وكل صفحة وكل تبويب وكل إجراء بصلاحية
    function canMaintReq() { return has('maint_request'); }
    // اختيارات فلاتر «الطلبات» (الموظفين والإدارات في نطاق الصفحة، من السيرفر): f = team أو committee أو exec.
    // بترجع الاختيارات لو اتحملت، وإلا بتحمّلها وتنادي again (بتتمسح مع كل فتح للصفحة من route)
    function reqOpts(f, again) {
        S.reqOpts = S.reqOpts || {};
        if (S.reqOpts[f]) return S.reqOpts[f];
        var hash = location.hash, opts = S.reqOpts;
        api('fin.filter_options', { view: f }, 'GET', true).then(function (d) { opts[f] = d; }, function () { opts[f] = { employees: [], departments: [] }; })
            .always(function () { if (location.hash === hash && S.reqOpts === opts) again(); });
        $('#content').off().html('<div class="empty"><i class="fa fa-spinner fa-spin"></i></div>');
        return null;
    }
    // فلاتر الموظف والإدارة (والمنفّذ): القائمة بتظهر لما يكون فيها أكتر من اختيار (الموظف العادي بيشوف طلباته هو بس)
    function reqEmpFilters(o, withExec) {
        var emps = o.employees.map(function (e) { return { value: e.id, text: e.name + (e.code ? ' — ' + e.code : '') + (+e.active ? '' : ' (انتهت خدمته)') }; });
        var depts = o.departments.map(function (d) { return { value: d.id, text: d.name }; });
        var ex = withExec ? ((S.meta.fin || {}).executors || []).map(function (u) { return { value: u.id, text: u.name }; }) : [];
        return (emps.length > 1 ? fSelect('emp_id', 'الموظف', options(emps, '', 'الكل')) : '') +
            (depts.length > 1 ? fSelect('dept_id', 'الإدارة', options(depts, '', 'الكل')) : '') +
            (ex.length ? fSelect('assigned_to', 'المنفّذ', options(ex, '', 'الكل')) : '');
    }
    var REQ_NO_EMP_MSG = 'حسابك غير مرتبط ببيانات موظف، لذلك لا يمكن تقديم طلبات حتى يربطه الـ HR من صفحة المستخدمين.';
    var NO_EMP_MSG = 'حسابك غير مرتبط ببيانات موظف، لذلك لا توجد أجهزة في عهدتك لطلب صيانة لها. اطلب من الـ HR ربط حسابك بموظف من صفحة المستخدمين.';
    var REQ_TYPES = {
        maint: { icon: 'fa-wrench', tab: 'طلبات الصيانة', btn: 'تقديم طلب صيانة', sub: 'لجهاز في عهدتك: يوافق مديرك، ثم اللجنة، ثم يصل إلى المنفّذ', cls: 'rc-maint', can: canMaintReq },
        purchase: { icon: 'fa-shopping-cart', tab: 'طلبات الشراء', btn: 'تقديم طلب شراء', sub: 'يوافق مديرك، ثم اللجنة، ثم يُسند إلى منفّذ يشتريه', cls: 'rc-pr', can: function () { return has('pr_add'); } },
        expense: { icon: 'fa-money', tab: 'استرداد المصروفات', btn: 'تقديم طلب استرداد مصروفات', sub: 'دفعت مبلغًا للعمل وتريد استرداده: مديرك، ثم اللجنة، ثم الصرف', cls: 'rc-ec', can: function () { return has('ec_add'); } }
    };
    var REQ_PAGES = {
        reqmine: { view: 'mine', title: 'طلباتي', icon: 'fa-paper-plane' },
        reqteam: { view: 'team', title: 'طلبات الفريق', icon: 'fa-users' },
        reqcommittee: { view: 'committee', title: 'اللجنة', icon: 'fa-gavel' },
        reqexec: { view: 'exec', title: 'التنفيذ', icon: 'fa-cogs' }
    };
    function canExecMaint() { return canView('reqexec') && has('exec_maint'); }
    // تبويبات كل صفحة: «طلباتي» بصلاحية تقديم كل نوع، و«التنفيذ» بصلاحية تبويب كل نوع، والفريق واللجنة الأنواع الثلاثة
    function reqPageTabs(page) {
        var all = ['maint', 'purchase', 'expense'];
        if (page === 'reqmine') return all.filter(function (k) { return REQ_TYPES[k].can(); });
        if (page === 'reqexec') return all.filter(function (k) { return has('exec_' + k); });
        return all;
    }
    // عنوان الصفحة يتكتب في listView. هنا: التبويبات، وزرار تقديم الطلب (في «طلباتي»)، وشريط «بانتظار إجراء منك»
    function reqPageTop(page, active) {
        var T = REQ_TYPES[active];
        return '<div class="req-tabs">' + reqPageTabs(page).map(function (k) {
            return '<button type="button" class="btn btn-' + (k === active ? 'primary' : 'default') + ' btn-action" data-rp-tab="' + k + '"><i class="fa ' + REQ_TYPES[k].icon + '"></i> ' + REQ_TYPES[k].tab + '</button>';
        }).join(' ') + '</div>' +
            (page === 'reqmine' && T.can() && !S.user.employee_id ? '<div class="alert alert-info small"><i class="fa fa-info-circle"></i> ' + REQ_NO_EMP_MSG + '</div>' : '') +
            (page === 'reqmine' && T.can() && S.user.employee_id ? '<div class="req-sec"><a href="#" class="req-card ' + T.cls + '" data-req-new="' + active + '"><i class="fa ' + T.icon + '"></i><b>' + T.btn + '</b><small>' + T.sub + '</small></a></div>' : '') +
            '<div class="pr-todo"></div>';
    }
    function reqView(page) {
        var tabs = reqPageTabs(page), P = REQ_PAGES[page];
        S.reqTabs = S.reqTabs || {};
        S.reqPage = page;
        if (!tabs.length) {
            current = { reload: function () { reqView(page); } };
            $('#content').off().html('<div class="page-head"><h3><i class="fa ' + P.icon + '"></i> ' + P.title + '</h3></div><div class="alert alert-info"><i class="fa fa-info-circle"></i> ' +
                (page === 'reqmine' ? 'ليست لديك صلاحية تقديم أي نوع من الطلبات.' : 'ليست لديك صلاحية أي تبويب في هذه الصفحة.') + ' اطلبها من مسؤول المستخدمين.</div>');
            return;
        }
        var t = tabs.indexOf(S.reqTabs[page]) >= 0 ? S.reqTabs[page] : tabs[0];
        S.reqTabs[page] = t;
        if (page === 'reqexec' && t === 'maint') return execMaintView();
        if (t === 'maint') return maintPageView(page);
        prPageView(page, t);
    }
    // عدد «بانتظار إجراء منك» في الفريق (موافقتك كمدير) واللجنة (قرارك)، وزرار يعرضها بس
    function reqTodoBar(page, $c, action, params, again) {
        var key = { reqteam: 'ap', reqcommittee: 'de' }[page];
        if (!key) return;
        api(action, $.extend({ view: REQ_PAGES[page].view, mine: 'appr' }, params), 'GET', true).then(function (l) {
            var c = {}; c[key] = l.length;
            reqTodo($c, c, function () { S.preset = { view: location.hash.slice(1), values: { mine: 'appr', status: '' } }; reqView(page); });
        });
    }
    // ملخص ما ينتظر إجراءً من المستخدم: سطر لكل نوع، رقم واضح ثم الوصف (بدون جملة طويلة)
    function reqTodo($c, cnts, onShow) {
        var rows = [['ap', 'fa-user', 'بانتظار موافقتك كمدير مباشر'], ['de', 'fa-gavel', 'بانتظار قرارك في اللجنة'], ['ex', 'fa-cogs', 'مُسند إليك للتنفيذ']].filter(function (x) { return cnts[x[0]]; });
        $c.find('.pr-todo').html(rows.length ? '<div class="alert alert-warning pr-todo-bar"><div class="todo-list">' + rows.map(function (x) {
            return '<div class="todo-row"><span class="todo-n">' + cnts[x[0]] + '</span><span class="todo-u">' + (cnts[x[0]] === 1 ? 'طلب' : 'طلبات') + '</span><i class="fa ' + x[1] + '"></i> ' + x[2] + '</div>';
        }).join('') + '</div><button type="button" class="btn btn-warning btn-sm btn-action" id="prTodo"><i class="fa fa-filter"></i> اعرضها فقط</button></div>' : '');
        $c.off('click.todo').on('click.todo', '#prTodo', onShow);
    }
    function miniTable(head, rows, empty) {
        return rows.length ? '<div class="table-scroll"><table class="table table-bordered data-table req-mine-table"><thead><tr>' + head + '</tr></thead><tbody>' + rows.join('') + '</tbody></table></div>'
            : '<div class="empty small">' + empty + '</div>';
    }
    // تبويب الشراء / الاسترداد في صفحة من الأربع
    function prPageView(page, kind) {
        var P = REQ_PAGES[page], o = page === 'reqmine' ? { employees: [], departments: [] } : reqOpts(P.view, function () { prPageView(page, kind); });
        if (!o) return;
        var st = page === 'reqexec' ? fToggle('status', 'حالة الطلب', [['exec', 'بانتظار التنفيذ', 'on'], ['done', 'تم التنفيذ', 'on'], ['', 'الكل', 'all']], 'exec')
            : page === 'reqcommittee' ? fToggle('status', 'حالة الطلب', [['committee', 'بانتظار قرار اللجنة', 'on'], ['exec', 'بانتظار التنفيذ', 'on'], ['done', 'تم التنفيذ', 'on'], ['rejected', 'مرفوض', 'off'], ['', 'الكل', 'all']], 'committee')
            : prStatusToggle(kind);
        var withExec = page === 'reqcommittee' || (page === 'reqexec' && (has('fin_all') || has('req_admin')));
        current = listView({
            title: P.title, icon: P.icon, action: 'pr.list',
            before: reqPageTop(page, kind),
            filters:
                '<input type="hidden" name="view" value="' + P.view + '"><input type="hidden" name="kind" value="' + kind + '">' + st +
                (page === 'reqteam' || page === 'reqcommittee' ? fToggle('mine', 'الطلبات', [['', 'الكل', 'all'], ['appr', 'بانتظار إجراء مني', 'off']], '') : ''),
            moreFilters:
                reqEmpFilters(o, withExec) +
                fSelect('category', kind === 'expense' ? 'نوع المصروف' : 'تصنيف الطلب', options(finList(kind === 'expense' ? 'ec_categories' : 'pr_categories'), '', 'الكل')) +
                fText('q', 'بحث', 'رقم الطلب أو اسم الموظف أو البيان') +
                fDates('تاريخ الطلب'),
            head: prHead(kind),
            row: function (r) { return prRowHtml(r); },
            drawn: function ($c) { reqTodoBar(page, $c, 'pr.list', { kind: kind, status: 'open' }); reqCounts(); }
        });
    }
    // صف طلب صيانة (في طلباتي وفي المراجعة)
    function mrBtns(r) {
        var b = function (cls, op, icon, txt) { return '<button class="btn btn-' + cls + ' btn-xs" data-mr-op="' + op + '" data-id="' + r.id + '"><i class="fa ' + icon + '"></i> ' + txt + '</button> '; };
        return (r.can_approve ? b('success', 'approve', 'fa-check', 'موافقة') + b('danger', 'reject', 'fa-ban', 'رفض') : '') +
            (r.can_decide ? b('primary', 'decide', 'fa-gavel', 'قرار اللجنة') : '') +
            (r.can_execute && (+r.assigned_to === +S.user.id || has('req_admin')) ? b('success', 'done', 'fa-check-circle', 'تم التنفيذ') : '') +
            (r.can_cancel ? b('default', 'cancel', 'fa-times', 'إلغاء الطلب') : '');
    }
    function mrTrail(r) {
        if (youAct(r)) return youAct(r) + (r.assigned_name && r.status !== 'done' ? '<br><small class="info-label"><i class="fa fa-user"></i> المنفّذ: ' + esc(r.assigned_name) + '</small>' : '');
        if (r.status === 'manager') return (r.managers && r.managers.length ? '<small class="info-label">عند: ' + esc(r.managers.join(' / ')) + '</small>' : '') + reqBlocked(r);
        if (r.status === 'committee') return '<small class="info-label">عند اللجنة' + (((S.meta.fin || {}).members || []).length ? ': ' + esc(S.meta.fin.members.join('، ')) : '') + '</small>';
        if (r.assigned_name && (r.status === 'new' || r.status === 'in_progress')) return '<small class="info-label"><i class="fa fa-user"></i> المنفّذ: ' + esc(r.assigned_name) + '</small>';
        if (r.status === 'rejected' && r.rejected_by_name) return '<small class="info-label">' + esc(r.rejected_by_name) + '</small>';
        return '';
    }
    function mrHead(withEmp, withAct) {
        return '<th>تاريخ الطلب</th>' + (withEmp ? '<th>الموظف</th>' : '') + '<th>الصنف</th><th>المشكلة</th><th>الرد / ما تم</th><th>مدة الصيانة المتوقعة</th><th>الحالة</th>' + (withAct ? '<th>إجراءات</th>' : '');
    }
    function mrRow(r, withEmp, withAct) {
        var hot = withAct && (r.can_approve || r.can_decide || (r.can_execute && +r.assigned_to === +S.user.id));
        return '<tr class="' + (hot ? 'row-maint' : '') + '"><td class="nowrap">' + maintDateCell(r) + '</td>' +
            (withEmp ? '<td>' + esc(r.employee_name) + '<br><small class="info-label">' + esc(r.department || '') + '</small></td>' : '') +
            '<td>' + itemLink(r.item_id, esc(r.item_name) + '<br><small class="info-label" dir="ltr">' + esc(r.code) + '</small>', r.id) + '</td>' +
            '<td class="details-cell">' + (r.category ? '<span class="label label-default cat-label">' + esc(r.category) + '</span><br>' : '') + esc(r.problem) + '</td>' +
            '<td class="details-cell">' + maintReplyCell(r) + (r.committee_note ? '<br><small class="info-label">اللجنة (' + esc(r.committee_user_name || '') + '): ' + esc(r.committee_note) + '</small>' : '') + '</td>' +
            '<td class="nowrap">' + maintPlanCell(r) + '</td><td>' + maintLabel(r.status, r.status_label) + '<br>' + mrTrail(r) + '</td>' +
            (withAct ? '<td class="nowrap">' + mrBtns(r) + '</td>' : '') + '</tr>';
    }
    // تبويب الصيانة في «طلباتي» و«طلبات الفريق» و«اللجنة» (وفي «التنفيذ» صفحة الـ IT: execMaintView)
    function maintPageView(page) {
        var P = REQ_PAGES[page], mine = page === 'reqmine', o = mine ? { employees: [], departments: [] } : reqOpts(P.view, function () { maintPageView(page); });
        if (!o) return;
        var st = page === 'reqcommittee'
            ? fToggle('status', 'حالة الطلب', [['committee', 'بانتظار قرار اللجنة', 'on'], ['work', 'قيد التنفيذ', 'on'], ['done', 'تمت الصيانة', 'on'], ['rejected', 'مرفوض', 'off'], ['', 'الكل', 'all']], 'committee')
            : fToggle('status', 'حالة الطلب', [['', 'الكل', 'all'], ['pending', 'بانتظار الموافقة', 'off'], ['work', 'قيد التنفيذ', 'on'], ['done', 'تمت الصيانة', 'on'], ['rejected', 'مرفوض', 'off'], ['cancelled', 'ملغى', 'off']], '');
        current = listView({
            title: P.title, icon: P.icon, action: 'maint.review_list',
            before: reqPageTop(page, 'maint'),
            filters:
                '<input type="hidden" name="view" value="' + P.view + '">' + st +
                (mine ? '' : fToggle('mine', 'الطلبات', [['', 'الكل', 'all'], ['appr', 'بانتظار إجراء مني', 'off']], '')),
            moreFilters:
                reqEmpFilters(o, page === 'reqcommittee') +
                fSelect('category', 'نوع العطل', options(finList('maint_categories'), '', 'الكل')) +
                fText('code', 'كود الأصل', 'مثال: LT-00012', true) + fDates('تاريخ الطلب'),
            head: mrHead(!mine, true),
            row: function (r) { return mrRow(r, !mine, true); },
            drawn: function ($c) { reqTodoBar(page, $c, 'maint.review_list', {}); reqCounts(); }
        });
    }
    // قرار اللجنة: موافقة (مع اختيار المنفّذ) أو رفض، وملاحظات
    function decideDialog(title, send) {
        var ex = (S.meta.fin || {}).executors || [];
        var body = '<form id="decForm"><div class="form-group"><label>القرار *</label><div class="btn-group btn-group-justified f-toggle dec-toggle">' +
            '<label class="btn btn-default btn-on active"><input type="radio" name="decision" value="approve" checked> <i class="fa fa-check"></i> موافقة</label>' +
            '<label class="btn btn-default btn-off"><input type="radio" name="decision" value="reject"> <i class="fa fa-ban"></i> رفض</label></div></div>' +
            '<div class="form-group dec-assign"><label>المنفّذ (من سينفّذ الطلب) *</label>' + (ex.length ? '<select class="form-control" name="assigned_to"><option value="">— اختر —</option>' +
                ex.map(function (u) { return '<option value="' + u.id + '">' + esc(u.name) + '</option>'; }).join('') + '</select>'
                : '<div class="alert alert-warning small">لم يُحدَّد منفذو الطلبات بعد. أضفهم من «إعدادات الطلبات».</div>') + '</div>' +
            '<div class="form-group"><label class="dec-note-label">ملاحظات (اختياري)</label><textarea class="form-control" name="note" rows="3" maxlength="1000"></textarea></div></form>';
        var $m = modal('<i class="fa fa-gavel"></i> ' + title, body, '<button class="btn btn-success btn-action" id="btnSave">حفظ القرار</button><button class="btn btn-default btn-action" data-dismiss="modal">رجوع</button>');
        $m.on('change', '[name=decision]', function () {
            var ok = $m.find('[name=decision]:checked').val() === 'approve';
            $m.find('.dec-toggle label').removeClass('active').filter(function () { return $(this).find('input').is(':checked'); }).addClass('active');
            $m.find('.dec-assign').toggle(ok);
            $m.find('.dec-note-label').text(ok ? 'ملاحظات (اختياري)' : 'سبب الرفض *');
            $m.find('#btnSave').toggleClass('btn-success', ok).toggleClass('btn-danger', !ok).text(ok ? 'موافقة وإسناد' : 'رفض الطلب');
        });
        $m.find('#btnSave').text('موافقة وإسناد').on('click', function () {
            var d = $m.find('[name=decision]:checked').val(), a = $m.find('[name=assigned_to]').val(), note = $.trim($m.find('[name=note]').val());
            if (d === 'approve' && !a) { toast('اختر منفّذ الطلب', 'danger'); return; }
            if (d === 'reject' && note.length < 3) { toast('اكتب سبب الرفض', 'danger'); return; }
            var $b = $(this).prop('disabled', true);
            send({ decision: d, assigned_to: a || '', note: note }).then(function () {
                $m.modal('hide');
                toast(d === 'approve' ? 'وافقت اللجنة وأُسند الطلب إلى ' + $m.find('[name=assigned_to] option:selected').text() : 'رُفض الطلب');
                prBadgeRefresh();
                if (current && current.reload) current.reload();
            }).always(function () { $b.prop('disabled', false); });
        });
    }
    // إجراءات طلب الصيانة: موافقة / رفض (المدير)، قرار اللجنة، تم التنفيذ (المنفّذ)
    $(document).on('click', '[data-mr-op]', function () {
        var op = $(this).data('mr-op'), id = $(this).data('id');
        if (op === 'decide') { decideDialog('قرار اللجنة في طلب الصيانة', function (v) { return api('maint.review', $.extend({ id: id, op: 'decide' }, v)); }); return; }
        var cfg = {
            approve: ['<i class="fa fa-check"></i> الموافقة على طلب الصيانة', 'ملاحظة (اختياري)', false, 'success', 'موافقة', 'وافقت على الطلب وأُرسل إلى اللجنة'],
            reject: ['<i class="fa fa-ban"></i> رفض طلب الصيانة', 'سبب الرفض *', true, 'danger', 'رفض الطلب', 'رُفض الطلب'],
            cancel: ['<i class="fa fa-times"></i> إلغاء طلب الصيانة', 'سبب الإلغاء (اختياري)', false, 'danger', 'إلغاء الطلب', 'أُلغي طلب الصيانة'],
            done: ['<i class="fa fa-check-circle"></i> تم التنفيذ', 'ما تم (اختياري): العطل وما أُصلح', false, 'success', 'تم التنفيذ', 'سُجِّل تنفيذ طلب الصيانة']
        }[op];
        var $m = modal(cfg[0], '<form id="mrOpForm"><div class="form-group"><label>' + cfg[1] + '</label><textarea class="form-control" name="note" rows="3" maxlength="1000"' + (cfg[2] ? ' required minlength="3"' : '') + '></textarea></div></form>',
            '<button class="btn btn-' + cfg[3] + ' btn-action" id="btnSave">' + cfg[4] + '</button><button class="btn btn-default btn-action" data-dismiss="modal">رجوع</button>');
        $m.find('#btnSave').on('click', function () {
            var $f = $m.find('#mrOpForm');
            if (!$f[0].checkValidity()) { $f[0].reportValidity(); return; }
            var $b = $(this).prop('disabled', true);
            api('maint.review', { id: id, op: op, note: $f.find('[name=note]').val() }).then(function () {
                $m.modal('hide'); toast(cfg[5]); prBadgeRefresh(); if (current && current.reload) current.reload();
            }).always(function () { $b.prop('disabled', false); });
        });
    });
    // نموذج طلب الصيانة: يختار جهاز من عهدته ويكتب المشكلة، والطلب بيروح لمديره ثم اللجنة
    function maintRequestDialog(items, done) {
        var ok = (items || []).filter(function (it) { return it.item_status === ST.service && !+it.open_requests; });
        if (!ok.length) {
            modal('<i class="fa fa-wrench"></i> طلب صيانة', '<div class="alert alert-info">' + ((items || []).length ? 'كل الأجهزة التي في عهدتك عليها طلب صيانة مفتوح أو بانتظار التوقيع.' : 'لا توجد أجهزة في عهدتك حاليًا.') + '</div>');
            return;
        }
        var body = '<form id="maintForm"><div class="form-group"><label>الجهاز *</label><select class="form-control" name="custody_id">' + ok.map(function (it) {
            return '<option value="' + it.id + '">' + esc(it.item_name) + ' — ' + esc(it.code) + (it.serial_no ? ' (' + esc(it.serial_no) + ')' : '') + '</option>';
        }).join('') + '</select></div>' +
            '<div class="form-group"><label>نوع العطل</label>' + finSelect('category', 'maint_categories', '') + '</div>' +
            '<div class="form-group"><label>المشكلة *</label><textarea class="form-control" name="problem" rows="4" required minlength="5" maxlength="1000" placeholder="اكتب المشكلة بالتفصيل: ماذا يحدث، ومنذ متى"></textarea></div>' +
            '<p class="info-label small">يوافق مديرك المباشر على الطلب، ثم اللجنة التي تُسنده إلى من ينفّذه، وتتابع حالته من تبويب «طلبات الصيانة».</p></form>';
        var $m = modal('<i class="fa fa-wrench"></i> طلب صيانة', body, '<button class="btn btn-danger btn-action" id="btnSave"><i class="fa fa-paper-plane"></i> تقديم الطلب</button><button class="btn btn-default btn-action" data-dismiss="modal">إلغاء</button>');
        $m.find('#btnSave').on('click', function () {
            var $f = $m.find('#maintForm');
            if (!$f[0].checkValidity()) { $f[0].reportValidity(); return; }
            var v = formData($f), $b = $(this).prop('disabled', true);
            api('my.maintenance_add', { custody_id: v.custody_id, problem: v.problem, category: v.category || '' }).then(function () {
                $m.modal('hide'); toast('قُدِّم طلب الصيانة وأُرسل لمديرك المباشر'); if (done) done();
            }).always(function () { $b.prop('disabled', false); });
        });
    }
    $(document).on('click', '[data-rp-tab]', function () {
        // الصفحة المعروضة فعلًا (ممكن تختلف عن الرابط لو الرابط لصفحة مش مسموحة)
        var page = S.reqPage;
        S.reqTabs = S.reqTabs || {};
        S.reqTabs[page] = $(this).data('rp-tab');
        reqView(page);
    });
    // بعد تقديم طلب جديد: «طلباتي» على تبويب نوعه
    function reqGoMine(k) {
        S.reqTabs = S.reqTabs || {}; S.reqTabs.reqmine = k;
        if (location.hash === '#reqmine') reqView('reqmine'); else location.hash = 'reqmine';
    }
    $(document).on('click', '[data-req-new]', function (e) {
        e.preventDefault();
        var k = $(this).data('req-new');
        if (k === 'maint') {
            if (!S.user.employee_id) { modal('<i class="fa fa-wrench"></i> طلب صيانة', '<div class="alert alert-info">' + NO_EMP_MSG + '</div>'); return; }
            api('my.custody', null, 'GET').then(function (d) { maintRequestDialog(d.items, function () { reqGoMine('maint'); }); });
            return;
        }
        prForm({ kind: k, done: function () { reqGoMine(k); } });
    });
    views.reqmine = function () { reqView('reqmine'); };
    views.reqteam = function () { reqView('reqteam'); };
    views.reqcommittee = function () { reqView('reqcommittee'); };
    views.reqexec = function () { reqView('reqexec'); };

    // «إعدادات الطلبات»: قوائم بتظهر في نماذج الطلبات (قوائم اختيار) وفي الفلاتر: تصنيف الشراء، الوحدات، نوع المصروف، نوع العطل
    views.finsettings = function () {
        current = { reload: function () { return refreshMeta().then(views.finsettings); } };
        $('#content').off().html('<div class="empty"><i class="fa fa-spinner fa-spin"></i></div>');
        api('fin.settings', null, 'GET').then(function (d) {
            var lists = d.lists, labels = S.meta.fin_list_labels || {}, people = d.people, users = d.users;
            var help = { pr_categories: 'يختاره مقدم طلب الشراء، ويظهر فلترًا في الطلبات', units: 'وحدة كل صنف في طلب الشراء', ec_categories: 'يختاره مقدم طلب الاسترداد، ويظهر فلترًا', maint_categories: 'يختاره الموظف في طلب الصيانة، ويظهر فلترًا في الطلبات وعند الـ IT' };
            var row = function (v) { return '<div class="rs-row"><input class="form-control input-sm fl-in" maxlength="100" value="' + esc(v) + '"><button type="button" class="btn btn-default btn-sm fl-del" title="حذف"><i class="fa fa-trash"></i></button></div>'; };
            var urow = function (id) {
                return '<div class="rs-row"><select class="form-control input-sm fl-user"><option value="">— اختر مستخدمًا —</option>' + users.map(function (u) {
                    return '<option value="' + u.id + '"' + (+u.id === +id ? ' selected' : '') + '>' + esc(u.name) + ' (' + esc(u.username) + ')</option>';
                }).join('') + '</select><button type="button" class="btn btn-default btn-sm fl-del" title="حذف"><i class="fa fa-trash"></i></button></div>';
            };
            var pbox = function (k, icon, title, sub) {
                return '<div class="box fl-box fl-people" data-people="' + k + '"><div class="vs-group-label"><i class="fa ' + icon + '"></i> ' + title + '</div><p class="info-label small">' + sub + '</p>' +
                    '<div class="fl-rows">' + (people[k] || []).map(urow).join('') + '</div><button type="button" class="btn btn-default btn-sm btn-action fl-uadd"><i class="fa fa-plus"></i> إضافة شخص</button></div>';
            };
            var $c = $('#content').off().html('<div class="page-head"><h3><i class="fa fa-cog"></i> إعدادات الطلبات</h3><div class="page-actions"><button class="btn btn-success btn-action" id="flSave"><i class="fa fa-check"></i> حفظ</button></div></div>' +
                '<div class="alert alert-info small"><i class="fa fa-info-circle"></i> دورة كل طلب (صيانة، شراء، استرداد): <b>المدير المباشر</b> ← <b>اللجنة</b> (يكفي قرار عضو واحد: يوافق أو يرفض بملاحظاته، وعند الموافقة يختار المنفّذ) ← <b>المنفّذ</b> يسجّل «تم التنفيذ».</div>' +
                '<div class="fl-grid">' + pbox('committee', 'fa-users', 'أعضاء اللجنة', 'يرون كل الطلبات في «مراجعة طلبات الفريق»، وأي عضو منهم يتخذ قرار اللجنة (ويحتاج صلاحية «قرار اللجنة» من صفحة المستخدمين)') +
                pbox('executors', 'fa-user-circle', 'منفذو الطلبات', 'يختار منهم عضو اللجنة من ينفّذ الطلب، ويرى المنفّذ الطلبات المسندة إليه ويسجّل «تم التنفيذ» (ويحتاج صلاحية «تم التنفيذ» من صفحة المستخدمين)') + '</div>' +
                '<h4 class="req-sec-title"><i class="fa fa-list"></i> القوائم</h4><p class="info-label small">القيم التي تضيفها هنا تظهر قوائمَ اختيار في نماذج الطلبات، وفلاترَ في جداولها. تعديل قيمة أو حذفها لا يغيّر الطلبات القديمة.</p>' +
                '<div class="fl-grid">' + Object.keys(labels).map(function (k) {
                    return '<div class="box fl-box" data-list="' + k + '"><div class="vs-group-label">' + esc(labels[k]) + '</div><p class="info-label small">' + esc(help[k] || '') + '</p>' +
                        '<div class="fl-rows">' + (lists[k] || []).map(row).join('') + '</div><button type="button" class="btn btn-default btn-sm btn-action fl-add"><i class="fa fa-plus"></i> إضافة قيمة</button></div>';
                }).join('') + '</div>');
            $c.on('click', '.fl-add', function () { var $r = $(this).siblings('.fl-rows').append(row('')); $r.find('.fl-in:last').focus(); })
                .on('click', '.fl-uadd', function () { $(this).siblings('.fl-rows').append(urow('')); })
                .on('click', '.fl-del', function () { $(this).closest('.rs-row').remove(); })
                .on('click', '#flSave', function () {
                    var data = {};
                    $c.find('.fl-box[data-list]').each(function () { data[$(this).data('list')] = $(this).find('.fl-in').map(function () { return $.trim(this.value); }).get().filter(Boolean); });
                    $c.find('.fl-people').each(function () { data[$(this).data('people')] = $(this).find('.fl-user').map(function () { return this.value; }).get().filter(Boolean); });
                    var $b = $(this).prop('disabled', true);
                    api('fin.settings_save', data).then(function () { toast('حُفظت إعدادات الطلبات'); return refreshMeta(); }).then(function () { views.finsettings(); }).always(function () { $b.prop('disabled', false); });
                });
        });
    };

    // ------------------------------------------------------------ الشاشة الرئيسية بعد الدخول: أيقونة لكل قسم مسموح للمستخدم
    views.home = function () {
        current = null;
        var secs = mySections();
        var html = '<div class="home-wrap"><div class="home-tiles">' +
            secs.map(function (s) {
                var info = SECTION_INFO[s.key];
                return '<a class="home-tile" href="#' + s.first + '" style="--tile:' + info.color + '"><span class="home-icon"><i class="fa ' + info.icon + '"></i></span>' +
                    '<b>' + esc(S.meta.sections[s.key]) + '</b><small>' + esc(info.desc) + '</small></a>';
            }).join('') + '</div>' + (secs.length ? '' : '<div class="alert alert-warning">لا توجد صلاحيات على حسابك بعد. تواصل مع مدير النظام.</div>') + '</div>';
        $('#content').html(html);
    };

    function passwordDialog(forced) {
        var body = (forced ? '<div class="alert alert-warning">يجب تغيير كلمة المرور المؤقتة قبل المتابعة.</div>' : '') +
            '<form id="pwForm"><div class="form-group"><label>كلمة المرور الحالية</label><input class="form-control" type="password" name="old_password" dir="ltr" autocomplete="current-password"></div>' +
            '<div class="form-group"><label>كلمة المرور الجديدة (' + (S.meta.password_min || 10) + ' أحرف على الأقل، فيها حروف وأرقام)</label><input class="form-control" type="password" name="new_password" dir="ltr" autocomplete="new-password"></div>' +
            '<div class="form-group"><label>تأكيد كلمة المرور الجديدة</label><input class="form-control" type="password" name="confirm" dir="ltr" autocomplete="new-password"></div></form>';
        var $m = modal('<i class="fa fa-key"></i> تغيير كلمة المرور', body, '<button class="btn btn-success btn-action" id="btnSave"><i class="fa fa-check"></i> حفظ</button>' +
            (forced ? '' : '<button class="btn btn-default btn-action" id="btnMfa"><i class="fa fa-mobile"></i> التحقق بخطوتين' + (+S.user.totp_enabled ? ' (مفعّل)' : '') + '</button><button class="btn btn-default btn-action" data-dismiss="modal">إلغاء</button>'));
        $m.find('#btnMfa').on('click', function () { $m.one('hidden.bs.modal', function () { mfaDialog(false); }).modal('hide'); });
        if (forced) { $m.data('bs.modal').options.backdrop = 'static'; $m.data('bs.modal').options.keyboard = false; $m.find('.close').hide(); }
        $m.find('#btnSave').on('click', function () {
            var f = formData($m.find('#pwForm'));
            if (f.new_password !== f.confirm) { toast('كلمتا المرور غير متطابقتين', 'warning'); return; }
            api('auth.change_password', f).then(function () {
                S.user.must_change = 0;
                $m.find('.close').show();
                $m.modal('hide');
                toast('تم تغيير كلمة المرور');
                if (forced && S.meta.mfa_required && !+S.user.totp_enabled) setTimeout(function () { mfaDialog(true); }, 400);
                else if (forced) boot();
            });
        });
    }
    // التحقق بخطوتين (تطبيق مصادقة على الموبايل زي Google Authenticator أو Microsoft Authenticator)
    function mfaDialog(forced) {
        var on = +S.user.totp_enabled;
        if (on) {
            var body = '<div class="alert alert-success"><i class="fa fa-check-circle"></i> التحقق بخطوتين مفعّل على حسابك.</div>' +
                (S.meta.mfa_required ? '<p class="info-label">التحقق بخطوتين إلزامي لحسابك بسبب صلاحياته، ولا يمكن إلغاؤه.</p>' :
                    '<form id="mfaForm"><p>لإلغائه اكتب كلمة المرور والرمز الحالي من التطبيق:</p><div class="form-group"><label>كلمة المرور</label><input class="form-control" type="password" name="password" dir="ltr" autocomplete="current-password"></div>' +
                    '<div class="form-group"><label>الرمز</label><input class="form-control" name="code" inputmode="numeric" maxlength="8" dir="ltr" autocomplete="one-time-code"></div></form>');
            var $m = modal('<i class="fa fa-mobile"></i> التحقق بخطوتين', body, (S.meta.mfa_required ? '' : '<button class="btn btn-danger btn-action" id="mfaOff"><i class="fa fa-times"></i> إلغاء التحقق بخطوتين</button>') + '<button class="btn btn-default btn-action" data-dismiss="modal">إغلاق</button>');
            $m.find('#mfaOff').on('click', function () {
                api('auth.mfa_disable', formData($m.find('#mfaForm'))).then(function () { S.user.totp_enabled = 0; $m.modal('hide'); toast('أُلغي التحقق بخطوتين'); });
            });
            return;
        }
        api('auth.mfa_setup', {}).then(function (d) {
            var qr = '';
            try { var q = qrcode(0, 'M'); q.addData(d.uri); q.make(); qr = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); } catch (e) { qr = ''; }
            var body = (forced ? '<div class="alert alert-warning">يجب تفعيل التحقق بخطوتين لحسابك قبل المتابعة بسبب صلاحياته.</div>' : '') +
                '<ol class="mfa-steps"><li>ثبّت تطبيق مصادقة على الموبايل (مثل Google Authenticator أو Microsoft Authenticator).</li>' +
                '<li>امسح الرمز التالي من التطبيق، أو اكتب المفتاح يدويًا:</li></ol>' +
                '<div class="mfa-qr">' + qr + '</div><p class="text-center"><code dir="ltr" class="mfa-secret">' + esc(d.secret.replace(/(.{4})/g, '$1 ').trim()) + '</code></p>' +
                '<form id="mfaForm"><div class="form-group"><label>كلمة المرور الحالية</label><input class="form-control" type="password" name="password" dir="ltr" autocomplete="current-password"></div>' +
                '<div class="form-group"><label>الرمز الظاهر في التطبيق الآن</label><input class="form-control" name="code" inputmode="numeric" maxlength="8" dir="ltr" autocomplete="one-time-code"></div></form>';
            var $m = modal('<i class="fa fa-mobile"></i> تفعيل التحقق بخطوتين', body, '<button class="btn btn-success btn-action" id="mfaOn"><i class="fa fa-check"></i> تفعيل</button>' + (forced ? '' : '<button class="btn btn-default btn-action" data-dismiss="modal">إلغاء</button>'));
            if (forced) { $m.data('bs.modal').options.backdrop = 'static'; $m.data('bs.modal').options.keyboard = false; $m.find('.close').hide(); }
            $m.find('#mfaOn').on('click', function () {
                api('auth.mfa_enable', formData($m.find('#mfaForm'))).then(function () {
                    S.user.totp_enabled = 1; $m.find('.close').show(); $m.modal('hide');
                    toast('تم تفعيل التحقق بخطوتين. سيُطلب الرمز عند كل دخول');
                    if (forced) boot();
                });
            });
        });
    }

    function fg(cols, label, input) {
        return '<div class="col-sm-' + cols + ' form-group"><label>' + label + '</label>' + input + '</div>';
    }

    function saveFooter() {
        return '<button class="btn btn-success btn-action" id="btnSave"><i class="fa fa-check"></i> حفظ</button><button class="btn btn-default btn-action" data-dismiss="modal">إلغاء</button>';
    }

    function saveForm($m, action, $form, msg, noRefresh) {
        if (!$form[0].checkValidity()) { $form[0].reportValidity(); return $.Deferred().reject().promise(); }
        var $b = $m.find('#btnSave').prop('disabled', true);
        return api(action, formData($form)).then(function (r) {
            $m.modal('hide');
            toast(msg);
            if (!noRefresh) refresh();
            return r;
        }).always(function () { $b.prop('disabled', false); });
    }

    function refresh() {
        if (current && current.reload) current.reload();
        else if (location.hash === '#dashboard' || !location.hash) views.dashboard();
    }

    // ------------------------------------------------------------ نظام الـ HR
    // الهيكل التنظيمي والتسكين والمرتبات والتأمينات، والتعيين وإخلاء الطرف — نفس الموظفين ونفس العهد
    var HR_PILL = { 'نشط': 'hr-active', 'موقوف': 'hr-left', 'إخلاء طرف': 'hr-leaving', 'ترك العمل': 'hr-left' };
    function hrPill(s) { return '<span class="hr-pill ' + (HR_PILL[s] || 'hr-left') + '">' + esc(s) + '</span>'; }
    function hrNum(n) { return Math.round(+n || 0).toLocaleString('en-US'); }
    function hrDept(id) { return S.hr.depts.filter(function (d) { return d.id === id; })[0]; }
    function hrDeptName(id) { var d = id && hrDept(id); return d ? d.name : 'غير مسكّن'; }
    function hrKids(id) { return S.hr.depts.filter(function (d) { return d.parent_id === id; }); }
    function hrSub(id) { return [id].concat(hrKids(id).reduce(function (a, k) { return a.concat(hrSub(k.id)); }, [])); }
    function hrRoot() { return S.hr.depts.filter(function (d) { return d.parent_id === null; })[0]; }
    function hrEmp(id) { return S.hr.employees.filter(function (e) { return e.id === id; })[0]; }
    // الإدارة ممكن يبقى ليها أكتر من مدير. hrMgr = أولهم (للمدير المباشر في الجداول)
    function hrMgrs(deptId) { return S.hr.employees.filter(function (e) { return e.dept_id === deptId && +e.is_manager; }); }
    function hrMgr(deptId) { return hrMgrs(deptId)[0]; }
    function hrDirect(e) {
        var d = e.dept_id && hrDept(e.dept_id), m = d && !+e.is_manager && hrMgr(d.id);
        if (m && m.id !== e.id) return m;
        while (d && d.parent_id) { d = hrDept(d.parent_id); m = d && hrMgr(d.id); if (m && m.id !== e.id) return m; }
        return null;
    }
    function hrCost(list) {
        return list.reduce(function (a, e) { a.salary += +e.salary || 0; a.social += +e.social || 0; a.health += +e.health || 0; a.total += +e.total || 0; a.annual += +e.annual_total || 0; return a; },
            { salary: 0, social: 0, health: 0, total: 0, annual: 0 });
    }
    function hrChip(i) {
        // الصنف وحالته مكتوبة بين قوسين (من غير ألوان)
        var st = +i.pending_return ? 'مرتجع جاري التوقيع' : i.status;
        return '<a href="#" class="item-chip item-link" data-act="item" data-id="' + (+i.item_id) + '" title="' + esc(i.name) + ' — تفاصيل الأصل"><code dir="ltr">' + esc(i.code) + '</code>' + esc(String(i.name).split(' ').slice(0, 2).join(' ')) + ' <small class="chip-st">(' + esc(st) + ')</small></a>';
    }
    function hrDeptOptions(selected, placeholder, exclude) {
        var out = placeholder !== undefined ? '<option value="">' + esc(placeholder) + '</option>' : '', list = S.hr ? S.hr.depts : (S.lookups.dept_tree || []);
        var kidsOf = function (id) { return list.filter(function (d) { return d.parent_id === id; }); };
        (function walk(nodes, depth) {
            nodes.forEach(function (d) {
                if (exclude && exclude.indexOf(d.id) >= 0) return;
                out += '<option value="' + d.id + '"' + (+selected === d.id ? ' selected' : '') + '>' + (depth ? new Array(depth + 1).join('— ') : '') + esc(d.name) + '</option>';
                walk(kidsOf(d.id), depth + 1);
            });
        })(kidsOf(null), 0);
        return out;
    }
    function hrLoad() { return api('hr.org', null, 'GET').then(function (d) { S.hr = d; return d; }); }
    // أعلى الشجرة هو المؤسسة نفسها (إلا لو المدير شايف إدارته بس)، والضغط عليه بيعرض كل موظفي المؤسسة
    function hrIsOrg(d) { return d && !d.parent_id && !S.hr.scoped; }
    function hrView(draw) {
        var load = function () { return hrLoad().then(function () { if ($.contains(document, $c[0])) draw(); }); };
        var $c = $('#content').html('<div class="empty"><i class="fa fa-spinner fa-spin"></i></div>');
        current = { reload: load };
        return load();
    }

    // ---------- الهيكل التنظيمي
    // تنبيه الحسابات غير المربوطة: المديرون اللي طلبات فريقهم بتقف، والحسابات اللي مش مربوطة بموظف فمش بتقدر تقدّم طلبات
    function hrAlertsHtml() {
        var a = S.hrAlerts;
        if (!a || (!a.managers.length && !a.accounts.length && !(a.depts || []).length)) return '';
        var n = function (x, one, many) { return '<b>' + x + '</b> ' + (x === 1 ? one : many); };
        var noAcc = a.managers.filter(function (m) { return m.issue === 'no_account'; }).length, noPerm = a.managers.length - noAcc;
        return '<div class="alert alert-warning hr-link-alert"><div><i class="fa fa-exclamation-triangle"></i> <b>ما يُوقف الطلبات</b>' +
            (a.stuck ? ' — ' + n(a.stuck, 'طلب متوقف الآن', 'طلبات متوقفة الآن') : '') + '<ul>' +
            ((a.depts || []).length ? '<li>' + n(a.depts.length, 'إدارة فيها موظفون وليس لها مدير', 'إدارات فيها موظفون وليس لها مدير') + '، فتتوقف طلباتهم</li>' : '') +
            (noAcc ? '<li>' + n(noAcc, 'مدير ليس له حساب مستخدم مربوط', 'مديرين ليس لهم حساب مستخدم مربوط') + '، فتتوقف طلبات فريقه عنده</li>' : '') +
            (noPerm ? '<li>' + n(noPerm, 'مدير حسابه بلا صلاحية الموافقة', 'مديرين حساباتهم بلا صلاحية الموافقة') + ' («موافقة / رفض كمدير مباشر» وصفحة «طلبات الفريق»)</li>' : '') +
            (a.accounts.length ? '<li>' + n(a.accounts.length, 'حساب غير مربوط بموظف', 'حسابات غير مربوطة بموظف') + '، فلا يستطيع تقديم طلبات</li>' : '') +
            '</ul></div><button type="button" class="btn btn-warning btn-sm btn-action" id="hrAlertsShow"><i class="fa fa-list"></i> عرض الأسماء</button></div>';
    }
    function hrAlertsDialog() {
        var a = S.hrAlerts, ISSUE = { no_account: 'ليس له حساب مستخدم مربوط', no_perm: 'حسابه بلا صلاحية الموافقة' };
        var body = ((a.depts || []).length ? '<h5><b>إدارات بلا مدير</b></h5><div class="table-scroll"><table class="table table-bordered table-condensed"><thead><tr><th>الإدارة</th><th>عدد من تتوقف طلباتهم</th></tr></thead><tbody>' +
            a.depts.map(function (d) { return '<tr><td>' + esc(d.name) + '</td><td>' + d.count + '</td></tr>'; }).join('') + '</tbody></table></div><p class="info-label small">يُحدَّد مدير الإدارة من «إعدادات الـ HR ← الإدارات والهيكل».</p>' : '') + (a.managers.length ? '<h5><b>المديرون</b></h5><div class="table-scroll"><table class="table table-bordered table-condensed"><thead><tr><th>المدير</th><th>الإدارة</th><th>المشكلة</th></tr></thead><tbody>' +
            a.managers.map(function (m) {
                return '<tr><td><a href="#" data-hr-emp="' + m.id + '">' + esc(m.name) + '</a> <small class="info-label">' + esc(m.code || '') + '</small></td><td>' + esc(m.dept || '') + '</td><td>' + ISSUE[m.issue] + (m.username ? ' <small class="info-label" dir="ltr">(' + esc(m.username) + ')</small>' : '') + '</td></tr>';
            }).join('') + '</tbody></table></div>' : '') +
            (a.accounts.length ? '<h5><b>حسابات غير مربوطة بموظف</b></h5><div class="table-scroll"><table class="table table-bordered table-condensed"><thead><tr><th>الاسم</th><th>اسم الدخول</th></tr></thead><tbody>' +
                a.accounts.map(function (u) { return '<tr><td>' + esc(u.name) + '</td><td dir="ltr">' + esc(u.username) + '</td></tr>'; }).join('') + '</tbody></table></div>' : '') +
            '<p class="info-label small">الربط من صفحة «المستخدمين» (ربط الحساب بموظف وصلاحياته)، أو من كارت الموظف بزر «إنشاء حساب دخول».</p>';
        var $m = modal('<i class="fa fa-exclamation-triangle"></i> ما يُوقف الطلبات', body, '<button class="btn btn-default btn-action" data-dismiss="modal">إغلاق</button>', 'modal-lg');
        $m.on('click', '[data-hr-emp]', function (e) { e.preventDefault(); $m.modal('hide'); hrEmpCard(+$(this).data('hr-emp')); });
    }
    views.hrorg = function () {
        S.hrAlerts = null;
        hrView(drawHrOrg);
        if (has('hr_link_alerts')) api('hr.link_alerts', null, 'GET', true).then(function (a) { S.hrAlerts = a; if (location.hash === '#hrorg') { $('.hr-link-alert').remove(); $('#content .page-head').first().after(hrAlertsHtml()); } });
        $('#content').on('click', '#hrAlertsShow', hrAlertsDialog);
        $('#content').on('click', '[data-hr-dept]', function () { S.hrSel = +$(this).data('hr-dept'); drawHrOrg(); })
            .on('click', '[data-hr-show]', function () { S.hrShow = $(this).data('hr-show'); drawHrOrg(); })
            .on('click', '[data-hr-export]', function () { downloadExport('hr', { dept: S.hrSel, status: S.hrShow || 'active' }); })
            .on('click', '[data-hr-emp]', function (e) { e.preventDefault(); e.stopPropagation(); hrEmpCard(+$(this).data('hr-emp')); })
            .on('click', '[data-hire-pos]', function (e) { e.preventDefault(); hireOnPosition(+$(this).data('hire-pos')); })
            .on('click', '[data-hr-toggle]', function () {
                var id = +$(this).data('hr-toggle'), on = hrStaffOpen(id);
                S.hrOpen = S.hrOpen || {};
                if (S.hrOpenAll) { S.hrOpenAll = false; S.hr.depts.forEach(function (x) { S.hrOpen[x.id] = true; }); }
                S.hrOpen[id] = !on; drawHrOrg();
            })
            .on('click', '[data-hr-openall]', function () { S.hrOpenAll = !S.hrOpenAll; S.hrOpen = {}; drawHrOrg(); });
    };
    // التعيين على وظيفة جاري التعيين عليها: معالج التعيين بالإدارة والمسمى من الوظيفة
    function hireOnPosition(id) {
        var p = (S.hr.positions || []).filter(function (x) { return x.id === id; })[0]; if (!p) return;
        S.hireDraft = { step: 0, d: { name: '', national_id: '', phone: '', code: '', position_id: p.id, dept_id: p.dept_id, title: p.title, salary: '', hire_date: S.meta.today } };
        location.hash = 'hrhire';
    }
    // لون الإدارة في الشجرة: اللي اتحدد لها، أو لون الإدارة اللي فوقها، أو لون تلقائي للإدارات الرئيسية (اللي تحت أعلى الشجرة)
    function hrColor(d) {
        if (!d || !d.parent_id) return d && d.color || null;
        if (d.color) return d.color;
        var p = hrDept(d.parent_id);
        if (p && !p.parent_id) { var pal = S.hr.colors || [], i = hrKids(p.id).map(function (x) { return x.id; }).indexOf(d.id); return pal.length ? pal[i % pal.length] : null; }
        return hrColor(p);
    }
    function hrTint(hex, k) {
        var n = parseInt(String(hex).slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255, f = function (c) { return Math.round(c + (255 - c) * k); };
        return 'rgb(' + f(r) + ',' + f(g) + ',' + f(b) + ')';
    }
    function hrColorStyle(c) { return c ? ' style="--dc:' + c + ';--dl:' + hrTint(c, 0.9) + '"' : ''; }
    // الشجرة: الإدارة في مربع، وتحتها مديرها في مربع لوحده، وتحت المدير موظفين الإدارة والأقسام اللي تحتها
    function hrNode(d) {
        if (hrIsOrg(d)) return '<button type="button" class="org-node root org-top' + (S.hrSel === d.id ? ' sel' : '') + '" data-hr-dept="' + d.id + '" title="كل موظفي المؤسسة">' +
            '<span class="dn"><i class="fa fa-university"></i> ' + esc(S.meta.org_name || d.name) + '</span></button>';
        var c = hrColor(d);
        var on = S.hrSel === d.id;
        return '<button type="button" class="org-node' + (d.parent_id ? '' : ' root') + (c ? ' colored' : '') + (on ? ' sel' : '') + '" data-hr-dept="' + d.id + '"' + hrColorStyle(c) + ' title="' + (on ? 'معروض في الجدول' : 'اضغط لعرض موظفي ' + esc(d.name)) + '">' +
            '<span class="dn"><i class="fa fa-building-o"></i> ' + esc(d.name) + '</span><span class="nf"><i class="fa ' + (on ? 'fa-check-circle' : 'fa-filter') + '"></i></span></button>';
    }
    function hrPersonNode(m, c, tg) {
        if (!m) return '<div class="org-person empty"><i class="fa fa-user-o"></i> ليس لها مدير بعد</div>';
        // وظيفة مدير لسه مالهاش موظف
        if (m.vacancy) return '<a href="#" class="org-person vacancy' + (c ? ' colored' : '') + '"' + (has('hr_hire') ? ' data-hire-pos="' + m.id + '"' : '') + hrColorStyle(c) + '><span class="op-av"><i class="fa fa-user-plus"></i></span><span class="op-txt"><b>' + esc(m.title) + '</b><small class="op-vac">جاري التعيين</small></span></a>';
        var inner = '<span class="op-av">' + esc(m.name.trim().charAt(0)) + '</span><span class="op-txt"><b>' + esc(m.name) + '</b><small>' + esc(m.title || 'مدير الإدارة') + '</small></span>';
        // تحت المدير موظفين: الضغط عليه بيفتح ويقفل موظفينه، وملفه من الأيقونة الصغيرة
        if (tg) return '<div class="org-person has-staff' + (c ? ' colored' : '') + (hrStaffOpen(tg) ? ' open' : '') + '" data-hr-toggle="' + tg + '"' + hrColorStyle(c) + ' title="' + (hrStaffOpen(tg) ? 'إخفاء الموظفين' : 'عرض الموظفين') + '">' + inner +
            '<a href="#" class="op-card" data-hr-emp="' + m.id + '" title="ملف الموظف"><i class="fa fa-id-card-o"></i></a></div>';
        return '<a href="#" class="org-person' + (c ? ' colored' : '') + '" data-hr-emp="' + m.id + '"' + hrColorStyle(c) + '>' + inner + '</a>';
    }
    function hrStaffOpen(id) { return !!(S.hrOpenAll || (S.hrOpen || {})[id]); }
    // ترتيب الموظفين: كل تيم ليدر وتحته فريقه، وبعدهم الباقي
    function hrStaffOrder(list) {
        var ids = list.map(function (e) { return e.id; }), leads = list.filter(function (e) { return +e.is_team_lead; }), out = [];
        leads.forEach(function (l) {
            out.push({ e: l, lead: true });
            list.forEach(function (e) { if (e.team_lead_id === l.id && !+e.is_team_lead) out.push({ e: e, team: true }); });
        });
        list.forEach(function (e) { if (!+e.is_team_lead && !(e.team_lead_id && ids.indexOf(e.team_lead_id) >= 0 && hrEmp(e.team_lead_id) && +hrEmp(e.team_lead_id).is_team_lead)) out.push({ e: e }); });
        return out;
    }
    function hrStaffNode(list, c, vac, tg) {
        vac = vac || [];
        var lbl = list.length ? 'الموظفون (' + list.length + ')' : 'جاري التعيين (' + vac.length + ')';
        // الموظفين مقفولين لحد ما تضغط على المدير أو على الزرار، علشان الشجرة ماتتزحمش
        if (!hrStaffOpen(tg)) return '<button type="button" class="org-staff-toggle' + (c ? ' colored' : '') + '" data-hr-toggle="' + tg + '"' + hrColorStyle(c) + ' title="عرض الموظفين"><i class="fa fa-users"></i> ' + lbl + ' <i class="fa fa-chevron-down"></i></button>';
        return '<div class="org-staff' + (c ? ' colored' : '') + '"' + hrColorStyle(c) + '><div class="os-head" data-hr-toggle="' + tg + '" title="إخفاء الموظفين"><i class="fa fa-users"></i> ' + lbl + ' <i class="fa fa-chevron-up os-x"></i></div>' + hrStaffOrder(list).map(function (x) {
            var e = x.e;
            return '<a href="#" data-hr-emp="' + e.id + '"' + (x.lead ? ' class="os-lead"' : x.team ? ' class="os-team"' : '') + '><span>' + (x.lead ? '<i class="fa fa-star"></i> ' : '') + esc(e.name) + '</span><small>' + (x.lead ? 'تيم ليدر' + (e.title ? ' · ' : '') : '') + esc(e.title || '') + '</small></a>';
        }).join('') +
            // الوظائف اللي لسه مالهاش موظف
            vac.map(function (p) { return '<a href="#" class="os-vac"' + (has('hr_hire') ? ' data-hire-pos="' + p.id + '"' : '') + '><span>' + esc(p.title) + '</span><small>جاري التعيين</small></a>'; }).join('') + '</div>';
    }
    function hrVacancies(deptId, mgr) { return (S.hr.positions || []).filter(function (p) { return p.dept_id === deptId && !!+p.is_manager === !!mgr; }).map(function (p) { return $.extend({ vacancy: true }, p); }); }
    function hrBranch(d) {
        // الفلتر: الإدارة المختارة وما تحتها بيبقوا واضحين، والباقي باهت (الطريق لفوق بيفضل واضح)
        var sel = hrSub(S.hrSel), up = [], x = hrDept(S.hrSel);
        while (x) { up.push(x.id); x = x.parent_id ? hrDept(x.parent_id) : null; }
        var cls = S.hrSel === hrRoot().id || sel.indexOf(d.id) >= 0 ? '' : (up.indexOf(d.id) >= 0 ? ' class="on-path"' : ' class="dim"');
        var subs = hrKids(d.id).slice().reverse(); // الشجرة متبنية LTR، فبنعكس علشان أول إدارة تبقى على اليمين
        var ms = hrMgrs(d.id).concat(hrVacancies(d.id, true)), mids = ms.filter(function (x) { return !x.vacancy; }).map(function (x) { return x.id; }), m = ms[0], vac = hrVacancies(d.id, false);
        var staff = S.hr.employees.filter(function (e) { return e.dept_id === d.id && mids.indexOf(e.id) < 0; });
        var dc = hrColor(d), under = subs.map(hrBranch).concat(staff.length || vac.length ? ['<li>' + hrStaffNode(staff, dc, vac, d.id) + '</li>'] : []); // الموظفين على اليمين وبعدهم الأقسام
        // عدد الموظفين اللي تحت المدير (في الإدارة وكل الأقسام اللي تحتها) مكتوب على الخط النازل منه
        var ids = hrSub(d.id), n = S.hr.employees.filter(function (e) { return ids.indexOf(e.dept_id) >= 0 && mids.indexOf(e.id) < 0; }).length;
        var vn = (S.hr.positions || []).filter(function (x) { return ids.indexOf(x.dept_id) >= 0 && !+x.is_manager; }).length;
        var below = under.length ? '<ul class="has-count"><span class="org-count">' + (n || !vn ? n + ' موظف' : vn + ' جاري التعيين') + '</span>' + under.join('') + '</ul>' : '';
        // أكتر من مدير: الخط النازل من الإدارة عليه عدد المديرين، والمديرين جنب بعض، وتحتهم موظفين الإدارة
        if (ms.length > 1) return '<li' + cls + '>' + hrNode(d) + '<ul class="has-count"><span class="org-count">' + ms.length + ' مديرين</span><li><div class="org-mgrs">' +
            ms.slice().reverse().map(function (x) { return hrPersonNode(x, dc, staff.length || vac.length ? d.id : 0); }).join('') + '</div>' + below + '</li></ul></li>';
        return '<li' + cls + '>' + hrNode(d) + '<ul><li>' + hrPersonNode(m, dc, staff.length || vac.length ? d.id : 0) + below + '</li></ul></li>';
    }
    function drawHrOrg() {
        var placed = S.hr.employees.filter(function (e) { return e.dept_id; }), sal = has('hr_salary');
        if (!S.hrSel || !hrDept(S.hrSel)) S.hrSel = hrRoot().id;
        var k = function (n, l) { return '<a class="hr-mini-stat" href="#hrorg"><span class="num">' + n + '</span> <span class="lbl">' + l + '</span></a>'; };
        var html = '<div class="page-head"><h3><i class="fa fa-sitemap"></i> الهيكل التنظيمي</h3></div>' + hrAlertsHtml() +
            '<div class="box org-box"><div class="org-bar">' +
            '<span class="ob-cur">' + (S.hrSel === hrRoot().id ? '<span class="ob-chip all"><i class="fa fa-users"></i> معروض: ' + (hrIsOrg(hrRoot()) ? 'كل موظفي المؤسسة' : esc(hrRoot().name)) + '</span>'
                : '<span class="ob-chip"><i class="fa fa-filter"></i> معروض: ' + esc(hrDept(S.hrSel).name) + ' وما تحتها</span> <button type="button" class="btn btn-default btn-xs btn-action" data-hr-dept="' + hrRoot().id + '"><i class="fa fa-times"></i> عرض الكل</button>') + '</span>' +
                '<button type="button" class="btn btn-default btn-xs btn-action ob-open" data-hr-openall="1"><i class="fa ' + (S.hrOpenAll ? 'fa-compress' : 'fa-expand') + '"></i> ' + (S.hrOpenAll ? 'إخفاء الموظفين من الشجرة' : 'إظهار كل الموظفين في الشجرة') + '</button></div>' +
            // على يمين الشجرة: عدد الموظفين والإدارات، صغيرين
            '<div class="org-body"><div class="hr-mini">' + k(placed.length, 'الموظفين') + k(S.hr.depts.length, 'إدارة وقسم') + '</div>' +
            '<div class="org-scroll"><div class="org-tree"><ul>' + hrBranch(hrRoot()) + '</ul></div></div></div></div>';
        // موظفين الإدارة المختارة (وكل الأقسام اللي تحتها)
        // نشط / غير نشط / الكل
        var show = S.hrShow || 'active', src = show === 'inactive' ? S.hr.former : show === 'all' ? S.hr.employees.concat(S.hr.former) : S.hr.employees;
        var d = hrDept(S.hrSel), ids = hrSub(d.id), cols = sal ? 12 : 7;
        var rows = ids.map(function (id) {
            var list = src.filter(function (e) { return e.dept_id === id; });
            if (!list.length) return '';
            var dd = hrDept(id), dc = hrColor(dd), cs = hrColorStyle(dc), cc = dc ? ' hr-colored' : '';
            // عنوان الإدارة بنفس لون الشجرة (إلا موظفي المؤسسة مباشرة لما تكون هي المعروضة)
            return (id !== d.id || dd.parent_id ? '<tr class="hr-sub' + cc + '"' + cs + '><td colspan="' + cols + '"><i class="fa fa-building-o"></i> ' + esc(dd.name) + ' <small>(' + list.length + ')</small></td></tr>' : '') + list.map(function (e) {
                var dm = hrDirect(e);
                return '<tr class="' + (+e.active ? (+e.is_manager ? 'hr-mgr' : '') : 'row-returned') + cc + '"' + cs + '><td><a href="#" data-hr-emp="' + e.id + '"><b>' + esc(e.name) + '</b></a>' + (+e.is_manager ? ' <small class="info-label">(مدير)</small>' : '') + (+e.is_team_lead ? ' <small class="info-label"><i class="fa fa-star text-warning"></i> تيم ليدر</small>' : '') +
                    (e.team_lead_id && hrEmp(e.team_lead_id) && !+e.is_team_lead ? '<br><small class="info-label">التيم ليدر: ' + esc(hrEmp(e.team_lead_id).name) + '</small>' : '') + '</td><td>' + esc(e.title || '-') + '</td><td>' + (dm ? esc(dm.name) : '-') + '</td>' +
                    (sal ? '<td>' + money(e.salary) + '</td><td><b>' + hrNum(e.social + e.health) + '</b><br><small class="info-label">اجتماعي ' + hrNum(e.social) + (e.social_custom ? '*' : '') + ' · صحي ' + hrNum(e.health) + (e.health_custom ? '*' : '') + '</small></td>' +
                        '<td><b>' + hrNum(e.total) + '</b> ج.م</td>' : '') +
                    '<td>' + dt(e.hire_date || '') + '</td><td>' + contractPill(e.contract) + '</td><td>' + hrPill(+e.active ? e.hr_status : (e.hr_status === 'ترك العمل' ? 'ترك العمل' : 'موقوف')) +
                    ((e.offboard || {}).cert_no ? '<br><small class="info-label">' + esc(e.offboard.reason || '') + ' — <span dir="ltr">' + esc(e.offboard.cert_no) + '</span></small>' : '') + '</td><td><div class="items-chips">' + (e.items.length ? e.items.map(hrChip).join('') : '<span class="info-label">لا توجد عهدة</span>') + '</div></td></tr>';
            }).join('');
        }).join('');
        // الموظفين اللي لسه ماتسكنوش بيظهروا تحت أعلى الشجرة
        var people = src.filter(function (e) { return ids.indexOf(e.dept_id) >= 0; }), t = hrCost(people);
        var showBtn = function (v, txt, cls) { return '<button type="button" class="btn btn-sm btn-' + (show === v ? cls : 'default') + '" data-hr-show="' + v + '">' + txt + '</button>'; };
        html += '<div class="box box-table"><div class="table-toolbar"><span class="records"><b>' + esc(hrIsOrg(d) ? 'كل موظفي المؤسسة' : d.name) + '</b> — ' + people.length + ' موظف ' +
            '<span class="btn-group hr-show">' + showBtn('active', 'نشط', 'success') + showBtn('inactive', 'غير نشط', 'danger') + showBtn('all', 'الكل', 'primary') + '</span></span><span class="toolbar-extra">' +
            (has('hr_export') ? '<button type="button" class="btn btn-success btn-sm btn-action" data-hr-export="1"><i class="fa fa-file-excel-o"></i> Excel</button> ' : '') +
            (has('hr_hire') && canView('hrhire') ? '<a class="btn btn-success btn-sm btn-action" href="#hrhire" data-hr-hire-dept="' + d.id + '"><i class="fa fa-user-plus"></i> ' + (hrIsOrg(d) ? 'تعيين موظف' : 'تعيين في هذه الإدارة') + '</a> ' : '') +
            (has('hr_position') && canView('hrpositions') ? '<a class="btn btn-primary btn-sm btn-action" href="#hrpositions"><i class="fa fa-plus-square-o"></i> إضافة وظيفة</a>' : '') + '</span></div>' +
            '<div class="table-scroll"><table class="table table-bordered data-table"><thead><tr><th>الموظف</th><th>المسمى الوظيفي</th><th>المدير المباشر</th>' + (sal ? '<th>المرتب</th><th>التأمينات</th><th>التكلفة الشهرية</th>' : '') +
            '<th>تاريخ التعيين</th><th>العقد</th><th>الحالة</th><th>العهدة</th></tr></thead><tbody>' + (rows || '<tr><td colspan="' + cols + '" class="empty">' + (show === 'inactive' ? 'لا يوجد موظفون غير نشطين في هذه الإدارة' : 'لا يوجد موظفون في هذه الإدارة بعد') + '</td></tr>') + '</tbody>' +
            (sal && people.length && show === 'active' ? '<tfoot><tr><th colspan="3">الإجمالي</th><th>' + hrNum(t.salary) + '</th><th>' + hrNum(t.social + t.health) + '</th><th>' + hrNum(t.total) + ' ج.م</th><th colspan="4"></th></tr></tfoot>' : '') + '</table></div>' +
            '<div class="hr-legend">' +
            (sal ? '<span class="info-label">التأمين بنسبة ' + S.hr.rates.social + '% اجتماعي و' + S.hr.rates.health + '% صحي من المرتب (* = مبلغ متحدد للموظف). التكلفة الشهرية = المرتب + التأمينات.</span>' : '') + '</div></div>';
        $('#content').html(html);
        if (S.hrOpenAfter) { var id = S.hrOpenAfter; S.hrOpenAfter = null; if (hrEmp(id)) hrEmpCard(id); }
    }
    $(document).on('click', '[data-hr-hire-dept]', function () { S.hireDraft = null; S.hireDept = +$(this).data('hr-hire-dept'); });
    $(document).on('click', '[data-hr-leave-emp]', function () { S.hrLeavePick = +$(this).data('hr-leave-emp'); $('#modal').modal('hide'); });

    // ---------- كارت الموظف في الـ HR
    function hrItemLine(i) {
        var link = function (hid, txt) { return has('pg_assets') && hid ? ' <a href="#" data-act="handover" data-id="' + hid + '">' + txt + '</a>' : ''; };
        var note = +i.pending_return ? 'مرتجع، سيصبح «' + esc(i.return_status) + '» بعد رفع إقرار المرتجع' + link(i.in_handover_id, 'فتح سند المرتجع')
            : i.status === ST.sign ? 'بانتظار رفع إقرار الاستلام الموقّع' + link(i.out_handover_id, 'فتح سند التسليم')
            : i.status === ST.maint ? 'مع الـ IT في الصيانة' : link(i.out_handover_id, 'سند التسليم');
        return '<div class="hr-item"><div>' + typeBadge(i) + ' ' + itemLink(i.item_id, '<b>' + esc(i.name) + '</b> <code dir="ltr">' + esc(i.code) + '</code>') + '</div><div>' + statusLabel(i.status) + ' <small class="info-label">' + note + '</small></div></div>';
    }
    // ---------- بروفايل الموظف: البيانات، العقود، الأوراق، العهدة، السجل
    function hrFileUrl(kind, id) { return 'api.php?action=hr.file&kind=' + kind + '&id=' + id; }
    // العقد: تاريخ الانتهاء دائمًا، وتحته المتبقي (أو منذ متى انتهى) بلون حسب القرب
    function contractPill(c) {
        if (!c || c.state === 'none') return '<span class="label label-default">لا يوجد عقد</span>';
        if (c.state === 'open') return '<span class="label label-info">غير محدد المدة</span>';
        var d = Math.abs(+c.days_left), left = d < 60 ? (d === 1 ? 'يوم' : d === 2 ? 'يومين' : d + (d <= 10 ? ' أيام' : ' يوم')) : lifeText(Math.floor(d / 30.44));
        var cls = c.state === 'expired' ? 'danger' : c.state === 'soon' ? 'warning' : 'success';
        var rest = c.state === 'expired' ? '<i class="fa fa-exclamation-circle"></i> انتهى منذ ' + left : (+c.days_left === 0 ? 'ينتهي اليوم' : 'المتبقي ' + left);
        return '<span class="ct-cell"><span class="ct-end">' + (c.state === 'expired' ? 'انتهى في' : 'ينتهي في') + ' <bdi>' + esc(c.end_date) + '</bdi></span><span class="label label-' + cls + '">' + rest + '</span></span>';
    }
    function tenureText(t) { if (!t) return '-'; var m = t.years * 12 + t.months; return m ? lifeText(m) : (t.days ? t.days + ' يوم' : 'من اليوم'); }
    function monthsBetween(a, b) { return Math.round((Date.parse(b) - Date.parse(a)) / 864e5 / 30.44); }
    function addDays(ds, n) { var d = new Date(Date.parse(ds) + n * 864e5); return d.toISOString().slice(0, 10); }
    function addYears(ds, n) { var a = ds.split('-'), d = new Date(Date.UTC(+a[0] + n, +a[1] - 1, +a[2] - 1)); return d.toISOString().slice(0, 10); }

    function hrEmpCard(id) {
        if (S.hrProfileId !== id) S.hrProfileTab = 'info';
        S.hrProfileId = id;
        $('#modal').modal('hide');
        if (location.hash === '#hrprofile') route(); else location.hash = 'hrprofile';
    }

    views.hrprofile = function () {
        if (!S.hrProfileId) { location.hash = 'hrorg'; return; }
        var $c = $('#content').html('<div class="empty"><i class="fa fa-spinner fa-spin"></i></div>');
        var load = function () {
            return $.when(S.hr ? $.when() : hrLoad(), api('hr.profile', { id: S.hrProfileId }, 'GET'), has('hr_place') ? api('hr.user_options', null, 'GET') : $.when([]))
                .then(function (a, p, users) { S.hrProfile = p; S.hrUsers = users; if ($.contains(document, $c[0])) drawProfile(); });
        };
        current = { reload: function () { return hrLoad().then(load); } };
        load();
        $c.on('click', '[data-ptab]', function () { S.hrProfileTab = $(this).data('ptab'); drawProfile(); })
            .on('click', '#linkUser', function () {
                api('hr.link_user', { employee_id: S.hrProfileId, user_id: $('#linkUserSel').val() }).then(function () { toast('رُبط الحساب بالموظف'); current.reload(); });
            }).on('click', '#unlinkUser', function () {
                confirmBox('فك ربط حساب الدخول من هذا الموظف؟ لن تعمل «عهدتي» للحساب حتى يُربط مرة أخرى.').then(function () {
                    api('hr.link_user', { employee_id: S.hrProfileId, user_id: 0 }).then(function () { toast('أُلغي الربط'); current.reload(); });
                });
            }).on('click', '[data-dur]', function () {
                var y = $(this).data('dur'), s = $('#ctStart').val();
                $('#ctEnd').val(y && s ? addYears(s, +y) : '').prop('disabled', !y);
                $('#ctOpen').prop('checked', !y);
            }).on('change', '#ctOpen', function () { $('#ctEnd').prop('disabled', this.checked).val(this.checked ? '' : $('#ctEnd').val()); })
            .on('click', '#ctSave', function () {
                var fd = new FormData(), f = $('#ctFile')[0].files[0], $b = $(this);
                if (!f) { toast('ارفع العقد الموقّع (PDF أو صورة)', 'warning'); return; }
                fd.append('employee_id', S.hrProfileId); fd.append('start_date', $('#ctStart').val()); fd.append('end_date', $('#ctOpen').prop('checked') ? '' : $('#ctEnd').val());
                fd.append('notes', $('#ctNotes').val()); fd.append('file', f);
                $b.prop('disabled', true);
                api('hr.contract_save', fd).then(function () { toast('حُفظ العقد'); current.reload(); }).always(function () { $b.prop('disabled', false); });
            }).on('click', '[data-ct-del]', function () {
                var id = $(this).data('ct-del');
                confirmBox('حذف آخر عقد؟ (إذا رُفع بالخطأ)').then(function () { api('hr.contract_delete', { id: id }).then(function () { toast('حُذف العقد'); current.reload(); }); });
            }).on('click', '#docSave', function () {
                var fd = new FormData(), f = $('#docFile')[0].files[0], $b = $(this);
                if (!f) { toast('اختر ملف المستند', 'warning'); return; }
                fd.append('employee_id', S.hrProfileId); fd.append('kind', $('#docKind').val()); fd.append('title', $('#docTitle').val()); fd.append('expires_on', $('#docExp').val()); fd.append('file', f);
                $b.prop('disabled', true);
                api('hr.doc_upload', fd).then(function () { toast('حُفظ المستند'); current.reload(); }).always(function () { $b.prop('disabled', false); });
            }).on('click', '[data-doc-del]', function () {
                var id = $(this).data('doc-del');
                confirmBox('حذف المستند ده؟').then(function () { api('hr.doc_delete', { id: id }).then(function () { toast('حُذف المستند'); current.reload(); }); });
            }).on('click', '[data-doc-kind]', function () { S.hrProfileTab = 'docs'; S.hrDocKind = $(this).data('doc-kind'); drawProfile(); $('#docFile').focus(); });
    };

    function drawProfile() {
        var P = S.hrProfile, e = P.employee, c = e.contract, docs = e.docs || [], tab = S.hrProfileTab || 'info', dm = e.dept_id && S.hr && hrDirect(e);
        var haveKinds = docs.map(function (d) { return d.kind; }), missing = P.required_docs.filter(function (k) { return haveKinds.indexOf(k) < 0; });
        var tile = function (num, lbl, extra) { return '<div class="vs-kpi"><span class="num">' + num + '</span><span class="lbl">' + lbl + '</span>' + (extra || '') + '</div>'; };
        var html = '<div class="page-head"><h3><i class="fa fa-id-card-o"></i> ملف الموظف</h3><div class="page-actions"><a class="btn btn-default btn-action" href="#hrorg"><i class="fa fa-arrow-right"></i> الهيكل التنظيمي</a> ' +
            (has('hr_place') ? '<button class="btn btn-primary btn-action" data-act="employee-edit" data-id="' + e.id + '"><i class="fa fa-pencil"></i> تعديل البيانات</button> ' : '') +
            (has('hr_leave') && e.hr_status === 'نشط' && +e.active ? '<a class="btn btn-warning btn-action" href="#hrleave" data-hr-leave-emp="' + e.id + '"><i class="fa fa-user-times"></i> إنهاء الخدمة</a> ' : '') +
            (has('hr_place') && !(e.custody_history || []).length ? '<button class="btn btn-danger btn-action" data-act="employee-delete" data-id="' + e.id + '" title="حذف موظف أُضيف بالخطأ"><i class="fa fa-trash"></i></button>' : '') + '</div></div>' +
            '<div class="box profile-head"><div class="ph-main"><div class="ph-avatar">' + esc(e.name.trim().charAt(0)) + '</div><div><h2>' + esc(e.name) + ' ' + hrPill(e.hr_status) + '</h2>' +
            '<div class="ph-acc">' + (e.account ? '<i class="fa fa-user-circle"></i> حساب الدخول: <b dir="ltr">' + esc(e.account.username) + '</b>' + (+e.account.active ? '' : ' <span class="label label-default">موقوف</span>') : '<i class="fa fa-user-o"></i> <span class="info-label">غير مرتبط بحساب مستخدم</span>') + '</div></div></div>' +
            '<div class="vs-kpi-grid ph-tiles">' + tile(esc(tenureText(e.tenure)), 'مدة الخدمة' + (e.hire_date ? ' (من <bdi>' + esc(e.hire_date) + '</bdi>)' : '')) +
            tile(contractPill(c), 'العقد الحالي' + (c.start_date ? ' (من <bdi>' + esc(c.start_date) + '</bdi>)' : '')) +
            tile(c.count ? c.renewals : '-', c.count ? 'مرات تجديد العقد (' + c.count + ' عقد)' : 'لا توجد عقود بعد') +
            tile(e.items.length, 'عهدة معه') + (e.docs ? tile((P.required_docs.length - missing.length) + ' / ' + P.required_docs.length, 'الأوراق الأساسية') : '') + '</div></div>';
        var tabs = [['info', 'البيانات', 'fa-user'], ['contracts', 'العقود', 'fa-file-text-o'], ['docs', 'الأوراق والمستندات', 'fa-folder-open-o'], ['custody', 'العهدة', 'fa-briefcase'], ['log', 'السجل', 'fa-history']]; // التقييم متوقف حاليًا، والحوافز بس لو المرتبات مفعّلة
        html += '<div class="box"><div class="hr-tabs">' + tabs.map(function (t) {
            var badge = t[0] === 'contracts' && (c.state === 'soon' || c.state === 'expired') ? ' <span class="badge">!</span>' : t[0] === 'docs' && e.docs && missing.length ? ' <span class="badge">' + missing.length + '</span>' : '';
            return '<button type="button" class="btn btn-' + (t[0] === tab ? 'primary' : 'default') + ' btn-action" data-ptab="' + t[0] + '"><i class="fa ' + t[2] + '"></i> ' + t[1] + badge + '</button>';
        }).join(' ') + '</div>';
        var noDocs = '<div class="alert alert-warning">تتطلب العقود والأوراق صلاحية «ملف الموظف: العقود والأوراق».</div>';
        if (tab === 'info') {
            html += '<div class="emp-info">' + [['الكود', e.code], ['الرقم القومي', e.national_id], ['الموبايل', e.phone], ['البريد', e.email], ['الإدارة', hrDeptName(e.dept_id)], ['المسمى الوظيفي', e.title],
                ['المدير المباشر', dm ? dm.name : '-'], ['تاريخ التعيين', e.hire_date]].map(function (x) { return '<span><span class="info-label">' + x[0] + ':</span> ' + esc(x[1] || '-') + '</span>'; }).join('') + '</div>';
            if (has('hr_salary') && e.dept_id) html += '<div class="vs-group-label">المرتب والتكلفة</div><div class="vs-kpi-grid hr-kpis">' + [['المرتب', e.salary], ['تأمين اجتماعي', e.social], ['تأمين صحي', e.health], 
                ['التكلفة الشهرية', e.total], ['التكلفة السنوية', e.annual_total]].map(function (x) { return tile(hrNum(x[1]), x[0] + ' (ج.م)'); }).join('') + '</div>';
            html += '<div class="vs-group-label"><i class="fa fa-user-circle"></i> حساب الدخول على النظام</div>';
            if (e.account) html += '<p>الموظف مرتبط بالحساب <b dir="ltr">' + esc(e.account.username) + '</b> (' + esc(e.account.name) + '). من خلال هذا الحساب يدخل إلى «عهدتي» ليطّلع على عهدته ويطلب الصيانة.' +
                (has('hr_place') ? ' <button class="btn btn-default btn-xs btn-action" id="unlinkUser"><i class="fa fa-chain-broken"></i> فك الربط</button>' : '') + '</p>';
            else if (has('hr_place')) html += '<div class="form-inline hr-link"><select class="form-control" id="linkUserSel">' + ((S.hrUsers || []).length ? S.hrUsers.map(function (u) { return '<option value="' + u.id + '">' + esc(u.name) + ' (' + esc(u.username) + ')</option>'; }).join('') : '<option value="">لا توجد حسابات غير مرتبطة</option>') + '</select> ' +
                '<button class="btn btn-primary btn-action" id="linkUser"' + ((S.hrUsers || []).length ? '' : ' disabled') + '><i class="fa fa-link"></i> اربط الموظف بهذا الحساب</button>' +
                '<p class="info-label small">تُنشأ الحسابات من «المستخدمين والصلاحيات»، وهنا تُربط بيانات الموظف بحسابه.</p></div>';
            else html += '<p class="info-label">غير مرتبط بحساب.</p>';
        }
        if (tab === 'contracts') {
            if (!e.contracts) html += noDocs;
            else {
                var last = e.contracts[e.contracts.length - 1], nextStart = last && last.end_date ? addDays(last.end_date, 1) : (e.hire_date || S.meta.today);
                html += (c.state === 'soon' || c.state === 'expired' ? '<div class="alert alert-' + (c.state === 'expired' ? 'danger' : 'warning') + '"><i class="fa fa-bell"></i> العقد الحالي ' + (c.state === 'expired' ? 'انتهى في' : 'سينتهي في') + ' <b><bdi>' + esc(c.end_date) + '</bdi></b>. عند التجديد، ارفع عقد التجديد الموقّع من الأسفل.</div>' : '') +
                    '<div class="row"><div class="col-md-5"><div class="vs-group-label">' + (e.contracts.length ? 'تجديد العقد (عقد جديد موقّع)' : 'رفع عقد العمل الموقّع') + '</div><div class="row">' +
                    fg(6, 'بداية العقد', '<input class="form-control" type="date" id="ctStart" value="' + esc(nextStart) + '">') + fg(6, 'نهاية العقد', '<input class="form-control" type="date" id="ctEnd" value="' + esc(addYears(nextStart, 1)) + '">') + '</div>' +
                    '<div class="ct-dur"><span class="info-label">المدة:</span> <button type="button" class="btn btn-default btn-xs" data-dur="1">سنة</button> <button type="button" class="btn btn-default btn-xs" data-dur="2">سنتين</button> <button type="button" class="btn btn-default btn-xs" data-dur="3">3 سنين</button> ' +
                    '<label class="checkbox-inline"><input type="checkbox" id="ctOpen"> غير محدد المدة</label></div>' +
                    '<div class="form-group"><label>العقد الموقّع (PDF أو صورة) *</label><input class="form-control" type="file" id="ctFile" accept="application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png"></div>' +
                    '<div class="form-group"><label>ملاحظات</label><input class="form-control" id="ctNotes" placeholder="مثال: تجديد بنفس الشروط"></div>' +
                    (has('hr_docs') ? '<button class="btn btn-success btn-action" id="ctSave"><i class="fa fa-upload"></i> حفظ العقد</button>' : '') + '</div>' +
                    '<div class="col-md-7"><div class="vs-group-label">تاريخ العقود (' + e.contracts.length + ' عقد، ' + Math.max(0, e.contracts.length - 1) + ' تجديد)</div>' +
                    (e.contracts.length ? '<div class="table-scroll"><table class="table table-bordered table-condensed"><thead><tr><th>#</th><th>النوع</th><th>المدة</th><th>العقد</th><th></th></tr></thead><tbody>' +
                        e.contracts.slice().reverse().map(function (x, i) {
                            var cur = x.id === c.current_id;
                            return '<tr class="' + (cur ? 'success' : '') + '"><td>' + (e.contracts.length - i) + '</td><td>' + esc(x.kind) + (cur ? ' <span class="label label-primary">الحالي</span>' : '') + '</td>' +
                                // المدة: من — إلى في سطر، وطولها تحتهما
                                '<td><span class="nowrap">' + (x.end_date ? '<bdi>' + esc(x.start_date) + '</bdi> — <bdi>' + esc(x.end_date) + '</bdi>' : 'من <bdi>' + esc(x.start_date) + '</bdi>') + '</span><br><small class="info-label">' +
                                (x.end_date ? esc(lifeText(monthsBetween(x.start_date, addDays(x.end_date, 1))) || 'أقل من شهر') : 'غير محدد المدة') + '</small></td>' +
                                // العقد: رابط الملف، ومن رفعه ومتى تحته
                                '<td>' + (x.has_file ? '<a href="' + hrFileUrl('contract', x.id) + '" target="_blank"><i class="fa fa-file-pdf-o"></i> عرض</a>' : '-') +
                                (x.uploaded_by_name || x.uploaded_at ? '<br><small class="info-label">رفعه ' + esc(x.uploaded_by_name || '') + (x.uploaded_at ? ' — ' + dt(x.uploaded_at) : '') + '</small>' : '') + '</td>' +
                                '<td>' + (i === 0 && has('hr_docs') ? '<button class="btn btn-danger btn-xs" data-ct-del="' + x.id + '" title="حذف (إذا رُفع بالخطأ)"><i class="fa fa-trash"></i></button>' : '') + '</td></tr>';
                        }).join('') + '</tbody></table></div>' : '<p class="info-label">لا يوجد عقد مرفوع لهذا الموظف بعد.</p>') + '</div></div>';
            }
        }
        if (tab === 'docs') {
            if (!e.docs) html += noDocs;
            else {
                html += '<div class="vs-group-label">الأوراق الأساسية</div><div class="doc-req">' + P.required_docs.map(function (k) {
                    var ok = haveKinds.indexOf(k) >= 0;
                    return ok ? '<span class="label label-success"><i class="fa fa-check"></i> ' + esc(k) + '</span>' : '<button type="button" class="btn btn-default btn-xs" data-doc-kind="' + esc(k) + '"><i class="fa fa-plus"></i> ' + esc(k) + ' (ناقصة)</button>';
                }).join(' ') + '</div>' +
                    '<div class="row hr-add">' + fg(3, 'نوع المستند', '<select class="form-control" id="docKind">' + options(P.doc_kinds, S.hrDocKind || P.doc_kinds[0]) + '</select>') +
                    fg(3, 'الوصف', '<input class="form-control" id="docTitle" placeholder="مثال: بكالوريوس تجارة">') + fg(2, 'تاريخ الانتهاء (إن وُجد)', '<input class="form-control" type="date" id="docExp">') +
                    fg(3, 'الملف (PDF أو صورة)', '<input class="form-control" type="file" id="docFile" accept="application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png">') +
                    '<div class="col-sm-1 form-group"><label>&nbsp;</label><button class="btn btn-success btn-block btn-action" id="docSave" title="رفع"><i class="fa fa-upload"></i></button></div></div>' +
                    (docs.length ? '<div class="table-scroll"><table class="table table-bordered table-condensed"><thead><tr><th>النوع</th><th>الوصف</th><th>تاريخ الانتهاء</th><th>الملف</th><th>رفعه</th><th></th></tr></thead><tbody>' + docs.map(function (d) {
                        var exp = d.expires_on && d.expires_on < S.meta.today;
                        return '<tr><td>' + esc(d.kind) + '</td><td>' + esc(d.title || '-') + '</td><td>' + (d.expires_on ? '<bdi>' + esc(d.expires_on) + '</bdi>' + (exp ? ' <span class="label label-danger">منتهي</span>' : '') : '-') + '</td>' +
                            '<td>' + (d.has_file ? '<a href="' + hrFileUrl('doc', d.id) + '" target="_blank"><i class="fa fa-file-o"></i> ' + esc(d.file_name || 'عرض') + '</a>' : '-') + '</td><td><small>' + esc(d.uploaded_by_name || '') + '<br>' + dt(d.uploaded_at) + '</small></td>' +
                            '<td><button class="btn btn-danger btn-xs" data-doc-del="' + d.id + '"><i class="fa fa-trash"></i></button></td></tr>';
                    }).join('') + '</tbody></table></div>' : '<p class="info-label">لا توجد مستندات مرفوعة بعد.</p>');
                S.hrDocKind = null;
            }
        }
        if (tab === 'custody') html += profileCustody(e);
        if (tab === 'log') html += e.log.length ? '<div class="table-scroll"><table class="table table-bordered table-condensed"><thead><tr><th>الوقت</th><th>العملية</th><th>التفاصيل</th><th>بواسطة</th></tr></thead><tbody>' +
            e.log.map(function (l) { return '<tr><td class="nowrap">' + esc(l.created_at) + '</td><td>' + esc(l.action) + '</td><td>' + esc(l.details || '') + '</td><td>' + esc(l.user_name || '') + '</td></tr>'; }).join('') + '</tbody></table></div>' : '<p class="info-label">لا توجد عمليات مسجلة.</p>';
        $('#content').html(html + '</div>');
    }

    // العهدة في البروفايل: اللي معاه دلوقتي + تاريخ كل اللي استلمه ورجّعه (التسليم نفسه من سيستم الأصول)
    function profileCustody(e) {
        var hist = e.custody_history || [];
        var doc = function (hid, no) { return hid ? (has('pg_assets') ? '<a href="#" data-act="handover" data-id="' + hid + '">' + esc(no) + '</a>' : esc(no)) : '-'; };
        // بلا مربع ملخص وبلا قائمة «في عهدته حاليًا»: الجدول يعرض الحالي والسابق
        var html = '';
        html += '<div class="vs-group-label"><i class="fa fa-history"></i> سجل العهدة (' + hist.length + ')</div>';
        if (!hist.length) return html + '<p class="info-label">لا يوجد سجل عهدة.</p>';
        return html + '<div class="table-scroll"><table class="table table-bordered table-condensed"><thead><tr><th>الصنف</th><th>كود الأصل</th><th>تاريخ الاستلام</th><th>سند التسليم</th><th>تاريخ الإرجاع</th><th>سند الإرجاع</th><th>الحالة</th></tr></thead><tbody>' +
            hist.map(function (h) {
                var st = +h.pending_return ? '<span class="label label-warning">مرتجع جاري التوقيع</span>' : h.in_handover_id ? '<span class="label label-default">أُرجع</span>'
                    : h.status === ST.sign ? '<span class="label label-info">جاري توقيع الاستلام</span>' : '<span class="label label-success">في عهدته</span>' + (h.status === ST.maint ? ' <small class="info-label">(في الصيانة)</small>' : '');
                return '<tr class="' + (h.in_handover_id && !+h.pending_return ? 'row-returned' : '') + '"><td>' + typeBadge(h) + ' ' + itemLink(h.item_id, esc(h.name)) + '</td><td dir="ltr">' + itemLink(h.item_id, esc(h.code)) + '</td><td><bdi>' + esc(h.assigned_at) + '</bdi></td><td>' + doc(h.out_handover_id, h.out_doc_no) + '</td>' +
                    '<td>' + (h.returned_at ? '<bdi>' + esc(h.returned_at) + '</bdi>' : '-') + '</td><td>' + doc(h.in_handover_id, h.in_doc_no) + '</td><td>' + st + '</td></tr>';
            }).join('') + '</tbody></table></div>';
    }

    $(document).on('click', '[data-hr-setup-tab]', function () { S.hrTab = $(this).data('hr-setup-tab'); $('#modal').modal('hide'); });

    // ---------- تعيين موظف (معالج)
    var HIRE_STEPS = ['البيانات الشخصية', 'الإدارة والوظيفة', 'المراجعة والحفظ'];
    views.hrhire = function () {
        hrView(function () {
            if (!S.hireDraft) S.hireDraft = { step: 0, d: { name: '', national_id: '', phone: '', code: '', position_id: '', dept_id: S.hireDept || '', title: '', salary: '', hire_date: S.meta.today } };
            if (S.hireDraft.d.position_id && !(S.hr.positions || []).some(function (x) { return x.id === +S.hireDraft.d.position_id; })) S.hireDraft.d.position_id = '';
            S.hireDept = null;
            drawHire();
        });
        $('#content').on('click', '#hireNext', function () {
            var H = S.hireDraft, err = readHire();
            if (err) { $('#hireErr').text(err); return; }
            if (H.step < HIRE_STEPS.length - 1) { H.step++; drawHire(); return; }
            var $b = $(this).prop('disabled', true), d = H.d;
            api('hr.hire', { position_id: d.position_id || '', name: d.name, national_id: d.national_id, phone: d.phone, code: d.code, dept_id: d.dept_id, title: d.title, salary: has('hr_salary') ? d.salary : '', hire_date: d.hire_date }).then(function (r) {
                toast('تم تعيين ' + d.name + ' في ' + hrDeptName(+d.dept_id) + '، ويمكنه استلام عهدته من «الأصول»');
                S.hireDraft = null; S.hrSel = +d.dept_id; S.hrOpenAfter = r.employee_id;
                location.hash = 'hrorg';
            }).always(function () { $b.prop('disabled', false); });
        }).on('click', '#hirePrev', function () { readHire(); if (S.hireDraft.step) S.hireDraft.step--; drawHire(); })
            .on('change', '#hDept', function () { readHire(); drawHire(); })
            .on('change', '#hPos', function () {
                var d = S.hireDraft.d, p = (S.hr.positions || []).filter(function (x) { return x.id === +this.value; }, this)[0];
                readHire(); d.position_id = p ? p.id : ''; if (p) { d.dept_id = p.dept_id; d.title = p.title; }
                drawHire();
            })
            .on('input', '#hSalary', function () { $('#hireIns').html(hireInsText(+this.value || 0)); });
    };
    function readHire() {
        var d = S.hireDraft.d, step = S.hireDraft.step, v = function (id) { var $e = $('#' + id); return $e.length ? $.trim($e.val()) : null; };
        if (step === 0) { d.name = v('hName'); d.national_id = v('hNid'); d.phone = v('hPhone'); d.code = v('hCode'); if (d.name.length < 5) return 'اكتب اسم الموظف بالكامل'; if (d.national_id && !/^\d{14}$/.test(d.national_id)) return 'الرقم القومي 14 رقم'; }
        if (step === 1) {
            if (!d.position_id) { d.dept_id = v('hDept'); d.title = v('hTitle'); }
            d.hire_date = v('hHired'); if (has('hr_salary')) d.salary = v('hSalary');
            if (!d.dept_id) return 'اختر الإدارة'; if (!d.title) return 'اكتب المسمى الوظيفي'; if (has('hr_salary') && !(+d.salary > 0)) return 'اكتب المرتب الشهري';
        }
        return '';
    }
    function hireInsText(sal) {
        var r = S.hr.rates;
        return sal ? 'التأمين الاجتماعي ' + hrNum(sal * r.social / 100) + ' والصحي ' + hrNum(sal * r.health / 100) + '، وإجمالي التكلفة <b>' + hrNum(sal * (1 + (r.social + r.health) / 100)) + ' ج.م</b>.' : 'تُحتسب التأمينات تلقائيًا من المرتب.';
    }
    function drawHire() {
        var H = S.hireDraft, d = H.d, b = '';
        if (H.step === 0) b = '<div class="row">' + fg(6, 'الاسم بالكامل *', '<input class="form-control" id="hName" value="' + esc(d.name) + '" placeholder="مثال: مصطفى حسام الدين">') +
            fg(3, 'الرقم القومي', '<input class="form-control" id="hNid" dir="ltr" maxlength="14" value="' + esc(d.national_id) + '">') + fg(3, 'كود الموظف', '<input class="form-control" id="hCode" value="' + esc(d.code) + '">') +
            fg(4, 'الموبايل', '<input class="form-control" id="hPhone" dir="ltr" value="' + esc(d.phone) + '" placeholder="01xxxxxxxxx">') + '</div>';
        if (H.step === 1) {
            var m = d.dept_id && hrMgr(+d.dept_id), sal = +d.salary || 0, pos = S.hr.positions || [], lock = !!d.position_id;
            b = (pos.length ? '<div class="row">' + fg(8, 'التعيين على وظيفة جاري التعيين عليها', '<select class="form-control" id="hPos"><option value="">— وظيفة جديدة (بدون وظيفة من الهيكل) —</option>' + pos.map(function (p) {
                return '<option value="' + p.id + '"' + (+d.position_id === p.id ? ' selected' : '') + '>' + esc(p.title) + (+p.is_manager ? ' (مدير الإدارة)' : '') + ' — ' + esc(hrDeptName(p.dept_id)) + '</option>';
            }).join('') + '</select><small class="info-label">باختيار وظيفة، تُؤخذ الإدارة والمسمى منها، وتُزال «جاري التعيين» من الشجرة بعد الحفظ.</small>') + '</div>' : '') +
                '<div class="row">' + fg(4, 'الإدارة / القسم *', '<select class="form-control" id="hDept"' + (lock ? ' disabled' : '') + '>' + hrDeptOptions(d.dept_id, '-- اختر --') + '</select>') +
                fg(4, 'المسمى الوظيفي *', '<input class="form-control" id="hTitle" value="' + esc(d.title) + '" placeholder="مثال: محاسب"' + (lock ? ' disabled' : '') + '>') +
                (has('hr_salary') ? fg(2, 'المرتب الشهري *', '<input class="form-control" id="hSalary" type="number" min="0" step="100" dir="ltr" value="' + esc(d.salary) + '">') : '') +
                fg(2, 'تاريخ التعيين', '<input class="form-control" id="hHired" type="date" value="' + esc(d.hire_date) + '">') + '</div>' +
                '<div class="alert alert-info">سيكون المدير المباشر: <b>' + (m ? esc(m.name) + ' (' + esc(m.title) + ')' : (d.dept_id ? 'مدير الإدارة الأعلى' : 'حسب الإدارة')) + '</b> تلقائي من الشجرة.' +
                (has('hr_salary') ? ' <span id="hireIns">' + hireInsText(sal) + '</span>' : '') +
                (has('hr_salary') || !S.meta.hr_money ? '' : '<br>يحدد المرتبَ من لديه صلاحية «عرض المرتبات» من تسكين الموظفين.') + '</div>';
        }
        if (H.step === 2) {
            b = '<div class="emp-info">' + [['الاسم', d.name], ['الإدارة', hrDeptName(+d.dept_id)], ['المسمى', d.title + (d.position_id ? ' (وظيفة جاري التعيين عليها)' : '')], ['تاريخ التعيين', d.hire_date], ['الموبايل', d.phone || '-']].map(function (x) { return '<span><span class="info-label">' + x[0] + ':</span> ' + esc(x[1]) + '</span>'; }).join('') +
                (has('hr_salary') ? '<span><span class="info-label">المرتب:</span> ' + money(d.salary) + '</span>' : '') + '</div>' +
                '<div class="alert alert-info">بعد الحفظ: <b>يُعيَّن الموظف فورًا ويصبح «نشطًا»</b> في الشجرة، ويظهر في «الأصول» ليسلّمه مسؤول العهد عهدته (الحاسوب المحمول وغيره). ويُسجَّل ما يستلمه في ملفه هنا. ويمكنك رفع عقد العمل الموقّع وأوراقه من ملفه في أي وقت.</div>';
        }
        $('#content').html('<div class="page-head"><h3><i class="fa fa-user-plus"></i> تعيين موظف جديد</h3></div><div class="box"><div class="hire-steps">' +
            HIRE_STEPS.map(function (s, n) { return '<span class="hire-step' + (n === H.step ? ' on' : n < H.step ? ' ok' : '') + '"><span class="n">' + (n + 1) + '</span> ' + s + '</span>'; }).join('') + '</div>' + b +
            '<div class="hire-foot"><button class="btn btn-default btn-action" id="hirePrev"' + (H.step ? '' : ' disabled') + '>السابق</button><span class="text-danger" id="hireErr"></span>' +
            '<button class="btn btn-' + (H.step === HIRE_STEPS.length - 1 ? 'success' : 'primary') + ' btn-action" id="hireNext">' + (H.step === HIRE_STEPS.length - 1 ? '<i class="fa fa-check"></i> حفظ وتعيين الموظف' : 'التالي') + '</button></div></div>');
    }

    // ---------- الوظائف جاري التعيين: إضافة وظيفة في الهيكل لسه مالهاش موظف (منفصلة عن تعيين موظف)
    views.hrpositions = function () {
        hrView(drawPositions);
        $('#content').on('change', '#posMgr', function () { $('#posCount').prop('disabled', this.checked).val(this.checked ? 1 : $('#posCount').val()); })
            .on('click', '#posSave', function () {
                var $b = $(this).prop('disabled', true), id = $('#posId').val();
                api('hr.position_save', { id: id, dept_id: $('#posDept').val(), title: $('#posTitle').val(), is_manager: $('#posMgr').prop('checked') ? 1 : 0, count: $('#posCount').val(), notes: $('#posNotes').val() })
                    .then(function (r) { toast(id ? 'حُفظت الوظيفة' : (r.count > 1 ? 'أُضيفت ' + r.count + ' وظائف' : 'أُضيفت الوظيفة') + ' — تظهر في الشجرة «جاري التعيين»'); S.posEdit = null; current.reload(); })
                    .always(function () { $b.prop('disabled', false); });
            }).on('click', '[data-pos-edit]', function () { S.posEdit = +$(this).data('pos-edit'); drawPositions(); $('#posTitle').focus(); })
            .on('click', '#posCancel', function () { S.posEdit = null; drawPositions(); })
            .on('click', '[data-pos-del]', function () {
                var id = +$(this).data('pos-del');
                confirmBox('حذف هذه الوظيفة من الهيكل؟').then(function () { api('hr.position_delete', { id: id }).then(function () { toast('حُذفت الوظيفة'); current.reload(); }); });
            }).on('click', '[data-hire-pos]', function () { hireOnPosition(+$(this).data('hire-pos')); });
    };
    function drawPositions() {
        var pos = S.hr.positions || [], e = S.posEdit ? pos.filter(function (p) { return p.id === S.posEdit; })[0] : null;
        if (S.posEdit && !e) S.posEdit = null;
        e = e || { dept_id: S.hrSel || hrRoot().id, title: '', is_manager: 0, notes: '' };
        var html = '<div class="page-head"><h3><i class="fa fa-plus-square-o"></i> الوظائف جاري التعيين</h3><div class="page-actions"><a class="btn btn-default btn-action" href="#hrorg"><i class="fa fa-sitemap"></i> الهيكل التنظيمي</a></div></div>' +
            (!has('hr_position') ? '' : '<div class="box"><div class="vs-group-label">' + (e.id ? 'تعديل وظيفة' : 'إضافة وظيفة') + '</div>' +
            '<p class="info-label">الوظيفة مكان في الهيكل لم يُعيَّن عليه موظف بعد، وتظهر في الشجرة «جاري التعيين». وعند تعيين موظف عليها من «تعيين موظف» يأخذ مكانها في الشجرة.</p>' +
            '<input type="hidden" id="posId" value="' + (e.id || '') + '"><div class="row hr-add">' +
            fg(3, 'الإدارة / القسم *', '<select class="form-control" id="posDept">' + hrDeptOptions(e.dept_id) + '</select>') +
            fg(3, 'المسمى الوظيفي *', '<input class="form-control" id="posTitle" value="' + esc(e.title) + '" placeholder="مثال: محاسب">') +
            fg(2, 'مدير الإدارة', '<div class="checkbox"><label><input type="checkbox" id="posMgr"' + (+e.is_manager ? ' checked' : '') + '> وظيفة مدير</label></div>') +
            (e.id ? '' : fg(1, 'العدد', '<input class="form-control" type="number" id="posCount" min="1" max="50" value="1"' + (+e.is_manager ? ' disabled' : '') + '>')) +
            fg(e.id ? 4 : 3, 'ملاحظات', '<input class="form-control" id="posNotes" value="' + esc(e.notes || '') + '">') + '</div>' +
            '<button class="btn btn-success btn-action" id="posSave"><i class="fa fa-check"></i> ' + (e.id ? 'حفظ' : 'إضافة للهيكل') + '</button>' + (e.id ? ' <button class="btn btn-default btn-action" id="posCancel">إلغاء</button>' : '') + '</div>') +
            '<div class="box box-table"><div class="table-toolbar"><span class="records">' + pos.length + ' وظيفة جاري التعيين</span></div><div class="table-scroll"><table class="table table-bordered data-table"><thead><tr><th>المسمى الوظيفي</th><th>الإدارة</th><th>النوع</th><th>ملاحظات</th><th>تاريخ الإضافة</th><th>إجراءات</th></tr></thead><tbody>' +
            (pos.length ? pos.map(function (p) {
                return '<tr><td><b>' + esc(p.title) + '</b> <span class="label label-warning">جاري التعيين</span></td><td>' + esc(hrDeptName(p.dept_id)) + '</td><td>' + (+p.is_manager ? 'مدير الإدارة' : 'موظف') + '</td><td>' + esc(p.notes || '-') + '</td><td>' + dt((p.created_at || '').slice(0, 10)) + '</td>' +
                    '<td class="nowrap"><button class="btn btn-success btn-xs" data-hire-pos="' + p.id + '"><i class="fa fa-user-plus"></i> تعيين عليها</button> <button class="btn btn-primary btn-xs" data-pos-edit="' + p.id + '"><i class="fa fa-pencil"></i> تعديل</button> <button class="btn btn-danger btn-xs" data-pos-del="' + p.id + '"><i class="fa fa-trash"></i></button></td></tr>';
            }).join('') : '<tr><td colspan="6" class="empty">لا توجد وظائف جاري التعيين عليها</td></tr>') + '</tbody></table></div></div>';
        $('#content').html(html);
    }

    // ---------- إنهاء الخدمة وإخلاء الطرف
    views.hrleave = function () {
        hrView(drawLeave);
        $('#content').on('click', '#leaveStart', function () {
            var $b = $(this).prop('disabled', true);
            api('hr.leave_start', { employee_id: $('#leaveEmp').val(), reason: $('#leaveReason').val(), last_day: $('#leaveDate').val(), notes: $('#leaveNotes').val() }).then(function () {
                S.hrLeaveSel = +$('#leaveEmp').val(); toast('بدأ إخلاء الطرف'); current.reload();
            }).always(function () { $b.prop('disabled', false); });
        }).on('click', '[data-leave-open]', function () { S.hrLeaveSel = +$(this).data('leave-open'); drawLeave(); })
            .on('change', '[data-hr-off]', function () {
                api('hr.offboard_check', { employee_id: S.hrLeaveSel, key: $(this).data('hr-off'), done: this.checked ? 1 : 0 }).then(function () { current.reload(); });
            }).on('click', '#hrCertify', function () {
                var e = hrEmp(S.hrLeaveSel);
                confirmBox('إصدار شهادة إخلاء الطرف لـ «' + e.name + '»؟ سيُزال الموظف من الشجرة، وسيُغلق حساب «عهدتي» الخاص به.').then(function () {
                    api('hr.certify', { employee_id: e.id, vacate: $('#hrVacate').prop('checked') ? 1 : 0 }).then(function (r) { toast('صدرت شهادة إخلاء الطرف ' + r.cert_no + ' لـ ' + e.name); S.hrLeaveSel = null; current.reload(); });
                });
            }).on('click', '#hrLeaveCancel', function () {
                var e = hrEmp(S.hrLeaveSel);
                confirmBox('إلغاء إخلاء طرف «' + e.name + '» ورجوعه «نشط»؟').then(function () { api('hr.leave_cancel', { employee_id: e.id }).then(function () { toast('أُلغي إخلاء الطرف'); current.reload(); }); });
            }).on('click', '[data-hr-return]', function () {
                // المرتجع بنفس شاشة نظام الأصول (سند مرتجع + جاري التوقيع لحد رفع الإقرار)
                var only = $(this).data('hr-return'), e = hrEmp(S.hrLeaveSel);
                api('custody.list', { employee_id: e.id, state: 'active' }, 'GET').then(function (rows) {
                    rows = rows.filter(function (r) { return !r.in_handover_id && r.item_status !== ST.maint && (only === 'all' || +r.id === +only); });
                    if (!rows.length) { toast('لا توجد عهدة يمكن إرجاعها حاليًا', 'warning'); return; }
                    returnDialog(rows, false);
                });
            });
    };
    function drawLeave() {
        var act = S.hr.employees.filter(function (e) { return e.hr_status === 'نشط'; });
        var leaving = S.hr.employees.filter(function (e) { return e.hr_status === 'إخلاء طرف'; });
        if (S.hrLeavePick) { var p = hrEmp(S.hrLeavePick); S.hrLeavePick = null; if (p && p.hr_status === 'إخلاء طرف') S.hrLeaveSel = p.id; else if (p) S.hrPre = p.id; }
        if (!S.hrLeaveSel || !leaving.some(function (e) { return e.id === S.hrLeaveSel; })) S.hrLeaveSel = leaving.length ? leaving[0].id : null;
        var html = '<div class="page-head"><h3><i class="fa fa-user-times"></i> إنهاء الخدمة وإخلاء الطرف</h3></div><div class="row"><div class="col-md-6"><div class="box">' +
            '<div class="vs-group-label">بدء إنهاء خدمة موظف</div><div class="row">' +
            fg(12, 'الموظف', '<select class="form-control" id="leaveEmp">' + act.map(function (e) { return '<option value="' + e.id + '"' + (S.hrPre === e.id ? ' selected' : '') + '>' + esc(e.name) + ' — ' + esc(e.title || '') + ' (' + e.items.length + ' عهدة)</option>'; }).join('') + (act.length ? '' : '<option value="">لا يوجد موظفون على رأس العمل</option>') + '</select>') +
            fg(6, 'السبب', '<select class="form-control" id="leaveReason">' + options(S.hr.reasons) + '</select>') + fg(6, 'آخر يوم عمل', '<input class="form-control" type="date" id="leaveDate" value="' + S.meta.today + '">') +
            fg(12, 'ملاحظات', '<input class="form-control" id="leaveNotes">') + '</div>' +
            '<button class="btn btn-warning btn-action" id="leaveStart"' + (act.length ? '' : ' disabled') + '><i class="fa fa-sign-out"></i> بدء إخلاء الطرف</button>' +
            '<p class="info-label small" style="margin-top:8px">بمجرد البدء، يصبح الموظف في «إخلاء طرف» ولا يمكنه استلام عهد جديدة. ولا تصدر شهادة إخلاء الطرف إلا بعد إرجاع كل عهده بإقرار موقّع وإغلاق كل البنود.</p></div></div>' +
            '<div class="col-md-6"><div class="box"><div class="vs-group-label">موظفين في إخلاء طرف (' + leaving.length + ')</div>' +
            (leaving.length ? leaving.map(function (e) {
                return '<div class="hr-item' + (e.id === S.hrLeaveSel ? ' sel' : '') + '"><div><b>' + esc(e.name) + '</b> <small class="info-label">' + esc((e.offboard || {}).reason || '') + ' — آخر يوم ' + dt((e.offboard || {}).last_day || '') + '</small></div><div>' +
                    (e.items.length ? '<span class="label label-warning">' + e.items.length + ' عهدة ما زالت معه</span>' : '<span class="label label-success">أُعيدت كل العهد</span>') +
                    ' <button class="btn btn-primary btn-xs" data-leave-open="' + e.id + '">فتح</button></div></div>';
            }).join('') : '<p class="info-label">لا يوجد أحد في إخلاء طرف حاليًا.</p>') + '</div></div></div>';
        S.hrPre = null;
        var e = S.hrLeaveSel && hrEmp(S.hrLeaveSel);
        if (e) {
            var off = e.offboard || {}, checks = off.checks || {}, done = Object.keys(S.hr.offboard).every(function (k) { return checks[k]; });
            var returnable = e.items.filter(function (i) { return i.status !== ST.maint && !+i.pending_return && i.status !== ST.sign; }).length;
            var unsignedOut = e.items.filter(function (i) { return i.status === ST.sign && !+i.pending_return; }).length;
            var why = []; if (e.items.length) why.push('ما زال معه ' + e.items.length + ' عهدة'); if (!done) why.push('توجد بنود لم تُغلق بعد');
            html += '<div class="box"><div class="vs-group-label">إخلاء طرف: ' + esc(e.name) + ' ' + hrPill(e.hr_status) + ' <small class="info-label">' + esc(e.title || '') + ' — ' + esc(hrDeptName(e.dept_id)) + ' — آخر يوم ' + dt(off.last_day || '') + '</small></div><div class="row"><div class="col-md-7">' +
                '<div class="vs-group-label">1. مرتجع العهد (بنفس مسار «الأصول»)</div>' +
                (e.items.length ? e.items.map(function (i) {
                    var act2 = has('ret') && i.status !== ST.maint && !+i.pending_return ? '<button class="btn btn-warning btn-xs btn-action" data-hr-return="' + i.custody_id + '"><i class="fa fa-undo"></i> ' + (i.status === ST.sign ? 'إلغاء التسليم' : 'عمل مرتجع') + '</button>' : '';
                    return hrItemLine(i).replace(/<\/div>$/, (act2 ? ' ' + act2 : '') + '</div>');
                }).join('') : '<div class="alert alert-success">أُعيدت كل العهد.</div>') +
                (has('ret') && returnable + unsignedOut > 1 ? '<button class="btn btn-warning btn-sm btn-action" data-hr-return="all"><i class="fa fa-undo"></i> مرتجع كل العهد مرة واحدة</button>' : '') +
                (!has('ret') && e.items.length ? '<p class="info-label small">يُنفّذ مسؤول العهد المرتجع من «الأصول» (صلاحية «تسليم ومرتجع ونقل»).</p>' : '') +
                '<p class="info-label small">«عمل مرتجع» يُنشئ سند مرتجع وتصبح العهدة «جاري التوقيع». وعند رفع إقرار المرتجع الموقّع على السند، تصبح في المخزن أو هالكة أو مفقودة.</p></div>' +
                '<div class="col-md-5"><div class="vs-group-label">2. بنود إخلاء الطرف</div><div class="hr-checks">' + Object.keys(S.hr.offboard).map(function (k) {
                    return '<label class="hr-check' + (checks[k] ? ' done' : '') + '"><input type="checkbox" data-hr-off="' + k + '"' + (checks[k] ? ' checked' : '') + '> ' + esc(S.hr.offboard[k]) + '</label>';
                }).join('') + '</div><div class="vs-group-label">3. شهادة إخلاء الطرف</div>' +
                '<div class="checkbox"><label><input type="checkbox" id="hrVacate" checked> إنشاء وظيفة «جاري التعيين» مكانه في الهيكل (بنفس الإدارة والمسمى)</label></div>' +
                '<button class="btn btn-success btn-action" id="hrCertify"' + (!e.items.length && done ? '' : ' disabled') + '><i class="fa fa-certificate"></i> إصدار شهادة إخلاء الطرف</button> ' +
                '<button class="btn btn-default btn-action" id="hrLeaveCancel">إلغاء إخلاء الطرف</button>' +
                (!e.items.length && done ? '' : '<p class="text-danger small" style="margin-top:6px">غير ممكن بعد: ' + why.join('، ') + '</p>') + '</div></div></div>';
        }
        $('#content').html(html);
    }

    // ---------- إعدادات الـ HR: الإدارات، والتسكين، والتأمينات
    var HR_TABS = [['structure', 'الإدارات والهيكل', 'hr_structure'], ['place', 'تسكين الموظفين', 'hr_place'], ['insurance', 'التأمينات', 'hr_settings'], ['reasons', 'أسباب إنهاء الخدمة', 'hr_leave']];
    views.hrsetup = function () {
        hrView(drawSetup);
        var keepFocus = function (id) { return function () { var $e = $('#' + id); if ($e.length) $e.focus(); }; };
        $('#content').on('click', '[data-hr-emp]', function (e) { e.preventDefault(); hrEmpCard(+$(this).data('hr-emp')); })
            .on('click', '[data-hr-tab]', function () { S.hrTab = $(this).data('hr-tab'); drawSetup(); })
            .on('click', '#addDept', function () {
                api('hr.dept_save', { name: $('#newDeptName').val(), parent_id: $('#newDeptParent').val() }).then(function () { toast('أُضيفت الإدارة إلى الشجرة'); current.reload(); });
            }).on('change', '[data-dept-row] input, [data-dept-row] select', function () {
                var $r = $(this).closest('[data-dept-row]'), id = $r.data('dept-row'), focus = this.id;
                var dd = { id: id, name: $r.find('.d-name').val(), parent_id: $r.find('.d-parent').val() || '' };
                if ($r.find('.d-mgr').length) dd.manager_id = $r.find('.d-mgr').val() || 0;
                api('hr.dept_save', dd)
                    .then(function () { loadLookups(); return current.reload(); }, function () { current.reload(); }).then(keepFocus(focus));
            }).on('click', '[data-dcolor]', function () {
                var $r = $(this).closest('[data-dept-row]');
                api('hr.dept_save', { id: $r.data('dept-row'), name: $r.find('.d-name').val(), parent_id: $r.find('.d-parent').val() || '', color: $(this).data('dcolor') })
                    .then(function () { toast('حُفظ لون الإدارة'); current.reload(); });
            }).on('click', '[data-dept-del]', function () {
                var id = $(this).data('dept-del');
                confirmBox('حذف هذه الإدارة من الشجرة؟').then(function () { api('hr.dept_delete', { id: id }).then(function () { toast('حُذفت'); loadLookups(); current.reload(); }); });
            }).on('change', '[data-place]', function () {
                var f = $(this).data('place'), data = { employee_id: $(this).closest('tr').data('emp') }, focus = this.id;
                data[f] = this.type === 'checkbox' ? (this.checked ? 1 : 0) : $(this).val();
                api('hr.place', data).then(function () { loadLookups(); return current.reload(); }, function () { current.reload(); }).then(keepFocus(focus));
            }).on('click', '#rsAdd', function () {
                $('#rsList').append(reasonRow('')); $('#rsList .rs-in:last').focus();
            }).on('click', '[data-rs-del]', function () { $(this).closest('.rs-row').remove(); })
            .on('click', '#rsSave', function () {
                var list = $('#rsList .rs-in').map(function () { return $.trim(this.value); }).get().filter(Boolean), $b = $(this).prop('disabled', true);
                api('hr.reasons_save', { reasons: list }).then(function () { toast('حُفظت أسباب إنهاء الخدمة'); current.reload(); }).always(function () { $b.prop('disabled', false); });
            }).on('click', '#saveRates', function () {
                api('hr.rates_save', { social: $('#rateSocial').val(), health: $('#rateHealth').val() }).then(function () { toast('حُفظت نسب التأمينات'); current.reload(); });
            });
    };
    // التيم ليدر (للعرض في الشجرة بس): علامة، واختيار التيم ليدر من نفس الإدارة
    function hrTeamLeadCells(e) {
        var leads = S.hr.employees.filter(function (x) { return +x.is_team_lead && x.dept_id === e.dept_id && x.id !== e.id; });
        var off = !e.dept_id || !leads.length;
        return '<td class="text-center"><input type="checkbox" id="pl' + e.id + '" data-place="is_team_lead"' + (+e.is_team_lead ? ' checked' : '') + (e.dept_id ? '' : ' disabled') + '></td>' +
            '<td>' + (+e.is_team_lead ? '<span class="info-label">—</span>' : '<select class="form-control input-sm" id="plt' + e.id + '" data-place="team_lead_id"' + (off ? ' disabled' + (!leads.length && e.dept_id ? ' title="لا يوجد تيم ليدر في هذه الإدارة"' : '') : '') + '><option value="0">— بدون —</option>' +
                leads.map(function (l) { return '<option value="' + l.id + '"' + (e.team_lead_id === l.id ? ' selected' : '') + '>' + esc(l.name) + '</option>'; }).join('') + '</select>') + '</td>';
    }
    function reasonRow(r) {
        return '<div class="rs-row"><input class="form-control input-sm rs-in" maxlength="100" value="' + esc(r) + '" placeholder="مثال: نقل لجهة أخرى"><button type="button" class="btn btn-danger btn-xs" data-rs-del title="حذف"><i class="fa fa-times"></i></button></div>';
    }
    function drawSetup() {
        var tabs = HR_TABS.filter(function (t) { return has(t[2]); });
        if (!tabs.some(function (t) { return t[0] === S.hrTab; })) S.hrTab = tabs[0][0];
        var html = '<div class="page-head"><h3><i class="fa fa-sliders"></i> إعدادات الـ HR</h3></div><div class="box"><div class="hr-tabs">' +
            tabs.map(function (t) { return '<button type="button" class="btn btn-' + (t[0] === S.hrTab ? 'primary' : 'default') + ' btn-action" data-hr-tab="' + t[0] + '">' + t[1] + '</button>'; }).join(' ') +
'</div>';
        if (S.hrTab === 'structure') {
            var rows = '';
            (function walk(d, depth) {
                var sub = hrSub(d.id), members = S.hr.employees.filter(function (e) { return e.dept_id === d.id; }), m = hrMgr(d.id);
                rows += '<tr data-dept-row="' + d.id + '"><td class="nowrap info-label">' + new Array(depth + 1).join('— ') + '</td>' +
                    '<td><input class="form-control input-sm d-name" id="dn' + d.id + '" value="' + esc(d.name) + '"></td>' +
                    '<td>' + (d.parent_id ? '<select class="form-control input-sm d-parent" id="dp' + d.id + '">' + hrDeptOptions(d.parent_id, undefined, sub) + '</select>' : '<span class="info-label">أعلى الشجرة</span>') + '</td>' +
                    '<td>' + (hrMgrs(d.id).length > 1 ? esc(hrMgrs(d.id).map(function (x) { return x.name; }).join('، ')) + '<br><small class="info-label">أكثر من مدير: يُعدَّلون من «تسكين الموظفين»</small>'
                        : '<select class="form-control input-sm d-mgr" id="dm' + d.id + '"><option value="0">— بدون مدير —</option>' + members.map(function (e) { return '<option value="' + e.id + '"' + (m && m.id === e.id ? ' selected' : '') + '>' + esc(e.name) + '</option>'; }).join('') + '</select>') + '</td>' +
                    '<td class="dc-pick">' + (S.hr.colors || []).map(function (c) { return '<button type="button" class="dc-sw' + (d.color === c ? ' on' : '') + '" data-dcolor="' + c + '" style="background:' + c + '" title="' + c + '"></button>'; }).join('') +
                        '<button type="button" class="dc-sw auto' + (d.color ? '' : ' on') + '" data-dcolor="" title="تلقائي">' + (d.color ? '' : '<i class="fa fa-check"></i>') + '</button></td>' +
                    '<td>' + members.length + '</td><td>' + (d.parent_id ? '<button class="btn btn-danger btn-xs" data-dept-del="' + d.id + '"' + (members.length || hrKids(d.id).length ? ' disabled title="تحتها موظفون أو أقسام، انقلهم أولًا"' : '') + '><i class="fa fa-trash"></i></button>' : '') + '</td></tr>';
                hrKids(d.id).forEach(function (k) { walk(k, depth + 1); });
            })(hrRoot(), 0);
            html += '<div class="row hr-add">' + fg(5, 'اسم الإدارة أو القسم الجديد', '<input class="form-control" id="newDeptName" placeholder="مثال: التسويق">') +
                fg(5, 'تابعة لـ', '<select class="form-control" id="newDeptParent">' + hrDeptOptions(hrRoot().id) + '</select>') +
                '<div class="col-sm-2 form-group"><label>&nbsp;</label><button class="btn btn-success btn-block btn-action" id="addDept"><i class="fa fa-plus"></i> إضافة للشجرة</button></div></div>' +
                '<div class="table-scroll"><table class="table table-bordered table-condensed hr-edit"><thead><tr><th>المستوى</th><th>اسم الإدارة</th><th>تابعة لـ</th><th>مدير الإدارة</th><th>اللون في الشجرة</th><th>الموظفين</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
                '<p class="info-label small">يُحفظ أي تغيير ويظهر في الشجرة فورًا. نقل إدارة تحت إدارة أخرى ينقل معها أقسامها وموظفيها. يُختار المدير من موظفي الإدارة نفسها، ومنه يُحدَّد «المدير المباشر» لباقي موظفيها. واسم الإدارة هو نفسه «القسم» في «الأصول.</p>';
        }
        if (S.hrTab === 'place') {
            var sal = has('hr_salary'), tlc = has('hr_team_lead'), list = S.hr.employees.slice().sort(function (a, b) { return (!!a.dept_id - !!b.dept_id) || a.name.localeCompare(b.name, 'ar'); });
            html += '<div class="alert alert-info">سكّن كل موظف في مكانه في الشجرة' + (sal ? '، وحدد مرتبه. خانة التأمين إذا كانت فارغة تُحتسب بالنسبة من المرتب (' + S.hr.rates.social + '% اجتماعي و' + S.hr.rates.health + '% صحي)، وإذا كتبت مبلغًا يُحتسب هذا المبلغ للموظف.' : (S.meta.hr_money ? '. المرتبات غير ظاهرة لأن حسابك ليس لديه صلاحية «عرض المرتبات والتأمينات».' : '.')) +
                ' يُضاف الموظفون الجدد من «تعيين موظف»، والموظف غير المسكَّن لا يمكنه استلام عهدة.</div>' +
                '<div class="table-scroll"><table class="table table-bordered table-condensed hr-edit"><thead><tr><th>الموظف</th><th>الإدارة</th><th>المسمى الوظيفي</th><th>مدير الإدارة</th>' + (tlc ? '<th>تيم ليدر</th><th>التيم ليدر</th>' : '') + (sal ? '<th>المرتب</th><th>تأمين اجتماعي</th><th>تأمين صحي</th><th>إجمالي التكلفة</th>' : '') + '</tr></thead><tbody>' +
                list.map(function (e) {
                    return '<tr data-emp="' + e.id + '" class="' + (e.dept_id ? '' : 'warning') + '"><td><a href="#" data-hr-emp="' + e.id + '">' + esc(e.name) + '</a>' + (e.dept_id ? '' : '<br><small class="text-warning">لم يُسكَّن بعد</small>') + '</td>' +
                        '<td><select class="form-control input-sm" id="pd' + e.id + '" data-place="dept_id">' + hrDeptOptions(e.dept_id, e.dept_id ? undefined : '— اختر الإدارة —') + '</select></td>' +
                        '<td><input class="form-control input-sm" id="pt' + e.id + '" data-place="title" value="' + esc(e.title) + '"></td>' +
                        '<td class="text-center"><input type="checkbox" id="pm' + e.id + '" data-place="is_manager"' + (+e.is_manager ? ' checked' : '') + (e.dept_id ? '' : ' disabled') + '></td>' +
                        (tlc ? hrTeamLeadCells(e) : '') +
                        (sal ? '<td><input class="form-control input-sm" type="number" min="0" step="100" dir="ltr" id="ps' + e.id + '" data-place="salary" value="' + (+e.salary || '') + '"></td>' +
                            '<td><input class="form-control input-sm" type="number" min="0" step="10" dir="ltr" id="pso' + e.id + '" data-place="social_ins" value="' + (e.social_ins !== null ? e.social_ins : '') + '" placeholder="' + hrNum(e.social) + ' تلقائي"></td>' +
                            '<td><input class="form-control input-sm" type="number" min="0" step="10" dir="ltr" id="ph' + e.id + '" data-place="health_ins" value="' + (e.health_ins !== null ? e.health_ins : '') + '" placeholder="' + hrNum(e.health) + ' تلقائي"></td>' +
                            '<td class="nowrap"><b>' + hrNum(e.total) + '</b> ج.م</td>' : '') + '</tr>';
                }).join('') + '</tbody></table></div>';
        }
        if (S.hrTab === 'reasons') {
            html += '<div class="alert alert-info" style="max-width:720px">هذه الأسباب هي التي تظهر في قائمة «السبب» عند بدء إنهاء خدمة موظف من «إنهاء الخدمة وإخلاء الطرف». تعديلها لا يغيّر السبب المسجّل للموظفين الذين خرجوا من قبل.</div>' +
                '<div id="rsList" class="rs-list">' + (S.hr.reasons || []).map(reasonRow).join('') + '</div>' +
                '<button type="button" class="btn btn-default btn-sm btn-action" id="rsAdd"><i class="fa fa-plus"></i> إضافة سبب</button> ' +
                '<button type="button" class="btn btn-success btn-action" id="rsSave"><i class="fa fa-check"></i> حفظ</button>';
        }
        if (S.hrTab === 'insurance') {
            var r = S.hr.rates || { social: 0, health: 0 }, ex = 10000;
            html += '<div class="row" style="max-width:720px">' + fg(4, 'التأمين الاجتماعي (% من المرتب)', '<input class="form-control" type="number" min="0" max="100" step="0.25" dir="ltr" id="rateSocial" value="' + r.social + '">') +
                fg(4, 'التأمين الصحي (% من المرتب)', '<input class="form-control" type="number" min="0" max="100" step="0.25" dir="ltr" id="rateHealth" value="' + r.health + '">') +
                '<div class="col-sm-4 form-group"><label>&nbsp;</label><button class="btn btn-success btn-block btn-action" id="saveRates"><i class="fa fa-check"></i> حفظ</button></div></div>' +
                '<div class="alert alert-info" style="max-width:720px">مثال على مرتب ' + hrNum(ex) + ' ج.م: تأمين اجتماعي <b>' + hrNum(ex * r.social / 100) + '</b> + تأمين صحي <b>' + hrNum(ex * r.health / 100) + '</b> = إجمالي تكلفة <b>' + hrNum(ex * (1 + (r.social + r.health) / 100)) + ' ج.م</b>.<br>' +
                'أي موظف له مبلغ مختلف (مثل الحد الأقصى للأجر التأميني) يُكتب له من «تسكين الموظفين».</div>';
        }
        $('#content').html(html + '</div>');
    }

    // ------------------------------------------------------------ global actions

    // ترس الإعدادات: لو فيه أكتر من صفحة بيفتح قائمتها، وأي ضغطة برّه تقفلها
    $(document).on('click', '#menuGear', function (e) {
        if ($(this).attr('href') !== '#') return;
        e.preventDefault();
        var open = !$('#gearMenu').is(':visible');
        $('#gearMenu').toggle(open);
        $(this).attr('aria-expanded', open ? 'true' : 'false');
    });
    $(document).on('click', function (e) {
        if (!$(e.target).closest('#menuGear, #gearMenu').length) { $('#gearMenu').hide(); $('#menuGear').attr('aria-expanded', 'false'); }
    });
    // القائمة الجانبية بتصغر لما الماوس يخرج منها، فالقائمة الصغيرة تتقفل معاها
    $(document).on('mouseleave', '.main-sidebar', function () { $('#gearMenu').hide(); $('#menuGear').attr('aria-expanded', 'false'); });
    $(document).on('keydown', function (e) { if (e.key === 'Escape' && $('#gearMenu').is(':visible')) { $('#gearMenu').hide(); $('#menuGear').attr('aria-expanded', 'false').focus(); } });

    $(document).on('click', '[data-act]', function (e) {
        e.preventDefault();
        var $t = $(this), id = $t.data('id');
        switch ($t.data('act')) {
            case 'assign': assignDialog({ emp: $t.data('emp'), empName: $t.data('emp-name'), item: $t.data('item') }); break;
            case 'handover': showHandover(id); break;
            case 'print-h': openPrint('print.php?h=' + id); break;
            case 'scan-print': printPdf($t.data('url')); break;
            case 'scan-upload':
                api('handovers.get', { id: id }, 'GET').then(function (h) { scanDialog(h, !!$t.data('replace')); });
                break;
            case 'print-emp': openPrint('print.php?emp=' + id); break;
            case 'print-pr': openPrint('print.php?pr=' + id); break;
            case 'employee': employeeCard(id); break;
            case 'item': itemCard(id, { mreq: $t.data('mreq'), back: $t.closest('#modal').data('reopen') }); break;
            case 'item-edit': itemForm(id, $t.data('type')); break;
            case 'employee-edit': employeeForm(id); break;
            case 'user-edit': userForm(id); break;
            case 'user-impersonate':
                confirmBox('ستدخل النظام باسم "' + $t.data('name') + '" وبصلاحياته فقط. متابعة؟').then(function () {
                    api('auth.impersonate', { id: id }).then(function () { location.hash = 'dashboard'; location.reload(); });
                });
                break;
            case 'item-restore':
                confirmBox('إرجاع الصنف ' + $t.data('code') + ' من «مفقودة» إلى المخزن؟ ستُسجَّل العملية في سجل العمليات باسمك.').then(function () {
                    api('items.restore', { id: id }).then(function () { $('#modal').modal('hide'); toast('أُعيد الصنف إلى المخزن'); refresh(); });
                });
                break;
            case 'item-delete':
                confirmBox('حذف الصنف نهائيًا؟').then(function () { api('items.delete', { id: id }).then(function () { $('#modal').modal('hide'); toast('تم الحذف'); refresh(); }); });
                break;
            case 'employee-delete':
                confirmBox('حذف الموظف نهائيًا؟ (للموظف الذي أُضيف بالخطأ وليس له أي سند عهدة)').then(function () {
                    api('employees.delete', { id: id }).then(function () { toast('تم الحذف'); S.hrProfileId = null; location.hash = 'hrorg'; });
                });
                break;
            case 'hr-profile': hrEmpCard(id); break;
        }
    });

    // بطاقات الأنواع في لوحة المتابعة تفتح صفحة العهد على تبويب النوع
    $(document).on('click', '[data-preset]', function () {
        var v = ($(this).attr('href') || '').slice(1);
        S.preset = { view: v, values: $(this).data('preset') };
        // رابط لتبويب معيّن جوه صفحة من صفحات «الطلبات» (مثلًا الصيانة في «التنفيذ»)
        if ($(this).data('rtab') || v === 'reqexec') { S.reqTabs = S.reqTabs || {}; S.reqTabs[v] = $(this).data('rtab') || 'maint'; }
    });
    // رابط داخل كارت هو نفسه رابط (مثل «خارج العمر الافتراضي» داخل «إجمالي الأصول»)
    $(document).on('click keydown', '[data-go]', function (e) {
        if (e.type === 'keydown' && e.key !== 'Enter') return;
        e.preventDefault(); e.stopPropagation();
        var to = $(this).data('go');
        S.preset = { view: to.slice(1), values: $(this).data('go-preset') };
        if (location.hash === to) route(); else location.hash = to;
    });

    $(document).on('click', '[data-tab-link]', function () {
        var t = String($(this).data('tab-link'));
        S.tabs['items.list'] = t;
    });

    $(document).on('click', '[data-copy]', function (e) { e.preventDefault(); copyText($(this).data('copy'), $(this)); });

    // ------------------------------------------------------------ routing + auth

    function route() {
        var secs = mySections(), name = location.hash.slice(1);
        S.reqOpts = {};
        // «سجل الأصناف» بقى جزء من صفحة «الأصول»
        if (name === 'items') { location.replace('#custody'); return; }
        // روابط قديمة: «الطلبات» و«طلبات الصيانة» (صفحة الـ IT) و«استرداد المصروفات» و«اللجنة» بقوا أربع صفحات
        if (name === 'maintenance') { S.reqTabs = S.reqTabs || {}; S.reqTabs.reqexec = 'maint'; location.replace('#reqexec'); return; }
        if (name === 'purchases' || name === 'expenses') { location.replace('#reqmine'); return; }
        if (name === 'fincommittee') { location.replace('#reqcommittee'); return; }
        // من غير صفحة محددة: الشاشة الرئيسية، ولو قسم واحد بس مسموح يدخله على طول
        if (!name || name === 'home') name = secs.length === 1 ? secs[0].first : 'home';
        if (!views[name] || !canView(name)) name = secs.length === 1 ? secs[0].first : 'home';
        var sec = VIEW_ACCESS[name] ? VIEW_ACCESS[name][0] : null;
        current = null;
        // القائمة الجانبية فيها صفحات القسم الحالي بس، والشاشة الرئيسية من غير قائمة
        $('body').toggleClass('on-home', name === 'home');
        $('#menu li[data-section]').each(function () { $(this).toggle($(this).data('section') === sec && canView($(this).data('view')) && !$(this).hasClass('in-gear')); });
        // إعدادات القسم: زر ترس أعلى القائمة بجوار «الشاشة الرئيسية» بدل بنود في القائمة.
        // صفحة واحدة مسموحة = الترس يفتحها على طول، وأكتر = قائمة صغيرة (الإعدادات + استيراد وتصدير Excel)
        var $gv = $('#menu li.in-gear').filter(function () { return $(this).data('section') === sec && canView($(this).data('view')); }), gear = $gv.length > 0;
        var one = $gv.length === 1 ? $gv.data('view') : null;
        $('#menuGear').toggle(gear).attr({ href: one ? '#' + one : '#', title: one ? $gv.find('span').first().text() : 'الإعدادات', 'aria-expanded': 'false' })
            .toggleClass('active', $gv.filter('[data-view="' + name + '"]').length > 0);
        $('#gearMenu').hide().html($gv.map(function () {
            var v = $(this).data('view');
            return '<li' + (v === name ? ' class="active"' : '') + '><a href="#' + v + '">' + $(this).find('a').html() + '</a></li>';
        }).get().join(''));
        $('#menu .menu-home').toggle(secs.length > 1 || gear);
        $('#menu .menu-home > .mh-link, #btnHome').toggle(secs.length > 1);
        $('#headerSection').text(sec ? '— ' + S.meta.sections[sec] : '');
        $('#menu li').removeClass('active').filter('[data-view="' + name + '"]').addClass('active');
        $('#modal').modal('hide');
        $('#content').off();
        views[name]();
    }

    function loadLookups() {
        if (!canReadAssets()) return $.when(S.lookups);
        return api('lookups', null, 'GET').then(function (d) { S.lookups = d; return d; });
    }

    function showLogin() {
        $('body').removeClass('relogin');
        $('#appView').hide();
        $('#loginView').show();
    }

    // ------------------------------------------------------------ مهلة الجلسة
    // السيرفر هو المرجع: الجلسة تنتهي بعد مهلة خمول، وتتجدد بأي طلب يعمله المستخدم بنفسه أو بتفاعله مع الصفحة.
    // فحص الحالة الدوري في الخلفية لا يمددها. مفيش أي بيانات دخول بتتحفظ في المتصفح.
    var SESS = { idle: 0, warn: 300, deadline: 0, lastPing: 0, lastInput: 0, lastCheck: 0, checking: false, expired: false };

    // أقصى معدل لإبلاغ السيرفر بالتفاعل: دقيقة (أو عُشر المهلة لو أقصر)
    function pingEvery() { return Math.min(60000, SESS.idle * 100); }

    function sessionSync(info) {
        if (!info) return;
        SESS.idle = info.idle;
        SESS.warn = info.warn;
        SESS.deadline = Date.now() + info.remaining * 1000;
        SESS.lastCheck = Date.now();
    }

    function sessionTouched() {
        SESS.deadline = Date.now() + SESS.idle * 1000;
        SESS.lastPing = Date.now();
    }

    function sameIdentity(d) {
        return !!d.user && !!S.user && +d.user.id === +S.user.id && (d.impersonator || null) === (S.impersonator ? +S.impersonator.id : null);
    }

    // يجيب رمز الحماية الحالي، ويرجع true لو الجلسة لسه لنفس المستخدم
    function refreshCsrf() {
        return api('auth.session', null, 'GET', true).then(function (d) {
            S.csrf = d.csrf;
            return !S.user || sameIdentity(d);
        });
    }

    function checkSession(activity) {
        if (SESS.checking) return;
        SESS.checking = true;
        api('auth.session', null, 'GET', !activity).then(function (d) {
            SESS.lastCheck = Date.now();
            S.csrf = d.csrf;
            if (!S.user || SESS.expired) return;
            if (!d.user) { sessionExpired(d.session.message); return; }
            if (!sameIdentity(d)) { location.reload(); return; }
            sessionSync(d.session);
            if (d.user.role !== S.user.role || String(d.user.perms) !== String(S.user.perms)) {
                toast('تم تغيير صلاحيات حسابك، وتم تحديث الصفحة على الصلاحيات الجديدة', 'warning');
                $('#modal').modal('hide');
                boot();
            }
        }).always(function () { SESS.checking = false; });
    }

    function fmtLeft(ms) {
        var s = Math.max(0, Math.ceil(ms / 1000));
        return Math.floor(s / 60) + ':' + ('0' + s % 60).slice(-2);
    }

    function sessionTick() {
        if (!S.user || SESS.expired || !SESS.idle) return;
        var now = Date.now(), left = SESS.deadline - now;
        // قبل التنبيه أو بعد المهلة نتأكد من السيرفر، يمكن المستخدم شغال في نافذة تانية
        if (SESS.lastInput > SESS.lastPing && now - SESS.lastPing > pingEvery()) {
            // تفاعل لسه ماوصلش للسيرفر
            SESS.lastPing = now;
            checkSession(true);
        } else if ((left <= SESS.warn * 1000 && now - SESS.lastCheck > (left <= 0 ? 3000 : 20000)) || now - SESS.lastCheck > 60000) {
            checkSession(false);
        }
        if (left > 0 && left <= SESS.warn * 1000) {
            $('#sessionWarnLeft').text(fmtLeft(left));
            $('#sessionWarn').show();
        } else {
            $('#sessionWarn').hide();
        }
    }

    function sessionExpired(msg) {
        $('#sessionWarn').hide();
        $('#loginNotice').text(msg || 'انتهت الجلسة، سجّل الدخول مرة أخرى').show();
        $('#loginError').hide();
        refreshCsrf();
        if (!S.user) { showLogin(); return; }
        if (SESS.expired) return;
        SESS.expired = true;
        // شاشة الدخول فوق الصفحة الحالية، فالنماذج المفتوحة والبيانات اللي اتكتبت فيها بتفضل زي ما هي
        $(document).off('focusin.bs.modal');
        $('body').addClass('relogin');
        var $v = $('#loginView').show();
        $v.find('[name=username]').val(S.user.username);
        $v.find('[name=password]').val('').trigger('focus');
    }

    function afterRelogin() {
        var prev = S.user;
        return api('auth.me', null, 'GET').then(function (d) {
            SESS.expired = false;
            $('body').removeClass('relogin');
            if (d.user && +d.user.id === +prev.id && d.user.role === prev.role && String(d.user.perms) === String(prev.perms) && !S.impersonator && !d.impersonator) {
                S.csrf = d.csrf;
                S.user = d.user;
                sessionSync(d.session);
                SESS.lastPing = Date.now();
                $('#loginView, #loginNotice').hide();
                toast('تم تسجيل الدخول. البيانات التي كنت تكتبها ما زالت موجودة، وإذا كنت قد ضغطت حفظ من قبل فاضغطه مرة أخرى', 'success');
                return;
            }
            $('#modal').modal('hide');
            return boot();
        });
    }

    $('#btnKeepSession').on('click', function () { checkSession(true); });
    // التفاعل الفعلي مع الصفحة (ضغط، كتابة، لمس، تمرير) نشاط يمدد الجلسة، بحد أقصى طلب كل دقيقة
    $(document).on('mousedown keydown touchstart wheel', function () {
        if (!S.user || SESS.expired) return;
        SESS.lastInput = Date.now();
        if (Date.now() - SESS.lastPing > pingEvery() || $('#sessionWarn').is(':visible')) {
            SESS.lastPing = Date.now();
            checkSession(true);
        }
    });
    $(document).on('visibilitychange', function () { if (!document.hidden && S.user && !SESS.expired) checkSession(false); });

    // ------------------------------------------------------------ تحديث تلقائي بين الأجهزة والتبويبات
    // كل 5 ثواني والصفحة ظاهرة: طلب خفيف بيرجع رقم إصدار البيانات بس. لو اتغير، نحدّث الجدول أو لوحة المتابعة
    // وتفاصيل السند المفتوحة من السيرفر. طلبات خلفية مابتمددش الجلسة، ومفيش طلبين في نفس الوقت.
    var SYNC = { v: null, busy: false };

    function syncVersion() {
        return api('sync.version', null, 'GET', true).then(function (d) { return d.v; });
    }

    function syncOpenHandover() {
        var $m = $('#modal'), hid = $m.data('handover');
        if (!hid || !$m.hasClass('in')) return $.when();
        return api('handovers.get', { id: hid }, 'GET', true).then(function (h) {
            if ($m.data('handover') !== hid || !$m.hasClass('in') || $m.data('hfp') === handoverPrint(h)) return;
            var top = $m.scrollTop(), open = $m.find('.scan-history').prop('open');
            handoverDialog(h);
            $m.find('.scan-history').prop('open', !!open);
            $m.scrollTop(top);
        });
    }

    function syncApply() {
        var y = window.pageYOffset;
        var page = current && current.sync ? current.sync()
            : (!current && (location.hash || '#dashboard') === '#dashboard' ? views.dashboard(true).then(function () { window.scrollTo(window.pageXOffset, y); }) : $.when());
        return $.when(page, syncOpenHandover());
    }

    function syncCheck() {
        if (!S.user || SESS.expired || SYNC.busy || document.hidden || navigator.onLine === false) return;
        SYNC.busy = true;
        syncVersion().then(function (v) {
            if (SYNC.v === null || v === SYNC.v) { SYNC.v = v; return; }
            return syncApply().then(function () { SYNC.v = v; });
        }).always(function () { SYNC.busy = false; });
    }

    setInterval(syncCheck, 5000);
    $(document).on('visibilitychange', function () { if (!document.hidden) syncCheck(); });
    $(window).on('online focus', syncCheck);
    setInterval(sessionTick, 1000);

    function boot() {
        return api('auth.me', null, 'GET').then(function (d) {
            S.csrf = d.csrf;
            S.meta = d;
            S.user = d.user;
            S.impersonator = d.impersonator;
            SESS.expired = false;
            if (!S.user) {
                $('#loginNotice').text(d.session.message || '').toggle(!!d.session.ended);
                $('#setupNotice').toggle(!!d.setup_needed);
                loginStep(!!d.mfa_pending);
                showLogin();
                return;
            }
            sessionSync(d.session);
            SESS.lastPing = Date.now();
            $('body').removeClass('relogin');
            $('#loginNotice, #loginError, #sessionWarn').hide();
            $('#loginView').hide();
            $('#appView').show();
            $('#userName').text(S.user.name);
            // الدخول كمستخدم: شريط دائم بزر العودة، ولا يُطلب تغيير كلمة مرور المستخدم
            $('body').toggleClass('impersonating', !!S.impersonator);
            $('#impBar').toggle(!!S.impersonator);
            $('#impName').text(S.user.name + ' (' + S.user.username + ')');
            $('#btnChangePw').toggle(!S.impersonator);
            SYNC.v = null;
            // كلمة مرور مؤقتة أو تحقق بخطوتين إلزامي: السيرفر مش هيسمح بأي حاجة قبلهم، فالصفحات بتتحمّل بعدهم
            if (!S.impersonator && (+S.user.must_change || (S.meta.mfa_required && !+S.user.totp_enabled))) {
                $('#content').html('');
                if (+S.user.must_change) passwordDialog(true); else mfaDialog(true);
                return;
            }
            return $.when(canReadAssets() ? loadLookups() : $.when(), syncVersion().then(function (v) { SYNC.v = v; }, function () { return $.when(); })).then(function () {
                route();
                reqCounts();
                if (+S.user.must_change && !S.impersonator) passwordDialog(true);
                else if (S.meta.mfa_required && !+S.user.totp_enabled && !S.impersonator) mfaDialog(true);
            });
        });
    }

    // خطوتين الدخول: اسم المستخدم وكلمة المرور، ثم رمز التطبيق لو التحقق بخطوتين مفعّل
    function loginStep(mfa) {
        S.mfaStep = mfa;
        $('#loginForm .login-step1').toggle(!mfa).find('input').prop('required', !mfa);
        $('#loginForm .login-step2').toggle(mfa).find('input').val('');
        if (mfa) setTimeout(function () { $('#loginForm [name=code]').focus(); }, 50);
    }
    $('#loginForm').on('submit', function (e) {
        e.preventDefault();
        $('#loginError').hide();
        var $f = $(this), done = function () {
            $f.find('[name=password], [name=code]').val('');
            loginStep(false);
            return SESS.expired && S.user ? afterRelogin() : boot();
        };
        if (S.mfaStep) {
            api('auth.mfa', { code: $f.find('[name=code]').val() }).then(done, function (msg) {
                $('#loginError').text(msg).show();
                if (/سجّل الدخول/.test(msg)) loginStep(false);
            });
            return;
        }
        api('auth.login', { username: $f.find('[name=username]').val(), password: $f.find('[name=password]').val() }).then(function (r) {
            if (r && r.mfa) {
                // الخطوة التانية: رمز جديد للحماية بعد تغيير الجلسة
                return refreshCsrf().then(function () { loginStep(true); });
            }
            return done();
        }, function (msg) { $('#loginError').text(msg).show(); });
    });
    $('#mfaBack').on('click', function (e) { e.preventDefault(); loginStep(false); $('#loginError').hide(); });

    $('#btnLogout').on('click', function () { api('auth.logout', {}).then(function () { location.hash = ''; location.reload(); }); });
    $('#btnStopImp').on('click', function () {
        $(this).prop('disabled', true);
        api('auth.stop_impersonation', {}).then(function () { location.hash = 'users'; location.reload(); }, function () { $('#btnStopImp').prop('disabled', false); });
    });
    $('#btnChangePw').on('click', function () { passwordDialog(false); });
    $('#sidebarToggle').on('click', function () { $('body').toggleClass('sidebar-open'); });
    $(window).on('hashchange', function () { if (S.user) { $('body').removeClass('sidebar-open'); route(); } });

    boot();
})(jQuery);
