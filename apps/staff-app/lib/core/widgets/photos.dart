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
  final picked = await ImagePicker().pickImage(
    source: source,
    imageQuality: 85,
    maxWidth: 1600,
  );
  if (picked == null) return null;
  return PendingPhoto(name: picked.name, bytes: await picked.readAsBytes());
}

/// Hai nút chụp ảnh, chọn ảnh và các ảnh đang chờ gửi. Danh sách [photos] do màn hình giữ.
class PhotoPickerSection extends StatelessWidget {
  final String label;
  final List<PendingPhoto> photos;
  final int max;
  final bool enabled;
  final VoidCallback onChanged;

  const PhotoPickerSection({
    super.key,
    required this.label,
    required this.photos,
    required this.onChanged,
    this.max = 5,
    this.enabled = true,
  });

  Future<void> _pick(BuildContext context, ImageSource source) async {
    try {
      final photo = await pickPhoto(source);
      if (!context.mounted ||
          photo == null ||
          !enabled ||
          photos.length >= max) {
        return;
      }
      if (photo.bytes.length > 5 * 1024 * 1024) {
        showMessage(
          context,
          'Ảnh vượt quá 5 MB. Vui lòng chọn ảnh nhỏ hơn.',
          error: true,
        );
        return;
      }
      photos.add(photo);
      onChanged();
    } catch (_) {
      if (context.mounted) {
        showMessage(
          context,
          'Không mở được camera hoặc thư viện. Kiểm tra quyền truy cập rồi thử lại.',
          error: true,
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final full = !enabled || photos.length >= max;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          label,
          style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
        ),
        const SizedBox(height: 8),
        ButtonGroup(
          children: [
            OutlinedButton.icon(
              onPressed: full ? null : () => _pick(context, ImageSource.camera),
              icon: const Icon(Icons.camera_alt_outlined, size: 18),
              label: const Text('Chụp ảnh'),
            ),
            OutlinedButton.icon(
              onPressed: full
                  ? null
                  : () => _pick(context, ImageSource.gallery),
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
                    _RemovePhotoButton(
                      !enabled
                          ? null
                          : () {
                              photos.removeAt(idx);
                              onChanged();
                            },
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

/// Nút xóa ở góc trên phải của một ảnh nhỏ, đặt trong `Stack`.
class _RemovePhotoButton extends StatelessWidget {
  final VoidCallback? onTap;

  const _RemovePhotoButton(this.onTap);

  @override
  Widget build(BuildContext context) {
    return Positioned(
      top: 2,
      right: 2,
      child: GestureDetector(
        onTap: onTap,
        child: Container(
          decoration: const BoxDecoration(
            color: AppTheme.scrim,
            shape: BoxShape.circle,
          ),
          padding: const EdgeInsets.all(2),
          child: const Icon(Icons.close, size: 14, color: AppTheme.onInk),
        ),
      ),
    );
  }
}

/// Dãy ảnh nhỏ từ máy chủ; bấm vào thì mở xem lớn, vuốt ngang để xem ảnh kế tiếp.
class PhotoStrip extends StatelessWidget {
  final List<String> urls;
  final double size;

  /// Có thì mỗi ảnh hiện nút xóa, nhận vị trí ảnh trong [urls].
  final ValueChanged<int>? onRemove;

  const PhotoStrip(this.urls, {super.key, this.size = 84, this.onRemove});

  @override
  Widget build(BuildContext context) {
    return Wrap(
      spacing: 8,
      runSpacing: 8,
      children: [
        for (int i = 0; i < urls.length; i++)
          Stack(
            children: [
              GestureDetector(
                onTap: () => Navigator.of(context).push(
                  MaterialPageRoute<void>(
                    builder: (_) => _PhotoViewer(urls: urls, initial: i),
                  ),
                ),
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(AppTheme.radius),
                  child: Image.network(
                    urls[i],
                    width: size,
                    height: size,
                    fit: BoxFit.cover,
                    loadingBuilder: (_, child, progress) =>
                        progress == null ? child : _placeholder(null),
                    errorBuilder: (_, _, _) =>
                        _placeholder(Icons.broken_image_outlined),
                  ),
                ),
              ),
              if (onRemove != null) _RemovePhotoButton(() => onRemove!(i)),
            ],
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
                  errorBuilder: (_, _, _) => const Text(
                    'Không tải được ảnh',
                    style: AppTheme.secondary,
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}
