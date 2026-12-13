import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:intl/intl.dart';
import 'package:provider/provider.dart';

import '../models/document.dart';
import '../services/app_state.dart';
import '../theme/app_theme.dart';
import '../widgets/folio_ui.dart';
import 'applications_screen.dart';
import 'ask_ai_screen.dart';
import 'deadlines_screen.dart';
import 'documents_screen.dart';
import 'session_screen.dart';
import 'study_screen.dart';

/// The Today tab: what to review, what is due, and where to pick up again.
class TodayScreen extends StatelessWidget {
  const TodayScreen({super.key});

  /// Deadlines further out than this stay on the Deadlines page.
  static const _deadlineWindowDays = 7;
  static const _maxDeadlines = 5;
  static const _maxRecent = 3;

  @override
  Widget build(BuildContext context) {
    context.select<AppState, List<Object?>>(
      (s) =>
          s.navigationIndex == FolioTab.today
              ? [
                s.documentsLoading,
                ...s.documents,
                ...s.deadlines.map((d) => (d, d.completed)),
                ...s.studySpaces,
                ...s.studyCards,
                ...s.studySessions,
                ...s.applications,
              ]
              : const <Object?>[],
    );
    final state = context.read<AppState>();
    final theme = Theme.of(context);
    final now = DateTime.now();

    final review =
        [
          for (final space in state.studySpaces)
            (
              space: space,
              due:
                  state.cardsForSpace(space.id).where((c) => c.due(now)).length,
            ),
        ].where((entry) => entry.due > 0).toList();
    final upcoming =
        state.deadlines
            .where((d) => !d.completed && d.days <= _deadlineWindowDays)
            .toList()
          ..sort((a, b) => a.days.compareTo(b.days));
    final closing = state.applicationsClosingSoon(now);
    final hasSession = state.todaysSession(now) != null;
    final recent = state.documents.take(_maxRecent).toList();
    final loading = state.documentsLoading && state.documents.isEmpty;
    final firstRun =
        !loading && state.documents.isEmpty && state.studySpaces.isEmpty;

    void open(Widget page) => Navigator.of(
      context,
    ).push(MaterialPageRoute<void>(builder: (_) => page));

    return RefreshIndicator(
      onRefresh: state.refreshDocuments,
      child: ListView(
        key: const PageStorageKey('today-scroll'),
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
        children: [
          Text(
            DateFormat('EEEE d MMMM').format(now),
            style: theme.textTheme.bodySmall,
          ),
          if (loading)
            const Padding(
              padding: EdgeInsets.only(top: 12),
              child: LinearProgressIndicator(minHeight: 2),
            ),
          if (hasSession) ...[
            const SizedBox(height: 12),
            const StartSessionCard(),
          ],
          if (firstRun) ...[
            const SizedBox(height: 12),
            FolioEmptyState(
              title: 'Nothing here yet',
              detail:
                  'Create a course for a course, or upload a document to read, ask about and quiz from.',
              actions: [
                FilledButton(
                  onPressed: () => createStudySpaceFlow(context),
                  child: const Text('Create a course'),
                ),
                OutlinedButton(
                  onPressed: () => showDocumentUploadSheet(context),
                  child: const Text('Upload a document'),
                ),
              ],
            ),
          ] else if (!loading && review.isEmpty && upcoming.isEmpty)
            const Padding(
              padding: EdgeInsets.only(top: 12),
              child: Text(
                'Nothing due. No cards to review and no deadlines this week.',
              ),
            ),
          if (closing.isNotEmpty) ...[
            FolioSectionHeader(
              'Applications closing soon',
              trailing: TextButton(
                onPressed: () => open(const ApplicationsScreen()),
                child: const Text('View all'),
              ),
            ),
            FolioRowGroup(
              children: [
                for (final application in closing.take(3))
                  FolioRow(
                    title:
                        application.role.isEmpty
                            ? application.organisation
                            : '${application.role} · ${application.organisation}',
                    subtitle: closingLabel(application, now),
                    subtitleColor: AppColors.amber,
                    onTap: () => open(const ApplicationsScreen()),
                  ),
              ],
            ),
          ],
          if (review.isNotEmpty) ...[
            const FolioSectionHeader('Review'),
            FolioRowGroup(
              children: [
                for (final entry in review)
                  FolioRow(
                    title: entry.space.name,
                    titleStyle: AppTheme.display(size: 17),
                    subtitle: '${countLabel(entry.due, 'card')} due',
                    semanticLabel: 'Review ${entry.space.name}',
                    onTap:
                        () => open(StudySessionScreen(spaceId: entry.space.id)),
                  ),
              ],
            ),
          ],
          if (upcoming.isNotEmpty) ...[
            FolioSectionHeader(
              'Deadlines',
              trailing: TextButton(
                onPressed: () => open(const DeadlinesPage()),
                child: const Text('View all'),
              ),
            ),
            FolioRowGroup(
              children: [
                for (final task in upcoming.take(_maxDeadlines))
                  FolioRow(
                    title: task.action,
                    subtitle: [_dueLabel(task), if (task.doc.isNotEmpty) task.doc].join(' · '),
                    subtitleColor:
                        task.days < 0 ? AppColors.danger : AppColors.amber,
                    onTap: () => open(const DeadlinesPage()),
                  ),
              ],
            ),
          ],
          if (recent.isNotEmpty) ...[
            const FolioSectionHeader('Continue'),
            FolioRowGroup(
              children: [
                for (final doc in recent)
                  FolioRow(
                    icon: Icons.description_outlined,
                    title: doc.title,
                    subtitle: [
                      if (doc.date.isNotEmpty) doc.date,
                      countLabel(doc.pages, 'page'),
                      doc.status,
                    ].join(' · '),
                    semanticLabel: 'Open ${doc.title}',
                    onTap: () {
                      HapticFeedback.selectionClick();
                      state.openDocument(doc);
                    },
                  ),
              ],
            ),
          ],
          const SizedBox(height: 24),
          FolioRowGroup(
            children: [
              FolioRow(
                icon: Icons.chat_bubble_outline,
                title: 'Ask Folio',
                subtitle: 'Ask a question about your documents',
                onTap: () => open(const AskFolioPage()),
              ),
            ],
          ),
        ],
      ),
    );
  }

  static String _dueLabel(Deadline task) {
    final days = task.days;
    if (days < 0) return 'Overdue by ${countLabel(-days, 'day')}';
    if (days == 0) return 'Due today';
    if (days == 1) return 'Due tomorrow';
    final date = task.dueDate;
    return date == null
        ? 'Due in $days days'
        : 'Due ${DateFormat('EEE d MMM').format(date)}';
  }
}
