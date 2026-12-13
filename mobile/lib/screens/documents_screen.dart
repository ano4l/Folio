import 'dart:async';
import 'package:flutter/cupertino.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:file_picker/file_picker.dart';
import 'package:provider/provider.dart';
import '../services/share_text.dart';
import '../models/document.dart';
import '../models/document_categories.dart';
import '../widgets/document_upload_activity.dart';
import '../services/api_service.dart';
import '../services/app_state.dart';
import '../services/document_scanner.dart';
import '../theme/app_theme.dart';
import '../widgets/doc_type_badge.dart';
import '../widgets/folio_ui.dart';
import '../widgets/ai_content.dart';
import '../widgets/document_text.dart';
import 'package:url_launcher/url_launcher.dart';
import 'ask_ai_screen.dart';
import 'document_tools_sheet.dart';
import 'document_reader_screen.dart';
import 'document_metadata_editor.dart';

/// The scanner and PDF tools are native, so they exist on phones and tablets.
bool documentToolsAvailable(BuildContext context) {
  final platform = Theme.of(context).platform;
  return !kIsWeb &&
      (platform == TargetPlatform.iOS || platform == TargetPlatform.android);
}

/// Opens the upload sheet. With [scan] the camera scanner starts straight away.
void showDocumentUploadSheet(BuildContext context, {bool scan = false}) {
  showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    isDismissible: false,
    enableDrag: false,
    useSafeArea: true,
    builder: (_) => _UploadSheet(startWithScan: scan),
  );
}

/// Opens the on-device PDF tools. Their scan entry continues in the upload
/// sheet, so [context] must outlive the tools sheet.
void showDocumentToolsSheet(BuildContext context) {
  showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    showDragHandle: true,
    builder:
        (_) =>
            DocumentToolsSheet(onScan: () => showDocumentUploadSheet(context)),
  );
}

/// The Library: every document in the account, searchable and filterable.
class DocumentsScreen extends StatefulWidget {
  const DocumentsScreen({super.key});
  @override
  State<DocumentsScreen> createState() => _DocumentsScreenState();
}

class _DocumentsScreenState extends State<DocumentsScreen> {
  final _search = TextEditingController();
  String _query = '';
  bool _needsReview = false;
  bool _favoritesOnly = false;
  String _sort = 'recent';
  String? _category;
  Timer? _searchDebounce;
  final _searchText = Expando<String>('document search text');

  static const _sorts = {
    'recent': 'Recent first',
    'title': 'A–Z',
    'pages': 'Most pages',
  };

  void _searchChanged(String value) {
    _searchDebounce?.cancel();
    _searchDebounce = Timer(const Duration(milliseconds: 180), () {
      if (mounted) setState(() => _query = value);
    });
  }

  @override
  void dispose() {
    _search.dispose();
    _searchDebounce?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    context.select<AppState, List<Object?>>(
      (s) => [
        s.documentsLoading,
        s.documentsError,
        ...s.documents,
        ...s.deletedDocs,
        ...s.favoriteDocumentIds,
      ],
    );
    final state = context.read<AppState>();
    final theme = Theme.of(context);
    // The selected document opens as its own page from MainShell.
    final query = _query.trim().toLowerCase();
    final visible =
        state.documents
            .where(
              (d) =>
                  (!_needsReview || d.status != 'Ready') &&
                  (!_favoritesOnly ||
                      state.favoriteDocumentIds.contains(d.id)) &&
                  (_category == null || _category == d.type) &&
                  (query.isEmpty ||
                      (_searchText[d] ??=
                              '${d.title} ${d.type} ${d.summary} ${d.rawText}'
                                  .toLowerCase())
                          .contains(query)),
            )
            .toList();

    if (_sort == 'title') {
      visible.sort(
        (a, b) => a.title.toLowerCase().compareTo(b.title.toLowerCase()),
      );
    }
    if (_sort == 'pages') visible.sort((a, b) => b.pages.compareTo(a.pages));

    final headers = <Widget>[
      Text(
        '${countLabel(state.documents.length, 'document')} · encrypted at rest',
        style: theme.textTheme.bodySmall,
      ),
      const SizedBox(height: 12),
      TextField(
        controller: _search,
        onChanged: _searchChanged,
        decoration: InputDecoration(
          prefixIcon: const Icon(Icons.search),
          hintText: 'Search documents',
          suffixIcon:
              _query.isEmpty
                  ? null
                  : IconButton(
                    tooltip: 'Clear search',
                    icon: const Icon(Icons.close),
                    onPressed: () {
                      _search.clear();
                      _searchDebounce?.cancel();
                      setState(() => _query = '');
                    },
                  ),
        ),
      ),
      const SizedBox(height: 4),
      SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        child: Row(
          children: [
            FilterChip(
              label: const Text('Needs attention'),
              selected: _needsReview,
              onSelected: (value) => setState(() => _needsReview = value),
            ),
            const SizedBox(width: 8),
            FilterChip(
              label: const Text('Favourites'),
              selected: _favoritesOnly,
              onSelected: (value) => setState(() => _favoritesOnly = value),
            ),
            for (final type
                in (state.documents.map((d) => d.type).toSet().toList()
                  ..sort()))
              Padding(
                padding: const EdgeInsets.only(left: 8),
                child: ChoiceChip(
                  label: Text(type),
                  selected: _category == type,
                  onSelected:
                      (selected) =>
                          setState(() => _category = selected ? type : null),
                ),
              ),
          ],
        ),
      ),
      if (documentToolsAvailable(context)) ...[
        const SizedBox(height: 8),
        FolioRowGroup(
          children: [
            FolioRow(
              icon: CupertinoIcons.doc_on_doc,
              title: 'Document tools',
              subtitle: 'Scan, combine, extract or convert',
              semanticLabel: 'Open document tools',
              onTap: () => showDocumentToolsSheet(context),
            ),
          ],
        ),
      ],
      const SizedBox(height: 12),
      const DocumentUploadActivity(),
      if (state.documentsLoading) const LinearProgressIndicator(minHeight: 2),
      if (state.documentsError.isNotEmpty)
        ListTile(
          contentPadding: EdgeInsets.zero,
          title: Text(state.documentsError),
          trailing: TextButton(
            onPressed: state.refreshDocuments,
            child: const Text('Retry'),
          ),
        ),
      if (!state.documentsLoading && state.documents.isEmpty)
        const FolioEmptyState(
          title: 'No documents yet',
          detail:
              'Upload a PDF, Word document, or a clear photo to get started.',
        ),
      if (visible.isEmpty && state.documents.isNotEmpty)
        const Padding(
          padding: EdgeInsets.symmetric(vertical: 16),
          child: Text('No matching documents. Try another search.'),
        ),
      if (visible.isNotEmpty) const Divider(height: 1),
    ];
    final footer = <Widget>[
      if (state.deletedDocs.isNotEmpty) ...[
        const FolioSectionHeader('Recently removed'),
        FolioRowGroup(
          children: [
            for (final d in state.deletedDocs)
              FolioRow(
                icon: CupertinoIcons.trash,
                title: d.title,
                titleStyle: const TextStyle(
                  fontSize: 15,
                  color: AppColors.slate,
                  decoration: TextDecoration.lineThrough,
                ),
                trailing: TextButton(
                  onPressed: () async {
                    try {
                      await state.restoreDoc(d);
                    } catch (error) {
                      if (context.mounted) {
                        ScaffoldMessenger.of(context).showSnackBar(
                          SnackBar(
                            content: Text(
                              error is ApiException
                                  ? error.message
                                  : 'The document could not be restored. Try again.',
                            ),
                          ),
                        );
                      }
                    }
                  },
                  child: const Text('Restore'),
                ),
              ),
          ],
        ),
      ],
    ];

    return Scaffold(
      appBar: AppBar(
        title: const Text('Library'),
        actions: [
          PopupMenuButton<String>(
            tooltip: 'Sort documents',
            icon: const Icon(Icons.sort),
            initialValue: _sort,
            onSelected: (value) => setState(() => _sort = value),
            itemBuilder:
                (_) => [
                  for (final entry in _sorts.entries)
                    PopupMenuItem(value: entry.key, child: Text(entry.value)),
                ],
          ),
          const SizedBox(width: 4),
        ],
      ),
      floatingActionButton: FloatingActionButton.extended(
        icon: const Icon(Icons.upload_outlined, size: 20),
        label: const Text('Upload'),
        onPressed: () => showDocumentUploadSheet(context),
      ),
      body: RefreshIndicator(
        onRefresh: state.refreshDocuments,
        child: ListView.builder(
          key: const PageStorageKey('document-vault-scroll'),
          keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 96),
          itemCount: headers.length + visible.length + footer.length,
          itemBuilder: (context, index) {
            if (index < headers.length) return headers[index];
            final row = index - headers.length;
            if (row >= visible.length) return footer[row - visible.length];
            final d = visible[row];
            final favorite = state.favoriteDocumentIds.contains(d.id);
            return _DocumentRow(
              document: d,
              favorite: favorite,
              onTap: () => state.selectDoc(d),
              onFavorite: () => state.toggleFavoriteDocument(d.id),
            );
          },
        ),
      ),
    );
  }
}

/// One Library entry: title, then type and status on a single line.
class _DocumentRow extends StatelessWidget {
  const _DocumentRow({
    required this.document,
    required this.favorite,
    required this.onTap,
    required this.onFavorite,
  });
  final Document document;
  final bool favorite;
  final VoidCallback onTap, onFavorite;

  @override
  Widget build(BuildContext context) {
    final attention = document.status != 'Ready';
    return DecoratedBox(
      decoration: const BoxDecoration(
        border: Border(bottom: BorderSide(color: AppColors.line)),
      ),
      child: InkWell(
        onTap: onTap,
        child: ConstrainedBox(
          constraints: const BoxConstraints(minHeight: 60),
          child: Padding(
            padding: const EdgeInsets.only(left: 4, top: 6, bottom: 6),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(
                        document.title,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          fontSize: 15,
                          height: 1.3,
                          fontWeight: FontWeight.w500,
                          color: AppColors.ink,
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        [
                          if (document.type.trim().isNotEmpty) document.type,
                          document.status,
                          countLabel(document.pages, 'page'),
                        ].join(' · '),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontSize: 13,
                          height: 1.3,
                          color: attention ? AppColors.danger : AppColors.slate,
                        ),
                      ),
                    ],
                  ),
                ),
                IconButton(
                  tooltip: favorite ? 'Remove favourite' : 'Favourite document',
                  onPressed: onFavorite,
                  icon: Icon(
                    favorite ? Icons.star_rounded : Icons.star_outline_rounded,
                    size: 22,
                    color: favorite ? AppColors.teal : AppColors.muted,
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _UploadSheet extends StatefulWidget {
  const _UploadSheet({this.startWithScan = false});
  final bool startWithScan;
  @override
  State<_UploadSheet> createState() => _UploadSheetState();
}

class _UploadSheetState extends State<_UploadSheet> {
  String? _fileName;
  String? _filePath;
  final _titleCtrl = TextEditingController();
  String _type = 'Document';
  bool _scanning = false;

  @override
  void initState() {
    super.initState();
    if (widget.startWithScan) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) _scan();
      });
    }
  }

  Future<void> _scan() async {
    setState(() => _scanning = true);
    try {
      final path = await DocumentScanner.scan();
      if (!mounted || path == null) return;
      setState(() {
        _filePath = path;
        _fileName = 'Scanned document.pdf';
        if (_titleCtrl.text.isEmpty) _titleCtrl.text = 'Scanned document';
      });
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              error is PlatformException && error.message != null
                  ? error.message!
                  : 'Scanner unavailable. You can still choose a file or photo.',
            ),
          ),
        );
      }
    } finally {
      if (mounted) setState(() => _scanning = false);
    }
  }

  @override
  void dispose() {
    _titleCtrl.dispose();
    super.dispose();
  }

  Future<void> _pickFile() async {
    FilePickerResult? result;
    try {
      result = await FilePicker.platform.pickFiles(
        type: FileType.custom,
        allowedExtensions: ['pdf', 'png', 'jpg', 'jpeg', 'docx'],
      );
    } on PlatformException {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('The file picker could not open. Try again.'),
          ),
        );
      }
      return;
    }
    final picked = result?.files.single;
    if (mounted && picked != null && picked.path != null) {
      setState(() {
        _fileName = picked.name;
        _filePath = picked.path;
        if (_titleCtrl.text.isEmpty) {
          _titleCtrl.text = _fileName!.replaceAll(RegExp(r'\.[^.]+$'), '');
        }
      });
    }
  }

  void _submit() {
    if (_filePath == null || _titleCtrl.text.trim().isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Pick a file and enter a title.')),
      );
      return;
    }
    final messenger = ScaffoldMessenger.of(context);
    context.read<AppState>().startDocumentUpload(
      _filePath!,
      _titleCtrl.text.trim(),
      category: _type,
    );
    Navigator.pop(context);
    messenger.showSnackBar(
      const SnackBar(
        content: Text(
          'Upload started. Keep Folio open and use any page while we prepare your summary.',
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final chosen = _fileName != null;
    return SingleChildScrollView(
      padding: EdgeInsets.only(
        left: 16,
        right: 16,
        top: 12,
        bottom: MediaQuery.of(context).viewInsets.bottom + 24,
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  'Upload document',
                  style: theme.textTheme.titleLarge,
                ),
              ),
              IconButton(
                tooltip: 'Close',
                icon: const Icon(Icons.close, size: 22),
                onPressed: () => Navigator.pop(context),
              ),
            ],
          ),
          const SizedBox(height: 8),
          OutlinedButton.icon(
            onPressed: _scanning ? null : _scan,
            icon: const Icon(Icons.document_scanner_outlined),
            label: Text(
              _scanning ? 'Opening scanner…' : 'Scan pages with camera',
            ),
          ),
          const SizedBox(height: 8),
          Text(
            'Scan up to 20 pages and review the crop before saving. Scanner availability depends on your device. Text is read on your device; originals and extracted text are uploaded for AI summaries.',
            style: theme.textTheme.bodySmall,
          ),
          const SizedBox(height: 12),
          Material(
            color: chosen ? AppColors.tealLight : AppColors.card,
            shape: RoundedRectangleBorder(
              borderRadius: AppRadius.controlAll,
              side: BorderSide(
                color: chosen ? AppColors.teal : AppColors.lineStrong,
              ),
            ),
            clipBehavior: Clip.antiAlias,
            child: InkWell(
              onTap: _pickFile,
              child: Padding(
                padding: const EdgeInsets.symmetric(
                  horizontal: 16,
                  vertical: 16,
                ),
                child: Row(
                  children: [
                    Icon(
                      chosen
                          ? Icons.check_circle_outline
                          : Icons.attach_file_rounded,
                      color: chosen ? AppColors.teal : AppColors.slate,
                      size: 22,
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Text(
                        _fileName ?? 'Choose a PDF, Word file or image',
                        style: const TextStyle(
                          fontSize: 15,
                          fontWeight: FontWeight.w500,
                          color: AppColors.ink,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _titleCtrl,
            decoration: const InputDecoration(labelText: 'Document title'),
          ),
          const SizedBox(height: 12),
          DropdownButtonFormField<String>(
            isExpanded: true,
            initialValue: _type,
            decoration: const InputDecoration(labelText: 'Category'),
            items:
                documentCategories
                    .map((t) => DropdownMenuItem(value: t, child: Text(t)))
                    .toList(),
            onChanged: (v) => setState(() => _type = v!),
          ),
          const SizedBox(height: 16),
          ElevatedButton(
            onPressed: _scanning ? null : _submit,
            child: const Text('Upload & summarise'),
          ),
        ],
      ),
    );
  }
}

class DocumentDetailView extends StatefulWidget {
  final Document doc;
  const DocumentDetailView({super.key, required this.doc});

  @override
  State<DocumentDetailView> createState() => _DocumentDetailViewState();
}

class _DocumentDetailViewState extends State<DocumentDetailView> {
  int _tabIndex = 0;
  bool _deleting = false;

  Future<void> _delete() async {
    final state = context.read<AppState>();
    final messenger = ScaffoldMessenger.of(context);
    final doc = widget.doc;
    final confirmed = await showDialog<bool>(
      context: context,
      builder:
          (context) => AlertDialog(
            title: const Text('Move to recycle bin?'),
            content: Text(
              'You can restore ${doc.title} from this device’s recently removed list.',
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(context, false),
                child: const Text('Keep document'),
              ),
              TextButton(
                onPressed: () => Navigator.pop(context, true),
                child: const Text('Move to bin'),
              ),
            ],
          ),
    );
    if (confirmed != true || !mounted) return;
    setState(() => _deleting = true);
    try {
      await state.softDeleteDoc(doc);
      if (messenger.mounted) {
        messenger.showSnackBar(
          SnackBar(
            content: const Text('Moved to recycle bin.'),
            action: SnackBarAction(
              label: 'Undo',
              onPressed: () async {
                try {
                  await state.restoreDoc(doc);
                } catch (_) {
                  if (messenger.mounted) {
                    messenger.showSnackBar(
                      const SnackBar(
                        content: Text(
                          'Restore failed. Try again from the recycle bin.',
                        ),
                      ),
                    );
                  }
                }
              },
            ),
          ),
        );
      }
    } catch (error) {
      if (mounted) {
        setState(() => _deleting = false);
        messenger.showSnackBar(
          SnackBar(
            content: Text(
              error is ApiException
                  ? error.message
                  : 'The document could not be deleted. Try again.',
            ),
          ),
        );
      }
    }
  }

  Future<void> _addTask() async {
    final state = context.read<AppState>();
    final action = TextEditingController();
    final name = await showDialog<String>(
      context: context,
      builder:
          (context) => AlertDialog(
            title: const Text('Add a document task'),
            content: TextField(
              controller: action,
              autofocus: true,
              maxLength: 200,
              decoration: const InputDecoration(
                labelText: 'What do you need to do?',
              ),
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(context),
                child: const Text('Cancel'),
              ),
              TextButton(
                onPressed: () {
                  if (action.text.trim().isNotEmpty) {
                    Navigator.pop(context, action.text.trim());
                  }
                },
                child: const Text('Choose date'),
              ),
            ],
          ),
    );
    // Dispose after the closing dialog animation releases its text field.
    Future<void>.delayed(const Duration(milliseconds: 400), action.dispose);
    if (name == null || !mounted) return;
    final now = DateTime.now();
    final date = await showDatePicker(
      context: context,
      initialDate: now,
      firstDate: DateTime(now.year - 5),
      lastDate: DateTime(now.year + 5, 12, 31),
    );
    if (date == null || !mounted) return;
    state.addDeadline(doc: widget.doc, action: name, due: date);
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(content: Text('Task saved. Find it in Deadlines.')),
    );
  }

  void _openDocumentChat(BuildContext context) {
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => DocumentChatPage(document: widget.doc),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final state = context.read<AppState>();
    final doc = widget.doc;
    final processing = context.select<AppState, bool>(
      (s) =>
          s.documentUploads.any((u) => u.documentId == doc.id && u.isRunning),
    );

    final theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(
        leading: IconButton(
          icon: const Icon(CupertinoIcons.chevron_back, size: 22),
          onPressed: () => Navigator.of(context).maybePop(),
        ),
        title: Text(doc.title, maxLines: 1, overflow: TextOverflow.ellipsis),
        actions: [
          PopupMenuButton<String>(
            tooltip: 'Document actions',
            enabled: !_deleting,
            itemBuilder:
                (_) => const [
                  PopupMenuItem(
                    value: 'edit',
                    child: Text('Edit title & category'),
                  ),
                  PopupMenuItem(
                    value: 'original',
                    child: Text('Open original file'),
                  ),
                  PopupMenuItem(
                    value: 'share',
                    child: Text('Share extracted text'),
                  ),
                  PopupMenuDivider(),
                  PopupMenuItem(
                    value: 'delete',
                    child: Text(
                      'Move to recycle bin',
                      style: TextStyle(color: AppColors.danger),
                    ),
                  ),
                ],
            onSelected: (action) async {
              if (action == 'edit') {
                await showDocumentMetadataEditor(context, doc);
                return;
              }
              if (action == 'delete') {
                await _delete();
                return;
              }
              if (action == 'share') {
                await ShareText.show(
                  context,
                  doc.rawText.isNotEmpty ? doc.rawText : doc.summary,
                  subject: doc.title,
                );
                return;
              }
              try {
                final uri = await state.api.originalDocument(doc.id);
                if (!await launchUrl(
                  uri,
                  mode: LaunchMode.externalApplication,
                )) {
                  throw const ApiException(
                    'No app on this device can open the original file.',
                  );
                }
              } catch (error) {
                if (context.mounted) {
                  ScaffoldMessenger.of(context).showSnackBar(
                    SnackBar(
                      content: Text(
                        error is ApiException
                            ? error.message
                            : 'The original file could not be opened right now.',
                      ),
                    ),
                  );
                }
              }
            },
          ),
          const SizedBox(width: 8),
        ],
      ),
      body: SafeArea(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const SizedBox(height: 12),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16),
              child: Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  FilledButton.icon(
                    onPressed: () => _openDocumentChat(context),
                    icon: const Icon(Icons.auto_awesome_outlined),
                    label: const Text('Ask this document'),
                  ),
                  OutlinedButton.icon(
                    onPressed:
                        () => Navigator.push(
                          context,
                          MaterialPageRoute<void>(
                            builder: (_) => DocumentReaderScreen(document: doc),
                          ),
                        ),
                    icon: const Icon(Icons.menu_book_outlined),
                    label: const Text('Read'),
                  ),
                  OutlinedButton.icon(
                    onPressed: _addTask,
                    icon: const Icon(Icons.add_task),
                    label: const Text('Add task'),
                  ),
                  if (doc.status != 'Ready')
                    OutlinedButton.icon(
                      onPressed:
                          processing
                              ? null
                              : () => state.startDocumentProcessing(
                                doc.id,
                                doc.title,
                              ),
                      icon: const Icon(Icons.refresh),
                      label: Text(
                        processing
                            ? 'Summarising in background…'
                            : 'Retry processing',
                      ),
                    ),
                ],
              ),
            ),
            const SizedBox(height: 12),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16),
              child: SizedBox(
                width: double.infinity,
                child: SegmentedButton<int>(
                  showSelectedIcon: false,
                  segments: const [
                    ButtonSegment(value: 0, label: Text('Summary')),
                    ButtonSegment(value: 1, label: Text('Extracted text')),
                  ],
                  selected: {_tabIndex},
                  onSelectionChanged:
                      (value) => setState(() => _tabIndex = value.single),
                ),
              ),
            ),
            const SizedBox(height: 12),
            Expanded(
              child:
                  _tabIndex == 0
                      ? SingleChildScrollView(
                        padding: const EdgeInsets.fromLTRB(16, 0, 16, 32),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Wrap(
                              spacing: 8,
                              runSpacing: 4,
                              crossAxisAlignment: WrapCrossAlignment.center,
                              children: [
                                DocTypeBadge(type: doc.type),
                                Text(
                                  [
                                    if (doc.date.isNotEmpty) doc.date,
                                    countLabel(doc.pages, 'page'),
                                    doc.status,
                                  ].join(' · '),
                                  style: theme.textTheme.bodySmall,
                                ),
                              ],
                            ),
                            const SizedBox(height: 12),
                            FolioCard(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    'Summary',
                                    style: theme.textTheme.titleMedium,
                                  ),
                                  const SizedBox(height: 8),
                                  AiContent(text: doc.summary),
                                ],
                              ),
                            ),
                            if (doc.entities.isNotEmpty) ...[
                              const FolioSectionHeader('Key details'),
                              FolioRowGroup(
                                children: [
                                  for (final e in doc.entities)
                                    Padding(
                                      padding: const EdgeInsets.symmetric(
                                        horizontal: 16,
                                        vertical: 10,
                                      ),
                                      child: Row(
                                        crossAxisAlignment:
                                            CrossAxisAlignment.start,
                                        children: [
                                          Expanded(
                                            flex: 2,
                                            child: Text(
                                              e.label,
                                              style: theme.textTheme.bodySmall,
                                            ),
                                          ),
                                          const SizedBox(width: 12),
                                          Expanded(
                                            flex: 3,
                                            child: Text(
                                              e.value,
                                              style: const TextStyle(
                                                fontSize: 15,
                                                height: 1.35,
                                                fontWeight: FontWeight.w500,
                                                color: AppColors.ink,
                                              ),
                                            ),
                                          ),
                                        ],
                                      ),
                                    ),
                                ],
                              ),
                            ],
                          ],
                        ),
                      )
                      : DocumentTextList(
                        text:
                            doc.rawText.isNotEmpty
                                ? doc.rawText
                                : 'No extracted text is available. Check the original document.',
                        style: const TextStyle(
                          fontSize: 15,
                          height: 1.6,
                          color: AppColors.ink,
                        ),
                      ),
            ),
          ],
        ),
      ),
    );
  }
}
