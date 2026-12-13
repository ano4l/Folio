import 'package:flutter/foundation.dart';

import '../models/document.dart';
import '../models/study.dart';
import 'api_service.dart';
import 'app_state.dart';
import 'learning.dart';

enum SessionPhase { cards, loading, questions, summary }

typedef QuestionLoader =
    Future<List<StudyQuestion>> Function(Document source, String topic);

/// One short study session on a course: the cards that are due, then a few
/// multiple-choice questions on the course's weakest topic, then a summary.
/// Every answer is saved as an `attempt` and the finished session as a
/// `session`, both shared with the web app.
class StudySessionFlow extends ChangeNotifier {
  StudySessionFlow({
    required this.state,
    required this.spaceId,
    this.maxCards = 10,
    this.questionCount = 5,
    this.includeQuestions = true,
    DateTime Function()? clock,
    QuestionLoader? loadQuestions,
  }) : _clock = clock ?? DateTime.now,
       _load = loadQuestions {
    startedAt = _clock();
    topic = state.topicFor(spaceId);
    cardIds = [
      for (final c in state.dueCardsFor(spaceId, startedAt).take(maxCards))
        c.id,
    ];
    phase = cardIds.isEmpty ? SessionPhase.loading : SessionPhase.cards;
    if (cardIds.isEmpty) _startQuestions();
  }

  final AppState state;
  final String spaceId;
  final int maxCards, questionCount;
  final bool includeQuestions;
  final DateTime Function() _clock;
  final QuestionLoader? _load;

  late final DateTime startedAt;
  late final CourseConcept topic;
  late final List<String> cardIds;
  SessionPhase phase = SessionPhase.cards;

  int cardIndex = 0;
  bool revealed = false;
  final Map<CardRating, int> ratings = {
    for (final r in CardRating.values) r: 0,
  };

  List<StudyQuestion> questions = const [];
  int questionIndex = 0;
  int? selected;
  int answered = 0, correct = 0;

  /// Why no questions were asked, in plain words. Null when they were.
  String? questionNote;
  bool _finished = false;

  int get cardsReviewed => ratings.values.fold(0, (a, b) => a + b);

  StudyCard? get currentCard {
    if (phase != SessionPhase.cards || cardIndex >= cardIds.length) return null;
    return state.studyCards
        .where((c) => c.id == cardIds[cardIndex])
        .firstOrNull;
  }

  StudyQuestion? get currentQuestion =>
      phase == SessionPhase.questions && questionIndex < questions.length
          ? questions[questionIndex]
          : null;

  void reveal() {
    if (phase != SessionPhase.cards || revealed) return;
    revealed = true;
    notifyListeners();
  }

  void rate(CardRating rating) {
    final card = currentCard;
    if (card == null || !revealed) return;
    state.rateStudyCard(card.id, rating, now: _clock());
    ratings[rating] = ratings[rating]! + 1;
    revealed = false;
    cardIndex++;
    if (cardIndex >= cardIds.length) {
      _startQuestions();
    } else {
      notifyListeners();
    }
  }

  /// Moves on to the questions, or to the summary when there is nothing to
  /// ask or the questions are off.
  void _startQuestions() {
    if (!includeQuestions) {
      return _finish();
    }
    final source = state.questionSource(spaceId, topic);
    if (source == null) {
      questionNote =
          'No ready source in this course to ask questions from. Add one and try again.';
      return _finish();
    }
    phase = SessionPhase.loading;
    notifyListeners();
    _fetch(source);
  }

  Future<void> _fetch(Document source) async {
    try {
      final loader =
          _load ??
          (Document doc, String topic) async =>
              (await state.api.generateQuiz(
                doc.id,
                count: questionCount,
                focus: topic,
              )).questions;
      final all = await loader(source, topic.name);
      questions = all.take(questionCount).toList();
      if (questions.isEmpty) {
        questionNote = 'Folio could not make questions from this source.';
        return _finish();
      }
      phase = SessionPhase.questions;
      notifyListeners();
    } catch (error) {
      questionNote =
          error is ApiException
              ? error.message
              : 'The questions could not be loaded. Check your connection and try again.';
      _finish();
    }
  }

  void choose(int index) {
    final question = currentQuestion;
    if (question == null || selected != null) return;
    selected = index;
    answered++;
    final right = index == question.correctIndex;
    if (right) correct++;
    state.recordAttempt(
      spaceId: spaceId,
      conceptId: topic.id,
      kind: 'choice',
      score: right ? 1 : 0,
      ref: '${question.sourceDocumentId}#$questionIndex',
      at: _clock(),
    );
    notifyListeners();
  }

  void next() {
    if (phase != SessionPhase.questions || selected == null) return;
    selected = null;
    questionIndex++;
    if (questionIndex >= questions.length) {
      _finish();
    } else {
      notifyListeners();
    }
  }

  /// Ends the session early with what has been done so far.
  void finishNow() {
    if (phase == SessionPhase.summary) return;
    _finish();
  }

  int get minutes {
    final seconds = _clock().difference(startedAt).inSeconds;
    return seconds <= 0 ? 1 : (seconds / 60).ceil();
  }

  bool _disposed = false;

  @override
  void notifyListeners() {
    if (!_disposed) super.notifyListeners();
  }

  /// Leaving part-way keeps what was done: the answers are already saved, and
  /// the session is recorded with the counts so far.
  @override
  void dispose() {
    _disposed = true;
    if (!_finished && cardsReviewed + answered > 0) {
      _finished = true;
      Future.microtask(_record);
    }
    super.dispose();
  }

  void _record() => state.recordStudySession(
    spaceId: spaceId,
    minutes: minutes,
    cards: cardsReviewed,
    questions: answered,
    correct: correct,
    conceptId: answered > 0 ? topic.id : null,
    at: _clock(),
  );

  void _finish() {
    if (_finished) return;
    _finished = true;
    phase = SessionPhase.summary;
    _record();
    notifyListeners();
  }
}
