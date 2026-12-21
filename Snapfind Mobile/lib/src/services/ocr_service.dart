import 'package:google_mlkit_text_recognition/google_mlkit_text_recognition.dart';

import '../models/image_record.dart';
import '../models/ocr_result.dart';
import '../models/ocr_script.dart';
import 'database_helper.dart';

class OcrEngineResult {
  const OcrEngineResult({required this.text, this.blocks = const []});

  final String text;
  final List<OcrBlockRow> blocks;
}

/// On-device OCR engine abstraction (fakeable in tests).
abstract class OcrEngine {
  Future<OcrEngineResult> recognize(String filePath, OcrScript script);
  Future<void> close();
}

/// Google ML Kit implementation. Models are bundled with the app and run
/// entirely on-device; nothing is uploaded.
class MlKitOcrEngine implements OcrEngine {
  final Map<OcrScript, TextRecognizer> _recognizers = {};

  TextRecognitionScript _map(OcrScript script) => switch (script) {
    OcrScript.latin => TextRecognitionScript.latin,
    OcrScript.devanagari => TextRecognitionScript.devanagiri,
    OcrScript.japanese => TextRecognitionScript.japanese,
    OcrScript.korean => TextRecognitionScript.korean,
    OcrScript.chinese => TextRecognitionScript.chinese,
  };

  @override
  Future<OcrEngineResult> recognize(String filePath, OcrScript script) async {
    final recognizer = _recognizers.putIfAbsent(
      script,
      () => TextRecognizer(script: _map(script)),
    );
    final result = await recognizer.processImage(
      InputImage.fromFilePath(filePath),
    );
    final blocks = result.blocks
        .map(
          (block) => OcrBlockRow(
            text: block.text,
            left: block.boundingBox.left.toDouble(),
            top: block.boundingBox.top.toDouble(),
            width: block.boundingBox.width.toDouble(),
            height: block.boundingBox.height.toDouble(),
          ),
        )
        .toList();
    return OcrEngineResult(text: result.text, blocks: blocks);
  }

  @override
  Future<void> close() async {
    for (final recognizer in _recognizers.values) {
      try {
        await recognizer.close();
      } catch (_) {
        // Ignore engine teardown errors.
      }
    }
    _recognizers.clear();
  }
}

/// Runs OCR for one image and persists text/blocks or a failure reason.
class OcrService {
  OcrService({required this.db, required this.engine});

  final DatabaseHelper db;
  final OcrEngine engine;

  /// Never throws: a failed image is recorded as `failed` and skipped by the
  /// queue so it cannot abort the rest of the import.
  Future<bool> processImage(ImageRecord image, List<OcrScript> scripts) async {
    final selected = scripts.isEmpty ? const [OcrScript.latin] : scripts;
    try {
      final parts = <String>[];
      final blocks = <OcrBlockRow>[];
      for (final script in selected) {
        final result = await engine.recognize(image.filePath, script);
        final text = result.text.trim();
        if (text.isNotEmpty) parts.add(text);
        blocks.addAll(result.blocks);
      }
      await db.saveOcrResult(
        image.id,
        text: parts.join('\n\n'),
        blocks: blocks,
      );
      return true;
    } catch (error) {
      await db.markOcrFailed(image.id, _friendlyError(error));
      return false;
    }
  }

  String _friendlyError(Object error) {
    final text = error.toString();
    if (text.contains('MissingPluginException')) {
      return 'On-device OCR is not available on this platform.';
    }
    final cleaned = text.replaceFirst('Exception: ', '').trim();
    if (cleaned.isEmpty) return 'Text recognition failed.';
    return cleaned.length > 280 ? '${cleaned.substring(0, 280)}…' : cleaned;
  }
}
