import 'dart:io';

import 'package:image/image.dart' as img;
import 'package:path/path.dart' as p;
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

import 'package:snapfind_mobile/src/services/database_helper.dart';
import 'package:snapfind_mobile/src/services/media_picker.dart';
import 'package:snapfind_mobile/src/services/ocr_service.dart';
import 'package:snapfind_mobile/src/models/ocr_result.dart';
import 'package:snapfind_mobile/src/models/ocr_script.dart';

/// Initialises the FFI SQLite factory once for desktop test runs.
void initFfi() {
  sqfliteFfiInit();
}

DatabaseHelper tempDatabase(Directory dir, {bool enableFts = true}) {
  return DatabaseHelper(
    factory: databaseFactoryFfi,
    path: p.join(dir.path, 'test.db'),
    enableFts: enableFts,
  );
}

/// Writes a small valid JPEG with a solid-ish colour so imports can decode
/// it, thumbnail it and hash it. Different colours give different bytes.
Future<File> writeTestJpeg(
  Directory dir,
  String name, {
  int r = 200,
  int g = 60,
  int b = 40,
}) async {
  final image = img.Image(width: 16, height: 12);
  for (var y = 0; y < image.height; y++) {
    for (var x = 0; x < image.width; x++) {
      image.setPixelRgb(x, y, (r + x * 3) % 256, (g + y * 4) % 256, b);
    }
  }
  final file = File(p.join(dir.path, name));
  await file.parent.create(recursive: true);
  await file.writeAsBytes(img.encodeJpg(image));
  return file;
}

class FakeMediaPicker implements MediaPicker {
  FakeMediaPicker({List<PickedMedia>? gallery, PickedMedia? camera})
    : _gallery = gallery ?? const [],
      _camera = camera;

  List<PickedMedia> _gallery;
  PickedMedia? _camera;

  set gallery(List<PickedMedia> files) => _gallery = files;
  set camera(PickedMedia? file) => _camera = file;

  @override
  Future<List<PickedMedia>> pickImages() async => List.of(_gallery);

  @override
  Future<PickedMedia?> capturePhoto() async => _camera;
}

class FakeOcrEngine implements OcrEngine {
  FakeOcrEngine({this.text = 'Hello receipt total 499', this.fail = false});

  String text;
  bool fail;
  final List<OcrScript> scriptsSeen = [];
  bool closed = false;

  @override
  Future<OcrEngineResult> recognize(String filePath, OcrScript script) async {
    scriptsSeen.add(script);
    if (fail) throw Exception('engine exploded');
    return OcrEngineResult(
      text: text,
      blocks: [OcrBlockRow(text: text, left: 0, top: 0, width: 10, height: 10)],
    );
  }

  @override
  Future<void> close() async => closed = true;
}
