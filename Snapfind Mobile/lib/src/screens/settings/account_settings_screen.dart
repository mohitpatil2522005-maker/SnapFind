import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../state/auth_provider.dart';
import '../../widgets/settings_widgets.dart';
import '../../widgets/snap_badge.dart';
import '../auth_screen.dart';

/// Account settings: local-only mode by default, optional Supabase account
/// only when the build was configured with Supabase dart-defines.
class AccountSettingsScreen extends StatelessWidget {
  const AccountSettingsScreen({super.key});

  Future<void> _signOut(BuildContext context, AuthProvider auth) async {
    try {
      await auth.signOut();
      if (!context.mounted) return;
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(const SnackBar(content: Text('Signed out')));
    } catch (e) {
      if (!context.mounted) return;
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text('Could not sign out: $e')));
    }
  }

  void _openAuth(BuildContext context) {
    Navigator.of(
      context,
    ).push(MaterialPageRoute<void>(builder: (_) => const AuthScreen()));
  }

  @override
  Widget build(BuildContext context) {
    return SettingsPage(
      title: 'Account',
      contentBuilder: (context, c) {
        final auth = context.watch<AuthProvider>();
        final email = auth.email;
        final cloudActive = auth.configured && auth.available;

        if (!cloudActive) {
          return ListView(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 32),
            children: [
              SettingsCard(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            'Local-only mode',
                            style: TextStyle(
                              fontSize: 15,
                              fontWeight: FontWeight.w600,
                              color: c.text,
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        const SnapBadge(label: 'On device'),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Text(
                      'This build has no cloud account configured. Photos, '
                      'recognised text, tags, groups and saved searches stay in '
                      'SnapFind’s local storage on this device, and no sign-in '
                      'is required.',
                      style: TextStyle(
                        fontSize: 13,
                        height: 1.45,
                        color: c.muted,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 12),
              const SettingsNote(
                text:
                    'Nothing is uploaded. Cloud features are optional and '
                    'disabled unless this build is explicitly configured for '
                    'them.',
                icon: Icons.lock_outline,
                tone: SettingsNoteTone.local,
              ),
              const SettingsSectionHeader('Optional cloud account'),
              SettingsCard(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            'Supabase account',
                            style: TextStyle(
                              fontSize: 15,
                              fontWeight: FontWeight.w600,
                              color: c.text,
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        const SnapBadge(
                          label: 'Optional',
                          kind: SnapBadgeKind.optional,
                        ),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Text(
                      'A build configured with Supabase can enable optional '
                      'email/password sign-in for features such as gallery '
                      'sharing. Signing in never uploads your library '
                      'automatically.',
                      style: TextStyle(
                        fontSize: 13,
                        height: 1.45,
                        color: c.muted,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          );
        }

        if (email != null) {
          final initial = email.trim().isEmpty
              ? '?'
              : email.trim().substring(0, 1).toUpperCase();
          return ListView(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 32),
            children: [
              SettingsCard(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        CircleAvatar(
                          radius: 24,
                          backgroundColor: c.accentSoft,
                          child: Text(
                            initial,
                            style: TextStyle(
                              fontSize: 19,
                              fontWeight: FontWeight.w700,
                              color: c.accent,
                            ),
                          ),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                email,
                                overflow: TextOverflow.ellipsis,
                                style: TextStyle(
                                  fontSize: 15,
                                  fontWeight: FontWeight.w600,
                                  color: c.text,
                                ),
                              ),
                              const SizedBox(height: 4),
                              const SnapBadge(label: 'Signed in'),
                            ],
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    Text(
                      'Your cloud account is optional. Photos, recognised text, '
                      'tags and groups in this library stay on this device '
                      'unless you explicitly share them.',
                      style: TextStyle(
                        fontSize: 13,
                        height: 1.45,
                        color: c.muted,
                      ),
                    ),
                    const SizedBox(height: 14),
                    SizedBox(
                      width: double.infinity,
                      child: OutlinedButton.icon(
                        onPressed: () => _signOut(context, auth),
                        icon: const Icon(Icons.logout),
                        label: const Text('Sign out'),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 12),
              const SettingsNote(
                text:
                    'Deleting your cloud account from inside the app is not '
                    'available yet.',
                icon: Icons.info_outline,
              ),
            ],
          );
        }

        return ListView(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 32),
          children: [
            const SettingsNote(
              text:
                  'Your library stays on this device. Signing in does not '
                  'upload your photos.',
              icon: Icons.lock_outline,
              tone: SettingsNoteTone.local,
            ),
            const SizedBox(height: 12),
            SettingsCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          'Cloud account',
                          style: TextStyle(
                            fontSize: 15,
                            fontWeight: FontWeight.w600,
                            color: c.text,
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      const SnapBadge(
                        label: 'Optional',
                        kind: SnapBadgeKind.optional,
                      ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  Text(
                    'Sign in with email and password, or create an account '
                    'with Supabase. Optional cloud features such as gallery '
                    'sharing can use this account in configured builds.',
                    style: TextStyle(
                      fontSize: 13,
                      height: 1.45,
                      color: c.muted,
                    ),
                  ),
                  const SizedBox(height: 14),
                  SizedBox(
                    width: double.infinity,
                    child: FilledButton.icon(
                      onPressed: () => _openAuth(context),
                      icon: const Icon(Icons.login),
                      label: const Text('Sign in or create account'),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 12),
            const SettingsNote(
              text:
                  'Forgot your password? You can request a reset link from the '
                  'sign-in screen.',
              icon: Icons.info_outline,
            ),
          ],
        );
      },
    );
  }
}
