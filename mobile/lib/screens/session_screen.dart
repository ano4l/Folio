import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/study.dart';
import '../services/app_state.dart';
import '../services/study_session.dart';
import '../theme/app_theme.dart';
import '../widgets/folio_ui.dart';

/// A short study session on one course: due cards, then five questions on its
/// weakest topic, then a summary of what was done.
class StudySessionScreen extends StatefulWidget {
  const StudySessionScreen({
    super.key,
    required this.spaceId,
    this.includeQuestions = true,
    this.flow,
  });
  final String spaceId;
  final bool includeQuestions;

  /// Supplied by tests; the screen builds its own otherwise.
  final StudySessionFlow? flow;

  @override
  State<StudySessionScreen> createState() => _StudySessionScreenState();
}

class _StudySessionScreenState extends State<StudySessionScreen> {
  late final StudySessionFlow _flow;

  @override
  void initState() {
    super.initState();
    _flow =
        widget.flow ??
        StudySessionFlow(
          state: context.read<AppState>(),
          spaceId: widget.spaceId,
          includeQuestions: widget.includeQuestions,
        );
  }

  @override
  void dispose() {
    _flow.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final state = context.read<AppState>();
    final course =
        state.studySpaces.where((s) => s.id == widget.spaceId).firstOrNull;
    return Scaffold(
      backgroundColor: AppColors.paper,
      appBar: AppBar(title: Text(course?.name ?? 'Study session')),
      body: SafeArea(
        child: ListenableBuilder(
          listenable: _flow,
          builder:
              (context, _) => ListView(
                padding: const EdgeInsets.all(16),
                children: switch (_flow.phase) {
                  SessionPhase.cards => _cards(context),
                  SessionPhase.loading => _loading(context),
                  SessionPhase.questions => _questions(context),
                  SessionPhase.summary => _summary(context),
                },
              ),
        ),
      ),
    );
  }

  List<Widget> _cards(BuildContext context) {
    final card = _flow.currentCard;
    if (card == null) return const [];
    final total = _flow.cardIds.length;
    return [
      FolioEyebrow('Card ${_flow.cardIndex + 1} of $total'),
      const SizedBox(height: 8),
      FolioProgressBar(value: _flow.cardIndex / total),
      const SizedBox(height: 16),
      FolioCard(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(card.front, style: Theme.of(context).textTheme.titleLarge),
            const SizedBox(height: 16),
            if (_flow.revealed) ...[
              const Divider(),
              const SizedBox(height: 16),
              SelectableText(card.back),
              if (card.sourceExcerpt.isNotEmpty) ...[
                const SizedBox(height: 12),
                Text(
                  '“${card.sourceExcerpt}” · ${card.documentTitle}',
                  style: Theme.of(context).textTheme.bodySmall,
                ),
              ],
            ] else
              const Text(
                'Try explaining the answer out loud before revealing it.',
              ),
          ],
        ),
      ),
      const SizedBox(height: 16),
      if (!_flow.revealed)
        FilledButton(
          onPressed: _flow.reveal,
          child: const Text('Reveal answer'),
        )
      else
        GridView.count(
          crossAxisCount: 2,
          shrinkWrap: true,
          physics: const NeverScrollableScrollPhysics(),
          mainAxisSpacing: 8,
          crossAxisSpacing: 8,
          childAspectRatio: 3.4,
          children: [
            for (final rating in CardRating.values)
              rating == CardRating.good
                  ? FilledButton(
                    onPressed: () => _flow.rate(rating),
                    child: Text(rating.label),
                  )
                  : OutlinedButton(
                    onPressed: () => _flow.rate(rating),
                    child: Text(rating.label),
                  ),
          ],
        ),
      const SizedBox(height: 16),
      TextButton(onPressed: _flow.finishNow, child: const Text('End session')),
    ];
  }

  List<Widget> _loading(BuildContext context) => [
    FolioEyebrow('Questions · ${_flow.topic.name}'),
    const SizedBox(height: 16),
    const LinearProgressIndicator(minHeight: 2),
    const SizedBox(height: 16),
    Text(
      'Preparing ${_flow.questionCount} questions on ${_flow.topic.name} from your sources.',
    ),
    const SizedBox(height: 16),
    TextButton(
      onPressed: _flow.finishNow,
      child: const Text('Skip the questions'),
    ),
  ];

  List<Widget> _questions(BuildContext context) {
    final question = _flow.currentQuestion;
    if (question == null) return const [];
    final theme = Theme.of(context);
    final chosen = _flow.selected;
    final total = _flow.questions.length;
    final last = _flow.questionIndex + 1 >= total;
    return [
      FolioEyebrow(
        'Question ${_flow.questionIndex + 1} of $total · ${_flow.topic.name}',
      ),
      const SizedBox(height: 8),
      FolioProgressBar(value: _flow.questionIndex / total),
      const SizedBox(height: 16),
      Text(question.prompt, style: theme.textTheme.titleLarge),
      const SizedBox(height: 12),
      for (var i = 0; i < question.options.length; i++)
        Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: _OptionTile(
            label: String.fromCharCode(65 + i),
            text: question.options[i],
            state:
                chosen == null
                    ? _OptionState.open
                    : i == question.correctIndex
                    ? _OptionState.correct
                    : i == chosen
                    ? _OptionState.wrong
                    : _OptionState.dimmed,
            onTap: chosen == null ? () => _flow.choose(i) : null,
          ),
        ),
      if (chosen != null) ...[
        const SizedBox(height: 4),
        Text(
          chosen == question.correctIndex ? 'Correct.' : 'Not quite.',
          style: theme.textTheme.titleMedium,
        ),
        const SizedBox(height: 4),
        Text(question.explanation),
        const SizedBox(height: 4),
        Text(
          [
            question.sourceTitle,
            if (question.sourcePage != null) 'page ${question.sourcePage}',
          ].join(' · '),
          style: theme.textTheme.bodySmall,
        ),
        const SizedBox(height: 16),
        FilledButton(
          onPressed: _flow.next,
          child: Text(last ? 'See summary' : 'Next question'),
        ),
      ],
    ];
  }

  List<Widget> _summary(BuildContext context) {
    final theme = Theme.of(context);
    final f = _flow;
    final nothing = f.cardsReviewed + f.answered == 0;
    return [
      Text('Session summary', style: theme.textTheme.headlineMedium),
      const SizedBox(height: 12),
      FolioRowGroup(
        children: [
          FolioRow(
            title:
                f.cardsReviewed == 0
                    ? 'No cards reviewed'
                    : '${countLabel(f.cardsReviewed, 'card')} reviewed',
            subtitle:
                f.cardsReviewed == 0
                    ? (f.cardIds.isEmpty ? 'None were due.' : null)
                    : [
                      for (final r in CardRating.values)
                        '${r.label} ${f.ratings[r]}',
                    ].join(' · '),
          ),
          FolioRow(
            title:
                f.answered == 0
                    ? 'No questions answered'
                    : '${f.correct} of ${f.answered} correct on ${f.topic.name}',
            subtitle: f.answered == 0 ? f.questionNote : null,
          ),
          if (!nothing)
            FolioRow(title: 'About ${countLabel(f.minutes, 'minute')}'),
        ],
      ),
      if (f.answered > 0) ...[
        const SizedBox(height: 12),
        Text(
          'A few questions are a small sample. They show what to revisit, not what you have mastered.',
          style: theme.textTheme.bodySmall,
        ),
      ],
      const SizedBox(height: 24),
      FilledButton(
        onPressed: () => Navigator.of(context).maybePop(),
        child: const Text('Done'),
      ),
    ];
  }
}

enum _OptionState { open, correct, wrong, dimmed }

class _OptionTile extends StatelessWidget {
  const _OptionTile({
    required this.label,
    required this.text,
    required this.state,
    required this.onTap,
  });
  final String label, text;
  final _OptionState state;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final (fill, border) = switch (state) {
      _OptionState.correct => (AppColors.successLight, AppColors.success),
      _OptionState.wrong => (AppColors.dangerLight, AppColors.danger),
      _ => (AppColors.card, AppColors.line),
    };
    return Semantics(
      button: true,
      enabled: onTap != null,
      child: Material(
        color: fill,
        shape: RoundedRectangleBorder(
          borderRadius: AppRadius.cardAll,
          side: BorderSide(color: border),
        ),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: ConstrainedBox(
            constraints: const BoxConstraints(minHeight: 52),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
              child: Row(
                children: [
                  Text(label, style: AppTheme.mono(size: 13)),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Text(
                      text,
                      style: TextStyle(
                        color:
                            state == _OptionState.dimmed
                                ? AppColors.muted
                                : AppColors.ink,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// The first item on Today and Review when there is something to study: a
/// Deep Acacia card that opens today's session for the most due course.
class StartSessionCard extends StatelessWidget {
  const StartSessionCard({super.key});

  @override
  Widget build(BuildContext context) {
    final state = context.read<AppState>();
    final plan = state.todaysSession(DateTime.now());
    if (plan == null) return const SizedBox.shrink();
    final parts = [
      plan.due == 0 ? 'No cards due' : '${countLabel(plan.due, 'card')} due',
      if (plan.source != null) '5 questions on ${plan.topic.name}',
    ];
    return Semantics(
      button: true,
      label: "Start today's session",
      child: Material(
        color: AppColors.acacia,
        borderRadius: AppRadius.cardAll,
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap:
              () => Navigator.of(context).push(
                MaterialPageRoute<void>(
                  builder: (_) => StudySessionScreen(spaceId: plan.space.id),
                ),
              ),
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const FolioEyebrow(
                        "Today's session",
                        color: AppColors.sage,
                      ),
                      const SizedBox(height: 6),
                      Text(
                        "Start today's session",
                        style: AppTheme.display(
                          size: 22,
                          color: AppColors.archive,
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        '${plan.space.name} · ${parts.join(', then ')}',
                        style: const TextStyle(
                          fontSize: 13,
                          color: AppColors.sage,
                        ),
                      ),
                    ],
                  ),
                ),
                const Icon(Icons.arrow_forward, color: AppColors.sage),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
