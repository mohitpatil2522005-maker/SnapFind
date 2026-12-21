import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../state/settings_provider.dart';
import '../theme/snap_tokens.dart';
import '../widgets/snap_badge.dart';
import 'root_shell.dart';

/// First-run onboarding: three concise slides in one scroll view explaining
/// the local-first flow. Completing or skipping saves the flag and opens the
/// four-tab root shell.
class OnboardingScreen extends StatefulWidget {
  const OnboardingScreen({super.key});

  @override
  State<OnboardingScreen> createState() => _OnboardingScreenState();
}

class _OnboardingScreenState extends State<OnboardingScreen> {
  bool _finishing = false;

  Future<void> _finish() async {
    if (_finishing) return;
    setState(() => _finishing = true);
    await context.read<SettingsProvider>().completeOnboarding();
    if (!mounted) return;
    await Navigator.of(context).pushReplacement(
      MaterialPageRoute<void>(builder: (_) => const RootShell()),
    );
  }

  @override
  Widget build(BuildContext context) {
    final c = SnapColors.of(context);
    return Scaffold(
      backgroundColor: c.canvas,
      body: SafeArea(
        child: Column(
          children: [
            Expanded(
              child: SingleChildScrollView(
                padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Container(
                          width: 44,
                          height: 44,
                          decoration: BoxDecoration(
                            color: c.accentSoft,
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(color: c.border),
                          ),
                          alignment: Alignment.center,
                          child: Icon(
                            Icons.find_in_page_outlined,
                            size: 24,
                            color: c.accent,
                          ),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Text(
                            'SnapFind Mobile',
                            style: TextStyle(
                              fontSize: 16,
                              fontWeight: FontWeight.w700,
                              color: c.text,
                            ),
                          ),
                        ),
                        const SnapBadge(label: 'On this device'),
                      ],
                    ),
                    const SizedBox(height: 32),
                    Text(
                      'Find any photo by the text inside it.',
                      style: TextStyle(
                        fontSize: 30,
                        fontWeight: FontWeight.w700,
                        height: 1.15,
                        color: c.text,
                      ),
                    ),
                    const SizedBox(height: 12),
                    Text(
                      'SnapFind reads the text in your screenshots, documents '
                      'and receipts on this phone — then makes all of it '
                      'searchable in seconds.',
                      style: TextStyle(
                        fontSize: 15,
                        height: 1.5,
                        color: c.textSecondary,
                      ),
                    ),
                    const SizedBox(height: 28),
                    const _FeatureCard(
                      icon: Icons.document_scanner_outlined,
                      title: 'On-device text recognition',
                      body:
                          'Import from your gallery or take a photo. Google '
                          'ML Kit on this device turns the words in each photo '
                          'into searchable text — nothing is uploaded.',
                    ),
                    const SizedBox(height: 12),
                    const _FeatureCard(
                      icon: Icons.search,
                      title: 'Search words, names and folders',
                      body:
                          'Use Everything, Written text or File name modes, '
                          'quote exact phrases, filter by folder and date, and '
                          'save the searches you use most.',
                    ),
                    const SizedBox(height: 12),
                    const _FeatureCard(
                      icon: Icons.auto_awesome_mosaic_outlined,
                      title: 'Look-alike groups, privately',
                      body:
                          'SnapFind compares visual fingerprints on this '
                          'device to group bursts, duplicates and the same '
                          'scene together. No account is needed.',
                    ),
                    const SizedBox(height: 20),
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Icon(Icons.lock_outline, size: 17, color: c.muted),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            'Local-first: your photos, recognised text and '
                            'groups stay in SnapFind’s private storage on '
                            'this device.',
                            style: TextStyle(
                              fontSize: 12.5,
                              height: 1.45,
                              color: c.muted,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
            Container(
              decoration: BoxDecoration(
                color: c.canvas,
                border: Border(top: BorderSide(color: c.border)),
              ),
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
              child: Row(
                children: [
                  TextButton(
                    key: const Key('onboarding-skip'),
                    onPressed: _finishing ? null : _finish,
                    child: const Text('Skip'),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: FilledButton(
                      key: const Key('onboarding-get-started'),
                      onPressed: _finishing ? null : _finish,
                      child: _finishing
                          ? SizedBox(
                              width: 20,
                              height: 20,
                              child: CircularProgressIndicator(
                                strokeWidth: 2,
                                color: c.onAccent,
                              ),
                            )
                          : const Text('Get started'),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _FeatureCard extends StatelessWidget {
  const _FeatureCard({
    required this.icon,
    required this.title,
    required this.body,
  });

  final IconData icon;
  final String title;
  final String body;

  @override
  Widget build(BuildContext context) {
    final c = SnapColors.of(context);
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: c.card,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: c.border),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            width: 40,
            height: 40,
            decoration: BoxDecoration(
              color: c.accentSoft,
              borderRadius: BorderRadius.circular(10),
            ),
            alignment: Alignment.center,
            child: Icon(icon, size: 21, color: c.accent),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  title,
                  style: TextStyle(
                    fontSize: 15.5,
                    fontWeight: FontWeight.w600,
                    color: c.text,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  body,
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
      ),
    );
  }
}
