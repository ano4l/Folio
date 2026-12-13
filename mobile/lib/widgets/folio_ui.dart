import 'package:flutter/material.dart';

import '../theme/app_theme.dart';

/// "1 card", "3 cards". Pass [plural] for irregular nouns.
String countLabel(int count, String singular, [String? plural]) =>
    '$count ${count == 1 ? singular : plural ?? '${singular}s'}';

/// A flat surface with a hairline border. Replaces shadows and elevation.
class FolioCard extends StatelessWidget {
  const FolioCard({
    super.key,
    required this.child,
    this.padding = const EdgeInsets.all(16),
    this.onTap,
    this.color = AppColors.card,
  });
  final Widget child;
  final EdgeInsetsGeometry padding;
  final VoidCallback? onTap;
  final Color color;

  @override
  Widget build(BuildContext context) {
    final content = Padding(padding: padding, child: child);
    return Material(
      color: color,
      clipBehavior: Clip.antiAlias,
      shape: const RoundedRectangleBorder(
        borderRadius: AppRadius.cardAll,
        side: BorderSide(color: AppColors.line),
      ),
      child: onTap == null ? content : InkWell(onTap: onTap, child: content),
    );
  }
}

/// A 17px section title with an optional action on the right.
class FolioSectionHeader extends StatelessWidget {
  const FolioSectionHeader(this.title, {super.key, this.trailing});
  final String title;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(top: 24, bottom: 8),
    child: ConstrainedBox(
      constraints: const BoxConstraints(minHeight: 32),
      child: Row(
        children: [
          Expanded(
            child: Semantics(
              header: true,
              child: Text(title, style: Theme.of(context).textTheme.titleLarge),
            ),
          ),
          if (trailing != null) trailing!,
        ],
      ),
    ),
  );
}

/// A dense list row, 56px tall at default text size.
class FolioRow extends StatelessWidget {
  const FolioRow({
    super.key,
    required this.title,
    this.subtitle,
    this.icon,
    this.trailing,
    this.onTap,
    this.titleStyle,
    this.subtitleColor = AppColors.slate,
    this.semanticLabel,
  });
  final String title;
  final String? subtitle;
  final IconData? icon;

  /// Shown instead of the chevron that tappable rows get by default.
  final Widget? trailing;
  final VoidCallback? onTap;
  final TextStyle? titleStyle;
  final Color subtitleColor;
  final String? semanticLabel;

  @override
  Widget build(BuildContext context) {
    final row = ConstrainedBox(
      constraints: const BoxConstraints(minHeight: 56),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 9),
        child: Row(
          children: [
            if (icon != null) ...[
              Icon(icon, size: 20, color: AppColors.slate),
              const SizedBox(width: 12),
            ],
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    title,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style:
                        titleStyle ??
                        const TextStyle(
                          fontSize: 15,
                          height: 1.3,
                          fontWeight: FontWeight.w500,
                          color: AppColors.ink,
                        ),
                  ),
                  if (subtitle != null)
                    Padding(
                      padding: const EdgeInsets.only(top: 2),
                      child: Text(
                        subtitle!,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontSize: 13,
                          height: 1.3,
                          color: subtitleColor,
                        ),
                      ),
                    ),
                ],
              ),
            ),
            if (trailing != null) ...[
              const SizedBox(width: 12),
              trailing!,
            ] else if (onTap != null) ...[
              const SizedBox(width: 8),
              const Icon(Icons.chevron_right, size: 20, color: AppColors.muted),
            ],
          ],
        ),
      ),
    );
    if (onTap == null) return row;
    return Semantics(
      button: true,
      label: semanticLabel,
      child: InkWell(onTap: onTap, child: row),
    );
  }
}

/// Rows on one surface, separated by hairlines.
class FolioRowGroup extends StatelessWidget {
  const FolioRowGroup({super.key, required this.children});
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => FolioCard(
    padding: EdgeInsets.zero,
    child: Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        for (var i = 0; i < children.length; i++) ...[
          if (i > 0) const Divider(height: 1, indent: 16),
          children[i],
        ],
      ],
    ),
  );
}

/// A short explanation with up to two actions, for screens with no content.
class FolioEmptyState extends StatelessWidget {
  const FolioEmptyState({
    super.key,
    required this.title,
    required this.detail,
    this.actions = const [],
  });
  final String title, detail;
  final List<Widget> actions;

  @override
  Widget build(BuildContext context) => FolioCard(
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(title, style: Theme.of(context).textTheme.titleMedium),
        const SizedBox(height: 4),
        Text(detail, style: Theme.of(context).textTheme.bodySmall),
        if (actions.isNotEmpty) ...[
          const SizedBox(height: 16),
          Wrap(spacing: 8, runSpacing: 8, children: actions),
        ],
      ],
    ),
  );
}

/// A thin progress bar: Living Sage fill on a recessed track with a hairline.
class FolioProgressBar extends StatelessWidget {
  const FolioProgressBar({super.key, required this.value});
  final double value;

  @override
  Widget build(BuildContext context) => Semantics(
    value: '${(value * 100).round()}%',
    child: Container(
      height: 8,
      decoration: BoxDecoration(
        color: AppColors.subtle,
        borderRadius: BorderRadius.circular(4),
        border: Border.all(color: AppColors.line),
      ),
      clipBehavior: Clip.antiAlias,
      alignment: Alignment.centerLeft,
      child: FractionallySizedBox(
        widthFactor: value.clamp(0, 1).toDouble(),
        child: const ColoredBox(color: AppColors.sage, child: SizedBox.expand()),
      ),
    ),
  );
}

/// A small spaced-out uppercase label in the data monospace.
class FolioEyebrow extends StatelessWidget {
  const FolioEyebrow(this.text, {super.key, this.color = AppColors.muted});
  final String text;
  final Color color;

  @override
  Widget build(BuildContext context) => Text(
    text.toUpperCase(),
    style: AppTheme.mono(size: 11, color: color, letterSpacing: 1.1),
  );
}
