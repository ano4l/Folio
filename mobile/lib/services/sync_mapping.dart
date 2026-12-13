import '../models/document.dart';
import '../models/study.dart';
import 'sync_core.dart';

/// The part of the phone's workspace that is shared with the web app, plus
/// what is needed to write records back without losing fields the phone does
/// not understand.
///
/// [extras] holds, per `kind:id`, the fields of the last server version that
/// the phone has no model field for (a course's concepts, a card's memory
/// stability). They are merged back whenever the record is uploaded.
/// [opaque] holds whole records of kinds the phone only carries (quizzes,
/// highlights, preferences) and never edits.
class SyncSnapshot {
  SyncSnapshot({
    this.spaces = const [],
    this.notes = const [],
    this.cards = const [],
    this.deadlines = const [],
    this.attempts = const [],
    this.applications = const [],
    this.sessions = const [],
    Map<String, Map<String, dynamic>>? extras,
    Map<String, Map<String, dynamic>>? opaque,
  }) : extras = extras ?? {},
       opaque = opaque ?? {};

  final List<StudySpace> spaces;
  final List<StudyNote> notes;
  final List<StudyCard> cards;
  final List<Deadline> deadlines;

  /// `attempt`, `application` and `session` records, kept as the full JSON the
  /// web app uses so no field is lost.
  final List<Map<String, dynamic>> attempts, applications, sessions;
  final Map<String, Map<String, dynamic>> extras, opaque;
}

/// The id a task has on the server.
String taskSyncId(Deadline d) => d.syncId ?? '${d.id}';

/// Tasks found by scanning a document stay on the phone: the web app does its
/// own scan, so syncing them would show every date twice.
bool deadlineSyncs(Deadline d) => d.sourceKey == null;

const _spaceOwned = ['id', 'name', 'documentIds', 'createdAt'];
const _noteOwned = [
  'id',
  'spaceId',
  'title',
  'text',
  'documentId',
  'documentTitle',
  'sourcePage',
  'createdAt',
  'updatedAt',
  'origin',
];
const _cardOwned = [
  'id',
  'spaceId',
  'front',
  'back',
  'documentId',
  'documentTitle',
  'sourcePage',
  'sourceExcerpt',
  'dueAt',
  'intervalDays',
  'reviews',
  'lastReviewAt',
];
const _taskOwned = [
  'id',
  'title',
  'due',
  'priority',
  'completed',
  'documentId',
  'sourcePage',
  'excerpt',
];

/// Unowned fields of the server's version, to merge back on upload.
Map<String, dynamic> _remainder(
  Map<String, dynamic> data,
  List<String> owned,
) => {
  for (final e in data.entries)
    if (!owned.contains(e.key) && e.value != null) e.key: e.value,
};

/// Extras first, then the fields the phone owns. A null or empty owned value
/// removes the field, so clearing something on the phone clears it everywhere.
Map<String, dynamic> _compose(
  Map<String, dynamic>? extras,
  Map<String, Object?> owned,
) {
  final out = <String, dynamic>{
    if (extras != null)
      for (final e in extras.entries)
        if (!e.key.startsWith('__')) e.key: e.value,
  };
  for (final e in owned.entries) {
    final v = e.value;
    if (v == null || v == '') {
      out.remove(e.key);
    } else {
      out[e.key] = v;
    }
  }
  return out;
}

const _priorityToSeverity = {'High': 'high', 'Normal': 'medium', 'Low': 'low'};
const _severityToPriority = {'high': 'High', 'medium': 'Normal', 'low': 'Low'};

/// `YYYY-MM-DD` for the web, from the phone's ISO timestamp.
String _dateOnly(String due) => due.length >= 10 ? due.substring(0, 10) : due;

/// Every record this device has, in the web app's JSON shapes.
Map<String, SyncItem> snapshotEntities(SyncSnapshot s) {
  final out = <String, SyncItem>{};
  void add(String kind, String id, Map<String, dynamic> data) {
    out[itemKey(kind, id)] = SyncItem(kind: kind, id: id, data: data);
  }

  for (final x in s.spaces) {
    add(
      'space',
      x.id,
      _compose(s.extras[itemKey('space', x.id)], {
        'id': x.id,
        'name': x.name,
        'documentIds': x.documentIds,
        'createdAt': x.createdAt,
      }),
    );
  }
  for (final x in s.notes) {
    final key = itemKey('note', x.id);
    final extras = s.extras[key];
    final data = _compose(extras, {
      'id': x.id,
      'spaceId': x.spaceId,
      'title': x.title,
      'text': x.body,
      'documentId': x.documentId,
      'documentTitle': x.documentTitle,
      'sourcePage': x.sourcePage,
      'createdAt': x.createdAt,
      'updatedAt': x.updatedAt,
      'origin': x.origin,
    });
    // The web editor keeps block content beside the plain text. Once the text
    // is edited here the blocks are out of date, so they are dropped and the
    // web app rebuilds them from the text.
    final syncedText = extras?['__text'];
    if (syncedText != null && syncedText != x.body) data.remove('content');
    data['sourcePage'] = x.sourcePage;
    add('note', x.id, data);
  }
  for (final x in s.cards) {
    final data = _compose(s.extras[itemKey('card', x.id)], {
      'id': x.id,
      'spaceId': x.spaceId,
      'front': x.front,
      'back': x.back,
      'documentId': x.documentId,
      'documentTitle': x.documentTitle,
      'sourcePage': x.sourcePage,
      'sourceExcerpt': x.sourceExcerpt,
      'dueAt': x.dueAt,
      'intervalDays': x.intervalDays,
      'reviews': x.reviews,
      'lastReviewAt': x.lastReviewAt,
    });
    // `sourceExcerpt` and `dueAt` are required strings on the web side.
    data['sourceExcerpt'] = x.sourceExcerpt;
    data['dueAt'] = x.dueAt;
    data['documentTitle'] = x.documentTitle;
    add('card', x.id, data);
  }
  for (final d in s.deadlines.where(deadlineSyncs)) {
    final id = taskSyncId(d);
    add(
      'task',
      id,
      _compose(s.extras[itemKey('task', id)], {
        'id': id,
        'title': d.action,
        'due': _dateOnly(d.due),
        'priority': _severityToPriority[d.severity] ?? 'Normal',
        'completed': d.completed,
        'documentId': d.documentId,
        'sourcePage': d.sourcePage,
        'excerpt': d.sourceText,
      })..['completed'] = d.completed,
    );
  }
  for (final x in s.attempts) {
    add('attempt', '${x['id']}', x);
  }
  for (final x in s.applications) {
    add('application', '${x['id']}', x);
  }
  for (final x in s.sessions) {
    add('session', '${x['id']}', x);
  }
  for (final e in s.opaque.entries) {
    final at = e.key.indexOf(':');
    add(e.key.substring(0, at), e.key.substring(at + 1), e.value);
  }
  return out;
}

List<T> _upsert<T>(
  List<T> list,
  String id,
  String Function(T) idOf,
  T? value, {
  bool front = true,
}) {
  final i = list.indexWhere((e) => idOf(e) == id);
  if (value == null) {
    return i < 0 ? list : [...list]
      ..removeAt(i);
  }
  if (i >= 0) return [...list]..[i] = value;
  return front ? [value, ...list] : [...list, value];
}

int _hashId(String text) {
  var h = 0x811c9dc5;
  for (final unit in text.codeUnits) {
    h = ((h ^ unit) * 0x01000193) & 0x7fffffff;
  }
  return h == 0 ? 1 : h;
}

/// Applies accepted server records. [documentTitles] gives tasks the name of
/// the document they point at.
SyncSnapshot applyRemoteItems(
  SyncSnapshot s,
  List<SyncItem> items, {
  Map<String, String> documentTitles = const {},
}) {
  var spaces = s.spaces, notes = s.notes, cards = s.cards;
  var deadlines = s.deadlines;
  var attempts = s.attempts, applications = s.applications;
  var sessions = s.sessions;
  final extras = {...s.extras}, opaque = {...s.opaque};

  List<Map<String, dynamic>> putRecord(
    List<Map<String, dynamic>> list,
    SyncItem item,
  ) => _upsert<Map<String, dynamic>>(
    list,
    item.id,
    (e) => '${e['id']}',
    item.gone ? null : {...?item.data, 'id': item.id},
    front: false,
  );

  for (final item in items) {
    if (!syncKinds.contains(item.kind)) continue;
    final key = item.key;
    final data = item.data ?? const <String, dynamic>{};
    final gone = item.gone;
    if (gone) {
      extras.remove(key);
      opaque.remove(key);
    }
    switch (item.kind) {
      case 'space':
        if (!gone) extras[key] = _remainder(data, _spaceOwned);
        spaces = _upsert(
          spaces,
          item.id,
          (e) => e.id,
          gone ? null : StudySpace.fromJson({...data, 'id': item.id}),
        );
      case 'note':
        if (!gone) {
          extras[key] = {
            ..._remainder(data, _noteOwned),
            '__text': '${data['text'] ?? ''}',
          };
        }
        notes = _upsert(
          notes,
          item.id,
          (e) => e.id,
          gone
              ? null
              : StudyNote(
                id: item.id,
                spaceId: '${data['spaceId'] ?? ''}',
                title: '${data['title'] ?? 'Study note'}',
                body: '${data['text'] ?? ''}',
                documentId: '${data['documentId'] ?? ''}',
                documentTitle: '${data['documentTitle'] ?? ''}',
                sourcePage: (data['sourcePage'] as num?)?.toInt(),
                createdAt: '${data['createdAt'] ?? ''}',
                updatedAt: '${data['updatedAt'] ?? ''}',
                origin: data['origin'] == 'board' ? 'board' : '',
              ),
        );
      case 'card':
        if (!gone) extras[key] = _remainder(data, _cardOwned);
        cards = _upsert(
          cards,
          item.id,
          (e) => e.id,
          gone ? null : StudyCard.fromJson({...data, 'id': item.id}),
        );
      case 'task':
        if (!gone) extras[key] = _remainder(data, _taskOwned);
        final i = deadlines.indexWhere((d) => taskSyncId(d) == item.id);
        if (gone) {
          if (i >= 0) deadlines = [...deadlines]..removeAt(i);
          break;
        }
        final due = '${data['due'] ?? ''}';
        final parsed = DateTime.tryParse(due);
        var intId = i >= 0 ? deadlines[i].id : _hashId(item.id);
        while (i < 0 && deadlines.any((d) => d.id == intId)) {
          intId++;
        }
        final docId = data['documentId'] as String?;
        final task = Deadline(
          id: intId,
          action: '${data['title'] ?? ''}',
          doc: docId == null ? '' : (documentTitles[docId] ?? ''),
          due:
              parsed == null
                  ? due
                  : DateTime(
                    parsed.year,
                    parsed.month,
                    parsed.day,
                  ).toIso8601String(),
          days: 0,
          documentId: docId,
          severity: _priorityToSeverity['${data['priority']}'] ?? 'medium',
          completed: data['completed'] == true,
          sourceText: data['excerpt'] as String?,
          sourcePage: (data['sourcePage'] as num?)?.toInt(),
          syncId: item.id,
        );
        deadlines =
            i >= 0 ? ([...deadlines]..[i] = task) : [...deadlines, task];
      case 'attempt':
        attempts = putRecord(attempts, item);
      case 'application':
        applications = putRecord(applications, item);
      case 'session':
        sessions = putRecord(sessions, item);
      default:
        if (!gone) opaque[key] = Map<String, dynamic>.from(data);
    }
  }
  return SyncSnapshot(
    spaces: spaces,
    notes: notes,
    cards: cards,
    deadlines: deadlines,
    attempts: attempts,
    applications: applications,
    sessions: sessions,
    extras: extras,
    opaque: opaque,
  );
}
