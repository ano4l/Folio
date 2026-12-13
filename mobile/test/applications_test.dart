import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:folio_mobile/models/application.dart';
import 'package:folio_mobile/screens/applications_screen.dart';
import 'package:folio_mobile/services/app_state.dart';
import 'package:folio_mobile/theme/app_theme.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:provider/provider.dart';

import 'reliability_test.dart' as fixtures;
import 'sync_test.dart' as sync;

String ymd(DateTime d) =>
    '${d.year}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

Map<String, dynamic> webApplication(String id, String status, String closing) =>
    {
      'id': id,
      'organisation': 'Acme Bank',
      'role': 'Data analyst',
      'type': 'graduate',
      'status': status,
      'closing': closing,
      'requirements': ['Degree'],
      'kit': [
        {'id': 'k1', 'label': 'CV', 'done': true},
      ],
      'history': [
        {'status': 'saved', 'at': '2026-12-01T08:00:00.000Z'},
      ],
      'notes': 'Ask about rotations',
      'createdAt': '2026-12-01T08:00:00.000Z',
      'updatedAt': '2026-12-01T08:00:00.000Z',
    };

Future<(AppState, sync.FakeTransport)> signedIn(
  List<Map<String, dynamic>> apps,
) async {
  final server = sync.FakeTransport();
  for (final a in apps) {
    server.put('application', a['id'] as String, a);
  }
  final state =
      fixtures.stateFor(fixtures.FakeApi(), fixtures.MemoryStore())
        ..syncEnabled = true
        ..syncTransport = server;
  await state.startSync();
  return (state, server);
}

void main() {
  test('applications from the web arrive and moving one is recorded', () async {
    final soon = ymd(DateTime.now().add(const Duration(days: 3)));
    final (state, server) = await signedIn([
      webApplication('a1', 'saved', soon),
    ]);
    expect(state.trackedApplications.single.organisation, 'Acme Bank');
    expect(state.applicationsClosingSoon(DateTime.now()).length, 1);

    final at = DateTime.utc(2026, 12, 14, 10);
    state.moveApplication('a1', 'applied', now: at);
    final moved = state.applications.single;
    expect(moved['status'], 'applied');
    expect(moved['updatedAt'], '2026-12-14T10:00:00.000Z');
    expect((moved['history'] as List).map((h) => h['status']), [
      'saved',
      'applied',
    ]);
    // Submitted: no longer counts as closing soon.
    expect(state.applicationsClosingSoon(DateTime.now()), isEmpty);

    await state.syncNow();
    final sent = server.server['application:a1']!.data!;
    expect(sent['status'], 'applied');
    expect(sent['notes'], 'Ask about rotations');
    expect((sent['kit'] as List).single['label'], 'CV');
    expect(sent['requirements'], ['Degree']);
    state.dispose();
  });

  test('a phone application needs only four fields and syncs', () async {
    final (state, server) = await signedIn([]);
    final added = state.addApplication(
      organisation: 'Eskom',
      role: 'Intern',
      type: 'internship',
      closing: '2027-01-15',
      now: DateTime.utc(2026, 12, 14),
    );
    expect(added.status, 'saved');
    expect(added.data['history'], hasLength(1));
    await state.syncNow();
    final data = server.server['application:${added.id}']!.data!;
    expect(data['organisation'], 'Eskom');
    expect(data['type'], 'internship');
    expect(data['closing'], '2027-01-15');
    expect(data['requirements'], isEmpty);
    expect(
      () => state.addApplication(organisation: '', role: 'x', type: 'job'),
      throwsFormatException,
    );
    state.dispose();
  });

  test('closing soon covers 7 days, today included, and not past dates', () {
    final now = DateTime(2026, 12, 14, 15);
    TrackedApplication app(String closing, [String status = 'saved']) =>
        TrackedApplication(webApplication('x', status, closing));
    expect(app('2026-12-14').closesWithin(7, now), isTrue);
    expect(app('2026-12-21').closesWithin(7, now), isTrue);
    expect(app('2026-12-22').closesWithin(7, now), isFalse);
    expect(app('2026-12-13').closesWithin(7, now), isFalse);
    expect(app('').closesWithin(7, now), isFalse);
    expect(app('2026-12-15', 'interview').closesWithin(7, now), isFalse);
  });

  testWidgets('the list groups by status and moves an application', (
    tester,
  ) async {
    GoogleFonts.config.allowRuntimeFetching = false;
    final (state, _) = await signedIn([
      webApplication('a1', 'saved', '2027-03-01'),
      {...webApplication('a2', 'interview', ''), 'organisation': 'Sasol'},
    ]);
    await tester.pumpWidget(
      ChangeNotifierProvider.value(
        value: state,
        child: MaterialApp(
          theme: AppTheme.light,
          home: const ApplicationsScreen(),
        ),
      ),
    );
    expect(find.text('Saved'), findsOneWidget);
    expect(find.text('Interview'), findsOneWidget);
    expect(find.text('Closes 1 Mar 2027'), findsOneWidget);
    expect(find.text('No closing date'), findsOneWidget);

    await tester.tap(find.text('Data analyst · Acme Bank'));
    await tester.pumpAndSettle();
    expect(find.text('Move Acme Bank to'), findsOneWidget);
    await tester.tap(find.text('Offer'));
    await tester.pumpAndSettle();
    expect(
      state.applications.firstWhere((a) => a['id'] == 'a1')['status'],
      'offer',
    );
    expect(find.text('Offer'), findsOneWidget);
    expect(tester.takeException(), isNull);
    await tester.pumpWidget(const SizedBox());
    state.dispose();
  });
}
