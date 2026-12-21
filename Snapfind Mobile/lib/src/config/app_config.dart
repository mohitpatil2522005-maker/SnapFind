/// Compile-time configuration passed with `--dart-define`.
///
/// Nothing here is a secret: the Supabase anon key is a public client key.
/// Never put a service-role key or a provider secret in the app.
class AppConfig {
  const AppConfig._();

  static const String appName = 'SnapFind';
  static const String supabaseUrl = String.fromEnvironment('SUPABASE_URL');
  static const String supabaseAnonKey = String.fromEnvironment(
    'SUPABASE_ANON_KEY',
  );
  static const String apiBaseUrl = String.fromEnvironment('SNAPFIND_API_URL');

  static bool get supabaseConfigured =>
      supabaseUrl.isNotEmpty && supabaseAnonKey.isNotEmpty;

  static bool get apiConfigured => apiBaseUrl.isNotEmpty;
}
