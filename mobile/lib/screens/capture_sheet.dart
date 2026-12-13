import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/study.dart';
import '../services/app_state.dart';
import '../theme/app_theme.dart';
import '../widgets/folio_ui.dart';
import 'board_photo_flow.dart';
import 'documents_screen.dart';
import 'study_screen.dart';

enum _Capture { scan, board, upload, tools, note }

/// The Capture tab's action sheet: every way of adding material to Folio.
/// Each action continues in the flow that already owns it.
Future<void> showCaptureSheet(BuildContext context) async {
  final action = await showModalBottomSheet<_Capture>(
    context: context,
    showDragHandle: true,
    isScrollControlled: true,
    useSafeArea: true,
    builder:
        (sheet) => SafeArea(
          top: false,
          child: SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('Capture', style: Theme.of(sheet).textTheme.titleLarge),
                const SizedBox(height: 12),
                FolioRowGroup(
                  children: [
                    FolioRow(
                      icon: Icons.document_scanner_outlined,
                      title: 'Scan document',
                      subtitle: 'Scan pages with the camera',
                      onTap: () => Navigator.pop(sheet, _Capture.scan),
                    ),
                    FolioRow(
                      icon: Icons.photo_camera_back_outlined,
                      title: 'Board photo',
                      subtitle: 'Save lecture board photos and get a note',
                      onTap: () => Navigator.pop(sheet, _Capture.board),
                    ),
                    FolioRow(
                      icon: Icons.upload_file_outlined,
                      title: 'Upload file',
                      subtitle: 'PDF, Word file or image',
                      onTap: () => Navigator.pop(sheet, _Capture.upload),
                    ),
                    if (documentToolsAvailable(sheet))
                      FolioRow(
                        icon: Icons.picture_as_pdf_outlined,
                        title: 'Document tools',
                        subtitle: 'Combine, extract, rotate or convert to PDF',
                        onTap: () => Navigator.pop(sheet, _Capture.tools),
                      ),
                    FolioRow(
                      icon: Icons.note_add_outlined,
                      title: 'New note',
                      subtitle: 'Write a note linked to a source',
                      onTap: () => Navigator.pop(sheet, _Capture.note),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
  );
  if (action == null || !context.mounted) return;
  switch (action) {
    case _Capture.scan:
      showDocumentUploadSheet(context, scan: true);
    case _Capture.board:
      await addBoardPhotosFlow(context);
    case _Capture.upload:
      showDocumentUploadSheet(context);
    case _Capture.tools:
      showDocumentToolsSheet(context);
    case _Capture.note:
      await _newNote(context);
  }
}

/// A note belongs to a space and cites one of its sources, so pick the space
/// first and hand over to the note editor used inside a space.
Future<void> _newNote(BuildContext context) async {
  final state = context.read<AppState>();
  if (state.studySpaces.isEmpty) {
    final create = await showDialog<bool>(
      context: context,
      builder:
          (dialog) => AlertDialog(
            title: const Text('Create a course first'),
            content: const Text(
              'Notes are kept in a course and linked to one of its sources.',
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(dialog),
                child: const Text('Cancel'),
              ),
              FilledButton(
                onPressed: () => Navigator.pop(dialog, true),
                child: const Text('Create a course'),
              ),
            ],
          ),
    );
    if (create == true && context.mounted) await createStudySpaceFlow(context);
    return;
  }

  int sources(StudySpace space) =>
      state.documents.where((d) => space.documentIds.contains(d.id)).length;

  var space = state.studySpaces.length == 1 ? state.studySpaces.single : null;
  space ??= await showModalBottomSheet<StudySpace>(
    context: context,
    showDragHandle: true,
    isScrollControlled: true,
    useSafeArea: true,
    builder:
        (sheet) => ConstrainedBox(
          constraints: BoxConstraints(
            maxHeight: MediaQuery.sizeOf(sheet).height * .7,
          ),
          child: ListView(
            shrinkWrap: true,
            padding: const EdgeInsets.only(bottom: 16),
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
                child: Text(
                  'New note in',
                  style: Theme.of(sheet).textTheme.titleLarge,
                ),
              ),
              for (final option in state.studySpaces)
                FolioRow(
                  title: option.name,
                  titleStyle: AppTheme.display(size: 17),
                  subtitle:
                      sources(option) == 0
                          ? 'Add a source to this course first'
                          : countLabel(sources(option), 'source'),
                  onTap:
                      sources(option) == 0
                          ? null
                          : () => Navigator.pop(sheet, option),
                ),
            ],
          ),
        ),
  );
  if (space == null || !context.mounted) return;
  final spaceId = space.id, spaceName = space.name;
  final messenger = ScaffoldMessenger.of(context);
  final saved = await showStudyNoteEditor(
    context,
    spaceId: spaceId,
    docs:
        state.documents
            .where((d) => space!.documentIds.contains(d.id))
            .toList(),
  );
  if (saved && messenger.mounted) {
    messenger.showSnackBar(
      SnackBar(content: Text('Note saved in $spaceName.')),
    );
  }
}
