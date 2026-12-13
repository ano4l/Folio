import 'dart:async';

import 'api_service.dart';
import 'sync_core.dart';
import 'sync_mapping.dart';

/// The server table does not exist yet (503 `SYNC_UNAVAILABLE`).
class SyncUnavailable implements Exception {
  const SyncUnavailable();
}

/// The server refused a batch (400), for example a record kind it does not
/// know yet.
class SyncRejected implements Exception {
  const SyncRejected(this.message);
  final String message;
}

class SyncPage {
  const SyncPage(this.items, this.cursor);
  final List<SyncItem> items;
  final int cursor;
}

/// The two server calls sync needs. [ApiSyncTransport] is the real one; tests
/// supply a fake.
abstract class SyncTransport {
  Future<SyncPage> pull(int since);
  Future<int> push(List<SyncItem> items);
}

class ApiSyncTransport implements SyncTransport {
  ApiSyncTransport(this.api);
  final ApiService api;

  Never _fail(ApiException e) {
    if (e.code == 'SYNC_UNAVAILABLE') throw const SyncUnavailable();
    if (e.statusCode == 400) throw SyncRejected(e.message);
    throw e;
  }

  @override
  Future<SyncPage> pull(int since) async {
    try {
      final body = await api.pullWorkspace(since);
      final items = body['items'];
      return SyncPage([
        if (items is List)
          for (final item in items.whereType<Map>())
            SyncItem.fromJson(Map<String, dynamic>.from(item)),
      ], (body['cursor'] as num?)?.toInt() ?? since);
    } on ApiException catch (e) {
      _fail(e);
    }
  }

  @override
  Future<int> push(List<SyncItem> items) async {
    try {
      final body = await api.pushWorkspace([for (final i in items) i.toJson()]);
      return (body['cursor'] as num?)?.toInt() ?? 0;
    } on ApiException catch (e) {
      _fail(e);
    }
  }
}

enum SyncStatus { idle, syncing, synced, offline, unavailable }

/// What survives a restart: the cursor, the fingerprints the server last
/// confirmed, and the preserved fields of records.
class SyncMemory {
  SyncMemory({
    this.cursor = 0,
    Shadow? shadow,
    Map<String, Map<String, dynamic>>? extras,
    Map<String, Map<String, dynamic>>? opaque,
    this.lastSyncedAt,
  }) : shadow = shadow ?? {},
       extras = extras ?? {},
       opaque = opaque ?? {};
  int cursor;
  Shadow shadow;
  Map<String, Map<String, dynamic>> extras, opaque;
  String? lastSyncedAt;

  Map<String, dynamic> toJson() => {
    'cursor': cursor,
    'shadow': shadow,
    'extras': extras,
    'opaque': opaque,
    'lastSyncedAt': lastSyncedAt,
  };

  factory SyncMemory.fromJson(Object? json) {
    if (json is! Map) return SyncMemory();
    Map<String, Map<String, dynamic>> maps(Object? value) => {
      if (value is Map)
        for (final e in value.entries)
          if (e.value is Map)
            '${e.key}': Map<String, dynamic>.from(e.value as Map),
    };
    return SyncMemory(
      cursor: (json['cursor'] as num?)?.toInt() ?? 0,
      shadow: {
        if (json['shadow'] is Map)
          for (final e in (json['shadow'] as Map).entries)
            '${e.key}': '${e.value}',
      },
      extras: maps(json['extras']),
      opaque: maps(json['opaque']),
      lastSyncedAt: json['lastSyncedAt'] as String?,
    );
  }
}

/// Keeps the phone's workspace and the account's cloud copy in step, with the
/// same rules as the web app: pull what is newer than the cursor, keep the
/// local version of anything changed since the last confirmed sync, otherwise
/// take the server's, then upload the differences in batches.
///
/// The engine never touches the app state directly. It reads a snapshot
/// through [read] and hands the merged result to [write].
class SyncEngine {
  SyncEngine({
    required this.transport,
    required this.memory,
    required this.read,
    required this.write,
    this.documentTitles = _noTitles,
    this.pullPage = 1000,
    this.maxRecords = 100,
    DateTime Function()? clock,
  }) : _clock = clock ?? DateTime.now;

  static Map<String, String> _noTitles() => const {};

  final SyncTransport transport;
  final SyncMemory memory;
  final SyncSnapshot Function() read;
  final void Function(SyncSnapshot) write;
  final Map<String, String> Function() documentTitles;
  final int pullPage, maxRecords;
  final DateTime Function() _clock;

  SyncStatus status = SyncStatus.idle;

  /// Kinds the server answered 400 to in this run. They are skipped and tried
  /// again next launch, so an older server does not block everything else.
  final Set<String> rejectedKinds = {};
  Future<void>? _running;
  bool _again = false;

  bool get unavailable => status == SyncStatus.unavailable;

  /// One full round: pull, merge, upload. Calls made while one is running are
  /// folded into a single follow-up round.
  Future<void> sync() {
    if (unavailable) return Future.value();
    final running = _running;
    if (running != null) {
      _again = true;
      return running;
    }
    status = SyncStatus.syncing;
    return _running = _cycle()
        .then((_) {
          status = SyncStatus.synced;
          memory.lastSyncedAt = _clock().toUtc().toIso8601String();
        })
        .catchError((Object error) {
          status =
              error is SyncUnavailable
                  ? SyncStatus.unavailable
                  : SyncStatus.offline;
        })
        .whenComplete(() {
          _running = null;
          if (_again) {
            _again = false;
            unawaited(sync());
          }
        });
  }

  Future<void> _cycle() async {
    for (var since = memory.cursor; ;) {
      final page = await transport.pull(since);
      if (page.items.isNotEmpty) {
        final current = snapshotEntities(_withMemory(read()));
        final outcome = reconcile(current, memory.shadow, page.items);
        memory.shadow = outcome.shadow;
        if (page.cursor > memory.cursor) memory.cursor = page.cursor;
        if (outcome.accepted.isNotEmpty) {
          final next = applyRemoteItems(
            _withMemory(read()),
            outcome.accepted,
            documentTitles: documentTitles(),
          );
          _store(next);
        }
      }
      if (page.items.length < pullPage || page.cursor <= since) break;
      since = page.cursor;
    }
    final current = {
      for (final e in snapshotEntities(_withMemory(read())).entries)
        if (!rejectedKinds.contains(e.value.kind)) e.key: e.value,
    };
    final changes = pendingChanges(current, memory.shadow);
    final queue = [...changes.upserts, ...changes.deletes]
      ..removeWhere((i) => rejectedKinds.contains(i.kind));
    for (final batch in uploadBatches(queue, maxRecords: maxRecords)) {
      await _push(batch);
    }
  }

  Future<void> _push(List<SyncItem> batch) async {
    try {
      final cursor = await transport.push(batch);
      _confirm(batch, cursor);
    } on SyncRejected {
      // Retry by kind so one unknown kind cannot block the others.
      final byKind = <String, List<SyncItem>>{};
      for (final item in batch) {
        byKind.putIfAbsent(item.kind, () => []).add(item);
      }
      if (byKind.length == 1) {
        rejectedKinds.add(byKind.keys.single);
        return;
      }
      for (final entry in byKind.entries) {
        try {
          _confirm(entry.value, await transport.push(entry.value));
        } on SyncRejected {
          rejectedKinds.add(entry.key);
        }
      }
    }
  }

  void _confirm(List<SyncItem> batch, int cursor) {
    for (final item in batch) {
      if (item.gone) {
        memory.shadow.remove(item.key);
      } else {
        memory.shadow[item.key] = fingerprint(item.data);
      }
    }
    if (cursor > memory.cursor) memory.cursor = cursor;
  }

  /// The current snapshot carrying the engine's preserved fields.
  SyncSnapshot _withMemory(SyncSnapshot s) {
    return SyncSnapshot(
      spaces: s.spaces,
      notes: s.notes,
      cards: s.cards,
      deadlines: s.deadlines,
      attempts: s.attempts,
      applications: s.applications,
      sessions: s.sessions,
      extras: memory.extras,
      opaque: memory.opaque,
    );
  }

  void _store(SyncSnapshot next) {
    memory.extras = next.extras;
    memory.opaque = next.opaque;
    write(next);
  }
}
