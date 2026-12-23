import 'dart:io';

import 'package:flutter_test/flutter_test.dart';

import 'package:snapfind_mobile/src/models/image_group.dart';
import 'package:snapfind_mobile/src/models/image_record.dart';
import 'package:snapfind_mobile/src/models/ocr_result.dart';
import 'package:snapfind_mobile/src/models/search_filters.dart';
import 'package:snapfind_mobile/src/services/database_helper.dart';
import 'package:snapfind_mobile/src/utils/search_query.dart';

import 'support/fakes.dart';

ImageRecord _image(
  String id, {
  String fileName = 'receipt.jpg',
  String folder = 'Gallery',
  String status = ImageRecord.statusDone,
  String? ocrText = 'Total due 499 rupees',
  int createdAt = 1700000000000,
  String? ahash,
}) => ImageRecord(
  id: id,
  filePath: '/library/images/$id.jpg',
  thumbnailPath: '/library/thumbs/$id.jpg',
  fileName: fileName,
  folderName: folder,
  source: 'gallery',
  fileHash: 'hash-$id',
  fileSize: 2048,
  ocrStatus: status,
  ocrText: ocrText,
  createdAt: createdAt,
  ahash: ahash,
);

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late Directory dir;
  late DatabaseHelper db;

  setUp(() async {
    initFfi();
    dir = await Directory.systemTemp.createTemp('snapfind_db_test_');
    db = tempDatabase(dir);
    await db.open();
  });

  tearDown(() async {
    await db.close();
    if (await dir.exists()) await dir.delete(recursive: true);
  });

  test('insert, get by id/hash and list newest first', () async {
    await db.insertImage(_image('a', createdAt: 1000));
    await db.insertImage(_image('b', createdAt: 2000));

    expect((await db.getImage('a'))?.fileName, 'receipt.jpg');
    expect((await db.getImageByHash('hash-b'))?.id, 'b');
    expect(await db.getImage('missing'), isNull);
    expect((await db.listImages()).map((i) => i.id), ['b', 'a']);
  });

  test('stats and folders reflect inserted rows', () async {
    await db.insertImage(_image('a'));
    await db.insertImage(
      _image(
        'b',
        folder: 'Camera',
        status: ImageRecord.statusPending,
        ocrText: null,
      ),
    );
    await db.insertImage(
      _image(
        'c',
        folder: 'Camera',
        status: ImageRecord.statusFailed,
        ocrText: null,
      ),
    );

    final stats = await db.getStats();
    expect(stats.total, 3);
    expect(stats.searchable, 1);
    expect(stats.pending, 1);
    expect(stats.failed, 1);
    expect(stats.withText, 1);
    expect(stats.folderCount, 2);

    final folders = await db.listFolders();
    expect(folders.map((f) => f.name), containsAll(['Gallery', 'Camera']));
    expect(await db.listFolderNames(), containsAll(['Gallery', 'Camera']));
  });

  test('pending OCR queue and crash recovery of processing rows', () async {
    await db.insertImage(_image('p1', status: ImageRecord.statusPending));
    await db.insertImage(_image('p2', status: ImageRecord.statusProcessing));
    await db.insertImage(_image('d1', status: ImageRecord.statusDone));

    final pending = await db.listPendingOcr();
    expect(pending.map((i) => i.id), containsAll(['p1', 'p2']));

    await db.updateImageOcrStatus('p1', ImageRecord.statusFailed);
    expect((await db.getImage('p1'))?.ocrStatus, ImageRecord.statusFailed);
    expect(await db.markFailedOcrPending(), 1);
    expect((await db.getImage('p1'))?.ocrStatus, ImageRecord.statusPending);
  });

  test('saveOcrResult stores text and blocks', () async {
    await db.insertImage(
      _image('a', status: ImageRecord.statusPending, ocrText: null),
    );
    await db.saveOcrResult(
      'a',
      text: 'Total due 499',
      blocks: const [OcrBlockRow(text: 'Total due')],
    );

    final image = await db.getImage('a');
    expect(image?.ocrStatus, ImageRecord.statusDone);
    expect(image?.ocrText, 'Total due 499');
    expect(image?.ocrBlockCount, 1);
    final stored = await db.listOcrBlocks('a');
    expect(stored.single.text, 'Total due');
  });

  for (final enableFts in [true, false]) {
    test('search by text works (enableFts=$enableFts)', () async {
      final helper = enableFts ? db : tempDatabase(dir, enableFts: false);
      if (!enableFts) {
        await helper.open();
        addTearDown(helper.close);
      }
      await helper.insertImage(_image('a', ocrText: 'Total due 499 rupees'));
      await helper.insertImage(
        _image('b', fileName: 'invoice.png', ocrText: 'Invoice for rent'),
      );

      final byTerm = await helper.searchImages(
        query: parseSearchQuery('receipt'),
      );
      // file_name 'receipt.jpg' matches 'receipt' in all/like modes,
      // FTS matches file_name too.
      expect(byTerm.map((i) => i.id), contains('a'));

      final byOcrWord = await helper.searchImages(
        query: parseSearchQuery('rupees'),
        mode: SearchMode.text,
      );
      expect(byOcrWord.map((i) => i.id), ['a']);

      final byFilename = await helper.searchImages(
        query: parseSearchQuery('invoice'),
        mode: SearchMode.filename,
      );
      expect(byFilename.map((i) => i.id), ['b']);

      final phrase = await helper.searchImages(
        query: parseSearchQuery('"total due"'),
        mode: SearchMode.text,
      );
      expect(phrase.map((i) => i.id), ['a']);

      final none = await helper.searchImages(
        query: parseSearchQuery('nonexistentword'),
      );
      expect(none, isEmpty);
    });
  }

  test('search folder and date filters', () async {
    await db.insertImage(_image('a', folder: 'Gallery', createdAt: 1000));
    await db.insertImage(
      _image('b', folder: 'Camera', createdAt: 5000000000000),
    );

    final byFolderFilter = await db.searchImages(
      query: const ParsedQuery(),
      filters: const SearchFilters(folder: 'Camera'),
    );
    expect(byFolderFilter.map((i) => i.id), ['b']);

    final byInOperator = await db.searchImages(
      query: parseSearchQuery('in:gallery'),
    );
    expect(byInOperator.map((i) => i.id), ['a']);

    final after = await db.searchImages(
      query: const ParsedQuery(),
      filters: const SearchFilters(after: 2000),
    );
    expect(after.map((i) => i.id), ['b']);
  });

  test('tags add, list, count and remove (orphan tag deleted)', () async {
    await db.insertImage(_image('a'));
    final tags = await db.addTagToImage('a', 'Receipt');
    expect(tags.map((t) => t.name), ['Receipt']);

    // Case-insensitive dedupe: same tag row reused.
    await db.addTagToImage('a', 'receipt');
    expect((await db.listTagsForImage('a')), hasLength(1));

    final withCount = await db.listTagsWithCount();
    expect(withCount.single.imageCount, 1);

    await db.removeTagFromImage('a', tags.single.id);
    expect(await db.listTagsForImage('a'), isEmpty);
    expect(await db.listTagsWithCount(), isEmpty);
  });

  test('smart collections create, list and delete', () async {
    final created = await db.createSmartCollection(
      name: 'Receipts',
      query: 'receipt',
      mode: 'text',
      folder: 'Gallery',
    );
    final all = await db.listSmartCollections();
    expect(all.single.id, created.id);
    expect(all.single.folder, 'Gallery');

    await db.deleteSmartCollection(created.id);
    expect(await db.listSmartCollections(), isEmpty);
  });

  test('groups replace, rename, list and delete', () async {
    await db.insertImage(_image('a'));
    await db.insertImage(_image('b'));

    await db.replaceGroups([
      GroupWrite(
        id: 'g1',
        name: 'Group 1',
        imageIds: ['a', 'b'],
        createdAt: 1000,
      ),
    ]);
    var groups = await db.listGroups();
    expect(groups.single.name, 'Group 1');
    expect(groups.single.images, hasLength(2));

    await db.renameGroup('g1', 'Duplicates');
    groups = await db.listGroups();
    expect(groups.single.name, 'Duplicates');

    await db.deleteGroup('g1');
    expect(await db.listGroups(), isEmpty);
  });

  test('deleteAllImages clears library tables', () async {
    await db.insertImage(_image('a'));
    await db.addTagToImage('a', 'x');
    await db.createSmartCollection(name: 's', query: 'q', mode: 'all');
    expect(await db.deleteAllImages(), 1);
    expect(await db.listImages(), isEmpty);
    expect(await db.listTagsWithCount(), isEmpty);
    // Saved searches are user data and survive a library erase by design.
    expect(await db.listSmartCollections(), isNotEmpty);
  });
}
