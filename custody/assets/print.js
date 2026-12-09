// أزرار صفحات الطباعة (طباعة / إغلاق) بدل onclick المضمّن، علشان سياسة CSP بتمنع السكريبتات المضمّنة
document.addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('[data-print-act]') : null;
    if (!b) return;
    if (b.getAttribute('data-print-act') === 'print') window.print(); else window.close();
});
