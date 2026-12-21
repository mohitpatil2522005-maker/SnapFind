import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../config/app_config.dart';

/// Optional Supabase email/password authentication.
///
/// The app is local-first: nothing here runs unless the build was compiled
/// with `--dart-define=SUPABASE_URL=...` and `SUPABASE_ANON_KEY=...`.
class AuthProvider extends ChangeNotifier {
  AuthProvider({bool? configured}) : _configuredOverride = configured {
    _init();
  }

  final bool? _configuredOverride;
  StreamSubscription<AuthState>? _subscription;
  String? _email;
  bool _configuredEnabled = false;

  bool get configured => _configuredOverride ?? AppConfig.supabaseConfigured;
  String? get email => _email;
  bool get isSignedIn => _email != null;

  SupabaseClient? get _client {
    if (!configured) return null;
    try {
      return Supabase.instance.client;
    } catch (_) {
      return null;
    }
  }

  void _init() {
    final client = _client;
    if (client == null) {
      _configuredEnabled = false;
      return;
    }
    _configuredEnabled = true;
    _email = client.auth.currentUser?.email;
    _subscription = client.auth.onAuthStateChange.listen((state) {
      final next = state.session?.user.email;
      if (next != _email) {
        _email = next;
        notifyListeners();
      }
    });
  }

  bool get available => _configuredEnabled && _client != null;

  SupabaseClient _requireClient() {
    final client = _client;
    if (client == null) {
      throw StateError('Cloud account is not configured in this build.');
    }
    return client;
  }

  Future<void> signIn(String email, String password) async {
    final client = _requireClient();
    final response = await client.auth.signInWithPassword(
      email: email.trim(),
      password: password,
    );
    _email = response.user?.email ?? email.trim();
    notifyListeners();
  }

  /// Returns `true` when a session was created immediately. Returns `false`
  /// when Supabase requires email confirmation before the first sign-in.
  Future<bool> signUp(String email, String password) async {
    final client = _requireClient();
    final response = await client.auth.signUp(
      email: email.trim(),
      password: password,
    );
    if (response.session != null) {
      _email = response.session!.user.email ?? email.trim();
      notifyListeners();
      return true;
    }
    return false;
  }

  Future<void> resetPassword(String email) async {
    final client = _requireClient();
    await client.auth.resetPasswordForEmail(email.trim());
  }

  Future<void> signOut() async {
    final client = _client;
    if (client != null) {
      await client.auth.signOut();
    }
    _email = null;
    notifyListeners();
  }

  @override
  void dispose() {
    _subscription?.cancel();
    super.dispose();
  }
}
