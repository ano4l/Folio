import 'package:flutter/material.dart';
import '../theme/app_theme.dart';

/// The Folio mark, drawn on a 48 by 48 grid: a sage folded page with a copper
/// tab. [FolioMark] draws only the mark; [FolioAppIcon] sits it on a Deep
/// Acacia rounded square; [FolioWordmark] is "folio." in Instrument Serif.
class FolioMarkPainter extends CustomPainter {
  const FolioMarkPainter({
    this.sage = AppColors.sage,
    this.copper = AppColors.copper,
  });
  final Color sage, copper;

  /// Sage: M7 17 L17 7 H37 a5 5 0 0 1 5 5 V19 H23 V31 L7 43 Z
  static Path sagePath() =>
      Path()
        ..moveTo(7, 17)
        ..lineTo(17, 7)
        ..lineTo(37, 7)
        ..arcToPoint(
          const Offset(42, 12),
          radius: const Radius.circular(5),
          clockwise: true,
        )
        ..lineTo(42, 19)
        ..lineTo(23, 19)
        ..lineTo(23, 31)
        ..lineTo(7, 43)
        ..close();

  /// Copper: M23 31 V34 a5 5 0 0 1 -5 5 H12.3 Z
  static Path copperPath() =>
      Path()
        ..moveTo(23, 31)
        ..lineTo(23, 34)
        ..arcToPoint(
          const Offset(18, 39),
          radius: const Radius.circular(5),
          clockwise: true,
        )
        ..lineTo(12.3, 39)
        ..close();

  @override
  void paint(Canvas canvas, Size size) {
    canvas.save();
    canvas.scale(size.width / 48, size.height / 48);
    canvas.drawPath(sagePath(), Paint()..color = sage);
    canvas.drawPath(copperPath(), Paint()..color = copper);
    canvas.restore();
  }

  @override
  bool shouldRepaint(FolioMarkPainter old) =>
      old.sage != sage || old.copper != copper;
}

/// The bare mark at [size] logical pixels square.
class FolioMark extends StatelessWidget {
  const FolioMark({super.key, this.size = 32});
  final double size;

  @override
  Widget build(BuildContext context) => SizedBox.square(
    dimension: size,
    child: const CustomPaint(painter: FolioMarkPainter()),
  );
}

/// The app-icon form: the mark on a Deep Acacia rounded square.
class FolioAppIcon extends StatelessWidget {
  const FolioAppIcon({super.key, this.size = 40});
  final double size;

  @override
  Widget build(BuildContext context) => Container(
    width: size,
    height: size,
    padding: EdgeInsets.all(size * .14),
    decoration: BoxDecoration(
      color: AppColors.acacia,
      borderRadius: BorderRadius.circular(size * .24),
    ),
    child: const CustomPaint(painter: FolioMarkPainter()),
  );
}

/// "folio." in lowercase Instrument Serif, full stop included.
class FolioWordmark extends StatelessWidget {
  const FolioWordmark({super.key, this.size = 28, this.color = AppColors.ink});
  final double size;
  final Color color;

  @override
  Widget build(BuildContext context) => Semantics(
    label: 'folio.',
    excludeSemantics: true,
    child: Text(
      'folio.',
      style: AppTheme.display(size: size, color: color).copyWith(height: 1),
    ),
  );
}

/// The app icon followed by the wordmark.
class FolioLogo extends StatelessWidget {
  final double size;
  final Color color;
  const FolioLogo({super.key, this.size = 40, this.color = AppColors.ink});

  @override
  Widget build(BuildContext context) => Row(
    mainAxisSize: MainAxisSize.min,
    children: [
      FolioAppIcon(size: size),
      SizedBox(width: size * .28),
      FolioWordmark(size: size * .8, color: color),
    ],
  );
}
