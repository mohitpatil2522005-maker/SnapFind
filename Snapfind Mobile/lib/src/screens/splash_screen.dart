import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../state/library_provider.dart';
import '../state/settings_provider.dart';
import '../theme/snap_tokens.dart';
import 'onboarding_screen.dart';
import 'root_shell.dart';

/// Opens the local library, then routes to onboarding on first run or the
/// four-tab root shell afterwards. No artificial delay: as soon as the
/// database and storage are ready the next screen appears.
class SplashScreen extends StatefulWidget {
  const SplashScreen({super.key});

  @override
  State<SplashScreen> createState() => _SplashScreenState();
}

class _SplashScreenState extends State<SplashScreen>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller;
  late final Animation<double> _animation;
  bool _started = false;

  @override
  void initState() {
    super.initState();
    _controller = AnimationController(
      duration: const Duration(milliseconds: 450),
      vsync: this,
    );
    _animation = CurvedAnimation(parent: _controller, curve: Curves.easeOut);
    _controller.forward();
    WidgetsBinding.instance.addPostFrameCallback((_) => _bootstrap());
  }

  Future<void> _bootstrap() async {
    if (_started) return;
    _started = true;
    final library = context.read<LibraryProvider>();
    final settings = context.read<SettingsProvider>();
    if (library.initialized || library.isInitializing) {
      // Another widget may already have started loading (e.g. in tests).
      while (library.isInitializing) {
        await Future<void>.delayed(const Duration(milliseconds: 20));
      }
    } else {
      await library.initialize();
    }
    if (!mounted) return;
    final next = settings.onboarded
        ? const RootShell()
        : const OnboardingScreen();
    await Navigator.of(
      context,
    ).pushReplacement(MaterialPageRoute<void>(builder: (_) => next));
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = SnapColors.of(context);
    return Scaffold(
      backgroundColor: c.canvas,
      body: Center(
        child: FadeTransition(
          opacity: _animation,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 24),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Container(
                  width: 84,
                  height: 84,
                  decoration: BoxDecoration(
                    color: c.accentSoft,
                    borderRadius: BorderRadius.circular(24),
                    border: Border.all(color: c.border),
                  ),
                  alignment: Alignment.center,
                  child: Icon(
                    Icons.find_in_page_outlined,
                    size: 42,
                    color: c.accent,
                  ),
                ),
                const SizedBox(height: 24),
                Text(
                  'SnapFind',
                  style: TextStyle(
                    fontSize: 30,
                    fontWeight: FontWeight.w700,
                    color: c.text,
                    height: 1.1,
                  ),
                ),
                const SizedBox(height: 8),
                Text(
                  'PhotoText Search on your device',
                  style: TextStyle(fontSize: 14, color: c.muted),
                ),
                const SizedBox(height: 36),
                SizedBox(
                  width: 24,
                  height: 24,
                  child: CircularProgressIndicator(
                    strokeWidth: 2.4,
                    color: c.accent,
                  ),
                ),
                const SizedBox(height: 14),
                Text(
                  'Opening your on-device library…',
                  style: TextStyle(fontSize: 12.5, color: c.muted),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
