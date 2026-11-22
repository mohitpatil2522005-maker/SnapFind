//! Arabic catalog — exercises RTL directionality and the full set of LDML
//! plural categories (zero/one/two/few/many/other).

import type { TypedCatalog } from './en';

export const ar: TypedCatalog = {
  'app.title': 'إعدادات SnapFind',
  'app.shortName': 'SnapFind',
  'nav.backToHub': 'كل الإعدادات',
  'hub.title': 'الإعدادات',
  'hub.subtitle': 'اختر خيارًا لتهيئته. يفتح كل خيار في نافذة منفصلة.',

  'section.general': 'عام',
  'section.folders': 'المجلدات',
  'section.visual': 'البحث البصري',
  'section.meaning': 'البحث بالمعنى',
  'section.indexing': 'الفهرسة',
  'section.language': 'اللغة والمنطقة',
  'section.about': 'حول',
  'section.ai': 'ترتيب الذكاء الاصطناعي',
  'ai.desc': 'ترتيب سحابي لنتائج البحث: التضمين وإعادة الترتيب عبر Jina.',

  // AI ranking details (the Jina settings panel) --------------------------------
  'ai.title': 'ترتيب الذكاء الاصطناعي',
  'ai.subtitle':
    'ترتيب سحابي لنتائج البحث بالنص والصور باستخدام ذكاء اصطناعي من Jina. معطّل افتراضيًا؛ فعّله فقط إذا كنت مرتاحًا لإرسال نص OCR أو صور مصغّرة إلى Jina.',
  'ai.jinaKeyLabel': 'مفتاح API لـ Jina',
  'ai.jinaKeyDesc':
    'احصل على واحد من jina.ai/api-dashboard/key-manager. يُخزَّن المفتاح على هذا الكمبيوتر فقط ولا يُعرَض مرة أخرى بعد الحفظ.',
  'ai.keySaved': 'تم حفظ المفتاح',
  'ai.saveKey': 'حفظ المفتاح',
  'ai.replaceKey': 'استبدال المفتاح',
  'ai.testConnection': 'اختبار الاتصال',
  'ai.testing': 'جارٍ الاختبار…',
  'ai.remove': 'إزالة',
  'ai.rerankTitle': 'إعادة ترتيب أفضل النتائج',
  'ai.rerankDesc':
    'يرسل الاستعلام ونص أفضل المرشحين إلى أداة إعادة ترتيب Jina لرأي ثانٍ. يستخدم نفس النص مثل فهرس المعنى.',
  'ai.textModelLabel': 'نموذج تضمين النص',
  'ai.imageModelLabel': 'نموذج تضمين الصور',
  'ai.rerankerModelLabel': 'نموذج أداة إعادة الترتيب',
  'ai.indexTitle': 'فهرس المعنى',
  'ai.indexStatus': '{text} نص و{image} صورة · {pending} في انتظار · {failed} فاشل',
  'ai.noIndex': 'لا يوجد فهرس بعد.',
  'ai.buildIndex': 'إنشاء الفهرس',
  'ai.pauseIndex': 'إيقاف مؤقت',
  'ai.resumeIndex': 'استئناف',
  'ai.vectorsLocal':
    'تُخزَّن المتجهات محليًا في قاعدة بيانات SnapFind. إعادة البناء تعيد إرسال المحتوى للصور المتغيرة فقط.',
  'ai.meaningUploadWarning':
    'يُرسَل النص الذي تُقرأه من صورك إلى Jina لبناء هذه القائمة. الصور نفسها لا تُرسل.',
  'ai.visualUploadWarning':
    'يتم إرسال صور مصغّرة صغيرة من صورك إلى Jina لبناء القائمة البصرية.',
  'ai.rebuildIndex': 'إعادة بناء',
  'ai.indexProgress': 'جارٍ إنشاء الفهرس {processed} من {total}…',
  'ai.testOk': 'المفتاح يعمل ({latency} م.)',
  'ai.testRejected': 'تم رفض المفتاح: {message}',

  // Hub categories -------------------------------------------------------------
  'hub.group.search': 'البحث و AI',
  'hub.group.library': 'المكتبة',
  'hub.group.app': 'التطبيق',

  'common.on': 'مفعّل',
  'common.off': 'معطّل',
  'common.unavailable': 'غير متاح في هذه النسخة',
  'common.error': 'حدث خطأ ما: {message}',
  'common.confirm': 'إزالة؟',
  'common.cancel': 'إلغاء',
  'common.close': 'إغلاق',

  'general.shortcut.title': 'اختصار لوحة المفاتيح',
  'general.shortcut.desc':
    'يفتح SnapFind من أي مكان. تتم مطابقته مع الاختصارات التي تستخدمها التطبيقات الأخرى.',
  'general.shortcut.current': 'الاختصار الحالي',
  'general.shortcut.keyLabel': 'المفتاح',
  'general.shortcut.status.registered': 'مُسجَّل',
  'general.shortcut.status.conflict': 'مستخدم بالفعل من تطبيق آخر',
  'general.shortcut.status.error': 'تعذّر تسجيل هذا الاختصار',
  'general.start.title': 'البدء مع ويندوز',
  'general.start.desc': 'يبدأ في الشريط عند تسجيل الدخول، جاهزًا للاختصار.',

  'folders.intro':
    'يتم فهرسة الصور في هذه المجلدات ومراقبتها بحثًا عن صور جديدة. الاسم هو ما تبحث عنه عمليات in:name؛ إعادة تسمية مجلد أو إزالته تُخرج صوره من الفهرس.',
  'folders.count': {
    zero: 'لا مجلدات',
    one: 'مجلد واحد',
    two: 'مجلدان',
    few: '{count} مجلدات',
    many: '{count} مجلدًا',
    other: '{count} مجلدًا',
  },
  'folders.images': {
    zero: 'لا صور',
    one: 'صورة واحدة',
    two: 'صورتان',
    few: '{count} صور',
    many: '{count} صورة',
    other: '{count} صورة',
  },
  'folders.imagesIndexed': {
    zero: 'لا صور مفهرسة',
    one: 'صورة واحدة مفهرسة',
    two: 'صورتان مفهرستان',
    few: '{count} صور مفهرسة',
    many: '{count} صورة مفهرسة',
    other: '{count} صورة مفهرسة',
  },
  'folders.summary': '{folders} · {images}',
  'folders.nameLabel': 'اسم البحث',
  'folders.nameHint': 'يستخدم في عمليات بحث in:name',
  'folders.subfolders': 'المجلدات الفرعية',
  'folders.open': 'فتح في مدير الملفات',
  'folders.remove': 'إزالة من الفهرس',
  'folders.add': 'إضافة مجلد',
  'folders.empty': 'لا توجد مجلدات بعد. أضف واحدًا لبدء الفهرسة.',

  'model.title': 'النموذج: {name}',
  'model.notInstalled':
    'غير مثبَّت. تنزيل لمرة واحدة بحجم {size} من Hugging Face؛ لا يتم رفع أي شيء.',
  'model.downloading': 'جارٍ التنزيل…',
  'model.installed': 'مثبَّت. {size} على هذا الجهاز.',
  'model.error': 'فشل التنزيل: {message}',
  'model.progress': '{done} من {total}',
  'model.download': 'تنزيل',
  'model.retry': 'إعادة المحاولة',
  'model.cancel': 'إلغاء',
  'model.remove': 'إزالة',
  'model.source': '{name} · {license} · {source}',
  'model.unavailable': 'تنزيلات النماذج غير متاحة في هذه النسخة.',

  'visual.toggle.title': 'البحث عما تبدو عليه الصور',
  'visual.toggle.desc':
    'يجد "مخططًا شبكيًا" أو "مخططًا أعمدة" حتى عندما لا تحتوي الصورة على هذه الكلمات. عند تفعيله، يتم رفع معاينات الصور إلى Jina لبناء الفهرس.',
  'visual.gpu.title': 'استخدام بطاقة الرسومات',
  'visual.gpu.desc':
    'فهرسة بصرية أسرع بكثير عبر DirectX 12. يتم الرجوع إلى المعالج عند عدم العثور على معالج رسومات مناسب.',

  'meaning.toggle.title': 'البحث في نصوص الصور حسب معناها',
  'meaning.toggle.desc':
    'كلمة "invoice" تجد كذلك "receipt" و"factura"؛ و"sign in" تجد "log on". يعمل مع أكثر من 100 لغة. عند تفعيله، يتم رفع النص المقروء من صورك إلى Jina لبناء الفهرس.',

  'indexing.onedrive.title': 'تضمين ملفات OneDrive الموجودة على الإنترنت فقط',
  'indexing.onedrive.desc':
    'ينزّل الصور السحابية فقط حتى يمكن قراءتها. ثم تشغل مساحة على هذا الجهاز حتى يحرّرها OneDrive.',
  'indexing.workers.title': 'العمليات المتوازية',
  'indexing.workers.desc':
    'عدد الصور المقروءة في آن واحد. المزيد أسرع لكنه أكثر انشغالًا؛ يحتوي هذا الجهاز على {count} معالجًا منطقيًا.',
  'indexing.workers.summary': {
    zero: 'لا عمليات',
    one: 'عملية واحدة',
    two: 'عمليتان',
    few: '{count} عمليات',
    many: '{count} عملية',
    other: '{count} عملية',
  },
  'indexing.workers.increase': 'عمليات أكثر',
  'indexing.workers.decrease': 'عمليات أقل',
  'indexing.index.title': 'الفهرس',
  'indexing.index.images': {
    zero: 'لا صور',
    one: 'صورة واحدة',
    two: 'صورتان',
    few: '{count} صور',
    many: '{count} صورة',
    other: '{count} صورة',
  },
  'indexing.index.withText': '{count} بنص',
  'indexing.index.visual': '{count} بصري',
  'indexing.index.byMeaning': '{count} بالمعنى',
  'indexing.index.unreadable': '{count} غير مقروءة',
  'indexing.index.disk': '{size} على القرص',
  'indexing.index.stats': '{images} · {withText} · {visual} · {byMeaning} · {unreadable} · {disk}',
  'indexing.index.reindex': 'إعادة الفهرسة الآن',
  'indexing.index.rebuild': 'إعادة البناء…',
  'indexing.index.lastRun': 'آخر تشغيل {date}',
  'indexing.cache.title': 'ذاكرة الصور المصغرة',
  'indexing.cache.empty': 'فارغة. يتم إنشاء المعاينات الصغيرة عند الحاجة إليها في عمليات البحث.',
  'indexing.cache.desc': '{size} مستخدمة بواسطة {files} معاينة',
  'indexing.cache.clear': 'مسح',

  'about.title': 'حول SnapFind',
  'about.desc':
    'اعثر على أي لقطة شاشة أو صورة من خلال النص الموجود فيها أو من خلال مظهرها. تبقى صورك على هذا الجهاز؛ ترسل خيارات ترتيب الذكاء الاصطناعي النصوص أو المعاينات إلى Jina فقط عند تفعيلها.',
  'about.version': 'SnapFind {version}',
  'about.openData': 'فتح مجلد البيانات',
  'about.openLog': 'فتح السجل',

  'language.title': 'اللغة والمنطقة',
  'language.desc': 'لغة الواجهة، والصيغ الإقليمية للتواريخ والأوقات والأرقام، واتجاه النص.',
  'language.ui': 'لغة الواجهة',
  'language.region': 'المنطقة',
  'language.region.system': 'مطابقة اللغة',
  'language.direction': 'اتجاه النص',
  'language.direction.ltr': 'من اليسار إلى اليمين',
  'language.direction.rtl': 'من اليمين إلى اليسار',
  'language.preview': 'معاينة',
  'language.previewValue': '{count} · {date} · {size}',

  'unit.b': 'بايت',
  'unit.kb': 'ك.ب',
  'unit.mb': 'م.ب',
  'unit.gb': 'ج.ب',
  'unit.tb': 'ت.ب',
};
