import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:provider/provider.dart';
import 'package:folio_mobile/models/document.dart';
import 'package:folio_mobile/models/document_upload.dart';
import 'package:folio_mobile/models/study.dart';
import 'package:folio_mobile/screens/board_photo_flow.dart';
import 'package:folio_mobile/screens/capture_sheet.dart';
import 'package:folio_mobile/services/api_service.dart';
import 'package:folio_mobile/services/app_state.dart';
import 'package:folio_mobile/services/board_notes.dart';
import 'package:folio_mobile/services/sync_mapping.dart';
import 'package:folio_mobile/theme/app_theme.dart';
import 'reliability_test.dart' as fixtures;

Document photo(String id, String title) => Document(
  id: id,
  title: title,
  type: boardPhotoCategory,
  date: '',
  pages: 1,
  status: 'Ready',
  confidence: 0,
  summary: 'Board photo',
  entities: const [],
  rawText: 'Third normal form',
);

class BoardApi extends fixtures.FakeApi {
  final stored = <String>[];
  final read = <String>[];
  final categories = <String>[];

  /// Per photo, in order: a reading, or the error to throw instead.
  final outcomes = <Object>[];
  @override
  Future<List<Document>> fetchDocuments() async => [
    fixtures.doc,
    for (final id in stored) photo(id, 'Photo $id'),
  ];
  @override
  Future<String> storeDocument({
    required String filePath,
    required String title,
    String category = 'Document',
    ValueChanged<String>? onStage,
  }) async {
    if (filePath.contains('broken')) {
      throw const ApiException('Check your connection and try again.');
    }
    categories.add(category);
    stored.add('photo-${stored.length + 1}');
    return stored.last;
  }

  @override
  Future<BoardReading> readBoardPhoto(
    String documentId, {
    String courseName = '',
    bool retitle = false,
  }) async {
    read.add(documentId);
    final outcome = outcomes.isEmpty ? reading() : outcomes.removeAt(0);
    if (outcome is BoardReading) return outcome;
    throw outcome;
  }
}

BoardReading reading({String title = 'Third normal form', int unclear = 0}) =>
    BoardReading(
      title: title,
      note: '# $title\n\n- No transitive dependencies',
      documentTitle: title,
      unclear: unclear,
    );

AppState course(BoardApi api) => fixtures.stateFor(api, fixtures.MemoryStore())
  ..studySpaces = [
    const StudySpace(id: 'space-1', name: 'Databases', documentIds: []),
  ];

void main() {
  test('one note is written from the photos of a lecture', () {
    final single = boardNote([
      const BoardPart(
        documentId: 'a',
        documentTitle: 'A',
        title: 'Third normal form',
        note: '# Third normal form\n\n- Rule',
        unclear: 1,
      ),
    ], '13 Dec 2026');
    expect(single.title, 'Third normal form');
    expect(single.text, startsWith('> Drafted by Folio from a board photo'));
    expect(single.text, contains('1 place it could not read is marked'));
    expect(single.text, contains('# Third normal form'));

    final several = boardNote([
      const BoardPart(
        documentId: 'a',
        documentTitle: 'A',
        title: '',
        note: 'x',
      ),
      const BoardPart(
        documentId: 'b',
        documentTitle: 'B',
        title: 'Joins',
        note: '# Joins\n\n## Inner',
      ),
    ], '13 Dec 2026');
    expect(several.title, 'Joins');
    expect(several.text, contains('from 2 board photos'));
    expect(several.text, contains('Handwriting can be misread.'));
    expect(several.text, contains('## Photo 1\n\nx'));
    expect(
      several.text,
      contains('## Photo 2: Joins\n\n## Joins\n\n### Inner'),
    );
    expect(
      photoTitle('13 Dec, 09:15', 1, 3),
      'Board photo, 13 Dec, 09:15 (2 of 3)',
    );
    expect(photoTitle('13 Dec, 09:15', 0, 1), 'Board photo, 13 Dec, 09:15');
  });

  test('photos are filed in the course and drafted into one note', () async {
    final api = BoardApi();
    final state = course(api);
    final note = await state.addBoardPhotos(['a.jpg', 'b.jpg'], 'space-1');
    expect(api.categories, [boardPhotoCategory, boardPhotoCategory]);
    expect(api.read, ['photo-1', 'photo-2']);
    expect(state.studySpaces.single.documentIds, ['photo-1', 'photo-2']);
    expect(note, isNotNull);
    expect(state.studyNotes.single.origin, 'board');
    expect(state.studyNotes.single.documentId, 'photo-1');
    expect(state.studyNotes.single.body, contains('## Photo 2'));
    expect(state.documentUploads.single.status, UploadStatus.ready);
    expect(state.documentUploads.single.stage, contains('Note drafted'));
    expect(state.auditLogs.first.action, 'Board note drafted');
    state.dispose();
  });

  test('a photo with no readable writing is kept without a note', () async {
    final api =
        BoardApi()
          ..outcomes.add(
            const ApiException('No writing found.', 422, 'NOT_READABLE'),
          );
    final state = course(api);
    final note = await state.addBoardPhotos(['a.jpg'], 'space-1');
    expect(note, isNull);
    expect(state.studyNotes, isEmpty);
    expect(state.studySpaces.single.documentIds, ['photo-1']);
    expect(state.documentUploads.single.status, UploadStatus.ready);
    expect(state.documentUploads.single.stage, contains('could not read'));
    state.dispose();
  });

  test(
    'when the assistant is down the photos stay and retry reads them',
    () async {
      final api =
          BoardApi()
            ..outcomes.add(
              const ApiException(
                'The assistant is busy.',
                503,
                'AI_UNAVAILABLE',
              ),
            );
      final state = course(api);
      expect(await state.addBoardPhotos(['a.jpg', 'b.jpg'], 'space-1'), isNull);
      // The second photo is saved but the assistant is not asked again.
      expect(api.stored.length, 2);
      expect(api.read, ['photo-1']);
      final failed = state.documentUploads.single;
      expect(failed.status, UploadStatus.failed);
      expect(failed.stage, contains('could not be written just now'));

      state.retryDocumentUpload(failed.id);
      await pumpEventQueue();
      expect(api.stored.length, 2, reason: 'nothing is uploaded twice');
      expect(api.read, ['photo-1', 'photo-1', 'photo-2']);
      expect(state.studyNotes.single.origin, 'board');
      expect(state.studySpaces.single.documentIds, ['photo-1', 'photo-2']);
      state.dispose();
    },
  );

  test('a photo that cannot be saved is reported and can be retried', () async {
    final api = BoardApi();
    final state = course(api);
    expect(await state.addBoardPhotos(['broken.jpg'], 'space-1'), isNull);
    expect(api.read, isEmpty);
    expect(state.documentUploads.single.status, UploadStatus.failed);
    expect(state.documentUploads.single.stage, contains('connection'));
    state.dispose();
  });

  test('the board origin survives a sync round trip', () {
    const note = StudyNote(
      id: 'n1',
      spaceId: 'space-1',
      title: 'Third normal form',
      body: 'text',
      documentId: 'photo-1',
      documentTitle: 'Photo',
      origin: 'board',
    );
    expect(StudyNote.fromJson(note.toJson()).origin, 'board');
    expect(note.copyWith(body: 'edited').origin, 'board');
    final sent = snapshotEntities(SyncSnapshot(notes: const [note]));
    expect(sent.values.single.data!['origin'], 'board');
    final back = applyRemoteItems(SyncSnapshot(), sent.values.toList());
    expect(back.notes.single.origin, 'board');
  });

  testWidgets('capture offers board photos and hands them to the course', (
    tester,
  ) async {
    GoogleFonts.config.allowRuntimeFetching = false;
    final api = BoardApi();
    final state = course(api);
    addTearDown(state.dispose);
    bool? usedCamera;
    await tester.pumpWidget(
      ChangeNotifierProvider<AppState>.value(
        value: state,
        child: MaterialApp(
          theme: AppTheme.light,
          home: Builder(
            builder:
                (context) => Scaffold(
                  body: Column(
                    children: [
                      TextButton(
                        onPressed: () => showCaptureSheet(context),
                        child: const Text('capture'),
                      ),
                      TextButton(
                        onPressed:
                            () => addBoardPhotosFlow(
                              context,
                              picker: (camera) async {
                                usedCamera = camera;
                                return ['a.jpg'];
                              },
                            ),
                        child: const Text('board'),
                      ),
                    ],
                  ),
                ),
          ),
        ),
      ),
    );
    await tester.tap(find.text('capture'));
    await tester.pumpAndSettle();
    expect(find.text('Board photo'), findsOneWidget);
    Navigator.of(tester.element(find.text('Board photo'))).pop();
    await tester.pumpAndSettle();

    await tester.tap(find.text('board'));
    await tester.pumpAndSettle();
    expect(find.textContaining('Saved in Databases'), findsOneWidget);
    await tester.tap(find.text('Choose from gallery'));
    await tester.pumpAndSettle();
    expect(usedCamera, isFalse);
    expect(find.textContaining('Adding 1 photo to Databases'), findsOneWidget);
    expect(state.studyNotes.single.origin, 'board');
  });
}
