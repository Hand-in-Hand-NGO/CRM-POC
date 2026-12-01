/* الأصول الإلكترونية — واجهة الاستخدام (jQuery + Bootstrap 3) */
(function ($) {
    'use strict';

    var S = { csrf: '', user: null, meta: {}, lookups: { departments: [], branches: [], locations: [] }, tabs: {}, filtersOpen: {} };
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
            var msg = (xhr.responseJSON && xhr.responseJSON.error) || 'تعذر الاتصال بالسيرفر';
            // رمز الحماية اتغير (دخول من نافذة تانية مثلًا): نجيب الرمز الحالي ونعيد الطلب مرة واحدة لنفس المستخدم بس
            if (xhr.status === 419 && !retried) {
                return refreshCsrf().then(function (same) {
                    if (same) return api(action, data, method, background, true);
                    return $.Deferred().reject(msg).promise();
                });
            }
            if (action === 'auth.login') return $.Deferred().reject(msg).promise();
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
    // نسخة من غير فلوس في الـ HR: صلاحيات المرتبات والحوافز والتأمينات مش موجودة لأي حد، حتى مدير النظام
    var MONEY_PERMS = ['hr_salary', 'hr_incentives', 'hr_settings'];
    function has(p) {
        if (!S.user) return false;
        if (MONEY_PERMS.indexOf(p) >= 0 && S.meta && !S.meta.hr_money) return false;
        return S.user.role === 'admin' || (S.user.perms || []).indexOf(p) >= 0;
    }
    function canEdit() { return has('system') && has('edit'); }
    function canDelete() { return has('system') && has('delete'); }
    function isAdmin() { return S.user && S.user.role === 'admin'; }

    // كل صفحة تابعة لأنهي قسم وأنهي صلاحية
    var VIEW_ACCESS = { dashboard: ['system', 'system'], custody: ['system', 'system'], items: ['system', 'system'],
        data: ['system', 'excel'], users: ['users', 'users'], titles: ['users', 'users'], log: ['users', 'log'], types: ['settings', 'settings'], maintenance: ['system', 'maint'], mycustody: ['portal', 'self'],
        hrorg: ['hr', 'hr_view'], hrhire: ['hr', 'hr_hire'], hrleave: ['hr', 'hr_leave'], hrsetup: ['hr', ['hr_structure', 'hr_place', 'hr_settings']], hrprofile: ['hr', 'hr_view'],
        hrrate: ['hr', ['hr_rate', 'hr_rate_all', 'hr_incentives']], hrincentives: ['hr', 'hr_incentives'] };
    var SECTION_INFO = {
        system: { icon: 'fa-briefcase', color: '#0093e9', home: 'dashboard', desc: 'العهد مع الموظفين (تسليم ومرتجع)، وأصول المؤسسة، وسجل الأصناف، ولوحة المتابعة' },
        users: { icon: 'fa-user-secret', color: '#7b5ea7', home: 'users', desc: 'إضافة المستخدمين وتحديد صلاحيات كل واحد، وسجل العمليات' },
        settings: { icon: 'fa-cogs', color: '#ff6a00', home: 'types', desc: 'الأصناف (أجهزة وغيرها) والبيانات اللي بتتسجل لكل صنف' },
        portal: { icon: 'fa-id-badge', color: '#31c860', home: 'mycustody', desc: 'العهدة اللي معاك، والتوقيع على السندات، وطلبات الصيانة' },
        hr: { icon: 'fa-sitemap', color: '#f96a74', home: 'hrorg', desc: 'كل الموظفين: الهيكل التنظيمي والتسكين، والتعيين وإخلاء الطرف، والبروفايل والعقود' }
    };
    // "عهدتي" محتاجة الحساب يكون مربوط بموظف
    function canView(v) {
        if (!VIEW_ACCESS[v]) return true;
        var p = VIEW_ACCESS[v][1];
        return ($.isArray(p) ? p.some(has) : has(p)) && (v !== 'mycustody' || !!S.user.employee_id);
    }
    // الأقسام اللي المستخدم يقدر يدخلها، وأول صفحة مسموحة في كل قسم
    function mySections() {
        return ['portal', 'system', 'hr', 'settings', 'users'].map(function (sec) {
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
    // نوع «أصل مؤسسة» (كراسي، مكاتب…): سجل بس، ومابيتسلمش لموظف كعهدة
    function isOrg(t) { return !!(S.meta.types[t] || {}).org; }
    function custodyKeys() { return activeKeys().filter(function (t) { return !isOrg(t); }); }
    function hasOrgTypes() { return usedKeys().some(isOrg) || activeKeys().some(isOrg); }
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
        if (+r.pending_return) sub = 'مرتجع بسند <a href="#" data-act="handover" data-id="' + r.in_handover_id + '">' + esc(r.in_doc_no) + '</a> — هيبقى «' + esc(r.return_status) + '» بعد رفع الإقرار الموقّع';
        else if (r.in_handover_id) { html = '<span class="label label-default">اترجع</span>'; sub = dt(r.returned_at) + ' بسند <a href="#" data-act="handover" data-id="' + r.in_handover_id + '">' + esc(r.in_doc_no) + '</a> · دلوقتي: ' + esc(r.item_status); }
        else if (r.item_status === ST.sign) sub = 'مستني توقيع إقرار الاستلام';
        return html + (sub ? '<small class="st-sub">' + sub + '</small>' : '');
    }
    function isAssigned(s) { return s === ST.sign || s === ST.service || s === ST.maint; }

    // التوقيع ورقي بس: السند موقّع لما الإقرار الموقّع يترفع عليه (at = توقيع قديم قبل إلغاء التوقيع الإلكتروني)
    function ackLabel(at, paper) {
        if (paper) return '<span class="label label-paper" title="تاريخ التوقيع ' + esc(paper) + '"><i class="fa fa-file-pdf-o"></i> موقّع — الإقرار مرفوع</span>';
        if (at) return '<span class="label label-success" title="' + esc(at) + '"><i class="fa fa-check"></i> موقّع (قديم)</span>';
        return '<span class="label label-warning"><i class="fa fa-clock-o"></i> بانتظار التوقيع</span>';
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
        $m.removeData('handover hfp');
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

    function ackToggle() {
        return fToggle('ack', 'توقيع الموظف', [['', 'الكل', 'all'], ['signed', 'موقّع (الإقرار مرفوع)', 'on'], ['pending', 'بانتظار التوقيع', 'off']], '');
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
            ' <small class="info-label">(بتتحدد من إعدادات الأصناف)</small></div>' + fields.map(function (f) {
                var k = f.key, kind = fieldKindOf(f), n = 'sf_' + k, v = function (name) { return esc(keep[name] || ''); }, body;
                if (kind === 'number' || kind === 'date') {
                    var type = kind === 'date' ? 'date' : 'number';
                    body = '<div class="filter-field f-dates"><span class="info-label">من</span><input class="form-control sf" type="' + type + '" name="' + n + '__from" value="' + v(n + '__from') + '"' + (type === 'number' ? ' step="any" dir="ltr"' : '') + '>' +
                        '<span class="info-label">إلى</span><input class="form-control sf" type="' + type + '" name="' + n + '__to" value="' + v(n + '__to') + '"' + (type === 'number' ? ' step="any" dir="ltr"' : '') + '></div>';
                } else if (kind === 'list' || kind === 'checks') {
                    var opts = (f.options || []).slice();
                    rows.forEach(function (r) { if (r.type !== t) return; [].concat(r.specs && r.specs[k] || []).forEach(function (x) { if (x && opts.indexOf(x) < 0) opts.push(x); }); });
                    body = '<div class="filter-field"><select class="form-control sf" name="' + n + '">' + options(opts, keep[n] || '', kind === 'checks' ? 'الكل (أي حاجة)' : 'الكل') + '</select></div>';
                } else {
                    var sug = (f.suggest || []).slice();
                    rows.forEach(function (r) { var x = r.type === t && r.specs && r.specs[k]; if (x && typeof x === 'string' && sug.indexOf(x) < 0) sug.push(x); });
                    body = '<div class="filter-field"><input class="form-control sf" name="' + n + '" list="sfl-' + k + '" value="' + v(n) + '" placeholder="اكتب كله أو جزء منه"' + (f.ltr ? ' dir="ltr"' : '') + ' autocomplete="off">' + datalist('sfl-' + k, sug.slice(0, 200)) + '</div>';
                }
                return fItem(esc(f.label) + (kind === 'checks' ? ' <small class="info-label">(اللي فيه)</small>' : ''), '<div class="filter-inline">' + body + clear + '</div>', kind === 'number' || kind === 'date' ? 'fw-dates' : 'fw-select');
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
                cfg.filters + (cfg.tabs ? '<div class="spec-filters-wrap"></div>' : '') + '<div class="filter-actions"><button class="btn btn-success btn-action" type="submit"><span class="glyphicon glyphicon-search"></span> بحث</button>' +
                ' <button class="btn btn-danger btn-action" type="reset"><i class="fa fa-times"></i> مسح الكل</button></div></form></div></div>';
        }
        html += '<div class="box box-table"><div class="table-toolbar"><span class="records"></span><span class="toolbar-extra">' + (cfg.toolbar || '') + '</span></div>' +
            '<div class="table-scroll"><table class="table table-bordered table-hover data-table"><thead><tr></tr></thead><tbody></tbody></table></div>' +
            '<div class="pager-wrap"></div></div>';
        var $c = $('#content').html(html);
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
        function countFilters() {
            var n = 0, $f = $c.find('form.filters');
            $f.find('input[type=text], input:not([type]), select').not('.sf').each(function () { if ($(this).val()) n++; });
            $f.find('.spec-filters .filter-item').each(function () { if ($(this).find('.sf').filter(function () { return this.value !== ''; }).length) n++; });
            if ($f.find('[name=from]').val() || $f.find('[name=to]').val()) n++;
            $f.find('.f-toggle').each(function () { if (!$(this).find('input:checked').prop('defaultChecked')) n++; });
            $c.find('.f-count').html(n ? '<span class="badge">' + n + ' فلتر</span>' : '');
        }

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
        $c.on('change', 'form.filters select:not(.sf), form.filters input[type=date]:not(.sf)', function () { load(); });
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
            if (v) copyText(v, $(this)); else toast('الخانة فاضية', 'warning');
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
            var kpi = function (num, lbl, icon, href, preset) {
                return '<a class="vs-kpi' + (num ? '' : ' zero') + '" href="' + (href || '#') + '"' + (preset ? " data-preset='" + esc(JSON.stringify(preset)) + "'" : '') + '><span class="num">' + esc(num) + '</span><span class="lbl"><i class="fa ' + icon + '"></i> ' + esc(lbl) + '</span></a>';
            };
            var html = '<div class="page-head"><h3><i class="fa fa-dashboard"></i> لوحة المتابعة</h3><div class="page-actions">' +
                (canEdit() ? '<button class="btn btn-primary btn-action" data-act="assign"><i class="fa fa-plus"></i> تسليم عهدة جديدة</button>' : '') + '</div></div>';
            var dashTypes = typeKeys().filter(function (t) { return activeKeys().indexOf(t) >= 0 || d.by_type.some(function (x) { return x.type === t && x.total > 0; }); });
            if (dashTypes.length > 1) html += '<div class="type-kpis">' + dashTypes.map(function (t) {
                var r = d.by_type.filter(function (x) { return x.type === t; })[0] || { total: 0, assigned: 0, available: 0 };
                return '<a class="type-kpi type-' + t + '" style="border-right-color:' + typeColor(t) + '" href="#custody" data-tab-link="' + t + '"><i class="fa ' + typeDef(t).icon + '" style="color:' + typeColor(t) + '"></i><div><b>' + esc(typeDef(t).plural) + '</b>' +
                    '<span>' + r.assigned + ' في الخدمة · ' + r.available + ' في المخزن · ' + r.total + ' إجمالي</span></div></a>';
            }).join('') + '</div>';
            if (d.maint_new && has('maint')) html += '<a class="maint-alert" href="#maintenance" data-preset=\'' + esc(JSON.stringify({ status: 'new' })) + '\'><i class="fa fa-wrench"></i> فيه <b>' + d.maint_new +
                '</b> طلب صيانة جديد من الموظفين مستني ردك <span class="btn btn-warning btn-xs btn-action">عرض الطلبات</span></a>';
            setMaintBadge(d.maint_new);
            if (d.life && (d.life.soon || d.life.expired)) html += '<a class="maint-alert life-alert" href="#items" data-preset=\'' + esc(JSON.stringify({ life: 'alert' })) + '\'><i class="fa fa-hourglass-end"></i> <span>' +
                (d.life.expired ? '<b>' + d.life.expired + '</b> ' + nItems(d.life.expired) + ' خلص عمره الافتراضي' : '') + (d.life.expired && d.life.soon ? ' و' : '') +
                (d.life.soon ? '<b>' + d.life.soon + '</b> ' + nItems(d.life.soon) + ' هيخلص عمره الافتراضي خلال ' + esc(lifeText(S.meta.life_warn_months)) : '') + ' — محتاجين تجديد أو إحلال</span>' +
                '<span class="btn btn-danger btn-xs btn-action">عرض الأصناف</span></a>';
            html += '<div class="vs-kpi-grid kpi-6">' +
                kpi(d.items_total, hasOrgTypes() ? 'إجمالي أصناف العهد' : 'إجمالي الأصناف', 'fa-cubes', '#items') +
                // في الخدمة وجاري التوقيع في بوكس واحد: الاتنين مع الموظفين، والفرق إن الإقرار الموقّع لسه مارفعش
                (function () {
                    var sv = st[ST.service] || 0, sg = st[ST.sign] || 0, part = function (n, lbl, icon, status) {
                        return '<a href="#custody" data-preset=\'' + esc(JSON.stringify({ item_status: status })) + '\'><i class="fa ' + icon + '"></i> <b>' + n + '</b> ' + lbl + '</a>';
                    };
                    return '<div class="vs-kpi kpi-split' + (sv + sg ? '' : ' zero') + '"><span class="num">' + (sv + sg) + '</span><span class="lbl"><i class="fa fa-user"></i> مع الموظفين</span>' +
                        '<span class="kpi-parts">' + part(sv, 'في الخدمة', 'fa-check', ST.service) + part(sg, 'جاري التوقيع', 'fa-pencil', ST.sign) + '</span></div>';
                })() +
                kpi(st[ST.store] || 0, 'في المخزن', 'fa-archive', '#items', { status: ST.store }) +
                kpi(st[ST.maint] || 0, 'جاري الصيانة', 'fa-wrench', '#custody', { item_status: ST.maint }) +
                kpi((st[ST.scrap] || 0) + (st[ST.lost] || 0), 'هالك / مفقودة', 'fa-exclamation-triangle', '#items') +
                kpi(d.employees_with_custody, 'موظفين لديهم عهدة', 'fa-users', '#custody') +
                kpi(money(d.active_value), 'قيمة العهد القائمة', 'fa-money', '#custody') +
                '</div>';
            // أصول المؤسسة (كراسي، مكاتب…): سجل بس، فليها ملخص لوحدها
            if (hasOrgTypes() && d.org) {
                var os = d.org.by_status || {}, ok = function (num, lbl, icon, status) {
                    return '<a class="vs-kpi' + (num ? '' : ' zero') + '" href="#custody" data-asset-kind="org"' + (status ? ' data-org-status="' + esc(status) + '"' : '') + '><span class="num">' + esc(num) + '</span><span class="lbl"><i class="fa ' + icon + '"></i> ' + esc(lbl) + '</span></a>';
                };
                html += '<div class="vs-group-label"><i class="fa fa-building-o"></i> أصول المؤسسة</div><div class="vs-kpi-grid kpi-3">' +
                    ok(d.org.total, 'إجمالي أصول المؤسسة', 'fa-building-o') + ok(os[ST.service] || 0, 'في الخدمة', 'fa-check', ST.service) + ok(os[ST.store] || 0, 'في المخزن', 'fa-archive', ST.store) +
                    ok(os[ST.maint] || 0, 'جاري الصيانة', 'fa-wrench', ST.maint) + ok((os[ST.scrap] || 0) + (os[ST.lost] || 0), 'هالك / مفقودة', 'fa-exclamation-triangle') +
                    ok(money(d.org.value), 'قيمة أصول المؤسسة', 'fa-money') + '</div>';
            }
            html += '<div class="dash-grid' + (dashTypes.length > 1 ? '' : ' single') + '">';
            if (dashTypes.length > 1) html += '<div class="vs-chart-card"><div class="vs-group-label">الأصناف حسب النوع</div>' + barTable(d.by_type.map(function (c) {
                return { name: c.name, value: +c.total, part: +c.assigned, note: c.assigned + ' في الخدمة · ' + c.available + ' في المخزن' };
            })) + '</div>';
            html += '<div class="vs-chart-card"><div class="vs-group-label">العهد القائمة حسب القسم</div>' + barTable(d.by_department.map(function (c) {
                return { name: c.name, value: +c.n, note: c.n + ' صنف — ' + money(c.value) };
            })) + '</div>';
            html += '</div>';
            html += '<div class="vs-chart-card"><div class="vs-group-label">آخر السندات</div><div class="table-scroll"><table class="table table-bordered table-condensed">' +
                '<thead><tr><th>رقم السند</th><th>النوع</th><th>الموظف</th><th>التاريخ</th><th>عدد الأصناف</th><th>التوقيع</th><th></th></tr></thead><tbody>' +
                (d.recent.length ? d.recent.map(function (h) {
                    return '<tr class="' + (h.type === 'out' ? 'row-new' : 'row-maint') + '"><td class="key">' + esc(h.doc_no) + '</td><td>' + (h.type === 'out' ? 'تسليم' : 'مرتجع') + '</td><td>' + esc(h.employee_name) +
                        '</td><td>' + esc(h.doc_date) + '</td><td>' + h.items_count + '</td><td>' + ackLabel(h.ack_at, h.paper_signed_on) + '</td><td><button class="btn btn-default btn-xs" data-act="handover" data-id="' + h.id + '"><i class="fa fa-eye"></i> عرض</button></td></tr>';
                }).join('') : '<tr><td colspan="7" class="empty">لا توجد سندات بعد</td></tr>') + '</tbody></table></div></div>';
            $('#content').html(html);
        });
    };

    function barTable(list) {
        if (!list.length) return '<div class="vs-chart-empty">لا توجد بيانات</div>';
        var max = Math.max.apply(null, list.map(function (r) { return r.value; })) || 1;
        return '<div class="bars">' + list.map(function (r) {
            var w = Math.round(r.value / max * 100), pw = r.part !== undefined ? Math.round(r.part / max * 100) : null;
            return '<div class="bar-row"><div class="bar-name">' + esc(r.name) + '</div><div class="vs-bar-track"><div class="vs-bar-fill bar-total" style="width:' + w + '%"></div>' + (pw !== null ? '<div class="vs-bar-fill ok bar-part" style="width:' + pw + '%"></div>' : '') +
                '</div><div class="bar-note">' + esc(r.note) + '</div></div>';
        }).join('') + '</div>';
    }

    // صفحة الأصول: «العهد» (اللي بيتسلم لموظفين بسندات) و«أصول المؤسسة» (كراسي ومكاتب… سجل بس)
    function assetSwitch(kind) {
        if (!hasOrgTypes()) return '';
        var b = function (k, icon, lbl, sub) { return '<a href="#custody" class="as-tab' + (k === kind ? ' on' : '') + '" data-asset-kind="' + k + '"><i class="fa ' + icon + '"></i><span><b>' + lbl + '</b><small>' + sub + '</small></span></a>'; };
        return '<div class="asset-switch">' + b('custody', 'fa-user', 'العهد', 'بتتسلّم للموظفين بسند تسليم ومرتجع') + b('org', 'fa-building-o', 'أصول المؤسسة', 'ملك المؤسسة ومابتتسلمش لحد: كراسي، مكاتب، كنب…') + '</div>';
    }
    $(document).on('click', '[data-asset-kind]', function (e) {
        e.preventDefault();
        S.assetKind = $(this).data('asset-kind');
        if ($(this).data('org-status')) S.preset = { view: 'custody', values: { status: $(this).data('org-status') } };
        if (location.hash === '#custody') route(); else location.hash = 'custody';
    });

    views.custody = function () {
        if (S.assetKind === 'org' && hasOrgTypes()) return orgAssetsView();
        var check = canEdit() ? '<th><input type="checkbox" class="check-all"></th>' : '';
        current = listView({
            title: 'الأصول', icon: 'fa-cubes', action: 'custody.list', tabs: true, tabFilter: function (t) { return !isOrg(t); }, before: assetSwitch('custody'),
            actions: canEdit() ? '<button class="btn btn-primary btn-action" data-act="assign"><i class="fa fa-plus"></i> تسليم عهدة جديدة</button>' : '',
            filters:
                fText('emp', 'الموظف', 'اسم الموظف أو كوده') +
                fSelect('department', 'القسم', options(S.lookups.departments, '', 'كل الأقسام')) +
                fText('code', 'كود الأصل', 'مثال: LT-00012', true) +
                fText('serial', keyLabel(''), 'اكتب الرقم كله أو جزء منه', true) +
                fText('item', 'الصنف', 'الماركة أو الموديل أو أي مواصفة') +
                fText('doc', 'رقم السند', 'سند التسليم أو المرتجع', true) +
                fToggle('item_status', 'حالة العهدة', [['', 'الكل', 'all'], [ST.sign, ST.sign, 'off'], [ST.service, ST.service, 'on'], [ST.maint, ST.maint, 'off']], '') +
                fToggle('state', 'التسليم', [['all', 'الكل', 'all'], ['active', 'مع الموظف دلوقتي', 'on'], ['returned', 'المرتجعة', 'off']], 'active') +
                ackToggle() +
                fDates('تاريخ التسليم'),
            toolbar: (canEdit() ? '<button class="btn btn-warning btn-sm btn-action" data-act="return-selected"><i class="fa fa-undo"></i> مرتجع المحدد</button> ' +
                '<button class="btn btn-primary btn-sm btn-action" data-act="transfer-selected"><i class="fa fa-random"></i> نقل المحدد لموظف آخر</button> ' : '') +
                '<button class="btn btn-success btn-sm btn-action" data-export="custody"><i class="fa fa-file-excel-o"></i> اكسيل</button>',
            head: function (t) {
                return check + '<th>الموظف</th><th>القسم</th><th>كود الأصل</th>' + (t ? '<th>الصنف</th>' + typeHeads(t) : '<th>النوع</th><th>الصنف</th><th>' + keyLabel('') + '</th><th>المواصفات والملحقات</th>') +
                    '<th>حالة العهدة</th><th>تاريخ التسليم</th><th>سند التسليم</th><th>التوقيع</th>';
            },
            row: function (r, t) {
                var active = !r.in_handover_id, inMaint = active && r.item_status === ST.maint;
                return '<tr class="' + (active || +r.pending_return ? '' : 'row-returned') + (r.item_status === ST.lost ? ' row-lost' : '') + '">' +
                    (canEdit() ? '<td>' + (active ? '<input type="checkbox" class="row-check" value="' + r.id + '" data-emp="' + r.employee_id + '"' + (inMaint ? ' disabled title="الجهاز جاري الصيانة، ومينفعش مرتجع أو نقل لحد ما الـ IT يخلّص"' : '') + '>' : '') + '</td>' : '') +
                    '<td><a href="#" data-act="employee" data-id="' + r.employee_id + '">' + esc(r.employee_name) + '</a></td><td>' + esc(r.department || '-') + '</td>' +
                    '<td class="key"><a href="#" data-act="item" data-id="' + r.item_id + '">' + esc(r.code) + '</a></td>' +
                    (t ? '<td>' + esc(r.item_name) + '</td>' + typeCells(r, t)
                        : '<td>' + typeBadge(r) + '</td><td>' + esc(r.item_name) + '</td><td dir="ltr">' + esc(r.serial_no || '-') + '</td><td class="details-cell">' + itemDetails(r) + '</td>') +
                    '<td>' + custodyStatusCell(r) + '</td>' +
                    '<td>' + esc(r.assigned_at) + '</td>' +
                    '<td><a href="#" data-act="handover" data-id="' + r.out_handover_id + '">' + esc(r.out_doc_no) + '</a></td><td>' + ackLabel(r.out_ack_at, r.out_paper_on) + '</td></tr>';
            },
            init: function ($c) {
                $c.on('change', '.check-all', function () { $c.find('.row-check:not(:disabled)').prop('checked', this.checked); });
                // مسار حالة العهدة: عدد الأصناف في كل حالة، وبالضغط بيفلتر (المخزن والهالك والمفقود في صفحة الأصناف)
                $c.find('.page-head').after('<div class="status-path"></div>');
                var drawPath = function () {
                    api('items.status_counts', null, 'GET', true).then(function (n) {
                        var cur = $c.find('[name=item_status]:checked').val() || '';
                        var step = function (s, onPage) {
                            var x = STATUS_STYLE[s];
                            return '<a class="sp-step ' + x[0] + (onPage && cur === s ? ' active' : '') + '" href="' + (onPage ? '#custody' : '#items') + '" data-sp="' + (onPage ? s : '') + '"' +
                                (onPage ? '' : " data-preset='" + esc(JSON.stringify({ status: s })) + "'") + '><i class="fa ' + x[1] + '"></i><b>' + (n[s] || 0) + '</b><span>' + esc(s) + '</span></a>';
                        };
                        $c.find('.status-path').html('<div class="sp-main">' + step(ST.store) + '<i class="fa fa-arrow-left sp-arrow"></i>' + step(ST.sign, true) +
                            '<i class="fa fa-arrow-left sp-arrow"></i>' + step(ST.service, true) +
                            '<i class="fa fa-exchange sp-arrow"></i>' + step(ST.maint, true) + '</div><div class="sp-end"><span class="info-label">بالمرتجع بيرجع المخزن، أو:</span>' + step(ST.scrap) + step(ST.lost) + '</div>');
                    });
                };
                drawPath();
                $c.on('click', '.sp-step[data-sp]', function (e) {
                    var s = $(this).data('sp');
                    if (!s) return;
                    e.preventDefault();
                    var $in = $c.find('[name=item_status][value="' + (($c.find('[name=item_status]:checked').val() === s) ? '' : s) + '"]');
                    $c.find('[name=state][value=active]').prop('checked', true).closest('.f-toggle').find('label').each(function () { $(this).toggleClass('active', $(this).find('input').prop('checked')); });
                    $in.prop('checked', true).trigger('change');
                });
                $c.on('change', '[name=item_status]', function () { setTimeout(drawPath); });
            }
        });
    };

    function selectedCustody() {
        var ids = [], emp = null, mixed = false;
        $('#content .row-check:checked').each(function () {
            ids.push(+this.value);
            if (emp !== null && emp !== $(this).data('emp')) mixed = true;
            emp = $(this).data('emp');
        });
        if (!ids.length) { toast('حدد الأصناف أولًا', 'warning'); return null; }
        if (mixed) { toast('حدد أصناف موظف واحد فقط', 'warning'); return null; }
        var rows = current.rows().filter(function (r) { return ids.indexOf(+r.id) >= 0; });
        return rows;
    }

    function orgAssetsView() {
        var orgActive = activeKeys().filter(isOrg);
        current = listView({
            title: 'الأصول', icon: 'fa-cubes', action: 'items.list', params: { kind: 'org' }, tabs: true, tabKey: 'org.list', tabFilter: isOrg, before: assetSwitch('org'),
            actions: canEdit() ? orgActive.map(function (t) {
                return '<button class="btn btn-primary btn-action" data-act="item-edit" data-type="' + t + '"><i class="fa fa-plus"></i> إضافة ' + esc(typeDef(t).label) + '</button>';
            }).join(' ') : '',
            filters:
                fText('code', 'كود الأصل', 'مثال: CH-00012', true) +
                fText('item', 'الأصل', 'الاسم أو الموديل أو أي مواصفة') +
                fSelect('status', 'الحالة', options(S.meta.org_statuses, '', 'كل الحالات')) +
                fSelect('location', 'المكان / المخزن', options(S.lookups.locations, '', 'كل الأماكن')) +
                lifeToggle(),
            toolbar: '<button class="btn btn-success btn-sm btn-action" data-export="items"><i class="fa fa-file-excel-o"></i> اكسيل</button>',
            head: function (t) {
                return '<th>كود الأصل</th>' + (t ? '<th>الأصل</th>' + typeHeads(t) : '<th>النوع</th><th>الأصل</th><th>المواصفات</th>') +
                    '<th>تاريخ الشراء</th><th>القيمة</th><th>العمر الافتراضي والإهلاك</th><th>الحالة الفنية</th><th>الحالة</th><th>المكان</th><th>إجراءات</th>';
            },
            row: function (i, t) {
                var lost = i.status === ST.lost;
                return '<tr class="' + (lost ? 'row-lost' : i.life_alert ? 'row-life-' + i.life_state : '') + '"><td class="key">' + esc(i.code) + '</td>' +
                    (t ? '<td>' + esc(i.name) + '</td>' + typeCells(i, t) : '<td>' + typeBadge(i) + '</td><td>' + esc(i.name) + '</td><td class="details-cell">' + itemDetails(i) + '</td>') +
                    '<td>' + (i.purchase_date ? '<bdi>' + esc(i.purchase_date) + '</bdi>' : '-') + '</td><td>' + money(i.value) + '</td><td>' + lifeCell(i) + '</td><td>' + esc(i.item_condition) + '</td><td>' + statusLabel(i.status) + '</td><td>' + esc(i.location || '-') + '</td>' +
                    '<td class="nowrap"><button class="btn btn-default btn-xs" data-act="item" data-id="' + i.id + '"><i class="fa fa-history"></i> السجل</button> ' +
                    (lost ? (isAdmin() ? '<button class="btn btn-default btn-xs" data-act="item-restore" data-id="' + i.id + '" data-code="' + esc(i.code) + '"><i class="fa fa-undo"></i> إرجاع للمخزن</button>' : '') :
                        (canEdit() ? '<button class="btn btn-primary btn-xs" data-act="item-edit" data-id="' + i.id + '"><i class="fa fa-pencil"></i> تعديل</button> ' : '') +
                        (canDelete() ? '<button class="btn btn-danger btn-xs" data-act="item-delete" data-id="' + i.id + '"><i class="fa fa-trash"></i></button>' : '')) + '</td></tr>';
            },
            init: function ($c) {
                // ملخص أصول المؤسسة: العدد في كل حالة، وبالضغط بيفلتر
                $c.find('.asset-switch').after('<div class="status-path org-path"></div>');
                api('items.status_counts', { kind: 'org' }, 'GET', true).then(function (n) {
                    $c.find('.org-path').html(S.meta.org_statuses.map(function (st) {
                        var x = STATUS_STYLE[st];
                        return '<a class="sp-step ' + x[0] + '" href="#" data-org-st="' + esc(st) + '"><i class="fa ' + x[1] + '"></i><b>' + (n[st] || 0) + '</b><span>' + esc(st) + '</span></a>';
                    }).join(''));
                });
                $c.on('click', '[data-org-st]', function (e) {
                    e.preventDefault();
                    var v = $(this).data('org-st'), $s = $c.find('form.filters [name=status]');
                    $s.val($s.val() === v ? '' : v).trigger('change');
                });
            }
        });
    }

    views.items = function () {
        current = listView({
            title: 'سجل الأصناف', icon: 'fa-list-alt', action: 'items.list', tabs: true,
            actions: canEdit() ? activeKeys().map(function (t) {
                return '<button class="btn btn-primary btn-action" data-act="item-edit" data-type="' + t + '"><i class="fa fa-plus"></i> إضافة ' + esc(typeDef(t).label) + '</button>';
            }).join(' ') : '',
            filters:
                fText('code', 'كود الأصل', 'مثال: LT-00012', true) +
                fText('item', 'الصنف', 'الماركة أو الموديل أو أي مواصفة') +
                fText('serial', keyLabel(''), 'اكتب الرقم كله أو جزء منه', true) +
                fSelect('status', 'الحالة', options(S.meta.statuses, '', 'كل الحالات')) +
                fText('holder', 'في عهدة', 'اسم الموظف أو كوده') +
                fSelect('location', 'المكان / المخزن', options(S.lookups.locations, '', 'كل الأماكن')) +
                lifeToggle(),
            toolbar: '<button class="btn btn-success btn-sm btn-action" data-export="items"><i class="fa fa-file-excel-o"></i> اكسيل</button>',
            head: function (t) {
                return '<th>كود الأصل</th>' + (t ? '<th>الصنف</th>' + typeHeads(t) : '<th>النوع</th><th>الصنف</th><th>' + keyLabel('') + '</th><th>المواصفات والملحقات</th>') +
                    '<th>القيمة</th><th>العمر الافتراضي</th><th>الحالة الفنية</th><th>الحالة</th><th>في عهدة</th><th>إجراءات</th>';
            },
            row: function (i, t) {
                var lost = i.status === ST.lost;
                return '<tr class="' + (lost ? 'row-lost' : i.life_alert ? 'row-life-' + i.life_state : '') + '"><td class="key">' + esc(i.code) + '</td>' +
                    (t ? '<td>' + esc(i.name) + '</td>' + typeCells(i, t)
                        : '<td>' + typeBadge(i) + '</td><td>' + esc(i.name) + '</td><td dir="ltr">' + esc(i.serial_no || '-') + '</td><td class="details-cell">' + itemDetails(i) + '</td>') +
                    '<td>' + money(i.value) + '</td><td>' + lifeCell(i) + '</td><td>' + esc(i.item_condition) + '</td><td>' + statusLabel(i.status) + '</td><td>' +
                    (i.holder_id ? '<a href="#" data-act="employee" data-id="' + i.holder_id + '">' + esc(i.holder_name) + '</a><br><small class="info-label">منذ ' + dt(i.assigned_at) + '</small>' : isOrg(i.type) ? '<small class="info-label"><i class="fa fa-building-o"></i> أصل مؤسسة</small>' : '-') +
                    '</td><td class="nowrap"><button class="btn btn-default btn-xs" data-act="item" data-id="' + i.id + '"><i class="fa fa-history"></i> السجل</button> ' +
                    // المفقودة: مفيش أي إجراء غير إن مدير النظام يرجعها للمخزن
                    (lost ? (isAdmin() ? '<button class="btn btn-default btn-xs" data-act="item-restore" data-id="' + i.id + '" data-code="' + esc(i.code) + '"><i class="fa fa-undo"></i> إرجاع للمخزن</button>' : '') :
                    (canEdit() ? '<button class="btn btn-primary btn-xs" data-act="item-edit" data-id="' + i.id + '"><i class="fa fa-pencil"></i> تعديل</button> ' : '') +
                    (canEdit() && i.status === ST.store && !isOrg(i.type) ? '<button class="btn btn-success btn-xs" data-act="assign" data-item="' + i.id + '"><i class="fa fa-share"></i> تسليم</button> ' : '') +
                    (canDelete() ? '<button class="btn btn-danger btn-xs" data-act="item-delete" data-id="' + i.id + '"><i class="fa fa-trash"></i></button>' : '')) + '</td></tr>';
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
                '<p class="info-label">هنا بتحدد أنواع الأصول، ولكل نوع البيانات اللي بتتسجل له. النوع يا إما <b>عهدة</b> بتتسلّم لموظف بسند (لاب توب، موبايل…)، يا إما <b>أصل مؤسسة</b> مابيتسلمش لحد (كراسي، مكاتب، كنب…) وبيتسجل بقيمته وإهلاكه وحالته. الصنف المتوقف مابيظهرش في الإضافة ولا التسليم، والأصناف القديمة منه بتفضل محفوظة.</p>' +
                '<div class="box box-table"><div class="table-scroll"><table class="table table-bordered data-table types-table"><thead><tr>' +
                '<th>الترتيب</th><th>الصنف</th><th>المتابعة</th><th>المجموعة</th><th>بادئة الكود</th><th>الحقول</th><th>العمر الافتراضي</th><th>المتسجل منه</th><th>الحالة</th><th>إجراءات</th></tr></thead><tbody>' +
                types.map(function (t, i) {
                    return '<tr class="' + (t.active ? '' : 'row-returned') + '"><td class="nowrap">' +
                        '<button class="btn btn-default btn-xs" data-act="type-move" data-key="' + t.key + '" data-dir="-1"' + (i ? '' : ' disabled') + '><i class="fa fa-arrow-up"></i></button> ' +
                        '<button class="btn btn-default btn-xs" data-act="type-move" data-key="' + t.key + '" data-dir="1"' + (i < types.length - 1 ? '' : ' disabled') + '><i class="fa fa-arrow-down"></i></button></td>' +
                        '<td><span class="type-badge" style="background:' + esc(t.color) + '"><i class="fa ' + esc(t.icon) + '"></i> ' + esc(t.label) + '</span><br><small class="info-label">' + esc(t.plural) + '</small></td>' +
                        '<td>' + (t.org ? '<span class="label label-default"><i class="fa fa-building-o"></i> أصل مؤسسة</span>' : '<span class="label label-info"><i class="fa fa-user"></i> عهدة</span>') + '</td>' +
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
                    toast(t.active ? 'اتوقف «' + t.label + '»' : 'اتفعّل «' + t.label + '»');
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
            (f.system ? '<small class="info-label">حقل أساسي: بيه بيتعرّف الصنف ومايتكررش</small>' : '') + (f.has_rule ? '<small class="info-label">عليه شرط تحقق جاهز</small>' : '') + '</td>' +
            cb('f-required', f.required) + cb('f-in_name', f.in_name, f.kind === 'checks', 'الاختيار المتعدد مايدخلش في الاسم') + cb('f-in_summary', f.in_summary) + cb('f-in_columns', f.in_columns) + cb('f-in_filters', f.in_filters) + cb('f-ltr', f.ltr) +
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
            fg(12, 'نوع الأصل', '<div class="org-pick"><label class="radio-inline"><input type="radio" name="org" value="0"' + (t.org ? '' : ' checked') + '> <b><i class="fa fa-user"></i> عهدة</b> <small class="info-label">بيتسلّم لموظف بسند تسليم ويرجع بسند مرتجع (لاب توب، موبايل، شريحة…)</small></label>' +
                '<label class="radio-inline"><input type="radio" name="org" value="1"' + (t.org ? ' checked' : '') + '> <b><i class="fa fa-building-o"></i> أصل مؤسسة</b> <small class="info-label">ملك المؤسسة ومابيتسلمش لحد (كراسي، مكاتب، كنب…): سجل بقيمته وإهلاكه وعمره الافتراضي وحالته</small></label></div>') +
            fg(4, 'الحالة', '<div class="checkbox"><label><input type="checkbox" name="active"' + (t.active ? ' checked' : '') + '> مفعّل (يظهر في الإضافة والتسليم)</label></div>') +
            fg(4, 'العمر الافتراضي المعتاد', lifeInput(t.life_months) + '<small class="info-label">للإهلاك والتنبيه قبل ما يخلص. أي صنف تقدر تغيّر عمره من فورم الصنف</small>') +
            '<div class="col-xs-12"><div class="vs-group-label"><i class="fa fa-list"></i> الحقول (البيانات اللي بتتسجل لكل صنف من النوع ده)</div>' +
            (t.items_count ? '<div class="alert alert-warning small">عليه ' + t.items_count + ' صنف متسجل. تغيير اسم الحقل أو ترتيبه آمن. حذف حقل أو تغيير نوعه بيخفي بياناته القديمة من الشاشات، لكن مابيمسحهاش.</div>' : '') +
            '<div class="table-scroll"><table class="table table-bordered table-condensed type-fields"><thead><tr><th></th><th>اسم الحقل</th><th>النوع والاختيارات</th>' +
            '<th>مطلوب</th><th>في اسم الصنف</th><th>في المواصفات</th><th>عمود في الجدول</th><th>فلتر</th><th>إنجليزي / أرقام</th><th></th></tr></thead><tbody>' +
            t.fields.map(function (f) { return typeFieldRow(f, d); }).join('') + '</tbody></table></div>' +
            '<button type="button" class="btn btn-success btn-sm btn-action" id="tpAddField"><i class="fa fa-plus"></i> إضافة حقل</button>' +
            '<p class="info-label small" style="margin-top:8px">«في اسم الصنف»: الحقول اللي بيتكوّن منها الاسم (مثلًا الماركة + الموديل). «في المواصفات»: بتظهر في عمود المواصفات وفي السند المطبوع. «عمود في الجدول»: عمود لوحده لما تختار تبويب الصنف. «فلتر»: بيظهر له فلتر في صفحة العهد والأصناف لما تختار تبويب الصنف.</p></div></form>';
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
            if ($r.data('key') && t.items_count && !window.confirm('الحقل ده عليه بيانات في أصناف متسجلة. لو حذفته، البيانات دي هتختفي من الشاشات (مش هتتمسح). متأكد؟')) return;
            $r.remove();
        });
        $m.find('#btnSave').on('click', function () {
            var $f = $m.find('#typeForm');
            if (!$f[0].checkValidity()) { $f[0].reportValidity(); return; }
            var v = formData($f);
            var def = { label: v.label, plural: v.plural, group: v.group, prefix: v.prefix, icon: icon, color: color, active: v.active, org: v.org === '1' ? 1 : 0, life_months: lifeValue($f) || 0,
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
                return '<tr><td class="nowrap">' + esc(l.created_at) + '</td><td>' + esc(l.user_name || 'الموظف (توقيع قديم)') +
                    (l.impersonator_name ? '<div class="text-muted small"><i class="fa fa-user-secret"></i> بالنيابة بواسطة: ' + esc(l.impersonator_name) + '</div>' : '') +
                    '</td><td>' + esc(l.action) + '</td><td>' + esc(l.details || '') + '</td></tr>';
            }
        });
    };

    // ------------------------------------------------------------ استيراد وتصدير Excel
    // التصدير والقالب بنفس الأوراق والأعمدة. الاستيراد: معاينة على السيرفر الأول، ومفيش حفظ غير بعد التأكيد

    views.data = function () {
        current = null;
        var admin = isAdmin();
        var html = '<div class="page-head"><h3><i class="fa fa-file-excel-o"></i> استيراد وتصدير Excel</h3></div><div class="dx-cards">' +
            '<div class="dx-card"><h4><i class="fa fa-download"></i> تصدير البيانات Excel</h4>' +
            '<p>ملف واحد فيه كل بيانات النظام في أوراق منفصلة: الموظفين، والأصناف بأنواعها (' + esc(typeKeys().map(function (t) { return typeDef(t).label; }).join('، ')) +
            ')، والعهد، والسندات وحالة توقيعها للمراجعة.</p>' +
            '<a class="btn btn-success btn-action" href="api.php?action=data.export"><i class="fa fa-file-excel-o"></i> تصدير البيانات Excel</a></div>' +
            '<div class="dx-card"><h4><i class="fa fa-table"></i> تحميل قالب الاستيراد</h4>' +
            '<p>نفس أوراق وأعمدة التصدير بالظبط من غير بيانات، ومعاه ورقة «تعليمات» فيها الحقول المطلوبة وصيغ التواريخ والقيم المسموحة. ممكن كمان تضيف على ملف التصدير نفسه وترفعه.</p>' +
            '<a class="btn btn-primary btn-action" href="api.php?action=data.template"><i class="fa fa-download"></i> تحميل قالب الاستيراد</a></div>' +
            '<div class="dx-card"><h4><i class="fa fa-upload"></i> استيراد بيانات Excel</h4><form id="dxForm">' +
            '<div class="form-group"><input type="file" class="form-control" id="dxFile" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"></div>' +
            '<div class="radio"><label><input type="radio" name="mode" value="add" checked> <b>إضافة سجلات جديدة فقط</b> — الموجود مابيتغيرش</label></div>' +
            '<div class="radio' + (admin ? '' : ' disabled') + '"><label><input type="radio" name="mode" value="update"' + (admin ? '' : ' disabled') + '> إضافة وتحديث السجلات الموجودة' +
            (admin ? '' : ' <small class="text-muted">(لمدير النظام)</small>') + '</label></div>' +
            '<button type="submit" class="btn btn-warning btn-action" id="dxPreviewBtn"><i class="fa fa-search"></i> معاينة الملف</button>' +
            '<small class="info-label dx-note">مفيش أي حاجة بتتحفظ قبل ما تراجع المعاينة وتضغط «تأكيد الاستيراد».</small></form></div></div>' +
            '<div class="progress" id="dxProgress" style="display:none"><div class="progress-bar progress-bar-success progress-bar-striped active" style="width:0%"></div></div>' +
            '<div id="dxResult"></div>';
        var $c = $('#content').html(html), $res = $c.find('#dxResult');

        // تغيير الملف أو الوضع بيلغي المعاينة القديمة، علشان مايتأكدش ملف أو وضع غير اللي اتعاينوا
        $c.on('change', '#dxFile, [name=mode]', function () { $res.empty(); });
        $c.on('submit', '#dxForm', function (e) {
            e.preventDefault();
            var f = $c.find('#dxFile')[0].files[0];
            if (!f) return toast('اختر ملف Excel الأول', 'danger');
            if (!/\.xlsx$/i.test(f.name)) return toast('الملف لازم يكون Excel بصيغة xlsx', 'danger');
            if (f.size > 10 * 1048576) return toast('حجم الملف أكبر من 10 م.ب', 'danger');
            var fd = new FormData();
            fd.append('file', f, f.name);
            fd.append('mode', $c.find('[name=mode]:checked').val());
            $res.empty();
            var $btn = $c.find('#dxPreviewBtn').prop('disabled', true);
            var $bar = $c.find('#dxProgress').show().find('.progress-bar').css('width', '0%').text('');
            api.onProgress = function (r) { $bar.css('width', Math.round(r * 100) + '%').text(r < 1 ? 'جاري الرفع ' + Math.round(r * 100) + '%' : 'جاري فحص الملف…'); };
            var req = api('data.import_preview', fd);
            api.onProgress = null;
            req.then(function (d) { dxRender($res, d, false); }, function (msg) {
                $res.html('<div class="alert alert-danger"><i class="fa fa-times-circle"></i> ' + esc(msg) + '<br>مفيش أي حاجة اتحفظت.</div>');
            }).always(function () { $c.find('#dxProgress').hide(); $btn.prop('disabled', false); });
        });
    };

    function dxTable(heads, rows) {
        return '<div class="table-scroll"><table class="table table-bordered table-condensed dx-table"><thead><tr>' +
            heads.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>' + rows.join('') + '</tbody></table></div>';
    }

    function dxDiffRows(list) {
        var rows = [];
        list.forEach(function (e) {
            e.changes.forEach(function (c) {
                rows.push('<tr><td>' + esc(e.sheet) + '</td><td class="num">' + esc(e.row) + '</td><td dir="auto">' + esc(e.key) + '</td><td>' + esc(c.col) +
                    '</td><td dir="auto"><span class="dx-old">' + esc(c.old || '(فاضي)') + '</span></td><td dir="auto"><span class="dx-new">' + esc(c['new']) + '</span></td></tr>');
            });
        });
        return rows;
    }

    function dxRender($box, d, done) {
        var s = d.summary, t = s.totals, upd = s.mode === 'update';
        var status;
        if (done) {
            status = '<div class="alert alert-success"><i class="fa fa-check-circle"></i> <b>تم الاستيراد بنجاح.</b> اتضاف ' + t['new'] + ' سجل جديد' + (t.update ? ' واتعدّل ' + t.update + ' سجل' : '') + '.' +
                (d.result && d.result.handovers.length ? '<br>سندات التسليم الجديدة (بانتظار التوقيع): <b dir="ltr">' + esc(d.result.handovers.join('، ')) + '</b>' : '') + '</div>';
        } else if (t.errors) {
            status = '<div class="alert alert-danger"><i class="fa fa-times-circle"></i> <b>الملف فيه ' + t.errors + ' خطأ.</b> صلّح الأخطاء دي في الملف وارفعه تاني. مفيش أي حاجة اتحفظت.</div>';
        } else if (!s.can_commit) {
            status = '<div class="alert alert-info"><i class="fa fa-info-circle"></i> مفيش سجلات جديدة' + (upd ? ' ولا تعديلات' : '') + ' في الملف. كل البيانات موجودة بالفعل في النظام.' +
                (t.ignored ? ' فيه ' + t.ignored + ' سجل موجود بقيم مختلفة، وده مابيتغيرش في وضع «إضافة سجلات جديدة فقط».' : '') + '</div>';
        } else {
            status = '<div class="alert alert-warning"><i class="fa fa-eye"></i> <b>معاينة بس، لسه مفيش حاجة اتحفظت.</b> راجع الجديد' + (upd ? ' والتعديلات' : '') + ' وبعدين اضغط «تأكيد الاستيراد».</div>';
        }
        var html = '<div class="dx-box"><div class="info-label"><i class="fa fa-file-excel-o"></i> ' + esc(d.file_name) + ' — ' + (upd ? 'إضافة وتحديث السجلات الموجودة' : 'إضافة سجلات جديدة فقط') + '</div>' + status;
        var cell = function (n, bad) { return '<td class="num' + (bad && n ? ' num-bad' : '') + '">' + n + '</td>'; };
        html += dxTable(['الورقة', 'جديد', 'موجود بدون تغيير', upd ? 'تعديلات' : 'تعديلات هتتجاهل', 'أخطاء'], s.sheets.map(function (x) {
            return '<tr><td>' + esc(x.name) + '</td>' + cell(x['new']) + cell(x.same) + cell(upd ? x.update : x.ignored) + cell(x.errors, true) + '</tr>';
        }));
        if (s.handovers && !done) html += '<p><i class="fa fa-file-text-o"></i> هيتعمل <b>' + s.handovers + '</b> سند تسليم جديد «بانتظار التوقيع» (سند لكل موظف وتاريخ).</p>';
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
            html += '<details><summary>سجلات موجودة بقيم مختلفة ومش هتتغير (' + t.ignored + ')</summary><p class="info-label">' +
                (upd ? 'سطور العهد المحفوظة جزء من سندات، فمابتتعدلش من الملف.' : 'في وضع «إضافة سجلات جديدة فقط» السجلات الموجودة مابتتغيرش. لو عايز تحدّثها، مدير النظام يختار «إضافة وتحديث السجلات الموجودة».') +
                '</p>' + dxTable(['الورقة', 'الصف', 'الكود', 'العمود', 'القيمة في النظام', 'القيمة في الملف'], dxDiffRows(s.ignored)) + '</details>';
        }
        if (s.truncated) html += '<p class="info-label">القوايم هنا معروضة لحد 300 سجل. التفاصيل كاملة في ملف التقرير.</p>';
        html += '<div class="dx-actions">';
        if (!done && s.can_commit) {
            if (upd) html += '<div class="checkbox dx-agree"><label><input type="checkbox" id="dxAgree"> راجعت التعديلات اللي فوق، وموافق إن القيم الحالية تتغير للقيم الجديدة.</label></div>';
            html += '<button class="btn btn-success btn-action" id="dxCommit"><i class="fa fa-check"></i> تأكيد الاستيراد</button>';
        }
        html += '<a class="btn btn-default btn-action" href="api.php?action=data.import_report&token=' + encodeURIComponent(d.token) + '"><i class="fa fa-download"></i> ' +
            (done ? 'تنزيل تقرير النتيجة' : 'تنزيل تقرير المعاينة') + '</a></div></div>';
        $box.html(html);
        $box.find('#dxCommit').on('click', function () {
            if (upd && !$box.find('#dxAgree').prop('checked')) return toast('علّم إنك راجعت التعديلات الأول', 'danger');
            var what = t['new'] + ' سجل جديد' + (t.update ? ' و' + t.update + ' تعديل' : '') + (s.handovers ? ' و' + s.handovers + ' سند تسليم' : '');
            confirmBox('هيتم حفظ ' + what + ' في النظام. متابعة؟').then(function () {
                $('#modal').modal('hide');
                var $b = $box.find('#dxCommit').prop('disabled', true);
                api('data.import_commit', { token: d.token }).then(function (r) {
                    toast('تم الاستيراد بنجاح');
                    loadLookups();
                    dxRender($box, { token: r.token, file_name: d.file_name, summary: r.summary, result: r.result }, true);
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
                return '<tr><td>' + (n + 1) + '</td>' + typeTd(it) + '<td>' + esc(it.code) + '</td><td>' + esc(it.name) + '</td><td dir="ltr">' + esc(it.serial_no || '-') + '</td><td class="details-cell">' + itemDetails(it) + '</td><td>' + esc(out ? it.condition_out : it.condition_in) +
                    '</td><td>' + esc((out ? it.notes_out : it.notes_in) || '') + '</td></tr>';
            }).join('') + '</tbody></table></div>' +
            (h.notes ? '<p><span class="info-label">ملاحظات:</span> ' + esc(h.notes) + '</p>' : '');
        var cur = currentScan(h);
        if (h.ack_at && !cur) {
            body += '<div class="alert alert-success"><i class="fa fa-check-circle"></i> السند ده اتوقّع قبل إلغاء التوقيع الإلكتروني (' + esc(h.ack_name || '') + ' — ' + dt(h.ack_at) + ')</div>';
        }
        // مسار التسليم: اطبع الإقرار ← الموظف يوقّع ← ارفع الـ Scan ← الأصناف تبقى "في الخدمة"
        if (!cur && !h.ack_at && h.items.some(function (it) { return it.item_status === ST.sign; })) {
            body += '<div class="sign-steps"><b><i class="fa fa-pencil"></i> الأصناف دي «جاري التوقيع»</b>' +
                '<ol><li>اطبع نموذج الإقرار (الزرار تحت) ببيانات الموظف.</li><li>الموظف يوقّع على الإقرار.</li><li>اعمل Scan أو صوّره، وارفعه من «رفع الإقرار الموقّع».</li></ol>' +
                (out ? 'أول ما الإقرار يترفع، حالة العهدة بتتحول أوتوماتيك لـ «في الخدمة».' : 'أول ما الإقرار يترفع، كل صنف بياخد الحالة اللي اخترتها في المرتجع (المخزن / هالك / مفقودة).') + '</div>';
        }
        body += paperBox(h, cur);
        var footer = '<button class="btn btn-default btn-action" data-act="print-h" data-id="' + h.id + '" title="النموذج الأصلي للطباعة والتوقيع، وليس النسخة الموقّعة"><i class="fa fa-print"></i> طباعة نموذج الإقرار</button>' +
            '<button class="btn btn-default btn-action" data-dismiss="modal">إغلاق</button>';
        var $m = modal('<i class="fa fa-file-text-o"></i> ' + (out ? 'سند تسليم عهدة' : 'سند مرتجع عهدة') + ' ' + esc(h.doc_no), body, footer, 'modal-lg');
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
                (canEdit() ? '<button type="button" class="btn btn-warning btn-action" data-act="scan-upload" data-id="' + h.id + '" data-replace="1"><i class="fa fa-pencil-square-o"></i> تصحيح / استبدال المرفق</button>' : '') +
                '</div><small class="info-label">توقيع ورقي موثّق بواسطة المستخدم اللي رفع الملف، وليس توقيعًا إلكترونيًا أو تحققًا آليًا من صحة التوقيع.</small>';
        } else {
            html += '<p class="info-label">لو الموظف وقّع على الإقرار المطبوع، اعمل له Scan أو صوّره وارفعه هنا على السند نفسه.</p>' +
                (canEdit() ? '<button type="button" class="btn btn-success btn-action" data-act="scan-upload" data-id="' + h.id + '"><i class="fa fa-upload"></i> رفع الإقرار الموقّع</button>'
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
            (replace && cur ? '<div class="alert alert-warning"><i class="fa fa-history"></i> الإصدار الحالي (' + cur.version + ') هيفضل محفوظ في سجل الإصدارات، والملف الجديد هيبقى هو الإقرار المعتمد.</div>' : '') +
            '<div class="scan-pick">' +
            '<button type="button" class="btn btn-primary btn-action" id="scanPick"><i class="fa fa-folder-open"></i> اختيار ملفات من الجهاز</button>' +
            '<button type="button" class="btn btn-default btn-action" id="scanCam"><i class="fa fa-camera"></i> تصوير بالكاميرا</button>' +
            '<input type="file" id="scanFiles" accept="application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png" multiple style="display:none">' +
            '<input type="file" id="scanCamInput" accept="image/*" capture="environment" style="display:none">' +
            '</div>' +
            '<div class="scan-limits"><i class="fa fa-info-circle"></i> المسموح: <b>ملف PDF واحد</b> فيه كل الصفحات (حتى ' + L.file_mb + ' م.ب)، أو <b>صور JPG / PNG</b> حتى ' + L.files + ' صورة (حتى ' + L.file_mb + ' م.ب للصورة و' + L.total_mb + ' م.ب إجمالًا). ' +
            'الصور بتتحول بنفس الترتيب لملف PDF واحد. لو بتستخدم سكانر، احفظ الناتج PDF أو صور وارفعه. التصوير بالكاميرا متاح على الموبايل والأجهزة اللي بتدعمه.</div>' +
            '<div id="scanList" class="scan-list"></div>' +
            '<div class="row"><div class="col-sm-6 form-group"><label>تاريخ التوقيع الورقي *</label><input class="form-control" type="date" name="signed_on" required min="' + esc(h.doc_date) + '" max="' + esc(S.meta.today) + '" value="' + esc(S.meta.today) + '">' +
            '<small class="info-label">اليوم اللي الموظف وقّع فيه على الورقة، مش وقت الرفع.</small></div></div>' +
            (replace ? '<div class="form-group"><label>سبب التصحيح أو الاستبدال *</label><textarea class="form-control" name="reason" rows="2" maxlength="500" required placeholder="مثال: الملف الأول ناقص صفحة / الصورة مش واضحة"></textarea></div>' : '') +
            '<div class="form-group"><label>ملاحظات</label><textarea class="form-control" name="notes" rows="2" maxlength="1000"></textarea></div>' +
            '<div class="checkbox scan-confirm"><label><input type="checkbox" name="confirm" value="1" required> أؤكد إن الملف ده يخص ' + esc(who) + '، وفيه توقيع الموظف الفعلي على الإقرار.</label></div>' +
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
                if (k === 'pdf' && files.length) return errs.push('ملف الـ PDF لازم يترفع لوحده. شيل الملفات التانية الأول');
                if (k !== 'pdf' && files.length && files[0].kind === 'pdf') return errs.push('مينفعش تضيف صور مع ملف PDF');
                if (files.length >= L.files) return errs.push('أقصى عدد ' + L.files + ' صورة');
                if (total + file.size > L.total_mb * 1048576) return errs.push('إجمالي الحجم هيعدّي ' + L.total_mb + ' م.ب');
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
            if (!files.length) return showErr('اختر ملف الإقرار الموقّع أو صوّره الأول');
            if (!v.signed_on) return showErr('حدد تاريخ التوقيع الورقي');
            if (v.signed_on < h.doc_date || v.signed_on > S.meta.today) return showErr('تاريخ التوقيع لازم يكون من تاريخ السند لحد النهارده');
            if (replace && !$.trim(v.reason || '')) return showErr('اكتب سبب التصحيح أو الاستبدال');
            if (!+v.confirm) return showErr('أكّد إن الملف يخص هذا السند وفيه توقيع الموظف');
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
                toast(replace ? 'تم حفظ الإصدار الجديد من الإقرار الموقّع' : 'تم حفظ الإقرار الموقّع، والسند بقى موقّع ورقيًا');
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
            (custodyKeys().length > 1 ? '<div class="btn-group" id="asType"><button type="button" class="btn btn-default active" data-type="">الكل</button>' +
            custodyKeys().map(function (t) { return '<button type="button" class="btn btn-default" data-type="' + t + '"><i class="fa ' + typeDef(t).icon + '"></i> ' + esc(typeDef(t).label) + '</button>'; }).join('') +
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
                data: function (p) { return { action: 'items.list', q: p.term || '', status: ST.store, type: asType, kind: 'custody' }; },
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

    function returnDialog(rows, transfer) {
        var body = '<form id="retForm"><p><span class="info-label">الموظف:</span> <b>' + esc(rows[0].employee_name) + '</b></p>' +
            '<div class="sign-steps small">' + (transfer ? 'السيستم هيعمل سند مرتجع من الموظف الحالي، وسند تسليم للموظف الجديد، والأصناف هتبقى «جاري التوقيع» لحد ما ترفع إقرار التسليم الموقّع من الموظف الجديد.'
                : 'بعد الحفظ، الأصناف هتبقى «جاري التوقيع» لحد ما الموظف يوقّع على إقرار المرتجع وترفعه، وبعدها كل صنف بياخد الحالة اللي هتختارها هنا. (الصنف اللي الموظف لسه ماوقّعش على استلامه بيرجع على طول، لأن التسليم كده بيتلغي.)') + '</div>' +
            '<div class="row">' + (transfer ? '<div class="col-sm-6 form-group"><label>نقل إلى الموظف</label><select class="form-control" id="toEmp"></select></div>' : '') +
            '<div class="col-sm-3 form-group"><label>' + (transfer ? 'تاريخ النقل' : 'تاريخ المرتجع') + '</label><input class="form-control" type="date" name="date" value="' + S.meta.today + '" required></div></div>' +
            '<div class="table-scroll"><table class="table table-bordered table-condensed" id="retLines"><thead><tr>' + typeTh() + '<th>كود الأصل</th><th>الصنف</th><th>' + keyLabel('') + '</th><th>الحالة عند الاستلام</th>' +
            (transfer ? '' : '<th>حالة العهدة بعد توقيع المرتجع</th>') + '<th>ملاحظات</th></tr></thead><tbody>' +
            rows.map(function (r) {
                return '<tr data-id="' + r.id + '">' + typeTd(r) + '<td>' + esc(r.code) + '</td><td>' + esc(r.item_name) + (r.accessories_text ? '<br><small class="info-label">الملحقات: ' + esc(r.accessories_text) + '</small>' : '') +
                    '</td><td dir="ltr">' + esc(r.serial_no || '-') + '</td><td><select class="form-control input-sm l-cond">' + options(S.meta.conditions, r.condition_out || 'جيد') + '</select></td>' +
                    (transfer ? '' : '<td><select class="form-control input-sm l-status">' + options(S.meta.manual_statuses, ST.store) + '</select></td>') +
                    '<td><input class="form-control input-sm l-notes"></td></tr>';
            }).join('') + '</tbody></table></div>' +
            '<div class="form-group"><label>ملاحظات السند</label><textarea class="form-control" name="notes" rows="2"></textarea></div></form>';
        var $m = modal(transfer ? '<i class="fa fa-random"></i> نقل عهدة لموظف آخر' : '<i class="fa fa-undo"></i> مرتجع عهدة', body,
            '<button class="btn btn-success btn-action" id="retSave"><i class="fa fa-check"></i> حفظ</button><button class="btn btn-default btn-action" data-dismiss="modal">إلغاء</button>', 'modal-lg');
        if (transfer) employeeSelect($m.find('#toEmp'), { exclude: rows[0].employee_id });
        $m.find('#retSave').on('click', function () {
            var f = formData($m.find('#retForm'));
            var payload = {
                date: f.date, notes: f.notes,
                lines: $m.find('#retLines tbody tr').map(function () {
                    return { custody_id: $(this).data('id'), condition: $(this).find('.l-cond').val(), status: $(this).find('.l-status').val(), notes: $(this).find('.l-notes').val() };
                }).get()
            };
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
                '<div class="table-scroll"><table class="table table-bordered table-condensed"><thead><tr>' + (canEdit() ? '<th></th>' : '') + typeTh() + '<th>كود الأصل</th><th>الصنف</th><th>' + keyLabel('') + '</th><th>المواصفات والملحقات</th><th>القيمة</th><th>تاريخ التسليم</th><th>السند</th><th>التوقيع</th><th>حالة العهدة</th></tr></thead><tbody>' +
                (d.custody.length ? d.custody.map(function (c) {
                    var act = !c.in_handover_id;
                    return '<tr class="' + (act || +c.pending_return ? '' : 'row-returned') + '">' + (canEdit() ? '<td>' + (act ? '<input type="checkbox" class="emp-check" value="' + c.id + '"' + (c.item_status === ST.maint ? ' disabled title="الجهاز جاري الصيانة"' : '') + '>' : '') + '</td>' : '') +
                        typeTd(c) + '<td>' + esc(c.code) + '</td><td>' + esc(c.item_name) + '</td><td dir="ltr">' + esc(c.serial_no || '-') + '</td><td class="details-cell">' + itemDetails(c) + '</td><td>' + money(c.value) + '</td><td>' + esc(c.assigned_at) +
                        '</td><td><a href="#" data-act="handover" data-id="' + c.out_handover_id + '">' + esc(c.out_doc_no) + '</a></td><td>' + ackLabel(c.out_ack_at, c.out_paper_on) + '</td><td>' +
                        custodyStatusCell(c) + '</td></tr>';
                }).join('') : '<tr><td colspan="12" class="empty">لا يوجد سجل عهد لهذا الموظف</td></tr>') + '</tbody></table></div>';
            var acc = d.account;
            body = '<div class="emp-account">' + (acc ? '<i class="fa fa-id-badge"></i> حساب دخول "عهدتي": <b dir="ltr">' + esc(acc.username) + '</b>' + (+acc.active ? '' : ' <span class="label label-default">موقوف</span>')
                : '<i class="fa fa-id-badge"></i> الموظف ملوش حساب دخول لسه' + (has('users') && +e.active ? ' <button class="btn btn-success btn-xs btn-action" id="empAccount"><i class="fa fa-user-plus"></i> إنشاء حساب دخول "عهدتي"</button>' : '')) +
                (d.open_requests ? ' · ' + (has('maint') ? '<a href="#maintenance" data-preset=\'' + esc(JSON.stringify({ emp: e.code || e.name, status: 'open' })) + '\'><i class="fa fa-wrench"></i> ' + d.open_requests + ' طلب صيانة مفتوح</a>'
                    : '<span class="text-warning"><i class="fa fa-wrench"></i> ' + d.open_requests + ' طلب صيانة مفتوح عند الـ IT</span>') : '') + '</div>' + body;
            // يستلم عهدة بس الموظف المتعيّن من سيستم الـ HR (له إدارة وحالته نشط)
            var hired = +e.active && e.dept_id && e.hr_status === 'نشط';
            if (!hired) body = '<div class="alert alert-warning"><i class="fa fa-info-circle"></i> ' + (e.hr_status === 'إخلاء طرف' ? 'الموظف في إخلاء طرف: مايستلمش عهدة جديدة، ولازم يرجّع اللي معاه قبل شهادة إخلاء الطرف.' : 'الموظف مش متعيّن حاليًا في سيستم الـ HR، فمايقدرش يستلم عهدة.') + '</div>' + body;
            var footer = (canEdit() && hired ? '<button class="btn btn-success btn-action" data-act="assign" data-emp="' + e.id + '" data-emp-name="' + esc(e.name) + '"><i class="fa fa-share"></i> تسليم عهدة</button>' : '') +
                (canEdit() && active.length ? '<button class="btn btn-warning btn-action" id="empReturn"><i class="fa fa-undo"></i> مرتجع المحدد</button><button class="btn btn-primary btn-action" id="empTransfer"><i class="fa fa-random"></i> نقل المحدد</button>' : '') +
                '<button class="btn btn-default btn-action" data-act="print-emp" data-id="' + e.id + '"><i class="fa fa-print"></i> ' + (active.length ? 'طباعة بيان العهدة' : 'طباعة إخلاء طرف') + '</button>' +
                (has('hr_view') ? '<button class="btn btn-default btn-action" data-act="hr-profile" data-id="' + e.id + '"><i class="fa fa-id-card-o"></i> بروفايل الـ HR</button>' : '') +
                '<button class="btn btn-default btn-action" data-dismiss="modal">إغلاق</button>';
            var $m = modal('<i class="fa fa-id-card-o"></i> كارت عهدة: ' + esc(e.name), body, footer, 'modal-lg');
            var picked = function () {
                var ids = $m.find('.emp-check:checked').map(function () { return +this.value; }).get();
                if (!ids.length) { toast('حدد الأصناف أولًا', 'warning'); return null; }
                return d.custody.filter(function (c) { return ids.indexOf(+c.id) >= 0; }).map(function (c) { return $.extend({ employee_name: e.name }, c); });
            };
            $m.find('#empAccount').on('click', function () { employeeAccountDialog(e); });
            $m.on('click', '.emp-account a[href="#maintenance"]', function () { $m.modal('hide'); });
            $m.find('#empReturn').on('click', function () { var r = picked(); if (r) returnDialog(r, false); });
            $m.find('#empTransfer').on('click', function () { var r = picked(); if (r) returnDialog(r, true); });
        });
    }

    // ------------------------------------------------------------ الإهلاك (العمر الافتراضي)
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
        return +days > 0 ? 'باقي ' + t : 'خلص من ' + t;
    }
    // خلية الإهلاك في الجداول: شريط المستهلك من العمر + الباقي + القيمة الدفترية
    function lifeCell(i) {
        if (!i.life_months) return '<span class="info-label">-</span>';
        var cls = i.life_state === 'expired' ? 'expired' : i.life_state === 'soon' ? 'soon' : 'ok';
        if (!i.life_alert && cls !== 'ok') cls += ' muted';
        return '<div class="life-cell ' + cls + '" title="العمر الافتراضي ' + esc(lifeText(i.life_months)) + (i.life_from_type ? ' (المعتاد للنوع)' : '') + ' — ينتهي <bdi>' + esc(i.life_end) + '</bdi>">' +
            '<div class="life-bar"><span style="width:' + i.life_pct + '%"></span></div>' +
            '<small>' + (cls.indexOf('expired') === 0 ? '<i class="fa fa-exclamation-circle"></i> ' : cls.indexOf('soon') === 0 ? '<i class="fa fa-clock-o"></i> ' : '') + esc(lifeLeftText(i.life_days_left)) + '</small>' +
            (i.book_value !== null && i.book_value !== undefined ? '<small class="info-label">القيمة الحالية ' + money(i.book_value) + '</small>' : '') + '</div>';
    }
    function nItems(n) { return n >= 3 && n <= 10 ? 'أصناف' : 'صنف'; }
    function lifeToggle() {
        return fToggle('life', 'العمر الافتراضي', [['', 'الكل', 'all'], ['alert', 'محتاج تجديد', 'off'], ['soon', 'قرب يخلص', 'on'], ['expired', 'خلص', 'off'], ['none', 'من غير عمر محدد', 'all']], '');
    }

    function itemCard(id) {
        api('items.get', { id: id }, 'GET').then(function (d) {
            var i = d.item;
            var spec = typeDef(i.type).fields.map(function (f) {
                var v = specCell(i, f.key);
                return v === '-' ? '' : '<span><span class="info-label">' + esc(f.label) + ':</span> ' + v + '</span>';
            }).join('');
            var info = [['الكود', i.code], ['تاريخ الشراء', i.purchase_date], ['القيمة', i.value !== null ? money(i.value) : ''], ['المكان', i.location], ['الحالة الفنية', i.item_condition]]
                .filter(function (x) { return x[1]; }).map(function (x) { return '<span><span class="info-label">' + x[0] + ':</span> ' + esc(x[1]) + '</span>'; }).join('');
            var life = i.life_months ? '<div class="life-box ' + i.life_state + (i.life_alert ? ' alert-on' : '') + '"><div class="vs-group-label"><i class="fa fa-hourglass-half"></i> الإهلاك والعمر الافتراضي</div>' +
                '<div class="emp-info">' + [['العمر الافتراضي', lifeText(i.life_months) + (i.life_from_type ? ' (المعتاد للنوع)' : '')], ['يبدأ من', '<bdi>' + esc(i.life_start) + '</bdi>' + (i.purchase_date ? '' : ' <small>(تاريخ الإضافة)</small>')],
                    ['ينتهي في', '<bdi>' + esc(i.life_end) + '</bdi>'], ['المستهلك', i.life_pct + '%'], ['المتبقي', esc(lifeLeftText(i.life_days_left))]]
                    .concat(i.book_value !== null ? [['القيمة الدفترية الحالية', money(i.book_value)], ['الإهلاك الشهري', money(i.monthly_depreciation)]] : [])
                    .map(function (x) { return '<span><span class="info-label">' + x[0] + ':</span> ' + (x[0] === 'العمر الافتراضي' ? esc(x[1]) : x[1]) + '</span>'; }).join('') +
                '</div>' + lifeCell(i) + '</div>' : '';
            var linked = d.linked_by ? '<p><span class="info-label"><i class="fa ' + typeDef(d.linked_by.type).icon + '"></i> مرتبطة بالجهاز:</span> <a href="#" data-act="item" data-id="' + d.linked_by.id + '">' +
                esc(d.linked_by.code + ' — ' + d.linked_by.name) + '</a></p>' : '';
            var body = '<div class="emp-info">' + typeBadge(i) + ' ' + info + ' ' + statusLabel(i.status) + '</div><div class="emp-info spec-info">' + spec + '</div>' + linked + life + (i.notes ? '<p><span class="info-label">ملاحظات:</span> ' + esc(i.notes) + '</p>' : '') +
                '<div class="vs-group-label">سجل التداول</div><div class="table-scroll"><table class="table table-bordered table-condensed"><thead><tr><th>الموظف</th><th>القسم</th><th>تاريخ التسليم</th><th>الحالة</th><th>سند التسليم</th><th>تاريخ المرتجع</th><th>الحالة</th><th>سند المرتجع</th></tr></thead><tbody>' +
                (d.history.length ? d.history.map(function (c) {
                    return '<tr><td>' + esc(c.employee_name) + '</td><td>' + esc(c.department || '-') + '</td><td>' + esc(c.assigned_at) + '</td><td>' + esc(c.condition_out || '') +
                        '</td><td><a href="#" data-act="handover" data-id="' + c.out_handover_id + '">' + esc(c.out_doc_no) + '</a></td><td>' + esc(c.returned_at || '-') + '</td><td>' + esc(c.condition_in || '-') +
                        '</td><td>' + (c.in_handover_id ? '<a href="#" data-act="handover" data-id="' + c.in_handover_id + '">' + esc(c.in_doc_no) + '</a>' : '-') + '</td></tr>';
                }).join('') : '<tr><td colspan="8" class="empty">لم يُسلَّم هذا الصنف لأي موظف بعد</td></tr>') + '</tbody></table></div>';
            modal('<i class="fa fa-cube"></i> ' + esc(i.code + ' — ' + i.name), body, undefined, 'modal-lg');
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
            var type = i.type, org = isOrg(type), assigned = !org && isAssigned(i.status), manual = org ? S.meta.org_statuses : S.meta.manual_statuses;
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
                fg(4, org ? 'الحالة' : 'حالة العهدة', assigned ? '<p class="form-control-static">' + statusLabel(i.status) + ' <small class="info-label">' + (i.status === ST.maint ? 'بترجع «في الخدمة» لما الـ IT يخلّص الصيانة' : i.status === ST.sign ? 'بتبقى «في الخدمة» أول ما الإقرار الموقّع يترفع على سند التسليم' : 'بتتغير بالمرتجع') + '</small></p>'
                    : '<select class="form-control" name="status">' + options(manual.concat(!i.status || manual.indexOf(i.status) >= 0 ? [] : [i.status]), i.status || ST.store) + '</select>' +
                    '<small class="info-label">«مفقودة» بتقفل الصنف، ومدير النظام بس اللي يرجعه للمخزن</small>') +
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
        return m ? 'فاضي = المعتاد لنوع «' + esc(typeDef(type).label) + '» (' + esc(lifeText(m)) + ')' : 'فاضي = من غير عمر افتراضي';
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
            '<div class="col-xs-12"><p>هيتعمل للموظف <b>' + esc(e.name) + '</b> حساب يدخل بيه على صفحة <b>"عهدتي"</b> بس: يشوف العهدة اللي معاه، ويوقّع على السندات، ويطلب صيانة.</p></div>' +
            fg(6, 'اسم المستخدم (إنجليزي)', '<input class="form-control" name="username" dir="ltr" required pattern="[A-Za-z0-9._\\-]{3,64}" value="' + esc(suggested.length >= 3 ? suggested : '') + '" placeholder="مثال: ahmed.m">') +
            fg(6, 'كلمة المرور (8 حروف على الأقل)', '<input class="form-control" type="password" name="password" dir="ltr" required minlength="8" autocomplete="new-password">') +
            '<div class="col-xs-12"><small class="info-label">أول ما يدخل، السيستم هيطلب منه يغيّر كلمة المرور.</small></div></form>';
        var $m = modal('<i class="fa fa-user-plus"></i> حساب دخول "عهدتي"', body,
            '<button class="btn btn-success btn-action" id="btnSave"><i class="fa fa-check"></i> إنشاء الحساب</button><button class="btn btn-default btn-action" data-dismiss="modal">إلغاء</button>');
        $m.find('#btnSave').on('click', function () {
            var $f = $m.find('#accForm');
            if (!$f[0].checkValidity()) { $f[0].reportValidity(); return; }
            var v = formData($f), $b = $(this).prop('disabled', true);
            api('users.save', { username: v.username, password: v.password, name: e.name, role: 'user', perms: ['self'], employee_id: e.id, active: 1 }).then(function () {
                toast('اتعمل حساب الدخول للموظف ' + e.name);
                employeeCard(e.id);
            }).always(function () { $b.prop('disabled', false); });
        });
    }

    // ------------------------------------------------------------ المستخدمين والصلاحيات (نفس شكل صفحة المستخدمين في الـ CMS)
    // الصلاحيات الرئيسية (فتح كل قسم) وبعدين صلاحيات كل قسم في صندوق لوحده، و"عهدتي" اختيار نعم / لا
    var MAIN_PERMS = { system: 'فتح نظام الأصول', hr_view: 'فتح سيستم الـ HR', settings: 'فتح الإعدادات (الأصناف)', users: 'فتح المستخدمين والصلاحيات' };
    var PERM_PANELS = [['main', 'الرئيسية', ['system', 'hr_view', 'settings', 'users']], ['system', 'نظام الأصول', ['edit', 'delete', 'excel', 'maint']],
        ['hr', 'سيستم الـ HR', ['hr_salary', 'hr_structure', 'hr_place', 'hr_hire', 'hr_leave', 'hr_docs', 'hr_export', 'hr_incentives', 'hr_rate_all', 'hr_rate', 'hr_settings']], ['users', 'المستخدمين', ['log']]];
    var PERM_DEP = { edit: 'system', 'delete': 'system', excel: 'system', hr_salary: 'hr_view', hr_structure: 'hr_view', hr_place: 'hr_view', hr_hire: 'hr_view', hr_leave: 'hr_view', hr_docs: 'hr_view', hr_settings: 'hr_view', hr_incentives: 'hr_salary', hr_rate_all: 'hr_view', hr_export: 'hr_view' };
    function permLabel(k) { return MAIN_PERMS[k] || (S.meta.perms[k] ? S.meta.perms[k].label : k); }
    // صناديق الصلاحيات: disabled(k) بترجع true للصلاحية اللي مينفعش تتغير (مثلًا مش معاك)
    function permPanelsHtml(sel, disabled) {
        return PERM_PANELS.map(function (p) {
            var keys = p[2].filter(function (k) { return S.meta.perms[k]; });
            if (!keys.length) return '';
            var all = keys.every(function (k) { return sel.indexOf(k) >= 0; });
            return '<div class="perm-panel" data-panel="' + p[0] + '"><div class="perm-panel-head"><label><input type="checkbox" class="panel-all"' + (all ? ' checked' : '') + '> ' + esc(p[1]) + '</label></div>' +
                '<div class="perm-panel-body">' + keys.map(function (k) {
                    var off = disabled && disabled(k);
                    return '<label class="perm-item' + (off ? ' text-muted' : '') + '"><input type="checkbox" class="perm" value="' + k + '"' + (sel.indexOf(k) >= 0 ? ' checked' : '') + (off ? ' disabled' : '') + '> ' + esc(permLabel(k)) + '</label>';
                }).join('') + '</div></div>';
        }).join('');
    }
    // سلوك الصناديق: "الكل" بيعلّم الصندوق كله، وصلاحيات القسم محتاجة فتح القسم نفسه
    function bindPermPanels($m) {
        var sync = function () { $m.find('.perm-panel').each(function () { var $c = $(this).find('.perm:not(:disabled)'); $(this).find('.panel-all').prop('checked', $c.length && $c.filter(':checked').length === $c.length); }); };
        $m.on('change', '.panel-all', function () { $(this).closest('.perm-panel').find('.perm:not(:disabled)').prop('checked', this.checked).trigger('dep'); sync(); })
            .on('change dep', '.perm', function () {
                var k = this.value;
                if (this.checked && PERM_DEP[k]) $m.find('.perm[value=' + PERM_DEP[k] + ']:not(:disabled)').prop('checked', true);
                if (!this.checked) $m.find('.perm').filter(function () { return PERM_DEP[this.value] === k; }).filter(':not(:disabled)').prop('checked', false);
                sync();
            });
        sync();
    }
    function mainSections(u) {
        if (u.role === 'admin') return '<span class="label label-primary">كل الأقسام</span>';
        return ['system', 'hr_view', 'settings', 'users', 'maint', 'self'].filter(function (k) { return (u.perms || []).indexOf(k) >= 0; }).map(function (k) {
            return '<span class="sec-chip">' + esc({ system: 'نظام الأصول', hr_view: 'الـ HR', settings: 'الإعدادات', users: 'المستخدمين', maint: 'الصيانة', self: 'عهدتي' }[k]) + '</span>';
        }).join(' ') || '-';
    }
    function permCount(n) { return n === 1 ? 'صلاحية واحدة' : n === 2 ? 'صلاحيتين' : n + (n >= 3 && n <= 10 ? ' صلاحيات' : ' صلاحية'); }
    function titleNames(u) { return (u.titles || []).map(function (id) { var t = (S.titles || []).filter(function (x) { return x.id === +id; })[0]; return t ? t.name : null; }).filter(Boolean); }
    function yesNo(on) { return on ? '<i class="fa fa-check text-success"></i>' : '<i class="fa fa-times text-danger"></i>'; }
    function printTable(title, tableHtml) {
        var w = window.open('', '_blank');
        if (!w) { toast('اسمح بالنوافذ المنبثقة علشان تطبع', 'warning'); return; }
        w.document.write('<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>' + esc(title) + '</title><style>body{font-family:"Noto Kufi Arabic",Tahoma,sans-serif;font-size:12px;padding:16px}' +
            'h2{font-size:16px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #bbb;padding:5px 7px;text-align:right}th{background:#e9eef3}</style></head><body><h2>' + esc(title) + ' — ' + esc(S.meta.today) + '</h2>' + tableHtml + '<script>window.onload=function(){window.print()}<\/script></body></html>');
        w.document.close();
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
                if (f.perm && u.role !== 'admin' && (u.perms || []).indexOf(f.perm) < 0) return false;
                return true;
            });
        }
        function draw() {
            var list = filtered(), pages = Math.max(1, Math.ceil(list.length / U.size));
            U.page = Math.min(U.page, pages - 1);
            var slice = list.slice(U.page * U.size, (U.page + 1) * U.size), adm = isAdmin();
            var row = function (u) {
                var locked = u.role === 'admin' && !adm, me = +u.id === +S.user.id, tn = titleNames(u);
                var icon = function (act, cls, ico, title, off) { return '<td class="ico"><button type="button" class="btn btn-link btn-ico ' + cls + '" data-uact="' + act + '" data-id="' + u.id + '" title="' + title + '"' + (off ? ' disabled' : '') + '><i class="fa ' + ico + '"></i></button></td>'; };
                return '<tr class="' + (+u.active ? '' : 'row-returned') + '"><td dir="ltr" class="text-left">' + esc(u.username) + '</td><td>' + esc(u.name) +
                    (u.employee_id ? '<br><small class="info-label"><i class="fa fa-id-badge"></i> ' + esc(u.employee_name || '') + '</small>' : '') + '</td>' +
                    '<td>' + (u.role === 'admin' ? '<span class="label label-primary">مدير النظام</span>' : '<span title="' + esc((u.perms || []).map(permLabel).join('\n')) + '">' + permCount((u.perms || []).length) + '</span>') + '</td>' +
                    '<td>' + (tn.length ? esc(tn.join('، ')) : '<span class="info-label">-</span>') + '</td>' +
                    '<td class="ico"><button type="button" class="btn btn-link btn-ico" data-uact="active" data-id="' + u.id + '" title="' + (+u.active ? 'نشط — اضغط للإيقاف' : 'موقوف — اضغط للتفعيل') + '"' + (locked || me ? ' disabled' : '') + '>' + yesNo(+u.active) + '</button></td>' +
                    icon('delete', 'text-danger', 'fa-trash', 'حذف', locked || me) + icon('copy', 'text-primary', 'fa-files-o', 'نسخ المستخدم (مستخدم جديد بنفس الصلاحيات)', locked) +
                    icon('edit', 'text-primary', 'fa-pencil-square-o', 'تعديل', locked) +
                    icon('switch', 'text-primary', 'fa-toggle-on', 'الدخول باسم المستخدم ده', !adm || me || !+u.active || !!S.impersonator) +
                    icon('copyperms', 'text-primary', 'fa-clipboard', 'نسخ صلاحيات مستخدم تاني للمستخدم ده', locked || me) +
                    '<td>' + mainSections(u) + '</td><td class="ico">' + yesNo(u.role !== 'admin' && (u.perms || []).indexOf('self') >= 0 && u.employee_id) + '</td></tr>';
            };
            var pager = '';
            if (pages > 1) {
                var li = function (p, txt, off, on) { return '<li class="' + (off ? 'disabled' : '') + (on ? ' active' : '') + '"><a href="#" data-upage="' + p + '">' + txt + '</a></li>'; };
                pager = '<ul class="pagination pagination-sm">' + li(0, 'الأول', U.page === 0) + li(U.page - 1, '&larr; السابق', U.page === 0);
                for (var i = Math.max(0, U.page - 2); i <= Math.min(pages - 1, U.page + 2); i++) pager += li(i, i + 1, false, i === U.page);
                pager += li(U.page + 1, 'التالى &rarr;', U.page >= pages - 1) + li(pages - 1, 'الأخير', U.page >= pages - 1) + '</ul>';
            }
            var titleOpts = (S.titles || []).map(function (t) { return { value: t.id, text: t.name }; });
            var permOpts = Object.keys(S.meta.perms).map(function (k) { return { value: k, text: permLabel(k) }; });
            $c.html('<div class="cms-box"><div class="cms-box-head"><i class="fa fa-users"></i> المستخدمين</div><div class="cms-box-body">' +
                '<div class="cms-panel cms-add" data-uact="add"><i class="fa fa-user-plus"></i> إضافة مستخدم</div>' +
                '<div class="cms-panel cms-search" data-uact="search"><i class="fa fa-search"></i> البحث</div>' +
                '<div class="cms-search-body"' + (S.usersSearchOpen ? '' : ' style="display:none"') + '><div class="row">' +
                fg(3, 'اسم المستخدم أو الإيميل', '<input class="form-control" id="uq" dir="ltr" value="' + esc(U.f.q) + '">') + fg(3, 'الاسم بالكامل', '<input class="form-control" id="uname" value="' + esc(U.f.name) + '">') +
                fg(2, 'الوظيفة', '<select class="form-control" id="utitle">' + options(titleOpts, U.f.title, 'كل الوظائف') + '</select>') +
                fg(2, 'الصلاحية', '<select class="form-control" id="uperm">' + options(permOpts, U.f.perm, 'كل الصلاحيات') + '</select>') +
                fg(2, 'الحالة', '<select class="form-control" id="uactive">' + options([{ value: '1', text: 'نشط' }, { value: '0', text: 'موقوف' }], U.f.active, 'الكل') + '</select>') + '</div></div>' +
                '<div class="cms-toolbar"><label>عرض <select class="form-control input-sm" id="usize">' + [10, 25, 50, 100].map(function (n) { return '<option' + (n === U.size ? ' selected' : '') + '>' + n + '</option>'; }).join('') + '</select></label>' +
                '<span class="cms-tools"><button type="button" class="btn btn-default btn-sm" data-uact="print"><i class="fa fa-print"></i> طباعة</button><button type="button" class="btn btn-default btn-sm" data-uact="excel"><i class="fa fa-file-excel-o"></i> إكسيل</button></span></div>' +
                '<div class="table-scroll"><table class="table table-bordered table-striped cms-users" id="usersTable"><thead><tr><th>اسم المستخدم</th><th>الاسم بالكامل</th><th>الصلاحيات</th><th>الصلاحيات الشائعة (الوظائف)</th>' +
                '<th>نشط</th><th>حذف</th><th>نسخ</th><th>تعديل</th><th>Switch</th><th>نسخ الصلاحيات</th><th>الصلاحيات الرئيسية</th><th>الدخول على «عهدتي»</th></tr></thead><tbody>' +
                (slice.length ? slice.map(row).join('') : '<tr><td colspan="12" class="empty">مفيش مستخدمين مطابقين</td></tr>') + '</tbody></table></div>' +
                '<div class="cms-foot"><span>عرض ' + (list.length ? U.page * U.size + 1 : 0) + ' إلى ' + Math.min(list.length, (U.page + 1) * U.size) + ' من ' + list.length + ' سجل</span>' + pager + '</div></div></div>');
        }
        $c.on('click', '[data-uact]', function (e) {
            e.preventDefault();
            var act = $(this).data('uact'), u = U.rows.filter(function (x) { return x.id === +$(this).data('id'); }, this)[0];
            if (act === 'add') return userForm();
            if (act === 'search') { S.usersSearchOpen = !S.usersSearchOpen; $c.find('.cms-search-body').slideToggle(150); return; }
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
            if (act === 'active') return confirmBox((+u.active ? 'إيقاف' : 'تفعيل') + ' حساب «' + u.name + '»؟').then(function () { api('users.set_active', { id: u.id, active: +u.active ? 0 : 1 }).then(function () { toast(+u.active ? 'الحساب اتوقف' : 'الحساب اتفعّل'); load(); }); });
            if (act === 'delete') return confirmBox('حذف حساب «' + u.name + '» نهائيًا؟ (لو الحساب اشتغل على السيستم مش هيتمسح، وتقدر توقفه)').then(function () { api('users.delete', { id: u.id }).then(function () { toast('الحساب اتحذف'); load(); }); });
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
        var src = rows.filter(function (x) { return x.id !== u.id && x.role !== 'admin'; });
        var $m = modal('<i class="fa fa-clipboard"></i> نسخ الصلاحيات إلى «' + esc(u.name) + '»', '<div class="form-group"><label>انسخ صلاحيات ووظائف المستخدم</label><select class="form-control" id="cpSrc">' +
            src.map(function (x) { return '<option value="' + x.id + '">' + esc(x.name) + ' (' + esc(x.username) + ') — ' + esc(titleNames(x).join('، ') || permCount((x.perms || []).length)) + '</option>'; }).join('') + '</select></div>' +
            '<p class="info-label small">صلاحيات «' + esc(u.name) + '» الحالية هتتبدل بصلاحيات المستخدم اللي هتختاره.</p>',
            '<button class="btn btn-primary btn-action" id="cpGo"><i class="fa fa-clipboard"></i> نسخ وحفظ</button><button class="btn btn-default btn-action" data-dismiss="modal">إلغاء</button>');
        $m.find('#cpGo').on('click', function () {
            var s = src.filter(function (x) { return x.id === +$m.find('#cpSrc').val(); })[0]; if (!s) return;
            var perms = s.perms.slice(); if (!u.employee_id) perms = perms.filter(function (p) { return p !== 'self'; });
            api('users.save', { id: u.id, username: u.username, name: u.name, email: u.email || '', role: 'user', active: u.active, employee_id: u.employee_id || '', perms: perms, titles: s.titles || [] })
                .then(function () { $m.modal('hide'); toast('اتنسخت صلاحيات «' + s.name + '» لـ «' + u.name + '»'); refresh(); });
        });
    }

    // إضافة / تعديل مستخدم (from: نسخ من مستخدم موجود)
    function userForm(id, from) {
        var rows = S.usersRows || [];
        var u = id ? (rows.filter(function (r) { return r.id == id; })[0] || {}) : from ? { active: 1, role: 'user', perms: (from.perms || []).filter(function (p) { return p !== 'self'; }), titles: (from.titles || []).slice() } : { active: 1, role: 'user', perms: [], titles: [] };
        var self = id && +u.id === +S.user.id, mineOnly = !isAdmin(), titles = S.titles || [];
        var off = function (k) { return self || (mineOnly && !has(k) && k !== 'self'); };
        var yn = function (name, on, dis) {
            return '<div class="btn-group yn" data-yn="' + name + '"><button type="button" class="btn btn-default' + (on ? ' active' : '') + '" data-v="1"' + (dis ? ' disabled' : '') + '>نعم</button><button type="button" class="btn btn-default' + (!on ? ' active' : '') + '" data-v="0"' + (dis ? ' disabled' : '') + '>لا</button></div>';
        };
        var lbl = function (t, req) { return '<label class="cms-lbl">' + t + (req ? ' <span class="text-danger">*</span>' : '') + '</label>'; };
        var pair = function (l1, i1, l2, i2) { return '<div class="cms-row"><div class="cms-cell">' + l1 + i1 + '</div><div class="cms-cell">' + (l2 || '') + (i2 || '') + '</div></div>'; };
        var body = '<form id="userForm" autocomplete="off"><input type="hidden" name="id" value="' + esc(u.id || '') + '">' +
            pair(lbl('اسم المستخدم', !id), id ? '<p class="form-control-static" dir="ltr">' + esc(u.username) + '</p><input type="hidden" name="username" value="' + esc(u.username) + '">' : '<input class="form-control" name="username" dir="ltr" required pattern="[A-Za-z0-9._\\-]{3,64}" placeholder="بالإنجليزي، مثال: ahmed.m">',
                lbl('الاسم بالكامل', true), '<input class="form-control" name="name" required value="' + esc(u.name || '') + '">') +
            pair(lbl('الموظف المرتبط (من الـ HR)'), '<select class="form-control" name="employee_id"' + (self ? ' disabled' : '') + '><option value="">— مش مربوط بموظف —</option>' +
                (u.employee_id ? '<option value="' + u.employee_id + '" selected>' + esc(u.employee_name || '') + '</option>' : '') + '</select>', lbl('Email'), '<input class="form-control" type="email" name="email" dir="ltr" value="' + esc(u.email || '') + '" placeholder="Email">') +
            pair(lbl(id ? 'كلمة المرور (فاضية = من غير تغيير)' : 'كلمة المرور', !id), '<input class="form-control" type="password" name="password" dir="ltr" autocomplete="new-password" placeholder="كلمة المرور">',
                lbl('تأكيد كلمة المرور', !id), '<input class="form-control" type="password" name="password2" dir="ltr" autocomplete="new-password" placeholder="تأكيد كلمة المرور">') +
            pair(lbl('يمكنه الدخول على «عهدتي»'), yn('self', (u.perms || []).indexOf('self') >= 0, self) + '<small class="info-label yn-note">محتاج الحساب يكون مربوط بموظف</small>',
                lbl('الحالة'), yn('active', +u.active, self) + ' <small class="info-label">نعم = نشط</small>') +
            (isAdmin() ? pair(lbl('مدير النظام (كل الصلاحيات)'), yn('admin', u.role === 'admin', self), '', '') : '') +
            '<div id="permsWrap"' + (u.role === 'admin' ? ' style="display:none"' : '') + '>' +
            '<div class="cms-titles"><div class="cms-titles-list">' + (titles.length ? titles.map(function (t) {
                return '<label class="perm-item"><input type="checkbox" class="utitle" value="' + t.id + '"' + ((u.titles || []).indexOf(t.id) >= 0 ? ' checked' : '') + (self ? ' disabled' : '') + '> ' + esc(t.name) + '</label>';
            }).join('') : '<span class="info-label">لسه مفيش وظائف. اعملها من «الوظائف والصلاحيات».</span>') + '</div>' + lbl('الوظائف', true) +
            '<small class="info-label">لما تعلّم على وظيفة، صلاحياتها بتتعلّم تحت لوحدها، وتقدر تزوّد أو تشيل بعدها. ' + (has('users') ? '<a href="#titles">إدارة الوظائف</a>' : '') + '</small></div>' +
            permPanelsHtml(u.perms || [], off) + (self ? '<small class="info-label">مينفعش تغيّر صلاحيات حسابك أنت.</small>' : '') + '</div></form>';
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
            if ($(this).parent().data('yn') === 'admin') $m.find('#permsWrap').toggle($(this).data('v') !== 1);
        });
        // تعليم وظيفة = تعليم صلاحياتها، وشيلها = شيل صلاحياتها اللي مش في وظيفة تانية متعلّمة
        $m.on('change', '.utitle', function () {
            var t = titles.filter(function (x) { return x.id === +this.value; }, this)[0]; if (!t) return;
            var keep = [];
            $m.find('.utitle:checked').each(function () { var o = titles.filter(function (x) { return x.id === +this.value; }, this)[0]; if (o) keep = keep.concat(o.perms); });
            t.perms.forEach(function (k) {
                if (k === 'self') { $m.find('[data-yn=self] [data-v=' + (this.checked ? 1 : (keep.indexOf('self') >= 0 ? 1 : 0)) + ']').not(':disabled').click(); return; }
                var $p = $m.find('.perm[value=' + k + ']:not(:disabled)');
                if (this.checked) $p.prop('checked', true).trigger('dep'); else if (keep.indexOf(k) < 0) $p.prop('checked', false).trigger('dep');
            }, this);
        });
        $m.find('#btnSave').on('click', function () {
            var $f = $m.find('#userForm');
            if (!$f[0].checkValidity()) { $f[0].reportValidity(); return; }
            var data = formData($f);
            if (data.password !== data.password2) { toast('كلمة المرور وتأكيدها مش زي بعض', 'warning'); return; }
            delete data.password2;
            var yv = function (n) { var $a = $m.find('[data-yn=' + n + '] .active'); return $a.length ? +$a.data('v') : 0; };
            data.active = self ? 1 : yv('active');
            data.role = isAdmin() ? (yv('admin') ? 'admin' : 'user') : (u.role || 'user');
            if (self) data.employee_id = u.employee_id || '';
            data.perms = $m.find('.perm:checked').map(function () { return this.value; }).get();
            if (yv('self')) data.perms.push('self');
            if (self && u.role !== 'admin') data.perms = u.perms.slice();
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
                '<p class="info-label">كل وظيفة (تايتل) ليها صلاحياتها. لما تيجي تضيف أو تعدّل مستخدم وتعلّم على الوظيفة في «الوظائف»، صلاحياتها بتتعلّم لوحدها وتدوس حفظ.</p>' +
                '<div class="table-scroll"><table class="table table-bordered table-striped cms-users"><thead><tr><th>الوظيفة</th><th>الصلاحيات</th><th>عدد المستخدمين</th><th>تعديل</th><th>حذف</th></tr></thead><tbody>' +
                (list.length ? list.map(function (t) {
                    return '<tr><td><b>' + esc(t.name) + '</b></td><td class="details-cell">' + PERM_PANELS.map(function (p) {
                        var ks = p[2].filter(function (k) { return t.perms.indexOf(k) >= 0; });
                        return ks.length ? '<div><span class="info-label">' + esc(p[1]) + ':</span> ' + esc(ks.map(permLabel).map(function (x) { return x.split(':')[0].split(' (')[0]; }).join('، ')) + '</div>' : '';
                    }).join('') + (t.perms.indexOf('self') >= 0 ? '<div><span class="info-label">عهدتي:</span> نعم</div>' : '') + '</td>' +
                        '<td>' + t.users_count + '</td><td class="ico"><button class="btn btn-link btn-ico text-primary" data-tact="edit" data-id="' + t.id + '"><i class="fa fa-pencil-square-o"></i></button></td>' +
                        '<td class="ico"><button class="btn btn-link btn-ico text-danger" data-tact="delete" data-id="' + t.id + '"><i class="fa fa-trash"></i></button></td></tr>';
                }).join('') : '<tr><td colspan="5" class="empty">لسه مفيش وظائف</td></tr>') + '</tbody></table></div></div></div>');
        }
        $c.on('click', '[data-tact]', function () {
            var act = $(this).data('tact'), t = (S.titles || []).filter(function (x) { return x.id === +$(this).data('id'); }, this)[0];
            if (act === 'add') return titleForm();
            if (act === 'edit' && t) return titleForm(t);
            if (act === 'delete' && t) return confirmBox('حذف وظيفة «' + t.name + '»؟ المستخدمين اللي واخدينها هيفضلوا بصلاحياتهم زي ما هي.').then(function () { api('titles.delete', { id: t.id }).then(function () { toast('الوظيفة اتحذفت'); load(); }); });
        });
        load();
    };
    function titleForm(t) {
        t = t || { name: '', perms: [], users_count: 0 };
        var off = function (k) { return !isAdmin() && !has(k) && k !== 'self'; };
        var body = '<form id="titleForm"><div class="cms-row"><div class="cms-cell"><label class="cms-lbl">اسم الوظيفة <span class="text-danger">*</span></label><input class="form-control" name="name" required value="' + esc(t.name) + '" placeholder="مثال: Call Centre Agent"></div>' +
            '<div class="cms-cell"><label class="cms-lbl">«عهدتي» (للموظفين)</label><div class="checkbox"><label><input type="checkbox" class="perm" value="self"' + (t.perms.indexOf('self') >= 0 ? ' checked' : '') + '> الوظيفة دي بتدّي «عهدتي»</label></div></div></div>' +
            permPanelsHtml(t.perms, off) +
            (t.id && t.users_count ? '<div class="checkbox"><label><input type="checkbox" id="tApply"> طبّق الصلاحيات دي على الـ ' + t.users_count + ' مستخدم اللي واخدين الوظيفة دي دلوقتي <small class="info-label">(صلاحياتهم هتبقى مجموع صلاحيات وظائفهم)</small></label></div>' : '') + '</form>';
        var $m = modal(t.id ? 'تعديل وظيفة «' + esc(t.name) + '»' : 'إضافة وظيفة', body, '<button class="btn btn-primary btn-action" id="btnSave">حفظ</button><button class="btn btn-default btn-action" data-dismiss="modal">إغلاق</button>', 'modal-lg cms-user-modal');
        bindPermPanels($m);
        $m.find('#btnSave').on('click', function () {
            var $f = $m.find('#titleForm');
            if (!$f[0].checkValidity()) { $f[0].reportValidity(); return; }
            var $b = $(this).prop('disabled', true);
            api('titles.save', { id: t.id || '', name: $f.find('[name=name]').val(), perms: $m.find('.perm:checked').map(function () { return this.value; }).get(), apply: $m.find('#tApply').prop('checked') ? 1 : 0 })
                .then(function (r) { $m.modal('hide'); toast('الوظيفة اتحفظت' + (r.applied ? ' واتطبقت على ' + r.applied + ' مستخدم' : '')); refresh(); }).always(function () { $b.prop('disabled', false); });
        });
    }

    // ------------------------------------------------------------ "عهدتي": صفحة الموظف (العهدة اللي معاه وطلبات الصيانة)

    function maintLabel(st, txt) {
        var cls = { 'new': 'warning', in_progress: 'primary', done: 'success', rejected: 'danger' }[st] || 'default';
        return '<span class="label label-' + cls + '">' + esc(txt || S.meta.maint_statuses[st] || st) + '</span>';
    }

    // عدد أيام الصيانة: من يوم الطلب لحد رجوع الجهاز للموظف، ولو مفتوح لحد النهارده
    function daysText(n) { return +n === 0 ? 'نفس اليوم' : +n === 1 ? 'يوم واحد' : +n === 2 ? 'يومين' : n + (n <= 10 ? ' أيام' : ' يوم'); }
    function maintDaysCell(r) {
        return (r.is_open ? '<b>' + daysText(r.days) + '</b><br><small class="info-label">لسه شغال</small>' : '<b>' + daysText(r.days) + '</b><br><small class="info-label">' + (r.status === 'done' ? 'اتسلّم ' + dt((r.closed_at || '').slice(0, 10)) : 'اتقفل') + '</small>') +
            (r.late ? ' <span class="label label-danger">متأخر</span>' : '');
    }
    function maintPlanCell(r) {
        return r.expected_days ? daysText(r.expected_days) + '<br><small class="info-label">لحد ' + dt(r.expected_end) + '</small>' : '<span class="info-label">لسه</span>';
    }

    function setMaintBadge(n) { $('.maint-badge').text(n || '').toggle(!!n); }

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
                return '<div class="my-item"><div class="my-item-head">' + typeBadge(it) + ' <b>' + esc(it.item_name) + '</b> ' + statusLabel(it.item_status) + '<span class="my-code" dir="ltr">' + esc(it.code) + '</span></div>' +
                    '<div class="my-item-body"><div><span class="info-label">' + esc(keyLabel(it.type)) + ':</span> <span dir="ltr">' + esc(it.serial_no || '-') + '</span></div>' + spec +
                    (it.accessories_text ? '<div><span class="info-label">الملحقات اللي استلمتها:</span> ' + esc(it.accessories_text) + '</div>' : '') +
                    '<div><span class="info-label">تاريخ الاستلام:</span> ' + dt(it.assigned_at) + ' · <span class="info-label">السند:</span> <span dir="ltr">' + esc(it.out_doc_no) + '</span></div>' +
                    '<div class="my-ack">' + ackLabel(it.out_ack_at, it.out_paper_on) + '</div></div>' +
                    '<div class="my-item-foot">' + (it.item_status === ST.sign ? '<span class="info-label"><i class="fa fa-pencil"></i> وقّع على إقرار الاستلام الورقي عند مسؤول العهد، وبعدها تقدر تطلب صيانة</span>'
                        : +it.open_requests ? '<span class="label label-warning"><i class="fa fa-wrench"></i> فيه طلب صيانة مفتوح</span>'
                        : '<button class="btn btn-danger btn-sm btn-action" data-maint="' + it.id + '"><i class="fa fa-wrench"></i> طلب صيانة</button>') + '</div></div>';
            }).join('') + '</div>' : '<div class="box-table empty">مفيش أصناف في عهدتك دلوقتي</div>';
            html += '<div class="vs-chart-card my-requests"><div class="vs-group-label"><i class="fa fa-wrench"></i> طلبات الصيانة بتاعتي</div>' +
                (d.requests.length ? '<div class="table-scroll"><table class="table table-bordered table-condensed"><thead><tr><th>التاريخ</th><th>الصنف</th><th>المشكلة</th><th>الأولوية</th><th>العطل</th><th>مدة الصيانة المتوقعة</th><th>عدد أيام الصيانة</th><th>الحالة</th><th>رد الصيانة</th></tr></thead><tbody>' +
                    d.requests.map(function (r) {
                        return '<tr><td class="nowrap">' + dt(r.created_at.slice(0, 10)) + '</td><td>' + esc(r.item_name) + '<br><small class="info-label" dir="ltr">' + esc(r.code) + '</small></td><td class="details-cell">' + esc(r.problem) +
                            '</td><td>' + (r.priority === 'عاجل' ? '<span class="label label-danger">عاجل</span>' : 'عادي') + '</td><td class="details-cell">' + (r.fault ? esc(r.fault) : '<span class="info-label">لسه</span>') +
                            '</td><td class="nowrap">' + maintPlanCell(r) + '</td><td class="nowrap">' + maintDaysCell(r) + '</td><td>' + maintLabel(r.status, r.status_label) + '</td><td class="details-cell">' +
                            (r.response ? esc(r.response) + '<br><small class="info-label">' + esc(r.handled_by_name || '') + (r.updated_at ? ' — ' + dt(r.updated_at.slice(0, 10)) : '') + '</small>' : '<span class="info-label">لسه</span>') + '</td></tr>';
                    }).join('') + '</tbody></table></div>' : '<div class="info-label">مفيش طلبات صيانة.</div>') + '</div>';
            var $c = $('#content').off().html(html);
            $c.on('click', '[data-maint]', function () {
                var it = d.items.filter(function (x) { return +x.id === +$(this).data('maint'); }.bind(this))[0];
                var body = '<form id="maintForm"><p>الجهاز: <b>' + esc(it.item_name) + '</b> <span dir="ltr" class="info-label">' + esc(it.code) + (it.serial_no ? ' — ' + esc(it.serial_no) : '') + '</span></p>' +
                    '<div class="form-group"><label>المشكلة *</label><textarea class="form-control" name="problem" rows="4" required minlength="5" maxlength="1000" placeholder="اكتب المشكلة بالتفصيل: إيه اللي بيحصل، ومن إمتى"></textarea></div>' +
                    '<div class="form-group"><label>الأولوية</label><div class="btn-group btn-group-justified f-toggle maint-priority">' +
                    '<label class="btn btn-default btn-all active"><input type="radio" name="priority" value="عادي" checked> عادي</label><label class="btn btn-default btn-off"><input type="radio" name="priority" value="عاجل"> عاجل (الجهاز واقف)</label></div></div></form>';
                var $m = modal('<i class="fa fa-wrench"></i> طلب صيانة', body, '<button class="btn btn-danger btn-action" id="btnSave"><i class="fa fa-paper-plane"></i> إرسال لمسؤول العهد</button><button class="btn btn-default btn-action" data-dismiss="modal">إلغاء</button>');
                $m.find('.maint-priority').on('change', 'input', function () { $(this).closest('.f-toggle').find('label').removeClass('active'); $(this).closest('label').addClass('active'); });
                $m.find('#btnSave').on('click', function () {
                    var $f = $m.find('#maintForm');
                    if (!$f[0].checkValidity()) { $f[0].reportValidity(); return; }
                    var v = formData($f), $b = $(this).prop('disabled', true);
                    api('my.maintenance_add', { custody_id: it.id, problem: v.problem, priority: v.priority }).then(function () {
                        $m.modal('hide'); toast('اتبعت طلب الصيانة لمسؤول العهد'); views.mycustody();
                    }).always(function () { $b.prop('disabled', false); });
                });
            });
        });
    };

    // ------------------------------------------------------------ "طلبات الصيانة": موظف الـ IT بيحدد العطل والمدة وينهي الصيانة
    views.maintenance = function () {
        current = listView({
            title: 'طلبات الصيانة', icon: 'fa-wrench', action: 'maint.list',
            filters:
                fToggle('status', 'حالة الطلب', [['open', 'المفتوحة', 'on'], ['new', 'جديد', 'off'], ['in_progress', 'جاري التنفيذ', 'on'], ['done', 'تم الإصلاح', 'on'], ['rejected', 'مرفوض', 'off'], ['', 'الكل', 'all']], 'open') +
                fToggle('priority', 'الأولوية', [['', 'الكل', 'all'], ['عاجل', 'العاجل بس', 'off']], '') +
                fToggle('late', 'المتأخر عن المدة المتوقعة', [['', 'الكل', 'all'], ['1', 'المتأخر بس', 'off']], '') +
                fText('emp', 'الموظف', 'اسم الموظف أو كوده') +
                fText('code', 'كود الأصل', 'مثال: LT-00012', true) +
                fText('serial', keyLabel(''), 'اكتب الرقم كله أو جزء منه', true),
            head: '<th>#</th><th>تاريخ الطلب</th><th>الموظف</th><th>الصنف</th><th>المشكلة (من الموظف)</th><th>الأولوية</th><th>العطل</th><th>مدة الصيانة المتوقعة</th><th>عدد أيام الصيانة</th><th>الحالة</th><th>إجراءات</th>',
            row: function (r) {
                var acts = '';
                if (r.status === 'new') acts = '<button class="btn btn-primary btn-xs" data-mop="diagnose" data-id="' + r.id + '"><i class="fa fa-stethoscope"></i> تحديد العطل والمدة</button> <button class="btn btn-default btn-xs" data-mop="reject" data-id="' + r.id + '"><i class="fa fa-ban"></i> رفض</button>';
                else if (r.status === 'in_progress') acts = '<button class="btn btn-success btn-xs" data-mop="finish" data-id="' + r.id + '"><i class="fa fa-check-circle"></i> تم إنهاء الصيانة</button> <button class="btn btn-default btn-xs" data-mop="diagnose" data-id="' + r.id + '"><i class="fa fa-pencil"></i> تعديل العطل والمدة</button>';
                return '<tr class="' + (r.status === 'new' ? 'row-maint' : r.late ? 'row-late' : '') + '"><td>' + r.id + '</td><td class="nowrap">' + dt(r.created_at.slice(0, 16)) + '</td>' +
                    '<td>' + esc(r.employee_name) + '<br><small class="info-label">' + esc(r.department || '') + '</small></td>' +
                    '<td>' + esc(r.code) + '<br><small>' + esc(r.item_name) + '</small><br><small class="info-label" dir="ltr">' + esc(r.serial_no || '') + '</small></td>' +
                    '<td class="details-cell">' + esc(r.problem) + '</td><td>' + (r.priority === 'عاجل' ? '<span class="label label-danger">عاجل</span>' : 'عادي') + '</td>' +
                    '<td class="details-cell">' + (r.fault ? esc(r.fault) : '<span class="info-label">لسه</span>') + (r.response ? '<br><small class="info-label">للموظف: ' + esc(r.response) + '</small>' : '') + '</td>' +
                    '<td class="nowrap">' + maintPlanCell(r) + '</td><td class="nowrap">' + maintDaysCell(r) + '</td>' +
                    '<td>' + maintLabel(r.status, r.status_label) + (r.handled_by_name ? '<br><small class="info-label">' + esc(r.handled_by_name) + '</small>' : '') + '</td>' +
                    '<td class="nowrap">' + acts + '</td></tr>';
            }
        });
        var view = current;
        var newCount = function () { api('maint.list', { status: 'new' }, 'GET', true).then(function (l) { setMaintBadge(l.length); }); };
        newCount();
        $('#content').on('click', '[data-mop]', function () {
            var op = $(this).data('mop'), r = view.rows().filter(function (x) { return +x.id === +$(this).data('id'); }.bind(this))[0];
            var head = '<p><b>' + esc(r.employee_name) + '</b> — ' + esc(r.item_name) + ' <span dir="ltr" class="info-label">' + esc(r.code) + (r.serial_no ? ' — ' + esc(r.serial_no) : '') + '</span></p>' +
                '<div class="alert alert-warning small"><b>المشكلة من الموظف:</b> ' + esc(r.problem) + ' <span class="info-label">(من ' + daysText(r.days) + ')</span></div>';
            var body, title, btn;
            if (op === 'diagnose') {
                title = '<i class="fa fa-stethoscope"></i> تحديد العطل ومدة الصيانة';
                btn = '<button class="btn btn-primary btn-action" id="btnSave"><i class="fa fa-check"></i> حفظ</button>';
                body = head + '<form id="mForm"><div class="form-group"><label>العطل *</label><textarea class="form-control" name="fault" rows="3" required minlength="3" maxlength="1000" placeholder="مثال: الهارد ديسك فيه باد سيكتور ومحتاج يتغير">' + esc(r.fault || '') + '</textarea></div>' +
                    '<div class="form-group"><label>مدة الصيانة المتوقعة *</label><div class="filter-inline"><input class="form-control" type="number" name="expected_days" min="1" max="365" required value="' + esc(r.expected_days || '') + '" style="max-width:120px"> <span>يوم</span></div></div>' +
                    '<div class="form-group"><label>رسالة للموظف (اختياري)</label><textarea class="form-control" name="response" rows="2" maxlength="1000" placeholder="مثال: هنستلم الجهاز النهارده ونرجّعهولك خلال يومين">' + esc(r.response || '') + '</textarea></div></form>';
            } else if (op === 'finish') {
                title = '<i class="fa fa-check-circle"></i> تم إنهاء الصيانة';
                btn = '<button class="btn btn-success btn-action" id="btnSave"><i class="fa fa-check"></i> إنهاء الصيانة وقفل الطلب</button>';
                body = head + '<div class="alert alert-info small"><b>العطل:</b> ' + esc(r.fault || '') + ' · <b>المدة المتوقعة:</b> ' + daysText(r.expected_days) + ' · <b>أيام الصيانة لحد النهارده:</b> ' + daysText(r.days) + '</div>' +
                    '<form id="mForm"><div class="form-group"><label>اللي اتعمل / رسالة للموظف (اختياري)</label><textarea class="form-control" name="response" rows="3" maxlength="1000" placeholder="مثال: اتغير الهارد بـ SSD والجهاز اتسلّم للموظف"></textarea></div>' +
                    '<small class="info-label">بإنهاء الصيانة الطلب بيتقفل، وبيتحسب إن الجهاز رجع للموظف النهارده.</small></form>';
            } else {
                title = '<i class="fa fa-ban"></i> رفض طلب الصيانة';
                btn = '<button class="btn btn-danger btn-action" id="btnSave"><i class="fa fa-ban"></i> رفض الطلب</button>';
                body = head + '<form id="mForm"><div class="form-group"><label>سبب الرفض *</label><textarea class="form-control" name="response" rows="3" required maxlength="1000" placeholder="السبب ده هيوصل للموظف"></textarea></div></form>';
            }
            var $m = modal(title, body, btn + '<button class="btn btn-default btn-action" data-dismiss="modal">إلغاء</button>');
            $m.find('#btnSave').on('click', function () {
                var $f = $m.find('#mForm');
                if (!$f[0].checkValidity()) { $f[0].reportValidity(); return; }
                var v = formData($f), $b = $(this).prop('disabled', true);
                api('maint.update', $.extend({ id: r.id, op: op }, v)).then(function () {
                    $m.modal('hide');
                    toast(op === 'finish' ? 'اتقفل الطلب، والصيانة خدت ' + daysText(r.days) : op === 'reject' ? 'اترفض الطلب' : 'اتحفظ العطل ومدة الصيانة');
                    view.reload(); newCount();
                }).always(function () { $b.prop('disabled', false); });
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
            }).join('') + '</div>' + (secs.length ? '' : '<div class="alert alert-warning">مفيش صلاحيات على حسابك لسه. تواصل مع مدير النظام.</div>') + '</div>';
        $('#content').html(html);
    };

    function passwordDialog(forced) {
        var body = (forced ? '<div class="alert alert-warning">يجب تغيير كلمة المرور الافتراضية قبل المتابعة.</div>' : '') +
            '<form id="pwForm"><div class="form-group"><label>كلمة المرور الحالية</label><input class="form-control" type="password" name="old_password" dir="ltr" autocomplete="current-password"></div>' +
            '<div class="form-group"><label>كلمة المرور الجديدة (8 أحرف على الأقل)</label><input class="form-control" type="password" name="new_password" dir="ltr" autocomplete="new-password"></div>' +
            '<div class="form-group"><label>تأكيد كلمة المرور الجديدة</label><input class="form-control" type="password" name="confirm" dir="ltr" autocomplete="new-password"></div></form>';
        var $m = modal('<i class="fa fa-key"></i> تغيير كلمة المرور', body, '<button class="btn btn-success btn-action" id="btnSave"><i class="fa fa-check"></i> حفظ</button>' +
            (forced ? '' : '<button class="btn btn-default btn-action" data-dismiss="modal">إلغاء</button>'));
        if (forced) { $m.data('bs.modal').options.backdrop = 'static'; $m.data('bs.modal').options.keyboard = false; $m.find('.close').hide(); }
        $m.find('#btnSave').on('click', function () {
            var f = formData($m.find('#pwForm'));
            if (f.new_password !== f.confirm) { toast('كلمتا المرور غير متطابقتين', 'warning'); return; }
            api('auth.change_password', f).then(function () {
                S.user.must_change = 0;
                $m.find('.close').show();
                $m.modal('hide');
                toast('تم تغيير كلمة المرور');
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

    // ------------------------------------------------------------ سيستم الـ HR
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
    function hrMgr(deptId) { return S.hr.employees.filter(function (e) { return e.dept_id === deptId && +e.is_manager; })[0]; }
    function hrDirect(e) {
        var d = e.dept_id && hrDept(e.dept_id), m = d && hrMgr(d.id);
        if (m && m.id !== e.id) return m;
        while (d && d.parent_id) { d = hrDept(d.parent_id); m = d && hrMgr(d.id); if (m && m.id !== e.id) return m; }
        return null;
    }
    function hrCost(list) {
        return list.reduce(function (a, e) { a.salary += +e.salary || 0; a.social += +e.social || 0; a.health += +e.health || 0; a.inc += +e.incentives_month || 0; a.bonus += +e.bonus || 0; a.total += +e.total || 0; a.annual += +e.annual_total || 0; return a; },
            { salary: 0, social: 0, health: 0, inc: 0, bonus: 0, total: 0, annual: 0 });
    }
    function hrChip(i) {
        var x = STATUS_STYLE[i.status] || ['st-lost'];
        return '<span class="item-chip" title="' + esc(i.name + ' — ' + i.status + (+i.pending_return ? ' (مرتجع)' : '')) + '"><i class="st-dot ' + x[0] + '"></i><code dir="ltr">' + esc(i.code) + '</code>' + esc(String(i.name).split(' ').slice(0, 2).join(' ')) + '</span>';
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
    function hrView(draw) {
        var load = function () { return hrLoad().then(function () { if ($.contains(document, $c[0])) draw(); }); };
        var $c = $('#content').html('<div class="empty"><i class="fa fa-spinner fa-spin"></i></div>');
        current = { reload: load };
        return load();
    }

    // ---------- الهيكل التنظيمي
    views.hrorg = function () {
        hrView(drawHrOrg);
        $('#content').on('click', '[data-hr-dept]', function () { S.hrSel = +$(this).data('hr-dept'); drawHrOrg(); })
            .on('click', '[data-hr-show]', function () { S.hrShow = $(this).data('hr-show'); drawHrOrg(); })
            .on('click', '[data-hr-export]', function () { downloadExport('hr', { dept: S.hrSel, status: S.hrShow || 'active' }); })
            .on('click', '[data-hr-emp]', function (e) { e.preventDefault(); hrEmpCard(+$(this).data('hr-emp')); });
    };
    function hrNode(d) {
        var ids = hrSub(d.id), people = S.hr.employees.filter(function (e) { return ids.indexOf(e.dept_id) >= 0; });
        var items = [].concat.apply([], people.map(function (e) { return e.items; })), pend = items.filter(function (i) { return i.status === ST.sign; }).length, m = hrMgr(d.id);
        return '<button type="button" class="org-node' + (d.parent_id ? '' : ' root') + (S.hrSel === d.id ? ' sel' : '') + '" data-hr-dept="' + d.id + '">' +
            '<span class="dn"><i class="fa fa-building-o"></i> ' + esc(d.name) + '</span><span class="mg">' + (m ? esc(m.name) + ' — ' + esc(m.title) : 'لسه مالهاش مدير') + '</span>' +
            '<span class="stats"><span class="stat">' + people.length + ' موظف</span>' + (has('hr_salary') ? '<span class="stat" title="المرتبات + التأمين الاجتماعي والصحي">' + hrNum(hrCost(people).total) + ' ج.م</span>' : '') +
            '<span class="stat">' + items.length + ' عهدة</span>' + (pend ? '<span class="stat warn">' + pend + ' جاري التوقيع</span>' : '') + '</span></button>';
    }
    function hrBranch(d) {
        var ch = hrKids(d.id).slice().reverse(); // الشجرة متبنية LTR، فبنعكس علشان أول إدارة تبقى على اليمين
        return '<li>' + hrNode(d) + (ch.length ? '<ul>' + ch.map(hrBranch).join('') + '</ul>' : '') + '</li>';
    }
    // تنبيه العقود اللي قربت تخلص أو خلصت
    function hrContractAlert() {
        var list = S.hr.employees.filter(function (e) { return e.contract && (e.contract.state === 'soon' || e.contract.state === 'expired'); })
            .sort(function (a, b) { return a.contract.days_left - b.contract.days_left; });
        if (!list.length) return '';
        var exp = list.filter(function (e) { return e.contract.state === 'expired'; }).length;
        return '<div class="maint-alert contract-alert"><i class="fa fa-file-text-o"></i><span>' + (exp ? '<b>' + exp + '</b> عقد خلص' : '') + (exp && list.length > exp ? ' و' : '') +
            (list.length > exp ? '<b>' + (list.length - exp) + '</b> عقد هيخلص خلال ' + S.hr.warn_days + ' يوم' : '') + ': ' +
            list.slice(0, 6).map(function (e) { return '<a href="#" data-hr-emp="' + e.id + '">' + esc(e.name) + '</a> ' + contractPill(e.contract); }).join('، ') + (list.length > 6 ? ' …' : '') + '</span></div>';
    }
    function drawHrOrg() {
        var placed = S.hr.employees.filter(function (e) { return e.dept_id; }), sal = has('hr_salary'), c = hrCost(placed);
        if (!S.hrSel || !hrDept(S.hrSel)) S.hrSel = hrRoot().id;
        var k = function (n, l, href) { return '<a class="vs-kpi' + (n ? '' : ' zero') + '" href="' + (href || '#hrorg') + '"><span class="num">' + n + '</span><span class="lbl">' + l + '</span></a>'; };
        var html = '<div class="page-head"><h3><i class="fa fa-sitemap"></i> الهيكل التنظيمي</h3><div class="page-actions">' +
            (has('hr_hire') ? '<a class="btn btn-success btn-action" href="#hrhire"><i class="fa fa-user-plus"></i> تعيين موظف</a> ' : '') +
            (has('hr_structure') || has('hr_place') ? '<a class="btn btn-default btn-action" href="#hrsetup"><i class="fa fa-sliders"></i> تعديل الهيكل والتسكين</a>' : '') + '</div></div>' +
            '<div class="hr-life">' + [['1 · التعيين', 'الموظف بيبقى نشط على طول', 'st-store'], ['2 · استلام العهد', 'العهد جاري التوقيع لحد رفع الإقرار', 'st-sign'], ['3 · في الخدمة', 'العهد مع الموظف', 'st-service'],
                ['4 · إنهاء الخدمة', 'مرتجع العهد بإقرار موقّع + البنود', 'st-maint'], ['5 · ترك العمل', 'شهادة إخلاء الطرف', 'st-lost']].map(function (x) { return '<div class="hr-life-step ' + x[2] + '"><small>' + x[0] + '</small><b>' + x[1] + '</b></div>'; }).join('') + '</div>' +
            '<div class="vs-kpi-grid hr-kpis">' + k(placed.length, 'الموظفين') + k(S.hr.depts.length, 'إدارة وقسم') +
            (sal ? k(hrNum(c.salary), 'إجمالي المرتبات (ج.م)') + k(hrNum(c.social + c.health), 'التأمين الاجتماعي والصحي (ج.م)') + k(hrNum(c.inc), 'حوافز الشهر (ج.م)', has('hr_incentives') ? '#hrincentives' : '') +
                k(hrNum(c.bonus), 'البونس السنوي (ج.م)', has('hr_incentives') || has('hr_rate') ? '#hrrate' : '') + k(hrNum(c.total), 'إجمالي التكلفة الشهرية (ج.م)') + k(hrNum(c.annual), 'التكلفة السنوية (ج.م)') : '') +
            k(placed.filter(function (e) { return e.items.length; }).length, 'موظف معاه عهدة') +
            k(S.hr.employees.filter(function (e) { return !e.dept_id; }).length, 'موظف لسه ماتسكنش', has('hr_place') ? '#hrsetup' : '') +
            k(S.hr.employees.filter(function (e) { return e.hr_status === 'إخلاء طرف'; }).length, 'في إخلاء طرف', has('hr_leave') ? '#hrleave' : '') + '</div>' +
            hrContractAlert() + '<div class="box"><div class="org-scroll"><div class="org-tree"><ul>' + hrBranch(hrRoot()) + '</ul></div></div></div>';
        // موظفين الإدارة المختارة (وكل الأقسام اللي تحتها)
        // نشط / غير نشط / الكل
        var show = S.hrShow || 'active', src = show === 'inactive' ? S.hr.former : show === 'all' ? S.hr.employees.concat(S.hr.former) : S.hr.employees;
        var d = hrDept(S.hrSel), ids = hrSub(d.id), cols = sal ? 12 : 7;
        var rows = ids.map(function (id) {
            var list = src.filter(function (e) { return e.dept_id === id; });
            if (!list.length) return '';
            return (id !== d.id ? '<tr class="hr-sub"><td colspan="' + cols + '">' + esc(hrDept(id).name) + '</td></tr>' : '') + list.map(function (e) {
                var dm = hrDirect(e);
                return '<tr class="' + (+e.active ? (+e.is_manager ? 'hr-mgr' : '') : 'row-returned') + '"><td><a href="#" data-hr-emp="' + e.id + '"><b>' + esc(e.name) + '</b></a>' + (+e.is_manager ? ' <small class="info-label">(مدير)</small>' : '') + '</td><td>' + esc(e.title || '-') + '</td><td>' + (dm ? esc(dm.name) : '-') + '</td>' +
                    (sal ? '<td>' + money(e.salary) + '</td><td><b>' + hrNum(e.social + e.health) + '</b><br><small class="info-label">اجتماعي ' + hrNum(e.social) + (e.social_custom ? '*' : '') + ' · صحي ' + hrNum(e.health) + (e.health_custom ? '*' : '') + '</small></td>' +
                        '<td>' + (e.incentives_month ? hrNum(e.incentives_month) : '<span class="info-label">-</span>') + '</td><td class="nowrap">' + bonusCell(e) + '</td><td><b>' + hrNum(e.total) + '</b> ج.م</td>' : '') +
                    '<td>' + dt(e.hire_date || '') + '</td><td>' + contractPill(e.contract) + '</td><td>' + hrPill(+e.active ? e.hr_status : (e.hr_status === 'ترك العمل' ? 'ترك العمل' : 'موقوف')) +
                    ((e.offboard || {}).cert_no ? '<br><small class="info-label">' + esc(e.offboard.reason || '') + ' — <span dir="ltr">' + esc(e.offboard.cert_no) + '</span></small>' : '') + '</td><td><div class="items-chips">' + (e.items.length ? e.items.map(hrChip).join('') : '<span class="info-label">مفيش عهدة</span>') + '</div></td></tr>';
            }).join('');
        }).join('');
        // الموظفين اللي لسه ماتسكنوش بيظهروا تحت أعلى الشجرة
        var unplaced = d.parent_id === null && show !== 'inactive' ? S.hr.employees.filter(function (e) { return !e.dept_id; }) : [];
        if (unplaced.length) rows += '<tr class="hr-sub"><td colspan="' + cols + '">لسه ماتسكنوش في إدارة' + (has('hr_place') ? ' — <a href="#hrsetup" data-hr-setup-tab="place">سكّنهم</a>' : '') + '</td></tr>' +
            unplaced.map(function (e) { return '<tr class="warning"><td><a href="#" data-hr-emp="' + e.id + '"><b>' + esc(e.name) + '</b></a></td><td colspan="' + (cols - 1) + '" class="info-label">' + (e.username ? 'حساب: <span dir="ltr">' + esc(e.username) + '</span> — ' : '') + 'مش متسكّن</td></tr>'; }).join('');
        var people = src.filter(function (e) { return ids.indexOf(e.dept_id) >= 0; }), t = hrCost(people);
        var showBtn = function (v, txt, cls) { return '<button type="button" class="btn btn-sm btn-' + (show === v ? cls : 'default') + '" data-hr-show="' + v + '">' + txt + '</button>'; };
        html += '<div class="box box-table"><div class="table-toolbar"><span class="records"><b>' + esc(d.name) + '</b> — ' + people.length + ' موظف ' +
            '<span class="btn-group hr-show">' + showBtn('active', 'نشط', 'success') + showBtn('inactive', 'غير نشط', 'danger') + showBtn('all', 'الكل', 'primary') + '</span></span><span class="toolbar-extra">' +
            (has('hr_export') ? '<button type="button" class="btn btn-success btn-sm btn-action" data-hr-export="1"><i class="fa fa-file-excel-o"></i> إكسيل</button> ' : '') +
            (has('hr_hire') ? '<a class="btn btn-success btn-sm btn-action" href="#hrhire" data-hr-hire-dept="' + d.id + '"><i class="fa fa-user-plus"></i> تعيين في الإدارة دي</a>' : '') + '</span></div>' +
            '<div class="table-scroll"><table class="table table-bordered data-table"><thead><tr><th>الموظف</th><th>المسمى الوظيفي</th><th>المدير المباشر</th>' + (sal ? '<th>المرتب</th><th>التأمينات</th><th>حوافز الشهر</th><th>البونس السنوي</th><th>التكلفة الشهرية</th>' : '') +
            '<th>تاريخ التعيين</th><th>العقد</th><th>الحالة</th><th>العهدة (لون = حالة العهدة)</th></tr></thead><tbody>' + (rows || '<tr><td colspan="' + cols + '" class="empty">' + (show === 'inactive' ? 'مفيش موظفين غير نشطين في الإدارة دي' : 'مفيش موظفين في الإدارة دي لسه') + '</td></tr>') + '</tbody>' +
            (sal && people.length && show === 'active' ? '<tfoot><tr><th colspan="3">الإجمالي</th><th>' + hrNum(t.salary) + '</th><th>' + hrNum(t.social + t.health) + '</th><th>' + hrNum(t.inc) + '</th><th>' + hrNum(t.bonus) + '</th><th>' + hrNum(t.total) + ' ج.م</th><th colspan="4"></th></tr></tfoot>' : '') + '</table></div>' +
            '<div class="hr-legend">' + Object.keys(STATUS_STYLE).map(function (s) { return '<span class="item-chip"><i class="st-dot ' + STATUS_STYLE[s][0] + '"></i>' + s + '</span>'; }).join('') +
            (sal ? '<span class="info-label">التأمين بنسبة ' + S.hr.rates.social + '% اجتماعي و' + S.hr.rates.health + '% صحي من المرتب (* = مبلغ متحدد للموظف). البونس السنوي = المرتب × ' + monthsText(S.hr.bonus_months) + ' × نسبة التقييم، و«تقديري» = لسه مااتقيّمش. التكلفة الشهرية = المرتب + التأمينات + حوافز الشهر + نصيب الشهر من البونس.</span>' : '') + '</div></div>';
        $('#content').html(html);
        if (S.hrOpenAfter) { var id = S.hrOpenAfter; S.hrOpenAfter = null; if (hrEmp(id)) hrEmpCard(id); }
    }
    $(document).on('click', '[data-hr-hire-dept]', function () { S.hireDraft = null; S.hireDept = +$(this).data('hr-hire-dept'); });
    $(document).on('click', '[data-hr-leave-emp]', function () { S.hrLeavePick = +$(this).data('hr-leave-emp'); $('#modal').modal('hide'); });

    // ---------- كارت الموظف في الـ HR
    function hrItemLine(i) {
        var link = function (hid, txt) { return has('system') && hid ? ' <a href="#" data-act="handover" data-id="' + hid + '">' + txt + '</a>' : ''; };
        var note = +i.pending_return ? 'مرتجع، هيبقى «' + esc(i.return_status) + '» بعد رفع إقرار المرتجع' + link(i.in_handover_id, 'فتح سند المرتجع')
            : i.status === ST.sign ? 'مستني رفع إقرار الاستلام الموقّع' + link(i.out_handover_id, 'فتح سند التسليم')
            : i.status === ST.maint ? 'مع الـ IT في الصيانة' : link(i.out_handover_id, 'سند التسليم');
        return '<div class="hr-item"><div>' + typeBadge(i) + ' <b>' + esc(i.name) + '</b> <code dir="ltr">' + esc(i.code) + '</code></div><div>' + statusLabel(i.status) + ' <small class="info-label">' + note + '</small></div></div>';
    }
    // ---------- التقييم والبونس والحوافز
    function pctBadge(p) {
        if (p === null || p === undefined) return '<span class="label label-default">لسه</span>';
        var cls = p >= 90 ? 'success' : p >= 70 ? 'info' : p >= 50 ? 'warning' : 'danger';
        return '<span class="label label-' + cls + '">' + (+p) + '%</span>';
    }
    function monthsText(m) { m = Math.round(m * 100) / 100; return m === 1 ? 'شهر' : m === 2 ? 'شهرين' : m + ' شهر'; }
    function bonusCell(e) {
        return hrNum(e.bonus) + ' <small>' + (e.bonus_estimated ? '<span class="info-label" title="لسه مااتقيّمش، محسوب كامل لحد التقييم">تقديري</span>' : pctBadge(e.eval_pct)) + '</small>';
    }

    views.hrrate = function () {
        var $c = $('#content').html('<div class="empty"><i class="fa fa-spinner fa-spin"></i></div>');
        S.rateYear = S.rateYear || +S.meta.today.slice(0, 4);
        var load = function () { return api('hr.rate_list', { year: S.rateYear }, 'GET').then(function (d) { S.rate = d; if ($.contains(document, $c[0])) draw(); }); };
        current = { reload: load };
        function draw() {
            var d = S.rate, sal = d.rows.length && d.rows[0].salary !== undefined, y = +S.meta.today.slice(0, 4);
            var done = d.rows.filter(function (r) { return r.pct !== null; }).length;
            var html = '<div class="page-head"><h3><i class="fa fa-star-half-o"></i> ' + (d.scope === 'team' ? 'تقييم فريقي' : 'تقييم الموظفين') + '</h3><div class="page-actions">' +
                '<label class="info-label">السنة <select class="form-control input-sm" id="rateYear" style="display:inline-block;width:auto">' + [y, y - 1, y - 2].map(function (v) { return '<option' + (v === d.year ? ' selected' : '') + '>' + v + '</option>'; }).join('') + '</select></label></div></div>' +
                '<div class="alert alert-info">' + (S.meta.hr_money ? '<b>البونس السنوي = المرتب × ' + monthsText(d.bonus_months) + ' × نسبة التقييم.</b> يعني 100% بياخد ' + monthsText(d.bonus_months) + ' كاملين، و80% بياخد ' + monthsText(d.bonus_months * 0.8) + '. '
                    : '<b>نسبة التقييم السنوي لكل موظف من 0 لـ 100%.</b> ') +
                (d.scope === 'team' ? (d.manager_name ? 'دول الموظفين اللي إنت مديرهم المباشر يا <b>' + esc(d.manager_name) + '</b>.' : '') : 'إنت بتشوف كل الموظفين.') + ' التقييم بيتحفظ أول ما تكتبه.</div>';
            if (d.scope === 'team' && !d.linked) html += '<div class="alert alert-warning">حسابك مش مربوط ببيانات موظف، فالسيستم مش عارف فريقك. اطلب من الـ HR يسند حسابك لبيانات الموظف بتاعتك.</div>';
            else if (!d.rows.length) html += '<div class="alert alert-warning">' + (d.scope === 'team' ? 'مفيش موظفين تحتك مباشرة في الهيكل التنظيمي. لو ده مش صح، الـ HR يحدد مدير كل إدارة من إعدادات الهيكل.' : 'مفيش موظفين متسكّنين.') + '</div>';
            else html += '<div class="box box-table"><div class="table-toolbar"><span class="records">اتقيّم ' + done + ' من ' + d.rows.length + ' موظف</span></div><div class="table-scroll"><table class="table table-bordered data-table rate-table"><thead><tr>' +
                '<th>الموظف</th><th>الإدارة</th><th>المدير المباشر</th><th>التقييم %</th>' + (S.meta.hr_money ? '<th>يعادل</th>' : '') + (sal ? '<th>المرتب</th><th>البونس السنوي</th>' : '') + '<th>ملاحظات</th><th>آخر تعديل</th></tr></thead><tbody>' +
                d.rows.map(function (r) {
                    return '<tr data-emp="' + r.id + '"><td><b>' + esc(r.name) + '</b><br><small class="info-label">' + esc(r.title || '') + '</small></td><td>' + esc(r.dept) + '</td><td>' + esc(r.manager || '-') + '</td>' +
                        '<td><div class="input-group input-group-sm rate-in"><input class="form-control r-pct" id="rp' + r.id + '" type="number" min="0" max="100" step="5" dir="ltr" value="' + (r.pct === null ? '' : +r.pct) + '" placeholder="—"><span class="input-group-addon">%</span></div></td>' +
                        (S.meta.hr_money ? '<td class="nowrap">' + (r.pct === null ? '<span class="info-label">-</span>' : monthsText(d.bonus_months * r.pct / 100)) + '</td>' : '') +
                        (sal ? '<td>' + hrNum(r.salary) + '</td><td>' + (r.bonus === null ? '<span class="info-label">حد أقصى ' + hrNum(r.bonus_max) + '</span>' : '<b>' + hrNum(r.bonus) + '</b> ج.م') + '</td>' : '') +
                        '<td><input class="form-control input-sm r-notes" id="rn' + r.id + '" value="' + esc(r.notes || '') + '" placeholder="اختياري"></td>' +
                        '<td><small>' + (r.rated_at ? esc(r.rated_by_name || '') + '<br>' + dt(r.rated_at) : '-') + '</small></td></tr>';
                }).join('') + '</tbody></table></div></div>';
            $c.html(html);
        }
        $c.on('change', '#rateYear', function () { S.rateYear = +this.value; load(); })
            .on('change', '.r-pct, .r-notes', function () {
                var $tr = $(this).closest('tr'), focus = this.id, v = $tr.find('.r-pct').val();
                if (v !== '' && (+v < 0 || +v > 100)) { toast('التقييم نسبة من 0 لـ 100', 'warning'); return; }
                api('hr.rate_save', { employee_id: $tr.data('emp'), year: S.rateYear, pct: v, notes: $tr.find('.r-notes').val() })
                    .then(function () { toast('التقييم اتحفظ'); return load(); }, function () { load(); }).then(function () { var el = document.getElementById(focus); if (el) el.focus(); });
            });
        load();
    };

    views.hrincentives = function () {
        var $c = $('#content').html('<div class="empty"><i class="fa fa-spinner fa-spin"></i></div>');
        S.incMonth = S.incMonth || S.meta.today.slice(0, 7);
        var load = function () { return api('hr.incentives_list', { month: S.incMonth }, 'GET').then(function (d) { S.inc = d; if ($.contains(document, $c[0])) draw(); }); };
        current = { reload: load };
        function draw() {
            var d = S.inc, total = d.items.reduce(function (s, i) { return s + (+i.amount); }, 0), people = {};
            d.items.forEach(function (i) { people[i.employee_id] = 1; });
            $c.html('<div class="page-head"><h3><i class="fa fa-gift"></i> الحوافز الشهرية</h3><div class="page-actions"><label class="info-label">الشهر <input class="form-control input-sm" type="month" id="incMonth" value="' + esc(d.month) + '" style="display:inline-block;width:auto"></label></div></div>' +
                '<div class="vs-kpi-grid hr-kpis"><div class="vs-kpi"><span class="num">' + hrNum(total) + '</span><span class="lbl">إجمالي حوافز الشهر (ج.م)</span></div><div class="vs-kpi"><span class="num">' + Object.keys(people).length + '</span><span class="lbl">موظف خد حافز</span></div><div class="vs-kpi"><span class="num">' + d.items.length + '</span><span class="lbl">حافز متسجل</span></div></div>' +
                '<div class="box"><div class="vs-group-label">إضافة حافز لشهر ' + esc(d.month) + '</div><div class="row hr-add">' +
                fg(4, 'الموظف', '<select class="form-control" id="incEmp">' + d.employees.map(function (e) { return '<option value="' + e.id + '">' + esc(e.name) + ' — ' + esc(e.dept || '') + '</option>'; }).join('') + '</select>') +
                fg(2, 'المبلغ (ج.م)', '<input class="form-control" type="number" min="1" step="50" dir="ltr" id="incAmount">') +
                fg(5, 'السبب', '<input class="form-control" id="incReason" placeholder="مثال: تحقيق التارجت / شغل إضافي">') +
                '<div class="col-sm-1 form-group"><label>&nbsp;</label><button class="btn btn-success btn-block btn-action" id="incAdd" title="إضافة"><i class="fa fa-plus"></i></button></div></div>' +
                '<p class="info-label small">الحوافز بتدخل في تكلفة الموظف في الشهر بتاعها، وبتظهر في الهيكل التنظيمي وفي بروفايل الموظف.</p></div>' +
                '<div class="box box-table"><div class="table-scroll"><table class="table table-bordered data-table"><thead><tr><th>الموظف</th><th>الإدارة</th><th>المبلغ</th><th>السبب</th><th>أضافه</th><th></th></tr></thead><tbody>' +
                (d.items.length ? d.items.map(function (i) {
                    return '<tr><td><a href="#" data-hr-emp="' + i.employee_id + '">' + esc(i.employee_name) + '</a></td><td>' + esc(i.dept || '-') + '</td><td><b>' + hrNum(i.amount) + '</b> ج.م</td><td>' + esc(i.reason || '') + '</td>' +
                        '<td><small>' + esc(i.created_by_name || '') + '<br>' + dt(i.created_at) + '</small></td><td><button class="btn btn-danger btn-xs" data-inc-del="' + i.id + '"><i class="fa fa-trash"></i></button></td></tr>';
                }).join('') : '<tr><td colspan="6" class="empty">مفيش حوافز في الشهر ده</td></tr>') + '</tbody>' +
                (d.items.length ? '<tfoot><tr><th colspan="2">الإجمالي</th><th>' + hrNum(total) + ' ج.م</th><th colspan="3"></th></tr></tfoot>' : '') + '</table></div></div>');
        }
        $c.on('change', '#incMonth', function () { if (this.value) { S.incMonth = this.value; load(); } })
            .on('click', '#incAdd', function () {
                var $b = $(this).prop('disabled', true);
                api('hr.incentive_add', { employee_id: $('#incEmp').val(), month: S.incMonth, amount: $('#incAmount').val(), reason: $('#incReason').val() })
                    .then(function () { toast('الحافز اتضاف'); load(); }).always(function () { $b.prop('disabled', false); });
            }).on('click', '[data-inc-del]', function () {
                var id = $(this).data('inc-del');
                confirmBox('حذف الحافز ده؟').then(function () { api('hr.incentive_delete', { id: id }).then(function () { toast('الحافز اتحذف'); load(); }); });
            }).on('click', '[data-hr-emp]', function (e) { e.preventDefault(); hrEmpCard(+$(this).data('hr-emp')); });
        load();
    };

    // ---------- بروفايل الموظف: البيانات، العقود، الأوراق، العهدة، السجل
    function hrFileUrl(kind, id) { return 'api.php?action=hr.file&kind=' + kind + '&id=' + id; }
    function contractPill(c) {
        if (!c || c.state === 'none') return '<span class="label label-default">مفيش عقد</span>';
        if (c.state === 'open') return '<span class="label label-info">غير محدد المدة</span>';
        var d = Math.abs(+c.days_left), days = d === 1 ? 'يوم' : d === 2 ? 'يومين' : d + (d <= 10 ? ' أيام' : ' يوم');
        if (c.state === 'expired') return '<span class="label label-danger"><i class="fa fa-exclamation-circle"></i> خلص من ' + days + '</span>';
        if (c.state === 'soon') return '<span class="label label-warning"><i class="fa fa-clock-o"></i> باقي ' + days + '</span>';
        return '<span class="label label-success">لحد <bdi>' + esc(c.end_date) + '</bdi></span>';
    }
    function tenureText(t) { if (!t) return '-'; var m = t.years * 12 + t.months; return m ? lifeText(m) : (t.days ? t.days + ' يوم' : 'من النهارده'); }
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
                api('hr.link_user', { employee_id: S.hrProfileId, user_id: $('#linkUserSel').val() }).then(function () { toast('الحساب اتربط بالموظف'); current.reload(); });
            }).on('click', '#unlinkUser', function () {
                confirmBox('فك ربط حساب الدخول من الموظف ده؟ «عهدتي» مش هتشتغل للحساب لحد ما يتربط تاني.').then(function () {
                    api('hr.link_user', { employee_id: S.hrProfileId, user_id: 0 }).then(function () { toast('اتفك الربط'); current.reload(); });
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
                api('hr.contract_save', fd).then(function () { toast('العقد اتحفظ'); current.reload(); }).always(function () { $b.prop('disabled', false); });
            }).on('click', '[data-ct-del]', function () {
                var id = $(this).data('ct-del');
                confirmBox('حذف آخر عقد؟ (لو اترفع بالغلط)').then(function () { api('hr.contract_delete', { id: id }).then(function () { toast('العقد اتحذف'); current.reload(); }); });
            }).on('click', '#docSave', function () {
                var fd = new FormData(), f = $('#docFile')[0].files[0], $b = $(this);
                if (!f) { toast('اختر ملف المستند', 'warning'); return; }
                fd.append('employee_id', S.hrProfileId); fd.append('kind', $('#docKind').val()); fd.append('title', $('#docTitle').val()); fd.append('expires_on', $('#docExp').val()); fd.append('file', f);
                $b.prop('disabled', true);
                api('hr.doc_upload', fd).then(function () { toast('المستند اتحفظ'); current.reload(); }).always(function () { $b.prop('disabled', false); });
            }).on('click', '[data-doc-del]', function () {
                var id = $(this).data('doc-del');
                confirmBox('حذف المستند ده؟').then(function () { api('hr.doc_delete', { id: id }).then(function () { toast('المستند اتحذف'); current.reload(); }); });
            }).on('click', '#pIncAdd', function () {
                var $b = $(this).prop('disabled', true);
                api('hr.incentive_add', { employee_id: S.hrProfileId, month: $('#pIncMonth').val(), amount: $('#pIncAmount').val(), reason: $('#pIncReason').val() })
                    .then(function () { toast('الحافز اتضاف'); current.reload(); }).always(function () { $b.prop('disabled', false); });
            }).on('click', '[data-doc-kind]', function () { S.hrProfileTab = 'docs'; S.hrDocKind = $(this).data('doc-kind'); drawProfile(); $('#docFile').focus(); });
    };

    function drawProfile() {
        var P = S.hrProfile, e = P.employee, c = e.contract, docs = e.docs || [], tab = S.hrProfileTab || 'info', dm = e.dept_id && S.hr && hrDirect(e);
        var haveKinds = docs.map(function (d) { return d.kind; }), missing = P.required_docs.filter(function (k) { return haveKinds.indexOf(k) < 0; });
        var tile = function (num, lbl, extra) { return '<div class="vs-kpi"><span class="num">' + num + '</span><span class="lbl">' + lbl + '</span>' + (extra || '') + '</div>'; };
        var html = '<div class="page-head"><h3><i class="fa fa-id-card-o"></i> بروفايل الموظف</h3><div class="page-actions"><a class="btn btn-default btn-action" href="#hrorg"><i class="fa fa-arrow-right"></i> الهيكل التنظيمي</a> ' +
            (has('hr_place') ? '<button class="btn btn-primary btn-action" data-act="employee-edit" data-id="' + e.id + '"><i class="fa fa-pencil"></i> تعديل البيانات</button> ' : '') +
            (has('hr_leave') && e.dept_id && e.hr_status === 'نشط' ? '<a class="btn btn-warning btn-action" href="#hrleave" data-hr-leave-emp="' + e.id + '"><i class="fa fa-user-times"></i> إنهاء الخدمة</a> ' : '') +
            (has('hr_place') && !(e.custody_history || []).length ? '<button class="btn btn-danger btn-action" data-act="employee-delete" data-id="' + e.id + '" title="حذف موظف اتضاف بالغلط"><i class="fa fa-trash"></i></button>' : '') + '</div></div>' +
            '<div class="box profile-head"><div class="ph-main"><div class="ph-avatar">' + esc(e.name.trim().charAt(0)) + '</div><div><h2>' + esc(e.name) + ' ' + hrPill(e.hr_status) + '</h2>' +
            '<div class="info-label">' + esc(e.title || 'من غير مسمى') + ' — ' + esc(hrDeptName(e.dept_id)) + (e.code ? ' — <span dir="ltr">' + esc(e.code) + '</span>' : '') + '</div>' +
            '<div class="ph-acc">' + (e.account ? '<i class="fa fa-user-circle"></i> حساب الدخول: <b dir="ltr">' + esc(e.account.username) + '</b>' + (+e.account.active ? '' : ' <span class="label label-default">موقوف</span>') : '<i class="fa fa-user-o"></i> <span class="info-label">مش مربوط بحساب مستخدم</span>') + '</div></div></div>' +
            '<div class="vs-kpi-grid ph-tiles">' + tile(esc(tenureText(e.tenure)), 'مدة الخدمة' + (e.hire_date ? ' (من <bdi>' + esc(e.hire_date) + '</bdi>)' : '')) +
            tile(contractPill(c), 'العقد الحالي' + (c.start_date ? ' (من <bdi>' + esc(c.start_date) + '</bdi>)' : '')) +
            tile(c.count ? c.renewals : '-', c.count ? 'مرات تجديد العقد (' + c.count + ' عقد)' : 'مفيش عقود لسه') +
            tile(e.items.length, 'عهدة معاه') + (e.docs ? tile((P.required_docs.length - missing.length) + ' / ' + P.required_docs.length, 'الأوراق الأساسية') : '') + '</div></div>';
        var tabs = [['info', 'البيانات', 'fa-user'], ['contracts', 'العقود', 'fa-file-text-o'], ['docs', 'الأوراق والمستندات', 'fa-folder-open-o'], ['comp', S.meta.hr_money ? 'التقييم والحوافز' : 'التقييم', 'fa-star-half-o'], ['custody', 'العهدة', 'fa-briefcase'], ['log', 'السجل', 'fa-history']];
        html += '<div class="box"><div class="hr-tabs">' + tabs.map(function (t) {
            var badge = t[0] === 'contracts' && (c.state === 'soon' || c.state === 'expired') ? ' <span class="badge">!</span>' : t[0] === 'docs' && e.docs && missing.length ? ' <span class="badge">' + missing.length + '</span>' : '';
            return '<button type="button" class="btn btn-' + (t[0] === tab ? 'primary' : 'default') + ' btn-action" data-ptab="' + t[0] + '"><i class="fa ' + t[2] + '"></i> ' + t[1] + badge + '</button>';
        }).join(' ') + '</div>';
        var noDocs = '<div class="alert alert-warning">العقود والأوراق محتاجة صلاحية «بروفايل الموظف: العقود والأوراق».</div>';
        if (tab === 'info') {
            html += '<div class="emp-info">' + [['الكود', e.code], ['الرقم القومي', e.national_id], ['الموبايل', e.phone], ['البريد', e.email], ['الإدارة', hrDeptName(e.dept_id)], ['المسمى الوظيفي', e.title],
                ['المدير المباشر', dm ? dm.name : '-'], ['تاريخ التعيين', e.hire_date]].map(function (x) { return '<span><span class="info-label">' + x[0] + ':</span> ' + esc(x[1] || '-') + '</span>'; }).join('') + '</div>';
            if (has('hr_salary') && e.dept_id) html += '<div class="vs-group-label">المرتب والتكلفة</div><div class="vs-kpi-grid hr-kpis">' + [['المرتب', e.salary], ['تأمين اجتماعي', e.social], ['تأمين صحي', e.health], ['حوافز الشهر', e.incentives_month],
                ['البونس السنوي' + (e.bonus_estimated ? ' (تقديري)' : ' (' + e.eval_pct + '%)'), e.bonus], ['التكلفة الشهرية', e.total], ['التكلفة السنوية', e.annual_total]].map(function (x) { return tile(hrNum(x[1]), x[0] + ' (ج.م)'); }).join('') + '</div>';
            html += '<div class="vs-group-label"><i class="fa fa-user-circle"></i> حساب الدخول على السيستم</div>';
            if (e.account) html += '<p>الموظف مربوط بالحساب <b dir="ltr">' + esc(e.account.username) + '</b> (' + esc(e.account.name) + '). من الحساب ده بيدخل «عهدتي» يشوف عهدته ويطلب صيانة.' +
                (has('hr_place') ? ' <button class="btn btn-default btn-xs btn-action" id="unlinkUser"><i class="fa fa-chain-broken"></i> فك الربط</button>' : '') + '</p>';
            else if (has('hr_place')) html += '<div class="form-inline hr-link"><select class="form-control" id="linkUserSel">' + ((S.hrUsers || []).length ? S.hrUsers.map(function (u) { return '<option value="' + u.id + '">' + esc(u.name) + ' (' + esc(u.username) + ')</option>'; }).join('') : '<option value="">مفيش حسابات مش مربوطة</option>') + '</select> ' +
                '<button class="btn btn-primary btn-action" id="linkUser"' + ((S.hrUsers || []).length ? '' : ' disabled') + '><i class="fa fa-link"></i> اسند الموظف للحساب ده</button>' +
                '<p class="info-label small">الحسابات بتتعمل من «المستخدمين والصلاحيات»، وهنا بتربط بيانات الموظف بحسابه.</p></div>';
            else html += '<p class="info-label">مش مربوط بحساب.</p>';
        }
        if (tab === 'contracts') {
            if (!e.contracts) html += noDocs;
            else {
                var last = e.contracts[e.contracts.length - 1], nextStart = last && last.end_date ? addDays(last.end_date, 1) : (e.hire_date || S.meta.today);
                html += (c.state === 'soon' || c.state === 'expired' ? '<div class="alert alert-' + (c.state === 'expired' ? 'danger' : 'warning') + '"><i class="fa fa-bell"></i> العقد الحالي ' + (c.state === 'expired' ? 'خلص في' : 'هيخلص في') + ' <b><bdi>' + esc(c.end_date) + '</bdi></b>. لما يتجدد، ارفع عقد التجديد الموقّع من تحت.</div>' : '') +
                    '<div class="row"><div class="col-md-5"><div class="vs-group-label">' + (e.contracts.length ? 'تجديد العقد (عقد جديد موقّع)' : 'رفع عقد العمل الموقّع') + '</div><div class="row">' +
                    fg(6, 'بداية العقد', '<input class="form-control" type="date" id="ctStart" value="' + esc(nextStart) + '">') + fg(6, 'نهاية العقد', '<input class="form-control" type="date" id="ctEnd" value="' + esc(addYears(nextStart, 1)) + '">') + '</div>' +
                    '<div class="ct-dur"><span class="info-label">المدة:</span> <button type="button" class="btn btn-default btn-xs" data-dur="1">سنة</button> <button type="button" class="btn btn-default btn-xs" data-dur="2">سنتين</button> <button type="button" class="btn btn-default btn-xs" data-dur="3">3 سنين</button> ' +
                    '<label class="checkbox-inline"><input type="checkbox" id="ctOpen"> غير محدد المدة</label></div>' +
                    '<div class="form-group"><label>العقد الموقّع (PDF أو صورة) *</label><input class="form-control" type="file" id="ctFile" accept="application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png"></div>' +
                    '<div class="form-group"><label>ملاحظات</label><input class="form-control" id="ctNotes" placeholder="مثال: تجديد بنفس الشروط"></div>' +
                    (has('hr_docs') ? '<button class="btn btn-success btn-action" id="ctSave"><i class="fa fa-upload"></i> حفظ العقد</button>' : '') + '</div>' +
                    '<div class="col-md-7"><div class="vs-group-label">تاريخ العقود (' + e.contracts.length + ' عقد، ' + Math.max(0, e.contracts.length - 1) + ' تجديد)</div>' +
                    (e.contracts.length ? '<div class="table-scroll"><table class="table table-bordered table-condensed"><thead><tr><th>#</th><th>النوع</th><th>من</th><th>إلى</th><th>المدة</th><th>العقد الموقّع</th><th>رفعه</th><th></th></tr></thead><tbody>' +
                        e.contracts.slice().reverse().map(function (x, i) {
                            var cur = x.id === c.current_id;
                            return '<tr class="' + (cur ? 'success' : '') + '"><td>' + (e.contracts.length - i) + '</td><td>' + esc(x.kind) + (cur ? ' <span class="label label-primary">الحالي</span>' : '') + '</td><td><bdi>' + esc(x.start_date) + '</bdi></td><td>' + (x.end_date ? '<bdi>' + esc(x.end_date) + '</bdi>' : 'غير محدد') + '</td>' +
                                '<td>' + (x.end_date ? esc(lifeText(monthsBetween(x.start_date, addDays(x.end_date, 1))) || 'أقل من شهر') : '-') + '</td>' +
                                '<td>' + (x.has_file ? '<a href="' + hrFileUrl('contract', x.id) + '" target="_blank"><i class="fa fa-file-pdf-o"></i> عرض</a>' : '-') + '</td><td><small>' + esc(x.uploaded_by_name || '') + '<br>' + dt(x.uploaded_at) + '</small></td>' +
                                '<td>' + (i === 0 && has('hr_docs') ? '<button class="btn btn-danger btn-xs" data-ct-del="' + x.id + '" title="حذف (لو اترفع بالغلط)"><i class="fa fa-trash"></i></button>' : '') + '</td></tr>';
                        }).join('') + '</tbody></table></div>' : '<p class="info-label">لسه مفيش عقد مرفوع للموظف ده.</p>') + '</div></div>';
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
                    fg(3, 'الوصف', '<input class="form-control" id="docTitle" placeholder="مثال: بكالوريوس تجارة">') + fg(2, 'تاريخ الانتهاء (لو ليه)', '<input class="form-control" type="date" id="docExp">') +
                    fg(3, 'الملف (PDF أو صورة)', '<input class="form-control" type="file" id="docFile" accept="application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png">') +
                    '<div class="col-sm-1 form-group"><label>&nbsp;</label><button class="btn btn-success btn-block btn-action" id="docSave" title="رفع"><i class="fa fa-upload"></i></button></div></div>' +
                    (docs.length ? '<div class="table-scroll"><table class="table table-bordered table-condensed"><thead><tr><th>النوع</th><th>الوصف</th><th>تاريخ الانتهاء</th><th>الملف</th><th>رفعه</th><th></th></tr></thead><tbody>' + docs.map(function (d) {
                        var exp = d.expires_on && d.expires_on < S.meta.today;
                        return '<tr><td>' + esc(d.kind) + '</td><td>' + esc(d.title || '-') + '</td><td>' + (d.expires_on ? '<bdi>' + esc(d.expires_on) + '</bdi>' + (exp ? ' <span class="label label-danger">منتهي</span>' : '') : '-') + '</td>' +
                            '<td>' + (d.has_file ? '<a href="' + hrFileUrl('doc', d.id) + '" target="_blank"><i class="fa fa-file-o"></i> ' + esc(d.file_name || 'عرض') + '</a>' : '-') + '</td><td><small>' + esc(d.uploaded_by_name || '') + '<br>' + dt(d.uploaded_at) + '</small></td>' +
                            '<td><button class="btn btn-danger btn-xs" data-doc-del="' + d.id + '"><i class="fa fa-trash"></i></button></td></tr>';
                    }).join('') + '</tbody></table></div>' : '<p class="info-label">لسه مفيش مستندات مرفوعة.</p>');
                S.hrDocKind = null;
            }
        }
        if (tab === 'comp') {
            var ev = e.evaluations || [], inc = e.incentives;
            html += '<div class="row"><div class="col-md-5"><div class="vs-group-label"><i class="fa fa-star-half-o"></i> التقييم السنوي' + (S.meta.hr_money ? ' ونسبة البونس' : '') + '</div>' +
                (ev.length ? '<table class="table table-bordered table-condensed"><thead><tr><th>السنة</th><th>التقييم</th>' + (has('hr_salary') ? '<th>البونس</th>' : '') + '<th>قيّمه</th></tr></thead><tbody>' + ev.map(function (v) {
                    return '<tr><td>' + v.year + '</td><td>' + pctBadge(+v.pct) + (v.notes ? '<br><small class="info-label">' + esc(v.notes) + '</small>' : '') + '</td>' + (has('hr_salary') ? '<td>' + hrNum(v.bonus) + ' ج.م</td>' : '') + '<td><small>' + esc(v.rated_by_name || '') + '<br>' + dt(v.rated_at) + '</small></td></tr>';
                }).join('') + '</tbody></table>' : '<p class="info-label">لسه مااتقيّمش.</p>') +
                (has('hr_incentives') || has('hr_rate') || has('hr_rate_all') ? '<a class="btn btn-default btn-sm btn-action" href="#hrrate"><i class="fa fa-star-half-o"></i> صفحة التقييم</a>' : '') + '</div>' +
                (!S.meta.hr_money ? '' : '<div class="col-md-7"><div class="vs-group-label"><i class="fa fa-gift"></i> الحوافز الشهرية</div>' +
                (inc === undefined ? '<p class="info-label">الحوافز محتاجة صلاحية عرض المرتبات.</p>' :
                    (has('hr_incentives') ? '<div class="row hr-add">' + fg(3, 'الشهر', '<input class="form-control" type="month" id="pIncMonth" value="' + S.meta.today.slice(0, 7) + '">') + fg(3, 'المبلغ', '<input class="form-control" type="number" min="1" dir="ltr" id="pIncAmount">') +
                        fg(5, 'السبب', '<input class="form-control" id="pIncReason">') + '<div class="col-sm-1 form-group"><label>&nbsp;</label><button class="btn btn-success btn-block btn-action" id="pIncAdd"><i class="fa fa-plus"></i></button></div></div>' : '') +
                    (inc.length ? '<table class="table table-bordered table-condensed"><thead><tr><th>الشهر</th><th>المبلغ</th><th>السبب</th><th>أضافه</th></tr></thead><tbody>' + inc.map(function (i) {
                        return '<tr><td dir="ltr" class="text-right">' + esc(i.month) + '</td><td>' + hrNum(i.amount) + ' ج.م</td><td>' + esc(i.reason || '') + '</td><td><small>' + esc(i.created_by_name || '') + '</small></td></tr>';
                    }).join('') + '</tbody></table>' : '<p class="info-label">مفيش حوافز متسجلة.</p>')) + '</div>') + '</div>';
        }
        if (tab === 'custody') html += profileCustody(e);
        if (tab === 'log') html += e.log.length ? '<div class="table-scroll"><table class="table table-bordered table-condensed"><thead><tr><th>الوقت</th><th>العملية</th><th>التفاصيل</th><th>بواسطة</th></tr></thead><tbody>' +
            e.log.map(function (l) { return '<tr><td class="nowrap">' + esc(l.created_at) + '</td><td>' + esc(l.action) + '</td><td>' + esc(l.details || '') + '</td><td>' + esc(l.user_name || '') + '</td></tr>'; }).join('') + '</tbody></table></div>' : '<p class="info-label">مفيش عمليات مسجلة.</p>';
        $('#content').html(html + '</div>');
    }

    // العهدة في البروفايل: اللي معاه دلوقتي + تاريخ كل اللي استلمه ورجّعه (التسليم نفسه من سيستم الأصول)
    function profileCustody(e) {
        var hist = e.custody_history || [], open = e.items.length;
        var doc = function (hid, no) { return hid ? (has('system') ? '<a href="#" data-act="handover" data-id="' + hid + '">' + esc(no) + '</a>' : esc(no)) : '-'; };
        var html = '<div class="alert alert-' + (open ? 'warning' : 'success') + '"><i class="fa fa-' + (open ? 'briefcase' : 'check-circle') + '"></i> ' +
            (open ? 'معاه <b>' + open + '</b> صنف لسه ماترجعش. إخلاء الطرف مابيكملش غير لما كل العهدة ترجع بسند مرتجع ويترفع إقراره الموقّع.' : (hist.length ? 'سلّم كل العهدة اللي استلمها.' : 'لسه مااستلمش أي عهدة.')) +
            (e.dept_id && e.hr_status === 'نشط' ? ' <span class="info-label">تسليم العهدة بيتم من سيستم الأصول.</span>' : '') + '</div>';
        if (open) html += '<div class="vs-group-label">معاه دلوقتي</div>' + e.items.map(hrItemLine).join('');
        html += '<div class="vs-group-label"><i class="fa fa-history"></i> سجل العهدة (' + hist.length + ')</div>';
        if (!hist.length) return html + '<p class="info-label">مفيش سجل عهدة.</p>';
        return html + '<div class="table-scroll"><table class="table table-bordered table-condensed"><thead><tr><th>الصنف</th><th>كود الأصل</th><th>استلمه في</th><th>سند التسليم</th><th>رجّعه في</th><th>سند المرتجع</th><th>الحالة</th></tr></thead><tbody>' +
            hist.map(function (h) {
                var st = +h.pending_return ? '<span class="label label-warning">مرتجع جاري التوقيع</span>' : h.in_handover_id ? '<span class="label label-default">اترجع</span>'
                    : h.status === ST.sign ? '<span class="label label-info">جاري توقيع الاستلام</span>' : '<span class="label label-success">معاه</span>' + (h.status === ST.maint ? ' <small class="info-label">(في الصيانة)</small>' : '');
                return '<tr class="' + (h.in_handover_id && !+h.pending_return ? 'row-returned' : '') + '"><td>' + typeBadge(h) + ' ' + esc(h.name) + '</td><td dir="ltr">' + esc(h.code) + '</td><td><bdi>' + esc(h.assigned_at) + '</bdi></td><td>' + doc(h.out_handover_id, h.out_doc_no) + '</td>' +
                    '<td>' + (h.returned_at ? '<bdi>' + esc(h.returned_at) + '</bdi>' : '-') + '</td><td>' + doc(h.in_handover_id, h.in_doc_no) + '</td><td>' + st + '</td></tr>';
            }).join('') + '</tbody></table></div>';
    }

    $(document).on('click', '[data-hr-setup-tab]', function () { S.hrTab = $(this).data('hr-setup-tab'); $('#modal').modal('hide'); });

    // ---------- تعيين موظف (معالج)
    var HIRE_STEPS = ['البيانات الشخصية', 'الإدارة والوظيفة', 'المراجعة والحفظ'];
    views.hrhire = function () {
        hrView(function () {
            if (!S.hireDraft) S.hireDraft = { step: 0, d: { name: '', national_id: '', phone: '', code: '', dept_id: S.hireDept || '', title: '', salary: '', hire_date: S.meta.today } };
            S.hireDept = null;
            drawHire();
        });
        $('#content').on('click', '#hireNext', function () {
            var H = S.hireDraft, err = readHire();
            if (err) { $('#hireErr').text(err); return; }
            if (H.step < HIRE_STEPS.length - 1) { H.step++; drawHire(); return; }
            var $b = $(this).prop('disabled', true), d = H.d;
            api('hr.hire', { user_id: d.user_id || '', name: d.name, national_id: d.national_id, phone: d.phone, code: d.code, dept_id: d.dept_id, title: d.title, salary: has('hr_salary') ? d.salary : '', hire_date: d.hire_date }).then(function (r) {
                toast('تم تعيين ' + d.name + ' في ' + hrDeptName(+d.dept_id) + '، ويقدر يستلم عهدته من سيستم الأصول');
                S.hireDraft = null; S.hrSel = +d.dept_id; S.hrOpenAfter = r.employee_id;
                location.hash = 'hrorg';
            }).always(function () { $b.prop('disabled', false); });
        }).on('click', '#hirePrev', function () { readHire(); if (S.hireDraft.step) S.hireDraft.step--; drawHire(); })
            .on('change', '#hDept', function () { readHire(); drawHire(); })
            .on('change', '#hUser', function () {
                var u = (S.hireDraft.users || []).filter(function (x) { return String(x.id) === this.value; }, this)[0];
                if (u && !$.trim($('#hName').val())) $('#hName').val(u.name);
            })
            .on('input', '#hSalary', function () { $('#hireIns').html(hireInsText(+this.value || 0)); });
    };
    function readHireSafe() { var st = S.hireDraft.step; if (st === 0 && $('#hName').length) { var d = S.hireDraft.d; d.name = $.trim($('#hName').val()); d.national_id = $.trim($('#hNid').val()); d.phone = $.trim($('#hPhone').val()); d.code = $.trim($('#hCode').val()); d.user_id = $('#hUser').val() || ''; } }
    function readHire() {
        var d = S.hireDraft.d, step = S.hireDraft.step, v = function (id) { var $e = $('#' + id); return $e.length ? $.trim($e.val()) : null; };
        if (step === 0) { d.user_id = v('hUser') || ''; d.name = v('hName'); d.national_id = v('hNid'); d.phone = v('hPhone'); d.code = v('hCode'); if (d.name.length < 5) return 'اكتب اسم الموظف بالكامل'; if (d.national_id && !/^\d{14}$/.test(d.national_id)) return 'الرقم القومي 14 رقم'; }
        if (step === 1) {
            d.dept_id = v('hDept'); d.title = v('hTitle'); d.hire_date = v('hHired'); if (has('hr_salary')) d.salary = v('hSalary');
            if (!d.dept_id) return 'اختر الإدارة'; if (!d.title) return 'اكتب المسمى الوظيفي'; if (has('hr_salary') && !(+d.salary > 0)) return 'اكتب المرتب الشهري';
        }
        return '';
    }
    function hireInsText(sal) {
        var r = S.hr.rates;
        return sal ? 'التأمين الاجتماعي ' + hrNum(sal * r.social / 100) + ' والصحي ' + hrNum(sal * r.health / 100) + '، وإجمالي التكلفة <b>' + hrNum(sal * (1 + (r.social + r.health) / 100)) + ' ج.م</b>.' : 'التأمينات بتتحسب لوحدها من المرتب.';
    }
    function drawHire() {
        var H = S.hireDraft, d = H.d, b = '';
        if (H.step === 0 && !H.users) { H.users = []; api('hr.user_options', null, 'GET').then(function (u) { H.users = u; if (S.hireDraft === H && H.step === 0) { readHireSafe(); drawHire(); } }); }
        if (H.step === 0) b = '<div class="alert alert-info hire-user"><b><i class="fa fa-user-circle"></i> اسند الموظف لحساب مستخدم (اختياري):</b> <select class="form-control input-sm" id="hUser"><option value="">— من غير حساب —</option>' +
            (H.users || []).map(function (u) { return '<option value="' + u.id + '"' + (+d.user_id === u.id ? ' selected' : '') + '>' + esc(u.name) + ' (' + esc(u.username) + ')</option>'; }).join('') + '</select>' +
            ' <small>الحسابات اللي اتعملت من «المستخدمين» ولسه مش مربوطة بموظف. الموظف هيقدر يدخل «عهدتي» بيه.</small></div>' + '<div class="row">' + fg(6, 'الاسم بالكامل *', '<input class="form-control" id="hName" value="' + esc(d.name) + '" placeholder="مثال: مصطفى حسام الدين">') +
            fg(3, 'الرقم القومي', '<input class="form-control" id="hNid" dir="ltr" maxlength="14" value="' + esc(d.national_id) + '">') + fg(3, 'كود الموظف', '<input class="form-control" id="hCode" value="' + esc(d.code) + '">') +
            fg(4, 'الموبايل', '<input class="form-control" id="hPhone" dir="ltr" value="' + esc(d.phone) + '" placeholder="01xxxxxxxxx">') + '</div>';
        if (H.step === 1) {
            var m = d.dept_id && hrMgr(+d.dept_id), sal = +d.salary || 0;
            b = '<div class="row">' + fg(4, 'الإدارة / القسم *', '<select class="form-control" id="hDept">' + hrDeptOptions(d.dept_id, '-- اختر --') + '</select>') +
                fg(4, 'المسمى الوظيفي *', '<input class="form-control" id="hTitle" value="' + esc(d.title) + '" placeholder="مثال: محاسب">') +
                (has('hr_salary') ? fg(2, 'المرتب الشهري *', '<input class="form-control" id="hSalary" type="number" min="0" step="100" dir="ltr" value="' + esc(d.salary) + '">') : '') +
                fg(2, 'تاريخ التعيين', '<input class="form-control" id="hHired" type="date" value="' + esc(d.hire_date) + '">') + '</div>' +
                '<div class="alert alert-info">المدير المباشر هيبقى: <b>' + (m ? esc(m.name) + ' (' + esc(m.title) + ')' : (d.dept_id ? 'مدير الإدارة الأعلى' : 'حسب الإدارة')) + '</b> تلقائي من الشجرة.' +
                (has('hr_salary') ? ' <span id="hireIns">' + hireInsText(sal) + '</span>' : '') +
                (has('hr_salary') || !S.meta.hr_money ? '' : '<br>المرتب بيحدده اللي معاه صلاحية «عرض المرتبات» من تسكين الموظفين.') + '</div>';
        }
        if (H.step === 2) {
            var acc = d.user_id && (H.users || []).filter(function (u) { return String(u.id) === String(d.user_id); })[0];
            b = '<div class="emp-info">' + [['الاسم', d.name], ['حساب الدخول', acc ? acc.username : 'من غير حساب'], ['الإدارة', hrDeptName(+d.dept_id)], ['المسمى', d.title], ['تاريخ التعيين', d.hire_date], ['الموبايل', d.phone || '-']].map(function (x) { return '<span><span class="info-label">' + x[0] + ':</span> ' + esc(x[1]) + '</span>'; }).join('') +
                (has('hr_salary') ? '<span><span class="info-label">المرتب:</span> ' + money(d.salary) + '</span>' : '') + '</div>' +
                '<div class="alert alert-info">بعد الحفظ: الموظف <b>بيتعيّن على طول ويبقى «نشط»</b> في الشجرة، ويظهر في سيستم الأصول علشان مسؤول العهد يسلّمه عهدته (اللابتوب وغيره). اللي بيستلمه بيتسجل في بروفايله هنا. وارفع عقد العمل الموقّع وأوراقه من بروفايله وقت ما تحب.</div>';
        }
        $('#content').html('<div class="page-head"><h3><i class="fa fa-user-plus"></i> تعيين موظف جديد</h3></div><div class="box"><div class="hire-steps">' +
            HIRE_STEPS.map(function (s, n) { return '<span class="hire-step' + (n === H.step ? ' on' : n < H.step ? ' ok' : '') + '"><span class="n">' + (n + 1) + '</span> ' + s + '</span>'; }).join('') + '</div>' + b +
            '<div class="hire-foot"><button class="btn btn-default btn-action" id="hirePrev"' + (H.step ? '' : ' disabled') + '>السابق</button><span class="text-danger" id="hireErr"></span>' +
            '<button class="btn btn-' + (H.step === HIRE_STEPS.length - 1 ? 'success' : 'primary') + ' btn-action" id="hireNext">' + (H.step === HIRE_STEPS.length - 1 ? '<i class="fa fa-check"></i> حفظ وتعيين الموظف' : 'التالي') + '</button></div></div>');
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
                confirmBox('إصدار شهادة إخلاء الطرف لـ «' + e.name + '»؟ الموظف هيتشال من الشجرة، وحساب «عهدتي» بتاعه هيتقفل.').then(function () {
                    api('hr.certify', { employee_id: e.id }).then(function (r) { toast('اتصدرت شهادة إخلاء الطرف ' + r.cert_no + ' لـ ' + e.name); S.hrLeaveSel = null; current.reload(); });
                });
            }).on('click', '#hrLeaveCancel', function () {
                var e = hrEmp(S.hrLeaveSel);
                confirmBox('إلغاء إخلاء طرف «' + e.name + '» ورجوعه «نشط»؟').then(function () { api('hr.leave_cancel', { employee_id: e.id }).then(function () { toast('اتلغى إخلاء الطرف'); current.reload(); }); });
            }).on('click', '[data-hr-return]', function () {
                // المرتجع بنفس شاشة نظام الأصول (سند مرتجع + جاري التوقيع لحد رفع الإقرار)
                var only = $(this).data('hr-return'), e = hrEmp(S.hrLeaveSel);
                api('custody.list', { employee_id: e.id, state: 'active' }, 'GET').then(function (rows) {
                    rows = rows.filter(function (r) { return !r.in_handover_id && r.item_status !== ST.maint && (only === 'all' || +r.id === +only); });
                    if (!rows.length) { toast('مفيش عهدة ينفع ترجع دلوقتي', 'warning'); return; }
                    returnDialog(rows, false);
                });
            });
    };
    function drawLeave() {
        var act = S.hr.employees.filter(function (e) { return e.dept_id && e.hr_status === 'نشط'; });
        var leaving = S.hr.employees.filter(function (e) { return e.hr_status === 'إخلاء طرف'; });
        if (S.hrLeavePick) { var p = hrEmp(S.hrLeavePick); S.hrLeavePick = null; if (p && p.hr_status === 'إخلاء طرف') S.hrLeaveSel = p.id; else if (p) S.hrPre = p.id; }
        if (!S.hrLeaveSel || !leaving.some(function (e) { return e.id === S.hrLeaveSel; })) S.hrLeaveSel = leaving.length ? leaving[0].id : null;
        var html = '<div class="page-head"><h3><i class="fa fa-user-times"></i> إنهاء الخدمة وإخلاء الطرف</h3></div><div class="row"><div class="col-md-6"><div class="box">' +
            '<div class="vs-group-label">بدء إنهاء خدمة موظف</div><div class="row">' +
            fg(12, 'الموظف', '<select class="form-control" id="leaveEmp">' + act.map(function (e) { return '<option value="' + e.id + '"' + (S.hrPre === e.id ? ' selected' : '') + '>' + esc(e.name) + ' — ' + esc(e.title || '') + ' (' + e.items.length + ' عهدة)</option>'; }).join('') + '</select>') +
            fg(6, 'السبب', '<select class="form-control" id="leaveReason">' + options(S.hr.reasons) + '</select>') + fg(6, 'آخر يوم عمل', '<input class="form-control" type="date" id="leaveDate" value="' + S.meta.today + '">') +
            fg(12, 'ملاحظات', '<input class="form-control" id="leaveNotes">') + '</div>' +
            '<button class="btn btn-warning btn-action" id="leaveStart"' + (act.length ? '' : ' disabled') + '><i class="fa fa-sign-out"></i> بدء إخلاء الطرف</button>' +
            '<p class="info-label small" style="margin-top:8px">أول ما تبدأ، الموظف بيبقى «إخلاء طرف» ومايقدرش يستلم عهد جديدة. وشهادة إخلاء الطرف مابتطلعش غير لما كل عهده ترجع بإقرار موقّع وكل البنود تتقفل.</p></div></div>' +
            '<div class="col-md-6"><div class="box"><div class="vs-group-label">موظفين في إخلاء طرف (' + leaving.length + ')</div>' +
            (leaving.length ? leaving.map(function (e) {
                return '<div class="hr-item' + (e.id === S.hrLeaveSel ? ' sel' : '') + '"><div><b>' + esc(e.name) + '</b> <small class="info-label">' + esc((e.offboard || {}).reason || '') + ' — آخر يوم ' + dt((e.offboard || {}).last_day || '') + '</small></div><div>' +
                    (e.items.length ? '<span class="label label-warning">' + e.items.length + ' عهدة لسه معاه</span>' : '<span class="label label-success">العهد رجعت كلها</span>') +
                    ' <button class="btn btn-primary btn-xs" data-leave-open="' + e.id + '">فتح</button></div></div>';
            }).join('') : '<p class="info-label">مفيش حد في إخلاء طرف دلوقتي.</p>') + '</div></div></div>';
        S.hrPre = null;
        var e = S.hrLeaveSel && hrEmp(S.hrLeaveSel);
        if (e) {
            var off = e.offboard || {}, checks = off.checks || {}, done = Object.keys(S.hr.offboard).every(function (k) { return checks[k]; });
            var returnable = e.items.filter(function (i) { return i.status !== ST.maint && !+i.pending_return && i.status !== ST.sign; }).length;
            var unsignedOut = e.items.filter(function (i) { return i.status === ST.sign && !+i.pending_return; }).length;
            var why = []; if (e.items.length) why.push('لسه معاه ' + e.items.length + ' عهدة'); if (!done) why.push('فيه بنود لسه ماتقفلتش');
            html += '<div class="box"><div class="vs-group-label">إخلاء طرف: ' + esc(e.name) + ' ' + hrPill(e.hr_status) + ' <small class="info-label">' + esc(e.title || '') + ' — ' + esc(hrDeptName(e.dept_id)) + ' — آخر يوم ' + dt(off.last_day || '') + '</small></div><div class="row"><div class="col-md-7">' +
                '<div class="vs-group-label">1. مرتجع العهد (بنفس مسار نظام الأصول)</div>' +
                (e.items.length ? e.items.map(function (i) {
                    var act2 = has('edit') && i.status !== ST.maint && !+i.pending_return ? '<button class="btn btn-warning btn-xs btn-action" data-hr-return="' + i.custody_id + '"><i class="fa fa-undo"></i> ' + (i.status === ST.sign ? 'إلغاء التسليم' : 'عمل مرتجع') + '</button>' : '';
                    return hrItemLine(i).replace(/<\/div>$/, (act2 ? ' ' + act2 : '') + '</div>');
                }).join('') : '<div class="alert alert-success">كل العهد رجعت.</div>') +
                (has('edit') && returnable + unsignedOut > 1 ? '<button class="btn btn-warning btn-sm btn-action" data-hr-return="all"><i class="fa fa-undo"></i> مرتجع كل العهد مرة واحدة</button>' : '') +
                (!has('edit') && e.items.length ? '<p class="info-label small">المرتجع بيعمله مسؤول العهد من نظام الأصول (صلاحية «تسليم ومرتجع ونقل»).</p>' : '') +
                '<p class="info-label small">«عمل مرتجع» بيعمل سند مرتجع والعهدة بتبقى «جاري التوقيع». ولما إقرار المرتجع الموقّع يترفع على السند، بتبقى المخزن أو هالك أو مفقودة.</p></div>' +
                '<div class="col-md-5"><div class="vs-group-label">2. بنود إخلاء الطرف</div><div class="hr-checks">' + Object.keys(S.hr.offboard).map(function (k) {
                    return '<label class="hr-check' + (checks[k] ? ' done' : '') + '"><input type="checkbox" data-hr-off="' + k + '"' + (checks[k] ? ' checked' : '') + '> ' + esc(S.hr.offboard[k]) + '</label>';
                }).join('') + '</div><div class="vs-group-label">3. شهادة إخلاء الطرف</div>' +
                '<button class="btn btn-success btn-action" id="hrCertify"' + (!e.items.length && done ? '' : ' disabled') + '><i class="fa fa-certificate"></i> إصدار شهادة إخلاء الطرف</button> ' +
                '<button class="btn btn-default btn-action" id="hrLeaveCancel">إلغاء إخلاء الطرف</button>' +
                (!e.items.length && done ? '' : '<p class="text-danger small" style="margin-top:6px">مينفعش لسه: ' + why.join('، ') + '</p>') + '</div></div></div>';
        }
        $('#content').html(html);
    }

    // ---------- إعدادات الـ HR: الإدارات، والتسكين، والتأمينات
    var HR_TABS = [['structure', 'الإدارات والهيكل', 'hr_structure'], ['place', 'تسكين الموظفين', 'hr_place'], ['insurance', 'التأمينات', 'hr_settings'], ['bonus', 'البونس السنوي', 'hr_settings']];
    views.hrsetup = function () {
        hrView(drawSetup);
        var keepFocus = function (id) { return function () { var $e = $('#' + id); if ($e.length) $e.focus(); }; };
        $('#content').on('click', '[data-hr-emp]', function (e) { e.preventDefault(); hrEmpCard(+$(this).data('hr-emp')); })
            .on('click', '[data-hr-tab]', function () { S.hrTab = $(this).data('hr-tab'); drawSetup(); })
            .on('click', '#addDept', function () {
                api('hr.dept_save', { name: $('#newDeptName').val(), parent_id: $('#newDeptParent').val() }).then(function () { toast('الإدارة اتضافت للشجرة'); current.reload(); });
            }).on('change', '[data-dept-row] input, [data-dept-row] select', function () {
                var $r = $(this).closest('[data-dept-row]'), id = $r.data('dept-row'), focus = this.id;
                api('hr.dept_save', { id: id, name: $r.find('.d-name').val(), parent_id: $r.find('.d-parent').val() || '', manager_id: $r.find('.d-mgr').val() || 0 })
                    .then(function () { loadLookups(); return current.reload(); }, function () { current.reload(); }).then(keepFocus(focus));
            }).on('click', '[data-dept-del]', function () {
                var id = $(this).data('dept-del');
                confirmBox('حذف الإدارة دي من الشجرة؟').then(function () { api('hr.dept_delete', { id: id }).then(function () { toast('اتحذفت'); loadLookups(); current.reload(); }); });
            }).on('change', '[data-place]', function () {
                var f = $(this).data('place'), data = { employee_id: $(this).closest('tr').data('emp') }, focus = this.id;
                data[f] = this.type === 'checkbox' ? (this.checked ? 1 : 0) : $(this).val();
                api('hr.place', data).then(function () { loadLookups(); return current.reload(); }, function () { current.reload(); }).then(keepFocus(focus));
            }).on('click', '#saveBonus', function () {
                api('hr.bonus_save', { months: $('#bonusMonths').val() }).then(function () { toast('اتحفظ البونس السنوي'); current.reload(); });
            }).on('click', '#saveRates', function () {
                api('hr.rates_save', { social: $('#rateSocial').val(), health: $('#rateHealth').val() }).then(function () { toast('اتحفظت نسب التأمينات'); current.reload(); });
            });
    };
    function drawSetup() {
        var tabs = HR_TABS.filter(function (t) { return has(t[2]); });
        if (!tabs.some(function (t) { return t[0] === S.hrTab; })) S.hrTab = tabs[0][0];
        var html = '<div class="page-head"><h3><i class="fa fa-sliders"></i> إعدادات الـ HR</h3></div><div class="box"><div class="hr-tabs">' +
            tabs.map(function (t) { return '<button type="button" class="btn btn-' + (t[0] === S.hrTab ? 'primary' : 'default') + ' btn-action" data-hr-tab="' + t[0] + '">' + t[1] + '</button>'; }).join(' ') +
            (has('users') ? ' <a class="btn btn-link" href="#users"><i class="fa fa-user-secret"></i> صلاحيات الـ HR لكل مستخدم من «المستخدمين والصلاحيات»</a>' : '') + '</div>';
        if (S.hrTab === 'structure') {
            var rows = '';
            (function walk(d, depth) {
                var sub = hrSub(d.id), members = S.hr.employees.filter(function (e) { return e.dept_id === d.id; }), m = hrMgr(d.id);
                rows += '<tr data-dept-row="' + d.id + '"><td class="nowrap info-label">' + new Array(depth + 1).join('— ') + '</td>' +
                    '<td><input class="form-control input-sm d-name" id="dn' + d.id + '" value="' + esc(d.name) + '"></td>' +
                    '<td>' + (d.parent_id ? '<select class="form-control input-sm d-parent" id="dp' + d.id + '">' + hrDeptOptions(d.parent_id, undefined, sub) + '</select>' : '<span class="info-label">أعلى الشجرة</span>') + '</td>' +
                    '<td><select class="form-control input-sm d-mgr" id="dm' + d.id + '"><option value="0">— بدون مدير —</option>' + members.map(function (e) { return '<option value="' + e.id + '"' + (m && m.id === e.id ? ' selected' : '') + '>' + esc(e.name) + '</option>'; }).join('') + '</select></td>' +
                    '<td>' + members.length + '</td><td>' + (d.parent_id ? '<button class="btn btn-danger btn-xs" data-dept-del="' + d.id + '"' + (members.length || hrKids(d.id).length ? ' disabled title="فيها موظفين أو أقسام تحتها، انقلهم الأول"' : '') + '><i class="fa fa-trash"></i></button>' : '') + '</td></tr>';
                hrKids(d.id).forEach(function (k) { walk(k, depth + 1); });
            })(hrRoot(), 0);
            html += '<div class="row hr-add">' + fg(5, 'اسم الإدارة أو القسم الجديد', '<input class="form-control" id="newDeptName" placeholder="مثال: التسويق">') +
                fg(5, 'تابعة لـ', '<select class="form-control" id="newDeptParent">' + hrDeptOptions(hrRoot().id) + '</select>') +
                '<div class="col-sm-2 form-group"><label>&nbsp;</label><button class="btn btn-success btn-block btn-action" id="addDept"><i class="fa fa-plus"></i> إضافة للشجرة</button></div></div>' +
                '<div class="table-scroll"><table class="table table-bordered table-condensed hr-edit"><thead><tr><th>المستوى</th><th>اسم الإدارة</th><th>تابعة لـ</th><th>مدير الإدارة</th><th>الموظفين</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
                '<p class="info-label small">أي تغيير بيتحفظ ويظهر في الشجرة على طول. نقل إدارة لتحت إدارة تانية بيشيل معاها أقسامها وموظفيها. المدير بيتختار من موظفين الإدارة نفسها، ومنه بيتحدد «المدير المباشر» لباقي موظفيها. واسم الإدارة هو نفسه «القسم» في نظام الأصول.</p>';
        }
        if (S.hrTab === 'place') {
            var sal = has('hr_salary'), list = S.hr.employees.slice().sort(function (a, b) { return (!!a.dept_id - !!b.dept_id) || a.name.localeCompare(b.name, 'ar'); });
            html += '<div class="alert alert-info">سكّن كل موظف في مكانه في الشجرة' + (sal ? '، وحدد مرتبه. خانة التأمين لو فاضية بتتحسب بالنسبة من المرتب (' + S.hr.rates.social + '% اجتماعي و' + S.hr.rates.health + '% صحي)، ولو كتبت مبلغ بيتحسب المبلغ ده للموظف.' : (S.meta.hr_money ? '. المرتبات مش ظاهرة لأن حسابك مالوش صلاحية «عرض المرتبات والتأمينات».' : '.')) +
                ' الموظفين الجداد بيتضافوا من «تعيين موظف»، والموظف اللي مش متسكّن مايقدرش يستلم عهدة.</div>' +
                '<div class="table-scroll"><table class="table table-bordered table-condensed hr-edit"><thead><tr><th>الموظف</th><th>الإدارة</th><th>المسمى الوظيفي</th><th>مدير الإدارة</th>' + (sal ? '<th>المرتب</th><th>تأمين اجتماعي</th><th>تأمين صحي</th><th>إجمالي التكلفة</th>' : '') + '</tr></thead><tbody>' +
                list.map(function (e) {
                    return '<tr data-emp="' + e.id + '" class="' + (e.dept_id ? '' : 'warning') + '"><td><a href="#" data-hr-emp="' + e.id + '">' + esc(e.name) + '</a>' + (e.dept_id ? '' : '<br><small class="text-warning">لسه ماتسكنش</small>') + '</td>' +
                        '<td><select class="form-control input-sm" id="pd' + e.id + '" data-place="dept_id">' + hrDeptOptions(e.dept_id, '— غير مسكّن —') + '</select></td>' +
                        '<td><input class="form-control input-sm" id="pt' + e.id + '" data-place="title" value="' + esc(e.title) + '"></td>' +
                        '<td class="text-center"><input type="checkbox" id="pm' + e.id + '" data-place="is_manager"' + (+e.is_manager ? ' checked' : '') + (e.dept_id ? '' : ' disabled') + '></td>' +
                        (sal ? '<td><input class="form-control input-sm" type="number" min="0" step="100" dir="ltr" id="ps' + e.id + '" data-place="salary" value="' + (+e.salary || '') + '"></td>' +
                            '<td><input class="form-control input-sm" type="number" min="0" step="10" dir="ltr" id="pso' + e.id + '" data-place="social_ins" value="' + (e.social_ins !== null ? e.social_ins : '') + '" placeholder="' + hrNum(e.social) + ' تلقائي"></td>' +
                            '<td><input class="form-control input-sm" type="number" min="0" step="10" dir="ltr" id="ph' + e.id + '" data-place="health_ins" value="' + (e.health_ins !== null ? e.health_ins : '') + '" placeholder="' + hrNum(e.health) + ' تلقائي"></td>' +
                            '<td class="nowrap"><b>' + hrNum(e.total) + '</b> ج.م</td>' : '') + '</tr>';
                }).join('') + '</tbody></table></div>';
        }
        if (S.hrTab === 'bonus') {
            var bm = S.hr.bonus_months;
            html += '<div class="row" style="max-width:720px">' + fg(4, 'البونس السنوي (عدد شهور من المرتب)', '<input class="form-control" type="number" min="0" max="24" step="0.5" dir="ltr" id="bonusMonths" value="' + bm + '">') +
                '<div class="col-sm-4 form-group"><label>&nbsp;</label><button class="btn btn-success btn-block btn-action" id="saveBonus"><i class="fa fa-check"></i> حفظ</button></div></div>' +
                '<div class="alert alert-info" style="max-width:720px">البونس = المرتب × ' + monthsText(bm) + ' × نسبة التقييم. مثال على مرتب 10,000 ج.م: تقييم 100% = <b>' + hrNum(10000 * bm) + '</b>، وتقييم 75% = <b>' + hrNum(10000 * bm * 0.75) + '</b>.<br>' +
                'التقييم بيحطه مدير الإدارة لفريقه من «تقييم فريقي» (صلاحية «تقييم فريقي»)، أو الـ HR لأي موظف (صلاحية «الحوافز الشهرية والبونس»).</div>';
        }
        if (S.hrTab === 'insurance') {
            var r = S.hr.rates || { social: 0, health: 0 }, ex = 10000;
            html += '<div class="row" style="max-width:720px">' + fg(4, 'التأمين الاجتماعي (% من المرتب)', '<input class="form-control" type="number" min="0" max="100" step="0.25" dir="ltr" id="rateSocial" value="' + r.social + '">') +
                fg(4, 'التأمين الصحي (% من المرتب)', '<input class="form-control" type="number" min="0" max="100" step="0.25" dir="ltr" id="rateHealth" value="' + r.health + '">') +
                '<div class="col-sm-4 form-group"><label>&nbsp;</label><button class="btn btn-success btn-block btn-action" id="saveRates"><i class="fa fa-check"></i> حفظ</button></div></div>' +
                '<div class="alert alert-info" style="max-width:720px">مثال على مرتب ' + hrNum(ex) + ' ج.م: تأمين اجتماعي <b>' + hrNum(ex * r.social / 100) + '</b> + تأمين صحي <b>' + hrNum(ex * r.health / 100) + '</b> = إجمالي تكلفة <b>' + hrNum(ex * (1 + (r.social + r.health) / 100)) + ' ج.م</b>.<br>' +
                'أي موظف ليه مبلغ مختلف (زي الحد الأقصى للأجر التأميني) بيتكتب له من «تسكين الموظفين».</div>';
        }
        $('#content').html(html + '</div>');
    }

    // ------------------------------------------------------------ global actions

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
            case 'employee': employeeCard(id); break;
            case 'item': itemCard(id); break;
            case 'item-edit': itemForm(id, $t.data('type')); break;
            case 'employee-edit': employeeForm(id); break;
            case 'user-edit': userForm(id); break;
            case 'user-impersonate':
                confirmBox('ستدخل النظام باسم "' + $t.data('name') + '" وبصلاحياته فقط. متابعة؟').then(function () {
                    api('auth.impersonate', { id: id }).then(function () { location.hash = 'dashboard'; location.reload(); });
                });
                break;
            case 'item-restore':
                confirmBox('إرجاع الصنف ' + $t.data('code') + ' من «مفقودة» للمخزن؟ العملية هتتسجل في سجل العمليات باسمك.').then(function () {
                    api('items.restore', { id: id }).then(function () { $('#modal').modal('hide'); toast('الصنف رجع للمخزن'); refresh(); });
                });
                break;
            case 'item-delete':
                confirmBox('حذف الصنف نهائيًا؟').then(function () { api('items.delete', { id: id }).then(function () { $('#modal').modal('hide'); toast('تم الحذف'); refresh(); }); });
                break;
            case 'employee-delete':
                confirmBox('حذف الموظف نهائيًا؟ (للموظف اللي اتضاف بالغلط ومالوش أي سند عهدة)').then(function () {
                    api('employees.delete', { id: id }).then(function () { toast('تم الحذف'); S.hrProfileId = null; location.hash = 'hrorg'; });
                });
                break;
            case 'hr-profile': hrEmpCard(id); break;
            case 'return-selected': var r = selectedCustody(); if (r) returnDialog(r, false); break;
            case 'transfer-selected': var t = selectedCustody(); if (t) returnDialog(t, true); break;
        }
    });

    // بطاقات الأنواع في لوحة المتابعة تفتح صفحة العهد على تبويب النوع
    $(document).on('click', '[data-preset]', function () { if ($(this).attr('href') === '#custody') S.assetKind = 'custody'; S.preset = { view: ($(this).attr('href') || '').slice(1), values: $(this).data('preset') }; });

    $(document).on('click', '[data-tab-link]', function () {
        var t = String($(this).data('tab-link'));
        S.assetKind = isOrg(t) ? 'org' : 'custody';
        S.tabs[isOrg(t) ? 'org.list' : 'custody.list'] = t;
    });

    $(document).on('click', '[data-copy]', function (e) { e.preventDefault(); copyText($(this).data('copy'), $(this)); });

    // ------------------------------------------------------------ routing + auth

    function route() {
        var secs = mySections(), name = location.hash.slice(1);
        // من غير صفحة محددة: الشاشة الرئيسية، ولو قسم واحد بس مسموح يدخله على طول
        if (!name || name === 'home') name = secs.length === 1 ? secs[0].first : 'home';
        if (!views[name] || !canView(name)) name = secs.length === 1 ? secs[0].first : 'home';
        var sec = VIEW_ACCESS[name] ? VIEW_ACCESS[name][0] : null;
        current = null;
        // القائمة الجانبية فيها صفحات القسم الحالي بس، والشاشة الرئيسية من غير قائمة
        $('body').toggleClass('on-home', name === 'home');
        $('#menu li[data-section]').each(function () { $(this).toggle($(this).data('section') === sec && canView($(this).data('view'))); });
        $('#menu .menu-home, #btnHome').toggle(secs.length > 1);
        $('#headerSection').text(sec ? '— ' + S.meta.sections[sec] : '');
        $('#menu li').removeClass('active').filter('[data-view="' + name + '"]').addClass('active');
        $('#modal').modal('hide');
        $('#content').off();
        views[name]();
    }

    function loadLookups() {
        if (!has('system')) return $.when(S.lookups);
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
                toast('تم تسجيل الدخول. البيانات اللي كنت بتكتبها لسه موجودة، ولو كنت ضغطت حفظ قبل كده اضغطه تاني', 'success');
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
                showLogin();
                return;
            }
            sessionSync(d.session);
            SESS.lastPing = Date.now();
            $('body').removeClass('relogin');
            $('#loginNotice, #loginError, #sessionWarn').hide();
            $('#loginView').hide();
            $('#appView').show();
            $('#userName').text(S.user.name + (isAdmin() ? ' — ' + d.roles.admin : ''));
            // الدخول كمستخدم: شريط دائم بزر العودة، ولا يُطلب تغيير كلمة مرور المستخدم
            $('body').toggleClass('impersonating', !!S.impersonator);
            $('#impBar').toggle(!!S.impersonator);
            $('#impName').text(S.user.name + ' (' + S.user.username + ')');
            $('#btnChangePw').toggle(!S.impersonator);
            SYNC.v = null;
            return $.when(has('system') ? loadLookups() : $.when(), syncVersion().then(function (v) { SYNC.v = v; }, function () { return $.when(); })).then(function () {
                route();
                if (canView('maintenance')) api('maint.list', { status: 'new' }, 'GET', true).then(function (l) { setMaintBadge(l.length); });
                if (+S.user.must_change && !S.impersonator) passwordDialog(true);
            });
        });
    }

    $('#loginForm').on('submit', function (e) {
        e.preventDefault();
        $('#loginError').hide();
        var $f = $(this);
        api('auth.login', formData($f)).then(function () {
            $f.find('[name=password]').val('');
            return SESS.expired && S.user ? afterRelogin() : boot();
        }, function (msg) { $('#loginError').text(msg).show(); });
    });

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
