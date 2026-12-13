import 'package:flutter_test/flutter_test.dart';
import 'package:folio_mobile/models/document.dart';
import 'package:folio_mobile/models/study.dart';
import 'package:folio_mobile/services/api_service.dart';
import 'package:folio_mobile/screens/me_screen.dart';
import 'package:folio_mobile/services/sync_core.dart';
import 'package:folio_mobile/services/sync_mapping.dart';
import 'package:folio_mobile/services/sync_service.dart';
import 'reliability_test.dart' as fixtures;

SyncItem item(
  String kind,
  String id,
  Map<String, dynamic>? data, {
  bool deleted = false,
  int rev = 1,
}) => SyncItem(kind: kind, id: id, data: data, deleted: deleted, rev: rev);

Map<String, SyncItem> entitiesOf(Map<String, Map<String, dynamic>> data) => {
  for (final e in data.entries)
    e.key: SyncItem(
      kind: e.key.split(':').first,
      id: e.key.substring(e.key.indexOf(':') + 1),
      data: e.value,
    ),
};

const webCard = {
  'id': 'c1',
  'spaceId': 's1',
  'front': 'What is a key?',
  'back': 'An identifier.',
  'documentId': 'd1',
  'documentTitle': 'Databases',
  'sourcePage': null,
  'sourceExcerpt': '',
  'dueAt': '2026-12-20T08:00:00.000Z',
  'intervalDays': 4,
  'reviews': 2,
  'ease': 2.5,
  'lapses': 1,
  'conceptId': 'primary-keys',
  'stability': 6.25,
  'difficulty': 4.5,
  'lastReviewAt': '2026-12-14T08:00:00.000Z',
};

class FakeTransport implements SyncTransport {
  final server = <String, SyncItem>{};
  int rev = 0;
  final pushes = <List<SyncItem>>[];
  Object? failWith;
  Set<String> rejectKinds = {};

  void put(String kind, String id, Map<String, dynamic>? data) {
    server['$kind:$id'] = SyncItem(
      kind: kind,
      id: id,
      data: data,
      deleted: data == null,
      rev: ++rev,
    );
  }

  @override
  Future<SyncPage> pull(int since) async {
    if (failWith != null) throw failWith!;
    final items =
        server.values.where((i) => i.rev! > since).toList()
          ..sort((a, b) => a.rev!.compareTo(b.rev!));
    return SyncPage(items, items.isEmpty ? since : items.last.rev!);
  }

  @override
  Future<int> push(List<SyncItem> items) async {
    if (failWith != null) throw failWith!;
    if (items.length > 200) throw StateError('batch too large');
    for (final i in items) {
      if (rejectKinds.contains(i.kind)) throw const SyncRejected('Unknown');
    }
    pushes.add(items);
    for (final i in items) {
      put(i.kind, i.id, i.gone ? null : i.data);
    }
    return rev;
  }
}

class Phone {
  SyncSnapshot snapshot = SyncSnapshot();
  final memory = SyncMemory();
  late final SyncEngine engine;
  Phone(FakeTransport transport, {int maxRecords = 100}) {
    engine = SyncEngine(
      transport: transport,
      memory: memory,
      read: () => snapshot,
      write: (next) => snapshot = next,
      documentTitles: () => {'d1': 'Databases'},
      maxRecords: maxRecords,
    );
  }
}

void main() {
  group('fingerprints', () {
    test('ignore key order, nulls and whole-number doubles', () {
      expect(
        fingerprint({'a': 1, 'b': null, 'c': 2.0}),
        fingerprint({'c': 2, 'a': 1.0}),
      );
      expect(fingerprint({'a': 1}), isNot(fingerprint({'a': 2})));
      expect(fingerprint([1, 2]), isNot(fingerprint([2, 1])));
    });
  });

  group('reconcile', () {
    test('takes a newer server record when nothing changed here', () {
      final old = {'id': 'n1', 'title': 'Old'};
      final shadow = {'note:n1': fingerprint(old)};
      final outcome = reconcile(entitiesOf({'note:n1': old}), shadow, [
        item('note', 'n1', {'id': 'n1', 'title': 'New'}),
      ]);
      expect(outcome.accepted.single.data!['title'], 'New');
      expect(
        outcome.shadow['note:n1'],
        fingerprint({'id': 'n1', 'title': 'New'}),
      );
    });

    test('keeps the local version of a record changed since the last sync', () {
      final confirmed = {'id': 'n1', 'title': 'Old'};
      final shadow = {'note:n1': fingerprint(confirmed)};
      final outcome = reconcile(
        entitiesOf({
          'note:n1': {'id': 'n1', 'title': 'Edited on phone'},
        }),
        shadow,
        [
          item('note', 'n1', {'id': 'n1', 'title': 'Edited on web'}),
        ],
      );
      expect(outcome.accepted, isEmpty);
      expect(outcome.shadow['note:n1'], shadow['note:n1']);
    });

    test('keeps a record deleted here and uploads the delete', () {
      final shadow = {
        'note:n1': fingerprint({'id': 'n1'}),
      };
      final outcome = reconcile({}, shadow, [
        item('note', 'n1', {'id': 'n1', 'title': 'Server'}),
      ]);
      expect(outcome.accepted, isEmpty);
      final pending = pendingChanges({}, outcome.shadow);
      expect(pending.deletes.single.key, 'note:n1');
    });

    test('a server delete removes an unchanged local record', () {
      final data = {'id': 'n1'};
      final outcome = reconcile(
        entitiesOf({'note:n1': data}),
        {'note:n1': fingerprint(data)},
        [item('note', 'n1', null, deleted: true)],
      );
      expect(outcome.accepted.single.gone, isTrue);
      expect(outcome.shadow.containsKey('note:n1'), isFalse);
    });

    test('a server delete does not remove a record never synced', () {
      final outcome = reconcile(
        entitiesOf({
          'note:n1': {'id': 'n1'},
        }),
        {},
        [item('note', 'n1', null, deleted: true)],
      );
      expect(outcome.accepted, isEmpty);
    });

    test('skips kinds the phone does not use', () {
      final outcome = reconcile({}, {}, [
        item('paper', 'p1', {'id': 'p1'}),
        item('chat', 'x', {'messages': []}),
      ]);
      expect(outcome.accepted, isEmpty);
      expect(outcome.shadow, isEmpty);
    });
  });

  test('uploads are batched at no more than 200 records', () {
    final items = [
      for (var i = 0; i < 450; i++) item('attempt', 'a$i', {'id': 'a$i'}),
    ];
    final batches = uploadBatches(items);
    expect(batches.every((b) => b.length <= 200), isTrue);
    expect(batches.expand((b) => b).length, 450);
    expect(
      uploadBatches(items, maxRecords: 200).map((b) => b.length).toList(),
      [200, 200, 50],
    );
  });

  group('mapping', () {
    test('a web card keeps its memory state through a phone review', () {
      var phone = applyRemoteItems(SyncSnapshot(), [
        item('card', 'c1', webCard),
      ]);
      // Unchanged: what the phone would upload equals what the server has.
      expect(
        fingerprint(snapshotEntities(phone)['card:c1']!.data),
        fingerprint(webCard),
      );
      final reviewed = phone.cards.single.reviewedWith(
        CardRating.good,
        DateTime.utc(2026, 12, 20),
      );
      phone = SyncSnapshot(cards: [reviewed], extras: phone.extras);
      final data = snapshotEntities(phone)['card:c1']!.data!;
      expect(data['stability'], 6.25);
      expect(data['difficulty'], 4.5);
      expect(data['conceptId'], 'primary-keys');
      expect(data['lapses'], 1);
      expect(data['reviews'], 3);
      expect(data['intervalDays'], 8);
    });

    test('a web course keeps concepts the phone cannot edit', () {
      final web = {
        'id': 's1',
        'name': 'Databases',
        'documentIds': ['d1'],
        'createdAt': '2026-12-01T00:00:00.000Z',
        'code': 'ITDSA2',
        'institution': 'Eduvos',
        'concepts': [
          {'id': 'joins', 'name': 'Joins', 'prereqs': []},
        ],
      };
      var phone = applyRemoteItems(SyncSnapshot(), [item('space', 's1', web)]);
      phone = SyncSnapshot(
        spaces: [phone.spaces.single.copyWith(name: 'Databases 2')],
        extras: phone.extras,
      );
      final data = snapshotEntities(phone)['space:s1']!.data!;
      expect(data['name'], 'Databases 2');
      expect(data['code'], 'ITDSA2');
      expect((data['concepts'] as List).single['id'], 'joins');
    });

    test('editing a note drops stale block content only when text changed', () {
      final web = {
        'id': 'n1',
        'spaceId': 's1',
        'title': 'Keys',
        'text': 'A key identifies a row.',
        'documentId': 'd1',
        'documentTitle': 'Databases',
        'sourcePage': 3,
        'createdAt': '2026-12-01T00:00:00.000Z',
        'content': [
          {'type': 'p'},
        ],
      };
      final phone = applyRemoteItems(SyncSnapshot(), [item('note', 'n1', web)]);
      expect(snapshotEntities(phone)['note:n1']!.data!['content'], isNotNull);
      expect(
        fingerprint(snapshotEntities(phone)['note:n1']!.data),
        fingerprint(web),
      );
      final edited = SyncSnapshot(
        notes: [phone.notes.single.copyWith(body: 'Changed on phone')],
        extras: phone.extras,
      );
      final data = snapshotEntities(edited)['note:n1']!.data!;
      expect(data['text'], 'Changed on phone');
      expect(data.containsKey('content'), isFalse);
    });

    test('web tasks and phone tasks map both ways', () {
      final web = {
        'id': 'uuid-1',
        'title': 'Hand in assignment',
        'due': '2026-12-18',
        'priority': 'High',
        'completed': false,
        'documentId': 'd1',
        'kind': 'task',
        'spaceId': 's1',
      };
      var phone = applyRemoteItems(
        SyncSnapshot(),
        [item('task', 'uuid-1', web)],
        documentTitles: {'d1': 'Databases'},
      );
      final task = phone.deadlines.single;
      expect(task.severity, 'high');
      expect(task.doc, 'Databases');
      expect(task.syncId, 'uuid-1');
      expect(
        fingerprint(snapshotEntities(phone)['task:uuid-1']!.data),
        fingerprint(web),
      );
      final own = Deadline(
        id: 42,
        action: 'Buy a calculator',
        doc: '',
        due: DateTime(2026, 12, 22).toIso8601String(),
        days: 0,
        severity: 'low',
      );
      final scanned = Deadline(
        id: 43,
        action: 'Found in a document',
        doc: 'Databases',
        due: DateTime(2026, 12, 23).toIso8601String(),
        days: 0,
        severity: 'medium',
        sourceKey: 'doc:1',
      );
      phone = SyncSnapshot(
        deadlines: [...phone.deadlines, own, scanned],
        extras: phone.extras,
      );
      final entities = snapshotEntities(phone);
      expect(entities['task:42']!.data!['due'], '2026-12-22');
      expect(entities['task:42']!.data!['priority'], 'Low');
      expect(entities.containsKey('task:43'), isFalse);
    });

    test('quizzes, highlights and preferences pass through untouched', () {
      final prefs = {
        'favorites': ['d1'],
        'preferences': {'lowData': true},
      };
      final phone = applyRemoteItems(SyncSnapshot(), [
        item('prefs', 'main', prefs),
        item('quiz', 'q1', {'id': 'q1', 'questions': []}),
      ]);
      final entities = snapshotEntities(phone);
      expect(fingerprint(entities['prefs:main']!.data), fingerprint(prefs));
      expect(entities.containsKey('quiz:q1'), isTrue);
    });

    test('new kinds keep every field they arrive with', () {
      final application = {
        'id': 'a1',
        'organisation': 'Acme',
        'role': 'Analyst',
        'type': 'graduate',
        'status': 'saved',
        'requirements': ['Degree'],
        'kit': [],
        'history': [],
        'createdAt': 'x',
        'updatedAt': 'x',
        'futureField': {'nested': true},
      };
      final phone = applyRemoteItems(SyncSnapshot(), [
        item('application', 'a1', application),
      ]);
      expect(
        fingerprint(snapshotEntities(phone)['application:a1']!.data),
        fingerprint(application),
      );
    });
  });

  group('engine', () {
    test('pulls web records, uploads phone records, then settles', () async {
      final server =
          FakeTransport()
            ..put('space', 's1', {
              'id': 's1',
              'name': 'Databases',
              'documentIds': ['d1'],
              'createdAt': 'x',
              'code': 'IT1',
            })
            ..put('card', 'c1', webCard);
      final phone = Phone(server);
      phone.snapshot = SyncSnapshot(
        notes: [
          const StudyNote(
            id: 'n9',
            spaceId: 's1',
            title: 'From phone',
            body: 'Text',
            documentId: 'd1',
            documentTitle: 'Databases',
          ),
        ],
      );
      await phone.engine.sync();
      expect(phone.engine.status, SyncStatus.synced);
      expect(phone.snapshot.spaces.single.name, 'Databases');
      expect(phone.snapshot.cards.single.id, 'c1');
      expect(server.server['note:n9']!.data!['text'], 'Text');
      expect(server.server['space:s1']!.data!['code'], 'IT1');
      expect(phone.memory.lastSyncedAt, isNotNull);
      // Nothing left to send on the next round.
      final sent = server.pushes.length;
      await phone.engine.sync();
      expect(server.pushes.length, sent);
    });

    test('a phone edit wins over a server change made meanwhile', () async {
      final server =
          FakeTransport()..put('space', 's1', {
            'id': 's1',
            'name': 'Databases',
            'documentIds': <String>[],
            'createdAt': 'x',
          });
      final phone = Phone(server);
      await phone.engine.sync();
      phone.snapshot = SyncSnapshot(
        spaces: [phone.snapshot.spaces.single.copyWith(name: 'Phone name')],
        extras: phone.snapshot.extras,
      );
      server.put('space', 's1', {
        'id': 's1',
        'name': 'Web name',
        'documentIds': <String>[],
        'createdAt': 'x',
      });
      await phone.engine.sync();
      expect(phone.snapshot.spaces.single.name, 'Phone name');
      expect(server.server['space:s1']!.data!['name'], 'Phone name');
    });

    test('deleting on the phone deletes on the server', () async {
      final server = FakeTransport()..put('card', 'c1', webCard);
      final phone = Phone(server);
      await phone.engine.sync();
      phone.snapshot = SyncSnapshot(extras: phone.snapshot.extras);
      await phone.engine.sync();
      expect(server.server['card:c1']!.gone, isTrue);
    });

    test('503 SYNC_UNAVAILABLE keeps the phone local-only', () async {
      final server = FakeTransport()..failWith = const SyncUnavailable();
      final phone = Phone(server);
      await phone.engine.sync();
      expect(phone.engine.status, SyncStatus.unavailable);
      server.failWith = null;
      await phone.engine.sync();
      expect(phone.engine.status, SyncStatus.unavailable);
      expect(server.pushes, isEmpty);
    });

    test('a network failure reports offline and recovers', () async {
      final server = FakeTransport()..failWith = const ApiException('down');
      final phone = Phone(server);
      await phone.engine.sync();
      expect(phone.engine.status, SyncStatus.offline);
      server.failWith = null;
      await phone.engine.sync();
      expect(phone.engine.status, SyncStatus.synced);
    });

    test('a kind the server rejects does not block the others', () async {
      final server = FakeTransport()..rejectKinds = {'session'};
      final phone = Phone(server);
      phone.snapshot = SyncSnapshot(
        attempts: [
          {'id': 'at1', 'conceptId': 'joins', 'score': 1},
        ],
        sessions: [
          {'id': 'se1', 'spaceId': 's1'},
        ],
      );
      await phone.engine.sync();
      expect(phone.engine.status, SyncStatus.synced);
      expect(server.server.containsKey('attempt:at1'), isTrue);
      expect(server.server.containsKey('session:se1'), isFalse);
      expect(phone.engine.rejectedKinds, {'session'});
    });

    test('large uploads go in batches the server accepts', () async {
      final server = FakeTransport();
      final phone = Phone(server);
      phone.snapshot = SyncSnapshot(
        attempts: [
          for (var i = 0; i < 450; i++) {'id': 'a$i', 'score': 1},
        ],
      );
      await phone.engine.sync();
      expect(server.pushes.every((b) => b.length <= 200), isTrue);
      expect(server.server.length, 450);
    });
  });

  group('app state', () {
    test('syncs on start, remembers its place and restores it', () async {
      final server =
          FakeTransport()..put('space', 's1', {
            'id': 's1',
            'name': 'Web course',
            'documentIds': <String>[],
            'createdAt': 'x',
          });
      final store = fixtures.MemoryStore();
      final state =
          fixtures.stateFor(fixtures.FakeApi(), store)
            ..syncEnabled = true
            ..syncTransport = server;
      state.createStudySpace('Phone course');
      await state.startSync();
      expect(state.syncStatus, SyncStatus.synced);
      expect(state.studySpaces.map((s) => s.name), contains('Web course'));
      expect(server.server.values.where((i) => i.kind == 'space').length, 2);
      await state.persistWorkspace();
      final saved = store.data['alice']!['sync'] as Map;
      expect(saved['cursor'], greaterThan(0));
      expect(saved['lastSyncedAt'], isNotNull);
      state.dispose();
    });

    test('the status line is plain about each state', () {
      expect(
        syncStatusLine(SyncStatus.unavailable, null),
        'Sync is not set up on the server yet. Your study data stays on this phone.',
      );
      expect(syncStatusLine(SyncStatus.idle, null), 'Not synced yet.');
      expect(
        syncStatusLine(SyncStatus.synced, '2026-12-14T10:30:00.000Z'),
        startsWith('Last synced 14 Dec'),
      );
    });
  });
}
