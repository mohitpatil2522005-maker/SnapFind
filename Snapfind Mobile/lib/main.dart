import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import 'src/config/app_config.dart';
import 'src/screens/splash_screen.dart';
import 'src/services/database_helper.dart';
import 'src/state/auth_provider.dart';
import 'src/state/groups_provider.dart';
import 'src/state/library_provider.dart';
import 'src/state/search_provider.dart';
import 'src/state/settings_provider.dart';
import 'src/theme/app_theme.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  // Supabase is optional (gallery sharing / cloud accounts). The app is
  // local-first: without SUPABASE_URL / SUPABASE_ANON_KEY dart-defines it
  // simply runs fully on-device and the account screen stays local-only.
  if (AppConfig.supabaseConfigured) {
    await Supabase.initialize(
      url: AppConfig.supabaseUrl,
      publishableKey: AppConfig.supabaseAnonKey,
    );
  }
  final prefs = await SharedPreferences.getInstance();
  runApp(SnapFindMobileApp(prefs: prefs));
}

/// Builds the provider tree and MaterialApp. [libraryBuilder] and
/// [authProvider] exist so tests can inject fakes while exercising the real
/// widget tree.
class SnapFindMobileApp extends StatelessWidget {
  const SnapFindMobileApp({
    super.key,
    required this.prefs,
    this.libraryBuilder,
    this.authProvider,
  });

  final SharedPreferences prefs;
  final LibraryProvider Function(SettingsProvider settings)? libraryBuilder;
  final AuthProvider? authProvider;

  @override
  Widget build(BuildContext context) {
    return MultiProvider(
      providers: [
        ChangeNotifierProvider(create: (_) => SettingsProvider(prefs)),
        ChangeNotifierProvider(
          create: (context) {
            final settings = context.read<SettingsProvider>();
            final builder = libraryBuilder;
            if (builder != null) return builder(settings);
            return LibraryProvider(
              db: DatabaseHelper(),
              settings: settings,
            );
          },
        ),
        ChangeNotifierProvider(
          create: (context) {
            final library = context.read<LibraryProvider>();
            return SearchProvider(db: library.db, library: library);
          },
        ),
        ChangeNotifierProvider(
          create: (context) {
            final library = context.read<LibraryProvider>();
            return GroupsProvider(
              db: library.db,
              library: library,
              settings: context.read<SettingsProvider>(),
            );
          },
        ),
        ChangeNotifierProvider(create: (_) => authProvider ?? AuthProvider()),
      ],
      child: Consumer<SettingsProvider>(
        builder: (context, settings, _) => MaterialApp(
          title: 'SnapFind Mobile',
          debugShowCheckedModeBanner: false,
          theme: AppTheme.libraryTheme(Brightness.light),
          darkTheme: AppTheme.libraryTheme(Brightness.dark),
          themeMode: settings.themeMode,
          home: const SplashScreen(),
        ),
      ),
    );
  }
}
