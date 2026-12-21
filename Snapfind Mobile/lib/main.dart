import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import 'src/config/app_config.dart';
import 'src/models/image_record.dart';
import 'src/screens/auth_screen.dart';
import 'src/screens/home_screen.dart';
import 'src/screens/image_detail_screen.dart';
import 'src/screens/search_screen.dart';
import 'src/screens/settings_screen.dart';
import 'src/screens/splash_screen.dart';
import 'src/state/app_state.dart';
import 'src/theme/app_theme.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  // Supabase is optional (gallery sharing / cloud accounts). The app is
  // local-first: without SUPABASE_URL / SUPABASE_ANON_KEY dart-defines it
  // simply runs fully on-device and the sign-in screen stays disabled.
  if (AppConfig.supabaseConfigured) {
    await Supabase.initialize(
      url: AppConfig.supabaseUrl,
      anonKey: AppConfig.supabaseAnonKey,
    );
  }
  runApp(const SnapFindMobileApp());
}

class SnapFindMobileApp extends StatelessWidget {
  const SnapFindMobileApp({super.key});

  @override
  Widget build(BuildContext context) {
    return ChangeNotifierProvider(
      create: (_) => AppState(),
      child: Consumer<AppState>(
        builder: (context, appState, _) => MaterialApp(
          title: 'SnapFind Mobile',
          debugShowCheckedModeBanner: false,
          theme: AppTheme.lightTheme(),
          darkTheme: AppTheme.darkTheme(),
          themeMode: appState.darkMode ? ThemeMode.dark : ThemeMode.light,
          initialRoute: '/',
          routes: {
            '/': (_) => const SplashScreen(),
            '/auth': (_) => const AuthScreen(),
            '/home': (_) => const HomeScreen(),
            '/search': (_) => const SearchScreen(),
            '/settings': (_) => const SettingsScreen(),
            '/image_detail': (context) {
              final args = ModalRoute.of(context)?.settings.arguments;
              return ImageDetailScreen(
                image: args is ImageRecord ? args : null,
              );
            },
          },
        ),
      ),
    );
  }
}
