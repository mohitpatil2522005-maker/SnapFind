import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/image_record.dart';
import '../state/app_state.dart';
import '../widgets/image_card.dart';
import 'image_detail_screen.dart';

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  int _selectedIndex = 0;

  Future<void> _onNavTap(int index) async {
    setState(() => _selectedIndex = index);
    switch (index) {
      case 1:
        await Navigator.of(context).pushNamed('/search');
      case 2:
        await Navigator.of(context).pushNamed('/settings');
    }
    if (mounted) setState(() => _selectedIndex = 0);
  }

  void _openImage(ImageRecord image) {
    Navigator.of(context).push(
      MaterialPageRoute<void>(builder: (_) => ImageDetailScreen(image: image)),
    );
  }

  Future<void> _runImport(Future<String?> Function() action) async {
    final appState = context.read<AppState>();
    final summary = await action();
    if (!mounted || summary == null) return;
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(SnackBar(content: Text(summary)));
    if (appState.error != null) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(appState.error!)));
    }
  }

  void _showImportSheet() {
    showModalBottomSheet<void>(
      context: context,
      builder: (sheetContext) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              leading: const Icon(Icons.photo_library_outlined),
              title: const Text('Import from gallery'),
              onTap: () {
                Navigator.of(sheetContext).pop();
                _runImport(context.read<AppState>().importFromGallery);
              },
            ),
            ListTile(
              leading: const Icon(Icons.photo_camera_outlined),
              title: const Text('Take a photo'),
              onTap: () {
                Navigator.of(sheetContext).pop();
                _runImport(context.read<AppState>().capturePhoto);
              },
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Library'),
        actions: [
          IconButton(
            icon: const Icon(Icons.refresh),
            tooltip: 'Refresh',
            onPressed: () => context.read<AppState>().loadImages(),
          ),
        ],
      ),
      body: Consumer<AppState>(
        builder: (context, appState, _) {
          if (appState.isLoading && !appState.hasImages) {
            return const Center(child: CircularProgressIndicator());
          }
          if (appState.error != null && !appState.hasImages) {
            return Center(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    Text(
                      appState.error!,
                      textAlign: TextAlign.center,
                      style: const TextStyle(color: Colors.red),
                    ),
                    const SizedBox(height: 16),
                    ElevatedButton(
                      onPressed: () {
                        appState.clearError();
                        appState.loadImages();
                      },
                      child: const Text('Retry'),
                    ),
                  ],
                ),
              ),
            );
          }
          if (!appState.hasImages) {
            return Center(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    const Icon(
                      Icons.photo_library_outlined,
                      size: 80,
                      color: Color(0xFF94A3B8),
                    ),
                    const SizedBox(height: 16),
                    const Text(
                      'No images imported yet',
                      style: TextStyle(
                        fontSize: 18,
                        fontWeight: FontWeight.w600,
                        color: Color(0xFF0F172A),
                      ),
                    ),
                    const SizedBox(height: 8),
                    const Text(
                      'Import photos to search the text inside them — '
                      'everything stays on this device.',
                      style: TextStyle(fontSize: 14, color: Color(0xFF64748B)),
                      textAlign: TextAlign.center,
                    ),
                    const SizedBox(height: 20),
                    ElevatedButton.icon(
                      onPressed: appState.isImporting ? null : _showImportSheet,
                      icon: const Icon(Icons.add_photo_alternate),
                      label: const Text('Import Image'),
                      style: ElevatedButton.styleFrom(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 24,
                          vertical: 14,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            );
          }
          return GridView.builder(
            padding: const EdgeInsets.all(12),
            gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
              crossAxisCount: 2,
              childAspectRatio: 0.72,
              crossAxisSpacing: 10,
              mainAxisSpacing: 10,
            ),
            itemCount: appState.visibleImages.length,
            itemBuilder: (context, index) {
              final image = appState.visibleImages[index];
              return ImageCard(image: image, onTap: () => _openImage(image));
            },
          );
        },
      ),
      floatingActionButton: Consumer<AppState>(
        builder: (context, appState, _) => FloatingActionButton(
          onPressed: appState.isImporting ? null : _showImportSheet,
          child: appState.isImporting
              ? const SizedBox(
                  width: 24,
                  height: 24,
                  child: CircularProgressIndicator(
                    strokeWidth: 2,
                    color: Colors.white,
                  ),
                )
              : const Icon(Icons.add_photo_alternate),
        ),
      ),
      bottomNavigationBar: BottomNavigationBar(
        currentIndex: _selectedIndex,
        onTap: _onNavTap,
        items: const [
          BottomNavigationBarItem(
            icon: Icon(Icons.photo_library),
            label: 'Library',
          ),
          BottomNavigationBarItem(icon: Icon(Icons.search), label: 'Search'),
          BottomNavigationBarItem(
            icon: Icon(Icons.settings),
            label: 'Settings',
          ),
        ],
      ),
    );
  }
}
