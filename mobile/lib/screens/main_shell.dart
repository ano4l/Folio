import 'dart:ui';

import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import '../models/document.dart';
import '../services/app_state.dart';
import '../theme/app_theme.dart';
import '../widgets/folio_logo.dart';
import '../widgets/folio_motion.dart';
import '../widgets/document_upload_activity.dart';
import 'capture_sheet.dart';
import 'documents_screen.dart';
import 'me_screen.dart';
import 'review_screen.dart';
import 'study_screen.dart';
import 'today_screen.dart';

/// The signed-in shell: Today, Spaces, Capture, Review and Me. Capture opens
/// a sheet; the other four are pages indexed by [FolioTab].
class MainShell extends StatefulWidget {
  const MainShell({super.key});
  @override
  State<MainShell> createState() => _MainShellState();
}

class _MainShellState extends State<MainShell> {
  int get _index => context.read<AppState>().navigationIndex;

  static const _tabs = [
    _Tab('Today', Icons.today_outlined, Icons.today),
    _Tab(
      'Courses',
      Icons.collections_bookmark_outlined,
      Icons.collections_bookmark,
    ),
    _Tab('Review', Icons.style_outlined, Icons.style),
    _Tab('Me', Icons.person_outline, Icons.person),
  ];

  static const _screens = <Widget>[
    TodayScreen(),
    SpacesScreen(),
    ReviewScreen(),
    MeScreen(),
  ];

  void _select(int index) {
    if (_index == index) return;
    HapticFeedback.selectionClick();
    context.read<AppState>().navigate(index);
  }

  void _capture() {
    HapticFeedback.selectionClick();
    showCaptureSheet(context);
  }

  @override
  Widget build(BuildContext context) {
    context.select<AppState, (int, String?)>(
      (s) => (s.navigationIndex, s.user?.id),
    );
    final state = context.read<AppState>();
    final media = MediaQuery.of(context);
    final expanded = media.size.width >= 760;
    final hinge =
        media.displayFeatures
            .where(
              (feature) =>
                  feature.type == DisplayFeatureType.hinge &&
                  feature.bounds.width > 0,
            )
            .firstOrNull;

    return Scaffold(
      // Reserve the dock's measured height, including safe area and text scale,
      // so tab content never sits underneath its buttons.
      extendBody: false,
      body: SafeArea(
        bottom: false,
        child: Row(
          children: [
            if (expanded)
              _SideRail(
                index: _index,
                onSelect: _select,
                onCapture: _capture,
                email: state.user?.email ?? '',
              ),
            if (hinge != null) SizedBox(width: hinge.bounds.width),
            Expanded(
              child: Column(
                children: [
                  _TopBar(title: _tabs[_index].label),
                  Expanded(
                    child: Center(
                      child: ConstrainedBox(
                        constraints: const BoxConstraints(maxWidth: 760),
                        child: FolioTabStack(index: _index, children: _screens),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
      // Keep the dock mounted while the keyboard is open. The keyboard covers
      // it, which avoids the dock popping out and the body re-laying out on
      // every focus change.
      bottomNavigationBar:
          expanded
              ? null
              : _BottomDock(
                index: _index,
                onSelect: _select,
                onCapture: _capture,
              ),
    );
  }

  AppState? _state;
  Route<void>? _detailRoute;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final state = context.read<AppState>();
    if (identical(_state, state)) return;
    _state?.removeListener(_syncDocumentRoute);
    _state = state;
    state.addListener(_syncDocumentRoute);
    WidgetsBinding.instance.addPostFrameCallback((_) => _syncDocumentRoute());
  }

  @override
  void dispose() {
    _state?.removeListener(_syncDocumentRoute);
    super.dispose();
  }

  /// Opening a document pushes a full page with a native transition, on top of
  /// whichever tab or page asked for it.
  void _syncDocumentRoute() {
    if (!mounted) return;
    final doc = _state?.selectedDoc;
    final route = _detailRoute;
    if (doc != null && route == null) {
      final pushed = CupertinoPageRoute<void>(
        builder: (_) => const _DocumentDetailRoute(),
      );
      _detailRoute = pushed;
      Navigator.of(context).push(pushed).whenComplete(() {
        if (identical(_detailRoute, pushed)) _detailRoute = null;
        final state = _state;
        if (mounted && state != null && state.selectedDoc != null) {
          state.selectDoc(null);
        }
      });
    } else if (doc == null && route != null) {
      _detailRoute = null;
      final navigator = Navigator.of(context);
      if (route.isCurrent) {
        navigator.pop();
      } else if (route.isActive) {
        navigator.removeRoute(route);
      }
    }
  }
}

class _DocumentDetailRoute extends StatelessWidget {
  const _DocumentDetailRoute();

  @override
  Widget build(BuildContext context) {
    final doc = context.select<AppState, Document?>((s) => s.selectedDoc);
    if (doc == null) return const Scaffold();
    return DocumentDetailView(key: ValueKey(doc.id), doc: doc);
  }
}

class _TopBar extends StatelessWidget {
  final String title;
  const _TopBar({required this.title});

  @override
  Widget build(BuildContext context) => ConstrainedBox(
    constraints: const BoxConstraints(minHeight: 56),
    child: Padding(
      padding: const EdgeInsets.only(left: 16, right: 4),
      child: Row(
        children: [
          Expanded(
            child: Semantics(
              header: true,
              child: Text(
                title,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: Theme.of(context).textTheme.headlineMedium,
              ),
            ),
          ),
          const DocumentUploadButton(),
        ],
      ),
    ),
  );
}

class _BottomDock extends StatelessWidget {
  final int index;
  final ValueChanged<int> onSelect;
  final VoidCallback onCapture;
  const _BottomDock({
    required this.index,
    required this.onSelect,
    required this.onCapture,
  });

  @override
  Widget build(BuildContext context) {
    Widget tab(int tabIndex) => Expanded(
      child: _DockItem(
        tab: _MainShellState._tabs[tabIndex],
        selected: index == tabIndex,
        onTap: () => onSelect(tabIndex),
      ),
    );
    return DecoratedBox(
      decoration: const BoxDecoration(color: AppColors.acacia),
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 4),
          child: Row(
            children: [
              tab(FolioTab.today),
              tab(FolioTab.spaces),
              Expanded(child: _CaptureDockItem(onTap: onCapture)),
              tab(FolioTab.review),
              tab(FolioTab.me),
            ],
          ),
        ),
      ),
    );
  }
}

/// Icon over label, sized so every dock entry shares one baseline. The label
/// shrinks instead of wrapping at large text sizes.
/// Unselected dock icons and labels: Archive at reduced strength on Acacia.
const _dockQuiet = Color(0xFFB4B9AE);

class _DockEntry extends StatelessWidget {
  const _DockEntry({
    required this.label,
    required this.color,
    required this.weight,
    required this.icon,
    required this.onTap,
    this.selected,
  });
  final String label;
  final Color color;
  final FontWeight weight;
  final Widget icon;
  final VoidCallback onTap;
  final bool? selected;

  @override
  Widget build(BuildContext context) => Semantics(
    selected: selected,
    button: true,
    label: label,
    onTap: onTap,
    excludeSemantics: true,
    child: InkWell(
      borderRadius: AppRadius.controlAll,
      onTap: onTap,
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: 52),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            SizedBox(height: 28, child: Center(child: icon)),
            const SizedBox(height: 2),
            FittedBox(
              fit: BoxFit.scaleDown,
              child: Text(
                label,
                maxLines: 1,
                style: TextStyle(
                  fontSize: 12,
                  height: 1.2,
                  fontWeight: weight,
                  color: color,
                ),
              ),
            ),
          ],
        ),
      ),
    ),
  );
}

class _DockItem extends StatelessWidget {
  final _Tab tab;
  final bool selected;
  final VoidCallback onTap;
  const _DockItem({
    required this.tab,
    required this.selected,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final color = selected ? AppColors.sage : _dockQuiet;
    return _DockEntry(
      label: tab.label,
      color: color,
      weight: selected ? FontWeight.w600 : FontWeight.w500,
      selected: selected,
      onTap: onTap,
      icon: Icon(selected ? tab.activeIcon : tab.icon, size: 22, color: color),
    );
  }
}

/// The centre dock entry. It is the app's primary action, so it carries the
/// accent fill; it opens the capture sheet instead of selecting a page.
class _CaptureDockItem extends StatelessWidget {
  final VoidCallback onTap;
  const _CaptureDockItem({required this.onTap});

  @override
  Widget build(BuildContext context) => _DockEntry(
    label: 'Capture',
    color: AppColors.archive,
    weight: FontWeight.w600,
    onTap: onTap,
    icon: const DecoratedBox(
      decoration: BoxDecoration(
        color: AppColors.sage,
        borderRadius: AppRadius.controlAll,
      ),
      child: SizedBox(
        width: 44,
        height: 28,
        child: Icon(Icons.add, size: 20, color: AppColors.acacia),
      ),
    ),
  );
}

class _SideRail extends StatelessWidget {
  final int index;
  final ValueChanged<int> onSelect;
  final VoidCallback onCapture;
  final String email;
  const _SideRail({
    required this.index,
    required this.onSelect,
    required this.onCapture,
    required this.email,
  });

  @override
  Widget build(BuildContext context) => Container(
    width: 232,
    padding: const EdgeInsets.fromLTRB(12, 16, 12, 16),
    decoration: const BoxDecoration(color: AppColors.acacia),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Padding(
          padding: EdgeInsets.only(left: 4),
          child: Align(
            alignment: Alignment.centerLeft,
            child: FolioLogo(size: 32, color: AppColors.archive),
          ),
        ),
        const SizedBox(height: 20),
        FilledButton.icon(
          style: FilledButton.styleFrom(
            backgroundColor: AppColors.sage,
            foregroundColor: AppColors.acacia,
          ),
          onPressed: onCapture,
          icon: const Icon(Icons.add, size: 20),
          label: const Text('Capture'),
        ),
        const SizedBox(height: 12),
        for (var i = 0; i < _MainShellState._tabs.length; i++)
          Padding(
            padding: const EdgeInsets.only(bottom: 2),
            child: ListTile(
              minTileHeight: 44,
              contentPadding: const EdgeInsets.symmetric(horizontal: 12),
              shape: const RoundedRectangleBorder(
                borderRadius: AppRadius.controlAll,
              ),
              selected: i == index,
              selectedTileColor: const Color(0x26C2D4B5),
              leading: Icon(
                i == index
                    ? _MainShellState._tabs[i].activeIcon
                    : _MainShellState._tabs[i].icon,
                color: i == index ? AppColors.sage : _dockQuiet,
                size: 20,
              ),
              title: Text(
                _MainShellState._tabs[i].label,
                style: TextStyle(
                  fontSize: 15,
                  fontWeight: i == index ? FontWeight.w600 : FontWeight.w500,
                  color: i == index ? AppColors.archive : _dockQuiet,
                ),
              ),
              onTap: () => onSelect(i),
            ),
          ),
        const Spacer(),
        Padding(
          padding: const EdgeInsets.only(left: 4),
          child: Text(
            email,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(fontSize: 12, color: _dockQuiet),
          ),
        ),
      ],
    ),
  );
}

class _Tab {
  final String label;
  final IconData icon;
  final IconData activeIcon;
  const _Tab(this.label, this.icon, this.activeIcon);
}
