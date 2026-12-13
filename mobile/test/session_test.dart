import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:folio_mobile/screens/session_screen.dart';
import 'package:folio_mobile/theme/app_theme.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:provider/provider.dart';
import 'package:folio_mobile/models/study.dart';
import 'package:folio_mobile/services/api_service.dart';
import 'package:folio_mobile/services/app_state.dart';
import 'package:folio_mobile/services/learning.dart';
import 'package:folio_mobile/services/study_session.dart';
import 'package:folio_mobile/services/sync_mapping.dart';

import 'reliability_test.dart' as fixtures;
import 'sync_test.dart' as sync;

StudyQuestion question(int n, {int correct = 1}) => StudyQuestion(
  prompt: 'Question $n?',
  options: const ['A', 'B', 'C', 'D'],
  correctIndex: correct,
  explanation: 'Because.',
  sourceDocumentId: fixtures.doc.id,
  sourceTitle: 'Bursary',
  sourceExcerpt: 'Excerpt',
);

/// A course with two due cards, synced down from the web with concepts.
Future<(AppState, String)> setUp({bool withDocument = true}) async {
  final server =
      sync.FakeTransport()
        ..put('space', 's1', {
          'id': 's1',
          'name': 'Databases',
          'documentIds': withDocument ? [fixtures.doc.id] : <String>[],
          'createdAt': 'x',
          'concepts': [
            {'id': 'joins', 'name': 'Joins', 'prereqs': []},
            {'id': 'normal-forms', 'name': 'Normal forms', 'prereqs': []},
          ],
        })
        ..put('card', 'c1', {
          ...sync.webCard,
          'dueAt': '2020-01-01T00:00:00.000Z',
          'conceptId': 'joins',
        })
        ..put('card', 'c2', {
          ...sync.webCard,
          'id': 'c2',
          'front': 'Second',
          'dueAt': '2020-01-02T00:00:00.000Z',
          'stability': 3.0,
        });
  final state =
      fixtures.stateFor(fixtures.FakeApi(), fixtures.MemoryStore())
        ..syncEnabled = true
        ..syncTransport = server;
  await state.startSync();
  return (state, 's1');
}

void main() {
  test('concept slugs match the web app', () {
    expect(conceptSlug('Primary Keys & Joins'), 'primary-keys-joins');
    expect(conceptSlug('  Café  Society '), 'cafe-society');
    expect(conceptSlug('!!!'), startsWith('c-'));
    expect(conceptSlug('a' * 100).length, 80);
  });

  test('a session records every answer and the session itself', () async {
    final (state, spaceId) = await setUp();
    var now = DateTime.utc(2026, 12, 14, 9);
    final flow = StudySessionFlow(
      state: state,
      spaceId: spaceId,
      clock: () => now,
      loadQuestions: (source, topic) async {
        expect(topic, 'Joins');
        return [for (var i = 0; i < 5; i++) question(i)];
      },
    );
    expect(flow.phase, SessionPhase.cards);
    expect(flow.cardIds, ['c1', 'c2']);
    expect(flow.topic.name, 'Joins');

    flow.reveal();
    flow.rate(CardRating.again);
    flow.reveal();
    now = now.add(const Duration(minutes: 2));
    flow.rate(CardRating.easy);
    await Future<void>.delayed(Duration.zero);
    expect(flow.phase, SessionPhase.questions);

    for (var i = 0; i < 5; i++) {
      flow.choose(i < 4 ? 1 : 0); // four right, one wrong
      flow.next();
    }
    expect(flow.phase, SessionPhase.summary);

    final cardAttempts =
        state.studyAttempts.where((a) => a['kind'] == 'card').toList();
    expect(cardAttempts.map((a) => a['score']), [0, 1]);
    expect(cardAttempts.first['conceptId'], 'joins');
    final choices =
        state.studyAttempts.where((a) => a['kind'] == 'choice').toList();
    expect(choices.length, 5);
    expect(choices.map((a) => a['score']), [1, 1, 1, 1, 0]);
    expect(choices.every((a) => a['conceptId'] == 'joins'), isTrue);
    expect(
      choices.every(
        (a) => a['spaceId'] == 's1' && a['id'] is String && a['at'] is String,
      ),
      isTrue,
    );

    final session = state.studySessions.single;
    expect(session['spaceId'], 's1');
    expect(session['cards'], 2);
    expect(session['questions'], 5);
    expect(session['correct'], 4);
    expect(session['conceptId'], 'joins');
    expect(session['minutes'], 2);

    // Attempts and the session sync as records.
    final entities = snapshotEntities(
      SyncSnapshot(
        attempts: state.studyAttempts,
        sessions: state.studySessions,
      ),
    );
    expect(entities.keys.where((k) => k.startsWith('attempt:')).length, 7);
    expect(entities.keys.where((k) => k.startsWith('session:')).length, 1);
    state.dispose();
  });

  test('rating a card from the web keeps its memory state', () async {
    final (state, _) = await setUp();
    state.rateStudyCard('c2', CardRating.good, now: DateTime.utc(2026, 12, 14));
    await state.syncNow();
    final server = state.syncTransport! as sync.FakeTransport;
    final data = server.server['card:c2']!.data!;
    expect(data['stability'], 3.0);
    expect(data['difficulty'], 4.5);
    expect(data['reviews'], 3);
    expect(data['lastReviewAt'], '2026-12-14T00:00:00.000Z');
    expect(
      server.server.containsKey('attempt:${state.studyAttempts.single['id']}'),
      isTrue,
    );
    state.dispose();
  });

  test('the weakest topic is the one answered worst', () async {
    final (state, spaceId) = await setUp();
    expect(state.topicFor(spaceId).name, 'Joins'); // nothing tried yet: first
    state.recordAttempt(
      spaceId: spaceId,
      conceptId: 'joins',
      kind: 'choice',
      score: 1,
    );
    state.recordAttempt(
      spaceId: spaceId,
      conceptId: 'normal-forms',
      kind: 'choice',
      score: 0,
    );
    expect(state.topicFor(spaceId).id, 'normal-forms');
    state.dispose();
  });

  test('questions that cannot load still save the cards done', () async {
    final (state, spaceId) = await setUp();
    final flow = StudySessionFlow(
      state: state,
      spaceId: spaceId,
      loadQuestions: (_, _) async => throw const ApiException('No network.'),
    );
    flow.reveal();
    flow.rate(CardRating.good);
    flow.reveal();
    flow.rate(CardRating.hard);
    await Future<void>.delayed(Duration.zero);
    expect(flow.phase, SessionPhase.summary);
    expect(flow.questionNote, 'No network.');
    expect(state.studySessions.single['cards'], 2);
    expect(state.studySessions.single['questions'], 0);
    expect(state.studySessions.single.containsKey('conceptId'), isFalse);
    state.dispose();
  });

  test('a course with no ready source says so and asks nothing', () async {
    final (state, spaceId) = await setUp(withDocument: false);
    final flow = StudySessionFlow(state: state, spaceId: spaceId);
    flow.reveal();
    flow.rate(CardRating.good);
    flow.reveal();
    flow.rate(CardRating.good);
    expect(flow.phase, SessionPhase.summary);
    expect(flow.questionNote, contains('No ready source'));
    expect(state.studyAttempts.where((a) => a['kind'] == 'choice'), isEmpty);
    state.dispose();
  });

  test('today suggests the course with the most due cards', () async {
    final (state, spaceId) = await setUp();
    final plan = state.todaysSession(DateTime.utc(2026, 12, 14))!;
    expect(plan.space.id, spaceId);
    expect(plan.due, 2);
    expect(plan.topic.name, 'Joins');
    // Done today and nothing due: nothing to offer.
    for (final id in ['c1', 'c2']) {
      state.rateStudyCard(id, CardRating.easy, now: DateTime.now());
    }
    state.recordStudySession(
      spaceId: spaceId,
      minutes: 3,
      cards: 2,
      questions: 0,
      correct: 0,
    );
    expect(state.todaysSession(DateTime.now()), isNull);
    state.dispose();
  });

  testWidgets('the session screen offers four ratings, then the questions', (
    tester,
  ) async {
    GoogleFonts.config.allowRuntimeFetching = false;
    final (state, spaceId) = await setUp();
    final flow = StudySessionFlow(
      state: state,
      spaceId: spaceId,
      loadQuestions: (_, _) async => [question(1), question(2)],
    );
    await tester.pumpWidget(
      ChangeNotifierProvider.value(
        value: state,
        child: MaterialApp(
          theme: AppTheme.light,
          home: StudySessionScreen(spaceId: spaceId, flow: flow),
        ),
      ),
    );
    expect(find.text('Reveal answer'), findsOneWidget);
    await tester.tap(find.text('Reveal answer'));
    await tester.pump();
    for (final label in ['Again', 'Hard', 'Good', 'Easy']) {
      expect(find.text(label), findsOneWidget);
    }
    await tester.tap(find.text('Good'));
    await tester.pump();
    await tester.tap(find.text('Reveal answer'));
    await tester.pump();
    await tester.tap(find.text('Easy'));
    await tester.pumpAndSettle();
    expect(find.text('Question 1?'), findsOneWidget);
    await tester.tap(find.text('B').last);
    await tester.pump();
    expect(find.text('Correct.'), findsOneWidget);
    await tester.tap(find.text('Next question'));
    await tester.pump();
    await tester.tap(find.text('C').last);
    await tester.pump();
    expect(find.text('Not quite.'), findsOneWidget);
    await tester.tap(find.text('See summary'));
    await tester.pumpAndSettle();
    expect(find.text('Session summary'), findsOneWidget);
    expect(find.text('2 cards reviewed'), findsOneWidget);
    expect(find.text('1 of 2 correct on Joins'), findsOneWidget);
    expect(tester.takeException(), isNull);
    await tester.pumpWidget(const SizedBox());
    state.dispose();
  });
}
