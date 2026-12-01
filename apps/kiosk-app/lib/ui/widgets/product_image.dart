import 'package:flutter/material.dart';

import '../theme.dart';

/// Ảnh sản phẩm cắt vừa khung. Chưa có ảnh hoặc ảnh tải lỗi thì hiện khối trung tính — không bao giờ
/// thay bằng ảnh chai khác, khách sẽ tưởng là sản phẩm này.
class ProductImage extends StatelessWidget {
  const ProductImage({super.key, required this.src, required this.alt});

  final String? src;
  final String alt;

  @override
  Widget build(BuildContext context) {
    final placeholder = Semantics(
      label: alt,
      image: true,
      child: const ColoredBox(color: K.surface2, child: SizedBox.expand()),
    );
    final url = src;
    if (url == null || url.isEmpty) return placeholder;
    return Image.network(
      url,
      fit: BoxFit.cover,
      semanticLabel: alt,
      width: double.infinity,
      height: double.infinity,
      errorBuilder: (_, _, _) => placeholder,
      loadingBuilder: (context, child, progress) =>
          progress == null ? child : placeholder,
    );
  }
}
