import 'dart:async';

import 'package:audioplayers/audioplayers.dart';

import 'i18n.dart';

/// Câu giọng nói thu sẵn, file `assets/audio/voice/<vi|en>/<tên>.mp3` (kịch bản ở README cùng thư
/// mục). Không đọc số nút hay số giây: số nút đã hiện trên màn, số giây lấy từ spec có thể đổi.
enum VoiceClip {
  paid('paid'),
  guideApproach('guide_1'),
  guidePress('guide_2'),
  guideHold('guide_3'),
  thanks('thanks');

  const VoiceClip(this.file);
  final String file;
}

/// Một mục trong chuỗi phát: âm báo đèn sáng hoặc một câu giọng nói.
sealed class Sound {
  const Sound();
}

class Chime extends Sound {
  const Chime();
}

class Voice extends Sound {
  const Voice(this.clip);
  final VoiceClip clip;
}

/// Loa của kiosk: một trình phát duy nhất nên các câu không chồng lên nhau. Chuỗi mới thay chuỗi đang
/// phát nhưng chờ câu đang đọc dở đọc nốt — không cắt ngang giữa câu. Lỗi phát (thiếu file, mất thiết
/// bị âm thanh) bị bỏ qua — màn hình vẫn đủ thông tin.
class KioskAudio {
  KioskAudio(this._i18n, {AudioPlayer? player})
    : _player = player ?? AudioPlayer();

  final I18n _i18n;
  final AudioPlayer _player;

  /// Không nhận được sự kiện "phát xong" (hiếm) thì cũng không treo chuỗi quá chừng này.
  static const _clipMax = Duration(seconds: 10);

  /// Đổi mỗi lần bắt đầu hoặc dừng một chuỗi; chuỗi cũ thấy khác thì tự dừng.
  int _run = 0;

  /// Ai bắt đầu chuỗi đang phát — để [stop] của màn đã rời không cắt câu của màn mới.
  Object? _owner;

  /// Xong khi câu đang phát trên loa kết thúc (hoặc bị [stop]).
  Completer<void>? _clip;

  /// Phát lần lượt [sounds]. [onSound] báo vị trí mục sắp phát (để màn hình sáng đúng bước). Trả về
  /// `true` nếu phát hết chuỗi, `false` nếu bị chuỗi khác hoặc [stop] cắt ngang.
  Future<bool> play(
    List<Sound> sounds, {
    Object? owner,
    void Function(int index)? onSound,
  }) async {
    final run = ++_run;
    _owner = owner;
    final busy = _clip;
    if (busy != null) await busy.future;
    for (var i = 0; i < sounds.length; i++) {
      if (run != _run) return false;
      onSound?.call(i);
      final clip = _clip = Completer<void>();
      final sub = _player.onPlayerComplete.listen((_) => _finish(clip));
      try {
        await _player.play(AssetSource(_path(sounds[i])));
        await clip.future.timeout(_clipMax);
      } catch (_) {
        // Bỏ qua mục lỗi, phát tiếp mục sau.
      } finally {
        await sub.cancel();
        _finish(clip);
      }
    }
    return run == _run;
  }

  /// Dừng ngay chuỗi đang phát (khách đã bấm nút, rời màn…). Có [owner] thì chỉ dừng khi chuỗi đang
  /// phát do chính [owner] bắt đầu.
  Future<void> stop({Object? owner}) async {
    if (owner != null && !identical(owner, _owner)) return;
    _run++;
    _owner = null;
    final clip = _clip;
    if (clip != null) _finish(clip);
    try {
      await _player.stop();
    } catch (_) {}
  }

  void _finish(Completer<void> clip) {
    if (!clip.isCompleted) clip.complete();
    if (identical(_clip, clip)) _clip = null;
  }

  String _path(Sound sound) => switch (sound) {
    // Hai nốt sine tổng hợp lại từ bản web, không dùng file có bản quyền.
    Chime() => 'audio/chime.wav',
    Voice(:final clip) => voiceAsset(_i18n.locale, clip),
  };
}

/// Đường dẫn câu [clip] theo ngôn ngữ khách đang chọn, tính từ `assets/`.
String voiceAsset(KioskLocale locale, VoiceClip clip) =>
    'audio/voice/${locale.name}/${clip.file}.mp3';
