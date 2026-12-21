import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:snapfind_mobile/src/models/image_record.dart';
import 'package:snapfind_mobile/src/theme/app_theme.dart';
import 'package:snapfind_mobile/src/widgets/image_card.dart';

ImageRecord _sample(String status) => ImageRecord(
  id: 'test-id',
  filePath: '/nonexistent/photo.jpg',
  thumbnailPath: '',
  fileName: 'receipt.jpg',
  folderName: 'Gallery',
  source: 'gallery',
  fileHash: 'abc123',
  fileSize: 204800,
  ocrStatus: status,
  createdAt: 1700000000000,
  ocrText: status == ImageRecord.statusDone ? 'Total due 499 rupees' : null,
);

void main() {
  testWidgets('shows file name and Indexed chip for recognised photo', (
    tester,
  ) async {
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.lightTheme(),
        home: Scaffold(
          body: ImageCard(image: _sample(ImageRecord.statusDone), onTap: () {}),
        ),
      ),
    );

    expect(find.text('receipt.jpg'), findsOneWidget);
    expect(find.text('Indexed'), findsOneWidget);
    expect(find.textContaining('Total due'), findsOneWidget);
  });

  testWidgets('shows Pending chip before OCR runs', (tester) async {
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.lightTheme(),
        home: Scaffold(
          body: ImageCard(
            image: _sample(ImageRecord.statusPending),
            onTap: () {},
          ),
        ),
      ),
    );

    expect(find.text('Pending'), findsOneWidget);
  });

  test('light and dark themes build', () {
    expect(AppTheme.lightTheme().brightness, Brightness.light);
    expect(AppTheme.darkTheme().brightness, Brightness.dark);
  });
}
