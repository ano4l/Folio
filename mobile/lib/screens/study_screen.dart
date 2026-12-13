import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';
import 'package:share_plus/share_plus.dart';
import '../models/document.dart';
import '../models/study.dart';
import '../services/app_state.dart';
import '../services/study_export.dart';
import '../services/sample_course.dart';
import '../theme/app_theme.dart';
import '../widgets/ai_content.dart';
import '../widgets/folio_ui.dart';
import 'ask_ai_screen.dart';
import 'board_photo_flow.dart';
import 'document_reader_screen.dart';
import 'session_screen.dart';
import 'documents_screen.dart';

/// Asks for a name, creates the space and opens it.
Future<void> createStudySpaceFlow(BuildContext context) async {
  final name = await _nameDialog(context, 'New course');
  if (name == null || !context.mounted) return;
  final space = context.read<AppState>().createStudySpace(name);
  Navigator.of(context).push(
    MaterialPageRoute<void>(
      builder: (_) => StudySpaceScreen(spaceId: space.id),
    ),
  );
}

/// The Spaces tab: the Library, then one dense row per course space.
class SpacesScreen extends StatelessWidget {
  const SpacesScreen({super.key});

  @override
  Widget build(BuildContext context) {
    context.select<AppState, List<Object?>>(
      (s) =>
          s.navigationIndex == FolioTab.spaces
              ? [
                ...s.studySpaces,
                ...s.studyNotes,
                ...s.studyCards,
                s.documents.length,
              ]
              : const <Object?>[],
    );
    final state = context.read<AppState>();
    final now = DateTime.now();
    return ListView(
      key: const PageStorageKey('spaces-scroll'),
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
      children: [
        FolioRowGroup(
          children: [
            FolioRow(
              icon: Icons.folder_outlined,
              title: 'Library',
              subtitle: countLabel(state.documents.length, 'document'),
              semanticLabel: 'Open Library',
              onTap:
                  () => Navigator.of(context).push(
                    MaterialPageRoute<void>(
                      builder: (_) => const DocumentsScreen(),
                    ),
                  ),
            ),
          ],
        ),
        FolioSectionHeader(
          'Courses',
          trailing:
              state.studySpaces.isEmpty
                  ? null
                  : TextButton.icon(
                    onPressed: () => createStudySpaceFlow(context),
                    icon: const Icon(Icons.add, size: 18),
                    label: const Text('New course'),
                  ),
        ),
        if (state.studySpaces.isEmpty)
          FolioEmptyState(
            title: 'No courses yet',
            detail:
                'A course keeps its material together: its sources, notes, quizzes and revision cards.',
            actions: [
              FilledButton(
                onPressed: () => createStudySpaceFlow(context),
                child: const Text('Create a course'),
              ),
            ],
          )
        else
          FolioRowGroup(
            children: [
              for (final space in state.studySpaces)
                FolioRow(
                  title: space.name,
                  titleStyle: AppTheme.display(size: 17),
                  subtitle: [
                    countLabel(space.documentIds.length, 'source'),
                    countLabel(state.notesForSpace(space.id).length, 'note'),
                    '${countLabel(state.cardsForSpace(space.id).where((c) => c.due(now)).length, 'card')} due',
                  ].join(' · '),
                  onTap:
                      () => Navigator.of(context).push(
                        MaterialPageRoute<void>(
                          builder: (_) => StudySpaceScreen(spaceId: space.id),
                        ),
                      ),
                ),
            ],
          ),
      ],
    );
  }
}

class StudySpaceScreen extends StatefulWidget {
  const StudySpaceScreen({super.key, required this.spaceId});
  final String spaceId;
  @override
  State<StudySpaceScreen> createState() => _StudySpaceScreenState();
}

class _StudySpaceScreenState extends State<StudySpaceScreen> {
  bool _uploading = false;
  String _stage = '', _query = '';
  int _section = 0;
  final _search = TextEditingController();
  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  void _message(String text) {
    if (mounted) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text)));
    }
  }

  Future<void> _existing(AppState state, StudySpace space) async {
    final selected = {...space.documentIds};
    final result = await showModalBottomSheet<Set<String>>(
      context: context,
      showDragHandle: true,
      isScrollControlled: true,
      useSafeArea: true,
      builder:
          (sheet) => StatefulBuilder(
            builder:
                (context, update) => SizedBox(
                  height: MediaQuery.sizeOf(context).height * .65,
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(20, 8, 20, 24),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Sources from Library',
                          style: Theme.of(context).textTheme.titleLarge,
                        ),
                        const SizedBox(height: 4),
                        Text(
                          'Ready documents can be used for quizzes and explanations.',
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                        const SizedBox(height: 12),
                        Expanded(
                          child:
                              state.documents.isEmpty
                                  ? const Center(
                                    child: Text(
                                      'Your Library is empty. Upload course material first.',
                                    ),
                                  )
                                  : ListView(
                                    children: [
                                      for (final doc in state.documents)
                                        CheckboxListTile(
                                          value: selected.contains(doc.id),
                                          title: Text(doc.title),
                                          subtitle: Text(doc.status),
                                          onChanged:
                                              (value) => update(() {
                                                if (value == true) {
                                                  selected.add(doc.id);
                                                } else {
                                                  selected.remove(doc.id);
                                                }
                                              }),
                                        ),
                                    ],
                                  ),
                        ),
                        FilledButton(
                          onPressed: () => Navigator.pop(sheet, selected),
                          child: Text(
                            'Save ${countLabel(selected.length, 'source')}',
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
          ),
    );
    if (result != null && mounted) state.setStudyDocuments(space.id, result);
  }

  Future<void> _upload(AppState state) async {
    FilePickerResult? result;
    try {
      result = await FilePicker.platform.pickFiles(
        type: FileType.custom,
        allowedExtensions: const ['pdf', 'docx', 'png', 'jpg', 'jpeg'],
      );
    } on PlatformException {
      if (mounted) _message('The file picker could not open. Try again.');
      return;
    }
    if (!mounted || result == null || result.files.single.path == null) return;
    final file = result.files.single;
    state.startDocumentUpload(
      file.path!,
      file.name.replaceFirst(RegExp(r'\.[^.]+$'), ''),
      category: 'Study Material',
      studySpaceId: widget.spaceId,
    );
    _message(
      'Source uploading. Keep Folio open; your summary will appear automatically. Track progress in Library.',
    );
  }

  Future<void> _sample(AppState state) async {
    setState(() {
      _uploading = true;
      _stage = 'Preparing sample course material…';
    });
    try {
      final path = await StudyExport.pdf(SampleCourse.title, SampleCourse.text);
      if (!mounted) return;
      state.startDocumentUpload(
        path,
        SampleCourse.title,
        category: 'Study Material',
        studySpaceId: widget.spaceId,
      );
      _message(
        'Sample source uploading. You can keep using Folio while we prepare it.',
      );
    } catch (error) {
      _message('The sample material could not be prepared. Try again.');
    } finally {
      if (mounted) setState(() => _uploading = false);
    }
  }

  Future<void> _export(AppState state, StudySpace space, bool pdf) async {
    final content = StudyExport.markdown(
      space,
      state.notesForSpace(space.id),
      state.cardsForSpace(space.id),
    );
    try {
      final path =
          pdf
              ? await StudyExport.pdf(space.name, content)
              : await StudyExport.textFile(content, 'md');
      if (!mounted) return;
      final box = context.findRenderObject() as RenderBox;
      await Share.shareXFiles(
        [XFile(path, mimeType: pdf ? 'application/pdf' : 'text/markdown')],
        subject: space.name,
        sharePositionOrigin: box.localToGlobal(Offset.zero) & box.size,
      );
    } catch (_) {
      _message('Export could not finish. Try again.');
    }
  }

  Future<void> _plan(
    AppState state,
    StudySpace space,
    List<Document> docs,
  ) async {
    if (docs.isEmpty) {
      _message('Add course material before planning revision.');
      return;
    }
    final now = DateTime.now();
    final today = DateTime(now.year, now.month, now.day);
    final exam = await showDatePicker(
      context: context,
      initialDate: today.add(const Duration(days: 14)),
      firstDate: today.add(const Duration(days: 1)),
      lastDate: DateTime(now.year + 3),
    );
    if (!mounted || exam == null) return;
    final days =
        DateTime.utc(
          exam.year,
          exam.month,
          exam.day,
        ).difference(DateTime.utc(today.year, today.month, today.day)).inDays;
    final offsets =
        <int>{
            (days * .25).floor(),
            (days * .5).floor(),
            (days * .8).floor(),
          }.toList()
          ..sort();
    final proposed = <(String, DateTime)>[
      for (var i = 0; i < offsets.length; i++)
        (
          '${['Read & make notes', 'Practise questions', 'Review weak concepts'][i]} · ${space.name}',
          DateTime(today.year, today.month, today.day + offsets[i]),
        ),
      ('Exam · ${space.name}', exam),
    ];
    final accepted = await showDialog<bool>(
      context: context,
      builder:
          (dialog) => AlertDialog(
            title: const Text('Your revision plan'),
            content: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                for (final item in proposed)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 12),
                    child: Text(
                      '${item.$2.day}/${item.$2.month}/${item.$2.year} · ${item.$1}',
                    ),
                  ),
              ],
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(dialog),
                child: const Text('Cancel'),
              ),
              FilledButton(
                onPressed: () => Navigator.pop(dialog, true),
                child: const Text('Add to Deadlines'),
              ),
            ],
          ),
    );
    if (accepted == true && mounted) {
      for (final item in proposed) {
        if (!state.deadlines.any(
          (d) => d.action == item.$1 && d.dueDate == item.$2,
        )) {
          state.addDeadline(doc: docs.first, action: item.$1, due: item.$2);
        }
      }
      _message(
        'Revision plan saved in Deadlines. Export it there to your calendar.',
      );
    }
  }

  void _openSource(AppState state, String id, {int? page}) {
    final doc = state.documents.where((d) => d.id == id).firstOrNull;
    if (doc == null) {
      _message('This source is unavailable. Check your recycle bin.');
      return;
    }
    Navigator.push(
      context,
      MaterialPageRoute<void>(
        builder:
            (_) => DocumentReaderScreen(
              document: doc,
              initialPage: page,
              studySpaceId: widget.spaceId,
            ),
      ),
    );
  }

  Future<void> _manage(AppState state, StudySpace space, String action) async {
    if (action == 'board') {
      await addBoardPhotosFlow(context, spaceId: space.id);
    } else if (action == 'rename') {
      final name = await _nameDialog(
        context,
        'Rename course',
        initial: space.name,
      );
      if (name != null && mounted) state.renameStudySpace(space.id, name);
    } else if (action == 'delete') {
      final yes = await showDialog<bool>(
        context: context,
        builder:
            (dialog) => AlertDialog(
              title: const Text('Delete this course?'),
              content: const Text(
                'Its saved notes and revision cards will be removed. Source documents stay in your Library.',
              ),
              actions: [
                TextButton(
                  onPressed: () => Navigator.pop(dialog),
                  child: const Text('Cancel'),
                ),
                TextButton(
                  onPressed: () => Navigator.pop(dialog, true),
                  child: const Text('Delete'),
                ),
              ],
            ),
      );
      if (yes == true && mounted) {
        state.deleteStudySpace(space.id);
        Navigator.pop(context);
      }
    } else {
      await _export(state, space, action == 'pdf');
    }
  }

  @override
  Widget build(BuildContext context) {
    context.select<AppState, List<Object?>>((s) {
      final progress = s.studyProgress(widget.spaceId);
      return [
        ...s.studySpaces,
        ...s.studyNotes,
        ...s.studyCards,
        ...s.documents,
        progress.answered,
        progress.correct,
        progress.rounds,
      ];
    });
    final state = context.read<AppState>();
    final space =
        state.studySpaces.where((s) => s.id == widget.spaceId).firstOrNull;
    if (space == null) {
      return Scaffold(
        appBar: AppBar(),
        body: const Center(child: Text('This course is unavailable.')),
      );
    }
    final docs =
        state.documents.where((d) => space.documentIds.contains(d.id)).toList();
    final notes =
        state
            .notesForSpace(space.id)
            .where(
              (n) => '${n.title} ${n.body} ${n.documentTitle}'
                  .toLowerCase()
                  .contains(_query),
            )
            .toList();
    final cards = state.cardsForSpace(space.id);
    final due = cards.where((c) => c.due(DateTime.now())).toList();
    final progress = state.studyProgress(space.id);
    return Scaffold(
      backgroundColor: AppColors.paper,
      appBar: AppBar(
        title: Text(
          space.name,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: AppTheme.display(size: 17),
        ),
        actions: [
          PopupMenuButton<String>(
            tooltip: 'Course actions',
            onSelected: (action) => _manage(state, space, action),
            itemBuilder:
                (_) => const [
                  PopupMenuItem(
                    value: 'board',
                    child: Text('Add board photos'),
                  ),
                  PopupMenuItem(value: 'rename', child: Text('Rename')),
                  PopupMenuItem(
                    value: 'pdf',
                    child: Text('Export notes & cards as PDF'),
                  ),
                  PopupMenuItem(
                    value: 'markdown',
                    child: Text('Export as Markdown'),
                  ),
                  PopupMenuDivider(),
                  PopupMenuItem(value: 'delete', child: Text('Delete course')),
                ],
          ),
        ],
      ),
      floatingActionButton:
          _section == 1
              ? FloatingActionButton.extended(
                onPressed:
                    () => showStudyNoteEditor(
                      context,
                      spaceId: space.id,
                      docs: docs,
                    ),
                icon: const Icon(Icons.note_add_outlined),
                label: const Text('New note'),
              )
              : null,
      body: RefreshIndicator(
        onRefresh: state.refreshDocuments,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 96),
          children: [
            Text(
              [
                countLabel(docs.length, 'source'),
                countLabel(state.notesForSpace(space.id).length, 'note'),
                '${countLabel(due.length, 'card')} due',
                if (progress.answered > 0)
                  '${(progress.accuracy * 100).round()}% quiz accuracy over ${countLabel(progress.rounds, 'round')}',
              ].join(' · '),
              style: Theme.of(context).textTheme.bodySmall,
            ),
            const SizedBox(height: 12),
            SegmentedButton<int>(
              showSelectedIcon: false,
              segments: const [
                ButtonSegment(value: 0, label: Text('Sources')),
                ButtonSegment(value: 1, label: Text('Notes')),
                ButtonSegment(value: 2, label: Text('Revision')),
              ],
              selected: {_section},
              onSelectionChanged: (v) => setState(() => _section = v.single),
            ),
            const SizedBox(height: 8),
            if (_section == 0) ...[
              FolioSectionHeader(
                'Sources',
                trailing: TextButton(
                  onPressed: () => _existing(state, space),
                  child: const Text('Add from Library'),
                ),
              ),
              if (space.documentIds.any((id) => !docs.any((d) => d.id == id)))
                const Padding(
                  padding: EdgeInsets.only(bottom: 12),
                  child: Text(
                    'Some linked sources are unavailable. Restore them from the recycle bin or update your course sources.',
                  ),
                ),
              if (state.documentsError.isNotEmpty)
                Text(
                  state.documentsError,
                  style: const TextStyle(color: AppColors.danger),
                ),
              if (_uploading) ...[
                const LinearProgressIndicator(),
                const SizedBox(height: 8),
                Text(_stage),
              ],
              if (docs.isEmpty)
                const Padding(
                  padding: EdgeInsets.symmetric(vertical: 20),
                  child: Text(
                    'Add lecture slides, readings or past papers to start learning.',
                  ),
                ),
              if (docs.isEmpty)
                TextButton.icon(
                  onPressed: _uploading ? null : () => _sample(state),
                  icon: const Icon(Icons.science_outlined),
                  label: const Text('Try sample lecture material'),
                ),
              for (final doc in docs)
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: FolioCard(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          doc.title,
                          style: Theme.of(context).textTheme.titleMedium,
                        ),
                        const SizedBox(height: 4),
                        Text(
                          '${countLabel(doc.pages, 'page')} · ${doc.status}',
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                        const SizedBox(height: 8),
                        Text(
                          AiContent.plainText(doc.summary),
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                        const SizedBox(height: 12),
                        Wrap(
                          spacing: 8,
                          children: [
                            FilledButton.icon(
                              onPressed:
                                  doc.status == 'Ready'
                                      ? () => Navigator.push(
                                        context,
                                        MaterialPageRoute<void>(
                                          builder:
                                              (_) => DocumentChatPage(
                                                document: doc,
                                                studySpaceId: space.id,
                                                studyMode: true,
                                              ),
                                        ),
                                      )
                                      : null,
                              icon: const Icon(
                                Icons.auto_awesome_outlined,
                                size: 18,
                              ),
                              label: const Text('Study'),
                            ),
                            OutlinedButton.icon(
                              onPressed: () => _openSource(state, doc.id),
                              icon: const Icon(
                                Icons.menu_book_outlined,
                                size: 18,
                              ),
                              label: const Text('Read'),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                ),
              OutlinedButton.icon(
                onPressed: _uploading ? null : () => _upload(state),
                icon: const Icon(Icons.upload_file),
                label: const Text('Upload course material'),
              ),
              TextButton.icon(
                onPressed: () => _plan(state, space, docs),
                icon: const Icon(Icons.event_note_outlined),
                label: const Text('Plan revision for an exam'),
              ),
            ],
            if (_section == 1) ...[
              TextField(
                controller: _search,
                decoration: const InputDecoration(
                  hintText: 'Find notes or concepts',
                  prefixIcon: Icon(Icons.search),
                ),
                onChanged:
                    (v) => setState(() => _query = v.trim().toLowerCase()),
              ),
              const SizedBox(height: 4),
              Align(
                alignment: Alignment.centerLeft,
                child: TextButton.icon(
                  onPressed:
                      () => addBoardPhotosFlow(context, spaceId: space.id),
                  icon: const Icon(Icons.photo_camera_back_outlined),
                  label: const Text('Board photo'),
                ),
              ),
              const SizedBox(height: 4),
              if (notes.isEmpty)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 12),
                  child: Text(
                    _query.isEmpty
                        ? 'No notes yet. Photograph the lecture board, save an explanation from a study chat or a passage from the reader, or write your own.'
                        : 'No notes match this search.',
                  ),
                ),
              for (final note in notes)
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: FolioCard(
                    padding: const EdgeInsets.fromLTRB(16, 8, 8, 8),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Expanded(
                              child: Text(
                                note.title,
                                style: Theme.of(context).textTheme.titleMedium,
                              ),
                            ),
                            PopupMenuButton<String>(
                              tooltip: 'Note actions',
                              onSelected: (action) {
                                if (action == 'edit') {
                                  showStudyNoteEditor(
                                    context,
                                    spaceId: space.id,
                                    docs: docs,
                                    note: note,
                                  );
                                }
                                if (action == 'card') {
                                  try {
                                    state.addStudyCard(
                                      spaceId: space.id,
                                      front: note.title,
                                      back: note.body,
                                      documentId: note.documentId,
                                      sourcePage: note.sourcePage,
                                    );
                                    _message('Added to revision cards.');
                                  } on FormatException catch (e) {
                                    _message(e.message);
                                  }
                                }
                                if (action == 'delete') {
                                  final owner = state.user?.id;
                                  state.deleteStudyNote(note.id);
                                  ScaffoldMessenger.of(context).showSnackBar(
                                    SnackBar(
                                      content: const Text('Note removed.'),
                                      action: SnackBarAction(
                                        label: 'Undo',
                                        onPressed: () {
                                          if (state.user?.id == owner) {
                                            state.restoreStudyNote(note);
                                          }
                                        },
                                      ),
                                    ),
                                  );
                                }
                              },
                              itemBuilder:
                                  (_) => const [
                                    PopupMenuItem(
                                      value: 'edit',
                                      child: Text('Edit note'),
                                    ),
                                    PopupMenuItem(
                                      value: 'card',
                                      child: Text('Make revision card'),
                                    ),
                                    PopupMenuItem(
                                      value: 'delete',
                                      child: Text('Delete'),
                                    ),
                                  ],
                            ),
                          ],
                        ),
                        if (note.origin == 'board') ...[
                          Text(
                            'From a board photo',
                            style: Theme.of(context).textTheme.bodySmall,
                          ),
                          const SizedBox(height: 8),
                          AiContent(text: note.body),
                        ] else
                          SelectableText(note.body),
                        TextButton.icon(
                          onPressed:
                              () => _openSource(
                                state,
                                note.documentId,
                                page: note.sourcePage,
                              ),
                          icon: const Icon(Icons.menu_book_outlined, size: 16),
                          label: Text(
                            '${note.documentTitle}${note.sourcePage == null ? '' : ' · p${note.sourcePage}'}',
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
            ],
            if (_section == 2) ...[
              const FolioSectionHeader('Revision cards'),
              Text(
                '“Got it” schedules a card for tomorrow, then doubles the gap up to 30 days. “Again” brings it back in 10 minutes.',
                style: Theme.of(context).textTheme.bodySmall,
              ),
              const SizedBox(height: 12),
              FilledButton.icon(
                onPressed:
                    due.isEmpty
                        ? null
                        : () => Navigator.push(
                          context,
                          MaterialPageRoute<void>(
                            builder:
                                (_) => StudyReviewScreen(spaceId: space.id),
                          ),
                        ),
                icon: const Icon(Icons.flip_outlined),
                label: Text(
                  due.isEmpty
                      ? 'No cards due'
                      : 'Review ${countLabel(due.length, 'due card')}',
                ),
              ),
              if (cards.isEmpty)
                const Padding(
                  padding: EdgeInsets.only(top: 16),
                  child: Text(
                    'No cards yet. Save quiz questions as cards, or use a note’s menu.',
                  ),
                ),
              for (final card in cards)
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  title: Text(
                    card.front,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                  ),
                  subtitle: Text(
                    '${countLabel(card.reviews, 'review')} · ${card.due(DateTime.now()) ? 'Due now' : 'Next: ${DateTime.tryParse(card.dueAt)?.toLocal().toString().split(' ').first ?? 'scheduled'}'}',
                  ),
                  trailing: IconButton(
                    tooltip: 'Delete card',
                    icon: const Icon(Icons.delete_outline),
                    onPressed: () async {
                      final yes = await showDialog<bool>(
                        context: context,
                        builder:
                            (dialog) => AlertDialog(
                              title: const Text('Delete revision card?'),
                              content: Text(card.front),
                              actions: [
                                TextButton(
                                  onPressed: () => Navigator.pop(dialog),
                                  child: const Text('Cancel'),
                                ),
                                TextButton(
                                  onPressed: () => Navigator.pop(dialog, true),
                                  child: const Text('Delete'),
                                ),
                              ],
                            ),
                      );
                      if (yes == true && mounted) {
                        state.deleteStudyCard(card.id);
                      }
                    },
                  ),
                ),
            ],
          ],
        ),
      ),
    );
  }
}

/// Reviews a course's due cards only, with the four ratings. The Review tab
/// and Today open the full session instead.
class StudyReviewScreen extends StatelessWidget {
  const StudyReviewScreen({super.key, required this.spaceId});
  final String spaceId;

  @override
  Widget build(BuildContext context) =>
      StudySessionScreen(spaceId: spaceId, includeQuestions: false);
}

/// Creates a note linked to one of [docs], or edits [note]. Returns false when
/// there is no source to link a new note to.
Future<bool> showStudyNoteEditor(
  BuildContext context, {
  required String spaceId,
  required List<Document> docs,
  StudyNote? note,
}) async {
  final state = context.read<AppState>();
  final messenger = ScaffoldMessenger.of(context);
  if (note == null && docs.isEmpty) {
    messenger.showSnackBar(
      const SnackBar(content: Text('Add a source before creating a note.')),
    );
    return false;
  }
  final title = TextEditingController(text: note?.title ?? '');
  final body = TextEditingController(text: note?.body ?? '');
  var sourceId = note?.documentId ?? docs.first.id;
  String? error;
  final saved = await showDialog<bool>(
    context: context,
    builder:
        (dialog) => StatefulBuilder(
          builder:
              (context, update) => AlertDialog(
                title: Text(note == null ? 'New note' : 'Edit note'),
                content: SingleChildScrollView(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      TextField(
                        controller: title,
                        maxLength: 80,
                        decoration: const InputDecoration(labelText: 'Title'),
                      ),
                      TextField(
                        controller: body,
                        minLines: 4,
                        maxLines: 8,
                        maxLength: 6000,
                        decoration: InputDecoration(
                          labelText: 'What matters',
                          errorText: error,
                        ),
                      ),
                      if (note == null)
                        DropdownButtonFormField<String>(
                          initialValue: sourceId,
                          isExpanded: true,
                          decoration: const InputDecoration(
                            labelText: 'Source',
                          ),
                          items:
                              docs
                                  .map(
                                    (d) => DropdownMenuItem(
                                      value: d.id,
                                      child: Text(
                                        d.title,
                                        overflow: TextOverflow.ellipsis,
                                      ),
                                    ),
                                  )
                                  .toList(),
                          onChanged: (id) {
                            if (id != null) sourceId = id;
                          },
                        ),
                      if (note != null)
                        Text(
                          'Source: ${note.documentTitle}${note.sourcePage == null ? '' : ' · page ${note.sourcePage}'}',
                        ),
                    ],
                  ),
                ),
                actions: [
                  TextButton(
                    onPressed: () => Navigator.pop(dialog),
                    child: const Text('Cancel'),
                  ),
                  FilledButton(
                    onPressed: () {
                      if (body.text.trim().isEmpty) {
                        update(() => error = 'Enter a note before saving.');
                      } else {
                        Navigator.pop(dialog, true);
                      }
                    },
                    child: const Text('Save'),
                  ),
                ],
              ),
        ),
  );
  var stored = false;
  if (saved == true) {
    try {
      if (note == null) {
        state.saveStudyNote(
          spaceId: spaceId,
          title: title.text,
          body: body.text,
          documentId: sourceId,
        );
      } else {
        state.updateStudyNote(note.id, title.text, body.text);
      }
      stored = true;
    } on FormatException catch (e) {
      if (messenger.mounted) {
        messenger.showSnackBar(SnackBar(content: Text(e.message)));
      }
    }
  }
  // Dispose after the closing dialog animation releases its text fields.
  Future<void>.delayed(const Duration(milliseconds: 400), () {
    title.dispose();
    body.dispose();
  });
  return stored;
}

Future<String?> _nameDialog(
  BuildContext context,
  String title, {
  String initial = '',
}) async {
  final input = TextEditingController(text: initial);
  String? error;
  final name = await showDialog<String>(
    context: context,
    builder:
        (dialog) => StatefulBuilder(
          builder:
              (context, update) => AlertDialog(
                title: Text(title),
                content: TextField(
                  controller: input,
                  autofocus: true,
                  maxLength: 64,
                  decoration: InputDecoration(
                    labelText: 'Course name',
                    hintText: 'e.g. Software Engineering',
                    errorText: error,
                  ),
                ),
                actions: [
                  TextButton(
                    onPressed: () => Navigator.pop(dialog),
                    child: const Text('Cancel'),
                  ),
                  FilledButton(
                    onPressed: () {
                      if (input.text.trim().isEmpty) {
                        update(() => error = 'Enter a name for this course.');
                      } else {
                        Navigator.pop(dialog, input.text.trim());
                      }
                    },
                    child: const Text('Save'),
                  ),
                ],
              ),
        ),
  );
  Future<void>.delayed(const Duration(milliseconds: 400), input.dispose);
  return name;
}
