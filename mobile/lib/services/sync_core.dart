import 'dart:convert';

/// Pure sync rules, mirroring `frontend/src/components/workspace/sync-core.ts`.
/// Nothing here touches the network or the app state, so it is unit-tested
/// directly.

/// The record kinds the phone reads and writes. `chat`, `paper` and `lesson`
/// exist on the server but the phone has no use for them, so it ignores them.
const syncKinds = <String>{
  'space',
  'note',
  'card',
  'quiz',
  'task',
  'highlight',
  'prefs',
  'attempt',
  'application',
  'session',
};

/// Kinds the phone stores untouched and writes back exactly as received.
const opaqueKinds = <String>{'quiz', 'highlight', 'prefs'};

/// One server record: `{kind, id, data, deleted, rev}`.
class SyncItem {
  const SyncItem({
    required this.kind,
    required this.id,
    this.data,
    this.deleted = false,
    this.rev,
  });
  final String kind, id;
  final Map<String, dynamic>? data;
  final bool deleted;
  final int? rev;

  bool get gone => deleted || data == null;
  String get key => itemKey(kind, id);

  factory SyncItem.fromJson(Map<String, dynamic> json) {
    final data = json['data'];
    return SyncItem(
      kind: '${json['kind'] ?? ''}',
      id: '${json['id'] ?? ''}',
      data: data is Map ? Map<String, dynamic>.from(data) : null,
      deleted: json['deleted'] == true,
      rev: (json['rev'] as num?)?.toInt(),
    );
  }

  /// The upload shape: deletes carry no data.
  Map<String, dynamic> toJson() => {
    'kind': kind,
    'id': id,
    if (gone) 'deleted': true else 'data': data,
  };
}

/// Fingerprints of what the server last confirmed, keyed by `kind:id`.
typedef Shadow = Map<String, String>;

String itemKey(String kind, String id) => '$kind:$id';

/// JSON with sorted keys, so equal values always give the same text. Null map
/// values are treated as absent, and whole-number doubles as integers, so a
/// field a device writes as `null` or `1.0` does not look like a change.
String stable(Object? value) {
  if (value == null) return 'null';
  if (value is double && value.isFinite && value == value.truncateToDouble()) {
    return value.toInt().toString();
  }
  if (value is num || value is bool || value is String) {
    return jsonEncode(value);
  }
  if (value is List) return '[${value.map(stable).join(',')}]';
  if (value is Map) {
    final keys =
        value.keys.where((k) => value[k] != null).map((k) => '$k').toList()
          ..sort();
    return '{${keys.map((k) => '${jsonEncode(k)}:${stable(value[k])}').join(',')}}';
  }
  return jsonEncode('$value');
}

/// A short hash of [stable]. Two 32-bit FNV-style passes plus the length.
String fingerprint(Object? value) {
  final text = stable(value);
  var a = 0x811c9dc5, b = 0x1b873593;
  for (var i = 0; i < text.length; i++) {
    final code = text.codeUnitAt(i);
    a = ((a ^ code) * 0x01000193) & 0xffffffff;
    b = (((b ^ code) * 0x85ebca6b) + i) & 0xffffffff;
  }
  return '${a.toRadixString(36)}${b.toRadixString(36)}${text.length.toRadixString(36)}';
}

/// Records that differ from what the server last confirmed. [current] holds
/// every record this device has, keyed by `kind:id`.
({List<SyncItem> upserts, List<SyncItem> deletes}) pendingChanges(
  Map<String, SyncItem> current,
  Shadow shadow,
) {
  final upserts = <SyncItem>[], deletes = <SyncItem>[];
  for (final entry in current.entries) {
    if (shadow[entry.key] != fingerprint(entry.value.data)) {
      upserts.add(entry.value);
    }
  }
  for (final key in shadow.keys) {
    if (!current.containsKey(key)) {
      final at = key.indexOf(':');
      deletes.add(
        SyncItem(
          kind: key.substring(0, at),
          id: key.substring(at + 1),
          deleted: true,
        ),
      );
    }
  }
  return (upserts: upserts, deletes: deletes);
}

/// Decides which server records to take. A record this device has changed
/// since its last confirmed sync keeps the local version, which is then
/// uploaded; everything else follows the server. Kinds the phone does not use
/// are skipped.
({List<SyncItem> accepted, Shadow shadow}) reconcile(
  Map<String, SyncItem> current,
  Shadow shadow,
  List<SyncItem> remote,
) {
  final accepted = <SyncItem>[];
  final next = Shadow.of(shadow);
  for (final item in remote) {
    if (!syncKinds.contains(item.kind) || item.id.isEmpty) continue;
    final key = item.key;
    final local = current[key];
    final known = shadow[key];
    final changedHere =
        known != null && (local == null || fingerprint(local.data) != known);
    if (changedHere) continue;
    if (item.gone) {
      // A record only this device has is not a server delete: keep it.
      if (local != null && known == null) continue;
      next.remove(key);
      if (local != null) accepted.add(item);
      continue;
    }
    final print = fingerprint(item.data);
    next[key] = print;
    if (local == null || fingerprint(local.data) != print) accepted.add(item);
  }
  return (accepted: accepted, shadow: next);
}

/// Splits uploads into batches of at most [maxRecords] records and [maxBytes]
/// of JSON (the server accepts 200 records per upload).
List<List<SyncItem>> uploadBatches(
  List<SyncItem> items, {
  int maxRecords = 100,
  int maxBytes = 1500000,
}) {
  assert(maxRecords <= 200);
  final groups = <List<SyncItem>>[];
  var group = <SyncItem>[];
  var size = 0;
  for (final item in items) {
    final bytes = item.gone ? 60 : jsonEncode(item.data).length + 60;
    if (group.isNotEmpty &&
        (group.length >= maxRecords || size + bytes > maxBytes)) {
      groups.add(group);
      group = [];
      size = 0;
    }
    group.add(item);
    size += bytes;
  }
  if (group.isNotEmpty) groups.add(group);
  return groups;
}
