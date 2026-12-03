import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../../app_scope.dart';
import '../../core/config.dart';
import '../../core/i18n.dart';
import '../../core/kiosk_audio.dart';
import '../../flow/session.dart';
import '../theme.dart';

/// Mỗi bước hướng dẫn sáng chừng này rồi chuyển sang bước kế (01 → 02 → 03 → 01…).
const _stepEvery = Duration(milliseconds: 2500);

/// Trong chừng này giây cuối vòng số nút nháy nhanh hơn — vẫn màu đèn, không đỏ.
const _hurrySec = 10;

/// Hình ba bước. HÌNH TẠM bằng icon — thay bằng ảnh thật (vd `assets/images/step-1.png`) khi có, bố
/// cục không phải sửa. Quy ước khi vẽ hình thật: KHÔNG vẽ ngón tay chạm vào vòi xịt.
const _stepIcons = [
  Icons.back_hand_outlined,
  Icons.touch_app_outlined,
  Icons.air,
];

/// Màn "đèn đã sáng" (FR-ORD-26): nền sáng như các màn khác, số nút lớn màu đèn có vòng đếm ngược
/// theo `pressDeadline` máy chủ trả, "Nhấn nút số N · Còn S giây"; dưới là ba bước sáng lần lượt.
/// Header ẩn đổi ngôn ngữ để khách không chạm nhầm.
class PressScreen extends StatefulWidget {
  const PressScreen({super.key, required this.slot, required this.secondsLeft});

  final int slot;
  final int? secondsLeft;

  @override
  State<PressScreen> createState() => _PressScreenState();
}

class _PressScreenState extends State<PressScreen>
    with SingleTickerProviderStateMixin {
  late final KioskSession _session;
  late final AnimationController _lamp;
  KioskAudio? _audio;
  Timer? _stepTimer;
  int _step = 0;
  bool _still = false;

  /// Đang đọc ba bước: bước sáng theo câu đang đọc, chưa tự chuyển theo nhịp.
  bool _voicing = false;

  @override
  void initState() {
    super.initState();
    final services = AppScope.of(context);
    _session = services.session;
    _audio = services.audio;
    if (_audio != null) {
      _voicing = true;
      unawaited(_speakGuide(_audio!));
    }
    // Bật sau khung hình hiện tại — đổi header ngay trong lúc dựng cây sẽ lỗi.
    WidgetsBinding.instance.addPostFrameCallback((_) => _session.focus = true);
    _lamp = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 1600),
    );
  }

  /// Âm báo đèn sáng rồi đọc ba bước một lần; hình bước đang đọc sáng theo. Đọc xong (hoặc không phát
  /// được) thì các bước tự chuyển theo nhịp như khi không có loa.
  Future<void> _speakGuide(KioskAudio audio) async {
    await audio.play(
      const [
        Chime(),
        Voice(VoiceClip.guideApproach),
        Voice(VoiceClip.guidePress),
        Voice(VoiceClip.guideHold),
      ],
      owner: this,
      onSound: (i) {
        if (i > 0 && mounted && !_still) setState(() => _step = i - 1);
      },
    );
    if (!mounted) return;
    _voicing = false;
    _startCycle();
  }

  void _startCycle() {
    _stepTimer?.cancel();
    if (_still || _voicing) return;
    _stepTimer = Timer.periodic(
      _stepEvery,
      (_) => setState(() => _step = (_step + 1) % 3),
    );
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _still = MediaQuery.disableAnimationsOf(context);
    if (_still) {
      // Giảm chuyển động: không nháy, chỉ giữ bước 02 (nhấn nút) sáng tĩnh.
      _stepTimer?.cancel();
      _lamp.stop();
      _step = 1;
    } else {
      _lamp.repeat(reverse: true);
      _startCycle();
    }
  }

  @override
  void didUpdateWidget(PressScreen old) {
    super.didUpdateWidget(old);
    final hurry = (widget.secondsLeft ?? _hurrySec + 1) <= _hurrySec;
    final period = Duration(milliseconds: hurry ? 800 : 1600);
    if (_lamp.duration != period && _lamp.isAnimating) {
      _lamp.duration = period;
      _lamp.repeat(reverse: true);
    }
  }

  @override
  void dispose() {
    _stepTimer?.cancel();
    // Khách bấm nút giữa chừng: thôi đọc hướng dẫn (không cắt câu của màn kế tiếp).
    unawaited(_audio?.stop(owner: this));
    _lamp.dispose();
    // Cây widget đang khóa trong lúc gỡ màn — trả header sau đó.
    final session = _session;
    scheduleMicrotask(() => session.focus = false);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final i18n = context.i18n;
    final secondsLeft = widget.secondsLeft;
    final fraction = secondsLeft == null
        ? 1.0
        : (secondsLeft / KioskConfig.pressWindowSec).clamp(0.0, 1.0);
    final height = MediaQuery.sizeOf(context).height;
    final lampSize = (height * 0.22).clamp(140.0, 180.0);
    // "Còn {seconds} giây": tách quanh số để số giây in lớn, đúng trật tự từng ngôn ngữ.
    final parts = i18n.t('kiosk.pressCountdown', {'seconds': '§'}).split('§');

    return Padding(
      padding: const EdgeInsets.symmetric(
        horizontal: K.gutter,
        vertical: K.sp3,
      ),
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              SizedBox(
                width: lampSize + K.sp2,
                height: lampSize + K.sp2,
                child: Stack(
                  alignment: Alignment.center,
                  children: [
                    CustomPaint(
                      size: Size.square(lampSize + K.sp2),
                      painter: _RingPainter(fraction),
                    ),
                    AnimatedBuilder(
                      animation: _lamp,
                      builder: (context, child) => Container(
                        width: lampSize,
                        height: lampSize,
                        alignment: Alignment.center,
                        decoration: BoxDecoration(
                          color: K.accent,
                          shape: BoxShape.circle,
                          boxShadow: [
                            BoxShadow(
                              color: K.accent.withValues(alpha: 0.35),
                              spreadRadius: K.sp2 * _lamp.value,
                            ),
                          ],
                        ),
                        child: child,
                      ),
                      child: Semantics(
                        label: i18n.t('kiosk.buttonNumber', {
                          'slot': widget.slot,
                        }),
                        excludeSemantics: true,
                        child: Text(
                          '${widget.slot}',
                          style: K
                              .serifStyle(lampSize * 0.58, color: K.onAccent)
                              .copyWith(height: 1),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: K.sp5),
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    i18n.t('kiosk.pressButtonN', {'slot': widget.slot}),
                    style: K.serifStyle((height * 0.06).clamp(32.0, 48.0)),
                  ),
                  if (secondsLeft != null)
                    Semantics(
                      liveRegion: true,
                      child: Text.rich(
                        TextSpan(
                          children: [
                            TextSpan(text: parts.first),
                            TextSpan(
                              text: '$secondsLeft',
                              style: K.sansStyle(
                                (height * 0.05).clamp(28.0, 40.0),
                                weight: FontWeight.w500,
                              ),
                            ),
                            if (parts.length > 1) TextSpan(text: parts[1]),
                          ],
                        ),
                        style: K.sansStyle(K.fsBody),
                      ),
                    ),
                ],
              ),
            ],
          ),
          SizedBox(height: K.isShort(context) ? K.sp3 : K.sp5),
          ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 1100),
            child: Row(
              children: [
                for (final (i, caption) in [
                  i18n.t('kiosk.guideStepApproach'),
                  i18n.t('kiosk.guideStepPress', {'slot': widget.slot}),
                  i18n.t('kiosk.guideStepHold'),
                ].indexed) ...[
                  if (i > 0) const SizedBox(width: K.sp3),
                  Expanded(
                    child: _StepCard(
                      number: i + 1,
                      icon: _stepIcons[i],
                      caption: caption,
                      active: i == _step,
                    ),
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _StepCard extends StatelessWidget {
  const _StepCard({
    required this.number,
    required this.icon,
    required this.caption,
    required this.active,
  });

  final int number;
  final IconData icon;
  final String caption;
  final bool active;

  @override
  Widget build(BuildContext context) {
    final artHeight = (MediaQuery.sizeOf(context).height * 0.22).clamp(
      110.0,
      200.0,
    );
    return AnimatedOpacity(
      duration: K.motion,
      opacity: active ? 1 : 0.5,
      child: AnimatedContainer(
        duration: K.motion,
        padding: const EdgeInsets.all(K.sp2),
        decoration: BoxDecoration(
          color: K.surface2,
          borderRadius: BorderRadius.circular(K.radius),
          border: Border.all(color: active ? K.accent : Colors.transparent),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              number.toString().padLeft(2, '0'),
              style: K.sansStyle(K.fsSmall, color: K.accentInk),
            ),
            SizedBox(
              height: artHeight,
              child: Center(child: Icon(icon, size: artHeight * 0.55)),
            ),
            // Tối đa hai dòng — chuỗi tiếng Anh dài hơn vẫn giữ thẻ cùng chiều cao.
            SizedBox(
              height: K.fsSmall * K.lhBody * 2,
              child: Text(
                caption,
                style: K.sansStyle(K.fsSmall),
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Vòng đếm ngược quanh số nút: phần còn lại màu đèn, phần đã qua là nét mảnh.
class _RingPainter extends CustomPainter {
  _RingPainter(this.fraction);
  final double fraction;

  @override
  void paint(Canvas canvas, Size size) {
    final rect = Offset.zero & size;
    final track = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.5
      ..color = K.line;
    final left = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.5
      ..strokeCap = StrokeCap.round
      ..color = K.accent;
    canvas.drawArc(rect.deflate(1), 0, 2 * math.pi, false, track);
    canvas.drawArc(
      rect.deflate(1),
      -math.pi / 2,
      2 * math.pi * fraction,
      false,
      left,
    );
  }

  @override
  bool shouldRepaint(_RingPainter old) => old.fraction != fraction;
}
