import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:path/path.dart' as p;
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:snapfind_mobile/src/screens/onboarding_screen.dart';
import 'package:snapfind_mobile/src/screens/root_shell.dart';
import 'package:snapfind_mobile/src/state/auth_provider.dart';
import 'package:snapfind_mobile/src/state/groups_provider.dart';
import 'package:snapfind_mobile/src/state/library_provider.dart';
import 'package:snapfind_mobile/src/state/search_provider.dart';
import 'package:snapfind_mobile/src/state/settings_provider.dart';
import 'package:snapfind_mobile/src/theme/app_theme.dart';
import 'package:snapfind_mobile/src/services/media_picker.dart';

import 'support/fakes.dart';

typedef _Providers = ({
  SettingsProvider settings,
  LibraryProvider library,
  SearchProvider search,
  GroupsProvider groups,
});

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  late Directory dir;

  setUp(() async {
    initFfi();
    dir = await Directory.systemTemp.createTemp('snapfind_app_');
  });

  tearDown(() async {
    if (await dir.exists()) await dir.delete(recursive: true);
  });

  /// Builds and pre-loads all providers inside [WidgetTester.runAsync] so
  /// the real FFI SQLite queries complete in the real async zone. Doing this
  /// inside the fake-async widget zone would leave sqflite's 10s timeout
  /// timers pending forever and stall the splash screen.
  ///
  /// One image is imported up-front so SearchProvider's initial results are
  /// non-empty and `ensureReady()` does not start a new query while the
  /// widget tree is being built in the fake zone.
  Future<_Providers> buildProviders(WidgetTester tester) async {
    late _Providers built;
    await tester.runAsync(() async {
      final prefs = await SharedPreferences.getInstance();
      final settings = SettingsProvider(prefs);
      final picker = FakeMediaPicker();
      final library = LibraryProvider(
        db: tempDatabase(dir),
        settings: settings,
        picker: picker,
        ocrEngine: FakeOcrEngine(text: 'Total due 499 rupees'),
        libraryRoot: Directory(p.join(dir.path, 'libroot')),
      );
      await library.initialize();

      final src = await writeTestJpeg(dir, 'receipt.jpg');
      picker.gallery = [PickedMedia(path: src.path, name: 'receipt.jpg')];
      await library.importFromGallery();
      await library.waitForOcr();

      // Avoid real image decoding in the widget tree: cards fall back to
      // their placeholder when the thumbnail file is missing.
      for (final image in library.images) {
        for (final path in [image.filePath, image.thumbnailPath]) {
          final f = File(path);
          if (await f.exists()) await f.delete();
        }
      }

      final search = SearchProvider(db: library.db, library: library);
      await search.ensureReady();
      final groups = GroupsProvider(
        db: library.db,
        library: library,
        settings: settings,
      );
      await groups.refresh();
      // Let constructor-triggered background loads settle.
      await Future<void>.delayed(const Duration(milliseconds: 300));

      built = (
        settings: settings,
        library: library,
        search: search,
        groups: groups,
      );
    });
    return built;
  }

  Widget appWith(_Providers p, Widget home) {
    return MultiProvider(
      providers: [
        ChangeNotifierProvider<SettingsProvider>.value(value: p.settings),
        ChangeNotifierProvider<LibraryProvider>.value(value: p.library),
        ChangeNotifierProvider<SearchProvider>.value(value: p.search),
        ChangeNotifierProvider<GroupsProvider>.value(value: p.groups),
        ChangeNotifierProvider<AuthProvider>(
          create: (_) => AuthProvider(configured: false),
        ),
      ],
      child: MaterialApp(
        theme: AppTheme.libraryTheme(Brightness.dark),
        darkTheme: AppTheme.libraryTheme(Brightness.dark),
        themeMode: ThemeMode.dark,
        home: home,
      ),
    );
  }

  Future<void> disposeProviders(WidgetTester tester, _Providers p) async {
    await tester.pumpWidget(const SizedBox.shrink());
    await tester.runAsync(() async {
      p.search.dispose();
      p.groups.dispose();
      p.library.dispose();
      await p.library.db.close();
    });
  }

  testWidgets('root shell shows library with imported photo and 4 tabs', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(1170, 2532);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);

    SharedPreferences.setMockInitialValues({'onboarded': true});
    final providers = await buildProviders(tester);

    await tester.pumpWidget(appWith(providers, const RootShell()));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));

    expect(find.text('receipt.jpg'), findsWidgets);
    expect(find.text('Library'), findsWidgets);
    expect(find.text('Search'), findsWidgets);
    expect(find.text('Groups'), findsWidgets);
    expect(find.text('Settings'), findsWidgets);

    await disposeProviders(tester, providers);
  });

  testWidgets('onboarding renders and Get started opens the shell', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(1170, 2532);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);

    SharedPreferences.setMockInitialValues({});
    final providers = await buildProviders(tester);
    final prefs = await SharedPreferences.getInstance();

    await tester.pumpWidget(appWith(providers, const OnboardingScreen()));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));

    expect(find.text('Find any photo by the text inside it.'), findsOneWidget);
    expect(find.byKey(const Key('onboarding-skip')), findsOneWidget);

    await tester.tap(find.byKey(const Key('onboarding-get-started')));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));

    expect(find.text('receipt.jpg'), findsWidgets);
    expect(prefs.getBool('onboarded'), isTrue);

    await disposeProviders(tester, providers);
  });
}
