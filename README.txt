وحدة المستودع والمبيعات لتطبيق خشفة (khushfa)
==============================================

محتويات الحزمة:
1. khushfa-wh-sales.html : صفحة جاهزة للتجربة المباشرة في المتصفح.
2. khushfa-wh-sales.css  : تنسيقات القسم معزولة داخل #khWhSalesModule.
3. khushfa-wh-sales.js   : منطق الترتيب الأبجدي العربي، إدارة 3 مستودعات قابلة للتسمية، وإدخال السعر الأولي بالدولار مع عرض وفوترة بالليرة السورية الجديدة فقط.

طريقة الدمج في index_3.html دون تعديل بقية البرنامج:
- انسخ الوسم <section id="khWhSalesModule">...</section> إلى قسم المستودع والمبيعات.
- أضف <link rel="stylesheet" href="khushfa-wh-sales.css"> في <head>.
- أضف <script src="khushfa-wh-sales.js"></script> قبل </body>.
