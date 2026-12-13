import 'package:flutter/material.dart';
import '../theme/app_theme.dart';

/// A neutral chip naming a document's category.
class DocTypeBadge extends StatelessWidget {
  final String type;
  const DocTypeBadge({super.key, required this.type});

  static const Map<String, String> _shortLabels = {
    'Funding Award Letter': 'Funding',
    'Bursary Agreement': 'Bursary',
    'Fee Statement': 'Fees',
    'Bank Letter': 'Bank',
    'Appeal Correspondence': 'Appeal',
  };

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
    decoration: const ShapeDecoration(
      color: AppColors.subtle,
      shape: StadiumBorder(side: BorderSide(color: AppColors.line)),
    ),
    child: Text(
      _shortLabels[type] ?? (type.trim().isEmpty ? 'Document' : type),
      maxLines: 1,
      overflow: TextOverflow.ellipsis,
      style: const TextStyle(
        fontSize: 12,
        fontWeight: FontWeight.w600,
        color: AppColors.slate,
      ),
    ),
  );
}
