import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../state/auth_provider.dart';
import '../widgets/settings_widgets.dart';

/// Optional Supabase email/password authentication. Rendered with the
/// settings palette; when the build has no Supabase configuration it shows an
/// explanatory card instead of a broken form.
class AuthScreen extends StatefulWidget {
  const AuthScreen({super.key});

  @override
  State<AuthScreen> createState() => _AuthScreenState();
}

class _AuthScreenState extends State<AuthScreen> {
  bool _isLogin = true;
  bool _isLoading = false;
  bool _obscurePassword = true;
  String? _error;
  String? _info;
  final _emailController = TextEditingController();
  final _passwordController = TextEditingController();
  final _confirmPasswordController = TextEditingController();

  @override
  void dispose() {
    _emailController.dispose();
    _passwordController.dispose();
    _confirmPasswordController.dispose();
    super.dispose();
  }

  String? _validate() {
    final email = _emailController.text.trim();
    if (email.isEmpty) return 'Enter your email address.';
    if (!email.contains('@') || !email.contains('.')) {
      return 'Enter a valid email address.';
    }
    if (_passwordController.text.isEmpty) return 'Enter your password.';
    if (_passwordController.text.length < 6) {
      return 'Password must be at least 6 characters.';
    }
    if (!_isLogin &&
        _passwordController.text != _confirmPasswordController.text) {
      return 'Passwords do not match.';
    }
    return null;
  }

  Future<void> _submit() async {
    final validation = _validate();
    if (validation != null) {
      setState(() {
        _error = validation;
        _info = null;
      });
      return;
    }
    final auth = context.read<AuthProvider>();
    final email = _emailController.text.trim();
    final password = _passwordController.text;
    setState(() {
      _isLoading = true;
      _error = null;
      _info = null;
    });
    try {
      if (_isLogin) {
        await auth.signIn(email, password);
        if (!mounted) return;
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text('Signed in as $email')));
        Navigator.of(context).pop();
        return;
      }
      final created = await auth.signUp(email, password);
      if (!mounted) return;
      if (created) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text('Account created for $email')));
        Navigator.of(context).pop();
        return;
      }
      setState(() {
        _isLogin = true;
        _info =
            'Check your email to confirm your account, then sign in here.';
        _passwordController.clear();
        _confirmPasswordController.clear();
      });
    } on AuthException catch (e) {
      if (!mounted) return;
      setState(() => _error = e.message);
    } catch (e) {
      if (!mounted) return;
      setState(
        () => _error =
            'Could not reach the account service. Check your connection and '
            'try again.',
      );
    } finally {
      if (mounted) setState(() => _isLoading = false);
    }
  }

  Future<void> _resetPassword() async {
    final email = _emailController.text.trim();
    if (email.isEmpty || !email.contains('@')) {
      setState(() {
        _error = 'Enter your email address first, then tap Forgot password.';
        _info = null;
      });
      return;
    }
    final auth = context.read<AuthProvider>();
    setState(() {
      _isLoading = true;
      _error = null;
      _info = null;
    });
    try {
      await auth.resetPassword(email);
      if (!mounted) return;
      setState(() {
        _info =
            'If an account exists for $email, a password reset link is on '
            'its way.';
      });
    } on AuthException catch (e) {
      if (!mounted) return;
      setState(() => _error = e.message);
    } catch (_) {
      if (!mounted) return;
      setState(
        () => _error =
            'Could not send the reset email. Check your connection and try '
            'again.',
      );
    } finally {
      if (mounted) setState(() => _isLoading = false);
    }
  }

  void _toggleMode() {
    setState(() {
      _isLogin = !_isLogin;
      _error = null;
      _info = null;
      _confirmPasswordController.clear();
    });
  }

  @override
  Widget build(BuildContext context) {
    return SettingsPage(
      title: _isLogin ? 'Sign in' : 'Create account',
      contentBuilder: (context, c) {
        final auth = context.watch<AuthProvider>();
        if (!auth.configured || !auth.available) {
          return ListView(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 32),
            children: const [
              SettingsCard(
                child: Text(
                  'Cloud accounts are not configured in this build. SnapFind '
                  'works fully on-device without signing in.',
                ),
              ),
            ],
          );
        }

        return ListView(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 32),
          children: [
            Text(
              _isLogin
                  ? 'Sign in to your optional SnapFind cloud account.'
                  : 'Create an optional SnapFind cloud account with your '
                        'email.',
              style: TextStyle(fontSize: 13.5, height: 1.45, color: c.muted),
            ),
            const SizedBox(height: 16),
            if (_error != null) ...[
              SettingsNote(
                text: _error!,
                icon: Icons.error_outline,
                tone: SettingsNoteTone.danger,
              ),
              const SizedBox(height: 12),
            ],
            if (_info != null) ...[
              SettingsNote(
                text: _info!,
                icon: Icons.mark_email_read_outlined,
                tone: SettingsNoteTone.local,
              ),
              const SizedBox(height: 12),
            ],
            TextField(
              controller: _emailController,
              keyboardType: TextInputType.emailAddress,
              autocorrect: false,
              enableSuggestions: false,
              textInputAction: TextInputAction.next,
              decoration: const InputDecoration(
                labelText: 'Email',
                prefixIcon: Icon(Icons.email_outlined),
              ),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _passwordController,
              obscureText: _obscurePassword,
              textInputAction: _isLogin
                  ? TextInputAction.done
                  : TextInputAction.next,
              onSubmitted: (_) {
                if (_isLogin && !_isLoading) _submit();
              },
              decoration: InputDecoration(
                labelText: 'Password',
                prefixIcon: const Icon(Icons.lock_outline),
                suffixIcon: IconButton(
                  tooltip: _obscurePassword ? 'Show password' : 'Hide password',
                  icon: Icon(
                    _obscurePassword
                        ? Icons.visibility_outlined
                        : Icons.visibility_off_outlined,
                  ),
                  onPressed: () =>
                      setState(() => _obscurePassword = !_obscurePassword),
                ),
              ),
            ),
            if (!_isLogin) ...[
              const SizedBox(height: 12),
              TextField(
                controller: _confirmPasswordController,
                obscureText: _obscurePassword,
                textInputAction: TextInputAction.done,
                onSubmitted: (_) {
                  if (!_isLoading) _submit();
                },
                decoration: const InputDecoration(
                  labelText: 'Confirm password',
                  prefixIcon: Icon(Icons.lock_outline),
                ),
              ),
            ],
            const SizedBox(height: 20),
            SizedBox(
              width: double.infinity,
              child: FilledButton(
                onPressed: _isLoading ? null : _submit,
                child: _isLoading
                    ? SizedBox(
                        width: 20,
                        height: 20,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: c.onAccent,
                        ),
                      )
                    : Text(_isLogin ? 'Sign in' : 'Create account'),
              ),
            ),
            if (_isLogin)
              TextButton(
                onPressed: _isLoading ? null : _resetPassword,
                child: const Text('Forgot password?'),
              ),
            TextButton(
              onPressed: _isLoading ? null : _toggleMode,
              child: Text(
                _isLogin
                    ? 'New here? Create an account'
                    : 'Already have an account? Sign in',
              ),
            ),
            const SizedBox(height: 12),
            const SettingsNote(
              text:
                  'Signing in is optional. Your photos, recognised text and '
                  'groups stay on this device; signing in does not upload your '
                  'library.',
              icon: Icons.lock_outline,
              tone: SettingsNoteTone.local,
            ),
          ],
        );
      },
    );
  }
}
