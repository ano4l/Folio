import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../services/app_state.dart';
import '../theme/app_theme.dart';
import '../widgets/folio_ui.dart';
import 'ask_ai_screen.dart';
import 'deadlines_screen.dart';
import 'security_screen.dart';

/// The Me tab: account, sign-in protection, planner, activity and sign out.
class MeScreen extends StatelessWidget {
  const MeScreen({super.key});

  Future<void> _signOut(BuildContext context, AppState state) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder:
          (dialog) => AlertDialog(
            title: const Text('Sign out of Folio?'),
            content: const Text(
              'Your notes, cards and tasks stay saved on this device for when you sign back in.',
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(dialog),
                child: const Text('Cancel'),
              ),
              TextButton(
                onPressed: () => Navigator.pop(dialog, true),
                child: const Text('Sign out'),
              ),
            ],
          ),
    );
    if (confirmed == true) await state.logout();
  }

  @override
  Widget build(BuildContext context) {
    context.select<AppState, List<Object?>>(
      (s) =>
          s.navigationIndex == FolioTab.me
              ? [
                s.user?.displayName,
                s.user?.email,
                s.pendingCount,
                s.auditLogs.length,
              ]
              : const <Object?>[],
    );
    final state = context.read<AppState>();
    final theme = Theme.of(context);
    final name = state.user?.displayName.trim() ?? '';
    final email = state.user?.email ?? '';

    void open(Widget page) => Navigator.of(
      context,
    ).push(MaterialPageRoute<void>(builder: (_) => page));

    return ListView(
      key: const PageStorageKey('me-scroll'),
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
      children: [
        FolioCard(
          child: Row(
            children: [
              CircleAvatar(
                radius: 20,
                backgroundColor: AppColors.subtle,
                child: Text(
                  _initials(name.isEmpty ? 'Student' : name),
                  style: const TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w600,
                    color: AppColors.ink,
                  ),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      name.isEmpty ? 'Student' : name,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: theme.textTheme.titleMedium,
                    ),
                    if (email.isNotEmpty)
                      Text(
                        email,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: theme.textTheme.bodySmall,
                      ),
                  ],
                ),
              ),
            ],
          ),
        ),
        const FolioSectionHeader('Security'),
        const SecuritySettings(),
        const FolioSectionHeader('Workspace'),
        FolioRowGroup(
          children: [
            FolioRow(
              icon: Icons.event_outlined,
              title: 'Deadlines',
              subtitle:
                  state.pendingCount == 0
                      ? 'No open tasks'
                      : countLabel(state.pendingCount, 'open task'),
              onTap: () => open(const DeadlinesPage()),
            ),
            FolioRow(
              icon: Icons.chat_bubble_outline,
              title: 'Ask Folio',
              subtitle: 'Conversations about your documents',
              onTap: () => open(const AskFolioPage()),
            ),
            FolioRow(
              icon: Icons.history,
              title: 'Activity',
              subtitle:
                  state.auditLogs.isEmpty
                      ? 'Nothing recorded yet'
                      : '${countLabel(state.auditLogs.length, 'event')} on this device',
              onTap: () => open(const ActivityScreen()),
            ),
          ],
        ),
        const FolioSectionHeader('Storage'),
        Text(
          'Spaces, notes, revision cards, tasks, quiz progress and conversations are saved securely on this device for your account. Export a copy to keep it elsewhere. AI questions use readable text from the selected source; check the original when details matter.',
          style: theme.textTheme.bodySmall,
        ),
        const SizedBox(height: 24),
        OutlinedButton(
          onPressed: () => _signOut(context, state),
          style: OutlinedButton.styleFrom(foregroundColor: AppColors.danger),
          child: const Text('Sign out'),
        ),
      ],
    );
  }
}

String _initials(String name) =>
    name
        .trim()
        .split(RegExp(r'\s+'))
        .where((part) => part.isNotEmpty)
        .take(2)
        .map((part) => part[0].toUpperCase())
        .join();
