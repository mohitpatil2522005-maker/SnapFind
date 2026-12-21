/// OCR scripts that Google ML Kit can run on-device.
///
/// Stored in settings by [id] so the list stays stable across releases.
enum OcrScript { latin, devanagari, japanese, korean, chinese }

extension OcrScriptX on OcrScript {
  String get id => name;

  String get label => switch (this) {
    OcrScript.latin => 'Latin',
    OcrScript.devanagari => 'Devanagari',
    OcrScript.japanese => 'Japanese',
    OcrScript.korean => 'Korean',
    OcrScript.chinese => 'Chinese',
  };

  String get hint => switch (this) {
    OcrScript.latin => 'English, most European languages, numbers',
    OcrScript.devanagari => 'Hindi, Marathi, Nepali and related scripts',
    OcrScript.japanese => 'Japanese text',
    OcrScript.korean => 'Korean text',
    OcrScript.chinese => 'Chinese text',
  };

  static OcrScript? fromId(String id) {
    for (final script in OcrScript.values) {
      if (script.id == id) return script;
    }
    return null;
  }
}
