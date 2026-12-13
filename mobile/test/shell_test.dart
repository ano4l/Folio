import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:provider/provider.dart';
import 'package:folio_mobile/models/document.dart';
import 'package:folio_mobile/screens/main_shell.dart';
import 'package:folio_mobile/services/app_state.dart';
import 'package:folio_mobile/theme/app_theme.dart';

import 'reliability_test.dart' as fixtures;

void main() {
  setUp(() => GoogleFonts.config.allowRuntimeFetching = false);

  Future<AppState> pumpShell(
    WidgetTester tester, {
    List<Document> documents = const [],
  }) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(390, 844);
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    final api = fixtures.FakeApi();
    final state = fixtures.stateFor(api, fixtures.MemoryStore())
      ..documents = [...documents];
    addTearDown(state.dispose);
    await tester.pumpWidget(
      ChangeNotifierProvider<AppState>.value(
        value: state,
        child: MaterialApp(theme: AppTheme.light, home: const MainShell()),
      ),
    );
    await tester.pumpAndSettle();
    return state;
  }

  Finder dockEntry(String label) =>
      find.ancestor(of: find.text(label), matching: find.byType(InkWell)).first;

  testWidgets('shell shows Today, Courses, Capture, Review and Me', (
    tester,
  ) async {
    final state = await pumpShell(tester);
    // "Today" is both the dock label and the screen title.
    expect(find.text('Today'), findsNWidgets(2));
    for (final label in ['Courses', 'Capture', 'Review', 'Me']) {
      expect(find.text(label), findsOneWidget);
    }
    for (final removed in ['Home', 'Docs', 'Ask AI', 'Deadlines', 'Security']) {
      expect(find.text(removed), findsNothing);
    }

    await tester.tap(dockEntry('Courses'));
    await tester.pumpAndSettle();
    expect(state.navigationIndex, FolioTab.spaces);
    expect(find.text('Library'), findsOneWidget);

    await tester.tap(dockEntry('Review'));
    await tester.pumpAndSettle();
    expect(state.navigationIndex, FolioTab.review);

    await tester.tap(dockEntry('Me'));
    await tester.pumpAndSettle();
    expect(state.navigationIndex, FolioTab.me);
    await tester.scrollUntilVisible(
      find.text('Sign out'),
      300,
      scrollable: find.descendant(
        of: find.byKey(const PageStorageKey('me-scroll')),
        matching: find.byType(Scrollable),
      ),
    );
    expect(find.text('Sign out'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('Capture opens an action sheet without leaving the tab', (
    tester,
  ) async {
    final state = await pumpShell(tester);
    await tester.tap(dockEntry('Capture'));
    await tester.pumpAndSettle();
    expect(find.byType(BottomSheet), findsOneWidget);
    for (final action in [
      'Scan document',
      'Upload file',
      'Document tools',
      'New note',
    ]) {
      expect(find.text(action), findsOneWidget);
    }
    expect(state.navigationIndex, FolioTab.today);

    await tester.tap(find.text('Upload file'));
    await tester.pumpAndSettle();
    expect(find.text('Upload document'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('Today offers first steps when the workspace is empty', (
    tester,
  ) async {
    await pumpShell(tester);
    expect(find.text('Create a course'), findsOneWidget);
    expect(find.text('Upload a document'), findsOneWidget);
    expect(find.text('Ask Folio'), findsOneWidget);
    expect(find.textContaining('vault files'), findsNothing);
    expect(find.textContaining('Welcome back'), findsNothing);

    await tester.tap(find.text('Upload a document'));
    await tester.pumpAndSettle();
    expect(find.text('Upload document'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('Today queues due cards and this week\'s deadlines', (
    tester,
  ) async {
    final state = await pumpShell(tester, documents: const [fixtures.doc]);
    final space = state.createStudySpace('Databases');
    state.attachDocuments(space.id, [fixtures.doc.id]);
    state.addStudyCard(
      spaceId: space.id,
      front: 'What is a primary key?',
      back: 'A column that identifies each row.',
      documentId: fixtures.doc.id,
    );
    final today = DateTime.now();
    state.addDeadline(
      doc: fixtures.doc,
      action: 'Submit renewal form',
      due: DateTime(today.year, today.month, today.day),
    );
    state.addDeadline(
      doc: fixtures.doc,
      action: 'Far away task',
      due: DateTime(today.year, today.month, today.day + 30),
    );
    await tester.pumpAndSettle();

    expect(find.text('Databases'), findsOneWidget);
    expect(find.text('1 card due'), findsOneWidget);
    expect(find.text('Submit renewal form'), findsOneWidget);
    expect(find.textContaining('Due today'), findsOneWidget);
    expect(find.text('Far away task'), findsNothing);
    expect(find.text(fixtures.doc.title), findsOneWidget);

    await tester.tap(find.text('Databases'));
    await tester.pumpAndSettle();
    expect(find.text('What is a primary key?'), findsOneWidget);
    expect(find.text('Reveal answer'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('Courses and Review use singular and plural counts', (
    tester,
  ) async {
    final state = await pumpShell(tester, documents: const [fixtures.doc]);
    final space = state.createStudySpace('Databases');
    state.attachDocuments(space.id, [fixtures.doc.id]);
    state.addStudyCard(
      spaceId: space.id,
      front: 'What is a primary key?',
      back: 'A column that identifies each row.',
      documentId: fixtures.doc.id,
    );
    state.navigate(FolioTab.spaces);
    await tester.pumpAndSettle();
    expect(find.text('1 document'), findsOneWidget);
    expect(find.text('1 source · 0 notes · 1 card due'), findsOneWidget);

    state.navigate(FolioTab.review);
    await tester.pumpAndSettle();
    expect(find.text('1 card due in 1 course'), findsOneWidget);
    expect(find.text('Start session'), findsOneWidget);
    expect(find.text('Start a quiz'), findsOneWidget);
    await tester.tap(find.text('Start session'));
    await tester.pumpAndSettle();
    expect(find.text('Reveal answer'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('Review starts the existing quiz set-up for a space source', (
    tester,
  ) async {
    final state = await pumpShell(tester, documents: const [fixtures.doc]);
    final space = state.createStudySpace('Databases');
    state.attachDocuments(space.id, [fixtures.doc.id]);
    state.navigate(FolioTab.review);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Start a quiz'));
    await tester.pumpAndSettle();
    await tester.tap(find.text(fixtures.doc.title));
    await tester.pumpAndSettle();
    expect(find.text('Make your quiz'), findsOneWidget);
    expect(find.text('Start quiz'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('storage notice appears only in Me', (tester) async {
    final state = await pumpShell(tester, documents: const [fixtures.doc]);
    state.createStudySpace('Databases');
    const notice = 'saved securely on this device';
    for (final tab in [FolioTab.today, FolioTab.spaces, FolioTab.review]) {
      state.navigate(tab);
      await tester.pumpAndSettle();
      expect(find.textContaining(notice), findsNothing);
    }
    state.navigate(FolioTab.me);
    await tester.pumpAndSettle();
    expect(find.text('Deadlines'), findsOneWidget);
    expect(find.text('Applications'), findsOneWidget);
    expect(find.text('Biometric unlock'), findsOneWidget);
    await tester.scrollUntilVisible(
      find.textContaining(notice),
      300,
      scrollable: find.descendant(
        of: find.byKey(const PageStorageKey('me-scroll')),
        matching: find.byType(Scrollable),
      ),
    );
    expect(find.textContaining(notice), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
}
