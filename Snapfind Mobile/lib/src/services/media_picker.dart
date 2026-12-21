import 'package:image_picker/image_picker.dart';

/// A picked gallery or camera file, decoupled from the picker plugin.
class PickedMedia {
  const PickedMedia({required this.path, required this.name});

  final String path;
  final String name;
}

/// Thin wrapper so providers can be tested without the platform picker.
abstract class MediaPicker {
  Future<List<PickedMedia>> pickImages();
  Future<PickedMedia?> capturePhoto();
}

class ImagePickerMediaPicker implements MediaPicker {
  ImagePickerMediaPicker({ImagePicker? picker})
    : _picker = picker ?? ImagePicker();

  final ImagePicker _picker;

  @override
  Future<List<PickedMedia>> pickImages() async {
    final files = await _picker.pickMultiImage();
    return files
        .map((file) => PickedMedia(path: file.path, name: file.name))
        .toList();
  }

  @override
  Future<PickedMedia?> capturePhoto() async {
    final file = await _picker.pickImage(source: ImageSource.camera);
    if (file == null) return null;
    return PickedMedia(path: file.path, name: file.name);
  }
}
