import 'package:flutter/material.dart';
import '../theme/app_theme.dart';

/// The Folio mark and wordmark.
class FolioLogo extends StatelessWidget {
  final double size;
  const FolioLogo({super.key, this.size = 40});

  @override
  Widget build(BuildContext context) => Row(
    mainAxisSize: MainAxisSize.min,
    children: [
      Container(
        width: size,
        height: size,
        decoration: const BoxDecoration(
          color: AppColors.teal,
          borderRadius: AppRadius.controlAll,
        ),
        child: Icon(
          Icons.folder_rounded,
          color: Colors.white,
          size: size * .55,
        ),
      ),
      SizedBox(width: size * .25),
      Text('Folio', style: AppTheme.display(size: size * .54)),
    ],
  );
}
