import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:scentstation_kiosk/core/i18n.dart';
import 'package:scentstation_kiosk/core/kiosk_audio.dart';

void main() {
  test('mỗi câu giọng nói có đủ file cho mọi ngôn ngữ kiosk', () {
    for (final locale in KioskLocale.values) {
      for (final clip in VoiceClip.values) {
        final path = 'assets/${voiceAsset(locale, clip)}';
        expect(File(path).existsSync(), isTrue, reason: 'thiếu $path');
      }
    }
  });

  test('thư mục giọng nói được khai trong pubspec', () {
    final pubspec = File('pubspec.yaml').readAsStringSync();
    for (final locale in KioskLocale.values) {
      expect(pubspec, contains('- assets/audio/voice/${locale.name}/'));
    }
  });
}
