import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:path/path.dart' as p;

import 'package:snapfind_mobile/src/models/image_record.dart';
import 'package:snapfind_mobile/src/models/ocr_script.dart';
import 'package:snapfind_mobile/src/services/api_client.dart';
import 'package:snapfind_mobile/src/services/database_helper.dart';
import 'package:snapfind_mobile/src/services/image_store_service.dart';
import 'package:snapfind_mobile/src/services/media_picker.dart';
import 'package:snapfind_mobile/src/services/ocr_service.dart';
import 'package:snapfind_mobile/src/services/visual_groups_service.dart';

import 'support/fakes.dart';

ImageRecord _pending(String id, {String? ahash}) => ImageRecord(
  id: id,
  filePath: '/library/images/$id.jpg',
  thumbnailPath: '/library/thumbs/$id.jpg',
  fileName: '$id.jpg',
  folderName: 'Gallery',
  source: 'gallery',
  fileHash: 'hash-$id',
  fileSize: 100,
  ocrStatus: ImageRecord.statusPending,
  createdAt: 1700000000000,
  ahash: ahash,
);

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('visual groups helpers', () {
    test('hamming distance counts differing bits', () {
      expect(hammingDistance(BigInt.zero, BigInt.zero), 0);
      expect(hammingDistance(BigInt.from(10), BigInt.from(8)), 1);
      expect(
        hammingDistance(
          BigInt.parse('ffffffffffffffff', radix: 16),
          BigInt.zero,
        ),
        64,
      );
    });

    test('parseAhash validates 16 hex chars', () {
      expect(parseAhash('0000000000000000'), BigInt.zero);
      expect(parseAhash('zzzzzzzzzzzzzzzz'), isNull);
      expect(parseAhash('abc'), isNull);
      expect(parseAhash(null), isNull);
    });

    test('clustering groups near hashes and drops singletons', () {
      BigInt h(int v) => BigInt.from(v);
      final clusters = clusterVisualCandidates([
        VisualCandidate(imageId: 'a', hash: h(0), createdAt: 1),
        VisualCandidate(imageId: 'b', hash: h(1), createdAt: 2),
        VisualCandidate(imageId: 'c', hash: h(2), createdAt: 3),
        VisualCandidate(
          imageId: 'lonely',
          hash: h(0xff00ff00ff00ff),
          createdAt: 4,
        ),
      ], thresholdBits: 10);
      expect(clusters, hasLength(1));
      expect(clusters.single, ['a', 'b', 'c']);
    });

    test('stricter threshold splits clusters', () {
      BigInt h(int v) => BigInt.from(v);
      final candidates = [
        VisualCandidate(imageId: 'a', hash: h(0), createdAt: 1),
        VisualCandidate(imageId: 'b', hash: h(15), createdAt: 2),
      ];
      expect(
        clusterVisualCandidates(candidates, thresholdBits: 10),
        hasLength(1),
      );
      expect(clusterVisualCandidates(candidates, thresholdBits: 2), isEmpty);
    });
  });

  group('GroupsService with real DB', () {
    late Directory dir;
    late DatabaseHelper db;
    setUp(() async {
      initFfi();
      dir = await Directory.systemTemp.createTemp('snapfind_groups_');
      db = tempDatabase(dir);
      await db.open();
    });
    tearDown(() async {
      await db.close();
      if (await dir.exists()) await dir.delete(recursive: true);
    });

    test('rebuild creates groups and preserves custom name', () async {
      await db.insertImage(_pending('a', ahash: '0000000000000000'));
      await db.insertImage(_pending('b', ahash: '0000000000000001'));
      await db.insertImage(_pending('c', ahash: 'ffffffffffffffff'));

      final service = GroupsService(db: db);
      final groups = await service.rebuild(thresholdBits: 10);
      expect(groups, hasLength(1));
      expect(groups.single.images.map((i) => i.id), ['a', 'b']);
      expect(groups.single.name, 'Group 1');

      await db.renameGroup(groups.single.id, 'My duplicates');
      final again = await service.rebuild(thresholdBits: 10);
      expect(again.single.name, 'My duplicates');
    });
  });

  group('OcrService with fake engine', () {
    late Directory dir;
    late DatabaseHelper db;
    setUp(() async {
      initFfi();
      dir = await Directory.systemTemp.createTemp('snapfind_ocr_');
      db = tempDatabase(dir);
      await db.open();
    });
    tearDown(() async {
      await db.close();
      if (await dir.exists()) await dir.delete(recursive: true);
    });

    test('success persists text and blocks for each script', () async {
      await db.insertImage(_pending('a'));
      final engine = FakeOcrEngine(text: 'Hello world');
      final service = OcrService(db: db, engine: engine);

      final ok = await service.processImage(_pending('a'), [
        OcrScript.latin,
        OcrScript.devanagari,
      ]);
      expect(ok, isTrue);
      expect(engine.scriptsSeen, [OcrScript.latin, OcrScript.devanagari]);

      final stored = await db.getImage('a');
      expect(stored?.ocrStatus, ImageRecord.statusDone);
      expect(stored?.ocrText, contains('Hello world'));
      expect(await db.listOcrBlocks('a'), isNotEmpty);
    });

    test('empty script list falls back to latin', () async {
      await db.insertImage(_pending('a'));
      final engine = FakeOcrEngine();
      final ok = await OcrService(
        db: db,
        engine: engine,
      ).processImage(_pending('a'), const []);
      expect(ok, isTrue);
      expect(engine.scriptsSeen, [OcrScript.latin]);
    });

    test('engine failure marks failed instead of throwing', () async {
      await db.insertImage(_pending('a'));
      final service = OcrService(db: db, engine: FakeOcrEngine(fail: true));
      final ok = await service.processImage(_pending('a'), [OcrScript.latin]);
      expect(ok, isFalse);
      final stored = await db.getImage('a');
      expect(stored?.ocrStatus, ImageRecord.statusFailed);
      expect(stored?.ocrError, contains('engine exploded'));
    });
  });

  group('ImageStoreService import', () {
    late Directory dir;
    late DatabaseHelper db;
    late ImageStoreService store;
    setUp(() async {
      initFfi();
      dir = await Directory.systemTemp.createTemp('snapfind_import_');
      db = tempDatabase(dir);
      await db.open();
      store = ImageStoreService(
        db: db,
        imagesDir: Directory(p.join(dir.path, 'library', 'images')),
        thumbsDir: Directory(p.join(dir.path, 'library', 'thumbs')),
      );
    });
    tearDown(() async {
      await db.close();
      if (await dir.exists()) await dir.delete(recursive: true);
    });

    test('imports valid jpeg with thumbnail and ahash', () async {
      final src = await writeTestJpeg(dir, 'src1.jpg', r: 10, g: 20, b: 30);
      final outcome = await store.importFiles(
        [PickedMedia(path: src.path, name: 'src1.jpg')],
        source: 'gallery',
        folderName: 'Gallery',
      );
      expect(outcome.importedCount, 1);
      final record = outcome.imported.single;
      expect(record.fileName, 'src1.jpg');
      expect(record.folderName, 'Gallery');
      expect(record.ahash, hasLength(16));
      expect(await File(record.thumbnailPath).exists(), isTrue);
      expect(await File(record.filePath).exists(), isTrue);
      expect(await db.getImageByHash(record.fileHash), isNotNull);
    });

    test('duplicate content is deduped by hash', () async {
      final src = await writeTestJpeg(dir, 'src1.jpg');
      final other = await writeTestJpeg(dir, 'copy.jpg');
      // Identical bytes under a different picked name.
      await other.writeAsBytes(await src.readAsBytes());

      await store.importFiles(
        [PickedMedia(path: src.path, name: 'src1.jpg')],
        source: 'gallery',
        folderName: 'Gallery',
      );
      final second = await store.importFiles(
        [PickedMedia(path: other.path, name: 'copy.jpg')],
        source: 'gallery',
        folderName: 'Gallery',
      );
      expect(second.importedCount, 0);
      expect(second.duplicates, 1);
    });

    test('missing file is skipped without aborting the batch', () async {
      final good = await writeTestJpeg(dir, 'good.jpg', r: 1, g: 2, b: 3);
      final outcome = await store.importFiles(
        [
          PickedMedia(path: p.join(dir.path, 'gone.jpg'), name: 'gone.jpg'),
          PickedMedia(path: good.path, name: 'good.jpg'),
        ],
        source: 'gallery',
        folderName: 'Gallery',
      );
      expect(outcome.importedCount, 1);
      expect(outcome.skipped, greaterThanOrEqualTo(1));
      expect((await db.listImages()).single.fileName, 'good.jpg');
    });

    test('deleteAssets removes app copies only', () async {
      final src = await writeTestJpeg(dir, 'src1.jpg');
      final outcome = await store.importFiles(
        [PickedMedia(path: src.path, name: 'src1.jpg')],
        source: 'camera',
        folderName: 'Camera',
      );
      final record = outcome.imported.single;
      await store.deleteAssets(record);
      expect(await File(record.filePath).exists(), isFalse);
      expect(await File(record.thumbnailPath).exists(), isFalse);
      // The user's original picked file is untouched.
      expect(await src.exists(), isTrue);
    });
  });

  group('SnapFindApiClient', () {
    test('health and listImages hit expected paths', () async {
      final seen = <String>[];
      final client = SnapFindApiClient(
        baseUrl: 'https://api.example.com/',
        httpClient: MockClient((request) async {
          seen.add('${request.method} ${request.url}');
          if (request.url.path == '/health') {
            return http.Response(
              jsonEncode({'ok': true}),
              200,
              headers: {'content-type': 'application/json'},
            );
          }
          return http.Response(
            jsonEncode([
              {'id': '1'},
            ]),
            200,
            headers: {'content-type': 'application/json'},
          );
        }),
      );
      expect(await client.health(), {'ok': true});
      expect(await client.listImages(limit: 5), [
        {'id': '1'},
      ]);
      expect(seen.first, contains('GET https://api.example.com/health'));
      expect(seen.last, contains('/images?limit=5'));
      client.close();
    });

    test('search posts query/mode and omits null folder', () async {
      http.Request? captured;
      final client = SnapFindApiClient(
        baseUrl: 'https://api.example.com',
        httpClient: MockClient((request) async {
          captured = request;
          return http.Response(
            jsonEncode({
              'results': [
                {'id': 'a'},
                {'id': 'b'},
              ],
            }),
            200,
            headers: {'content-type': 'application/json'},
          );
        }),
      );
      final results = await client.search(query: 'receipt', folder: 'Gallery');
      expect(results, hasLength(2));
      final body = jsonDecode(captured!.body) as Map<String, dynamic>;
      expect(body['query'], 'receipt');
      expect(body['mode'], 'all');
      expect(body['folder'], 'Gallery');

      final results2 = await client.search(query: 'x');
      expect(results2, hasLength(2));
      final body2 = jsonDecode(captured!.body) as Map<String, dynamic>;
      expect(body2.containsKey('folder'), isFalse);
      client.close();
    });

    test('runOcr posts image ids and scripts', () async {
      http.Request? captured;
      final client = SnapFindApiClient(
        baseUrl: 'https://api.example.com',
        httpClient: MockClient((request) async {
          captured = request;
          return http.Response(
            jsonEncode({'queued': 2}),
            200,
            headers: {'content-type': 'application/json'},
          );
        }),
      );
      expect(await client.runOcr(imageIds: ['a', 'b'], scripts: ['latin']), {
        'queued': 2,
      });
      final body = jsonDecode(captured!.body) as Map<String, dynamic>;
      expect(body['image_ids'], ['a', 'b']);
      expect(body['scripts'], ['latin']);
      client.close();
    });

    test('non-2xx throws ApiException with server error', () async {
      final client = SnapFindApiClient(
        baseUrl: 'https://api.example.com',
        httpClient: MockClient(
          (_) async => http.Response(
            jsonEncode({'error': 'boom'}),
            500,
            headers: {'content-type': 'application/json'},
          ),
        ),
      );
      await expectLater(
        client.health(),
        throwsA(
          isA<ApiException>()
              .having((e) => e.statusCode, 'statusCode', 500)
              .having((e) => e.message, 'message', 'boom'),
        ),
      );
      client.close();
    });
  });
}
