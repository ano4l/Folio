import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/document.dart';
import '../models/study.dart';
import '../services/app_state.dart';
import '../theme/app_theme.dart';
import '../widgets/folio_ui.dart';
import 'ask_ai_screen.dart';
import 'session_screen.dart';
import 'study_screen.dart';

/// The Review tab: revision cards due in each space, and a way into a quiz.
class ReviewScreen extends StatelessWidget {
  const ReviewScreen({super.key});

  @override
  Widget build(BuildContext context) {
    context.select<AppState, List<Object?>>(
      (s) =>
          s.navigationIndex == FolioTab.review
              ? [
                ...s.studySpaces,
                ...s.studyCards,
                ...s.documents,
                ...s.studySessions,
              ]
              : const <Object?>[],
    );
    final state = context.read<AppState>();
    final theme = Theme.of(context);
    final now = DateTime.now();

    final decks = [
      for (final space in state.studySpaces)
        (
          space: space,
          total: state.cardsForSpace(space.id).length,
          due: state.cardsForSpace(space.id).where((c) => c.due(now)).length,
        ),
    ]..sort((a, b) => b.due.compareTo(a.due));
    final totalDue = decks.fold<int>(0, (sum, deck) => sum + deck.due);
    final dueSpaces = decks.where((deck) => deck.due > 0).length;
    final quizSources = _quizSources(state);

    return ListView(
      key: const PageStorageKey('review-scroll'),
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
      children: [
        Text(
          totalDue == 0
              ? 'No cards due'
              : '${countLabel(totalDue, 'card')} due in ${countLabel(dueSpaces, 'course')}',
          style: theme.textTheme.bodySmall,
        ),
        if (decks.isEmpty) ...[
          const SizedBox(height: 12),
          FolioEmptyState(
            title: 'No revision cards yet',
            detail:
                'Cards belong to a course. Save quiz questions or notes as cards and they return here when they are due.',
            actions: [
              FilledButton(
                onPressed: () => createStudySpaceFlow(context),
                child: const Text('Create a course'),
              ),
            ],
          ),
        ] else ...[
          const SizedBox(height: 12),
          const StartSessionCard(),
          const FolioSectionHeader('Cards due'),
          FolioRowGroup(
            children: [
              for (final deck in decks)
                FolioRow(
                  title: deck.space.name,
                  titleStyle: AppTheme.display(size: 17),
                  subtitle:
                      deck.total == 0
                          ? 'No cards yet'
                          : deck.due == 0
                          ? 'Up to date · ${deck.total} in deck'
                          : '${countLabel(deck.due, 'card')} due · ${deck.total} in deck',
                  trailing:
                      deck.due == 0
                          ? null
                          : FilledButton(
                            onPressed:
                                () => Navigator.of(context).push(
                                  MaterialPageRoute<void>(
                                    builder:
                                        (_) => StudySessionScreen(
                                          spaceId: deck.space.id,
                                        ),
                                  ),
                                ),
                            child: const Text('Start session'),
                          ),
                ),
            ],
          ),
          const FolioSectionHeader('Quiz'),
          FolioRowGroup(
            children: [
              FolioRow(
                icon: Icons.quiz_outlined,
                title: 'Start a quiz',
                subtitle:
                    quizSources.isEmpty
                        ? 'Add a ready source to a course first'
                        : 'Choose a course and one of its sources',
                onTap:
                    quizSources.isEmpty
                        ? null
                        : () => _startQuiz(context, quizSources),
              ),
            ],
          ),
        ],
      ],
    );
  }

  /// Sources that can be quizzed on: ready documents, grouped by space.
  static List<({StudySpace space, List<Document> documents})> _quizSources(
    AppState state,
  ) =>
      [
        for (final space in state.studySpaces)
          (
            space: space,
            documents:
                state.documents
                    .where(
                      (d) =>
                          space.documentIds.contains(d.id) &&
                          d.status == 'Ready',
                    )
                    .toList(),
          ),
      ].where((entry) => entry.documents.isNotEmpty).toList();

  /// Picks a source, then opens its study chat on the quiz set-up dialog.
  static Future<void> _startQuiz(
    BuildContext context,
    List<({StudySpace space, List<Document> documents})> sources,
  ) async {
    final choice =
        await showModalBottomSheet<({StudySpace space, Document document})>(
          context: context,
          showDragHandle: true,
          isScrollControlled: true,
          useSafeArea: true,
          builder:
              (sheet) => ConstrainedBox(
                constraints: BoxConstraints(
                  maxHeight: MediaQuery.sizeOf(sheet).height * .7,
                ),
                child: ListView(
                  shrinkWrap: true,
                  padding: const EdgeInsets.only(bottom: 16),
                  children: [
                    Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 16),
                      child: Text(
                        'Start a quiz',
                        style: Theme.of(sheet).textTheme.titleLarge,
                      ),
                    ),
                    Padding(
                      padding: const EdgeInsets.fromLTRB(16, 4, 16, 0),
                      child: Text(
                        'Choose the source to be quizzed on.',
                        style: Theme.of(sheet).textTheme.bodySmall,
                      ),
                    ),
                    for (final entry in sources) ...[
                      Padding(
                        padding: const EdgeInsets.fromLTRB(16, 16, 16, 0),
                        child: Text(
                          entry.space.name,
                          style: AppTheme.display(size: 17),
                        ),
                      ),
                      for (final document in entry.documents)
                        ListTile(
                          title: Text(
                            document.title,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                          ),
                          subtitle: Text(countLabel(document.pages, 'page')),
                          onTap:
                              () => Navigator.pop(sheet, (
                                space: entry.space,
                                document: document,
                              )),
                        ),
                    ],
                  ],
                ),
              ),
        );
    if (choice == null || !context.mounted) return;
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder:
            (_) => DocumentChatPage(
              document: choice.document,
              studySpaceId: choice.space.id,
              studyMode: true,
              startQuiz: true,
            ),
      ),
    );
  }
}
