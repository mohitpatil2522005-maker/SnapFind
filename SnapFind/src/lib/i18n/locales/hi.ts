//! Hindi catalog (launch locale per docs/i18n-plan.md).

import type { TypedCatalog } from './en';

export const hi: TypedCatalog = {
  'app.title': 'SnapFind सेटिंग्स',
  'app.shortName': 'SnapFind',
  'nav.backToHub': 'सभी सेटिंग्स',
  'hub.title': 'सेटिंग्स',
  'hub.subtitle': 'कॉन्फ़िगर करने के लिए कोई विकल्प चुनें। हर विकल्प अपनी अलग विंडो में खुलता है।',

  'section.general': 'सामान्य',
  'section.folders': 'फ़ोल्डर',
  'section.visual': 'विज़ुअल खोज',
  'section.meaning': 'अर्थ से खोज',
  'section.indexing': 'इंडेक्सिंग',
  'section.language': 'भाषा और क्षेत्र',
  'section.about': 'परिचय',
  'section.ai': 'AI रैंकिंग',
  'ai.desc': 'खोज परिणामों के लिए क्लाउड रैंकिंग: Jina के ज़रिए एम्बेडिंग और री-रैंकिंग।',

  // AI ranking details (the Jina settings panel) --------------------------------
  'ai.title': 'AI रैंकिंग',
  'ai.subtitle':
    'Jina AI से सिमेंटिक टेक्स्ट और विज़ुअल रैंकिंग। डिफ़ॉल्ट रूप से बंद है; सिर्फ़ तब चालू करें जब आप Jina को OCR टेक्स्ट या थंबनेल भेजने के लिए तैयार हों।',
  'ai.jinaKeyLabel': 'Jina API कुंजी',
  'ai.jinaKeyDesc':
    'jina.ai/api-dashboard/key-manager पर एक पाएँ। यह की केवल इस PC पर सहेजी जाती है और सहेजने के बाद दोबारा कभी नहीं दिखाई जाती।',
  'ai.keySaved': 'की सहेज ली गई',
  'ai.saveKey': 'की सहेजें',
  'ai.replaceKey': 'की बदलें',
  'ai.testConnection': 'कनेक्शन परीक्षण',
  'ai.testing': 'परीक्षण…',
  'ai.remove': 'हटाएँ',
  'ai.rerankTitle': 'शीर्ष परिणामों को पुनः क्रमबद्ध करें',
  'ai.rerankDesc':
    'क्वेरी और शीर्ष उम्मीदवारों के टेक्स्ट को Jina रीरैंकर को भेजता है, दूसरी राय माँगने के लिए। अर्थ-सूची के समान टेक्स्ट इस्तेमाल होता है।',
  'ai.textModelLabel': 'टेक्स्ट एम्बेडिंग मॉडल',
  'ai.imageModelLabel': 'इमेज एम्बेडिंग मॉडल',
  'ai.rerankerModelLabel': 'रीरैंकर मॉडल',
  'ai.indexTitle': 'अर्थ-सूची',
  'ai.indexStatus': '{text} टेक्स्ट और {image} इमेज वेक्टर · {pending} लंबित · {failed} विफल',
  'ai.noIndex': 'अभी कोई सूची नहीं।',
  'ai.buildIndex': 'सूची बनाएँ',
  'ai.pauseIndex': 'रोकें',
  'ai.resumeIndex': 'फिर शुरू करें',
  'ai.vectorsLocal':
    'वेक्टर SnapFind डेटाबेस में स्थानीय रूप से सहेजे जाते हैं। फिर से बिल्ड करने से बदले गए इमेज का केवल उसी का तत्व भेजा जाता है।',
  'ai.meaningUploadWarning':
    'आपके इमेज से पढ़ा गया टेक्स्ट Jina को भेजा जाता है ताकि यह सूची बन सके। इमेज स्वयं नहीं भेजी जाती।',
  'ai.visualUploadWarning':
    'विज़ुअल सूची बनाने के लिए आपके इमेज के थंबनेल Jina को भेजे जाते हैं।',
  'ai.rebuildIndex': 'पुनर्निर्माण',
  'ai.indexProgress': '{processed} में से {total} इंडेक्स हो रहा है…',
  'ai.testOk': 'की काम कर रही है ({latency} ms)।',
  'ai.testRejected': 'की अस्वीकार हो गई: {message}',

  // Hub categories -------------------------------------------------------------
  'hub.group.search': 'खोज और AI',
  'hub.group.library': 'लाइब्रेरी',
  'hub.group.app': 'ऐप',

  'common.on': 'चालू',
  'common.off': 'बंद',
  'common.unavailable': 'इस बिल्ड में उपलब्ध नहीं',
  'common.error': 'कुछ गलत हुआ: {message}',
  'common.confirm': 'हटाएँ?',
  'common.cancel': 'रद्द करें',
  'common.close': 'बंद करें',

  'general.shortcut.title': 'कीबोर्ड शॉर्टकट',
  'general.shortcut.desc': 'कहीं से भी SnapFind खोलता है। अन्य ऐप्स के शॉर्टकट से जाँचा जाता है।',
  'general.shortcut.current': 'वर्तमान शॉर्टकट',
  'general.shortcut.keyLabel': 'कुंजी',
  'general.shortcut.status.registered': 'दर्ज',
  'general.shortcut.status.conflict': 'पहले से किसी अन्य ऐप द्वारा उपयोग में',
  'general.shortcut.status.error': 'यह शॉर्टकट दर्ज नहीं हो सका',
  'general.start.title': 'Windows के साथ शुरू करें',
  'general.start.desc': 'साइन इन करने पर ट्रे में शुरू होता है, शॉर्टकट के लिए तैयार।',

  'folders.intro':
    'इन फ़ोल्डरों की छवियाँ इंडेक्स होती हैं और नई छवियों के लिए देखी जाती हैं। नाम वही है जो in:name खोजता है; फ़ोल्डर का नाम बदलने या हटाने से उसकी छवियाँ इंडेक्स से बाहर हो जाती हैं।',
  'folders.count': { one: '{count} फ़ोल्डर', other: '{count} फ़ोल्डर' },
  'folders.images': { one: '{count} छवि', other: '{count} छवियाँ' },
  'folders.imagesIndexed': {
    one: '{count} छवि इंडेक्स की गई',
    other: '{count} छवियाँ इंडेक्स की गईं',
  },
  'folders.summary': '{folders} · {images}',
  'folders.nameLabel': 'खोज का नाम',
  'folders.nameHint': 'in:name खोज में उपयोग होता है',
  'folders.subfolders': 'उप-फ़ोल्डर',
  'folders.open': 'फ़ाइल मैनेजर में खोलें',
  'folders.remove': 'इंडेक्स से हटाएँ',
  'folders.add': 'फ़ोल्डर जोड़ें',
  'folders.empty': 'अभी कोई फ़ोल्डर नहीं। इंडेक्सिंग शुरू करने के लिए एक जोड़ें।',

  'model.title': 'मॉडल: {name}',
  'model.notInstalled': 'इंस्टॉल नहीं। Hugging Face से एक बार {size} का डाउनलोड; कुछ भी अपलोड नहीं होता।',
  'model.downloading': 'डाउनलोड हो रहा है…',
  'model.installed': 'इंस्टॉल है। इस PC पर {size}।',
  'model.error': 'डाउनलोड विफल: {message}',
  'model.progress': '{total} में से {done}',
  'model.download': 'डाउनलोड करें',
  'model.retry': 'पुनः प्रयास करें',
  'model.cancel': 'रद्द करें',
  'model.remove': 'हटाएँ',
  'model.source': '{name} · {license} · {source}',
  'model.unavailable': 'इस बिल्ड में मॉडल डाउनलोड उपलब्ध नहीं हैं।',

  'visual.toggle.title': 'छवियाँ जैसी दिखती हैं, उससे खोजें',
  'visual.toggle.desc':
    '"नेटवर्क आरेख" या "बार चार्ट" ढूँढता है, भले ही छवि में ऐसे शब्द न हों। यह चालू होने पर इंडेक्स बनाने के लिए छवि प्रीव्यू Jina को भेजे जाते हैं।',
  'visual.gpu.title': 'ग्राफ़िक्स कार्ड का उपयोग करें',
  'visual.gpu.desc': 'DirectX 12 से कहीं तेज़ विज़ुअल इंडेक्सिंग। उपयुक्त GPU न मिलने पर प्रोसेसर पर चलता है।',

  'meaning.toggle.title': 'छवियों के टेक्स्ट को अर्थ से खोजें',
  'meaning.toggle.desc':
    '"invoice" से "receipt" और "factura" भी मिलते हैं; "sign in" से "log on"। 100+ भाषाओं में काम करता है। यह चालू होने पर इंडेक्स बनाने के लिए छवियों से पढ़ा गया टेक्स्ट Jina को भेजा जाता है।',

  'indexing.onedrive.title': 'OneDrive के केवल-ऑनलाइन फ़ाइलें शामिल करें',
  'indexing.onedrive.desc':
    'क्लाउड की छवियाँ डाउनलोड करता है ताकि उन्हें पढ़ा जा सके। तब तक वे इस PC पर जगह लेती हैं जब तक OneDrive उन्हें मुक्त न करे।',
  'indexing.workers.title': 'समानांतर वर्कर',
  'indexing.workers.desc':
    'एक साथ कितनी छवियाँ पढ़ी जाती हैं। ज़्यादा तेज़ लेकिन व्यस्त; इस PC में {count} लॉजिकल प्रोसेसर हैं।',
  'indexing.workers.summary': {
    one: '{count} वर्कर',
    other: '{count} वर्कर',
  },
  'indexing.workers.increase': 'और वर्कर',
  'indexing.workers.decrease': 'कम वर्कर',
  'indexing.index.title': 'इंडेक्स',
  'indexing.index.images': { one: '{count} छवि', other: '{count} छवियाँ' },
  'indexing.index.withText': '{count} टेक्स्ट सहित',
  'indexing.index.visual': '{count} विज़ुअल',
  'indexing.index.byMeaning': '{count} अर्थ से',
  'indexing.index.unreadable': '{count} अपठनीय',
  'indexing.index.disk': 'डिस्क पर {size}',
  'indexing.index.stats': '{images} · {withText} · {visual} · {byMeaning} · {unreadable} · {disk}',
  'indexing.index.reindex': 'अभी री-इंडेक्स करें',
  'indexing.index.rebuild': 'पुनर्निर्माण…',
  'indexing.index.lastRun': 'अंतिम बार {date}',
  'indexing.cache.title': 'थंबनेल कैश',
  'indexing.cache.empty': 'खाली। छोटे प्रीव्यू तब बनते हैं जब खोज को उनकी ज़रूरत होती है।',
  'indexing.cache.desc': '{files} प्रीव्यू में {size} उपयोग में',
  'indexing.cache.clear': 'साफ़ करें',

  'about.title': 'SnapFind के बारे में',
  'about.desc':
    'कोई भी स्क्रीनशॉट या छवि उसमें लिखे टेक्स्ट या उसके दिखने से ढूँढें। आपकी छवियाँ इसी PC पर रहती हैं; AI रैंकिंग के विकल्प चालू करने पर ही टेक्स्ट या प्रीव्यू Jina को भेजते हैं।',
  'about.version': 'SnapFind {version}',
  'about.openData': 'डेटा फ़ोल्डर खोलें',
  'about.openLog': 'लॉग खोलें',

  'language.title': 'भाषा और क्षेत्र',
  'language.desc': 'इंटरफ़ेस की भाषा, तारीख़ों, समय और संख्याओं के क्षेत्रीय प्रारूप, और टेक्स्ट की दिशा।',
  'language.ui': 'इंटरफ़ेस की भाषा',
  'language.region': 'क्षेत्र',
  'language.region.system': 'भाषा के अनुसार',
  'language.direction': 'टेक्स्ट की दिशा',
  'language.direction.ltr': 'बाएँ से दाएँ',
  'language.direction.rtl': 'दाएँ से बाएँ',
  'language.preview': 'पूर्वावलोकन',
  'language.previewValue': '{count} · {date} · {size}',

  'unit.b': 'बाइट',
  'unit.kb': 'KB',
  'unit.mb': 'MB',
  'unit.gb': 'GB',
  'unit.tb': 'TB',
};
