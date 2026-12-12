import 'dart:typed_data';
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import '../theme/app_theme.dart';
import 'common.dart';

/// Ảnh đã chụp hoặc chọn, giữ trên máy tới khi gửi.
class PendingPhoto {
  final String name;
  final Uint8List bytes;

  const PendingPhoto({required this.name, required this.bytes});
}

/// Thu nhỏ ảnh trước khi gửi: máy chủ cũng chỉ giữ cạnh dài tối đa 1600 px.
Future<PendingPhoto?> pickPhoto(ImageSource source) async {
  final picked = await ImagePicker().pickImage(source: source, imageQuality: 85, maxWidth: 1600);
  if (picked == null) return null;
  return PendingPhoto(name: picked.name, bytes: await picked.readAsBytes());
}

/// Hai nút chụp ảnh, chọn ảnh và các ảnh đang chờ gửi. Danh sách [photos] do màn hình giữ.
class PhotoPickerSection extends StatelessWidget {
  final String label;
  final List<PendingPhoto> photos;
  final int max;
  final VoidCallback onChanged;

  const PhotoPickerSection({
    super.key,
    required this.label,
    required this.photos,
    required this.onChanged,
    this.max = 5,
  });

  Future<void> _pick(ImageSource source) async {
    final photo = await pickPhoto(source);
    if (photo == null) return;
    photos.add(photo);
    onChanged();
  }

  @override
  Widget build(BuildContext context) {
    final full = photos.length >= max;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(label, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600)),
        const SizedBox(height: 8),
        ButtonGroup(
          children: [
            OutlinedButton.icon(
              onPressed: full ? null : () => _pick(ImageSource.camera),
              icon: const Icon(Icons.camera_alt_outlined, size: 18),
              label: const Text('Chụp ảnh'),
            ),
            OutlinedButton.icon(
              onPressed: full ? null : () => _pick(ImageSource.gallery),
              icon: const Icon(Icons.photo_library_outlined, size: 18),
              label: const Text('Thư viện'),
            ),
          ],
        ),
        if (photos.isNotEmpty) ...[
          const SizedBox(height: 8),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (int idx = 0; idx < photos.length; idx++)
                Stack(
                  children: [
                    ClipRRect(
                      borderRadius: BorderRadius.circular(AppTheme.radius),
                      child: Image.memory(
                        photos[idx].bytes,
                        width: 72,
                        height: 72,
                        fit: BoxFit.cover,
                      ),
                    ),
                    Positioned(
                      top: 2,
                      right: 2,
                      child: GestureDetector(
                        onTap: () {
                          photos.removeAt(idx);
                          onChanged();
                        },
                        child: Container(
                          decoration: const BoxDecoration(
                            color: AppTheme.scrim,
                            shape: BoxShape.circle,
                          ),
                          padding: const EdgeInsets.all(2),
                          child: const Icon(Icons.close, size: 14, color: AppTheme.onInk),
                        ),
                      ),
                    ),
                  ],
                ),
            ],
          ),
        ],
      ],
    );
  }
}

/// Dãy ảnh nhỏ từ máy chủ; bấm vào thì mở xem lớn, vuốt ngang để xem ảnh kế tiếp.
class PhotoStrip extends StatelessWidget {
  final List<String> urls;
  final double size;

  const PhotoStrip(this.urls, {super.key, this.size = 84});

  @override
  Widget build(BuildContext context) {
    return Wrap(
      spacing: 8,
      runSpacing: 8,
      children: [
        for (int i = 0; i < urls.length; i++)
          GestureDetector(
            onTap: () => Navigator.of(context).push(
              MaterialPageRoute<void>(builder: (_) => _PhotoViewer(urls: urls, initial: i)),
            ),
            child: ClipRRect(
              borderRadius: BorderRadius.circular(AppTheme.radius),
              child: Image.network(
                urls[i],
                width: size,
                height: size,
                fit: BoxFit.cover,
                loadingBuilder: (_, child, progress) => progress == null ? child : _placeholder(null),
                errorBuilder: (_, _, _) => _placeholder(Icons.broken_image_outlined),
              ),
            ),
          ),
      ],
    );
  }

  Widget _placeholder(IconData? icon) => Container(
        width: size,
        height: size,
        color: AppTheme.background,
        child: icon == null ? null : Icon(icon, color: AppTheme.textSecondary),
      );
}

class _PhotoViewer extends StatefulWidget {
  final List<String> urls;
  final int initial;

  const _PhotoViewer({required this.urls, required this.initial});

  @override
  State<_PhotoViewer> createState() => _PhotoViewerState();
}

class _PhotoViewerState extends State<_PhotoViewer> {
  late final _controller = PageController(initialPage: widget.initial);
  late int _index = widget.initial;

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text('Ảnh ${_index + 1}/${widget.urls.length}')),
      body: PageView(
        controller: _controller,
        onPageChanged: (i) => setState(() => _index = i),
        children: [
          for (final url in widget.urls)
            InteractiveViewer(
              maxScale: 5,
              child: Center(
                child: Image.network(
                  url,
                  fit: BoxFit.contain,
                  errorBuilder: (_, _, _) =>
                      const Text('Không tải được ảnh', style: AppTheme.secondary),
                ),
              ),
            ),
        ],
      ),
    );
  }
}
